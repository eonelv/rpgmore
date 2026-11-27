/**
 * world/Aim 测试（任务 1.5）：自动瞄准优先级、60° 扇形边界、射程边界、地形遮挡、一阶预判、速度估算。
 * 期望值用字面量（实现计划 §3.4、计划修订 #51）：射程 28 米、扇形半角 30°、视线采样 4 米来自设计 01 §3 / 任务说明，
 * 飞行时间 0.35 + 距离 / 26 来自原代码。
 */
import { test, assert, near } from "./run.ts";
import { AimTarget, VelocityTracker, hasLineOfSight, leadAim, pickTarget } from "../../src/world/Aim.ts";
import { arrowFlightTime } from "../../src/data/Projectile.ts";

/** 平地：高度恒为 0 */
const flat = (_x: number, _z: number) => 0;
/** 一道山脊：x 在 [10, 13) 时地面高 5 米，其余为 0（覆盖 12 米处的采样点） */
const ridge = (x: number, _z: number) => (x >= 10 && x < 13 ? 5 : 0);

const DEG = Math.PI / 180;
/** 射手在原点，身体中心高 1 米，朝向 heading = 0（正前方 = +z） */
const shooter = { pos: { x: 0, z: 0 }, centerY: 1 };

function mk(x: number, z: number, dead = false): AimTarget & { name: string } {
    return { pos: { x, z }, centerY: 1, dead, name: `${x},${z}` };
}
/** 在方位角 deg（相对 +z，向 +x 为正）、距离 d 处放一个目标 */
function at(deg: number, d: number) {
    return mk(Math.sin(deg * DEG) * d, Math.cos(deg * DEG) * d);
}

test("锁定的目标优先，即使前方有更近的", () => {
    const near1 = at(0, 5), locked = at(120, 20);
    const r = pickTarget(shooter, 0, [near1, locked], { range: 28, locked, ground: flat });
    assert.equal(r, locked);
});

test("锁定的目标超出射程、已死或被挡住时按后两级选", () => {
    const front = at(0, 10);
    const far = at(0, 28.5);
    assert.equal(pickTarget(shooter, 0, [front, far], { range: 28, locked: far, ground: flat }), front);
    const dead = mk(0, 3, true);
    assert.equal(pickTarget(shooter, 0, [front, dead], { range: 28, locked: dead, ground: flat }), front);
    const behindRidge = mk(20, 0);
    const behind = at(180, 15);
    assert.equal(pickTarget(shooter, 0, [behindRidge, behind], { range: 28, locked: behindRidge, ground: ridge }), behind);
});

test("60° 扇形：29° 在内，31° 在外", () => {
    const in29 = at(29, 20), out31 = at(31, 10);
    // 31° 的更近，但不在扇形内；扇形内有 29° 的，所以选 29°
    assert.equal(pickTarget(shooter, 0, [out31, in29], { range: 28, ground: flat }), in29);
    const inNeg29 = at(-29, 20), outNeg31 = at(-31, 10);
    assert.equal(pickTarget(shooter, 0, [outNeg31, inNeg29], { range: 28, ground: flat }), inNeg29);
});

test("扇形按朝向旋转：朝向 90°（+x）时，正 x 方向的在扇形内", () => {
    const east = mk(20, 0), north = mk(0, 8);
    assert.equal(pickTarget(shooter, 90 * DEG, [north, east], { range: 28, ground: flat }), east);
});

test("扇形内有多个时取最近的", () => {
    const a = at(10, 15), b = at(-20, 8), c = at(0, 25);
    assert.equal(pickTarget(shooter, 0, [a, b, c], { range: 28, ground: flat }), b);
});

test("扇形里没有就取 360° 内最近的", () => {
    const side = at(90, 12), back = at(180, 6), far = at(45, 20);
    assert.equal(pickTarget(shooter, 0, [side, back, far], { range: 28, ground: flat }), back);
});

test("射程 28 米边界：28 米能选，28.01 米不选", () => {
    const edge = mk(0, 28);
    assert.equal(pickTarget(shooter, 0, [edge], { range: 28, ground: flat }), edge);
    const out = mk(0, 28.01);
    assert.equal(pickTarget(shooter, 0, [out], { range: 28, ground: flat }), null);
});

test("死掉的目标不选；没有目标返回 null", () => {
    assert.equal(pickTarget(shooter, 0, [mk(0, 5, true)], { range: 28, ground: flat }), null);
    assert.equal(pickTarget(shooter, 0, [], { range: 28, ground: flat }), null);
});

