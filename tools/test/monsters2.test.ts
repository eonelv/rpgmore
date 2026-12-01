/**
 * 任务 3.15 的单元测试：新怪物种类（野猪、林猴、枫叶精）、冲锋和自爆（game/actors/MonsterBrain、Monster、MonsterManager）、
 * 精英（world/Spawns 的 spawnIsElite、MonsterManager、SpawnTimers）。
 * 设计数值用字面量断言（计划修订 #51）：冲锋前摇 0.6 秒（设计 09 §2）、撞树眩晕 2 秒（设计 09 §3）、
 * 精英生命 ×4 攻击 ×1.5（设计 02 §3.1）、普通刷怪点 5% 替换成精英（设计 09 §4）、精英营地 30 分钟复活（设计 09 §6）。
 * MonsterManager 用假 Laya 全局 + 假导航网格跑真实代码（同 monster.test.ts、spawns.test.ts）。
 */
import { test, assert, near } from "./run.ts";
import { MonsterBrain } from "../../src/game/actors/MonsterBrain.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import type { Monster } from "../../src/game/actors/Monster.ts";
import { SpawnTimers, respawnSeconds } from "../../src/game/actors/SpawnTimers.ts";
import { monsterStats } from "../../src/game/combat/Stats.ts";
import {
    CHARGE_WALL_STUN, CHARGE_WINDUP, ELITE_CAMP_RESPAWN_SECONDS, ELITE_REPLACE_CHANCE, ELITE_SIZE_MUL, EXPLODE_RADIUS, EXPLODE_TRIGGER,
    EXPLODE_WINDUP, SPAWN_RESPAWN_SECONDS,
} from "../../src/data/Monsters.ts";
import { MONSTER_TIERS } from "../../src/data/Balance.ts";
import { BOSSES, BOSS_EXPLODE_WINDUP } from "../../src/data/Bosses.ts";
import { DROP_TABLES } from "../../src/data/Drops.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnInfo, SpawnRegistry, spawnIsElite } from "../../src/world/Spawns.ts";

/** 随机数固定为 0.5：冷却不浮动 */
const HALF = () => 0.5;
const BOAR = UNIT_DEFS.boar, SPRITE = UNIT_DEFS.mapleSprite;

// ---------------- 设计数值和怪物表 ----------------

test("设计数值：冲锋前摇 0.6 秒、撞树眩晕 2 秒、精英 生命 ×4 攻击 ×1.5、5% 替换成精英、精英营地 30 分钟、普通 5 分钟", () => {
    assert.equal(CHARGE_WINDUP, 0.6);
    assert.equal(CHARGE_WALL_STUN, 2);
    assert.deepEqual({ ...MONSTER_TIERS.elite }, { hp: 4, atk: 1.5 });
    assert.equal(ELITE_REPLACE_CHANCE, 0.05);
    assert.equal(ELITE_CAMP_RESPAWN_SECONDS, 30 * 60);
    assert.equal(SPAWN_RESPAWN_SECONDS, 5 * 60);
    assert.equal(ELITE_SIZE_MUL, 1.3);
    assert.equal(EXPLODE_WINDUP, 1.0);
});

test("怪物表（设计 09 §3）：野猪 冲锋 1.3/1.2 弱风；林猴 投石 0.6/0.8 亲风弱火；枫叶精 自爆 0.5/2.0 亲火弱冰；都有掉落表", () => {
    const row = (k: string) => {
        const d = UNIT_DEFS[k];
        return [d.attacks.join(","), d.hpMul, d.atkMul, d.affinity ?? "—", d.weakness ?? "—"];
    };
    assert.deepEqual(row("boar"), ["charge", 1.3, 1.2, "—", "wind"]);
    assert.deepEqual(row("monkey"), ["throw", 0.6, 0.8, "wind", "fire"]);
    assert.deepEqual(row("mapleSprite"), ["explode", 0.5, 2.0, "fire", "ice"]);
    for (const k of ["boar", "monkey", "mapleSprite"]) assert.ok(DROP_TABLES[k], `${k} 没有掉落表`);
});

test("焚枫者召唤的就是枫叶精 mapleSprite；召唤物的倍数、引爆距离、半径、预警和普通枫叶精一致", () => {
    const s = BOSSES.mapleBurner.skills.mb_sprites;
    assert.equal(s.minion, "mapleSprite");
    assert.equal(s.mode, "explode");
    assert.equal(s.minionHpMul, SPRITE.hpMul);
    assert.equal(s.minionAtkMul, SPRITE.atkMul);
    assert.equal(s.explodeTrigger, EXPLODE_TRIGGER);
    assert.equal(s.explodeRadius, EXPLODE_RADIUS);
    assert.equal(BOSS_EXPLODE_WINDUP, EXPLODE_WINDUP);
});

