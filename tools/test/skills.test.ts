/**
 * 任务 3.5 技能栏的测试：槽位开放、冷却和冷却缩减、释放条件、散射、后跃射击、暂停、HUD 的纯逻辑、键位。
 * 期望值都是设计文档的字面量（设计 04 §3.1、§3.2；设计 02 §2；计划修订 #51），不从被测模块 import 常量再算。
 * 主角、箭、怪物用结构相同的假对象（SkillSystem 只认接口）；后跃的位移和无敌用真实的 Player 原型 + DodgeControl（不建 Laya 模型）。
 */
import { test, assert, near } from "./run.ts";
import { SkillBar, SkillSystem, cooldownFor, fanHeadings } from "../../src/game/combat/Skills.ts";
import { SKILLS, skillDef } from "../../src/data/Skills.ts";
import { DodgeControl, DodgeMotion } from "../../src/game/actors/Dodge.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";
import { ChargeTimer } from "../../src/game/actors/Charge.ts";
import { Player } from "../../src/game/actors/Player.ts";
import { INPUT_BINDINGS, TOUCH_BUTTONS } from "../../src/data/Input.ts";
import { cooldownFraction, cooldownLabel, cooldownLabelKey } from "../../src/ui/HudData.ts";
import { pcWheelLayout } from "../../src/ui/HudLayout.ts";
import type { ShotInfo } from "../../src/world/Targets.ts";

const EPS = 1e-9;
const DEG = Math.PI / 180;

// ---------------- 技能表（设计 04 §3.2） ----------------

test("技能表：散射 1 级 6 秒 5 × 80% 60°；后跃射击 5 级 8 秒 200% 8 米", () => {
    const sc = skillDef("scatter"), bl = skillDef("backleap");
    assert.ok(sc && bl);
    assert.equal(sc.name, "散射");
    assert.equal(sc.unlockLevel, 1);
    assert.equal(sc.cooldown, 6);
    assert.equal(sc.arrows, 5);
    near(sc.mul, 0.8, EPS);
    assert.equal(sc.spreadDeg, 60);
    assert.equal(bl.name, "后跃射击");
    assert.equal(bl.unlockLevel, 5);
    assert.equal(bl.cooldown, 8);
    assert.equal(bl.arrows, 1);
    near(bl.mul, 2, EPS);
    assert.equal(bl.leapDist, 8);
    assert.ok(bl.leapTime > 0);
    // 5.6a 补齐设计 04 §3.2 的 12 个主动技能（原来断言"阶段 3 只有两个技能"，改为 12；其余 10 个的数值在 skills5.test.ts）
    assert.equal(SKILLS.length, 12, "设计 04 §3.2 共 12 个主动技能");
    assert.equal(new Set(SKILLS.map(s => s.id)).size, SKILLS.length);
    assert.equal(skillDef("nope"), undefined);
    assert.equal(skillDef(null), undefined);
});

// ---------------- 槽位（设计 04 §3.1） ----------------

const st = (level: number, extra: Partial<{ dodging: boolean; dead: boolean }> = {}) => ({ level, dodging: false, dead: false, ...extra });

test("三个槽按 1、5、15 级开放；槽 1 散射、槽 2 后跃射击、槽 3 空", () => {
    const b = new SkillBar();
    assert.equal(b.count, 3);
    assert.deepEqual([b.skill(0), b.skill(1), b.skill(2)], ["scatter", "backleap", null]);
    assert.deepEqual([b.unlockLevel(0), b.unlockLevel(1), b.unlockLevel(2)], [1, 5, 15]);
    assert.deepEqual([0, 1, 2].map(i => b.slotOpen(i, 1)), [true, false, false]);
    assert.deepEqual([0, 1, 2].map(i => b.slotOpen(i, 4)), [true, false, false]);
    assert.deepEqual([0, 1, 2].map(i => b.slotOpen(i, 5)), [true, true, false]);
    assert.deepEqual([0, 1, 2].map(i => b.slotOpen(i, 14)), [true, true, false]);
    assert.deepEqual([0, 1, 2].map(i => b.slotOpen(i, 15)), [true, true, true]);
    assert.equal(b.check(0, st(1)), "ok");
    assert.equal(b.check(1, st(4)), "slotLocked");
    assert.equal(b.check(1, st(5)), "ok");
    assert.equal(b.check(2, st(14)), "slotLocked");
    assert.equal(b.check(2, st(15)), "empty", "槽 3 开放了也是空的");
    assert.equal(b.check(3, st(60)), "slotLocked", "越界的槽");
});

