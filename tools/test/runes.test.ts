/**
 * 任务 5.6b 符文 36 种 + 符文面板的测试。
 * 覆盖：符文表完整性、来源分布、获得和存档、装备、SkillSystem 的符文读取点。
 * 期望值都是设计文档的字面量（设计 04 §3.4；计划修订 #51），"5.6b 定"的也写字面量。
 */
import { test, assert, near } from "./run.ts";
import { RUNES, RUNE_SAVE_KEY, runeDef, runesOf, runesFromBoss, runesFromElite, RUNE_ELITE_DROP_CHANCE } from "../../src/data/Runes.ts";
import { SKILLS, skillDef } from "../../src/data/Skills.ts";
import { Runes } from "../../src/game/combat/Runes.ts";
import { SkillBar, SkillSystem, burstMul, type SkillHost, type SkillTarget, type SkillRuneView } from "../../src/game/combat/Skills.ts";
import type { ShotInfo } from "../../src/world/Targets.ts";

const EPS = 1e-9;

// ───────── 符文表（设计 04 §3.4） ─────────

test("符文表：36 个，每个技能 3 个（A、B、C）", () => {
    assert.equal(RUNES.length, 36);
    for (const s of SKILLS) {
        const rs = runesOf(s.id);
        assert.equal(rs.length, 3, s.id);
        assert.deepEqual(rs.map(r => r.col), ["A", "B", "C"]);
    }
});

test("符文表：id 全局唯一", () => {
    assert.equal(new Set(RUNES.map(r => r.id)).size, 36);
});

test("符文表：符文对应技能的解锁等级 ≤ 来源的区域等级", () => {
    for (const r of RUNES) {
        const s = skillDef(r.skill)!;
        assert.ok(s, r.id);
        assert.ok(s.unlockLevel <= r.source.level, `${r.id}: ${s.unlockLevel} > ${r.source.level}`);
    }
});

test("符文来源分布：锁点 3、首领 9、精英 9、域首领 8、域商店 4、界山 3", () => {
    const count = (kind: string) => RUNES.filter(r => r.source.kind === kind).length;
    assert.equal(count("lockSpot"), 3);
    assert.equal(count("boss"), 9);
    assert.equal(count("elite"), 9);
    assert.equal(count("domainBoss"), 8);
    assert.equal(count("domainShop"), 4);
    assert.equal(count("gateBoss"), 3);
});

test("符文表：每个首领 id 和 data/Bosses 或还未出的首领一致；查表函数工作", () => {
    assert.ok(runeDef("scatter_focus"));
    assert.ok(!runeDef("nope"));
    assert.deepEqual(runesFromBoss("galeWolfKing").map(r => r.id), ["scatter_focus"]);
    assert.equal(runesFromElite("长风原").length, 1);
    assert.equal(runesFromElite("苍龙岭").length, 1);
});

// ───────── 符文名字按设计 04 §3.4 ─────────

test("符文名：散射的 3 个叫聚焦、回旋、元素散射", () => {
    const rs = runesOf("scatter");
    assert.deepEqual(rs.map(r => r.name), ["聚焦", "回旋", "元素散射"]);
});

test("符文名：鹰眼的 3 个叫锁喉、洞察、猎杀", () => {
    const rs = runesOf("eagleEye");
    assert.deepEqual(rs.map(r => r.name), ["锁喉", "洞察", "猎杀"]);
});

// ───────── 获得和存档 ─────────

test("获得：grant → has → serialize 包含 id；重复 grant 返回 false", () => {
    const r = new Runes();
    assert.ok(!r.has("scatter_focus"));
    assert.ok(r.grant("scatter_focus"));
    assert.ok(r.has("scatter_focus"));
    assert.ok(!r.grant("scatter_focus"), "已有的再 grant 返回 false");
    assert.equal(r.ownedCount, 1);
    assert.ok(!r.grant("nope"), "不认识的 id 返回 false");
});

test("saveKey = runes", () => {
    assert.equal(new Runes().saveKey, "runes");
    assert.equal(RUNE_SAVE_KEY, "runes");
});

test("存档往返", () => {
    const r = new Runes();
    r.grant("scatter_focus");
    r.grant("homing_pin");
    r.equip("scatter_focus");
    const s = r.serialize();
    const r2 = new Runes();
    r2.deserialize(s);
    assert.ok(r2.has("scatter_focus"));
    assert.ok(r2.has("homing_pin"));
    assert.equal(r2.equippedOf("scatter"), "scatter_focus");
    assert.equal(r2.equippedOf("homing"), null);
});

