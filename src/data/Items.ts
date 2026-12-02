/**
 * 装备定义表：部位、品质、主属性基础值、装备模板、强化数值。
 * 来源：设计/03-装备与词条.md §2（部位与主属性）、§3（品质）、§5（强化）；设计/22-美术与音频.md §2.4（品质配色）。任务 2.1 新建。
 *
 * - 主属性数值 = 部位基础 × 等级系数 × 品质系数 × (1 + 强化等级 × 0.04)（设计 03 §2），计算在 game/items/Item.ts 的 itemMainStat，
 *   结果四舍五入成整数（比例取整百分比）。
 *   "等级系数"按 MAIN_STATS 每项的 scale 取：攻击、生命用 g(L)；衣服防御按设计 03 §2 写的 0.65 × 18 × L 线性；
 *   饰品三项（暴击率、暴击伤害、元素精通）不随等级（设计 03 §2，原因见 MainScale 的注释）。
 * - 部位 id、品质 id 是存档和图标文件名的一部分，不要改名（2.8 的占位图标按 icon_<部位>_<两位序号> 出图）。
 * - 强化操作（成功率、消耗）不在本任务，这里只放影响数据结构和主属性的数值。
 *
 * 只依赖 data/Balance（实现计划 §2.1），不依赖 Laya。
 */
import { BASE_DEF_PER_LEVEL, MAX_LEVEL } from "./Balance";

// ───────────────────────── 部位 ─────────────────────────

/**
 * 部位：武器（id 仍是 bow）、衣服、护身符、戒指（设计 03 §2）。
 * 原来的"饰品"拆成护身符、戒指两个部位，各占一个槽（每个部位一个"装备"按钮，和衣服一样）
 */
export type ItemSlot = "bow" | "armor" | "amulet" | "ring";

/** 部位定义 */
export interface SlotDef {
    readonly id: ItemSlot;
    /** 显示名 */
    readonly name: string;
    /** 装备栏里这个部位的槽数（每个部位 1 个） */
    readonly equipSlots: number;
    /** 这个部位可选的主属性组合（MAIN_OPTIONS 的 id）。只有一项时固定；护身符、戒指三选一（设计 03 §2） */
    readonly mainOptions: readonly MainOptionId[];
    /** 不指定部位生成时的抽取权重（2.1 定：武器、衣服、饰品相等；饰品拆成护身符、戒指后各占一半，饰品总掉率不变） */
    readonly dropWeight: number;
}

/** 部位表（顺序即 UI 和随机抽取的顺序） */
export const SLOTS: Readonly<Record<ItemSlot, SlotDef>> = {
    bow: { id: "bow", name: "武器", equipSlots: 1, mainOptions: ["atk"], dropWeight: 1 },
    armor: { id: "armor", name: "衣服", equipSlots: 1, mainOptions: ["hpDef"], dropWeight: 1 },
    amulet: { id: "amulet", name: "护身符", equipSlots: 1, mainOptions: ["critRate", "critDmg", "mastery"], dropWeight: 0.5 },
    ring: { id: "ring", name: "戒指", equipSlots: 1, mainOptions: ["critRate", "critDmg", "mastery"], dropWeight: 0.5 },
};

/** 全部部位 id（固定顺序） */
export const SLOT_IDS: readonly ItemSlot[] = ["bow", "armor", "amulet", "ring"];

// ───────────────────────── 主属性 ─────────────────────────

/** 主属性的属性键。atk、hp、def 是点数；critRate、critDmg 是比例（0.04 = 4%），mastery 是点数 */
export type MainStatKey = "atk" | "hp" | "def" | "critRate" | "critDmg" | "mastery";

/**
 * 主属性的等级系数：
 * - "g"：g(L) = 1.05^(L−1)（设计 02 §3），弓攻击、衣服生命。
 * - "perLevel"：× L，衣服防御（设计 03 §2 的 0.65 × 18 × L）。
 * - "none"：不随等级。饰品三项用它（2.1 定）：设计 03 §2 的公式按字面也乘 g(L)，但 g(60) = 17.79，
 *   4% 暴击率在 20 级就到 10%、60 级白装 71%，两件橙装 +15 远超上限 75%；比例类主属性不能乘指数成长。
 *   饰品随等级的成长由词条（按等级线性缩放，data/Affixes）提供。规划者已同意，设计 03 §2 已写明"饰品主属性不乘 g(L)"。
 */
