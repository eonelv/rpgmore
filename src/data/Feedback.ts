/**
 * 命中反馈的数值：顿帧、子弹时间、镜头震动、受击闪白、击退、伤害数字。
 * 来源：设计/01-战斗系统.md §6（命中反馈表、伤害数字合并、玩家受击）、§5（极限闪避的子弹时间）、§12（对象池上限）；
 * 设计/23-性能预算.md §3（伤害数字同屏上限）。任务 1.3 新建。
 *
 * 设计只写了"弱 / 中""白色小字 / 黄色大字"的，具体数值由 1.3 定，标"1.3 定"，运行验收时按手感调。
 * 命中分三档（设计 01 §6 表格的三列）：normal = 普攻，crit = 暴击，heavy = 满蓄 / 击杀。
 *
 * 不依赖 Laya（实现计划 §2.1）。
 */

/** 命中档位：普攻 / 暴击 / 满蓄或击杀（设计 01 §6 表格的三列） */
export type HitTier = "normal" | "crit" | "heavy";

/** 一个档位的命中反馈 */
export interface HitTierFeedback {
    /** 顿帧时长（真实秒），0 = 无 */
    hitStop: number;
    /** 怪物受击闪白时长（秒） */
    flash: number;
    /** 击退距离（米） */
    knockback: number;
    /** 镜头震动强度（米，镜头位置的最大偏移），0 = 无 */
    shake: number;
    /** 镜头震动时长（秒） */
    shakeTime: number;
}

/** 镜头震动"弱"的强度（米）。设计 01 §6 只写"弱"，1.3 定 */
const SHAKE_WEAK = 0.12;
/** 镜头震动"中"的强度（米）。设计 01 §6 只写"中"，1.3 定 */
const SHAKE_MEDIUM = 0.3;

/** 三个档位的反馈表（设计 01 §6） */
export const HIT_FEEDBACK: Readonly<Record<HitTier, Readonly<HitTierFeedback>>> = {
    // 普攻：无顿帧、闪白 0.08 秒、击退 0.3 米、无震动（设计 01 §6）
    normal: { hitStop: 0, flash: 0.08, knockback: 0.3, shake: 0, shakeTime: 0 },
    // 暴击：顿帧 0.04 秒、闪白 0.12 秒、击退 0.6 米、弱震动（设计 01 §6）；震动时长 1.3 定
    crit: { hitStop: 0.04, flash: 0.12, knockback: 0.6, shake: SHAKE_WEAK, shakeTime: 0.15 },
    // 满蓄 / 击杀：顿帧 0.08 秒、闪白 0.12 秒、击退 3 米、中震动（设计 01 §6）；震动时长 1.3 定
    heavy: { hitStop: 0.08, flash: 0.12, knockback: 3, shake: SHAKE_MEDIUM, shakeTime: 0.25 },
};

/** 顿帧期间的时间倍率。设计 01 §6"命中时全局减速"，没给倍率；1.3 定为接近停住（完全为 0 时动画会像卡死） */
export const HIT_STOP_SCALE = 0.05;

/** 子弹时间：敌人的速度倍率（设计 01 §5"敌人 ×0.3 速度"） */
export const SLOW_MO_SCALE = 0.3;
/** 子弹时间时长（真实秒，设计 01 §5"1 秒子弹时间"） */
export const SLOW_MO_TIME = 1;

/** 主角受击时的镜头震动强度（米）。设计 01 §6"玩家受击"没写震动，1.3 定为比"弱"更轻 */
export const PLAYER_HURT_SHAKE = 0.08;
/** 主角受击时的镜头震动时长（秒），1.3 定 */
export const PLAYER_HURT_SHAKE_TIME = 0.12;

/** 镜头震动的抖动频率（次/秒）。1.3 定 */
export const SHAKE_FREQ = 30;
/** 镜头震动的最大强度（米）：多个震动叠加时不超过它，1.3 定 */
export const SHAKE_MAX = 0.5;

// ---- 伤害数字（设计 01 §6"伤害数字"一行和"伤害数字合并"、§12 对象池上限、设计 23 §3） ----

/** 一个档位的伤害数字样式 */
export interface DamageTextStyle {
    /** 颜色（CSS 颜色字符串） */
    color: string;
    /** 字号（像素） */
    fontSize: number;
    /** 描边宽度（像素） */
    stroke: number;
    /** 弹跳：出现时先放大到这个倍数再回到 1；1 = 不弹跳 */
    pop: number;
}

/** 三个档位的伤害数字样式：普攻白色小字、暴击黄色大字带弹跳、满蓄/击杀橙色大字（设计 01 §6）。具体颜色和字号 1.3 定 */
export const DAMAGE_TEXT_STYLE: Readonly<Record<HitTier, Readonly<DamageTextStyle>>> = {
    normal: { color: "#ffffff", fontSize: 26, stroke: 3, pop: 1 },
    crit: { color: "#ffd84a", fontSize: 40, stroke: 4, pop: 1.6 },
    heavy: { color: "#ff8a1e", fontSize: 44, stroke: 4, pop: 1.3 },
};

/** 同一目标多次伤害合并显示的时间窗口（秒，设计 01 §6"同一目标 0.2 秒内的多次伤害合并显示"） */
export const DAMAGE_MERGE_WINDOW = 0.2;
/** 合并时，目标位置和已有数字的距离小于它才算"同一目标"（米）。事件里没有怪物 id，只能按种类 + 位置判断，1.3 定 */
export const DAMAGE_MERGE_DIST = 1.5;
// 伤害数字的同屏上限按画质档位取（data/Quality 的 damageText：高 40 / 中 30 / 低 20，设计 01 §12、设计 23 §3；1.10a）。
// 超出时替换最老的
/** 伤害数字的寿命（真实秒），1.3 定 */
export const DAMAGE_TEXT_LIFE = 0.8;
/** 最后这段时间里淡出（秒），1.3 定 */
export const DAMAGE_TEXT_FADE = 0.3;
/** 寿命内向上飘的距离（像素），1.3 定 */
export const DAMAGE_TEXT_RISE = 60;
/** 弹跳持续时间（秒），1.3 定 */
export const DAMAGE_TEXT_POP_TIME = 0.15;
/** 数字出现在怪物位置上方多高（米），1.3 定 */
export const DAMAGE_TEXT_HEIGHT = 1.6;
/** 出现位置的水平随机偏移（像素），避免多个目标的数字完全重叠，1.3 定 */
export const DAMAGE_TEXT_JITTER = 14;
