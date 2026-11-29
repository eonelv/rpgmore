/**
 * 箭的目标接口。world/Projectiles.ts 的 ArrowManager 只认这些接口，不 import game 层的怪物类，
 * 保证依赖方向 game → world（实现计划 §2.1，任务 0.2）。
 * game 层的 actors/Monster 实现 ArrowTarget，MonsterManager 实现 TargetSource。
 *
 * 阶段 1 批次 B 开工前由规划者扩充（计划修订 #53）：ShotInfo、DamageResolver、ArrowTarget 的可选字段 id/stats/hitRadius、
 * TargetSource.damage 的可选参数 hit。新增的都是可选字段或可选参数，0.2 以来的调用方不用改。
 * - 1.2（玩家动作）：PlayerCombat 调用 ArrowManager.fire 时传 ShotInfo
 * - 1.4（怪物）：Monster 提供 id、stats；MonsterManager.damage 读 hit 里的 crit/heavy/dir，填进事件
 * - 阶段 3（计划修订 #93）：ShotInfo、HitInfo 加可选的 element、elementStacks（元素箭，3.4 填值和透传）
 * - 1.5（箭）：ArrowManager 按 ShotInfo 处理穿透，命中时调用 DamageResolver 算伤害，再把结果传给 TargetSource.damage；
 *   hitRadius 取代 def.size（计划修订 #18）
 */
import { Vec2 } from "./PathFinder";

/** 一支箭的射击参数（1.2 填写，1.5 使用） */
export interface ShotInfo {
    /** 蓄力时间（秒）。0 = 普攻 */
    charge: number;
    /** 完美射击（满蓄后 0.15 秒内放手，设计 01 §4） */
    perfect: boolean;
    /** 还能穿透几个目标。0 = 命中第一个就停；Infinity = 穿透全部（满蓄） */
    pierce: number;
    /** 技能倍率（普攻 1、蓄力 1.5~4，设计 01 §4） */
    skillMul: number;
    /** 重击：满蓄或完美射击（伤害数字、顿帧档位、击退 3 米用）。由 1.2 按蓄力时间给出，1.5 直接读（计划修订 #59） */
    heavy?: boolean;
    /** 蓄力射击（≥ 0.3 秒）：大招能量按"蓄力命中 +8"算（设计 01 §9，计划修订 #59） */
    charged?: boolean;
    /** 必定暴击（完美射击、极限闪避后的下一箭，设计 01 §4–5；计划修订 #59） */
    crit?: boolean;
    /**
     * 箭的元素（设计 04 §2.1；阶段 3 批次 A2 开工前由规划者加，计划修订 #93）。不填或 "none" 为无元素。
     * world 层只把它从 ShotInfo 原样带到 HitInfo，元素的含义在 game/combat（3.4）
     */
    element?: string;
    /** 叠几层元素状态（普通命中 1、满蓄命中 3，设计 04 §2.1）；不填按 1 */
    elementStacks?: number;
}

/**
 * 目标的战斗属性（结构上和 game/combat/Stats 的 Stats 兼容，world 层只声明用得到的字段）。
 * 1.5 把它原样交给 DamageResolver，world 层自己不读这些数值。
 */
export interface TargetStats {
    readonly level: number;
    readonly def: number;
    /** 怪物档次（计划修订 #107，"normal" / "elite" / 首领档次）：对精英/首领增伤用 */
    readonly tier?: string;
}

/** 一次命中的结果（DamageResolver 算出，交给 TargetSource.damage） */
export interface HitInfo {
    /** 实际伤害（整数，至少 1） */
    amount: number;
    /** 是否暴击 */
    crit: boolean;
    /** 满蓄或完美射击这一类"重击"（伤害数字、顿帧档位用） */
    heavy: boolean;
    /** 蓄力射击（≥ 0.3 秒），大招能量用（计划修订 #59） */
    charged: boolean;
    /** 箭的水平飞行方向（不必归一化），击退方向用 */
    dir: Vec2;
    /** 箭的元素（从 ShotInfo 带过来，计划修订 #93）；不填为无元素 */
    element?: string;
    /** 叠几层元素状态；不填按 1 */
    elementStacks?: number;
}

/**
 * 伤害计算（由组装根 Game.ts 用 game/combat/Damage 实现后注入 ArrowManager）。
 * world 层不 import game/，所以伤害公式通过这个接口进来。
 */
export type DamageResolver = (target: ArrowTarget, shot: ShotInfo) => { amount: number; crit: boolean };

/** 箭能追踪、能射中的目标 */
export interface ArrowTarget {
    /** 水平位置（追踪时重新瞄准落点、命中判定都用它） */
    readonly pos: Vec2;
    /** 身体中心的高度（瞄准和命中判定用） */
    readonly centerY: number;
    /** 已经死了或被回收：追踪中的箭发现后改为按原抛物线飞 */
    readonly dead: boolean;
    /** 体型：命中半径 = size * 0.6 + 0.2（米）。1.5 改为读 hitRadius 后删除（计划修订 #18） */
    readonly def: { readonly size: number };
    /** 命中半径（米）。1.4/1.5 提供；没有时按 def.size 计算 */
    readonly hitRadius?: number;
    /** 唯一编号（1.4 提供）：伤害数字合并、命中反馈找目标用 */
    readonly id?: number;
    /** 战斗属性（1.4 提供）：交给 DamageResolver */
    readonly stats?: TargetStats;
}

/** 箭的目标集合 */
export interface TargetSource {
    /** 当前所有可以被射中的目标；命中判定按这个顺序遍历，同距离时后面的优先（和原来一致） */
    readonly targets: readonly ArrowTarget[];
    /**
     * 箭射中 target 时调用一次，造成 amount 点伤害。hit 是这次命中的详细信息（1.5 之后提供）。
     * target 一定来自 targets，所以实现方可以把参数写成自己的具体类型（方法参数双变）。
     */
    damage(target: ArrowTarget, amount: number, hit?: HitInfo): void;
}
