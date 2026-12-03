/**
 * 任务 3.4 的单元测试：data/Elements.ts、game/combat/Status.ts（叠层、燃烧、风蚀、焚身、火旋），
 * 以及接线相关的 CombatRules.resolveElemental、Charge.shotElement、PlayerCombat.cycleElement、
 * ArrowManager 把 ShotInfo 的元素带到 HitInfo、HitFeedback 的风箭击退。
 * 期望值写字面量（设计 04 §2.1–§2.3、设计 09 §3），手算过程写在注释里。
 */
import { test, assert, near } from "./run.ts";
import {
    AFFINITY_MUL, WEAKNESS_MUL, DEFAULT_UNLOCKED_ELEMENTS, nextElement, resistMul, stacksForShot, knockbackBonus,
} from "../../src/data/Elements.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { ElementStatus, StatusTarget } from "../../src/game/combat/Status.ts";
import { CombatRules } from "../../src/game/combat/CombatRules.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import { shotElement, PlayerShot } from "../../src/game/actors/Charge.ts";
import { HitFeedback } from "../../src/game/combat/HitFeedback.ts";
import { TimeScale } from "../../src/core/TimeScale.ts";
import { events } from "../../src/core/GameEvents.ts";
import type { HitInfo } from "../../src/world/Targets.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { groundY } from "../../src/world/WorldGen.ts";
import { quality } from "../../src/core/Quality.ts";

const DT = 1 / 60;

// ---------------- 假怪物和假 host ----------------

interface FakeMon extends StatusTarget {
    pos: { x: number; z: number };
    dead: boolean;
    def?: { affinity?: string; weakness?: string } & any;
    shown: [string, number][];
}
function mon(id: number, x: number, z = 0, def?: any): FakeMon {
    const m: FakeMon = {
        id, pos: { x, z }, dead: false, def, shown: [],
        showElement(el: string, lv: number) { m.shown.push([el, lv]); },
    } as FakeMon;
    return m;
}
interface Dmg { id: number; amount: number; element?: string; stacks?: number; }

/** host：记下每次附带伤害；resolver = skillMul × 100 × (1 + bonus)，方便手算 */
function rig(...ms: FakeMon[]) {
    const log: Dmg[] = [];
    const host = {
        targets: ms,
        damage(t: StatusTarget, amount: number, hit: HitInfo) {
            log.push({ id: t.id, amount, element: hit.element, stacks: hit.elementStacks });
        },
    };
    const st = new ElementStatus(host);
    st.resolver = (_t, skillMul, _el, bonus) => Math.round(skillMul * 100 * (1 + bonus));
    return { st, log, host };
}
function run(st: ElementStatus, sec: number) {
    const n = Math.round(sec / DT);
    for (let i = 0; i < n; i++) st.update(DT);
}

// ---------------- 叠层 ----------------

test("叠层：普攻每次 1 层，满蓄 3 层，最多 3 层", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "wind", 1);
    assert.equal(st.stateOf(a)!.stacks, 1);
    st.onElementHit(a, "wind", 1);
    assert.equal(st.stateOf(a)!.stacks, 2);
    st.onElementHit(a, "wind", 1);
    st.onElementHit(a, "wind", 1);
    assert.equal(st.stateOf(a)!.stacks, 3);

    const b = mon(2, 50);
    const r2 = rig(b);
    r2.st.onElementHit(b, "fire", 3);
    assert.equal(r2.st.stateOf(b)!.stacks, 3);
    r2.st.onElementHit(b, "fire", 3);
    assert.equal(r2.st.stateOf(b)!.stacks, 3);
    st.destroy(); r2.st.destroy();
});

test("叠层数：满蓄（heavy）3 层、其余 1 层；shotElement 写进 ShotInfo", () => {
    assert.equal(stacksForShot(true), 3);
    assert.equal(stacksForShot(false), 1);
    const s: PlayerShot = { charge: 1, perfect: false, pierce: 0, skillMul: 4, crit: false, heavy: true, charged: true };
    shotElement("fire", s);
    assert.equal(s.element, "fire");
    assert.equal(s.elementStacks, 3);
    s.heavy = false;
    shotElement("", s);
    assert.equal(s.element, "none");
    assert.equal(s.elementStacks, 1);
});

