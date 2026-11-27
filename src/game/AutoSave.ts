/**
 * 存档的读取和保存时机（设计 17 §4；0.3 建立，2.4 由 game/SaveManager.ts 改名而来，计划修订 #30）。
 *
 * 读档（start 里，Game.start 末尾调用，实现计划 §3.1 第 12 条）：
 * - 读槽 0：有存档就 apply；没有存档就 newGame。
 * - 存档存在但无法加载（解析失败、校验失败、种子不符、版本过新等）：先把原内容原样备份，再开新档。
 * - 存档能加载但有系统恢复失败（apply 的 warnings 非空）：也先备份原存档（计划修订 #29），
 *   否则下次保存时恢复失败的系统会用默认值覆盖原数据。
 * - 需要备份而备份失败时，本次会话不自动保存，原存档不会被覆盖（状态 savingDisabled）。
 * - 备份的去重和每槽上限由后端负责（LocalBackend.backup）。
 *
 * 保存时机（读档完成后才开始）：
 * - 监听 saveRequested。任何系统都可以 emit 它请求立即保存（首领击杀、获得能力等由以后的任务 emit）。
 * - 节流：距上次保存不到 SAVE_THROTTLE_MS 的请求合并成一次，在满间隔时补存。
 *   切到后台（URGENT_SAVE_REASONS）不节流，立即保存，取消待补的那一次，并把 60 秒定时重新计时。
 * - 每 AUTOSAVE_MS emit saveRequested（reason "timer"）。
 * - 切到后台时 emit saveRequested，来源有三个：浏览器的 pagehide、visibilitychange（变为 hidden），
 *   以及小游戏平台的 wx.onHide / tt.onHide（reason "minigameHide"；Laya 的微信、抖音适配器不派发前两个事件，2.4 第 3 次复核）。
 *
 * 计时（2.4 第 2 次复核）：60 秒定时和节流补存都按组装根每帧传入的 tick(dt) 累计，不用 Laya.timer，也不用 Date.now 的差值。
 * 原因：Laya.timer（laya.core.js 3.4.2 的 Timer）内部用 Date.now() 计时，系统时间往回调 1 小时后，
 * 已经排好的定时要等约 1 小时才到期，这段时间里一次都不自动保存。累计 dt 只会增加（dt ≤ 0 或非有限值忽略），
 * 系统时间怎么跳都不影响。代价是页面在后台、不跑帧时定时不走；切后台时已经由上面三个来源之一立即保存过。
 * 组装根漏接 tick 时，start 之后 5 秒内没收到 tick 会在控制台警告一次（只用 now() 判断、只警告，不参与保存）。
 *
 * 状态（给 UI，2.4）：status 是冻结的只读快照，onChange 注册状态变化的回调。HUD 提示由组装根决定，建议见进度/2.4.md。
 * DEBUG 读数"存档"：上次结果、时间、大小、修订号。超过 SAVE_SIZE_WARN_BYTES（设计 23 §6）时控制台警告。
 *
 * dt 用真实时间，不受 TimeScale 影响（实现计划 §3.1 第 11 条）。Date.now 只用来记录状态里的保存时间（显示用）。
 */
import { registerReadout } from "../core/Debug";
import { events } from "../core/GameEvents";
import { MiniGameStorageApi, detectMiniGame } from "../core/MiniGameBackend";
import { BackupResult, SaveBackend, SaveFile, SaveManager, utf8Bytes } from "../core/Save";
import { AUTOSAVE_MS, SAVE_SIZE_WARN_BYTES, SAVE_THROTTLE_MS } from "../data/Balance";

/** 本地存档用的槽 */
const SAVE_SLOT = 0;
/** 不节流、立即保存的请求来源：页面可能马上被关掉 */
export const URGENT_SAVE_REASONS: readonly string[] = ["pagehide", "visibilitychange", "minigameHide"];
/** start 之后这么久（毫秒）还没收到 tick 就警告"没有接线"。只用于警告 */
const TICK_WATCHDOG_MS = 5000;
/** 1 KB 的字节数（DEBUG 读数换算用） */
const KB = 1024;

