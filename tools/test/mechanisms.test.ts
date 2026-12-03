/**
 * 雾区和机关（任务 5.11）：game/world/FogZones、game/world/Mechanisms、world/Weather 的局部雾入口、data/Mechanisms 的设计数值。
 * 设计规定的数值用字面量断言（实现计划 §3.4）。
 */
import { test, assert, near } from "./run.ts";
import {
    FOG_BLOW_RADIUS, FOG_BLOW_SECONDS, FOG_BOSS_CLEAR_MUL, FOG_WEATHER_BLOW_MUL, FOG_ZONE_START, ROD_RANGE,
    STORM_BOLT_CHANCE, STORM_BOLT_MUL, UPDRAFT_LIFT, UPDRAFT_SECONDS, MechanismDef,
} from "../../src/data/Mechanisms.ts";
import { FogZones } from "../../src/game/world/FogZones.ts";
import { Mechanisms, MechanismTarget, stormBoltRoll } from "../../src/game/world/Mechanisms.ts";
import { Weather } from "../../src/world/Weather.ts";

// ───────── 设计数值 ─────────

test("设计数值：雾区起雾 15 米、风箭吹散 30 米 15 秒、雾天 ×2、首领后浓度 ×0.5；气流 10 秒 +20 米；引雷 20 米；落雷 20% / 300%", () => {
    assert.equal(FOG_ZONE_START, 15);
    assert.equal(FOG_BLOW_RADIUS, 30);
    assert.equal(FOG_BLOW_SECONDS, 15);
    assert.equal(FOG_WEATHER_BLOW_MUL, 2);
    assert.equal(FOG_BOSS_CLEAR_MUL, 0.5);
    assert.equal(UPDRAFT_SECONDS, 10);
    assert.equal(UPDRAFT_LIFT, 20);
    assert.equal(ROD_RANGE, 20);
    assert.equal(STORM_BOLT_CHANCE, 0.2);
    assert.equal(STORM_BOLT_MUL, 3);
});

// ───────── 雾区 ─────────

function fogEnv(weather = "clear", defeated: string[] = []) {
    const e = { weather, defeated };
    return { e, env: { weather: () => e.weather, bossDefeated: (id: string) => e.defeated.indexOf(id) >= 0 } };
}

test("雾区浓度：圆内 1，边缘 20 米内线性降到 0，圆外 0；多个雾区取最大", () => {
    const f = new FogZones([{ id: "a", x: 0, z: 0, radius: 100 }, { id: "b", x: 300, z: 0, radius: 50 }]);
    assert.equal(f.densityAt(0, 0), 1);
    assert.equal(f.densityAt(80, 0), 1);
    near(f.densityAt(90, 0), 0.5, 1e-9);
    assert.equal(f.densityAt(100, 0), 0);
    assert.equal(f.densityAt(150, 0), 0);
    assert.equal(f.densityAt(300, 0), 1);
    assert.equal(f.inFog(90, 0), true);
    assert.equal(f.inFog(95, 0), false);
});

test("风箭吹雾：落点 30 米内浓度 0，15 秒后恢复；31 米外不受影响", () => {
    const f = new FogZones([{ id: "a", x: 0, z: 0, radius: 200 }]);
    assert.equal(f.blow(0, 0), true);
    assert.equal(f.densityAt(30, 0), 0);
    assert.equal(f.densityAt(31, 0), 1);
    f.update(14.9);
    assert.equal(f.densityAt(10, 0), 0);
    f.update(0.2);
    assert.equal(f.densityAt(10, 0), 1);
    assert.equal(f.activeBlows, 0);
});

test("风箭吹雾：雾天持续 30 秒", () => {
    const { env } = fogEnv("fog");
    const f = new FogZones([{ id: "a", x: 0, z: 0, radius: 200 }], env);
    f.blow(0, 0);
    f.update(29.9);
    assert.equal(f.densityAt(0, 0), 0);
    f.update(0.2);
    assert.equal(f.densityAt(0, 0), 1);
});

test("古藤之母打败后：clearedBy 的雾区浓度减半，别的雾区不变", () => {
    const { e, env } = fogEnv();
    const f = new FogZones([{ id: "heart", x: 0, z: 0, radius: 100, clearedBy: "vineMother" }, { id: "edge", x: 500, z: 0, radius: 100 }], env);
    assert.equal(f.densityAt(0, 0), 1);
    e.defeated.push("vineMother");
    assert.equal(f.densityAt(0, 0), 0.5);
    near(f.densityAt(90, 0), 0.25, 1e-9);
    assert.equal(f.densityAt(500, 0), 1);
    assert.equal(f.inFog(0, 0), true);
});

