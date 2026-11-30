/**
 * 任务 2.6 的单元测试：刷怪点复活计时（game/actors/SpawnTimers.ts）和 MonsterManager 的接线（spawnId、块加载、推迟补刷、读档）。
 * 设计数值用字面量断言（计划修订 #51）：清空后 5 分钟（300 秒）复活（设计 09 §6、§8），存档 2 KB 级（设计 17 §2）。
 * MonsterManager 用假 Laya 全局 + 假导航网格跑真实代码（同 monster.test.ts）。
 */
import { test, assert, near } from "./run.ts";
import { SpawnTimers } from "../../src/game/actors/SpawnTimers.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { SPAWN_RESPAWN_SECONDS } from "../../src/data/Monsters.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { SaveManager } from "../../src/core/Save.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnInfo, SpawnRegistry } from "../../src/world/Spawns.ts";
import { SEED } from "../../src/world/WorldConfig.ts";

const DEN = { id: "wolf_den", count: 3 };
const POND = { id: "slime_pond", count: 4 };

/** 按秒推进，每次 dt 秒（默认 1 秒） */
function run(t: SpawnTimers, seconds: number, dt = 1) {
    for (let s = 0; s < seconds; s += dt) t.tick(dt);
}

// ---------------- SpawnTimers ----------------

test("设计数值：刷怪点复活 5 分钟 = 300 秒（设计 09 §6）", () => {
    assert.equal(SPAWN_RESPAWN_SECONDS, 300);
});

test("清空后 5 分钟内不复活，满 5 分钟复活", () => {
    const t = new SpawnTimers([DEN]);
    t.killed("wolf_den", 0); t.killed("wolf_den", 1); t.killed("wolf_den", 2);
    run(t, 299);
    for (let i = 0; i < 3; i++) assert.equal(t.blocked("wolf_den", i), true);
    near(t.remaining("wolf_den"), 1, 1e-6);
    run(t, 1);
    for (let i = 0; i < 3; i++) assert.equal(t.blocked("wolf_den", i), false);
    assert.equal(t.count, 0);
});

test("每杀一只重新计时：从最后一只（清空那一刻）起算 5 分钟", () => {
    const t = new SpawnTimers([DEN]);
    t.killed("wolf_den", 0);
    run(t, 200);
    t.killed("wolf_den", 1);
    run(t, 200);
    assert.equal(t.blocked("wolf_den", 0), true);     // 第 1 只死了 400 秒，但最后一次击杀才 200 秒
    run(t, 100);
    assert.equal(t.blocked("wolf_den", 0), false);
    assert.equal(t.blocked("wolf_den", 1), false);
});

test("部分击杀：被杀的序号要等计时，没被杀的不受影响", () => {
    const t = new SpawnTimers([DEN]);
    t.killed("wolf_den", 1);
    assert.equal(t.blocked("wolf_den", 0), false);
    assert.equal(t.blocked("wolf_den", 1), true);
    assert.equal(t.blocked("wolf_den", 2), false);
});

test("野外怪（spawnId null）不计时；未知刷怪点、越界序号忽略", () => {
    const t = new SpawnTimers([DEN]);
    t.killed(null, 0);
    t.killed("nope", 0);
    t.killed("wolf_den", 3);
    t.killed("wolf_den", -1);
    t.killed("wolf_den", 0.5);
    assert.equal(t.count, 0);
    assert.equal(t.blocked(null, 0), false);
});

test("时间只靠 tick：负数、NaN、Infinity 的 dt 忽略（系统时间回拨不影响，计划修订 #83）", () => {
    const t = new SpawnTimers([DEN]);
    t.killed("wolf_den", 0);
    t.tick(-1000); t.tick(NaN); t.tick(Infinity);
    near(t.remaining("wolf_den"), 300, 1e-9);
});

test("重名、空名的刷怪点不计时（按旧逻辑每次加载都刷）", () => {
    const warn = console.warn;
    const got: unknown[] = [];
    console.warn = (...a: unknown[]) => { got.push(a.join(" ")); };
    try {
        const t = new SpawnTimers([{ id: "a", count: 2 }, { id: "a", count: 1 }, { id: "", count: 1 }, { id: "b", count: 1 }]);
        assert.deepEqual(t.untracked.slice().sort(), ["", "a"]);
        t.killed("a", 0); t.killed("", 0); t.killed("b", 0);
        assert.equal(t.blocked("a", 0), false);
        assert.equal(t.blocked("b", 0), true);
        assert.equal(got.length, 1);
    } finally { console.warn = warn; }
});