// ---------------- MonsterBrain：冲锋、自爆 ----------------

test("冲锋：10 米内起手，前摇 0.6 秒后进入冲刺；冲刺中不能自己移动，也不会因失去名额取消", () => {
    const b = new MonsterBrain(BOAR, HALF);
    assert.equal(b.tick(0.016, 12, true), "none");             // 12 米：太远
    assert.equal(b.tick(0.016, 8, true), "chargeStart");
    assert.equal(b.attack, "charge");
    assert.equal(b.tick(0.3, 8, true), "none");
    assert.equal(b.tick(0.29, 8, true), "none");               // 0.59 秒
    assert.equal(b.tick(0.02, 8, true), "chargeRelease");      // 0.61 秒
    assert.equal(b.dashing, true);
    assert.equal(b.canMove, false);
    assert.equal(b.tick(0.016, 8, false), "none");             // 失去名额也冲完
    assert.equal(b.dashing, true);
});

test("冲锋：冲刺撞墙眩晕 2 秒（1.99 秒时还不能起手，2 秒后可以）；没撞墙不眩晕", () => {
    const b = new MonsterBrain(BOAR, HALF);
    b.tick(0.016, 8, true); b.tick(0.6, 8, true);
    b.endCharge(true);
    assert.equal(b.dashing, false);
    assert.equal(b.attack, null);
    near(b.stun, 2, 1e-9);
    assert.equal(b.canMove, false);
    // 眩晕 2 秒期间不起手（冷却 3.5 秒比眩晕长，这里单独看眩晕：canMove）
    b.tick(1.99, 8, true);
    assert.equal(b.canMove, false);
    b.tick(0.02, 8, true);
    assert.equal(b.canMove, true);

    const c = new MonsterBrain(BOAR, HALF);
    c.tick(0.016, 8, true); c.tick(0.6, 8, true);
    c.endCharge(false);
    assert.equal(c.stun, 0);
    assert.equal(c.canMove, true);
});

test("冲锋的即将命中时间 = 前摇 0.6 + 距离 / 冲刺速度", () => {
    const b = new MonsterBrain(BOAR, HALF);
    b.tick(0.016, 8, true);
    near(b.hitDelay(8, () => 99), 0.6 + 8 / 16, 1e-9);
});

test("自爆：2.8 米内起手，前摇 1 秒后 explodeEnd；前摇中被打死（kill）就不会 explodeEnd", () => {
    const b = new MonsterBrain(SPRITE, HALF);
    assert.equal(b.tick(0.016, 3, true), "none");              // 3 米：还没追上
    assert.equal(b.tick(0.016, 2.5, true), "explodeStart");
    assert.equal(b.tick(0.99, 2.5, true), "none");
    assert.equal(b.tick(0.02, 2.5, true), "explodeEnd");

    const k = new MonsterBrain(SPRITE, HALF);
    k.tick(0.016, 2.5, true);
    k.tick(0.5, 2.5, true);
    k.kill();
    for (let i = 0; i < 120; i++) assert.equal(k.tick(1 / 60, 2.5, true), "none");
});

// ---------------- 接线：真实的 MonsterManager + Monster（假 Laya 全局、假导航网格） ----------------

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

/** 格子 gx >= 10（世界 x >= 20 米）是树（不可走），-40 < gx、|gz| < 20 以外不可走；其余草地 */
class Grove extends NavGrid {
    walkable(gx: number, gz: number) { return gx < 10 && gx > -40 && Math.abs(gz) < 20; }
    kind(_gx: number, _gz: number) { return 0; }
}

interface Rig { mm: MonsterManager; paths: PathService; hits: number[]; }
function rig(spawns: SpawnInfo[]): Rig {
    const nav = new Grove();
    const paths = new PathService(nav, 1000);
    const reg = new SpawnRegistry();
    for (const s of spawns) reg.add(s);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, reg);
    const hits: number[] = [];
    mm.hurtPlayer = dmg => hits.push(dmg);
    // 只加载有刷怪点的块（clearRandom，不会混进野外随机怪）
    const chunks = new Set(spawns.map(s => Math.floor(s.x / 64)));
    for (const cx of chunks) mm.spawnForChunk(cx, 0);
    return { mm, paths, hits };
}
const one = (id: string, kind: string, x: number, extra: Partial<SpawnInfo> = {}): SpawnInfo =>
    ({ id, kind, x, z: 1, count: 1, radius: 0.5, clearRandom: true, ...extra });
