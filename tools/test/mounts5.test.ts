/**
 * 任务 5.13 坐骑的测试：灵鹿、雪狼、灵鹤的数值和地形系数全表；浅水 / 深水、雪地分类；灵鹿跳跃（1 格灌木、4 米溪沟）；
 * 雪狼暴风雪不减速、嗅迹 100 米；灵鹤掠深水（每秒 10 灵息，耗尽落水）、东域外海吹回岸边、起飞（6 米以上，距离 ≈ 高度 × 14）、
 * 不能越过山体和升高；驯服前置（灵息上限 ≥ 200、马厩容量）；当前坐骑选择和存档（格式 2，兼容格式 1）；寻路掩码和代价；坐骑面板的行数据。
 *
 * 设计数值用字面量（设计 06 §2、§3、§5）：灵鹿 20、雪狼 21、灵鹤 24 米/秒；地形系数照抄表格；马厩 1 级 1 只、2 级 3 只、3 级全部；
 * 灵鹤 200 灵息、深水每秒 10、起飞 6 米、距离 × 14；灵鹿 1 格（2 米）灌木、4 米沟；嗅迹 100 米。
 */
import { test, assert, near } from "./run.ts";
import { Mount, MountOptions, mountAbilityMask } from "../../src/game/actors/Mount.ts";
import { isEastOuterSea } from "../../src/game/actors/MountFlight.ts";
import { Taming, TamingOptions } from "../../src/game/actors/Taming.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";
import {
    CRANE, DEER, HORSE, MOUNTS, MOUNT_TERRAIN_TABLE, WOLF, deerLeapTarget, dismountText, groundCoef, mountGroundOf, mountPathCost,
    mountSpecialText, mountTerrainOf, mountToggleText, stableCapacity, tameStartText,
} from "../../src/data/Mounts.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { mountRows, selectText, stableInfoText } from "../../src/eone/game/module/mount/MountHost.ts";

/** near 的默认误差 1e-6 */
const close = (a: number, e: number, tol = 1e-6, msg?: string) => near(a, e, tol, msg);

// ───────── 装置 ─────────

function grid(def = Cell.Grass) {
    const m = new Map<string, number>();
    return {
        kindAt: (gx: number, gz: number) => m.get(gx + "," + gz) ?? def,
        set(gx: number, gz: number, k: number) { m.set(gx + "," + gz, k); },
        /** gx 在 [a, b] 的整列（gz −20..20）设成 k */
        col(a: number, b: number, k: number) { for (let gx = a; gx <= b; gx++) for (let gz = -20; gz <= 20; gz++) m.set(gx + "," + gz, k); },
    };
}

function mk(extra: Partial<MountOptions> = {}, g = grid()) {
    const pos = { x: 1, z: 1 };   // 格子 (0, 0)
    const m = new Mount({ pos, kindAt: g.kindAt, inCombat: () => false, busy: () => false, debug: false, ...extra });
    m.deserialize(undefined);
    const log: string[] = [];
    m.onMounted = id => log.push("up:" + id);
    m.onDismounted = r => log.push("down:" + r);
    m.onLanded = b => log.push(b ? "landed:blown" : "landed");
    m.onBlown = () => log.push("blown");
    return { m, g, pos, log };
}

/** 驯服并直接骑上 id */
function rideOn(s: ReturnType<typeof mk>, id: string) {
    s.m.tame(id, 0);
    assert.equal(s.m.ride(id), true);
}

/** 推进 sec 秒（每帧 dt），可带方向 */
function run(s: ReturnType<typeof mk>, sec: number, dx = 0, dz = 0, dt = 0.02) {
    for (let t = 0; t < sec - 1e-9; t += dt) s.m.update(dt, dx, dz);
}

// ───────── 数据 ─────────

