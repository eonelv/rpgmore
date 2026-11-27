/**
 * 任务 1.6、2.3 的单元测试：data/Drops.ts 的掉落纯函数（金币、素材；2.3 加装备品质、保底、防脸黑、等级差）、
 * game/items/Wallet.ts、game/items/Loot.ts 的拾取逻辑（假的显示和假的背包）。
 * 设计数值（60% 掉率、1.09 成长、精英 2~3 个、拾取 3 米 / 装备 1.5 米、同屏 30、设计 16 §3.2 的品质表、防脸黑 8 次、等级差 10 级）
 * 用字面量断言（实现计划 §3.4、计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import {
    DROP_TABLES, ELITE_MAT_CHANCE, ELITE_MAT_COUNT, GOLD_GROWTH, GOLD_ID, LOOT_LIFETIME, MAX_LOOT, NORMAL_GOLD,
    LOOT_SALT, NORMAL_MAT_CHANCE, PICKUP_RADIUS, POP_TIME, goldLevelMul, newDropResult, rollDrop,
    DROP_SOURCES, DropSource, ELITE_GOLD_MUL, EQUIP_PICKUP_RADIUS, LEVEL_GAP_GOLD, LEVEL_GAP_NO_JUNK, LOOT_KEEP_QUALITY,
    PITY_LIMIT, PITY_QUALITY, SOURCE_TABLES, levelGapGold, pickQuality, rollSourceDrop,
} from "../../src/data/Drops.ts";
import { Quality } from "../../src/data/Items.ts";
import { SeededRng } from "../../src/core/Rng.ts";
import { ItemInstance } from "../../src/game/items/Item.ts";
import { ITEM_GEN_SALT, generateItem } from "../../src/game/items/ItemGen.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { SEED } from "../../src/world/WorldConfig.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Loot, LootKind, LootView } from "../../src/game/items/Loot.ts";

/** 测试用 salt（游戏里是 SEED + LOOT_SALT） */
const SALT = 12345;

// ── 设计数值 ──

test("掉落表：设计数值（60%、1.09、精英 100% 2~3 个、拾取 3 米、同屏 30、60 秒）", () => {
    assert.equal(NORMAL_MAT_CHANCE, 0.6);
    assert.equal(GOLD_GROWTH, 1.09);
    assert.equal(ELITE_MAT_CHANCE, 1);
    assert.deepEqual([...ELITE_MAT_COUNT], [2, 3]);
    assert.equal(PICKUP_RADIUS, 3);
    assert.equal(MAX_LOOT, 30);
    assert.equal(LOOT_LIFETIME, 60);
    // 狼掉狼皮（设计 10 §3.1）
    assert.equal(DROP_TABLES.wolf.mats[0].id, "wolfHide");
    for (const k of Object.keys(UNIT_DEFS)) assert.ok(DROP_TABLES[k], `${k} 没有掉落表`);
});

test("金币：30 级普通怪平均约 20（设计 16 §4：150 只 × 20 = 3000/小时）", () => {
    // 1.09^29 = 12.172；平均 = (1.3 + 2.0) / 2 × 12.172 ≈ 20.08
    near(goldLevelMul(30), 12.172, 0.001);
    near(goldLevelMul(1), 1, 1e-12);
    assert.deepEqual([...NORMAL_GOLD], [1.3, 2.0]);
    const out = newDropResult();
    let sum = 0;
    const N = 10000;
    for (let i = 0; i < N; i++) sum += rollDrop("wolf", 30, false, i, 7, SALT, out).gold;
    near(sum / N, 20, 0.5);
});

// ── 纯函数 ──

test("rollDrop：同一种子同一结果；换种子会变", () => {
    const a = newDropResult(), b = newDropResult();
    for (let k = 0; k < 200; k++) {
        rollDrop("imp", 5, false, k, 3, SALT, a);
        rollDrop("imp", 5, false, k, 3, SALT, b);
        assert.equal(a.gold, b.gold);
        assert.equal(a.matCount, b.matCount);
        if (a.matCount) assert.deepEqual(a.mats[0], b.mats[0]);
    }
    // 不同 keyB / salt 下 200 次掉素材的序列不完全相同
    const seq = (keyB: number, salt: number) => {
        let s = "";
        for (let k = 0; k < 200; k++) s += rollDrop("imp", 1, false, k, keyB, salt, a).matCount;
        return s;
    };
    assert.notEqual(seq(3, SALT), seq(4, SALT));
    assert.notEqual(seq(3, SALT), seq(3, SALT + 1));
});

test("rollDrop：1 万次素材掉率接近 60%（误差 < 2%），每次 1 个、是本种类的素材", () => {
    const out = newDropResult();
    for (const kind of Object.keys(DROP_TABLES)) {
        let hit = 0;
        const N = 10000;
        for (let i = 0; i < N; i++) {
            // keyA 用怪物编号，keyB 用击杀序号，和游戏里一样
            rollDrop(kind, 1, false, i, i, SALT, out);
            if (out.matCount) {
                hit++;
                assert.equal(out.matCount, 1);
                assert.equal(out.mats[0].count, 1);
                assert.equal(out.mats[0].id, DROP_TABLES[kind].mats[0].id);
            }
        }
        near(hit / N, 0.6, 0.02, `${kind} 掉率 ${hit / N}`);
    }
});

test("rollDrop：金币在范围内并按等级缩放", () => {
    const out = newDropResult();
    for (const L of [1, 10, 30, 60]) {
        const mul = Math.pow(1.09, L - 1);
        const lo = Math.round(1.3 * mul), hi = Math.round(2.0 * mul);
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < 2000; i++) {
            const g = rollDrop("slime", L, false, i, 1, SALT, out).gold;
            min = Math.min(min, g); max = Math.max(max, g);
        }
        assert.ok(min >= lo && max <= hi, `L${L}：[${min}, ${max}] 超出 [${lo}, ${hi}]`);
        assert.ok(max > min, `L${L}：金币没有随机`);
    }
    // 1 级掉 1~2 金币
    for (let i = 0; i < 500; i++) {
        const g = rollDrop("ghost", 1, false, i, 0, SALT, out).gold;
        assert.ok(g === 1 || g === 2, `1 级金币 ${g}`);
    }
});

