/**
 * 任务 3.6 的单元测试：首领状态机（game/actors/BossBrain.ts 的 BossBrain）、首杀和复活记录（BossRecords，存档 "bosses"）、
 * 火焰区域、安全区、首领属性和元素抗性、首领表（data/Bosses.ts），以及 BossController + MonsterManager.registerTarget 的接线。
 * 设计数值用字面量断言（计划修订 #51）：阶段 100%→60%→25%、切换无敌 2 秒、预警 1.0 秒、5 分钟后每 30 秒攻击 +20%、
 * 1 小时复活（设计 09 §5.1、§6），首领生命 ×40、攻击 ×2（设计 02 §3.1），亲和 ×0.5、弱点 ×1.3（设计 04 §2.3）。
 */
import { test, assert, near } from "./run.ts";
import {
    BOSSES, BOSS_ENRAGE_INTERVAL, BOSS_ENRAGE_START, BOSS_ENRAGE_STEP, BOSS_PHASE_INVULN, BOSS_PHASE_THRESHOLDS, BOSS_RESPAWN_SECONDS,
    BOSS_SAVE_KEY, BOSS_TELEGRAPH_TIME, BOSS_LAIR_RADIUS_MAX, BOSS_LAIR_RADIUS_MIN, BossDef, bossDef, enrageMul,
} from "../../src/data/Bosses.ts";
import { BossBrain, BossRecords, FireZones, bossStats, infernoHits, rollBossDrop, safeZones } from "../../src/game/actors/BossBrain.ts";
import { BossController } from "../../src/game/actors/BossController.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { monsterStats } from "../../src/game/combat/Stats.ts";
import { ElementStatus } from "../../src/game/combat/Status.ts";
import { resistMul } from "../../src/data/Elements.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { newDropResult } from "../../src/data/Drops.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { SaveManager } from "../../src/core/Save.ts";
import { SEED } from "../../src/world/WorldConfig.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";

const WOLF_KING = BOSSES.galeWolfKing;
const BURNER = BOSSES.mapleBurner;

/** 按秒推进 BossBrain（每次 dt 秒），返回期间出现过的事件 */
function run(b: BossBrain, seconds: number, dt = 0.1, canCast = true): string[] {
    const evs: string[] = [];
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) { const e = b.tick(dt, canCast); if (e !== "none") evs.push(e); }
    return evs;
}

// ---------------- 设计数值 ----------------

test("设计数值：阶段 100%→60%→25%、切换无敌 2 秒、预警 1.0 秒、5 分钟后每 30 秒 +20%、复活 1 小时、存档键 bosses", () => {
    assert.deepEqual(BOSS_PHASE_THRESHOLDS, [1, 0.6, 0.25]);
    assert.equal(BOSS_PHASE_INVULN, 2);
    assert.equal(BOSS_TELEGRAPH_TIME, 1.0);
    assert.equal(BOSS_ENRAGE_START, 300);
    assert.equal(BOSS_ENRAGE_INTERVAL, 30);
    assert.equal(BOSS_ENRAGE_STEP, 0.2);
    assert.equal(BOSS_RESPAWN_SECONDS, 3600);
    assert.equal(BOSS_SAVE_KEY, "bosses");
    assert.equal(BOSS_LAIR_RADIUS_MIN, 25);
    assert.equal(BOSS_LAIR_RADIUS_MAX, 40);
});

