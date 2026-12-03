/**
 * 任务 5.6a 技能 12 个 + 换技能的测试：技能表数值、换技能（脱战、槽开放、学会、互换）、冷却跟着技能走、技能栏存档，
 * 以及新增 10 个技能的效果（穿云箭、绊索陷阱、追魂箭、箭雨、震地箭、影分身、元素爆发、连珠箭、风行、鹰眼）。
 * 期望值都是设计文档的字面量（设计 04 §3.1、§3.2；计划修订 #51），"5.6a 定"的手感参数也写字面量，不从被测模块 import 常量再算。
 * 主角、箭、怪物、host 都是结构相同的假对象（SkillSystem 只认接口）。
 */
import { test, assert, near } from "./run.ts";
import { SkillBar, SkillSystem, burstMul, type SkillHost, type SkillTarget } from "../../src/game/combat/Skills.ts";
import { SKILLS, learnedSkills, skillDef } from "../../src/data/Skills.ts";
import type { ShotInfo } from "../../src/world/Targets.ts";

const EPS = 1e-9;

// ---------------- 技能表（设计 04 §3.2） ----------------

test("技能表：12 个技能的解锁等级 1、5、10……55，id 不重复", () => {
    assert.equal(SKILLS.length, 12);
    assert.deepEqual(SKILLS.map(s => s.unlockLevel), [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    assert.deepEqual(SKILLS.map(s => s.name),
        ["散射", "后跃射击", "穿云箭", "绊索陷阱", "追魂箭", "箭雨", "震地箭", "影分身", "元素爆发", "连珠箭", "风行", "鹰眼"]);
    assert.equal(new Set(SKILLS.map(s => s.id)).size, 12);
    for (const s of SKILLS) assert.ok(s.desc.length > 0, s.id);
});

test("技能表：冷却 6、8、10、12、8、14、12、25、18、10、16、20 秒", () => {
    assert.deepEqual(SKILLS.map(s => s.cooldown), [6, 8, 10, 12, 8, 14, 12, 25, 18, 10, 16, 20]);
});

test("技能表：新增 10 个技能的倍率、支数、范围、时长按设计 04 §3.2", () => {
    const d = (id: string) => { const x = skillDef(id); assert.ok(x, id); return x!; };
    near(d("pierce").mul, 5, EPS); assert.equal(d("pierce").range, 40);
    near(d("trap").mul, 1.5, EPS); assert.equal(d("trap").rootTime, 2); assert.equal(d("trap").maxCount, 2);
    near(d("homing").mul, 1.5, EPS); assert.equal(d("homing").arrows, 3);
    near(d("rain").mul, 0.6, EPS); assert.equal(d("rain").arrows, 12); assert.equal(d("rain").radius, 6); assert.equal(d("rain").duration, 3);
    near(d("quake").mul, 3, EPS); assert.equal(d("quake").radius, 5);
    assert.equal(d("decoy").duration, 6); near(d("decoy").mimicMul ?? 0, 0.5, EPS);
    near(d("burst").mul, 4, EPS); near(d("burst").perStack ?? 0, 1, EPS);
    near(d("barrage").mul, 1.2, EPS); assert.equal(d("barrage").arrows, 6); assert.equal(d("barrage").duration, 1);
    assert.equal(d("windwalk").duration, 4); near(d("windwalk").moveSpeed ?? 0, 0.5, EPS); assert.equal(d("windwalk").dodgeFree, true);
    assert.equal(d("eagleEye").duration, 8); near(d("eagleEye").critRate ?? 0, 0.3, EPS); near(d("eagleEye").rangeBonus ?? 0, 0.5, EPS);
});

test("learnedSkills：1 级 1 个，之后每 5 级 1 个（14 级 3 个、15 级 4 个、55 级 12 个）", () => {
    assert.deepEqual(learnedSkills(1).map(s => s.id), ["scatter"]);
    assert.equal(learnedSkills(4).length, 1);
    assert.equal(learnedSkills(5).length, 2);
    assert.equal(learnedSkills(14).length, 3);
    assert.equal(learnedSkills(15).length, 4);
    assert.equal(learnedSkills(55).length, 12);
});

test("元素爆发倍率：400%，每层 +100%（0 层 4、2 层 6、3 层 7）", () => {
    const b = skillDef("burst")!;
    near(burstMul(b, 0), 4, EPS);
    near(burstMul(b, 2), 6, EPS);
    near(burstMul(b, 3), 7, EPS);
});

// ---------------- 换技能（设计 04 §3.1） ----------------

test("换技能：槽 3 在 15 级开放，装上绊索陷阱；14 级装不了（槽没开）", () => {
    const b = new SkillBar();
    assert.equal(b.equip(2, "trap", 14), "slotLocked");
    assert.equal(b.equip(2, "trap", 15), "ok");
    assert.equal(b.skill(2), "trap");
});

test("换技能：没学会的技能装不了；不认识的技能、越界的槽报错", () => {
    const b = new SkillBar();
    assert.equal(b.equip(0, "pierce", 9), "skillLocked");
    assert.equal(b.equip(0, "pierce", 10), "ok");
    assert.equal(b.equip(0, "nope", 60), "badSkill");
    assert.equal(b.equip(3, "scatter", 60), "badSlot");
    assert.equal(b.equip(-1, "scatter", 60), "badSlot");
});

test("换技能：同一个技能只能装一个槽，装到别的槽时两个槽互换", () => {
    const b = new SkillBar();
    assert.equal(b.equip(1, "scatter", 15), "ok");
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["backleap", "scatter", null]);
    assert.equal(b.equip(2, "scatter", 15), "ok");
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["backleap", null, "scatter"]);
    assert.equal(b.unequip(2), true);
    assert.equal(b.unequip(2), false, "已经空了");
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["backleap", null, null]);
});

