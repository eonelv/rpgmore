/**
 * 任务 3.9a 的探索测试：game/explore/Discovery（小地名点亮、经验、存档）、game/explore/SpotSight（锁点"看见"、地形射线、
 * 可见距离、问号三种状态、能力解锁提示、首次到达锁点经验）、ui/Minimap 的迷雾和问号纯函数。
 * 设计数值用字面量（计划修订 #51）：经验 = 升级所需 × 0.5 / × 0.3（升级所需(1) = 100，升级所需(3) = 118.81），
 * 0.5 秒检查一次，射线每 4 米，可见距离 = 雾全白距离 × 0.9，读不到雾时 145 米，提示闪烁 3 个 10 秒。
 */
import { test, assert, near } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { PlaceDiscovery } from "../../src/game/explore/Discovery.ts";
import { SpotSight, fogWhiteAt, lineOfSight, sightRange, spotMarkState, unlockHintText } from "../../src/game/explore/SpotSight.ts";
import { LockSpots, LockSpotRef } from "../../src/game/world/LockSpots.ts";
import { newPlaceInfo, placeAt } from "../../src/world/Areas.ts";
import { spawnWorldPoint } from "../../src/world/WorldGen.ts";
import { MapSpotMarker, fogged, spotGlyph } from "../../src/ui/Minimap.ts";

const HOME = spawnWorldPoint();   // (35, 53)，长风原 · 牧歌坪

/** 从 (x0, z) 往 +x 走，找到第一个和出生点不同的小地名（往里再走 50 米） */
function otherPlace(): { x: number; z: number; key: number; name: string } {
    const home = placeAt(HOME.x, HOME.z, newPlaceInfo()).placeKey;
    for (let d = 20; d < 3000; d += 20) {
        const p = placeAt(HOME.x + d, HOME.z, newPlaceInfo());
        if (p.placeKey !== home) return { x: HOME.x + d + 50, z: HOME.z, key: placeAt(HOME.x + d + 50, HOME.z, newPlaceInfo()).placeKey, name: p.placeName };
    }
    throw new Error("找不到另一个小地名");
}

// ───────────────────────── 小地名点亮 ─────────────────────────

test("点亮：出生点的小地名开局点亮、不给经验；第一次进别的小地名点亮一次，经验 = 升级所需(1) × 0.5 = 50", () => {
    const gained: number[] = [], lit: string[] = [];
    const d = new PlaceDiscovery({ home: HOME, areaLevel: () => 1, gainXp: n => gained.push(n) });
    d.onLit = i => lit.push(`${i.areaName}·${i.placeName}:${i.xp}`);
    d.deserialize(undefined);                       // 新存档
    const homeKey = placeAt(HOME.x, HOME.z, newPlaceInfo()).placeKey;
    assert.equal(d.isLit(homeKey), true);
    d.update(HOME.x, HOME.z);
    assert.deepEqual(gained, []);
    assert.deepEqual(lit, []);
    const o = otherPlace();
    assert.equal(d.isLit(o.key), false);
    const v0 = d.version;
    d.update(o.x, o.z);
    assert.deepEqual(gained, [50]);
    assert.equal(lit.length, 1);
    assert.ok(lit[0].endsWith(":50"), lit[0]);
    assert.equal(d.isLit(o.key), true);
    assert.equal(d.version, v0 + 1);
    // 来回走不再点亮
    d.update(HOME.x, HOME.z);
    d.update(o.x, o.z);
    d.update(o.x + 3, o.z);
    assert.deepEqual(gained, [50]);
    assert.equal(d.litCount, 2);
});

test("点亮经验按区域等级：等级 3 时 = 119 × 0.5 = 59.5 → 60", () => {
    const gained: number[] = [];
    const d = new PlaceDiscovery({ home: HOME, areaLevel: () => 3, gainXp: n => gained.push(n) });
    const o = otherPlace();
    d.update(o.x, o.z);
    assert.equal(gained.length, 1);
    assert.equal(gained[0], 60);
});

