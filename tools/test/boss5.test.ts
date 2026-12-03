/**
 * 任务 5.9 的测试：四区首领（寒潭蛟、古藤之母、镜中客、雷翼苍鹏）的数据（data/Bosses.ts）、首领机制（game/actors/bosses/，纯逻辑，
 * 用假 MechHost 驱动）、BossBrain 的机制无敌和攻击倍数，以及接到 BossController 后的接线（假 Laya，和 boss.test.ts 同一套替身）。
 * 设计数值用字面量断言（计划修订 #51）：等级 16/20/24/28、亲和弱点、首杀奖励冰箭/攀爬/灵视/雷箭（设计 09 §5.2、08 §6–§9），
 * "3 个镜像""30 秒灵视""雷暴 +50%"（设计 09 §5.2）。标"5.9 定"的数值也用字面量锁住，改动时要同步改这里。
 */
import { test, assert, near } from "./run.ts";
import {
    BOSSES, BOSS_DECOY_MAX, BOSS_STORM_ATK_MUL, BOSS_TALISMAN_PICKUP, BOSS_TALISMAN_SECONDS, BOSS_TELEGRAPH_TIME, BossDef, BossLairInfo,
    BossSkillDef, ROC_FLY_HEIGHT, lairStones,
} from "../../src/data/Bosses.ts";
import { BOSS_COLD_POOL_DRAGON, BOSS_MIRROR_GUEST, BOSS_THUNDER_ROC, BOSS_VINE_MOTHER } from "../../src/data/Quests.ts";
import { TREE_UNLOCK } from "../../src/data/Talents.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { resistMul } from "../../src/data/Elements.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { BossBrain, BossRecords, bossStats } from "../../src/game/actors/BossBrain.ts";
import { BossController } from "../../src/game/actors/BossController.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import type { BossEnv, BossMechanic, CellRef, MechBody, MechHost, TeleHandle } from "../../src/game/actors/bosses/BossMechanic.ts";
import { inAnyCircle, lineCircles, ringPoints, wallCells } from "../../src/game/actors/bosses/BossMechanic.ts";
import { ColdPoolDragon } from "../../src/game/actors/bosses/ColdPoolDragon.ts";
import { MirrorGuest } from "../../src/game/actors/bosses/MirrorGuest.ts";
import { ThunderRoc } from "../../src/game/actors/bosses/ThunderRoc.ts";
import { VineMother } from "../../src/game/actors/bosses/VineMother.ts";
import { createMechanic } from "../../src/game/actors/bosses/Mechanics.ts";
import { Abilities } from "../../src/game/world/Abilities.ts";
import { monsterStats, playerStats } from "../../src/game/combat/Stats.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";

const DRAGON = BOSSES.coldPoolDragon;
const VINE = BOSSES.vineMother;
const MIRROR = BOSSES.mirrorGuest;
const ROC = BOSSES.thunderRoc;
const NEW_BOSSES = [DRAGON, VINE, MIRROR, ROC];

// ───────────────────────── 数据 ─────────────────────────

test("首领表：四个新首领的等级、区域、巢穴、亲和弱点、首杀奖励（设计 09 §5.2、08 §6–§9）", () => {
    const rows: [BossDef, string, string, string, number, string, string, string][] = [
        [DRAGON, "coldPoolDragon", "寒潭蛟", "湖心岛", 16, "ice", "thunder", "ice"],
        [VINE, "vineMother", "古藤之母", "千年树", 20, "none", "fire", "climb"],
        [MIRROR, "mirrorGuest", "镜中客", "听泉潭", 24, "wind", "thunder", "spiritSight"],
        [ROC, "thunderRoc", "雷翼苍鹏", "断云崖", 28, "thunder", "ice", "thunder"],
    ];
    for (const [d, id, name, place, level, aff, weak, reward] of rows) {
        assert.equal(d.id, id);
        assert.equal(d.name, name);
        assert.equal(d.place, place);
        assert.equal(d.level, level);
        assert.equal(d.affinity, aff);
        assert.equal(d.weakness, weak);
        assert.equal(d.reward, reward);
        assert.equal(d.respawn, 3600);
        assert.equal(d.phases.length, 3);
        assert.ok(d.lairRadius >= 25 && d.lairRadius <= 40);
        assert.equal(d.body.hpMul, 1);
        assert.equal(d.body.atkMul, 1);
        assert.equal(d.body.weakness, weak);
        assert.equal(d.body.affinity, aff === "none" ? undefined : aff);
        for (const s of Object.keys(d.skills)) assert.equal(d.skills[s].windup, 1.0, `${id}.${s} 预警 1 秒`);
        // 阶段引用的技能都在技能表里
        for (const p of d.phases) for (const s of p.skills) assert.ok(d.skills[s], `${id} 阶段技能 ${s}`);
    }
    assert.deepEqual([DRAGON.area, VINE.area, MIRROR.area, ROC.area], ["明月湖", "迷雾林", "栖霞谷", "苍龙岭"]);
    assert.deepEqual([DRAGON.lairRadius, VINE.lairRadius, MIRROR.lairRadius, ROC.lairRadius], [35, 30, 30, 35]);
});

test("首领 id 和任务、天赋开放条件里用的一致；BOSSES 现在 6 个", () => {
    assert.equal(BOSS_COLD_POOL_DRAGON, DRAGON.id);
    assert.equal(BOSS_VINE_MOTHER, VINE.id);
    assert.equal(BOSS_MIRROR_GUEST, MIRROR.id);
    assert.equal(BOSS_THUNDER_ROC, ROC.id);
    assert.equal(TREE_UNLOCK.element, "mirrorGuest");
    assert.equal(TREE_UNLOCK.ranger, "vineMother");
    assert.deepEqual(Object.keys(BOSSES), ["galeWolfKing", "mapleBurner", "coldPoolDragon", "vineMother", "mirrorGuest", "thunderRoc"]);
});