test("换技能：冷却跟着技能走，卸下再装上、换槽都不清冷却", () => {
    const b = new SkillBar();
    b.startCooldown(0, 6);
    b.update(1);
    b.unequip(0);
    assert.equal(b.cooldownLeft(0), 0, "空槽没有冷却");
    b.update(1);   // 卸下时冷却照走
    b.equip(1, "scatter", 5);
    near(b.cooldownLeft(1), 4, EPS);
    near(b.cooldownTotal(1), 6, EPS);
    assert.equal(b.cooldownLeft(0), 0);
});

// ---------------- SkillSystem 的假对象 ----------------

interface Fired { kind: "fire" | "straight" | "visual"; from: { x: number; y: number; z: number }; tx: number; ty: number; tz: number; target: unknown; shot: ShotInfo | null; dist?: number; speed?: number; element?: string }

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

function rig(opts: { level?: number; element?: string; monsters?: Mon[]; host?: boolean; straight?: boolean; visual?: boolean } = {}) {
    const actor = {
        pos: { x: 0, z: 0 }, heading: 0, dead: false, dodging: false,
        muzzle(out: { setValue(x: number, y: number, z: number): void }) { out.setValue(this.pos.x, 1.4, this.pos.z); },
        syncNode() { },
        requestLeap() { return true; },
    };
    const fired: Fired[] = [];
    const copy = (s: ShotInfo) => ({ ...s });
    const arrows: {
        fire: (...a: any[]) => void; fireStraight?: (...a: any[]) => void; fireVisual?: (...a: any[]) => void;
    } = {
        fire(from: any, tx: number, ty: number, tz: number, target: unknown, shot: ShotInfo) {
            fired.push({ kind: "fire", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target, shot: copy(shot) });
        },
    };
    if (opts.straight !== false) arrows.fireStraight = (from: any, tx: number, ty: number, tz: number, dist: number, speed: number, shot: ShotInfo) => {
        fired.push({ kind: "straight", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target: null, shot: copy(shot), dist, speed });
    };
    if (opts.visual !== false) arrows.fireVisual = (from: any, tx: number, ty: number, tz: number, element: string) => {
        fired.push({ kind: "visual", from: { x: from.x, y: from.y, z: from.z }, tx, ty, tz, target: null, shot: null, element });
    };
    const monsters = opts.monsters ?? [];
    const ranges: number[] = [];
    const targets = {
        nearest(pos: { x: number; z: number }, range: number) {
            ranges.push(range);
            let best: Mon | null = null, bd = Infinity;
            for (const m of monsters) {
                if (m.dead || m.mods.hidden) continue;
                const d = Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z);
                if (d <= range && d < bd) { best = m; bd = d; }
            }
            return best;
        },
    };
    const lv = { level: opts.level ?? 60 };
    const el = { element: opts.element ?? "fire" };
    const sys = new SkillSystem({ actor, arrows, targets, element: el, level: () => lv.level, noReadout: true, rng: seq() });
    const hits: { id: number; mul: number; element: string; stacks: number }[] = [];
    const fx: string[] = [];
    const states = new Map<number, { element: string; stacks: number; fullElement: string; fullLeft: number }>();
    const consumed: number[] = [];
    const host: SkillHost = {
        get targets() { return monsters; },
        hit(t, mul, element, stacks) { hits.push({ id: (t as Mon).id, mul, element, stacks }); },
        elementState: t => states.get((t as Mon).id) ?? null,
        consumeElement: t => { consumed.push((t as Mon).id); },
        fx: kind => { fx.push(kind); },
    };
    if (opts.host !== false) sys.host = host;
    return { sys, actor, fired, monsters, hits, fx, states, consumed, lv, el, ranges };
}