test("首领表：裂风狼王 6 级亲风弱火给风，焚枫者 12 级亲火弱冰给火；各 3 阶段，每阶段至少一种不同的攻击", () => {
    assert.equal(WOLF_KING.id, "galeWolfKing");
    assert.equal(WOLF_KING.name, "裂风狼王");
    assert.equal(WOLF_KING.level, 6);
    assert.equal(WOLF_KING.affinity, "wind");
    assert.equal(WOLF_KING.weakness, "fire");
    assert.equal(WOLF_KING.reward, "wind");
    assert.equal(BURNER.id, "mapleBurner");
    assert.equal(BURNER.name, "焚枫者");
    assert.equal(BURNER.level, 12);
    assert.equal(BURNER.affinity, "fire");
    assert.equal(BURNER.weakness, "ice");
    assert.equal(BURNER.reward, "fire");
    for (const d of [WOLF_KING, BURNER]) {
        assert.equal(d.phases.length, 3);
        assert.equal(d.respawn, 3600);
        assert.ok(d.lairRadius >= 25 && d.lairRadius <= 40);
        // body 的亲和弱点和表里的一致（伤害公式读 body）
        assert.equal(d.body.affinity, d.affinity);
        assert.equal(d.body.weakness, d.weakness);
        const kinds = d.phases.map(p => new Set(p.skills.map(id => d.skills[id].kind)));
        for (const p of d.phases) for (const id of p.skills) assert.ok(d.skills[id], `${d.id} 技能 ${id} 不在技能表里`);
        // 每个阶段都有一种前一阶段没有的攻击
        for (let i = 1; i < 3; i++) assert.ok([...kinds[i]].some(k => !kinds[i - 1].has(k)), `${d.id} 阶段 ${i + 1} 没有新攻击`);
        // 有伤害区的技能前摇都是 1.0 秒
        for (const id of Object.keys(d.skills)) assert.equal(d.skills[id].windup, 1.0);
    }
    // 设计 09 §5.2 的机制
    assert.deepEqual(WOLF_KING.phases.map(p => p.skills[0]), ["wk_pounce", "wk_summon", "wk_cyclone"]);
    assert.equal(WOLF_KING.skills.wk_summon.count, 4);
    assert.equal(WOLF_KING.skills.wk_summon.minion, "wolf");
    assert.equal(BURNER.skills.mb_inferno.safeCount, 3);
    assert.equal(BURNER.skills.mb_sprites.mode, "explode");
    assert.equal(bossDef("nope"), null);
});

test("首领生命 = 普通怪 × 40、攻击 = 普通怪 × 2（6 级 6535 / 66，12 级 8757 / 88；攻击取整）", () => {
    const k = bossStats(WOLF_KING), n = monsterStats({ hpMul: 1, atkMul: 1 }, 6);
    assert.equal(k.level, 6);
    assert.equal(k.maxHp, 6535);
    assert.equal(k.atk, 66);      // 65.856
    // 普通 163.364 取整为 163，首领先乘 40 再取整（6535），所以比值按未取整的普通生命算
    near(k.maxHp / 163.364, 40, 0.01);
    assert.equal(n.maxHp, 163);
    near(k.atk / n.atk, 2, 0.02);   // 各自取整：66 / 33
    const f = bossStats(BURNER), fn = monsterStats({ hpMul: 1, atkMul: 1 }, 12);
    assert.equal(fn.maxHp, 219);
    near(f.maxHp / 218.923, 40, 0.01);
    assert.equal(f.level, 12);
    assert.equal(f.maxHp, 8757);
    assert.equal(f.atk, 88);      // 88.254
    near(f.atk / fn.atk, 2, 0.02);  // 88 / 44
});

test("亲和、弱点的抗性倍数：狼王 风 ×0.5、火 ×1.3；焚枫者 火 ×0.5、冰 ×1.3；其他 ×1", () => {
    assert.equal(resistMul(WOLF_KING.body, "wind"), 0.5);
    assert.equal(resistMul(WOLF_KING.body, "fire"), 1.3);
    assert.equal(resistMul(WOLF_KING.body, "none"), 1);
    assert.equal(resistMul(BURNER.body, "fire"), 0.5);
    assert.equal(resistMul(BURNER.body, "ice"), 1.3);
    assert.equal(resistMul(BURNER.body, "wind"), 1);
});

// ---------------- 状态机 ----------------

test("待机时不受伤害；进入巢穴开战后才扣血", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    assert.equal(b.state, "idle");
    assert.equal(b.damage(100).dealt, 0);
    assert.equal(b.hp, 1000);
    assert.equal(b.engage(), true);
    assert.equal(b.engage(), false);          // 已经在打
    assert.equal(b.state, "fight");
    assert.equal(b.damage(100).dealt, 100);
    assert.equal(b.hp, 900);
});