/** 能备份原始存档内容的后端（core/Save 的 LocalBackend 满足） */
export interface BackupBackend extends SaveBackend {
    backup(slot: number): Promise<BackupResult>;
    /** 存储是否可写（LocalBackend 创建时探测的快照）；没有这个字段的后端视为可写 */
    readonly writable?: boolean;
    /** 是否降级成了内存存储（刷新即丢） */
    readonly volatile?: boolean;
}

/** 1 秒的毫秒数（tick 的 dt 是秒，内部按毫秒累计） */
const MS_PER_SEC = 1000;
/** 判断到期时允许的浮点误差（毫秒）：dt 逐帧累加会有 1e-10 量级的误差，不能因此晚一帧 */
const DUE_EPSILON_MS = 1e-6;

/** 页面事件的最小子集（window、document 满足） */
export interface PageEventTarget {
    addEventListener(type: string, fn: () => void): void;
    removeEventListener(type: string, fn: () => void): void;
}

/** 切后台监听的最小子集（wx、tt 满足） */
export type HideApi = Pick<MiniGameStorageApi, "onHide" | "offHide">;

export interface AutoSaveOptions {
    /** 当前时间（毫秒时间戳），默认 Date.now。只用于状态里的 lastSavedAt / lastAttemptAt、DEBUG 显示和 tick 漏接的警告，不参与保存判断 */
    now?: () => number;
    /** 监听 pagehide 的对象，默认全局 window（没有时为 null）。测试时注入 */
    window?: PageEventTarget | null;
    /** 监听 visibilitychange 的对象，默认全局 document（没有时为 null）。测试时注入 */
    document?: (PageEventTarget & { readonly visibilityState?: string }) | null;
    /** 小游戏平台对象（监听 onHide），默认 detectMiniGame() 的结果（浏览器里为 null）。测试时注入 */
    miniGame?: HideApi | null;
    /** 安排一次延时回调（tick 漏接的警告用），返回取消函数。默认用全局 setTimeout。测试时注入 */
    defer?: (fn: () => void, ms: number) => () => void;
}

function defaultDefer(fn: () => void, ms: number): () => void {
    if (typeof setTimeout === "undefined") return () => { };
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
}

/**
 * 上次保存的结果：
 * - none：本次会话还没保存过
 * - ok：成功
 * - failed：后端返回失败（存储可写，但这次写入失败）
 * - notWritable：存储不可写（后端创建时就探测到写不进去，或者因为备份失败、AutoSave 主动跳过保存）
 */
export type SaveOutcome = "none" | "ok" | "failed" | "notWritable";

/** 存档状态（只读快照，每次变化时整体替换） */
export interface AutoSaveStatus {
    /** 上次保存成功的时间（毫秒时间戳），没有成功过为 0 */
    readonly lastSavedAt: number;
    /** 上次尝试保存的时间（毫秒时间戳），没有尝试过为 0 */
    readonly lastAttemptAt: number;
    /** 上次保存的结果 */
    readonly lastResult: SaveOutcome;
    /** 上次失败的原因（中文）；成功时为 null */
    readonly lastError: string | null;
    /** 上次保存的存档序列化后的 UTF-8 字节数（JSON.stringify(SaveFile)），没保存过为 0 */
    readonly lastBytes: number;
    /** lastBytes 超过 SAVE_SIZE_WARN_BYTES */
    readonly oversize: boolean;
    /** 读档时的警告：个别系统恢复失败、新存档初始化失败（中文，可直接显示） */
    readonly loadWarnings: readonly string[];
    /** 原存档无法加载、开了新存档时的原因；正常读档或空槽为 null */
    readonly loadError: string | null;
    /** 读档时是否对原存档做了备份（无法加载，或加载但有 warnings） */
    readonly backedUp: boolean;
    /** 备份所在的键（去重时是已有那份的键）；没备份为 null */
    readonly backupKey: string | null;
    /** 需要备份但备份失败：本次会话不自动保存 */
    readonly savingDisabled: boolean;
    /** 后端降级成了内存存储：存档刷新即丢 */
    readonly volatile: boolean;
}

const INITIAL_STATUS: AutoSaveStatus = Object.freeze({
    lastSavedAt: 0, lastAttemptAt: 0, lastResult: "none" as SaveOutcome, lastError: null as string, lastBytes: 0, oversize: false,
    loadWarnings: Object.freeze([] as string[]), loadError: null as string, backedUp: false, backupKey: null as string,
    savingDisabled: false, volatile: false,
});

