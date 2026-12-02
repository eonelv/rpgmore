/**
 * 词条表：数值词条（设计 03 §4.1）和玩法词条（设计 03 §4.2，阶段 2 只有占位）。任务 2.1 新建。
 *
 * - 数值词条的取值范围按 60 级给出（设计 03 §4.1"以 60 级为准"）。低等级按 affixLevelMul(L) 线性缩放（2.1 定）：
 *     k(L) = 0.25 + 0.75 × (L − 1) / 59，1 级 0.25、60 级 1；60 级以上按 1（不再增长）。
 *   实际范围 = [min × k(L), max × k(L)]，再按 decimals 四舍五入（最少 1 个单位：1% 或 1 点）。原因见 docs/进度/2.1.md。
 * - 数值全部是整数：比例类保留整百分比（2 位小数，0.07 = 7%），点数类取整数。
 * - 比例类数值一律存比例（0.05 = +5%），点数类（元素精通、灵息上限）存点数。
 * - 每个部位能出哪些词条（2.1 定）：
 *   ① 和这件装备的主属性同一属性的词条不出（弓不出攻击%，衣服不出生命%、防御%，暴击率主属性的饰品不出暴击率词条，依此类推）；
 *   ② 攻速只出在武器和饰品（护身符、戒指）上，移速只出在衣服和饰品上（slots 字段）；其余词条每个部位都能出。
 * - 玩法词条：阶段 2 只定义结构和 4 个占位条目，效果在阶段 5 技能系统实现（implemented: false）。生成时能抽到，但没有效果。
 *
 * 词条 id 是存档的一部分，不要改名。只依赖 data/（实现计划 §2.1），不依赖 Laya。
 */
import { AFFIX_REF_LEVEL, ITEM_LEVEL_MIN, ItemSlot, MainStatKey } from "./Items";

// ───────────────────────── 数值词条 ─────────────────────────

/**
 * 词条加成的属性键。和 game/combat/Stats 的 StatBonus 同名的键（critRate、critDmg、mastery、attackSpeed、moveSpeed、maxStamina、cdr）
 * 直接加到对应属性；atkPct、hpPct、defPct 是乘区（攻击 × (1 + atkPct)）；元素增伤和对精英/首领增伤进伤害公式的"增伤合计"（设计 02 §4）
 */
export type AffixStat =
    | "atkPct" | "hpPct" | "defPct"
    | "critRate" | "critDmg" | "mastery"
    | "fireDmg" | "iceDmg" | "thunderDmg" | "windDmg"
    | "attackSpeed" | "moveSpeed" | "cdr" | "maxStamina"
    | "eliteDmg";

/** 全部属性键（固定顺序，汇总时用） */
export const AFFIX_STATS: readonly AffixStat[] = [
    "atkPct", "hpPct", "defPct", "critRate", "critDmg", "mastery",
    "fireDmg", "iceDmg", "thunderDmg", "windDmg",
    "attackSpeed", "moveSpeed", "cdr", "maxStamina", "eliteDmg",
];

/** 数值词条定义 */
export interface StatAffixDef {
    /** 词条 id，和表的键相同 */
    readonly id: string;
    /** 显示名 */
    readonly name: string;
    /** 加到哪个属性 */
    readonly stat: AffixStat;
    /** 60 级时的最小值（比例或点数） */
    readonly min: number;
    /** 60 级时的最大值 */
    readonly max: number;
    /** 四舍五入保留的小数位：比例 2 位（整百分比），点数 0 位 */
    readonly decimals: number;
    /** 能出在哪些部位 */
    readonly slots: readonly ItemSlot[];
    /** 和哪个主属性重复：装备主属性有这一项时不出这条词条 */
    readonly mainStat?: MainStatKey;
    /** 抽取权重（2.1 定：全部 1） */
    readonly weight: number;
}

const ALL: readonly ItemSlot[] = ["bow", "armor", "amulet", "ring"];
/** 比例类数值的小数位：2 位 = 整百分比（主属性的暴击率、暴击伤害也用它） */
export const PCT_DECIMALS = 2;
const PCT = PCT_DECIMALS;
/** 点数类词条的小数位 */
const PTS = 0;

