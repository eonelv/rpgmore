/**
 * 任务 5.0 接口先行的测试：
 * - 怪物模型抽到 world/MonsterModels 后，MonsterManager 照常刷怪
 * - Monster.mods 默认值不改变行为；speedMul、rooted、abilities 三项已接上
 * - 行为插件 update / onHit / onDeath 的调用时机
 * - Player 的 5.0 只读接口的占位值
 * - 新格子、新事件、新动作和键位、UnitDef 新字段
 *
 * 期望值用字面量（实现计划 §3.4，计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { quality } from "../../src/core/Quality.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import type { Monster } from "../../src/game/actors/Monster.ts";
import type { BehaviorPlugin } from "../../src/game/actors/MonsterBrain.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { Cell, isWalkableFor, isWalkableKind } from "../../src/world/WorldConfig.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { INPUT_BINDINGS } from "../../src/data/Input.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { events } from "../../src/core/GameEvents.ts";

/** 什么都接受的假 Laya（同 monster.test.ts） */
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

/** gx >= 10（世界 x >= 20 米）是水，-20 < gx、|gz| < 20 以外不可走 */
class Lake extends NavGrid {
    walkable(gx: number, gz: number, abilities = 0) {
        if (gx <= -20 || Math.abs(gz) >= 20) return false;
        return gx < 10 || (abilities & ABILITY_BITS.swim) !== 0;
    }
    kind(gx: number, _gz: number) { return gx < 10 ? Cell.Grass : Cell.Water; }
}

function rig(kind: string, x: number) {
    const nav = new Lake();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "t", kind, x, z: 1, count: 1, radius: 0.5, clearRandom: true });
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    mm.spawnForChunk(0, 0);
    assert.equal(mm.monsters.length, 1);
    return { mm, paths, m: mm.monsters[0] as Monster };
}
function tick(r: { mm: MonsterManager; paths: PathService }, player: { x: number; z: number }, frames = 1) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(1 / 60, player); }
}

test("5.0 模型抽取：MonsterManager 照常刷怪，Monster 带默认 mods、没有行为插件", () => withFakeLaya(() => {
    const r = rig("wolf", 3);
    const md = r.m.mods;
    assert.deepEqual(
        [md.speedMul, md.atkSpeedMul, md.atkMul, md.rooted, md.hidden, md.revealedBy, md.shield, md.elementImmune, md.controlImmune, md.abilities],
        [1, 1, 1, 0, false, 0, 0, "", false, 0]);
    assert.equal(r.m.behavior, null);
    r.mm.destroy();
}));

/**
 * 直接给一条往 +x 的长路径（不走寻路和追击），看 update 一帧里 speed 是否按 mods.speedMul 重算、定身时是否不走。
 * 主角放在远处（超出仇恨距离），狼不追、不攻击，也不会在这几帧里重新寻路覆盖路径（闲逛思考间隔 > 几帧）
 */
const AWAY = { x: 0, z: 200 };
function straightPath(m: Monster) {
    m.path.length = 0;
    for (let i = 1; i <= 8; i++) m.path.push({ x: m.pos.x + i, z: m.pos.z });
}

test("5.0 mods.speedMul：update 时 speed = 种类速度 × speedMul（狼 6 米/秒 → 8.4），走的距离跟着变", () => withFakeLaya(() => {
    const run = (mul: number) => {
        const r = rig("wolf", 2);
        tick(r, AWAY, 1);
        r.m.mods.speedMul = mul;
        (r.m as any).thinkTimer = 99;            // 这几帧不重新闲逛寻路
        r.m.pending = null;
        straightPath(r.m);
        const x0 = r.m.pos.x;
        tick(r, AWAY, 6);
        const out = { speed: r.m.speed, d: r.m.pos.x - x0 };
        r.mm.destroy();
        return out;
    };
    const base = run(1), fast = run(1.4);
    assert.equal(base.speed, 6);
    near(fast.speed, 8.4, 1e-9);
    near(base.d, 6 * 6 / 60, 1e-6);
    near(fast.d, 8.4 * 6 / 60, 1e-6);
}));

test("5.0 mods.rooted：定身期间不走，按敌人 dt 递减到 0 后恢复", () => withFakeLaya(() => {
    const r = rig("wolf", 2);
    tick(r, AWAY, 1);
    (r.m as any).thinkTimer = 99;
    r.m.pending = null;
    straightPath(r.m);
    r.m.mods.rooted = 0.5;
    const x0 = r.m.pos.x;
    tick(r, AWAY, 29);                           // 29 帧 < 0.5 秒
    assert.equal(r.m.pos.x, x0);
    near(r.m.mods.rooted, 0.5 - 29 / 60, 1e-9);
    tick(r, AWAY, 2);
    assert.equal(r.m.mods.rooted, 0);
    const x1 = r.m.pos.x;
    tick(r, AWAY, 6);
    near(r.m.pos.x - x1, 6 * 6 / 60, 1e-6);
    r.mm.destroy();
}));

