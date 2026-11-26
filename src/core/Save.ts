/**
 * 存档（设计 17 §3、§5；实现计划 §2.3、§3.1 第 4、5 条）。
 *
 * - Persistent：每个有持久状态的系统实现它，并在 SaveManager 里注册。不注册的状态刷新页面即丢失。
 * - SaveFile：存档文件的结构。改 data 的结构必须写迁移函数并把 CURRENT_VERSION +1。
 * - SaveBackend：存储后端（本地 / 云 / 同步）。这里只实现 LocalBackend。
 * - SaveManager：收集、校验、迁移、应用。纯逻辑（不依赖 Laya，能在 Node 里测试），
 *   不负责定时保存和保存时机（设计 17 §4，0.3 / 2.4 接入）。
 *
 * 只有 LocalBackend 访问 Laya / localStorage。
 */

// ---------------- 接口 ----------------

/** 有持久状态的系统 */
export interface Persistent<T> {
    /** 在存档 data 里的键，全局唯一，如 "inventory" */
    readonly saveKey: string;
    /** 导出当前状态。必须是可以 JSON 序列化的纯数据 */
    serialize(): T;
    /** 恢复状态。undefined = 新存档（或旧存档里没有这个系统） */
    deserialize(data: T | undefined): void;
}

/** 存档 data：saveKey → 该系统 serialize() 的结果 */
export type SaveData = Record<string, unknown>;

/** 存档文件（设计 17 §3） */
export interface SaveFile {
    /** 存档结构版本，旧版本加载时按迁移表逐级升级 */
    version: number;
    /** 世界种子（WorldConfig.SEED）；和当前不一致时拒绝加载 */
    seed: number;
    /** 客户端保存时间（毫秒时间戳） */
    savedAt: number;
    /** 每次保存 +1，用来检测冲突 */
    revision: number;
    /** 累计游玩秒数（现实秒） */
    playTime: number;
    /** 各系统的数据 */
    data: SaveData;
    /** JSON.stringify(data) 的 FNV-1a 哈希（8 位十六进制），防损坏 */
    checksum: string;
}

/** 存档槽的摘要（读档界面用） */
export interface SaveMeta {
    slot: number;
    version: number;
    savedAt: number;
    revision: number;
    playTime: number;
}

/** 保存结果 */
export interface SaveResult {
    ok: boolean;
    /** 失败原因（中文，可直接显示） */
    error?: string;
}

/** 存储后端（设计 17 §5） */
export interface SaveBackend {
    /** 读取存档；槽为空返回 null；内容不是合法 JSON 或槽号无效时 reject */
    load(slot: number): Promise<SaveFile | null>;
    save(slot: number, file: SaveFile): Promise<SaveResult>;
    /** 所有非空且可解析的槽的摘要 */
    list(): Promise<SaveMeta[]>;
}

/** backup 的结果。ok 时 key 是备份写入的键；槽为空时 ok 为 true、key 为 null */
export interface BackupResult {
    ok: boolean;
    key: string | null;
    /** 失败原因（中文） */
    error?: string;
}

/** 当前存档结构版本 */
export const CURRENT_VERSION = 1;
/** 存档槽数量（设计 17 §5） */
export const SLOT_COUNT = 3;

/** 迁移函数：把版本 v 的 data 转换成版本 v+1 的 data（可以原地修改传入的对象） */
export type Migration = (data: SaveData) => SaveData;

/**
 * 迁移表：migrations[v] 把 v 版的 data 升到 v+1。
 * 版本 1 是第一个正式版本，之前没有发布过存档，所以表是空的。
 * 以后每次改结构：在这里加一条 migrations[旧版本]，并把 CURRENT_VERSION +1（实现计划 §3.1 第 5 条）。
 */
export const migrations: Record<number, Migration> = {};

// ---------------- 校验 ----------------

/** FNV-1a 32 位偏移基数 */
const FNV_OFFSET = 0x811c9dc5;
/** FNV-1a 32 位质数 */
const FNV_PRIME = 0x01000193;

/** FNV-1a 32 位字符串哈希，返回 8 位十六进制。按 UTF-16 码元计算，只用于防损坏，不防篡改 */
export function fnv1a(s: string): string {
    let h = FNV_OFFSET;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, FNV_PRIME);
    }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8);
}

/** 计算 data 的校验值 */
export function checksumOf(data: SaveData): string {
    return fnv1a(JSON.stringify(data));
}

// ---------------- SaveManager ----------------