// ---------------- 冷却和冷却缩减（设计 02 §2） ----------------

test("冷却缩减：6 秒 × (1 − 20%) = 4.8；上限 40%（50%、100% 都按 40%）；负数、NaN 按 0", () => {
    near(cooldownFor(6, 0), 6, EPS);
    near(cooldownFor(6, 0.2), 4.8, EPS);
    near(cooldownFor(6, 0.4), 3.6, EPS);
    near(cooldownFor(6, 0.5), 3.6, EPS);
    near(cooldownFor(8, 1), 4.8, EPS);
    near(cooldownFor(8, -0.3), 8, EPS);
    near(cooldownFor(8, NaN), 8, EPS);
});

test("冷却按 dt 累计：6 秒冷却，走 5.99 秒还在冷却，走到 6 秒可以再放", () => {
    const b = new SkillBar();
    b.startCooldown(0, 6);
    assert.equal(b.check(0, st(1)), "cooldown");
    for (let i = 0; i < 599; i++) b.update(0.01);
    assert.equal(b.check(0, st(1)), "cooldown");
    near(b.cooldownLeft(0), 0.01, 1e-6);
    b.update(0.01);
    assert.equal(b.check(0, st(1)), "ok");
    assert.equal(b.cooldownLeft(0), 0);
    assert.equal(b.cooldownTotal(0), 6, "总时长留着给 HUD");
});

test("暂停（dt = 0）时冷却不走；负数和 NaN 的 dt 也不走", () => {
    const b = new SkillBar();
    b.startCooldown(1, 8);
    for (let i = 0; i < 1000; i++) b.update(0);
    b.update(-1);
    b.update(NaN);
    assert.equal(b.cooldownLeft(1), 8);
    b.update(3);
    near(b.cooldownLeft(1), 5, EPS);
});

test("冷却中、翻滚中、倒地时放不了", () => {
    const b = new SkillBar();
    assert.equal(b.check(0, st(1, { dodging: true })), "busy");
    assert.equal(b.check(0, st(1, { dead: true })), "dead");
    b.startCooldown(0, 6);
    assert.equal(b.check(0, st(1)), "cooldown");
});

// ---------------- 扇形 ----------------

test("fanHeadings：5 支箭在 60° 里均匀分布（−30、−15、0、15、30 度）", () => {
    const out: number[] = [];
    fanHeadings(0, 5, 60, out);
    assert.equal(out.length, 5);
    const expect = [-30, -15, 0, 15, 30];
    for (let i = 0; i < 5; i++) near(out[i], expect[i] * DEG, 1e-12);
    fanHeadings(1, 1, 60, out);
    assert.deepEqual(out, [1]);
    fanHeadings(1, 0, 60, out);
    assert.deepEqual(out, []);
});

// ---------------- SkillSystem（假主角、假箭） ----------------

interface Fired { from: { x: number; y: number; z: number }; tx: number; tz: number; target: unknown; shot: ShotInfo }

function rig(opts: { level?: number; cdr?: number; element?: string; target?: { x: number; z: number } | null } = {}) {
    const leaps: number[][] = [];
    const actor = {
        pos: { x: 10, z: 20 }, heading: 0, dead: false, dodging: false, leapOk: true, syncs: 0,
        muzzle(out: { setValue(x: number, y: number, z: number): void }) { out.setValue(this.pos.x, 1.4, this.pos.z); },
        syncNode() { this.syncs++; },
        requestLeap(dx: number, dz: number, dist: number, time: number, invuln: number) {
            if (!this.leapOk) return false;
            leaps.push([dx, dz, dist, time, invuln]);
            return true;
        },
    };
    const fired: Fired[] = [];
    const arrows = {
        fire(from: { x: number; y: number; z: number }, tx: number, _ty: number, tz: number, target: unknown, shot: ShotInfo) {
            // ArrowManager 会复制字段：这里也复制
            fired.push({ from: { x: from.x, y: from.y, z: from.z }, tx, tz, target, shot: { ...shot } });
        },
    };
    const tp = opts.target === undefined ? { x: 10, z: 30 } : opts.target;
    const target = tp ? { pos: tp, centerY: 1, dead: false, def: { size: 1 } } : null;
    const lv = { level: opts.level ?? 5 };
    const el = { element: opts.element ?? "fire" };
    const sys = new SkillSystem({
        actor, arrows, element: el, level: () => lv.level, cdr: () => opts.cdr ?? 0, noReadout: true,
        targets: { nearest: () => target },
    });
    return { sys, actor, fired, leaps, target, lv, el };
}

