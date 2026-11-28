/**
 * 技能表和技能栏规则（任务 3.5）。
 * 来源：设计/04-技能天赋与元素.md §3.1（技能栏：三个槽按 1、5、15 级开放）、§3.2（主动技能表：散射、后跃射击两行）；
 * 设计/02-角色成长与数值.md §2（冷却缩减上限 40%，常量在 data/Balance.ts 的 MAX_COOLDOWN_REDUCTION）；计划修订 #95。
 *
 * 阶段 3 只填散射和后跃射击，其余 10 个主动技能和大招留给以后的阶段。只放数据和查表函数，不依赖 Laya。
 * 技能逻辑（冷却、释放条件、散射方向、后跃）在 game/combat/Skills.ts。
 */

/** 技能 id（阶段 3 只有两个） */
export type SkillId = "scatter" | "backleap";

/** 一个主动技能 */
export interface SkillDef {
    id: SkillId;
    /** 显示名 */
    name: string;
    /** 解锁等级（设计 04 §3.2"解锁等级"列） */
    unlockLevel: number;
    /** 基础冷却（秒），实际冷却 = 基础 × (1 − 冷却缩减)，冷却缩减上限 40% */
    cooldown: number;
    /** 每支箭的伤害倍率（比例，0.8 = 80%），写进 ShotInfo.skillMul */
    mul: number;
    /** 一次射出几支箭 */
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
}

/** 主动技能表（设计 04 §3.2） */
export const SKILLS: readonly SkillDef[] = [
    // 散射：前方 60° 扇形 5 支箭，每支 80%，冷却 6 秒，1 级解锁
    { id: "scatter", name: "散射", unlockLevel: 1, cooldown: 6, mul: 0.8, arrows: 5, spreadDeg: 60, leapDist: 0, leapTime: 0 },
    // 后跃射击：向后跃 8 米并射一箭 200%，跃起期间无敌，冷却 8 秒，5 级解锁
    { id: "backleap", name: "后跃射击", unlockLevel: 5, cooldown: 8, mul: 2, arrows: 1, spreadDeg: 0, leapDist: 8, leapTime: 0.4 },
];

/** 三个技能槽各自的开放等级（设计 04 §3.1） */
export const SKILL_SLOT_LEVELS: readonly number[] = [1, 5, 15];

/** 各槽默认装的技能（计划修订 #95 ②：槽 1 散射，槽 2 后跃射击，槽 3 留空）。null = 空槽 */
export const DEFAULT_SLOT_SKILLS: readonly (SkillId | null)[] = ["scatter", "backleap", null];

/** 没有自动瞄准目标时，技能的箭朝面向飞多远落地（米）。和普攻没有目标时一样（PlayerCombat.releaseArrow 的 20 米） */
export const SKILL_FALLBACK_RANGE = 20;

/** 按 id 查技能；没有返回 undefined */
export function skillDef(id: string | null | undefined): SkillDef | undefined {
    if (!id) return undefined;
    for (const s of SKILLS) if (s.id === id) return s;
    return undefined;
}
