/**
 * 任务 4.5 家园的测试：开放条件、建造消耗（1 级、2 级 × 2.5、3 级 × 6）、条件和素材不够时拒绝、存档往返、仓库容量和存取、
 * 药瓶架上限（PlayerLife 的 potionBonus 注入点）、营火休息跳时间、回家传送（冷却 180 秒、战斗中拒绝、读条取消）、
 * 复活点、交互查询和优先级、音乐 atHome、画面距离规则，以及用假的 Laya 测家园面板的布局、建造、休息、仓库存取。
 *
 * 设计数值用字面量（计划修订 #51）：
 *   仓库 1 级 橡木 30、铜矿 10、金币 2000 → 2 级 75、25、5000 → 3 级 180、60、12000；
 *   工坊 1 级 橡木 40、铜矿 20、金币 3000；马厩 1 级 橡木 30、狼皮 10、金币 2000；民居 任意木材 30、金币 1500；
 *   药瓶架 1 级 车前草 20、铜矿 10、金币 1500 → 2 级 50、25、3750；
 *   仓库 200 / 300 / 500 格；药瓶 3 → 4 → 5；回家冷却 180 秒；读条 2 秒。
 * 家园中心 (-150, -140)、半径 60；营火在中心，落点在中心南边 7 米。
 */
import { test, assert } from "./run.ts";
import { GameClock } from "../../src/core/GameClock.ts";
import { Inventory } from "../../src/game/items/Inventory.ts";
import { ItemInstance, parseItem, serializeItem } from "../../src/game/items/Item.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Home, HomeOptions, withHome } from "../../src/game/home/Home.ts";
import { interactPriority } from "../../src/game/world/Resources.ts";
import { PlayerLife } from "../../src/game/actors/PlayerLife.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import { decideMusic, newMusicDecision } from "../../src/game/MusicRouter.ts";
import {
    HOME_BUILDINGS, HOME_REST_OPTIONS, homeBuilding, homeCostOf, homeTeleportText, inHomeArea,
} from "../../src/data/Home.ts";
import { homeModelScale, homeRenderWanted } from "../../src/world/HomeRender.ts";
import { homeRowText, homeRowsLayout, storeLayout, storePages } from "../../src/ui/panels/HomePanel.ts";
import { QUESTS } from "../../src/data/Quests.ts";
import { DIALOGS } from "../../src/data/Dialogs.ts";
import { panelRect, contentRect } from "../../src/ui/kit/Panel.ts";

// ───────── 装置 ─────────

const HX = -150, HZ = -140;

function mk(uid: number, p: Partial<ItemInstance> = {}): ItemInstance {
    return { uid, templateId: "bow_hunter", slot: "bow", level: 1, quality: "white", mainOption: "atk", affixes: [], playAffixes: [], enhance: 0, rerolls: 0, ...p };
}

function emptyInv(): Inventory {
    const inv = new Inventory();
    inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, trinket1: null, trinket2: null }, mats: {}, starterGiven: true });
    return inv;
}

function setup(extra: Partial<HomeOptions<ItemInstance>> = {}) {
    const pos = { x: HX, z: HZ + 7 };
    const bag = emptyInv();
    const wallet = new Wallet();
    const clock = new GameClock();
    let refills = 0, combat = false, dead = false;
    const bosses = new Set<string>();
    const home = new Home<ItemInstance>({
        pos, bag, wallet, clock, refill: () => { refills++; }, inCombat: () => combat, dead: () => dead,
        bossDefeated: id => bosses.has(id), parseItem: raw => parseItem(raw).item, saveItem: serializeItem, noEvents: true, ...extra,
    });
    home.deserialize(undefined);
    return {
        home, pos, bag, wallet, clock, bosses,
        get refills() { return refills; },
        setCombat(v: boolean) { combat = v; }, setDead(v: boolean) { dead = v; },
    };
}

/** 开放并给足仓库 1 级的东西 */
function rich(s: ReturnType<typeof setup>) {
    s.home.open();
    s.bag.addMaterial("oak", 999); s.bag.addMaterial("copper", 999); s.bag.addMaterial("wolfHide", 999); s.bag.addMaterial("plantain", 999);
    s.wallet.addGold(100000);
}

// ───────── 数据 ─────────

