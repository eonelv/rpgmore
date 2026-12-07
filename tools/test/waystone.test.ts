/**
 * 任务 3.9b 的风铃石测试：game/explore/Waystones（激活存档、读条 2 秒和取消条件、战斗中拒绝、补药瓶、交互优先级）、
 * game/actors/PlayerLife 的复活点（最近的已激活风铃石，没有时出生点）和 refillPotions、ui/Minimap 的 waystoneAt。
 * 设计数值用字面量（计划修订 #51）：读条 2 秒，交互 4 米，补药 6 米，落点在石头东边 2 米，药瓶 3 格。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { WaystoneInfo } from "../../src/data/Explore.ts";
import { Waystones, interactTarget, teleportBlockText, waystoneActivatedText } from "../../src/game/explore/Waystones.ts";
import { LifePlayer, PlayerLife } from "../../src/game/actors/PlayerLife.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import { Minimap } from "../../src/ui/Minimap.ts";

const STONES: WaystoneInfo[] = [
    { id: "a", name: "甲石", x: 0, z: 0 },
    { id: "b", name: "乙石", x: 200, z: 0 },
    { id: "c", name: "丙石", x: -300, z: 0 },
];

function setup(opts: { combat?: { v: boolean }; dead?: { v: boolean } } = {}) {
    const pos = { x: 0, z: 0 };
    const combat = opts.combat ?? { v: false }, dead = opts.dead ?? { v: false };
    let refills = 0;
    const ws = new Waystones(STONES, { pos, inCombat: () => combat.v, dead: () => dead.v, refill: () => { refills++; }, noEvents: true });
    const log: string[] = [];
    ws.onActivated = (id, name) => log.push(`激活 ${id} ${name}`);
    ws.onCastStart = i => log.push(`读条 ${i}`);
    ws.onCastCancel = r => log.push(`取消 ${r}`);
    ws.onTeleport = (x, z, i) => { log.push(`传送 ${i} (${x}, ${z})`); pos.x = x; pos.z = z; };
    return { ws, pos, combat, dead, log, refills: () => refills };
}
function run(ws: Waystones, sec: number, step = 1 / 60) {
    for (let t = 0; t < sec - 1e-9; t += step) ws.update(step);
}

test("交互优先级：NPC > 风铃石 > 砍树；对话开着时什么都不做", () => {
    assert.equal(interactTarget(true, false, true), "talk");
    assert.equal(interactTarget(false, false, true), "waystone");
    assert.equal(interactTarget(false, false, false), "chop");
    assert.equal(interactTarget(true, true, true), "none");
});

test("激活：4 米内按交互键激活最近的、只激活一次；范围外返回 false（交给砍树）；存档往返；读档不调 onActivated", () => {
    const s = setup();
    s.pos.x = 205; s.pos.z = 3;                       // 离乙石 5.8 米
    assert.equal(s.ws.interact(), false);
    s.pos.x = 203; s.pos.z = 2;                       // 3.6 米
    assert.equal(s.ws.interact(), true);
    assert.equal(s.ws.interact(), true);              // 已激活：仍然用掉交互键，但不再回调
    assert.deepEqual(s.log, ["激活 b 乙石"]);
    assert.equal(s.ws.isActive("b"), true);
    assert.equal(s.ws.activeCount, 1);
    assert.equal(waystoneActivatedText("乙石"), "风铃石已激活：乙石（打开大地图点它可以传送回来）");
    const save = JSON.parse(JSON.stringify(s.ws.serialize()));
    assert.deepEqual(save, { v: 1, active: ["b"] });
    const t = setup();
    t.ws.deserialize({ v: 1, active: ["b", "不存在", 3 as any] });
    assert.deepEqual(t.log, []);
    assert.equal(t.ws.isActive("b"), true);
    assert.equal(t.ws.activeCount, 1);
    assert.deepEqual(t.ws.markers.map(m => m.active), [false, true, false]);
    t.ws.deserialize({ v: 2, active: ["a"] } as any);
    assert.equal(t.ws.activeCount, 0);
});

test("传送：读条 2 秒（帧 dt 累计）后落在风铃石东边 2 米；没激活的拒绝；读条中再点拒绝", () => {
    const s = setup();
    s.ws.deserialize({ v: 1, active: ["a", "b"] });
    s.pos.x = 50; s.pos.z = 50;
    assert.equal(s.ws.requestTeleport(2), "inactive");
    assert.equal(s.ws.requestTeleport(1), null);
    assert.equal(s.ws.requestTeleport(0), "casting");
    run(s.ws, 1.95);
    assert.equal(s.ws.casting, 1);
    assert.ok(s.ws.castProgress > 0.95 && s.ws.castProgress < 1);
    run(s.ws, 0.1);
    assert.deepEqual(s.log, ["读条 1", "传送 1 (202, 0)"]);
    assert.equal(s.ws.casting, -1);
    assert.deepEqual([s.pos.x, s.pos.z], [202, 0]);
    assert.equal(teleportBlockText("combat"), "战斗中不能传送");
});

test("读条取消：移动超过 0.3 米、受伤、进入战斗、倒地都取消，不传送", () => {
    const s = setup();
    s.ws.deserialize({ v: 1, active: ["b"] });
    s.pos.x = 50;
    s.ws.requestTeleport(0 + 1);
    run(s.ws, 1);
    s.pos.x += 0.2;                                   // 0.2 米：不取消
    run(s.ws, 0.1);
    assert.equal(s.ws.casting, 1);
    s.pos.x += 0.2;                                   // 累计 0.4 米：取消
    run(s.ws, 0.1);
    assert.deepEqual(s.log, ["读条 1", "取消 moved"]);
    // 受伤
    s.ws.requestTeleport(1);
    run(s.ws, 0.5);
    s.ws.onHurt();
    assert.equal(s.log[s.log.length - 1], "取消 hurt");
    // 读条中进入战斗（例如自己射了一箭）
    s.ws.requestTeleport(1);
    s.combat.v = true;
    run(s.ws, 0.1);
    assert.equal(s.log[s.log.length - 1], "取消 combat");
    s.combat.v = false;
    s.ws.requestTeleport(1);
    s.dead.v = true;
    run(s.ws, 0.1);
    assert.equal(s.log[s.log.length - 1], "取消 dead");
    run(s.ws, 3);
    assert.equal(s.log.some(l => l.startsWith("传送")), false);
});

test("playerHurt 事件取消读条（不加 noEvents 时）", () => {
    events.clear();
    const pos = { x: 50, z: 0 };
    const ws = new Waystones(STONES, { pos, inCombat: () => false });
    const log: string[] = [];
    ws.onCastCancel = r => log.push(r);
    try {
        ws.deserialize({ v: 1, active: ["a"] });
        ws.requestTeleport(0);
        events.emit("playerHurt", { dmg: 5, hpAfter: 95 });
        assert.deepEqual(log, ["hurt"]);
    } finally { ws.destroy(); events.clear(); }
});

test("战斗中拒绝：游戏里接 !PlayerLife.outOfCombat（5 秒内受过或造成过伤害）；倒地中拒绝", () => {
    const combat = { v: true };
    const s = setup({ combat });
    s.ws.deserialize({ v: 1, active: ["a"] });
    assert.equal(s.ws.requestTeleport(0), "combat");
    assert.equal(s.ws.casting, -1);
    // 接真实的 PlayerLife：受伤后 5 秒内拒绝，5 秒后可以
    const player = fakePlayer();
    const life = new PlayerLife({ player, wallet: new Wallet(), spawn: { x: 0, z: 0 }, noEvents: true, stats: () => playerStats(1) });
    const pos = { x: 50, z: 0 };
    const ws = new Waystones(STONES, { pos, inCombat: () => !life.outOfCombat, dead: () => player.dead || life.downed, noEvents: true });
    ws.deserialize({ v: 1, active: ["a"] });
    life.onHurt();
    assert.equal(ws.requestTeleport(0), "combat");
    for (let t = 0; t < 4.9; t += 0.1) life.update(0.1);
    assert.equal(ws.requestTeleport(0), "combat");
    for (let t = 0; t < 0.2; t += 0.1) life.update(0.1);
    assert.equal(ws.requestTeleport(0), null);
    const d = setup({ dead: { v: true } });
    d.ws.deserialize({ v: 1, active: ["a"] });
    assert.equal(d.ws.requestTeleport(0), "dead");
});

test("补药瓶：走进已激活风铃石 6 米内补一次（站着不动不重复调），没激活的不补；PlayerLife.refillPotions 补满到 3 格", () => {
    const s = setup();
    s.pos.x = 205;                                    // 乙石 5 米，但没激活
    s.ws.update(1 / 60);
    assert.equal(s.refills(), 0);
    s.ws.deserialize({ v: 1, active: ["b"] });
    s.ws.update(1 / 60);
    assert.equal(s.refills(), 1);
    run(s.ws, 1);
    assert.equal(s.refills(), 1);
    s.pos.x = 207;                                    // 7 米：出了范围
    s.ws.update(1 / 60);
    s.pos.x = 205.5;
    s.ws.update(1 / 60);
    assert.equal(s.refills(), 2);
    // PlayerLife
    const player = fakePlayer();
    const life = new PlayerLife({ player, wallet: new Wallet(), spawn: { x: 0, z: 0 }, noEvents: true, stats: () => playerStats(1) });
    player.hp = 50;
    life.drinkPotion(); player.hp = 50; life.drinkPotion();
    assert.equal(life.potions, 1);
    assert.equal(life.refillPotions(), 2);
    assert.equal(life.potions, 3);
    assert.equal(life.refillPotions(), 0);
});

test("复活点：离死亡位置最近的已激活风铃石东边 2 米；没有激活的时候出生点；药瓶补满", () => {
    const pos = { x: 0, z: 0 };
    const ws = new Waystones(STONES, { pos, inCombat: () => false, noEvents: true });
    const player = fakePlayer();
    const SPAWN = { x: 35, z: 53 };
    const life = new PlayerLife({
        player, wallet: new Wallet(), spawn: SPAWN, noEvents: true, stats: () => playerStats(1),
        respawnAt: (x, z) => ws.respawnAt(x, z),
    });
    const dieAt = (x: number, z: number) => {
        player.pos.x = x; player.pos.z = z;
        player.hp = 0; player.dead = true;
        life.onHurt();
        for (let t = 0; t < 10; t += 0.1) life.update(0.1);
        return [player.pos.x, player.pos.z];
    };
    assert.deepEqual(dieAt(150, 0), [35, 53]);          // 没有激活的
    ws.deserialize({ v: 1, active: ["a", "c"] });
    assert.deepEqual(dieAt(150, 0), [2, 0]);            // a 150 米、c 450 米
    assert.deepEqual(dieAt(-200, 10), [-298, 0]);       // c 100 米
    ws.deserialize({ v: 1, active: ["a", "b", "c"] });
    assert.deepEqual(dieAt(150, 0), [202, 0]);          // b 50 米
    assert.equal(life.potions, 3);
    assert.equal(ws.nearestActive(1000, 0)!.id, "b");
    // 不给 respawnAt：出生点（阶段 1 的行为不变）
    const p2 = fakePlayer();
    const l2 = new PlayerLife({ player: p2, wallet: new Wallet(), spawn: SPAWN, noEvents: true, stats: () => playerStats(1) });
    p2.pos.x = 500; p2.hp = 0; p2.dead = true; l2.onHurt();
    for (let t = 0; t < 10; t += 0.1) l2.update(0.1);
    assert.deepEqual([p2.pos.x, p2.pos.z], [35, 53]);
});

test("大地图点风铃石：只有大地图、只有已激活的、12 像素内才算点中；小地图返回 -1", () => {
    const g = globalThis as any, old = g.Laya;
    class Sprite { graphics = { clear() { }, drawRect() { }, drawTexture() { }, drawCircle() { }, drawPoly() { }, drawLine() { }, fillText() { }, fillBorderText() { } };
        x = 0; y = 0; visible = true; mouseEnabled = true; zOrder = 0; scrollRect: unknown = null; mask: unknown = null;
        addChild() { } removeSelf() { } pos(x: number, y: number) { this.x = x; this.y = y; } destroy() { } }
    g.Laya = {
        Sprite, Rectangle: class { constructor(..._a: number[]) { } },
        stage: { width: 1000, height: 800, addChild() { }, on() { }, offAllCaller() { } },
        Event: { RESIZE: "resize" },
    };
    try {
        const nav = { getChunk: () => { throw new Error("不应该生成贴图"); } } as any;
        const map = new Minimap(nav, []);
        const pos = { x: 0, z: 0 };
        const ws = new Waystones(STONES, { pos, inCombat: () => false, noEvents: true });
        ws.deserialize({ v: 1, active: ["b"] });
        map.waystones = ws;
        (map as any).center = { x: 0, z: 0 };
        // 小地图：-1
        assert.equal(map.isBig, false);
        assert.equal(map.waystoneAt(890, 110), -1);
        map.toggle();
        assert.equal(map.isBig, true);
        // 大地图：边长 min(1000, 800) − 80 = 720 像素，范围 1600 米 → 0.45 像素/米；左上角 (140, 40)
        // 乙石 (200, 0) → (140 + 360 + 90, 40 + 360) = (590, 400)
        assert.equal(map.waystoneAt(590, 400), 1);
        assert.equal(map.waystoneAt(600, 405), 1);       // 11.2 像素
        assert.equal(map.waystoneAt(603, 400), -1);      // 13 像素
        // 甲石 (0,0) 没激活：点不中
        assert.equal(map.waystoneAt(500, 400), -1);
        // 点在大地图上寻路到对应位置；大地图开着时小地图照样能点
        assert.deepEqual(map.pick(590, 400), { x: 200, z: 0 });
        assert.equal(map.bigContains(590, 400), true);
        assert.deepEqual(map.pick(890, 110), { x: 0, z: 0 }, "小地图中心 (890, 110) = 主角");
        // 大地图界面（WorldMapUI）：接上 onToggle 后 toggle 交给界面，界面告诉地图位置和边长
        map.toggle();
        assert.equal(map.isBig, false);
        assert.equal(map.bigContains(590, 400), false);
        let toggled = 0;
        map.onToggle = () => { toggled++; };
        map.toggle();
        assert.equal(toggled, 1);
        assert.equal(map.isBig, false, "开不开由界面决定");
        map.openBig(100, 50, 400);   // 400 像素显示 1600 米 → 0.25 像素/米
        assert.equal(map.waystoneAt(100 + 200 + 50, 50 + 200), 1);
        map.closeBig();
        assert.equal(map.waystoneAt(350, 250), -1);
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
});

function fakePlayer(): LifePlayer & { dead: boolean; pos: { x: number; z: number } } {
    const p = {
        maxHp: 300, hp: 300, dead: false, pos: { x: 0, z: 0 },
        revive(x: number, z: number) { p.dead = false; p.hp = p.maxHp; p.pos.x = x; p.pos.z = z; },
    };
    return p;
}

test("读档：场景里没有的风铃石 id 原样保留、保存时写回（规划者补，3.9 复核建议 2）；坏 id 丢掉", () => {
    const { ws } = setup();
    ws.deserialize({ v: 1, active: ["b", "gone_stone", "", 7 as unknown as string] });
    assert.equal(ws.isActive("b"), true);
    assert.equal(ws.activeCount, 1);
    assert.deepEqual(ws.serialize(), { v: 1, active: ["b", "gone_stone"] });
    ws.deserialize({ v: 1, active: ["a"] });
    assert.deepEqual(ws.serialize(), { v: 1, active: ["a"] }, "重新读档清掉上一次的未知 id");
});