test("rollDrop：精英 100% 掉素材 2~3 个；未知种类不掉", () => {
    const out = newDropResult();
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) {
        rollDrop("wolf", 1, true, i, 0, SALT, out);
        assert.equal(out.matCount, 1);
        assert.ok(out.mats[0].count >= 2 && out.mats[0].count <= 3);
        seen.add(out.mats[0].count);
    }
    assert.equal(seen.size, 2);
    rollDrop("nope", 10, false, 1, 1, SALT, out);
    assert.equal(out.gold, 0);
    assert.equal(out.matCount, 0);
});

test("掉落表引用的素材都在素材表里", () => {
    for (const [k, t] of Object.entries(DROP_TABLES)) for (const m of t.mats) assert.ok(MATERIALS[m.id], `${k} → ${m.id}`);
});

// ── Wallet ──

test("Wallet：加减金币、不足、非法值", () => {
    const w = new Wallet();
    assert.equal(w.saveKey, "wallet");
    assert.equal(w.addGold(100), 100);
    assert.equal(w.addGold(-5), 100);
    assert.equal(w.addGold(NaN), 100);
    assert.equal(w.addGold(2.9), 102);
    assert.equal(w.spendGold(30), true);
    assert.equal(w.gold, 72);
    assert.equal(w.spendGold(73), false);
    assert.equal(w.gold, 72);
    assert.equal(w.spendGold(-1), false);
    assert.equal(w.spendGold(NaN), false);
    assert.equal(w.spendGold(72), true);
    assert.equal(w.gold, 0);
});

test("Wallet：按比例扣金币（死亡 10%，设计 02 §8）", () => {
    const w = new Wallet();
    w.addGold(1234);
    assert.equal(w.loseGoldPercent(0.1), 123);
    assert.equal(w.gold, 1111);
    assert.equal(w.loseGoldPercent(2), 1111);   // 截到 100%
    assert.equal(w.gold, 0);
    w.addGold(9);
    assert.equal(w.loseGoldPercent(0.1), 0);    // 向下取整
    assert.equal(w.loseGoldPercent(-1), 0);
    assert.equal(w.loseGoldPercent(NaN), 0);
    assert.equal(w.gold, 9);
});

test("Wallet：素材计数", () => {
    const w = new Wallet();
    assert.equal(w.materialCount("wolfHide"), 0);
    assert.equal(w.addMaterial("wolfHide", 2), 2);
    assert.equal(w.addMaterial("wolfHide", 1), 3);
    assert.equal(w.addMaterial("wolfHide", -1), 3);
    assert.equal(w.addMaterial("", 1), 0);
    assert.equal(w.materialCount("toString"), 0);
    assert.equal(w.materialKinds, 1);
});

test("Wallet：存档往返（经过 JSON）", () => {
    const w = new Wallet();
    w.addGold(555);
    w.addMaterial("oak", 4);
    w.addMaterial("copper", 1);
    const w2 = new Wallet();
    w2.deserialize(JSON.parse(JSON.stringify(w.serialize())));
    assert.equal(w2.gold, 555);
    assert.equal(w2.materialCount("oak"), 4);
    assert.equal(w2.materialCount("copper"), 1);
    // serialize 返回副本，改它不影响钱包
    const s = w2.serialize();
    s.mats.oak = 999;
    assert.equal(w2.materialCount("oak"), 4);
});

test("Wallet：坏存档退回合法值", () => {
    const w = new Wallet();
    w.addGold(10);
    w.deserialize(undefined);
    assert.equal(w.gold, 0);
    const bad: unknown[] = [
        null, 5, "x", [], {},
        { gold: -5, mats: { oak: 3 } },
        { gold: NaN },
        { gold: "100", mats: "oak" },
        { gold: 7.8, mats: { oak: -1, copper: NaN, plantain: "2", wolfHide: 2.5 } },
        { mats: [1, 2] },
    ];
    const expect = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 3], [0, 0], [0, 0], [7, 0], [0, 0]];
    bad.forEach((d, i) => {
        w.deserialize(d as any);
        assert.equal(w.gold, expect[i][0], `第 ${i} 个：gold`);
        assert.equal(w.materialCount("oak"), expect[i][1], `第 ${i} 个：oak`);
    });
    // 最后一个合法项：wolfHide 2.5 → 2，其余异常项丢弃
    w.deserialize({ gold: 7.8, mats: { oak: -1, copper: NaN, plantain: "2", wolfHide: 2.5 } } as any);
    assert.equal(w.materialCount("wolfHide"), 2);
    assert.equal(w.materialCount("copper"), 0);
    assert.equal(w.materialCount("plantain"), 0);
    assert.equal(w.materialKinds, 1);
});

// ── 2.3：装备掉落的纯函数 ──

test("2.3 设计数值：来源表（设计 16 §3.2）、防脸黑 8 次、等级差 10 级、装备拾取 1.5 米", () => {
    const rows: [string, number, number[]][] = [
        ["normal", 0.15, [60, 32, 7.5, 0.5, 0]],
        ["elite", 1, [10, 45, 38, 7, 0]],
        ["eliteCamp", 2, [0, 40, 48, 12, 0]],
        ["lockChest", 2, [0, 20, 55, 25, 0]],
        ["bossFirst", 3, [0, 0, 40, 60, 0]],
        ["bossRepeat", 2, [0, 20, 55, 25, 0]],
        ["outerBoss", 3, [0, 0, 30, 62, 8]],
    ];
    assert.deepEqual([...DROP_SOURCES], rows.map(r => r[0]));
    for (const [src, rolls, w] of rows) {
        const t = SOURCE_TABLES[src as DropSource];
        assert.equal(t.rolls, rolls, `${src}.rolls`);
        assert.deepEqual([t.quality.white, t.quality.green, t.quality.blue, t.quality.purple, t.quality.orange], w, `${src}.quality`);
    }
    assert.deepEqual(SOURCE_TABLES.bossFirst.guaranteed, ["purple"]);
    assert.equal(SOURCE_TABLES.elite.pity, true);
    for (const s of ["normal", "eliteCamp", "lockChest", "bossFirst", "bossRepeat", "outerBoss"] as DropSource[]) assert.ok(!SOURCE_TABLES[s].pity, s);
    assert.equal(PITY_LIMIT, 8);
    assert.equal(PITY_QUALITY, "purple");
    assert.equal(LEVEL_GAP_NO_JUNK, 10);
    assert.equal(EQUIP_PICKUP_RADIUS, 1.5);
    // 2.3 定的数
    assert.equal(ELITE_GOLD_MUL, 5);
    assert.deepEqual({ ...LEVEL_GAP_GOLD }, { white: 1, green: 2, blue: 0, purple: 0, orange: 0 });
    assert.equal(LOOT_KEEP_QUALITY, "purple");
});