test("存档：只存计时中的刷怪点，剩余时间按 0.1 秒向上取整", () => {
    const t = new SpawnTimers([DEN, POND]);
    t.killed("wolf_den", 2); t.killed("wolf_den", 0);
    t.tick(10.04);
    assert.deepEqual(t.serialize(), { wolf_den: { t: 2900, k: [0, 2] } });   // 289.96 → 290.0
    const u = new SpawnTimers([DEN, POND]);
    u.deserialize(JSON.parse(JSON.stringify(t.serialize())));
    near(u.remaining("wolf_den"), 290, 1e-9);
    assert.equal(u.blocked("wolf_den", 0), true);
    assert.equal(u.blocked("wolf_den", 1), false);
    assert.equal(u.blocked("wolf_den", 2), true);
    run(u, 290);
    assert.equal(u.blocked("wolf_den", 0), false);
});

test("读档后的计时：剩余时间接着倒数，不受 playTime、Date.now 影响", () => {
    const saves = new SaveManager(SEED, { now: () => 1 });
    const a = new SpawnTimers([DEN]);
    saves.register(a);
    a.killed("wolf_den", 0);
    run(a, 120);
    const file = saves.collect();
    const saves2 = new SaveManager(SEED, { now: () => 999999999 });
    const b = new SpawnTimers([DEN]);
    saves2.register(b);
    assert.equal(saves2.apply(JSON.parse(JSON.stringify(file))).ok, true);
    near(b.remaining("wolf_den"), 180, 1e-9);
    run(b, 179);
    assert.equal(b.blocked("wolf_den", 0), true);
    run(b, 1);
    assert.equal(b.blocked("wolf_den", 0), false);
});

test("坏存档：逐条丢弃，不抛异常；删掉、改名的刷怪点的记录清理掉", () => {
    const t = new SpawnTimers([DEN, POND]);
    t.deserialize({
        wolf_den: { t: 1000, k: [2, 2, 0, 9, -1, 1.5, "x" as any] },  // 100 秒；越界、重复、非整数去掉
        slime_pond: { t: -5, k: [0] },                                  // 时间不合法
        removed_spawn: { t: 100, k: [0] },                              // 场景里没有这个刷怪点
        bad1: null as any,
    });
    assert.equal(t.count, 1);
    near(t.remaining("wolf_den"), 100, 1e-9);                           // 0.1 秒单位：1000 → 100 秒
    assert.deepEqual(t.serialize(), { wolf_den: { t: 1000, k: [0, 2] } });
    t.deserialize({ wolf_den: { t: 9999, k: [0] } });                  // 超过 5 分钟截到 300 秒
    near(t.remaining("wolf_den"), 300, 1e-9);
    for (const bad of [undefined, null, 5, "x", [], { wolf_den: { t: NaN, k: [0] } }, { wolf_den: { t: 10, k: "0" } },
        { wolf_den: { t: 10, k: [] } }, { slime_pond: { t: 10, k: [4] } }]) {
        t.deserialize(bad as any);
        assert.equal(t.count, 0, JSON.stringify(bad));
    }
});

test("存档大小：32 个刷怪点（10 字的名字、每个 5 只全杀）不超过 2 KB（设计 17 §2）；超出时只存最近击杀的 32 个", () => {
    const spawns = [];
    for (let i = 0; i < 40; i++) spawns.push({ id: `spawn_p${String(i).padStart(3, "0")}`, count: 5 });
    const t = new SpawnTimers(spawns);
    for (let i = 0; i < 40; i++) for (let k = 0; k < 5; k++) t.killed(spawns[i].id, k);
    t.killed("spawn_p000", 0);                             // 最近又杀过：应保留
    const out = t.serialize();
    assert.equal(Object.keys(out).length, 32);
    assert.ok("spawn_p000" in out);
    assert.ok(!("spawn_p001" in out));
    assert.ok("spawn_p039" in out);
    const bytes = JSON.stringify(out).length;
    assert.ok(bytes <= 2048, `${bytes} 字节`);
});

// ---------------- MonsterManager 接线 ----------------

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

/** 全部可走、全是草地 */
class Field extends NavGrid {
    walkable(_gx: number, _gz: number) { return true; }
    kind(_gx: number, _gz: number) { return 0; }
}

/** 块 (0,0) 有一个 3 只狼的刷怪点（关掉随机怪）；块 (1,0) 只有野外随机怪 */
function rig(extra: SpawnInfo[] = []) {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "den", kind: "wolf", x: 10, z: 10, count: 3, radius: 4, clearRandom: true });
    for (const s of extra) spawns.add(s);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    return { mm, paths, spawns };
}
const FAR = { x: 1000, z: 1000 };
function kill(mm: MonsterManager, pick: (m: MonsterManager["monsters"][number]) => boolean) {
    const m = mm.monsters.find(pick)!;
    mm.damage(m, 1e9);
}
const fromDen = (mm: MonsterManager) => mm.monsters.filter(m => m.spawnId === "den");

