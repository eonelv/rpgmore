/**
 * 任务 5.8 的单元测试：data/Units.ts 的 12 种新怪物（设计 09 §3）和 game/actors/behaviors 的行为插件。
 * 设计数值用字面量断言（计划修订 #51）。插件用真 MonsterBrain + 普通对象当 mods 测，不依赖 Laya。
 */
import { test, assert, near } from "./run.ts";
import { ElementStatus } from "../../src/game/combat/Status.ts";
import {
    AMBUSH_CHARGE_REVEAL_RANGE, AMBUSH_REVEAL_RANGE, AMBUSH_WAKE_TIME, DIVE_HEIGHT, DRAG_DISTANCE, FLY_HEIGHT,
    POLLEN_FOV_MUL, ROOT_COOLDOWN, ROOT_DURATION, SPORE_RADIUS, UNIT_DEFS, behaviorIds, spawnAllowed,
} from "../../src/data/Units.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { CHARGE_START_RANGE } from "../../src/data/Monsters.ts";
import { MonsterBrain } from "../../src/game/actors/MonsterBrain.ts";
import type { BehaviorHost } from "../../src/game/actors/MonsterBrain.ts";
import {
    AmbushBehavior, ClimbBehavior, CompositeBehavior, DayHiddenBehavior, DragBehavior, FlyBehavior, PollenBehavior,
    RootBehavior, SporeBehavior, SwimBehavior, WetSpitBehavior, canBeHit, createBehavior, flyHeight,
} from "../../src/game/actors/behaviors/Behaviors.ts";

/** 随机数固定 0.5：冷却不浮动 */
const HALF = () => 0.5;

/** 全默认 mods（和 Monster 的默认值一致） */
function mods() {
    return {
        speedMul: 1, atkSpeedMul: 1, atkMul: 1, rooted: 0, hidden: false, revealedBy: 0,
        shield: 0, elementImmune: "", controlImmune: false, abilities: 0,
    };
}

/** 按种类建宿主：真 MonsterBrain，位置在原点 */
function host(kind: string): BehaviorHost {
    return { brain: new MonsterBrain(UNIT_DEFS[kind], HALF), mods: mods(), pos: { x: 0, z: 0 } };
}

// ───────── 数值 ─────────

test("12 种新怪物都在 UNIT_DEFS，生命、攻击、元素照设计 09 §3", () => {
    // [生命, 攻击, 亲和, 弱点]
    const want: Record<string, [number, number, string | undefined, string | undefined]> = {
        frog: [0.8, 0.9, "ice", "thunder"],
        reedWraith: [1.0, 1.3, "wind", "fire"],
        drowned: [1.2, 1.4, "ice", "thunder"],
        mistWolf: [0.9, 1.1, "wind", "fire"],
        mushroom: [1.0, 0.8, undefined, "fire"],
        vine: [1.5, 0.7, undefined, "fire"],
        flowerSprite: [0.8, 1.0, "wind", "ice"],
        mandrill: [1.2, 1.2, undefined, "thunder"],
        ghost: [1.0, 1.0, "ice", "thunder"],
        snowWolf: [1.0, 1.1, "ice", "fire"],
        eagle: [0.7, 1.3, "wind", "thunder"],
        thunderBird: [1.2, 1.5, "thunder", "ice"],
    };
    assert.equal(Object.keys(want).length, 12);
    for (const k of Object.keys(want)) {
        const d = UNIT_DEFS[k];
        assert.ok(d, `${k} 不在 UNIT_DEFS`);
        assert.deepEqual([d.hpMul, d.atkMul, d.affinity, d.weakness], want[k], k);
        assert.equal(d.xpMul, 1, `${k}.xpMul`);
    }
});

