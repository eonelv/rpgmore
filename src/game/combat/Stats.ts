/**
 * 角色属性（设计 02 §2、§3、§3.1）：玩家和怪物共用同一个 Stats 结构，伤害计算（Damage.ts）只认它。
 *
 * - playerStats()：按等级和装备系数算玩家属性。阶段 1 没有装备，默认用 data/Balance 的 STAGE1_GEAR（标准装），
 *   1 级 = 生命 300、攻击 32、防御 36。DEBUG 面板可以传任意装备系数（设计 02 §11）。
 * - monsterStats()：按怪物等级、档次和 UnitDef 的倍数算怪物属性。阶段 1 怪物固定 1 级（data/Units 的 STAGE1_MONSTER_LEVEL）。
 * - clampStats()：按设计 02 §2 的上限截断（暴击率 75%、攻速 +50%、移速 +20%、冷却缩减 40%、元素精通加成 +100%）。
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），只 import data/。
 */
import {
    BASE_CRIT_DMG, BASE_CRIT_RATE, BASE_STAMINA,
    MAX_ATTACK_SPEED_BONUS, MAX_COOLDOWN_REDUCTION, MAX_CRIT_RATE, MAX_MASTERY_BONUS, MAX_MOVE_SPEED_BONUS,
    MASTERY_PER_POINT, MONSTER_CRIT_RATE, MONSTER_DEF, MonsterTier, STAGE1_GEAR,
    baseAtk, baseDef, baseHp, monsterAtk, monsterHp,
} from "../../data/Balance";
import { STAGE1_MONSTER_LEVEL, UnitDef } from "../../data/Units";

/** 一个角色（玩家或怪物）的属性快照 */
export interface Stats {
    /** 等级（级） */
    level: number;
    /** 生命上限（点，取整） */
    maxHp: number;
    /** 攻击（点） */
    atk: number;
    /** 防御（点）；怪物为 0 */
    def: number;
    /** 暴击率（比例 0~1） */
    critRate: number;
    /** 暴击伤害（暴击系数，1.5 = 150%） */
    critDmg: number;
    /** 元素精通（点）；加成比例用 masteryBonus() 取，已按上限截断 */
    mastery: number;
    /** 攻击速度加成（比例，0.2 = +20%） */
    attackSpeed: number;
    /** 移动速度加成（比例） */
    moveSpeed: number;
    /** 灵息上限（点） */
    maxStamina: number;
    /** 冷却缩减（比例） */
    cdr: number;
}

/** 装备系数：攻击、生命、防御相对基础值的倍数（设计 02 §3） */
export interface GearMul {
    atk: number;
    hp: number;
    def: number;
}

/** 来自词条、天赋等的额外属性（阶段 1 没有来源，留给阶段 2 的装备和天赋）；数值直接加到对应属性上 */
export type StatBonus = Partial<Pick<Stats, "critRate" | "critDmg" | "mastery" | "attackSpeed" | "moveSpeed" | "maxStamina" | "cdr">>;

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

/** 按设计 02 §2 的上限截断，返回新对象。比例类属性同时截掉负数 */
export function clampStats(s: Stats): Stats {
    return {
        ...s,
        critRate: clamp(s.critRate, 0, MAX_CRIT_RATE),
        mastery: Math.max(0, s.mastery),
        attackSpeed: clamp(s.attackSpeed, 0, MAX_ATTACK_SPEED_BONUS),
        moveSpeed: clamp(s.moveSpeed, 0, MAX_MOVE_SPEED_BONUS),
        cdr: clamp(s.cdr, 0, MAX_COOLDOWN_REDUCTION),
    };
}

/** 元素精通加成（比例）：每点 +0.1%，上限 +100%（设计 02 §2） */
export function masteryBonus(s: Pick<Stats, "mastery">): number {
    return clamp(s.mastery * MASTERY_PER_POINT, 0, MAX_MASTERY_BONUS);
}

/**
 * 玩家属性（设计 02 §3）：攻击 = 基础攻击 × 装备系数，生命、防御同理；其余属性取 §2 的基础值，再加 bonus，最后截断。
 * gear 默认 STAGE1_GEAR（阶段 1 的标准装，原因见 data/Balance.ts）。
 */
export function playerStats(level: number, gear: GearMul = STAGE1_GEAR, bonus: StatBonus = {}): Stats {
    return clampStats({
        level,
        maxHp: Math.round(baseHp(level) * gear.hp),
        atk: baseAtk(level) * gear.atk,
        def: baseDef(level) * gear.def,
        critRate: BASE_CRIT_RATE + (bonus.critRate ?? 0),
        critDmg: BASE_CRIT_DMG + (bonus.critDmg ?? 0),
        mastery: bonus.mastery ?? 0,
        attackSpeed: bonus.attackSpeed ?? 0,
        moveSpeed: bonus.moveSpeed ?? 0,
        maxStamina: BASE_STAMINA + (bonus.maxStamina ?? 0),
        cdr: bonus.cdr ?? 0,
    });
}

/**
 * 怪物属性（设计 02 §3.1、设计 09 §3）：生命 = 普通怪标准生命(L) × 档次倍数 × hpMul，攻击同理。
 * 怪物没有防御、不暴击（data/Balance 的 MONSTER_DEF、MONSTER_CRIT_RATE），没有灵息和攻速等加成。
 * level 默认 STAGE1_MONSTER_LEVEL（阶段 1 固定 1 级，区域等级在任务 3.1）。
 */
export function monsterStats(def: Pick<UnitDef, "hpMul" | "atkMul">, level: number = STAGE1_MONSTER_LEVEL, tier: MonsterTier = "normal"): Stats {
    return {
        level,
        maxHp: Math.round(monsterHp(level, tier) * def.hpMul),
        atk: monsterAtk(level, tier) * def.atkMul,
        def: MONSTER_DEF,
        critRate: MONSTER_CRIT_RATE,
        critDmg: BASE_CRIT_DMG,
        mastery: 0,
        attackSpeed: 0,
        moveSpeed: 0,
        maxStamina: 0,
        cdr: 0,
    };
}