export class AutoSave {
    private _status: AutoSaveStatus = INITIAL_STATUS;
    private readonly listeners: ((s: AutoSaveStatus) => void)[] = [];
    private started = false;
    private destroyed = false;
    private readonly now: () => number;
    /** 单调计时（毫秒）：start 之后 tick(dt) 累计的真实时间。只增不减，和系统时间无关 */
    private elapsed = 0;
    /** 下一次 60 秒定时保存的 elapsed */
    private nextAuto = 0;
    /** 上次开始保存时的 elapsed（节流用），-Infinity 表示还没保存过 */
    private lastStart = -Infinity;
    /** 已经安排了一次补存（节流期间来的请求合并到这一次） */
    private pending = false;
    /** 补存到期时的 elapsed */
    private pendingAt = 0;
    private pendingReason = "";
    private unregisterReadout: () => void = () => { };
    private readonly win: PageEventTarget | null;
    private readonly doc: (PageEventTarget & { readonly visibilityState?: string }) | null;
    private readonly mini: HideApi | null;
    private readonly defer: (fn: () => void, ms: number) => () => void;
    /** 收到过至少一次 tick（漏接警告用） */
    private ticked = false;
    private tickWarned = false;
    private startWall = 0;
    private cancelWatchdog: () => void = () => { };
    private onPageHide = () => events.emit("saveRequested", { reason: "pagehide" });
    private onVisibility = () => {
        if (this.doc && this.doc.visibilityState === "hidden") events.emit("saveRequested", { reason: "visibilitychange" });
    };
    private onMiniHide = () => events.emit("saveRequested", { reason: "minigameHide" });

    constructor(private saves: SaveManager, private backend: BackupBackend, opts: AutoSaveOptions = {}) {
        this.now = opts.now || (() => Date.now());
        this.win = opts.window !== undefined ? opts.window
            : typeof window !== "undefined" && window.addEventListener ? window : null;
        this.doc = opts.document !== undefined ? opts.document
            : typeof document !== "undefined" && document.addEventListener ? document : null;
        if (opts.miniGame !== undefined) this.mini = opts.miniGame;
        else {
            const p = detectMiniGame();
            this.mini = p ? p.api : null;
        }
        this.defer = opts.defer || defaultDefer;
    }

    /** 漏接 tick 的检查：start 之后超过 TICK_WATCHDOG_MS 还没收到 tick 就警告一次 */
    private checkTicked() {
        if (this.ticked || this.tickWarned || !this.started) return;
        if (this.now() - this.startWall < TICK_WATCHDOG_MS) return;
        this.tickWarned = true;
        console.warn("[Save] AutoSave.tick 没有接线：start 之后 5 秒内没收到 tick，60 秒定时保存和节流补存都不会执行");
    }

    /**
     * 每帧调用（组装根的 update 里）。dt 是这一帧的真实间隔（秒）；≤ 0、NaN、无穷时忽略。
     * start 完成之前、destroy 之后调用什么都不做。
     * 一帧的 dt 很大时（例如 0 → 120 秒），定时保存只触发一次，不补落下的次数。
     */
    tick(dt: number) {
        if (!this.started || !(dt > 0) || !isFinite(dt)) return;
        this.ticked = true;
        this.elapsed += dt * MS_PER_SEC;
        if (this.pending && this.elapsed + DUE_EPSILON_MS >= this.pendingAt) {
            this.pending = false;
            this.saveNow(this.pendingReason);
        }
        if (this.started && this.elapsed + DUE_EPSILON_MS >= this.nextAuto) {
            this.nextAuto = this.elapsed + AUTOSAVE_MS;
            events.emit("saveRequested", { reason: "timer" });
        }
    }

    /** 当前状态（只读快照；状态变化时换成新对象，可以用 === 判断是否变了） */
    get status(): AutoSaveStatus {
        return this._status;
    }

    /** 注册状态变化的回调（读档完成、每次保存完成时调用）。返回注销函数。回调抛异常不影响其他回调 */
    onChange(fn: (s: AutoSaveStatus) => void): () => void {
        this.listeners.push(fn);
        return () => {
            const i = this.listeners.indexOf(fn);
            if (i >= 0) this.listeners.splice(i, 1);
        };
    }

