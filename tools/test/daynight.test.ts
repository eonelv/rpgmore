/**
 * 任务 4.1 昼夜的测试：时段光照系数、过渡连续、白天系数下 Weather 输出不变、时段回调只一次、
 * 夜晚普通怪攻击 +15%、黄昏暴击率 +5%、平行光方向随时间单调变化、休息跳时刻。
 * 设计数值用字面量断言（计划修订 #51）。
 *
 * Weather、DayNight 的平行光和柔光要用 Laya：测试里临时装一个假 Laya（Color、Vector3 是真的小类，
 * 用来读出 Weather 设给场景的雾色和环境光；其余一律返回占位对象），用完恢复。
 */
import { test, assert, near } from "./run.ts";
import { GameClock, REAL_SECONDS_PER_HOUR } from "../../src/core/GameClock.ts";
import { quality } from "../../src/core/Quality.ts";
import {
    DUSK_CRIT_BONUS, NIGHT_MONSTER_ATK_BONUS, PERIOD_LIGHT, critRateWith, duskCritBonus, nightAtkMul,
} from "../../src/data/DayNight.ts";
import { DayNight, lightingAt, nightWeight, periodBlend, sunForward, sunStateAt, forwardToEuler } from "../../src/world/DayNight.ts";
import { Weather } from "../../src/world/Weather.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { CombatRules } from "../../src/game/combat/CombatRules.ts";
import { monsterStats, playerStats } from "../../src/game/combat/Stats.ts";

// ───────── 假 Laya ─────────

class FakeColor {
    constructor(public r = 0, public g = 0, public b = 0, public a = 1) { }
    setValue(r: number, g: number, b: number, a: number) { this.r = r; this.g = g; this.b = b; this.a = a; return this; }
}
class FakeVec3 {
    constructor(public x = 0, public y = 0, public z = 0) { }
    setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; return this; }
}
const STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : STUB),
    apply: () => STUB, construct: () => STUB, set: () => true,
});
/** 假的 Sprite3D：记下 addComponent 建的组件和位置 */
class FakeSprite3D {
    active = true;
    comps: any[] = [];
    transform: any = { position: new FakeVec3(), localRotationEuler: new FakeVec3() };
    constructor(public name = "") { }
    addComponent(C: any) { const c = new C(); this.comps.push(c); return c; }
    destroy() { }
}
class FakePointLight { range = 0; intensity = 1; color = new FakeColor(1, 1, 1, 1); }