test("阶段切换阈值：600 进入阶段 2，250 进入阶段 3；一次伤害只打到阈值", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    let r = b.damage(399);
    assert.equal(b.phase, 0);
    assert.equal(r.phaseChanged, false);
    assert.equal(b.hp, 601);
    r = b.damage(500);                          // 601 → 101，但停在 600
    assert.equal(r.phaseChanged, true);
    assert.equal(r.dealt, 1);
    assert.equal(b.hp, 600);
    assert.equal(b.phase, 1);
    assert.equal(b.state, "transition");
    run(b, 2.1);
    assert.equal(b.state, "fight");
    r = b.damage(349);
    assert.equal(b.phase, 1);
    assert.equal(b.hp, 251);
    r = b.damage(1000);
    assert.equal(b.hp, 250);
    assert.equal(b.phase, 2);
    assert.equal(r.phaseChanged, true);
    run(b, 2.1);
    r = b.damage(249);
    assert.equal(r.killed, false);
    assert.equal(b.hp, 1);
    r = b.damage(5);
    assert.equal(r.killed, true);
    assert.equal(r.dealt, 1);
    assert.equal(b.hp, 0);
    assert.equal(b.state, "dead");
    assert.equal(b.damage(5).dealt, 0);
});

test("阶段切换时无敌 2 秒：1.9 秒时伤害无效，2 秒后恢复并发 phaseStart", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    b.damage(400);
    assert.equal(b.invulnerable, true);
    run(b, 1.9);
    assert.equal(b.invulnerable, true);
    assert.equal(b.damage(50).dealt, 0);
    assert.equal(b.hp, 600);
    const evs = run(b, 0.1);
    assert.deepEqual(evs, ["phaseStart"]);
    assert.equal(b.invulnerable, false);
    assert.equal(b.damage(50).dealt, 50);
});

test("阶段切换取消正在前摇的技能", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    run(b, 3);                                  // 间隔 3 秒后开始扑咬
    assert.equal(b.skill?.id, "wk_pounce");
    const r = b.damage(400);
    assert.equal(r.cancelled?.id, "wk_pounce");
    assert.equal(b.skill, null);
});

test("技能：间隔后开始，前摇 1.0 秒后结算；阶段 2 轮流召唤和扑咬；不能放技能时等着", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    assert.deepEqual(run(b, 2.9), []);
    assert.deepEqual(run(b, 0.1), ["skillStart"]);
    assert.equal(b.skill?.id, "wk_pounce");
    assert.deepEqual(run(b, 0.9), []);
    near(b.skillProgress, 0.9, 1e-6);
    assert.deepEqual(run(b, 0.1), ["skillHit"]);
    assert.equal(b.resolved?.id, "wk_pounce");
    b.damage(400);
    run(b, 2);                                  // 无敌结束
    assert.deepEqual(run(b, 3, 0.1, false), []);   // 本体在普通扑咬前摇：不开技能
    assert.deepEqual(run(b, 0.1), ["skillStart"]);
    assert.equal(b.skill?.id, "wk_summon");
    run(b, 1);
    run(b, 3);
    assert.equal(b.skill?.id, "wk_pounce");
});

test("狂暴：战斗 299.9 秒 ×1，300 秒 ×1.2，329.9 秒 ×1.2，330 秒 ×1.4，360 秒 ×1.6；阶段切换也计时", () => {
    assert.equal(enrageMul(0), 1);
    assert.equal(enrageMul(299.9), 1);
    near(enrageMul(300), 1.2, 1e-9);
    near(enrageMul(329.9), 1.2, 1e-9);
    near(enrageMul(330), 1.4, 1e-9);
    near(enrageMul(360), 1.6, 1e-9);
    const b = new BossBrain(WOLF_KING, 1000);
    assert.equal(b.enrage, 1);
    b.engage();
    b.damage(400);                               // 阶段切换中也计时
    for (let i = 0; i < 599; i++) b.tick(0.5);   // 0.5 秒能精确累加
    assert.equal(b.fightTime, 299.5);
    assert.equal(b.enrage, 1);
    b.tick(0.5);
    assert.equal(b.fightTime, 300);
    near(b.enrage, 1.2, 1e-9);
    assert.equal(b.enraged, true);
});