/** 确定的伪随机序列（测试用 rng） */
function seq(): () => number {
    let i = 0;
    return () => { i = (i + 1) % 7; return i / 7; };
}

/** 把技能装到槽 0 再放（60 级、不在战斗） */
function castId(r: ReturnType<typeof rig>, id: string) {
    assert.equal(r.sys.equip(0, id), "ok");
    return r.sys.cast(0);
}

/** 推进 sec 秒（每步 step） */
function run(r: ReturnType<typeof rig>, sec: number, step = 0.05) {
    const n = Math.round(sec / step);
    for (let i = 0; i < n; i++) r.sys.update(step);
}

// ---------------- 换技能（SkillSystem） ----------------

test("换技能：战斗中不能换也不能卸（脱战 5 秒后才行）；换成功调 onLoadoutChanged", () => {
    const r = rig({ level: 15 });
    let changed = 0;
    r.sys.onLoadoutChanged = () => changed++;
    let combat = true;
    r.sys.inCombat = () => combat;
    assert.equal(r.sys.equip(2, "trap"), "combat");
    assert.equal(r.sys.unequip(0), "combat");
    assert.equal(changed, 0);
    combat = false;
    assert.equal(r.sys.equip(2, "trap"), "ok");
    assert.equal(changed, 1);
    assert.equal(r.sys.equip(2, "trap"), "ok", "本来就装着");
    assert.equal(changed, 1, "没变化不调");
    assert.equal(r.sys.unequip(2), "ok");
    assert.equal(changed, 2);
    assert.equal(r.sys.unequip(2), "badSlot");
    assert.equal(r.sys.learned("trap"), true);
    assert.equal(r.sys.learned("homing"), false);
});

// ---------------- 存档 ----------------

test("存档：saveKey skills；往返后各槽一样；旧存档（undefined）按默认散射、后跃射击、空", () => {
    const b = new SkillBar();
    assert.equal(b.saveKey, "skills");
    b.equip(0, "rain", 60);
    b.equip(2, "scatter", 60);
    const data = JSON.parse(JSON.stringify(b.serialize()));
    assert.deepEqual(data, { slots: ["rain", "backleap", "scatter"] });
    const c = new SkillBar();
    c.deserialize(data);
    assert.deepEqual([c.skill(0), c.skill(1), c.skill(2)], ["rain", "backleap", "scatter"]);
    c.deserialize(undefined);
    assert.deepEqual([c.skill(0), c.skill(1), c.skill(2)], ["scatter", "backleap", null]);
});