test("读档：已点亮列表恢复，不调 onLit、不给经验；再进去也不重复给；坏数据跳过", () => {
    const o = otherPlace();
    const a = new PlaceDiscovery({ home: HOME, areaLevel: () => 1 });
    a.update(o.x, o.z);
    const save = JSON.parse(JSON.stringify(a.serialize()));
    assert.equal(save.v, 1);
    assert.equal(save.lit.length, 2);
    const gained: number[] = [];
    let lits = 0;
    const b = new PlaceDiscovery({ home: HOME, areaLevel: () => 1, gainXp: n => gained.push(n) });
    b.onLit = () => lits++;
    b.deserialize(save);
    assert.equal(b.isLit(o.key), true);
    b.update(o.x, o.z);
    assert.deepEqual(gained, []);
    assert.equal(lits, 0);
    // 坏数据：版本不对 → 只剩出生点；非整数项跳过
    b.deserialize({ v: 9, lit: [o.key] });
    assert.equal(b.isLit(o.key), false);
    assert.equal(b.litCount, 1);
    b.deserialize({ v: 1, lit: [o.key, "x" as any, -1, 1.5] });
    assert.equal(b.litCount, 2);
});

test("迷雾纯函数：没有迷雾来源时都不盖；有来源时只盖没点亮的", () => {
    const d = new PlaceDiscovery({ home: HOME, areaLevel: () => 1 });
    const homeKey = placeAt(HOME.x, HOME.z, newPlaceInfo()).placeKey, o = otherPlace();
    assert.equal(fogged(null, o.key), false);
    assert.equal(fogged(d, homeKey), false);
    assert.equal(fogged(d, o.key), true);
    d.update(o.x, o.z);
    assert.equal(fogged(d, o.key), false);
});

// ───────────────────────── 可见距离、射线 ─────────────────────────

test("可见距离 = 雾全白距离 × 0.9；读不到雾（0、NaN）时按 145 米 → 130.5；平原的雾全白 145 米", () => {
    near(sightRange(145), 130.5, 1e-9);
    near(sightRange(50), 45, 1e-9);
    near(sightRange(0), 130.5, 1e-9);
    near(sightRange(NaN), 130.5, 1e-9);
    // 出生点在长风原（平原：起雾 70 + 过渡 75）
    near(fogWhiteAt(HOME.x, HOME.z), 145, 1e-6);
});

test("地形射线：平地看得见；中间一座 10 米高的山挡住看不见；山比视线低（1 米）看得见；山只在 4 米采样点之间时漏掉", () => {
    const flat = () => 0;
    assert.equal(lineOfSight(0, 0, 100, 0, flat), true);
    const hill = (h: number, x0: number, x1: number) => (x: number) => (x >= x0 && x <= x1 ? h : 0);
    assert.equal(lineOfSight(0, 0, 100, 0, x => hill(10, 48, 52)(x)), false);
    assert.equal(lineOfSight(0, 0, 100, 0, x => hill(1, 48, 52)(x)), true);
    // 每 4 米采样：只占 (49, 51) 的窄墙落在 48 和 52 两个采样点之间，看不到它（按设计的精度）
    assert.equal(lineOfSight(0, 0, 100, 0, x => (x > 49 && x < 51 ? 50 : 0)), true);
    // 站在高处往下看：眼睛 21.6 米、目标 1.5 米；x = 28 处视线 15.97 米，高 15 米的台地（x < 30）挡不住；台地延到 x < 60 就挡住
    assert.equal(lineOfSight(0, 0, 100, 0, x => (x < 5 ? 20 : x < 30 ? 15 : 0)), true);
    assert.equal(lineOfSight(0, 0, 100, 0, x => (x < 5 ? 20 : x < 60 ? 15 : 0)), false);
});

// ───────────────────────── 锁点"看见"和问号 ─────────────────────────