    /** 读档，然后开始监听保存时机。不抛异常；读档期间 destroy 了就不再注册任何监听和定时器 */
    async start() {
        await this.load();
        if (this.destroyed) return;
        this.started = true;
        this.nextAuto = this.elapsed + AUTOSAVE_MS;
        events.on("saveRequested", this, e => this.request(e.reason));
        if (this.win) this.win.addEventListener("pagehide", this.onPageHide);
        if (this.doc) this.doc.addEventListener("visibilitychange", this.onVisibility);
        if (this.mini && typeof this.mini.onHide === "function") this.mini.onHide(this.onMiniHide);
        this.unregisterReadout = registerReadout("存档", () => this.describe());
        this.startWall = this.now();
        // 多 1 毫秒：回调和 start 之间的 now() 差可能刚好不足 5 秒
        this.cancelWatchdog = this.defer(() => this.checkTicked(), TICK_WATCHDOG_MS + 1);
    }

    destroy() {
        this.destroyed = true;
        this.listeners.length = 0;
        if (!this.started) return;
        this.started = false;
        events.offAll(this);
        this.pending = false;
        this.unregisterReadout();
        this.cancelWatchdog();
        if (this.win) this.win.removeEventListener("pagehide", this.onPageHide);
        if (this.doc) this.doc.removeEventListener("visibilitychange", this.onVisibility);
        // 没有 offHide 的旧基础库移除不了：之后 onMiniHide emit 的 saveRequested 已经没有监听，不会保存（见进度/2.4.md 已知问题）
        if (this.mini && typeof this.mini.offHide === "function") this.mini.offHide(this.onMiniHide);
    }

    /** DEBUG 读数，例如 "成功 16:27:50 · 12.3 KB · rev 5" */
    describe(): string {
        const s = this._status;
        const label: Record<SaveOutcome, string> = { none: "未保存", ok: "成功", failed: "失败", notWritable: "不可写" };
        const parts = [label[s.lastResult]];
        if (s.lastAttemptAt > 0) parts.push(new Date(s.lastAttemptAt).toTimeString().slice(0, 8));
        if (s.lastBytes > 0) parts.push(`${(s.lastBytes / KB).toFixed(1)} KB${s.oversize ? "（超过上限）" : ""}`);
        parts.push(`rev ${this.saves.revision}`);
        // 计时秒数：一直是 0 说明组装根没有每帧调用 tick
        parts.push(`计时 ${Math.floor(this.elapsed / MS_PER_SEC)} 秒`);
        if (s.savingDisabled) parts.push("已停止自动保存");
        if (s.volatile) parts.push("内存存储");
        return parts.join(" · ");
    }

    /** 换成新的状态快照。快照和其中的 loadWarnings 都冻结：外部（即使用 as any）改不到内部状态（2.4 第 1 次复核） */
    private setStatus(patch: Partial<AutoSaveStatus>) {
        const next: any = {};
        for (const k in this._status) next[k] = (this._status as any)[k];
        for (const k in patch) next[k] = (patch as any)[k];
        if (patch.loadWarnings) next.loadWarnings = Object.freeze(patch.loadWarnings.slice());
        this._status = Object.freeze(next) as AutoSaveStatus;
        for (const fn of this.listeners.slice()) {
            try {
                fn(this._status);
            } catch (e) {
                console.error("[Save] 状态回调出错：", e);
            }
        }
    }

    private async load() {
        let file: SaveFile | null = null;
        let error: unknown = null;
        const warnings: string[] = [];
        try {
            file = await this.backend.load(SAVE_SLOT);
        } catch (e) {
            error = e;
        }
        let backup: BackupResult | null = null;
        let loaded = false;
        if (file) {
            const r = this.saves.apply(file);
            if (r.ok === true) {
                for (const w of r.warnings) { console.warn("[Save]", w); warnings.push(w); }
                loaded = true;
                // 有系统恢复失败：它们的原数据只在原存档里，下次保存会被默认值覆盖，所以先备份
                if (r.warnings.length > 0) backup = await this.backupOriginal("存档已加载，但有系统恢复失败", r.warnings.join("；"));
            } else {
                error = r.error;
            }
        }
        // error 为 null：槽是空的，正常开新档；否则原存档存在但用不了，先备份再开新档
        if (!loaded) {
            if (error !== null) backup = await this.backupOriginal("存档无法加载，开始新存档", error);
            for (const w of this.saves.newGame()) { console.warn("[Save]", w); warnings.push(w); }
        }
        this.setStatus({
            loadWarnings: warnings,
            loadError: error === null ? null : String(error),
            backedUp: !!(backup && backup.ok && backup.key),
            backupKey: backup && backup.ok ? backup.key : null,
            savingDisabled: !!(backup && !backup.ok),
            volatile: !!this.backend.volatile,
        });
    }