test("新怪物字面量快照：水鬼、雷鸟、山魈", () => {
    assert.deepEqual(UNIT_DEFS.drowned, {
        name: "水鬼", color: [0.25, 0.4, 0.45], chaseColor: [0.35, 0.6, 0.7], speed: 4, aggro: 16, leash: 28, size: 1.1,
        hpMul: 1.2, atkMul: 1.4, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "ice", weakness: "thunder",
        behavior: "ambush+swim+drag", canSwim: true, spawnCondition: "night",
    });
    assert.deepEqual(UNIT_DEFS.thunderBird, {
        name: "雷鸟", color: [0.45, 0.5, 0.75], chaseColor: [0.7, 0.75, 1], speed: 7.5, aggro: 24, leash: 42, size: 0.9,
        hpMul: 1.2, atkMul: 1.5, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, affinity: "thunder", weakness: "ice",
        behavior: "fly", spawnCondition: "thunderstorm",
    });
    assert.deepEqual(UNIT_DEFS.mandrill, {
        name: "山魈", color: [0.55, 0.35, 0.25], chaseColor: [0.8, 0.4, 0.2], speed: 5.5, aggro: 18, leash: 34, size: 1.15,
        hpMul: 1.2, atkMul: 1.2, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, weakness: "thunder",
        behavior: "climb", canClimb: true,
    });
});

test("行为分配：每种新怪的 behavior 字段", () => {
    const want: Record<string, string[]> = {
        frog: ["swim", "wetSpit"], reedWraith: ["ambush"], drowned: ["ambush", "swim", "drag"], mistWolf: ["ambush"],
        mushroom: ["spore"], vine: ["root"], flowerSprite: ["pollen"], mandrill: ["climb"], ghost: ["dayHidden"],
        snowWolf: [], eagle: ["fly"], thunderBird: ["fly"],
    };
    for (const k of Object.keys(want)) assert.deepEqual(behaviorIds(UNIT_DEFS[k].behavior), want[k], k);
    assert.deepEqual(behaviorIds("swim+nope"), ["swim"]);
    assert.deepEqual(behaviorIds(undefined), []);
});

test("回归：现有 7 种怪物的数值没变（幽灵只多了 behavior）", () => {
    assert.deepEqual(UNIT_DEFS.imp, { name: "小恶魔（野外随机）", color: [0.85, 0.25, 0.2], chaseColor: [1, 0.05, 0.6], speed: 4, aggro: 18, leash: 32, size: 1, hpMul: 0.7, atkMul: 0.9, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.4, affinity: "fire", weakness: "ice" });
    assert.deepEqual(UNIT_DEFS.wolf, { name: "狼", color: [0.55, 0.55, 0.58], chaseColor: [0.85, 0.3, 0.3], speed: 6, aggro: 20, leash: 36, size: 0.8, hpMul: 0.8, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 2.8, weakness: "fire" });
    assert.deepEqual(UNIT_DEFS.slime, { name: "史莱姆", color: [0.3, 0.85, 0.4], chaseColor: [0.6, 1, 0.2], speed: 3, aggro: 10, leash: 20, size: 0.9, hpMul: 0.6, atkMul: 0.6, xpMul: 1, attacks: ["bite"], throwRange: 9, throwCd: 3.2, affinity: "ice", weakness: "thunder" });
    assert.deepEqual(UNIT_DEFS.ghost, { name: "幽灵", color: [0.8, 0.8, 1.0], chaseColor: [0.6, 0.4, 1.0], speed: 5, aggro: 25, leash: 40, size: 1.2, hpMul: 1.0, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 16, throwCd: 2, affinity: "ice", weakness: "thunder", behavior: "dayHidden" });
    assert.deepEqual(UNIT_DEFS.boar, { name: "野猪", color: [0.45, 0.3, 0.2], chaseColor: [0.75, 0.25, 0.12], speed: 5, aggro: 16, leash: 30, size: 1.1, hpMul: 1.3, atkMul: 1.2, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, weakness: "wind" });
    assert.deepEqual(UNIT_DEFS.monkey, { name: "林猴", color: [0.62, 0.45, 0.26], chaseColor: [0.9, 0.55, 0.2], speed: 5, aggro: 18, leash: 32, size: 0.7, hpMul: 0.6, atkMul: 0.8, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.6, affinity: "wind", weakness: "fire" });
    assert.deepEqual(UNIT_DEFS.mapleSprite, { name: "枫叶精", color: [0.9, 0.35, 0.1], chaseColor: [1, 0.6, 0.1], speed: 4.5, aggro: 16, leash: 30, size: 0.6, hpMul: 0.5, atkMul: 2.0, xpMul: 1, attacks: ["explode"], throwRange: 10, throwCd: 3, affinity: "fire", weakness: "ice" });
    assert.equal(Object.keys(UNIT_DEFS).length, 18);
});

