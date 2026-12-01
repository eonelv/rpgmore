/**
 * 任务 2.7b 的测试：装备对比（recalc 前后的整体属性差）、筛选和排序、未生效标注、属性格式化、素材袋、读档提示、能力墙、
 * 长按和 tooltip 位置、布局纯函数，以及用假的 Laya 测背包和角色面板的打开、关闭、切换、悬停对比、装备和卸下。
 *
 * 设计数值用字面量（计划修订 #51），手算写在注释里：
 *   1 级基础攻击 20、生命 200、防御 18；弓攻击 round(7.7 × g(1)) = 8；蓝 ×1.3；强化 +5 = ×1.2；衣服生命 64、防御 round(0.65 × 18 × L) = 12。
 *   数值全部是整数：装备每项主属性四舍五入，recalc 的攻击、防御四舍五入，比例取整百分比。
 * 面板测试用真实的 Inventory 和 recalc，通过 PanelData 的结构接口调用。
 */
import { test, assert, near } from "./run.ts";
import { Inventory } from "../../src/game/items/Inventory.ts";
import { ItemInstance, affixEffectiveValue, itemMainStat } from "../../src/game/items/Item.ts";
import { recalc } from "../../src/game/combat/Stats.ts";
import {
    ABILITY_PLACEHOLDER_COUNT, InventoryView, ItemRules, LoadNotice, PANEL_COLOR, PanelItem, QUALITY_FILTERS, SLOT_FILTERS, STAT_ROWS,
    UNAPPLIED_STATS, abilityCells, detailActions, filterSort, fmtPct, fmtPoints, formatDelta, formatStat, itemLines, itemName,
    materialLabel, materialRows, nextFilter, runAction, statLines,
} from "../../src/ui/panels/PanelData.ts";
import { DETAIL_COMPARE_HEAD, compareItem, compareLines, compareTarget, compareTargets, detailCompareLines, equippedAfter, statDeltas } from "../../src/ui/panels/Compare.ts";
import { DETAIL_BUTTON_H, DETAIL_MIN_H, LongPress, detailHint, detailWindow, tooltipPos } from "../../src/ui/panels/Widgets.ts";
import { BAG_DETAIL_EXTRA, bagLayout, fitGrid } from "../../src/ui/panels/InventoryPanel.ts";
import { charLayout, wallSize } from "../../src/ui/panels/CharacterPanel.ts";
import { panelRect, contentRect } from "../../src/ui/kit/Panel.ts";

// ───────── 装备字面量 ─────────

function mk(p: Partial<ItemInstance> = {}): ItemInstance {
    return {
        uid: 1, templateId: "bow_hunter", slot: "bow", level: 1, quality: "white", mainOption: "atk",
        affixes: [], playAffixes: [], enhance: 0, rerolls: 0, ...p,
    };
}
const bow = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, ...p });
const armor = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", ...p });
const trinket = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, templateId: "trinket_ring", slot: "trinket", mainOption: "critRate", ...p });

/** 组装根要注入的纯函数（1 级） */
const RULES: ItemRules = {
    mainStat: it => itemMainStat(it),
    affixValue: a => affixEffectiveValue(a),
    stats: eq => recalc(1, eq as ItemInstance[]),
};

function quiet<T>(fn: () => T): T {
    const w = console.warn; console.warn = () => { };
    try { return fn(); } finally { console.warn = w; }
}

/** 新开局（已装 1 级白猎弓、白布衣），背包为空 */
function freshInv(): Inventory {
    const inv = new Inventory();
    inv.deserialize(undefined);
    return inv;
}

/** 空背包、空装备栏 */
function emptyInv(): Inventory {
    const inv = new Inventory();
    inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, trinket1: null, trinket2: null }, mats: {}, starterGiven: true });
    return inv;
}

const asView = (inv: Inventory) => inv as unknown as InventoryView;
const texts = (ls: { text: string }[]) => ls.map(l => l.text);

// ───────── 对比 ─────────

test("对比：白猎弓换蓝弓 +5，攻击 +4（绿）", () => {
    const inv = freshInv();
    // 现在：20 + 8 = 28；换上：20 + round(7.7 × 1.3 × 1.2 = 12.012) = 32；差 4
    const r = compareItem(bow(100, { templateId: "bow_longwind", quality: "blue", enhance: 5 }), asView(inv), RULES);
    assert.equal(r.slot, "bow");
    assert.equal(r.current.templateId, "bow_hunter");
    assert.deepEqual(r.deltas.map(d => [d.label, d.text]), [["攻击", "+4"]]);
    near(r.deltas[0].delta, 4, 1e-9);
    const lines = compareLines(bow(100, { templateId: "bow_longwind", quality: "blue", enhance: 5 }), asView(inv), RULES);
    assert.deepEqual(texts(lines), ["长风弓 +5", "对比 弓：猎弓", "攻击 +4"]);
    assert.equal(lines[2].color, PANEL_COLOR.up);
    assert.equal(lines[0].color, "#4AA3FF", "名字用品质色");
});

test("对比：反过来换回白弓，攻击 -4（红）", () => {
    const inv = emptyInv();
    inv.addItem(bow(1, { quality: "blue", enhance: 5 }));
    assert.ok(inv.equip(1));
    const lines = compareLines(bow(2), asView(inv), RULES);
    assert.deepEqual(texts(lines).slice(2), ["攻击 -4"]);
    assert.equal(lines[2].color, PANEL_COLOR.down);
});

test("对比：衣服同时比生命和防御", () => {
    const inv = freshInv();
    // 生命：round(200 + 64 × 1.3 × 1.2) = round(299.84) = 300，现在 264 → +36
    // 防御：18 + round(11.7 × 1.56 = 18.252) = 36，现在 18 + 12 = 30 → +6
    const r = compareItem(armor(100, { quality: "blue", enhance: 5 }), asView(inv), RULES);
    assert.deepEqual(r.deltas.map(d => d.label + " " + d.text), ["生命 +36", "防御 +6"]);
});

test("对比：用 recalc 算整体属性，攻击% 词条按乘区算（不只比主属性）", () => {
    const inv = freshInv();
    // 绿弓 1 级 + 攻击 5%：round((20 + round(7.7 × 1.15 = 8.855) = 9) × 1.05 = 30.45) = 30；现在 28 → +2。
    // 只比主属性的话是 9 − 8 = 1，加 5% 单件也只有约 1.5
    const g = bow(100, { quality: "green", affixes: [{ id: "atkPct", value: 0.05, boosts: 0 }] });
    const r = compareItem(g, asView(inv), RULES);
    assert.deepEqual(r.deltas.map(d => d.text), ["+2"]);
    near(r.deltas[0].delta, 2, 1e-9);
});

test("对比：空槽装上饰品；元素精通已生效（3.4），不再标注", () => {
    const inv = freshInv();
    // 暴击率饰品白装 4%：5% → 9%
    let lines = compareLines(trinket(100), asView(inv), RULES);
    assert.deepEqual(texts(lines), ["铜戒", "对比 饰品 1：空", "暴击率 +4%"]);
    // 元素精通 40：3.4 起元素伤害读取，已生效（计划修订 #107 移出未生效表）
    lines = compareLines(trinket(101, { mainOption: "mastery" }), asView(inv), RULES);
    assert.deepEqual(texts(lines).slice(2), ["元素精通 +40"]);
    assert.equal(lines[2].color, PANEL_COLOR.up);
});

