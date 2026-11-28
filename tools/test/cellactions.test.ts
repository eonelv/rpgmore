/**
 * 通用格子动作测试（任务 3.2）：被测对象是 src/game/world/CellActions.ts、src/world/WorldConfig.ts 的 isWalkableFor、
 * NavGrid / PathFinder 的能力参数、data/World.ts 的 CELL_ACTIONS。期望值写字面量（计划修订 #51）。
 * 格子编号：0 草 1 路 2 沙 3 岩地 4 水 5 岩石 6 树 7 灌木 8 树桩 9 山 10 冰 11 碎石 12 可破岩石 13 藤蔓墙。
 * 能力位：fire = 2，swim = 4，ice = 8，climb = 16，breakRock = 512（data/Abilities，存档按位存，不能改）。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { clearDebug } from "../../src/core/Debug.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathRequest, PathResult } from "../../src/world/PathFinder.ts";
import { ChunkData } from "../../src/world/WorldGen.ts";
import { Cell, isWalkableFor, isWalkableKind } from "../../src/world/WorldConfig.ts";
import { CellActions } from "../../src/game/world/CellActions.ts";
import { WorldEdits, ClockReader, Occupants } from "../../src/game/world/WorldEdits.ts";
import { CELL_ACTIONS, ICE_SECONDS, BURN_REGROW_SECONDS } from "../../src/data/World.ts";
import { ABILITY_BITS, abilityMask } from "../../src/data/Abilities.ts";

const SWIM = 4, CLIMB = 16;
/** 块 (0,0) 里的树、块 (-6,-6) 里的灌木（同 worldedits.test） */
const TREE_AT = { gx: 2, gz: 6 }, BUSH_AT = { gx: -188, gz: -189 };

function rig(seconds = 0) {
    const nav = new NavGrid();
    nav.onCellChanged = (cx, cz, gx, gz) => events.emit("cellChanged", { cx, cz, gx, gz });
    const clock = { seconds };
    const occ = { player: { pos: { x: 1000, z: 1000 } }, monsters: [] as { pos: { x: number; z: number } }[] };
    const we = new WorldEdits(nav, clock as ClockReader, occ as Occupants);
    const ca = new CellActions(nav, we);
    return { nav, clock, occ, we, ca, done() { we.destroy(); clearDebug(); } };
}

test("能力位和格子编号是存档约定，不能变", () => {
    assert.equal(ABILITY_BITS.swim, 4);
    assert.equal(ABILITY_BITS.climb, 16);
    assert.equal(ABILITY_BITS.fire, 2);
    assert.equal(ABILITY_BITS.breakRock, 512);
    assert.equal(abilityMask(["swim", "climb"]), 20);
    assert.equal(Cell.Water, 4);
    assert.equal(Cell.Ice, 10);
    assert.equal(Cell.Rubble, 11);
    assert.equal(Cell.CrackedRock, 12);
    assert.equal(Cell.VineWall, 13);
});

test("动作表：字面量", () => {
    assert.deepEqual(CELL_ACTIONS.chop, { 6: { to: 8, temp: false }, 7: { to: 0, temp: false } });
    assert.deepEqual(CELL_ACTIONS.burn[7], { to: 0, temp: false });
    assert.deepEqual(CELL_ACTIONS.freeze, { 4: { to: 10, temp: true } });
    assert.deepEqual(CELL_ACTIONS.smash, { 12: { to: 11, temp: false } });
    assert.deepEqual(CELL_ACTIONS.melt, { 10: { to: 4, temp: false } });
    assert.equal(ICE_SECONDS, 20);
    assert.equal(BURN_REGROW_SECONDS, 1800);
});