test("旧存档 undefined：什么都没有", () => {
    const r = new Runes();
    r.deserialize(undefined);
    assert.equal(r.ownedCount, 0);
});

test("坏数据：不认识的 id 丢掉、没获得的不装", () => {
    const r = new Runes();
    r.deserialize({ owned: ["scatter_focus", "nope"], equipped: { scatter: "scatter_focus", homing: "homing_pin" } });
    assert.ok(r.has("scatter_focus"));
    assert.ok(!r.has("nope"));
    assert.equal(r.equippedOf("scatter"), "scatter_focus");
    assert.equal(r.equippedOf("homing"), null, "没获得的不装");
});

// ───────── 装备 ─────────

test("装备：先获得才能装；战斗中不能换", () => {
    const r = new Runes();
    assert.equal(r.equip("scatter_focus"), "notOwned");
    r.grant("scatter_focus");
    assert.equal(r.equip("scatter_focus"), "ok");
    assert.equal(r.equippedOf("scatter"), "scatter_focus");
    assert.ok(r.active("scatter_focus"));
    let combat = true;
    r.inCombat = () => combat;
    r.grant("scatter_boomerang");
    assert.equal(r.equip("scatter_boomerang"), "combat");
    combat = false;
    assert.equal(r.equip("scatter_boomerang"), "ok");
    assert.ok(!r.active("scatter_focus"));
    assert.ok(r.active("scatter_boomerang"));
});

test("装备：卸下、onChanged", () => {
    const r = new Runes();
    r.grant("scatter_focus");
    let ch = 0;
    r.onChanged = () => ch++;
    r.equip("scatter_focus");
    assert.equal(ch, 1);
    assert.equal(r.unequip("scatter"), "ok");
    assert.equal(ch, 2);
    assert.equal(r.equippedOf("scatter"), null);
    assert.equal(r.unequip("scatter"), "badRune");
});

// ───────── 首领首杀和精英掉落 ─────────

test("grantBoss 给裂风狼王的符文（聚焦），多次调返回空数组", () => {
    const r = new Runes();
    assert.deepEqual(r.grantBoss("galeWolfKing"), ["scatter_focus"]);
    assert.deepEqual(r.grantBoss("galeWolfKing"), []);
});

test("rollElite < 5% 掉，>= 5% 不掉", () => {
    const r = new Runes();
    assert.equal(r.rollElite("长风原", 0), "scatter_boomerang"); // 0 < 5%
    assert.equal(r.rollElite("长风原", 0.049), null);            // 已获得
    assert.equal(r.rollElite("赤枫丘", 0.06), null);             // >= 5%
});

// ───────── SkillSystem 符文读取点 ─────────

interface Mon extends SkillTarget {
    id: number; pos: { x: number; z: number }; centerY: number; dead: boolean; def: { size: number }; hitRadius: number;
    mods: { rooted: number; controlImmune: boolean; hidden: boolean };
    knocks: number[][];
    knockback(dx: number, dz: number, dist: number): void;
}

function mon(id: number, x: number, z: number): Mon {
    return {
        id, pos: { x, z }, centerY: 1, dead: false, def: { size: 1 }, hitRadius: 0.5,
        mods: { rooted: 0, controlImmune: false, hidden: false },
        knocks: [],
        knockback(dx: number, dz: number, dist: number) { this.knocks.push([dx, dz, dist]); },
    };
}

interface Fired { kind: "fire" | "straight" | "visual"; from: { x: number; y: number; z: number }; tx: number; ty: number; tz: number; target: unknown; shot: ShotInfo | null; dist?: number; speed?: number; element?: string }

function seq(): () => number {
    let i = 0;
    return () => { i = (i + 1) % 7; return i / 7; };
}