test("被地形挡住的目标不选，改选没被挡住的", () => {
    // 山脊横在 +x 方向，所以朝向 90°（+x）
    const hidden = mk(20, 0);      // 中间隔着 x = 10~13 的 5 米山脊
    const open = mk(-15, 0);       // 背后，没有遮挡
    assert.equal(pickTarget(shooter, 90 * DEG, [hidden, open], { range: 28, ground: ridge }), open);
    // 不做视线检查时选前方被挡住的那个
    assert.equal(pickTarget(shooter, 90 * DEG, [hidden, open], { range: 28, ground: null }), hidden);
});

test("视线检查：每 4 米采样一次", () => {
    // 采样点在 4、8、12、16 米处；x=10~11.9 的窄山脊落在两个采样点之间，采样不到
    const narrow = (x: number, _z: number) => (x >= 10 && x < 11.9 ? 5 : 0);
    assert.equal(hasLineOfSight(0, 1, 0, 20, 1, 0, narrow, 4), true);
    // 山脊覆盖 12 米处，被采到
    assert.equal(hasLineOfSight(0, 1, 0, 20, 1, 0, ridge, 4), false);
    // 视线够高（两端都在 6 米），越过 5 米的山脊
    assert.equal(hasLineOfSight(0, 6, 0, 20, 6, 0, ridge, 4), true);
    // 平地不挡
    assert.equal(hasLineOfSight(0, 1, 0, 28, 1, 0, flat, 4), true);
});

test("飞行时间：0.35 + 距离 / 26", () => {
    near(arrowFlightTime(0), 0.35, 1e-12);
    near(arrowFlightTime(26), 1.35, 1e-12);
});

test("一阶预判：静止目标落点不变", () => {
    const out = { x: 0, z: 0 };
    leadAim({ x: 0, z: 0 }, { x: 26, z: 0 }, { x: 0, z: 0 }, arrowFlightTime, out);
    near(out.x, 26, 1e-9);
    near(out.z, 0, 1e-9);
});

test("一阶预判：横向移动的目标，按两次迭代的飞行时间前移", () => {
    // 目标在 26 米外，以 5 米/秒横向移动。
    // 第一次：t = 0.35 + 26/26 = 1.35，预判点 z = 6.75；
    // 第二次：距离 hypot(26, 6.75) = 26.86195…，t = 1.383150593…，z = 5t = 6.915752965…
    const out = { x: 0, z: 0 };
    const r = leadAim({ x: 0, z: 0 }, { x: 26, z: 0 }, { x: 0, z: 5 }, arrowFlightTime, out);
    assert.equal(r, out);
    near(out.x, 26, 1e-9);
    near(out.z, 6.915752966, 1e-6);
});

test("速度估算：匀速移动的目标，速度收敛到真实值；消失的目标删除记录", () => {
    const vt = new VelocityTracker<AimTarget>();
    const t = mk(0, 0);
    const v = { x: 0, z: 0 };
    vt.update(0.02, [t]);
    near(vt.velocityOf(t, v).x, 0, 1e-12);   // 第一帧没有上一帧位置，速度为 0
    for (let i = 0; i < 100; i++) {
        t.pos.x += 3 * 0.02;   // 3 米/秒
        vt.update(0.02, [t]);
    }
    near(vt.velocityOf(t, v).x, 3, 1e-3);
    near(v.z, 0, 1e-9);
    assert.equal(vt.size, 1);
    vt.update(0.02, []);
    assert.equal(vt.size, 0);
    near(vt.velocityOf(t, v).x, 0, 1e-12);
});

test("速度估算：瞬移造成的尖峰限制在 20 米/秒", () => {
    const vt = new VelocityTracker<AimTarget>();
    const t = mk(0, 0);
    vt.update(0.02, [t]);
    for (let i = 0; i < 50; i++) {
        t.pos.x += 100;   // 每帧 100 米
        vt.update(0.02, [t]);
    }
    const v = vt.velocityOf(t, { x: 0, z: 0 });
    near(Math.hypot(v.x, v.z), 20, 1e-9);
});

// 复核建议 1：锁定目标正好在射程 28 米边界上仍然有效，28.01 米无效
test("锁定目标的射程边界：28 米有效，28.01 米改选其他目标", () => {
    const other = at(0, 10);
    const edge = mk(28, 0);   // 正东 28 米：坐标精确，距离平方正好 784（at() 的三角函数有舍入误差）
    assert.equal(pickTarget(shooter, 0, [other, edge], { range: 28, locked: edge, ground: flat }), edge);
    const beyond = mk(28.01, 0);
    assert.equal(pickTarget(shooter, 0, [other, beyond], { range: 28, locked: beyond, ground: flat }), other);
});
