/**
 * 角色属性（设计 02 §2、§3、§3.1）：玩家和怪物共用同一个 Stats 结构，伤害计算（Damage.ts）只认它。
 *
 * - recalc()：按等级和身上的装备（game/items 的 ItemInstance）汇总玩家属性（任务 2.2）。游戏里主角的属性都从这里来。
 *   乘区的基数是"基础 + 装备主属性"：攻击 = (基础攻击 + Σ弓主属性) × (1 + Σ攻击%)，生命、防御同理（设计 02 §3）。
 *   装备栏为空时等于基础值 ×1（计划修订 #74 ②）。
 * - playerStats()：按等级和装备系数（倍数）算属性。gear 默认 ×1（裸装）。阶段 1 的默认"标准装"STAGE1_GEAR 已在 2.2 删除（计划修订 #82），
 *   需要标准装的地方（测试、DEBUG）显式传 { atk: 1.6, hp: 1.5, def: 2 }。
 * - monsterStats()：按怪物等级、档次和 UnitDef 的倍数算怪物属性。阶段 1 怪物固定 1 级（data/Units 的 STAGE1_MONSTER_LEVEL）。
 * - clampStats()：按设计 02 §2 的上限截断（暴击率 75%、攻速 +50%、移速 +20%、冷却缩减 40%、元素精通加成 +100%）。
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），只 import data/ 和 game/items/Item.ts 的纯函数与类型（不 import 具体类，计划修订 #28）。
 */
import {
    BASE_CRIT_DMG, BASE_CRIT_RATE, BASE_STAMINA,
    MAX_ATTACK_SPEED_BONUS, MAX_COOLDOWN_REDUCTION, MAX_CRIT_RATE, MAX_MASTERY_BONUS, MAX_MOVE_SPEED_BONUS,
    MASTERY_PER_POINT, MONSTER_CRIT_RATE, MONSTER_DEF, MonsterTier,
    baseAtk, baseDef, baseHp, monsterAtk, monsterHp,
} from "../../data/Balance";
import { STAGE1_MONSTER_LEVEL, UnitDef } from "../../data/Units";
import { PCT_DECIMALS, roundTo } from "../../data/Affixes";
import type { ItemInstance } from "../items/Item";
import { itemAffixTotals, itemMainStat } from "../items/Item";

/** 一个角色（玩家或怪物）的属性快照 */
export interface Stats {
    /** 等级（级） */
    level: number;
    /** 生命上限（点，取整） */
    maxHp: number;
    /** 攻击（点，取整） */
    atk: number;
    /** 防御（点，取整）；怪物为 0 */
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
    /**
     * 元素增伤、对精英/首领增伤（比例，来自装备词条，任务 2.2 加）。只有 recalc 填写；
     * CombatRules 的 gearBonus 读取（计划修订 #107：箭伤和元素附带伤害的增伤合计）。怪物和 playerStats 不填（视为 0）
     */
    fireDmg?: number;
    iceDmg?: number;
    thunderDmg?: number;
    windDmg?: number;
    eliteDmg?: number;
    /**
     * 怪物档次（计划修订 #107）：monsterStats 填写，"normal" / "elite" / 首领档次。
     * 主角的"对精英/首领增伤"（eliteDmg）按它判断；玩家属性不填
     */
    tier?: MonsterTier;
}

/** 主角当前属性的来源（CombatRules、PlayerLife 注入它；组装根用 recalc(等级, 装备) 实现） */
export type StatsSource = () => Readonly<Stats>;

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

/**
 * 把天赋的静态属性加成（game/combat/Talents.talentStatBonus 的结果）叠加到属性上，返回新对象并重新截断（任务 5.5）。
 * 只加 StatBonus 覆盖的比例/点数类字段（暴击率、暴击伤害、元素精通、攻速、移速、灵息上限、冷却缩减），
 * 不碰攻击、生命、防御的乘区（那些在 recalc 里按设计 02 §3 算）。装备的 recalc 结果作为基，这里叠加天赋。
 */
export function applyTalentBonus(s: Stats, bonus: StatBonus): Stats {
    return clampStats({
        ...s,
        critRate: s.critRate + (bonus.critRate ?? 0),
        critDmg: s.critDmg + (bonus.critDmg ?? 0),
        mastery: s.mastery + (bonus.mastery ?? 0),
        attackSpeed: s.attackSpeed + (bonus.attackSpeed ?? 0),
        moveSpeed: s.moveSpeed + (bonus.moveSpeed ?? 0),
        maxStamina: s.maxStamina + (bonus.maxStamina ?? 0),
        cdr: s.cdr + (bonus.cdr ?? 0),
    });
}