    /** 备份原存档。失败时返回 ok:false（调用方据此停止自动保存，保证原存档不被覆盖） */
    private async backupOriginal(what: string, cause: unknown): Promise<BackupResult> {
        let b: BackupResult;
        try {
            b = await this.backend.backup(SAVE_SLOT);
        } catch (e) {
            b = { ok: false, key: null, error: String(e) };
        }
        if (b.ok) {
            const how = b.deduped ? "同样内容的备份已存在" : "原存档已备份到";
            console.warn(`[Save] ${what}。${how} "${b.key}"：`, cause);
            if (b.removed && b.removed.length > 0) console.warn("[Save] 备份超过上限，删除了最旧的：", b.removed.join("、"));
        } else {
            console.warn(`[Save] ${what}，而且备份失败（${b.error}）。本次不自动保存，原存档保持不变：`, cause);
        }
        return b;
    }

    /** 处理保存请求：紧急的立即保存；其余按节流合并 */
    private request(reason: string) {
        this.checkTicked();
        if (URGENT_SAVE_REASONS.indexOf(reason) >= 0) {
            this.pending = false;
            // 60 秒定时重新计时：回到前台后不会马上再存一份几乎一样的（2.4 第 3 次复核）
            this.nextAuto = this.elapsed + AUTOSAVE_MS;
            this.saveNow(reason);
            return;
        }
        if (this.pending) return;  // 已经有一次待补存，合并
        // elapsed 单调递增，所以等待时间一定在 [−∞, SAVE_THROTTLE_MS] 内；≤ 0 时立即保存
        const due = this.lastStart + SAVE_THROTTLE_MS;
        if (this.elapsed + DUE_EPSILON_MS >= due) {
            this.saveNow(reason);
            return;
        }
        this.pending = true;
        this.pendingAt = due;
        this.pendingReason = reason;
    }

    private saveNow(reason: string) {
        if (this.destroyed) return;
        const at = this.now();
        this.lastStart = this.elapsed;
        if (this._status.savingDisabled) {
            console.warn(`[Save] 跳过保存（${reason}）：原存档需要备份但备份失败，为避免覆盖不写入`);
            this.setStatus({ lastAttemptAt: at, lastResult: "notWritable", lastError: "原存档备份失败，已停止自动保存" });
            return;
        }
        let file: SaveFile;
        let bytes = 0;
        try {
            file = this.saves.collect();
            bytes = utf8Bytes(JSON.stringify(file));
        } catch (e) {
            console.warn(`[Save] 保存失败（${reason}）：收集存档时出错：`, e);
            this.setStatus({ lastAttemptAt: at, lastResult: "failed", lastError: `收集存档时出错：${e}` });
            return;
        }
        const oversize = bytes > SAVE_SIZE_WARN_BYTES;
        if (oversize) console.warn(`[Save] 存档大小 ${(bytes / KB).toFixed(1)} KB，超过 ${SAVE_SIZE_WARN_BYTES / KB} KB 的预算（设计 23 §6）`);
        const done = (ok: boolean, error: string | null) => {
            if (this.destroyed) return;
            if (!ok) console.warn(`[Save] 保存失败（${reason}）：`, error);
            const notWritable = !ok && this.backend.writable === false;
            this.setStatus({
                lastAttemptAt: at,
                lastSavedAt: ok ? at : this._status.lastSavedAt,
                lastResult: ok ? "ok" : notWritable ? "notWritable" : "failed",
                lastError: ok ? null : error,
                lastBytes: bytes,
                oversize,
            });
        };
        let p: Promise<{ ok: boolean; error?: string }>;
        try {
            p = this.backend.save(SAVE_SLOT, file);
        } catch (e) {
            done(false, String(e));
            return;
        }
        p.then(r => done(r.ok, r.ok ? null : r.error || "未知原因"), e => done(false, String(e)));
    }
}
