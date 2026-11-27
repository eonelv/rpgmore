/**
 * 画质档位（任务 1.10a，计划修订 #49）：高 / 中 / 低三档（设计 23 §1），决定各项同屏上限（数值表在 data/Quality.ts）。
 *
 * 怎么选档（阶段 1）：
 * 1. URL 参数 `?quality=high|mid|low`（调试、验收用，优先级最高）
 * 2. localStorage 的 `rpgmore.quality`（手动覆盖，刷新后仍生效）
 * 3. 设备：`Laya.Browser.onMobile` 为真 → 中档，否则高档
 * 无效的值忽略，继续看下一项。设计 23 §1 的"按 GPU 型号和 3 秒测速自动选择"以后做（见 docs/进度/1.10a.md 已知问题）。
 *
 * 读档位的一方用 `quality.tier`（每次现读，不缓存），测试用 `quality.set(tier)` 注入，用完 `quality.reset()`。
 * core 不 import data/（实现计划 §2.1），所以这里只有档位，不含上限数值。
 * 环境读取都有 typeof 判断：Node 测试里没有 Laya、location、localStorage，按"非手机"选高档。
 */
import { registerReadout } from "./Debug";

/** 画质档位 */
export type QualityTier = "high" | "mid" | "low";

/** 全部档位，从高到低 */
export const QUALITY_TIERS: readonly QualityTier[] = ["high", "mid", "low"];

/** URL 参数名 */
export const QUALITY_URL_PARAM = "quality";
/** localStorage 键名 */
export const QUALITY_STORAGE_KEY = "rpgmore.quality";

/** 档位从哪里来（DEBUG 读数用） */
export type QualitySource = "url" | "storage" | "device" | "set";

/** 选档用到的环境（纯数据，方便测试） */
export interface QualityEnv {
    /** 是否手机（Laya.Browser.onMobile） */
    mobile: boolean;
    /** URL 参数 quality 的值，没有为 null */
    url: string | null;
    /** localStorage 里存的值，没有为 null */
    stored: string | null;
}

/** 字符串 → 档位；不认识的返回 null（大小写不敏感，前后空白忽略） */
export function parseTier(s: string | null | undefined): QualityTier | null {
    if (typeof s !== "string") return null;
    const t = s.trim().toLowerCase();
    return (QUALITY_TIERS as readonly string[]).indexOf(t) >= 0 ? t as QualityTier : null;
}

/** 按优先级选档：URL > localStorage > 设备（手机中档，其他高档） */
export function chooseTier(env: QualityEnv): { tier: QualityTier; source: QualitySource } {
    const u = parseTier(env.url);
    if (u) return { tier: u, source: "url" };
    const s = parseTier(env.stored);
    if (s) return { tier: s, source: "storage" };
    return { tier: env.mobile ? "mid" : "high", source: "device" };
}

/** 读当前运行环境。任何一项读不到（小游戏平台、Node、禁用存储）都按没有处理 */
export function readEnv(): QualityEnv {
    let mobile = false, url: string | null = null, stored: string | null = null;
    try {
        mobile = typeof Laya !== "undefined" && !!Laya.Browser && Laya.Browser.onMobile === true;
    } catch (e) { mobile = false; }
    try {
        if (typeof location !== "undefined" && typeof URLSearchParams !== "undefined" && location.search) {
            url = new URLSearchParams(location.search).get(QUALITY_URL_PARAM);
        }
    } catch (e) { url = null; }
    try {
        if (typeof localStorage !== "undefined") stored = localStorage.getItem(QUALITY_STORAGE_KEY);
    } catch (e) { stored = null; }
    return { mobile, url, stored };
}

const SOURCE_NAME: Record<QualitySource, string> = { url: "URL 参数", storage: "localStorage", device: "设备", set: "代码设置" };
const TIER_NAME: Record<QualityTier, string> = { high: "高", mid: "中", low: "低" };

/** 当前档位。第一次读 tier 时才检测环境（这时 Laya 已经初始化） */
export class Quality {
    private _tier: QualityTier | null = null;
    private _source: QualitySource = "device";
    private unregister: (() => void) | null = null;

    constructor(private readonly env: () => QualityEnv = readEnv) { }

    get tier(): QualityTier {
        if (this._tier === null) this.detect();
        return this._tier;
    }

    get source(): QualitySource {
        if (this._tier === null) this.detect();
        return this._source;
    }

    /** 直接指定档位（测试注入；以后的设置界面也用它） */
    set(tier: QualityTier) {
        this._tier = tier;
        this._source = "set";
    }

    /** 丢掉已选的档位，下次读 tier 时重新检测 */
    reset() {
        this._tier = null;
    }

    /** 组装根启动时调用：立即检测并注册 DEBUG 读数。返回注销函数（只注册一次） */
    init(): () => void {
        this.detect();
        if (!this.unregister) {
            const un = registerReadout("画质", () => `${TIER_NAME[this.tier]}档（${SOURCE_NAME[this.source]}）`);
            this.unregister = () => { un(); this.unregister = null; };
        }
        return this.unregister;
    }

    private detect() {
        const r = chooseTier(this.env());
        this._tier = r.tier;
        this._source = r.source;
    }
}

/** 全局档位（各系统读它取上限） */
export const quality = new Quality();