test("叠层：4 秒没有刷新就消失；中途刷新重新计 4 秒", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "wind", 1);
    run(st, 3.9);
    assert.equal(st.stateOf(a)!.stacks, 1);
    st.onElementHit(a, "wind", 1);          // 3.9 秒时刷新
    run(st, 3.9);
    assert.equal(st.stateOf(a)!.stacks, 2);
    run(st, 0.2);                             // 刷新后 4.1 秒
    assert.equal(st.stateOf(a), null, "层数清零后状态被回收");
    assert.deepEqual(a.shown[a.shown.length - 1], ["none", 0], "显示恢复原样");
    assert.equal(st.count, 0);
    st.destroy();
});

test("显示：层数 1→2→3，只在变化时调用 showElement", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "wind", 1);
    st.onElementHit(a, "wind", 1);
    run(st, 0.5);
    st.onElementHit(a, "wind", 1);
    assert.deepEqual(a.shown, [["wind", 1], ["wind", 2], ["wind", 3]]);
    st.destroy();
});

// ---------------- 燃烧 ----------------

test("燃烧：每秒一跳 20% 攻击，3 秒共 3 跳，之后不再跳", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "fire", 1);
    run(st, 0.99);
    assert.equal(log.length, 0);
    run(st, 0.02);                            // 1.01 秒
    assert.equal(log.length, 1);
    assert.deepEqual(log[0], { id: 1, amount: 20, element: "fire", stacks: 0 });   // 0.2 × 100；elementStacks = 0（附带伤害）
    run(st, 2.0);                             // 3.01 秒
    assert.equal(log.length, 3);
    near(st.stateOf(a)?.burnLeft ?? 0, 0, 1e-9);
    run(st, 5);
    assert.equal(log.length, 3, "燃烧结束后不再跳");
    st.destroy();
});

test("燃烧：一帧 dt 很大（10 秒）也只跳 3 次", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "fire", 1);
    st.update(10);
    assert.equal(log.length, 3);
    st.destroy();
});

test("暂停：dt = 0 时燃烧不走、层数不消失", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "fire", 1);
    run(st, 0.5);
    for (let i = 0; i < 600; i++) st.update(0);   // 暂停 600 帧
    assert.equal(log.length, 0);
    near(st.stateOf(a)!.burnLeft, 2.5, 1e-6);
    near(st.stateOf(a)!.stackLeft, 3.5, 1e-6);
    run(st, 0.51);                            // 恢复后 1.01 秒才第一跳
    assert.equal(log.length, 1);
    st.destroy();
});

test("燃烧：死掉的目标不再跳，状态被回收", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "fire", 1);
    a.dead = true;
    run(st, 3);
    assert.equal(log.length, 0);
    assert.equal(st.count, 0);
    st.destroy();
});

// ---------------- 风蚀 ----------------

test("风蚀：叠满 3 层受到伤害 +15%，持续 5 秒（层数 4 秒消失后仍在）", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "wind", 2);
    assert.equal(st.damageTakenBonus(a), 0, "2 层还没有风蚀");
    st.onElementHit(a, "wind", 1);
    assert.equal(st.damageTakenBonus(a), 0.15);
    run(st, 4.5);
    assert.equal(st.stateOf(a)!.stacks, 0);
    assert.equal(st.damageTakenBonus(a), 0.15);
    run(st, 0.6);                             // 5.1 秒
    assert.equal(st.damageTakenBonus(a), 0);
    st.destroy();
});