/** 元素精通加成（比例）：每点 +0.1%，上限 +100%（设计 02 §2） */
export function masteryBonus(s: Pick<Stats, "mastery">): number {
    return clamp(s.mastery * MASTERY_PER_POINT, 0, MAX_MASTERY_BONUS);
}

/** 裸装：攻击、生命、防御都是基础值 ×1 */
const NO_GEAR: GearMul = { atk: 1, hp: 1, def: 1 };

/**
 * 玩家属性（设计 02 §3）：攻击 = 基础攻击 × 装备系数，生命、防御同理；其余属性取 §2 的基础值，再加 bonus，最后截断。
 * gear 默认 ×1（裸装）。游戏里用 recalc；这里留给测试、数值模拟和 DEBUG 按倍数估算。
 */
export function playerStats(level: number, gear: GearMul = NO_GEAR, bonus: StatBonus = {}): Stats {
    return clampStats({
        level,
        maxHp: Math.round(baseHp(level) * gear.hp),
        atk: Math.round(baseAtk(level) * gear.atk),
        def: Math.round(baseDef(level) * gear.def),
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
 * 按等级和身上的装备汇总玩家属性（任务 2.2，设计 02 §2、§3，设计 03 §2、§4.1）：
 * - 攻击 = (基础攻击 + Σ主属性攻击) × (1 + Σ攻击%)；生命 = (基础生命 + Σ主属性生命) × (1 + Σ生命%)，取整；防御同理。
 *   乘区的基数含装备主属性（2.1 复核建议 6，已写进设计 02 §3）。
 * - 暴击率、暴击伤害 = 设计 02 §2 的基础 + 饰品主属性 + 词条；元素精通 = 饰品主属性 + 词条。
 * - 攻速、移速、冷却缩减 = 词条；灵息上限 = 基础 + 词条。
 * - 元素增伤（火、冰、雷、风）、对精英/首领增伤 = 词条，存进 Stats 的可选字段（CombatRules.gearBonus 读取，计划修订 #107）。
 * itemAffixTotals 的结果不能直接当 StatBonus 传给 playerStats（2.1 复核建议 1）：其中的 atkPct、hpPct、defPct
 * 和增伤会被静默丢掉，所以这里逐个字段处理。最后按设计 02 §2 的上限截断。
 * equipped 为空时等于 playerStats(level)（基础值 ×1）。不修改传入的装备。
 */
export function recalc(level: number, equipped: readonly ItemInstance[]): Stats {
    let atk = 0, hp = 0, def = 0, critRate = 0, critDmg = 0, mastery = 0;
    for (const it of equipped) {
        if (!it) continue;
        const m = itemMainStat(it);
        atk += m.atk; hp += m.hp; def += m.def;
        critRate += m.critRate; critDmg += m.critDmg; mastery += m.mastery;
    }
    const a = itemAffixTotals(equipped);
    return clampStats({
        level,
        maxHp: Math.round((baseHp(level) + hp) * (1 + a.hpPct)),
        atk: Math.round((baseAtk(level) + atk) * (1 + a.atkPct)),
        def: Math.round((baseDef(level) + def) * (1 + a.defPct)),
        critRate: roundTo(BASE_CRIT_RATE + critRate + a.critRate, PCT_DECIMALS),
        critDmg: roundTo(BASE_CRIT_DMG + critDmg + a.critDmg, PCT_DECIMALS),
        mastery: mastery + a.mastery,
        attackSpeed: a.attackSpeed,
        moveSpeed: a.moveSpeed,
        maxStamina: BASE_STAMINA + a.maxStamina,
        cdr: a.cdr,
        fireDmg: a.fireDmg,
        iceDmg: a.iceDmg,
        thunderDmg: a.thunderDmg,
        windDmg: a.windDmg,
        eliteDmg: a.eliteDmg,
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
        atk: Math.round(monsterAtk(level, tier) * def.atkMul),
        def: MONSTER_DEF,
        critRate: MONSTER_CRIT_RATE,
        critDmg: BASE_CRIT_DMG,
        mastery: 0,
        attackSpeed: 0,
        moveSpeed: 0,
        maxStamina: 0,
        cdr: 0,
        tier,
    };
}