function withFakeLaya<T>(fn: () => T): T {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = new Proxy({}, {
        get: (_t, k) => k === "Color" ? FakeColor : k === "Vector3" ? FakeVec3 : k === "Sprite3D" ? FakeSprite3D
            : k === "ShadowMode" ? { None: 0, SoftLow: 2 }
            : k === "PointLightCom" ? FakePointLight : STUB,
    });
    try { return fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
}

/** 记录 Weather 写给场景的值 */
function fakeScene() {
    const s: any = {
        fogStart: 0, fogRange: 0, fogColor: null, ambientColor: null, enableFog: false, children: [] as any[],
        addChild(c: any) { s.children.push(c); },
    };
    return s;
}
function fakeCamera() {
    return { clearColor: null, transform: { getRight() { }, getUp() { }, position: new FakeVec3(0, 10, 0) } } as any;
}
/** Weather 一帧的输出：雾色 RGB、雾起始、雾范围、环境光 RGB */
function snapshot(s: any): number[] {
    return [s.fogColor.r, s.fogColor.g, s.fogColor.b, s.fogStart, s.fogRange, s.ambientColor.r, s.ambientColor.g, s.ambientColor.b];
}

// ───────── 时段系数字面量 ─────────

test("时段系数（设计 07 §3.1）：环境光 清晨 0.8 / 白天 1 / 黄昏 0.75 / 夜晚 0.35；夜晚雾起始 ×0.7，其余 ×1；白天雾色原色", () => {
    assert.equal(PERIOD_LIGHT.dawn.ambientMul, 0.8);
    assert.equal(PERIOD_LIGHT.day.ambientMul, 1);
    assert.equal(PERIOD_LIGHT.dusk.ambientMul, 0.75);
    assert.equal(PERIOD_LIGHT.night.ambientMul, 0.35);
    assert.equal(PERIOD_LIGHT.night.fogStartMul, 0.7);
    assert.equal(PERIOD_LIGHT.dawn.fogStartMul, 1);
    assert.equal(PERIOD_LIGHT.dusk.fogStartMul, 1);
    assert.deepEqual(PERIOD_LIGHT.day.fogTint, [1, 1, 1]);
    // 偏粉：红 > 绿；偏橙：红 > 绿 > 蓝；偏深蓝：蓝最大且整体变暗
    const [dr, dg] = PERIOD_LIGHT.dawn.fogTint, [ur, ug, ub] = PERIOD_LIGHT.dusk.fogTint, [nr, ng, nb] = PERIOD_LIGHT.night.fogTint;
    assert.ok(dr > 1 && dg < 1);
    assert.ok(ur > ug && ug > ub);
    assert.ok(nb > nr && nb > ng && nb < 1);
    // 时段中间取时段本身的值
    const l = (h: number) => lightingAt(h);
    assert.equal(l(6.5).ambientMul, 0.8);
    assert.equal(l(12).ambientMul, 1);
    assert.deepEqual(l(12).fogTint, [1, 1, 1]);
    assert.equal(l(12).fogStartMul, 1);
    assert.equal(l(18).ambientMul, 0.75);
    assert.equal(l(0).ambientMul, 0.35);
    assert.equal(l(23).fogStartMul, 0.7);
    // 中、低画质（没有柔光）夜晚环境光改用 0.45，其余不变
    assert.equal(lightingAt(0, false).ambientMul, 0.45);
    assert.equal(lightingAt(12, false).ambientMul, 1);
});

test("时段过渡：交界前后各 0.5 小时内平滑，8:00 正好在中间；全天每 0.001 小时的变化都很小（没有跳变）", () => {
    const b = periodBlend(8);
    assert.equal(b.from, "dawn"); assert.equal(b.to, "day"); near(b.t, 0.5, 1e-9);
    near(lightingAt(8).ambientMul, 0.9, 1e-9);
    assert.equal(lightingAt(7.5).ambientMul, 0.8, "7:30 还是清晨的值");
    assert.equal(lightingAt(8.5).ambientMul, 1, "8:30 已经是白天的值");
    near(lightingAt(19).ambientMul, 0.55, 1e-9);   // (0.75 + 0.35) / 2
    near(lightingAt(19).fogStartMul, 0.85, 1e-9);
    let maxStep = 0, prev = lightingAt(0);
    let pa = prev.ambientMul, pf = prev.fogStartMul, pt = prev.fogTint.slice();
    for (let i = 1; i <= 24000; i++) {
        const l = lightingAt(i / 1000);
        maxStep = Math.max(maxStep, Math.abs(l.ambientMul - pa), Math.abs(l.fogStartMul - pf),
            ...l.fogTint.map((v, k) => Math.abs(v - pt[k])));
        pa = l.ambientMul; pf = l.fogStartMul; pt = l.fogTint.slice();
    }
    // 最陡处（白天 1 → 夜晚 0.35 之间的黄昏 0.75 → 0.35，跨 1 小时 smoothstep，斜率最大 1.5 × 0.4 / 小时）
    assert.ok(maxStep < 0.002, `最大单步变化 ${maxStep}`);
    // 夜晚权重：白天 0，夜晚 1，19:00 一半
    assert.equal(nightWeight(12), 0);
    assert.equal(nightWeight(1), 1);
    near(nightWeight(19), 0.5, 1e-9);
    near(nightWeight(5), 0.5, 1e-9);
});

// ───────── Weather 注入 ─────────

test("Weather：lighting 为白天系数时，雾色、雾距、环境光逐帧和不注入（null）完全一样", () => withFakeLaya(() => {
    const sa = fakeScene(), sb = fakeScene();
    const a = new Weather(sa, fakeCamera()), b = new Weather(sb, fakeCamera());
    b.lighting = lightingAt(12);
    a.particlesOn = b.particlesOn = false;
    // 走过几个地貌（含雨、沙的阵发），dt = 0 起步再按帧推进
    const path: [number, number, number][] = [[0, 0, 0], [1 / 60, 50, 30], [0.5, 400, -200], [1, -900, 600], [2, 1500, 1500], [0.016, -2000, -300]];
    for (const [dt, x, z] of path) {
        a.update(dt, x, z); b.update(dt, x, z);
        assert.deepEqual(snapshot(sb), snapshot(sa), `(${x}, ${z})`);
    }
}));

test("Weather：夜晚系数下（dt = 0 直接到目标）环境光 = 白天 × 0.35，雾起始 = 白天 × 0.7，雾色偏蓝变暗", () => withFakeLaya(() => {
    const sa = fakeScene(), sb = fakeScene();
    const a = new Weather(sa, fakeCamera()), b = new Weather(sb, fakeCamera());
    a.particlesOn = b.particlesOn = false;
    b.lighting = lightingAt(0);
    a.update(0, 0, 0); b.update(0, 0, 0);
    const d = snapshot(sa), n = snapshot(sb);
    for (const k of [5, 6, 7]) near(n[k], d[k] * 0.35, 1e-6);
    near(n[3], d[3] * 0.7, 1e-6);
    assert.ok(n[2] / n[0] > d[2] / d[0], "蓝 / 红 比例变大");
    assert.ok(n[0] < d[0] && n[1] < d[1] && n[2] < d[2], "雾色变暗");
    // 再切回白天：按 SMOOTH_T 平滑，不是一帧跳回
    b.lighting = lightingAt(12);
    b.update(1 / 60, 0, 0);
    assert.ok(snapshot(sb)[5] < d[5] * 0.4, "一帧之后还接近夜晚");
}));

// ───────── 时段回调 ─────────

test("时段回调：第一次 update 回调当前时段（prev null）；跨过时段只回调一次；跳过时间、读档一下跨几个时段也只回调一次", () => {
    const clock = new GameClock();   // 新存档 7:00 清晨
    const dn = new DayNight(clock);
    const got: string[] = [];
    dn.onPeriodChanged = (p, prev) => got.push(`${prev}>${p}`);
    dn.update(0, 0, 0);
    dn.update(0, 0, 0);
    assert.deepEqual(got, ["null>dawn"]);
    // 逐帧走过 8:00
    for (let i = 0; i < 61 * 60; i++) { clock.advance(1 / 60); dn.update(0, 0, 0); }
    assert.deepEqual(got, ["null>dawn", "dawn>day"]);
    // 跳到午夜（跨过黄昏）：只回调一次
    clock.skipToNext("midnight");
    dn.update(0, 0, 0); dn.update(0, 0, 0);
    assert.deepEqual(got.slice(2), ["day>night"]);
    // 正好跳一整天回到同一时段：不回调
    clock.skipTo(0);
    dn.update(0, 0, 0);
    assert.equal(got.length, 3);
    // 读档到黄昏
    clock.deserialize({ seconds: 18 * REAL_SECONDS_PER_HOUR });
    dn.update(0, 0, 0); dn.update(0, 0, 0);
    assert.deepEqual(got.slice(3), ["night>dusk"]);
});

test("GameClock.skipToNext：跳到下一个清晨 5:00、正午 12:00、黄昏 17:00、午夜 0:00；正好在该时刻时跳一整天", () => {
    const c = new GameClock();   // 7:00
    assert.equal(c.skipToNext("noon"), 5 * 60);
    assert.equal(c.hour, 12);
    assert.equal(c.skipToNext("dusk"), 5 * 60);
    assert.equal(c.skipToNext("midnight"), 7 * 60);
    assert.equal(c.hour, 0);
    assert.equal(c.skipToNext("dawn"), 5 * 60);
    assert.equal(c.phase, "dawn");
    assert.equal(c.skipToNext("dawn"), 1440, "正好在清晨 5:00 再跳一整天");
    assert.equal(c.skipToNext("bogus" as any), 0);
});

// ───────── 玩法影响 ─────────

test("夜晚普通怪攻击 +15%（精英、首领不加）；MonsterManager.attackDamage 按注入的倍数算，不注入时不变", () => {
    assert.equal(NIGHT_MONSTER_ATK_BONUS, 0.15);
    assert.equal(nightAtkMul("night", "normal"), 1.15);
    assert.equal(nightAtkMul("night", undefined), 1.15);
    assert.equal(nightAtkMul("night", "elite"), 1);
    assert.equal(nightAtkMul("night", "areaBoss"), 1);
    assert.equal(nightAtkMul("dusk", "normal"), 1);
    assert.equal(nightAtkMul("day", "normal"), 1);

    const clock = new GameClock();
    clock.deserialize({ seconds: 23 * REAL_SECONDS_PER_HOUR });   // 夜晚
    const dn = new DayNight(clock);
    const unit = { hpMul: 1, atkMul: 50 };   // 攻击放大，取整误差可以忽略
    const normal = { stats: monsterStats(unit, 10, "normal") }, elite = { stats: monsterStats(unit, 10, "elite") };
    // attackRand（5.4 起从 Math.random 改为可注入）：替身对象要带上，否则 calc 拿到 undefined
    const dmg = (inject: boolean, m: any) => MonsterManager.prototype.attackDamage.call(
        { defender: playerStats(10), monsterAtkMul: inject ? dn.monsterAtkMul : null, attackRand: () => Math.random() }, m);
    const rnd = Math.random;
    Math.random = () => 0.5;   // 怪物不暴击（暴击率 0），浮动 1
    try {
        near(dmg(true, normal) / dmg(false, normal), 1.15, 0.005);
        assert.equal(dmg(true, elite), dmg(false, elite));
        clock.skipToNext("noon");
        assert.equal(dmg(true, normal), dmg(false, normal), "白天不加");
    } finally { Math.random = rnd; }
});

test("黄昏主角暴击率 +5%：CombatRules.critBonus 注入 DayNight.critBonus，黄昏时暴击率 5% → 10%；其他时段、不注入时不变；上限 75%", () => {
    assert.equal(DUSK_CRIT_BONUS, 0.05);
    assert.equal(duskCritBonus("dusk"), 0.05);
    assert.equal(duskCritBonus("night"), 0);
    assert.equal(critRateWith(0.74, 0.05), 0.75);
    near(critRateWith(0.05, 0.05), 0.1, 1e-12);

    const clock = new GameClock();
    clock.deserialize({ seconds: 18 * REAL_SECONDS_PER_HOUR });   // 黄昏
    const dn = new DayNight(clock);
    const rules = new CombatRules(
        { invulnerable: false, hurt: () => { }, incomingHit() { } },
        { hurtPlayer: null, defender: null as any },
        { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } },
        () => playerStats(10));
    const target: any = { pos: { x: 0, z: 0 }, centerY: 1, dead: false, def: { size: 1 }, stats: monsterStats({ hpMul: 100, atkMul: 1 }, 10, "normal") };
    const shot = { skillMul: 1, perfect: false, charge: 0, crit: false } as any;
    const rnd = Math.random;
    Math.random = () => 0.07;   // 暴击判定 0.07：5% 不暴，10% 暴
    try {
        assert.equal(playerStats(10).critRate, 0.05);
        assert.equal(rules.resolveArrow(target, shot).crit, false, "不注入：不暴击");
        rules.critBonus = dn.critBonus;
        assert.equal(rules.resolveArrow(target, shot).crit, true, "黄昏：暴击");
        clock.skipToNext("midnight");
        assert.equal(rules.resolveArrow(target, shot).crit, false, "夜晚：不暴击");
    } finally { Math.random = rnd; rules.destroy(); }
});

