/**
 * 伤害计算（设计 02 §4、§4.1）。所有伤害（箭打怪、怪打玩家）都走 calc()。
 *
 * 伤害 = 攻击 × 技能倍率 × (1 + 增伤合计) × 暴击系数 × 元素系数 × 等级差系数 × (1 − 减伤) × 浮动，最少 1 点，浮动 ±5%。
 * 乘法、最少 1 点、减伤、等级差系数都复用 data/Balance.ts 的函数，这里只负责：从双方 Stats 取值、掷暴击和浮动、取整。
 *
 * 随机数由调用方传入（rand，返回 [0, 1)），本文件不调用 Math.random：测试可以固定随机数；
 * 游戏里伤害浮动和暴击属于纯表现（实现计划 §3.1 第 1 条），调用方传 Math.random 即可。
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4）。
 */
import { DAMAGE_VARIANCE, MIN_DAMAGE, damage, damageReduction, levelFactorMonsterHit, levelFactorPlayerHit } from "../../data/Balance";
import { Stats, masteryBonus } from "./Stats";

/** 谁打谁：决定用设计 02 §4.1 哪一列的等级差系数 */
export type HitSide = "playerHitsMonster" | "monsterHitsPlayer";

/** calc() 的输入 */
export interface DamageCalcInput {
    /** 攻击方属性（用 atk、level、critRate、critDmg、mastery） */
    attacker: Readonly<Stats>;
    /** 防御方：只读 level 和 def（放宽为这两个字段，世界层的箭目标只提供这两项；计划修订 #56） */
    defender: Readonly<Pick<Stats, "level" | "def">>;
    /** 谁打谁 */
    side: HitSide;
    /** 随机数源，返回 [0, 1)。每次 calc 先取一次判暴击，再取一次算浮动 */
    rand: () => number;
    /** 技能倍率，普攻 1（设计 01 §3"伤害倍率 100%"） */
    skillMul?: number;
    /** 增伤合计（各来源相加后的比例，0.3 = +30%），设计 02 §4 */
    bonus?: number;
    /** 是否元素伤害。是：元素系数 = (1 + 元素精通加成) × elementMul；否：1 */
    elemental?: boolean;
    /** 元素克制或抗性的倍数（设计 04，阶段 1 没有），只在 elemental 时生效，默认 1 */
    elementMul?: number;
    /** 强制暴击（例如以后的"满蓄必暴"）；true 时不掷暴击，但仍然消耗一次 rand，保证随机序列稳定 */
    forceCrit?: boolean;
}

/** calc() 的结果 */
export interface DamageResult {
    /** 实际伤害（整数，≥ 1），扣血用这个 */
    amount: number;
    /** 取整前的伤害（≥ 1），测试和调试用 */
    raw: number;
    /** 是否暴击（伤害数字分级、音效用） */
    crit: boolean;
    /** 用到的等级差系数 */
    levelFactor: number;
    /** 用到的减伤比例 */
    reduction: number;
    /** 用到的浮动系数（0.95~1.05） */
    variance: number;
}

/**
 * 等级差系数（设计 02 §4.1）：d = 怪物等级 − 玩家等级，按 side 取对应一列。
 * 玩家打怪时怪物是 defender，怪打玩家时怪物是 attacker。
 */
export function levelFactorOf(attacker: Readonly<Pick<Stats, "level">>, defender: Readonly<Pick<Stats, "level">>, side: HitSide): number {
    if (side === "playerHitsMonster") return levelFactorPlayerHit(defender.level - attacker.level);
    return levelFactorMonsterHit(attacker.level - defender.level);
}

/** 把 [0, 1) 的随机数映射到浮动系数 1 − 5% ~ 1 + 5%（rand = 0.5 时为 1） */
export function varianceOf(r: number): number {
    return 1 + (r * 2 - 1) * DAMAGE_VARIANCE;
}

/** 算一次伤害（设计 02 §4） */
export function calc(input: DamageCalcInput): DamageResult {
    const { attacker, defender, side, rand } = input;
    const critRoll = rand();
    const crit = input.forceCrit === true || critRoll < attacker.critRate;
    const variance = varianceOf(rand());
    const levelFactor = levelFactorOf(attacker, defender, side);
    // 怪物防御为 0（设计 02 §4.1"怪物没有防御"），此时减伤自然为 0
    const reduction = damageReduction(defender.def, attacker.level);
    const element = input.elemental ? (1 + masteryBonus(attacker)) * (input.elementMul ?? 1) : 1;
    const raw = damage({
        atk: attacker.atk,
        skillMul: input.skillMul ?? 1,
        bonus: input.bonus ?? 0,
        crit: crit ? attacker.critDmg : 1,
        element,
        levelFactor,
        reduction,
        variance,
    });
    return { amount: Math.max(MIN_DAMAGE, Math.round(raw)), raw, crit, levelFactor, reduction, variance };
}
