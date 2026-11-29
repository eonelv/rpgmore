/**
 * 任务 4.2 动态天气的测试：data/Weather（种类、概率表、玩法数值）、world/WeatherState（确定性抽取、变长段、预报、回调）、
 * world/Weather 的天气注入（不注入时逐帧不变、北域雪强度、能见度、20 秒过渡）、
 * 玩法注入点（CombatRules.weatherBonus、MonsterManager.aggroMul、ElementStatus.burnDurationMul、CellActions.iceMul）、
 * 引导"第一次天气变化"。设计数值用字面量断言（计划修订 #51）。
 *
 * Weather 要用 Laya：照 daynight.test 临时装一个假 Laya（Color、Vector3 是真的小类，其余返回占位对象），用完恢复。
 */
import { test, assert, near } from "./run.ts";
import { clearDebug, readouts, toggles } from "../../src/core/Debug.ts";
import {
    BIOME_WEATHER_ODDS, BLIZZARD_MOVE_MUL, FOG_AGGRO_MUL, RAIN_BURN_MUL, SNOW_ICE_MUL, WEATHERS, WEATHER_FORECAST_SEGMENTS,
    WEATHER_IDS, WEATHER_SEGMENT_MAX, WEATHER_SEGMENT_MIN, WEATHER_TRANSITION, WeatherId, aggroMulOf, burnDurationMulOf, iceMulOf,
    moveSpeedMulOf, pickWeather, weatherChangeText, weatherElementBonus,
} from "../../src/data/Weather.ts";
import {
    WeatherState, biomeOfKey, nearestStone, segmentAt, segmentBoundary, segmentIndex, weatherAt, weatherOfSegment,
} from "../../src/world/WeatherState.ts";
import { Weather } from "../../src/world/Weather.ts";
import { WP, biomeWeather, Biome } from "../../src/world/Biome.ts";
import { areaKeyAt } from "../../src/world/Areas.ts";
import { valueNoise } from "../../src/world/Noise.ts";
import { SEED } from "../../src/world/WorldConfig.ts";
import { CombatRules } from "../../src/game/combat/CombatRules.ts";
import { monsterStats, playerStats } from "../../src/game/combat/Stats.ts";
import { ElementStatus, StatusTarget } from "../../src/game/combat/Status.ts";
import { CellActions } from "../../src/game/world/CellActions.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { ChaseDirector, DirectedMonster, MonsterAction } from "../../src/game/actors/MonsterControl.ts";
import { ChaseSlots, MonsterBrain } from "../../src/game/actors/MonsterBrain.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { TUTORIALS, tutorialDef } from "../../src/data/Tutorial.ts";
import { TutorialManager } from "../../src/game/quest/Tutorial.ts";

// ───────── 假 Laya（同 daynight.test） ─────────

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
    return { fogStart: 0, fogRange: 0, fogColor: null, ambientColor: null, enableFog: false, addChild() { } } as any;
}
function fakeCamera() {
    return { clearColor: null, transform: { getRight() { }, getUp() { }, position: new FakeVec3(0, 10, 0) } } as any;
}
function snapshot(s: any): number[] {
    return [s.fogColor.r, s.fogColor.g, s.fogColor.b, s.fogStart, s.fogRange, s.ambientColor.r, s.ambientColor.g, s.ambientColor.b];
}

/** 区域编号：长风原（平原）、北域、迷雾林（密林）、西域 */
const CHANGFENG = areaKeyAt(0, 0), NORTH = areaKeyAt(0, -3000), MIST = areaKeyAt(1536, -1536), WEST = areaKeyAt(-3000, 0);

// ───────── 数据字面量 ─────────

test("天气种类：10 种（去掉风浪），id 和素材 S4 一致；能见度倍数（设计 07 §4.1）", () => {
    assert.deepEqual([...WEATHER_IDS], ["clear", "cloudy", "rain", "storm", "snow", "blizzard", "dust", "sandstorm", "fog", "wind"]);
    const sight: Record<string, number> = {};
    for (const id of WEATHER_IDS) sight[id] = WEATHERS[id].sightMul;
    assert.deepEqual(sight, { clear: 1, cloudy: 1, rain: 0.85, storm: 0.7, snow: 0.8, blizzard: 0.3, dust: 0.6, sandstorm: 0.25, fog: 0.4, wind: 1 });
    assert.equal(WEATHERS.cloudy.ambientMul, 0.85);
    assert.equal(WEATHERS.rain.icon, "gen/icons/weather/icon_weather_rain.png");
    assert.equal(WEATHERS.sandstorm.icon, "gen/icons/weather/icon_weather_sandstorm.png");
});

