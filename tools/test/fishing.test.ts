/**
 * 钓鱼（任务 4.4）：data/Fish、game/world/Fishing、Resources.interactPriority 的钓鱼一档、ui/FishingHud、引导"fish"。
 * 设计数值用字面量（设计 10 §2.1：等 2~8 秒、0.5 秒窗口、绿区保持 3 秒；§3.4：月华鳞 10%）。
 */
import { test, assert, near } from "./run.ts";
import {
    FISH, FISH_BIOME, FISH_ESCAPE_SECONDS, FISH_MOONSCALE_ENABLED, FISH_REEL_RATE, FISH_SLACK_RATE, FishEnv, drawFish, fishAvailable,
    fishDef, fishWeight,
} from "../../src/data/Fish.ts";
import { FishEndReason, Fishing, FishingOptions } from "../../src/game/world/Fishing.ts";
import { interactPriority } from "../../src/game/world/Resources.ts";
import { FISH_HUD_H, FishingHud, fishHudText, fishingLayout } from "../../src/ui/FishingHud.ts";
import { hintLayout, rectClear } from "../../src/ui/TutorialLayout.ts";
import { UI_Z } from "../../src/ui/Layers.ts";
import { FISH_BAR_SKINS, SKINS } from "../../src/ui/kit/Skins.ts";
import { TUTORIALS, tutorialDef } from "../../src/data/Tutorial.ts";
import { TutorialManager } from "../../src/game/quest/Tutorial.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { Biome } from "../../src/world/Biome.ts";
import { CELL, Cell } from "../../src/world/WorldConfig.ts";
import { events } from "../../src/core/GameEvents.ts";
import { clearDebug, toggles } from "../../src/core/Debug.ts";

const F = 1 / 60;

// ───────── 场地：x < 0 的格子是水（gx ≤ -1），其余是草地；gx = 5 一列是岩石 ─────────

function kindAt(gx: number, gz: number): number {
    if (gx < 0) return Cell.Water;
    if (gx === 5) return Cell.Rock;
    return Cell.Grass;
}
/** 岸边：格子 gx = 0 的中心（离水格 1 米） */
const SHORE = { x: 0.5 * CELL, z: 0.5 * CELL };
/** 离水 2 米以上：gx = 2 的中心（离水 5 米） */
const INLAND = { x: 2.5 * CELL, z: 0.5 * CELL };

class FakeBag {
    mats: Record<string, number> = {};
    cap = 999;
    addMaterial(id: string, n: number): number {
        const have = this.mats[id] ?? 0;
        const add = Math.min(n, this.cap - have);
        this.mats[id] = have + add;
        return n - add;
    }
}

interface Rig {
    f: Fishing;
    pos: { x: number; z: number };
    clock: { phase: string; fullMoon: boolean };
    place: { biome: number; place: string };
    weather: { id: string };
    bag: FakeBag;
    flags: { combat: boolean; blocked: boolean };
    ends: (FishEndReason | string)[];
    caught: string[];
    bites: string[];
}
function rig(seed = 7, extra: Partial<FishingOptions> = {}): Rig {
    const pos = { x: SHORE.x, z: SHORE.z };
    const clock = { phase: "day", fullMoon: false };
    const place = { biome: Biome.Plain, place: "风车岗" };
    const weather = { id: "clear" };
    const bag = new FakeBag();
    const flags = { combat: false, blocked: false };
    const f = new Fishing({
        pos, kindAt, clock, materials: bag, seed, weatherAt: () => weather.id,
        inCombat: () => flags.combat, blocked: () => flags.blocked,
        placeOf: (_x, _z, out) => { out.biome = place.biome; out.place = place.place; },
        noEvents: true, debug: false, ...extra,
    });
    const r: Rig = { f, pos, clock, place, weather, bag, flags, ends: [], caught: [], bites: [] };
    f.onEnded = reason => r.ends.push(reason);
    f.onCaught = id => r.caught.push(id);
    f.onBite = id => r.bites.push(id);
    return r;
}
function step(r: Rig, sec: number, held = false) {
    for (let t = 0; t < sec - 1e-9; t += F) r.f.update(F, held);
}
/** 推进到上钩 */
function toBite(r: Rig) {
    assert.equal(r.f.press(r.pos.x, r.pos.z), true, "水边按交互键开始抛竿");
    for (let i = 0; i < 60 * 10 && r.f.state !== "bite"; i++) r.f.update(F, false);
    assert.equal(r.f.state, "bite");
}
/** 理想的玩家：指针低于绿区中心就按住，高于就松开 */
function playWell(r: Rig, maxSec = 10) {
    for (let i = 0; i < maxSec * 60 && r.f.state === "reel"; i++) {
        const mid = (r.f.zoneLo + r.f.zoneHi) / 2;
        r.f.update(F, r.f.pointer < mid);
    }
}

// ───────── 数据 ─────────

