/**
 * 背包、角色面板的只读数据接口和纯逻辑（任务 2.7b，计划修订 #91）。
 *
 * 只读接口：ui/ 不 import game/（实现计划 §2.1、计划修订 #28、#64），组装根把满足这些结构的对象传进来：
 * - PanelItem 和 game/items/Item 的 ItemInstance 结构相同（字段逐个对应），所以 Inventory 的装备可以直接传进来，
 *   面板也能把 PanelItem 原样交回 ItemRules.stats（= recalc）。
 * - InventoryView：game/items/Inventory 满足（items、capacity、loadWarnings、equippedIn、equippedItems、equip、unequip、materialCount）。
 * - ItemRules：主属性、词条实际值、属性汇总三个纯函数，组装根用 itemMainStat、affixEffectiveValue、recalc(等级, 装备) 实现。
 * 纯逻辑：筛选和排序、装备详情的文字、属性格式化、素材列表、读档修正提示、能力墙格子。不依赖 Laya，tools/test/panels.test.ts 直接测。
 *
 * "未生效"（计划修订 #87 ②）：UNAPPLIED_STATS 列出现在游戏里还没有任何代码读取的属性。2.7b 用 grep 核对过
 * （docs/进度/2.7b.md 问题 1）：伤害公式只读 atk、critRate、critDmg、def；mastery 只在 elemental 伤害里用，现在没有元素箭；
 * attackSpeed、moveSpeed、cdr、maxStamina 没有任何地方读；元素增伤、对精英/首领增伤 Damage.calc 不读。
 * 哪个系统接入了，就把对应的键从这张表里删掉（以后可以挪到 data/Affixes）。
 *
 * 本文件的常量是界面表现参数（文字、颜色），放在 ui/（同 HudViews）。
 */
import type { ItemSlot, MainOptionId, MainStatKey, Quality } from "../../data/Items";
import { ITEM_TEMPLATES, MATERIAL_STACK_MAX, QUALITIES, QUALITY_ORDER, SLOTS, SLOT_IDS } from "../../data/Items";
import { playAffix, statAffix } from "../../data/Affixes";
import { MATERIALS } from "../../data/Materials";
import { TEXT_COLOR, equipIcon, matIcon } from "../kit/Skins";

// ───────────────────────── 只读接口 ─────────────────────────

/** 一条数值词条（ItemInstance.affixes 的元素） */
export interface PanelAffix {
    readonly id: string;
    readonly value: number;
    readonly boosts: number;
}

/** 一件装备（和 game/items/Item 的 ItemInstance 结构相同；数组不加 readonly，这样能原样交回 recalc） */
export interface PanelItem {
    readonly uid: number;
    readonly templateId: string;
    readonly slot: ItemSlot;
    readonly level: number;
    readonly quality: Quality;
    readonly mainOption: MainOptionId;
    readonly affixes: PanelAffix[];
    readonly playAffixes: string[];
    readonly enhance: number;
    readonly rerolls: number;
}

/** 装备栏的槽（和 game/items/Inventory 的 EquipSlot 相同） */
export type EquipSlotId = "bow" | "armor" | "trinket1" | "trinket2";
/** 装备栏的显示顺序 */
export const EQUIP_SLOT_IDS: readonly EquipSlotId[] = ["bow", "armor", "trinket1", "trinket2"];
/** 装备栏的名字 */
export const EQUIP_SLOT_NAMES: Readonly<Record<EquipSlotId, string>> = { bow: "弓", armor: "衣服", trinket1: "饰品 1", trinket2: "饰品 2" };
/** 每个槽能装的部位 */
export const EQUIP_SLOT_PART: Readonly<Record<EquipSlotId, ItemSlot>> = { bow: "bow", armor: "armor", trinket1: "trinket", trinket2: "trinket" };

/** 读装备栏 */
export interface EquipView {
    equippedIn(slot: EquipSlotId): PanelItem | null;
    /** 身上的装备，按 EQUIP_SLOT_IDS 顺序，不含空槽 */
    equippedItems(): PanelItem[];
}

/** 读素材袋 */
export interface MaterialView {
    materialCount(id: string): number;
}