/** 每种来源 N 次掉落（不带防脸黑计数）的品质比例和件数 */
function qualityStats(src: DropSource, n: number) {
    const out = newDropResult();
    const c: Record<string, number> = { white: 0, green: 0, blue: 0, purple: 0, orange: 0 };
    let items = 0, withItem = 0;
    for (let i = 0; i < n; i++) {
        if (src === "normal" || src === "elite") rollDrop("wolf", 30, src === "elite", i, 1, SALT, out);
        else rollSourceDrop(src, 30, i, 1, SALT, out);
        if (out.itemCount) withItem++;
        for (let k = 0; k < out.itemCount; k++) { c[out.items[k].quality]++; items++; }
    }
    const p = (q: string) => c[q] / items;
    return { p, items, withItem };
}

test("品质分布：固定种子 1 万次，和设计表格误差 < 1%（设计 16 §8）", () => {
    const want: [DropSource, number[]][] = [
        ["elite", [0.10, 0.45, 0.38, 0.07, 0]],
        ["eliteCamp", [0, 0.40, 0.48, 0.12, 0]],
        ["lockChest", [0, 0.20, 0.55, 0.25, 0]],
        ["bossRepeat", [0, 0.20, 0.55, 0.25, 0]],
        ["outerBoss", [0, 0, 0.30, 0.62, 0.08]],
    ];
    for (const [src, w] of want) {
        const s = qualityStats(src, 10000);
        ["white", "green", "blue", "purple", "orange"].forEach((q, i) => near(s.p(q), w[i], 0.01, `${src} ${q} ${s.p(q)}`));
        assert.equal(s.items, 10000 * SOURCE_TABLES[src].rolls, `${src} 件数`);
    }
    // 普通怪：15% 抽 1 次；品质按约 1 万件统计（6.7 万次掉落）
    const n = qualityStats("normal", 10000);
    near(n.withItem / 10000, 0.15, 0.01);
    assert.equal(n.items, n.withItem, "普通怪最多 1 件");
    const big = qualityStats("normal", 66667);
    [0.60, 0.32, 0.075, 0.005, 0].forEach((w, i) => near(big.p(["white", "green", "blue", "purple", "orange"][i]), w, 0.01));
});

test("区域首领首杀：3 件，每次至少 1 件紫（保底）；重复击杀没有保底", () => {
    const out = newDropResult();
    let purple = 0, items = 0;
    for (let i = 0; i < 2000; i++) {
        rollSourceDrop("bossFirst", 20, i, 0, SALT, out);
        assert.equal(out.itemCount, 3);
        let has = false;
        for (let k = 0; k < 3; k++) { if (out.items[k].quality === "purple") { has = true; purple++; } items++; assert.equal(out.items[k].level, 20); }
        assert.ok(has, `第 ${i} 次没有紫装`);
    }
    // 不保底时 3 件全蓝的概率 0.4^3 = 6.4%，保底把其中 1 件升紫：紫装比例 = 0.6 + 0.064 / 3 ≈ 0.621
    near(purple / items, 0.621, 0.015);
    let noPurple = 0;
    for (let i = 0; i < 2000; i++) {
        rollSourceDrop("bossRepeat", 20, i, 0, SALT, out);
        assert.equal(out.itemCount, 2);
        if (out.items[0].quality !== "purple" && out.items[1].quality !== "purple") noPurple++;
    }
    near(noPurple / 2000, 0.5625, 0.04, "重复击杀 0.75^2 的概率没有紫装");
});

test("防脸黑：连续 8 次精英没出紫装，第 9 次必出紫装；出紫清零；只有精英计数", () => {
    const out = newDropResult();
    // 从计数器 0 开始连续掉落，记录每次结果
    let pity = 0, run = 0, triggered = 0;
    for (let i = 0; i < 5000; i++) {
        rollDrop("wolf", 10, true, i, 0, SALT, out, { pity });
        const purple = out.items[0].quality === "purple";
        assert.equal(out.itemCount, 1);
        if (run === 8) { assert.ok(purple, `第 ${i} 次：前面连续 8 次没紫，这次必须是紫`); assert.ok(out.pityTriggered || out.items[0].quality === "purple"); }
        if (out.pityTriggered) { triggered++; assert.equal(pity, 8); }
        assert.equal(out.pity, purple ? 0 : pity + 1);
        run = purple ? 0 : run + 1;
        assert.ok(run <= 8);
        pity = out.pity;
    }
    assert.ok(triggered > 50, `防脸黑触发 ${triggered} 次`);
    // 直接给计数器 8：必出紫，计数器清零；给 7：不强制
    let forced = 0, natural7 = 0;
    for (let i = 0; i < 300; i++) {
        rollDrop("imp", 10, true, i, 9, SALT, out, { pity: 8 });
        assert.equal(out.items[0].quality, "purple");
        assert.equal(out.pity, 0);
        if (out.pityTriggered) forced++;
        rollDrop("imp", 10, true, i, 9, SALT, out, { pity: 7 });
        assert.equal(out.pityTriggered, false);
        if (out.items[0].quality === "purple") natural7++;
    }
    assert.ok(forced > 250, "大部分是被防脸黑改成紫装的");
    assert.equal(natural7, 300 - forced, "计数器 7 时只有本来就是紫的才是紫");
    // 普通怪、宝箱不计数：计数器原样返回
    rollDrop("wolf", 10, false, 1, 0, SALT, out, { pity: 5 });
    assert.equal(out.pity, 5);
    rollSourceDrop("lockChest", 10, 1, 0, SALT, out, { pity: 8 });
    assert.equal(out.pity, 8);
    assert.equal(out.pityTriggered, false);
    // 坏计数器按 0
    rollDrop("wolf", 10, true, 0, 0, SALT, out, { pity: NaN });
    assert.ok(out.pity === 0 || out.pity === 1);
    rollDrop("wolf", 10, true, 0, 0, SALT, out, { pity: -3 });
    assert.ok(out.pity === 0 || out.pity === 1);
});