test("对比：饰品选哪个槽比（先找空槽，都满比饰品 1，可以指定）", () => {
    const inv = emptyInv();
    const t = trinket(9);
    assert.equal(compareTarget(t, asView(inv)), "trinket1");
    inv.addItem(trinket(1)); inv.equip(1, "trinket1");
    assert.equal(compareTarget(t, asView(inv)), "trinket2");
    inv.addItem(trinket(2, { mainOption: "critDmg" })); inv.equip(2, "trinket2");
    assert.equal(compareTarget(t, asView(inv)), "trinket1");
    assert.equal(compareTarget(t, asView(inv), "trinket2"), "trinket2");
    assert.equal(compareTarget(bow(3), asView(inv), "trinket2"), "bow", "部位不对的 prefer 忽略");
    // 都满时和饰品 2（暴伤 10%）比：换上暴击率 4%，暴击率 +4%、暴击伤害 -10%
    const r = compareItem(t, asView(inv), RULES, "trinket2");
    assert.deepEqual(r.deltas.map(d => d.label + " " + d.text), ["暴击率 +4%", "暴击伤害 -10%"]);
});

test("对比：已经穿着的写已装备；饰品换槽身上的装备不变", () => {
    const inv = emptyInv();
    inv.addItem(trinket(1)); inv.equip(1, "trinket1");
    inv.addItem(trinket(2)); inv.equip(2, "trinket2");
    const worn = inv.equippedIn("trinket1");
    assert.deepEqual(texts(compareLines(worn, asView(inv), RULES)).slice(1), ["已装备（饰品 1）"]);
    const after = equippedAfter(asView(inv), worn, "trinket2");
    assert.deepEqual(after.map(i => i.uid), [2, 1], "互换：饰品 1 = 2，饰品 2 = 1");
    assert.deepEqual(statDeltas(RULES.stats(inv.equippedItems()), RULES.stats(after)), []);
    // 同样的属性：两个槽都满，两段都没有变化
    assert.deepEqual(texts(compareLines(trinket(3), asView(inv), RULES)).slice(1),
        ["对比 饰品 1：铜戒", "属性没有变化", "对比 饰品 2：铜戒", "属性没有变化"]);
});

test("对比：两个饰品槽都满时 tooltip 分两段，和饰品 1、饰品 2 各比一次", () => {
    const inv = emptyInv();
    inv.addItem(trinket(1)); inv.equip(1, "trinket1");                               // 暴击率 4%
    inv.addItem(trinket(2, { templateId: "trinket_charm", mainOption: "critDmg" })); inv.equip(2, "trinket2");   // 暴伤 10%
    const t = trinket(9, { mainOption: "critDmg", quality: "blue" });               // 暴伤 10% × 1.3 = 13%
    assert.deepEqual(compareTargets(t, asView(inv)), ["trinket1", "trinket2"]);
    const lines = compareLines(t, asView(inv), RULES);
    // 换掉饰品 1：暴击率 -4%，暴伤 +13%；换掉饰品 2：暴伤 +3%
    assert.deepEqual(texts(lines), [
        "铜戒", "对比 饰品 1：铜戒", "暴击率 -4%", "暴击伤害 +13%", "对比 饰品 2：护身符", "暴击伤害 +3%",
    ]);
    assert.equal(lines[2].color, PANEL_COLOR.down);
    assert.equal(lines[5].color, PANEL_COLOR.up);
    // 指定槽时只比一段
    assert.deepEqual(texts(compareLines(t, asView(inv), RULES, "trinket2")).slice(1), ["对比 饰品 2：护身符", "暴击伤害 +3%"]);
});

test("对比：只有一个饰品槽满时只和空槽比（直接装上）；弓、衣服只比一个槽", () => {
    const inv = emptyInv();
    inv.addItem(trinket(1)); inv.equip(1, "trinket1");
    const t = trinket(9, { mainOption: "critDmg" });
    assert.deepEqual(compareTargets(t, asView(inv)), ["trinket2"]);
    assert.deepEqual(texts(compareLines(t, asView(inv), RULES)).slice(1), ["对比 饰品 2：空", "暴击伤害 +10%"]);
    inv.unequip("trinket1");
    inv.addItem(trinket(3)); inv.equip(3, "trinket2");
    assert.deepEqual(compareTargets(t, asView(inv)), ["trinket1"], "空的是饰品 1");
    assert.deepEqual(compareTargets(bow(5), asView(inv)), ["bow"]);
    assert.deepEqual(compareTargets(inv.equippedIn("trinket2"), asView(inv)), ["trinket2"], "已装备的只看自己的槽");
});

// ───────── 详情框里的对比段 ─────────

test("详情对比：背包里的蓝弓 +5 对比身上的白猎弓，攻击 +4（绿）", () => {
    const inv = freshInv();
    const lines = detailCompareLines(bow(100, { templateId: "bow_longwind", quality: "blue", enhance: 5 }), asView(inv), RULES);
    assert.deepEqual(texts(lines), [DETAIL_COMPARE_HEAD, "对比 弓：猎弓", "攻击 +4"]);
    assert.equal(DETAIL_COMPARE_HEAD, "—— 和身上的对比 ——");
    assert.equal(lines[0].color, PANEL_COLOR.dim);
    assert.equal(lines[1].color, PANEL_COLOR.dim);
    assert.equal(lines[2].color, PANEL_COLOR.up);
});

test("详情对比：身上是蓝弓 +5、背包里是白弓，攻击 -4（红）；同样的属性写属性没有变化", () => {
    const inv = emptyInv();
    inv.addItem(bow(1, { quality: "blue", enhance: 5 }));
    assert.ok(inv.equip(1));
    const lines = detailCompareLines(bow(2), asView(inv), RULES);
    assert.deepEqual(texts(lines).slice(1), ["对比 弓：猎弓 +5", "攻击 -4"]);
    assert.equal(lines[2].color, PANEL_COLOR.down);
    assert.deepEqual(texts(detailCompareLines(bow(3, { quality: "blue", enhance: 5 }), asView(inv), RULES)).slice(1),
        ["对比 弓：猎弓 +5", "属性没有变化"]);
});

test("详情对比：部位没有装备时提示，装上后全是增加（绿）", () => {
    const inv = emptyInv();
    // 衣服：生命 64、防御 12（见文件头）
    const lines = detailCompareLines(armor(1), asView(inv), RULES);
    assert.deepEqual(texts(lines), [DETAIL_COMPARE_HEAD, "衣服：该部位没有装备", "生命 +64", "防御 +12"]);
    assert.ok(lines.slice(2).every(l => l.color === PANEL_COLOR.up));
    // 饰品一个槽空：只和空槽比（和 tooltip 的 compareTargets 一样）
    inv.addItem(trinket(2)); inv.equip(2, "trinket1");
    assert.deepEqual(texts(detailCompareLines(trinket(3, { mainOption: "critDmg" }), asView(inv), RULES)).slice(1),
        ["饰品 2：该部位没有装备", "暴击伤害 +10%"]);
});

test("详情对比：两个饰品槽都满时饰品 1、饰品 2 各一段；未生效的灰色标注；已穿着的写已装备", () => {
    const inv = emptyInv();
    inv.addItem(trinket(1)); inv.equip(1, "trinket1");                               // 暴击率 4%
    inv.addItem(trinket(2, { templateId: "trinket_charm", mainOption: "critDmg" })); inv.equip(2, "trinket2");   // 暴伤 10%
    const t = trinket(9, { mainOption: "critDmg", quality: "blue", affixes: [{ id: "moveSpeed", value: 0.02, boosts: 0 }] });
    const lines = detailCompareLines(t, asView(inv), RULES);
    // 和 tooltip 同样的两段（见"两个饰品槽都满时 tooltip 分两段"），多一条移速 +2%（未生效）
    assert.deepEqual(texts(lines), [
        DETAIL_COMPARE_HEAD,
        "对比 饰品 1：铜戒", "暴击率 -4%", "暴击伤害 +13%", "移速 +2%（未生效）",
        "对比 饰品 2：护身符", "暴击伤害 +3%", "移速 +2%（未生效）",
    ]);
    assert.deepEqual(lines.slice(2).map(l => l.color), [PANEL_COLOR.down, PANEL_COLOR.up, PANEL_COLOR.dim, PANEL_COLOR.dim, PANEL_COLOR.up, PANEL_COLOR.dim]);
    assert.deepEqual(texts(detailCompareLines(inv.equippedIn("trinket2"), asView(inv), RULES)), [DETAIL_COMPARE_HEAD, "已装备（饰品 2）"]);
});