/** 背包（game/items/Inventory 满足） */
export interface InventoryView extends EquipView, MaterialView {
    /** 背包里的装备（不含装备栏），按获得先后 */
    readonly items: readonly PanelItem[];
    /** 装备格数 */
    readonly capacity: number;
    /** 上一次读档的修正说明（#90） */
    readonly loadWarnings: readonly string[];
    /** 装上（交换）。饰品要给槽。失败返回 false */
    equip(uid: number, slot?: EquipSlotId): boolean;
    /** 卸下到背包；空槽、背包满返回 false */
    unequip(slot: EquipSlotId): boolean;
}

/** 面板要显示的属性（game/combat/Stats 的 Stats 满足） */
export interface PanelStats {
    readonly maxHp: number;
    readonly atk: number;
    readonly def: number;
    readonly critRate: number;
    readonly critDmg: number;
    readonly mastery: number;
    readonly attackSpeed: number;
    readonly moveSpeed: number;
    readonly cdr: number;
    readonly maxStamina: number;
}

/**
 * 装备相关的纯函数（组装根注入）：
 *   mainStat = itemMainStat，affixValue = affixEffectiveValue，stats = eq => recalc(当前等级, eq)
 */
export interface ItemRules {
    mainStat(item: PanelItem): Readonly<Record<MainStatKey, number>>;
    affixValue(a: PanelAffix): number;
    stats(equipped: readonly PanelItem[]): PanelStats;
}

/** 一行带颜色的文字 */
export interface TextLine {
    text: string;
    color: string;
}

/** 面板里用到的颜色（品质色另见 data/Items QUALITIES） */
export const PANEL_COLOR = {
    body: TEXT_COLOR.body,
    dim: "#8f8a7e",
    /** 属性变好（设计 22 的绿） */
    up: "#5CCB5F",
    /** 属性变差 */
    down: "#ff6b5a",
    /** 警告（读档修正、素材已满、背包已满） */
    warn: "#ffb347",
} as const;

// ───────────────────────── 未生效 ─────────────────────────

/** 游戏里还没有代码读取的属性键（词条属性键和 Stats 字段同名；见文件头） */
export const UNAPPLIED_STATS: readonly string[] = [
    "mastery", "attackSpeed", "moveSpeed", "cdr", "maxStamina",
    "fireDmg", "iceDmg", "thunderDmg", "windDmg", "eliteDmg",
];

/** 这个属性现在有没有效果 */
export function statApplied(key: string): boolean {
    return UNAPPLIED_STATS.indexOf(key) < 0;
}

/** 未生效时加在文字后面的标注 */
export const UNAPPLIED_TAG = "（未生效）";

// ───────────────────────── 属性格式 ─────────────────────────

/** 属性列表的键（Stats 字段） */
export type StatKey = keyof PanelStats;

/** 属性列表的一行 */
export interface StatRow {
    readonly key: StatKey;
    readonly label: string;
    /** points：点数；int：点数取整；pct：比例显示成百分比 */
    readonly kind: "points" | "int" | "pct";
    /** 值前面加 "+"（攻速、移速是加成） */
    readonly plus?: boolean;
}

/** 属性列表（设计 02 §2 的顺序） */
export const STAT_ROWS: readonly StatRow[] = [
    { key: "atk", label: "攻击", kind: "points" },
    { key: "maxHp", label: "生命", kind: "int" },
    { key: "def", label: "防御", kind: "points" },
    { key: "critRate", label: "暴击率", kind: "pct" },
    { key: "critDmg", label: "暴击伤害", kind: "pct" },
    { key: "mastery", label: "元素精通", kind: "int" },
    { key: "attackSpeed", label: "攻速", kind: "pct", plus: true },
    { key: "moveSpeed", label: "移速", kind: "pct", plus: true },
    { key: "cdr", label: "冷却缩减", kind: "pct" },
    { key: "maxStamina", label: "灵息上限", kind: "int" },
];

