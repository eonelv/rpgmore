/**
 * 游戏时间（设计 07 §3）：累计游戏时钟、时段、月相、跳过时间。存档保存，天气的确定性依赖它（设计 07 §4.3）。
 *
 * 内部只存一个数：从第 1 天 0:00 起累计的时钟秒数，单位是**现实秒**（advance(dt) 直接加 dt），
 * 游戏 1 小时 = 现实 60 秒。用现实秒存储，方便和帧时间、计时器直接比较，也不会有换算误差。
 *
 * 本类不负责光照和天气，只提供时间；时段切换的事件（timeOfDay）在后续阶段由使用方加。
 * 下面的常量 0.4 会搬到 data/。
 */
import { Persistent } from "./Save";

/** 一天的游戏小时数 */
export const HOURS_PER_DAY = 24;
/** 一个游戏日对应的现实秒数（24 分钟） */
export const REAL_SECONDS_PER_DAY = 24 * 60;
/** 一个游戏小时对应的现实秒数（60 秒） */
export const REAL_SECONDS_PER_HOUR = REAL_SECONDS_PER_DAY / HOURS_PER_DAY;
/** 一个游戏小时的游戏分钟数（只用于显示） */
const MINUTES_PER_HOUR = 60;
/** 新存档的开始时刻（游戏小时） */
export const START_HOUR = 7;
/** 清晨开始（游戏小时，含） */
export const DAWN_START = 5;
/** 白天开始（游戏小时，含） */
export const DAY_START = 8;
/** 黄昏开始（游戏小时，含） */
export const DUSK_START = 17;
/** 夜晚开始（游戏小时，含），持续到次日清晨开始 */
export const NIGHT_START = 19;
/** 月相周期（游戏天） */
export const MOON_CYCLE_DAYS = 8;
/** 满月对应的月相编号（0 = 新月） */
export const FULL_MOON_PHASE = 4;
/** 月相切换的时刻（游戏小时）：取正午，保证同一个夜晚（19:00–次日 5:00）跨过午夜时月相不变 */
export const MOON_CHANGE_HOUR = 12;

/** 时段：清晨 5–8 / 白天 8–17 / 黄昏 17–19 / 夜晚 19–5 */
export type DayPhase = "dawn" | "day" | "dusk" | "night";

/** 时段的名字（DEBUG 读数、主界面天气一行） */
export const PHASE_NAMES: Readonly<Record<DayPhase, string>> = { dawn: "清晨", day: "白天", dusk: "黄昏", night: "夜晚" };

/** 休息能跳到的时刻（设计 07 §3"跳到下一个清晨、正午、黄昏或午夜"，任务 4.1；休息的 UI 和交互在 4.5 家园） */
export type RestTarget = "dawn" | "noon" | "dusk" | "midnight";
/** 各休息时刻对应的游戏小时：清晨、黄昏取时段开始，正午 12:00，午夜 0:00 */
export const REST_HOURS: Readonly<Record<RestTarget, number>> = { dawn: DAWN_START, noon: 12, dusk: DUSK_START, midnight: 0 };

/** 由小时（0–24）得到时段 */
export function phaseOf(hour: number): DayPhase {
    if (hour >= DAWN_START && hour < DAY_START) return "dawn";
    if (hour >= DAY_START && hour < DUSK_START) return "day";
    if (hour >= DUSK_START && hour < NIGHT_START) return "dusk";
    return "night";
}

/** 存档内容 */
export interface GameClockSave {
    /** 从第 1 天 0:00 起累计的现实秒数 */
    seconds: number;
}

export class GameClock implements Persistent<GameClockSave> {
    readonly saveKey = "clock";
    /** 从第 1 天 0:00 起累计的现实秒数 */
    seconds = START_HOUR * REAL_SECONDS_PER_HOUR;

    /** 推进时间。dt 是现实秒；负数、NaN、Infinity 忽略（否则 seconds 变成 Infinity，hour 变 NaN） */
    advance(dt: number): void {
        if (dt > 0 && isFinite(dt)) this.seconds += dt;
    }

    /** 当前时刻，游戏小时 [0, HOURS_PER_DAY) 浮点 */
    get hour(): number {
        return (this.seconds % REAL_SECONDS_PER_DAY) / REAL_SECONDS_PER_HOUR;
    }

    /** 第几天，从 1 开始 */
    get day(): number {
        return Math.floor(this.seconds / REAL_SECONDS_PER_DAY) + 1;
    }

    /** 当前时段 */
    get phase(): DayPhase {
        return phaseOf(this.hour);
    }

    /** 月相 0–7（0 = 新月，FULL_MOON_PHASE = 满月），每天正午切换 */
    get moonPhase(): number {
        const n = Math.floor((this.seconds - MOON_CHANGE_HOUR * REAL_SECONDS_PER_HOUR) / REAL_SECONDS_PER_DAY);
        return ((n % MOON_CYCLE_DAYS) + MOON_CYCLE_DAYS) % MOON_CYCLE_DAYS;
    }

    /** 是否满月 */
    get fullMoon(): boolean {
        return this.moonPhase === FULL_MOON_PHASE;
    }

    /**
     * 跳到下一个 hour 时刻（休息用，设计 07 §3"跳过时间"）。
     * 正好处在该时刻时跳一整天（休息总要过去一段时间）。返回跳过的现实秒数。
     */
    skipTo(hour: number): number {
        // 非有限的参数（NaN、Infinity）直接忽略，否则 seconds 会变成 NaN（第 2 次复核建议 1）
        if (!isFinite(hour)) return 0;
        const target = (((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY) * REAL_SECONDS_PER_HOUR;
        const now = this.seconds % REAL_SECONDS_PER_DAY;
        let d = target - now;
        if (d <= 0) d += REAL_SECONDS_PER_DAY;
        this.seconds += d;
        return d;
    }

    /**
     * 休息：跳到下一个清晨、正午、黄昏或午夜（任务 4.1，复用 skipTo）。正好处在该时刻时跳一整天。返回跳过的现实秒数。
     * 不认识的参数返回 0、不改时间
     */
    skipToNext(target: RestTarget): number {
        const h = REST_HOURS[target];
        return h === undefined ? 0 : this.skipTo(h);
    }

    /** DEBUG 读数，例如 "第 3 天 07:30 清晨 月相 2" */
    describe(): string {
        const h = this.hour, hh = Math.floor(h), mm = Math.floor((h - hh) * MINUTES_PER_HOUR);
        const name = PHASE_NAMES;
        const pad = (n: number) => ("0" + n).slice(-2);
        return `第 ${this.day} 天 ${pad(hh)}:${pad(mm)} ${name[this.phase]} 月相 ${this.moonPhase}`;
    }

    serialize(): GameClockSave {
        return { seconds: this.seconds };
    }

    deserialize(data: GameClockSave | undefined): void {
        const s = data ? Number(data.seconds) : NaN;
        this.seconds = isFinite(s) && s >= 0 ? s : START_HOUR * REAL_SECONDS_PER_HOUR;
    }
}