test("数据：6 座建筑，id 和素材图标一致；家园中心 (-150, -140) 半径 60，在望乡坡", () => {
    assert.deepEqual(HOME_BUILDINGS.map(b => b.id), ["campfire", "storage", "workshop", "stable", "potionRack", "house"]);
    assert.equal(inHomeArea(-150, -140), true);
    assert.equal(inHomeArea(-150 + 60, -140), true, "圆周上算在里面");
    assert.equal(inHomeArea(-150 + 60.1, -140), false);
    assert.deepEqual(HOME_REST_OPTIONS.map(o => o.target), ["dawn", "noon", "dusk", "midnight"]);
});

test("建造消耗：仓库 1 级 30/10/2000，2 级 ×2.5 = 75/25/5000，3 级 ×6 = 180/60/12000", () => {
    const st = homeBuilding("storage")!;
    assert.deepEqual(homeCostOf(st, 1), { gold: 2000, mats: [{ id: "oak", count: 30 }, { id: "copper", count: 10 }] });
    assert.deepEqual(homeCostOf(st, 2), { gold: 5000, mats: [{ id: "oak", count: 75 }, { id: "copper", count: 25 }] });
    assert.deepEqual(homeCostOf(st, 3), { gold: 12000, mats: [{ id: "oak", count: 180 }, { id: "copper", count: 60 }] });
    assert.deepEqual(homeCostOf(homeBuilding("workshop")!, 1), { gold: 3000, mats: [{ id: "oak", count: 40 }, { id: "copper", count: 20 }] });
    assert.deepEqual(homeCostOf(homeBuilding("stable")!, 2), { gold: 5000, mats: [{ id: "oak", count: 75 }, { id: "wolfHide", count: 25 }] });
    assert.deepEqual(homeCostOf(homeBuilding("potionRack")!, 2), { gold: 3750, mats: [{ id: "plantain", count: 50 }, { id: "copper", count: 25 }] });
    assert.deepEqual(homeCostOf(homeBuilding("house")!, 1), { gold: 1500, mats: [{ id: "anyWood", count: 30 }] });
    assert.deepEqual(homeCostOf(homeBuilding("campfire")!, 1), { gold: 0, mats: [] }, "营火开放即有");
    assert.deepEqual(homeCostOf(st, 4), { gold: 0, mats: [] });
});

// ───────── 开放 ─────────

test("开放：main1 完成（questUpdated done）才开放，别的任务、未完成不算；只开一次", () => {
    const s = setup();
    let opened = 0;
    s.home.onOpened = () => opened++;
    assert.equal(s.home.isOpen, false);
    assert.equal(s.home.level("campfire"), 0, "没开放时营火也是 0");
    s.home.onQuestUpdated("main1", false);
    s.home.onQuestUpdated("main2", true);
    assert.equal(s.home.isOpen, false);
    s.home.onQuestUpdated("main1", true);
    assert.equal(s.home.isOpen, true);
    assert.equal(s.home.level("campfire"), 1, "营火开放即有");
    s.home.onQuestUpdated("main1", true);
    assert.equal(opened, 1);
    assert.equal(s.home.check("storage"), "noMats");
});

test("开放：读档后 syncOpen（4.5 之前就打完第 1 章的存档）开放一次；主线完成时驿丞台词里交出荒地", () => {
    const s = setup();
    let opened = 0;
    s.home.onOpened = () => opened++;
    assert.equal(s.home.syncOpen(false), false);
    assert.equal(s.home.syncOpen(true), true);
    assert.equal(s.home.syncOpen(true), false);
    assert.equal(opened, 1);
    const last = QUESTS.main1.steps[QUESTS.main1.steps.length - 1];
    assert.equal(last.goal.type === "talk" && last.goal.dialog, "postmaster_main1_done");
    assert.ok(DIALOGS.postmaster_main1_done.lines.some(l => l.text.includes("荒地")));
});

test("开放：真实事件 questUpdated 推动（noEvents 关闭时监听），destroy 后不再监听", async () => {
    const { events } = await import("../../src/core/GameEvents.ts");
    const s = setup({ noEvents: false });
    events.emit("questUpdated", { questId: "main1", step: 7, done: true });
    assert.equal(s.home.isOpen, true);
    s.home.destroy();
    const t = setup({ noEvents: false });
    t.home.destroy();
    events.emit("questUpdated", { questId: "main1", step: 7, done: true });
    assert.equal(t.home.isOpen, false);
});

// ───────── 建造 ─────────

