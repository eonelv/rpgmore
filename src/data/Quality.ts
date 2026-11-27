/**
 * 画质档位的同屏上限表（任务 1.10a）。
 * 来源：设计/23-性能预算.md §3（预警圈一行由计划修订 #57 补入）。档位本身由 core/Quality.ts 选出。
 *
 * 用法：`capsFor(quality.tier).damageText`。每次现读，不要在构造时缓存，以后设置里改档位能立即生效。
 * 不依赖 Laya（实现计划 §2.1）。
 */
import type { QualityTier } from "../core/Quality";

/** 一个档位的各项上限 */
export interface QualityCaps {
    /** 伤害数字（个）：超出时替换最老的（ui/DamageText） */
    readonly damageText: number;
    /** 掉落物光柱（个）：超出时最老的直接记入钱包（game/items/Loot） */
    readonly lootBeams: number;
    /** 地面预警圈（个）：超出时新的不画，攻击照常（world/Telegraph） */
    readonly telegraphs: number;
    /** 同时追击主角的怪物（只）：其余排队（game/actors/MonsterBrain 的 ChaseSlots） */
    readonly chasers: number;
    /** 活跃怪物（只，加载范围内活着的）：超出时远处的块先不生成（game/actors/MonsterManager） */
    readonly activeMonsters: number;
    /** 战斗粒子（个）：超出时新粒子不发（world/Projectiles 的 ParticlePool） */
    readonly particles: number;
}

/** 三档的上限（设计 23 §3） */
export const QUALITY_CAPS: Readonly<Record<QualityTier, QualityCaps>> = {
    high: { damageText: 40, lootBeams: 30, telegraphs: 16, chasers: 8, activeMonsters: 60, particles: 420 },
    mid: { damageText: 30, lootBeams: 20, telegraphs: 12, chasers: 8, activeMonsters: 40, particles: 300 },
    low: { damageText: 20, lootBeams: 12, telegraphs: 8, chasers: 6, activeMonsters: 25, particles: 160 },
};

/** 某一档的上限 */
export function capsFor(tier: QualityTier): QualityCaps {
    return QUALITY_CAPS[tier];
}
