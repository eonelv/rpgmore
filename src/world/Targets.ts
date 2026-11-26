/**
 * 箭的目标接口。world/Projectiles.ts 的 ArrowManager 只认这两个接口，不 import game 层的怪物类，
 * 保证依赖方向 game → world（实现计划 §2.1，任务 0.2）。
 * 字段按 ArrowManager 实际读到的定，不多不少；game 层的 actors/Monster 实现 ArrowTarget，MonsterManager 实现 TargetSource。
 */
import { Vec2 } from "./PathFinder";

/** 箭能追踪、能射中的目标 */
export interface ArrowTarget {
    /** 水平位置（追踪时重新瞄准落点、命中判定都用它） */
    readonly pos: Vec2;
    /** 身体中心的高度（瞄准和命中判定用） */
    readonly centerY: number;
    /** 已经死了或被回收：追踪中的箭发现后改为按原抛物线飞 */
    readonly dead: boolean;
    /** 体型：命中半径 = size * 0.6 + 0.2（米）。沿用怪物表的 def.size，这样 Monster 和命中判定的代码都不用改 */
    readonly def: { readonly size: number };
}

/** 箭的目标集合 */
export interface TargetSource {
    /** 当前所有可以被射中的目标；命中判定按这个顺序遍历，同距离时后面的优先（和原来一致） */
    readonly targets: readonly ArrowTarget[];
    /**
     * 箭射中 target 时调用一次，造成 amount 点伤害。
     * target 一定来自 targets，所以实现方可以把参数写成自己的具体类型（方法参数双变）。
     */
    damage(target: ArrowTarget, amount: number): void;
}