// ───────── 平行光 ─────────

test("平行光：5:00–19:00 太阳从东到西，光线 x 分量单调增加、节点偏航角单调减小；正午最高、从南边照来；夜晚换月光（强度 0.25）", () => {
    const f = { x: 0, y: 0, z: 0 }, e = { x: 0, y: 0, z: 0 };
    let px = -Infinity, pyaw = Infinity;
    for (let h = 5; h <= 19.0001; h += 0.25) {
        sunForward(h, f);
        near(Math.hypot(f.x, f.y, f.z), 1, 1e-9);
        assert.ok(f.y < 0, "光往下照");
        assert.ok(f.x > px, `${h} 点 x 应增加`);
        forwardToEuler(f, e);
        assert.ok(e.y < pyaw, `${h} 点偏航应减小`);
        px = f.x; pyaw = e.y;
    }
    sunForward(5, f); assert.ok(f.x < -0.9, "5:00 从东边照（光往西走）");
    sunForward(19, f); assert.ok(f.x > 0.9, "19:00 从西边照");
    sunForward(12, f);
    const noonY = f.y;
    assert.ok(f.z < -0.4, "正午太阳在南（+Z），光往北（−Z）走");
    sunForward(8, f); assert.ok(f.y > noonY, "正午最高");
    const base = { r: 0.6, g: 0.6, b: 0.6 };
    const st: any = {};
    sunStateAt(12, base, st);
    assert.equal(st.intensity, 1);
    assert.deepEqual([st.r, st.g, st.b], [1, 1, 1], "白天光色 = 场景原色");
    sunStateAt(1, base, st);
    assert.equal(st.intensity, 0.25);
    near(st.r * 0.6, 0.6, 1e-9); near(st.g * 0.6, 0.7, 1e-9); near(st.b * 0.6, 1, 1e-9);
    assert.ok(st.b > st.r, "月光冷色");
});