test("风蚀：燃烧跳伤也吃 +15%（resolver 收到 bonus 0.15）", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    const bonuses: number[] = [];
    st.resolver = (_t, mul, _e, bonus) => { bonuses.push(bonus); return Math.round(mul * 100 * (1 + bonus)); };
    st.onElementHit(a, "wind", 3);            // 风蚀
    st.applyBurn(a, "fire");                  // 直接点燃（不触发反应）
    run(st, 1.01);
    assert.deepEqual(bonuses, [0.15]);
    assert.equal(log[0].amount, 23);          // 0.2 × 100 × 1.15 = 23
    st.destroy();
});

test("风蚀：CombatRules.resolveElemental 把 +15% 算进伤害（1 级主角攻击 20，狼弱火）", () => {
    const monsters = { hurtPlayer: null as any, defender: null as any };
    const shooter = { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } };
    const r = new CombatRules({ invulnerable: false, hurt() { }, incomingHit() { } }, monsters, shooter, () => playerStats(1, { atk: 5, hp: 1, def: 1 }));
    try {
        const stats = { level: 1, def: 0 };
        const plain = { id: 1, pos: { x: 0, z: 0 }, dead: false, stats, def: {} };
        const wolf = { id: 2, pos: { x: 0, z: 0 }, dead: false, stats, def: UNIT_DEFS.wolf };
        const imp = { id: 3, pos: { x: 0, z: 0 }, dead: false, stats, def: UNIT_DEFS.imp };
        // 1 级攻击 20 × 装备 5 = 100；skillMul 1
        assert.equal(r.resolveElemental(plain, 1, "fire", 0), 100);
        assert.equal(r.resolveElemental(plain, 1, "fire", 0.15), 115);      // 风蚀
        assert.equal(r.resolveElemental(wolf, 1, "fire", 0), 130);          // 弱点 ×1.3
        assert.equal(r.resolveElemental(imp, 1, "fire", 0), 50);            // 亲和 ×0.5
        assert.equal(r.resolveElemental(plain, 0.2, "fire", 0), 20);        // 燃烧一跳 20%
    } finally { r.destroy(); }
});

test("附带伤害：不暴击、不浮动，1000 次每次都相同（即使暴击率拉满）", () => {
    const monsters = { hurtPlayer: null as any, defender: null as any };
    const shooter = { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } };
    // 暴击率拉到 1、暴击伤害 ×5：如果附带伤害会掷暴击，结果会在 20 和 100 之间跳
    const r = new CombatRules({ invulnerable: false, hurt() { }, incomingHit() { } }, monsters, shooter,
        () => ({ ...playerStats(1, { atk: 5, hp: 1, def: 1 }), critRate: 1, critDmg: 5 }));
    try {
        const t = { id: 1, pos: { x: 0, z: 0 }, dead: false, stats: { level: 1, def: 0 }, def: {} };
        for (let i = 0; i < 1000; i++) assert.equal(r.resolveElemental(t, 0.2, "fire", 0), 20);
    } finally { r.destroy(); }
});

// ---------------- 焚身 ----------------

test("焚身：叠满火 3 层燃烧 ×2（每跳 40%），向 4 米内的其他怪扩散一次", () => {
    const a = mon(1, 0), b = mon(2, 3), c = mon(3, 0, 3.9), far = mon(4, 4.5);
    const { st, log } = rig(a, b, c, far);
    st.onElementHit(a, "fire", 3);
    assert.equal(st.stateOf(a)!.fullElement, "fire");
    assert.ok(st.stateOf(b)!.burnLeft > 0, "3 米的被点燃");
    assert.ok(st.stateOf(c)!.burnLeft > 0, "3.9 米的被点燃");
    assert.equal(st.stateOf(far), null, "4.5 米的不扩散");
    // 扩散只给燃烧，不给层数、不进焚身 → 不会连锁
    assert.equal(st.stateOf(b)!.stacks, 0);
    assert.equal(st.stateOf(b)!.fullLeft, 0);
    run(st, 1.01);
    const byId = (id: number) => log.filter(d => d.id === id).map(d => d.amount);
    assert.deepEqual(byId(1), [40]);          // 0.2 × 2 × 100
    assert.deepEqual(byId(2), [20]);          // 普通燃烧
    assert.deepEqual(byId(3), [20]);
    assert.deepEqual(byId(4), []);
    st.destroy();
});

