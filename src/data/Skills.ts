/**
 * 技能表和技能栏规则（任务 3.5；任务 5.6a 补齐 12 个主动技能）。
 * 来源：设计/04-技能天赋与元素.md §3.1（技能栏：三个槽按 1、5、15 级开放；脱战 5 秒后才能换技能）、§3.2（主动技能表 12 行）；
 * 设计/02-角色成长与数值.md §2（冷却缩减上限 40%，常量在 data/Balance.ts 的 MAX_COOLDOWN_REDUCTION）；计划修订 #95。
 *
 * 设计表里的数（解锁等级、冷却、倍率、支数、范围、持续时间）按原文转写；设计没写、实现需要的手感参数标"5.6a 定"。
 * 只放数据和查表函数，不依赖 Laya。技能逻辑（冷却、释放条件、各技能的效果）在 game/combat/Skills.ts。
 */

/** 技能 id（设计 04 §3.2 的 12 个主动技能） */
export type SkillId =
    | "scatter" | "backleap" | "pierce" | "trap" | "homing" | "rain"
    | "quake" | "decoy" | "burst" | "barrage" | "windwalk" | "eagleEye";

/**
 * 技能的效果类型（game/combat/Skills.ts 按它分派）：
 * - volley：瞬发射箭（扇形 arrows 支，可带后跃）——散射、后跃射击（阶段 3 的写法，不变）
 * - pierce：直线穿透箭——穿云箭
 * - trap：放陷阱——绊索陷阱
 * - homing：多支追踪箭——追魂箭
 * - rain：指定位置持续箭雨——箭雨
 * - quake：落点范围伤害并击飞——震地箭
 * - decoy：分身——影分身
 * - burst：引爆目标的元素状态——元素爆发
 * - barrage：一段时间内连射——连珠箭
 * - buff：给自己加持续增益——风行、鹰眼
 */
export type SkillKind = "volley" | "pierce" | "trap" | "homing" | "rain" | "quake" | "decoy" | "burst" | "barrage" | "buff";

/** 一个主动技能 */
export interface SkillDef {
    id: SkillId;
    /** 显示名 */
    name: string;
    /** 效果类型 */
    kind: SkillKind;
    /** 一句话说明（换技能面板显示；设计 04 §3.2"效果"列） */
    desc: string;
    /** 解锁等级（设计 04 §3.2"解锁等级"列） */
    unlockLevel: number;
    /** 基础冷却（秒），实际冷却 = 基础 × (1 − 冷却缩减)，冷却缩减上限 40% */
    cooldown: number;
    /** 每支箭 / 每次命中的伤害倍率（比例，0.8 = 80%），写进 ShotInfo.skillMul；没有伤害的技能为 0 */
    mul: number;
    /** 一次射出几支箭（箭雨是"几波"，连珠箭是"几连射"）；不射箭的技能为 0 */
    arrows: number;
    /** 箭分布的扇形总角度（度）；单支箭为 0 */
    spreadDeg: number;
    /** 后跃距离（米）；不位移的技能为 0 */
    leapDist: number;
    /**
     * 后跃用时（秒；匀速）。设计没有规定，是手感参数（3.5 自定）：8 米 0.4 秒 = 20 米/秒，比翻滚的 6 米 0.35 秒稍快。
     * 设计"跃起期间无敌"按整个后跃过程无敌处理（无敌时间 = leapTime）
     */
    leapTime: number;
    /** 射程（米）：穿云箭的直线距离 */
    range?: number;
    /** 半径（米）：箭雨、震地箭的范围 */
    radius?: number;
    /** 持续时间（秒）：箭雨、影分身、连珠箭、风行、鹰眼 */
    duration?: number;
    /** 定身时间（秒）：绊索陷阱 */
    rootTime?: number;
    /** 最多同时存在几个：绊索陷阱 */
    maxCount?: number;
    /** 每层元素状态加多少倍率（元素爆发：每层 +100% = 1） */
    perStack?: number;
    /** 分身模仿普攻的伤害比例（影分身 0.5） */
    mimicMul?: number;
    /** 移速加成（比例，风行 0.5 = +50%） */
    moveSpeed?: number;
    /** 翻滚不耗灵息（风行） */
    dodgeFree?: boolean;
    /** 暴击率加成（比例，鹰眼 0.3 = +30%） */
    critRate?: number;
    /** 射程加成（比例，鹰眼 0.5 = +50%） */
    rangeBonus?: number;
}

