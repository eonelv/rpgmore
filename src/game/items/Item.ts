/**
 * 装备实例（计划修订 #74 ①）：数据结构、主属性和词条汇总的纯函数、存档序列化和校验。任务 2.1 新建。
 * 来源：设计/03-装备与词条.md §2（主属性公式）、§3（品质）、§4.1（数值词条）、§5（强化）。
 *
 * - ItemInstance 是一件装备的全部持久数据。主属性只存"选了哪一组"（mainOption），数值每次用 itemMainStat 现算，
 *   这样强化、改平衡数值后不用迁移存档。词条存随机出来的值（已按装备等级缩放）。
 * - 背包、装备栏、Stats.recalc 在任务 2.2；这里不 import game/ 的其他子目录（计划修订 #28），
 *   itemAffixTotals 的返回值和 game/combat/Stats 的 StatBonus 结构兼容（tools/test/items.test.ts 把结果当 StatBonus 传给 playerStats 核对）。
 * - 纯逻辑，不依赖 Laya（实现计划 §3.4）。
 */
import { g } from "../../data/Balance";
import {
    ENHANCE_MAIN_PER_LEVEL, ENHANCE_AFFIX_BOOST, ENHANCE_MAX, ITEM_LEVEL_MAX, ITEM_LEVEL_MIN, ItemSlot, MAIN_OPTIONS,
    MainOptionId, MainStatKey, QUALITIES, Quality, SLOTS, enhanceBoostCount, isMainOption, isQuality, itemTemplate,
    mainScaleMul,
} from "../../data/Items";
import { AFFIX_STATS, AffixStat, PCT_DECIMALS, affixRange, playAffix, roundAffix, roundTo, statAffix } from "../../data/Affixes";

// ───────────────────────── 数据结构 ─────────────────────────

/** 一条数值词条 */
export interface AffixRoll {
    /** 数值词条 id（data/Affixes 的 STAT_AFFIXES） */
    id: string;
    /** 随机出的值（比例或点数），已按装备等级缩放，在 affixRange(def, level) 内 */
    value: number;
    /** 强化 +5/+10/+15 时被提升的次数（每次 +50%，设计 03 §5），实际值 = value × (1 + 0.5 × boosts) */
    boosts: number;
}

/** 一件装备 */
export interface ItemInstance {
    /** 唯一 id（正整数），由背包分配（见 ItemGen 的说明），存档里不能重复 */
    uid: number;
    /** 模板 id（data/Items 的 ITEM_TEMPLATES） */
    templateId: string;
    /** 部位，和模板一致（冗余存一份，方便背包按部位筛选） */
    slot: ItemSlot;
    /** 装备等级（1~ITEM_LEVEL_MAX 的整数） */
    level: number;
    quality: Quality;
    /** 主属性组合（data/Items 的 MAIN_OPTIONS 键）：弓 atk、衣服 hpDef、饰品 critRate/critDmg/mastery 之一 */
    mainOption: MainOptionId;
    /** 数值词条，条数 ≤ 品质规定的条数，id 不重复 */
    affixes: AffixRoll[];
    /** 玩法词条 id（data/Affixes 的 PLAY_AFFIXES），条数 ≤ 品质规定的条数 */
    playAffixes: string[];
    /** 强化等级 0~15 */
    enhance: number;
    /** 已重铸次数（设计 03 §5"每次重铸成本递增"，重铸操作不在本任务） */
    rerolls: number;
}

/** 主属性的汇总：六个属性键都有值，没有的为 0 */
export type MainStats = Record<MainStatKey, number>;

/** 词条加成的汇总：每个属性键都有值，没有的为 0。和 StatBonus 结构兼容 */
export type AffixTotals = Record<AffixStat, number>;

/** 存档里一件装备的结构（和 ItemInstance 相同，单独起名便于以后分开演进） */
export type ItemSave = ItemInstance;

// ───────────────────────── 主属性 ─────────────────────────

/** 空的主属性汇总 */
export function emptyMainStats(): MainStats {
    return { atk: 0, hp: 0, def: 0, critRate: 0, critDmg: 0, mastery: 0 };
}

/**
 * 一件装备的主属性（设计 03 §2）：部位基础 × 等级系数 × 品质系数 × (1 + 强化 × 0.04)。
 * 等级系数：攻击、生命 g(L)；衣服防御 L（0.65 × 18 × L）；饰品不随等级（见 data/Items 的 MainScale）。
 * 每项四舍五入：点数取整数，比例取整百分比（0.046 → 0.05），数值全部是整数（或整百分比）。返回新对象。
 */
export function itemMainStat(item: Pick<ItemInstance, "level" | "quality" | "mainOption" | "enhance">): MainStats {
    const out = emptyMainStats();
    const parts = MAIN_OPTIONS[item.mainOption];
    const q = QUALITIES[item.quality];
    if (!parts || !q) return out;
    const mul = q.mainMul * (1 + item.enhance * ENHANCE_MAIN_PER_LEVEL);
    const gL = g(item.level);
    for (const p of parts) out[p.stat] += roundStat(p.stat, p.base * mainScaleMul(p.scale, item.level, gL) * mul);
    return out;
}