test("dt = 0 时什么都不走（战斗时间、无敌、前摇）", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    b.damage(400);
    for (let i = 0; i < 100; i++) assert.equal(b.tick(0), "none");
    assert.equal(b.fightTime, 0);
    assert.equal(b.invulnLeft, 2);
});

test("失败：主角死亡后回满血、回到阶段 1、待机，狂暴清零", () => {
    const b = new BossBrain(WOLF_KING, 1000);
    b.engage();
    b.damage(400);
    run(b, 2.1);
    b.damage(300);
    for (let i = 0; i < 3100; i++) b.tick(0.1);
    b.reset();
    assert.equal(b.state, "idle");
    assert.equal(b.hp, 1000);
    assert.equal(b.phase, 0);
    assert.equal(b.fightTime, 0);
    assert.equal(b.enrage, 1);
    assert.equal(b.skill, null);
    assert.equal(b.cooldown("wk_pounce"), 0);
});

// ---------------- 首杀和复活记录 ----------------

test("首杀只返回一次 true；复活 1 小时，dt = 0 不走，3599 秒还没复活，3600 秒复活", () => {
    const r = new BossRecords();
    assert.equal(r.alive("galeWolfKing"), true);
    assert.equal(r.defeated("galeWolfKing"), false);
    assert.equal(r.killed("galeWolfKing"), true);
    assert.equal(r.alive("galeWolfKing"), false);
    assert.equal(r.remaining("galeWolfKing"), 3600);
    for (let i = 0; i < 1000; i++) r.tick(0);
    r.tick(-5); r.tick(NaN); r.tick(Infinity);
    assert.equal(r.remaining("galeWolfKing"), 3600);
    for (let i = 0; i < 3599; i++) r.tick(1);
    assert.equal(r.alive("galeWolfKing"), false);
    near(r.remaining("galeWolfKing"), 1, 1e-6);
    r.tick(1);
    assert.equal(r.alive("galeWolfKing"), true);
    assert.equal(r.killed("galeWolfKing"), false);
    assert.equal(r.killed("galeWolfKing"), false);
    assert.equal(r.kills("galeWolfKing"), 3);
    // 另一个首领互不影响
    assert.equal(r.alive("mapleBurner"), true);
    assert.equal(r.killed("mapleBurner"), true);
});

test("存档往返：击杀次数和剩余时间（0.1 秒精度，向上取整）；坏数据逐条丢弃", () => {
    const r = new BossRecords();
    r.killed("galeWolfKing");
    r.tick(100.25);
    r.killed("mapleBurner"); r.killed("mapleBurner");
    const s = r.serialize();
    assert.deepEqual(s, { galeWolfKing: { n: 1, t: 34998 }, mapleBurner: { n: 2, t: 36000 } });
    const json = JSON.parse(JSON.stringify(s));
    const r2 = new BossRecords();
    r2.deserialize(json);
    assert.equal(r2.kills("galeWolfKing"), 1);
    near(r2.remaining("galeWolfKing"), 3499.8, 1e-6);
    assert.equal(r2.kills("mapleBurner"), 2);
    assert.equal(r2.defeated("mapleBurner"), true);
    assert.deepEqual(r2.serialize(), s);
    // 新存档
    r2.deserialize(undefined);
    assert.deepEqual(r2.serialize(), {});
    // 坏数据
    r2.deserialize({
        galeWolfKing: { n: 0, t: 10 }, mapleBurner: { n: 2, t: 999999 }, x: null as any, y: { n: 1.5, t: 1 }, z: { n: 1, t: -1 },
    } as any);
    assert.equal(r2.defeated("galeWolfKing"), false);
    assert.equal(r2.remaining("mapleBurner"), 3600);     // 截到 1 小时
    assert.equal(r2.defeated("y"), false);
    assert.equal(r2.defeated("z"), true);
    assert.equal(r2.alive("z"), true);                    // t 不是正数按已复活
    r2.deserialize([] as any);
    assert.deepEqual(r2.serialize(), {});
});

