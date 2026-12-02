/**
 * 大招测试（任务 5.7）：被测对象是 src/data/Ultimates.ts、src/game/combat/Ultimate.ts、src/game/combat/UltimateEnergy.ts。
 * 期望值写字面量（计划修订 #51）。设计依据 04 §3.3、01 §9。
 *
 * 覆盖：能量获取和上限、不满不能放、10 级以下不能放、放完能量归零、四个大招的数值
 * （箭数、落雷数、雷暴翻倍、冲刺距离、冻结范围和时长、首领减速）、存档往返、读档不触发。
 */
import { test, assert, near } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import {
    ABSOLUTE_ZERO_BOSS_SLOW, ABSOLUTE_ZERO_FREEZE, ABSOLUTE_ZERO_RADIUS, ABSOLUTE_ZERO_THAW_MUL,
    ARROW_STORM_ARROWS, ARROW_STORM_DURATION, ARROW_STORM_RANGE, DEFAULT_ULTIMATE,
    JUDGEMENT_BOLTS, JUDGEMENT_BOLTS_STORM, PHOENIX_DASH_DIST, PHOENIX_MUL, ULTIMATES, ultimateDef,
} from "../../src/data/Ultimates.ts";
import { ULT_ENERGY_MAX, ULT_GAIN_CHARGED_HIT, ULT_GAIN_HIT, ULT_GAIN_HURT, ULT_GAIN_PERFECT_DODGE } from "../../src/data/Player.ts";
import { UltimateEnergy } from "../../src/game/combat/UltimateEnergy.ts";
import {
    Ultimate, absoluteZeroHit, absoluteZeroPlan, arrowStormPlan, arrowStormTotalMul,
    judgementBolts, onPhoenixPath, phoenixDash,
} from "../../src/game/combat/Ultimate.ts";

/** 可改的等级来源 */
class Lv {
    constructor(public level = 60) { }
}

/** 固定序列的随机源（用完后返回 0） */
function seqRng(values: number[]): () => number {
    let i = 0;
    return () => values[i++] ?? 0;
}

/** 记录 ultimateCast 事件 */
function spy() {
    const owner = {};
    const log: { id: string; pos: { x: number; z: number } }[] = [];
    events.on("ultimateCast", owner, e => log.push({ id: e.id, pos: { x: e.pos.x, z: e.pos.z } }));
    return { log, done() { events.offAll(owner); } };
}

const POS = { x: 3, z: 7 };

test("能量获取：命中 +2、蓄力命中 +8、受击 +3、极限闪避 +15，上限 100", () => {
    const e = new UltimateEnergy(false);
    assert.equal(e.max, 100);
    assert.equal(ULT_ENERGY_MAX, 100);
    e.hit(false);
    assert.equal(e.value, 2);
    assert.equal(ULT_GAIN_HIT, 2);
    e.hit(true);
    assert.equal(e.value, 10);
    assert.equal(ULT_GAIN_CHARGED_HIT, 8);
    e.add(ULT_GAIN_HURT);
    assert.equal(e.value, 13);
    assert.equal(ULT_GAIN_HURT, 3);
    e.perfectDodge();
    assert.equal(e.value, 28);
    assert.equal(ULT_GAIN_PERFECT_DODGE, 15);
});

test("能量上限：加到 100 封顶，负数不加", () => {
    const e = new UltimateEnergy(false);
    e.add(250);
    assert.equal(e.value, 100);
    assert.equal(e.full, true);
    e.add(-30);
    assert.equal(e.value, 100);
    e.spend();
    assert.equal(e.value, 0);
    assert.equal(e.full, false);
});

test("能量事件：monsterHit、monsterKilled、playerHurt 按设计加能量", () => {
    const e = new UltimateEnergy();
    events.emit("monsterHit", { kind: "slime", pos: POS, dmg: 1, heavy: false });
    assert.equal(e.value, 2);
    events.emit("monsterHit", { kind: "slime", pos: POS, dmg: 1, heavy: true });
    assert.equal(e.value, 10);
    events.emit("monsterKilled", { kind: "slime", spawnId: null, pos: POS, heavy: false, charged: true });
    assert.equal(e.value, 18);
    events.emit("playerHurt", { dmg: 0, hpAfter: 100 });
    assert.equal(e.value, 21);
    e.destroy();
});

test("不满不能放：99 点放不出来，不消耗", () => {
    const e = new UltimateEnergy(false);
    e.add(99);
    const u = new Ultimate(e, new Lv(60));
    const s = spy();
    assert.equal(u.cast(POS), "noEnergy");
    assert.equal(u.value, 99);
    assert.equal(s.log.length, 0);
    s.done();
});