/** 主属性里是比例的键（暴击率、暴击伤害），按整百分比取整 */
const PCT_MAIN: readonly MainStatKey[] = ["critRate", "critDmg"];
/** 饰品拆成护身符、戒指之前的部位 id（旧存档里的 slot） */
const LEGACY_TRINKET = "trinket";

/** 主属性取整：点数取整数，比例取整百分比 */
function roundStat(stat: MainStatKey, v: number): number {
    return PCT_MAIN.indexOf(stat) >= 0 ? roundTo(v, PCT_DECIMALS) : Math.round(v);
}

/** 一条词条的实际值（含强化提升） */
export function affixEffectiveValue(a: AffixRoll): number {
    const v = a.value * (1 + a.boosts * ENHANCE_AFFIX_BOOST);
    const def = statAffix(a.id);
    return def ? roundTo(v, def.decimals) : v;
}

/** 空的词条汇总 */
export function emptyAffixTotals(): AffixTotals {
    const out = {} as AffixTotals;
    for (const k of AFFIX_STATS) out[k] = 0;
    return out;
}

/**
 * 汇总一组装备的数值词条（含强化提升）。玩法词条没有数值，不算在内。
 * 返回值里 critRate、critDmg、mastery、attackSpeed、moveSpeed、maxStamina、cdr 可以直接当 StatBonus 用；
 * atkPct、hpPct、defPct 是乘区，元素增伤和 eliteDmg 进伤害公式的增伤合计，由 2.2 的 Stats.recalc 和伤害计算使用。
 * 饰品主属性（暴击率等）不在这里，用 itemMainStat 取。未知词条 id 跳过。
 */
export function itemAffixTotals(items: readonly ItemInstance[]): AffixTotals {
    const out = emptyAffixTotals();
    for (const it of items) {
        if (!it) continue;
        for (const a of it.affixes) {
            const def = statAffix(a.id);
            if (def) out[def.stat] += affixEffectiveValue(a);
        }
    }
    return out;
}

// ───────────────────────── 存档 ─────────────────────────

/** 序列化：返回可以 JSON 化的深拷贝 */
export function serializeItem(item: ItemInstance): ItemSave {
    return {
        uid: item.uid,
        templateId: item.templateId,
        slot: item.slot,
        level: item.level,
        quality: item.quality,
        mainOption: item.mainOption,
        affixes: item.affixes.map((a) => ({ id: a.id, value: a.value, boosts: a.boosts })),
        playAffixes: item.playAffixes.slice(),
        enhance: item.enhance,
        rerolls: item.rerolls,
    };
}

/** parseItem 的结果：item 为 null 表示整件丢弃 */
export interface ParseItemResult {
    item: ItemInstance | null;
    warnings: string[];
}

function isNum(v: unknown): v is number {
    return typeof v === "number" && isFinite(v);
}

/** 非负整数；不合法返回 fallback */
function nonNegInt(v: unknown, fallback: number): number {
    return isNum(v) && v >= 0 ? Math.floor(v) : fallback;
}

/**
 * 读档校验（坏数据修正或丢弃，每处都写一条警告）：
 * - 丢弃整件：不是对象；uid 不是正整数；模板未知；等级不是有限数；品质未知。
 * - 修正：部位和模板不一致 → 用模板的部位；等级越界或有小数 → 截断到 1~ITEM_LEVEL_MAX 并取整；
 *   主属性组合不属于该部位 → 用部位的第一个组合；强化越界 → 截断到 0~15；重铸次数坏 → 0。
 * - 词条：id 未知、重复、值不是有限数 → 删掉这条；值超出该等级的范围 → 截断到范围；boosts 坏 → 0，
 *   boosts 总数超过强化等级允许的次数 → 全部清零；条数超过品质规定 → 删掉多出的。
 *   词条不按"部位能出哪些词条"删除：以后调整词条池时，玩家已有的装备不受影响。
 */