test("建造：扣素材和金币、等级 +1、onBuilt；2 级、3 级按倍数扣；满级后 max", () => {
    const s = setup();
    rich(s);
    const built: [string, number][] = [];
    s.home.onBuilt = (id, lv) => built.push([id, lv]);
    assert.equal(s.home.build("storage"), "ok");
    assert.equal(s.home.level("storage"), 1);
    assert.equal(s.bag.materialCount("oak"), 999 - 30);
    assert.equal(s.bag.materialCount("copper"), 999 - 10);
    assert.equal(s.wallet.gold, 100000 - 2000);
    assert.equal(s.home.build("storage"), "ok");
    assert.equal(s.bag.materialCount("oak"), 999 - 30 - 75);
    assert.equal(s.wallet.gold, 100000 - 2000 - 5000);
    assert.equal(s.home.build("storage"), "ok");
    assert.equal(s.bag.materialCount("oak"), 999 - 30 - 75 - 180);
    assert.equal(s.bag.materialCount("copper"), 999 - 10 - 25 - 60);
    assert.equal(s.wallet.gold, 100000 - 2000 - 5000 - 12000);
    assert.equal(s.home.build("storage"), "max");
    assert.deepEqual(built, [["storage", 1], ["storage", 2], ["storage", 3]]);
    assert.equal(s.home.build("campfire"), "max", "营火只有 1 级");
    assert.equal(s.home.build("nope"), "unknown");
});

test("建造：素材不够、金币不够、没开放时拒绝，不扣任何东西", () => {
    const s = setup();
    assert.equal(s.home.build("storage"), "closed");
    s.home.open();
    s.bag.addMaterial("oak", 29); s.bag.addMaterial("copper", 10); s.wallet.addGold(2000);
    assert.equal(s.home.build("storage"), "noMats");
    assert.equal(s.bag.materialCount("oak"), 29);
    assert.equal(s.wallet.gold, 2000);
    s.bag.addMaterial("oak", 1);
    s.wallet.spendGold(1);
    assert.equal(s.home.build("storage"), "noGold");
    assert.equal(s.bag.materialCount("oak"), 30);
    assert.equal(s.home.level("storage"), 0);
    s.wallet.addGold(1);
    assert.equal(s.home.build("storage"), "ok");
    assert.equal(s.bag.materialCount("oak"), 0);
    assert.equal(s.wallet.gold, 0);
});

test("建造：马厩 1 级要先打败裂风狼王，工坊 2 级要焚枫者，工坊 3 级阶段 4 达不到", () => {
    const s = setup();
    rich(s);
    assert.equal(s.home.check("stable"), "locked");
    s.bosses.add("galeWolfKing");
    assert.equal(s.home.build("stable"), "ok");
    assert.equal(s.home.build("workshop"), "ok");
    assert.equal(s.home.check("workshop"), "locked");
    s.bosses.add("mapleBurner");
    assert.equal(s.home.build("workshop"), "ok");
    assert.equal(s.home.level("workshop"), 2);
    assert.equal(s.home.check("workshop"), "locked", "3 级：进入任一域后");
});

test("建造：民居的任意木材按素材表顺序从橡木、枫木里扣，不扣稀有的枫心木", () => {
    const s = setup();
    s.home.open();
    s.bag.addMaterial("oak", 10); s.bag.addMaterial("maple", 25); s.bag.addMaterial("mapleHeart", 50); s.wallet.addGold(1500);
    assert.equal(s.home.have("anyWood"), 35);
    assert.equal(s.home.build("house"), "ok");
    assert.equal(s.bag.materialCount("oak"), 0);
    assert.equal(s.bag.materialCount("maple"), 5);
    assert.equal(s.bag.materialCount("mapleHeart"), 50);
    const t = setup();
    t.home.open();
    t.bag.addMaterial("oak", 29); t.bag.addMaterial("mapleHeart", 99); t.wallet.addGold(1500);
    assert.equal(t.home.build("house"), "noMats");
});

// ───────── 仓库 ─────────

test("仓库：没建不能存；1/2/3 级容量 200/300/500；满了拒绝；取出时背包满拒绝", () => {
    const s = setup();
    rich(s);
    s.bag.addItem(mk(1));
    assert.equal(s.home.depositItem(1), "noStorage");
    assert.equal(s.home.storageCapacity, 0);
    s.home.build("storage");
    assert.equal(s.home.storageCapacity, 200);
    s.home.build("storage");
    assert.equal(s.home.storageCapacity, 300);
    s.home.build("storage");
    assert.equal(s.home.storageCapacity, 500);
    assert.equal(s.home.depositItem(1), "ok");
    assert.equal(s.bag.items.length, 0);
    assert.equal(s.home.storedItems[0].uid, 1);
    assert.equal(s.home.depositItem(1), "none", "背包里已经没有");
    // 背包满时取出失败
    for (let i = 0; i < 60; i++) s.bag.addItem(mk(100 + i));
    assert.equal(s.home.withdrawItem(0), "bagFull");
    assert.equal(s.home.storedItems.length, 1);
    s.bag.remove(100);
    assert.equal(s.home.withdrawItem(0), "ok");
    assert.equal(s.home.storedItems.length, 0);
    assert.equal(s.home.withdrawItem(0), "none");
});