test("鱼表数值（设计 10 §2.1、§3.4 字面量）", async () => {
    const d = await import("../../src/data/Fish.ts");
    assert.equal(d.FISH_WAIT_MIN, 2);
    assert.equal(d.FISH_WAIT_MAX, 8);
    assert.equal(d.FISH_BITE_WINDOW, 0.5);
    assert.equal(d.FISH_HOLD_SECONDS, 3);
    assert.equal(d.FISH_WATER_RANGE, 2);
    assert.equal(d.MOONSCALE_CHANCE, 0.1);
    assert.equal(FISH_BIOME.Plain, Biome.Plain, "地貌编号和 world/Biome 一致");
    assert.equal(FISH_BIOME.Lake, Biome.Lake);
    assert.equal(FISH_BIOME.Maple, Biome.Maple);
    assert.deepEqual(FISH.map(f => f.id), ["crucian", "creekFish", "lakeCarp", "silverfish", "moonScale", "blindFish", "glowTrout", "iceFish"], "5.18 并入四区的鱼");
    for (const f of FISH) {
        assert.ok(f.strength < FISH_REEL_RATE && f.strength < FISH_SLACK_RATE, `${f.id}：挣扎力小于收线、放线速度，按得住`);
        assert.ok(f.zone > 0 && f.zone < 1 && f.turnMin > 0 && f.turnMax >= f.turnMin);
        if (f.enabled) assert.ok(MATERIALS[f.id], `${f.id}：能钓到的鱼都在素材表里`);
    }
    assert.equal(FISH_MOONSCALE_ENABLED, true, "月华鳞阶段 5 打开（明月湖已摆好，5.18 验收第 4 项）");
    const m = fishDef("moonScale")!;
    assert.deepEqual([m.phases, m.fullMoon, m.place, m.chance], [["night"], true, "望月台", 0.1]);
    assert.ok(fishDef("creekFish")!.strength > fishDef("crucian")!.strength, "溪鱼比鲫鱼难拉");
});

const env = (biome: number, phase = "day", weather = "clear", fullMoon = false, place = ""): FishEnv => ({ biome, phase, weather, fullMoon, place });
/** u 均匀取 1000 个，数每种鱼的次数 */
function tally(e: FishEnv, all = false): Record<string, number> {
    const out: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
        const f = drawFish(e, (i + 0.5) / 1000, all);
        const k = f ? f.id : "null";
        out[k] = (out[k] || 0) + 1;
    }
    return out;
}

test("抽鱼按地貌：长风原（平原）只出鲫鱼；赤枫丘（秋丘）溪鱼为主、鲫鱼少；明月湖出湖鲤；迷雾林古木林出盲鱼；望月台满月夜出月华鳞", () => {
    assert.deepEqual(tally(env(Biome.Plain)), { crucian: 1000 });
    const m = tally(env(Biome.Maple));
    assert.equal(m.creekFish + m.crucian, 1000);
    near(m.crucian / 1000, 20 / 120, 0.01, "秋丘鲫鱼 20 : 溪鱼 100");
    assert.equal(drawFish(env(Biome.Lake, "night", "clear", true, "望月台"), 0.05)?.id, "moonScale", "阶段 5 月华鳞打开");
    assert.equal(drawFish(env(Biome.Lake, "night", "clear", true, "望月台"), 0.5)?.id, "lakeCarp", "没抽中月华鳞：出明月湖的普通鱼，不空竿");
    assert.equal(fishAvailable(env(Biome.Lake, "night", "clear", true, "望月台")), true);
    assert.equal(fishAvailable(env(Biome.Lake)), true, "明月湖平时能钓");
    assert.deepEqual(tally(env(Biome.Forest, "day", "clear", false, "古木林")), { blindFish: 1000 }, "古木林出盲鱼");
    assert.equal(fishAvailable(env(Biome.Forest)), false, "盲鱼只在古木林");
    assert.equal(fishAvailable(env(Biome.Plain)), true);
});

test("明月湖（5.18 并入湖鲤、银鱼，设计 10 §3.4）：平时只出湖鲤；清晨湖鲤 100 : 银鱼 40；天气不影响；满月夜望月台 10% 月华鳞、其余湖鲤，没有空竿", () => {
    const carp = fishDef("lakeCarp")!, silver = fishDef("silverfish")!;
    assert.deepEqual([carp.name, carp.biomes[Biome.Lake], carp.phases, carp.weathers, carp.chance, carp.enabled], ["湖鲤", 100, undefined, undefined, undefined, true]);
    assert.deepEqual([silver.name, silver.biomes[Biome.Lake], silver.phases, silver.weathers, silver.chance, silver.enabled], ["银鱼", 40, ["dawn"], undefined, undefined, true]);
    for (const phase of ["day", "dusk", "night"]) for (const w of ["clear", "cloudy", "rain", "storm", "snow"]) {
        assert.deepEqual(tally(env(Biome.Lake, phase, w, false, "芦花滩")), { lakeCarp: 1000 }, `${phase} ${w}`);
    }
    const dawn = tally(env(Biome.Lake, "dawn", "clear", false, "芦花滩"));
    assert.equal(dawn.lakeCarp + dawn.silverfish, 1000, "清晨没有空竿");
    near(dawn.silverfish / 1000, 40 / 140, 0.01, "银鱼少见：清晨约 29%");
    // 满月夜望月台：先按 10% 抽月华鳞，没抽中按普通权重抽（夜晚只有湖鲤）
    const moon = tally(env(Biome.Lake, "night", "clear", true, "望月台"));
    near(moon.moonScale / 1000, 0.1, 0.002, "月华鳞 10%");
    assert.equal(moon.null, undefined, "没有空竿");
    assert.equal(moon.moonScale + moon.lakeCarp, 1000, "其余 90% 是湖鲤");
    // 满月夜别的小地名、望月台非满月：没有月华鳞，只有湖鲤
    assert.deepEqual(tally(env(Biome.Lake, "night", "clear", true, "芦花滩")), { lakeCarp: 1000 });
    assert.deepEqual(tally(env(Biome.Lake, "night", "clear", false, "望月台")), { lakeCarp: 1000 });
    // 湖鲤、银鱼不出别的地貌
    for (const b of [Biome.Plain, Biome.Maple]) for (const phase of ["day", "dawn"]) {
        const t = tally(env(b, phase));
        assert.equal(t.lakeCarp, undefined, `${b} ${phase}`);
        assert.equal(t.silverfish, undefined, `${b} ${phase}`);
    }
    assert.ok(MATERIALS.lakeCarp && MATERIALS.silverfish, "湖鲤、银鱼在素材表");
});