test("设计原文的数值：3 个镜像、灵符 30 秒灵视、雷暴攻击 ×1.5；雾狼召唤用 data/Units 的 mistWolf", () => {
    assert.equal(MIRROR.skills.mg_split.count, 3);
    assert.equal(BOSS_DECOY_MAX, 3);
    assert.equal(BOSS_TALISMAN_SECONDS, 30);
    assert.equal(BOSS_STORM_ATK_MUL, 1.5);
    assert.equal(VINE.skills.vm_wolves.minion, "mistWolf");
    assert.ok(UNIT_DEFS.mistWolf);
    assert.equal(VINE.body.speed, 0, "古藤之母不动");
    assert.equal(DRAGON.body.canSwim, true);
    assert.deepEqual(DRAGON.body.attacks, [], "寒潭蛟只靠冰息伤人");
    assert.deepEqual(ROC.body.attacks, [], "雷翼苍鹏只靠俯冲和落雷伤人");
});

test("5.9 定的技能数值（字面量锁住）", () => {
    const pick = (s: BossSkillDef) => [s.kind, s.cd, s.skillMul, s.radius];
    assert.deepEqual(pick(DRAGON.skills.cd_breath), ["breath", 0, 1.6, 2.5]);
    assert.deepEqual([DRAGON.skills.cd_breath.count, DRAGON.skills.cd_breath.spacing, DRAGON.skills.cd_breath.exposeTime], [4, 3, 4]);
    assert.deepEqual(pick(DRAGON.skills.cd_freeze), ["freezeLake", 24, 0, 0]);
    assert.deepEqual([DRAGON.skills.cd_freeze.holdTime, DRAGON.skills.cd_freeze.shatterMul], [6, 2.2]);
    assert.deepEqual(pick(DRAGON.skills.cd_torrent), ["breath", 0, 1.8, 3]);
    assert.deepEqual(DRAGON.phases.map(p => p.gap), [8, 7, 6]);
    assert.deepEqual(pick(VINE.skills.vm_grab), ["grab", 5, 0.8, 2.5]);
    assert.deepEqual([VINE.skills.vm_grab.rootTime, VINE.skills.vm_grab.squeezeTick, VINE.skills.vm_grab.squeezeMul], [3, 1, 0.3]);
    assert.deepEqual(pick(VINE.skills.vm_wall), ["vineWall", 20, 1, 1.5]);
    assert.deepEqual([VINE.skills.vm_wall.count, VINE.skills.vm_wall.spacing, VINE.skills.vm_wall.wallTime, VINE.skills.vm_wall.wallInner,
        VINE.skills.vm_wall.clearRadius], [2, 4, 25, 5, 2]);
    assert.deepEqual([VINE.skills.vm_wolves.count, VINE.skills.vm_wolves.cd], [3, 25]);
    const sp = MIRROR.skills.mg_split;
    assert.deepEqual([sp.cd, sp.mirrorTime, sp.ring, sp.reflectMul, sp.biteMul], [25, 20, 8, 0.6, 0.5]);
    assert.deepEqual(pick(ROC.skills.rc_dive), ["dive", 5, 1.6, 3.5]);
    assert.equal(ROC.skills.rc_dive.groundTime, 3);
    assert.deepEqual([ROC.skills.rc_bolt.count, ROC.skills.rc_bolt.stormCount, ROC.skills.rc_bolt.scatter], [1, 3, 6]);
    assert.deepEqual(ROC.stones, { count: 3, ring: 0.7, radius: 4, dmgFrac: 0.04, stun: 4 });
    assert.equal(ROC_FLY_HEIGHT, 12);
    assert.equal(BOSS_TALISMAN_PICKUP, 1.5);
});

test("首领属性：生命 = 普通怪 × 40、攻击 × 2（areaBoss 档）；亲和 ×0.5、弱点 ×1.3", () => {
    const want: [BossDef, number, number][] = [[DRAGON, 10644, 107], [VINE, 12938, 130], [MIRROR, 15726, 158], [ROC, 19115, 193]];
    for (const [d, hp, atk] of want) {
        const s = bossStats(d), n = monsterStats({ hpMul: 1, atkMul: 1 }, d.level);
        assert.equal(s.tier, "areaBoss");
        near(s.maxHp, hp, 1, `${d.id} 生命`);
        near(s.atk, atk, 1, `${d.id} 攻击`);
        near(s.maxHp / n.maxHp, 40, 0.5);
        near(s.atk / n.atk, 2, 0.05);
    }
    assert.equal(resistMul(DRAGON.body, "ice"), 0.5);
    assert.equal(resistMul(DRAGON.body, "thunder"), 1.3);
    assert.equal(resistMul(VINE.body, "fire"), 1.3);
    assert.equal(resistMul(VINE.body, "ice"), 1);
    assert.equal(resistMul(MIRROR.body, "wind"), 0.5);
    assert.equal(resistMul(MIRROR.body, "thunder"), 1.3);
    assert.equal(resistMul(ROC.body, "thunder"), 0.5);
    assert.equal(resistMul(ROC.body, "ice"), 1.3);
});

test("首杀给冰箭、攀爬、灵视、雷箭（Abilities 按 BOSSES[id].reward 授予，和 Game.ts 的查法一样）", () => {
    const a = new Abilities(id => BOSSES[id]?.reward ?? null);
    try {
        for (const d of NEW_BOSSES) events.emit("bossKilled", { bossId: d.id, first: true, pos: { x: 0, z: 0 } });
        assert.ok(a.has("ice"));
        assert.ok(a.has("climb"));
        assert.ok(a.has("spiritSight"));
        assert.ok(a.has("thunder"));
        assert.equal(a.mask(), ABILITY_BITS.ice | ABILITY_BITS.climb | ABILITY_BITS.spiritSight | ABILITY_BITS.thunder);
    } finally { a.destroy(); }
});

