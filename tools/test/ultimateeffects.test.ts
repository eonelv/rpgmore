/**
 * 大招效果接线的测试（5.7 接线，批次 B）：被测对象是 src/game/combat/UltimateEffects.ts。
 * 期望值写字面量（计划修订 #51）。设计依据 04 §3.3。
 *
 * 覆盖：万箭归宗 30 支箭 3 秒射完、天罚落雷依次落下并打中落点附近的目标、雷暴 16 道、
 * 凤翔冲刺（backward = false 的入口）和路径上每只怪只打一次并点燃、冲不出去时返回 false、
 * 绝对零度冻结普通怪 / 减速首领 3 秒后补 600% 冰伤、效果期间暂停回能并在结束后恢复、
 * 打死目标从数组里移除时不跳过下一只、UltimateEnergy.paused 挡住命中回能。
 */
import { test, assert, near } from "./run.ts";
import { UltimateEffects, type UltimateHost, type UltimateTarget } from "../../src/game/combat/UltimateEffects.ts";
import { UltimateEnergy } from "../../src/game/combat/UltimateEnergy.ts";
import { JUDGEMENT_BOLT_HIT_RADIUS, JUDGEMENT_BOLT_INTERVAL, ULTIMATE_ENERGY_PAUSE_TAIL } from "../../src/data/Ultimates.ts";

interface T extends UltimateTarget { id: number; pos: { x: number; z: number }; dead: boolean; hitRadius: number; stats?: { tier: string } }

function mk(id: number, x: number, z: number, tier = "normal"): T {
    return { id, pos: { x, z }, dead: false, hitRadius: 0.5, stats: { tier } };
}

/** 记录所有调用的假宿主 */
function fakeHost(targets: T[], opts: { storm?: boolean; dashOk?: boolean; killOnHit?: boolean } = {}) {
    const log = {
        arrows: [] as { x: number; z: number; mul: number; element: string }[],
        hits: [] as { id: number; mul: number; element: string; stacks: number }[],
        dashes: [] as number[][],
        burns: [] as number[], freezes: [] as [number, number][], slows: [] as [number, number, number][],
        bolts: [] as [number, number][], pause: [] as boolean[],
    };
    const host: UltimateHost = {
        targets,
        playerPos: { x: 0, z: 0 },
        playerHeading: 0,
        element: () => "thunder",
        storm: () => !!opts.storm,
        fireArrow: (x, z, s) => log.arrows.push({ x, z, mul: s.skillMul, element: s.element as string }),
        hit: (t, mul, element, stacks) => {
            log.hits.push({ id: t.id, mul, element, stacks });
            if (opts.killOnHit) {
                (t as T).dead = true;
                const i = targets.indexOf(t as T);
                if (i >= 0) targets.splice(i, 1);
            }
        },
        canDash: () => opts.dashOk !== false,
        dash: (dx, dz, dist, time, invuln) => { log.dashes.push([dx, dz, dist, time, invuln]); return opts.dashOk !== false; },
        burn: t => log.burns.push(t.id),
        freeze: (t, d) => log.freezes.push([t.id, d]),
        slow: (t, m, d) => log.slows.push([t.id, m, d]),
        boltFx: (x, z) => log.bolts.push([x, z]),
        pauseEnergy: on => log.pause.push(on),
    };
    return { host, log };
}

const constRng = (v: number) => () => v;

test("常量（5.7 接线定）：落雷命中半径 2.5 米、间隔 0.1 秒、回能暂停尾巴 1.5 秒", () => {
    assert.equal(JUDGEMENT_BOLT_HIT_RADIUS, 2.5);
    assert.equal(JUDGEMENT_BOLT_INTERVAL, 0.1);
    assert.equal(ULTIMATE_ENERGY_PAUSE_TAIL, 1.5);
});