test("DayNight 驱动灯光：平行光节点欧拉角和颜色随时间变；夜晚高、中画质建 12 米点光源跟随主角，白天关；低档不建", () => withFakeLaya(() => {
    const clock = new GameClock();
    clock.deserialize({ seconds: 12 * REAL_SECONDS_PER_HOUR });
    const dn = new DayNight(clock);
    const node = new FakeSprite3D("Direction Light");
    const light: any = { color: new FakeColor(0.6, 0.6, 0.6, 1), intensity: 1 };
    const scene = fakeScene();
    dn.attachSun(node as any, light);
    dn.attachGlow(scene as any);
    quality.set("high");
    try {
        dn.update(0, 0, 0);
        const noonYaw = node.transform.localRotationEuler.y;
        assert.deepEqual([light.shadowMode, light.shadowResolution, light.shadowDistance], [2, 2048, 66]);
        near(light.color.r, 0.6, 1e-9);
        assert.equal(scene.children.length, 0, "白天不建点光源");
        clock.skipToNext("dusk");
        dn.update(0, 0, 0);
        assert.ok(node.transform.localRotationEuler.y < noonYaw, "17:00 偏航比正午小（往西转）");
        clock.skipToNext("midnight");
        dn.update(10, 2, -5);
        near(light.intensity, 0.25, 1e-9);
        near(light.color.b, 1, 1e-9);
        assert.equal(scene.children.length, 1);
        const glow = scene.children[0] as FakeSprite3D, pl = glow.comps[0] as FakePointLight;
        assert.equal(pl.range, 12);
        assert.ok(glow.active && pl.intensity > 0);
        assert.deepEqual([glow.transform.position.x, glow.transform.position.z], [10, -5]);
        near(dn.lighting.ambientMul, 0.35, 1e-9);
        clock.skipToNext("noon");
        dn.update(0, 0, 0);
        assert.equal(glow.active, false, "白天关掉");
        // 中档（手机默认）：夜晚也开柔光
        quality.set("mid");
        clock.skipToNext("midnight");
        dn.update(0, 0, 0);
        assert.ok(glow.active && pl.intensity > 0, "中档也开柔光");
        near(dn.lighting.ambientMul, 0.35, 1e-9);
        clock.skipToNext("noon");
        dn.update(0, 0, 0);
        assert.deepEqual([light.shadowMode, light.shadowResolution, light.shadowDistance], [2, 1024, 42]);
        // 低档：夜晚不开柔光，环境光用 0.45
        quality.set("low");
        clock.skipToNext("midnight");
        dn.update(0, 0, 0);
        assert.equal(glow.active, false);
        near(dn.lighting.ambientMul, 0.45, 1e-9);

        assert.equal(light.shadowMode, 0);
        const dn2 = new DayNight(clock), s2 = fakeScene();
        dn2.attachGlow(s2 as any);
        dn2.update(0, 0, 0);
        assert.equal(s2.children.length, 0, "低档从不建点光源");
    } finally { quality.reset(); dn.destroy(); }
}));

