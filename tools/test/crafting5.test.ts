/**
 * 任务 5.20 配方解锁的测试（计划修订 #115）：御寒裘（coldCoat）要先学会；learn / known / onLearned；
 * check 的 "locked" 在"配方存在"之后、"制作台等级"之前；存档版本 2 往返、版本 1 旧档迁移、坏数据；制作面板行文字。
 *
 * 字面量：御寒裘 = 雪狼皮 ×6 + 狼皮 ×10 + 银矿 ×5（设计 10 §4.2），工坊 1 级，金币 0；learnFrom = "龙脊驿老裁缝传授"。
 */
import { test, assert } from "./run.ts";
import { Inventory } from "../../src/game/items/Inventory.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Crafting } from "../../src/game/items/Crafting.ts";
import { RECIPES, craftText, recipe } from "../../src/data/Recipes.ts";
import type { CraftStation } from "../../src/data/Recipes.ts";
import { craftRowText } from "../../src/ui/panels/CraftPanel.ts";

// ───────── 装置（和 crafting.test.ts 相同的写法） ─────────

function emptyInv(): Inventory {
    const inv = new Inventory();
    inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, amulet: null, ring: null }, mats: {}, starterGiven: true } as any);
    return inv;
}

function setup(levels: Partial<Record<CraftStation, number>> = { workshop: 1, campfire: 1 }) {
    const bag = emptyInv();
    const wallet = new Wallet();
    const st = { ...levels };
    const craft = new Crafting({ bag, wallet, stationLevel: s => st[s] ?? 0, playerLevel: () => 3, seed: 12345 });
    craft.deserialize(undefined);
    return { bag, wallet, craft, st };
}

/** 刚好够一件御寒裘的素材 */
function coatMats(s: ReturnType<typeof setup>) {
    s.bag.addMaterial("snowWolfHide", 6);
    s.bag.addMaterial("wolfHide", 10);
    s.bag.addMaterial("silver", 5);
}

// ───────── 数据 ─────────

test("数据：只有 coldCoat 带 locked；御寒裘 learnFrom 是龙脊驿老裁缝传授", () => {
    assert.deepEqual(RECIPES.filter(r => r.locked).map(r => r.id), ["coldCoat"]);
    assert.equal(recipe("coldCoat")!.learnFrom, "龙脊驿老裁缝传授");
    assert.deepEqual(RECIPES.filter(r => r.learnFrom !== undefined).map(r => r.id), ["coldCoat"]);
    assert.equal(craftText("locked"), "还没学会这个配方");
});

// ───────── 锁定 ─────────

test("未学会：check 返回 locked，craft 什么都不扣", () => {
    const s = setup();
    coatMats(s);
    s.wallet.addGold(100);
    assert.equal(s.craft.known("coldCoat"), false);
    assert.equal(s.craft.check("coldCoat"), "locked");
    assert.equal(s.craft.craft("coldCoat"), "locked");
    assert.equal(s.bag.materialCount("snowWolfHide"), 6);
    assert.equal(s.bag.materialCount("wolfHide"), 10);
    assert.equal(s.bag.materialCount("silver"), 5);
    assert.equal(s.wallet.gold, 100);
    assert.equal(s.craft.consumableCount("coldCoat"), 0);
});

test("locked 在配方存在之后、制作台等级之前：没有工坊也先报 locked；不存在的配方仍是 unknown", () => {
    const s = setup({});
    assert.equal(s.craft.check("coldCoat"), "locked");
    assert.equal(s.craft.check("noSuchRecipe"), "unknown");
    s.craft.learn("coldCoat");
    assert.equal(s.craft.check("coldCoat"), "station");
});

test("learn 之后：素材不够 noMats，够了 ok 并做出 1 件御寒裘", () => {
    const s = setup();
    let crafted: string[] = [];
    s.craft.onCrafted = id => { crafted.push(id); };
    assert.equal(s.craft.learn("coldCoat"), true);
    assert.equal(s.craft.known("coldCoat"), true);
    assert.equal(s.craft.check("coldCoat"), "noMats");
    coatMats(s);
    assert.equal(s.craft.check("coldCoat"), "ok");
    assert.equal(s.craft.craft("coldCoat"), "ok");
    assert.equal(s.craft.consumableCount("coldCoat"), 1);
    assert.equal(s.bag.materialCount("snowWolfHide"), 0);
    assert.equal(s.bag.materialCount("wolfHide"), 0);
    assert.equal(s.bag.materialCount("silver"), 0);
    assert.deepEqual(crafted, ["coldCoat"]);
});

test("learn 第二次返回 false，onLearned 只调一次；不存在、不用学的配方 learn 返回 false 不调回调", () => {
    const s = setup();
    const got: string[] = [];
    s.craft.onLearned = id => { got.push(id); };
    assert.equal(s.craft.learn("coldCoat"), true);
    assert.equal(s.craft.learn("coldCoat"), false);
    assert.equal(s.craft.learn("noSuchRecipe"), false);
    assert.equal(s.craft.learn("grilledFish"), false);
    assert.equal(s.craft.learn(""), false);
    assert.deepEqual(got, ["coldCoat"]);
    assert.deepEqual(s.craft.serialize().learned, ["coldCoat"], "不用学的配方不进已学列表");
});