test("仓库：存满 200 格后拒绝（1 级）", () => {
    const s = setup();
    rich(s);
    s.home.build("storage");
    let uid = 1;
    for (let k = 0; k < 4; k++) {
        for (let i = 0; i < 50; i++) s.bag.addItem(mk(uid++));
        for (const it of s.bag.items.slice()) assert.equal(s.home.depositItem(it.uid), "ok");
    }
    assert.equal(s.home.storedItems.length, 200);
    s.bag.addItem(mk(uid));
    assert.equal(s.home.depositItem(uid), "storageFull");
    assert.equal(s.bag.items.length, 1);
});

test("仓库：素材存取（不超过已有数量和 999），在家园外不能存取", () => {
    const s = setup();
    rich(s);
    s.home.build("storage");
    const oak = s.bag.materialCount("oak");
    assert.equal(s.home.depositMaterial("oak", 50), "ok");
    assert.equal(s.home.storedMaterial("oak"), 50);
    assert.equal(s.bag.materialCount("oak"), oak - 50);
    assert.equal(s.home.depositMaterial("oak", 5000), "ok", "最多存背包里有的");
    assert.equal(s.home.storedMaterial("oak"), oak);
    assert.equal(s.bag.materialCount("oak"), 0);
    assert.equal(s.home.depositMaterial("oak", 1), "none");
    assert.equal(s.home.withdrawMaterial("oak", 10), "ok");
    assert.equal(s.bag.materialCount("oak"), 10);
    s.pos.x = 0; s.pos.z = 0;
    assert.equal(s.home.withdrawMaterial("oak", 1), "away");
    assert.equal(s.home.depositItem(1), "away");
});

// ───────── 存档 ─────────

test("存档往返：开放、等级、仓库装备和素材、冷却都保留；读档不调回调", () => {
    const s = setup();
    rich(s);
    s.home.build("storage"); s.home.build("storage"); s.home.build("potionRack");
    s.bag.addItem(mk(7, { quality: "blue", enhance: 3 }));
    s.home.depositItem(7);
    s.home.depositMaterial("copper", 12);
    s.pos.x = 0; s.pos.z = 0;
    s.home.requestTeleport();
    s.home.update(2, 2);
    assert.equal(s.home.cooldown, 180);
    s.home.update(0, 30);
    const data = JSON.parse(JSON.stringify(s.home.serialize()));
    assert.deepEqual(data.levels, { potionRack: 1, storage: 2 });
    assert.equal(data.cooldown, 150);
    const t = setup();
    let calls = 0;
    t.home.onOpened = () => calls++; t.home.onBuilt = () => calls++;
    t.home.deserialize(data);
    assert.equal(calls, 0);
    assert.equal(t.home.isOpen, true);
    assert.equal(t.home.level("storage"), 2);
    assert.equal(t.home.level("potionRack"), 1);
    assert.equal(t.home.level("campfire"), 1);
    assert.equal(t.home.storageCapacity, 300);
    assert.equal(t.home.storedItems.length, 1);
    assert.equal(t.home.storedItems[0].quality, "blue");
    assert.equal(t.home.storedItems[0].enhance, 3);
    assert.equal(t.home.storedMaterial("copper"), 12);
    assert.equal(t.home.cooldown, 150);
    assert.deepEqual(t.home.serialize(), data);
});

test("存档：坏数据逐项丢弃（等级截到上限、坏装备、负数素材、超长冷却）；新存档全部清空", () => {
    const s = setup();
    s.home.deserialize({ v: 1, open: true, levels: { storage: 9, workshop: -1, future: 2 }, items: [{ bad: 1 }, serializeItem(mk(3))], mats: { oak: 5000, copper: -3 }, cooldown: 9999 } as any);
    assert.equal(s.home.level("storage"), 3);
    assert.equal(s.home.level("workshop"), 0);
    assert.equal(s.home.storedItems.length, 1);
    assert.equal(s.home.storedMaterial("oak"), 999);
    assert.equal(s.home.storedMaterial("copper"), 0);
    assert.equal(s.home.cooldown, 180);
    assert.equal(s.home.serialize().levels.future, 2, "表里没有的建筑等级原样写回");
    s.home.deserialize(undefined);
    assert.equal(s.home.isOpen, false);
    assert.equal(s.home.storedItems.length, 0);
    s.home.deserialize({ v: 2 } as any);
    assert.equal(s.home.isOpen, false);
});