/** 去掉末尾的 ".0" */
function trim1(v: number): string {
    const s = (Math.round(v * 10) / 10).toFixed(1);
    return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** 点数：100 以上取整，以下保留 1 位小数（去掉 .0）。27.72 → "27.7"，150.4 → "150" */
export function fmtPoints(v: number): string {
    if (!isFinite(v)) return "0";
    return Math.abs(v) >= 100 ? String(Math.round(v)) : trim1(v);
}

/** 比例 → 百分比，保留 1 位小数（去掉 .0）。0.05 → "5%"，0.073 → "7.3%"，1.5 → "150%" */
export function fmtPct(v: number): string {
    if (!isFinite(v)) return "0%";
    return trim1(v * 100) + "%";
}

/** 按行的类型格式化一个非负的量（不带符号） */
function fmtAbs(row: StatRow, v: number): string {
    if (row.kind === "pct") return fmtPct(v);
    if (row.kind === "int") return String(Math.round(v));
    return fmtPoints(v);
}

/** 属性值的文字（角色面板）："攻击 27.7"、"暴击率 5%"、"攻速 +3%" */
export function formatStat(row: StatRow, v: number): string {
    const s = fmtAbs(row, Math.abs(v));
    const sign = v < 0 ? "-" : row.plus ? "+" : "";
    return sign + s;
}

/** 属性差的文字："+4.3"、"-2%"。四舍五入后为 0 的返回 null（不显示这一行） */
export function formatDelta(row: StatRow, d: number): string | null {
    if (!isFinite(d)) return null;
    const s = fmtAbs(row, Math.abs(d));
    if (s === "0" || s === "0%") return null;
    return (d > 0 ? "+" : "-") + s;
}

/** 角色面板的属性列表：每行文字和颜色（未生效的灰色并标注） */
export function statLines(s: PanelStats): TextLine[] {
    return STAT_ROWS.map(r => {
        const on = statApplied(r.key);
        return { text: `${r.label}  ${formatStat(r, s[r.key])}${on ? "" : UNAPPLIED_TAG}`, color: on ? PANEL_COLOR.body : PANEL_COLOR.dim };
    });
}

// ───────────────────────── 筛选和排序 ─────────────────────────

/** 部位筛选："all" 或部位 */
export type SlotFilter = "all" | ItemSlot;
/** 品质筛选："all" 或品质 */
export type QualityFilter = "all" | Quality;
/** 部位筛选按钮的循环顺序 */
export const SLOT_FILTERS: readonly SlotFilter[] = ["all", ...SLOT_IDS];
/** 品质筛选按钮的循环顺序 */
export const QUALITY_FILTERS: readonly QualityFilter[] = ["all", ...QUALITY_ORDER];

/** 列表里 cur 的下一项（到末尾回到第一项；不在列表里返回第一项） */
export function nextFilter<T>(list: readonly T[], cur: T): T {
    const i = list.indexOf(cur);
    return list[(i + 1) % list.length];
}

export function slotFilterLabel(f: SlotFilter): string {
    return "部位：" + (f === "all" ? "全部" : SLOTS[f].name);
}

export function qualityFilterLabel(f: QualityFilter): string {
    return "品质：" + (f === "all" ? "全部" : QUALITIES[f].name);
}

/**
 * 按部位、品质筛选，再排序（返回新数组，不改传入的）。
 * 排序：品质高 → 低，等级高 → 低，强化高 → 低，部位（弓、衣服、饰品），最后按 uid（获得先后）。
 */
export function filterSort(items: readonly PanelItem[], slot: SlotFilter, quality: QualityFilter): PanelItem[] {
    const out = items.filter(it => (slot === "all" || it.slot === slot) && (quality === "all" || it.quality === quality));
    out.sort((a, b) =>
        QUALITY_ORDER.indexOf(b.quality) - QUALITY_ORDER.indexOf(a.quality)
        || b.level - a.level
        || b.enhance - a.enhance
        || SLOT_IDS.indexOf(a.slot) - SLOT_IDS.indexOf(b.slot)
        || a.uid - b.uid);
    return out;
}

// ───────────────────────── 装备详情 ─────────────────────────

/** 主属性键的名字 */
export const MAIN_STAT_NAMES: Readonly<Record<MainStatKey, string>> = {
    atk: "攻击", hp: "生命", def: "防御", critRate: "暴击率", critDmg: "暴击伤害", mastery: "元素精通",
};
/** 主属性里哪些是比例 */
const MAIN_PCT: readonly MainStatKey[] = ["critRate", "critDmg"];
/** 主属性键 → 属性列表的键（判断是否生效用） */
const MAIN_TO_STAT: Readonly<Record<MainStatKey, StatKey>> = {
    atk: "atk", hp: "maxHp", def: "def", critRate: "critRate", critDmg: "critDmg", mastery: "mastery",
};

/** 装备的名字："长风弓 +5"（没强化不写 +0）；模板未知时写 id */
export function itemName(item: Pick<PanelItem, "templateId" | "enhance">): string {
    const t = Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, item.templateId) ? ITEM_TEMPLATES[item.templateId] : null;
    const name = t ? t.name : item.templateId;
    return item.enhance > 0 ? `${name} +${item.enhance}` : name;
}

