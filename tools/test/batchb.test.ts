/**
 * 阶段 3 批次 B 接线的测试（规划者，计划修订 #98 ③、#99、#100 ①）：
 * - Loot.dropResult：按已掷好的结果生成掉落物（首领掉落），不改防脸黑计数器和击杀序号
 * - 首领经验（XpRewards 监听 bossKilled）：首杀 = 升级所需(首领等级) × 1.5，再次 × 0.2（设计 02 §6.2）
 * - Mover.abilities：主角带游泳时 WASD 能进水，不带时和原来一样
 * - 首领战：主角离开巢穴边缘 10 米算失败（3.6 复核建议 1）
 * 设计数值用字面量断言（计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { clearDebug } from "../../src/core/Debug.ts";
import { GOLD_ID, newDropResult } from "../../src/data/Drops.ts";
import { BOSSES } from "../../src/data/Bosses.ts";
import { bossXp, totalXp, xpToNext } from "../../src/data/Balance.ts";
import { Loot, LootKind, LootView } from "../../src/game/items/Loot.ts";
import { ItemInstance } from "../../src/game/items/Item.ts";
import { Progression } from "../../src/game/combat/Progression.ts";
import { XpRewards } from "../../src/game/combat/XpRewards.ts";
import { BossController } from "../../src/game/actors/BossController.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import { Mover } from "../../src/world/Mover.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { ChunkData } from "../../src/world/WorldGen.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { LockSpots } from "../../src/game/world/LockSpots.ts";
import { Player } from "../../src/game/actors/Player.ts";
import { PlayerMovement } from "../../src/game/actors/PlayerMovement.ts";
import { npcLabelVisibility } from "../../src/game/actors/Npc.ts";
import { hintLayout } from "../../src/ui/TutorialLayout.ts";
import { talkPromptRect } from "../../src/ui/panels/TalkPrompt.ts";
import { REVISIT_SPOT_NAMES } from "../../src/data/Tutorial.ts";
import { LOCK_LAYOUT } from "../scene/layout311.ts";
import { PlayerInput } from "../../src/game/actors/PlayerInput.ts";
import { CombatRules, gearBonus } from "../../src/game/combat/CombatRules.ts";
import { monsterStats } from "../../src/game/combat/Stats.ts";

const SWIM = 4;

// ───────── Loot.dropResult ─────────

function mkLoot(noItems = false) {
    const bag = {
        gold: 0, mats: {} as Record<string, number>, items: [] as ItemInstance[],
        addGold(n: number) { bag.gold += n; return bag.gold; },
        addMaterial(id: string, n: number) { bag.mats[id] = (bag.mats[id] || 0) + n; return 0; },
        addItem(it: ItemInstance) { bag.items.push(it); return true; },
    };
    const kinds: string[] = [];
    const view: LootView = {
        create() {
            return {
                setKind(kind: LootKind) { kinds.push(kind); },
                place() { }, setVisible() { }, dispose() { },
            };
        },
    };
    let uid = 1;
    const loot = new Loot({
        player: { pos: { x: 0, z: 0 } }, gold: bag, mats: bag, items: noItems ? null : bag, allocUid: () => uid++,
        view, ground: () => 0, noEvents: true,
    });
    return { loot, bag, kinds };
}

test("Loot.dropResult：金币和 2 件装备各生成一个掉落物，走过去全部拾取；防脸黑计数器不变", () => {
    const { loot, bag, kinds } = mkLoot();
    const r = newDropResult();
    r.gold = 120;
    r.itemCount = 2;
    r.items[0] = { level: 6, quality: "purple", seed: 11 };
    r.items[1] = { level: 6, quality: "blue", seed: 12 };
    r.pity = 7;
    const pityBefore = loot.pity;
    assert.equal(loot.dropResult(r, 0, 0), 3);
    assert.deepEqual(kinds.slice().sort(), ["gold", "item", "item"]);
    assert.equal(loot.pity, pityBefore);
    for (let i = 0; i < 300; i++) loot.update(1 / 60);
    assert.equal(bag.gold, 120);
    assert.equal(bag.items.length, 2);
    assert.deepEqual(bag.items.map(i => i.quality).sort(), ["blue", "purple"]);
    loot.destroy();
});

test("Loot.dropResult：没有装备接收方时装备丢弃，等级差换来的金币也扣掉（150 − 40 = 110）", () => {
    const { loot, bag, kinds } = mkLoot(true);
    const r = newDropResult();
    r.gold = 150;
    r.convertedCount = 2;
    r.convertedGold = 40;
    r.itemCount = 1;
    r.items[0] = { level: 6, quality: "blue", seed: 3 };
    assert.equal(loot.dropResult(r, 0, 0), 1);
    assert.deepEqual(kinds, ["gold"]);
    for (let i = 0; i < 300; i++) loot.update(1 / 60);
    assert.equal(bag.gold, 110);
    loot.destroy();
});

test("Loot.drop 改走 dropResult 后行为不变：同样的 kind / 等级 / 键两次结果相同", () => {
    const a = mkLoot(), b = mkLoot();
    assert.equal(a.loot.drop("wolf", 10, true, 42, 0, 0), b.loot.drop("wolf", 10, true, 42, 0, 0));
    assert.deepEqual(a.kinds, b.kinds);
    assert.equal(a.loot.pity, b.loot.pity);
    a.loot.destroy(); b.loot.destroy();
});

// ───────── 首领经验 ─────────

test("首领经验公式：首杀 = 升级所需 × 1.5，再次 = 首杀 × 0.2（四舍五入成整数）", () => {
    assert.equal(bossXp(6, true), Math.round(xpToNext(6) * 1.5));
    assert.equal(bossXp(6, false), Math.round(xpToNext(6) * 1.5 * 0.2));
    assert.equal(bossXp(12, true), Math.round(xpToNext(12) * 1.5));
});

test("XpRewards：bossKilled 首杀狼王给 升级所需(6) × 1.5，再次 × 0.3；不认识的首领不给", () => {
    const p = new Progression();
    const xr = new XpRewards(p);
    try {
        const total = () => totalXp(1, p.level) + p.xp;
        const t0 = total();
        events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
        assert.equal(total() - t0, Math.round(xpToNext(6) * 1.5));
        const t1 = total();
        events.emit("bossKilled", { bossId: "galeWolfKing", first: false, pos: { x: 0, z: 0 } });
        assert.equal(total() - t1, Math.round(xpToNext(6) * 0.3));
        const t2 = total();
        events.emit("bossKilled", { bossId: "nope", first: true, pos: { x: 0, z: 0 } });
        assert.equal(total(), t2);
        assert.equal(BOSSES.galeWolfKing.level, 6);
    } finally { xr.destroy(); clearDebug(); }
});

test("XpRewards：首领经验让 1 级主角连升时只发一次 levelUp", () => {
    const p = new Progression();
    const xr = new XpRewards(p);
    const ups: number[] = [];
    const owner = {};
    events.on("levelUp", owner, e => ups.push(e.level));
    try {
        events.emit("bossKilled", { bossId: "mapleBurner", first: true, pos: { x: 0, z: 0 } });
        assert.equal(ups.length, 1);
        assert.ok(ups[0] > 2, `1 级拿 12 级首杀经验应连升多级，实际 ${ups[0]}`);
    } finally { xr.destroy(); events.offAll(owner); clearDebug(); }
});

// ───────── Mover 带能力 ─────────

/** gx 5~7 是水（世界 x 10~16 米），其余草地 */
class River extends NavGrid {
    isCached() { return true; }
    private fake = new Map<number, ChunkData>();
    getChunk(cx: number, cz: number): ChunkData {
        const key = (cx + 1000) * 100000 + cz + 1000;
        let c = this.fake.get(key);
        if (!c) {
            c = new ChunkData(cx, cz);
            for (let lz = 0; lz < 32; lz++) for (let lx = 0; lx < 32; lx++) {
                const gx = cx * 32 + lx;
                c.kinds[lz * 32 + lx] = gx >= 5 && gx <= 7 ? Cell.Water : Cell.Grass;
            }
            this.fake.set(key, c);
        }
        return c;
    }
}