test("元素增伤字面量：晴火 +10%；雨火 −30% 雷 +20%；雷暴雷 +50%；雪冰 +30% 火 −20%；暴风雪冰 +50%；沙尘风 +30%；沙暴风 +50%；大风风 +20%", () => {
    const b = weatherElementBonus;
    assert.equal(b("clear", "fire"), 0.1);
    assert.equal(b("clear", "ice"), 0);
    assert.equal(b("rain", "fire"), -0.3);
    assert.equal(b("rain", "thunder"), 0.2);
    assert.equal(b("storm", "thunder"), 0.5);
    assert.equal(b("snow", "ice"), 0.3);
    assert.equal(b("snow", "fire"), -0.2);
    assert.equal(b("blizzard", "ice"), 0.5);
    assert.equal(b("dust", "wind"), 0.3);
    assert.equal(b("sandstorm", "wind"), 0.5);
    assert.equal(b("wind", "wind"), 0.2);
    assert.equal(b("cloudy", "fire"), 0);
    assert.equal(b("fog", "wind"), 0);
    assert.equal(b("rain", undefined), 0);
    assert.equal(b("rain", "none"), 0);
    // 提示文字含玩法影响
    assert.ok(weatherChangeText("rain").includes("火伤降低") && weatherChangeText("rain").includes("雷伤提高"));
});

test("玩法倍数字面量：雾仇恨 ×0.6、雨（含雷暴）燃烧 ×0.5、雪冰面 ×2、暴风雪移速 ×0.85；其他天气都是 1", () => {
    assert.equal(FOG_AGGRO_MUL, 0.6); assert.equal(RAIN_BURN_MUL, 0.5); assert.equal(SNOW_ICE_MUL, 2); assert.equal(BLIZZARD_MOVE_MUL, 0.85);
    for (const id of WEATHER_IDS) {
        assert.equal(aggroMulOf(id), id === "fog" ? 0.6 : 1, id);
        assert.equal(burnDurationMulOf(id, "fire"), id === "rain" || id === "storm" ? 0.5 : 1, id);
        assert.equal(iceMulOf(id), id === "snow" ? 2 : 1, id);
        assert.equal(moveSpeedMulOf(id), id === "blizzard" ? 0.85 : 1, id);
    }
});

test("各地貌概率表（设计 07 §4.2 全表）：每行合计 100；平原、北域、西域、界山逐项字面量", () => {
    assert.equal(BIOME_WEATHER_ODDS.length, 14);
    for (const row of BIOME_WEATHER_ODDS) assert.equal(row.reduce((a, b) => a + b, 0), 100);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Plain], [35, 20, 15, 5, 0, 0, 0, 0, 5, 20]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Forest], [15, 15, 20, 5, 0, 0, 0, 0, 45, 0]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.North], [15, 15, 0, 0, 45, 25, 0, 0, 0, 0]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.West], [45, 5, 0, 0, 0, 0, 25, 25, 0, 0]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Seam], [20, 15, 10, 25, 20, 5, 0, 0, 5, 0]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.South], [10, 10, 45, 25, 0, 0, 0, 0, 10, 0]);
    // 规划者补（4.2 复核：其余 8 行也逐项字面量，设计 07 §4.2；列顺序 晴 多云 雨 雷暴 雪 暴风雪 沙尘 沙暴 雾 大风）
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Maple], [40, 20, 15, 5, 0, 0, 0, 0, 10, 10]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Lake], [30, 20, 20, 10, 0, 0, 0, 0, 15, 5]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Valley], [40, 20, 15, 10, 0, 0, 0, 0, 10, 5]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Peak], [20, 15, 5, 25, 25, 0, 0, 0, 5, 5]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Waste], [45, 10, 5, 5, 0, 0, 25, 0, 0, 10]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Stone], [30, 25, 20, 15, 0, 0, 5, 0, 0, 5]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.Swamp], [10, 20, 25, 10, 0, 0, 0, 0, 35, 0]);
    assert.deepEqual(BIOME_WEATHER_ODDS[Biome.East], [35, 15, 25, 15, 0, 0, 0, 0, 5, 5]);
    // pickWeather 的边界：平原 u = 0 → 晴，u = 0.35 → 多云，u → 1 → 大风
    assert.equal(pickWeather(Biome.Plain, 0), "clear");
    assert.equal(pickWeather(Biome.Plain, 0.35), "cloudy");
    assert.equal(pickWeather(Biome.Plain, 0.9999999), "wind");
    assert.equal(pickWeather(Biome.North, 0.9999999), "blizzard");
});

