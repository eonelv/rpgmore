/**
 * 天气状态（任务 4.2，设计 07 §4.3、§4.4）：按"区域 + 时间段"确定性抽取天气，不存档，只依赖游戏时间（GameClock.seconds）。
 *
 * 切段（变长段，设计 07 §4.2"每段 4~10 分钟"）：
 *   每个区域有自己的一条时间轴，第 j 条分界 b_j = j × MEAN + off_j，off_j = (hash2(区域, j, SEED+6310) × 2 − 1) × JITTER。
 *   MEAN = 420 秒、JITTER = 90 秒，所以第 j 段 [b_j, b_{j+1}) 的长度 = MEAN + off_{j+1} − off_j ∈ [240, 600]。
 *   查时间 t 落在哪段：j0 = floor(t / MEAN)，因为 |off| ≤ JITTER < MEAN，答案只可能是 j0 − 1、j0、j0 + 1，查两条分界就够，O(1)。
 *   第 j 段的天气 = 按区域主地貌的概率表（data/Weather 的 BIOME_WEATHER_ODDS）抽，随机数 hash2(区域, j, SEED+6300)。
 *   所以同一个区域、同一个游戏时间，任何时候算都一样（刷新页面、读档、休息跳时间都一致）；预报就是提前算后面几段。
 * 当前天气：current(x, z) 用主角所在位置的区域（world/Biome 的 areaOf，交界处按扭曲坐标里的分界线，取所在区域的主地貌）。
 * DEBUG"强制天气"（forced）只改 current / id，不改 at / forecast（预报照常是真实的天气）。
 *
 * 每帧 update(x, z)：算主角处的天气写到 id；和上一帧不同就回调 onWeatherChanged(id, prev, areaKey)。
 *   第一次 update 回调当前天气、prev 为 null（开局、读档后的初始状态，监听方据此不弹提示）。
 *   天气变化包括：本区域到了下一段、走进另一个天气不同的区域、读档 / 休息跳了时间、DEBUG 强制。
 * 玩法注入（不依赖 game/，组装根接）：weatherBonus、aggroMul、burnDurationMul、iceMul、moveSpeedMul，都按 id 现读。
 *
 * 计时只读注入的时钟（GameClock.seconds），不用 Laya.timer / Date.now；不依赖 Laya，可在 Node 里测试。
 */
import { registerReadout, registerToggle } from "../core/Debug";
import {
    ForecastEntry, WEATHER_FORECAST_SEGMENTS, WEATHER_IDS, WEATHER_SEGMENT_JITTER, WEATHER_SEGMENT_MEAN, WEATHER_STONE_INTERACT_RANGE,
    WeatherId, WeatherStoneInfo, aggroMulOf, burnDurationMulOf, forecastText, iceMulOf, minutesText, moveSpeedMulOf, pickWeather,
    weatherDef, weatherElementBonus,
} from "../data/Weather";
import { areaName } from "./Areas";
import { areaBoxWarped, areaOf, areaOfWarped, newAreaRef } from "./Biome";
import { hash2 } from "./Noise";
import { SEED } from "./WorldConfig";

/** 抽天气、切段用的种子偏移（和别处的 SEED + n 不重复） */
const PICK_SALT = 6300;
const CUT_SALT = 6310;

/** 时钟上这一层要用到的部分（GameClock 满足） */
export interface WeatherClock {
    readonly seconds: number;
}

/** 一段天气 */
export interface WeatherSegment {
    /** 段编号（按区域时间轴） */
    index: number;
    /** 开始、结束（游戏时钟秒，含开始不含结束） */
    start: number;
    end: number;
    id: WeatherId;
}

export function newSegment(): WeatherSegment {
    return { index: 0, start: 0, end: 0, id: "clear" };
}

/** 第 j 条分界（游戏时钟秒） */
export function segmentBoundary(areaKey: number, j: number): number {
    return j * WEATHER_SEGMENT_MEAN + (hash2(areaKey, j, SEED + CUT_SALT) * 2 - 1) * WEATHER_SEGMENT_JITTER;
}