test("isWalkableFor：各种能力组合", () => {
    const base = [true, true, true, true, false, false, false, false, true, false, true, true, false, false];
    for (let k = 0; k < 14; k++) {
        assert.equal(isWalkableFor(k, 0), base[k], "无能力 kind=" + k);
        assert.equal(isWalkableFor(k), base[k], "不传 kind=" + k);
    }
    assert.equal(isWalkableFor(4, SWIM), true);
    assert.equal(isWalkableFor(9, SWIM), false);
    assert.equal(isWalkableFor(9, CLIMB), true);
    assert.equal(isWalkableFor(4, CLIMB), false);
    assert.equal(isWalkableFor(4, SWIM | CLIMB), true);
    assert.equal(isWalkableFor(9, SWIM | CLIMB), true);
    // 风、火、冰、雷、灵视、滑翔、耐热、破岩、避毒、御寒、渡海不改变可走性
    const others = 1 | 2 | 8 | 32 | 64 | 128 | 256 | 512 | 1024 | 2048 | 4096;
    for (let k = 0; k < 14; k++) assert.equal(isWalkableFor(k, others), base[k], "其他能力 kind=" + k);
    for (const k of [5, 6, 7, 12, 13]) assert.equal(isWalkableFor(k, 0xffff), false, "全能力也不可走 kind=" + k);
});

test("isWalkableFor 不传能力时，遍历所有格子类型都和 isWalkableKind 一致", () => {
    for (let k = 0; k < 40; k++) assert.equal(isWalkableFor(k), isWalkableKind(k), "kind=" + k);
    assert.equal(isWalkableKind(13), false);
    assert.equal(isWalkableKind(10), true);
    assert.equal(isWalkableKind(99), false);
});

test("砍：树 → 树桩，灌木 → 草地；写进 WorldEdits；不能砍的返回 false", () => {
    const r = rig();
    try {
        assert.equal(r.nav.kind(TREE_AT.gx, TREE_AT.gz), 6);
        assert.equal(r.ca.apply("chop", TREE_AT.gx, TREE_AT.gz), true);
        assert.equal(r.nav.kind(TREE_AT.gx, TREE_AT.gz), 8);
        assert.equal(r.nav.walkable(TREE_AT.gx, TREE_AT.gz), true);
        assert.equal(r.we.count, 1);
        assert.equal(r.ca.apply("chop", BUSH_AT.gx, BUSH_AT.gz), true);
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 0);
        assert.equal(r.we.count, 2);
        assert.equal(r.ca.apply("chop", TREE_AT.gx, TREE_AT.gz), false);
        assert.equal(r.ca.apply("chop", BUSH_AT.gx, BUSH_AT.gz), false);
        assert.equal(r.we.count, 2);
    } finally { r.done(); }
});

test("烧：灌木 → 草地；对树、草地、水无效；藤蔓墙 → 草地", () => {
    const r = rig();
    try {
        assert.equal(r.ca.apply("burn", TREE_AT.gx, TREE_AT.gz), false, "树不能烧");
        assert.equal(r.nav.kind(TREE_AT.gx, TREE_AT.gz), 6);
        assert.equal(r.ca.apply("burn", BUSH_AT.gx, BUSH_AT.gz), true);
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 0);
        assert.equal(r.ca.apply("burn", BUSH_AT.gx, BUSH_AT.gz), false, "草地不能烧");
        r.nav.setCell(20, 20, 4);
        assert.equal(r.ca.apply("burn", 20, 20), false, "水不能烧");
        r.nav.setCell(21, 20, 13);
        assert.equal(r.ca.apply("burn", 21, 20), true);
        assert.equal(r.nav.kind(21, 20), 0);
    } finally { r.done(); }
});

test("破：可破岩石 → 碎石，永久；对普通岩石无效", () => {
    const r = rig();
    try {
        r.nav.setCell(20, 20, 12);
        r.nav.setCell(22, 20, 5);
        assert.equal(r.nav.walkable(20, 20), false);
        assert.equal(r.ca.apply("smash", 20, 20), true);
        assert.equal(r.nav.kind(20, 20), 11);
        assert.equal(r.nav.walkable(20, 20), true);
        assert.equal(r.ca.apply("smash", 20, 20), false, "碎石不能再破");
        assert.equal(r.ca.apply("smash", 22, 20), false, "普通岩石不能破");
        assert.equal(r.nav.kind(22, 20), 5);
        r.clock.seconds = 1e6;
        r.we.expire();
        assert.equal(r.nav.kind(20, 20), 11, "碎石是永久改动");
    } finally { r.done(); }
});