export function parseItem(raw: unknown): ParseItemResult {
    const warnings: string[] = [];
    const drop = (why: string): ParseItemResult => { warnings.push(why + "，丢弃"); return { item: null, warnings }; };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return drop("装备数据不是对象");
    const r = raw as Record<string, unknown>;
    const tag = `装备 ${String(r.uid)}`;

    if (!(isNum(r.uid) && r.uid >= 1 && Math.floor(r.uid) === r.uid)) return drop(`${tag}：uid 不是正整数`);
    const tpl = typeof r.templateId === "string" ? itemTemplate(r.templateId) : undefined;
    if (!tpl) return drop(`${tag}：未知模板 ${String(r.templateId)}`);
    if (!isNum(r.level)) return drop(`${tag}：等级不是有限数 ${String(r.level)}`);
    if (!isQuality(r.quality)) return drop(`${tag}：未知品质 ${String(r.quality)}`);
    const quality = r.quality;
    const qd = QUALITIES[quality];

    const slot = tpl.slot;
    // 旧存档的 "trinket"（饰品拆成护身符、戒指之前）按模板的部位改，不算坏数据
    if (r.slot !== slot && r.slot !== LEGACY_TRINKET) warnings.push(`${tag}：部位 ${String(r.slot)} 和模板不一致，改为 ${slot}`);

    let level = Math.floor(r.level);
    if (level < ITEM_LEVEL_MIN || level > ITEM_LEVEL_MAX) level = Math.min(ITEM_LEVEL_MAX, Math.max(ITEM_LEVEL_MIN, level));
    if (level !== r.level) warnings.push(`${tag}：等级 ${r.level} 越界或不是整数，改为 ${level}`);

    const options = SLOTS[slot].mainOptions;
    let mainOption = r.mainOption as MainOptionId;
    if (!isMainOption(mainOption) || options.indexOf(mainOption) < 0) {
        warnings.push(`${tag}：主属性 ${String(r.mainOption)} 不属于部位 ${slot}，改为 ${options[0]}`);
        mainOption = options[0];
    }

    let enhance = nonNegInt(r.enhance, 0);
    if (enhance > ENHANCE_MAX) enhance = ENHANCE_MAX;
    if (enhance !== r.enhance) warnings.push(`${tag}：强化等级 ${String(r.enhance)} 不合法，改为 ${enhance}`);

    const rerolls = nonNegInt(r.rerolls, 0);
    if (rerolls !== r.rerolls) warnings.push(`${tag}：重铸次数 ${String(r.rerolls)} 不合法，改为 ${rerolls}`);

    // 数值词条
    const affixes: AffixRoll[] = [];
    const rawAffixes = Array.isArray(r.affixes) ? r.affixes : [];
    if (!Array.isArray(r.affixes)) warnings.push(`${tag}：词条列表不是数组，清空`);
    for (const a of rawAffixes) {
        const ar = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
        const def = typeof ar.id === "string" ? statAffix(ar.id) : undefined;
        if (!def) { warnings.push(`${tag}：未知词条 ${String(ar.id)}，删除`); continue; }
        if (affixes.some((x) => x.id === def.id)) { warnings.push(`${tag}：词条 ${def.id} 重复，删除`); continue; }
        if (!isNum(ar.value)) { warnings.push(`${tag}：词条 ${def.id} 的值不是有限数，删除`); continue; }
        const [lo, hi] = affixRange(def, level);
        // 旧存档的比例词条保留 0.1%（3 位小数），改成整数后按新精度取整，不算坏数据
        let value = roundAffix(def, ar.value);
        if (value < lo || value > hi) {
            value = Math.min(hi, Math.max(lo, value));
            warnings.push(`${tag}：词条 ${def.id} 的值 ${ar.value} 超出 ${lo}~${hi}，改为 ${value}`);
        }
        const boosts = nonNegInt(ar.boosts, 0);
        if (boosts !== ar.boosts) warnings.push(`${tag}：词条 ${def.id} 的提升次数 ${String(ar.boosts)} 不合法，改为 ${boosts}`);
        affixes.push({ id: def.id, value, boosts });
    }
    if (affixes.length > qd.statAffixes) {
        warnings.push(`${tag}：数值词条 ${affixes.length} 条，超过 ${quality} 的 ${qd.statAffixes} 条，删除多出的`);
        affixes.length = qd.statAffixes;
    }
    let boostSum = 0;
    for (const a of affixes) boostSum += a.boosts;
    if (boostSum > enhanceBoostCount(enhance)) {
        warnings.push(`${tag}：词条提升共 ${boostSum} 次，超过 +${enhance} 允许的 ${enhanceBoostCount(enhance)} 次，清零`);
        for (const a of affixes) a.boosts = 0;
    }

    // 玩法词条
    const playAffixes: string[] = [];
    const rawPlay = Array.isArray(r.playAffixes) ? r.playAffixes : [];
    if (!Array.isArray(r.playAffixes)) warnings.push(`${tag}：玩法词条列表不是数组，清空`);
    for (const id of rawPlay) {
        if (typeof id !== "string" || !playAffix(id)) { warnings.push(`${tag}：未知玩法词条 ${String(id)}，删除`); continue; }
        if (playAffixes.indexOf(id) >= 0) { warnings.push(`${tag}：玩法词条 ${id} 重复，删除`); continue; }
        playAffixes.push(id);
    }
    if (playAffixes.length > qd.playAffixes) {
        warnings.push(`${tag}：玩法词条 ${playAffixes.length} 条，超过 ${quality} 的 ${qd.playAffixes} 条，删除多出的`);
        playAffixes.length = qd.playAffixes;
    }

    return {
        item: { uid: r.uid, templateId: tpl.id, slot, level, quality, mainOption, affixes, playAffixes, enhance, rerolls },
        warnings,
    };
}