test("万箭归宗：开始那一帧射第 1 支，之后按 3 / 30 秒一支，3 秒内射完 30 支；每支 0.5 倍、元素取释放时的雷", () => {
    const { host, log } = fakeHost([]);
    const fx = new UltimateEffects(host, constRng(0.5));
    assert.equal(fx.start("arrowStorm"), true);
    fx.update(1e-6);
    assert.equal(log.arrows.length, 1);
    fx.update(0.1);   // t ≈ 0.1：第 0、1 支（第 1 支在 0.1 秒）
    assert.equal(log.arrows.length, 2);
    for (let i = 0; i < 40; i++) fx.update(0.1);
    assert.equal(log.arrows.length, 30);
    for (const a of log.arrows) { assert.equal(a.mul, 0.5); assert.equal(a.element, "thunder"); }
    // rng 0.5 → 距离 10 米；中间那支（朝向 0）落在 (≈0, ≈10)
    const mid = log.arrows[15];
    assert.ok(Math.abs(Math.hypot(mid.x, mid.z) - 10) < 1e-9);
});

test("天罚：8 道每 0.1 秒一道；落点 2.5 米 + 目标半径内的怪受 2.5 倍、带当前元素、叠 1 层；雷暴 16 道", () => {
    // rng 恒 0 → 每道落在释放点（角度 0、半径 0）
    const near1 = mk(1, 1, 1), far = mk(2, 20, 0);
    const { host, log } = fakeHost([near1, far]);
    const fx = new UltimateEffects(host, constRng(0));
    fx.start("judgement");
    fx.update(0.05);
    assert.equal(log.bolts.length, 1);
    for (let i = 0; i < 10; i++) fx.update(0.1);
    assert.equal(log.bolts.length, 8);
    assert.equal(log.hits.length, 8, "近的那只每道都中，远的不中");
    assert.deepEqual(log.hits[0], { id: 1, mul: 2.5, element: "thunder", stacks: 1 });
    const s = fakeHost([], { storm: true });
    const fx2 = new UltimateEffects(s.host, constRng(0));
    fx2.start("judgement");
    for (let i = 0; i < 30; i++) fx2.update(0.1);
    assert.equal(s.log.bolts.length, 16);
});

test("凤翔：以 backward = false 的冲刺入口冲 30 米 0.6 秒、无敌 0.6 秒；路径上的怪各打一次 8 倍火伤并点燃，路径外不打", () => {
    const a = mk(1, 0, 5), b = mk(2, 1, 25), off = mk(3, 6, 10), behind = mk(4, 0, -5);
    const { host, log } = fakeHost([a, b, off, behind]);
    const fx = new UltimateEffects(host, constRng(0));
    assert.equal(fx.start("phoenix"), true);
    assert.equal(log.dashes.length, 1);
    const [dx, dz, dist, time, inv] = log.dashes[0];
    near(dx, 0, 1e-12); near(dz, 1, 1e-12);
    assert.deepEqual([dist, time, inv], [30, 0.6, 0.6]);
    // 假主角跟着冲刺走：每 0.1 秒前进 5 米，最多 30 米（伤害按实际走过的距离判定，5.17）
    const pos = host.playerPos as { x: number; z: number };
    pos.z = 5; fx.update(0.1);   // 走过 5 米：只打到 a
    assert.deepEqual(log.hits.map(h => h.id), [1]);
    for (let i = 0; i < 10; i++) { pos.z = Math.min(30, pos.z + 5); fx.update(0.1); }
    assert.deepEqual(log.hits.map(h => h.id), [1, 2], "每只一次，路径外和身后不打");
    for (const h of log.hits) { assert.equal(h.mul, 8); assert.equal(h.element, "fire"); }
    assert.deepEqual(log.burns, [1, 2]);
    assert.equal(fx.busy, false);
});