test("散射：5 支箭，每支 80%，都带当前元素、各叠 1 层，不是重击、不暴击；扇形 60°，中间一支追踪目标", () => {
    const r = rig({ element: "wind" });
    assert.equal(r.sys.cast(0), "ok");
    assert.equal(r.fired.length, 5);
    for (const f of r.fired) {
        near(f.shot.skillMul, 0.8, EPS);
        assert.equal(f.shot.element, "wind");
        assert.equal(f.shot.elementStacks, 1);
        assert.equal(!!f.shot.heavy, false);
        assert.equal(!!f.shot.crit, false);
        assert.equal(f.shot.pierce, 0);
    }
    // 目标在正 +Z 方向 10 米：面向 0；箭的落点方向 −30、−15、0、15、30 度
    near(r.actor.heading, 0, EPS);
    const ang = r.fired.map(f => Math.atan2(f.tx - 10, f.tz - 20) / DEG);
    const expect = [-30, -15, 0, 15, 30];
    for (let i = 0; i < 5; i++) near(ang[i], expect[i], 1e-9);
    assert.equal(r.fired[2].target, r.target, "中间一支追踪目标");
    assert.equal(r.fired.filter(f => f.target).length, 1);
    assert.equal(r.leaps.length, 0, "散射不位移");
});

test("散射：目标在斜方向时扇形以目标方向为中线", () => {
    const r = rig({ target: { x: 20, z: 30 } });   // 从 (10, 20) 看是 45°
    r.sys.cast(0);
    near(r.actor.heading, 45 * DEG, 1e-12);
    const ang = r.fired.map(f => Math.atan2(f.tx - 10, f.tz - 20) / DEG);
    const expect = [15, 30, 45, 60, 75];
    for (let i = 0; i < 5; i++) near(ang[i], expect[i], 1e-9);
});

test("散射：没有目标时朝面向射，5 支都不追踪", () => {
    const r = rig({ target: null });
    r.actor.heading = 90 * DEG;   // 面向 +X
    r.sys.cast(0);
    assert.equal(r.fired.length, 5);
    assert.equal(r.fired.filter(f => f.target).length, 0);
    const ang = r.fired.map(f => Math.atan2(f.tx - 10, f.tz - 20) / DEG);
    const expect = [60, 75, 90, 105, 120];
    for (let i = 0; i < 5; i++) near(ang[i], expect[i], 1e-9);
});

test("散射：无元素时每支箭 element 为 none", () => {
    const r = rig({ element: "none" });
    r.sys.cast(0);
    assert.deepEqual(r.fired.map(f => f.shot.element), ["none", "none", "none", "none", "none"]);
});

test("释放后进入冷却（受冷却缩减影响，上限 40%）；冷却中再按不射箭", () => {
    const r = rig({ cdr: 0.6 });
    r.sys.cast(0);
    near(r.sys.cooldownLeft(0), 3.6, EPS);   // 6 × (1 − 40%)
    assert.equal(r.sys.cast(0), "cooldown");
    assert.equal(r.fired.length, 5, "冷却中不射箭");
    r.sys.cast(1);
    near(r.sys.cooldownLeft(1), 4.8, EPS);   // 8 × (1 − 40%)
    // 暂停：冷却不走
    for (let i = 0; i < 100; i++) r.sys.update(0);
    near(r.sys.cooldownLeft(0), 3.6, EPS);
    r.sys.update(3.6);
    assert.equal(r.sys.cast(0), "ok");
});

test("翻滚中、倒地时放不了，也不进冷却", () => {
    const r = rig();
    r.actor.dodging = true;
    assert.equal(r.sys.cast(0), "busy");
    r.actor.dodging = false;
    r.actor.dead = true;
    assert.equal(r.sys.cast(1), "dead");
    assert.equal(r.fired.length, 0);
    assert.equal(r.sys.cooldownLeft(0), 0);
    assert.equal(r.sys.cooldownLeft(1), 0);
});

test("等级现读：4 级时槽 2 锁着，升到 5 级不用刷新就能放", () => {
    const r = rig({ level: 4 });
    assert.equal(r.sys.slotUnlocked(1), false);
    assert.equal(r.sys.cast(1), "slotLocked");
    r.lv.level = 5;
    assert.equal(r.sys.slotUnlocked(1), true);
    assert.equal(r.sys.cast(1), "ok");
    assert.equal(r.sys.cast(2), "slotLocked");
    r.lv.level = 15;
    assert.equal(r.sys.cast(2), "empty");
    assert.equal(r.sys.slotName(2), null);
    assert.deepEqual([r.sys.slotName(0), r.sys.slotName(1)], ["散射", "后跃射击"]);
});