test("避雷石位置：3 块均匀摆在 半径 × 0.7 的圆上，第 1 块在 stoneAngle 度；没有 stones 的首领为 0 块", () => {
    const out = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
    const lair: BossLairInfo = { bossId: "thunderRoc", x: 100, z: 50, radius: 35, stoneAngle: 90 };
    assert.equal(lairStones(ROC, lair, out), 3);
    near(out[0].x, 100, 1e-9); near(out[0].z, 74.5, 1e-9);
    near(out[1].x, 100 - 21.2176, 1e-3); near(out[1].z, 37.75, 1e-9);
    near(out[2].x, 100 + 21.2176, 1e-3); near(out[2].z, 37.75, 1e-9);
    assert.equal(lairStones(ROC, { bossId: "thunderRoc", x: 0, z: 0, radius: 30 }, out), 3);
    near(out[0].x, 21, 1e-9); near(out[0].z, 0, 1e-9);
    assert.equal(lairStones(DRAGON, lair, out), 0);
});

test("没有机制的首领（裂风狼王、焚枫者）createMechanic 返回 null；四个新首领各有机制", () => {
    const rng = () => 0;
    assert.equal(createMechanic(BOSSES.galeWolfKing, rng), null);
    assert.equal(createMechanic(BOSSES.mapleBurner, rng), null);
    assert.ok(createMechanic(DRAGON, rng) instanceof ColdPoolDragon);
    assert.ok(createMechanic(VINE, rng) instanceof VineMother);
    assert.ok(createMechanic(MIRROR, rng) instanceof MirrorGuest);
    assert.ok(createMechanic(ROC, rng) instanceof ThunderRoc);
});

// ───────────────────────── BossBrain：机制无敌、攻击倍数 ─────────────────────────

test("BossBrain：immune 时伤害无效（不改状态），attackMul = 狂暴 × 机制倍数，reset 恢复", () => {
    const b = new BossBrain(DRAGON, 1000);
    b.engage();
    b.immune = true;
    assert.equal(b.damage(300).dealt, 0);
    assert.equal(b.hp, 1000);
    assert.equal(b.state, "fight");
    b.immune = false;
    assert.equal(b.damage(300).dealt, 300);
    assert.equal(b.attackMul, 1);
    b.atkMulExt = 1.5;
    assert.equal(b.attackMul, 1.5);
    for (let i = 0; i < 3001; i++) b.tick(0.1, false);    // 300 秒多一点：狂暴 ×1.2
    near(b.attackMul, 1.8, 1e-9);
    b.immune = true;
    b.reset();
    assert.equal(b.immune, false);
    assert.equal(b.atkMulExt, 1);
    assert.equal(b.attackMul, 1);
});

// ───────────────────────── 几何 ─────────────────────────

test("几何：线上的圈、圈判定（含 from）、圆上的点、藤蔓墙格子（去重、避开主角）", () => {
    const out = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
    assert.equal(lineCircles(0, 0, 1, 0, 3, 3, 4, out), 4);
    assert.deepEqual(out.map(p => p.x), [3, 6, 9, 12]);
    assert.equal(lineCircles(0, 0, 0, 1, 5, 4, 9, out, 2), 2, "out 剩下的长度不够时只写这么多");
    assert.deepEqual([out[2].z, out[3].z], [5, 9]);
    assert.ok(inAnyCircle(6.5, 0, out, 4, 1));
    assert.ok(!inAnyCircle(6.5, 0, out, 4, 0.4));
    assert.ok(inAnyCircle(0, 9.5, out, 4, 1));
    assert.ok(!inAnyCircle(0, 9.5, out, 3, 1), "只看前 n 个");
    assert.ok(!inAnyCircle(3, 0, out, 4, 0.5, 1), "from = 1 跳过第 0 个");
    ringPoints(0, 0, 8, 4, 0, out);
    near(out[1].x, 0, 1e-9); near(out[1].z, 8, 1e-9);
    near(out[2].x, -8, 1e-9);
    const cells = wallCells(0, 0, 20, 0, 2, 9, 1, 2);
    assert.equal(cells.length, 10);
    assert.ok(cells.every(c => c.gz === 0));
    assert.ok(!cells.some(c => c.gx === 4), "格子中心 (9, 1) 离主角 0 米，不长墙");
    assert.ok(cells.some(c => c.gx === 3) && cells.some(c => c.gx === 5), "离主角 2 米的照长");
    assert.equal(new Set(cells.map(c => c.gx)).size, 10, "不重复");
});

// ───────────────────────── 假 MechHost ─────────────────────────