test("等级差：玩家 − 区域 ≥ 10 时不掉白绿装，换成金币；9 级差照常掉", () => {
    const out = newDropResult();
    let junk9 = 0, kept = 0, conv = 0;
    for (let i = 0; i < 3000; i++) {
        // 精英 30 级区域，40 级玩家
        rollDrop("wolf", 30, true, i, 0, SALT, out, { playerLevel: 40 });
        const base = rollDrop("wolf", 30, true, i, 0, SALT, newDropResult()).gold;
        for (let k = 0; k < out.itemCount; k++) assert.ok(out.items[k].quality !== "white" && out.items[k].quality !== "green");
        kept += out.itemCount;
        conv += out.convertedCount;
        // 换来的金币：30 级区域，白 round(1.65 × 1.09^29 × 1) = 20，绿 = 40
        const each = out.convertedCount ? out.convertedGold / out.convertedCount : 0;
        if (out.convertedCount) assert.ok(each === 20 || each === 40, `每件换 ${each}`);
        assert.equal(out.gold, base + out.convertedGold);
        assert.equal(out.convertedCount + out.itemCount, 1);
        // 9 级差
        rollDrop("wolf", 30, true, i, 0, SALT, out, { playerLevel: 39 });
        if (out.items[0].quality === "white" || out.items[0].quality === "green") junk9++;
        assert.equal(out.convertedGold, 0);
    }
    near(conv / 3000, 0.55, 0.03, "精英白 10% + 绿 45%");
    near(junk9 / 3000, 0.55, 0.03);
    assert.equal(kept + conv, 3000);
    assert.equal(levelGapGold("white", 30), 20);
    assert.equal(levelGapGold("green", 30), 40);
    assert.equal(levelGapGold("blue", 30), 0);
    assert.equal(levelGapGold("white", 1), 2);   // round(1.65)
    // 防脸黑和等级差一起：计数器照常（换掉的白绿装算没出紫）
    rollDrop("wolf", 30, true, 5, 0, SALT, out, { playerLevel: 40, pity: 2 });
    const purple = out.itemCount > 0 && out.items[0].quality === "purple";
    assert.equal(out.pity, purple ? 0 : 3);
    // 不给玩家等级：没有等级差
    let white = 0;
    for (let i = 0; i < 1000; i++) if (rollDrop("wolf", 30, true, i, 0, SALT, out).items[0].quality === "white") white++;
    assert.ok(white > 50);
});

test("装备等级 = 区域等级；素材不按等级衰减（设计 16 §3.3、§3.4）", () => {
    const out = newDropResult();
    let mats1 = 0, mats60 = 0;
    for (let i = 0; i < 3000; i++) {
        rollDrop("slime", 1, false, i, 0, SALT, out, { playerLevel: 60 });
        mats1 += out.matCount ? out.mats[0].count : 0;
        rollDrop("slime", 60, false, i, 0, SALT, out, { playerLevel: 60 });
        mats60 += out.matCount ? out.mats[0].count : 0;
        for (let k = 0; k < out.itemCount; k++) assert.equal(out.items[k].level, 60);
    }
    // 素材序列在装备之前，和等级无关：1 级区域（59 级差）和 60 级区域掉的素材完全相同
    assert.equal(mats1, mats60);
    near(mats1 / 3000, 0.6, 0.03);
});

test("1.6 的金币和素材结果不变：普通怪的金币、素材只取序列前 3 个数", () => {
    // 固定种子的字面量（1.6 起的序列：0 金币、1~2 素材）。2.3 只在序列末尾加装备
    const out = newDropResult();
    rollDrop("wolf", 30, false, 1, 0, SEED + LOOT_SALT, out);
    assert.equal(out.gold, 19);
    assert.equal(out.matCount, 1);
    assert.equal(out.itemCount, 1);
    assert.equal(out.items[0].quality, "green");
    // 精英金币 ×5：30 级 keyA 0
    assert.equal(rollDrop("wolf", 30, true, 0, 0, SEED + LOOT_SALT, out).gold, 99);
});

test("rollSourceDrop：确定性；不同来源同一组键结果不同；金币按倍数", () => {
    const a = newDropResult(), b = newDropResult();
    for (const s of DROP_SOURCES) for (let i = 0; i < 50; i++) {
        rollSourceDrop(s, 25, i, 3, SALT, a);
        rollSourceDrop(s, 25, i, 3, SALT, b);
        assert.equal(a.gold, b.gold);
        assert.equal(a.itemCount, b.itemCount);
        for (let k = 0; k < a.itemCount; k++) assert.deepEqual({ ...a.items[k] }, { ...b.items[k] });
    }
    const seq = (s: DropSource) => { let x = ""; for (let i = 0; i < 100; i++) x += rollSourceDrop(s, 25, i, 0, SALT, a).items[0].quality[0]; return x; };
    assert.notEqual(seq("lockChest"), seq("bossRepeat"), "表一样的两种来源不应掉一模一样的东西");
    // 30 级营地宝箱 ×25：1.3~2.0 × 12.172 × 25 = 396~609
    let min = Infinity, max = 0;
    for (let i = 0; i < 2000; i++) { const g = rollSourceDrop("eliteCamp", 30, i, 0, SALT, a).gold; min = Math.min(min, g); max = Math.max(max, g); }
    assert.ok(min >= 395 && max <= 609, `[${min}, ${max}]`);
});

test("pickQuality：按权重选，跳过权重为 0 的品质", () => {
    const w = { white: 0, green: 1, blue: 0, purple: 3, orange: 0 };
    assert.equal(pickQuality(w, 0), "green");
    assert.equal(pickQuality(w, 0.24), "green");
    assert.equal(pickQuality(w, 0.26), "purple");
    assert.equal(pickQuality(w, 0.9999), "purple");
    assert.equal(pickQuality({ white: 0, green: 0, blue: 0, purple: 0, orange: 0 }, 0.5), "white");
});