// ───────── 药瓶架 ─────────

function mkLife(bonus?: () => number) {
    const player = { maxHp: 300, hp: 300, dead: false, pos: { x: 0, z: 0 }, revive() { } };
    const life = new PlayerLife({
        player, wallet: new Wallet(), spawn: { x: 0, z: 0 }, noEvents: true, stats: () => playerStats(1, {}), potionBonus: bonus,
    });
    life.deserialize(undefined);
    return { life, player };
}

test("药瓶架：药瓶上限 3 → 4 → 5；不注入时固定 3；补药补到新上限", () => {
    const s = setup();
    rich(s);
    const { life } = mkLife(() => s.home.potionBonus);
    assert.equal(life.maxPotions, 3);
    assert.equal(mkLife().life.maxPotions, 3, "不注入");
    s.home.build("potionRack");
    assert.equal(s.home.potionBonus, 1);
    assert.equal(life.maxPotions, 4);
    assert.equal(life.potions, 3);
    assert.equal(life.refillPotions(), 1);
    assert.equal(life.potions, 4);
    s.home.build("potionRack");
    assert.equal(life.maxPotions, 5);
    assert.equal(s.home.build("potionRack"), "max");
    life.refillPotions();
    assert.equal(life.potions, 5);
    assert.equal(mkLife(() => -3).life.maxPotions, 3, "负数加成按 0");
    assert.equal(mkLife(() => NaN).life.maxPotions, 3);
});

test("药瓶架：读档顺序——生存先恢复、家园后恢复时 5 格药不丢；没有药瓶架时截回 3", () => {
    let bonus = 0;
    const { life } = mkLife(() => bonus);
    life.deserialize({ potions: 5, hp: 1, marker: null });
    bonus = 2;   // 家园恢复后
    assert.equal(life.potions, 5);
    const b = mkLife(() => 0).life;
    b.deserialize({ potions: 5, hp: 1, marker: null });
    assert.equal(b.potions, 3);
    assert.equal(b.serialize().potions, 3);
});

// ───────── 营火 ─────────

test("营火休息：跳到下一个清晨、正午、黄昏、午夜，补满药瓶；战斗中、家园外、没开放时拒绝", () => {
    const s = setup();
    assert.equal(s.home.rest("dawn"), "closed");
    s.home.open();
    // 开局 7:00 → 正午 12:00：跳 5 小时 = 300 秒（现实 1 分钟 = 游戏 1 小时）
    let rested: [string, number] | null = null;
    s.home.onRested = (t, n) => { rested = [t, n]; };
    assert.equal(s.home.rest("noon"), "ok");
    assert.equal(s.clock.hour, 12);
    assert.deepEqual(rested, ["noon", 300]);
    assert.equal(s.refills, 1);
    assert.equal(s.home.rest("dusk"), "ok");
    assert.equal(s.clock.hour, 17);
    assert.equal(s.home.rest("midnight"), "ok");
    assert.equal(s.clock.hour, 0);
    assert.equal(s.clock.day, 2);
    assert.equal(s.home.rest("dawn"), "ok");
    assert.equal(s.clock.hour, 5);
    s.setCombat(true);
    assert.equal(s.home.rest("noon"), "combat");
    s.setCombat(false);
    assert.equal(s.home.rest("bogus" as any), "unknown");
    s.pos.x = 0;
    assert.equal(s.home.rest("noon"), "away");
    assert.equal(s.clock.hour, 5);
});

test("营火：走进 5 米范围补一次药，站着不动不重复补", () => {
    const s = setup();
    s.home.open();
    s.pos.x = HX; s.pos.z = HZ + 20;
    s.home.update(0.1);
    assert.equal(s.refills, 0);
    s.pos.z = HZ + 4;
    s.home.update(0.1); s.home.update(0.1);
    assert.equal(s.refills, 1);
    s.pos.z = HZ + 6; s.home.update(0.1);
    s.pos.z = HZ + 5; s.home.update(0.1);
    assert.equal(s.refills, 2);
});

// ───────── 回家传送 ─────────

