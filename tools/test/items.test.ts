/**
 * 任务 2.1 的单元测试：data/Items.ts、data/Affixes.ts、game/items/Item.ts、game/items/ItemGen.ts。
 * 设计数值（部位基础、品质系数、词条数、词条范围、强化 4%、上限 +15）用字面量断言（实现计划 §3.4、计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { SeededRng } from "../../src/core/Rng.ts";
import { baseAtk, baseDef, baseHp } from "../../src/data/Balance.ts";
import {
    ENHANCE_AFFIX_BOOST, ENHANCE_MAIN_PER_LEVEL, ENHANCE_MAX, ITEM_TEMPLATES, MAIN_OPTIONS, QUALITIES, QUALITY_ORDER,
    Quality, SLOTS, SLOT_IDS, STARTER_TEMPLATES, enhanceBoostCount,
} from "../../src/data/Items.ts";
import {
    PLAY_AFFIXES, STAT_AFFIXES, affixLevelMul, affixRange, playAffixPool, statAffixPool,
} from "../../src/data/Affixes.ts";
import { ItemInstance, itemAffixTotals, itemMainStat, parseItem, serializeItem } from "../../src/game/items/Item.ts";
import { generateItem } from "../../src/game/items/ItemGen.ts";
import { StatBonus, playerStats } from "../../src/game/combat/Stats.ts";

/** 构造一件装备（测试用） */
function mk(p: Partial<ItemInstance>): ItemInstance {
    return {
        uid: 1, templateId: "bow_hunter", slot: "bow", level: 1, quality: "white", mainOption: "atk",
        affixes: [], playAffixes: [], enhance: 0, rerolls: 0, ...p,
    };
}

// ── 设计数值 ──

test("品质表：系数、词条数、颜色（设计 03 §3、设计 22 §2.4）", () => {
    assert.deepEqual([...QUALITY_ORDER], ["white", "green", "blue", "purple", "orange"]);
    assert.deepEqual(QUALITY_ORDER.map((q) => QUALITIES[q].mainMul), [1.0, 1.15, 1.3, 1.5, 1.75]);
    assert.deepEqual(QUALITY_ORDER.map((q) => QUALITIES[q].statAffixes), [0, 1, 2, 2, 2]);
    assert.deepEqual(QUALITY_ORDER.map((q) => QUALITIES[q].playAffixes), [0, 0, 0, 1, 1]);
    assert.deepEqual(QUALITY_ORDER.map((q) => QUALITIES[q].color), ["#E6E6E6", "#5CCB5F", "#4AA3FF", "#B36BFF", "#FF9A2E"]);
});

test("部位：武器、衣服、护身符、戒指各 1 个槽，护身符和戒指主属性三选一；强化 4%/级、上限 +15、+5/+10/+15 提升 50%（设计 03 §2、§5）", () => {
    assert.deepEqual([...SLOT_IDS], ["bow", "armor", "amulet", "ring"]);
    assert.deepEqual(SLOT_IDS.map((s) => SLOTS[s].name), ["武器", "衣服", "护身符", "戒指"]);
    for (const s of SLOT_IDS) assert.equal(SLOTS[s].equipSlots, 1, s);
    assert.deepEqual([...SLOTS.amulet.mainOptions].sort(), ["critDmg", "critRate", "mastery"]);
    assert.deepEqual([...SLOTS.ring.mainOptions].sort(), ["critDmg", "critRate", "mastery"]);
    assert.equal(ENHANCE_MAIN_PER_LEVEL, 0.04);
    assert.equal(ENHANCE_MAX, 15);
    assert.equal(ENHANCE_AFFIX_BOOST, 0.5);
    assert.deepEqual([0, 4, 5, 9, 10, 14, 15].map(enhanceBoostCount), [0, 0, 1, 1, 2, 2, 3]);
    for (const s of SLOT_IDS) {
        const n = Object.values(ITEM_TEMPLATES).filter((t) => t.slot === s).length;
        assert.ok(n >= (s === "amulet" || s === "ring" ? 1 : 2), `${s} 只有 ${n} 个模板`);
    }
    assert.equal(ITEM_TEMPLATES.bow_hunter.icon, "icon_bow_01");
    assert.deepEqual([...STARTER_TEMPLATES].map((id) => ITEM_TEMPLATES[id].slot), ["bow", "armor"]);
});