test("焚身：扩散最多 4 只，点燃的是最近的 4 只（4 米内有 6 只其他怪）", () => {
    // 主目标在原点；6 只其他怪按距离递增放：0.5、1、1.5、2、2.5、3.5 米，都在 4 米内
    const a = mon(1, 0);
    const b1 = mon(2, 0.5), b2 = mon(3, 1), b3 = mon(4, 1.5), b4 = mon(5, 2), b5 = mon(6, 2.5), b6 = mon(7, 3.5);
    const { st } = rig(a, b1, b2, b3, b4, b5, b6);
    st.onElementHit(a, "fire", 3);            // 焚身，扩散
    const burning = (m: any) => (st.stateOf(m)?.burnLeft ?? 0) > 0;
    // 最近的 4 只（0.5、1、1.5、2）被点燃，第 5、6 近（2.5、3.5）没有
    assert.deepEqual([b1, b2, b3, b4, b5, b6].map(burning), [true, true, true, true, false, false]);
    st.destroy();
});

test("焚身：焚身期间再被火命中只刷新，不再扩散；被扩散的怪不会再扩散", () => {
    const a = mon(1, 0), b = mon(2, 3), c = mon(3, 6);   // c 离 a 6 米、离 b 3 米
    const { st } = rig(a, b, c);
    st.onElementHit(a, "fire", 3);
    assert.equal(st.stateOf(c), null, "c 不在 a 的 4 米内");
    run(st, 0.5);
    st.onElementHit(a, "fire", 3);            // 焚身中刷新
    st.onElementHit(a, "fire", 1);
    run(st, 2);
    assert.equal(st.stateOf(c), null, "b 只有燃烧，不会把火传给 c");
    assert.ok(st.stateOf(a)!.fullLeft > 0);
    st.destroy();
});

test("焚身：持续 3 秒，结束后燃烧恢复 ×1", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "fire", 3);
    run(st, 3.05);
    assert.equal(st.stateOf(a)?.fullLeft ?? 0, 0);
    st.destroy();
});

// ---------------- 火旋 ----------------

test("火旋：带风的目标被火箭命中，消耗风和火的状态，3 米内 160% 火伤并点燃", () => {
    const a = mon(1, 0), b = mon(2, 2), far = mon(3, 5);
    const { st, log } = rig(a, b, far);
    st.onElementHit(a, "wind", 3);            // 3 层 + 风蚀
    assert.equal(st.damageTakenBonus(a), 0.15);
    st.onElementHit(a, "fire", 1);
    const s = st.stateOf(a)!;
    assert.equal(s.stacks, 0, "层数被消耗");
    assert.equal(s.element, "none");
    assert.equal(s.fullLeft, 0, "风蚀被消耗");
    assert.equal(st.damageTakenBonus(a), 0);
    // 范围伤害：a 和 b（2 米）各一次，5 米外的不受影响；elementStacks = 0
    assert.deepEqual(log.map(d => [d.id, d.amount, d.element, d.stacks]).sort(), [[1, 160, "fire", 0], [2, 160, "fire", 0]].sort());
    assert.ok(st.stateOf(a)!.burnLeft > 0 && st.stateOf(b)!.burnLeft > 0, "范围内的都被点燃");
    assert.equal(st.stateOf(far), null);
    st.destroy();
});

test("火旋：带火的目标被风箭命中也触发，火的燃烧和焚身都被消耗（之后只有火旋点上的燃烧）", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "fire", 3);            // 焚身
    st.onElementHit(a, "wind", 1);
    const s = st.stateOf(a)!;
    assert.equal(s.stacks, 0);
    assert.equal(s.fullLeft, 0, "焚身被消耗");
    assert.equal(log.length, 1);
    assert.equal(log[0].amount, 160);
    run(st, 1.01);
    assert.equal(log[1].amount, 20, "新的燃烧是普通 20%，不再 ×2");
    st.destroy();
});

