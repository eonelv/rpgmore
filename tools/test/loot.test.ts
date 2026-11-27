/**
 * 任务 1.6 的单元测试：data/Drops.ts 的掉落纯函数、game/items/Wallet.ts、game/items/Loot.ts 的拾取逻辑（假的显示）。
 * 设计数值（60% 掉率、1.09 成长、精英 2~3 个、拾取 3 米、同屏 30）用字面量断言（实现计划 §3.4、计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import {
    DROP_TABLES, ELITE_MAT_CHANCE, ELITE_MAT_COUNT, GOLD_GROWTH, GOLD_ID, LOOT_LIFETIME, MAX_LOOT, NORMAL_GOLD,
    LOOT_SALT, NORMAL_MAT_CHANCE, PICKUP_RADIUS, POP_TIME, goldLevelMul, newDropResult, rollDrop,
} from "../../src/data/Drops.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { SEED } from "../../src/world/WorldConfig.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Loot, LootView } from "../../src/game/items/Loot.ts";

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

// ── Loot（假的显示，不依赖 Laya） ──

/** 假显示：记录创建数量和可见状态 */
function fakeView() {
    const v = { created: 0, disposed: 0, visible: 0 };
    const view: LootView = {
        create() {
            v.created++;
            let on = false;
            return {
                setKind() { },
                place() { },
                setVisible(x: boolean) { if (x !== on) { on = x; v.visible += x ? 1 : -1; } },
                dispose() { v.disposed++; },
            };
        },
    };
    return { v, view };
}

function mkLoot(px: number, pz: number) {
    const player = { pos: { x: px, z: pz } };
    const wallet = new Wallet();
    const f = fakeView();
    const loot = new Loot({ player, wallet, view: f.view, ground: () => 0, noEvents: true });
    const got: string[] = [];
    loot.onPickup = (id, n, src) => got.push(`${id}×${n}@${src}`);
    return { player, wallet, loot, got, f };
}

/** 按 dt 推进 sec 秒 */
function run(loot: Loot, sec: number, dt = 1 / 60) {
    for (let t = 0; t < sec; t += dt) loot.update(dt);
}

test("Loot：远处不拾取，走近 3 米内吸附并拾取，回调带 id/count/source", () => {
    const { player, wallet, loot, got } = mkLoot(100, 0);
    // 找一个必定掉素材的 keyA，确保有两个掉落物
    let key = 0;
    const out = newDropResult();
    while (!rollDrop("wolf", 1, false, key, 0, SEED + LOOT_SALT, out).matCount) key++;
    const n = loot.drop("wolf", 1, false, 0, 0, key);
    assert.equal(n, 2);
    assert.equal(loot.count, 2);
    run(loot, 2);
    assert.equal(loot.count, 2, "主角在 100 米外，不应拾取");
    assert.equal(wallet.gold, 0);
    // 走到掉落点（落点散开最多 1.5 米，在 3 米拾取范围内）
    player.pos.x = 0;
    run(loot, 1);
    assert.equal(loot.count, 0);
    assert.equal(wallet.gold, out.gold);
    assert.equal(wallet.materialCount("wolfHide"), 1);
    assert.deepEqual(got.sort(), [`gold×${out.gold}@loot`, "wolfHide×1@loot"].sort());
});

test("Loot：拾取半径 3 米的边界", () => {
    const { player, loot, wallet } = mkLoot(50, 0);
    loot.drop("imp", 1, false, 0, 0, 1);
    run(loot, 1);   // 落地
    assert.ok(loot.count >= 1);
    // 主角站在离原点 3 + 1.5 + 0.1 米外：一定在所有落点 3 米以外
    player.pos.x = 4.6;
    run(loot, 1);
    assert.equal(wallet.gold, 0, "3 米外不应吸附");
});

test("Loot：60 秒未拾取消失，不记账", () => {
    const { loot, wallet, got, f } = mkLoot(100, 0);
    loot.drop("slime", 1, false, 0, 0, 5);
    run(loot, 59, 0.5);
    assert.ok(loot.count >= 1);
    run(loot, 1.5, 0.5);
    assert.equal(loot.count, 0);
    assert.equal(wallet.gold, 0);
    assert.equal(got.length, 0);
    assert.equal(f.v.visible, 0, "消失后节点应隐藏");
});

test("Loot：对象池复用；同屏上限 30，超出时最老的直接记入钱包", () => {
    const { loot, wallet, f } = mkLoot(1000, 0);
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
    // 超出上限的已经直接入账，collectAll 收走剩下的 30 个，合计等于全部金币
    loot.collectAll();
    assert.equal(loot.count, 0);
    assert.equal(wallet.gold, expectGold);
    // 再掉一次：复用池里的实体，不新建
    loot.drop("ghost", 1, false, 0, 0, 999);
    assert.equal(f.v.created, 30);
    loot.destroy();
    assert.equal(f.v.disposed, 30);
    assert.ok(drops > 40);
});

test("Loot：击杀序号进入种子——同一个 keyA 连续两次的素材序列和 rollDrop 一致", () => {
    const { loot, wallet } = mkLoot(0, 0);
    const out = newDropResult();
    let gold = 0, mats = 0;
    for (let i = 0; i < 50; i++) {
        loot.drop("wolf", 3, false, 0, 0, 42);
        rollDrop("wolf", 3, false, 42, i, SEED + LOOT_SALT, out);
        gold += out.gold;
        mats += out.matCount ? out.mats[0].count : 0;
        run(loot, 1);
    }
    assert.equal(wallet.gold, gold);
    assert.equal(wallet.materialCount("wolfHide"), mats);
});

// 复核建议 2：弹出动画期间（${POP_TIME} 秒，设计未规定，1.6 定 0.45 秒）不能拾取，落地后才吸附
test("Loot：弹出期间不能拾取，落地后才拾取", () => {
  const { loot, wallet } = mkLoot(0, 0);   // 主角就站在掉落点
  loot.drop("imp", 1, false, 0, 0, 1);
  run(loot, 0.3);                           // 0.3 秒 < 弹出时间 0.45 秒
  assert.equal(wallet.gold, 0, "弹出期间不应拾取");
  run(loot, 1);
  assert.ok(wallet.gold > 0, "落地后应拾取");
});