test("迷雾林、栖霞谷、苍龙岭（5.18 并入盲鱼、霞鳟、冰鱼，设计 10 §3.4）：盲鱼只在古木林、不分时段天气；霞鳟只在晴天；冰鱼只在雪松坳、雪天；条件不满足时钓不到", () => {
    const blind = fishDef("blindFish")!, trout = fishDef("glowTrout")!, ice = fishDef("iceFish")!;
    assert.deepEqual([blind.name, blind.biomes[Biome.Forest], blind.place, blind.phases, blind.weathers, blind.enabled], ["盲鱼", 100, "古木林", undefined, undefined, true]);
    assert.deepEqual([trout.name, trout.biomes[Biome.Valley], trout.place, trout.phases, trout.weathers, trout.enabled], ["霞鳟", 40, undefined, undefined, ["clear"], true]);
    assert.deepEqual([ice.name, ice.biomes[Biome.Peak], ice.place, ice.phases, ice.weathers, ice.enabled], ["冰鱼", 40, "雪松坳", undefined, ["snow"], true]);
    assert.equal(FISH_BIOME.Forest, Biome.Forest);
    assert.equal(FISH_BIOME.Valley, Biome.Valley);
    assert.equal(FISH_BIOME.Peak, Biome.Peak);
    for (const phase of ["dawn", "day", "dusk", "night"]) for (const w of ["clear", "cloudy", "rain", "storm", "snow"]) {
        assert.deepEqual(tally(env(Biome.Forest, phase, w, false, "古木林")), { blindFish: 1000 }, `古木林 ${phase} ${w}`);
        assert.deepEqual(tally(env(Biome.Valley, phase, w)), w === "clear" ? { glowTrout: 1000 } : { null: 1000 }, `栖霞谷 ${phase} ${w}`);
        assert.deepEqual(tally(env(Biome.Peak, phase, w, false, "雪松坳")), w === "snow" ? { iceFish: 1000 } : { null: 1000 }, `雪松坳 ${phase} ${w}`);
    }
    assert.equal(fishAvailable(env(Biome.Forest, "day", "clear", false, "雾隐村")), false, "迷雾林别处没有鱼");
    assert.equal(fishAvailable(env(Biome.Peak, "day", "snow", false, "龙脊驿")), false, "苍龙岭雪松坳以外没有鱼");
    for (const id of ["blindFish", "glowTrout", "iceFish"]) assert.ok(MATERIALS[id], `${id} 在素材表`);
});

test("抽鱼按时段、天气：秋丘清晨溪鱼、鲫鱼都 ×1.5；雨天鲫鱼 ×1.5、溪鱼 ×1.3；黄昏只有鲫鱼 ×1.5", () => {
    const cr = fishDef("crucian")!, ck = fishDef("creekFish")!;
    assert.equal(fishWeight(ck, env(Biome.Maple, "dawn")), 150);
    assert.equal(fishWeight(cr, env(Biome.Maple, "dawn")), 30);
    assert.equal(fishWeight(cr, env(Biome.Maple, "day", "rain")), 30);
    near(fishWeight(ck, env(Biome.Maple, "day", "rain")), 130, 1e-9);
    assert.equal(fishWeight(ck, env(Biome.Maple, "dusk")), 100);
    assert.equal(fishWeight(cr, env(Biome.Maple, "dusk")), 30);
    const dusk = tally(env(Biome.Maple, "dusk")), day = tally(env(Biome.Maple, "day"));
    assert.ok(dusk.crucian > day.crucian, "黄昏鲫鱼比白天多");
    const rain = tally(env(Biome.Maple, "day", "rain"));
    near(rain.crucian / 1000, 30 / 160, 0.01);
});

test("月华鳞：DEBUG 全部鱼可钓时，明月湖望月台、夜晚、满月 10%；缺一个条件就不出", () => {
    const ok = env(Biome.Lake, "night", "clear", true, "望月台");
    const t = tally(ok, true);
    near((t.moonScale || 0) / 1000, 0.1, 0.002, "10%");
    assert.equal(t.null, undefined, "没有空竿");
    near((t.lakeCarp || 0) / 1000, 0.9, 0.002, "其余 90% 是湖鲤（夜晚没有银鱼）");
    for (const bad of [env(Biome.Lake, "dusk", "clear", true, "望月台"), env(Biome.Lake, "night", "clear", false, "望月台"),
        env(Biome.Lake, "night", "clear", true, "芦花滩"), env(Biome.Plain, "night", "clear", true, "望月台")]) {
        assert.equal(tally(bad, true).moonScale, undefined, JSON.stringify(bad));
    }
    assert.equal(fishWeight(fishDef("moonScale")!, ok, true), 0, "稀有鱼不参加普通权重");
});