test("数据：灵鹿 20、雪狼 21、灵鹤 24 米/秒；前置首领；灵鹤要灵息上限 200、深水每秒 10 灵息；只有草原马能冲刺", () => {
    assert.equal(DEER.speed, 20);
    assert.equal(WOLF.speed, 21);
    assert.equal(CRANE.speed, 24);
    assert.deepEqual(Object.keys(MOUNTS), ["horse", "deer", "wolf", "crane"]);
    assert.deepEqual([DEER.boss, WOLF.boss, CRANE.boss], ["vineMother", "thunderRoc", "mirrorGuest"]);
    assert.deepEqual([DEER.place, WOLF.place, CRANE.place], ["藏鹿径", "雪松坳", "回风谷"]);
    assert.equal(CRANE.minSpiritMax, 200);
    assert.equal(DEER.minSpiritMax + WOLF.minSpiritMax + HORSE.minSpiritMax, 0);
    assert.equal(CRANE.deepRate, 10);
    assert.deepEqual([DEER.special, WOLF.special, CRANE.special, HORSE.special], ["leap", "scent", "takeoff", "sprint"]);
    assert.deepEqual(WOLF.weatherImmune, ["blizzard"]);
    assert.deepEqual([DEER.sprintMul, DEER.sprintRate, CRANE.sprintMul, CRANE.sprintRate], [1, 0, 1, 0]);
    assert.deepEqual(HORSE.herd, { x: -420, z: 270 }, "和 4.7 的马群位置相同");
    for (const d of [DEER, WOLF, CRANE]) assert.ok(d.herd, d.id + " 有野生群位置");
});

test("地形系数全表照设计 06 §3（null = 不可）", () => {
    assert.deepEqual(MOUNT_TERRAIN_TABLE, {
        horse: { road: 1.15, grass: 1.0, sand: 0.7, forest: 0.7, snow: 0.6, shallow: 0.5, deep: null },
        deer: { road: 1.0, grass: 1.0, sand: 0.8, forest: 1.0, snow: 0.7, shallow: 0.6, deep: null },
        wolf: { road: 1.0, grass: 0.9, sand: 0.8, forest: 0.8, snow: 1.1, shallow: 0.6, deep: null },
        camel: { road: 1.0, grass: 0.9, sand: 1.1, forest: 0.7, snow: 0.6, shallow: 0.5, deep: null },
        crane: { road: 1.0, grass: 1.0, sand: 1.0, forest: 0.8, snow: 1.0, shallow: 1.0, deep: 0.9 },
    });
    assert.deepEqual(DEER.terrain, { road: 1.0, grass: 1.0, sand: 0.8, forest: 1.0, snow: 0.7 });
    assert.deepEqual(WOLF.terrain, { road: 1.0, grass: 0.9, sand: 0.8, forest: 0.8, snow: 1.1 });
    assert.deepEqual(CRANE.terrain, { road: 1.0, grass: 1.0, sand: 1.0, forest: 0.8, snow: 1.0 });
    assert.deepEqual(DEER.water, { shallow: 0.6, deep: null });
    assert.deepEqual(WOLF.water, { shallow: 0.6, deep: null });
    assert.deepEqual(CRANE.water, { shallow: 1.0, deep: 0.9 });
    assert.deepEqual(HORSE.water, { shallow: null, deep: null }, "马仍不能下水（4.7 的行为）");
});

test("马厩容量：0 级 0 只、1 级 1 只、2 级 3 只、3 级全部（4 只）", () => {
    assert.deepEqual([0, 1, 2, 3].map(stableCapacity), [0, 1, 3, 4]);
    const s = mk();
    s.m.tame("horse", 0);
    assert.equal(s.m.canOwnMore(1), false);
    assert.equal(s.m.canOwnMore(2), true);
    s.m.tame("deer", 0); s.m.tame("wolf", 0);
    assert.equal(s.m.canOwnMore(2), false);
    assert.equal(s.m.canOwnMore(3), true);
    s.m.tame("crane", 0);
    assert.equal(s.m.canOwnMore(3), false);
});

// ───────── 地形分类 ─────────

test("地形：水格子离岸 1 格内浅水、更远深水；山、树、灌木不能站", () => {
    const g = grid(Cell.Water);
    g.set(0, 0, Cell.Grass);
    assert.equal(mountGroundOf(g.kindAt, 1, 1), "shallow");
    assert.equal(mountGroundOf(g.kindAt, 2, 0), "deep");
    assert.equal(mountGroundOf(g.kindAt, 0, 0), "grass");
    const h = grid();
    for (const k of [Cell.Mountain, Cell.Tree, Cell.Bush, Cell.Rock, Cell.Thicket]) { h.set(5, 5, k); assert.equal(mountGroundOf(h.kindAt, 5, 5), null); }
});