test("吹散点：离雾区太远的不记；最多 8 个，满了顶掉剩余时间最短的", () => {
    const f = new FogZones([{ id: "a", x: 0, z: 0, radius: 100 }]);
    assert.equal(f.blow(131, 0), false);
    assert.equal(f.blow(129, 0), true);
    f.clearBlows();
    f.blow(-80, 0);           // 最早的一个
    f.update(1);
    for (let i = 0; i < 7; i++) f.blow(0, i * 2);
    assert.equal(f.activeBlows, 8);
    assert.equal(f.densityAt(-80, 0), 0);
    f.blow(80, 0);            // 第 9 个：顶掉 (-80, 0)
    assert.equal(f.activeBlows, 8);
    assert.equal(f.densityAt(-80, 0), 1);
    assert.equal(f.densityAt(80, 0), 0);
});

test("雾区 apply：把浓度、15 米、25 米写给 Weather 的局部雾入口；check 报 id 重复和半径太小", () => {
    const f = new FogZones([{ id: "a", x: 0, z: 0, radius: 100 }]);
    const t = { localFog: 0, localFogStart: 0, localFogRange: 0 };
    f.apply(t, 90, 0);
    near(t.localFog, 0.5, 1e-9);
    assert.equal(t.localFogStart, 15);
    assert.equal(t.localFogRange, 25);
    f.apply(t, 500, 0);
    assert.equal(t.localFog, 0);
    assert.deepEqual(FogZones.check([{ id: "a", x: 0, z: 0, radius: 100 }]), []);
    assert.equal(FogZones.check([{ id: "a", x: 0, z: 0, radius: 100 }, { id: "a", x: 0, z: 0, radius: 20 }]).length, 2);
});

// ───────── Weather 的局部雾入口 ─────────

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
function withFakeLaya<T>(fn: () => T): T {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = new Proxy({}, { get: (_t, k) => k === "Color" ? FakeColor : k === "Vector3" ? FakeVec3 : STUB });
    try { return fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
}
function fakeScene() {
    const s: any = { fogStart: 0, fogRange: 0, fogColor: null, ambientColor: null, enableFog: false, addChild() { } };
    return s;
}
function fakeCamera() {
    return { clearColor: null, transform: { getRight() { }, getUp() { }, position: new FakeVec3(0, 10, 0) } } as any;
}
function snapshot(s: any): number[] {
    return [s.fogColor.r, s.fogColor.g, s.fogColor.b, s.fogStart, s.fogRange, s.ambientColor.r, s.ambientColor.g, s.ambientColor.b];
}
/** (x, z) 处 Weather 一帧（dt = 0 直接到目标）的场景输出 */
function weatherAt(x: number, z: number, setup: (w: Weather) => void) {
    const s = fakeScene();
    const w = new Weather(s, fakeCamera());
    w.particlesOn = false;
    setup(w);
    w.update(0, x, z);
    return s;
}

test("Weather.localFog：0 时和不设完全一样；1 时起雾 15、过渡 25；0.5 时走一半；原来已经更近的分量不动", () => withFakeLaya(() => {
    const base = weatherAt(0, 0, () => { });
    assert.deepEqual(snapshot(weatherAt(0, 0, w => { w.localFogStart = 15; w.localFogRange = 25; })), snapshot(base));
    const full = weatherAt(0, 0, w => { w.localFog = 1; w.localFogStart = 15; w.localFogRange = 25; });
    near(full.fogStart, 15, 1e-6);
    near(full.fogRange, 25, 1e-6);
    const half = weatherAt(0, 0, w => { w.localFog = 0.5; w.localFogStart = 15; w.localFogRange = 25; });
    near(half.fogStart, (base.fogStart + 15) / 2, 1e-6);
    near(half.fogRange, (base.fogRange + 25) / 2, 1e-6);
    // 局部雾比原来远：不推远
    const far = weatherAt(0, 0, w => { w.localFog = 1; w.localFogStart = 1000; w.localFogRange = 1000; });
    assert.deepEqual(snapshot(far), snapshot(base));
    // 雾色、环境光不变
    assert.deepEqual([full.fogColor.r, full.ambientColor.g], [base.fogColor.r, base.ambientColor.g]);
}));

// ───────── 机关 ─────────

function mechEnv(weather = "clear", hour = 8, defeated: string[] = []) {
    const e = { weather, hour, defeated };
    return { e, env: { weather: () => e.weather, hour: () => e.hour, bossDefeated: (id: string) => e.defeated.indexOf(id) >= 0 } };
}
function arrowHost() {
    const list: MechanismTarget[] = [];
    return { list, addArrowTarget: (t: MechanismTarget) => { list.push(t); }, removeArrowTarget: (t: MechanismTarget) => { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); } };
}
function make(defs: MechanismDef[], extra: Partial<ConstructorParameters<typeof Mechanisms>[0]> = {}) {
    const { e, env } = mechEnv();
    const arrows = arrowHost();
    const m = new Mechanisms({ defs, env, arrows, ground: () => 5, debug: false, ...extra });
    return { m, e, arrows };
}
/** 滑翔 secs 秒（每帧 0.1 秒）在 (x, z)，返回累计升高 */
function glide(m: Mechanisms, x: number, z: number, secs: number): number {
    let sum = 0;
    for (let i = 0; i < Math.round(secs * 10); i++) { m.update(0.1); sum += m.updraftLift(0.1, x, z, true, false); }
    return sum;
}