test("回家：没开放、在家园里、战斗中、倒地中拒绝；读条 2 秒落在营火南边 7 米；冷却 180 秒（现实时间）", () => {
    const s = setup();
    s.pos.x = 300; s.pos.z = 300;
    assert.equal(s.home.requestTeleport(), "closed");
    s.home.open();
    s.setCombat(true);
    assert.equal(s.home.requestTeleport(), "combat");
    s.setCombat(false);
    s.setDead(true);
    assert.equal(s.home.requestTeleport(), "dead");
    s.setDead(false);
    let landed: number[] | null = null;
    s.home.onTeleport = (x, z) => { landed = [x, z]; };
    assert.equal(s.home.requestTeleport(), null);
    assert.equal(s.home.requestTeleport(), "casting");
    assert.equal(s.home.casting, 0);
    s.home.update(1.9, 1.9);
    assert.equal(landed, null);
    assert.ok(Math.abs(s.home.castProgress - 0.95) < 1e-9);
    s.home.update(0.1, 0.1);
    assert.deepEqual(landed, [-150, -133]);
    assert.equal(s.home.casting, -1);
    assert.equal(s.home.cooldown, 180);
    s.pos.x = -150; s.pos.z = -133;
    assert.equal(s.home.requestTeleport(), "here");
    s.pos.x = 300;
    assert.equal(s.home.requestTeleport(), "cooldown");
    assert.equal(homeTeleportText("cooldown", s.home.cooldown), "回家还要等 3 分 0 秒");
    s.home.update(0, 179);   // 玩法暂停（gdt 0）时冷却照样走
    assert.equal(s.home.requestTeleport(), "cooldown");
    assert.equal(homeTeleportText("cooldown", s.home.cooldown), "回家还要等 0 分 1 秒");
    s.home.update(0, 1);
    assert.equal(s.home.requestTeleport(), null);
});

test("回家：读条中移动、受伤、进入战斗都取消，不进冷却", () => {
    const s = setup();
    s.home.open();
    s.pos.x = 300; s.pos.z = 300;
    const cancels: string[] = [];
    s.home.onCastCancel = r => cancels.push(r);
    s.home.requestTeleport(); s.pos.x += 0.5; s.home.update(0.1);
    s.pos.x = 300;
    s.home.requestTeleport(); s.home.onHurt();
    s.home.requestTeleport(); s.setCombat(true); s.home.update(0.1);
    assert.deepEqual(cancels, ["moved", "hurt", "combat"]);
    assert.equal(s.home.cooldown, 0);
});

test("复活点：家园开放后和风铃石比远近；没开放时只用风铃石", () => {
    const s = setup();
    const ws = { x: 400, z: -400 };
    assert.deepEqual(s.home.respawnAt(0, 0, ws), ws);
    assert.equal(s.home.respawnAt(0, 0, null), null);
    s.home.open();
    assert.deepEqual(s.home.respawnAt(-100, -100, ws), { x: -150, z: -133 });
    assert.deepEqual(s.home.respawnAt(390, -390, ws), ws);
    assert.deepEqual(s.home.respawnAt(390, -390, null), { x: -150, z: -133 });
});

// ───────── 交互、音乐、画面 ─────────

test("交互查询：开放后槽位 5 米内返回最近的建筑；没开放、离得远返回 null", () => {
    const s = setup();
    assert.equal(s.home.nearestBuilding(HX, HZ), null);
    s.home.open();
    assert.equal(s.home.nearestBuilding(HX, HZ), "campfire");
    assert.equal(s.home.nearestBuilding(HX - 20, HZ - 16 + 4.9), "storage");
    assert.equal(s.home.nearestBuilding(HX - 20, HZ - 16 + 5.1), null);
    assert.equal(s.home.nearestBuilding(HX + 24, HZ + 18), "stable");
    assert.equal(s.home.nearestBuilding(0, 0), null);
});

test("交互优先级 withHome：NPC > 家园建筑 > 风铃石 > 资源点 > 砍树；对话开着、钓鱼中不变", () => {
    const base = { dialogOpen: false, nearNpc: false, nearWaystone: false, nearWeatherStone: false, nearResource: false };
    const w = (b: Partial<typeof base> & { nearWater?: boolean; fishing?: boolean }, nearHome: boolean) =>
        withHome(interactPriority({ ...base, ...b }), { ...base, ...b, nearHome });
    assert.equal(w({}, true), "home");
    assert.equal(w({}, false), "chop");
    assert.equal(w({ nearNpc: true }, true), "talk");
    assert.equal(w({ nearWaystone: true }, true), "home");
    assert.equal(w({ nearResource: true }, true), "home");
    assert.equal(w({ dialogOpen: true }, true), "none");
    assert.equal(w({ fishing: true }, true), "fish");
});