test("火旋：只有燃烧没有层数的目标（被扩散点燃）被风命中不触发，正常叠风", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.applyBurn(a, "fire");
    st.onElementHit(a, "wind", 1);
    assert.equal(log.length, 0);
    assert.equal(st.stateOf(a)!.element, "wind");
    assert.equal(st.stateOf(a)!.stacks, 1);
    st.destroy();
});

test("onHit：只处理带元素、elementStacks ≠ 0 的命中；不填 elementStacks 按 1 层", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    const h: HitInfo = { amount: 1, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 } };
    st.onHit(a, h);
    assert.equal(st.stateOf(a), null);
    h.element = "wind";
    st.onHit(a, h);
    assert.equal(st.stateOf(a)!.stacks, 1);
    h.elementStacks = 0;
    st.onHit(a, h);
    assert.equal(st.stateOf(a)!.stacks, 1, "附带伤害不叠层");
    h.elementStacks = 3;
    st.onHit(a, h);
    assert.equal(st.stateOf(a)!.stacks, 3);
    st.destroy();
});

test("wrap：先交给原来的 damage 扣血，再叠层；targets 原样转发", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    const order: string[] = [];
    const src = { targets: [a], damage: () => { order.push("damage:" + (st.stateOf(a)?.stacks ?? 0)); } };
    const w = st.wrap(src);
    assert.equal(w.targets, src.targets);
    w.damage(a, 5, { amount: 5, crit: false, heavy: true, charged: true, dir: { x: 1, z: 0 }, element: "fire", elementStacks: 3 });
    assert.deepEqual(order, ["damage:0"]);
    assert.equal(st.stateOf(a)!.stacks, 3);
    st.destroy();
});

test("这一箭打死目标：不叠层、不扩散（满蓄火箭，死目标周围有怪）", () => {
    const a = mon(1, 0), b = mon(2, 2), c = mon(3, 3);   // b、c 都在 a 的 4 米内
    const { st } = rig(a, b, c);
    // wrap 的 source.damage 把目标打死（扣血后 dead = true），再叠层
    const src = { targets: [a, b, c], damage: (t: any) => { t.dead = true; } };
    const w = st.wrap(src);
    w.damage(a, 999, { amount: 999, crit: false, heavy: true, charged: true, dir: { x: 0, z: 0 }, element: "fire", elementStacks: 3 });
    assert.equal(st.stateOf(a), null, "死目标不开状态");
    assert.equal(st.stateOf(b), null, "不从死目标的位置扩散");
    assert.equal(st.stateOf(c), null);
    assert.equal(st.count, 0);
    st.destroy();
});

test("这一箭打死带风层的目标：反应照常触发，只打活着的邻居", () => {
    const a = mon(1, 0), b = mon(2, 2), dead2 = mon(3, 1);
    const { st, log } = rig(a, b, dead2);
    st.onElementHit(a, "wind", 3);            // a 带风 3 层 + 风蚀
    dead2.dead = true;                         // 1 米处已经有一具尸体
    // 火箭打死 a（扣血后 dead），但 a 身上有风层 → 触发火旋
    const src = { targets: [a, b, dead2], damage: (t: any) => { t.dead = true; } };
    const w = st.wrap(src);
    log.length = 0;
    w.damage(a, 999, { amount: 999, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 }, element: "fire", elementStacks: 1 });
    // 范围伤害只打活着的 b（2 米内），已死的 a 和 dead2 都不受伤、不点燃
    assert.deepEqual(log.map(d => [d.id, d.amount]), [[2, 160]]);
    assert.ok(st.stateOf(b)!.burnLeft > 0, "活着的邻居被点燃");
    st.update(0);                              // dt=0 只做 compact：回收死目标残留的空状态
    assert.equal(st.stateOf(a), null, "死目标不留状态");
    st.destroy();
});