test("冻：水 → 冰（临时），对草地、树无效；融：冰 → 水，对树无效", () => {
    const r = rig();
    try {
        r.nav.setCell(20, 20, 4);
        assert.equal(r.ca.apply("freeze", 20, 20), true);
        assert.equal(r.nav.kind(20, 20), 10);
        assert.equal(r.nav.walkable(20, 20), true);
        assert.equal(r.ca.apply("freeze", 20, 20), false, "冰不能再冻");
        assert.equal(r.ca.apply("freeze", TREE_AT.gx, TREE_AT.gz), false);
        assert.equal(r.ca.apply("melt", TREE_AT.gx, TREE_AT.gz), false);
        assert.equal(r.ca.apply("melt", 20, 20), true);
        assert.equal(r.nav.kind(20, 20), 4);
        assert.equal(r.ca.tempCount, 0);
    } finally { r.done(); }
});

test("冰是临时的：不进存档，不进 WorldEdits，按 dt 累计 20 秒融化", () => {
    const r = rig();
    try {
        r.nav.setCell(20, 20, 4);
        const before = r.we.count;
        const saved = JSON.stringify(r.we.serialize());
        r.ca.apply("freeze", 20, 20);
        assert.equal(r.we.count, before, "冰不记进 WorldEdits");
        assert.equal(r.nav.editOf(20, 20), 4, "NavGrid 的改动记录里还是水（冰不进 edits）");
        assert.equal(JSON.stringify(r.we.serialize()), saved, "存档内容不变");
        assert.equal(r.ca.tempLeft(20, 20), 20);
        for (let i = 0; i < 19 * 60; i++) r.ca.update(1 / 60);
        assert.equal(r.nav.kind(20, 20), 10, "19 秒时还是冰");
        for (let i = 0; i < 2 * 60; i++) r.ca.update(1 / 60);
        assert.equal(r.nav.kind(20, 20), 4, "21 秒时融回水");
        assert.equal(r.ca.tempCount, 0);
        assert.equal(r.ca.melted, 1);
        r.ca.apply("freeze", 20, 20);
        r.ca.update(NaN); r.ca.update(-5); r.ca.update(0);
        assert.equal(r.ca.tempLeft(20, 20), 20, "非法 dt 不推进");
    } finally { r.done(); }
});

test("冰面持续时间可传入（雪天 40 秒）", () => {
    const r = rig();
    try {
        const ca = new CellActions(r.nav, r.we, 40);
        r.nav.setCell(20, 20, 4);
        ca.apply("freeze", 20, 20);
        ca.update(39);
        assert.equal(r.nav.kind(20, 20), 10);
        ca.update(2);
        assert.equal(r.nav.kind(20, 20), 4);
    } finally { r.done(); }
});

test("烧掉的灌木：1800 秒长回（1500 秒时还没有）；有单位站着不长回；长回后删记录", () => {
    const r = rig();
    try {
        r.ca.apply("burn", BUSH_AT.gx, BUSH_AT.gz);
        assert.equal(r.we.count, 1);
        r.clock.seconds = 1500;
        r.we.expire();
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 0, "1500 秒还没长回");
        r.occ.player.pos = { x: (BUSH_AT.gx + 0.5) * 2, z: (BUSH_AT.gz + 0.5) * 2 };
        r.clock.seconds = 1900;
        r.we.expire();
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 0, "有人站着不长");
        r.occ.player.pos = { x: 1000, z: 1000 };
        r.we.expire();
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 7, "人走开后长回灌木");
        assert.equal(r.we.count, 0);
    } finally { r.done(); }
});

test("砍和烧不同：砍掉的灌木 1440 秒长回", () => {
    const r = rig();
    try {
        r.ca.apply("chop", BUSH_AT.gx, BUSH_AT.gz);
        r.clock.seconds = 1441;
        r.we.expire();
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 7);
    } finally { r.done(); }
});