const SWIM = ABILITY_BITS.swim, FIRE = ABILITY_BITS.fire;
function spotsFixture(): LockSpotRef[] {
    return [
        { id: "near_swim", x: 100, z: 0, needsMask: SWIM, stamina: 0 },
        { id: "far_swim", x: 140, z: 0, needsMask: SWIM, stamina: 0 },
        { id: "behind_hill", x: 0, z: 100, needsMask: SWIM, stamina: 0 },
        { id: "near_fire", x: -60, z: 0, needsMask: FIRE, stamina: 80 },
        { id: "free", x: 0, z: -50, needsMask: 0, stamina: 0 },
    ];
}
/** 地面：z 在 45~55 之间有一道 30 米高的山脊（挡住 behind_hill），其余平地 */
const ridge = (_x: number, z: number) => (z > 45 && z < 55 ? 30 : 0);

function makeSight(opts: { mask?: { m: number }; fog?: number; xp?: number[]; noEvents?: boolean } = {}) {
    const locks = new LockSpots(spotsFixture());
    const mask = opts.mask ?? { m: 0 };
    const sight = new SpotSight({
        locks, mask: () => mask.m, fogEnd: () => opts.fog ?? 145, ground: ridge,
        areaLevel: () => 1, gainXp: opts.xp ? (n => opts.xp!.push(n)) : null, noEvents: opts.noEvents ?? true,
    });
    return { locks, sight, mask };
}
const stateOf = (s: SpotSight, id: string) => s.markers.find(m => m.id === id)!.state;

test("LockSpots.markReached：机关完成的锁点算到达（5.C 复核 M2），只记一次，空 id 不记，进存档", () => {
    const locks = new LockSpots(spotsFixture());
    assert.equal(locks.hasReached("far_swim"), false);
    assert.equal(locks.markReached("far_swim"), true);
    assert.equal(locks.hasReached("far_swim"), true);
    assert.equal(locks.markReached("far_swim"), false);           // 已经到过
    assert.equal(locks.markReached(""), false);
    assert.equal(locks.reachedCount, 1);
    locks.update({ x: 140, z: 0 });                                 // 再走到也不重复记
    assert.equal(locks.reachedCount >= 1, true);
    const back = new LockSpots(spotsFixture());
    back.deserialize(locks.serialize());
    assert.equal(back.hasReached("far_swim"), true);
});

test("看见：可见距离 130.5 米内、射线没被挡的才算；山脊后面的看不见；0.5 秒检查一次（帧 dt 累计）", () => {
    const seen: string[] = [];
    const { sight } = makeSight();
    sight.onSeen = id => seen.push(id);
    sight.update(1 / 60, 0, 0);                       // 第一帧就检查一次
    assert.deepEqual(seen.sort(), ["free", "near_fire", "near_swim"]);
    assert.equal(sight.hasSeen("far_swim"), false);   // 140 米 > 130.5 米
    assert.equal(sight.hasSeen("behind_hill"), false);
    // 走近到 far_swim 20 米：0.5 秒内不检查
    for (let i = 0; i < 29; i++) sight.update(1 / 60, 120, 0);
    assert.equal(sight.hasSeen("far_swim"), false);
    for (let i = 0; i < 2; i++) sight.update(1 / 60, 120, 0);
    assert.equal(sight.hasSeen("far_swim"), true);
    assert.equal(seen.length, 4);
});

test("雾天可见距离变近：雾全白 50 米 → 45 米，40 米的看得见、60 米的看不见", () => {
    const { sight } = makeSight({ fog: 50 });
    sight.check(0, 0);
    assert.equal(sight.hasSeen("free"), false);       // 50 米
    sight.check(0, -10);                              // 离 free 40 米
    assert.equal(sight.hasSeen("free"), true);
    assert.equal(sight.hasSeen("near_fire"), false);  // 离 (0,-10) 约 60.8 米
});