test("不带 locked 的配方：known 为 true，check 和以前一样", () => {
    const s = setup();
    assert.equal(s.craft.known("grilledFish"), true);
    assert.equal(s.craft.known("bow_hunter_white"), true);
    assert.equal(s.craft.known("antidote"), true);
    assert.equal(s.craft.known("noSuchRecipe"), false);
    assert.equal(s.craft.check("grilledFish"), "noMats");
    assert.equal(s.craft.check("bow_hunter_white"), "noMats");
    assert.equal(s.craft.check("antidote"), "station");
    s.bag.addMaterial("crucian", 2);
    assert.equal(s.craft.check("grilledFish"), "ok");
    assert.equal(s.craft.craft("grilledFish"), "ok");
    assert.equal(s.craft.consumableCount("food_grilledFish"), 1);
});

// ───────── 存档 ─────────

test("存档往返：版本 2，已学列表一致", () => {
    const a = setup();
    a.bag.addMaterial("crucian", 2);
    a.craft.craft("grilledFish");
    a.craft.learn("coldCoat");
    const data = a.craft.serialize();
    assert.deepEqual(data, { v: 2, items: { food_grilledFish: 1 }, equipCrafts: 0, learned: ["coldCoat"] });
    const b = setup();
    const got: string[] = [];
    b.craft.onLearned = id => { got.push(id); };
    b.craft.deserialize(JSON.parse(JSON.stringify(data)));
    assert.deepEqual(b.craft.serialize(), { v: 2, items: { food_grilledFish: 1 }, equipCrafts: 0, learned: ["coldCoat"] });
    assert.equal(b.craft.known("coldCoat"), true);
    assert.deepEqual(got, [], "读档不调 onLearned");
    assert.equal(b.craft.learn("coldCoat"), false);
});

test("没学过时存空列表", () => {
    const s = setup();
    assert.deepEqual(s.craft.serialize(), { v: 2, items: {}, equipCrafts: 0, learned: [] });
});

test("版本 1 旧档：消耗品数量和序号保留，已学列表为空", () => {
    const s = setup();
    s.craft.deserialize({ v: 1, items: { food_grilledFish: 7, potion_antidote: 2 }, equipCrafts: 3 } as any);
    assert.deepEqual(s.craft.serialize(), { v: 2, items: { food_grilledFish: 7, potion_antidote: 2 }, equipCrafts: 3, learned: [] });
    assert.equal(s.craft.consumableCount("food_grilledFish"), 7);
    assert.equal(s.craft.equipCrafts, 3);
    assert.equal(s.craft.known("coldCoat"), false);
    // 版本 1 里就算带了 learned 也不认（那时候没有这个字段）
    s.craft.deserialize({ v: 1, items: {}, equipCrafts: 0, learned: ["coldCoat"] } as any);
    assert.equal(s.craft.known("coldCoat"), false);
});

test("坏数据不抛异常：learned 非数组、未知 id、非字符串、不用学的 id 都丢掉；未知版本清空", () => {
    const s = setup();
    s.craft.deserialize({ v: 2, items: { food_herbSoup: 4 }, equipCrafts: 1, learned: "coldCoat" } as any);
    assert.deepEqual(s.craft.serialize(), { v: 2, items: { food_herbSoup: 4 }, equipCrafts: 1, learned: [] });
    s.craft.deserialize({ v: 2, items: {}, equipCrafts: 0, learned: { 0: "coldCoat" } } as any);
    assert.deepEqual(s.craft.serialize().learned, []);
    s.craft.deserialize({ v: 2, items: {}, equipCrafts: 0, learned: null } as any);
    assert.deepEqual(s.craft.serialize().learned, []);
    s.craft.deserialize({ v: 2, items: {}, equipCrafts: 0, learned: ["future_x", 3, null, {}, "grilledFish", "coldCoat", "coldCoat"] } as any);
    assert.deepEqual(s.craft.serialize().learned, ["coldCoat"]);
    s.craft.deserialize({ v: 2, items: {}, equipCrafts: 0 } as any);
    assert.deepEqual(s.craft.serialize().learned, []);
    s.craft.learn("coldCoat");
    s.craft.deserialize({ v: 3, items: { a: 1 }, equipCrafts: 1, learned: ["coldCoat"] } as any);
    assert.deepEqual(s.craft.serialize(), { v: 2, items: {}, equipCrafts: 0, learned: [] });
    s.craft.deserialize("junk" as any);
    assert.deepEqual(s.craft.serialize(), { v: 2, items: {}, equipCrafts: 0, learned: [] });
});

// ───────── 面板纯函数 ─────────

test("配方行文字：锁定时消耗行写 learnFrom、按钮未学会且不可点；学会后照常", () => {
    const s = setup();
    coatMats(s);
    const def = recipe("coldCoat")!;
    let t = craftRowText(def, s.craft.check(def.id), s.craft, 0);
    assert.equal(t.title, "御寒裘");
    assert.equal(t.cost, "龙脊驿老裁缝传授");
    assert.equal(t.warn, true);
    assert.equal(t.button, "未学会");
    assert.equal(t.enabled, false);
    s.craft.learn("coldCoat");
    t = craftRowText(def, s.craft.check(def.id), s.craft, 0);
    assert.equal(t.cost, "雪狼皮 6/6　狼皮 10/10　银矿 5/5");
    assert.equal(t.warn, false);
    assert.equal(t.button, "制作");
    assert.equal(t.enabled, true);
});

test("配方行文字：锁定但没有 learnFrom 时写还没学会这个配方", () => {
    const s = setup();
    const def = { ...recipe("coldCoat")!, learnFrom: undefined };
    const t = craftRowText(def, "locked", s.craft, 0);
    assert.equal(t.cost, "还没学会这个配方");
    assert.equal(t.enabled, false);
});