test("音乐 atHome：开放后家园圈内为真，选家园曲；没开放时假", () => {
    const s = setup();
    assert.equal(s.home.atHome(HX, HZ), false);
    s.home.open();
    assert.equal(s.home.atHome(HX, HZ), true);
    assert.equal(s.home.atHome(HX + 61, HZ), false);
    const d = decideMusic({ biome: 0, atHome: true, inTown: false, boss: false, combat: false, night: false, rain: false }, newMusicDecision());
    assert.equal(d.main, "bgmHome");
});

test("画面：开放且离中心 220 米内创建、260 米外销毁，中间保持；模型 0 级 1.0、1/2/3 级 0.7/0.85/1.0", () => {
    assert.equal(homeRenderWanted(false, HX, HZ, true), false);
    assert.equal(homeRenderWanted(true, HX + 220, HZ, false), true);
    assert.equal(homeRenderWanted(true, HX + 240, HZ, false), false);
    assert.equal(homeRenderWanted(true, HX + 240, HZ, true), true);
    assert.equal(homeRenderWanted(true, HX + 261, HZ, true), false);
    assert.equal(homeModelScale(0), 1);
    assert.ok(Math.abs(homeModelScale(1) - 0.7) < 1e-9);
    assert.ok(Math.abs(homeModelScale(2) - 0.85) < 1e-9);
    assert.ok(Math.abs(homeModelScale(3) - 1) < 1e-9);
});

// ───────── 面板 ─────────

test("面板文字：未建显示消耗和现有数量；不够时警告色、按钮灰；条件不满足写原因；满级", () => {
    const st = homeBuilding("storage")!;
    const have = (id: string) => ({ oak: 12, copper: 10 } as Record<string, number>)[id] ?? 0;
    const t = homeRowText(st, 0, homeCostOf(st, 1), have, 500, "noMats");
    assert.equal(t.title, "仓库　未建");
    assert.equal(t.effect, "存装备和素材　→　装备 200 格");
    assert.equal(t.cost, "橡木 12/30　铜矿 10/10　金币 500/2000");
    assert.equal(t.warn, true); assert.equal(t.enabled, false); assert.equal(t.button, "建造");
    const ok = homeRowText(st, 1, homeCostOf(st, 2), () => 999, 9999, "ok");
    assert.equal(ok.title, "仓库　1/3 级");
    assert.equal(ok.effect, "现在：装备 200 格　→　装备 300 格");
    assert.equal(ok.button, "升级"); assert.equal(ok.enabled, true); assert.equal(ok.warn, false);
    const max = homeRowText(st, 3, null, () => 0, 0, "max");
    assert.equal(max.effect, "装备 500 格（最高等级）");
    assert.equal(max.button, "已满级"); assert.equal(max.enabled, false);
    const stable = homeBuilding("stable")!;
    assert.equal(homeRowText(stable, 0, homeCostOf(stable, 1), () => 999, 9999, "locked").cost, "需要打败长风原的首领裂风狼王后");
    assert.equal(homeRowText(homeBuilding("campfire")!, 1, null, () => 0, 0, "max").title, "营火　已建");
});

test("面板布局：横屏、竖屏、小屏下 6 行建筑放得下、按钮不出界；仓库两组格子不重叠、不出内容区", () => {
    for (const [W, H] of [[1334, 750], [750, 1334], [421.7, 750], [960, 540]] as const) {
        const r = panelRect(W, H, 1000, 640), c = contentRect(r.w, r.h, true);
        const body = c.h - 22 - 8;
        const L = homeRowsLayout(c.w, body);
        assert.ok(L.rowH >= 60 && L.rowH <= 84, `${W}x${H} 行高 ${L.rowH}`);
        assert.ok(L.btnX + 96 <= c.w + 1e-9, `${W}x${H} 按钮出界`);
        assert.ok(L.icon <= L.rowH - 8);
        if (6 * 84 <= body) assert.equal(L.rowH, 84);
        const S = storeLayout(c.w, body);
        assert.equal(S.wide, c.w >= 560);
        const lr = { x: S.leftX, y: S.leftY, w: S.left.w, h: S.left.h }, rr = { x: S.rightX, y: S.rightY, w: S.right.w, h: S.right.h };
        const apart = lr.x + lr.w <= rr.x || lr.y + lr.h <= rr.y;
        assert.ok(apart, `${W}x${H} 两组格子重叠`);
        for (const g of [lr, rr]) assert.ok(g.x + g.w <= c.w + 1e-9 && g.y >= 30, `${W}x${H} 格子出界`);
    }
    assert.equal(storePages(0), 1);
    assert.equal(storePages(200), 4);
    assert.equal(storePages(500), 9);
});