test("存档往返：经过 SaveManager（saveKey bosses）", () => {
    const a = new BossRecords();
    const sm = new SaveManager(SEED);
    sm.register(a);
    a.killed("galeWolfKing");
    a.tick(60);
    const file = JSON.parse(JSON.stringify(sm.collect()));
    assert.deepEqual(file.data.bosses, { galeWolfKing: { n: 1, t: 35400 } });
    const b = new BossRecords();
    const sm2 = new SaveManager(SEED);
    sm2.register(b);
    assert.equal(sm2.apply(file).ok, true);
    assert.equal(b.kills("galeWolfKing"), 1);
    near(b.remaining("galeWolfKing"), 3540, 1e-6);
});

// ---------------- 掉落 ----------------

test("首杀用首杀来源（3 件、至少 1 件紫），重复用重复来源（2 件）；同样参数结果相同", () => {
    const out = newDropResult();
    rollBossDrop("galeWolfKing", 6, 1, true, 12345, out);
    assert.equal(out.itemCount, 3);
    assert.ok(out.items.slice(0, 3).some(i => i.quality === "purple"));
    const seeds = out.items.slice(0, 3).map(i => i.seed);
    rollBossDrop("galeWolfKing", 6, 1, true, 12345, out);
    assert.deepEqual(out.items.slice(0, 3).map(i => i.seed), seeds);
    rollBossDrop("galeWolfKing", 6, 2, false, 12345, out);
    assert.equal(out.itemCount, 2);
});

// ---------------- 火焰区域、安全区 ----------------

test("火焰区域：每 1 秒烫一下（站在里面才算），8 秒共 8 跳后熄灭；满了顶掉最早的", () => {
    const z = new FireZones<string>(2);
    const removed: string[] = [];
    z.onRemove = s => { if (s.visual) removed.push(s.visual); };
    const a = z.add(0, 0, 3, 8, 1, 0.25);
    a.visual = "A";
    let sum = 0, outside = 0;
    for (let i = 0; i < 600; i++) { sum += z.update(1 / 60, 1, 1); }
    near(sum, 2, 1e-9);                         // 10 秒里只有 8 跳，每跳 0.25
    assert.equal(z.count, 0);
    assert.deepEqual(removed, ["A"]);
    const b = z.add(0, 0, 3, 8, 1, 0.25); b.visual = "B";
    for (let i = 0; i < 120; i++) outside += z.update(1 / 60, 10, 0);
    assert.equal(outside, 0);
    const c = z.add(5, 0, 3, 8, 1, 0.25); c.visual = "C";
    const d = z.add(9, 0, 3, 8, 1, 0.25); d.visual = "D";    // 满了：顶掉剩余时间最短的 B
    assert.deepEqual(removed, ["A", "B"]);
    assert.equal(z.count, 2);
    z.clear();
    assert.deepEqual(removed.slice(2).sort(), ["C", "D"]);
    assert.equal(z.count, 0);
    assert.equal(z.update(0, 0, 0), 0);
});

test("火焰区域：一帧 dt 很大（10 秒）时也只跳 8 次，不会多算熄灭之后的跳", () => {
    const z = new FireZones<string>(1);
    z.add(0, 0, 3, 8, 1, 0.25);
    near(z.update(10, 0, 0), 2, 1e-9);
    assert.equal(z.count, 0);
});