test("存档：不认识的 id、重复的 id 当空槽；槽数不够按默认补（默认技能已装时留空）；读档清冷却", () => {
    const b = new SkillBar();
    b.deserialize({ slots: ["nope", "rain", "rain"] });
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], [null, "rain", null]);
    b.deserialize({ slots: ["backleap"] });
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["backleap", null, null]);
    b.deserialize({ slots: [null] });
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], [null, "backleap", null]);
    b.deserialize({ slots: "bad" } as unknown as { slots: string[] });
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["scatter", "backleap", null]);
    b.startCooldown(0, 6);
    b.deserialize({ slots: ["scatter", null, null] });
    assert.equal(b.cooldownLeft(0), 0);
});

// ---------------- 各技能 ----------------

test("穿云箭：直线箭 40 米、500%、穿透全部（Infinity），带元素 1 层；之后的技能箭不再穿透", () => {
    const m = mon(1, 0, 10);
    const r = rig({ monsters: [m], element: "ice" });
    assert.equal(castId(r, "pierce"), "ok");
    assert.equal(r.fired.length, 1);
    const f = r.fired[0];
    assert.equal(f.kind, "straight");
    assert.equal(f.dist, 40);
    assert.equal(f.speed, 60);
    near(f.shot!.skillMul, 5, EPS);
    assert.equal(f.shot!.pierce, Infinity);
    assert.equal(f.shot!.element, "ice");
    assert.equal(f.shot!.elementStacks, 1);
    near(r.sys.cooldownLeft(0), 10, EPS);
    // 后面的散射不穿透
    r.sys.equip(1, "scatter");
    r.sys.cast(1);
    for (const g of r.fired.slice(1)) assert.equal(g.shot!.pierce, 0);
});

test("穿云箭：箭不支持直线时退回普通箭，落点在面向 40 米处", () => {
    const r = rig({ straight: false });
    r.actor.heading = Math.PI / 2;
    castId(r, "pierce");
    assert.equal(r.fired.length, 1);
    assert.equal(r.fired[0].kind, "fire");
    near(r.fired[0].tx, 40, 1e-9);
    near(r.fired[0].tz, 0, 1e-9);
    assert.equal(r.fired[0].shot!.pierce, Infinity);
});

test("绊索陷阱：没接 host 放不了（unavailable，不进冷却）", () => {
    const r = rig({ host: false });
    r.sys.equip(0, "trap");
    assert.equal(r.sys.cast(0), "unavailable");
    assert.equal(r.sys.cooldownLeft(0), 0);
});

test("绊索陷阱：脚下放下，怪走进 1.5 米触发，2.5 米内每只 150% 并定身 2 秒；免控的不定身；触发后陷阱消失", () => {
    const a = mon(1, 0, 10), b = mon(2, 2, 10), c = mon(3, 0, 20);
    b.mods.controlImmune = true;
    const r = rig({ monsters: [a, b, c], element: "wind" });
    assert.equal(castId(r, "trap"), "ok");
    assert.equal(r.sys.trapCount, 1);
    run(r, 0.5);
    assert.equal(r.hits.length, 0, "没人踩");
    a.pos.z = 1.9;   // 1.9 ≤ 1.5 + 0.5
    b.pos.x = 2; b.pos.z = 1.5;   // 离陷阱 2.5 米 ≤ 2.5 + 0.5
    r.sys.update(0.05);
    assert.deepEqual(r.hits.map(h => h.id).sort(), [1, 2]);
    for (const h of r.hits) { near(h.mul, 1.5, EPS); assert.equal(h.element, "wind"); assert.equal(h.stacks, 1); }
    assert.equal(a.mods.rooted, 2);
    assert.equal(b.mods.rooted, 0, "免控");
    assert.equal(c.mods.rooted, 0, "离得远");
    assert.equal(r.sys.trapCount, 0);
    assert.ok(r.fx.includes("trapPlaced") && r.fx.includes("trapTriggered"));
});