// ───────── WeatherState：确定性、分布、段长、预报 ─────────

test("区域编号 → 主地貌：长风原平原、北域、迷雾林密林、西域", () => {
    assert.equal(biomeOfKey(CHANGFENG), Biome.Plain);
    assert.equal(biomeOfKey(NORTH), Biome.North);
    assert.equal(biomeOfKey(MIST), Biome.Forest);
    assert.equal(biomeOfKey(WEST), Biome.West);
});

test("确定性：同区域同时间结果相同（新建对象、乱序查询都一样）；不同区域的天气序列不同", () => {
    const a: WeatherId[] = [], b: WeatherId[] = [];
    for (let i = 0; i < 300; i++) a.push(weatherAt(CHANGFENG, i * 97.3));
    for (let i = 299; i >= 0; i--) b[i] = weatherAt(CHANGFENG, i * 97.3);
    assert.deepEqual(a, b);
    const clock = { seconds: 12345.6 };
    const s1 = new WeatherState(clock, false), s2 = new WeatherState(clock, false);
    assert.equal(s1.current(10, 20), s2.current(10, 20));
    assert.equal(s1.current(10, 20), weatherAt(CHANGFENG, 12345.6));
    // 两个平原以外的区域、两个不同的平原区域（另一个世界单元的中心）
    const otherPlain = areaKeyAt(7680, 0);
    assert.notEqual(otherPlain, CHANGFENG);
    assert.equal(biomeOfKey(otherPlain), Biome.Plain);
    const seq = (k: number) => Array.from({ length: 100 }, (_, j) => weatherOfSegment(k, j)).join(",");
    assert.notEqual(seq(otherPlain), seq(CHANGFENG));
    // 分界也按区域不同
    assert.notEqual(segmentBoundary(otherPlain, 5), segmentBoundary(CHANGFENG, 5));
});

test("概率分布接近表（每个地貌 20000 段，偏差 < 1.5 个百分点；表里 0 的从不出现）", () => {
    const N = 20000;
    for (let biome = 0; biome < 14; biome++) {
        const key = 1000 + biome * 7919;
        const cnt = new Array(10).fill(0);
        for (let j = 0; j < N; j++) cnt[WEATHER_IDS.indexOf(weatherOfSegment(key, j, biome))]++;
        const row = BIOME_WEATHER_ODDS[biome];
        for (let i = 0; i < 10; i++) {
            const pct = cnt[i] / N * 100;
            if (row[i] === 0) assert.equal(cnt[i], 0, `地貌 ${biome} ${WEATHER_IDS[i]} 不该出现`);
            else assert.ok(Math.abs(pct - row[i]) < 1.5, `地貌 ${biome} ${WEATHER_IDS[i]}：${pct.toFixed(2)}% vs ${row[i]}%`);
        }
    }
});

test("段长 4~10 分钟（240~600 秒，多个区域各 5000 段）；segmentIndex 和分界一致；段长有长有短", () => {
    assert.equal(WEATHER_SEGMENT_MIN, 240);
    assert.equal(WEATHER_SEGMENT_MAX, 600);
    let lo = Infinity, hi = -Infinity;
    for (const key of [CHANGFENG, NORTH, MIST, WEST, 7]) {
        for (let j = -3; j < 5000; j++) {
            const len = segmentBoundary(key, j + 1) - segmentBoundary(key, j);
            assert.ok(len >= 240 && len <= 600, `段长 ${len}`);
            lo = Math.min(lo, len); hi = Math.max(hi, len);
        }
        for (let t = 0; t < 200000; t += 37.7) {
            const s = segmentAt(key, t);
            assert.ok(s.start <= t && t < s.end, `t=${t} 不在 [${s.start}, ${s.end})`);
            assert.equal(segmentIndex(key, t), s.index);
        }
    }
    assert.ok(lo < 270 && hi > 570, `段长范围 ${lo}~${hi} 应接近 240~600`);
});