/** 数值词条表（设计 03 §4.1，数值为 60 级） */
export const STAT_AFFIXES: Readonly<Record<string, StatAffixDef>> = {
    atkPct: { id: "atkPct", name: "攻击", stat: "atkPct", min: 0.05, max: 0.10, decimals: PCT, slots: ALL, mainStat: "atk", weight: 1 },
    hpPct: { id: "hpPct", name: "生命", stat: "hpPct", min: 0.05, max: 0.10, decimals: PCT, slots: ALL, mainStat: "hp", weight: 1 },
    defPct: { id: "defPct", name: "防御", stat: "defPct", min: 0.06, max: 0.12, decimals: PCT, slots: ALL, mainStat: "def", weight: 1 },
    critRate: { id: "critRate", name: "暴击率", stat: "critRate", min: 0.02, max: 0.05, decimals: PCT, slots: ALL, mainStat: "critRate", weight: 1 },
    critDmg: { id: "critDmg", name: "暴击伤害", stat: "critDmg", min: 0.06, max: 0.15, decimals: PCT, slots: ALL, mainStat: "critDmg", weight: 1 },
    mastery: { id: "mastery", name: "元素精通", stat: "mastery", min: 30, max: 80, decimals: PTS, slots: ALL, mainStat: "mastery", weight: 1 },
    fireDmg: { id: "fireDmg", name: "火伤", stat: "fireDmg", min: 0.06, max: 0.15, decimals: PCT, slots: ALL, weight: 1 },
    iceDmg: { id: "iceDmg", name: "冰伤", stat: "iceDmg", min: 0.06, max: 0.15, decimals: PCT, slots: ALL, weight: 1 },
    thunderDmg: { id: "thunderDmg", name: "雷伤", stat: "thunderDmg", min: 0.06, max: 0.15, decimals: PCT, slots: ALL, weight: 1 },
    windDmg: { id: "windDmg", name: "风伤", stat: "windDmg", min: 0.06, max: 0.15, decimals: PCT, slots: ALL, weight: 1 },
    attackSpeed: { id: "attackSpeed", name: "攻速", stat: "attackSpeed", min: 0.03, max: 0.06, decimals: PCT, slots: ["bow", "amulet", "ring"], weight: 1 },
    moveSpeed: { id: "moveSpeed", name: "移速", stat: "moveSpeed", min: 0.02, max: 0.04, decimals: PCT, slots: ["armor", "amulet", "ring"], weight: 1 },
    cdr: { id: "cdr", name: "冷却缩减", stat: "cdr", min: 0.03, max: 0.06, decimals: PCT, slots: ALL, weight: 1 },
    maxStamina: { id: "maxStamina", name: "灵息上限", stat: "maxStamina", min: 10, max: 25, decimals: PTS, slots: ALL, weight: 1 },
    eliteDmg: { id: "eliteDmg", name: "对精英/首领增伤", stat: "eliteDmg", min: 0.05, max: 0.12, decimals: PCT, slots: ALL, weight: 1 },
};

// ───────────────────────── 等级缩放 ─────────────────────────

/** 1 级时的缩放下限（2.1 定）：1 级词条 = 60 级的 25% */
export const AFFIX_LEVEL_FLOOR = 0.25;

/**
 * 词条数值的等级系数 k(L) = 0.25 + 0.75 × (L − 1) / (60 − 1)，截断到 [0.25, 1]（2.1 定，写入设计 03 §4.1）。
 * 非有限数按 1 级算
 */
export function affixLevelMul(level: number): number {
    if (!isFinite(level)) return AFFIX_LEVEL_FLOOR;
    const t = (level - ITEM_LEVEL_MIN) / (AFFIX_REF_LEVEL - ITEM_LEVEL_MIN);
    return Math.min(1, Math.max(AFFIX_LEVEL_FLOOR, AFFIX_LEVEL_FLOOR + (1 - AFFIX_LEVEL_FLOOR) * t));
}