test("绊索陷阱：最多 2 个，放第 3 个时替换最早的；没触发 60 秒后消失", () => {
    const r = rig();
    r.sys.equip(0, "trap");
    r.actor.pos.x = 1; r.sys.cast(0); r.sys.update(12);
    r.actor.pos.x = 2; r.sys.cast(0); r.sys.update(12);
    r.actor.pos.x = 3; r.sys.cast(0);
    assert.equal(r.sys.trapCount, 2);
    const xs = [r.sys.trapAt(0)?.x, r.sys.trapAt(1)?.x].sort();
    assert.deepEqual(xs, [2, 3]);
    r.sys.update(35.9);   // 第 2 个放了 47.9 秒
    assert.equal(r.sys.trapCount, 2);
    r.sys.update(12.2);   // 第 2 个到 60.1 秒
    assert.equal(r.sys.trapCount, 1);
    r.sys.update(60);
    assert.equal(r.sys.trapCount, 0);
    assert.ok(r.fx.includes("trapExpired"));
});

test("追魂箭：3 支追踪箭各 150%，依次分给最近的目标（2 个目标时 近、远、近）", () => {
    const near1 = mon(1, 0, 5), far1 = mon(2, 3, 9), out = mon(3, 0, 40);
    const r = rig({ monsters: [far1, out, near1] });
    castId(r, "homing");
    assert.equal(r.fired.length, 3);
    assert.deepEqual(r.fired.map(f => (f.target as Mon).id), [1, 2, 1]);
    for (const f of r.fired) { near(f.shot!.skillMul, 1.5, EPS); assert.equal(f.shot!.elementStacks, 1); }
});

test("追魂箭：没有目标时朝面向 30° 扇形射 3 支，不追踪", () => {
    const r = rig();
    castId(r, "homing");
    assert.equal(r.fired.length, 3);
    const ang = r.fired.map(f => Math.round(Math.atan2(f.tx, f.tz) * 180 / Math.PI));
    assert.deepEqual(ang, [-15, 0, 15]);
    assert.equal(r.fired.filter(f => f.target).length, 0);
});

test("箭雨：落在目标处，3 秒内 12 波（每 0.25 秒），每波对 6 米内每只 60%；之外的不受伤；不用 Math.random", () => {
    const a = mon(1, 0, 10), b = mon(2, 6, 10), c = mon(3, 0, 17);
    const r = rig({ monsters: [a, b, c], element: "thunder" });
    const orig = Math.random;
    Math.random = () => { throw new Error("不该用 Math.random"); };
    try {
        assert.equal(castId(r, "rain"), "ok");
        assert.equal(r.hits.length, 0, "第一波在 0.25 秒");
        r.sys.update(0.24);
        assert.equal(r.hits.length, 0);
        r.sys.update(0.01);
        assert.equal(r.hits.length, 2);
        run(r, 2.75, 0.05);
    } finally { Math.random = orig; }
    assert.equal(r.hits.filter(h => h.id === 1).length, 12);
    assert.equal(r.hits.filter(h => h.id === 2).length, 12, "6 米加命中半径");
    assert.equal(r.hits.filter(h => h.id === 3).length, 0);
    for (const h of r.hits) { near(h.mul, 0.6, EPS); assert.equal(h.element, "thunder"); assert.equal(h.stacks, 1); }
    assert.equal(r.sys.busy, false);
    // 表现：每波 3 支，落点都在 6 米内
    const vis = r.fired.filter(f => f.kind === "visual");
    assert.equal(vis.length, 36);
    for (const v of vis) assert.ok(Math.hypot(v.tx - 0, v.tz - 10) <= 6 + 1e-9);
    run(r, 5);
    assert.equal(r.hits.length, 24, "结束后不再落");
});