class FakeBody implements MechBody {
    pos = { x: 0, z: 0 };
    holds = 0; visible = true; air = 0; abilities = 0;
    hold() { this.holds++; }
    place(x: number, z: number) { this.pos.x = x; this.pos.z = z; }
    setAir(h: number) { this.air = h; }
    setVisible(v: boolean) { this.visible = v; }
    addAbilities(m: number) { this.abilities |= m; }
}
class FakeTele implements TeleHandle {
    released = false; p = 0;
    constructor(public x: number, public z: number, public r: number) { }
    moveTo(x: number, z: number) { this.x = x; this.z = z; }
    setProgress(p: number) { this.p = p; }
    release() { this.released = true; }
}
class FakeHost implements MechHost {
    lair: BossLairInfo;
    player = { x: 0, z: 0 };
    brain: BossBrain;
    fakeBody = new FakeBody();
    hasBody = true;
    env: BossEnv = {};
    skillTeles: { x: number; z: number; r: number }[] = [];
    teles: FakeTele[] = [];
    markers = new Map<number, { x: number; z: number; r: number }>();
    hits: { mul: number; x: number; z: number }[] = [];
    bodyDmg: number[] = [];
    decoys: ({ x: number; z: number } | null)[] = [null, null, null];
    decoyVisible: boolean[] = [true, true, true];
    removed: { i: number; shatter: boolean }[] = [];
    constructor(def: BossDef, radius = 30) {
        this.lair = { bossId: def.id, x: 0, z: 0, radius };
        this.brain = new BossBrain(def, bossStats(def).maxHp);
    }
    get body() { return this.hasBody ? this.fakeBody : null; }
    skillTele(x: number, z: number, r: number) { this.skillTeles.push({ x, z, r }); }
    tele(x: number, z: number, r: number) { const t = new FakeTele(x, z, r); this.teles.push(t); return t; }
    marker(i: number, x: number, z: number, r: number) { this.markers.set(i, { x, z, r }); }
    hideMarker(i: number) { this.markers.delete(i); }
    hitPlayer(mul: number, from: { x: number; z: number }) { this.hits.push({ mul, x: from.x, z: from.z }); }
    hurtBody(amount: number) { this.bodyDmg.push(amount); this.brain.damage(amount); }
    spawnDecoy(i: number, x: number, z: number) { this.decoys[i] = { x, z }; this.decoyVisible[i] = true; return true; }
    removeDecoy(i: number, shatter: boolean) { if (this.decoys[i]) { this.decoys[i] = null; this.removed.push({ i, shatter }); } }
    decoyPos(i: number) { return this.decoys[i]; }
    setDecoyVisible(i: number, v: boolean) { this.decoyVisible[i] = v; }
}

const NEW_KINDS = new Set(["breath", "freezeLake", "grab", "vineWall", "mirror", "dive", "lightning"]);

/** 照 BossController 的顺序推进：BossBrain.tick（usable 问机制）→ 新技能交给机制 → 机制 update */
function drive(h: FakeHost, mech: BossMechanic, seconds: number, dt = 0.1) {
    const b = h.brain;
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
        const ev = b.tick(dt, true, s => mech.usable(s, h));
        if (ev === "skillStart") { h.skillTeles.length = 0; if (NEW_KINDS.has(b.skill!.kind)) mech.startSkill(b.skill!, h); }
        else if (ev === "skillHit") { if (NEW_KINDS.has(b.resolved!.kind)) mech.resolveSkill(b.resolved!, h); h.skillTeles.length = 0; }
        mech.update(dt, h);
    }
}

// ───────────────────────── 寒潭蛟 ─────────────────────────

test("寒潭蛟：开战潜水（无敌、隐身、能游泳）；探头喷冰息时能打，喷完露头 4 秒再潜下去", () => {
    const h = new FakeHost(DRAGON, 35);
    const m = new ColdPoolDragon(DRAGON);
    m.onSpawn(h);
    assert.equal(h.fakeBody.abilities, ABILITY_BITS.swim);
    h.brain.engage();
    h.player.x = 10;
    drive(h, m, 5);
    assert.ok(m.submerged);
    assert.ok(h.brain.immune);
    assert.equal(h.fakeBody.visible, false);
    assert.equal(h.brain.damage(500).dealt, 0, "潜在水里打不动");
    drive(h, m, 3.5);                          // 第 8 秒探头（间隔 8 秒），前摇进行一半
    assert.equal(h.brain.skill?.id, "cd_breath");
    assert.ok(!m.submerged);
    assert.ok(!h.brain.immune);
    assert.equal(h.fakeBody.visible, true);
    assert.equal(h.skillTeles.length, 4, "冰息 4 个圈");
    assert.deepEqual(h.skillTeles.map(t => t.x), [3, 6, 9, 12]);
    assert.equal(h.brain.damage(500).dealt, 500, "探头时能打");
    drive(h, m, 0.6);                          // 第 9 秒结算：主角在 (10, 0)，第 3 个圈里
    assert.deepEqual(h.hits.map(x => x.mul), [1.6]);
    drive(h, m, 3.5);                          // 露头 4 秒（到第 13 秒）
    assert.ok(!m.submerged);
    assert.ok(h.fakeBody.holds > 0, "露头时停在原地");
    drive(h, m, 0.6);
    assert.ok(m.submerged, "露头 4 秒后潜下去");
    assert.ok(h.brain.immune);
});