test("地形：雪地 = 冰面或 snowAt 的草地、沙地，优先于林地；不给 snowAt 时和 4.7 一样", () => {
    const g = grid();
    g.set(1, 0, Cell.Tree);
    g.set(3, 0, Cell.Sand);
    const snow = (gx: number) => gx <= 3;
    assert.equal(mountTerrainOf(g.kindAt, 0, 0), "forest");
    assert.equal(mountTerrainOf(g.kindAt, 0, 0, snow), "snow");
    assert.equal(mountTerrainOf(g.kindAt, 3, 0), "sand");
    assert.equal(mountTerrainOf(g.kindAt, 3, 0, snow), "snow");
    g.set(6, 0, Cell.Road);
    assert.equal(mountTerrainOf(g.kindAt, 6, 0, () => true), "road", "道路仍是道路");
});

test("速度：灵鹿林中 20（不减速）、浅水 12；雪狼雪地 23.1；灵鹤深水 21.6", () => {
    const g = grid();
    g.set(1, 0, Cell.Tree);
    const d = mk({}, g);
    rideOn(d, "deer");
    assert.equal(d.m.terrain, "forest");
    close(d.m.moveSpeed(14), 20);
    const w = mk({ snowAt: () => true });
    rideOn(w, "wolf");
    assert.equal(w.m.terrain, "snow");
    close(w.m.moveSpeed(14), 23.1);
    const wg = grid(Cell.Water);
    wg.set(0, 0, Cell.Grass);
    const c = mk({}, wg);
    rideOn(c, "crane");
    c.pos.x = 11;
    c.m.update(0.02);
    assert.equal(c.m.terrain, "deep");
    close(c.m.moveSpeed(14), 21.6);
    const dw = mk({}, wg);
    rideOn(dw, "deer");
    dw.pos.x = 3;
    dw.m.update(0.02);
    assert.equal(dw.m.terrain, "shallow");
    close(dw.m.moveSpeed(14), 12);
});

test("水：灵鹿、雪狼进深水下马；草原马进浅水也下马（4.7 的行为不变）；灵鹤不下", () => {
    const wg = grid(Cell.Water);
    wg.set(0, 0, Cell.Grass);
    const d = mk({}, wg);
    rideOn(d, "deer");
    d.pos.x = 11; d.m.update(0.02);
    assert.equal(d.m.riding, false);
    assert.deepEqual(d.log, ["up:deer", "down:water"]);
    assert.equal(dismountText("water", DEER), "灵鹿不能进深水");
    assert.equal(dismountText("water"), "马不能下水");
    assert.equal(dismountText("mountain"), "马过不去");
    const h = mk({}, wg);
    rideOn(h, "horse");
    h.pos.x = 3; h.m.update(0.02);
    assert.deepEqual(h.log, ["up:horse", "down:water"]);
    const c = mk({}, wg);
    rideOn(c, "crane");
    c.pos.x = 11; c.m.update(0.02);
    assert.equal(c.m.riding, true);
});

// ───────── 灵鹿跳跃 ─────────

test("灵鹿跳跃：跳过 1 格（2 米）灌木，0.5 秒落到对面 1 米处，中途抬高（最高 1.5 米）、空中不能下马", () => {
    const g = grid();
    g.col(2, 2, Cell.Bush);   // x 4~6 米
    const s = mk({}, g);
    s.pos.x = 3;
    rideOn(s, "deer");
    assert.equal(s.m.special(1, 0), "leap");
    assert.equal(s.m.takeover, true);
    s.m.update(0.125);
    close(s.m.extraLift, 1.125);
    s.m.update(0.125);
    close(s.m.extraLift, 1.5);
    assert.equal(s.m.toggle(), "air");
    assert.equal(s.m.special(1, 0), "busy");
    s.m.update(0.25);
    assert.equal(s.m.takeover, false);
    close(s.pos.x, 7);
    close(s.pos.z, 1);
    assert.equal(s.m.riding, true);
});