// ── Loot（假的显示和假的背包，不依赖 Laya） ──

/** 假显示：记录创建数量、可见状态和最后一次 setKind */
function fakeView() {
    /** 每个显示节点当前的种类和位置 */
    const nodes: { kind: string; x: number; z: number }[] = [];
    const v = { created: 0, disposed: 0, visible: 0, kinds: [] as string[], nodes };
    const view: LootView = {
        create() {
            v.created++;
            let on = false;
            const node = { kind: "", x: 0, z: 0 };
            nodes.push(node);
            return {
                setKind(kind: LootKind, q: Quality | null) { node.kind = kind; v.kinds.push(q ? `${kind}:${q}` : kind); },
                place(x: number, _y: number, z: number) { node.x = x; node.z = z; },
                setVisible(x: boolean) { if (x !== on) { on = x; v.visible += x ? 1 : -1; } },
                dispose() { v.disposed++; },
            };
        },
    };
    return { v, view };
}

/** 假背包：金币、素材、装备（容量 cap） */
function fakeBag(cap = 60) {
    const bag = {
        gold: 0, mats: {} as Record<string, number>, items: [] as ItemInstance[], cap,
        addGold(n: number) { bag.gold += n; return bag.gold; },
        addMaterial(id: string, n: number) { bag.mats[id] = (bag.mats[id] || 0) + n; return 0; },
        addItem(it: ItemInstance) { if (bag.items.length >= bag.cap) return false; bag.items.push(it); return true; },
    };
    return bag;
}

function mkLoot(px: number, pz: number, o: { cap?: number; bagCap?: number; playerLevel?: number; noItems?: boolean } = {}) {
    const player = { pos: { x: px, z: pz } };
    const bag = fakeBag(o.bagCap);
    const f = fakeView();
    let uid = 1;
    const loot = new Loot({
        player, gold: bag, mats: bag, items: o.noItems ? null : bag, allocUid: () => uid++, view: f.view, ground: () => 0, noEvents: true,
        cap: o.cap !== undefined ? () => o.cap : undefined,
        playerLevel: o.playerLevel !== undefined ? () => o.playerLevel : undefined,
    });
    const got: string[] = [];
    const gotItems: ItemInstance[] = [];
    const full: ItemInstance[] = [];
    loot.onPickup = (id, n, src, item) => { got.push(`${id}×${n}@${src}`); if (item) gotItems.push(item); };
    loot.onInventoryFull = it => full.push(it);
    return { player, bag, loot, got, gotItems, full, f };
}

/** 按 dt 推进 sec 秒 */
function run(loot: Loot, sec: number, dt = 1 / 60) {
    for (let t = 0; t < sec; t += dt) loot.update(dt);
}

/** 找一个精英掉 quality 品质装备的 keyA（keyB = 击杀序号，Loot 里第 n 次 drop 是 n − 1；等级 lv；计数器 0） */
function eliteKey(q: Quality, keyB = 0, lv = 10): number {
    const out = newDropResult();
    // 有上限：改坏权重（例如紫装权重 0）时直接失败，不卡死
    for (let k = 0; k < 100000; k++) if (rollDrop("wolf", lv, true, k, keyB, SEED + LOOT_SALT, out).items[0].quality === q) return k;
    throw new Error(`eliteKey：10 万个 keyA 内找不到 ${q}（keyB ${keyB}，等级 ${lv}）`);
}

/** 装备内容（去掉 uid）的字符串，用来比较两件装备是否"除 uid 外完全一样" */
function itemBody(it: ItemInstance): string {
    return JSON.stringify({ ...it, uid: 0 });
}

test("Loot：远处不拾取，走近 3 米内吸附并拾取金币和素材，回调带 id/count/source", () => {
    const { player, bag, loot, got } = mkLoot(100, 0, { noItems: true });
    // 找一个必定掉素材的 keyA，确保有两个掉落物
    let key = 0;
    const out = newDropResult();
    while (!rollDrop("wolf", 1, false, key, 0, SEED + LOOT_SALT, out).matCount) key++;
    const n = loot.drop("wolf", 1, false, 0, 0, key);
    assert.equal(n, 2);
    assert.equal(loot.count, 2);
    run(loot, 2);
    assert.equal(loot.count, 2, "主角在 100 米外，不应拾取");
    assert.equal(bag.gold, 0);
    // 走到掉落点（落点散开最多 1.5 米，在 3 米拾取范围内）
    player.pos.x = 0;
    run(loot, 1);
    assert.equal(loot.count, 0);
    assert.equal(bag.gold, out.gold);
    assert.equal(bag.mats.wolfHide, 1);
    assert.deepEqual(got.sort(), [`gold×${out.gold}@loot`, "wolfHide×1@loot"].sort());
});

test("Loot：拾取半径 3 米的边界", () => {
    const { player, loot, bag } = mkLoot(50, 0, { noItems: true });
    loot.drop("imp", 1, false, 0, 0, 1);
    run(loot, 1);   // 落地
    assert.ok(loot.count >= 1);
    // 主角站在离原点 3 + 1.5 + 0.1 米外：一定在所有落点 3 米以外
    player.pos.x = 4.6;
    run(loot, 1);
    assert.equal(bag.gold, 0, "3 米外不应吸附");
});

test("Loot：60 秒未拾取消失，不记账", () => {
    const { loot, bag, got, f } = mkLoot(100, 0);
    loot.drop("slime", 1, false, 0, 0, 5);
    run(loot, 59, 0.5);
    assert.ok(loot.count >= 1);
    run(loot, 1.5, 0.5);
    assert.equal(loot.count, 0);
    assert.equal(bag.gold, 0);
    assert.equal(got.length, 0);
    assert.equal(f.v.visible, 0, "消失后节点应隐藏");
});

test("Loot：对象池复用；同屏上限 30，超出时最老的直接入账", () => {
    const { loot, bag, f } = mkLoot(1000, 0, { noItems: true });
    let expectGold = 0;
    const out = newDropResult();
    let drops = 0;
    for (let i = 0; i < 40; i++) {
        drops += loot.drop("ghost", 1, false, 0, 0, 100 + i);
        rollDrop("ghost", 1, false, 100 + i, i, SEED + LOOT_SALT, out);
        expectGold += out.gold;
    }
    assert.equal(loot.count, 30);
    assert.equal(f.v.created, 30, "池里最多 30 个实体");
    assert.equal(loot.collectAll(), 0);
    assert.equal(loot.count, 0);
    assert.equal(bag.gold, expectGold);
    loot.drop("ghost", 1, false, 0, 0, 999);
    assert.equal(f.v.created, 30);
    loot.destroy();
    assert.equal(f.v.disposed, 30);
    assert.ok(drops > 40);
});

