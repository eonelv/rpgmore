/**
 * 存档的读取和保存时机（0.3 的最小接入，完整版在 2.4，计划 §5 的 game/SaveManager.ts）：
 * - 启动时读槽 0：有存档就 apply；没有存档就 newGame。warnings 和错误都打到控制台。
 * - 存档存在但无法加载（解析失败、校验失败、种子不符、版本过新等）时，退回新存档之前先把原内容原样备份到
 *   "rpgmore.save.0.bak.<时间戳>"，警告里写明备份键；备份失败时本次会话不自动保存，原存档不会被覆盖。
 * - 读档完成后才开始保存：监听 saveRequested；每 60 秒、页面隐藏（pagehide、visibilitychange 变为 hidden）时 emit saveRequested。
 * - 保存失败时控制台警告（存储不可写的警告由 LocalBackend 创建时打印；HUD 提示在 2.4 做）。
 * 由 0.3 复核后从 Game.ts 移出。
 */
import { events } from "../core/GameEvents";
import { BackupResult, SaveBackend, SaveFile, SaveManager } from "../core/Save";
// 自动保存间隔 AUTOSAVE_MS 是玩法数值，0.4 移到 data/Balance.ts
import { AUTOSAVE_MS } from "../data/Balance";

/** 本地存档用的槽 */
const SAVE_SLOT = 0;

/** 能备份原始存档内容的后端（core/Save 的 LocalBackend 满足） */
export interface BackupBackend extends SaveBackend {
    backup(slot: number): Promise<BackupResult>;
}

export class AutoSave {
    /** 为 false 时不写存档：读档失败且备份也失败，写入会覆盖唯一一份原存档 */
    private writable = true;
    private started = false;
    private destroyed = false;
    private onPageHide = () => events.emit("saveRequested", { reason: "pagehide" });
    private onVisibility = () => {
        if (document.visibilityState === "hidden") events.emit("saveRequested", { reason: "visibilitychange" });
    };

    constructor(private saves: SaveManager, private backend: BackupBackend) { }

    /** 读档，然后开始监听保存时机。不抛异常；读档期间 destroy 了就不再注册任何监听和定时器 */
    async start() {
        await this.load();
        if (this.destroyed) return;
        this.started = true;
        events.on("saveRequested", this, e => this.save(e.reason));
        Laya.timer.loop(AUTOSAVE_MS, this, () => events.emit("saveRequested", { reason: "timer" }));
        if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("pagehide", this.onPageHide);
        if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", this.onVisibility);
    }

    destroy() {
        this.destroyed = true;
        if (!this.started) return;
        events.offAll(this);
        Laya.timer.clearAll(this);
        if (typeof window !== "undefined" && window.removeEventListener) window.removeEventListener("pagehide", this.onPageHide);
        if (typeof document !== "undefined" && document.removeEventListener) document.removeEventListener("visibilitychange", this.onVisibility);
    }

    private async load() {
        let file: SaveFile | null = null;
        let error: unknown = null;
        try {
            file = await this.backend.load(SAVE_SLOT);
        } catch (e) {
            error = e;
        }
        if (file) {
            const r = this.saves.apply(file);
            if (r.ok === true) {
                for (const w of r.warnings) console.warn("[Save]", w);
                return;
            }
            error = r.error;
        }
        // error 为 null：槽是空的，正常开新档；否则原存档存在但用不了，先备份再开新档
        if (error !== null) await this.backupBroken(error);
        for (const w of this.saves.newGame()) console.warn("[Save]", w);
    }

    /** 把无法加载的原存档备份起来；备份失败就停止自动保存，保证原存档不被覆盖 */
    private async backupBroken(error: unknown) {
        let b: BackupResult;
        try {
            b = await this.backend.backup(SAVE_SLOT);
        } catch (e) {
            b = { ok: false, key: null, error: String(e) };
        }
        if (b.ok) {
            console.warn(`[Save] 存档无法加载，开始新存档。原存档已备份到 "${b.key}"：`, error);
        } else {
            this.writable = false;
            console.warn(`[Save] 存档无法加载，而且备份失败（${b.error}）。本次不自动保存，原存档保持不变：`, error);
        }
    }

    private save(reason: string) {
        if (!this.writable) {
            console.warn(`[Save] 跳过保存（${reason}）：原存档无法加载且备份失败，为避免覆盖不写入`);
            return;
        }
        this.backend.save(SAVE_SLOT, this.saves.collect()).then(r => {
            if (!r.ok) console.warn(`[Save] 保存失败（${reason}）：`, r.error);
        }, e => console.warn(`[Save] 保存失败（${reason}）：`, e));
    }
}