const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});

function withFakeLaya(fn: () => void) {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    try { fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
}

test("Mover：不带能力走不进水；abilities 返回游泳时能走进水里；返回 0 时和不设一样", () => withFakeLaya(() => {
    const nav = new River();
    const walk = (ab: (() => number) | null) => {
        const m = new Mover(LAYA_STUB, { x: 8, z: 20 }, 14, nav);
        m.abilities = ab;
        for (let i = 0; i < 60; i++) m.moveFree(0.1, 0);
        return m.pos.x;
    };
    const plain = walk(null);
    assert.ok(plain < 10, `不带能力应停在岸边，实际 x=${plain}`);
    assert.equal(walk(() => 0), plain);
    assert.ok(walk(() => SWIM) > 12, "游泳能进水");
}));

// ───────── 首领战：离开巢穴 10 米算失败 ─────────

class Field extends NavGrid {
    walkable(_gx: number, _gz: number) { return true; }
    kind(_gx: number, _gz: number) { return 0; }
}

test("首领战：巢穴半径 30，走到 39 米还在打，走到 41 米算失败（回满血、开出口）", () => withFakeLaya(() => {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, new SpawnRegistry());
    const player = { pos: { x: 0, z: 20 }, dead: false };
    const bc = new BossController({
        scene: LAYA_STUB, nav, paths, host: mm, player, lairs: [{ bossId: "galeWolfKing", x: 0, z: 0, radius: 30 }],
        defender: () => playerStats(6),
    });
    const lair: boolean[] = [];
    bc.onLair = (_id, closed) => lair.push(closed);
    bc.hurtPlayer = () => { };
    const step = (n: number) => { for (let i = 0; i < n; i++) { paths.update(); mm.update(1 / 60, player.pos); bc.update(1 / 60); } };
    try {
        step(2);
        const brain = bc.brainOf("galeWolfKing")!;
        assert.equal(brain.state, "fight");
        const b = mm.targets.find(t => t.kind.startsWith("boss_") && !t.dead)!;
        mm.damage(b, 1000);
        assert.equal(brain.hp, 5535);
        player.pos.z = 39;
        step(1);
        assert.equal(brain.state, "fight", "边缘外 9 米还在打");
        player.pos.z = 41;
        step(1);
        assert.equal(brain.state, "idle", "边缘外 11 米算失败");
        assert.equal(brain.hp, 6535);
        assert.deepEqual(lair, [true, false]);
    } finally { bc.destroy(); mm.destroy(); clearDebug(); }
}));