test("Loot：击杀序号进入种子——同一个 keyA 连续两次的素材序列和 rollDrop 一致", () => {
    const { loot, bag } = mkLoot(0, 0, { noItems: true });
    const out = newDropResult();
    let gold = 0, mats = 0;
    for (let i = 0; i < 50; i++) {
        loot.drop("wolf", 3, false, 0, 0, 42);
        rollDrop("wolf", 3, false, 42, i, SEED + LOOT_SALT, out);
        gold += out.gold - out.convertedGold;
        mats += out.matCount ? out.mats[0].count : 0;
        run(loot, 1);
    }
    assert.equal(bag.gold, gold);
    assert.equal(bag.mats.wolfHide, mats);
});

// 复核建议 2：弹出动画期间（${POP_TIME} 秒，设计未规定，1.6 定 0.45 秒）不能拾取，落地后才吸附
test("Loot：弹出期间不能拾取，落地后才拾取", () => {
    const { loot, bag } = mkLoot(0, 0);   // 主角就站在掉落点
    loot.drop("imp", 1, false, 0, 0, 1);
    run(loot, 0.3);                           // 0.3 秒 < 弹出时间 0.45 秒
    assert.equal(bag.gold, 0, "弹出期间不应拾取");
    run(loot, 1);
    assert.ok(bag.gold > 0, "落地后应拾取");
});

test("Loot 装备：生成的装备和 generateItem 一致；光柱按品质；onPickup 带装备", () => {
    const key = eliteKey("blue");
    const { player, loot, bag, gotItems, got, f } = mkLoot(100, 0);
    const n = loot.drop("wolf", 10, true, 0, 0, key);
    assert.equal(n, 3, "金币、素材、装备各 1 个");
    assert.ok(f.v.kinds.indexOf("item:blue") >= 0, `光柱 ${f.v.kinds}`);
    assert.ok(f.v.kinds.indexOf("gold") >= 0 && f.v.kinds.indexOf("mat") >= 0);
    player.pos.x = 0;
    run(loot, 2);
    assert.equal(bag.items.length, 1);
    const it = bag.items[0];
    assert.equal(it.quality, "blue");
    assert.equal(it.level, 10);
    assert.equal(it.uid, 1, "uid 来自 allocUid");
    // 和直接按掉落结果生成的一样
    const out = rollDrop("wolf", 10, true, key, 0, SEED + LOOT_SALT, newDropResult());
    const want = generateItem(new SeededRng(SEED + ITEM_GEN_SALT, out.items[0].seed), { uid: 1, level: 10, quality: "blue" });
    assert.deepEqual(it, want);
    assert.equal(gotItems.length, 1);
    assert.equal(gotItems[0], it);
    assert.ok(got.indexOf(`${it.templateId}×1@loot`) >= 0);
});

test("Loot 装备的确定性：同一只怪、同一个种子，掉出的装备相同", () => {
    const a = mkLoot(0, 0), b = mkLoot(0, 0);
    for (let i = 0; i < 40; i++) {
        a.loot.drop("wolf", 20, true, 0, 0, 7 + i);
        b.loot.drop("wolf", 20, true, 0, 0, 7 + i);
        run(a.loot, 1); run(b.loot, 1);
    }
    assert.equal(a.bag.items.length, 40);
    assert.deepEqual(a.bag.items, b.bag.items);
    // 换 keyA 后装备不同
    const c = mkLoot(0, 0);
    for (let i = 0; i < 40; i++) { c.loot.drop("wolf", 20, true, 0, 0, 1007 + i); run(c.loot, 1); }
    assert.notDeepEqual(c.bag.items.map(x => x.affixes), a.bag.items.map(x => x.affixes));
});

test("Loot 装备：拾取半径 1.5 米，不吸附", () => {
    const key = eliteKey("green");
    const { player, loot, bag, f } = mkLoot(100, 0);
    loot.drop("wolf", 10, true, 0, 0, key);
    run(loot, 1);   // 落地
    const it = f.v.nodes.find(n => n.kind === "item")!;
    const x0 = it.x, z0 = it.z;
    // 站在装备落点 1.6 米外：不拾取、也不动（金币和素材的落点是随机的，可能被吸走也可能不会，这里不管）
    player.pos.x = it.x + 1.6; player.pos.z = it.z;
    run(loot, 2);
    assert.equal(bag.items.length, 0, "1.5 米外不拾取装备");
    assert.ok(it.x === x0 && it.z === z0, "装备不吸附");
    // 1.4 米：下一帧就拾取
    player.pos.x = it.x + 1.4;
    run(loot, 1 / 60);
    assert.equal(bag.items.length, 1);
});

test("Loot 装备：背包满时留在地上并提示一次，腾出空间后再拾取", () => {
    const key = eliteKey("green");
    const { player, loot, bag, full } = mkLoot(100, 0, { bagCap: 0 });
    loot.drop("wolf", 10, true, 0, 0, key);
    player.pos.x = 0;
    run(loot, 10);
    assert.equal(bag.items.length, 0);
    assert.equal(loot.count, 1, "装备留在地上");
    assert.equal(full.length, 1, "站着不动只提示一次（10 秒，超过节流间隔）");
    assert.equal(full[0].quality, "green");
    // 离开再回来：再提示（间隔超过 3 秒）
    player.pos.x = 100; run(loot, 4);
    player.pos.x = 0; run(loot, 0.5);
    assert.equal(full.length, 2);
    // 腾出空间
    bag.cap = 1;
    run(loot, 0.1);
    assert.equal(bag.items.length, 1);
    assert.equal(loot.count, 0);
    // collectAll：背包满时留下
    bag.cap = 1;
    loot.drop("wolf", 10, true, 0, 0, key);
    assert.equal(loot.collectAll(), 1);
});