test("灵鹿跳跃：4 米宽的水能跳；2 格灌木、6 米水、密灌木、岩石、前面 3 米内没障碍都不能跳", () => {
    const out = { x: 0, z: 0 };
    const at = (setup: (g: ReturnType<typeof grid>) => void) => {
        const g = grid(); setup(g);
        return deerLeapTarget(DEER, g.kindAt, 3, 1, 1, 0, out);
    };
    assert.equal(at(g => g.col(2, 3, Cell.Water)), true);
    close(out.x, 9);
    assert.equal(at(g => g.col(2, 3, Cell.Bush)), false, "2 格灌木");
    assert.equal(at(g => g.col(2, 4, Cell.Water)), false, "6 米水");
    assert.equal(at(g => g.col(2, 2, Cell.Thicket)), false, "锁点的密灌木");
    assert.equal(at(g => g.col(2, 2, Cell.Rock)), false, "岩石");
    assert.equal(at(g => g.col(4, 4, Cell.Bush)), false, "灌木在 5 米外");
    assert.equal(at(() => { }), false, "没障碍");
    const s = mk();
    rideOn(s, "deer");
    assert.equal(s.m.special(1, 0), "noLeap");
    assert.equal(mountSpecialText("noLeap"), "前面没有能跳过去的灌木或溪沟");
});

// ───────── 雪狼 ─────────

test("雪狼：暴风雪中不减速（1），其他坐骑和步行 0.85；其他天气 1", () => {
    const w = mk();
    assert.equal(w.m.weatherSpeedMul("blizzard"), 0.85, "步行");
    rideOn(w, "wolf");
    assert.equal(w.m.weatherSpeedMul("blizzard"), 1);
    assert.equal(w.m.weatherSpeedMul("snow"), 1);
    const h = mk();
    rideOn(h, "horse");
    assert.equal(h.m.weatherSpeedMul("blizzard"), 0.85);
});

test("雪狼嗅迹：标出 100 米内的雪下宝物，15 秒后消失，冷却 20 秒", () => {
    const list = [{ x: 50, z: 0 }, { x: 150, z: 0 }, { x: 0, z: -98 }, { x: 0, z: -100 }];
    const s = mk({ treasures: () => list });
    rideOn(s, "wolf");
    assert.equal(s.m.special(0, 1), "scent");
    assert.deepEqual(s.m.scentMarks, [{ x: 50, z: 0 }, { x: 0, z: -98 }]);
    assert.equal(mountSpecialText("scent", 0, 2), "嗅到 2 处雪下宝物");
    run(s, 14.9);
    assert.equal(s.m.scentMarks.length, 2);
    run(s, 0.2);
    assert.equal(s.m.scentMarks.length, 0);
    assert.equal(s.m.special(0, 1), "cooldown");
    run(s, 4.95);
    assert.equal(s.m.special(0, 1), "scent");
    const h = mk();
    rideOn(h, "horse");
    assert.equal(h.m.special(1, 0), "none", "草原马的动作是冲刺键");
});

// ───────── 灵鹤 ─────────

test("灵鹤掠深水：每秒 10 灵息，耗尽落水下马（spent）；浅水不耗", () => {
    const wg = grid(Cell.Water);
    wg.set(0, 0, Cell.Grass);
    const st = new Stamina();
    const s = mk({ stamina: st }, wg);
    rideOn(s, "crane");
    s.pos.x = 3;
    run(s, 1);
    assert.equal(st.value, 100, "浅水不耗");
    s.pos.x = 11;
    run(s, 5);
    close(st.value, 50, 0.01);
    run(s, 4.9);
    assert.equal(s.m.riding, true);
    run(s, 0.2);
    assert.equal(s.m.riding, false);
    assert.deepEqual(s.log, ["up:crane", "down:spent"]);
    assert.equal(dismountText("spent", CRANE), "灵息耗尽，从鹤背上落水了");
});

test("灵鹤在东域外海水面上：被海风吹回最后站过的陆地（不受控制，到了照常骑着）", () => {
    const wg = grid(Cell.Water);
    wg.set(0, 0, Cell.Grass);
    const s = mk({ outerSea: x => x > 20 }, wg);
    rideOn(s, "crane");
    s.pos.x = 11; s.m.update(0.02);
    assert.equal(s.m.takeover, false, "外海外的深水照常掠");
    s.pos.x = 41; s.m.update(0.02);
    assert.equal(s.m.takeover, true);
    run(s, 0.5);
    assert.ok(s.pos.x < 41 - 14, "以 30 米/秒往回吹");
    run(s, 1.5);
    assert.equal(s.m.takeover, false);
    assert.deepEqual([s.pos.x, s.pos.z], [1, 1]);
    assert.deepEqual(s.log, ["up:crane", "blown", "landed:blown"]);
    assert.equal(s.m.riding, true);
});