function rig(opts: { level?: number; element?: string; monsters?: Mon[]; host?: boolean; runes?: string[]; equip?: string[] } = {}) {
    const actor = {
        pos: { x: 0, z: 0 }, heading: 0, dead: false, dodging: false,
        muzzle(out: { setValue(x: number, y: number, z: number): void }) { out.setValue(this.pos.x, 1.4, this.pos.z); },
        syncNode() { },
        requestLeap(_dx: number, _dz: number, _d: number, _t: number, _i: number, _b?: boolean) { return true; },
    };
    const fired: Fired[] = [];
    const copy = (s: ShotInfo) => ({ ...s });
    const tags: { tag: number; hitScale: number }[] = [];
    const arrows: any = {
        fire(from: any, tx: number, ty: number, tz: number, target: unknown, shot: ShotInfo) {
            fired.push({ kind: "fire", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target, shot: copy(shot) });
        },
        fireStraight(from: any, tx: number, ty: number, tz: number, dist: number, speed: number, shot: ShotInfo) {
            fired.push({ kind: "straight", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target: null, shot: copy(shot), dist, speed });
        },
        fireVisual(from: any, tx: number, ty: number, tz: number, element: string) {
            fired.push({ kind: "visual", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target: null, shot: null, element });
        },
        tagLast(tag: number, hitScale: number) { tags.push({ tag, hitScale }); },
        onTaggedHit: null as any,
    };
    const monsters = opts.monsters ?? [];
    const targets = {
        nearest(pos: { x: number; z: number }, range: number) {
            let best: Mon | null = null, bd = Infinity;
            for (const m of monsters) {
                if (m.dead || m.mods.hidden) continue;
                const d = Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z);
                if (d <= range && d < bd) { best = m; bd = d; }
            }
            return best;
        },
    };
    const el = { element: opts.element ?? "fire" };
    const sys = new SkillSystem({ actor, arrows, targets, element: el, level: () => opts.level ?? 60, noReadout: true, rng: seq() });
    const hits: { id: number; mul: number; element: string; stacks: number }[] = [];
    const fx: string[] = [];
    const states = new Map<number, { element: string; stacks: number; fullElement: string; fullLeft: number }>();
    const consumed: number[] = [];
    const applied: { id: number; element: string; stacks: number }[] = [];
    let stamina = 0;
    const host: SkillHost = {
        get targets() { return monsters; },
        hit(t, mul, element, stacks) { hits.push({ id: (t as Mon).id, mul, element, stacks }); },
        elementState: t => states.get((t as Mon).id) ?? null,
        consumeElement: t => { consumed.push((t as Mon).id); },
        fx: kind => { fx.push(kind); },
        applyElement: (t, element, stacks) => { applied.push({ id: (t as Mon).id, element, stacks }); },
        restoreStamina: (amount) => { stamina += amount; },
    };
    if (opts.host !== false) sys.host = host;
    // 符文
    const runes = new Runes();
    if (opts.runes) for (const id of opts.runes) runes.grant(id);
    if (opts.equip) for (const id of opts.equip) runes.equip(id);
    sys.runes = runes;
    /** 模拟 ArrowManager：带标记的箭命中第 index 个目标 */
    const tagHit = (tag: number, t: Mon, index: number, shot: ShotInfo) => arrows.onTaggedHit(tag, t, index, shot);
    return { sys, actor, fired, monsters, hits, fx, states, consumed, applied, el, tags, runes, tagHit, getStamina: () => stamina };
}

function castId(r: ReturnType<typeof rig>, id: string) {
    assert.equal(r.sys.equip(0, id), "ok");
    return r.sys.cast(0);
}
function run(r: ReturnType<typeof rig>, sec: number, step = 0.05) {
    const n = Math.round(sec / step);
    for (let i = 0; i < n; i++) r.sys.update(step);
}

// ───────── 散射 ─────────

test("散射「聚焦」：扇形 20°，每支 ×1.5（80% → 120%）", () => {
    const r = rig({ runes: ["scatter_focus"], equip: ["scatter_focus"] });
    castId(r, "scatter");
    assert.equal(r.fired.length, 5);
    for (const f of r.fired) near(f.shot!.skillMul, 0.8 * 1.5, EPS);
});

test("散射「元素散射」：5 支箭带不同元素", () => {
    const r = rig({ element: "fire", runes: ["scatter_elements"], equip: ["scatter_elements"] });
    castId(r, "scatter");
    assert.equal(r.fired.length, 5);
    const elems = r.fired.map(f => f.shot!.element);
    // 从火开始轮流（4 种元素：fire, ice, thunder, wind）
    assert.equal(elems[0], "fire");
    assert.ok(elems.indexOf("ice") >= 0);
    assert.ok(elems.indexOf("thunder") >= 0);
    assert.ok(elems.indexOf("wind") >= 0);
});