export type MainScale = "g" | "perLevel" | "none";

/** 主属性的一项 */
export interface MainStatPart {
    readonly stat: MainStatKey;
    /** 部位基础值（设计 03 §2）；scale 为 perLevel 时是每级的值 */
    readonly base: number;
    readonly scale: MainScale;
}

/** 主属性组合 id：弓 atk；衣服 hpDef（生命和防御两项）；饰品 critRate / critDmg / mastery 三选一 */
export type MainOptionId = "atk" | "hpDef" | "critRate" | "critDmg" | "mastery";

/** 衣服防御的系数：0.65 × 基础防御每级值（18），设计 03 §2 */
export const ARMOR_DEF_RATIO = 0.65;

/** 主属性组合表（设计 03 §2 的部位基础） */
export const MAIN_OPTIONS: Readonly<Record<MainOptionId, readonly MainStatPart[]>> = {
    /** 弓攻击 7.7（设计 03 §2；规划者裁决：原 6，改为让蓝装 +5 攻击 ×1.6） */
    atk: [{ stat: "atk", base: 7.7, scale: "g" }],
    /** 衣服生命 64（原 60，改为让蓝装 +5 生命 ×1.5）；防御 0.65 × 18 × L */
    hpDef: [
        { stat: "hp", base: 64, scale: "g" },
        { stat: "def", base: ARMOR_DEF_RATIO * BASE_DEF_PER_LEVEL, scale: "perLevel" },
    ],
    /** 饰品暴击率 4% */
    critRate: [{ stat: "critRate", base: 0.04, scale: "none" }],
    /** 饰品暴击伤害 10% */
    critDmg: [{ stat: "critDmg", base: 0.10, scale: "none" }],
    /** 饰品元素精通 40 */
    mastery: [{ stat: "mastery", base: 40, scale: "none" }],
};

// ───────────────────────── 品质 ─────────────────────────

/** 品质 id（设计 03 §3）。和 2.8 的品质框文件名 frame_<品质> 一致 */
export type Quality = "white" | "green" | "blue" | "purple" | "orange";

/** 品质定义 */
export interface QualityDef {
    readonly id: Quality;
    /** 显示名 */
    readonly name: string;
    /** 品质色（设计 22 §2.4） */
    readonly color: string;
    /** 主属性系数（倍数） */
    readonly mainMul: number;
    /** 数值词条条数 */
    readonly statAffixes: number;
    /** 玩法词条条数 */
    readonly playAffixes: number;
    /** 是否带传说词条（设计 03 §3 橙装"1 + 传说词条"）。传说词条只能制作得到（设计 03 §9），随机生成不出，字段留给制作任务 */
    readonly legendary: boolean;
}

/** 品质表（设计 03 §3），按从低到高排列 */
export const QUALITIES: Readonly<Record<Quality, QualityDef>> = {
    white: { id: "white", name: "普通", color: "#E6E6E6", mainMul: 1.0, statAffixes: 0, playAffixes: 0, legendary: false },
    green: { id: "green", name: "优秀", color: "#5CCB5F", mainMul: 1.15, statAffixes: 1, playAffixes: 0, legendary: false },
    blue: { id: "blue", name: "精良", color: "#4AA3FF", mainMul: 1.3, statAffixes: 2, playAffixes: 0, legendary: false },
    purple: { id: "purple", name: "史诗", color: "#B36BFF", mainMul: 1.5, statAffixes: 2, playAffixes: 1, legendary: false },
    orange: { id: "orange", name: "传说", color: "#FF9A2E", mainMul: 1.75, statAffixes: 2, playAffixes: 1, legendary: true },
};

/** 品质从低到高的顺序 */
export const QUALITY_ORDER: readonly Quality[] = ["white", "green", "blue", "purple", "orange"];

// ───────────────────────── 等级 ─────────────────────────

/** 装备最低等级 */
export const ITEM_LEVEL_MIN = 1;
/**
 * 装备最高等级（只用来挡坏数据）。60 级后装备等级 = 怪物等级，随外圈层级提高（设计 03 §5、设计 02 §5：60 + 6 × (t−1)），
 * 取 300（外圈第 41 层），留足余量
 */
export const ITEM_LEVEL_MAX = 300;
/** 词条数值"以 60 级为准"的参照等级（设计 03 §4.1） */
export const AFFIX_REF_LEVEL = MAX_LEVEL;