test("问号三种状态：没看见不画；看见 + 能力不够 = 灰；能去 = 金；到达过 = ✓（LockSpots.hasReached）", () => {
    assert.equal(spotMarkState(false, false, true), "unknown");
    assert.equal(spotMarkState(true, false, false), "locked");
    assert.equal(spotMarkState(true, false, true), "open");
    assert.equal(spotMarkState(false, true, false), "done");
    const { sight, locks, mask } = makeSight();
    sight.update(1 / 60, 0, 0);
    assert.equal(stateOf(sight, "near_swim"), "locked");
    assert.equal(stateOf(sight, "free"), "open");
    assert.equal(stateOf(sight, "far_swim"), "unknown");
    assert.equal(stateOf(sight, "near_fire"), "locked");
    // 有火：near_fire 灵息门槛 80，阶段 3 没有灵息上限，按无穷大 → 金色
    mask.m = FIRE;
    sight.refresh();
    assert.equal(stateOf(sight, "near_fire"), "open");
    // 走到 free：LockSpots 记到达 → ✓
    events.clear();
    locks.update({ x: 0, z: -50 }, mask.m);
    sight.onReach("free");
    assert.equal(stateOf(sight, "free"), "done");
    // 地图上画什么
    const g = { text: "", color: "", ring: false };
    const m = (state: MapSpotMarker["state"], blink = false): MapSpotMarker => ({ x: 0, z: 0, state, blink, blinkBig: blink });
    assert.equal(spotGlyph(m("unknown"), false, 0, g), null);
    assert.deepEqual({ ...spotGlyph(m("locked"), false, 0, g)! }, { text: "?", color: "#9aa0a8", ring: false });
    assert.deepEqual({ ...spotGlyph(m("open"), false, 0, g)! }, { text: "?", color: "#ffd23a", ring: false });
    assert.deepEqual({ ...spotGlyph(m("open", true), false, 0, g)! }, { text: "?", color: "#ffd23a", ring: true });
    assert.equal(spotGlyph(m("open", true), false, 0.3, g)!.ring, false);   // 每 0.25 秒切换
    assert.deepEqual({ ...spotGlyph(m("done"), false, 0, g)! }, { text: "✓", color: "#7ee08a", ring: false });
});

test("能力解锁提示：数字和 LockSpots.newlyReachable 一致（已发现 N、未发现 M），最近 3 个闪烁 10 秒", () => {
    const hints: string[] = [];
    const spots: LockSpotRef[] = [];
    for (let i = 0; i < 5; i++) spots.push({ id: `s${i}`, x: 10 + i * 10, z: 0, needsMask: SWIM, stamina: 0 });
    spots.push({ id: "u0", x: 0, z: 500, needsMask: SWIM, stamina: 0 }, { id: "u1", x: 0, z: -500, needsMask: SWIM, stamina: 0 });
    spots.push({ id: "fire", x: 5, z: 0, needsMask: FIRE, stamina: 0 }, { id: "combo", x: 6, z: 0, needsMask: SWIM | FIRE, stamina: 0 });
    const locks = new LockSpots(spots);
    const mask = { m: 0 };
    const sight = new SpotSight({ locks, mask: () => mask.m, fogEnd: () => 145, ground: () => 0, areaLevel: () => 1, noEvents: true });
    sight.onUnlockHint = t => hints.push(t);
    sight.update(1 / 60, 0, 0);
    assert.equal(sight.seenCount, 7);                 // s0..s4、fire、combo；u0、u1 太远
    mask.m = SWIM;
    const r = sight.onAbilityGained("swim");
    const newly = locks.newlyReachable(0, SWIM);
    assert.deepEqual(newly, ["s0", "s1", "s2", "s3", "s4", "u0", "u1"]);
    assert.equal(r.seen + r.unseen, newly.length);
    assert.deepEqual(r, { seen: 5, unseen: 2 });
    assert.deepEqual(hints, ["你之前见过的 5 个地方现在可以去了，出生单元里还有 2 处等你发现"]);
    // 小地图闪最近 3 个（s0、s1、s2），大地图闪这次变金色的全部 5 个；combo 还缺火，不闪
    assert.deepEqual(sight.markers.filter(m => m.blink).map(m => m.id), ["s0", "s1", "s2"]);
    assert.deepEqual(sight.markers.filter(m => m.blinkBig).map(m => m.id), ["s0", "s1", "s2", "s3", "s4"]);
    assert.equal(stateOf(sight, "combo"), "locked");
    for (let t = 0; t < 9.9; t += 0.1) sight.update(0.1, 0, 0);
    assert.equal(sight.blinkAll, true);
    for (let t = 0; t < 0.2; t += 0.1) sight.update(0.1, 0, 0);
    assert.equal(sight.blinkAll, false);
    assert.equal(sight.markers.some(m => m.blink || m.blinkBig), false);
    // 再拿火：fire（已发现）、combo（已发现）→ 2 个，未发现 0
    mask.m = SWIM | FIRE;
    assert.deepEqual(sight.onAbilityGained("fire"), { seen: 2, unseen: 0 });
    assert.equal(hints[1], "你之前见过的 2 个地方现在可以去了");
    // 没有新增：不提示
    assert.deepEqual(sight.onAbilityGained("climb"), { seen: 0, unseen: 0 });
    assert.equal(hints.length, 2);
    assert.equal(unlockHintText(0, 3), "出生单元里有 3 处新的地方可以去了，等你发现");
    assert.equal(unlockHintText(0, 0), null);
});