test("寒潭蛟：冰息只打圈里的；冻湖 6 秒（冰封期间能打）后打碎，站在冰上受 2.2 倍并落水；冰面在时不再冻湖", () => {
    const h = new FakeHost(DRAGON, 35);
    const m = new ColdPoolDragon(DRAGON);
    const env = { froze: 0, shattered: 0, onIce: true };
    h.env = {
        freezeLake: (x, z, r) => { env.froze++; assert.deepEqual([x, z, r], [0, 0, 35]); },
        shatterLake: () => { env.shattered++; },
        playerOnIce: () => env.onIce,
    };
    h.brain.engage();
    h.player.z = 10;
    m.startSkill(DRAGON.skills.cd_breath, h);  // 冰息朝 +Z
    h.player.x = 10;                           // 前摇里走开
    m.resolveSkill(DRAGON.skills.cd_breath, h);
    assert.equal(h.hits.length, 0, "走出圈不受伤");
    const fz = DRAGON.skills.cd_freeze;
    m.startSkill(fz, h);
    assert.deepEqual(h.skillTeles[h.skillTeles.length - 1], { x: 0, z: 0, r: 35 }, "冻湖画整个巢穴");
    m.resolveSkill(fz, h);
    assert.equal(env.froze, 1);
    assert.equal(m.usable(fz), false, "冰面还在时不再冻湖");
    for (let i = 0; i < 59; i++) m.update(0.1, h);   // 5.9 秒
    assert.ok(!m.submerged, "冰封期间浮在水面上");
    assert.ok(!h.brain.immune);
    assert.equal(h.teles.length, 0);
    m.update(0.1, h);                                 // 6 秒：开始打碎，画整圈预警
    assert.equal(h.teles.length, 1);
    assert.equal(h.teles[0].r, 35);
    assert.equal(m.usable(fz), false, "打碎中也不冻湖");
    for (let i = 0; i < 8; i++) m.update(0.1, h);
    assert.equal(env.shattered, 0, "预警 1 秒内还没碎");
    for (let i = 0; i < 3; i++) m.update(0.1, h);
    assert.equal(env.shattered, 1);
    assert.deepEqual(h.hits.map(x => x.mul), [2.2]);
    assert.equal(m.shatterHits, 1);
    assert.ok(h.teles[0].released);
    assert.ok(m.usable(fz));
    // 不在冰上：打碎不受伤
    m.resolveSkill(fz, h);
    env.onIce = false;
    for (let i = 0; i < 75; i++) m.update(0.1, h);
    assert.equal(env.shattered, 2);
    assert.equal(h.hits.length, 1);
});

test("寒潭蛟：冻着时失败，reset 清掉冰面、收起预警、浮出水面（不再无敌）", () => {
    const h = new FakeHost(DRAGON, 35);
    const m = new ColdPoolDragon(DRAGON);
    let shattered = 0;
    h.env = { shatterLake: () => { shattered++; } };
    h.brain.engage();
    m.update(0.1, h);
    assert.ok(h.brain.immune);
    m.resolveSkill(DRAGON.skills.cd_freeze, h);
    for (let i = 0; i < 62; i++) m.update(0.1, h);   // 进入打碎前摇
    assert.equal(h.teles.length, 1);
    h.brain.reset();
    m.reset(h);
    assert.equal(shattered, 1);
    assert.ok(h.teles[0].released);
    assert.ok(!m.submerged);
    assert.equal(h.brain.immune, false);
    assert.equal(h.fakeBody.visible, true);
    m.reset(h);
    assert.equal(shattered, 1, "没冻时 reset 不碰冰面");
});

// ───────────────────────── 古藤之母 ─────────────────────────

test("古藤之母：藤蔓缠身打中定身 3 秒，没挣脱时每秒绞一下（3 秒里 2 下）；翻滚挣脱后不再绞", () => {
    const h = new FakeHost(VINE);
    const m = new VineMother(VINE);
    let rooted = true;
    const roots: number[] = [];
    h.env = { rootPlayer: t => roots.push(t), playerRooted: () => rooted };
    h.brain.engage();
    h.player.x = 5; h.player.z = 5;
    const g = VINE.skills.vm_grab;
    m.startSkill(g, h);
    assert.deepEqual(h.skillTeles, [{ x: 5, z: 5, r: 2.5 }]);
    m.resolveSkill(g, h);
    assert.deepEqual(h.hits.map(x => x.mul), [0.8]);
    assert.deepEqual(roots, [3]);
    assert.ok(m.grabbing);
    for (let i = 0; i < 30; i++) m.update(0.1, h);
    assert.equal(m.squeezes, 2);
    assert.deepEqual(h.hits.map(x => x.mul), [0.8, 0.3, 0.3]);
    assert.ok(!m.grabbing);
    // 挣脱：第 1.5 秒翻滚
    m.startSkill(g, h); m.resolveSkill(g, h);
    for (let i = 0; i < 15; i++) m.update(0.1, h);
    rooted = false;
    for (let i = 0; i < 30; i++) m.update(0.1, h);
    assert.equal(m.squeezes, 3, "挣脱前只绞了 1 下");
    // 圈外：不受伤、不定身
    h.hits.length = 0;
    m.startSkill(g, h);
    h.player.x = 9;
    m.resolveSkill(g, h);
    assert.equal(h.hits.length, 0);
    assert.deepEqual(roots, [3, 3]);
});

test("古藤之母：藤蔓墙 2 道（垂直于中心到主角的方向，从 5 米到巢穴边缘），长出墙格子，25 秒后收回；失败时全部收回", () => {
    const h = new FakeHost(VINE);
    const m = new VineMother(VINE);
    const raised: CellRef[][] = [], lowered: CellRef[][] = [];
    h.env = { raiseVineWall: c => raised.push(c as CellRef[]), lowerVineWall: c => lowered.push(c as CellRef[]) };
    h.brain.engage();
    h.player.x = 10;
    const w = VINE.skills.vm_wall;
    m.startSkill(w, h);
    assert.equal(h.skillTeles.length, 14, "每道 7 个圈（5、9、…、29 米）");
    near(h.skillTeles[0].x, 0, 1e-9); near(h.skillTeles[0].z, 5, 1e-9);
    near(h.skillTeles[6].z, 29, 1e-9);
    near(h.skillTeles[7].z, -5, 1e-9);
    m.resolveSkill(w, h);
    assert.equal(h.hits.length, 0, "主角在墙外");
    assert.equal(raised.length, 2);
    assert.equal(raised[0].length, 14);
    assert.ok(raised[0].every(c => c.gx === 0 && c.gz >= 2 && c.gz <= 15));
    assert.equal(m.walls.length, 2);
    for (let i = 0; i < 249; i++) m.update(0.1, h);
    assert.equal(lowered.length, 0);
    m.update(0.1, h);
    assert.equal(lowered.length, 2);
    assert.ok(lowered.indexOf(raised[0]) >= 0 && lowered.indexOf(raised[1]) >= 0, "收回的就是长出来的那两道");
    assert.equal(m.walls.length, 0);
    // 站在墙上的预警圈里：受伤；墙不长在主角脚下
    h.player.x = 0; h.player.z = 0;
    m.startSkill(w, h);                           // 主角在中心：第 1 道墙朝 +Z（atan2(0,0) = 0，+90°）
    h.player.z = 9;
    m.resolveSkill(w, h);
    assert.deepEqual(h.hits.map(x => x.mul), [1]);
    assert.ok(!raised[2].some(c => c.gx === 0 && c.gz === 4), "主角脚下的格子不长墙");
    m.reset(h);
    assert.equal(lowered.length, 4);
    assert.equal(m.walls.length, 0);
});

