/**
 * 大招表（任务 5.7）。
 * 来源：设计/04-技能天赋与元素.md §3.3（四个大招的解锁等级和效果）、§3.1（大招槽 10 级开放）；
 * 设计/01-战斗系统.md §9（能量上限 100、获取方式、默认大招"万箭归宗"）。
 *
 * 只放数据和查表函数，不依赖 Laya，不 import game/。
 * 能量获取的数值（命中 +2 等）在 data/Player.ts 的 ULT_GAIN_*，累计在 game/combat/UltimateEnergy.ts（任务 1.2）。
 * 释放框架和效果结算在 game/combat/Ultimate.ts。
 */

/** 大招 id */
export type UltimateId = "arrowStorm" | "judgement" | "phoenix" | "absoluteZero";

/** 一个大招 */
export interface UltimateDef {
    id: UltimateId;
    /** 显示名 */
    name: string;
    /** 解锁等级（设计 04 §3.3"解锁"列）；大招槽本身另有开放等级 ULTIMATE_SLOT_LEVEL */
    unlockLevel: number;
    /** 效果说明（面板用） */
    desc: string;
}

/** 大招表（设计 04 §3.3，顺序按解锁等级） */
export const ULTIMATES: readonly UltimateDef[] = [
    { id: "arrowStorm", name: "万箭归宗", unlockLevel: 10, desc: "前方 20 米扇形箭雨 3 秒，总倍率 1500%" },
    { id: "judgement", name: "天罚", unlockLevel: 30, desc: "召唤 8 道落雷（带当前元素），每道 250%；雷暴天变为 16 道" },
    { id: "phoenix", name: "凤翔", unlockLevel: 40, desc: "化身火凤冲刺 30 米，路径上 800% 伤害并点燃；冲刺途中无敌" },
    { id: "absoluteZero", name: "绝对零度", unlockLevel: 50, desc: "12 米内冻结所有敌人 3 秒（首领减速 80%），解冻时 600% 伤害" },
];

/** 默认装备的大招（设计 01 §9：默认为"万箭归宗"） */
export const DEFAULT_ULTIMATE: UltimateId = "arrowStorm";

/** 大招槽的开放等级（设计 04 §3.1：大招槽在 10 级开放） */
export const ULTIMATE_SLOT_LEVEL = 10;

// ---------------- 万箭归宗（设计 04 §3.3"前方 20 米扇形箭雨 3 秒，总倍率 1500%"） ----------------

/** 扇形射程（米） */
export const ARROW_STORM_RANGE = 20;
/** 扇形总角度（度）。设计只写了"扇形"没写角度，取和散射一样的 60°（data/Skills 散射 spreadDeg，04 §3.2） */
export const ARROW_STORM_SPREAD_DEG = 60;
/** 持续（秒） */
export const ARROW_STORM_DURATION = 3;
/**
 * 箭数。设计只给了总倍率没给箭数；按箭雨的密度取 30 支（04 §3.2 箭雨是 6 米半径 12 支，
 * 20 米扇形覆盖约 2.5 倍面积，30 支密度相当），每支 50%，合计 1500%
 */
export const ARROW_STORM_ARROWS = 30;
/** 每支箭的倍率（比例，0.5 = 50%）；30 × 0.5 = 15 = 总倍率 1500% */
export const ARROW_STORM_ARROW_MUL = 0.5;

// ---------------- 天罚（设计 04 §3.3"召唤 8 道落雷（带当前元素），每道 250%；雷暴天变为 16 道"） ----------------

/** 普通天气的落雷数 */
export const JUDGEMENT_BOLTS = 8;
/** 雷暴天的落雷数 */
export const JUDGEMENT_BOLTS_STORM = 16;
/** 每道落雷的倍率（比例，2.5 = 250%） */
export const JUDGEMENT_BOLT_MUL = 2.5;
/**
 * 落雷的散布半径（米）。设计没写范围，取 12 米（和绝对零度同半径），以释放位置为圆心
 */
export const JUDGEMENT_RADIUS = 12;
/** 每道落雷的命中半径（米，加上目标的命中半径）。设计没写，5.7 接线定 2.5 米 */
export const JUDGEMENT_BOLT_HIT_RADIUS = 2.5;
/** 落雷之间的间隔（秒）：8 道依次落下，不在同一帧。设计没写，5.7 接线定 */
export const JUDGEMENT_BOLT_INTERVAL = 0.1;
/** 大招效果结束后继续暂停命中回能的秒数（等最后一支箭飞到）。5.7 接线定 */
export const ULTIMATE_ENERGY_PAUSE_TAIL = 1.5;

// ---------------- 凤翔（设计 04 §3.3"化身火凤冲刺 30 米，路径上 800% 伤害并点燃；冲刺途中无敌"） ----------------

/** 冲刺距离（米） */
export const PHOENIX_DASH_DIST = 30;
/**
 * 冲刺用时（秒；匀速）。设计没规定，是手感参数（5.7 自定）：30 米 0.6 秒 = 50 米/秒，
 * 比后跃射击的 8 米 0.4 秒（20 米/秒，data/Skills）更快，符合"化身火凤"
 */
export const PHOENIX_DASH_TIME = 0.6;
/** 路径上的伤害倍率（比例，8 = 800%） */
export const PHOENIX_MUL = 8;
/**
 * 路径的判定宽度（米，总宽）。设计没写，取 4 米（冲刺轨迹两侧各 2 米算"路径上"）
 */
export const PHOENIX_PATH_WIDTH = 4;

// ---------------- 绝对零度（设计 04 §3.3"12 米内冻结所有敌人 3 秒（首领减速 80%），解冻时 600% 伤害"） ----------------

/** 冻结范围半径（米） */
export const ABSOLUTE_ZERO_RADIUS = 12;
/** 冻结时长（秒） */
export const ABSOLUTE_ZERO_FREEZE = 3;
/** 首领的减速比例（0.8 = 减速 80%，即移速降到 20%） */
export const ABSOLUTE_ZERO_BOSS_SLOW = 0.8;
/** 解冻时的伤害倍率（比例，6 = 600%） */
export const ABSOLUTE_ZERO_THAW_MUL = 6;

/** 按 id 查大招；没有返回 undefined */
export function ultimateDef(id: string | null | undefined): UltimateDef | undefined {
    if (!id) return undefined;
    for (const u of ULTIMATES) if (u.id === id) return u;
    return undefined;
}