// ───────── 锁点：能力不够时走到不算到达（计划修订 #102） ─────────

test("LockSpots.update 带 mask：缺灵视时站在灵视锁点上不发 reachSpot，获得后再来才发；不传 mask 时照旧", () => {
    const SIGHT = 32;
    const owner = {};
    const got: string[] = [];
    events.on("reachSpot", owner, e => got.push(e.spotId));
    try {
        const well = { id: "well", x: 0, z: 0, needsMask: SIGHT, stamina: 0 };
        const open = { id: "open", x: 20, z: 0, needsMask: 0, stamina: 0 };
        const ls = new LockSpots([well, open]);
        ls.update({ x: 0, z: 0 }, 0);
        assert.deepEqual(got, []);
        assert.equal(ls.hasReached("well"), false);
        ls.update({ x: 20, z: 0 }, 0);
        assert.deepEqual(got, ["open"], "不要能力的锁点照常到达");
        ls.update({ x: 0, z: 0 }, SIGHT | 4);
        assert.deepEqual(got, ["open", "well"]);
        const legacy = new LockSpots([well]);
        legacy.update({ x: 0, z: 0 });
        assert.deepEqual(got, ["open", "well", "well"], "不传 mask 不检查能力");
    } finally { events.offAll(owner); }
});

// ───────── 装备增伤（计划修订 #107） ─────────

test("gearBonus：对精英/首领增伤只对 elite、首领档次生效；元素增伤按这一击的元素；两者相加", () => {
    const a = { ...playerStats(10), eliteDmg: 0.1, fireDmg: 0.08, windDmg: 0.05 };
    const unit = { hpMul: 1, atkMul: 1 };
    const normal = monsterStats(unit, 10, "normal"), elite = monsterStats(unit, 10, "elite"), boss = monsterStats(unit, 10, "areaBoss");
    near(gearBonus(a, normal, undefined), 0, 1e-9);
    near(gearBonus(a, elite, undefined), 0.1, 1e-9);
    near(gearBonus(a, boss, undefined), 0.1, 1e-9);
    near(gearBonus(a, normal, "fire"), 0.08, 1e-9);
    near(gearBonus(a, elite, "wind"), 0.15, 1e-9);
    near(gearBonus(a, { level: 1, def: 0 }, "fire"), 0.08, 1e-9);   // 没有 tier（旧目标）：只有元素增伤
    near(gearBonus(playerStats(10), elite, "fire"), 0, 1e-9);        // 没有词条：0
});

