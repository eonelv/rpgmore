/**
 * 装备对比（任务 2.7b，设计 19 §4"悬停/长按比较装备"）：换上一件装备以后，整体属性变化多少。纯函数，不依赖 Laya。
 *
 * - 用 ItemRules.stats（组装根给 recalc(等级, 装备)）分别算"现在"和"换上以后"的整体属性再相减，不只比主属性：
 *   词条的攻击%、生命% 是乘区，同一条 +5% 在不同基数上差别不同，只看单件会算错。
 * - "换上以后"按 Inventory.equip 的规则模拟：同部位的槽被替换；饰品有两个槽，比较对象见 compareTargets：
 *   有空槽时和空槽比（装上去不替换任何东西）；两个都满时和两个槽分别比，tooltip 分两段（2.7b 第 1 次复核）。
 * - 差值按 STAT_ROWS 的顺序列出，四舍五入后为 0 的不列。颜色：变好绿、变差红（全部属性都是越大越好）；未生效的属性灰色并标注。
 */
import type { PanelItem, EquipSlotId, ItemRules, PanelStats, StatKey, TextLine, EquipView } from "./PanelData";
import { EQUIP_SLOT_IDS, EQUIP_SLOT_NAMES, PANEL_COLOR, STAT_ROWS, UNAPPLIED_TAG, formatDelta, itemName, qualityColor, slotsFor, statApplied } from "./PanelData";

/** 一项属性的变化 */
export interface StatDelta {
    key: StatKey;
    label: string;
    /** 换上以后 − 现在（原始值，比例类是比例） */
    delta: number;
    /** 显示的文字（"+4.3"、"-2%"） */
    text: string;
    /** 属性现在有没有效果（UNAPPLIED_STATS） */
    applied: boolean;
}

/**
 * 要和哪个槽比较（= 换上以后替换哪个槽）：
 * - 弓、衣服：唯一的那个槽；
 * - 饰品：prefer 给了就用它；否则先找空槽（装到空槽不替换任何东西）；两个都有装备时是饰品 1。
 * tooltip 用 compareTargets：饰品两个槽都满时两个槽都比（compareLines 分两段），只有一个空槽时只和空槽比（直接装上）。
 */
export function compareTarget(item: Pick<PanelItem, "slot">, eq: Pick<EquipView, "equippedIn">, prefer?: EquipSlotId): EquipSlotId {
    const slots = slotsFor(item.slot);
    if (prefer && slots.indexOf(prefer) >= 0) return prefer;
    for (const s of slots) if (!eq.equippedIn(s)) return s;
    return slots[0];
}

/**
 * tooltip 要比较的槽（按 EQUIP_SLOT_IDS 顺序）：
 * - 弓、衣服：唯一的那个槽；
 * - 饰品已经装在某个槽：只有那个槽（tooltip 写"已装备"）；
 * - 饰品有空槽：第一个空槽（装上就是装到那里，不替换任何东西）；
 * - 两个饰品槽都满：两个槽都比，玩家选"装到饰品 1 / 饰品 2"之前能看到两种结果。
 */
export function compareTargets(item: Pick<PanelItem, "slot" | "uid">, eq: Pick<EquipView, "equippedIn">): EquipSlotId[] {
    const slots = slotsFor(item.slot);
    for (const s of slots) { const it = eq.equippedIn(s); if (it && it.uid === item.uid) return [s]; }
    for (const s of slots) if (!eq.equippedIn(s)) return [s];
    return slots;
}

/**
 * 换上 item 到 slot 以后身上的装备（按 EQUIP_SLOT_IDS 顺序，不含空槽，返回新数组）。
 * item 已经装在另一个饰品槽时，两个槽互换（和 Inventory.equip 一样），身上的装备集合不变
 */
export function equippedAfter(eq: Pick<EquipView, "equippedIn">, item: PanelItem, slot: EquipSlotId): PanelItem[] {
    const out: PanelItem[] = [];
    let from: EquipSlotId | null = null;
    for (const s of EQUIP_SLOT_IDS) { const it = eq.equippedIn(s); if (it && it.uid === item.uid) from = s; }
    for (const s of EQUIP_SLOT_IDS) {
        let it = eq.equippedIn(s);
        if (s === slot) it = item;
        else if (s === from) it = eq.equippedIn(slot);
        if (it) out.push(it);
    }
    return out;
}

/** 两组属性的差（after − before），按 STAT_ROWS 的顺序，四舍五入后为 0 的不列 */
export function statDeltas(before: PanelStats, after: PanelStats): StatDelta[] {
    const out: StatDelta[] = [];
    for (const r of STAT_ROWS) {
        const d = after[r.key] - before[r.key];
        const text = formatDelta(r, d);
        if (text === null) continue;
        out.push({ key: r.key, label: r.label, delta: d, text, applied: statApplied(r.key) });
    }
    return out;
}