test("GameClock.skipToNext 跨午夜和长跨度（规划者补，4.1 复核建议 1）：23:30→清晨 5.5 小时、23:30→午夜 0.5 小时、18:00→黄昏 23 小时、5:10→清晨 23 小时 50 分", () => {
    const at = (h: number) => { const c = new GameClock(); c.skipTo(h); return c; };
    const H = REAL_SECONDS_PER_HOUR;
    assert.equal(Math.round(at(23.5).skipToNext("dawn")), Math.round(5.5 * H));
    assert.equal(Math.round(at(23.5).skipToNext("midnight")), Math.round(0.5 * H));
    assert.equal(Math.round(at(18).skipToNext("dusk")), Math.round(23 * H));
    assert.equal(Math.round(at(5 + 10 / 60).skipToNext("dawn")), Math.round((23 + 50 / 60) * H));
});

test("Weather.sightMul（5.8 花粉致盲，批次 B 接线）：0.6 时雾起始、雾范围 = 原来 × 0.6（dt = 0 直接到目标），1 时和不设完全一样", () => withFakeLaya(() => {
    const sa = fakeScene(), sb = fakeScene();
    const a = new Weather(sa, fakeCamera()), b = new Weather(sb, fakeCamera());
    a.particlesOn = b.particlesOn = false;
    a.update(0, 0, 0); b.update(0, 0, 0);
    assert.deepEqual(snapshot(sb), snapshot(sa));
    b.sightMul = 0.6;
    const c = new Weather(fakeScene(), fakeCamera());
    const sc = (c as any).scene;
    c.particlesOn = false;
    c.sightMul = 0.6;
    c.update(0, 0, 0);
    near(sc.fogStart, sa.fogStart * 0.6, 1e-6);
    near(sc.fogRange, sa.fogRange * 0.6, 1e-6);
}));