test("出现条件：水鬼只在夜晚，雷鸟只在雷暴，其余总是", () => {
    assert.equal(spawnAllowed(UNIT_DEFS.drowned.spawnCondition, false, true), false);
    assert.equal(spawnAllowed(UNIT_DEFS.drowned.spawnCondition, true, false), true);
    assert.equal(spawnAllowed(UNIT_DEFS.thunderBird.spawnCondition, true, false), false);
    assert.equal(spawnAllowed(UNIT_DEFS.thunderBird.spawnCondition, false, true), true);
    assert.equal(spawnAllowed(UNIT_DEFS.frog.spawnCondition, false, false), true);
    assert.equal(spawnAllowed(null, false, false), true);
});

// ───────── 插件 ─────────

test("游泳：水蛙、水鬼的可走掩码带 swim；攀爬：山魈带 climb", () => {
    assert.equal(ABILITY_BITS.swim, 4);
    assert.equal(ABILITY_BITS.climb, 16);
    for (const k of ["frog", "drowned"]) {
        const h = host(k);
        createBehavior(UNIT_DEFS[k])!.update!(h, 0.1, 50);
        assert.equal(h.mods.abilities & ABILITY_BITS.swim, ABILITY_BITS.swim, k);
        assert.equal(UNIT_DEFS[k].canSwim, true, k);
    }
    const m = host("mandrill");
    const p = createBehavior(UNIT_DEFS.mandrill)!;
    assert.ok(p instanceof ClimbBehavior);
    p.update!(m, 0.1, 50);
    assert.equal(m.mods.abilities, 16);
    // 叠加不清掉别的位
    const s = host("frog");
    s.mods.abilities = ABILITY_BITS.climb;
    new SwimBehavior().update(s);
    assert.equal(s.mods.abilities, 20);
});

test("潜伏：远处藏着不动，靠近 4 米现身，6 秒后重新潜伏；挨打惊醒不吃伤害", () => {
    assert.equal(AMBUSH_REVEAL_RANGE, 4);
    assert.equal(AMBUSH_WAKE_TIME, 6);
    const h = host("reedWraith");
    const a = new AmbushBehavior();
    a.update(h, 0.1, 10);
    assert.equal(h.mods.hidden, true);
    assert.ok(h.mods.rooted > 0, "藏着用定身表达不动");
    assert.equal(h.mods.speedMul, 1, "不碰 speedMul");
    h.mods.rooted = 0;   // Monster.update 按 dt 递减，这里手动走完
    a.update(h, 0.1, 3.9);
    assert.equal(h.mods.hidden, false);
    assert.equal(h.mods.rooted, 0, "现身后不再续定身");
    assert.equal(h.mods.speedMul, 1);
    a.update(h, 5.9, 10);
    assert.equal(h.mods.hidden, false);
    a.update(h, 0.2, 10);
    assert.equal(h.mods.hidden, true);
    assert.equal(a.onHit(h), false);
    assert.equal(h.mods.hidden, false);
    assert.equal(h.mods.speedMul, 1);
});

test("潜伏（批次 B 复核）：不写 speedMul——迅捷精英的 1.4 保留；藏着时被减速，现身、减速结束后移速恢复（不卡在 0）", () => {
    const h = host("mistWolf");
    h.mods.speedMul = 1.4;
    const a = new AmbushBehavior();
    a.update(h, 0.1, 30);
    assert.equal(h.mods.speedMul, 1.4);
    a.update(h, 0.1, 3);
    assert.equal(h.mods.speedMul, 1.4);
    // 和 Status 的减速一起：藏着时霜风减速 40% 3 秒
    const m: any = { id: 7, pos: { x: 0, z: 0 }, dead: false, mods: h.mods };
    const st = new ElementStatus({ targets: [m], damage() { } });
    const b = new AmbushBehavior();
    h.mods.speedMul = 1;
    b.update(h, 0.1, 30);
    st.slowFor(m, 0.4, 3);
    near(h.mods.speedMul, 0.6, 1e-9);
    // 顺序同 Monster.update：先 behavior.update，再按 dt 递减 rooted
    for (let i = 0; i < 60 * 10; i++) { b.update(h, 1 / 60, 3); st.update(1 / 60); h.mods.rooted = Math.max(0, h.mods.rooted - 1 / 60); }
    assert.equal(h.mods.hidden, false);
    assert.equal(h.mods.speedMul, 1);
    assert.equal(h.mods.rooted, 0, "现身约 0.1 秒后能重新走动");
    st.destroy();
});