/** 主动技能表（设计 04 §3.2，按解锁等级排序） */
export const SKILLS: readonly SkillDef[] = [
    // 散射：前方 60° 扇形 5 支箭，每支 80%，冷却 6 秒，1 级解锁
    { id: "scatter", name: "散射", kind: "volley", desc: "前方 60° 扇形 5 支箭，每支 80%", unlockLevel: 1, cooldown: 6, mul: 0.8, arrows: 5, spreadDeg: 60, leapDist: 0, leapTime: 0 },
    // 后跃射击：向后跃 8 米并射一箭 200%，跃起期间无敌，冷却 8 秒，5 级解锁
    { id: "backleap", name: "后跃射击", kind: "volley", desc: "向后跃 8 米并射一箭 200%，跃起期间无敌", unlockLevel: 5, cooldown: 8, mul: 2, arrows: 1, spreadDeg: 0, leapDist: 8, leapTime: 0.4 },
    // 穿云箭：直线穿透 40 米，500%，必定穿透全部敌人，冷却 10 秒，10 级解锁
    { id: "pierce", name: "穿云箭", kind: "pierce", desc: "直线穿透 40 米，500%，穿透全部敌人", unlockLevel: 10, cooldown: 10, mul: 5, arrows: 1, spreadDeg: 0, leapDist: 0, leapTime: 0, range: 40 },
    // 绊索陷阱：放置陷阱，触发后 150% 并定身 2 秒，最多 2 个，冷却 12 秒，15 级解锁
    { id: "trap", name: "绊索陷阱", kind: "trap", desc: "放置陷阱，触发后 150% 并定身 2 秒；最多 2 个", unlockLevel: 15, cooldown: 12, mul: 1.5, arrows: 0, spreadDeg: 0, leapDist: 0, leapTime: 0, rootTime: 2, maxCount: 2 },
    // 追魂箭：3 支追踪箭，每支 150%，冷却 8 秒，20 级解锁
    { id: "homing", name: "追魂箭", kind: "homing", desc: "3 支追踪箭，每支 150%", unlockLevel: 20, cooldown: 8, mul: 1.5, arrows: 3, spreadDeg: 30, leapDist: 0, leapTime: 0 },
    // 箭雨：指定位置 6 米半径箭雨，持续 3 秒，12 × 60%，冷却 14 秒，25 级解锁
    { id: "rain", name: "箭雨", kind: "rain", desc: "目标处 6 米半径箭雨，3 秒内 12 × 60%", unlockLevel: 25, cooldown: 14, mul: 0.6, arrows: 12, spreadDeg: 0, leapDist: 0, leapTime: 0, radius: 6, duration: 3 },
    // 震地箭：落点 5 米击飞，300%，冷却 12 秒，30 级解锁
    { id: "quake", name: "震地箭", kind: "quake", desc: "落点 5 米内 300% 并击飞", unlockLevel: 30, cooldown: 12, mul: 3, arrows: 1, spreadDeg: 0, leapDist: 0, leapTime: 0, radius: 5 },
    // 影分身：留下一个分身 6 秒，吸引仇恨并以 50% 伤害模仿普攻，冷却 25 秒，35 级解锁
    { id: "decoy", name: "影分身", kind: "decoy", desc: "留下分身 6 秒，吸引仇恨，以 50% 伤害模仿普攻", unlockLevel: 35, cooldown: 25, mul: 0, arrows: 0, spreadDeg: 0, leapDist: 0, leapTime: 0, duration: 6, mimicMul: 0.5 },
    // 元素爆发：引爆目标身上的元素状态，400%，每层 +100%，冷却 18 秒，40 级解锁
    { id: "burst", name: "元素爆发", kind: "burst", desc: "引爆目标的元素状态，400%，每层 +100%", unlockLevel: 40, cooldown: 18, mul: 4, arrows: 0, spreadDeg: 0, leapDist: 0, leapTime: 0, perStack: 1 },
    // 连珠箭：1 秒内快速 6 连射，每支 120%，冷却 10 秒，45 级解锁
    { id: "barrage", name: "连珠箭", kind: "barrage", desc: "1 秒内 6 连射，每支 120%", unlockLevel: 45, cooldown: 10, mul: 1.2, arrows: 6, spreadDeg: 0, leapDist: 0, leapTime: 0, duration: 1 },
    // 风行：4 秒内移速 +50%，翻滚不耗灵息，冷却 16 秒，50 级解锁
    { id: "windwalk", name: "风行", kind: "buff", desc: "4 秒内移速 +50%，翻滚不耗灵息", unlockLevel: 50, cooldown: 16, mul: 0, arrows: 0, spreadDeg: 0, leapDist: 0, leapTime: 0, duration: 4, moveSpeed: 0.5, dodgeFree: true },
    // 鹰眼：8 秒内暴击率 +30%，射程 +50%，冷却 20 秒，55 级解锁
    { id: "eagleEye", name: "鹰眼", kind: "buff", desc: "8 秒内暴击率 +30%，射程 +50%", unlockLevel: 55, cooldown: 20, mul: 0, arrows: 0, spreadDeg: 0, leapDist: 0, leapTime: 0, duration: 8, critRate: 0.3, rangeBonus: 0.5 },
];