test("预报：接下来 3 段，和之后实际出现的天气一致（时钟往前走到每段中间核对）；预报不看 DEBUG 强制", () => {
    assert.equal(WEATHER_FORECAST_SEGMENTS, 3);
    const clock = { seconds: 5000 };
    const ws = new WeatherState(clock, false);
    for (const key of [CHANGFENG, NORTH, MIST]) {
        clock.seconds = 5000 + key % 1000;
        const f = ws.forecast(key);
        assert.equal(f.length, 3);
        const t0 = clock.seconds;
        const cur = segmentAt(key, t0);
        near(f[0].startIn, cur.end - t0, 1e-9);
        for (let i = 0; i < 3; i++) {
            if (i > 0) near(f[i].startIn, f[i - 1].endIn, 1e-9);
            clock.seconds = t0 + (f[i].startIn + f[i].endIn) / 2;
            assert.equal(ws.at(key), f[i].id);
            clock.seconds = t0 + f[i].startIn + 1e-6;
            assert.equal(ws.at(key), f[i].id, "一进入这段就是预报的天气");
        }
    }
    // 观天石（长风原）：结构数据 + 文字；强制天气时预报仍是真实天气
    clock.seconds = 9000;
    ws.forced = "blizzard";
    const sf = ws.stoneForecast(180, -430);
    assert.equal(sf.areaName, "长风原");
    assert.equal(sf.areaKey, CHANGFENG);
    assert.equal(sf.now, weatherAt(CHANGFENG, 9000));
    assert.deepEqual(sf.next.map(e => e.id), ws.forecast(CHANGFENG).map(e => e.id));
    assert.ok(sf.text.startsWith("长风原：现在 "), sf.text);
    assert.equal(sf.next.length, 3);
    assert.equal(ws.current(180, -430), "blizzard");
});

test("onWeatherChanged：第一次 update 回调（prev null）；同一段里不再回调；到下一段（天气不同时）回调一次；读档跳时间也回调；强制天气也回调", () => {
    // 找长风原相邻两段天气不同的分界
    let j = 10;
    while (weatherOfSegment(CHANGFENG, j) === weatherOfSegment(CHANGFENG, j + 1)) j++;
    const b = segmentBoundary(CHANGFENG, j + 1);
    const clock = { seconds: b - 30 };
    const ws = new WeatherState(clock, false);
    const got: string[] = [];
    ws.onWeatherChanged = (id, prev, key) => { got.push(`${prev}>${id}`); assert.equal(key, CHANGFENG); };
    ws.update(0, 0);
    ws.update(0, 0);
    const w0 = weatherOfSegment(CHANGFENG, j), w1 = weatherOfSegment(CHANGFENG, j + 1);
    assert.deepEqual(got, [`null>${w0}`]);
    for (let i = 0; i < 60 * 60; i++) { clock.seconds += 1 / 60; ws.update(0, 0); }
    assert.deepEqual(got, [`null>${w0}`, `${w0}>${w1}`]);
    ws.forced = w1 === "fog" ? "snow" : "fog";
    ws.update(0, 0);
    assert.equal(got.length, 3);
    assert.equal(ws.id, ws.forced);
});

test("DEBUG：天气读数（当前天气、剩余时间、下一段）；强制天气开关按顺序循环到不强制", () => {
    clearDebug();
    const clock = { seconds: 3000 };
    const ws = new WeatherState(clock);
    try {
        ws.update(0, 0);
        const r = readouts().find(x => x.name === "天气")!.read();
        const s = segmentAt(CHANGFENG, 3000), next = weatherOfSegment(CHANGFENG, s.index + 1);
        assert.ok(r.startsWith(WEATHERS[ws.id].name), r);
        assert.ok(r.includes("还剩 ") && r.includes(`后 ${WEATHERS[next].name}`), r);
        const tg = toggles().find(x => x.name === "强制天气（循环）")!;
        assert.equal(tg.get(), false);
        const seen: (string | null)[] = [];
        for (let i = 0; i < 11; i++) { tg.set(!tg.get()); seen.push(ws.forced); }
        assert.deepEqual(seen, [...WEATHER_IDS, null]);
        ws.forced = "storm"; ws.update(0, 0);
        assert.ok(readouts().find(x => x.name === "天气")!.read().includes("强制 雷暴"));
    } finally { ws.destroy(); clearDebug(); }
    assert.equal(readouts().find(x => x.name === "天气"), undefined, "destroy 后注销");
});