/** check 的结果 */
export type CheckResult = { ok: true; data: SaveData } | { ok: false; error: string };

/** apply 的结果。warnings：个别系统 deserialize 抛异常时的说明（其他系统照常恢复） */
export type ApplyResult = { ok: true; warnings: string[] } | { ok: false; error: string };

export interface SaveManagerOptions {
    /** 迁移表，默认用本文件的 migrations（测试时可以注入） */
    migrations?: Record<number, Migration>;
    /** 当前版本，默认 CURRENT_VERSION（测试时可以注入） */
    version?: number;
    /** 取当前时间（毫秒），默认 Date.now（测试时可以注入） */
    now?: () => number;
}

/**
 * 存档管理：各系统 register 进来，collect 打包成 SaveFile，apply 校验并恢复。
 *
 * apply 的顺序：结构检查 → 校验值 → 种子 → 版本迁移 → 各系统 deserialize。
 * 前四步任何一步失败都不会调用任何 deserialize，游戏状态保持不变。
 */
export class SaveManager {
    /** 累计游玩秒数，由使用方每帧 addPlayTime(dt) */
    playTime = 0;
    /** 上一次 collect / apply 的修订号 */
    revision = 0;

    private readonly systems = new Map<string, Persistent<unknown>>();
    /** 存档里有、但当前没有注册的系统的数据：原样保留，下次保存时写回，避免丢数据 */
    private unknown: SaveData = {};
    private readonly migs: Record<number, Migration>;
    private readonly version: number;
    private readonly now: () => number;

    /** @param seed 当前世界种子（WorldConfig.SEED） */
    constructor(readonly seed: number, opts: SaveManagerOptions = {}) {
        this.migs = opts.migrations || migrations;
        this.version = opts.version === undefined ? CURRENT_VERSION : opts.version;
        this.now = opts.now || (() => Date.now());
    }

    /** 注册系统。saveKey 重复时抛异常（两个系统写同一个键一定是 bug） */
    register<T>(p: Persistent<T>): void {
        if (this.systems.has(p.saveKey)) throw new Error(`[Save] saveKey 重复：${p.saveKey}`);
        this.systems.set(p.saveKey, p as Persistent<unknown>);
    }

    /** 取消注册（系统销毁时） */
    unregister(saveKey: string): void {
        this.systems.delete(saveKey);
    }

    addPlayTime(dt: number): void {
        if (dt > 0 && isFinite(dt)) this.playTime += dt;
    }

    /**
     * 收集所有系统的状态，生成一个新的 SaveFile（revision +1）。
     * data 经过一次 JSON 往返：和活动对象完全脱钩，校验值也和写盘后读回的内容一致。
     */
    collect(): SaveFile {
        const raw: SaveData = {};
        for (const k in this.unknown) raw[k] = this.unknown[k];
        this.systems.forEach((p, k) => { raw[k] = p.serialize(); });
        const json = JSON.stringify(raw);
        this.revision++;
        return {
            version: this.version,
            seed: this.seed,
            savedAt: this.now(),
            revision: this.revision,
            playTime: this.playTime,
            data: JSON.parse(json),
            checksum: fnv1a(json),
        };
    }

    /** 校验并升级存档，不改动任何状态。成功时返回升级后的 data（深拷贝） */
    check(file: SaveFile): CheckResult {
        if (!file || typeof file !== "object" || !file.data || typeof file.data !== "object")
            return { ok: false, error: "存档格式错误" };
        if (typeof file.version !== "number" || file.version < 0 || file.version % 1 !== 0)
            return { ok: false, error: `存档版本号无效：${file.version}` };
        if (checksumOf(file.data) !== file.checksum)
            return { ok: false, error: "存档校验失败，文件可能已损坏" };
        if (file.seed !== this.seed)
            return { ok: false, error: `存档的世界种子（${file.seed}）和当前（${this.seed}）不一致，不能加载` };
        if (file.version > this.version)
            return { ok: false, error: `存档版本（${file.version}）比游戏版本（${this.version}）新，请更新游戏` };
        // 先深拷贝，迁移函数可以放心原地修改
        let data: SaveData = JSON.parse(JSON.stringify(file.data));
        for (let v = file.version; v < this.version; v++) {
            const m = this.migs[v];
            if (!m) return { ok: false, error: `缺少从版本 ${v} 到 ${v + 1} 的迁移` };
            try {
                data = m(data);
            } catch (e) {
                return { ok: false, error: `版本 ${v} → ${v + 1} 迁移失败：${e}` };
            }
            if (!data || typeof data !== "object") return { ok: false, error: `版本 ${v} → ${v + 1} 迁移结果无效` };
        }
        return { ok: true, data };
    }