test("CombatRules：箭伤和元素附带伤害都吃对精英增伤（+50% 时对精英 ×1.5，对普通怪不变）", () => {
    const withAffix = { ...playerStats(10), eliteDmg: 0.5 };
    const mk = (st: any) => new CombatRules(
        { invulnerable: false, hurt: () => { }, incomingHit() { } },
        { hurtPlayer: null, defender: null as any },
        { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } },
        () => st);
    const plain = mk(playerStats(10)), boosted = mk(withAffix);
    const unit = { hpMul: 100, atkMul: 1 };
    const elite = { pos: { x: 0, z: 0 }, centerY: 1, dead: false, def: { size: 1 }, stats: monsterStats(unit, 10, "elite") };
    const normal = { ...elite, stats: monsterStats(unit, 10, "normal") };
    const shot = { skillMul: 10, perfect: false, charge: 0, crit: false } as any;
    const rnd = Math.random;
    Math.random = () => 0.5;   // 不暴击、浮动固定
    try {
        const ratio = (t: any) => boosted.resolveArrow(t, shot).amount / plain.resolveArrow(t, shot).amount;
        near(ratio(elite), 1.5, 0.02);
        near(ratio(normal), 1, 0.02);
        near(boosted.resolveElemental(elite as any, 10, "fire", 0) / plain.resolveElemental(elite as any, 10, "fire", 0), 1.5, 0.02);
    } finally { Math.random = rnd; plain.destroy(); boosted.destroy(); }
});

test("monsterHit 带 elite：精英营地的怪被打中时 elite: true，普通刷怪点 false（计划修订 #107）", () => withFakeLaya(() => {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const reg = new SpawnRegistry();
    reg.add({ id: "e", kind: "wolf", x: 10, z: 10, count: 1, radius: 0.5, clearRandom: true, elite: true } as any);
    // id "plain" 第 0 次刷出不会被 5% 抽中（spawnIsElite 确定性）；"n" 恰好会
    reg.add({ id: "plain", kind: "wolf", x: 30, z: 10, count: 1, radius: 0.5, clearRandom: true } as any);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, reg);
    const owner = {};
    const got: (boolean | undefined)[] = [];
    events.on("monsterHit", owner, e => got.push(e.elite));
    try {
        mm.spawnForChunk(0, 0);
        const e = mm.monsters.find(m => m.spawnId === "e")!, n = mm.monsters.find(m => m.spawnId === "plain")!;
        mm.damage(e, 1);
        mm.damage(n, 1);
        assert.deepEqual(got, [true, false]);
    } finally { events.offAll(owner); mm.destroy(); clearDebug(); }
}));

// ───────── 3.9b 接线：Player.teleport、地图点击风铃石（计划修订 #109） ─────────

test("Player.teleport：只移动位置、清路径和即将命中、取消蓄力；不回血、不回灵息、不改死亡状态", () => withFakeLaya(() => {
    let charge = 0, cleared = 0, synced = 0;
    const fake: any = {
        pos: { x: 1, z: 2 }, lastX: 1, lastZ: 2, hp: 3, finalTarget: { x: 9, z: 9 }, path: [{ x: 5, z: 5 }],
        stamina: { value: 4, max: 100 }, _dead: false,
        dodge: { incoming: { clear() { cleared++; } } },
        cancelCharge() { charge++; }, cancelPath() { this.path = []; }, syncNode() { synced++; },
        // 5.1（5.A 第二次复核）：传送会把移动状态机重置到传送点
        loco: { reset(x: number, z: number) { fake.locoReset = [x, z]; } },
    };
    Player.prototype.teleport.call(fake, 100, -50);
    assert.deepEqual(fake.locoReset, [100, -50], "移动状态机重置到传送点");
    assert.deepEqual(fake.pos, { x: 100, z: -50 });
    assert.equal(fake.lastX, 100); assert.equal(fake.lastZ, -50);
    assert.equal(fake.hp, 3, "不回血");
    assert.equal(fake.stamina.value, 4, "不回灵息");
    assert.equal(fake._dead, false);
    assert.equal(fake.finalTarget, null);
    assert.deepEqual(fake.path, []);
    assert.equal(charge, 1); assert.equal(cleared, 1); assert.equal(synced, 1);
}));