test("Loot 装备：60 秒未拾取消失，紫装不消失", () => {
    const green = eliteKey("green", 0), purple = eliteKey("purple", 1);
    const { player, loot, bag } = mkLoot(100, 0);
    loot.drop("wolf", 10, true, 0, 0, green);
    loot.drop("wolf", 10, true, 0, 0, purple);
    run(loot, 61, 0.5);
    assert.equal(loot.count, 1, "只剩紫装");
    run(loot, 600, 1);
    assert.equal(loot.count, 1);
    player.pos.x = 0;
    run(loot, 2);
    assert.equal(bag.items.length, 1);
    assert.equal(bag.items[0].quality, "purple");
});

test("Loot 同屏上限：最老的装备直接进背包；背包满时紫装以下的提前消失，紫装及以上保留", () => {
    // 上限 3：每只精英掉金币、素材、装备 3 个。第 2 只的 3 个依次挤掉第 1 只的金币、素材、装备
    const a = mkLoot(1000, 0, { cap: 3 });
    a.loot.drop("wolf", 10, true, 0, 0, eliteKey("green", 0));
    a.loot.drop("wolf", 10, true, 0, 0, eliteKey("green", 1));
    assert.equal(a.bag.items.length, 1, "最老的装备直接进背包");
    assert.ok(a.bag.gold > 0);
    assert.equal(a.loot.count, 3);
    // 背包满：装备跳过，改为挤掉下一个最老的金币、素材；3 只之后场上只剩 3 件装备
    const b = mkLoot(1000, 0, { cap: 3, bagCap: 0 });
    for (let i = 0; i < 3; i++) b.loot.drop("wolf", 10, true, 0, 0, eliteKey("green", i));
    assert.equal(b.bag.items.length, 0);
    assert.ok(b.bag.gold > 0, "金币照常入账");
    assert.equal(b.loot.count, 3, "场上只剩 3 件装备");
    // 全是入不了背包的绿装：最老的绿装提前消失，场上仍是 3 个
    const g0 = b.bag.gold;
    b.loot.drop("wolf", 10, true, 0, 0, eliteKey("green", 3));
    assert.equal(b.loot.count, 3, "不超过上限");
    assert.ok(b.bag.gold > g0, "新的金币、素材被挤掉入账");
    // 紫装不提前消失：3 件紫装占满上限后，新掉的绿装挤掉的是自己之前的普通掉落物，紫装全保留
    const c = mkLoot(1000, 0, { cap: 3, bagCap: 0 });
    for (let i = 0; i < 3; i++) c.loot.drop("wolf", 10, true, 0, 0, eliteKey("purple", i));
    assert.equal(c.loot.count, 3);
    c.loot.drop("wolf", 10, true, 0, 0, eliteKey("purple", 3));
    assert.equal(c.loot.count, 4, "4 件紫装都在（超过上限，件数 ≤ 上限 + 紫装数）");
    c.bag.cap = 60;
    assert.equal(c.loot.collectAll(), 0);
    assert.equal(c.bag.items.length, 4, "紫装一件都没丢");
    assert.ok(c.bag.items.every(it => it.quality === "purple"));
});

test("Loot 防脸黑：计数器跨掉落累计，第 9 次精英必出紫；普通怪不影响", () => {
    const { loot } = mkLoot(1000, 0);
    let run = 0;
    const out = newDropResult();
    for (let i = 0; i < 300; i++) {
        const before = loot.pity;
        loot.drop("wolf", 10, true, 0, 0, i);
        // 用同样的参数重算：Loot 的结果和 rollDrop 一致
        rollDrop("wolf", 10, true, i, 2 * i, SEED + LOOT_SALT, out, { pity: before, playerLevel: 10 });
        assert.equal(loot.pity, out.pity);
        const purple = out.items[0].quality === "purple";
        if (run === 8) assert.ok(purple);
        run = purple ? 0 : run + 1;
        const p = loot.pity;
        loot.drop("wolf", 10, false, 0, 0, i);   // 普通怪：击杀序号 2i+1
        assert.equal(loot.pity, p);
        loot.collectAll();
    }
});

test("Loot 等级差：玩家等级现读，高 10 级不掉白绿装，换成金币", () => {
    const green = eliteKey("green", 0, 20);
    const a = mkLoot(1000, 0, { playerLevel: 30 });
    const n = a.loot.drop("wolf", 20, true, 0, 0, green);
    assert.equal(n, 2, "金币和素材，没有装备");
    a.loot.collectAll();
    const base = rollDrop("wolf", 20, true, green, 0, SEED + LOOT_SALT, newDropResult()).gold;
    // 20 级区域绿装 = round(1.65 × 1.09^19 × 2) = 17
    assert.equal(a.bag.gold, base + 17);
    assert.equal(a.bag.items.length, 0);
    const b = mkLoot(1000, 0, { playerLevel: 29 });
    assert.equal(b.loot.drop("wolf", 20, true, 0, 0, green), 3);
});

test("Loot 存档：saveKey loot，存计数器和击杀序号；往返、坏数据", () => {
    const { loot } = mkLoot(1000, 0);
    assert.equal(loot.saveKey, "loot");
    for (let i = 0; i < 3; i++) loot.drop("wolf", 10, true, 0, 0, eliteKey("green", i));
    assert.equal(loot.pity, 3);
    const s = JSON.parse(JSON.stringify(loot.serialize()));
    assert.deepEqual(s, { pity: 3, kills: 3 });
    const l2 = mkLoot(1000, 0).loot;
    l2.deserialize(s);
    assert.equal(l2.pity, 3);
    const bad: unknown[] = [undefined, null, 5, "x", [], {}, { pity: -1 }, { pity: NaN }, { pity: "8" }];
    for (const d of bad) { l2.deserialize(d as any); assert.equal(l2.pity, 0, JSON.stringify(d)); }
    l2.deserialize({ pity: 7.9 });
    assert.equal(l2.pity, 7);
    // 读档后的计数器参与下一次掉落：8 → 必出紫
    l2.deserialize({ pity: 8 });
    l2.drop("wolf", 10, true, 0, 0, eliteKey("green"));
    assert.equal(l2.pity, 0);
});