test("10 级以下不能放：能量满也失败，不消耗", () => {
    const e = new UltimateEnergy(false);
    e.add(100);
    const lv = new Lv(9);
    const u = new Ultimate(e, lv);
    const s = spy();
    assert.equal(u.slotOpen(), false);
    assert.equal(u.cast(POS), "slotLocked");
    assert.equal(u.value, 100);
    assert.equal(s.log.length, 0);
    lv.level = 10;
    assert.equal(u.cast(POS), "ok");
    assert.equal(u.value, 0);
    assert.equal(s.log.length, 1);
    s.done();
});

test("放完能量归零，并发 ultimateCast（id 和位置）", () => {
    const e = new UltimateEnergy(false);
    e.add(130);
    const u = new Ultimate(e, new Lv(10));
    const s = spy();
    assert.equal(u.full, true);
    assert.equal(u.cast(POS), "ok");
    assert.equal(u.value, 0);
    assert.equal(u.full, false);
    assert.equal(s.log.length, 1);
    assert.equal(s.log[0].id, "arrowStorm");
    assert.equal(s.log[0].pos.x, 3);
    assert.equal(s.log[0].pos.z, 7);
    // 放完再放失败
    assert.equal(u.cast(POS), "noEnergy");
    assert.equal(s.log.length, 1);
    s.done();
});

test("没解锁的大招放不出来：10 级装备天罚失败且不消耗", () => {
    const e = new UltimateEnergy(false);
    e.add(100);
    const u = new Ultimate(e, new Lv(10));
    assert.equal(u.equip("judgement"), true);
    assert.equal(u.unlocked("judgement"), false);
    const s = spy();
    assert.equal(u.cast(POS), "locked");
    assert.equal(u.value, 100);
    assert.equal(s.log.length, 0);
    s.done();
});

test("装备：不存在的 id 装备失败，不改变当前装备", () => {
    const u = new Ultimate(new UltimateEnergy(false), new Lv(60));
    assert.equal(u.id, "arrowStorm");
    assert.equal(DEFAULT_ULTIMATE, "arrowStorm");
    assert.equal(u.equip("noSuch"), false);
    assert.equal(u.id, "arrowStorm");
    assert.equal(u.equip("phoenix"), true);
    assert.equal(u.id, "phoenix");
});

test("大招表：4 个，解锁等级 10、30、40、50", () => {
    assert.equal(ULTIMATES.length, 4);
    assert.equal(ultimateDef("arrowStorm")!.unlockLevel, 10);
    assert.equal(ultimateDef("judgement")!.unlockLevel, 30);
    assert.equal(ultimateDef("phoenix")!.unlockLevel, 40);
    assert.equal(ultimateDef("absoluteZero")!.unlockLevel, 50);
    assert.equal(ultimateDef("noSuch"), undefined);
});

test("万箭归宗：30 支箭、每支 50%、总倍率 1500%、扇形 60°、射程 20 米、持续 3 秒", () => {
    const plan = arrowStormPlan(0, seqRng([0.5, 1, 0]));
    assert.equal(plan.arrows.length, 30);
    assert.equal(ARROW_STORM_ARROWS, 30);
    assert.equal(plan.duration, 3);
    assert.equal(ARROW_STORM_DURATION, 3);
    assert.equal(plan.spreadDeg, 60);
    assert.equal(ARROW_STORM_RANGE, 20);
    assert.equal(arrowStormTotalMul(plan), 15);
    // 每支 50%
    for (const a of plan.arrows) assert.equal(a.mul, 0.5);
    // 两端正好在 ±30°；30 支是偶数，没有正好在中线上的，最靠近中线的两支对称
    near(plan.arrows[0].heading, -Math.PI / 6, 1e-12);
    near(plan.arrows[29].heading, Math.PI / 6, 1e-12);
    near(plan.arrows[14].heading, -plan.arrows[15].heading, 1e-12);
    assert.ok(plan.arrows[14].heading < 0 && plan.arrows[15].heading > 0);
    // 距离由 rng 决定：0.5 → 10 米，1 → 20 米，0 → 0 米
    assert.equal(plan.arrows[0].dist, 10);
    assert.equal(plan.arrows[1].dist, 20);
    assert.equal(plan.arrows[2].dist, 0);
});