test("全场火焰：只留 3 个安全区，第 1 个在主角朝中心 6 米处；在安全区里不受伤，巢穴外不受伤", () => {
    const safe = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
    const n = safeZones(100, 100, 30, 120, 100, 3, 6, 0.5, safe);
    assert.equal(n, 3);
    near(safe[0].x, 114, 1e-9); near(safe[0].z, 100, 1e-9);
    // 其余两个在离中心 15 米的圆上
    for (let i = 1; i < 3; i++) near(Math.hypot(safe[i].x - 100, safe[i].z - 100), 15, 1e-9);
    assert.equal(infernoHits(114, 101, 100, 100, 30, safe, 3, 3.5), false);
    assert.equal(infernoHits(120, 100, 100, 100, 30, safe, 3, 3.5), true);
    assert.equal(infernoHits(140, 100, 100, 100, 30, safe, 3, 3.5), false);     // 巢穴外
    // 主角离中心不到 6 米：第 1 个安全区就是中心
    safeZones(100, 100, 30, 102, 100, 3, 6, 0.5, safe);
    near(safe[0].x, 100, 1e-9);
});

// ---------------- 接线：BossController + MonsterManager（假 Laya、假导航网格） ----------------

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
        events.offAll(OWNER);
    }
}
const OWNER = {};

/** 全是可走的草地 */
class Field extends NavGrid {
    walkable(_gx: number, _gz: number) { return true; }
    kind(_gx: number, _gz: number) { return 0; }
}

interface Rig {
    bc: BossController;
    mm: MonsterManager;
    paths: PathService;
    player: { pos: { x: number; z: number }; dead: boolean };
    kills: { bossId: string; first: boolean }[];
    hurts: number[];
    lair: boolean[];
}
function rig(def: BossDef = WOLF_KING, records?: BossRecords): Rig {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, new SpawnRegistry());
    const player = { pos: { x: 0, z: 200 }, dead: false };
    const bc = new BossController({
        scene: LAYA_STUB, nav, paths, host: mm, player, lairs: [{ bossId: def.id, x: 0, z: 0, radius: 30 }],
        records, defender: () => playerStats(def.level),
    });
    const r: Rig = { bc, mm, paths, player, kills: [], hurts: [], lair: [] };
    bc.hurtPlayer = dmg => r.hurts.push(dmg);
    bc.onLair = (_id, closed) => r.lair.push(closed);
    events.on("bossKilled", OWNER, e => r.kills.push({ bossId: e.bossId, first: e.first }));
    return r;
}
function step(r: Rig, frames = 1, dt = 1 / 60) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(dt, r.player.pos); r.bc.update(dt); }
}
/** 当前注册在 MonsterManager 里的首领本体（最后一个外部目标是本体还是召唤物要看 id；本体 kind 以 boss_ 开头） */
function body(r: Rig) {
    return r.mm.targets.find(t => t.kind.startsWith("boss_") && !t.dead) ?? null;
}
/** 箭打首领：走 MonsterManager.damage（和箭的路径一样） */
function shoot(r: Rig, amount: number) {
    const b = body(r);
    assert.ok(b, "首领本体应该在 targets 里");
    r.mm.damage(b!, amount);
}

test("接线：主角走近才生成本体，进巢穴开战关闭出口；本体在 targets、nearest、reactorFor 里", () => withFakeLaya(() => {
    const r = rig();
    step(r);
    assert.equal(r.mm.externalCount, 0);          // 200 米外：不生成
    r.player.pos.z = 60;
    step(r);
    assert.equal(r.mm.externalCount, 1);
    const b = body(r)!;
    assert.equal(r.mm.nearest(r.player.pos, 80), b);
    assert.ok(r.mm.reactorFor({ id: b.id }));
    assert.equal(r.bc.brainOf("galeWolfKing")!.state, "idle");
    shoot(r, 100);                                 // 没开战：伤害无效
    assert.equal(r.bc.brainOf("galeWolfKing")!.hp, 6535);
    r.player.pos.z = 20;
    step(r);
    assert.equal(r.bc.brainOf("galeWolfKing")!.state, "fight");
    assert.deepEqual(r.lair, [true]);
    shoot(r, 100);
    assert.equal(r.bc.brainOf("galeWolfKing")!.hp, 6435);
    assert.equal(b.hp, 6435);
}));