test("风车：挂一个箭靶（id 2^28+2^20 起，高出地面 3 米）；风箭射中出 10 秒气流柱，滑翔进去每秒升 8 米、最多 20 米", () => {
    const { m, arrows } = make([{ id: "mill", kind: "windmill", x: 10, z: 20 }]);
    assert.equal(arrows.list.length, 1);
    assert.equal(arrows.list[0].id, 269484032);
    assert.equal(arrows.list[0].centerY, 8);
    assert.equal(m.columnOn("mill"), false);
    let n = 0;
    m.onUpdraft = () => n++;
    arrows.list[0].onArrowHit(10, { amount: 10, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "wind" });
    assert.equal(n, 1);
    assert.equal(m.columnOn("mill"), true);
    near(m.updraftLift(0.5, 10, 20, true, false), 4, 1e-9);
    near(glide(m, 10, 20, 5), 16, 1e-6);
    assert.equal(m.updraftLift(0.1, 10, 20, true, false), 0);
    // 柱子外、没在滑翔：不升
    assert.equal(m.updraftLift(0.1, 15, 20, true, false), 0);
    assert.equal(m.updraftLift(0.1, 10, 20, false, false), 0);
});

test("风车：10 秒后柱子消失；落地后同一根柱子能再升 20 米；柱子停了再射中也重新给 20 米", () => {
    const { m } = make([{ id: "mill", kind: "windmill", x: 0, z: 0 }]);
    m.arrowHit("mill", "wind");
    near(glide(m, 0, 0, 3), 20, 1e-6);
    m.updraftLift(0.1, 0, 0, false, true);          // 落地
    near(glide(m, 0, 0, 3), 20, 1e-6);
    m.update(4.1);                                   // 共 10.1 秒
    assert.equal(m.columnOn("mill"), false);
    assert.equal(m.updraftLift(0.1, 0, 0, true, false), 0);
    m.arrowHit("mill", "wind");
    near(glide(m, 0, 0, 3), 20, 1e-6);
});

test("风车：火箭、无元素箭只提示（4 秒一次），燃烧跳伤不算", () => {
    const { m, arrows } = make([{ id: "mill", kind: "windmill", x: 0, z: 0 }]);
    const hints: string[] = [];
    m.onHint = (_d, need) => hints.push(need);
    m.arrowHit("mill", "fire");
    m.arrowHit("mill", undefined);
    assert.deepEqual(hints, ["wind"]);
    m.update(4);
    m.arrowHit("mill", "fire");
    assert.deepEqual(hints, ["wind", "wind"]);
    arrows.list[0].onArrowHit(3, { amount: 3, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 }, element: "wind", elementStacks: 0 });
    assert.equal(m.columnOn("mill"), false);
});

test("常年气流（回风谷）：一直有，半径可配；每次落地后 20 米", () => {
    const { m } = make([{ id: "huifeng", kind: "updraft", x: 0, z: 0, radius: 10 }]);
    assert.equal(m.columnOn("huifeng"), true);
    near(glide(m, 9, 0, 4), 20, 1e-6);
    assert.equal(m.updraftLift(0.1, 11, 0, true, false), 0);
});