test("详情滚动窗口：放得下全部显示；放不下最后一行留给提示，offset 夹到范围内", () => {
    assert.deepEqual(detailWindow(5, 9, 3), { start: 0, count: 5, below: 0, hint: false }, "放得下时不滚");
    assert.deepEqual(detailWindow(9, 9, 0), { start: 0, count: 9, below: 0, hint: false });
    // 20 行放进 11 行：显示 10 行 + 提示，最多滚到 10
    assert.deepEqual(detailWindow(20, 11, 0), { start: 0, count: 10, below: 10, hint: true });
    assert.deepEqual(detailWindow(20, 11, 4), { start: 4, count: 10, below: 6, hint: true });
    assert.deepEqual(detailWindow(20, 11, 99), { start: 10, count: 10, below: 0, hint: true });
    assert.deepEqual(detailWindow(20, 11, -3), { start: 0, count: 10, below: 10, hint: true });
    assert.deepEqual(detailWindow(20, 11, NaN).start, 0);
    assert.deepEqual(detailWindow(3, 0, 0), { start: 0, count: 0, below: 3, hint: false }, "一行都放不下时什么都不显示");
    assert.equal(detailHint(0, 10), "▼ 下面还有 10 行");
    assert.equal(detailHint(10, 0), "▲ 上面还有 10 行");
});

test("布局：窄屏详情框至少比 DETAIL_MIN_H 高 2 行，格子下面剩的高度也给详情", () => {
    assert.equal(BAG_DETAIL_EXTRA, 38);
    for (const notice of [false, true]) {
        const N = bagLayout(357.7, 526, notice);
        assert.ok(N.detailH >= DETAIL_MIN_H + BAG_DETAIL_EXTRA);
        assert.ok(N.gridY + N.grid.h + 8 >= N.detailY - 0.5, "格子和详情之间只隔 GAP");
        assert.equal(N.detailY + N.detailH, 526, "详情贴底");
    }
});

// ───────── 筛选和排序 ─────────

test("筛选：按部位、品质；排序：品质 → 等级 → 强化 → 部位 → 获得先后", () => {
    const items = [
        bow(1), armor(2, { quality: "blue" }), trinket(3, { quality: "blue", level: 5 }), bow(4, { quality: "blue", level: 5, enhance: 3 }),
        bow(5, { quality: "purple" }), armor(6), bow(7, { quality: "blue", level: 5, enhance: 5 }),
    ];
    // 4 和 7 同品质、同等级、同部位，强化 3 < 5：7 在前（去掉强化这一级会按 uid 排成 4、7）
    assert.deepEqual(filterSort(items, "all", "all").map(i => i.uid), [5, 7, 4, 3, 2, 1, 6]);
    assert.deepEqual(filterSort(items, "bow", "all").map(i => i.uid), [5, 7, 4, 1]);
    assert.deepEqual(filterSort(items, "all", "blue").map(i => i.uid), [7, 4, 3, 2]);
    assert.deepEqual(filterSort(items, "armor", "white").map(i => i.uid), [6]);
    assert.deepEqual(filterSort(items, "trinket", "orange"), []);
    assert.deepEqual(items.map(i => i.uid), [1, 2, 3, 4, 5, 6, 7], "不改传入的数组");
});

test("筛选按钮循环：全部 → 弓 → 衣服 → 饰品 → 全部；品质 全部 → 白 … 橙 → 全部", () => {
    assert.deepEqual([...SLOT_FILTERS], ["all", "bow", "armor", "trinket"]);
    assert.equal(nextFilter(SLOT_FILTERS, "trinket"), "all");
    assert.equal(nextFilter(SLOT_FILTERS, "all"), "bow");
    assert.deepEqual([...QUALITY_FILTERS], ["all", "white", "green", "blue", "purple", "orange"]);
    assert.equal(nextFilter(QUALITY_FILTERS, "orange"), "all");
});

// ───────── 详情和未生效 ─────────

test("详情：名字、品质行、主属性、词条；未生效的标注（#87 ②）", () => {
    const it = bow(1, {
        templateId: "bow_longwind", quality: "purple", level: 12, enhance: 5,
        affixes: [{ id: "atkPct", value: 0.05, boosts: 1 }, { id: "fireDmg", value: 0.08, boosts: 0 }],
        playAffixes: ["triShot"],
    });
    const lines = itemLines(it, RULES);
    // 攻击 7.7 × 1.05^11 × 1.5 × 1.2 = 23.705… → 24；攻击% 5% × 1.5 = 7.5% → 8%
    assert.deepEqual(texts(lines), [
        "长风弓 +5", "史诗 · 弓 · 等级 12", "攻击 24", "攻击 +8%", "火伤 +8%", "三连：每第 5 次普攻射出 3 支箭（未生效）",
    ]);
    assert.equal(lines[0].color, "#B36BFF");
    assert.equal(lines[3].color, PANEL_COLOR.up);
    assert.equal(lines[4].color, PANEL_COLOR.up);    // 火伤 3.4 起生效（#107）
    assert.equal(lines[5].color, PANEL_COLOR.dim);
});

test("详情：衣服两项主属性；饰品的攻速、移速、灵息标注未生效（精通、对精英增伤、冷却已生效）", () => {
    assert.deepEqual(texts(itemLines(armor(1), RULES)).slice(2), ["生命 64", "防御 12"]);
    const t = trinket(2, {
        mainOption: "mastery", quality: "blue",
        affixes: [{ id: "eliteDmg", value: 0.05, boosts: 0 }, { id: "maxStamina", value: 10, boosts: 0 }],
    });
    // 精通 40 × 1.3 = 52
    assert.deepEqual(texts(itemLines(t, RULES)).slice(2), ["元素精通 52", "对精英/首领增伤 +5%", "灵息上限 +10（未生效）"]);
    const c = trinket(3, { affixes: [{ id: "critDmg", value: 0.06, boosts: 0 }, { id: "cdr", value: 0.03, boosts: 0 }] });
    assert.deepEqual(texts(itemLines(c, RULES)).slice(2), ["暴击率 4%", "暴击伤害 +6%", "冷却缩减 +3%"]);
});

test("未生效的属性表：攻速、移速、灵息上限（#107 移出元素增伤、对精英增伤、精通、冷却）", () => {
    assert.deepEqual([...UNAPPLIED_STATS].sort(), ["attackSpeed", "maxStamina", "moveSpeed"]);
});

test("名字：没强化不写 +0；模板未知写 id", () => {
    assert.equal(itemName(bow(1)), "猎弓");
    assert.equal(itemName(bow(1, { enhance: 15 })), "猎弓 +15");
    assert.equal(itemName(bow(1, { templateId: "nope" })), "nope");
});

// ───────── 属性格式 ─────────

test("格式化：点数取整数、百分比取整百分比", () => {
    assert.equal(fmtPoints(27.72), "28");
    assert.equal(fmtPoints(20), "20");
    assert.equal(fmtPoints(29.96), "30");
    assert.equal(fmtPoints(150.4), "150");
    assert.equal(fmtPoints(NaN), "0");
    assert.equal(fmtPct(0.05), "5%");
    assert.equal(fmtPct(0.073), "7%");
    assert.equal(fmtPct(1.5), "150%");
    assert.equal(fmtPct(0.0004), "0%");
    const row = (k: string) => STAT_ROWS.find(r => r.key === k);
    assert.equal(formatStat(row("attackSpeed"), 0.03), "+3%");
    assert.equal(formatStat(row("maxHp"), 263.6), "264");
    assert.equal(formatDelta(row("atk"), 0.04), null, "四舍五入为 0 的不显示");
    assert.equal(formatDelta(row("critRate"), -0.1), "-10%");
    assert.equal(formatDelta(row("maxHp"), 36), "+36");
});