/** 找一个有野外随机怪的块（x 方向找，跳过块 0） */
function randomChunk(mm: MonsterManager): number {
    for (let cx = 1; cx < 50; cx++) {
        mm.spawnForChunk(cx, 0);
        const n = mm.monsters.filter(m => m.spawnId === null).length;
        mm.despawnForChunk(cx, 0);
        if (n > 0) return cx;
    }
    throw new Error("找不到有随机怪的块");
}

test("接线：刷怪点的怪带 spawnId 和序号，monsterKilled 事件带真实 spawnId；野外怪为 null", () => withFakeLaya(() => {
    const { mm } = rig();
    mm.spawnForChunk(0, 0);
    assert.deepEqual(mm.monsters.map(m => [m.spawnId, m.spawnSlot]), [["den", 0], ["den", 1], ["den", 2]]);
    const got: (string | null)[] = [];
    const owner = {};
    events.on("monsterKilled", owner, e => got.push(e.spawnId));
    try {
        kill(mm, m => m.spawnSlot === 1);
        const cx = randomChunk(mm);
        mm.spawnForChunk(cx, 0);
        kill(mm, m => m.spawnId === null);
        assert.deepEqual(got, ["den", null]);
    } finally { events.offAll(owner); mm.destroy(); }
}));

test("接线：清空后块卸载再加载，5 分钟内不刷，满 5 分钟后全部刷出", () => withFakeLaya(() => {
    const { mm } = rig();
    mm.spawnForChunk(0, 0);
    while (fromDen(mm).length > 0) kill(mm, m => m.spawnId === "den");
    mm.despawnForChunk(0, 0);
    run(mm.timers, 299);
    mm.spawnForChunk(0, 0);
    assert.equal(fromDen(mm).length, 0);
    assert.equal(mm.deferredChunks, 0);                    // 什么都不刷时也不推迟
    mm.despawnForChunk(0, 0);
    run(mm.timers, 1);
    mm.spawnForChunk(0, 0);
    assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [0, 1, 2]);
    mm.destroy();
}));

test("接线：部分击杀后重新加载，没被杀的照常刷、被杀的等计时，位置和原来一样", () => withFakeLaya(() => {
    const { mm } = rig();
    mm.spawnForChunk(0, 0);
    const pos2 = { x: mm.monsters[2].pos.x, z: mm.monsters[2].pos.z };
    kill(mm, m => m.spawnSlot === 1);
    mm.despawnForChunk(0, 0);
    mm.spawnForChunk(0, 0);
    assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [0, 2]);
    assert.deepEqual({ x: mm.monsters[1].pos.x, z: mm.monsters[1].pos.z }, pos2);
    mm.despawnForChunk(0, 0);
    run(mm.timers, 300);
    mm.spawnForChunk(0, 0);
    assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [0, 1, 2]);
    mm.destroy();
}));

test("接线：块一直加载着时，到时间也不会当面刷出来（等下次块加载）", () => withFakeLaya(() => {
    const { mm } = rig();
    mm.spawnForChunk(0, 0);
    while (fromDen(mm).length > 0) kill(mm, m => m.spawnId === "den");
    run(mm.timers, 400);
    for (let i = 0; i < 10; i++) mm.update(1 / 60, FAR);
    assert.equal(fromDen(mm).length, 0);
    mm.destroy();
}));

test("接线：野外随机怪不受复活计时影响，打死后重新加载照常刷", () => withFakeLaya(() => {
    const { mm } = rig();
    const cx = randomChunk(mm);
    mm.spawnForChunk(cx, 0);
    const n = mm.monsters.length;
    while (mm.monsters.length > 0) kill(mm, () => true);
    assert.equal(mm.timers.count, 0);
    mm.despawnForChunk(cx, 0);
    mm.spawnForChunk(cx, 0);
    assert.equal(mm.monsters.length, n);
    mm.destroy();
}));

/** 低档（活跃上限 25）：块 (0,0) 的 den 3 只 + 块 (3,0) 的 filler 25 只 */
function gateRig() {
    quality.set("low");
    const filler: SpawnInfo = { id: "filler", kind: "wolf", x: 200, z: 10, count: 25, radius: 10, clearRandom: true };
    return rig([filler]).mm;
}