// ───────── 面板（假的 Laya） ─────────

type Handler = { caller: unknown; fn: (e?: any) => void };
class FakeGraphics { clear() { } drawRect() { } draw9Grid() { } drawTexture() { } drawLine() { } drawCircle() { } }
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; parent: FakeSprite = null as any;
    visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0; mouseEnabled = false; destroyed = false; name = "";
    private h = new Map<string, Handler[]>();
    addChild(c: FakeSprite) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.children.push(c); c.parent = this; return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)!).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite {
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; align = ""; valign = ""; wordWrap = false;
    get textHeight() { return this.fontSize; }
}
function withLaya<T>(fn: () => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750, mouseX: 0, mouseY: 0 });
    g.Laya = { Sprite: FakeSprite, Text: FakeText, stage, Event: { RESIZE: "resize", CLICK: "click", MOUSE_DOWN: "mousedown", MOUSE_UP: "mouseup", MOUSE_OVER: "mouseover", MOUSE_OUT: "mouseout" } };
    try { return fn(); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

async function mkPanel() {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    const { HomePanel } = await import("../../src/ui/panels/HomePanel.ts");
    const s = setup();
    rich(s);
    const panel = withLaya(() => new HomePanel({ assets: new UiAssets(async urls => urls.map(u => ({ url: u }) as unknown as Laya.Texture)), home: s.home, bag: s.bag, gold: s.wallet }));
    return { s, panel };
}

test("家园面板：靠近营火打开营火页、仓库打开仓库页；建筑页点建造扣素材并刷新；休息按钮跳时间", async () => {
    const { s, panel } = await mkPanel();
    withLaya(() => {
        panel.openFor("campfire");
        assert.equal(panel.isOpen, true);
        assert.equal(panel.panel.tab, 1);
        panel.restButtons[1].view.event("click");
        assert.equal(s.clock.hour, 12);
        assert.equal(panel.statusLine, "休息到正午，药瓶补满了");
        panel.close();
        panel.openFor("workshop");
        assert.equal(panel.panel.tab, 0);
        assert.equal(panel.rows[1].btn.label, "建造");
        assert.equal(panel.rows[1].btn.enabled, true);
        panel.rows[1].btn.view.event("click");
        assert.equal(s.home.level("storage"), 1);
        assert.equal(panel.statusLine, "仓库建好了");
        assert.equal(panel.rows[1].btn.label, "升级");
        assert.equal(panel.rows[1].title.text, "仓库　1/3 级");
        assert.equal(panel.rows[3].btn.enabled, false, "马厩要先打狼王");
        assert.equal(panel.rows[3].cost.text, "需要打败长风原的首领裂风狼王后");
        panel.close();
        panel.destroy();
    });
});

test("家园面板：仓库页点背包格子存入、点仓库格子取出；切到素材整组存取", async () => {
    const { s, panel } = await mkPanel();
    s.home.build("storage");
    s.bag.addItem(mk(5));
    withLaya(() => {
        panel.openFor("storage");
        assert.equal(panel.panel.tab, 2);
        assert.equal(panel.bagGrid.slots[0].current!.quality, "white");
        panel.bagGrid.select(0);
        assert.equal(s.home.storedItems.length, 1);
        assert.equal(panel.statusLine, "存入：猎弓");
        assert.equal(panel.bagGrid.slots[0].current, null);
        assert.equal(panel.storeGrid.slots[0].current!.quality, "white");
        panel.storeGrid.select(0);
        assert.equal(s.bag.items.length, 1);
        assert.equal(panel.statusLine, "取出：猎弓");
        panel.modeBtn.view.event("click");
        assert.equal(panel.storeMode, "mat");
        // 素材表顺序：橡木、车前草、铜矿、狼皮
        const oak = s.bag.materialCount("oak");
        panel.bagGrid.select(0);
        assert.equal(s.home.storedMaterial("oak"), oak);
        assert.equal(s.bag.materialCount("oak"), 0);
        panel.storeGrid.select(0);
        assert.equal(s.bag.materialCount("oak"), oak);
        panel.destroy();
    });
});

test("家园面板：家园没开放时 openFor 不打开", async () => {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    const { HomePanel } = await import("../../src/ui/panels/HomePanel.ts");
    const s = setup();
    withLaya(() => {
        const p = new HomePanel({ assets: new UiAssets(async () => []), home: s.home, bag: s.bag, gold: s.wallet });
        p.openFor("campfire");
        assert.equal(p.isOpen, false);
        p.destroy();
    });
});