test("首次到达锁点经验 = 升级所需(区域等级) × 0.3：等级 1 → 30；走 reachSpot 事件，读档不重复", () => {
    events.clear();
    const xp: number[] = [];
    const { sight, locks } = makeSight({ xp, noEvents: false });
    try {
        locks.update({ x: 0, z: -50 });           // 进入 free 的 3 米 → reachSpot
        assert.deepEqual(xp, [30]);
        assert.equal(sight.hasSeen("free"), true);
        locks.update({ x: 0, z: -50 });
        assert.deepEqual(xp, [30]);
        // 读档：LockSpots 不发 reachSpot，SpotSight 不给经验
        const ls = locks.serialize(), ss = sight.serialize();
        locks.deserialize(ls);
        sight.deserialize(ss);
        locks.update({ x: 0, z: -50 });
        assert.deepEqual(xp, [30]);
        assert.equal(stateOf(sight, "free"), "done");
    } finally {
        sight.destroy();
        events.clear();
    }
    // 等级 3：119 × 0.3 = 35.7 → 36
    const xp3: number[] = [];
    const s3 = new SpotSight({ locks: new LockSpots(spotsFixture()), mask: () => 0, areaLevel: () => 3, gainXp: n => xp3.push(n), noEvents: true });
    s3.onReach("free");
    assert.equal(xp3[0], 36);
    assert.equal(s3.onReach("nope"), 0);
});

test("看见过的锁点存档：读档恢复，不调 onSeen；坏数据跳过", () => {
    const { sight } = makeSight();
    sight.update(1 / 60, 0, 0);
    const save = JSON.parse(JSON.stringify(sight.serialize()));
    assert.deepEqual(save, { v: 1, seen: ["free", "near_fire", "near_swim"] });
    const b = makeSight().sight;
    let calls = 0;
    b.onSeen = () => calls++;
    b.deserialize(save);
    assert.equal(calls, 0);
    assert.equal(stateOf(b, "near_swim"), "locked");
    b.update(1 / 60, 0, 0);                           // 都看见过了，不再回调
    assert.equal(calls, 0);
    b.deserialize({ v: 2, seen: ["free"] });
    assert.equal(b.seenCount, 0);
    b.deserialize({ v: 1, seen: ["free", 3 as any, ""] });
    assert.equal(b.seenCount, 1);
});