test("观天石交互：nearestStone 4 米内取最近的，超出返回 null", () => {
    const stones = [{ id: "a", name: "A", x: 0, z: 0 }, { id: "b", name: "B", x: 3, z: 0 }];
    assert.equal(nearestStone(stones, 2, 0)!.id, "b");
    assert.equal(nearestStone(stones, -3.9, 0)!.id, "a");
    assert.equal(nearestStone(stones, -4.1, 0), null);
});

// ───────── world/Weather 注入 ─────────

/**
 * 不注入天气时的参考实现：4.2 之前 Weather.update 的雾、环境光、粒子数量（逐行照抄原公式，含 Float32Array 精度和平滑）。
 * 粒子数上限取手机档（假 Laya 的 Browser.onMobile 为真）：雪 360、雨 420、沙 110、萤火 70、落叶 110
 */
class Reference {
    cur = new Float32Array(8); tg = new Float32Array(8); started = false; time = 0;
    amount = [0, 0, 0, 0, 0];
    static MAX = [360, 420, 110, 70, 110];
    step(dt: number, x: number, z: number): { snap: number[]; particles: number } {
        this.time += dt;
        const t = this.time, w = biomeWeather(x, z), tg = this.tg;
        tg[0] = w[WP.FogR]; tg[1] = w[WP.FogG]; tg[2] = w[WP.FogB]; tg[3] = w[WP.FogStart]; tg[4] = w[WP.FogRange];
        tg[5] = w[WP.AmbR]; tg[6] = w[WP.AmbG]; tg[7] = w[WP.AmbB];
        const rainGust = Math.max(0, (valueNoise(t / 40, 0.5, SEED + 6100) - 0.55) / 0.45);
        const dustGust = Math.max(0, (valueNoise(t / 30, 3.5, SEED + 6200) - 0.5) / 0.5);
        const snow = w[WP.Snow];
        const rain = Math.min(1, w[WP.Rain] + w[WP.RainGust] * rainGust);
        const dust = Math.min(1, w[WP.Dust] + w[WP.DustGust] * dustGust);
        const c = this.cur;
        const f = this.started && dt > 0 ? 1 - Math.exp(-dt / 3) : 1;
        this.started = true;
        for (let i = 0; i < 8; i++) c[i] += (tg[i] - c[i]) * f;
        const thick = Math.max(rain * 0.35, dust * 0.5);
        const dim = 1 - rain * 0.15;
        const start = c[3] * (1 - thick);
        const range = Math.min(c[4], 145 - start);
        const targets = [snow, rain, dust, w[WP.Firefly], w[WP.Leaves]];
        let particles = 0;
        for (let k = 0; k < 5; k++) {
            const tgt = targets[k];
            let a = this.amount[k];
            a = dt > 0 ? a + (tgt - a) * (1 - Math.exp(-dt / 2)) : tgt;
            if (tgt === 0 && a < 0.01) a = 0;
            this.amount[k] = a;
            const n = Reference.MAX[k];
            particles += Math.max(0, Math.min(n, Math.round(n * a)));
        }
        return { snap: [c[0] * dim, c[1] * dim, c[2] * dim, start, range, c[5] * dim, c[6] * dim, c[7] * dim], particles };
    }
}

test("不注入天气（state = null）：雾色、雾距、环境光、粒子数逐帧和 4.2 之前的公式完全一样（走过北域、沼泽、西域、南域）", () => withFakeLaya(() => {
    const s = fakeScene();
    const w = new Weather(s, fakeCamera());
    const ref = new Reference();
    assert.equal(w.state, null);
    const path: [number, number][] = [[0, 0], [0, -3000], [1536, 1536], [-3000, 0], [0, 3000], [400, -200]];
    for (const [x, z] of path) {
        const steps: number[] = [0, ...new Array(90).fill(1 / 60), 0.5, 1, 2];
        for (const dt of steps) {
            w.update(dt, x, z);
            const r = ref.step(dt, x, z);
            assert.deepEqual(snapshot(s), r.snap, `(${x}, ${z}) dt=${dt}`);
            assert.equal(w.particleCount, r.particles, `粒子数 (${x}, ${z})`);
            assert.equal(w.fogEnd, s.fogStart + s.fogRange);
        }
    }
    assert.equal(w.transition, 1);
}));