/** 三个技能槽各自的开放等级（设计 04 §3.1） */
export const SKILL_SLOT_LEVELS: readonly number[] = [1, 5, 15];

/** 各槽默认装的技能（计划修订 #95 ②：槽 1 散射，槽 2 后跃射击，槽 3 留空）。null = 空槽 */
export const DEFAULT_SLOT_SKILLS: readonly (SkillId | null)[] = ["scatter", "backleap", null];

/** 换技能要脱战多少秒（设计 04 §3.1"脱战 5 秒后"）。判定本身是 PlayerLife.outOfCombat（data/Life 的 OUT_OF_COMBAT_DELAY），这里只给面板提示用 */
export const SKILL_SWAP_OUT_OF_COMBAT = 5;

/** 技能栏的存档键（core/Save 的 Persistent.saveKey） */
export const SKILL_SAVE_KEY = "skills";

/** 没有自动瞄准目标时，技能的箭朝面向飞多远落地（米）。和普攻没有目标时一样（PlayerCombat.releaseArrow 的 20 米） */
export const SKILL_FALLBACK_RANGE = 20;

// ───────── 设计没写的手感参数（5.6a 定） ─────────

/** 穿云箭的飞行速度（米/秒；直线飞，不走抛物线）。40 米约 0.67 秒。5.6a 定 */
export const PIERCE_SPEED = 60;

/** 绊索陷阱：怪物进入这个距离（米，加上怪物的命中半径）就触发。5.6a 定 */
export const TRAP_TRIGGER_RADIUS = 1.5;
/** 绊索陷阱：触发时这个半径（米）内的怪都受伤并定身。5.6a 定 */
export const TRAP_EFFECT_RADIUS = 2.5;
/** 绊索陷阱：放下后多久没触发就消失（秒）。5.6a 定 */
export const TRAP_LIFETIME = 60;

/** 箭雨：没有目标时落在面前多远（米）。5.6a 定 */
export const RAIN_FALLBACK_DIST = 10;
/** 箭雨：每一波从空中落下几支表现用的箭（不造成伤害，伤害按波结算）。5.6a 定 */
export const RAIN_FX_ARROWS = 3;
/** 箭雨：表现用的箭从落点上方多高射下（米）。5.6a 定 */
export const RAIN_FX_HEIGHT = 14;

/** 震地箭：击飞按击退处理，把落点范围内的怪向外推多远（米）。5.6a 定 */
export const QUAKE_KNOCK_DIST = 3;
/** 震地箭：被击飞的怪在空中（不能移动）多久（秒），写进定身。5.6a 定 */
export const QUAKE_AIRBORNE = 0.8;

/** 影分身：分身射箭的离地高度（米，和主角的弓大致一样高）。5.6a 定 */
export const DECOY_MUZZLE_HEIGHT = 1.4;

/** 按 id 查技能；没有返回 undefined */
export function skillDef(id: string | null | undefined): SkillDef | undefined {
    if (!id) return undefined;
    for (const s of SKILLS) if (s.id === id) return s;
    return undefined;
}

/** 这个等级已经学会的技能（设计 04 §3.1：技能来自升级解锁），按解锁等级排序 */
export function learnedSkills(level: number): SkillDef[] {
    return SKILLS.filter(s => level >= s.unlockLevel);
}