test("属性列表：设计 02 §2 的 10 项，1 级裸装的字面量", () => {
    assert.deepEqual(texts(statLines(recalc(1, []))), [
        "攻击  20", "生命  200", "防御  18", "暴击率  5%", "暴击伤害  150%",
        "元素精通  0", "攻速  +0%（未生效）", "移速  +0%（未生效）", "冷却缩减  0%", "灵息上限  100（未生效）",
    ]);
});

// ───────── 素材、按钮、读档提示、能力墙 ─────────

test("素材袋：按素材表顺序，只列有的；999 标已满", () => {
    const inv = emptyInv();
    inv.addMaterial("copper", 1200);
    inv.addMaterial("oak", 12);
    const rows = materialRows(inv);
    assert.deepEqual(rows.map(materialLabel), ["橡木  12", "铜矿  999（已满）"]);
    assert.deepEqual(materialRows(emptyInv()), []);
});

test("详情按钮：弓一个装备，饰品两个槽，装备栏里的卸下；执行走 Inventory", () => {
    assert.deepEqual(detailActions(bow(1), null).map(a => a.label), ["装备"]);
    assert.deepEqual(detailActions(trinket(1), null).map(a => a.label), ["装到饰品 1", "装到饰品 2"]);
    assert.deepEqual(detailActions(bow(1), "bow"), [{ label: "卸下", kind: "unequip", slot: "bow" }]);
    const inv = emptyInv();
    inv.addItem(trinket(5));
    const t = inv.items[0];
    assert.equal(runAction(inv, t, detailActions(t, null)[1]), null);
    assert.equal(inv.equippedIn("trinket2").uid, 5);
    assert.equal(inv.equippedIn("trinket1"), null);
    for (let i = 0; i < 60; i++) inv.addItem(bow(100 + i));
    assert.equal(runAction(inv, t, detailActions(t, "trinket2")[0]), "背包已满，不能卸下");
    assert.equal(inv.equippedIn("trinket2").uid, 5);
});

test("读档修正：同一次读档只提示一次，文字简短，详情打到控制台", () => {
    const n = new LoadNotice();
    const logs: string[] = [];
    const w = console.warn; console.warn = (s: string) => logs.push(s);
    try {
        const inv = new Inventory();
        inv.deserialize({ nextUid: 1, items: [{ uid: 0 }, { uid: 3, templateId: "bad" }], equipped: {}, mats: {}, starterGiven: true } as any);
        logs.length = 0;
        assert.equal(n.check(inv.loadWarnings), "读档时修正了 2 处背包数据，详情见控制台");
        assert.equal(logs.length, 1);
        assert.ok(logs[0].indexOf("未知模板 bad") >= 0);
        assert.equal(n.check(inv.loadWarnings), null, "第二次打开不再提示");
        inv.deserialize({ nextUid: 1, items: [], equipped: {}, mats: {}, starterGiven: true } as any);
        assert.equal(n.check(inv.loadWarnings), null, "没有修正");
    } finally { console.warn = w; }
});

test("能力墙：阶段 2 没有能力，13 个剪影写获得地点：？；有数据时已获得的亮", () => {
    const cells = abilityCells(null);
    assert.equal(cells.length, 13);
    assert.equal(ABILITY_PLACEHOLDER_COUNT, 13);
    assert.ok(cells.every(c => !c.lit && c.caption === "获得地点：？" && c.icon === "？"));
    const v = abilityCells({ entries: [{ id: "swim", name: "游泳", obtained: true, where: "明月湖" }, { id: "climb", name: "攀爬", obtained: false, where: "迷雾林" }] });
    assert.deepEqual(v, [{ icon: "游泳", caption: "游泳", lit: true }, { icon: "？", caption: "获得地点：？", lit: false }]);
});

// ───────── 长按、tooltip 位置、布局 ─────────

test("长按：0.45 秒触发一次；松手前移出不触发", () => {
    const p = new LongPress();
    p.down(7);
    assert.equal(p.update(0.3), -1);
    assert.equal(p.update(0.2), 7);
    assert.equal(p.pressed, true);
    assert.equal(p.update(1), -1, "只触发一次");
    assert.equal(p.up(), true);
    p.down(2);
    p.update(0.4);
    assert.equal(p.up(), false);
    assert.equal(p.update(1), -1);
    p.down(1);
    assert.equal(p.update(NaN), -1);
    assert.equal(p.update(-5), -1);
});

test("tooltip 位置：优先在格子右边，放不下放左边，再不行放上下；都在舞台内", () => {
    assert.deepEqual(tooltipPos(100, 100, 64, 64, 240, 200, 1334, 750), { x: 172, y: 100 });
    assert.deepEqual(tooltipPos(1100, 100, 64, 64, 240, 200, 1334, 750), { x: 852, y: 100 });
    assert.deepEqual(tooltipPos(100, 700, 64, 64, 240, 200, 1334, 750), { x: 172, y: 542 }, "靠下时往上挪");
    // 竖屏 421 宽：左右都放不下，放在格子上方、水平居中后夹到舞台内
    const p = tooltipPos(200, 400, 40, 40, 240, 200, 421, 750);
    assert.deepEqual(p, { x: 100, y: 192 });
    const q = tooltipPos(200, 100, 40, 40, 240, 200, 421, 750);
    assert.equal(q.y, 148, "上方放不下时放下方");
});

test("布局：横屏 60 格 64 像素 10 列放得下（面板宽 1000）；竖屏缩小格子，详情在下面", () => {
    // 面板 1000 × 640。背包有页签：内容区上边 48 + 36 + 10 = 94，高 640 − 94 − 20 = 526，宽 1000 − 40 = 960
    assert.deepEqual(contentRect(1000, 640, true), { x: 20, y: 94, w: 960, h: 526 });
    // 格子区宽 960 − 240 − 16 = 704 → 64 像素 10 列（694），6 行高 414，加顶部 38 = 452 ≤ 526
    const L = bagLayout(960, 526, false);
    assert.equal(L.wide, true);
    assert.deepEqual([L.grid.cols, L.grid.size, L.grid.w, L.grid.h], [10, 64, 694, 414]);
    assert.equal(bagLayout(960, 526, true).grid.size, 64, "有读档提示也放得下");
    // 竖屏舞台 421.7 × 750：面板宽 397.7，内容区 357.7 × 526
    const N = bagLayout(357.7, 526, true);
    assert.equal(N.wide, false);
    assert.ok(N.grid.size >= 24 && N.grid.size < 64);
    assert.ok(N.gridY + N.grid.h <= N.detailY, "格子和详情不重叠");
    assert.ok(N.detailY + N.detailH <= 526);
    assert.equal(fitGrid(60, 100, 10).size, 24, "放不下时用最小边长");
    // 能力墙 13 格：竖屏 357.7 宽 4 列 4 行；宽 4 × 80 − 8 = 312，高 4 × (44 + 16 + 8) − 8 = 264
    assert.deepEqual(wallSize(13, 4), { w: 312, h: 264 });
});

/** fixedheight 下的三种舞台：375×667 竖屏、1080×2340 竖屏、1334×750 横屏 */
const STAGES: [string, number, number][] = [
    ["375×667", 750 * 375 / 667, 750],
    ["1080×2340", 750 * 1080 / 2340, 750],
    ["1334×750", 1334, 750],
];

/** 矩形在 [0, w] × [0, h] 内（留 0.5 像素的浮点余量） */
function inside(b: { x: number; y: number; w: number; h: number }, w: number, h: number): boolean {
    return b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5;
}