/** 高台：x < 6 米地面 20 米高，之外 10 米 */
const cliff = (x: number) => x < 6 ? 20 : 10;

test("灵鹤起飞：站在 10 米高的崖边，滑翔距离 ≈ 高度 × 14（崖边 6 米 + 140 米），空中不被撞下、不能下马", () => {
    const s = mk({ groundAt: x => cliff(x) });
    rideOn(s, "crane");
    assert.equal(s.m.special(1, 0), "takeoff");
    assert.equal(s.m.takeover, true);
    run(s, 2, 1, 0);
    assert.ok(s.m.extraLift > 5, "飞起来了，离地高度 " + s.m.extraLift);
    s.m.onHurt(50, 100);
    assert.equal(s.m.riding, true, "空中不会被撞下");
    assert.equal(s.m.toggle(), "air");
    assert.equal(mountToggleText("air"), "空中不能下马");
    run(s, 10, 1, 0);
    assert.equal(s.m.takeover, false);
    close(s.pos.x, 146, 1);
    close(s.pos.z, 1);
    assert.equal(s.m.extraLift, 0);
    assert.deepEqual(s.log, ["up:crane", "landed"]);
    assert.equal(s.m.riding, true);
});

test("灵鹤起飞：前方 10 米内落差不到 6 米不能起飞；没骑灵鹤也不能", () => {
    const s = mk({ groundAt: x => x < 6 ? 15 : 10 });
    rideOn(s, "crane");
    assert.equal(s.m.special(1, 0), "low");
    assert.equal(mountSpecialText("low"), "不够高：要站在 6 米以上的高处才能起飞");
    const far = mk({ groundAt: x => x < 14 ? 20 : 10 });
    rideOn(far, "crane");
    assert.equal(far.m.special(1, 0), "low", "崖边在 13 米外");
    const ok = mk({ groundAt: x => x < 6 ? 16 : 10 });
    rideOn(ok, "crane");
    assert.equal(ok.m.special(1, 0), "takeoff", "正好 6 米");
    const n = mk({ groundAt: x => cliff(x) });
    assert.equal(n.m.special(1, 0), "notRiding");
});

test("灵鹤飞行：撞到山体停住、垂直落下；前方地面比高度高（不能升高）也停住", () => {
    const g = grid();
    g.col(20, 21, Cell.Mountain);   // x 40~44 米
    const s = mk({ groundAt: x => cliff(x) }, g);
    rideOn(s, "crane");
    assert.equal(s.m.special(1, 0), "takeoff");
    run(s, 10, 1, 0);
    assert.equal(s.m.takeover, false);
    assert.ok(s.pos.x < 40 && s.pos.x > 39, "停在山前 " + s.pos.x);
    assert.equal(s.m.riding, true);
    const r = mk({ groundAt: x => x < 6 ? 20 : x < 30 ? 10 : 19 });
    rideOn(r, "crane");
    assert.equal(r.m.special(1, 0), "takeoff");
    run(r, 10, 1, 0);
    assert.ok(r.pos.x < 30 && r.pos.x > 29, "停在高地前 " + r.pos.x);
});

test("灵鹤飞行：飞进东域外海被吹回起飞点；方向输入能转向", () => {
    const s = mk({ groundAt: x => cliff(x), outerSea: x => x > 60 });
    rideOn(s, "crane");
    s.m.special(1, 0);
    run(s, 5, 1, 0);
    assert.deepEqual([s.pos.x, s.pos.z], [1, 1]);
    assert.deepEqual(s.log, ["up:crane", "blown", "landed:blown"]);
    const t = mk({ groundAt: x => cliff(x) });
    rideOn(t, "crane");
    t.m.special(1, 0);
    run(t, 0.5, 1, 0);
    run(t, 1, 0, 1);
    close(t.pos.z, 1 + 24, 0.5);
});