test("后跃射击：一箭 200% 追踪目标、带元素 1 层；朝目标的反方向跳 8 米，整个后跃无敌", () => {
    const r = rig({ element: "fire", target: { x: 13, z: 24 } });   // 目标方向 (0.6, 0.8)
    assert.equal(r.sys.cast(1), "ok");
    assert.equal(r.fired.length, 1);
    const f = r.fired[0];
    near(f.shot.skillMul, 2, EPS);
    assert.equal(f.shot.element, "fire");
    assert.equal(f.shot.elementStacks, 1);
    assert.equal(f.target, r.target);
    assert.equal(r.leaps.length, 1);
    const [dx, dz, dist, time, invuln] = r.leaps[0];
    near(dx, -0.6, 1e-12);
    near(dz, -0.8, 1e-12);
    assert.equal(dist, 8);
    near(invuln, time, EPS, "无敌时间 = 后跃用时");
    near(r.sys.cooldownLeft(1), 8, EPS);
});

test("后跃射击：后跃没开始（已经在跳）时不射箭、不进冷却", () => {
    const r = rig();
    r.actor.leapOk = false;
    assert.equal(r.sys.cast(1), "busy");
    assert.equal(r.fired.length, 0);
    assert.equal(r.sys.cooldownLeft(1), 0);
});

// ---------------- 后跃复用翻滚（DodgeMotion / Player.requestLeap） ----------------

test("DodgeMotion.startCustom：8 米 0.4 秒，总位移正好 8 米，全程无敌，结束后不再无敌", () => {
    const m = new DodgeMotion();
    m.startCustom(0, -2, 8, 0.4, 0.4, true);
    assert.equal(m.backward, true);
    near(m.dirZ, -1, EPS);
    let sum = 0, frames = 0;
    while (m.active) {
        assert.equal(m.invulnerable, true, `第 ${frames} 帧应无敌`);
        sum += m.step(1 / 60);
        frames++;
    }
    near(sum, 8, 1e-9);
    assert.equal(m.invulnerable, false);
    assert.equal(m.backward, false);
    // 之后的普通翻滚仍然是 6 米、前 0.25 秒无敌
    m.start(1, 0);
    assert.equal(m.backward, false);
    let roll = 0;
    m.step(0.25);
    assert.equal(m.invulnerable, false);
    roll += 0.25 * 6 / 0.35;
    let rest = 0;
    while (m.active) rest += m.step(0.01);
    near(roll + rest, 6, 1e-9);
});

test("DodgeControl.tryLeap：不扣灵息，翻滚中不能后跃，后跃中不能翻滚", () => {
    const sta = new Stamina();
    const d = new DodgeControl(sta);
    assert.equal(d.tryLeap(0, -1, 8, 0.4, 0.4), true);
    assert.equal(sta.value, 100, "后跃不消耗灵息");
    assert.equal(d.tryStart(1, 0, false), "busy", "后跃中按翻滚无效");
    assert.equal(d.tryLeap(0, -1, 8, 0.4, 0.4), false);
    while (d.motion.active) d.motion.step(0.05);
    assert.equal(d.tryStart(1, 0, false), "started");
    assert.equal(d.tryLeap(0, -1, 8, 0.4, 0.4), false, "翻滚中不能后跃");
});