// ───────── 状态机 ─────────

test("只能在水边开始：2 米内有水格、站在可走格上、这里有鱼；不在战斗中、面板没开", () => {
    const r = rig();
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), true, "离水 1 米");
    assert.equal(r.f.canStart(1.5 * CELL, SHORE.z), false, "离水 3 米");
    assert.equal(r.f.canStart(INLAND.x, INLAND.z), false, "离水 5 米");
    assert.equal(r.f.press(INLAND.x, INLAND.z), false, "不在水边按交互键：不给钓鱼用（照常砍树）");
    assert.equal(r.f.state, "idle");
    // 站在不可走格上（岸边是岩石）
    const rock = rig(7, { kindAt: (gx, gz) => gx < 0 ? Cell.Water : gx === 0 ? Cell.Rock : Cell.Grass });
    assert.equal(rock.f.canStart(SHORE.x, SHORE.z), false, "脚下是岩石");
    // 没有鱼的地貌
    r.place.biome = Biome.Forest; r.f.invalidate();
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), false, "迷雾林阶段 4 没有鱼");
    r.place.biome = Biome.Plain; r.f.invalidate();
    r.flags.combat = true;
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), false, "战斗中");
    r.flags.combat = false; r.flags.blocked = true;
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), false, "面板开着");
    r.flags.blocked = false;
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), true);
    r.f.press(SHORE.x, SHORE.z);
    assert.deepEqual([r.f.bobber.x, r.f.bobber.z], [-0.5 * CELL, 0.5 * CELL], "浮漂在最近的水格中心");
});

test("等待时间在 2~8 秒，同一个种子相同，不同种子不同", () => {
    const waits: number[] = [];
    const r = rig(123);
    for (let i = 0; i < 200; i++) {
        r.f.interrupt("moved");
        r.f.press(SHORE.x, SHORE.z);
        waits.push(r.f.waitSeconds);
    }
    assert.ok(waits.every(w => w >= 2 && w < 8), "2~8 秒");
    assert.ok(Math.min(...waits) < 2.5 && Math.max(...waits) > 7.5, "覆盖整个范围");
    const a = rig(5), b = rig(5), c = rig(6);
    a.f.press(SHORE.x, SHORE.z); b.f.press(SHORE.x, SHORE.z); c.f.press(SHORE.x, SHORE.z);
    assert.equal(a.f.waitSeconds, b.f.waitSeconds);
    assert.notEqual(a.f.waitSeconds, c.f.waitSeconds);
    // 实际上钩时刻 = 抛竿 + 等待
    const d = rig(9);
    d.f.press(SHORE.x, SHORE.z);
    const w = d.f.waitSeconds;
    let t = 0;
    while (d.f.state !== "bite" && t < 20) { d.f.update(F, false); t += F; }
    near(t, 0.6 + w, 2 * F, "抛竿 0.6 秒 + 等待");
});

test("上钩窗口内按下进入拉线；窗口外（0.5 秒后）鱼跑了", () => {
    const r = rig();
    toBite(r);
    assert.deepEqual(r.bites, ["crucian"]);
    step(r, 0.45);
    assert.equal(r.f.state, "bite", "0.45 秒还在窗口里");
    r.f.press(SHORE.x, SHORE.z);
    assert.equal(r.f.state, "reel");
    assert.equal(r.f.fishName, "鲫鱼");
    const s = rig();
    toBite(s);
    step(s, 0.52);
    assert.equal(s.f.state, "escaped");
    assert.deepEqual(s.ends, ["late"]);
    assert.equal(s.f.press(SHORE.x, SHORE.z), true, "结果显示时再按：重新抛竿");
    assert.equal(s.f.state, "cast");
});

test("没上钩就收线：鱼吓跑（early）；抛竿动作中按不算", () => {
    const r = rig();
    r.f.press(SHORE.x, SHORE.z);
    assert.equal(r.f.state, "cast");
    r.f.press(SHORE.x, SHORE.z);
    assert.equal(r.f.state, "cast", "抛竿中按不算");
    step(r, 0.7);
    assert.equal(r.f.state, "wait");
    r.f.press(SHORE.x, SHORE.z);
    assert.equal(r.f.state, "escaped");
    assert.deepEqual(r.ends, ["early"]);
    step(r, 1.3);
    assert.equal(r.f.state, "idle", "结果停留 1.2 秒后回空闲");
});

test("拉力条：指针保持在绿区 3 秒钓到，鱼进背包，回调一次", () => {
    const r = rig();
    toBite(r);
    r.f.press(SHORE.x, SHORE.z);
    let t = 0;
    while (r.f.state === "reel" && t < 10) {
        const mid = (r.f.zoneLo + r.f.zoneHi) / 2;
        r.f.update(F, r.f.pointer < mid);
        if (r.f.state === "reel") assert.ok(r.f.pointer >= r.f.zoneLo && r.f.pointer <= r.f.zoneHi, "好好按时一直在绿区");
        t += F;
    }
    assert.equal(r.f.state, "caught");
    near(t, 3, 2 * F, "3 秒");
    assert.deepEqual(r.bag.mats, { crucian: 1 });
    assert.deepEqual(r.caught, ["crucian"]);
    assert.deepEqual(r.ends, ["caught"]);
    assert.equal(r.f.progress, 1);
    near(r.f.zoneHi - r.f.zoneLo, 0.3, 1e-9, "鲫鱼绿区 0.3");
});