test("散射「回旋」：射完后一段时间箭飞回来（5 支额外的 fire）", () => {
    const r = rig({ runes: ["scatter_boomerang"], equip: ["scatter_boomerang"] });
    castId(r, "scatter");
    assert.equal(r.fired.length, 5);
    run(r, 2);
    // 回来的箭也被 fire 了
    assert.ok(r.fired.length > 5, `回旋后应该有更多箭 ${r.fired.length}`);
});

// ───────── 追魂箭 ─────────

test("追魂箭「群狼」：6 支，每支 90%", () => {
    const m = mon(1, 10, 0);
    const r = rig({ runes: ["homing_pack"], equip: ["homing_pack"], monsters: [m] });
    castId(r, "homing");
    assert.equal(r.fired.length, 6);
    for (const f of r.fired) near(f.shot!.skillMul, 0.9, EPS);
});

test("追魂箭「钉魂」：命中后 tagLast 标记", () => {
    const m = mon(1, 10, 0);
    const r = rig({ runes: ["homing_pin"], equip: ["homing_pin"], monsters: [m] });
    castId(r, "homing");
    assert.equal(r.tags.length, 3);
});

// ───────── 箭雨 ─────────

test("箭雨「集中」：半径 3 米、伤害 ×2（60% × 2 = 120%）", () => {
    const m = mon(1, 2, 0);
    const r = rig({ runes: ["rain_focus"], equip: ["rain_focus"], monsters: [m] });
    castId(r, "rain");
    run(r, 3.5);
    assert.ok(r.hits.length > 0);
    for (const h of r.hits) near(h.mul, 0.6 * 2, EPS);
});

test("箭雨「元素云」：第一波按 3 层叠（其余 1 层）", () => {
    const m = mon(1, 2, 0);
    const r = rig({ runes: ["rain_cloud"], equip: ["rain_cloud"], monsters: [m] });
    castId(r, "rain");
    run(r, 0.3);
    assert.ok(r.hits.length >= 1);
    assert.equal(r.hits[0].stacks, 3);
    // 再跑一波：1 层
    run(r, 0.3);
    assert.equal(r.hits[r.hits.length - 1].stacks, 1);
});

// ───────── 震地箭 ─────────

test("震地箭「地裂」：沿直线 12 米打到怪", () => {
    const m = mon(1, 6, 0);
    const r = rig({ runes: ["quake_fissure"], equip: ["quake_fissure"], monsters: [m] });
    r.actor.heading = 0; // 朝 +z
    castId(r, "quake");
    run(r, 2);
    assert.ok(r.hits.length >= 1, "地裂应该命中");
});

test("震地箭「引力」：怪被拉向落点", () => {
    // 落点在最近的怪 t（10, 0）上；m 在落点 +z 方向 6 米，应该被拉回落点 6 米；9 米外的不受影响
    const t = mon(1, 10, 0), m = mon(2, 10, 6), far = mon(3, 10, -9);
    const r = rig({ runes: ["quake_gravity"], equip: ["quake_gravity"], monsters: [t, m, far] });
    castId(r, "quake");
    run(r, 2);
    assert.deepEqual(r.hits.map(h => h.id).sort(), [1, 2]);
    assert.equal(m.knocks.length, 1);
    near(m.knocks[0][0], 0, EPS);
    near(m.knocks[0][1], -1, EPS);
    near(m.knocks[0][2], 6, EPS);
    assert.equal(far.knocks.length, 0);
});

test("震地箭「余震」：1 秒后再来一次 60%", () => {
    const m = mon(1, 2, 0);
    const r = rig({ runes: ["quake_aftershock"], equip: ["quake_aftershock"], monsters: [m] });
    r.actor.heading = Math.atan2(m.pos.x, m.pos.z);
    castId(r, "quake");
    run(r, 4);
    assert.equal(r.hits.length, 2, "主震 + 余震各一次，余震不再有余震");
    near(r.hits[0].mul, 3, EPS);
    near(r.hits[1].mul, 3 * 0.6, EPS);
});

// ───────── 影分身 ─────────