/** 品质色 */
export function qualityColor(q: Quality): string {
    return QUALITIES[q] ? QUALITIES[q].color : PANEL_COLOR.body;
}

/**
 * 一件装备的详情文字（背包、角色面板的详情框）：
 *   名字（品质色）；"精良 · 弓 · 等级 12"；主属性每项一行；数值词条每条一行；玩法词条每条一行。
 * 未生效的词条（属性在 UNAPPLIED_STATS 里、玩法词条 implemented 为 false）灰色并标注"（未生效）"（#87 ②）。
 */
export function itemLines(item: PanelItem, rules: Pick<ItemRules, "mainStat" | "affixValue">): TextLine[] {
    const out: TextLine[] = [];
    const q = QUALITIES[item.quality];
    out.push({ text: itemName(item), color: qualityColor(item.quality) });
    out.push({ text: `${q ? q.name : item.quality} · ${SLOTS[item.slot] ? SLOTS[item.slot].name : item.slot} · 等级 ${item.level}`, color: PANEL_COLOR.dim });
    const m = rules.mainStat(item);
    for (const k of Object.keys(MAIN_STAT_NAMES) as MainStatKey[]) {
        const v = m[k];
        if (!v) continue;
        const on = statApplied(MAIN_TO_STAT[k]);
        const val = MAIN_PCT.indexOf(k) >= 0 ? fmtPct(v) : k === "mastery" ? String(Math.round(v)) : fmtPoints(v);
        out.push({ text: `${MAIN_STAT_NAMES[k]} ${val}${on ? "" : UNAPPLIED_TAG}`, color: on ? PANEL_COLOR.body : PANEL_COLOR.dim });
    }
    for (const a of item.affixes) {
        const def = statAffix(a.id);
        if (!def) continue;
        const v = rules.affixValue(a);
        const val = def.decimals === 0 ? String(Math.round(v)) : fmtPct(v);
        const on = statApplied(def.stat);
        out.push({ text: `${def.name} +${val}${on ? "" : UNAPPLIED_TAG}`, color: on ? PANEL_COLOR.up : PANEL_COLOR.dim });
    }
    for (const id of item.playAffixes) {
        const def = playAffix(id);
        if (!def) continue;
        out.push({ text: `${def.name}：${def.desc}${def.implemented ? "" : UNAPPLIED_TAG}`, color: def.implemented ? PANEL_COLOR.up : PANEL_COLOR.dim });
    }
    return out;
}

/** 这件装备能装到哪些槽（弓 → 弓槽；衣服 → 衣服槽；饰品 → 两个饰品槽） */
export function slotsFor(part: ItemSlot): EquipSlotId[] {
    return EQUIP_SLOT_IDS.filter(s => EQUIP_SLOT_PART[s] === part);
}

/** 详情框的按钮 */
export interface DetailAction {
    label: string;
    /** 装到哪个槽（"equip"）或从哪个槽卸下（"unequip"） */
    kind: "equip" | "unequip";
    slot: EquipSlotId;
}

/**
 * 详情框的按钮：背包里的装备 → "装备"（饰品两个按钮"装到饰品 1""装到饰品 2"，交互方式见 2.7b 日志设计决定）；
 * 装备栏里的 → "卸下"
 */
export function detailActions(item: PanelItem, equippedSlot: EquipSlotId | null): DetailAction[] {
    if (equippedSlot) return [{ label: "卸下", kind: "unequip", slot: equippedSlot }];
    const slots = slotsFor(item.slot);
    if (slots.length === 1) return [{ label: "装备", kind: "equip", slot: slots[0] }];
    return slots.map(s => ({ label: "装到" + EQUIP_SLOT_NAMES[s], kind: "equip" as const, slot: s }));
}

/**
 * 执行详情框的按钮（通过结构接口调用 Inventory）。返回失败时给玩家看的话，成功返回 null。
 * 弓、衣服不传槽（Inventory.equip 的约定）；饰品传槽
 */
export function runAction(inv: Pick<InventoryView, "equip" | "unequip">, item: PanelItem, a: DetailAction): string | null {
    if (a.kind === "unequip") return inv.unequip(a.slot) ? null : "背包已满，不能卸下";
    const ok = item.slot === "trinket" ? inv.equip(item.uid, a.slot) : inv.equip(item.uid);
    return ok ? null : "不能装备";
}

// ───────────────────────── 素材袋 ─────────────────────────

