/**
 * 小游戏平台（微信 wx、抖音 tt）的存档存储（计划修订 #17，任务 2.4）。
 *
 * 为什么需要：小游戏没有全局 localStorage；Laya.LocalStorage 在存储已满时初始化即关闭（之后 getItem 永远返回 null），
 * 已有存档会读不到。所以直接用平台的同步存储接口 getStorageSync / setStorageSync / removeStorageSync。
 *
 * 做法：实现 KVStore（MiniGameStore），交给 core/Save 的 LocalBackend 使用，而不是另写一个 SaveBackend。
 * 理由：LocalBackend 已经有槽号检查、写后读回比对、可写探测（writable）、备份去重和上限、list 的容错，
 * 再写一份会出现两套逻辑；平台差异只在"怎么读写一个键"，正好是 KVStore 这一层。
 *
 * 平台接口和浏览器 localStorage 的差别，在 MiniGameStore 里抹平：
 * - 键不存在时 getStorageSync 返回 ""（不是 null）：转成 null。存档、备份、索引都不会存空字符串，所以不会误判。
 * - 超出上限（单个键 1 MB、总共 10 MB）时 setStorageSync 抛异常：原样抛出。
 *   LocalBackend 创建时的探测因此得到 writable = false，save() 返回 ok:false，和浏览器 localStorage 存满时一致。
 * - 读到的不是字符串（别的代码用对象写过同一个键）：当作没有（null）。本项目只写字符串。
 *
 * 平台检测只在 detectMiniGame 一个函数里，测试时传入假的全局对象。
 */
import { KVStore, LocalBackend } from "./Save";

/** 平台同步存储接口的最小子集（wx 和 tt 同名同签名） */
export interface MiniGameStorageApi {
    getStorageSync(key: string): unknown;
    setStorageSync(key: string, data: unknown): void;
    removeStorageSync(key: string): void;
    /**
     * 小游戏切到后台（wx.onHide / tt.onHide）。game/AutoSave 用它在切后台时立即保存（2.4 第 3 次复核）：
     * Laya 的微信、抖音适配器不派发 visibilitychange 和 pagehide。可选：检测平台时不要求有它
     */
    onHide?(cb: () => void): void;
    /** 移除 onHide 的监听。较旧的基础库可能没有 */
    offHide?(cb: () => void): void;
}

/** 检测到的小游戏平台 */
export interface MiniGamePlatform {
    /** "tt"（抖音）或 "wx"（微信） */
    name: "tt" | "wx";
    api: MiniGameStorageApi;
}

/** 查找平台全局对象的来源，默认是运行时的全局（测试时注入） */
export interface MiniGameGlobals {
    wx?: unknown;
    tt?: unknown;
}

declare const wx: unknown;
declare const tt: unknown;

/** 运行时全局里的 wx、tt（不存在时为 undefined；不用 globalThis，旧的小游戏基础库可能没有它） */
function runtimeGlobals(): MiniGameGlobals {
    return {
        wx: typeof wx !== "undefined" ? wx : undefined,
        tt: typeof tt !== "undefined" ? tt : undefined,
    };
}

function hasStorageApi(o: unknown): o is MiniGameStorageApi {
    const a = o as MiniGameStorageApi;
    return !!a && typeof a.getStorageSync === "function" && typeof a.setStorageSync === "function"
        && typeof a.removeStorageSync === "function";
}

/**
 * 检测小游戏平台。先查 tt 再查 wx：抖音的适配层可能把 wx 指向 tt，反过来微信里没有 tt。
 * 浏览器（包括 LayaAir IDE 预览）里两者都没有，返回 null。
 * @param g 全局对象，默认取运行时的 wx、tt
 */
export function detectMiniGame(g: MiniGameGlobals = runtimeGlobals()): MiniGamePlatform | null {
    if (hasStorageApi(g.tt)) return { name: "tt", api: g.tt };
    if (hasStorageApi(g.wx)) return { name: "wx", api: g.wx };
    return null;
}

/** 用小游戏同步存储接口实现的 KVStore */
export class MiniGameStore implements KVStore {
    constructor(private readonly api: MiniGameStorageApi) { }

    getItem(key: string): string | null {
        const v = this.api.getStorageSync(key);
        return typeof v === "string" && v !== "" ? v : null;
    }

    setItem(key: string, value: string): void {
        this.api.setStorageSync(key, value);
    }

    removeItem(key: string): void {
        this.api.removeStorageSync(key);
    }
}

/**
 * 组装根用的后端选择：小游戏平台用 MiniGameStore + LocalBackend，其余（浏览器、IDE 预览）用 LocalBackend 自动探测。
 * @param account 账号（存档按账号分开，见 core/Save 的 LOCAL_KEY_PREFIX）；空串 = 旧格式的键
 * @param g 全局对象（测试用），默认取运行时的 wx、tt
 */
export function createSaveBackend(account = "", g?: MiniGameGlobals): LocalBackend {
    const p = detectMiniGame(g);
    if (!p) return new LocalBackend(undefined, account);
    console.log(`[Save] 小游戏平台（${p.name}），使用平台存储接口`);
    return new LocalBackend(new MiniGameStore(p.api), account);
}