test("Weather.coolTint（5.2 灵视冷色调，批次 B 复核退回 4）：雾色和环境光 × [0.7, 0.85, 1.15]（蓝不超过 1），关掉后和原来一样", () => withFakeLaya(() => {
    const sa = fakeScene(), sb = fakeScene();
    const a = new Weather(sa, fakeCamera()), b = new Weather(sb, fakeCamera());
    a.particlesOn = b.particlesOn = false;
    b.coolTint = true;
    a.update(0, 0, 0); b.update(0, 0, 0);
    const d = snapshot(sa), c = snapshot(sb);
    near(c[0], d[0] * 0.7, 1e-6);
    near(c[1], d[1] * 0.85, 1e-6);
    near(c[2], Math.min(1, d[2] * 1.15), 1e-6);
    near(c[5], d[5] * 0.7, 1e-6);
    near(c[7], Math.min(1, d[7] * 1.15), 1e-6);
    near(c[3], d[3], 1e-9);
    const s2 = fakeScene(), w2 = new Weather(s2, fakeCamera());
    w2.particlesOn = false;
    w2.coolTint = true; w2.update(0, 0, 0);
    w2.coolTint = false;
    const s3 = fakeScene(), w3 = new Weather(s3, fakeCamera());
    w3.particlesOn = false; w3.update(0, 0, 0);
    (w2 as any).started = false; w2.update(0, 0, 0);
    assert.deepEqual(snapshot(s2), snapshot(s3));
}));