test("北域粒子强度 = 天气基准 × 天气（设计 07 §4.2）：晴 0.1（36 片）、雪 1（360 片）、暴风雪 1；能见度：雪 ×0.8 雾全白 108 米，暴风雪 ×0.3", () => withFakeLaya(() => {
    const s = fakeScene();
    const w = new Weather(s, fakeCamera());
    const st = { id: "clear" as WeatherId };
    w.state = st;
    w.update(0, 0, -3000);
    assert.equal(w.particleCount, 36, "晴：雪 1 × 0.1");
    assert.equal(w.fogEnd, 135, "晴：北域 45 + 90");
    st.id = "snow";
    w.update(0, 0, -3000);
    assert.equal(w.particleCount, 360);
    near(w.fogEnd, 108, 1e-4);   // 起雾 45 × 0.8 = 36，过渡 90 × 0.8 = 72
    st.id = "blizzard";
    w.update(0, 0, -3000);
    assert.equal(w.particleCount, 360);
    near(w.fogEnd, 135 * 0.3, 1e-4);
    // 平原下雨：地貌基准 0，雨的下限 0.6 → 252 片雨丝
    st.id = "rain";
    w.update(0, 0, 0);
    assert.equal(w.particleCount, 252);
    near(w.fogEnd, 145 * 0.85, 1e-4);
    // 多云：环境光 ×0.85
    st.id = "clear"; w.update(0, 0, 0);
    const clearAmb = snapshot(s)[5];
    st.id = "cloudy"; w.update(0, 0, 0);
    near(snapshot(s)[5], clearAmb * 0.85, 1e-6);
}));

test("切换天气：20 秒平滑过渡（transition 0 → 0.5 → 1），雾距单调变近、不跳变；dt = 0（传送）直接到新天气", () => withFakeLaya(() => {
    assert.equal(WEATHER_TRANSITION, 20);
    const s = fakeScene();
    const w = new Weather(s, fakeCamera());
    w.particlesOn = false;
    const st = { id: "clear" as WeatherId };
    w.state = st;
    w.update(0, 0, 0);
    assert.equal(w.fogEnd, 145);
    st.id = "fog";
    let prev = w.fogEnd, maxStep = 0;
    for (let i = 1; i <= 60 * 60; i++) {
        w.update(1 / 60, 0, 0);
        if (i === 1) assert.ok(w.transition < 0.01);
        if (i === 600) near(w.transition, 0.5, 1e-6);
        if (i === 1200) near(w.transition, 1, 1e-6);
        assert.ok(w.fogEnd <= prev + 1e-9, "雾距只会变近");
        maxStep = Math.max(maxStep, prev - w.fogEnd);
        prev = w.fogEnd;
    }
    assert.ok(maxStep < 0.2, `每帧最大变化 ${maxStep} 米`);
    near(w.fogEnd, 145 * 0.4, 0.05);   // 58 米（再加 SMOOTH_T 的尾巴）
    // 10 秒时刚好一半（smoothstep 中点），因为雾的 3 秒平滑落后一点，在 58 和 145 之间偏远处
    // 过渡中途再换天气：从当时的系数开始新的 20 秒
    st.id = "clear";
    w.update(1 / 60, 0, 0);
    assert.ok(w.transition < 0.01);
    w.update(0, 0, 0);
    assert.equal(w.transition, 1, "dt = 0 直接到终点");
}));

// ───────── 玩法注入点 ─────────

function rules() {
    return new CombatRules(
        { invulnerable: false, hurt: () => { }, incomingHit() { } },
        { hurtPlayer: null, defender: null as any },
        { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } },
        () => playerStats(10));
}