test("拉力条：出绿区不清零（进度倒退），连续出界 2 秒断线", () => {
    const r = rig();
    toBite(r);
    r.f.press(SHORE.x, SHORE.z);
    playWell(r, 1);
    near(r.f.progress, 1 / 3, 0.02, "拉好 1 秒");
    // 一直按住：指针冲到顶，出绿区
    let out = 0;
    while (r.f.state === "reel" && out < 5) { r.f.update(F, true); if (r.f.pointer > r.f.zoneHi) out += F; }
    assert.equal(r.f.state, "escaped");
    assert.deepEqual(r.ends, ["snap"]);
    near(out, FISH_ESCAPE_SECONDS, 2 * F, "连续出界 2 秒");
    // 短暂出界再回来：不断线、进度只倒退
    const s = rig();
    toBite(s);
    s.f.press(SHORE.x, SHORE.z);
    playWell(s, 1.5);
    const before = s.f.progress;
    let o = 0;
    while (o < 0.8) { s.f.update(F, false); if (s.f.pointer < s.f.zoneLo) o += F; }
    assert.equal(s.f.state, "reel", "出界 0.8 秒不断线");
    assert.ok(s.f.progress < before && s.f.progress > 0, "进度倒退但不清零");
    playWell(s, 10);
    assert.equal(s.f.state, "caught", "回到绿区接着拉能钓到");
});

test("断线看'连续'出界：出界 1.5 秒、回绿区一下、再出界 1.5 秒不断线", () => {
    const r = rig();
    toBite(r);
    r.f.press(SHORE.x, SHORE.z);
    playWell(r, 0.5);
    for (let k = 0; k < 2; k++) {
        let o = 0;
        while (o < 1.5) { r.f.update(F, false); if (r.f.pointer < r.f.zoneLo) o += F; }
        assert.equal(r.f.state, "reel", `第 ${k + 1} 次出界 1.5 秒`);
        // 按住回到绿区，再待 0.2 秒
        while (r.f.pointer < r.f.zoneLo) r.f.update(F, true);
        playWell(r, 0.2);
    }
    assert.equal(r.f.state, "reel", "累计出界 3 秒，但没有连续 2 秒");
});

test("什么都不按：指针掉出绿区，鱼跑了（单键松开 = 放线）", () => {
    const r = rig();
    toBite(r);
    r.f.press(SHORE.x, SHORE.z);
    let t = 0;
    while (r.f.state === "reel" && t < 5) { r.f.update(F, false); t += F; }
    assert.equal(r.f.state, "escaped");
    assert.deepEqual(r.ends, ["snap"]);
    assert.ok(t < 3, `松开放线，指针 ${t.toFixed(2)} 秒内掉出去 2 秒`);
    assert.deepEqual(r.bag.mats, {});
});

test("中断：移动、受伤（playerHurt）、进入战斗、打开面板；没在钓鱼时 interrupt 什么都不做", () => {
    const cases: [string, (r: Rig) => void, string][] = [
        ["移动", r => { r.pos.x += 0.5; }, "moved"],
        ["战斗", r => { r.flags.combat = true; }, "combat"],
        ["面板", r => { r.flags.blocked = true; }, "blocked"],
        ["受伤", r => { r.f.interrupt("hurt"); }, "hurt"],
    ];
    for (const [name, act, why] of cases) for (const phase of ["wait", "reel"]) {
        const r = rig();
        if (phase === "wait") { r.f.press(SHORE.x, SHORE.z); step(r, 1); }
        else { toBite(r); r.f.press(SHORE.x, SHORE.z); step(r, 0.3, true); }
        assert.equal(r.f.active, true, `${name}（${phase}）开始时在钓`);
        act(r);
        r.f.update(F, false);
        assert.equal(r.f.state, "idle", `${name}（${phase}）`);
        assert.deepEqual(r.ends, [why], `${name}（${phase}）`);
    }
    const r = rig();
    r.f.interrupt("hurt");
    assert.deepEqual(r.ends, []);
    // 站着不动的小抖动（< 0.3 米）不算移动
    const s = rig();
    s.f.press(SHORE.x, SHORE.z);
    s.pos.x += 0.2;
    step(s, 1);
    assert.equal(s.f.active, true);
    // 受伤事件：不传 noEvents 时听 playerHurt
    const e = rig(7, { noEvents: false });
    e.f.press(SHORE.x, SHORE.z);
    events.emit("playerHurt", { dmg: 3, hpAfter: 90 });
    assert.equal(e.f.state, "idle");
    assert.deepEqual(e.ends, ["hurt"]);
    e.f.destroy();
    e.f.press(SHORE.x, SHORE.z);
    events.emit("playerHurt", { dmg: 3, hpAfter: 90 });
    assert.equal(e.f.state, "cast", "destroy 后不再听事件");
});