test("烧掉的灌木：存档往返后按表（1440 秒）长回，额外时间不存档", () => {
    const r = rig();
    try {
        r.ca.apply("burn", BUSH_AT.gx, BUSH_AT.gz);
        r.we.deserialize(r.we.serialize());
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 0);
        r.clock.seconds = 1500;
        r.we.expire();
        assert.equal(r.nav.kind(BUSH_AT.gx, BUSH_AT.gz), 7);
    } finally { r.done(); }
});

test("烧掉后又被改回灌木原样：删记录", () => {
    const r = rig();
    try {
        r.ca.apply("burn", BUSH_AT.gx, BUSH_AT.gz);
        r.nav.setCell(BUSH_AT.gx, BUSH_AT.gz, 7);
        assert.equal(r.we.count, 0);
    } finally { r.done(); }
});

// ───────── 寻路：带能力和不带能力 ─────────

/** 合成世界：全是草地，gx 5~7 三列是水（世界 x 10~16 米），南北贯通 */
class River extends NavGrid {
    /** 合成世界的块都算已缓存（CellActions 融化时只恢复缓存里的块） */
    isCached() { return true; }
    private fake = new Map<number, ChunkData>();
    getChunk(cx: number, cz: number): ChunkData {
        const key = (cx + 1000) * 100000 + cz + 1000;
        let c = this.fake.get(key);
        if (!c) {
            c = new ChunkData(cx, cz);
            for (let lz = 0; lz < 32; lz++) for (let lx = 0; lx < 32; lx++) {
                const gx = cx * 32 + lx;
                c.kinds[lz * 32 + lx] = gx >= 5 && gx <= 7 ? Cell.Water : Cell.Grass;
            }
            this.fake.set(key, c);
        }
        return c;
    }
}

function solve(nav: NavGrid, from: { x: number; z: number }, to: { x: number; z: number }, abilities?: number): PathResult {
    let res: PathResult | null = null;
    const req = abilities === undefined
        ? new PathRequest(nav, from, to, r => { res = r; })
        : new PathRequest(nav, from, to, r => { res = r; }, abilities);
    for (let i = 0; i < 1000 && !req.done; i++) req.step(1000);
    assert.ok(res, "寻路应当完成");
    return res as PathResult;
}

test("寻路：没有游泳到不了河对岸，有游泳能穿过；不传和传 0 结果完全一样", () => {
    const nav = new River();
    const from = { x: 4, z: 20 }, to = { x: 30, z: 20 };
    const plain = solve(nav, from, to);
    assert.equal(plain.reached, false, "无能力：到不了");
    const none = solve(nav, from, to, 0);
    assert.equal(none.reached, false);
    assert.deepEqual(none.points, plain.points);
    const swim = solve(nav, from, to, SWIM);
    assert.equal(swim.reached, true, "游泳：到得了");
    const last = swim.points[swim.points.length - 1];
    assert.ok(Math.abs(last.x - 30) < 2 && Math.abs(last.z - 20) < 2, "终点在对岸");
    assert.equal(solve(nav, from, to, CLIMB).reached, false, "攀爬不能过水");
});

test("冰面：冻出的冰格可走，20 秒后又是水", () => {
    const nav = new River();
    const ca = new CellActions(nav);
    for (let gx = 5; gx <= 7; gx++) assert.equal(ca.apply("freeze", gx, 10), true);
    for (let gx = 5; gx <= 7; gx++) assert.equal(nav.walkable(gx, 10), true);
    assert.equal(nav.walkable(5, 20), false);
    ca.update(21);
    for (let gx = 5; gx <= 7; gx++) assert.equal(nav.walkable(gx, 10), false, "融化后又是水");
});

test("NavGrid.walkable / nearestWalkable 带能力", () => {
    const nav = new River();
    assert.equal(nav.walkable(6, 3), false);
    assert.equal(nav.walkable(6, 3, SWIM), true);
    assert.equal(nav.walkableWorld(13, 6), false);
    assert.equal(nav.walkableWorld(13, 6, SWIM), true);
    assert.deepEqual(nav.nearestWalkable(6, 3, 4), { gx: 4, gz: 3 });
    assert.deepEqual(nav.nearestWalkable(6, 3, 4, SWIM), { gx: 6, gz: 3 });
});