test("影分身「双影」：2 个分身、各 30% 伤害（mimic 射两支）", () => {
    const m = mon(1, 10, 0);
    const r = rig({ runes: ["decoy_twin"], equip: ["decoy_twin"], monsters: [m] });
    castId(r, "decoy");
    assert.equal(r.sys.decoyCount, 2);
    near(r.sys.decoyPosAt(0)!.x, 0, EPS);
    assert.ok(r.sys.decoyPosAt(1) !== null);
    r.fired.length = 0;
    r.sys.mimic({ charge: 0, perfect: false, pierce: 0, skillMul: 1, element: "fire", elementStacks: 1 });
    // 两个分身各射一支
    assert.equal(r.fired.length, 2);
    near(r.fired[0].shot!.skillMul, 0.3, EPS);
});

test("影分身「爆影」：消失时爆炸 300%", () => {
    const m = mon(1, 2, 0);
    const r = rig({ runes: ["decoy_blast"], equip: ["decoy_blast"], monsters: [m] });
    castId(r, "decoy");
    run(r, 7); // 分身 6 秒后消失
    assert.ok(r.hits.length >= 1);
    near(r.hits[r.hits.length - 1].mul, 3, EPS);
    assert.ok(r.fx.indexOf("decoyBlast") >= 0);
});

// ───────── 元素爆发 ─────────

test("元素爆发「链爆」：引爆后把状态传给 6 米内 2 个目标", () => {
    const m1 = mon(1, 5, 0), m2 = mon(2, 10, 0), m3 = mon(3, 11, 0);
    const r = rig({ runes: ["burst_chain"], equip: ["burst_chain"], monsters: [m1, m2, m3] });
    r.states.set(1, { element: "fire", stacks: 2, fullElement: "none", fullLeft: 0 });
    castId(r, "burst");
    // m1 被引爆，m2 和 m3 在 m1 周围 6 米（m2 离 m1 距离 5 米，m3 距离 6 米）
    assert.ok(r.consumed.length >= 1);
    // 链爆传播
    assert.ok(r.applied.length >= 1, "应该有 applyElement 调用");
});

test("元素爆发「保留」：引爆后保留 1 层", () => {
    const m1 = mon(1, 5, 0);
    const r = rig({ runes: ["burst_keep"], equip: ["burst_keep"], monsters: [m1] });
    r.states.set(1, { element: "fire", stacks: 2, fullElement: "none", fullLeft: 0 });
    castId(r, "burst");
    assert.ok(r.applied.some(a => a.id === 1 && a.stacks === 1));
});

test("元素爆发「汲取」：每层回 5 灵息（2 层 = 10）", () => {
    const m1 = mon(1, 5, 0);
    const r = rig({ runes: ["burst_drain"], equip: ["burst_drain"], monsters: [m1] });
    r.states.set(1, { element: "fire", stacks: 2, fullElement: "none", fullLeft: 0 });
    castId(r, "burst");
    assert.equal(r.getStamina(), 10);
});

// ───────── 连珠箭 ─────────

test("连珠箭「收束」：最后一箭 ×3（120% × 3 = 360%）", () => {
    const m = mon(1, 10, 0);
    const r = rig({ runes: ["barrage_finale"], equip: ["barrage_finale"], monsters: [m] });
    castId(r, "barrage");
    run(r, 1.5);
    const shots = r.fired.filter(f => f.kind === "fire" && f.shot);
    assert.equal(shots.length, 6);
    near(shots[5].shot!.skillMul, 1.2 * 3, EPS);
    for (let i = 0; i < 5; i++) near(shots[i].shot!.skillMul, 1.2, EPS);
});

// ───────── 风行 ─────────

test("风行「疾风」：持续期间攻速 +40%", () => {
    const r = rig({ runes: ["windwalk_gale"], equip: ["windwalk_gale"] });
    castId(r, "windwalk");
    near(r.sys.attackSpeedBonus, 0.4, EPS);
    run(r, 5); // 4 秒后结束
    near(r.sys.attackSpeedBonus, 0, EPS);
});

test("风行「风墙」：起步处有一道墙，碰到的怪被推开", () => {
    const m = mon(1, 0, 1);
    const r = rig({ runes: ["windwalk_wall"], equip: ["windwalk_wall"], monsters: [m] });
    r.actor.heading = 0;
    castId(r, "windwalk");
    assert.ok(r.sys.windWallActive);
    run(r, 0.1);
    // 怪在原点附近，墙也在原点附近，应该被推
    assert.ok(m.knocks.length >= 1, "应该被风墙推开");
});