// ───────────────────────── 镜中客 ─────────────────────────

/** 固定序列的 rng */
function seq(...v: number[]) { let i = 0; return () => v[i++ % v.length]; }

test("镜中客：分身后本体和 3 个镜像站在 8 米的圈上（本体位置按 rng），掉一张灵符；打镜像反伤 0.6、镜像碎掉", () => {
    const h = new FakeHost(MIRROR);
    const m = new MirrorGuest(MIRROR, seq(0, 0.6));
    h.brain.engage();
    h.player.x = 20; h.player.z = 20;
    m.resolveSkill(MIRROR.skills.mg_split, h);
    assert.equal(m.bodySlot, 2);
    near(h.fakeBody.pos.x, -8, 1e-9); near(h.fakeBody.pos.z, 0, 1e-9);
    assert.equal(m.mirrors, 3);
    assert.equal(h.brain.mirrors, 3, "HUD 血条读 BossBrain.mirrors");
    near(h.decoys[0]!.x, 8, 1e-9);
    near(h.decoys[1]!.z, 8, 1e-9);
    near(h.decoys[2]!.z, -8, 1e-9);
    assert.ok(m.talisman);
    assert.deepEqual(m.talismanAt, { x: 0, z: 0 });
    m.onDecoyHit(1, h);
    assert.deepEqual(h.hits.map(x => x.mul), [0.6]);
    assert.deepEqual(h.removed, [{ i: 1, shatter: true }]);
    assert.equal(m.mirrors, 2);
    assert.equal(h.brain.mirrors, 2);
    m.onDecoyHit(1, h);
    assert.equal(h.hits.length, 1, "碎掉的镜像不再反伤");
    m.onDecoyBite(0, h);
    assert.deepEqual(h.hits.map(x => x.mul), [0.6, 0.5], "镜像扑咬 0.5");
    m.onBodyHit(100, h);
    assert.equal(m.mirrors, 0, "打中本体，镜像全碎");
    assert.equal(h.brain.mirrors, 0);
    assert.equal(h.removed.length, 3);
    assert.ok(h.removed.every(r => r.shatter));
});

test("镜中客：灵符捡起给 30 秒灵视；灵视下镜像看不见；镜像 20 秒后消失；地上有灵符时不再掉", () => {
    const h = new FakeHost(MIRROR);
    const m = new MirrorGuest(MIRROR, seq(0.25, 0.1));
    let sight = false;
    const grants: number[] = [];
    h.env = { spiritSightActive: () => sight, grantSpiritSight: s => { grants.push(s); sight = true; } };
    h.brain.engage();
    h.fakeBody.pos.x = 3; h.fakeBody.pos.z = 4;
    h.player.x = 20;
    m.resolveSkill(MIRROR.skills.mg_split, h);
    m.update(0.1, h);
    assert.deepEqual(h.markers.get(0), { x: 3, z: 4, r: 1 }, "灵符标记在分身的位置");
    assert.deepEqual(h.decoyVisible, [true, true, true]);
    m.resolveSkill(MIRROR.skills.mg_split, h);      // 再分身：地上还有灵符，不再掉（位置不变）
    assert.deepEqual(m.talismanAt, { x: 3, z: 4 });
    h.player.x = 3 + 1.5; h.player.z = 4;             // 1.5 米：捡起
    m.update(0.1, h);
    assert.deepEqual(grants, [30]);
    assert.equal(m.pickups, 1);
    assert.ok(!m.talisman);
    assert.equal(h.markers.has(0), false);
    m.update(0.1, h);
    assert.deepEqual(h.decoyVisible, [false, false, false], "灵视下镜像看不见");
    sight = false;
    m.update(0.1, h);
    assert.deepEqual(h.decoyVisible, [true, true, true]);
    for (let i = 0; i < 196; i++) m.update(0.1, h);  // 第 2 次分身后 19.9 秒
    assert.equal(m.mirrors, 3);
    m.update(0.1, h);
    assert.equal(m.mirrors, 0, "20 秒后镜像消失");
    m.reset(h);
    assert.ok(!m.talisman);
});

test("镜中客：rng 一样，站位一样（确定性）", () => {
    const place = (r: () => number) => {
        const h = new FakeHost(MIRROR);
        const m = new MirrorGuest(MIRROR, r);
        h.brain.engage();
        m.resolveSkill(MIRROR.skills.mg_split, h);
        return [m.bodySlot, h.fakeBody.pos.x, h.fakeBody.pos.z, h.decoys[0]!.x, h.decoys[0]!.z];
    };
    assert.deepEqual(place(seq(0.3, 0.8)), place(seq(0.3, 0.8)));
    assert.notDeepEqual(place(seq(0.3, 0.8)), place(seq(0.3, 0.1)));
});

// ───────────────────────── 雷翼苍鹏 ─────────────────────────