function tick(r: Rig, player: { x: number; z: number }, frames = 1) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(1 / 60, player); }
}

test("接线：野猪冲锋撞中站着不动的主角一次，冲到树（不可走格子）前停下，眩晕 2 秒", () => withFakeLaya(() => {
    const r = rig([one("b", "boar", 11)]);
    const m: Monster = r.mm.monsters[0];
    const player = { x: 17, z: m.pos.z };                       // 6 米外，冲 9 米会冲到 x = 20 的树林
    const windups: number[] = [];
    r.mm.onWindup = t => windups.push(t);
    tick(r, player);
    assert.equal(m.brain.attack, "charge");
    near(windups[0], 0.6 + 6 / 16, 0.05);
    tick(r, player, 38);                                        // 前摇 0.6 秒（多 2 帧，帧时间累加有误差）
    assert.equal(m.brain.dashing, true);
    tick(r, player, 60);                                        // 冲刺
    assert.equal(r.hits.length, 1, "一次冲刺只撞中一次");
    assert.equal(m.brain.dashing, false);
    assert.ok(m.pos.x < 20 && m.pos.x > 18, `停在树前，x = ${m.pos.x.toFixed(2)}`);
    // 撞树：眩晕 2 秒（冲刺结束那一帧开始算，已经过了一部分）
    assert.ok(m.brain.stun > 1 && m.brain.stun <= 2, `眩晕剩 ${m.brain.stun.toFixed(2)} 秒`);
    r.mm.destroy();
}));

/** 只有一列树（gx = 10，世界 x 20~22 米）的薄墙，墙后又是草地 */
class ThinWall extends NavGrid {
    walkable(gx: number, gz: number) { return gx !== 10 && gx > -40 && gx < 40 && Math.abs(gz) < 20; }
    kind(_gx: number, _gz: number) { return 0; }
}

test("接线（规划者补，3.15 复核建议 1）：一帧 dt = 0.5 冲 8 米也不会穿过 2 米厚的薄墙，停在墙前并眩晕", () => withFakeLaya(() => {
    const nav = new ThinWall();
    const paths = new PathService(nav, 1000);
    const reg = new SpawnRegistry();
    reg.add(one("b", "boar", 17));
    const mm = new MonsterManager(LAYA_STUB, nav, paths, reg);
    mm.hurtPlayer = () => { };
    mm.spawnForChunk(0, 0);
    const m: Monster = mm.monsters[0];
    const player = { x: 25, z: m.pos.z };                       // 主角在墙后：冲刺终点落在墙后
    const t = (dt: number, n: number) => { for (let i = 0; i < n; i++) { paths.update(); mm.update(dt, player); } };
    t(1 / 60, 1);
    assert.equal(m.brain.attack, "charge");
    t(1 / 60, 38);                                              // 前摇 0.6 秒
    assert.equal(m.brain.dashing, true);
    t(0.5, 1);                                                  // 一帧冲 8 米：不分小步检查会直接跳到墙后
    assert.ok(m.pos.x < 20, `没有穿过薄墙，x = ${m.pos.x.toFixed(2)}`);
    assert.ok(m.brain.stun > 0, "撞墙眩晕");
    mm.destroy();
}));

test("接线：前摇结束后主角侧向翻滚离开冲刺线，冲锋落空；空地上冲完不眩晕", () => withFakeLaya(() => {
    const r = rig([one("b", "boar", -30)]);
    const m: Monster = r.mm.monsters[0];
    const player = { x: -24, z: m.pos.z };
    tick(r, player, 1 + 38);                                    // 起手 + 前摇
    assert.equal(m.brain.dashing, true);
    player.z += 6;                                              // 翻滚 6 米（data/Player 的 DODGE_DIST）
    tick(r, player, 60);
    assert.equal(r.hits.length, 0);
    assert.equal(m.brain.dashing, false);
    assert.equal(m.brain.stun, 0, "空地上冲完没撞墙，不眩晕");
    r.mm.destroy();
}));