test("CombatRules.weatherBonus：加进增伤合计——雨天火的燃烧跳伤 ×0.7、雷暴雷 ×1.5、晴天火箭 ×1.1；不注入时不变", () => {
    const r = rules();
    const target: any = { id: 1, pos: { x: 0, z: 0 }, centerY: 1, dead: false, def: { size: 1 }, stats: monsterStats({ hpMul: 100, atkMul: 1 }, 10, "normal") };
    const clock = { seconds: 0 };
    const ws = new WeatherState(clock, false);
    const rnd = Math.random;
    try {
        const base = r.resolveElemental(target, 50, "fire", 0);
        r.weatherBonus = ws.weatherBonus;
        ws.forced = "rain"; ws.update(0, 0);
        near(r.resolveElemental(target, 50, "fire", 0) / base, 0.7, 0.005);
        ws.forced = "storm"; ws.update(0, 0);
        const thunderBase = (() => { r.weatherBonus = null; const v = r.resolveElemental(target, 50, "thunder", 0); r.weatherBonus = ws.weatherBonus; return v; })();
        near(r.resolveElemental(target, 50, "thunder", 0) / thunderBase, 1.5, 0.005);
        ws.forced = "cloudy"; ws.update(0, 0);
        assert.equal(r.resolveElemental(target, 50, "fire", 0), base, "多云不加");
        // 箭伤：随机数固定（不暴击、浮动 1）
        Math.random = () => 0.5;
        const shot = { skillMul: 40, perfect: false, charge: 0, crit: false, element: "fire" } as any;
        r.weatherBonus = null;
        const arrow = r.resolveArrow(target, shot).amount;
        r.weatherBonus = ws.weatherBonus;
        ws.forced = "clear"; ws.update(0, 0);
        near(r.resolveArrow(target, shot).amount / arrow, 1.1, 0.005);
        // 增伤合计相加（设计 02 §4）：天气 −30% 和外部 bonus +50% 相加 = ×1.2
        ws.forced = "rain"; ws.update(0, 0);
        near(r.resolveElemental(target, 50, "fire", 0.5) / base, 1.2, 0.005);
    } finally { Math.random = rnd; r.destroy(); }
});

/** 假怪物（同 monster.test 的 FakeMonster）：真 MonsterBrain，update 只 tick */
class FakeMonster implements DirectedMonster<null> {
    readonly brain = new MonsterBrain({ attacks: ["bite"], aggro: 20, leash: 36, throwRange: 10, throwCd: 2.8 }, () => 0.5);
    windupStarted = false; homeDist = 0; lastGranted: boolean | null = null;
    constructor(readonly id: number, readonly pos: { x: number; z: number }) { }
    update(dt: number, _p: unknown, dist: number, _paths: null, granted: boolean): MonsterAction {
        this.lastGranted = granted;
        this.brain.tick(dt, dist, granted);
        return "none";
    }
}

test("雾天怪物仇恨距离 ×0.6（仇恨 20 米 → 12 米）：15 米处不注入会追、雾天不追；11 米雾天也追；被打过的照追；MonsterManager.aggroMul 转给 ChaseDirector", () => {
    const LAND = () => true;
    const player = { x: 0, z: 0 };
    const run = (dist: number, mul: (() => number) | null, provoked = false) => {
        const d = new ChaseDirector(LAND, new ChaseSlots(8));
        d.aggroMul = mul;
        const m = new FakeMonster(1, { x: dist, z: 0 });
        if (provoked) m.brain.provoke();
        d.step(m, 1 / 60, player, null);
        return m.lastGranted;
    };
    const clock = { seconds: 0 };
    const ws = new WeatherState(clock, false);
    ws.forced = "fog"; ws.update(0, 0);
    assert.equal(run(15, null), true);
    assert.equal(run(15, ws.aggroMul), false);
    assert.equal(run(11, ws.aggroMul), true);
    assert.equal(run(15, ws.aggroMul, true), true, "被打过的不看仇恨距离");
    ws.forced = "rain"; ws.update(0, 0);
    assert.equal(run(15, ws.aggroMul), true, "雨天不变");
    assert.equal(run(19.9, ws.aggroMul), true);
    // MonsterManager 的属性存取直接转给 director
    const host: any = { director: new ChaseDirector(LAND) };
    const desc = Object.getOwnPropertyDescriptor(MonsterManager.prototype, "aggroMul")!;
    desc.set!.call(host, ws.aggroMul);
    assert.equal(host.director.aggroMul, ws.aggroMul);
    assert.equal(desc.get!.call(host), ws.aggroMul);
});