test("箭雨：没有目标时落在面前 10 米", () => {
    const m = mon(1, 0, 10);
    m.mods.hidden = true;   // 自动瞄准选不到
    const r = rig({ monsters: [m] });
    castId(r, "rain");
    run(r, 0.3);
    assert.equal(r.hits.length, 1, "面前 10 米正好是它");
});

test("震地箭：按箭的飞行时间落地（0.35 + 距离/26），5 米内 300%、向外击退 3 米、定身 0.8 秒", () => {
    const a = mon(1, 0, 13), b = mon(2, 4, 13), c = mon(3, 0, 25);
    const r = rig({ monsters: [a, b, c] });
    castId(r, "quake");
    const vis = r.fired.filter(f => f.kind === "visual");
    assert.equal(vis.length, 1);
    near(vis[0].tz, 13, EPS);
    // 飞行时间 0.35 + 13 / 26 = 0.85 秒
    r.sys.update(0.8);
    assert.equal(r.hits.length, 0);
    r.sys.update(0.06);
    assert.deepEqual(r.hits.map(h => h.id).sort(), [1, 2]);
    for (const h of r.hits) near(h.mul, 3, EPS);
    assert.equal(b.knocks.length, 1);
    near(b.knocks[0][0], 1, EPS); near(b.knocks[0][1], 0, EPS); assert.equal(b.knocks[0][2], 3);
    // 正好在落点上的朝主角反方向推
    near(a.knocks[0][1], 1, EPS);
    assert.equal(a.mods.rooted, 0.8);
    assert.equal(c.knocks.length, 0);
    assert.ok(r.fx.includes("quake"));
});

test("影分身：留在原地 6 秒；主角放普攻时分身朝它最近的怪射一支 50% 的箭（不暴击、不算蓄力）", () => {
    const m = mon(1, 5, 0);
    const r = rig({ monsters: [m] });
    castId(r, "decoy");
    assert.deepEqual(r.sys.decoyPos, { x: 0, z: 0 });
    r.actor.pos.x = 30;   // 主角走开，分身留着
    r.sys.mimic({ charge: 1, perfect: true, pierce: 0, skillMul: 2, crit: true, charged: true, element: "fire", elementStacks: 3 });
    assert.equal(r.fired.length, 1);
    const f = r.fired[0];
    near(f.from.x, 0, EPS);
    assert.equal(f.target, m);
    near(f.shot!.skillMul, 1, EPS);
    assert.equal(f.shot!.crit, false);
    assert.equal(f.shot!.perfect, false);
    assert.equal(f.shot!.charged, false);
    assert.equal(f.shot!.element, "fire");
    assert.equal(f.shot!.elementStacks, 3);
    r.sys.update(5.9);
    assert.ok(r.sys.decoyPos);
    r.sys.update(0.2);
    assert.equal(r.sys.decoyPos, null);
    r.sys.mimic({ charge: 0, perfect: false, pierce: 0, skillMul: 1 });
    assert.equal(r.fired.length, 1, "分身没了不再射");
    assert.ok(r.fx.includes("decoyStart") && r.fx.includes("decoyEnd"));
});

test("元素爆发：没有目标时 noTarget、不进冷却；2 层冰 → 600% 冰伤、不叠层、清状态", () => {
    const m = mon(1, 0, 8);
    const r = rig({ monsters: [] });
    r.sys.equip(0, "burst");
    assert.equal(r.sys.cast(0), "noTarget");
    assert.equal(r.sys.cooldownLeft(0), 0);
    r.monsters.push(m);
    r.states.set(1, { element: "ice", stacks: 2, fullElement: "none", fullLeft: 0 });
    assert.equal(r.sys.cast(0), "ok");
    assert.equal(r.hits.length, 1);
    near(r.hits[0].mul, 6, EPS);
    assert.equal(r.hits[0].element, "ice");
    assert.equal(r.hits[0].stacks, 0);
    assert.deepEqual(r.consumed, [1]);
    near(r.sys.cooldownLeft(0), 18, EPS);
});