test("接线：冲刺中挨箭不被击退（冲到底）", () => withFakeLaya(() => {
    const r = rig([one("b", "boar", -30)]);
    const m: Monster = r.mm.monsters[0];
    const player = { x: -24, z: m.pos.z };
    tick(r, player, 1 + 38);
    assert.equal(m.brain.dashing, true);
    const x0 = m.pos.x;
    m.knockback(-1, 0, 3);
    tick(r, player);
    assert.ok(m.pos.x > x0, "还在往主角方向冲");
    r.mm.destroy();
}));

test("接线：枫叶精追上后前摇 1 秒爆炸，主角在 2.5 米内受伤，自己死掉；不发 monsterKilled、不算击杀，进复活计时", () => withFakeLaya(() => {
    const r = rig([one("s", "mapleSprite", -30)]);
    const m: Monster = r.mm.monsters[0];
    const player = { x: m.pos.x + 2, z: m.pos.z };
    const killed: unknown[] = [];
    const owner = {};
    events.on("monsterKilled", owner, e => killed.push(e));
    try {
        tick(r, player);
        assert.equal(m.brain.attack, "explode");
        tick(r, player, 58);                                    // 0.983 秒：还没炸
        assert.equal(r.hits.length, 0);
        assert.equal(r.mm.monsters.length, 1);
        tick(r, player, 3);                                     // 超过 1.0 秒
        assert.equal(r.hits.length, 1);
        assert.equal(r.mm.monsters.length, 0);
        assert.equal(m.dead, true);
        assert.equal(killed.length, 0);
        assert.equal(r.mm.kills, 0);
        assert.equal(r.mm.timers.blocked("s", 0), true);
    } finally { events.offAll(owner); r.mm.destroy(); }
}));

test("接线：爆炸时主角已经跑出 2.5 米，不受伤", () => withFakeLaya(() => {
    const r = rig([one("s", "mapleSprite", -30)]);
    const m: Monster = r.mm.monsters[0];
    const player = { x: m.pos.x + 2, z: m.pos.z };
    tick(r, player, 30);
    player.x = m.pos.x + 6;
    tick(r, player, 40);
    assert.equal(r.hits.length, 0);
    assert.equal(m.dead, true);
    r.mm.destroy();
}));

test("接线：远处把枫叶精打死不爆炸（发 monsterKilled，有经验掉落）；前摇中被打死也不爆", () => withFakeLaya(() => {
    const r = rig([one("s", "mapleSprite", -30), one("t", "mapleSprite", -20)]);
    const far = r.mm.monsters.find(x => x.spawnId === "s")!, near2 = r.mm.monsters.find(x => x.spawnId === "t")!;
    const killed: string[] = [];
    const owner = {};
    events.on("monsterKilled", owner, e => killed.push(e.spawnId!));
    try {
        const player = { x: near2.pos.x + 2, z: near2.pos.z };  // 离 far 约 12 米
        tick(r, player);
        assert.equal(near2.brain.attack, "explode");
        assert.equal(far.brain.attack, null);
        r.mm.damage(far, 1e9);                                  // 远处击杀
        tick(r, player, 30);
        r.mm.damage(near2, 1e9);                                // 前摇中击杀
        tick(r, player, 120);
        assert.equal(r.hits.length, 0);
        assert.deepEqual(killed, ["s", "t"]);
        assert.equal(r.mm.kills, 2);
    } finally { events.offAll(owner); r.mm.destroy(); }
}));

test("接线：林猴会投石（复用 throw）", () => withFakeLaya(() => {
    const r = rig([one("m", "monkey", -30)]);
    const m: Monster = r.mm.monsters[0];
    let threw = 0;
    r.mm.rocks = { throw: (_a, _b, _c, _d, _e, _f, _dmg, tele) => { threw++; if (tele) tele.release(); } };
    tick(r, { x: m.pos.x + 10, z: m.pos.z }, 240);
    assert.ok(threw >= 1);
    r.mm.destroy();
}));

// ---------------- 精英 ----------------

test("spawnIsElite：精英营地总是精英；普通刷怪点约 5%（2 万个样本在 4%~6%）；同样参数结果相同", () => {
    for (let i = 0; i < 50; i++) assert.equal(spawnIsElite({ id: "camp", elite: true }, i, i * 3), true);
    let n = 0, total = 0;
    for (let s = 0; s < 200; s++) for (let i = 0; i < 20; i++) for (let g = 0; g < 5; g++) {
        total++;
        if (spawnIsElite({ id: "sp" + s }, i, g)) n++;
    }
    const ratio = n / total;
    assert.ok(ratio > 0.04 && ratio < 0.06, `精英比例 ${(ratio * 100).toFixed(2)}%`);
    for (let i = 0; i < 100; i++) assert.equal(spawnIsElite({ id: "x" }, i, 2), spawnIsElite({ id: "x", elite: false }, i, 2));
});