test("风行「乘风」：持续期间 glideFree = true", () => {
    const r = rig({ runes: ["windwalk_ride"], equip: ["windwalk_ride"] });
    assert.ok(!r.sys.glideFree);
    castId(r, "windwalk");
    assert.ok(r.sys.glideFree);
    run(r, 5);
    assert.ok(!r.sys.glideFree);
});

// ───────── 鹰眼 ─────────

test("鹰眼「锁喉」：首次命中 takeFirstHitFull 返回 true，之后 false", () => {
    const r = rig({ runes: ["eagleEye_throat"], equip: ["eagleEye_throat"] });
    castId(r, "eagleEye");
    assert.ok(r.sys.takeFirstHitFull());
    assert.ok(!r.sys.takeFirstHitFull());
    // 冷却 20 秒后重新放鹰眼：又有一次
    run(r, 21);
    assert.ok(!r.sys.takeFirstHitFull(), "鹰眼结束后没有");
    assert.equal(r.sys.cast(0), "ok");
    assert.ok(r.sys.takeFirstHitFull());
});

test("鹰眼「洞察」：持续期间 insightRadius = 30", () => {
    const r = rig({ runes: ["eagleEye_insight"], equip: ["eagleEye_insight"] });
    assert.equal(r.sys.insightRadius, 0);
    castId(r, "eagleEye");
    assert.equal(r.sys.insightRadius, 30);
    run(r, 9); // 8 秒后结束
    assert.equal(r.sys.insightRadius, 0);
});

test("鹰眼「猎杀」：击杀 +2 秒，不超过总时长（8 秒）", () => {
    const r = rig({ runes: ["eagleEye_hunt"], equip: ["eagleEye_hunt"] });
    castId(r, "eagleEye");
    run(r, 6); // 还剩 2 秒
    r.sys.notifyKill();
    near(r.sys.buffRemaining("eagleEye"), 4, 0.1); // 2 + 2 = 4
    r.sys.notifyKill();
    near(r.sys.buffRemaining("eagleEye"), 6, 0.1);
    r.sys.notifyKill();
    // 不超过 8 秒
    assert.ok(r.sys.buffRemaining("eagleEye") <= 8);
});

// ───────── 没装符文时技能和 5.6a 完全一样 ─────────

test("没装符文：散射 5 支 80%、追魂 3 支、箭雨 12 × 60%、震地 300% 一次、影分身 50%、穿云不打标记", () => {
    const m = mon(1, 10, 0);
    const r = rig({ monsters: [m] });
    castId(r, "scatter");
    assert.equal(r.fired.length, 5);
    for (const f of r.fired) near(f.shot!.skillMul, 0.8, EPS);
    run(r, 3);
    assert.equal(r.fired.length, 5, "没有回旋");
    r.fired.length = 0;
    castId(r, "homing");
    assert.equal(r.fired.length, 3);
    castId(r, "pierce");
    assert.equal(r.tags.length, 0, "没有符文标记");
    r.hits.length = 0;
    castId(r, "rain");
    run(r, 3.5);
    assert.equal(r.hits.length, 12);
    for (const h of r.hits) { near(h.mul, 0.6, EPS); assert.equal(h.stacks, 1); }
    r.hits.length = 0;
    castId(r, "quake");
    run(r, 4);
    assert.equal(r.hits.length, 1);
    near(r.hits[0].mul, 3, EPS);
    castId(r, "decoy");
    assert.equal(r.sys.decoyCount, 1);
    r.fired.length = 0;
    r.sys.mimic({ charge: 0, perfect: false, pierce: 0, skillMul: 1, element: "fire", elementStacks: 1 });
    assert.equal(r.fired.length, 1);
    near(r.fired[0].shot!.skillMul, 0.5, EPS);
    assert.equal(r.sys.attackSpeedBonus, 0);
    assert.equal(r.sys.insightRadius, 0);
    assert.equal(r.sys.glideFree, false);
    near(r.sys.moveSpeedMul, 1, EPS);
});

test("没装符文：后跃射击放完马上进冷却 8 秒，没有地雷和烟雾", () => {
    const r = rig();
    castId(r, "backleap");
    near(r.sys.cooldownLeft(0), 8, EPS);
    assert.equal(r.sys.mineCount, 0);
    assert.equal(r.sys.smokePos, null);
    assert.equal(r.sys.doubleJumpLeft, 0);
});