for (const [name, W, H] of STAGES) {
    test(`布局 ${name}：背包"装备"页的格子、详情在内容区和舞台内`, () => {
        const r = panelRect(W, H, 1000, 640), c = contentRect(r.w, r.h, true);
        for (const notice of [false, true]) {
            const L = bagLayout(c.w, c.h, notice);
            const boxes = [
                { x: 0, y: 0, w: L.filterW * 2 + 8, h: 30 },
                { x: L.gridX, y: L.gridY, w: L.grid.w, h: L.grid.h },
                { x: L.detailX, y: L.detailY, w: L.detailW, h: L.detailH },
            ];
            for (const b of boxes) {
                assert.ok(inside(b, c.w, c.h), `${JSON.stringify(b)} 超出内容区 ${c.w}×${c.h}`);
                assert.ok(inside({ ...b, x: b.x + r.x + c.x, y: b.y + r.y + c.y }, W, H), "超出舞台");
            }
            assert.ok(L.gridY + L.grid.h <= L.detailY || L.gridX + L.grid.w <= L.detailX, "格子和详情不重叠");
        }
    });
}
// ───────── 假的 Laya ─────────

type Handler = { caller: unknown; fn: (e?: any) => void };
/** 假的 Graphics：记下画过的矩形（相对节点，clear 时清空），布局测试按它算节点实际占的范围 */
class FakeGraphics {
    rects: { x: number; y: number; w: number; h: number }[] = [];
    clear() { this.rects.length = 0; }
    drawRect(x: number, y: number, w: number, h: number) { this.rects.push({ x, y, w, h }); }
    draw9Grid(_t: unknown, x: number, y: number, w: number, h: number) { this.rects.push({ x, y, w, h }); }
    drawTexture(_t: unknown, x: number, y: number, w: number, h: number) { this.rects.push({ x, y, w, h }); }
    drawLine() { } drawCircle() { }
}
/** 假的 Sprite 新建了多少个（节点计数用例） */
let spritesCreated = 0;
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; parent: FakeSprite = null;
    visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0; mouseEnabled = false; destroyed = false; name = "";
    private h = new Map<string, Handler[]>();
    constructor() { spritesCreated++; }
    addChild(c: FakeSprite) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.children.push(c); c.parent = this; return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite {
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; align = ""; valign = ""; wordWrap = false;
    get textHeight() { return this.fontSize; }
}