test("单键可完成（设计 10 §8）：只用一个键的按下 / 按住 / 松开，长风原、赤枫丘各钓 20 次都钓得到", () => {
    for (const biome of [Biome.Plain, Biome.Maple]) {
        const r = rig(biome * 100 + 1);
        r.place.biome = biome; r.f.invalidate();
        for (let n = 0; n < 20; n++) {
            toBite(r);
            r.f.press(SHORE.x, SHORE.z);
            playWell(r, 30);
            assert.equal(r.f.state, "caught", `第 ${n + 1} 次`);
            step(r, 1.3);
        }
        const total = Object.values(r.bag.mats).reduce((a, b) => a + b, 0);
        assert.equal(total, 20);
        if (biome === Biome.Maple) assert.ok(r.bag.mats.creekFish > 10, "赤枫丘主要是溪鱼");
        else assert.deepEqual(Object.keys(r.bag.mats), ["crucian"]);
    }
});

test("钓到时背包满：丢弃数回调给组装根", () => {
    const r = rig();
    r.bag.cap = 0;
    let got = -1, lost = -1;
    r.f.onCaught = (_id, g, l) => { got = g; lost = l; };
    toBite(r);
    r.f.press(SHORE.x, SHORE.z);
    playWell(r);
    assert.deepEqual([got, lost], [0, 1]);
});

test("阶段 5 不开 DEBUG 也能钓月华鳞（明月湖望月台、夜晚、满月，约 10%，其余湖鲤）；明月湖平时也能钓；DEBUG 开关'钓鱼：全部鱼可钓'照常注册", () => {
    clearDebug();
    const r = rig(11, { debug: true });
    const tg = () => toggles().find(t => t.name === "钓鱼：全部鱼可钓");
    assert.ok(tg());
    r.place.biome = Biome.Lake; r.place.place = "望月台"; r.f.invalidate();
    r.clock.phase = "night"; r.clock.fullMoon = false;
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), true, "不是满月：明月湖平时也能钓（湖鲤）");
    r.clock.fullMoon = true; r.f.invalidate();
    assert.equal(r.f.canStart(SHORE.x, SHORE.z), true, "满月夜望月台，不开 DEBUG 也能钓");
    let moon = 0;
    for (let i = 0; i < 200; i++) {
        r.f.interrupt("moved");
        r.f.press(SHORE.x, SHORE.z);
        for (let k = 0; k < 600 && r.f.active && r.f.state !== "bite"; k++) r.f.update(F, false);
        assert.equal(r.f.state, "bite", "每次都有鱼上钩，没有空竿");
        if (r.bites.at(-1) === "moonScale") moon++; else assert.equal(r.bites.at(-1), "lakeCarp", "没抽中月华鳞的是湖鲤");
    }
    assert.ok(moon >= 8 && moon <= 35, `约 10%：${moon}/200`);
    r.f.destroy();
    assert.equal(tg(), undefined, "destroy 后注销");
});

test("三区的水边（5.18 并入）：古木林能钓盲鱼；栖霞谷晴天能钓霞鳟、雨天不能；雪松坳雪天能钓冰鱼、晴天不能", () => {
    const cases: Array<[number, string, string, string | null]> = [
        [Biome.Forest, "古木林", "clear", "blindFish"],
        [Biome.Forest, "古木林", "rain", "blindFish"],
        [Biome.Valley, "枫林渡", "clear", "glowTrout"],
        [Biome.Valley, "枫林渡", "rain", null],
        [Biome.Peak, "雪松坳", "snow", "iceFish"],
        [Biome.Peak, "雪松坳", "clear", null],
    ];
    for (const [biome, place, w, want] of cases) {
        const r = rig(biome * 10 + 3);
        r.place.biome = biome; r.place.place = place; r.weather.id = w; r.f.invalidate();
        assert.equal(r.f.canStart(SHORE.x, SHORE.z), want !== null, `${place} ${w}`);
        if (!want) continue;
        toBite(r);
        assert.equal(r.bites.at(-1), want, `${place} ${w}`);
        r.f.press(SHORE.x, SHORE.z);
        playWell(r, 30);
        assert.equal(r.f.state, "caught", `${place} ${w}`);
        assert.equal(r.bag.mats[want], 1, `${place} ${w} 进背包`);
    }
});

test("第一次走到能钓的水边：onNearWater 在'不能钓 → 能钓'时报（引导只出一次由 TutorialManager 保证）", () => {
    const r = rig();
    let n = 0;
    r.f.onNearWater = () => n++;
    r.pos.x = INLAND.x;
    step(r, 0.1);
    assert.equal(n, 0);
    r.pos.x = SHORE.x;
    step(r, 0.5);
    assert.equal(n, 1);
    r.pos.x = INLAND.x; step(r, 0.1);
    r.pos.x = SHORE.x; step(r, 0.1);
    assert.equal(n, 2);
});

// ───────── 交互优先级 ─────────

test("交互优先级：资源点 > 钓鱼 > 砍树；钓鱼进行中交互键只给钓鱼；不传新字段时和 4.3 一样", () => {
    const none = { dialogOpen: false, nearNpc: false, nearWaystone: false, nearWeatherStone: false, nearResource: false };
    assert.equal(interactPriority(none), "chop", "4.3 的输入不变");
    assert.equal(interactPriority({ ...none, nearWater: true }), "fish");
    assert.equal(interactPriority({ ...none, nearWater: true, nearResource: true }), "resource", "资源点在钓鱼前面");
    assert.equal(interactPriority({ ...none, nearWater: true, nearWeatherStone: true }), "weatherStone");
    assert.equal(interactPriority({ ...none, nearWater: true, nearNpc: true }), "talk");
    assert.equal(interactPriority({ ...none, fishing: true, nearNpc: true, nearResource: true }), "fish", "钓鱼中不被 NPC、草药抢");
    assert.equal(interactPriority({ ...none, fishing: true, dialogOpen: true }), "none");
});