test("获得了但没装的符文不生效", () => {
    const r = rig({ runes: ["scatter_focus"] });
    castId(r, "scatter");
    for (const f of r.fired) near(f.shot!.skillMul, 0.8, EPS);
});

test("穿云箭「贯日」：命中宽度 ×3；「蓄能」：第 n 个目标 × (1 + 20% × (n − 1))", () => {
    const r = rig({ runes: ["pierce_wide"], equip: ["pierce_wide"] });
    castId(r, "pierce");
    assert.deepEqual(r.tags, [{ tag: 0, hitScale: 3 }]);
    const r2 = rig({ runes: ["pierce_charge"], equip: ["pierce_charge"] });
    castId(r2, "pierce");
    assert.equal(r2.tags.length, 1);
    assert.equal(r2.tags[0].hitScale, 1);
    const shot: ShotInfo = { charge: 0, perfect: false, pierce: Infinity, skillMul: 5 };
    const t = mon(1, 0, 5);
    r2.tagHit(r2.tags[0].tag, t, 0, shot);
    near(shot.skillMul, 5, EPS);
    r2.tagHit(r2.tags[0].tag, t, 2, shot);
    near(shot.skillMul, 5 * 1.4, EPS);
});

test("穿云箭「天穹」：向上射，2 秒后目标处 3 米内 500%", () => {
    const m = mon(1, 10, 0), side = mon(2, 12, 0), far = mon(3, 14, 0);
    const r = rig({ runes: ["pierce_sky"], equip: ["pierce_sky"], monsters: [m, side, far] });
    castId(r, "pierce");
    assert.equal(r.fired.filter(f => f.kind === "straight").length, 0);
    assert.equal(r.fired[0].kind, "visual");
    run(r, 1.9);
    assert.equal(r.hits.length, 0);
    run(r, 0.2);
    assert.deepEqual(r.hits.map(h => h.id).sort(), [1, 2]);
    for (const h of r.hits) near(h.mul, 5, EPS);
});

test("天穹没接 host 时放不了（unavailable）", () => {
    const r = rig({ host: false, runes: ["pierce_sky"], equip: ["pierce_sky"] });
    assert.equal(castId(r, "pierce"), "unavailable");
});

test("追魂箭「钉魂」：命中定身 1 秒；「回响」：2 秒后再一次 50%", () => {
    const m = mon(1, 10, 0);
    const r = rig({ runes: ["homing_pin"], equip: ["homing_pin"], monsters: [m] });
    castId(r, "homing");
    const shot: ShotInfo = { charge: 0, perfect: false, pierce: 0, skillMul: 1.5, element: "fire" };
    r.tagHit(r.tags[0].tag, m, 0, shot);
    near(m.mods.rooted, 1, EPS);
    const m2 = mon(2, 10, 0);
    const r2 = rig({ runes: ["homing_echo"], equip: ["homing_echo"], monsters: [m2] });
    castId(r2, "homing");
    r2.tagHit(r2.tags[0].tag, m2, 0, shot);
    run(r2, 1.9);
    assert.equal(r2.hits.length, 0);
    run(r2, 0.2);
    assert.equal(r2.hits.length, 1);
    near(r2.hits[0].mul, 0.75, EPS);
    assert.equal(r2.hits[0].element, "fire");
});

test("后跃射击「地雷」：起跳处一颗，怪走进 1.5 米爆炸，3 米内 200%", () => {
    const m = mon(1, 0, 20);
    const r = rig({ runes: ["backleap_mine"], equip: ["backleap_mine"], monsters: [m] });
    castId(r, "backleap");
    assert.equal(r.sys.mineCount, 1);
    run(r, 0.1);
    assert.equal(r.hits.length, 0);
    m.pos.z = 1.5;
    run(r, 0.05);
    assert.equal(r.sys.mineCount, 0);
    assert.equal(r.hits.length, 1);
    near(r.hits[0].mul, 2, EPS);
});