test("元素爆发：叠满状态按 3 层算（700%）；没有状态时 400% 当前元素、不清状态", () => {
    const m = mon(1, 0, 8);
    const r = rig({ monsters: [m], element: "wind" });
    r.states.set(1, { element: "none", stacks: 0, fullElement: "thunder", fullLeft: 2 });
    castId(r, "burst");
    near(r.hits[0].mul, 7, EPS);
    assert.equal(r.hits[0].element, "thunder");
    r.states.delete(1);
    r.sys.update(18);
    r.sys.cast(0);
    near(r.hits[1].mul, 4, EPS);
    assert.equal(r.hits[1].element, "wind");
    assert.deepEqual(r.consumed, [1], "第二次没状态，不清");
});

test("连珠箭：1 秒内 6 连射（0、0.2……1.0 秒），每支 120% 追踪目标", () => {
    const m = mon(1, 0, 10);
    const r = rig({ monsters: [m] });
    castId(r, "barrage");
    assert.equal(r.fired.length, 1);
    r.sys.update(0.19);
    assert.equal(r.fired.length, 1);
    r.sys.update(0.01);
    assert.equal(r.fired.length, 2);
    run(r, 0.8, 0.1);
    assert.equal(r.fired.length, 6);
    run(r, 1);
    assert.equal(r.fired.length, 6);
    for (const f of r.fired) { near(f.shot!.skillMul, 1.2, EPS); assert.equal(f.target, m); }
});

test("连珠箭：翻滚、倒地时中断", () => {
    const r = rig();
    castId(r, "barrage");
    r.sys.update(0.2);
    assert.equal(r.fired.length, 2);
    r.actor.dodging = true;
    run(r, 1);
    assert.equal(r.fired.length, 2);
});

test("风行：4 秒内移速 ×1.5、翻滚不耗灵息，之后恢复", () => {
    const r = rig();
    assert.equal(r.sys.moveSpeedMul, 1);
    assert.equal(r.sys.dodgeFree, false);
    castId(r, "windwalk");
    near(r.sys.moveSpeedMul, 1.5, EPS);
    assert.equal(r.sys.dodgeFree, true);
    r.sys.update(3.9);
    assert.equal(r.sys.dodgeFree, true);
    r.sys.update(0.2);
    assert.equal(r.sys.moveSpeedMul, 1);
    assert.equal(r.sys.dodgeFree, false);
});

test("鹰眼：8 秒内暴击率 +30%、射程 ×1.5（自动瞄准距离 28 → 42 米）", () => {
    const m = mon(1, 0, 35);   // 超出原来的 28 米
    const r = rig({ monsters: [m] });
    assert.equal(r.sys.critBonus, 0);
    assert.equal(r.sys.rangeMul, 1);
    castId(r, "eagleEye");
    near(r.sys.critBonus, 0.3, EPS);
    near(r.sys.rangeMul, 1.5, EPS);
    r.sys.equip(1, "homing");
    r.sys.cast(1);
    near(r.ranges[r.ranges.length - 1], 42, 1e-9);
    assert.equal(r.fired[0].target, m, "35 米的目标能选到");
    r.sys.update(8.1);
    assert.equal(r.sys.critBonus, 0);
    assert.equal(r.sys.rangeMul, 1);
});

test("clearEffects：清掉陷阱、箭雨、分身、增益，冷却不动", () => {
    const r = rig({ monsters: [mon(1, 0, 10)] });
    r.sys.equip(0, "trap"); r.sys.equip(1, "rain"); r.sys.equip(2, "windwalk");
    r.sys.cast(0); r.sys.cast(1); r.sys.cast(2);
    r.sys.clearEffects();
    assert.equal(r.sys.trapCount, 0);
    assert.equal(r.sys.busy, false);
    assert.equal(r.sys.moveSpeedMul, 1);
    near(r.sys.cooldownLeft(0), 12, EPS);
    const n = r.hits.length;
    run(r, 3);
    assert.equal(r.hits.length, n, "箭雨不再落");
});