test("雷翼苍鹏：开战起飞盘旋（12 米高，打不着）；俯冲前摇能打，落地 3 秒能打，然后飞回去", () => {
    const h = new FakeHost(ROC, 35);
    const m = new ThunderRoc(ROC, seq(0));
    m.onSpawn(h);
    h.brain.engage();
    h.player.x = 5; h.player.z = 5;
    drive(h, m, 2);
    assert.equal(m.mode, "air");
    assert.equal(m.height, 12);
    assert.equal(h.fakeBody.air, 12);
    assert.ok(h.brain.immune);
    assert.ok(h.brain.airborne && !h.brain.diving, "HUD 血条读 airborne、diving");
    near(Math.hypot(h.fakeBody.pos.x, h.fakeBody.pos.z), 17.5, 1e-9, "绕中心 17.5 米盘旋");
    drive(h, m, 1.5);                         // 第 3 秒开始俯冲（间隔 3 秒）
    assert.equal(m.mode, "dive");
    assert.ok(!h.brain.immune, "俯冲时可以反击");
    assert.ok(!h.brain.airborne && h.brain.diving);
    assert.ok(m.height < 12 && m.height > 0);
    assert.deepEqual(h.skillTeles, [{ x: 5, z: 5, r: 3.5 }]);
    drive(h, m, 0.6);                         // 第 4 秒结算
    assert.equal(m.mode, "ground");
    assert.deepEqual(h.hits.map(x => x.mul), [1.6]);
    assert.deepEqual(h.fakeBody.pos, { x: 5, z: 5 });
    assert.equal(h.fakeBody.air, 0);
    assert.ok(!h.brain.immune);
    assert.ok(!h.brain.airborne && !h.brain.diving);
    drive(h, m, 2.7);
    assert.equal(m.mode, "ground");
    drive(h, m, 0.3);
    assert.equal(m.mode, "air", "落地 3 秒后飞回去");
    assert.ok(h.brain.immune);
});

test("雷翼苍鹏：雷暴天攻击 ×1.5、落雷 3 道；站在避雷石旁落雷改打它（4% 最大生命）并落地 4 秒，主角不受伤", () => {
    const h = new FakeHost(ROC, 30);
    const m = new ThunderRoc(ROC, seq(0));
    let storm = false;
    h.env = { isStorm: () => storm };
    m.onSpawn(h);
    h.brain.engage();
    m.update(0.1, h);
    assert.equal(h.brain.atkMulExt, 1);
    assert.equal(m.stoneCount, 3);
    assert.deepEqual(h.markers.get(0), { x: 21, z: 0, r: 4 }, "避雷石显示蓝色标记");
    storm = true;
    m.update(0.1, h);
    assert.equal(h.brain.atkMulExt, 1.5);
    assert.equal(h.brain.attackMul, 1.5);
    // 雷暴：3 道（主角位置 + 两侧 6 米）
    h.player.x = -5; h.player.z = 0;
    const bolt = ROC.skills.rc_bolt;
    m.startSkill(bolt, h);
    assert.equal(h.skillTeles.length, 3);
    const want = [[-5, 0], [1, 0], [-11, 0]];
    for (let i = 0; i < 3; i++) { near(h.skillTeles[i].x, want[i][0], 1e-9); near(h.skillTeles[i].z, want[i][1], 1e-9); }
    m.resolveSkill(bolt, h);
    assert.deepEqual(h.hits.map(x => x.mul), [1.2]);
    // 避雷石旁：改打首领
    storm = false;
    h.skillTeles.length = 0;
    h.player.x = 21; h.player.z = 3.5;
    m.startSkill(bolt, h);
    assert.equal(h.skillTeles.length, 1);
    assert.ok(h.brain.immune, "还在天上");
    m.resolveSkill(bolt, h);
    assert.equal(m.rodHits, 1);
    assert.equal(h.hits.length, 1, "主角不受这一道");
    near(h.bodyDmg[0], 19115 * 0.04, 1);
    near(h.brain.hp, 19115 - 764.6, 1, "引下来的雷打在它身上（不是无敌）");
    assert.equal(m.mode, "ground");
    assert.equal(m.groundLeft, 4);
    m.reset(h);
    assert.equal(h.markers.size, 0);
    assert.equal(h.brain.atkMulExt, 1);
    assert.equal(m.mode, "perch");
});

test("雷翼苍鹏：阶段切换取消俯冲时回到空中", () => {
    const h = new FakeHost(ROC, 35);
    const m = new ThunderRoc(ROC, seq(0));
    m.onSpawn(h);
    h.brain.engage();
    drive(h, m, 3.5);
    assert.equal(m.mode, "dive");
    const r = h.brain.damage(99999);             // 打到 60%：阶段切换，前摇取消
    assert.ok(r.phaseChanged);
    drive(h, m, 0.1);
    assert.equal(m.mode, "air");
});

// ───────────────────────── 接线：BossController（假 Laya，和 boss.test.ts 同一套） ─────────────────────────

const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});
const OWNER = {};
function withFakeLaya(fn: () => void) {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    const rnd = Math.random;
    Math.random = () => 0.5;   // 怪打主角的伤害浮动、暴击（Damage.calc 用 Math.random）
    try { fn(); } finally {
        Math.random = rnd;
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
        events.offAll(OWNER);
    }
}
class Field extends NavGrid {
    walkable(_gx: number, _gz: number) { return true; }
    kind(_gx: number, _gz: number) { return 0; }
}
interface Rig {
    bc: BossController;
    mm: MonsterManager;
    paths: PathService;
    player: { pos: { x: number; z: number }; dead: boolean };
    hurts: number[];
}
function rig(def: BossDef, records?: BossRecords): Rig {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, new SpawnRegistry());
    const player = { pos: { x: 0, z: 200 }, dead: false };
    const bc = new BossController({
        scene: LAYA_STUB, nav, paths, host: mm, player, lairs: [{ bossId: def.id, x: 0, z: 0, radius: 30 }],
        records, defender: () => playerStats(def.level),
    });
    const r: Rig = { bc, mm, paths, player, hurts: [] };
    bc.hurtPlayer = dmg => r.hurts.push(dmg);
    return r;
}
function step(r: Rig, frames = 1, dt = 1 / 60) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(dt, r.player.pos); r.bc.update(dt); }
}
function bossTargets(r: Rig, id: string) {
    return r.mm.targets.filter(t => t.kind === "boss_" + id && !t.dead);
}