// ───────── 界面 ─────────

const SCREENS: [string, number, number][] = [
    ["375×667（fixedheight 421.7×750）", 750 * 375 / 667, 750],
    ["1080×2340（fixedheight 346.2×750）", 750 * 1080 / 2340, 750],
    ["1334×750", 1334, 750],
];

test("布局：3 种屏幕 × 电脑/手机 × DEBUG 底部 0/54：在屏幕内，不压按钮、摇杆区、技能栏、小地图、任务栏（占操作提示的位置）", () => {
    for (const [name, W, H] of SCREENS) for (const touch of [false, true]) for (const inset of [0, 54]) {
        const tag = `${name} ${touch ? "手机" : "电脑"} inset=${inset}`;
        const r = fishingLayout(W, H, touch, inset), h = hintLayout(W, H, touch, inset);
        assert.ok(rectClear(r, W, H, touch, inset), `${tag}：${JSON.stringify(r)}`);
        assert.ok(r.x >= h.x && r.x + r.w <= h.x + h.w && r.y >= h.y && r.y + r.h <= h.y + h.h, `${tag}：在操作提示的位置里（显示时操作提示让开）`);
        assert.equal(r.h, FISH_HUD_H);
        assert.ok(r.w >= 200, `${tag}：够宽`);
        near(r.x + r.w / 2, W / 2, 1, `${tag}：水平居中`);
        assert.ok(r.y > H * 0.3, `${tag}：在屏幕中下部`);
    }
});

test("文字：上钩了！；电脑说 E、手机说交互键；结果按原因", () => {
    const v = { state: "bite", pointer: 0.5, zoneLo: 0.35, zoneHi: 0.65, progress: 0, fishName: "鲫鱼", endReason: null as string | null };
    assert.ok(fishHudText(v, false).startsWith("上钩了！"));
    assert.ok(fishHudText(v, false).includes("E"));
    assert.ok(fishHudText(v, true).includes("交互键"));
    assert.ok(fishHudText({ ...v, state: "reel" }, true).includes("按住 交互键 收线"));
    assert.equal(fishHudText({ ...v, state: "caught" }, false), "钓到了鲫鱼！");
    assert.ok(fishHudText({ ...v, state: "escaped", endReason: "snap" }, false).includes("线断了"));
    assert.ok(fishHudText({ ...v, state: "escaped", endReason: "early" }, false).includes("吓跑"));
    assert.equal(fishHudText({ ...v, state: "idle" }, false), "");
});

test("皮肤：拉力条复用 S2 的 bar_bg、bar_fill_*（不新增皮肤）", () => {
    assert.equal(FISH_BAR_SKINS.bg, "bar_bg");
    assert.ok(FISH_BAR_SKINS.progress.startsWith("bar_fill_"));
    assert.ok(SKINS[FISH_BAR_SKINS.bg] && SKINS[FISH_BAR_SKINS.progress]);
    assert.equal(Object.keys(SKINS).length, 19);
});