test("接线：推迟的块补刷时只刷没在计时的序号", () => withFakeLaya(() => {
    const mm = gateRig();
    mm.spawnForChunk(0, 0);
    kill(mm, m => m.spawnSlot === 0);
    mm.despawnForChunk(0, 0);
    mm.spawnForChunk(3, 0);                                // 25 只（场上为 0 时总是放行）
    mm.spawnForChunk(0, 0);                                // 2 只放不下 → 推迟
    assert.equal(fromDen(mm).length, 0);
    assert.equal(mm.deferredChunks, 1);
    kill(mm, m => m.spawnId === "filler");
    kill(mm, m => m.spawnId === "filler");                 // 23 只
    mm.update(1 / 60, FAR);
    assert.equal(mm.deferredChunks, 0);
    assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [1, 2]);
    mm.destroy();
}));

test("接线：推迟期间剩下的也进入计时 → 补刷时取消，不刷也不再推迟", () => withFakeLaya(() => {
    const mm = gateRig();
    mm.spawnForChunk(0, 0);
    kill(mm, m => m.spawnSlot === 0);
    mm.despawnForChunk(0, 0);
    mm.spawnForChunk(3, 0);
    mm.spawnForChunk(0, 0);                                // 推迟（2 只）
    mm.timers.killed("den", 1); mm.timers.killed("den", 2);
    kill(mm, m => m.spawnId === "filler");
    kill(mm, m => m.spawnId === "filler");
    mm.update(1 / 60, FAR);
    assert.equal(mm.deferredChunks, 0);
    assert.equal(fromDen(mm).length, 0);
    mm.destroy();
}));

test("接线：推迟期间复活时间到了，补刷时按新的数量判断（放不下就继续推迟）", () => withFakeLaya(() => {
    const mm = gateRig();
    mm.spawnForChunk(0, 0);
    kill(mm, m => m.spawnSlot === 0); kill(mm, m => m.spawnSlot === 1);
    mm.despawnForChunk(0, 0);
    mm.spawnForChunk(3, 0);                                // 25 只
    mm.spawnForChunk(0, 0);                                // 1 只放不下 → 推迟
    assert.equal(mm.deferredChunks, 1);
    run(mm.timers, 300);                                   // 复活：den 变回 3 只
    kill(mm, m => m.spawnId === "filler");
    kill(mm, m => m.spawnId === "filler");                 // 23 只：放得下 1 只，放不下 3 只
    mm.update(1 / 60, FAR);
    assert.equal(fromDen(mm).length, 0);
    assert.equal(mm.deferredChunks, 1);
    kill(mm, m => m.spawnId === "filler");                 // 22 只
    mm.update(1 / 60, FAR);
    assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [0, 1, 2]);
    assert.equal(mm.deferredChunks, 0);
    mm.destroy();
}));

test("接线：读档后收回读档前已刷出、但存档里还在计时的怪；不发事件、不算击杀", () => withFakeLaya(() => {
    const { mm } = rig();
    mm.spawnForChunk(0, 0);                                // 块预热在读档之前（Game.start 的顺序）
    assert.equal(fromDen(mm).length, 3);
    const got: unknown[] = [];
    const owner = {};
    events.on("monsterKilled", owner, e => got.push(e));
    try {
        mm.timers.deserialize({ den: { t: 1200, k: [0, 2] } });
        mm.update(1 / 60, FAR);
        assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [1]);
        assert.equal(got.length, 0);
        assert.equal(mm.kills, 0);
        // 只在读档后检查一次：之后杀掉的照常在死亡动画里，不会被当成"读档收回"
        mm.update(1 / 60, FAR);
        assert.equal(fromDen(mm).length, 1);
        // 120 秒后块重新加载：0、2 号复活
        mm.despawnForChunk(0, 0);
        run(mm.timers, 120);
        mm.spawnForChunk(0, 0);
        assert.deepEqual(fromDen(mm).map(m => m.spawnSlot), [0, 1, 2]);
    } finally { events.offAll(owner); mm.destroy(); }
}));

test("SpawnTimers.cleared：刷怪点的怪全部被杀才算清空；复活后不算；不计时的刷怪点总是 false", () => {
    const t = new SpawnTimers([{ id: "a", count: 2 }, { id: "dup", count: 1 }, { id: "dup", count: 1 }] as any);
    assert.equal(t.cleared("a"), false);
    t.killed("a", 0);
    assert.equal(t.cleared("a"), false, "还剩 1 只");
    t.killed("a", 1);
    assert.equal(t.cleared("a"), true);
    t.tick(10000);
    assert.equal(t.cleared("a"), false, "复活了");
    t.killed("dup", 0);
    assert.equal(t.cleared("dup"), false);
    assert.equal(t.cleared("nope"), false);
});