test("接线：寒潭蛟潜在水里时箭打不动，探头后能打", () => withFakeLaya(() => {
    const r = rig(DRAGON);
    r.player.pos.z = 20;
    step(r, 2);
    const brain = r.bc.brainOf("coldPoolDragon")!;
    assert.equal(brain.state, "fight");
    assert.ok(brain.immune);
    const b = bossTargets(r, "coldPoolDragon")[0];
    r.mm.damage(b, 1000);
    assert.equal(brain.hp, 10644);
    step(r, 60 * 8 + 30);                        // 间隔 8 秒后探头
    assert.equal(brain.skill?.id, "cd_breath");
    assert.ok(!brain.immune);
    r.mm.damage(b, 1000);
    assert.equal(brain.hp, 9644);
    assert.equal(b.hp, 9644);
}));

test("接线：古藤之母抓人经 bossEnv 定身主角；没注入 bossEnv 也能打（不报错）", () => withFakeLaya(() => {
    const r = rig(VINE);
    const roots: number[] = [];
    r.bc.bossEnv = { rootPlayer: t => roots.push(t) };
    r.player.pos.z = 20;
    step(r, 2);
    step(r, 60 * 4 + 10);                        // 间隔 3 秒 + 前摇 1 秒
    assert.deepEqual(roots, [3]);
    assert.ok(r.hurts.length >= 1);
    const r2 = rig(VINE);
    r2.player.pos.z = 20;
    step(r2, 60 * 30);
    assert.ok(r2.hurts.length >= 1);
}));

test("接线：镜中客分身出 3 个镜像（箭的目标）；打镜像反伤、镜像碎掉、本体不掉血；失败时镜像收起", () => withFakeLaya(() => {
    const r = rig(MIRROR);
    r.player.pos.z = 25;
    step(r, 2);
    const brain = r.bc.brainOf("mirrorGuest")!;
    step(r, 60 * 4 + 10);                        // 间隔 3 秒 + 前摇 1 秒
    const all = bossTargets(r, "mirrorGuest");
    assert.equal(all.length, 4, "本体 + 3 个镜像");
    const decoy = all[1];
    const before = r.hurts.length;
    r.mm.damage(decoy, 500);
    assert.equal(r.hurts.length, before + 1, "反伤");
    assert.ok(decoy.dead, "镜像碎掉");
    assert.equal(brain.hp, 15726, "本体不掉血");
    assert.equal(bossTargets(r, "mirrorGuest").length, 3);
    r.player.dead = true;
    step(r);
    assert.equal(bossTargets(r, "mirrorGuest").length, 1, "失败后只剩本体");
}));

test("接线：雷翼苍鹏在空中打不着；雷暴攻击 ×1.5；站在避雷石旁引雷打掉 4% 生命", () => withFakeLaya(() => {
    const r = rig(ROC);
    let storm = true;
    r.bc.bossEnv = { isStorm: () => storm };
    r.player.pos.z = 20;
    step(r, 2);
    const brain = r.bc.brainOf("thunderRoc")!;
    assert.ok(brain.immune);
    assert.equal(brain.attackMul, 1.5);
    const b = bossTargets(r, "thunderRoc")[0];
    r.mm.damage(b, 1000);
    assert.equal(brain.hp, 19115);
    step(r, 60 * 4 + 10);                        // 俯冲结算后落地
    r.mm.damage(b, 99999);                       // 打到 60%（阶段 2：落雷、俯冲）
    assert.equal(brain.phase, 1);
    const hp = brain.hp;
    storm = false;
    r.player.pos.x = 21; r.player.pos.z = 1;     // 第 1 块避雷石 (21, 0) 旁
    step(r, 60 * 6);                              // 无敌 2 秒 + 间隔 3 秒 + 前摇 1 秒
    near(brain.hp, hp - 764.6, 1);
}));

test("接线：镜中客灵视下镜像不是箭的目标（箭穿过去、自动瞄准不选），关掉灵视后恢复", () => withFakeLaya(() => {
    const r = rig(MIRROR);
    let sight = false;
    r.bc.bossEnv = { spiritSightActive: () => sight };
    r.player.pos.z = 25;
    step(r, 2);
    step(r, 60 * 4 + 10);
    assert.equal(bossTargets(r, "mirrorGuest").length, 4);
    sight = true;
    step(r);
    assert.equal(bossTargets(r, "mirrorGuest").length, 1, "灵视下只剩本体");
    assert.equal(r.mm.externalCount, 1);
    sight = false;
    step(r);
    assert.equal(bossTargets(r, "mirrorGuest").length, 4);
}));

test("接线：雷暴天雷翼苍鹏打主角的伤害是平时的 1.5 倍（BossController 按 attackMul 结算）", () => withFakeLaya(() => {
    const dive = (storm: boolean) => {
        const r = rig(ROC);
        r.bc.bossEnv = { isStorm: () => storm };
        r.player.pos.z = 20;
        step(r, 2);
        step(r, 60 * 4 + 10);                    // 间隔 3 秒 + 俯冲前摇 1 秒，主角站着不动被扑中
        assert.equal(r.hurts.length, 1);
        return r.hurts[0];
    };
    near(dive(true) / dive(false), 1.5, 0.02);
}));