test("接线：精英营地的怪全是精英：生命 ×4、攻击 ×1.5、放大 1.3 倍；monsterKilled 带 elite: true，普通怪带 false", () => withFakeLaya(() => {
    // 普通刷怪点 "plain" 的第 0 只第 0 次刷出是普通怪（5% 的随机先查一下，保证测试的前提）
    assert.equal(spawnIsElite({ id: "plain" }, 0, 0), false);
    const r = rig([one("camp", "boar", -30, { elite: true, count: 2 }), one("plain", "boar", -20)]);
    const camp = r.mm.monsters.filter(m => m.spawnId === "camp"), plain = r.mm.monsters.find(m => m.spawnId === "plain")!;
    assert.equal(camp.length, 2);
    const normal = monsterStats(BOAR, 1);
    for (const m of camp) {
        assert.equal(m.elite, true);
        near(m.stats.maxHp, normal.maxHp * 4, 2);                // 各自取整，差不超过 2
        near(m.stats.atk, normal.atk * 1.5, 1);                  // 各自取整，差不超过 1
        near(m.size, BOAR.size * 1.3, 1e-9);
        assert.ok(m.hitRadius > plain.hitRadius);
    }
    assert.equal(plain.elite, false);
    assert.equal(plain.stats.maxHp, normal.maxHp);
    const got: (boolean | undefined)[] = [];
    const owner = {};
    events.on("monsterKilled", owner, e => got.push(e.elite));
    try {
        r.mm.damage(camp[0], 1e9);
        r.mm.damage(plain, 1e9);
        assert.deepEqual(got, [true, false]);
    } finally { events.offAll(owner); r.mm.destroy(); }
}));

test("精英营地被杀后 30 分钟复活（1799 秒还在计时，1800 秒复活）；普通刷怪点 5 分钟", () => {
    assert.equal(respawnSeconds({ elite: true }), 1800);
    assert.equal(respawnSeconds({}), 300);
    const t = new SpawnTimers([{ id: "camp", count: 1, elite: true }, { id: "den", count: 1 }]);
    t.killed("camp", 0);
    t.killed("den", 0);
    for (let s = 0; s < 1799; s++) t.tick(1);
    assert.equal(t.blocked("camp", 0), true);
    assert.equal(t.blocked("den", 0), false);
    t.tick(1);
    assert.equal(t.blocked("camp", 0), false);
});

test("精英营地的存档：读回剩余时间不被截成 5 分钟；超过 30 分钟的截到 30 分钟", () => {
    const t = new SpawnTimers([{ id: "camp", count: 1, elite: true }]);
    t.killed("camp", 0);
    t.tick(100);
    const u = new SpawnTimers([{ id: "camp", count: 1, elite: true }]);
    u.deserialize(t.serialize());
    near(u.remaining("camp"), 1700, 0.1);
    u.deserialize({ camp: { t: 99999 * 10, k: [0] } });
    assert.equal(u.remaining("camp"), 1800);
});

test("接线：普通刷怪点的 5% 精英按刷出次数抽：块重新加载不变，被杀复活后重新抽", () => withFakeLaya(() => {
    // 找一个第 0 次刷出是普通、第 1 次是精英的序号
    let slot = -1;
    for (let i = 0; i < 400 && slot < 0; i++) if (!spawnIsElite({ id: "p" }, i, 0) && spawnIsElite({ id: "p" }, i, 1)) slot = i;
    assert.ok(slot >= 0);
    const r = rig([{ id: "p", kind: "wolf", x: -30, z: 1, count: slot + 1, radius: 2, clearRandom: true }]);
    const get = () => r.mm.monsters.find(m => m.spawnId === "p" && m.spawnSlot === slot)!;
    assert.equal(get().elite, false);
    r.mm.despawnForChunk(-1, 0);
    r.mm.spawnForChunk(-1, 0);
    assert.equal(get().elite, false, "块重新加载不重新抽");
    r.mm.damage(get(), 1e9);
    assert.equal(r.mm.generation("p", slot), 1);
    r.mm.timers.tick(300);
    tick(r, { x: 1000, z: 1000 }, 40);                         // 播完死亡动画
    r.mm.despawnForChunk(-1, 0);
    r.mm.spawnForChunk(-1, 0);
    assert.equal(get().elite, true, "复活后第 1 次刷出是精英");
    r.mm.destroy();
}));