test("热气流：只在晴天 11:00–13:00；每 30 秒前 10 秒有", () => {
    const { m, e } = make([{ id: "heat", kind: "thermal", x: 0, z: 0 }]);
    e.hour = 12;
    m.update(0);
    assert.equal(m.columnOn("heat"), true);
    m.update(5);
    assert.equal(m.columnOn("heat"), true);
    m.update(5);                                     // 10 秒：停
    assert.equal(m.columnOn("heat"), false);
    m.update(15);
    assert.equal(m.columnOn("heat"), false);
    m.update(5);                                     // 30 秒：下一次
    assert.equal(m.columnOn("heat"), true);
    e.hour = 10.9;
    assert.equal(m.columnOn("heat"), false);
    e.hour = 13;
    assert.equal(m.columnOn("heat"), false);
    e.hour = 12; e.weather = "cloudy";
    assert.equal(m.columnOn("heat"), false);
});

function fakeCells() {
    const map = new Map<string, number>();
    const sets: [number, number, number][] = [];
    return {
        map, sets,
        kind: (gx: number, gz: number) => map.get(gx + "," + gz) ?? 0,
        setCell: (gx: number, gz: number, k: number) => { map.set(gx + "," + gz, k); sets.push([gx, gz, k]); },
    };
}

test("雷石：别的箭提示；雷箭射中激活一次，gate 格子改成碎石（11），箭靶撤掉；存档往返", () => {
    const cells = fakeCells();
    const { m, arrows } = make([{ id: "gate", kind: "thunderStone", x: 0, z: 0, gate: [[3, 4], [3, 5]], spot: "canglong_thunderGate" }], { cells });
    assert.equal(arrows.list.length, 1);
    assert.equal(arrows.list[0].centerY, 6.2);
    const hints: string[] = [], acts: string[] = [];
    m.onHint = (_d, need) => hints.push(need);
    m.onActivated = d => acts.push(d.spot as string);
    m.arrowHit("gate", "wind");
    assert.deepEqual(hints, ["thunder"]);
    assert.equal(m.isOn("gate"), false);
    m.arrowHit("gate", "thunder");
    assert.deepEqual(acts, ["canglong_thunderGate"]);
    assert.deepEqual(cells.sets, [[3, 4, 11], [3, 5, 11]]);
    assert.equal(arrows.list.length, 0);
    m.arrowHit("gate", "thunder");
    assert.equal(acts.length, 1);
    const save = m.serialize();
    assert.deepEqual(save, { v: 1, on: ["gate"] });
    const b = make([{ id: "gate", kind: "thunderStone", x: 0, z: 0, gate: [[3, 4]] }], { cells: fakeCells() });
    b.m.deserialize(JSON.parse(JSON.stringify(save)));
    assert.equal(b.m.isOn("gate"), true);
    assert.equal(b.arrows.list.length, 0);
    b.m.deserialize({ v: 99, on: ["gate"] } as any);
    assert.equal(b.m.isOn("gate"), false);
    assert.equal(b.arrows.list.length, 1);
});

test("雷石 needsBoss：首领打败前不挂箭靶、射不中；打败后下一帧挂上", () => {
    const { m, e, arrows } = make([{ id: "cliff", kind: "thunderStone", x: 0, z: 0, needsBoss: "thunderRoc" }]);
    assert.equal(arrows.list.length, 0);
    m.arrowHit("cliff", "thunder");
    assert.equal(m.isOn("cliff"), false);
    e.defeated.push("thunderRoc");
    m.update(0.1);
    assert.equal(arrows.list.length, 1);
    m.arrowHit("cliff", "thunder");
    assert.equal(m.isOn("cliff"), true);
});

test("雷暴引雷：雷暴天雷箭落在 20 米内引最近的一根，引过的记存档不再引；晴天、21 米外、别的元素不引", () => {
    const { m, e } = make([
        { id: "rodA", kind: "lightningRod", x: 0, z: 0, spot: "mingyue_rod" },
        { id: "rodB", kind: "lightningRod", x: 15, z: 0 },
    ]);
    const hits: [string, boolean][] = [];
    m.onRodStruck = (d, first) => hits.push([d.id, first]);
    m.arrowImpact(5, 0, "thunder");                 // 晴天
    assert.equal(hits.length, 0);
    e.weather = "storm";
    m.arrowImpact(-21, 0, "thunder");
    m.arrowImpact(5, 0, "fire");
    assert.equal(hits.length, 0);
    m.arrowImpact(5, 0, "thunder");
    assert.deepEqual(hits, [["rodA", true]]);
    m.arrowImpact(5, 0, "thunder");                 // A 引过了，B 在 10 米
    assert.deepEqual(hits, [["rodA", true], ["rodB", true]]);
    m.arrowImpact(5, 0, "thunder");
    assert.equal(hits.length, 2);
    assert.deepEqual(m.serialize().on, ["rodA", "rodB"]);
});