test("天罚：8 道落雷，每道 250%；雷暴天 16 道", () => {
    const normal = judgementBolts(false, seqRng([0, 0.25]));
    assert.equal(normal.length, 8);
    assert.equal(JUDGEMENT_BOLTS, 8);
    for (const b of normal) assert.equal(b.mul, 2.5);
    // rng 给角度 0、半径 0.25 的平方根：落在 (0, 6)
    assert.equal(normal[0].x, 0);
    assert.equal(normal[0].z, 6);
    const storm = judgementBolts(true, seqRng([]));
    assert.equal(storm.length, 16);
    assert.equal(JUDGEMENT_BOLTS_STORM, 16);
    for (const b of storm) assert.equal(b.mul, 2.5);
});

test("凤翔：冲刺 30 米、用时 0.6 秒、途中无敌 0.6 秒、路径 800% 伤害、判定宽 4 米", () => {
    const d = phoenixDash(0);
    assert.equal(d.dist, 30);
    assert.equal(PHOENIX_DASH_DIST, 30);
    assert.equal(d.time, 0.6);
    assert.equal(d.invuln, 0.6);
    assert.equal(d.mul, 8);
    assert.equal(PHOENIX_MUL, 8);
    assert.equal(d.pathWidth, 4);
    // 朝向 0：终点在 +z 方向 30 米
    near(d.endX, 0, 1e-9);
    near(d.endZ, 30, 1e-9);
    const start = { x: 0, z: 0 };
    // 路径中点正中算在路径上，横向偏出半宽（2 米）以外不算
    assert.equal(onPhoenixPath(d, start, 0, 15), true);
    assert.equal(onPhoenixPath(d, start, 2, 15), true);
    assert.equal(onPhoenixPath(d, start, 2.1, 15), false);
    // 端点算在路径上；超出端点超过半宽（2 米）的延长线不算
    assert.equal(onPhoenixPath(d, start, 0, 30), true);
    assert.equal(onPhoenixPath(d, start, 0, 0), true);
    assert.equal(onPhoenixPath(d, start, 0, 33), false);
    assert.equal(onPhoenixPath(d, start, 0, -3), false);
});

test("绝对零度：12 米范围、冻结 3 秒、解冻 600%；首领减速 80%（移速降到 20%）", () => {
    const plan = absoluteZeroPlan();
    assert.equal(plan.radius, 12);
    assert.equal(ABSOLUTE_ZERO_RADIUS, 12);
    assert.equal(plan.duration, 3);
    assert.equal(ABSOLUTE_ZERO_FREEZE, 3);
    assert.equal(plan.thawMul, 6);
    assert.equal(ABSOLUTE_ZERO_THAW_MUL, 6);
    assert.equal(plan.bossSlow, 0.8);
    assert.equal(ABSOLUTE_ZERO_BOSS_SLOW, 0.8);
    const mob = absoluteZeroHit(false);
    assert.equal(mob.boss, false);
    assert.equal(mob.duration, 3);
    assert.equal(mob.moveMul, 0);
    assert.equal(mob.thawMul, 6);
    const boss = absoluteZeroHit(true);
    assert.equal(boss.boss, true);
    assert.equal(boss.duration, 3);
    // 1 − 0.8 的浮点结果，字面量按实际值写（计划修订 #51）
    assert.equal(boss.moveMul, 0.19999999999999996);
    assert.equal(boss.thawMul, 6);
});

test("存档往返：装备和能量都保留", () => {
    const e = new UltimateEnergy(false);
    e.add(40);
    const u = new Ultimate(e, new Lv(60));
    u.equip("absoluteZero");
    const data = u.serialize();
    assert.equal(data.id, "absoluteZero");
    assert.equal(data.energy, 40);

    const e2 = new UltimateEnergy(false);
    e2.add(100);
    const u2 = new Ultimate(e2, new Lv(1));
    u2.deserialize(data);
    assert.equal(u2.id, "absoluteZero");
    assert.equal(u2.value, 40);
});

test("读档不触发释放：deserialize 不发 ultimateCast，也不消耗能量", () => {
    const e = new UltimateEnergy(false);
    const u = new Ultimate(e, new Lv(60));
    const s = spy();
    u.deserialize({ id: "phoenix", energy: 100 });
    assert.equal(s.log.length, 0);
    assert.equal(u.id, "phoenix");
    assert.equal(u.value, 100);
    assert.equal(u.full, true);
    s.done();
});

test("读档兜底：空数据回到默认大招和 0 能量，未知 id 回到万箭归宗", () => {
    const e = new UltimateEnergy(false);
    e.add(50);
    const u = new Ultimate(e, new Lv(60));
    u.equip("phoenix");
    u.deserialize(undefined);
    assert.equal(u.id, "arrowStorm");
    assert.equal(u.value, 0);
    u.deserialize({ id: "noSuch", energy: 25 });
    assert.equal(u.id, "arrowStorm");
    assert.equal(u.value, 25);
});