/** 对比结果 */
export interface CompareResult {
    /** 和哪个槽比 */
    slot: EquipSlotId;
    /** 那个槽现在装着的（空槽为 null） */
    current: PanelItem | null;
    deltas: StatDelta[];
}

/**
 * 换上 item 以后整体属性的变化（recalc 前后相减）。
 * item 就是 slot 里现在那件时 deltas 为空
 */
export function compareItem(item: PanelItem, eq: EquipView, rules: Pick<ItemRules, "stats">, prefer?: EquipSlotId): CompareResult {
    const slot = compareTarget(item, eq, prefer);
    const before = rules.stats(eq.equippedItems());
    const after = rules.stats(equippedAfter(eq, item, slot));
    return { slot, current: eq.equippedIn(slot), deltas: statDeltas(before, after) };
}

/** 一条差值的显示：变好绿、变差红；未生效的灰色并标注 */
export function deltaLine(d: StatDelta): TextLine {
    if (!d.applied) return { text: `${d.label} ${d.text}${UNAPPLIED_TAG}`, color: PANEL_COLOR.dim };
    return { text: `${d.label} ${d.text}`, color: d.delta > 0 ? PANEL_COLOR.up : PANEL_COLOR.down };
}

/**
 * 和一个槽比较的一段：对比对象一行 + 每项变化一行（没有变化写"属性没有变化"）。
 * head 不给时对比对象写"对比 弓：猎弓"（空槽"对比 饰品 1：空"，tooltip 用）
 */
function sectionLines(r: CompareResult, out: TextLine[], head?: string) {
    out.push({ text: head || `对比 ${EQUIP_SLOT_NAMES[r.slot]}：${r.current ? itemName(r.current) : "空"}`, color: PANEL_COLOR.dim });
    if (r.deltas.length === 0) out.push({ text: "属性没有变化", color: PANEL_COLOR.dim });
    for (const d of r.deltas) out.push(deltaLine(d));
}

/**
 * tooltip 的全部文字：
 *   第一行：这件装备的名字（品质色）；
 *   已经穿着的：第二行"已装备（饰品 1）"，到此为止；
 *   否则每个比较槽（compareTargets）一段："对比 饰品 1：铜戒 +3"（空槽"饰品 1：空"）+ 每项属性变化一行。
 *   两个饰品槽都满时有两段（饰品 1 在前）。
 * prefer 给了时只比那一个槽（测试和以后详情框里按按钮比较用）
 */
export function compareLines(item: PanelItem, eq: EquipView, rules: Pick<ItemRules, "stats">, prefer?: EquipSlotId): TextLine[] {
    const out: TextLine[] = [{ text: itemName(item), color: qualityColor(item.quality) }];
    const targets = prefer && slotsFor(item.slot).indexOf(prefer) >= 0 ? [prefer] : compareTargets(item, eq);
    for (const slot of targets) {
        const cur = eq.equippedIn(slot);
        if (cur && cur.uid === item.uid) {
            out.push({ text: `已装备（${EQUIP_SLOT_NAMES[slot]}）`, color: PANEL_COLOR.dim });
            return out;
        }
    }
    for (const slot of targets) sectionLines(compareItem(item, eq, rules, slot), out);
    return out;
}

/** 详情框对比段的标题行 */
export const DETAIL_COMPARE_HEAD = "—— 和身上的对比 ——";

/**
 * 背包详情框里接在 itemLines 后面的对比段（选中装备就显示，不用悬停）：
 *   标题行"—— 和身上的对比 ——"（灰）；
 *   比较的槽和 tooltip 一样按 compareTargets：弓、衣服一段；饰品有空槽时只比空槽，两个槽都满时饰品 1、饰品 2 各一段；
 *   每段：有装备时"对比 弓：猎弓"，空槽时"饰品 2：该部位没有装备"（下面的变化就是装上后增加的属性，全是绿色）；
 *   （宽屏详情框宽 240，一行最多约 14 个字，标题行都控制在这个长度内）
 *   然后每项属性的差值一行（变好绿、变差红、未生效灰，见 deltaLine），没有变化写"属性没有变化"。
 *   已经穿着的（背包里不会出现，防御用）写"已装备（饰品 1）"。
 */
export function detailCompareLines(item: PanelItem, eq: EquipView, rules: Pick<ItemRules, "stats">): TextLine[] {
    const out: TextLine[] = [{ text: DETAIL_COMPARE_HEAD, color: PANEL_COLOR.dim }];
    const targets = compareTargets(item, eq);
    for (const slot of targets) {
        const cur = eq.equippedIn(slot);
        if (cur && cur.uid === item.uid) {
            out.push({ text: `已装备（${EQUIP_SLOT_NAMES[slot]}）`, color: PANEL_COLOR.dim });
            return out;
        }
    }
    for (const slot of targets) {
        const r = compareItem(item, eq, rules, slot);
        sectionLines(r, out, r.current ? undefined : `${EQUIP_SLOT_NAMES[slot]}：该部位没有装备`);
    }
    return out;
}