// ---------------- 抗性 ----------------

test("抗性：亲和 ×0.5、弱点 ×1.3、其他和无元素 ×1；怪物表按设计 09 §3", () => {
    assert.equal(AFFINITY_MUL, 0.5);
    assert.equal(WEAKNESS_MUL, 1.3);
    assert.equal(resistMul(UNIT_DEFS.imp, "fire"), 0.5);      // 小恶魔亲火
    assert.equal(resistMul(UNIT_DEFS.imp, "ice"), 1.3);       // 弱冰
    assert.equal(resistMul(UNIT_DEFS.wolf, "fire"), 1.3);     // 狼弱火
    assert.equal(resistMul(UNIT_DEFS.wolf, "wind"), 1);
    assert.equal(resistMul(UNIT_DEFS.slime, "fire"), 1);
    assert.equal(resistMul(UNIT_DEFS.imp, "none"), 1);
    assert.equal(resistMul(undefined, "fire"), 1);
});

// ---------------- Q 键切换 ----------------

test("Q 键：无 → 风 → 火 → 无；跳过未解锁的元素", () => {
    const all = DEFAULT_UNLOCKED_ELEMENTS;
    assert.ok(all.has("wind") && all.has("fire"), "默认风、火都解锁");
    assert.equal(nextElement("none", all), "wind");
    assert.equal(nextElement("wind", all), "fire");
    assert.equal(nextElement("fire", all), "none");
    const fireOnly = new Set(["fire"]);
    assert.equal(nextElement("none", fireOnly), "fire");
    assert.equal(nextElement("fire", fireOnly), "none");
    const none = new Set<string>();
    assert.equal(nextElement("none", none), "none");
    assert.equal(nextElement("earth", all), "none", "不在顺序里的从头找");
    assert.equal(nextElement("bogus", new Set(["bogus"])), "none", "没有数据的元素即使在集合里也跳过");
    // 冰、雷（5.9 首杀解锁，批次 C 接线进循环）
    const iceListed = new Set(["ice"]);
    assert.equal(nextElement("none", iceListed), "ice", "冰解锁后进 Q 键循环");
    const four = new Set(["wind", "fire", "ice", "thunder"]);
    assert.equal(nextElement("fire", four), "ice");
    assert.equal(nextElement("ice", four), "thunder");
    assert.equal(nextElement("thunder", four), "none");
    assert.equal(nextElement("fire", all), "none", "冰、雷没解锁时火之后回到无");
});

test("PlayerCombat.cycleElement / refreshElement：按 unlocked 跳过，收回时退回无元素", async () => {
    const { PlayerCombat } = await withLaya(() => import("../../src/game/combat/PlayerCombat.ts"));
    const pc: any = Object.create(PlayerCombat.prototype);
    const changed: string[] = [];
    pc._element = "none";
    pc.unlocked = new Set(["fire"]);
    pc.onElementChanged = (id: string) => changed.push(id);
    assert.equal(pc.cycleElement(), "fire");
    assert.equal(pc.element, "fire");
    assert.equal(pc.cycleElement(), "none");
    pc.unlocked = new Set<string>();
    assert.equal(pc.cycleElement(), "none");
    pc._element = "wind";
    pc.refreshElement();
    assert.equal(pc.element, "none");
    assert.deepEqual(changed, ["fire", "none", "none"]);
});

// ---------------- 表现接线 ----------------