test("接线：玩家死亡后首领回满血、出口打开", () => withFakeLaya(() => {
    const r = rig();
    r.player.pos.z = 20;
    step(r, 2);
    shoot(r, 3000);
    const brain = r.bc.brainOf("galeWolfKing")!;
    assert.equal(brain.phase, 1);
    r.player.dead = true;
    step(r);
    assert.equal(brain.state, "idle");
    assert.equal(brain.hp, 6535);
    assert.equal(body(r)!.hp, 6535);
    assert.deepEqual(r.lair, [true, false]);
    r.player.dead = false;
    step(r);
    assert.equal(brain.state, "fight");          // 主角复活后还在巢穴里：重新开战
}));

test("接线：首杀发 bossKilled first:true（只一次），复活后重复击杀发 first:false；复活用真实 dt 计时", () => withFakeLaya(() => {
    const r = rig();
    r.player.pos.z = 20;
    const kill = () => {
        step(r, 2);
        const brain = r.bc.brainOf("galeWolfKing")!;
        for (let k = 0; k < 3; k++) { shoot(r, 99999); step(r, 130); }   // 每次跨阶段只打到阈值，等 2 秒无敌
        assert.equal(brain.state, "dead");
    };
    kill();
    assert.deepEqual(r.kills, [{ bossId: "galeWolfKing", first: true }]);
    assert.equal(r.mm.externalCount, 0);         // 死亡动画播完后注销
    step(r, 60);
    assert.equal(r.mm.externalCount, 0);         // 1 小时内不复活
    r.bc.records.tick(3599);
    step(r);
    assert.equal(r.mm.externalCount, 0);
    r.bc.records.tick(1);
    step(r);
    assert.equal(r.mm.externalCount, 1);
    assert.equal(r.bc.brainOf("galeWolfKing")!.hp, 6535);
    kill();
    assert.deepEqual(r.kills, [{ bossId: "galeWolfKing", first: true }, { bossId: "galeWolfKing", first: false }]);
}));

test("接线：读档发现首领已被打过、还在计时：收起已生成的本体", () => withFakeLaya(() => {
    const r = rig();
    r.player.pos.z = 20;
    step(r);
    assert.equal(r.mm.externalCount, 1);
    r.bc.records.deserialize({ galeWolfKing: { n: 1, t: 1000 } });
    step(r);
    assert.equal(r.mm.externalCount, 0);
    assert.deepEqual(r.lair, [true, false]);
}));

test("接线：狼王阶段 2 召唤 4 只狼，召唤物能被箭打到；元素状态能给首领叠层", () => withFakeLaya(() => {
    const r = rig();
    const status = new ElementStatus(r.mm);
    const wrapped = status.wrap(r.mm);
    r.player.pos.z = 25;
    step(r, 2);
    wrapped.damage(body(r)!, 3000, { amount: 3000, crit: false, heavy: false, charged: false, dir: { x: 0, z: 1 }, element: "fire", elementStacks: 1 });
    assert.equal(status.stateOf(body(r)!)?.stacks, 1);
    const brain = r.bc.brainOf("galeWolfKing")!;
    assert.equal(brain.phase, 1);
    step(r, 60 * 7);                              // 无敌 2 秒 + 间隔 3 秒 + 前摇 1 秒
    const wolves = r.mm.targets.filter(t => t.kind === "wolf" && !t.dead);
    assert.equal(wolves.length, 4);
    for (const w of wolves) r.mm.damage(w, 99999);
    assert.equal(r.mm.targets.filter(t => t.kind === "wolf" && !t.dead).length, 0);
    status.destroy();
}));

test("接线：首领技能打中主角（预警 1 秒后结算）", () => withFakeLaya(() => {
    const r = rig(BURNER);
    r.player.pos.z = 25;
    step(r, 2);
    step(r, 60 * 3 + 30);                         // 间隔 3 秒，前摇进行一半
    assert.equal(r.bc.brainOf("mapleBurner")!.skill?.id, "mb_ignite");
    const before = r.hurts.length;
    step(r, 40);
    assert.ok(r.hurts.length > before, "站着不动应该被点燃地面打中");
}));
