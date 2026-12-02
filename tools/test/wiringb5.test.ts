/**
 * 阶段 5 批次 B 接线的测试（规划者写）：Status.freeze / slowFor（绝对零度的入口）、EnvElements（环境元素"湿"的调用点）、
 * Weather.sightMul（花粉致盲）、蘑菇人死后的毒孢子区域（MonsterManager.leaveSpore）。
 * 期望值写字面量（计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { ElementStatus, StatusTarget } from "../../src/game/combat/Status.ts";
import { ENV_CHECK_INTERVAL, EnvElements } from "../../src/game/combat/EnvElements.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { quality } from "../../src/core/Quality.ts";
import { SPORE_DURATION, SPORE_RADIUS, SPORE_TICK, SPORE_DMG_MUL } from "../../src/data/Units.ts";
import type { HitInfo } from "../../src/world/Targets.ts";

interface FakeMon extends StatusTarget {
    pos: { x: number; z: number };
    dead: boolean;
    stats?: { level: number; def: number; tier?: string; maxHp: number };
    mods: { speedMul: number; rooted: number; controlImmune: boolean };
}
function mon(id: number, x: number, z = 0): FakeMon {
    return { id, pos: { x, z }, dead: false, mods: { speedMul: 1, rooted: 0, controlImmune: false } };
}
function rig(...ms: FakeMon[]) {
    const st = new ElementStatus({ targets: ms, damage(_t: StatusTarget, _a: number, _h: HitInfo) { } });
    st.resolver = (_t, skillMul) => Math.round(skillMul * 100);
    return st;
}

test("Status.freeze：写 rooted 3 秒，到时清掉；免控的不生效；不占冰叠满的冻结冷却（之后还能被冰冻）", () => {
    const a = mon(1, 0), b = mon(2, 1);
    b.mods.controlImmune = true;
    const st = rig(a, b);
    st.freeze(a, 3);
    st.freeze(b, 3);
    assert.ok(a.mods.rooted >= 3 - 1e-9);
    assert.equal(b.mods.rooted, 0);
    const v = st.stateOf(a)!;
    assert.equal(v.freezeCd ?? 0, 0);
    for (let i = 0; i < 200; i++) st.update(1 / 60);   // 3.33 秒
    assert.equal(st.stateOf(a)?.freezeLeft ?? 0, 0);
    st.destroy();
});

test("Status.slowFor：首领减速 80% 3 秒（speedMul 1 → 0.2），到时还原 1", () => {
    const boss = mon(1, 0);
    const st = rig(boss);
    st.slowFor(boss, 0.8, 3);
    near(boss.mods.speedMul, 0.2, 1e-9);
    for (let i = 0; i < 170; i++) st.update(1 / 60);
    near(boss.mods.speedMul, 0.2, 1e-9);
    for (let i = 0; i < 20; i++) st.update(1 / 60);
    assert.equal(boss.mods.speedMul, 1);
    st.destroy();
});

test("EnvElements：怪站在水格上湿、离开去掉（每 0.25 秒查一次）；主角在水里湿，出水去掉；水蛙吐水湿 4 秒", () => {
    assert.equal(ENV_CHECK_INTERVAL, 0.25);
    const m = mon(1, 0), player = mon(0, 50);
    const st = rig(m, player);
    let water = true, pIn = false;
    const env = new EnvElements(st, () => [m], (x) => water && x < 5, player, () => pIn);
    env.update(0.01);
    assert.equal(st.stateOf(m)?.env, "wet");
    near(st.envDamageMod(m, "thunder"), 0.3, 1e-9);
    m.pos.x = 10;
    env.update(0.1);
    assert.equal(st.stateOf(m)?.env, "wet", "0.25 秒内不重查");
    env.update(0.2);
    assert.equal(st.stateOf(m)?.env ?? "", "");
    // 主角
    pIn = true; env.update(0.01);
    assert.equal(env.playerIsWet, true);
    assert.equal(st.stateOf(player)?.env, "wet");
    pIn = false; env.update(0.01);
    assert.equal(env.playerIsWet, false);
    assert.equal(st.stateOf(player)?.env ?? "", "");
    env.wetPlayer(4);
    env.update(0.01);
    assert.equal(env.playerIsWet, true);
    env.update(3.9);
    assert.equal(env.playerIsWet, true);
    env.update(0.2);
    assert.equal(env.playerIsWet, false);
    st.destroy();
});

// ── 毒孢子：真的 MonsterManager ──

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
class Field extends NavGrid {
    walkable(gx: number, gz: number) { return Math.abs(gx) < 40 && Math.abs(gz) < 40; }
    kind(_gx: number, _gz: number) { return 0; }
}

test("毒孢子：蘑菇人死后在原地留 3 米、5 秒、每 1 秒一跳的区域，每跳 = 一次攻击 × 0.5；别的怪不留", () => withFakeLaya(() => {
    assert.deepEqual([SPORE_RADIUS, SPORE_DURATION, SPORE_TICK, SPORE_DMG_MUL], [3, 5, 1, 0.5]);
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "m", kind: "mushroom", x: 3, z: 1, count: 1, radius: 0.5, clearRandom: true } as any);
    spawns.add({ id: "w", kind: "wolf", x: -20, z: 1, count: 1, radius: 0.5, clearRandom: true } as any);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    mm.attackRand = () => 0.5;
    mm.spawnForChunk(0, 0);
    mm.spawnForChunk(-1, 0);
    const mush = mm.monsters.find(m => m.kind === "mushroom")!, wolf = mm.monsters.find(m => m.kind === "wolf")!;
    assert.ok(mush && wolf);
    const atk = mm.attackDamage(mush);
    const got: number[] = [];
    mm.hurtPlayer = d => got.push(d);
    const at = { x: mush.pos.x, z: mush.pos.z };
    mm.damage(mush, 99999);
    mm.damage(wolf, 99999);
    const tick = (p: { x: number; z: number }, n: number) => { for (let i = 0; i < n; i++) { paths.update(); mm.update(1 / 60, p); } };
    tick(at, 59);
    assert.equal(got.length, 0);
    tick(at, 2);
    assert.equal(got.length, 1);
    near(got[0], atk * 0.5, 1e-9);
    tick({ x: at.x + 4, z: at.z }, 60);
    assert.equal(got.length, 1, "3 米外不受伤");
    tick(at, 10 * 60);
    assert.equal(got.length, 4, "5 秒共 5 跳，站在外面错过 1 跳");
    mm.destroy();
}));

test("隐身（批次 B 复核退回 4）：白天幽灵不进 nearest、模型不画；开灵视后进 nearest、模型画出来；隐身中箭照样能打（在 targets 里）", () => withFakeLaya(() => {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "g", kind: "ghost", x: 3, z: 1, count: 1, radius: 0.5, clearRandom: true } as any);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    let sight = false;
    mm.behaviorEnv = { isDay: () => true, spiritSightOn: () => sight };
    mm.spawnForChunk(0, 0);
    const g = mm.monsters[0];
    assert.equal(g.kind, "ghost");
    // 换一个能记 active 的节点（LAYA_STUB 的属性写不进去）
    (g as any).node = { active: true, transform: LAYA_STUB };
    const far = { x: 30, z: 30 };
    paths.update(); mm.update(1 / 60, far);
    assert.equal(g.mods.hidden, true);
    assert.equal(g.node.active, false);
    assert.equal(mm.nearest(g.pos, 10), null);
    assert.ok(mm.targets.includes(g), "箭的目标里还有它");
    sight = true;
    paths.update(); mm.update(1 / 60, far);
    assert.equal(g.mods.hidden, false);
    assert.equal(g.node.active, true);
    assert.equal(mm.nearest(g.pos, 10), g);
    mm.destroy();
}));