test("潜伏（批次 B 第 3 次复核建议 1）：藏着时被冻结 1.5 秒，定身不被 0.1 截短；现身后按冻结剩余时间递减到 0", () => {
    const h = host("mistWolf");
    const a = new AmbushBehavior();
    a.update(h, 0.1, 30);
    assert.equal(h.mods.hidden, true);
    h.mods.rooted = 1.5;   // 冻结写入的定身
    a.update(h, 1 / 60, 30);
    assert.equal(h.mods.rooted, 1.5, "潜伏只往大写");
    for (let i = 0; i < 30; i++) { a.update(h, 1 / 60, 3); h.mods.rooted = Math.max(0, h.mods.rooted - 1 / 60); }
    assert.equal(h.mods.hidden, false);
    near(h.mods.rooted, 1.0, 1e-6);
    for (let i = 0; i < 70; i++) { a.update(h, 1 / 60, 3); h.mods.rooted = Math.max(0, h.mods.rooted - 1 / 60); }
    assert.equal(h.mods.rooted, 0);
});

test("潜伏：会冲锋的雾狼现形距离 12 米，大于冲锋起手 10 米", () => {
    assert.equal(CHARGE_START_RANGE, 10);
    assert.equal(AMBUSH_CHARGE_REVEAL_RANGE, 12);
    const wolf = createBehavior(UNIT_DEFS.mistWolf) as AmbushBehavior;
    assert.equal(wolf.revealRange, 12);
    const reed = createBehavior(UNIT_DEFS.reedWraith) as AmbushBehavior;
    assert.equal(reed.revealRange, 4);
});

test("白天隐身：revealedBy 是灵视位；白天没灵视隐身，开灵视或夜晚现身", () => {
    assert.equal(ABILITY_BITS.spiritSight, 32);
    let sight = false;
    let day = true;
    const h = host("ghost");
    const p = createBehavior(UNIT_DEFS.ghost, { spiritSightOn: () => sight, isDay: () => day });
    assert.ok(p instanceof DayHiddenBehavior);
    p!.update!(h, 0.1, 30);
    assert.equal(h.mods.revealedBy, 32);
    assert.equal(h.mods.hidden, true);
    sight = true;
    p!.update!(h, 0.1, 30);
    assert.equal(h.mods.hidden, false);
    sight = false;
    day = false;
    p!.update!(h, 0.1, 30);
    assert.equal(h.mods.hidden, false);
    assert.equal(h.mods.revealedBy, 32);
});

test("飞行：平时 8 米打不着，俯冲前摇和冲刺时降到 1.2 米可打", () => {
    assert.equal(FLY_HEIGHT, 8);
    assert.equal(DIVE_HEIGHT, 1.2);
    const h = host("eagle");
    const p = createBehavior(UNIT_DEFS.eagle)!;
    assert.ok(p instanceof FlyBehavior);
    p.update!(h, 0.1, 20);
    assert.equal(canBeHit(p, h), false);
    assert.equal(flyHeight(p), 8);
    // 真大脑：进入冲锋起手距离开始前摇
    assert.equal(h.brain.tick(0.016, 8, true), "chargeStart");
    p.update!(h, 0.016, 8);
    assert.equal(canBeHit(p, h), true);
    assert.equal(flyHeight(p), 1.2);
    // 没有飞行插件的怪总能打
    const w = host("wolf");
    assert.equal(canBeHit(null, w), true);
    assert.equal(flyHeight(null), 0);
});