test("数值词条：60 级范围（设计 03 §4.1）", () => {
    const want: Record<string, [number, number]> = {
        atkPct: [0.05, 0.10], hpPct: [0.05, 0.10], defPct: [0.06, 0.12], critRate: [0.02, 0.05], critDmg: [0.06, 0.15],
        mastery: [30, 80], fireDmg: [0.06, 0.15], iceDmg: [0.06, 0.15], thunderDmg: [0.06, 0.15], windDmg: [0.06, 0.15],
        attackSpeed: [0.03, 0.06], moveSpeed: [0.02, 0.04], cdr: [0.03, 0.06], maxStamina: [10, 25], eliteDmg: [0.05, 0.12],
    };
    assert.deepEqual(Object.keys(STAT_AFFIXES).sort(), Object.keys(want).sort());
    for (const [id, r] of Object.entries(want)) {
        assert.deepEqual(affixRange(STAT_AFFIXES[id], 60), r, id);
        assert.deepEqual([STAT_AFFIXES[id].min, STAT_AFFIXES[id].max], r, id);
    }
    for (const d of Object.values(PLAY_AFFIXES)) assert.equal(d.implemented, false, `${d.id} 阶段 2 应为占位`);
    assert.ok(Object.keys(PLAY_AFFIXES).length >= 3 && Object.keys(PLAY_AFFIXES).length <= 5);
});

test("词条等级缩放 k(L) = 0.25 + 0.75 × (L−1)/59，截断到 [0.25, 1]", () => {
    near(affixLevelMul(1), 0.25, 1e-12);
    near(affixLevelMul(60), 1, 1e-12);
    near(affixLevelMul(30), 0.25 + 0.75 * 29 / 59, 1e-12);
    near(affixLevelMul(0), 0.25, 1e-12);
    near(affixLevelMul(-5), 0.25, 1e-12);
    near(affixLevelMul(120), 1, 1e-12);
    near(affixLevelMul(NaN), 0.25, 1e-12);
    // 1 级攻击% 1.25%~2.5%（取整百分比：1%~3%）；1 级元素精通 7.5~20 取整为 8~20
    assert.deepEqual(affixRange(STAT_AFFIXES.atkPct, 1), [0.01, 0.03]);
    assert.deepEqual(affixRange(STAT_AFFIXES.mastery, 1), [8, 20]);
});

test("词条池：主属性已有的属性不出；攻速只在武器和护身符、戒指，移速只在衣服和护身符、戒指", () => {
    const bow = statAffixPool("bow", ["atk"]);
    assert.ok(bow.indexOf("atkPct") < 0);
    assert.ok(bow.indexOf("attackSpeed") >= 0 && bow.indexOf("moveSpeed") < 0);
    const armor = statAffixPool("armor", ["hp", "def"]);
    assert.ok(armor.indexOf("hpPct") < 0 && armor.indexOf("defPct") < 0 && armor.indexOf("atkPct") >= 0);
    assert.ok(armor.indexOf("moveSpeed") >= 0 && armor.indexOf("attackSpeed") < 0);
    for (const s of ["amulet", "ring"] as const) {
        const crit = statAffixPool(s, ["critRate"]);
        assert.ok(crit.indexOf("critRate") < 0 && crit.indexOf("critDmg") >= 0, s);
        assert.ok(crit.indexOf("attackSpeed") >= 0 && crit.indexOf("moveSpeed") >= 0, s);
    }
    assert.ok(playAffixPool("bow").indexOf("triShot") >= 0 && playAffixPool("armor").indexOf("triShot") < 0);
});