test("Loot：没有装备接收方时不掉装备、计数器不变；旧的 wallet 参数仍可用", () => {
    const { loot, f } = mkLoot(1000, 0, { noItems: true });
    loot.drop("wolf", 10, true, 0, 0, eliteKey("green"));
    assert.equal(f.v.kinds.filter(k => k.startsWith("item")).length, 0);
    assert.equal(loot.pity, 0);
    const w = new Wallet();
    const l = new Loot({ player: { pos: { x: 0, z: 0 } }, wallet: w, items: null, view: fakeView().view, ground: () => 0, noEvents: true });
    l.drop("wolf", 1, false, 0, 0, 1);
    l.collectAll();
    assert.ok(w.gold > 0);
    assert.throws(() => new Loot({ player: { pos: { x: 0, z: 0 } }, items: null, view: fakeView().view, noEvents: true } as any));
});

test("Loot 存档：击杀序号存档，读档前后用同样的怪物 id 掉落，装备不重复", () => {
    const N = 20;
    const a = mkLoot(0, 0);
    // 怪物 id 每次运行都从 1 开始（MonsterManager.nextId），读档前后用同样的 keyA
    for (let i = 1; i <= N; i++) { a.loot.drop("wolf", 30, true, 0, 0, i); run(a.loot, 1); }
    assert.equal(a.bag.items.length, N);
    const s = JSON.parse(JSON.stringify(a.loot.serialize()));
    assert.equal(s.kills, N);
    const b = mkLoot(0, 0);
    b.loot.deserialize(s);
    for (let i = 1; i <= N; i++) { b.loot.drop("wolf", 30, true, 0, 0, i); run(b.loot, 1); }
    assert.equal(b.bag.items.length, N);
    const before = new Set(a.bag.items.map(itemBody));
    const dup = b.bag.items.filter(it => before.has(itemBody(it))).length;
    assert.equal(dup, 0, `读档后有 ${dup} 件和读档前的装备除 uid 外完全一样`);
    // 同一个存档读两次：结果相同（确定性保留，读档不能当重刷）
    const c = mkLoot(0, 0);
    c.loot.deserialize(s);
    for (let i = 1; i <= N; i++) { c.loot.drop("wolf", 30, true, 0, 0, i); run(c.loot, 1); }
    assert.deepEqual(c.bag.items.map(itemBody), b.bag.items.map(itemBody));
});

test("Loot 存档：击杀序号的旧存档和坏值按 0，小数向下取整", () => {
    const l = mkLoot(1000, 0).loot;
    l.deserialize({ pity: 2 });   // 旧存档（2.3 第一版）没有 kills
    assert.deepEqual(l.serialize(), { pity: 2, kills: 0 });
    for (const k of [-1, NaN, Infinity, "5", null]) {
        l.deserialize({ pity: 0, kills: k } as any);
        assert.equal(l.serialize().kills, 0, String(k));
    }
    l.deserialize({ pity: 0, kills: 41.7 });
    assert.equal(l.serialize().kills, 41);
    l.drop("wolf", 1, false, 0, 0, 1);
    assert.equal(l.serialize().kills, 42);
});

test("Loot 背包满 30 分钟：场上数量不超过同屏上限 + 紫装及以上的件数", () => {
    const CAP = 12;
    const { loot, f } = mkLoot(1000, 0, { cap: CAP, bagCap: 0 });
    const keepCount = () => f.v.kinds.filter(k => k === "item:purple" || k === "item:orange").length;
    let maxOver = -Infinity;
    // 每秒杀 1 只精英（每只必掉 1 件装备），主角站在远处，背包一直满
    for (let t = 0; t < 30 * 60; t++) {
        loot.drop("wolf", 10, true, 0, 0, t);
        run(loot, 1, 0.5);
        maxOver = Math.max(maxOver, loot.count - (CAP + keepCount()));
    }
    assert.ok(maxOver <= 0, `场上最多比上限 + 紫装件数多 ${maxOver} 个`);
    assert.ok(keepCount() > 100, `紫装都保留（${keepCount()} 件）`);
    // 紫装一件不少：腾出背包后全部捡起
    const bag = (loot as any).itemSink;
    bag.cap = 10000;
    loot.collectAll();
    assert.equal(bag.items.filter((it: ItemInstance) => it.quality === "purple" || it.quality === "orange").length, keepCount());
});

test("掉落：装备种子含怪物 id 和击杀序号，同品质不同怪物的装备内容不同", () => {
    const out = newDropResult();
    const bodies = new Set<string>();
    let n = 0;
    for (let k = 0; n < 20 && k < 100000; k++) {
        rollDrop("wolf", 30, true, k, 0, SEED + LOOT_SALT, out);
        if (out.items[0].quality !== "blue") continue;
        n++;
        bodies.add(itemBody(generateItem(new SeededRng(SEED + ITEM_GEN_SALT, out.items[0].seed), { uid: 1, level: 30, quality: "blue" })));
    }
    assert.equal(n, 20);
    assert.equal(bodies.size, 20, "20 件同品质蓝装应各不相同");
    // 只换击杀序号也不同
    const a = rollDrop("wolf", 30, true, 5, 0, SEED + LOOT_SALT, newDropResult()).items[0].seed;
    const b = rollDrop("wolf", 30, true, 5, 1, SEED + LOOT_SALT, newDropResult()).items[0].seed;
    assert.ok(a !== b);
});

test("防脸黑：出橙装也清零计数器（注入带橙装权重的精英表）", () => {
    const t = SOURCE_TABLES.elite as { quality: Record<Quality, number> };
    const saved = t.quality;
    try {
        t.quality = { white: 0, green: 0, blue: 0, purple: 0, orange: 1 };
        const out = rollDrop("wolf", 10, true, 0, 0, SEED + LOOT_SALT, newDropResult(), { pity: 5 });
        assert.equal(out.items[0].quality, "orange");
        assert.equal(out.pity, 0, "出橙装应清零");
        t.quality = { white: 0, green: 0, blue: 1, purple: 0, orange: 0 };
        assert.equal(rollDrop("wolf", 10, true, 0, 0, SEED + LOOT_SALT, newDropResult(), { pity: 5 }).pity, 6);
    } finally {
        t.quality = saved;
    }
    assert.equal(SOURCE_TABLES.elite.quality.purple, 7);
});