/** 时间 t 在区域时间轴的第几段 */
export function segmentIndex(areaKey: number, t: number): number {
    const j = Math.floor(t / WEATHER_SEGMENT_MEAN);
    if (t < segmentBoundary(areaKey, j)) return j - 1;
    if (t >= segmentBoundary(areaKey, j + 1)) return j + 1;
    return j;
}

/** 区域编号 → 主地貌（编号的拆法和 world/Biome 的 areaKey 相反；按区域中心重新判定，结果缓存） */
const biomeCache = new Map<number, number>();
const tmpRef = newAreaRef(), keyRef = newAreaRef();
export function biomeOfKey(areaKey: number): number {
    let b = biomeCache.get(areaKey);
    if (b !== undefined) return b;
    const slot = areaKey % 16, rest = Math.floor(areaKey / 16);
    const ref = keyRef;
    ref.key = areaKey; ref.slot = slot; ref.ux = Math.floor(rest / 8192) - 4096; ref.uz = (rest % 8192) - 4096;
    const box = areaBoxWarped(ref);   // 每个新区域第一次查时建一个 4 元数组，之后走缓存
    areaOfWarped((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, tmpRef);
    b = tmpRef.key === areaKey ? tmpRef.biome : 0;
    if (biomeCache.size > 4096) biomeCache.clear();
    biomeCache.set(areaKey, b);
    return b;
}

/** 区域第 j 段的天气 */
export function weatherOfSegment(areaKey: number, j: number, biome = biomeOfKey(areaKey)): WeatherId {
    return pickWeather(biome, hash2(areaKey, j, SEED + PICK_SALT));
}

/** 区域在时间 t 的那一段，写到 out */
export function segmentAt(areaKey: number, t: number, out: WeatherSegment = newSegment()): WeatherSegment {
    const j = segmentIndex(areaKey, t);
    out.index = j;
    out.start = segmentBoundary(areaKey, j);
    out.end = segmentBoundary(areaKey, j + 1);
    out.id = weatherOfSegment(areaKey, j);
    return out;
}

/** 区域在时间 t 的天气（纯函数，确定性） */
export function weatherAt(areaKey: number, t: number): WeatherId {
    return weatherOfSegment(areaKey, segmentIndex(areaKey, t));
}

/** 离 (x, z) 最近、且在 range 米内的观天石；没有返回 null */
export function nearestStone(stones: readonly WeatherStoneInfo[], x: number, z: number,
    range = WEATHER_STONE_INTERACT_RANGE): WeatherStoneInfo | null {
    let best: WeatherStoneInfo | null = null, bd = range * range;
    for (const s of stones) {
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (d <= bd) { bd = d; best = s; }
    }
    return best;
}

/** 观天石预报（结构数据 + 文字） */
export interface StoneForecast {
    readonly areaKey: number;
    readonly areaName: string;
    readonly now: WeatherId;
    /** 当前这段还剩多少现实秒 */
    readonly nowLeft: number;
    readonly next: readonly ForecastEntry[];
    readonly text: string;
}

export class WeatherState {
    /** 主角处的天气（update 后有效；含 DEBUG 强制） */
    id: WeatherId = "clear";
    /** 主角所在区域的编号（update 后有效） */
    areaKey = 0;
    /** DEBUG：强制天气；null = 按区域和时间 */
    forced: WeatherId | null = null;
    /** 天气变化回调（组装根转 weatherChanged 事件）。第一次 update 时 prev 为 null */
    onWeatherChanged: ((id: WeatherId, prev: WeatherId | null, areaKey: number) => void) | null = null;

    private started = false;
    private ref = newAreaRef();
    private seg = newSegment();
    private unregister: (() => void)[] = [];

    // ── 玩法注入（按当前天气现读；箭头函数字段，只建一次） ──
    /** CombatRules.weatherBonus：元素增伤 */
    readonly weatherBonus = (element: string | undefined): number => weatherElementBonus(this.id, element);
    /** MonsterManager.aggroMul：仇恨距离倍数（雾 0.6） */
    readonly aggroMul = (): number => aggroMulOf(this.id);
    /** ElementStatus.burnDurationMul：燃烧持续时间倍数（雨、雷暴 0.5） */
    readonly burnDurationMul = (element: string): number => burnDurationMulOf(this.id, element);
    /** CellActions.iceMul：冰面持续时间倍数（雪 2） */
    readonly iceMul = (): number => iceMulOf(this.id);
    /** 主角移速倍数（暴风雪 0.85）：PlayerMovement 还没有注入点，见 docs/进度/4.2.md 集成说明 */
    readonly moveSpeedMul = (): number => moveSpeedMulOf(this.id);

    /** @param debug 是否注册 DEBUG 读数和"强制天气"开关（测试里可以关掉） */
    constructor(private clock: WeatherClock, debug = true) {
        if (debug) {
            this.unregister.push(registerReadout("天气", () => this.describe()));
            // 开关面板点一下 = 换到下一种强制天气（不强制 → 晴 → 多云 → … → 大风 → 不强制）
            this.unregister.push(registerToggle("强制天气（循环）", () => this.forced !== null, () => this.cycleForced()));
        }
    }

    /** 区域在时间 t 的天气（不看强制） */
    at(areaKey: number, t = this.clock.seconds): WeatherId {
        return weatherAt(areaKey, t);
    }

    /** (x, z) 处现在的天气（主角所在区域的主地貌；有强制时返回强制天气） */
    current(x: number, z: number): WeatherId {
        if (this.forced) return this.forced;
        return weatherAt(areaOf(x, z, this.ref).key, this.clock.seconds);
    }

    /** 区域接下来 n 段（不含当前段）的天气，startIn / endIn 是离现在的现实秒 */
    forecast(areaKey: number, n = WEATHER_FORECAST_SEGMENTS, t = this.clock.seconds): ForecastEntry[] {
        const j0 = segmentIndex(areaKey, t), biome = biomeOfKey(areaKey);
        const out: ForecastEntry[] = [];
        for (let k = 1; k <= n; k++) {
            const j = j0 + k;
            out.push({ id: weatherOfSegment(areaKey, j, biome), startIn: segmentBoundary(areaKey, j) - t, endIn: segmentBoundary(areaKey, j + 1) - t });
        }
        return out;
    }

    /** 观天石：(x, z) 所在区域的当前天气和接下来 3 段（真实天气，不看强制） */
    stoneForecast(x: number, z: number, n = WEATHER_FORECAST_SEGMENTS): StoneForecast {
        const key = areaOf(x, z, this.ref).key, name = areaName(this.ref), t = this.clock.seconds;
        const s = segmentAt(key, t, this.seg);
        const next = this.forecast(key, n, t);
        const nowLeft = s.end - t;
        return { areaKey: key, areaName: name, now: s.id, nowLeft, next, text: forecastText(name, s.id, nowLeft, next) };
    }

    /** 每帧调用（主角位置）：更新 id、areaKey，变化时回调 */
    update(x: number, z: number) {
        const key = areaOf(x, z, this.ref).key;
        const id = this.forced ?? weatherAt(key, this.clock.seconds);
        const prev = this.started ? this.id : null;
        this.areaKey = key;
        if (this.started && id === this.id) return;
        this.started = true;
        this.id = id;
        if (this.onWeatherChanged) this.onWeatherChanged(id, prev, key);
    }

    /** DEBUG：换到下一种强制天气 */
    cycleForced() {
        const i = this.forced === null ? -1 : WEATHER_IDS.indexOf(this.forced);
        this.forced = i + 1 < WEATHER_IDS.length ? WEATHER_IDS[i + 1] : null;
    }

    /** DEBUG 读数：当前天气、本段剩余、下一段 */
    describe(): string {
        const key = this.areaKey, t = this.clock.seconds;
        const s = segmentAt(key, t, this.seg);
        const left = Math.max(0, s.end - t), mm = Math.floor(left / 60), ss = Math.floor(left % 60);
        const next = weatherOfSegment(key, s.index + 1);
        const forced = this.forced ? `强制 ${weatherDef(this.forced).name}；实际 ` : "";
        return `${weatherDef(this.id).name}（${forced}${weatherDef(s.id).name}，还剩 ${mm}:${("0" + ss).slice(-2)}，${minutesText(left)}后 ${weatherDef(next).name}）`;
    }

    destroy() {
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }
}