test("定身：藤蔓怪扑咬起手时定主角 2 秒（回调），8 秒冷却；没注入回调写 mods.rooted", () => {
    assert.equal(ROOT_DURATION, 2);
    assert.equal(ROOT_COOLDOWN, 8);
    const calls: number[] = [];
    const h = host("vine");
    const p = createBehavior(UNIT_DEFS.vine, { rootPlayer: t => calls.push(t) })!;
    assert.ok(p instanceof RootBehavior);
    p.update!(h, 0.1, 1.5);
    assert.deepEqual(calls, []);   // 还没起手
    assert.equal(h.brain.tick(0.016, 1.5, true), "biteStart");
    p.update!(h, 0.016, 1.5);
    assert.deepEqual(calls, [2]);
    assert.equal(h.mods.rooted, 0);   // 定的是主角，不是自己
    p.update!(h, 0.016, 1.5);
    assert.deepEqual(calls, [2]);   // 冷却中
    // 没注入回调：写宿主的 mods.rooted
    const h2 = host("vine");
    const r = new RootBehavior();
    h2.brain.tick(0.016, 1.5, true);
    r.update(h2, 0.016, 1.5);
    assert.equal(h2.mods.rooted, 2);
});

test("拖拽：水鬼扑咬起手时把主角朝自己拉 2 米", () => {
    assert.equal(DRAG_DISTANCE, 2);
    const pulls: Array<[number, number]> = [];
    const h = host("drowned");
    const d = new DragBehavior({ playerPos: () => ({ x: 0, z: 1.5 }), pullPlayer: (x, z) => pulls.push([x, z]) });
    h.brain.tick(0.016, 1.5, true);
    d.update(h, 0.016);
    assert.deepEqual(pulls, [[0, -1.5]]);   // 距离只有 1.5 米，拉到身边为止
});

test("毒孢子：蘑菇人死亡时在原地留下 3 米毒孢子区", () => {
    assert.equal(SPORE_RADIUS, 3);
    const zones: unknown[] = [];
    const h = host("mushroom");
    h.pos.x = 5;
    h.pos.z = -2;
    const p = createBehavior(UNIT_DEFS.mushroom, { spawnSpore: z => zones.push(z) }) as SporeBehavior;
    p.onDeath(h);
    assert.deepEqual(p.lastSpore, { x: 5, z: -2, radius: 3, duration: 5, tick: 1, dmgMul: 0.5 });
    assert.equal(zones.length, 1);
});

test("花粉：花妖投石起手且主角在 2 米内时视野缩到 0.6 倍", () => {
    assert.equal(POLLEN_FOV_MUL, 0.6);
    const seen: number[] = [];
    const h = host("flowerSprite");
    const p = createBehavior(UNIT_DEFS.flowerSprite, { narrowVision: m => seen.push(m) }) as PollenBehavior;
    // 初始投石冷却 = throwCd × (0.5 + 0.5 × rand)，rand 固定 0.5 时是 0.75 倍，先走完
    h.brain.tick(3, 1.5, true);
    assert.equal(h.brain.attack, "throw");
    p.update(h, 0.016, 5);
    assert.deepEqual(seen, []);   // 太远
    p.update(h, 0.016, 1.5);
    assert.deepEqual(seen, [0.6]);
});

test("吐水弹：水蛙投石起手时给主角加湿；组合插件透传 update", () => {
    const wets: string[] = [];
    const h = host("frog");
    const p = createBehavior(UNIT_DEFS.frog, { markWet: m => wets.push(m) }) as CompositeBehavior;
    assert.ok(p instanceof CompositeBehavior);
    assert.ok(p.parts[1] instanceof WetSpitBehavior);
    h.brain.tick(3, 5, true);   // 走完初始投石冷却，进入前摇
    p.update(h, 0.016, 5);
    assert.deepEqual(wets, ["wet"]);
    assert.equal(h.mods.abilities & ABILITY_BITS.swim, 4);
});

test("组合：水鬼 = 潜伏 + 游泳 + 拖拽；挨打照常扣血；没行为的怪返回 null", () => {
    const p = createBehavior(UNIT_DEFS.drowned) as CompositeBehavior;
    assert.equal(p.parts.length, 3);
    const h = host("drowned");
    p.update(h, 0.1, 20);
    assert.equal(h.mods.hidden, true);
    assert.equal(p.onHit(h, 10), false);
    assert.equal(h.mods.hidden, false);
    assert.equal(p.fly, null);
    assert.equal(createBehavior(UNIT_DEFS.wolf), null);
    assert.equal(createBehavior(UNIT_DEFS.snowWolf), null);
});