/** 素材袋的一行 */
export interface MaterialRow {
    id: string;
    name: string;
    count: number;
    /** 到了上限 999 */
    full: boolean;
}

/** 素材袋：按素材表的顺序，只列数量 > 0 的 */
export function materialRows(inv: MaterialView): MaterialRow[] {
    const out: MaterialRow[] = [];
    for (const id of Object.keys(MATERIALS)) {
        const n = inv.materialCount(id);
        if (n > 0) out.push({ id, name: MATERIALS[id].name, count: n, full: n >= MATERIAL_STACK_MAX });
    }
    return out;
}

/** 素材一行的文字："橡木  12"；满了 "铜矿  999（已满）" */
export function materialLabel(r: MaterialRow): string {
    return `${r.name}  ${r.count}${r.full ? "（已满）" : ""}`;
}

/** 背包格数的文字："12/60" */
export function bagCountLabel(n: number, capacity: number): string {
    return `${n}/${capacity}`;
}

/** 金币的文字 */
export function goldLabel(gold: number): string {
    return `金币 ${Math.floor(gold > 0 ? gold : 0)}`;
}

/** 装备 → 格子显示（SlotView 结构：图标、品质框、品质色退路） */
export function itemSlotView(item: Pick<PanelItem, "templateId" | "quality">): { icon: string; quality: Quality; count: number; color: string } {
    const t = Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, item.templateId) ? ITEM_TEMPLATES[item.templateId] : null;
    return { icon: equipIcon(t ? t.icon : item.templateId), quality: item.quality, count: 1, color: qualityColor(item.quality) };
}

/** 素材 → 格子显示（没有品质框） */
export function materialSlotView(r: MaterialRow): { icon: string; quality: null; count: number } {
    return { icon: matIcon(r.id), quality: null, count: r.count };
}

// ───────────────────────── 读档修正提示（#90） ─────────────────────────

/** 读档修正的提示文字（简短；详细内容打到控制台） */
export function loadNoticeText(n: number): string {
    return `读档时修正了 ${n} 处背包数据，详情见控制台`;
}

/**
 * 读档修正只提示一次：Inventory 每次读档都换一个新的 loadWarnings 数组，按数组是不是同一个判断"这次读档提示过没有"。
 * check 第一次见到非空的数组时返回提示文字并把详情打到控制台，之后返回 null
 */
export class LoadNotice {
    private seen: readonly string[] | null = null;

    check(warnings: readonly string[]): string | null {
        if (!warnings || warnings.length === 0 || warnings === this.seen) return null;
        this.seen = warnings;
        console.warn(`[背包] 读档时修正了 ${warnings.length} 处数据：\n` + warnings.join("\n"));
        return loadNoticeText(warnings.length);
    }
}

// ───────────────────────── 世界能力图标墙 ─────────────────────────

/** 一个世界能力（阶段 3 起由能力系统提供，设计 05） */
export interface AbilityEntry {
    readonly id: string;
    readonly name: string;
    readonly obtained: boolean;
    /** 获得地点（未获得时不显示，设计 19 §4 统一写"？"） */
    readonly where: string;
}

/** 能力系统的只读接口（阶段 2 没有，传 null） */
export interface AbilitiesView {
    readonly entries: readonly AbilityEntry[];
}

/** 没有能力系统时显示多少个剪影：设计 05 §2 的能力一览共 13 项 */
export const ABILITY_PLACEHOLDER_COUNT = 13;

/** 图标墙的一格 */
export interface AbilityCell {
    /** 图标上的字：已获得写能力名，未获得写"？"（剪影） */
    icon: string;
    /** 图标下面的说明 */
    caption: string;
    lit: boolean;
}

/**
 * 图标墙的格子：已获得的亮、写名字；未获得的剪影、"获得地点：？"（设计 19 §4）。
 * view 为 null（阶段 2）时给 ABILITY_PLACEHOLDER_COUNT 个剪影
 */
export function abilityCells(view: AbilitiesView | null): AbilityCell[] {
    const dark = (): AbilityCell => ({ icon: "？", caption: "获得地点：？", lit: false });
    if (!view) {
        const out: AbilityCell[] = [];
        for (let i = 0; i < ABILITY_PLACEHOLDER_COUNT; i++) out.push(dark());
        return out;
    }
    return view.entries.map(e => e.obtained ? { icon: e.name, caption: e.name, lit: true } : dark());
}
