/**
 * GM 面板的获取资源按钮（game/GmGrants）：每个按钮给对东西、给对数量，背包满和满级时不出错，destroy 后按钮注销。
 */
import { test, assert } from "./run.ts";
import { GM_CONSUMABLE, GM_GOLD, GM_GRANT_NAMES, GM_MATERIAL, GM_RARE, GmGrants } from "../../src/game/GmGrants.ts";
import { Inventory } from "../../src/game/items/Inventory.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Crafting } from "../../src/game/items/Crafting.ts";
import { Progression } from "../../src/game/combat/Progression.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { CONSUMABLES } from "../../src/data/Recipes.ts";
import { QUALITIES } from "../../src/data/Items.ts";
import { toggles } from "../../src/core/Debug.ts";

function rig() {
    const inv = new Inventory(), wallet = new Wallet(), prog = new Progression();
    const craft = new Crafting({ bag: inv, wallet, playerLevel: () => prog.level, stationLevel: () => 0 });
    const got: { text: string; up: boolean }[] = [];
    let refills = 0;
    const g = new GmGrants({
        bag: inv, wallet, consumables: craft, progression: prog, refillPotions: () => { refills++; },
        onGranted: (text, up) => got.push({ text, up }),
    });
    const press = (name: string) => { const t = toggles().find(x => x.name === name)!; assert.ok(t, name); assert.equal(t.get(), false); t.set(true); };
    return { inv, wallet, prog, craft, g, got, press, refills: () => refills };
}

test("GM：金币、普通素材、稀有素材、料理药水按钮各给对数量", () => {
    const r = rig();
    try {
        r.press(GM_GRANT_NAMES.gold);
        assert.equal(r.wallet.gold, GM_GOLD);
        r.press(GM_GRANT_NAMES.materials);
        r.press(GM_GRANT_NAMES.rares);
        for (const id of Object.keys(MATERIALS)) {
            assert.equal(r.inv.materialCount(id), MATERIALS[id].rare ? GM_RARE : GM_MATERIAL, id);
        }
        r.press(GM_GRANT_NAMES.consumables);
        for (const id of Object.keys(CONSUMABLES)) assert.equal(r.craft.consumableCount(id), GM_CONSUMABLE, id);
        assert.equal(r.got.length, 4);
        assert.ok(r.got.every(x => !x.up));
    } finally { r.g.destroy(); }
});

test("GM：升 1 级正好升一级并报 levelUp；满级时不给", () => {
    const r = rig();
    try {
        r.press(GM_GRANT_NAMES.level);
        assert.equal(r.prog.level, 2);
        assert.equal(r.prog.xp, 0);
        assert.equal(r.got[0].up, true);
        for (let i = 0; i < 80; i++) r.g.levelUp();
        assert.ok(r.prog.maxed);
        const n = r.got.length;
        r.g.levelUp();
        assert.equal(r.got[n].text, "GM：已经满级");
        assert.equal(r.got[n].up, false);
    } finally { r.g.destroy(); }
});

test("GM：蓝装、紫装按主角等级生成、品质对、uid 不重复；背包满时不给", () => {
    const r = rig();
    try {
        r.g.levelUp(); r.g.levelUp();
        const before = r.inv.items.length;
        r.press(GM_GRANT_NAMES.blue);
        r.press(GM_GRANT_NAMES.purple);
        const added = r.inv.items.slice(before);
        assert.deepEqual(added.map(i => i.quality), ["blue", "purple"]);
        for (const i of added) { assert.equal(i.level, 3); assert.ok(QUALITIES[i.quality]); }
        const uids = r.inv.items.map(i => i.uid);
        assert.equal(new Set(uids).size, uids.length);
        while (!r.inv.full) r.g.gear("blue");
        const n = r.inv.items.length;
        r.g.gear("purple");
        assert.equal(r.inv.items.length, n);
        assert.equal(r.got[r.got.length - 1].text, "GM：背包满了，没给装备");
    } finally { r.g.destroy(); }
});

test("GM：补满药瓶调 refillPotions；destroy 后按钮全部注销", () => {
    const r = rig();
    r.press(GM_GRANT_NAMES.potions);
    assert.equal(r.refills(), 1);
    r.g.destroy();
    for (const name of Object.values(GM_GRANT_NAMES)) assert.equal(toggles().find(t => t.name === name), undefined, name);
});

test("Crafting.give：给消耗品，非正数不给，超过 999 截断", () => {
    const inv = new Inventory(), wallet = new Wallet();
    const c = new Crafting({ bag: inv, wallet, playerLevel: () => 1, stationLevel: () => 0 });
    c.give("food_grilledFish", 3);
    c.give("food_grilledFish", 0);
    c.give("food_grilledFish", -2);
    assert.equal(c.consumableCount("food_grilledFish"), 3);
    c.give("food_grilledFish", 5000);
    assert.equal(c.consumableCount("food_grilledFish"), 999);
});

test("GM：素材按钮对每种实际加进去的素材调 onMaterial（收集任务计数用）；满 999 的不报", async () => {
    const { Inventory } = await import("../../src/game/items/Inventory.ts");
    const inv = new Inventory(), seen = new Map<string, number>();
    inv.addMaterial("oak", 999);
    const g = new GmGrants({
        bag: inv, wallet: new Wallet(), consumables: { give() { } }, progression: new Progression(), refillPotions() { },
        onMaterial: (id, n) => seen.set(id, n),
    });
    try {
        g.materials(false);
        assert.equal(seen.has("oak"), false, "已满不报");
        assert.equal(seen.get("plantain"), GM_MATERIAL);
    } finally { g.destroy(); }
});