test("isEastOuterSea：只有水格子可能是外海；出生区附近的水不是", () => {
    assert.equal(isEastOuterSea(0, 0, Cell.Grass), false);
    assert.equal(isEastOuterSea(0, 0, Cell.Water), false);
    assert.equal(isEastOuterSea(5 * 1536 * 0.45, 0, Cell.Water), true, "东域（单元中心往东 0.45 个单元）");
});

// ───────── 驯服 ─────────

function mkTame(extra: Partial<TamingOptions> = {}) {
    const stamina = new Stamina();
    let full = false;
    const t = new Taming({
        pos: { x: 0, z: 0 }, center: { x: 0, z: 0 }, def: CRANE, walkable: () => true, stamina, inCombat: () => false,
        unlocked: () => true, hasStable: () => true, owned: () => false, busy: () => false, full: () => full, seed: 513, debug: false, ...extra,
    });
    return { t, stamina, setFull(v: boolean) { full = v; } };
}

test("驯服灵鹤：灵息上限 < 200 不行（lowSpirit），= 200 可以；马厩满了 full", () => {
    const s = mkTame();
    const h = s.t.horses[0];
    s.stamina.max = 199;
    assert.equal(s.t.check(h.x, h.z), "lowSpirit");
    assert.equal(tameStartText("lowSpirit", CRANE), "灵息上限不到 200，灵鹤不肯驮你（去神龛提升灵息上限）");
    s.stamina.max = 200;
    assert.equal(s.t.check(h.x, h.z), "ok");
    s.setFull(true);
    assert.equal(s.t.check(h.x, h.z), "full");
    assert.equal(tameStartText("full", CRANE), "马厩住满了，升级马厩才能再养一只");
    const d = mkTame({ def: DEER });
    d.stamina.max = 100;
    assert.equal(d.t.check(d.t.horses[0].x, d.t.horses[0].z), "ok", "灵鹿不要求灵息上限");
});

test("驯服提示：前置首领按坐骑写；草原马的提示和 4.7 相同", () => {
    assert.equal(tameStartText("locked", DEER), "先打败迷雾林的首领古藤之母，灵鹿才肯近人");
    assert.equal(tameStartText("locked", WOLF), "先打败苍龙岭的首领雷翼苍鹏，雪狼才会认你");
    assert.equal(tameStartText("locked", CRANE), "先打败栖霞谷的首领镜中客，灵鹤才肯落下");
    assert.equal(tameStartText("locked"), "先打败长风原的首领裂风狼王，牧场主才肯让你驯马");
    assert.equal(tameStartText("cooldown", HORSE, 3.2), "马还惊着，4 秒后再试");
    assert.equal(tameStartText("cooldown", CRANE, 3.2), "灵鹤还惊着，4 秒后再试");
    assert.equal(tameStartText("combat"), "战斗中不能驯马");
    assert.equal(tameStartText("noStable"), "家园还没有马厩，驯了马也没处养（在家园建马厩）");
});

// ───────── 当前坐骑和存档 ─────────

test("当前坐骑：新驯服的成为当前；召唤当前坐骑；select 选已有的", () => {
    const s = mk();
    s.m.tame("horse", 0);
    assert.equal(s.m.current, "horse");
    s.m.tame("deer", 1);
    assert.equal(s.m.current, "deer");
    assert.equal(s.m.toggle(), "summon");
    s.m.update(1);
    assert.deepEqual(s.log, ["up:deer"]);
    assert.equal(s.m.select("horse"), "ok", "骑着也能选，下次召唤生效");
    assert.equal(s.m.select("horse"), "same");
    assert.equal(s.m.select("crane"), "notOwned");
    assert.equal(s.m.ridingDef!.id, "deer");
    s.m.toggle();
    s.m.update(3);
    s.m.toggle();
    s.m.update(1);
    assert.deepEqual(s.log, ["up:deer", "down:key", "up:horse"]);
});