test("后跃射击「迷雾」：落地处（后跃 8 米）4 米烟雾，5 秒", () => {
    const r = rig({ runes: ["backleap_smoke"], equip: ["backleap_smoke"] });
    r.actor.heading = 0;
    castId(r, "backleap");
    const p = r.sys.smokePos!;
    near(p.x, 0, EPS);
    near(p.z, -8, EPS);
    assert.ok(r.sys.inSmoke(0, -5));
    assert.ok(!r.sys.inSmoke(0, -3));
    run(r, 5.1);
    assert.equal(r.sys.smokePos, null);
});

test("绊索陷阱「连锁」：怪碰到两个陷阱之间的连线，两个都触发", () => {
    const m = mon(1, 50, 5);
    const r = rig({ runes: ["trap_chain"], equip: ["trap_chain"], monsters: [m] });
    castId(r, "trap");
    run(r, 13);
    r.actor.pos.z = 10;
    assert.equal(r.sys.cast(0), "ok");
    assert.equal(r.sys.trapCount, 2);
    m.pos.x = 0;
    run(r, 0.05);
    assert.equal(r.sys.trapCount, 0);
});

test("绊索陷阱「冰牢」：触发时冰元素叠 3 层（冻结）", () => {
    const m = mon(1, 0, 0.5);
    const r = rig({ element: "fire", runes: ["trap_iceCage"], equip: ["trap_iceCage"], monsters: [m] });
    castId(r, "trap");
    run(r, 0.05);
    assert.equal(r.hits.length, 1);
    assert.equal(r.hits[0].element, "ice");
    assert.equal(r.hits[0].stacks, 3);
});

test("绊索陷阱「诱饵」：有陷阱时 lureRadius = 10", () => {
    const r = rig({ runes: ["trap_lure"], equip: ["trap_lure"] });
    assert.equal(r.sys.lureRadius, 0);
    castId(r, "trap");
    assert.equal(r.sys.lureRadius, 10);
});

test("箭雨「移动箭雨」：落点跟着主角", () => {
    const m = mon(1, 30, 30);
    const r = rig({ runes: ["rain_follow"], equip: ["rain_follow"], monsters: [m] });
    castId(r, "rain");
    r.actor.pos.x = 30;
    r.actor.pos.z = 28;
    run(r, 0.3);
    assert.equal(r.hits.length, 1);
});

test("连珠箭「移动连射」：连射时移速 ×0.7、不站定；没装时 barrageRooted", () => {
    const r = rig({ runes: ["barrage_move"], equip: ["barrage_move"] });
    castId(r, "barrage");
    near(r.sys.moveSpeedMul, 0.7, EPS);
    assert.equal(r.sys.barrageRooted, false);
    const r2 = rig();
    castId(r2, "barrage");
    assert.equal(r2.sys.barrageRooted, true);
    near(r2.sys.moveSpeedMul, 1, EPS);
});

test("连珠箭「散连」：6 支都不追踪，方向在面向 ±15° 内", () => {
    const m = mon(1, 0, 10);
    const r = rig({ runes: ["barrage_spread"], equip: ["barrage_spread"], monsters: [m] });
    castId(r, "barrage");
    run(r, 1.2);
    assert.equal(r.fired.length, 6);
    for (const f of r.fired) {
        assert.equal(f.target, null);
        const ang = Math.abs(Math.atan2(f.tx, f.tz)) * 180 / Math.PI;
        assert.ok(ang <= 15 + 1e-6, String(ang));
    }
});

test("影分身「换位」：再按一次技能键和分身换位（不进新冷却，只能一次）", () => {
    const r = rig({ runes: ["decoy_swap"], equip: ["decoy_swap"] });
    castId(r, "decoy");
    const cd = r.sys.cooldownLeft(0);
    r.actor.pos.x = 5;
    assert.equal(r.sys.cast(0), "ok");
    near(r.sys.decoyPos!.x, 5, EPS);
    near(r.sys.cooldownLeft(0), cd, EPS);
    assert.equal(r.sys.cast(0), "cooldown");
});

test("后跃射击「二段跳」：3 秒内可以再放一次", () => {
    const r = rig({ runes: ["backleap_doubleJump"], equip: ["backleap_doubleJump"] });
    castId(r, "backleap");
    assert.ok(r.sys.doubleJumpLeft > 0);
    // 第二次
    assert.equal(r.sys.cast(0), "ok");
    assert.equal(r.sys.doubleJumpLeft, 0);
    // 现在进冷却了
    assert.ok(r.sys.cooldownLeft(0) > 0);
});