test("5.0 mods.abilities：自由移动按它判断可走（默认 0 进不了水，带 swim 可以）", () => withFakeLaya(() => {
    const r = rig("wolf", 18);
    r.m.pos.x = 19; r.m.pos.z = 1;
    r.m.moveFree(3, 0);
    assert.equal(r.m.pos.x, 19, "不带能力：挡在岸边");
    r.m.mods.abilities = ABILITY_BITS.swim;
    r.m.moveFree(3, 0);
    assert.equal(r.m.pos.x, 22, "带游泳：进水");
    r.mm.destroy();
}));

test("5.0 行为插件：update 每帧在决策前调用；onHit 返回 true 时不扣血；onDeath 在死亡开始时调用一次", () => withFakeLaya(() => {
    const r = rig("wolf", 3);
    const calls: string[] = [];
    let swallow = true;
    const plugin: BehaviorPlugin = {
        update(host, dt, dist) { calls.push("u"); assert.equal(host.mods, r.m.mods); near(dt, 1 / 60, 1e-12); assert.ok(dist >= 0); },
        onHit(_h, dmg) { calls.push("h" + dmg); return swallow; },
        onDeath() { calls.push("d"); },
    };
    r.m.behavior = plugin;
    tick(r, { x: 8, z: 1 }, 3);
    assert.equal(calls.filter(c => c === "u").length, 3);
    const hp = r.m.hp;
    assert.equal(r.m.hurt(5), false);
    assert.equal(r.m.hp, hp, "插件吃掉了这一下");
    swallow = false;
    r.m.hurt(5);
    assert.equal(r.m.hp, hp - 5);
    r.m.die(null);
    r.m.die(null);
    assert.equal(calls.filter(c => c === "d").length, 1);
    tick(r, { x: 8, z: 1 }, 3);
    assert.equal(calls.filter(c => c === "u").length, 3, "死后不再调 update");
    r.mm.destroy();
}));

test("5.0 新格子：灵桥 15、灵门 16 默认不可走；5.2 起带灵视位（1<<5）可走，其他能力位仍然不可走", () => {
    assert.equal(Cell.SpiritBridge, 15);
    assert.equal(Cell.SpiritGate, 16);
    for (const k of [15, 16]) {
        assert.equal(isWalkableKind(k), false);
        // 0x1fff 去掉灵视位（32）：游泳、攀爬等能力都不放行灵桥灵门
        assert.equal(isWalkableFor(k, 0x1fff & ~32), false);
        assert.equal(isWalkableFor(k, 32), true);
    }
    // 原有格子不变
    assert.equal(isWalkableFor(Cell.Water, ABILITY_BITS.swim), true);
    assert.equal(isWalkableFor(Cell.Mountain, ABILITY_BITS.climb), true);
    assert.equal(isWalkableKind(Cell.Thicket), false);
});

test("5.0 键位：V 灵视、R 大招；空格仍然只绑翻滚（jump 由 5.1 按状态区分）", () => {
    const keysOf = (a: string) => INPUT_BINDINGS.keys.filter(b => b.action === a).map(b => b.keys.join(","));
    assert.deepEqual(keysOf("spiritSight"), ["V"]);
    assert.deepEqual(keysOf("ultimate"), ["R"]);
    assert.deepEqual(keysOf("jump"), []);
    assert.deepEqual(keysOf("dodge"), ["SPACE"]);
    // 一个键只绑一个动作（新键没和已有的撞）
    const seen = new Map<string, string>();
    for (const b of INPUT_BINDINGS.keys) for (const k of b.keys) {
        assert.ok(!seen.has(k), `键 ${k} 同时绑了 ${seen.get(k)} 和 ${b.action}`);
        seen.set(k, b.action);
    }
});

test("5.0 UnitDef 新字段：现有 7 种怪物只有幽灵加了行为（5.8 改版），其余仍是默认", () => {
    // 5.8 之后 UNIT_DEFS 有了四区新怪，这里只锁 5.0 时就有的 7 种；新怪的字段由 monsters5.test.ts 断言
    const want: Array<[string, string | undefined]> = [
        ["imp", undefined], ["wolf", undefined], ["slime", undefined], ["ghost", "dayHidden"],
        ["boar", undefined], ["monkey", undefined], ["mapleSprite", undefined],
    ];
    for (const [id, behavior] of want) {
        const d = UNIT_DEFS[id];
        assert.ok(d, id);
        assert.equal(d.behavior, behavior, id);
        assert.equal(d.canSwim, undefined, id);
        assert.equal(d.canClimb, undefined, id);
        assert.equal(d.spawnCondition, undefined, id);
    }
});

test("5.0 新事件：能注册和派发（类型检查之外再跑一遍）", () => {
    const owner = {};
    const got: unknown[] = [];
    events.on("locomotionChanged", owner, e => got.push(e.state + "<" + e.prev));
    events.on("reaction", owner, e => got.push(e.kind + ":" + e.elements.join("+")));
    events.on("shrineActivated", owner, e => got.push(e.newMax));
    events.emit("locomotionChanged", { state: "swim", prev: "walk" });
    events.emit("reaction", { kind: "melt", pos: { x: 0, z: 0 }, dmg: 10, elements: ["ice", "fire"] });
    events.emit("shrineActivated", { spotId: "s", newMax: 110 });
    events.offAll(owner);
    assert.deepEqual(got, ["swim<walk", "melt:ice+fire", 110]);
});