test("PlayerInput.pickWaystone：点中已激活风铃石时交给 onWaystoneClick 并拦下点击；没点中、没提供 waystoneAt 或没设回调时不拦", () => {
    const pick = (PlayerInput.prototype as any).pickWaystone;
    const got: number[] = [];
    const self: any = { map: { waystoneAt: (x: number) => (x === 5 ? 2 : -1) }, onWaystoneClick: (i: number) => got.push(i) };
    assert.equal(pick.call(self, 5, 0), true);
    assert.deepEqual(got, [2]);
    assert.equal(pick.call(self, 6, 0), false);
    assert.equal(pick.call({ map: {}, onWaystoneClick: () => got.push(9) }, 5, 0), false, "地图不支持风铃石：照旧寻路");
    assert.equal(pick.call({ map: self.map, onWaystoneClick: null }, 5, 0), false, "没接回调：照旧寻路");
    assert.deepEqual(got, [2]);
});

test("npcLabelVisibility 传复用对象时写进同一个对象并返回它（计划修订 #106 ②）", () => {
    const out = { name: false, mark: false };
    assert.equal(npcLabelVisibility(5, "main", out), out);
    assert.deepEqual(out, { name: true, mark: true });
    assert.equal(npcLabelVisibility(200, null, out), out);
    assert.deepEqual(out, { name: false, mark: false });
});

// ───────── 3.10 复核建议（规划者补） ─────────

test("操作提示不压\"按 E 交谈\"提示框：三种屏幕 × 电脑/手机 × DEBUG 底部 0/54", () => {
    const screens = [[375, 667], [1080, 2340], [1334, 750]];
    for (const [W, H] of screens) for (const touch of [false, true]) for (const inset of [0, 54]) {
        const h = hintLayout(W, H, touch, inset), t = talkPromptRect(W, H);
        const overlap = h.x < t.x + t.w && t.x < h.x + h.w && h.y < t.y + t.h && t.y < h.y + h.h;
        assert.equal(overlap, false, `${W}×${H} touch=${touch} inset=${inset}：提示 y ${h.y}~${h.y + h.h}，交谈 y ${t.y}~${t.y + t.h}`);
    }
});

test("回访提示的锁点名表里的 id 在场景摆放表里都存在", () => {
    const ids = new Set(LOCK_LAYOUT.map(s => String(s.props.spotId)));
    for (const id of Object.keys(REVISIT_SPOT_NAMES)) assert.ok(ids.has(id), `REVISIT_SPOT_NAMES 的 ${id} 不在 layout311`);
});

// ───────── 4.2 接线：暴风雪移速（规划者） ─────────

test("PlayerMovement.speedMul：注入 0.85 时步长 ×0.85；不设时和原来一样", () => {
    const mk = () => {
        const moves: number[] = [];
        const player = {
            dead: false, dodging: false, drawing: false, charging: false, pending: false, path: [] as unknown[], speed: 10,
            moveDirX: 0, moveDirZ: 0, stamina: { drain: () => 0 }, dodgeStep() { },
            moveFree(dx: number) { moves.push(dx); }, advance() { return false; },
        };
        const input = { readMove(o: { x: number; z: number; k: number }) { o.x = 1; o.z = 0; o.k = 1; }, held: () => false };
        const mv = new PlayerMovement(player as never, input as never, { yaw: 0 } as never, { cancel() { }, continuePartial() { } } as never);
        return { mv, moves };
    };
    const a = mk(); a.mv.update(0.1);
    near(a.moves[0], 10 * 0.1, 1e-12);
    const b = mk(); b.mv.speedMul = () => 0.85; b.mv.update(0.1);
    near(b.moves[0], 10 * 0.85 * 0.1, 1e-12);
});

// ───────── 4.5 接线：家园圈里不刷野外随机怪（规划者） ─────────

test("MonsterManager.randomExclude：排除区域里不刷野外随机怪；不设时和原来一样", () => withFakeLaya(() => {
    const count = (ex: ((x: number, z: number) => boolean) | null) => {
        const nav = new Field();
        const mm = new MonsterManager(LAYA_STUB, nav, new PathService(nav, 1000), new SpawnRegistry());
        mm.randomExclude = ex;
        let n = 0;
        for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) mm.spawnForChunk(cx, cz);
        n = mm.monsters.length;
        mm.destroy();
        return n;
    };
    const all = count(null);
    assert.ok(all > 0, "附近应该有野外随机怪");
    assert.equal(count(() => true), 0, "全部排除时一只都不刷");
    assert.equal(count(() => false), all, "什么都不排除时和不设一样");
}));