test("雨天燃烧持续时间减半（3 秒 → 1.5 秒，跳 1 次）；雷暴也减半；晴天、不注入 3 秒", () => {
    clearDebug();
    const t: StatusTarget = { id: 1, pos: { x: 0, z: 0 }, dead: false } as StatusTarget;
    const ticks: number[] = [];
    const st = new ElementStatus({ targets: [t], damage: (_t, amount) => { ticks.push(amount); } });
    const clock = { seconds: 0 };
    const ws = new WeatherState(clock, false);
    try {
        st.applyBurn(t, "fire");
        near(st.stateOf(t)!.burnLeft, 3, 1e-9);
        st.burnDurationMul = ws.burnDurationMul;
        ws.forced = "rain"; ws.update(0, 0);
        st.applyBurn(t, "fire");
        near(st.stateOf(t)!.burnLeft, 1.5, 1e-9);
        ticks.length = 0;
        for (let i = 0; i < 4 * 60; i++) st.update(1 / 60);
        assert.equal(ticks.length, 1, "1.5 秒只跳 1 次（间隔 1 秒）");
        ws.forced = "storm"; ws.update(0, 0);
        st.applyBurn(t, "fire");
        near(st.stateOf(t)!.burnLeft, 1.5, 1e-9);
        ws.forced = "clear"; ws.update(0, 0);
        st.applyBurn(t, "fire");
        near(st.stateOf(t)!.burnLeft, 3, 1e-9);
    } finally { clearDebug(); }
});

test("雪天冰面持续时间 ×2（20 秒 → 40 秒）；暴风雪、晴天、不注入 20 秒；已冻上的不因换天气而变", () => {
    const nav = new NavGrid();
    const ca = new CellActions(nav);
    const clock = { seconds: 0 };
    const ws = new WeatherState(clock, false);
    const freeze = (gx: number) => { nav.setCell(gx, 20, 4); assert.equal(ca.apply("freeze", gx, 20), true); return ca.tempLeft(gx, 20); };
    assert.equal(freeze(20), 20);
    ca.iceMul = ws.iceMul;
    ws.forced = "snow"; ws.update(0, 0);
    assert.equal(freeze(21), 40);
    ws.forced = "blizzard"; ws.update(0, 0);
    assert.equal(freeze(22), 20);
    ws.forced = "clear"; ws.update(0, 0);
    assert.equal(freeze(23), 20);
    assert.equal(ca.tempLeft(21, 20), 40, "雪天冻的还是 40 秒");
    for (let i = 0; i < 30 * 60; i++) ca.update(1 / 60);
    assert.equal(nav.kind(21, 20), 10, "30 秒时雪天冻的还是冰");
    assert.equal(nav.kind(20, 20), 4, "不注入时冻的 20 秒已经融化");
});

test("暴风雪移速 ×0.85（纯函数，PlayerMovement 接线由规划者定）：WeatherState.moveSpeedMul 跟当前天气", () => {
    const ws = new WeatherState({ seconds: 0 }, false);
    ws.forced = "blizzard"; ws.update(0, 0);
    assert.equal(ws.moveSpeedMul(), 0.85);
    ws.forced = "snow"; ws.update(0, 0);
    assert.equal(ws.moveSpeedMul(), 1);
});

// ───────── 引导 ─────────

test("引导：第一次天气变化（设计 21 §3 60:00）——表里一项，notify(\"weatherChanged\") 出事件提示一次，文字含玩法影响", () => {
    const d = tutorialDef("weather")!;
    assert.equal(d.trigger, "weatherChanged");
    assert.equal(d.level, "event");
    assert.ok(d.pc.includes("火伤降低") && d.pc.includes("雷伤提高"), d.pc);
    assert.equal(TUTORIALS[TUTORIALS.length - 1].id, "weather");
    const shown: string[] = [];
    const t = new TutorialManager({ pos: { x: 35, z: 53 }, touch: false, level: () => 1, noEvents: true, noDebug: true });
    t.onShow = s => shown.push(s.id);
    t.deserialize({ v: 1, done: ["intro", "move"] } as any);
    t.update(0.3);
    t.notify("weatherChanged");
    t.update(0.3);
    t.notify("weatherChanged");
    t.update(0.3);
    assert.deepEqual(shown.filter(x => x === "weather"), ["weather"]);
    t.destroy();
});
