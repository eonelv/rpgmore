/**
 * 箭的数值：飞行时间、命中半径、穿透和重击判定、自动瞄准、移动目标预判、对象池。
 * 来源：设计/01-战斗系统.md §3（射程、自动瞄准优先级、60° 扇形、视线、一阶预判）、§4（蓄力穿透、满蓄、完美射击）；
 * 命中半径公式和飞行时间沿用原代码（world/Projectiles.ts，计划修订 #18 要求移到 data/）。任务 1.5 新建。
 *
 * 设计只写了规则、没给数字的（视线采样间隔、速度平滑、预判速度上限、池大小），由 1.5 定，标"1.5 定"。
 *
 * 不依赖 Laya（实现计划 §2.1）。
 */

/** 箭飞到落点的时间 = ARROW_T0 + 水平距离 / ARROW_T_PER（秒），距离越远抛得越高。沿用原代码 */
export const ARROW_T0 = 0.35;
/** 见 ARROW_T0（米/秒）。沿用原代码 */
export const ARROW_T_PER = 26;

/** 箭飞过水平距离 dist（米）要多少秒（抛物线的飞行时间，也是预判用的时间） */
export function arrowFlightTime(dist: number): number {
    return ARROW_T0 + dist / ARROW_T_PER;
}

/** 命中半径 = 体型 × HIT_RADIUS_PER_SIZE + HIT_RADIUS_BASE（米）。沿用原代码（计划修订 #18） */
export const HIT_RADIUS_PER_SIZE = 0.6;
/** 见 HIT_RADIUS_PER_SIZE（米） */
export const HIT_RADIUS_BASE = 0.2;

/** 目标没有提供 hitRadius 时，按体型算命中半径（米） */
export function hitRadiusOf(size: number): number {
    return size * HIT_RADIUS_PER_SIZE + HIT_RADIUS_BASE;
}

/**
 * 没有 DamageResolver 或没有 ShotInfo 时每箭的伤害（点）。沿用原代码的 ARROW_DAMAGE，
 * 只在 Game.ts 注入伤害公式之前起作用
 */
export const ARROW_FALLBACK_DAMAGE = 1;

/**
 * 蓄力达到这个时间算满蓄（秒），满蓄的箭是"重击"（HitInfo.heavy）。设计 01 §4"≥ 1.0 秒（满蓄）"。
 * 应与 1.2 在 data/Player.ts 定义的满蓄时间相同
 */
export const HEAVY_CHARGE_TIME = 1.0;

/**
 * 完美射击的额外伤害倍数（×1.2，并且必定暴击），设计 01 §4。由 Game.ts 注入的 DamageResolver 使用
 * （乘到 skillMul 上、forceCrit = true）；如果 1.2 已经把它算进 ShotInfo.skillMul，resolver 就不要再乘
 */
export const PERFECT_SHOT_MUL = 1.2;

/** 自动瞄准的前方扇形：半角（弧度），设计 01 §3"正前方 60° 扇形"，即左右各 30° */
export const AIM_FRONT_HALF_ANGLE = Math.PI / 6;
/** 视线检查：沿射线每隔这么远采样一次地面高度（米），设计 01 §3"不隔着山体"，1.5 定 */
export const AIM_LOS_STEP = 4;

/** 估算目标速度时的平滑速率（1/秒）：越大越跟手、越容易被抖动带偏。1.5 定 */
export const LEAD_VEL_SMOOTH = 10;
/** 预判用的目标速度上限（米/秒）：击退、瞬移造成的速度尖峰不会把箭带偏太远。1.5 定 */
export const LEAD_MAX_SPEED = 20;

/** 箭的对象池最多保留多少支空闲的箭（支）。1.5 定 */
export const ARROW_POOL_MAX = 64;