test("可重复的避雷石：每 5 秒能引一次，不进存档", () => {
    const { m, e } = make([{ id: "stone", kind: "lightningRod", x: 0, z: 0, repeat: true }]);
    e.weather = "storm";
    let n = 0;
    m.onRodStruck = (_d, first) => { n++; assert.equal(first, false); };
    m.arrowImpact(0, 0, "thunder");
    m.arrowImpact(0, 0, "thunder");
    assert.equal(n, 1);
    m.update(4.9);
    m.arrowImpact(0, 0, "thunder");
    assert.equal(n, 1);
    m.update(0.2);
    m.arrowImpact(0, 0, "thunder");
    assert.equal(n, 2);
    assert.deepEqual(m.serialize().on, []);
});

test("雷箭引落雷判定：雷暴 + 雷箭 + u < 0.2", () => {
    assert.equal(stormBoltRoll("storm", "thunder", 0.19), true);
    assert.equal(stormBoltRoll("storm", "thunder", 0.2), false);
    assert.equal(stormBoltRoll("rain", "thunder", 0), false);
    assert.equal(stormBoltRoll("storm", "fire", 0), false);
});

test("急流：水格里被沿 flow 以 12 米/秒冲；冰格、rect 外不冲；冰箭落在急流里把整段水冻上，冻着不冲", () => {
    const cells = fakeCells();
    for (let gx = 10; gx <= 12; gx++) for (let gz = 0; gz <= 1; gz++) cells.map.set(gx + "," + gz, 4);
    const frozen: string[] = [];
    const freezer = {
        apply: (_a: "freeze", gx: number, gz: number) => {
            if (cells.kind(gx, gz) !== 4) return false;
            cells.map.set(gx + "," + gz, 10); frozen.push(gx + "," + gz); return true;
        },
    };
    const { m } = make([{ id: "rapids", kind: "rapids", rect: [10, 0, 12, 1], flow: [3, 4] }], { cells, freezer });
    const out = { x: 0, z: 0 };
    assert.equal(m.currentAt(21, 1, out), true);    // 格子 (10, 0)
    near(out.x, 7.2, 1e-9);
    near(out.z, 9.6, 1e-9);
    assert.equal(m.currentAt(27, 1, out), false);   // 格子 (13, 0)
    assert.deepEqual(out, { x: 0, z: 0 });
    let n = 0;
    m.onRapidsFrozen = (_d, c) => { n = c; };
    m.arrowImpact(40, 40, "ice");                   // 远处
    assert.equal(frozen.length, 0);
    m.arrowImpact(19, 1, "ice");                    // 急流左边 1 米（外扩 2 米内）
    assert.equal(n, 6);
    assert.equal(frozen.length, 6);
    assert.equal(m.currentAt(21, 1, out), false);
});

test("风箭落点转发给雾区；check 报出缺字段、重复 id、急流太大", () => {
    const fog = new FogZones([{ id: "a", x: 0, z: 0, radius: 100 }]);
    const { m } = make([], { fog });
    m.arrowImpact(0, 0, "wind");
    assert.equal(fog.blowCount, 1);
    assert.equal(fog.densityAt(0, 0), 0);
    assert.deepEqual(Mechanisms.check([
        { id: "a", kind: "windmill", x: 0, z: 0 },
        { id: "b", kind: "rapids", rect: [0, 0, 9, 9], flow: [1, 0] },
    ]), []);
    const errs = Mechanisms.check([
        { id: "a", kind: "windmill" },
        { id: "a", kind: "updraft", x: 0, z: 0 },
        { id: "r", kind: "rapids", rect: [0, 0, 20, 20], flow: [0, 0] },
        { id: "g", kind: "windmill", x: 0, z: 0, gate: [[1, 1]] },
    ]);
    assert.equal(errs.length, 5);
});