function withLaya<T>(fn: (stage: FakeSprite) => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750, mouseX: 0, mouseY: 0 });
    g.Laya = {
        Sprite: FakeSprite, Text: FakeText, stage,
        Event: { RESIZE: "resize", CLICK: "click", MOUSE_DOWN: "mousedown", MOUSE_UP: "mouseup", MOUSE_OVER: "mouseover", MOUSE_OUT: "mouseout", MOUSE_MOVE: "mousemove", MOUSE_WHEEL: "mousewheel" },
    };
    try { return fn(stage); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

async function loadPanels() {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    const { Panel } = await import("../../src/ui/kit/Panel.ts");
    const { InventoryPanel } = await import("../../src/ui/panels/InventoryPanel.ts");
    const { CharacterPanel } = await import("../../src/ui/panels/CharacterPanel.ts");
    // 图片都"加载成功"（假纹理），不打缺图警告
    const assets = () => new UiAssets(async urls => urls.map(u => ({ url: u }) as unknown as Laya.Texture));
    return { assets, Panel, InventoryPanel, CharacterPanel };
}

test("Panel：叠开两个面板，关掉一个计数正确减少；top、closeTop、closeAll", async () => {
    const { assets, Panel } = await loadPanels();
    withLaya(() => {
        const a = new Panel({ key: "a", title: "A", width: 400, height: 300 }, assets());
        const b = new Panel({ key: "b", title: "B", width: 400, height: 300 }, assets());
        let opens = 0, closes = 0;
        for (const p of [a, b]) { p.onOpen = () => opens++; p.onClose = () => closes++; }
        assert.equal(Panel.anyOpen, false);
        assert.equal(Panel.top, null);
        assert.equal(Panel.closeTop(), false, "没有面板时什么都不做");
        a.open(); b.open(); a.open();
        assert.equal(opens, 2, "重复 open 不重复调 onOpen");
        assert.equal(Panel.top, b);
        b.close();
        assert.equal(Panel.anyOpen, true, "还剩 a");
        assert.equal(Panel.top, a);
        assert.equal(Panel.closeTop(), true);
        assert.equal(Panel.anyOpen, false);
        assert.equal(closes, 2);
        a.open(); b.open();
        assert.equal(Panel.closeAll(), 2);
        assert.equal(Panel.anyOpen, false);
        a.open();
        a.destroy();
        assert.equal(Panel.anyOpen, false, "destroy 时开着也会减掉");
        assert.equal(closes, 5);
        b.destroy();
    });
});

test("Panel.hitBody：点在面板本体上为真，遮罩上为假", async () => {
    const { assets, Panel } = await loadPanels();
    withLaya(() => {
        const a = new Panel({ key: "a", title: "A", width: 400, height: 300 }, assets());
        assert.equal(Panel.hitBody(667, 375), false, "关着时为假");
        a.open();
        // 面板居中：x 467~867，y 225~525
        assert.equal(Panel.hitBody(667, 375), true);
        assert.equal(Panel.hitBody(1300, 300), false);
        a.destroy();
    });
});

/** 建背包面板和角色面板（1 级，开局白装 + 背包里一把蓝弓 +5） */
async function mkPanels(touch = false) {
    const { assets, Panel, InventoryPanel, CharacterPanel } = await loadPanels();
    const inv = freshInv();
    inv.addItem(bow(100, { templateId: "bow_longwind", quality: "blue", enhance: 5 }));
    inv.addMaterial("oak", 3);
    const wallet = { gold: 57 };
    return withLaya(stage => {
        const a = assets();
        const bag = new InventoryPanel({ assets: a, inv: asView(inv), rules: RULES, gold: wallet, touch });
        const ch = new CharacterPanel({ assets: a, inv: asView(inv), rules: RULES, stats: () => RULES.stats(inv.equippedItems()), level: () => 1, abilities: null });
        return { Panel, bag, ch, inv, stage };
    });
}

test("背包面板：打开显示格子、格数和金币；I 再按一次关闭；同一时间只开一个面板", async () => {
    const { Panel, bag, ch } = await mkPanels();
    withLaya(() => {
        bag.toggle();
        assert.equal(bag.isOpen, true);
        assert.deepEqual(bag.shown.map(i => i.uid), [100]);
        assert.equal(bag.grid.slots[0].current.quality, "blue");
        assert.equal(bag.grid.slots[1].current, null);
        assert.equal(bag.grid.slots.length, 60, "固定 60 格");
        assert.equal((bag as any).barText.text, "1/60   金币 57");
        ch.toggle();
        assert.equal(bag.isOpen, false, "开角色面板时背包关掉");
        assert.equal(Panel.top, ch.panel);
        bag.toggle();
        assert.equal(ch.isOpen, false);
        bag.toggle();
        assert.equal(Panel.anyOpen, false);
        bag.destroy(); ch.destroy();
    });
});

test("背包面板：悬停弹出对比 tooltip（攻击 +4），移开消失", async () => {
    const { bag, ch } = await mkPanels(false);
    withLaya(() => {
        bag.open();
        const s = bag.grid.slots[0].view as unknown as FakeSprite;
        s.event("mouseover");
        assert.equal(bag.tooltip.visible, true);
        assert.deepEqual(bag.tooltip.lines, ["长风弓 +5", "对比 弓：猎弓", "攻击 +4"]);
        s.event("mouseout");
        assert.equal(bag.tooltip.visible, false);
        (bag.grid.slots[1].view as unknown as FakeSprite).event("mouseover");
        assert.equal(bag.tooltip.visible, false, "空格不弹");
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：两个饰品槽都满时，悬停 tooltip 两段都显示", async () => {
    const { bag, ch, inv } = await mkPanels(false);
    withLaya(() => {
        inv.addItem(trinket(201)); inv.equip(201, "trinket1");
        inv.addItem(trinket(202, { mainOption: "critDmg" })); inv.equip(202, "trinket2");
        inv.addItem(trinket(203, { mainOption: "critDmg", quality: "blue" }));
        bag.open();
        const i = bag.shown.findIndex(it => it.uid === 203);
        (bag.grid.slots[i].view as unknown as FakeSprite).event("mouseover");
        assert.deepEqual(bag.tooltip.lines, [
            "铜戒", "对比 饰品 1：铜戒", "暴击率 -4%", "暴击伤害 +13%", "对比 饰品 2：铜戒", "暴击伤害 +3%",
        ]);
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：手机长按 0.45 秒弹出，松手消失；按一下不弹", async () => {
    const { bag, ch, stage } = await mkPanels(true);
    withLaya(() => {
        bag.open();
        const s = bag.grid.slots[0].view as unknown as FakeSprite;
        s.event("mouseover");
        assert.equal(bag.tooltip.visible, false, "手机上不看悬停");
        s.event("mousedown");
        bag.update(0.2);
        assert.equal(bag.tooltip.visible, false);
        bag.update(0.3);
        assert.deepEqual(bag.tooltip.lines.slice(2), ["攻击 +4"]);
        stage.event("mouseup");
        assert.equal(bag.tooltip.visible, false);
        s.event("mousedown"); bag.update(0.1); stage.event("mouseup"); bag.update(1);
        assert.equal(bag.tooltip.visible, false);
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：选中显示详情，点装备换上（旧弓回到背包），角色面板属性跟着变", async () => {
    const { bag, ch, inv } = await mkPanels();
    withLaya(() => {
        bag.open();
        (bag.grid.slots[0].view as unknown as FakeSprite).event("mousedown");
        assert.equal(bag.selected, 100);
        assert.deepEqual(bag.detail.lines.slice(0, 3), ["长风弓 +5", "精良 · 弓 · 等级 1", "攻击 12"]);
        assert.deepEqual(bag.detail.buttonLabels, ["装备"]);
        (bag.detail.buttons[0].view as unknown as FakeSprite).event("click");
        assert.equal(inv.equippedIn("bow").uid, 100);
        assert.deepEqual(bag.shown.map(i => i.templateId), ["bow_hunter"]);
        assert.equal(bag.detail.statusText, "已装备到弓：长风弓 +5");
        assert.equal(bag.selected, -1);
        ch.open();
        // 20 + 12.012 = 32.012
        assert.equal(ch.statTexts[0], "攻击  32");
        ch.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：选中装备，详情在属性下面直接显示和身上的对比（不用悬停）", async () => {
    const { bag, ch } = await mkPanels();
    withLaya(() => {
        bag.open();
        (bag.grid.slots[0].view as unknown as FakeSprite).event("mousedown");
        // 长风弓 +5：攻击 round(7.7 × 1.3 × 1.2 = 12.012) = 12；对比身上的白猎弓 +4
        assert.deepEqual(bag.detail.lines, ["长风弓 +5", "精良 · 弓 · 等级 1", "攻击 12", DETAIL_COMPARE_HEAD, "对比 弓：猎弓", "攻击 +4"]);
        assert.equal(bag.tooltip.visible, false, "选中不弹 tooltip");
        assert.deepEqual(bag.detail.buttonLabels, ["装备"]);
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("角色面板：选中身上的装备，详情只有装备本身（没有对比段）", async () => {
    const { bag, ch } = await mkPanels();
    withLaya(() => {
        ch.open();
        (ch.slots.slots[0].view as unknown as FakeSprite).event("mousedown");
        assert.deepEqual(ch.detail.lines, ["猎弓", "普通 · 弓 · 等级 1", "攻击 8"]);
        assert.equal(ch.detail.allLines.indexOf(DETAIL_COMPARE_HEAD), -1);
        ch.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：筛选按钮循环，饰品两个装备按钮选槽", async () => {
    const { bag, ch, inv } = await mkPanels();
    withLaya(() => {
        inv.addItem(trinket(200));
        bag.open();
        assert.equal(bag.shown.length, 2);
        const sb = bag.slotFilterBtn.view as unknown as FakeSprite;
        sb.event("click");
        assert.equal(bag.filters.slot, "bow");
        assert.equal(bag.slotFilterBtn.label, "部位：弓");
        assert.deepEqual(bag.shown.map(i => i.uid), [100]);
        sb.event("click"); sb.event("click");
        assert.deepEqual(bag.shown.map(i => i.uid), [200]);
        (bag.grid.slots[0].view as unknown as FakeSprite).event("mousedown");
        assert.deepEqual(bag.detail.buttonLabels, ["装到饰品 1", "装到饰品 2"]);
        (bag.detail.buttons[1].view as unknown as FakeSprite).event("click");
        assert.equal(inv.equippedIn("trinket2").uid, 200);
        (bag.qualityFilterBtn.view as unknown as FakeSprite).event("click");
        assert.equal(bag.filters.quality, "white");
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：素材页显示名字和数量", async () => {
    const { bag, ch, inv } = await mkPanels();
    withLaya(() => {
        inv.addMaterial("copper", 999);
        bag.open();
        bag.panel.selectTab(1);
        assert.deepEqual(bag.materialTexts, ["橡木  3", "铜矿  999（已满）"]);
        bag.close(); bag.destroy(); ch.destroy();
    });
});

test("背包面板：读档有修正时顶部提示一次（#90）", async () => {
    const { assets, InventoryPanel } = await loadPanels();
    const inv = quiet(() => { const i = new Inventory(); i.deserialize({ nextUid: 1, items: [{ uid: 0 }], equipped: {}, mats: {}, starterGiven: true } as any); return i; });
    withLaya(() => {
        const bag = new InventoryPanel({ assets: assets(), inv: asView(inv), rules: RULES, gold: { gold: 0 }, touch: false });
        quiet(() => bag.open());
        assert.equal(bag.noticeShown, "读档时修正了 1 处背包数据，详情见控制台");
        bag.close();
        bag.open();
        assert.equal(bag.noticeShown, "", "第二次打开不再提示");
        bag.close(); bag.destroy();
    });
});

// ───────── 真实节点树的检查（第 2 次复核：不用布局函数的矩形，直接读节点） ─────────

type Rect = { x: number; y: number; w: number; h: number };

/** 文字节点占的范围：设了 size 的用 size；没设的按字数估算（中文 1 个字号宽，ASCII 0.6 个） */
function textExtent(t: FakeText): { w: number; h: number } {
    if (t.width > 0) return { w: t.width, h: t.height || t.fontSize };
    let w = 0;
    for (const ch of t.text) w += ch.charCodeAt(0) > 255 ? t.fontSize : t.fontSize * 0.6;
    return { w, h: t.text ? t.fontSize : 0 };
}

/**
 * 从 root 往下递归，只看 visible 的节点（不可见的连子树一起跳过），按 x、y 累加父节点偏移，
 * 收集每个节点实际占的矩形（坐标相对 root）：graphics 画的每个矩形、节点自己的 width × height、文字的估算范围
 */
function visibleRects(root: FakeSprite, skip: FakeSprite[] = []): { node: FakeSprite; r: Rect }[] {
    const out: { node: FakeSprite; r: Rect }[] = [];
    const walk = (n: FakeSprite, ox: number, oy: number) => {
        for (const c of n.children) {
            if (!c.visible || skip.indexOf(c) >= 0) continue;
            const x = ox + c.x, y = oy + c.y;
            for (const g of c.graphics.rects) out.push({ node: c, r: { x: x + g.x, y: y + g.y, w: g.w, h: g.h } });
            if (c instanceof FakeText) {
                const e = textExtent(c);
                if (e.w > 0) out.push({ node: c, r: { x, y, w: e.w, h: e.h } });
            } else if (c.width > 0 && c.height > 0) out.push({ node: c, r: { x, y, w: c.width, h: c.height } });
            walk(c, x, y);
        }
    };
    walk(root, 0, 0);
    return out;
}

/** 节点在舞台上的位置（一路加父节点的 x、y） */
function absPos(n: FakeSprite): { x: number; y: number } {
    let x = 0, y = 0;
    for (let c = n; c; c = c.parent) { x += c.x; y += c.y; }
    return { x, y };
}

/** 子树的节点总数（含自己） */
function countNodes(n: FakeSprite): number {
    let k = 1;
    for (const c of n.children) k += countNodes(c);
    return k;
}

/** 内容区所有可见节点都在内容区里，换算到舞台坐标也在舞台里 */
function assertAllInside(content: FakeSprite, cw: number, ch: number, W: number, H: number, tag: string, skip: FakeSprite[] = []) {
    const rects = visibleRects(content, skip);
    assert.ok(rects.length > 0, `${tag}：没有可见节点`);
    const o = absPos(content);
    for (const { node, r } of rects) {
        const label = node instanceof FakeText ? `文字"${node.text}"` : "节点";
        assert.ok(inside(r, cw, ch), `${tag}：${label} ${JSON.stringify(r)} 超出内容区 ${cw.toFixed(1)}×${ch}`);
        assert.ok(inside({ ...r, x: r.x + o.x, y: r.y + o.y }, W, H), `${tag}：${label} 超出舞台 ${W.toFixed(1)}×${H}`);
    }
    return rects.length;
}

for (const [name, W, H] of STAGES) {
    test(`布局 ${name}：角色面板三个页签，遍历真实节点树，可见节点都在内容区和舞台内；其他页隐藏`, async () => {
        const { assets, CharacterPanel } = await loadPanels();
        const inv = freshInv();
        withLaya(stage => {
            (stage as any).width = W; (stage as any).height = H;
            const ch = new CharacterPanel({ assets: assets(), inv: asView(inv), rules: RULES, stats: () => RULES.stats(inv.equippedItems()), level: () => 1, abilities: null });
            ch.open();
            const p = ch.panel;
            const content = p.content as unknown as FakeSprite;
            const cw = p.contentWidth, chh = p.contentHeight;
            assert.equal(Math.round(chh), 526, "有页签：内容区高 526");
            // 内容区的前三个子节点是三个页签的根
            const pages = content.children.slice(0, 3);
            for (let t = 0; t < 3; t++) {
                p.selectTab(t);
                assert.deepEqual(pages.map(pg => pg.visible), [0, 1, 2].map(i => i === t), `页签 ${t}：只有当前页可见`);
                assertAllInside(content, cw, chh, W, H, `${name} 页签 ${t}`);
            }
            // 选中一件装备（详情有文字和"卸下"按钮）再查一次装备页
            p.selectTab(0);
            (ch.slots.slots[0].view as unknown as FakeSprite).event("mousedown");
            assert.deepEqual(ch.detail.buttonLabels, ["卸下"]);
            assertAllInside(content, cw, chh, W, H, `${name} 装备页（选中）`);
            // 世界能力页：13 格节点都可见
            p.selectTab(2);
            const wall = pages[2].children.find(c => c.children.length >= 13);
            assert.equal(wall.children.filter(c => c.visible).length, 13);
            ch.destroy();
        });
    });

    test(`布局 ${name}：背包两个页签，遍历真实节点树，可见节点都在内容区和舞台内`, async () => {
        const { assets, InventoryPanel } = await loadPanels();
        const inv = freshInv();
        for (let i = 0; i < 60; i++) inv.addItem(bow(100 + i, { quality: "blue" }));
        inv.addMaterial("oak", 12); inv.addMaterial("copper", 999); inv.addMaterial("plantain", 5); inv.addMaterial("wolfHide", 1);
        withLaya(stage => {
            (stage as any).width = W; (stage as any).height = H;
            const bag = new InventoryPanel({ assets: assets(), inv: asView(inv), rules: RULES, gold: { gold: 123456 }, touch: false });
            bag.open();
            const p = bag.panel, content = p.content as unknown as FakeSprite;
            const tip = bag.tooltip.view as unknown as FakeSprite;
            (bag.grid.slots[0].view as unknown as FakeSprite).event("mousedown");
            assertAllInside(content, p.contentWidth, p.contentHeight, W, H, `${name} 背包装备页`, [tip]);
            p.selectTab(1);
            assertAllInside(content, p.contentWidth, p.contentHeight, W, H, `${name} 背包素材页`, [tip]);
            bag.close(); bag.destroy();
        });
    });

    test(`布局 ${name}：选中饰品、两个槽都满时详情很长（20 行），放不下就滚动，装备按钮始终在内容区里`, async () => {
        const { assets, InventoryPanel } = await loadPanels();
        const inv = emptyInv();
        inv.addItem(bow(1)); inv.equip(1);
        inv.addItem(armor(2)); inv.equip(2);
        inv.addItem(trinket(3, { quality: "orange", affixes: [{ id: "attackSpeed", value: 0.03, boosts: 0 }, { id: "moveSpeed", value: 0.02, boosts: 0 }] }));
        inv.equip(3, "trinket1");
        inv.addItem(trinket(4, { templateId: "trinket_charm", quality: "orange", mainOption: "critDmg", affixes: [{ id: "cdr", value: 0.03, boosts: 0 }, { id: "maxStamina", value: 10, boosts: 0 }] }));
        inv.equip(4, "trinket2");
        inv.addItem(trinket(100, { quality: "orange", mainOption: "mastery", affixes: [{ id: "atkPct", value: 0.1, boosts: 0 }, { id: "hpPct", value: 0.1, boosts: 0 }] }));
        withLaya(stage => {
            (stage as any).width = W; (stage as any).height = H;
            const bag = new InventoryPanel({ assets: assets(), inv: asView(inv), rules: RULES, gold: { gold: 0 }, touch: W < 600 });
            bag.open();
            const p = bag.panel, content = p.content as unknown as FakeSprite, det = bag.detail;
            (bag.grid.slots[0].view as unknown as FakeSprite).event("mousedown");
            // 装备本身 5 行（名字、品质、精通、攻击%、生命%）+ 对比标题 1 + 两段 14 行（tooltip 用例的 15 行去掉名字）= 20
            const all = det.allLines;
            assert.equal(all.length, 20);
            assert.deepEqual(all.slice(4, 8), ["生命 +10%", DETAIL_COMPARE_HEAD, "对比 饰品 1：铜戒", "攻击 +3"]);
            assert.deepEqual(det.buttonLabels, ["装到饰品 1", "装到饰品 2"]);
            const rows = det.rows;
            assert.ok(rows >= 9, `详情至少放 9 行（实际 ${rows}）`);
            if (rows >= 20) {
                assert.deepEqual(det.lines, all, "横屏放得下，全部显示，不滚动");
            } else {
                assert.equal(det.lines.length, rows);
                assert.deepEqual(det.lines.slice(0, rows - 1), all.slice(0, rows - 1));
                assert.equal(det.lines[rows - 1], `▼ 下面还有 ${20 - rows + 1} 行`);
                // 手指在详情框上往上拖 3 行（57 像素）：往下看 3 行
                const dv = det.view as unknown as FakeSprite;
                (stage as any).mouseY = 500; dv.event("mousedown");
                (stage as any).mouseY = 443; stage.event("mousemove");
                assert.equal(det.scroll, 3);
                assert.equal(det.lines[0], all[3]);
                stage.event("mouseup");
                // 拖动以后松手的那次点击不算点按钮
                (det.buttons[0].view as unknown as FakeSprite).event("click");
                assert.equal(inv.equippedIn("trinket1").uid, 3, "没有装上");
                // 滚轮往下滚到底：最后一行是"▲ 上面还有 N 行"
                dv.event("mousewheel", { delta: 100 });
                assert.equal(det.scroll, 20 - rows + 1);
                assert.deepEqual(det.lines.slice(0, rows - 1), all.slice(20 - rows + 1));
                assert.equal(det.lines[rows - 1], `▲ 上面还有 ${20 - rows + 1} 行`);
                bag.refresh();
                assert.equal(det.scroll, 20 - rows + 1, "同样的内容刷新时保持滚动位置");
                dv.event("mousewheel", { delta: -2.5 });
                assert.equal(det.scroll, 20 - rows + 1 - 3);
            }
            // 文字、按钮都在内容区和舞台内（文字不压到按钮上）
            assertAllInside(content, p.contentWidth, p.contentHeight, W, H, `${name} 背包长详情`, [bag.tooltip.view as unknown as FakeSprite]);
            const btn = det.buttons[0].view as unknown as FakeSprite;
            const textBottom = 8 + det.lines.length * 19;
            assert.ok(textBottom <= btn.y, `文字底 ${textBottom} 压到按钮 ${btn.y}`);
            assert.equal(btn.height, DETAIL_BUTTON_H);
            // 不拖动直接点按钮：照常装上
            const dv = det.view as unknown as FakeSprite;
            dv.event("mousedown"); stage.event("mouseup");
            (det.buttons[0].view as unknown as FakeSprite).event("click");
            assert.equal(inv.equippedIn("trinket1").uid, 100);
            bag.close(); bag.destroy();
        });
    });

    test(`布局 ${name}：两个饰品槽都满时双段对比 tooltip（15 行），悬停每个格子都在舞台内`, async () => {
        const { assets, InventoryPanel } = await loadPanels();
        const inv = emptyInv();
        inv.addItem(bow(1)); inv.equip(1);
        inv.addItem(armor(2)); inv.equip(2);
        // 饰品 1：橙暴击率 4% × 1.75 = 7%，攻速 3%、移速 2%；饰品 2：橙暴伤 10% × 1.75 = 17.5% → 18%，冷却 3%、灵息 10
        inv.addItem(trinket(3, { quality: "orange", affixes: [{ id: "attackSpeed", value: 0.03, boosts: 0 }, { id: "moveSpeed", value: 0.02, boosts: 0 }] }));
        inv.equip(3, "trinket1");
        inv.addItem(trinket(4, { templateId: "trinket_charm", quality: "orange", mainOption: "critDmg", affixes: [{ id: "cdr", value: 0.03, boosts: 0 }, { id: "maxStamina", value: 10, boosts: 0 }] }));
        inv.equip(4, "trinket2");
        // 背包放满 60 件同样的橙精通戒（精通 40 × 1.75 = 70，攻击 10%、生命 10%），每个格子都能悬停
        for (let i = 0; i < 60; i++) inv.addItem(trinket(100 + i, { quality: "orange", mainOption: "mastery",
            affixes: [{ id: "atkPct", value: 0.1, boosts: 0 }, { id: "hpPct", value: 0.1, boosts: 0 }] }));
        // 手算：攻击 28 × 0.1 = +2.8 → +3；生命 round(264 × 1.1) − 264 = 290 − 264 = +26
        const expect = [
            "铜戒",
            "对比 饰品 1：铜戒", "攻击 +3", "生命 +26", "暴击率 -7%", "元素精通 +70", "攻速 -3%（未生效）", "移速 -2%（未生效）",
            "对比 饰品 2：护身符", "攻击 +3", "生命 +26", "暴击伤害 -18%", "元素精通 +70", "冷却缩减 -3%", "灵息上限 -10（未生效）",
        ];
        withLaya(stage => {
            (stage as any).width = W; (stage as any).height = H;
            const bag = new InventoryPanel({ assets: assets(), inv: asView(inv), rules: RULES, gold: { gold: 0 }, touch: false });
            bag.open();
            const tip = bag.tooltip.view as unknown as FakeSprite;
            assert.equal(bag.shown.length, 60);
            for (let i = 0; i < 60; i++) {
                const s = bag.grid.slots[i].view as unknown as FakeSprite;
                s.event("mouseover");
                assert.equal(bag.tooltip.visible, true);
                const lines = bag.tooltip.lines;
                assert.equal(lines.length, 15, "15 行全部显示（行数上限 ≥ 15）");
                if (i === 0) assert.deepEqual(lines, expect);
                // tooltip 的背景和每行文字换算到舞台坐标都在舞台内
                const o = absPos(tip);
                const own = tip.graphics.rects.map(r => ({ x: r.x + o.x, y: r.y + o.y, w: r.w, h: r.h }));
                own.push(...tip.children[0].graphics.rects.map(r => ({ x: r.x + o.x + tip.children[0].x, y: r.y + o.y + tip.children[0].y, w: r.w, h: r.h })));
                const rows = visibleRects(tip).map(({ r }) => ({ ...r, x: r.x + o.x, y: r.y + o.y }));
                for (const r of [...own, ...rows]) assert.ok(inside(r, W, H), `格子 ${i}：tooltip ${JSON.stringify(r)} 超出舞台 ${W.toFixed(1)}×${H}`);
                const bg = tip.children[0].graphics.rects[0];
                assert.equal(bg.h, 15 * 20 + 20, "背景高度按 15 行算");
                s.event("mouseout");
            }
            bag.close(); bag.destroy();
        });
    });
}

test("节点数：两个面板开关、切页签、选中、悬停各 100 次以后，面板子树的节点数不变，也没有新建节点", async () => {
    const { bag, ch, inv } = await mkPanels(false);
    withLaya(() => {
        inv.addItem(trinket(300));
        const rootOf = (c: unknown) => (c as FakeSprite).parent.parent;   // content → body → root
        const bagRoot = rootOf(bag.panel.content), chRoot = rootOf(ch.panel.content);
        // 先各开一次（第一次打开时布局），之后再开始计数
        bag.open(); bag.close(); ch.open(); ch.close();
        const n0 = [countNodes(bagRoot), countNodes(chRoot)];
        const created0 = spritesCreated;
        for (let i = 0; i < 100; i++) {
            ch.open();
            ch.panel.selectTab(i % 3);
            (ch.slots.slots[i % 4].view as unknown as FakeSprite).event("mousedown");
            ch.refresh();
            ch.close();
            bag.open();
            bag.panel.selectTab(i % 2);
            bag.panel.selectTab(0);
            const s = bag.grid.slots[i % 2].view as unknown as FakeSprite;
            s.event("mousedown"); s.event("mouseover"); s.event("mouseout");
            (bag.slotFilterBtn.view as unknown as FakeSprite).event("click");
            bag.refresh();
            bag.close();
        }
        assert.equal(spritesCreated, created0, "没有新建节点");
        assert.deepEqual([countNodes(bagRoot), countNodes(chRoot)], n0, "子树节点数不变");
        bag.destroy(); ch.destroy();
    });
});

test("角色面板：4 个装备栏、属性字面量、能力墙剪影；卸下回到背包", async () => {
    const { bag, ch, inv } = await mkPanels();
    withLaya(() => {
        ch.open();
        assert.equal(ch.slots.slots.length, 4);
        assert.equal(ch.slots.slots[0].current.quality, "white");
        assert.equal(ch.slots.slots[2].current, null);
        // 攻击 20 + 8；生命 round(200 + 64) = 264；防御 18 + 12
        assert.deepEqual(ch.statTexts.slice(0, 5), ["攻击  28", "生命  264", "防御  30", "暴击率  5%", "暴击伤害  150%"]);
        assert.equal(ch.statTexts.length, 10);
        assert.deepEqual(ch.sideStatTexts, ch.statTexts, "横屏时装备页右边也列属性");
        assert.equal(ch.abilityTexts.length, 13);
        assert.ok(ch.abilityTexts.every(t => t === "获得地点：？"));
        (ch.slots.slots[0].view as unknown as FakeSprite).event("mousedown");
        assert.equal(ch.selected, "bow");
        assert.deepEqual(ch.detail.buttonLabels, ["卸下"]);
        (ch.detail.buttons[0].view as unknown as FakeSprite).event("click");
        assert.equal(inv.equippedIn("bow"), null);
        assert.equal(ch.detail.statusText, "已卸下：猎弓");
        assert.equal(ch.statTexts[0], "攻击  20");
        assert.equal(ch.sideStatTexts[0], "攻击  20", "卸下后装备页右边的属性跟着变");
        (ch.slots.slots[2].view as unknown as FakeSprite).event("mousedown");
        assert.deepEqual(ch.detail.lines, ["饰品 1：空"]);
        ch.close(); bag.destroy(); ch.destroy();
    });
});