    /** 校验、迁移，然后恢复全部已注册系统的状态 */
    apply(file: SaveFile): ApplyResult {
        const r = this.check(file);
        if (r.ok === false) return { ok: false, error: r.error };
        const data = r.data;
        const warnings: string[] = [];
        this.systems.forEach((p, k) => {
            try {
                p.deserialize(data[k]);
            } catch (e) {
                warnings.push(`系统 ${k} 恢复失败：${e}`);
                console.error(`[Save] ${k} deserialize 失败：`, e);
            }
        });
        this.unknown = {};
        for (const k in data) if (!this.systems.has(k)) this.unknown[k] = data[k];
        this.revision = typeof file.revision === "number" ? file.revision : 0;
        this.playTime = typeof file.playTime === "number" && file.playTime >= 0 ? file.playTime : 0;
        return { ok: true, warnings };
    }

    /**
     * 开始新存档：所有系统 deserialize(undefined)，清零游玩时间和修订号。
     * 和 apply 一样做异常隔离：一个系统抛异常不影响其他系统初始化，失败的系统记入返回的 warnings。
     */
    newGame(): string[] {
        this.unknown = {};
        this.revision = 0;
        this.playTime = 0;
        const warnings: string[] = [];
        this.systems.forEach((p, k) => {
            try {
                p.deserialize(undefined);
            } catch (e) {
                warnings.push(`系统 ${k} 初始化失败：${e}`);
                console.error(`[Save] ${k} deserialize(undefined) 失败：`, e);
            }
        });
        return warnings;
    }
}

// ---------------- LocalBackend ----------------

/** 键值存储（localStorage 的最小子集），方便替换和测试 */
export interface KVStore {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** 本地存档的键前缀，完整键为 "rpgmore.save.<槽号>" */
export const LOCAL_KEY_PREFIX = "rpgmore.save.";

/** 内存存储：localStorage 不可用时的降级（刷新页面即丢失） */
export class MemoryStore implements KVStore {
    private m = new Map<string, string>();
    getItem(key: string): string | null { return this.m.has(key) ? this.m.get(key) : null; }
    setItem(key: string, value: string): void { this.m.set(key, value); }
    removeItem(key: string): void { this.m.delete(key); }
}

/** 探测键：写入、读回、删除，用来判断存储是否可写 */
const PROBE_KEY = LOCAL_KEY_PREFIX + "probe";

/** 存储能否读：getItem 不抛异常即可读（隐私模式、存储被禁用时会抛） */
function canRead(s: KVStore): boolean {
    try {
        s.getItem(PROBE_KEY);
        return true;
    } catch (e) {
        return false;
    }
}

/** 存储能否写：写入探测键并读回。存储已满（QuotaExceededError）、只读、静默丢弃写入时都返回 false */
function canWrite(s: KVStore): boolean {
    try {
        s.setItem(PROBE_KEY, "1");
        const ok = s.getItem(PROBE_KEY) === "1";
        s.removeItem(PROBE_KEY);
        return ok;
    } catch (e) {
        return false;
    }
}

/**
 * 探测持久存储。这是 core/ 里唯一访问 Laya 全局的地方。
 *
 * 1. 浏览器 localStorage：只要能读就用它，即使写不进去（存储已满）。
 *    已满时如果因为写探测键失败就降级成内存，磁盘上已有的存档就读不到了，玩家看到的是"存档没了"。
 *    写不进去由 save() 返回 ok:false，UI 据 writable 提示。
 * 2. Laya.LocalStorage（Laya 会适配微信、抖音等小游戏平台）：排在后面，并且必须可写才用。
 *    原因：Laya 的 Storage 在初始化写探测键失败时（包括存储已满）把 support 置 false，之后 getItem 永远返回 null、
 *    setItem 静默丢弃；它的"能读"无法判断，排在前面会把已满的 localStorage 里的存档藏起来。
 */
function detectStore(): { store: KVStore; writable: boolean } | null {
    let ls: KVStore = null;
    try {
        ls = typeof localStorage !== "undefined" ? localStorage : null;
    } catch (e) {
        // 某些浏览器禁用存储时，访问 localStorage 本身就会抛异常
    }
    if (ls && canRead(ls)) return { store: ls, writable: canWrite(ls) };
    const laya: KVStore = typeof Laya !== "undefined" && Laya.LocalStorage ? Laya.LocalStorage : null;
    if (laya && canWrite(laya)) return { store: laya, writable: true };
    return null;
}

/** 本地存档后端（设计 17 §5）。超过 5 MB 改用 IndexedDB 的部分在 2.4 做 */
export class LocalBackend implements SaveBackend {
    private readonly store: KVStore;
    /** 是否降级成了内存存储（UI 可以据此提示"存档不会保留"） */
    readonly volatile: boolean;
    /**
     * 创建时探测到的存储是否可写（UI 可以据此提示"存储空间已满，无法保存"）。
     * 只是创建时的快照：之后空间变化以 save() 的返回值为准。内存存储总是可写。
     */
    readonly writable: boolean;