test("存档：格式 2 存当前坐骑；读格式 1（4.7）当前 = 第一只；当前坐骑不是已有的就不选", () => {
    const s = mk();
    s.m.tame("horse", 0);
    s.m.tame("crane", 2);
    assert.deepEqual(s.m.serialize(), { v: 2, owned: { horse: 0, crane: 2 }, cur: "crane" });
    s.m.deserialize({ v: 1, owned: { horse: 1, deer: 0 } });
    assert.equal(s.m.current, "horse");
    assert.deepEqual(s.m.ownedIds, ["horse", "deer"]);
    s.m.deserialize({ v: 2, owned: { horse: 0, deer: 0 }, cur: "deer" });
    assert.equal(s.m.current, "deer");
    s.m.deserialize({ v: 2, owned: { horse: 0 }, cur: "wolf" });
    assert.equal(s.m.current, "horse");
    s.m.deserialize({ v: 2, owned: { horse: 0 }, cur: 5 as any });
    assert.equal(s.m.current, "horse");
    s.m.deserialize(undefined);
    assert.equal(s.m.current, null);
    assert.deepEqual(s.m.serialize(), { v: 2, owned: {}, cur: null });
});

// ───────── 寻路 ─────────

test("寻路掩码：灵鹤加游泳位；其他坐骑寻路时去掉游泳、攀爬；移动时只给灵鹤加游泳位；没骑原样", () => {
    // 游泳 = 4、攀爬 = 16（data/Abilities 的 ABILITY_BITS）
    assert.equal(mountAbilityMask(CRANE, 0, true), 4);
    assert.equal(mountAbilityMask(CRANE, 20, true), 4);
    assert.equal(mountAbilityMask(HORSE, 20, true), 0);
    assert.equal(mountAbilityMask(DEER, 21, true), 1);
    assert.equal(mountAbilityMask(HORSE, 20, false), 20);
    assert.equal(mountAbilityMask(CRANE, 0, false), 4);
    assert.equal(mountAbilityMask(null, 20, true), 20);
});

test("寻路代价 = 1 / 地形系数；不能进的地形无穷大", () => {
    close(mountPathCost(HORSE, "road"), 1 / 1.15);
    close(mountPathCost(CRANE, "deep"), 1 / 0.9);
    close(mountPathCost(DEER, "forest"), 1);
    assert.equal(mountPathCost(DEER, "deep"), Infinity);
    assert.equal(mountPathCost(HORSE, null), Infinity);
    assert.equal(groundCoef(HORSE, "shallow"), null);
});

// ───────── 坐骑面板 ─────────

test("坐骑面板：四行，已有的写毛色，当前坐骑标出；没驯服的写获取地点和前置；马厩说明", () => {
    const s = mk();
    s.m.tame("horse", 2);
    s.m.tame("deer", 0);
    s.m.select("horse");
    const rows = mountRows(s.m);
    assert.deepEqual(rows.map(r => [r.id, r.tag, r.coat, r.current]), [
        ["horse", "当前坐骑", "毛色：雪白（稀有）", true],
        ["deer", "已驯服", "毛色：栗斑", false],
        ["wolf", "未驯服", "", false],
        ["crane", "未驯服", "", false],
    ]);
    assert.equal(rows[0].desc, "速度 22 米/秒　道路上速度 +15%；冲刺：每秒 8 灵息，速度 ×1.4");
    assert.ok(rows[3].desc.indexOf("获取：栖霞谷回风谷的野生群；前置：打败栖霞谷首领镜中客，灵息上限 ≥ 200") >= 0, rows[3].desc);
    assert.equal(stableInfoText(0, 0), "马厩：未建造（在家园建马厩后才能驯服坐骑）");
    assert.equal(stableInfoText(1, 1), "马厩 1 级：已养 1 / 1 只（升级马厩能养更多）");
    assert.equal(stableInfoText(2, 2), "马厩 2 级：已养 2 / 3 只（升级马厩能养更多）");
    assert.equal(stableInfoText(3, 4), "马厩 3 级：已养 4 只（能养全部坐骑）");
    assert.deepEqual(selectText("ok", DEER, false), { text: "当前坐骑：灵鹿（按 X 召唤）", ok: true });
    assert.deepEqual(selectText("ok", DEER, true), { text: "已选灵鹿，下次召唤时换上", ok: true });
    assert.deepEqual(selectText("notOwnedRow", WOLF, false), { text: "还没有驯服雪狼", ok: false });
});
