/**
 * 昼夜的数值（任务 4.1，设计 07 §3.1、§3.2）：各时段的光照系数、平行光（太阳、月亮）、夜晚主角身边的柔光、时段对战斗的影响。
 * 时段的划分和时长在 core/GameClock（清晨 5–8、白天 8–17、黄昏 17–19、夜晚 19–5）。
 *
 * 光照系数由 world/DayNight 按小时内插后注入 world/Weather（在地貌目标值上相乘，再经 SMOOTH_T 平滑）。
 * 白天的系数全是 1：白天的雾和环境光和 4.1 之前完全一样。
 *
 * 不依赖 Laya；只 import core/ 和 data/（实现计划 §2.1）。
 */
import type { DayPhase } from "../core/GameClock";
import type { MonsterTier } from "./Balance";
import { MAX_CRIT_RATE } from "./Balance";

// ───────── 光照（设计 07 §3.1） ─────────

/** 一个时段的雾和环境光系数 */
export interface PeriodLight {
    /** 环境光倍数 */
    readonly ambientMul: number;
    /** 雾色（也是背景色）的 RGB 倍数，结果超过 1 的截到 1 */
    readonly fogTint: readonly [number, number, number];
    /** 雾起始距离倍数（雾全白的距离随之变近） */
    readonly fogStartMul: number;
}

/**
 * 各时段的系数（设计 07 §3.1 表）。环境光倍数、夜晚雾起始 ×0.7 是设计值；
 * 雾色"偏粉 / 偏橙 / 偏深蓝"的具体倍数是本任务定的（设计没给数），画面上看着调。
 */
export const PERIOD_LIGHT: Readonly<Record<DayPhase, PeriodLight>> = {
    /** 清晨：偏粉（红稍加、绿稍减） */
    dawn: { ambientMul: 0.8, fogTint: [1.08, 0.92, 0.96], fogStartMul: 1 },
    /** 白天：原色（地貌表的值） */
    day: { ambientMul: 1, fogTint: [1, 1, 1], fogStartMul: 1 },
    /** 黄昏：偏橙 */
    dusk: { ambientMul: 0.75, fogTint: [1.1, 0.86, 0.68], fogStartMul: 1 },
    /** 夜晚：偏深蓝、变暗；雾起始距离 ×0.7 */
    night: { ambientMul: 0.35, fogTint: [0.26, 0.32, 0.55], fogStartMul: 0.7 },
};

/**
 * 时段交界的过渡时长（游戏小时）：交界前后各一半（0.5 小时 = 现实 30 秒）内按 smoothstep 从前一时段的系数过渡到后一时段。
 * 最短的时段（黄昏 2 小时）也远大于 1 小时，两段过渡不会重叠。
 */
export const PERIOD_BLEND_HOURS = 1;

/**
 * 中、低画质档不开主角身边的点光源（性能），夜晚环境光倍数改用这个值代替 0.35，保证能看清操作（偏离设计，见 docs/进度/4.1.md）。
 * 只替换夜晚这一项，清晨、白天、黄昏不变
 */
export const NIGHT_AMBIENT_NO_GLOW = 0.45;

// ───────── 平行光（设计 07 §3.1"平行光方向随时间旋转（白天），夜晚换成月光"） ─────────

/** 太阳升起、落下的时刻（游戏小时）：取清晨开始和夜晚开始，太阳在这段时间里从东走到西 */
export const SUN_RISE_HOUR = 5;
export const SUN_SET_HOUR = 19;
/** 太阳在升起、落下时的最低高度角（度）：贴着地平线照会把地形照成黑白条纹，留一点高度 */
export const SUN_MIN_ARC_DEG = 12;
/** 太阳轨道面相对地平面的倾角（度）：正午时太阳在正南方、高度角约为这个值 */
export const SUN_ARC_TILT_DEG = 60;

/** 一个时段的平行光：颜色是乘在场景原有光色（Scene.ls 的 Direction Light，0.6 灰）上的倍数；夜晚用 MOON_COLOR */
export interface PeriodSun {
    readonly tint: readonly [number, number, number];
    readonly intensity: number;
}

export const PERIOD_SUN: Readonly<Record<Exclude<DayPhase, "night">, PeriodSun>> = {
    dawn: { tint: [1, 0.86, 0.8], intensity: 0.8 },
    day: { tint: [1, 1, 1], intensity: 1 },
    dusk: { tint: [1, 0.78, 0.58], intensity: 0.8 },
};

/** 月光颜色（冷色，绝对值，不乘场景光色）和强度（设计 07 §3.1"强度 0.25"） */
export const MOON_COLOR: readonly [number, number, number] = [0.6, 0.7, 1];
export const MOON_INTENSITY = 0.25;
/**
 * 月光的照射方向（光线前进方向，世界坐标，+X 东、−Z 北，未归一化）：月亮在东南偏高处，光往西北、往下照。
 * 夜里月亮不动（设计只要求白天旋转）
 */
export const MOON_FORWARD: readonly [number, number, number] = [-0.35, -0.8, -0.5];

// ───────── 夜晚主角身边的柔光（设计 07 §3.1"主角身边有一圈 12 米的柔光"） ─────────

/** 柔光半径（米）：点光源的 range */
export const GLOW_RANGE = 12;
/** 点光源离地高度（米，相对主角身体中心） */
export const GLOW_HEIGHT = 2.5;
/** 点光源颜色（暖白）和夜晚满强度；过渡时按夜晚权重淡入淡出 */
export const GLOW_COLOR: readonly [number, number, number] = [1, 0.92, 0.78];
export const GLOW_INTENSITY = 0.9;

// ───────── 时段对战斗的影响（设计 07 §3.2） ─────────

/**
 * 夜晚普通怪攻击 +15%（设计 07 §3.2"普通怪攻击 +15%"）。
 * 只对 tier 为 normal 的怪生效：设计写的是"普通怪"，精英和首领不加（它们的攻击已经按档次放大，见 data/Balance 的 MONSTER_TIERS）
 */
export const NIGHT_MONSTER_ATK_BONUS = 0.15;
/** 黄昏主角暴击率 +5%（设计 07 §3.2"残阳"），加完不超过暴击率上限 MAX_CRIT_RATE */
export const DUSK_CRIT_BONUS = 0.05;

/** 怪物攻击倍数：夜晚的普通怪 1.15，其余 1。tier 没给时按普通怪 */
export function nightAtkMul(phase: DayPhase, tier: MonsterTier | undefined): number {
    return phase === "night" && (tier === undefined || tier === "normal") ? 1 + NIGHT_MONSTER_ATK_BONUS : 1;
}

/** 主角暴击率加成：黄昏 0.05，其余 0 */
export function duskCritBonus(phase: DayPhase): number {
    return phase === "dusk" ? DUSK_CRIT_BONUS : 0;
}

/** 加上时段暴击率加成后的暴击率（截到上限） */
export function critRateWith(critRate: number, bonus: number): number {
    return Math.min(MAX_CRIT_RATE, critRate + bonus);
}