// 假的 Laya（同 hint.test.ts 的写法）
let created = 0;
class FakeGraphics {
    rects: any[][] = []; nine: any[][] = [];
    clear() { this.rects.length = 0; this.nine.length = 0; }
    drawRect(...a: any[]) { this.rects.push(a); }
    draw9Grid(...a: any[]) { this.nine.push(a); }
    drawTexture() { }
}
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; visible = true; x = 0; y = 0; width = 0;
    mouseEnabled = false; zOrder = 0; destroyed = false; name = "";
    private h = new Map<string, { caller: unknown; fn: () => void }[]>();
    constructor() { created++; }
    addChild(c: FakeSprite) { this.children.push(c); return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    on(t: string, caller: unknown, fn: () => void) { (this.h.get(t) || this.h.set(t, []).get(t)!).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string) { for (const x of (this.h.get(t) || []).slice()) x.fn(); }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite {
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; align = "";
}
function withLaya<T>(fn: (stage: FakeSprite & { width: number; height: number }) => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750 });
    g.Laya = { Sprite: FakeSprite, Text: FakeText, stage, Event: { RESIZE: "resize" } };
    try { return fn(stage); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("FishingHud：zOrder fishing；上钩时'上钩了！'并震动一次；拉线时画绿区和指针；没图片画纯色块；帧循环里不建节点", () => {
    withLaya(stage => {
        const r = rig();
        let buzz = 0;
        const hud = new FishingHud({ view: r.f, layout: () => fishingLayout(stage.width, stage.height, true, 0), touch: true, vibrate: ms => { buzz += ms; } });
        const root = stage.children[0];
        assert.equal(root.zOrder, UI_Z.fishing);
        assert.ok(UI_Z.fishing < UI_Z.toast && UI_Z.fishing < UI_Z.touch && UI_Z.fishing < UI_Z.panel, "不盖触屏按钮和面板");
        hud.update();
        assert.equal(hud.showing, false, "空闲时不显示");
        const base = created;
        r.f.press(SHORE.x, SHORE.z);
        for (let i = 0; i < 600 && r.f.state !== "bite"; i++) { r.f.update(F, false); hud.update(); }
        hud.update(); hud.update();
        assert.equal(hud.showing, true);
        assert.ok(hud.label.startsWith("上钩了！"));
        assert.equal(hud.vibrations, 1, "上钩震动一次");
        assert.equal(buzz, 200);
        r.f.press(SHORE.x, SHORE.z);
        for (let i = 0; i < 90; i++) { const mid = (r.f.zoneLo + r.f.zoneHi) / 2; r.f.update(F, r.f.pointer < mid); hud.update(); }
        const bar = root.children[1];
        assert.equal(bar.visible, true);
        assert.equal(bar.graphics.rects.length, 2, "底条（纯色块）+ 绿区");
        const zone = bar.graphics.rects[1];
        near(zone[2], Math.round(hud.place.w * 0.65) - Math.round(hud.place.w * 0.35), 1, "绿区宽度 = 0.3 条长");
        const ptr = root.children[2];
        near(ptr.x, hud.place.w * r.f.pointer, hud.place.w / 100 + 1, "指针位置");
        assert.ok(hud.step > 40 && hud.step < 60, `进度约一半：${hud.step}`);
        playWell(r);
        hud.update();
        assert.equal(hud.label, "钓到了鲫鱼！");
        assert.equal(created, base, "帧循环里不建节点");
        stage.width = 375; stage.height = 667; stage.event("resize");
        assert.deepEqual(hud.place, fishingLayout(375, 667, true, 0), "RESIZE 重排");
        hud.destroy();
        assert.equal(root.destroyed, true);
    });
});

test("FishingHud：给了 UiAssets、图片在时按 9 宫格画 bar_bg", async () => {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    withLaya(stage => {
        const tex = {} as any;
        const assets = new UiAssets(urls => Promise.resolve(urls.map(() => tex)));
        (assets as any).tex.set(SKINS.bar_bg.url, tex);
        const view = { state: "reel", pointer: 0.5, zoneLo: 0.4, zoneHi: 0.6, progress: 0.2, fishName: "溪鱼", endReason: null };
        const hud = new FishingHud({ view, layout: () => fishingLayout(stage.width, stage.height, false, 0), touch: false, assets, vibrate: () => { } });
        hud.update();
        const bar = stage.children[0].children[1];
        assert.equal(bar.graphics.nine.length, 1, "bar_bg 按 9 宫格");
        assert.equal(bar.graphics.rects.length, 1, "只剩绿区是代码画的");
        hud.destroy();
    });
});

// ───────── 引导 ─────────

test("引导'fish'：第一次站在能钓的水边（notify nearWater）出操作提示，电脑'按 E'，手机高亮交互按钮；只出一次", () => {
    const d = tutorialDef("fish")!;
    assert.equal(d.trigger, "nearWater");
    assert.equal(d.level, "op");
    assert.ok(d.pc.includes("按 E"), d.pc);
    assert.equal(d.button, "chop", "交互按钮（触屏 interact 键的 id 是 chop）");
    assert.equal(d.action, "interact");
    assert.equal(TUTORIALS[TUTORIALS.length - 1].id, "weather", "weather 仍在最后");
    for (const touch of [false, true]) {
        const shown: { id: string; text: string; button: string | null }[] = [];
        const t = new TutorialManager({ pos: { x: 35, z: 53 }, touch, level: () => 1, noEvents: true, noDebug: true });
        t.onShow = s => shown.push({ id: s.id, text: s.text, button: s.button });
        t.deserialize({ v: 1, done: ["intro", "move"] } as any);
        t.update(0.3);
        t.notify("nearWater");
        t.update(0.3);
        t.notify("nearWater");
        t.update(0.3);
        const f = shown.filter(x => x.id === "fish");
        assert.equal(f.length, 1, "只出一次");
        assert.equal(f[0].button, touch ? "chop" : null);
        assert.ok(touch ? f[0].text.includes("交互键") : f[0].text.includes("按 E"));
        t.destroy();
    }
});


test("拉线 30 秒还没钓到就结束（timeout，规划者补，4.4 复核必须修改）：进度快满时故意出界，但出界不超过 1.8 秒，不断线", () => {
    const r = rig();
    toBite(r);
    r.f.press(r.pos.x, r.pos.z);
    assert.equal(r.f.state, "reel");
    let out = 0, t = 0;
    for (; t < 40 && r.f.state === "reel"; t += F) {
        const mid = (r.f.zoneLo + r.f.zoneHi) / 2;
        const inZone = r.f.pointer >= r.f.zoneLo && r.f.pointer <= r.f.zoneHi;
        out = inZone ? 0 : out + F;
        // 进度过 75% 时往外拉（指针偏离绿区），出界 1.5 秒就拉回来：进度一直到不了 3 秒，也不会连续出界 2 秒
        const wantOut = r.f.progress > 0.75 && out < 1.5;
        r.f.update(F, wantOut ? r.f.pointer >= mid : r.f.pointer < mid);
    }
    assert.equal(r.f.endReason, "timeout", `应该超时结束，实际 ${r.f.endReason}（${t.toFixed(1)} 秒）`);
    assert.ok(t >= 30 - 0.1 && t <= 30 + 0.1, `30 秒时结束，实际 ${t.toFixed(2)} 秒`);
    assert.deepEqual(r.caught, []);
});