/** 按小数位四舍五入 */
export function roundTo(v: number, decimals: number): number {
    const p = Math.pow(10, decimals);
    return Math.round(v * p) / p;
}

/** 词条值按小数位四舍五入，最少 1 个单位（1% 或 1 点），低等级的小词条不会变成 0 */
export function roundAffix(def: StatAffixDef, v: number): number {
    return Math.max(Math.pow(10, -def.decimals), roundTo(v, def.decimals));
}

/** 某词条在 level 级装备上的取值范围 [最小, 最大]（已四舍五入） */
export function affixRange(def: StatAffixDef, level: number): [number, number] {
    const k = affixLevelMul(level);
    return [roundAffix(def, def.min * k), roundAffix(def, def.max * k)];
}

/** 按 r ∈ [0,1) 在 level 级的范围内取值（已四舍五入，一定落在 affixRange 内） */
export function affixValueAt(def: StatAffixDef, level: number, r: number): number {
    const k = affixLevelMul(level);
    return roundAffix(def, (def.min + (def.max - def.min) * r) * k);
}

/**
 * 某部位、某组主属性下能出的数值词条 id（按表的顺序）。
 * mainStats：这件装备主属性的属性键（衣服是 hp、def 两项）
 */
export function statAffixPool(slot: ItemSlot, mainStats: readonly MainStatKey[]): string[] {
    return Object.keys(STAT_AFFIXES).filter((id) => {
        const d = STAT_AFFIXES[id];
        return d.slots.indexOf(slot) >= 0 && !(d.mainStat && mainStats.indexOf(d.mainStat) >= 0);
    });
}

/** 按 id 取数值词条；不存在返回 undefined */
export function statAffix(id: string): StatAffixDef | undefined {
    return Object.prototype.hasOwnProperty.call(STAT_AFFIXES, id) ? STAT_AFFIXES[id] : undefined;
}

// ───────────────────────── 玩法词条 ─────────────────────────

/** 玩法词条类别（设计 03 §4.2 的行） */
export type PlayAffixCategory = "attack" | "charge" | "dodge" | "skill" | "element" | "environment" | "explore";

/** 玩法词条定义。没有数值：效果由技能系统按 id 实现 */
export interface PlayAffixDef {
    readonly id: string;
    readonly name: string;
    /** 效果说明（显示用） */
    readonly desc: string;
    readonly category: PlayAffixCategory;
    readonly slots: readonly ItemSlot[];
    readonly weight: number;
    /** 效果是否已实现。阶段 2 全部 false：效果在阶段 5 技能系统实现 */
    readonly implemented: boolean;
}

/** 玩法词条表（阶段 2 占位，取自设计 03 §4.2 的示例；效果在阶段 5 技能系统实现） */
export const PLAY_AFFIXES: Readonly<Record<string, PlayAffixDef>> = {
    triShot: {
        id: "triShot", name: "三连", desc: "每第 5 次普攻射出 3 支箭", category: "attack",
        slots: ["bow"], weight: 1, implemented: false,
    },
    dodgeCrit: {
        id: "dodgeCrit", name: "伺机", desc: "翻滚后 2 秒内下一箭必定暴击", category: "dodge",
        slots: ALL, weight: 1, implemented: false,
    },
    stormThunder: {
        id: "stormThunder", name: "引雷", desc: "雨天雷伤 +25%", category: "environment",
        slots: ALL, weight: 1, implemented: false,
    },
    longGlide: {
        id: "longGlide", name: "御风", desc: "滑翔时间 +30%", category: "explore",
        slots: ["armor", "amulet", "ring"], weight: 1, implemented: false,
    },
};

/** 某部位能出的玩法词条 id（按表的顺序） */
export function playAffixPool(slot: ItemSlot): string[] {
    return Object.keys(PLAY_AFFIXES).filter((id) => PLAY_AFFIXES[id].slots.indexOf(slot) >= 0);
}

/** 按 id 取玩法词条；不存在返回 undefined */
export function playAffix(id: string): PlayAffixDef | undefined {
    return Object.prototype.hasOwnProperty.call(PLAY_AFFIXES, id) ? PLAY_AFFIXES[id] : undefined;
}