// ── 主属性公式 ──

test("主属性（取整）：1 级白弓攻击 7.7 → 8；蓝弓 +5 = 7.7 × 1.3 × 1.2 = 12.012 → 12；10 级白弓 7.7 × 1.05^9 = 11.95 → 12", () => {
    assert.equal(itemMainStat(mk({})).atk, 8);
    assert.equal(itemMainStat(mk({ quality: "blue", enhance: 5 })).atk, 12);
    assert.equal(itemMainStat(mk({ level: 10 })).atk, 12);
    assert.equal(itemMainStat(mk({ quality: "orange", enhance: 15 })).atk, 22);   // 21.56
    const s = itemMainStat(mk({ quality: "green" }));
    assert.equal(s.atk, 9);   // 8.855
    assert.equal(s.hp + s.def + s.critRate + s.critDmg + s.mastery, 0);
});

test("主属性（取整）：衣服生命 64 × g(L)，防御 0.65 × 18 × L（线性）", () => {
    const w1 = itemMainStat(mk({ templateId: "armor_cloth", slot: "armor", mainOption: "hpDef" }));
    assert.equal(w1.hp, 64);
    assert.equal(w1.def, 12);   // 11.7
    assert.equal(w1.atk, 0);
    const b20 = itemMainStat(mk({ templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", level: 20, quality: "blue", enhance: 5 }));
    // 64 × 1.05^19 × 1.3 × 1.2 = 252.29 → 252；0.65 × 18 × 20 × 1.56 = 365.04 → 365
    assert.equal(b20.hp, 252);
    assert.equal(b20.def, 365);
    // 设计 03 §2：蓝装 +5 的防御约等于基础防御（18 × L）
    near(b20.def / (18 * 20), 1.014, 1e-3);
});

test("主属性：饰品三选一 4% / 10% / 40，不随等级（2.1 定），乘品质和强化", () => {
    const t = (o: "critRate" | "critDmg" | "mastery", p: Partial<ItemInstance> = {}) =>
        itemMainStat(mk({ templateId: "trinket_ring", slot: "ring", mainOption: o, ...p }));
    near(t("critRate").critRate, 0.04, 1e-12);
    near(t("critDmg").critDmg, 0.10, 1e-12);
    near(t("mastery").mastery, 40, 1e-12);
    near(t("critRate", { level: 60 }).critRate, 0.04, 1e-12);
    near(t("critDmg", { level: 60 }).critDmg, 0.10, 1e-12);
    near(t("mastery", { level: 60 }).mastery, 40, 1e-12);
    assert.equal(t("mastery", { quality: "blue", enhance: 5 }).mastery, 62);   // 62.4
    assert.equal(t("critRate").critDmg, 0);
});

test("设计 03 §2：蓝装 +5 攻击约 ×1.6、生命约 ×1.5、防御约 ×2；白 ×1.4、紫 +10 ×1.8、橙 +15 ×2.1（只算主属性，主属性取整后）", () => {
    // 只算弓主属性：(20 + 12) / 20 = 1.6；主属性取整后倍数随等级略有偏差（20 级 1.594）
    for (const L of [1, 20, 60]) {
        const bow = itemMainStat(mk({ level: L, quality: "blue", enhance: 5 })).atk;
        near((baseAtk(L) + bow) / baseAtk(L), 1.6006, 0.01, `L=${L}`);
    }
    // 生命：(200 + 100) / 200 = 1.5（99.84 → 100）；防御：(18 + 18) / 18 = 2（18.252 → 18）
    const a = itemMainStat(mk({ templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", quality: "blue", enhance: 5 }));
    near((baseHp(1) + a.hp) / baseHp(1), 1.5, 1e-9);
    const atkMul = (q: Quality, enhance: number) => (baseAtk(1) + itemMainStat(mk({ quality: q, enhance })).atk) / baseAtk(1);
    near(atkMul("white", 0), 1.4, 1e-9);     // 7.7 → 8
    near(atkMul("purple", 10), 1.8, 1e-9);   // 16.17 → 16
    near(atkMul("orange", 15), 2.1, 1e-9);   // 21.56 → 22
    near((baseDef(1) + a.def) / baseDef(1), 2, 1e-9);
});

test("计划修订 #74 ②：1 级开局白装（弓 + 衣服）攻击 ×1.4、生命 ×1.32、防御 ×1.67（主属性取整后）", () => {
    const bow = itemMainStat(mk({}));
    const arm = itemMainStat(mk({ templateId: "armor_cloth", slot: "armor", mainOption: "hpDef" }));
    near((baseAtk(1) + bow.atk) / baseAtk(1), 1.4, 1e-9);
    near((baseHp(1) + arm.hp) / baseHp(1), 1.32, 1e-9);
    near((baseDef(1) + arm.def) / baseDef(1), 30 / 18, 1e-9);
});

// ── 词条汇总 ──

test("itemAffixTotals：按属性键相加，含强化提升 50%（提升后取整百分比）；结果可当 StatBonus 传给 playerStats", () => {
    const items = [
        mk({ quality: "blue", affixes: [{ id: "critRate", value: 0.03, boosts: 1 }, { id: "fireDmg", value: 0.1, boosts: 0 }], enhance: 5 }),
        mk({ uid: 2, templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", quality: "green", affixes: [{ id: "atkPct", value: 0.08, boosts: 0 }] }),
        mk({ uid: 3, templateId: "trinket_ring", slot: "ring", mainOption: "critDmg", quality: "green", affixes: [{ id: "critRate", value: 0.02, boosts: 0 }] }),
    ];
    const t = itemAffixTotals(items);
    near(t.critRate, 0.05 + 0.02, 1e-12);   // 3% × 1.5 = 4.5% → 5%，再加 2%
    near(t.fireDmg, 0.1, 1e-12);
    near(t.atkPct, 0.08, 1e-12);
    assert.equal(t.hpPct, 0);
    assert.equal(t.mastery, 0);
    assert.equal(itemAffixTotals([]).critRate, 0);
    // 结构兼容 StatBonus（tsx 不做类型检查，这里用运行结果核对）
    const bonus: StatBonus = t;
    near(playerStats(1, { atk: 1, hp: 1, def: 1 }, bonus).critRate, 0.05 + 0.07, 1e-12);
});

// ── 生成 ──

const QS: Quality[] = ["white", "green", "blue", "purple", "orange"];

test("生成：词条数按品质（数值 0/1/2/2/2，玩法 0/0/0/1/1）", () => {
    const rng = new SeededRng(777, 1);
    const want = { white: [0, 0], green: [1, 0], blue: [2, 0], purple: [2, 1], orange: [2, 1] } as const;
    let uid = 1;
    for (const q of QS) for (let i = 0; i < 50; i++) {
        const it = generateItem(rng, { uid: uid++, level: 10, quality: q });
        assert.deepEqual([it.affixes.length, it.playAffixes.length], [...want[q]], `${q}`);
        assert.equal(it.enhance, 0);
    }
});

test("生成 1 万次：词条在范围内、不重复、在部位词条池里；部位和模板一致；四个部位和三种饰品主属性都出现", () => {
    const rng = new SeededRng(2026, 7);
    const slots = new Set<string>(), opts = new Set<string>(), seen = new Set<string>();
    for (let i = 0; i < 10000; i++) {
        const level = 1 + (i % 80);
        const it = generateItem(rng, { uid: i + 1, level, quality: QS[i % 5] });
        assert.equal(ITEM_TEMPLATES[it.templateId].slot, it.slot);
        assert.ok(SLOTS[it.slot].mainOptions.indexOf(it.mainOption) >= 0);
        slots.add(it.slot);
        if (it.slot === "amulet" || it.slot === "ring") opts.add(it.mainOption);
        const pool = statAffixPool(it.slot, MAIN_OPTIONS[it.mainOption].map((p) => p.stat));
        const ids = new Set<string>();
        for (const a of it.affixes) {
            assert.ok(!ids.has(a.id), `词条 ${a.id} 重复`);
            ids.add(a.id);
            seen.add(a.id);
            assert.ok(pool.indexOf(a.id) >= 0, `${a.id} 不该出在 ${it.slot}/${it.mainOption}`);
            const [lo, hi] = affixRange(STAT_AFFIXES[a.id], level);
            assert.ok(a.value >= lo && a.value <= hi && isFinite(a.value), `${a.id}=${a.value} 不在 ${lo}~${hi}（L${level}）`);
            assert.equal(a.boosts, 0);
        }
        assert.equal(new Set(it.playAffixes).size, it.playAffixes.length);
        for (const p of it.playAffixes) assert.ok(playAffixPool(it.slot).indexOf(p) >= 0);
        // 60 级以上的范围和 60 级相同
        if (level >= 60) for (const a of it.affixes) assert.ok(a.value <= STAT_AFFIXES[a.id].max + 1e-12);
    }
    assert.equal(slots.size, 4);
    assert.equal(opts.size, 3);
    assert.equal(seen.size, Object.keys(STAT_AFFIXES).length, "每种数值词条都应能出现");
});

test("生成：确定性（同种子同结果，不同种子不同）；指定部位、模板", () => {
    const run = (seed: number) => {
        const r = new SeededRng(seed, 3);
        const out: ItemInstance[] = [];
        for (let i = 0; i < 300; i++) out.push(generateItem(r, { uid: i + 1, level: 1 + (i % 70), quality: QS[i % 5] }));
        return out;
    };
    assert.deepEqual(run(42), run(42));
    assert.notDeepEqual(run(42), run(43));
    const r = new SeededRng(1, 0);
    for (let i = 0; i < 30; i++) assert.equal(generateItem(r, { uid: 1, level: 5, quality: "blue", slot: "armor" }).slot, "armor");
    const t = generateItem(r, { uid: 9, level: 5.7, quality: "white", templateId: "bow_longwind" });
    assert.equal(t.templateId, "bow_longwind");
    assert.equal(t.slot, "bow");
    assert.equal(t.level, 5);
    assert.equal(t.uid, 9);
    assert.throws(() => generateItem(r, { uid: 1, level: 1, quality: "white", templateId: "nope" }));
    assert.throws(() => generateItem(r, { uid: 1, level: 1, quality: "white", slot: "armor", templateId: "bow_hunter" }));
    assert.throws(() => generateItem(r, { uid: 0, level: 1, quality: "white" }));
    assert.throws(() => generateItem(r, { uid: 1, level: NaN, quality: "white" }));
    assert.throws(() => generateItem(r, { uid: 1, level: 1, quality: "gold" as Quality }));
});

// ── 存档 ──

test("存档：serializeItem → JSON → parseItem 往返不变、没有警告；序列化是深拷贝", () => {
    const r = new SeededRng(5, 5);
    for (let i = 0; i < 200; i++) {
        const it = generateItem(r, { uid: i + 1, level: 1 + (i % 70), quality: QS[i % 5] });
        const back = parseItem(JSON.parse(JSON.stringify(serializeItem(it))));
        assert.deepEqual(back.warnings, []);
        assert.deepEqual(back.item, it);
    }
    const it = mk({ quality: "green", affixes: [{ id: "cdr", value: 0.01, boosts: 0 }] });
    const s = serializeItem(it);
    s.affixes[0].value = 99;
    assert.equal(it.affixes[0].value, 0.01);
});

test("存档：坏数据整件丢弃（非对象、uid 坏、未知模板、等级 NaN、未知品质）", () => {
    const good = serializeItem(mk({}));
    const bad: unknown[] = [
        null, 5, "x", [], { ...good, uid: 0 }, { ...good, uid: 1.5 }, { ...good, uid: "1" },
        { ...good, templateId: "nope" }, { ...good, templateId: undefined }, { ...good, level: NaN }, { ...good, level: "3" },
        { ...good, quality: "gold" },
    ];
    for (const b of bad) {
        const r = parseItem(b);
        assert.equal(r.item, null, JSON.stringify(b));
        assert.ok(r.warnings.length >= 1);
    }
});

test("存档：坏数据修正并给警告", () => {
    const fix = (p: Record<string, unknown>) => {
        const r = parseItem({ ...serializeItem(mk({ quality: "blue", level: 60 })), ...p });
        assert.ok(r.item, JSON.stringify(p));
        assert.ok(r.warnings.length >= 1, `应有警告：${JSON.stringify(p)}`);
        return r.item!;
    };
    assert.equal(fix({ level: 999 }).level, 300);
    assert.equal(fix({ level: -3 }).level, 1);
    assert.equal(fix({ level: 7.9 }).level, 7);
    assert.equal(fix({ slot: "armor" }).slot, "bow");
    assert.equal(fix({ mainOption: "hpDef" }).mainOption, "atk");
    assert.equal(fix({ enhance: 99 }).enhance, 15);
    assert.equal(fix({ enhance: NaN }).enhance, 0);
    assert.equal(fix({ rerolls: -1 }).rerolls, 0);
    // 词条：未知 id、重复、NaN 删除；越界截断；超过品质条数删多余
    assert.deepEqual(fix({ affixes: [{ id: "nope", value: 0.01, boosts: 0 }] }).affixes, []);
    assert.deepEqual(fix({ affixes: [{ id: "cdr", value: NaN, boosts: 0 }] }).affixes, []);
    assert.deepEqual(fix({ affixes: [{ id: "cdr", value: 0.04, boosts: 0 }, { id: "cdr", value: 0.05, boosts: 0 }] }).affixes,
        [{ id: "cdr", value: 0.04, boosts: 0 }]);
    assert.deepEqual(fix({ affixes: [{ id: "cdr", value: 5, boosts: 0 }] }).affixes, [{ id: "cdr", value: 0.06, boosts: 0 }]);
    assert.deepEqual(fix({ affixes: [{ id: "cdr", value: -1, boosts: 0 }] }).affixes, [{ id: "cdr", value: 0.03, boosts: 0 }]);
    assert.equal(fix({ affixes: [{ id: "cdr", value: 0.04, boosts: 0 }, { id: "critRate", value: 0.03, boosts: 0 }, { id: "fireDmg", value: 0.1, boosts: 0 }] }).affixes.length, 2);
    assert.deepEqual(fix({ affixes: "x" }).affixes, []);
    // 提升次数：坏值归 0；超过强化允许的次数清零
    assert.equal(fix({ affixes: [{ id: "cdr", value: 0.04, boosts: NaN }] }).affixes[0].boosts, 0);
    assert.equal(fix({ enhance: 4, affixes: [{ id: "cdr", value: 0.04, boosts: 1 }] }).affixes[0].boosts, 0);
    const ok = parseItem({ ...serializeItem(mk({ quality: "blue", level: 60 })), enhance: 5, affixes: [{ id: "cdr", value: 0.04, boosts: 1 }] });
    assert.deepEqual(ok.warnings, []);
    assert.equal(ok.item!.affixes[0].boosts, 1);
    // 玩法词条：未知、重复、超出品质条数
    assert.deepEqual(fix({ playAffixes: ["triShot"] }).playAffixes, []);
    const p = parseItem({ ...serializeItem(mk({ quality: "purple" })), playAffixes: ["nope", "triShot", "triShot"] });
    assert.deepEqual(p.item!.playAffixes, ["triShot"]);
    assert.equal(p.warnings.length, 2);
});