    /**
     * @param store 指定存储（测试用）；不传则自动探测，没有可读的存储时降级为内存
     */
    constructor(store?: KVStore) {
        const found = store ? { store, writable: canWrite(store) } : detectStore();
        this.volatile = !found;
        this.store = found ? found.store : new MemoryStore();
        this.writable = found ? found.writable : true;
        if (this.volatile) console.warn("[Save] localStorage 不可用，存档只保存在内存里，刷新页面会丢失");
        else if (!this.writable) console.warn("[Save] 本地存储已满或只读：能读取已有存档，但新的保存会失败");
    }

    private key(slot: number): string {
        return LOCAL_KEY_PREFIX + slot;
    }

    private validSlot(slot: number): boolean {
        return typeof slot === "number" && slot % 1 === 0 && slot >= 0 && slot < SLOT_COUNT;
    }

    load(slot: number): Promise<SaveFile | null> {
        if (!this.validSlot(slot)) return Promise.reject(new Error(`存档槽无效：${slot}`));
        try {
            const s = this.store.getItem(this.key(slot));
            return Promise.resolve(s ? JSON.parse(s) as SaveFile : null);
        } catch (e) {
            return Promise.reject(e);
        }
    }

    save(slot: number, file: SaveFile): Promise<SaveResult> {
        if (!this.validSlot(slot)) return Promise.resolve({ ok: false, error: `存档槽无效：${slot}` });
        try {
            const json = JSON.stringify(file);
            this.store.setItem(this.key(slot), json);
            // 读回比对：Laya.LocalStorage 写入失败时只打警告、不抛异常，不读回就会误报成功
            if (this.store.getItem(this.key(slot)) !== json)
                return Promise.resolve({ ok: false, error: "写入本地存储失败：读回的内容不一致（存储可能已满）" });
            return Promise.resolve({ ok: true });
        } catch (e) {
            // 最常见的是超出存储配额
            return Promise.resolve({ ok: false, error: `写入本地存储失败：${e}` });
        }
    }

    /**
     * 把槽里的原始内容（不解析，损坏的也照样）原样复制到 "<槽的键>.bak.<stamp>"，写后读回比对。
     * 存档无法加载、要退回新存档时，在第一次覆盖之前调用（0.3 复核后新增，不影响其他方法）。
     * @param stamp 备份键的后缀，默认当前毫秒时间戳
     */
    backup(slot: number, stamp: number = Date.now()): Promise<BackupResult> {
        if (!this.validSlot(slot)) return Promise.resolve({ ok: false, key: null, error: `存档槽无效：${slot}` });
        const key = `${this.key(slot)}.bak.${stamp}`;
        try {
            const raw = this.store.getItem(this.key(slot));
            if (raw === null) return Promise.resolve({ ok: true, key: null });
            this.store.setItem(key, raw);
            if (this.store.getItem(key) !== raw)
                return Promise.resolve({ ok: false, key: null, error: "写入备份失败：读回的内容不一致（存储可能已满）" });
            return Promise.resolve({ ok: true, key });
        } catch (e) {
            return Promise.resolve({ ok: false, key: null, error: `写入备份失败：${e}` });
        }
    }

    list(): Promise<SaveMeta[]> {
        const out: SaveMeta[] = [];
        for (let slot = 0; slot < SLOT_COUNT; slot++) {
            try {
                const s = this.store.getItem(this.key(slot));
                if (!s) continue;
                const f = JSON.parse(s) as SaveFile;
                out.push({ slot, version: f.version, savedAt: f.savedAt, revision: f.revision, playTime: f.playTime });
            } catch (e) {
                // 损坏的槽不列出；load 时会报错
            }
        }
        return Promise.resolve(out);
    }
}