test("风箭击退 +1 米：普通命中 0.3 → 1.3 米；附带伤害不击退", () => {
    assert.equal(knockbackBonus("wind"), 1);
    assert.equal(knockbackBonus("fire"), 0);
    const fb = new HitFeedback({ time: new TimeScale(), camera: { shake() { } } });
    const dists: number[] = [];
    const elems: (string | undefined)[] = [];
    fb.findReactor = () => ({ flash() { }, knockback: (_x, _z, d) => { dists.push(d); } });
    fb.onDamage = (_x, _z, _d, _t, _k, _key, el) => { elems.push(el); };
    try {
        events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 5, id: 1, dir: { x: 1, z: 0 } } as any);
        events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 5, id: 1, dir: { x: 1, z: 0 }, element: "wind" } as any);
        events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 5, id: 1, dir: { x: 1, z: 0 }, element: "fire" } as any);
        // 燃烧跳伤（elementStacks = 0）：不击退，伤害数字照常
        events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 4, id: 1, element: "fire", elementStacks: 0 } as any);
    } finally { fb.destroy(); }
    assert.equal(dists.length, 3);
    near(dists[0], 0.3, 1e-9);
    near(dists[1], 1.3, 1e-9);
    near(dists[2], 0.3, 1e-9);
    assert.deepEqual(elems, [undefined, "wind", "fire", "fire"], "元素交给伤害数字取色");
});

// ---------------- ShotInfo → HitInfo ----------------

const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});
class FakeV3 {
    constructor(public x = 0, public y = 0, public z = 0) { }
    setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }
}
/** 假 Laya 全局（Vector3 能读写）；用完恢复 */
async function withLaya<T>(fn: () => Promise<T> | T): Promise<T> {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = new Proxy(LAYA_STUB, { get: (t, k) => (k === "Vector3" ? FakeV3 : t[k]) });
    quality.set("high");
    try { return await fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
}
/** 全是草地、都能走 */
class Flat extends NavGrid {
    walkable() { return true; }
    kind() { return 0; }
}

test("ArrowManager：ShotInfo 的 element、elementStacks 原样带到 HitInfo；不传 shot 时为无元素 1 层", async () => {
    await withLaya(async () => {
        const { ArrowManager, ParticlePool } = await import("../../src/world/Projectiles.ts");
        const tx = 6, tz = 0, cy = groundY(tx, tz) + 0.8;
        const target = { pos: { x: tx, z: tz }, centerY: cy, dead: false, def: { size: 1 }, id: 7, hitRadius: 1 };
        const hits: { element?: string; stacks?: number }[] = [];
        const src = { targets: [target], damage: (_t: any, _a: number, h?: HitInfo) => { hits.push({ element: h?.element, stacks: h?.elementStacks }); } };
        const arrows = new ArrowManager(LAYA_STUB, new Flat(), src, new ParticlePool(LAYA_STUB, LAYA_STUB));
        const from = new FakeV3(0, groundY(0, 0) + 1.4, 0) as any;
        const shoot = (shot?: any) => {
            const before = hits.length;
            arrows.fire(from, tx, cy, tz, target, shot);
            for (let i = 0; i < 300 && hits.length === before; i++) arrows.update(DT);
        };
        shoot({ charge: 1, perfect: false, pierce: 0, skillMul: 4, heavy: true, charged: true, crit: false, element: "fire", elementStacks: 3 });
        shoot({ charge: 0, perfect: false, pierce: 0, skillMul: 1, element: "wind", elementStacks: 1 });
        shoot();
        assert.deepEqual(hits, [{ element: "fire", stacks: 3 }, { element: "wind", stacks: 1 }, { element: "none", stacks: 1 }]);
    });
});

test("焚身扩散跳过矿脉箭靶（kind resource_ore，规划者补，4.3 第 2 次复核建议 1）：不点燃、不占 4 只的名额", () => {
    const a = mon(1, 0);
    const ore: any = mon(2, 0.3); ore.kind = "resource_ore";
    const b1 = mon(3, 0.5), b2 = mon(4, 1), b3 = mon(5, 1.5), b4 = mon(6, 2);
    const { st } = rig(a, ore, b1, b2, b3, b4);
    st.onElementHit(a, "fire", 3);
    const burning = (m: any) => (st.stateOf(m)?.burnLeft ?? 0) > 0;
    assert.equal(burning(ore), false, "矿脉不被点燃");
    assert.deepEqual([b1, b2, b3, b4].map(burning), [true, true, true, true], "4 只怪都点燃（矿脉没占名额）");
    st.destroy();
});