test("凤翔：撞墙在 8 米处停下时，按实际走过的距离判定，墙前的怪打到、墙后 20 米的怪不受伤（批次 B 复核建议 8）", () => {
    const near1 = mk(1, 0, 6), far = mk(2, 0, 20);
    const { host, log } = fakeHost([near1, far]);
    const fx = new UltimateEffects(host, constRng(0));
    assert.equal(fx.start("phoenix"), true);
    const pos = host.playerPos as { x: number; z: number };
    for (let i = 0; i < 10; i++) { pos.z = Math.min(8, pos.z + 5); fx.update(0.1); }
    assert.deepEqual(log.hits.map(h => h.id), [1]);
    assert.deepEqual(log.burns, [1]);
    assert.equal(fx.busy, false);
});

test("凤翔：冲不出去（滑翔中等）时 start 返回 false，不打任何怪、不暂停回能", () => {
    const { host, log } = fakeHost([mk(1, 0, 5)], { dashOk: false });
    const fx = new UltimateEffects(host, constRng(0));
    assert.equal(fx.canStart("phoenix"), false);
    assert.equal(fx.canStart("arrowStorm"), true);
    assert.equal(fx.start("phoenix"), false);
    fx.update(0.5);
    assert.equal(log.hits.length, 0);
    assert.deepEqual(log.pause, []);
});

test("绝对零度：12 米内普通怪、精英冻结 3 秒，首领减速 80% 3 秒，范围外不管；3 秒后对活着的补 6 倍冰伤（死了的不补）", () => {
    const n = mk(1, 3, 0), e = mk(2, 0, 11, "elite"), boss = mk(3, -5, 0, "areaBoss"), out = mk(4, 13, 0), dies = mk(5, 0, -2);
    const { host, log } = fakeHost([n, e, boss, out, dies]);
    const fx = new UltimateEffects(host, constRng(0));
    fx.start("absoluteZero");
    assert.deepEqual(log.freezes, [[1, 3], [2, 3], [5, 3]]);
    assert.deepEqual(log.slows, [[3, 0.8, 3]]);
    dies.dead = true;
    fx.update(2.9);
    assert.equal(log.hits.length, 0);
    fx.update(0.2);
    assert.deepEqual(log.hits.map(h => [h.id, h.mul, h.element]), [[1, 6, "ice"], [2, 6, "ice"], [3, 6, "ice"]]);
});

test("回能暂停：开始时暂停，效果结束后再过 1.5 秒恢复；只切换一次", () => {
    const { host, log } = fakeHost([]);
    const fx = new UltimateEffects(host, constRng(0.5));
    fx.start("arrowStorm");
    assert.deepEqual(log.pause, [true]);
    for (let i = 0; i < 31; i++) fx.update(0.1);   // 最后一支在 2.9 秒射出，尾巴从那一帧开始计
    assert.equal(fx.busy, false);
    fx.update(1.1);   // 结束后约 1.2~1.3 秒：还暂停
    assert.deepEqual(log.pause, [true]);
    fx.update(0.4);
    assert.deepEqual(log.pause, [true, false]);
    fx.update(1);
    assert.deepEqual(log.pause, [true, false]);
});

test("落雷打死目标会从数组里移除：同一道雷范围内的下一只照样打到（遍历快照）", () => {
    const list = [mk(1, 0, 0), mk(2, 1, 0), mk(3, 0, 1)];
    const { host, log } = fakeHost(list, { killOnHit: true });
    const fx = new UltimateEffects(host, constRng(0));
    fx.start("judgement");
    fx.update(0.01);
    assert.deepEqual(log.hits.map(h => h.id), [1, 2, 3]);
});

test("UltimateEnergy.paused：暂停时命中不加能量，受击照常加；恢复后命中照常加", () => {
    const e = new UltimateEnergy(false);
    e.paused = true;
    e.hit(true); e.hit(false);
    assert.equal(e.value, 0);
    e.add(3);
    assert.equal(e.value, 3);
    e.paused = false;
    e.hit(false);
    assert.equal(e.value, 5);
});