// ───────────────────────── 强化（设计 03 §5） ─────────────────────────

/** 每级强化主属性 +4%（比例/级） */
export const ENHANCE_MAIN_PER_LEVEL = 0.04;
/** 强化上限 +15 */
export const ENHANCE_MAX = 15;
/** 强化到这些等级时随机提升一条数值词条 */
export const ENHANCE_AFFIX_MILESTONES: readonly number[] = [5, 10, 15];
/** 每次提升词条 +50%（比例，按词条的随机值计；同一条被提升 n 次 = 随机值 × (1 + 0.5n)） */
export const ENHANCE_AFFIX_BOOST = 0.5;

/** 强化到 enh 时已经过的词条提升次数（+5、+10、+15 各一次） */
export function enhanceBoostCount(enh: number): number {
    let n = 0;
    for (const m of ENHANCE_AFFIX_MILESTONES) if (enh >= m) n++;
    return n;
}

// ───────────────────────── 装备模板 ─────────────────────────

/**
 * 装备模板：名字、部位、图标。品质、等级、词条在生成时随机（game/items/ItemGen）。
 * 图标 id 规则：icon_<部位 id>_<两位序号>，例如 icon_bow_01；对应文件 assets/gen/icons/equip/icon_bow_01.png（任务 2.8）。
 * 同一部位的序号从 01 连续编号，新模板用下一个序号。
 */
export interface ItemTemplate {
    /** 模板 id，和表的键相同；存档里用它，不要改名 */
    readonly id: string;
    /** 显示名 */
    readonly name: string;
    readonly slot: ItemSlot;
    /** 图标 id（不带扩展名） */
    readonly icon: string;
}

/** 模板表（阶段 2：每个部位 2 个） */
export const ITEM_TEMPLATES: Readonly<Record<string, ItemTemplate>> = {
    bow_hunter: { id: "bow_hunter", name: "猎弓", slot: "bow", icon: "icon_bow_01" },
    bow_longwind: { id: "bow_longwind", name: "长风弓", slot: "bow", icon: "icon_bow_02" },
    armor_cloth: { id: "armor_cloth", name: "布衣", slot: "armor", icon: "icon_armor_01" },
    armor_leather: { id: "armor_leather", name: "皮甲", slot: "armor", icon: "icon_armor_02" },
    // 模板 id、图标沿用饰品拆分前的 trinket_*（存档里用模板 id）
    trinket_ring: { id: "trinket_ring", name: "铜戒", slot: "ring", icon: "icon_trinket_01" },
    trinket_charm: { id: "trinket_charm", name: "护身符", slot: "amulet", icon: "icon_trinket_02" },
};

/** 新开局送的白装模板（计划修订 #74 ②：弓 + 衣服各一件，同级白装），由 2.2 用 generateItem 生成 */
export const STARTER_TEMPLATES: readonly string[] = ["bow_hunter", "armor_cloth"];

/** 按 id 取模板；不存在返回 undefined */
export function itemTemplate(id: string): ItemTemplate | undefined {
    return Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, id) ? ITEM_TEMPLATES[id] : undefined;
}

/** 某部位的全部模板 id（按表的顺序） */
export function templatesOfSlot(slot: ItemSlot): string[] {
    return Object.keys(ITEM_TEMPLATES).filter((id) => ITEM_TEMPLATES[id].slot === slot);
}

/** 主属性的等级系数（见 MainScale）。gL 由调用方传入 g(L)，避免这里重复实现 */
export function mainScaleMul(scale: MainScale, level: number, gL: number): number {
    if (scale === "g") return gL;
    if (scale === "perLevel") return level;
    return 1;
}

/** 判断是否已知的品质 / 部位 / 主属性组合 */
export function isQuality(v: unknown): v is Quality {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(QUALITIES, v);
}
export function isSlot(v: unknown): v is ItemSlot {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(SLOTS, v);
}
export function isMainOption(v: unknown): v is MainOptionId {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(MAIN_OPTIONS, v);
}

// ───────────────────────── 背包 ─────────────────────────
// 2.2 时暂放 game/items/Inventory.ts，2.7a 挪到这里（计划修订 #86 ②）；Inventory.ts 从这里 import 并重新导出

/** 装备格数量（格），设计 10 §5（家园扩到 120 在阶段 4） */
export const BAG_CAPACITY = 60;
/** 每种素材的上限（个），设计 10 §5 */
export const MATERIAL_STACK_MAX = 999;