/** 不经过构造函数的 Player（构造要建 Laya 模型）：只放 requestLeap / dodgeStep / invulnerable 用到的字段 */
function barePlayer(walkable: (x: number, z: number) => boolean = () => true): any {
    const p: any = Object.create(Player.prototype);
    p.stamina = new Stamina();
    p.dodge = new DodgeControl(p.stamina);
    p.charge = new ChargeTimer();
    p.atkT = -1; p.fireNow = false; p.shotChargeT = 0; p._dead = false;
    p.pos = { x: 0, z: 0 };
    p.heading = 0;
    p.starts = 0;
    p.onDodgeStart = () => { p.starts++; };
    p.syncNode = () => { };
    // Mover.moveFree 的逐轴阻挡（不碰 NavGrid）
    p.moveFree = function (dx: number, dz: number) {
        this.heading = Math.atan2(dx, dz);
        if (walkable(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
        if (walkable(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
    };
    return p;
}

test("Player.requestLeap + dodgeStep：向后跳 8 米，面向不变，跃起期间无敌，不扣灵息", () => {
    const p = barePlayer();
    p.charge.start();
    assert.equal(p.requestLeap(0, -1, 8, 0.4, 0.4), true);
    assert.equal(p.charge.active, false, "取消蓄力");
    assert.equal(p.starts, 1, "调 onDodgeStart（取消寻路）");
    assert.equal(p.leaping, true);
    assert.equal(p.dodging, true);
    let frames = 0;
    while (p.dodging) {
        assert.equal(p.invulnerable, true);
        p.dodgeStep(1 / 60);
        near(p.heading, 0, EPS, "面朝目标往后跳");
        frames++;
    }
    near(p.pos.z, -8, 1e-9);
    near(p.pos.x, 0, EPS);
    assert.equal(p.invulnerable, false);
    assert.equal(p.stamina.value, 100);
    assert.ok(frames >= 24, `0.4 秒约 24 帧，实际 ${frames}`);
});

test("Player.requestLeap：撞墙停下（z < −3 是墙），无敌照常走完；倒地时不能跳", () => {
    const p = barePlayer((_x, z) => z >= -3);
    p.requestLeap(0, -1, 8, 0.4, 0.4);
    while (p.dodging) { assert.equal(p.invulnerable, true); p.dodgeStep(1 / 60); }
    assert.ok(p.pos.z >= -3 && p.pos.z < -2.5, `停在墙前，实际 z = ${p.pos.z}`);
    const q = barePlayer();
    q._dead = true;
    assert.equal(q.requestLeap(0, -1, 8, 0.4, 0.4), false);
    assert.equal(q.dodging, false);
});

// ---------------- HUD 纯逻辑 ----------------

test("HUD：冷却遮罩比例和剩余秒数文字", () => {
    near(cooldownFraction(6, 6), 1, EPS);
    near(cooldownFraction(1.5, 6), 0.25, EPS);
    assert.equal(cooldownFraction(0, 6), 0);
    assert.equal(cooldownFraction(3, 0), 0);
    assert.equal(cooldownLabel(cooldownLabelKey(5.2)), "6");
    assert.equal(cooldownLabel(cooldownLabelKey(1)), "1");
    assert.equal(cooldownLabel(cooldownLabelKey(0.42)), "0.5");
    assert.equal(cooldownLabel(cooldownLabelKey(0)), "");
});

test("HUD 布局：电脑技能盘的技 1~3 在右下、在屏幕内、互不重叠", () => {
    const pc = pcWheelLayout(1334, 750);
    const skills = ["skill1", "skill2", "skill3"].map(id => pc.find(c => c.id === id)!);
    for (const s of skills) {
        assert.ok(s.x + s.r <= 1334 && s.y + s.r <= 750, "在屏幕内");
        assert.ok(s.x > 1334 / 2 && s.y > 750 / 2, "在右下");
    }
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
        const a = skills[i], b = skills[j];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, `技 ${i + 1} 和技 ${j + 1} 不重叠`);
    }
});

// ---------------- 键位 ----------------

test("键位：1 2 3 是技能键，DEBUG 渲染层改到小键盘；手机有技1~技3 按钮", () => {
    const keyOf = (a: string) => INPUT_BINDINGS.keys.find(k => k.action === a)?.keys;
    assert.deepEqual(keyOf("skill1"), ["NUMBER_1"]);
    assert.deepEqual(keyOf("skill2"), ["NUMBER_2"]);
    assert.deepEqual(keyOf("skill3"), ["NUMBER_3"]);
    for (let i = 1; i <= 6; i++) assert.deepEqual(keyOf(`debugLayer${i}`), [`NUMPAD_${i}`]);
    assert.deepEqual(keyOf("debugMsaa"), ["NUMPAD_0"]);
    const all = INPUT_BINDINGS.keys.flatMap(k => k.keys);
    assert.equal(new Set(all).size, all.length, "一个键只绑一个动作");
    for (const n of ["F5", "F11", "F12"]) assert.ok(all.indexOf(n) < 0, `${n} 会触发浏览器默认行为，不能用`);
    const touch = TOUCH_BUTTONS.filter(b => b.action.startsWith("skill")).map(b => [b.action, b.id]);
    assert.deepEqual(touch, [["skill1", "skill1"], ["skill2", "skill2"], ["skill3", "skill3"]]);
});
