/**
 * 任务 3.3 的锁点测试：world/LockStamps（印章）、WorldGen 的钩子链、game/world/LockSpots（到达、可达）、
 * tools/lockAudit（连通检查）、CellActions 的 terrainChanged 和烧掉的藤蔓墙不长回。
 * 期望值写字面量（计划修订 #51）。世界生成用固定种子，同一块每次结果相同。
 * 格子编号：0 草 2 路 4 水 5 岩石 6 树 7 灌木 9 山 12 可破岩石 13 藤蔓墙 14 密灌木。
 * 印章最小厚度（设计 05 §5.2）：水 5 格、灌木 3 格、裂岩 2 格、藤蔓 2 格。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { clearDebug } from "../../src/core/Debug.ts";
import { ChunkData, generateChunk, setChunkStamp } from "../../src/world/WorldGen.ts";
import { CELL, CHUNK_CELLS, Cell, isWalkableKind } from "../../src/world/WorldConfig.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { LockSpotInfo, LockStampRegistry, lockSpotFromProps, stampLock, stampThickness } from "../../src/world/LockStamps.ts";
import { LockSpots } from "../../src/game/world/LockSpots.ts";
import { CellActions } from "../../src/game/world/CellActions.ts";
import { ClockReader, Occupants, WorldEdits, WorldEditsSave } from "../../src/game/world/WorldEdits.ts";
import { auditSpots, parseScene, parseSpotList } from "../lockAudit.ts";

const N = CHUNK_CELLS;
/** 锁点中心：块 (2,2) 正中（世界坐标 160,160），没有水和路（同 towns.test） */
const CX = 2, CZ = 2, X = 160, Z = 160;

function spot(id: string, stamp: string, needs: string[], extra: { inner?: number; thickness?: number; x?: number; z?: number } = {}): LockSpotInfo {
    return lockSpotFromProps({ spotId: id, stamp, needs, inner: extra.inner, thickness: extra.thickness }, extra.x ?? X, extra.z ?? Z, id);
}

/** 块里各种格子的数量 */
function hist(k: Uint8Array): Record<number, number> {
    const c: Record<number, number> = {};
    for (const v of k) c[v] = (c[v] ?? 0) + 1;
    return c;
}

/** 格子 (块内 lx, lz) 离锁点中心最近、最远的距离（米） */
function nearFar(cx: number, cz: number, lx: number, lz: number, s: LockSpotInfo) {
    const x0 = (cx * N + lx) * CELL, z0 = (cz * N + lz) * CELL;
    const nx = Math.max(x0 - s.x, 0, s.x - x0 - CELL), nz = Math.max(z0 - s.z, 0, s.z - z0 - CELL);
    const fx = Math.max(Math.abs(x0 - s.x), Math.abs(x0 + CELL - s.x)), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z0 + CELL - s.z));
    return { near: Math.hypot(nx, nz), far: Math.hypot(fx, fz) };
}

/** 挂上钩子生成一块，用完一定撤掉（钩子是全局的） */
function withStamps<T>(hooks: ((d: ChunkData) => void)[], fn: () => T): T {
    setChunkStamp(hooks);
    try { return fn(); } finally { setChunkStamp(null); }
}

// ───────────────────────── 印章 ─────────────────────────

test("印章最小尺寸：小于设计值时按设计值，天然的锁没有环（字面量）", () => {
    assert.equal(stampThickness("moat", 0), 5);
    assert.equal(stampThickness("moat", 4), 5);
    assert.equal(stampThickness("moat", 7), 7);
    assert.equal(stampThickness("bush", 1), 3);
    assert.equal(stampThickness("crackedRock", 0), 2);
    assert.equal(stampThickness("vineWall", 0), 2);
    assert.equal(stampThickness("none", 9), 0);
    assert.equal(stampThickness("moat", 99), 40, "上限 40 格（5.18 从 20 提到 40：深谷水圈的水要宽过滑翔距离）");
    assert.equal(spot("a", "moat", ["swim"]).thickness, 5);
    assert.equal(spot("a", "moat", ["swim"]).inner, 6, "内圈缺省 6 米");
    assert.equal(spot("a", "bush", ["fire"], { thickness: 2 }).thickness, 3);
});

test("每种印章的格子：环上换成对应类型，内圈清掉树和灌木（字面量）", () => {
    // 盖章前块 (2,2)：729 草、1 岩石、275 树、19 灌木
    assert.deepEqual(hist(generateChunk(CX, CZ).kinds), { 0: 729, 5: 1, 6: 275, 7: 19 });
    const cases: [string, number, number, Record<number, number>][] = [
        // 印章, 环的格子类型, 改了的格子数, 盖章后的统计
        ["moat", 4, 227, { 0: 583, 4: 216, 5: 1, 6: 207, 7: 17 }],
        ["bush", 14, 135, { 0: 646, 5: 1, 6: 236, 7: 17, 14: 124 }],
        ["crackedRock", 12, 99, { 0: 673, 5: 1, 6: 244, 7: 18, 12: 88 }],
        ["vineWall", 13, 99, { 0: 673, 5: 1, 6: 244, 7: 18, 13: 88 }],
        ["none", -1, 11, { 0: 740, 5: 1, 6: 265, 7: 18 }],
    ];
    for (const [stamp, ring, changed, after] of cases) {
        const s = spot("t", stamp, []);
        const d = generateChunk(CX, CZ);
        assert.equal(stampLock(d, s), changed, stamp + " 改了的格子数");
        assert.deepEqual(hist(d.kinds), after, stamp + " 盖章后的统计");
        const outer = s.inner + s.thickness * CELL;
        for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) {
            const { near, far } = nearFar(CX, CZ, lx, lz, s);
            const k = d.kinds[lz * N + lx];
            if (far <= s.inner) assert.ok(k !== 6 && k !== 7 && k !== 5, `${stamp} 内圈 (${lx},${lz}) 还有障碍 ${k}`);
            else if (ring >= 0 && near <= outer) assert.equal(k, ring, `${stamp} 环 (${lx},${lz})`);
        }
    }
});

test("环的宽度在任何方向都不小于最小尺寸：内圈可走格子到环外可走格子至少 thickness × 2 米", () => {
    for (const [stamp, meters] of [["moat", 10], ["bush", 6], ["crackedRock", 4], ["vineWall", 4]] as [string, number][]) {
        const s = spot("t", stamp, []);
        const d = generateChunk(CX, CZ);
        stampLock(d, s);
        const inside: [number, number][] = [], outside: [number, number][] = [];
        for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) {
            if (!isWalkableKind(d.kinds[lz * N + lx])) continue;
            const { far } = nearFar(CX, CZ, lx, lz, s);
            (far <= s.inner ? inside : outside).push([lx, lz]);
        }
        assert.ok(inside.length > 0 && outside.length > 0, stamp);
        let min = Infinity;
        for (const [ax, az] of inside) for (const [bx, bz] of outside) {
            // 两个格子之间最近的距离（格子边到格子边）
            const gx = Math.max(0, Math.abs(ax - bx) - 1) * CELL, gz = Math.max(0, Math.abs(az - bz) - 1) * CELL;
            min = Math.min(min, Math.hypot(gx, gz));
        }
        assert.ok(min >= meters, `${stamp}：最窄 ${min} 米，应 ≥ ${meters} 米`);
    }
});

test("印章不改范围外的格子：外圈包围盒外、旁边的块和远处的块逐格相同", () => {
    const s = spot("t", "moat", ["swim"]);
    const reg = new LockStampRegistry();
    reg.add(s);
    const base = generateChunk(CX, CZ);
    const d = withStamps([reg.stamp], () => generateChunk(CX, CZ));
    let outsideDiff = 0, insideDiff = 0;
    for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) {
        const i = lz * N + lx;
        if (d.kinds[i] === base.kinds[i]) continue;
        if (nearFar(CX, CZ, lx, lz, s).near > 16) outsideDiff++; else insideDiff++;
    }
    assert.equal(outsideDiff, 0, "外半径 16 米之外一格都不改");
    assert.equal(insideDiff, 227);
    // 外圈 16 米只覆盖块 (2,2)；块 (3,2)、(1,1)、(-5,7) 和没有钩子时逐格相同
    assert.deepEqual(reg.inChunk(3, 2), []);
    for (const [cx, cz] of [[3, 2], [1, 1], [-5, 7]]) {
        const a = generateChunk(cx, cz).kinds, b = withStamps([reg.stamp], () => generateChunk(cx, cz)).kinds;
        assert.deepEqual(Array.from(b), Array.from(a), `块 (${cx},${cz})`);
    }
    // 确定性：同一块生成两次相同
    const d2 = withStamps([reg.stamp], () => generateChunk(CX, CZ));
    assert.deepEqual(Array.from(d2.kinds), Array.from(d.kinds));
});

test("锁点跨块：外圈压在块边上时两边的块都盖到", () => {
    // 块 (2,2) 和 (3,2) 的边界在 x = 192 米
    const s = spot("edge", "crackedRock", ["breakRock"], { x: 192, z: 160 });
    const reg = new LockStampRegistry();
    reg.add(s);
    assert.equal(reg.inChunk(2, 2).length, 1);
    assert.equal(reg.inChunk(3, 2).length, 1);
    const a = withStamps([reg.stamp], () => generateChunk(2, 2)), b = withStamps([reg.stamp], () => generateChunk(3, 2));
    assert.equal(hist(a.kinds)[12], 44);
    assert.equal(hist(b.kinds)[12], 44);
});

// ───────────────────────── 钩子链 ─────────────────────────

test("没有钩子时生成结果和改动前逐格相同（49 块的校验和，字面量）", () => {
    setChunkStamp(null);
    const fnv = () => {
        let h = 2166136261 >>> 0;
        for (let cz = -3; cz <= 3; cz++) for (let cx = -3; cx <= 3; cx++) {
            const k = generateChunk(cx, cz).kinds;
            for (let i = 0; i < k.length; i++) { h ^= k[i]; h = Math.imul(h, 16777619) >>> 0; }
        }
        return h;
    };
    // 382180424 是改钩子之前（3.7 的 WorldGen）算出来的
    assert.equal(fnv(), 382180424);
    setChunkStamp([]);
    assert.equal(fnv(), 382180424, "空数组 = 没有钩子");
    // 挂上没有锁点、没有聚落的注册表，结果也一样
    setChunkStamp([new TownRegistry().stamp, new LockStampRegistry().stamp]);
    try { assert.equal(fnv(), 382180424, "空注册表"); } finally { setChunkStamp(null); }
});

test("两个钩子串起来：按数组顺序调用；单个函数的旧写法仍然可用；每次调用整体替换", () => {
    const calls: string[] = [];
    const a = (d: ChunkData) => { calls.push("a"); d.kinds.fill(1); };
    const b = (d: ChunkData) => { calls.push("b"); d.kinds.fill(2); };
    assert.equal(withStamps([a, b], () => generateChunk(0, 0)).kinds[0], 2, "后挂的盖在先挂的上面");
    assert.deepEqual(calls, ["a", "b"]);
    calls.length = 0;
    assert.equal(withStamps([b, a], () => generateChunk(0, 0)).kinds[0], 1);
    assert.deepEqual(calls, ["b", "a"]);
    calls.length = 0;
    setChunkStamp(a);
    try { assert.equal(generateChunk(0, 0).kinds[0], 1); } finally { setChunkStamp(null); }
    assert.deepEqual(calls, ["a"], "单个函数");
    calls.length = 0;
    const list = [a];
    setChunkStamp(list);
    list.push(b);   // 改原数组不影响已挂的
    try { generateChunk(0, 0); } finally { setChunkStamp(null); }
    assert.deepEqual(calls, ["a"]);
    calls.length = 0;
    generateChunk(0, 0);
    assert.deepEqual(calls, [], "撤掉以后不再调用");
});

test("聚落 + 锁点串起来：锁点的环盖在聚落地面上，聚落的石板路不留缺口（字面量）", () => {
    const towns = new TownRegistry();
    towns.add({ id: "shili", name: "十里亭驿", x: X, z: Z, radius: 26, ground: Cell.Road });
    const locks = new LockStampRegistry();
    locks.add(spot("t", "moat", ["swim"]));
    const d = withStamps([towns.stamp, locks.stamp], () => generateChunk(CX, CZ));
    assert.deepEqual(hist(d.kinds), { 0: 357, 2: 324, 4: 216, 6: 118, 7: 9 });
    // 环上全是水（聚落先铺的路被锁点盖掉），内圈是聚落的路
    const s = locks.all[0];
    for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) {
        const { near, far } = nearFar(CX, CZ, lx, lz, s);
        const k = d.kinds[lz * N + lx];
        if (far <= 6) assert.equal(k, 2, "内圈是路");
        else if (near <= 16) assert.equal(k, 4, "环上是水");
    }
});

// ───────────────────────── 到达和可达 ─────────────────────────

test("reachSpot：第一次进入半径（3 米）发一次，离开再进来不发；读档后不再发", () => {
    const owner = {};
    const got: string[] = [];
    events.on("reachSpot", owner, e => got.push(e.spotId));
    try {
        const a = { id: "a", x: 10, z: 10, needsMask: 0, stamina: 0 };
        const b = { id: "b", x: 50, z: 10, needsMask: 4, stamina: 0 };
        const ls = new LockSpots([a, b]);
        ls.update({ x: 13.1, z: 10 });
        assert.deepEqual(got, [], "3.1 米不算到达");
        ls.update({ x: 13, z: 10 });
        assert.deepEqual(got, ["a"], "正好 3 米算到达");
        ls.update({ x: 10, z: 10 });
        ls.update({ x: 100, z: 100 });
        ls.update({ x: 10, z: 11 });
        assert.deepEqual(got, ["a"], "只发一次");
        ls.update({ x: 50, z: 12 });
        assert.deepEqual(got, ["a", "b"]);
        assert.equal(ls.hasReached("a"), true);
        assert.deepEqual(ls.serialize(), { v: 1, reached: ["a", "b"] });
        // 读档
        const ls2 = new LockSpots([a, b]);
        ls2.deserialize({ v: 1, reached: ["b", "", 3 as unknown as string] });
        assert.equal(ls2.reachedCount, 1, "坏数据跳过");
        ls2.update({ x: 50, z: 10 });
        assert.deepEqual(got, ["a", "b"], "读档后到过的不再发");
        ls2.update({ x: 10, z: 10 });
        assert.deepEqual(got, ["a", "b", "a"], "没到过的照常发");
        assert.equal(ls2.saveKey, "lockSpots");
    } finally { events.offAll(owner); }
});

test("可达：needs ⊆ 已有能力且灵息够；获得能力后刚刚变为可达的锁点", () => {
    const ls = new LockSpots([
        spot("swim", "moat", ["swim"]),
        spot("fire", "bush", ["fire"]),
        spot("combo", "none", ["swim", "fire"]),
        { id: "far", x: 0, z: 0, needsMask: 4, stamina: 180 },
    ]);
    assert.deepEqual(ls.reachableIds(0), []);
    assert.deepEqual(ls.reachableIds(4), ["swim", "far"]);
    assert.deepEqual(ls.reachableIds(4, 100), ["swim"], "灵息 100 不够 180");
    assert.deepEqual(ls.reachableIds(6), ["swim", "fire", "combo", "far"]);
    assert.deepEqual(ls.newlyReachable(4, 6), ["fire", "combo"]);
    assert.deepEqual(ls.newlyReachable(0, 4, 100), ["swim"]);
    assert.equal(ls.isReachable("combo", 2), false);
    assert.equal(ls.isReachable("combo", 6), true);
    assert.equal(ls.isReachable("不存在", 8191), false);
});

// ───────────────────────── 连通检查 ─────────────────────────

test("lockAudit：锁好的锁点通过；没锁住、印章和能力对不上的报错", () => {
    const ok = auditSpots([spot("moat", "moat", ["swim"])]);
    assert.equal(ok[0].status, "pass", JSON.stringify(ok[0]));
    assert.deepEqual(ok[0].road, { gx: 59, gz: 86 }, "最近的道路");
    for (const [stamp, need] of [["bush", "fire"], ["crackedRock", "breakRock"], ["vineWall", "fire"]]) {
        const r = auditSpots([spot(stamp, stamp, [need])]);
        assert.equal(r[0].status, "pass", `${stamp}：${r[0].errors.join("；")}`);
    }
    // 故意没锁住：没有印章，空地上
    const open = auditSpots([spot("open", "none", ["swim"])]);
    assert.equal(open[0].status, "fail");
    assert.deepEqual(open[0].errors, ["不带能力时从道路 (59, 86) 走得到锁点：没有锁住"]);
    // 印章和能力对不上：护城河写成要火箭
    const wrong = auditSpots([spot("wrong", "moat", ["fire"])]);
    assert.equal(wrong[0].status, "fail");
    assert.deepEqual(wrong[0].errors, [
        "印章 moat 要 [swim] 才能打开，但需要的能力里没有 [swim]（needs = [fire]）",
        "带上 [fire] 时从道路 (59, 86) 走不到锁点",
    ]);
    // 组合锁只靠一道护城河：缺火箭也走得到
    const combo = auditSpots([spot("combo", "moat", ["swim", "fire"])]);
    assert.deepEqual(combo[0].errors, ["缺 fire时从道路 (59, 86) 走得到锁点：没有锁住"]);
    // 只要非地形能力：跳过
    const wind = auditSpots([spot("wind", "none", ["wind"])]);
    assert.equal(wind[0].status, "skip");
    // 没填能力（设计里的"需要无"，5.18 摘星峰顶）：跳过，不报错
    const empty = auditSpots([spot("empty", "none", [])])[0];
    assert.equal(empty.status, "skip");
    assert.deepEqual(empty.errors, []);
});

test("lockAudit：组合锁（护城河里再套一圈藤蔓墙）通过；编号重复报错", () => {
    // 两个锁点同一个中心：外面一圈护城河（内圈 10 米），里面一圈藤蔓墙，所以两个都是"游泳 + 火箭"的组合锁
    const outer = spot("lake", "moat", ["swim", "fire"], { inner: 10 });
    const inner = spot("combo", "vineWall", ["swim", "fire"], { inner: 3 });
    const r = auditSpots([outer, inner]);
    assert.equal(r[0].status, "pass", r[0].errors.join("；"));
    assert.equal(r[1].status, "pass", r[1].errors.join("；"));
    const dup = auditSpots([spot("x", "moat", ["swim"]), spot("x", "moat", ["swim"], { x: 400 })]);
    assert.deepEqual(dup[1].errors.slice(-1), ["编号重复"]);
});

test("lockAudit 读场景：找出 LockSpotPoint 和 TownArea，父节点位置累加，缺省属性按组件初值补", () => {
    const scene = {
        _$type: "Scene", _$child: [{
            _$type: "Scene3D", _$child: [
                { name: "Locks", transform: { localPosition: { x: 100, z: 50 } }, _$child: [
                    { name: "isle_01", transform: { localPosition: { x: 60, y: 3, z: 110 } },
                        _$comp: [{ _$type: "uuid", scriptPath: "../src/editor/LockSpotPoint.ts", needs: ["swim"], stamp: "moat", thickness: 6 }] },
                    { name: "cave", transform: { localPosition: { x: -10 } },
                        _$comp: [{ scriptPath: "../src/editor/LockSpotPoint.ts", spotId: "cfy_cave", needs: ["fire", "飞天"], kind: "shrine" }] },
                ] },
                { name: "Town", transform: { localPosition: { x: 300, z: 300 } }, _$comp: [{ scriptPath: "../src/editor/TownArea.ts", paved: true }] },
                { name: "Spawn", _$comp: [{ scriptPath: "../src/editor/SpawnPoint.ts", kind: "wolf" }] },
            ],
        }],
    };
    const c = parseScene(JSON.stringify(scene));
    assert.equal(c.spots.length, 2);
    assert.equal(c.spots[0].id, "isle_01", "没填编号用节点名");
    assert.equal(c.spots[0].x, 160);
    assert.equal(c.spots[0].z, 160);
    assert.equal(c.spots[0].thickness, 6);
    assert.equal(c.spots[0].inner, 6);
    assert.equal(c.spots[0].kind, "chest");
    assert.equal(c.spots[1].id, "cfy_cave");
    assert.deepEqual(c.spots[1].needs, ["fire"]);
    assert.equal(c.spots[1].needsMask, 2);
    assert.equal(c.spots[1].stamp, "none");
    assert.equal(c.spots[1].x, 90);
    assert.deepEqual(c.warnings, ['锁点 cfy_cave：不认识的能力 "飞天"，已忽略']);
    assert.deepEqual(c.towns, [{ id: "shili", name: "十里亭驿", x: 300, z: 300, radius: 28, ground: 2 }]);
    // 测试用列表
    const list = parseSpotList(JSON.stringify([{ x: 160, z: 160, spotId: "t", needs: ["swim"], stamp: "moat" }]));
    assert.equal(list[0].thickness, 5);
    assert.equal(auditSpots(list)[0].status, "pass");
});

// ───────────────────────── 格子动作 ─────────────────────────

function rig() {
    const nav = new NavGrid();
    nav.onCellChanged = (cx, cz, gx, gz) => events.emit("cellChanged", { cx, cz, gx, gz });
    const clock = { seconds: 0 };
    const occ = { player: { pos: { x: -5000, z: -5000 } }, monsters: [] as { pos: { x: number; z: number } }[] };
    const we = new WorldEdits(nav, clock as ClockReader, occ as Occupants);
    const ca = new CellActions(nav, we);
    return { nav, clock, we, ca, done() { we.destroy(); clearDebug(); } };
}

/** 过 seconds 秒（游戏时钟），跑一次过期检查 */
function pass(r: ReturnType<typeof rig>, seconds: number) {
    r.clock.seconds += seconds;
    r.we.expire();
}

test("terrainChanged：apply 成功时发 {gx, gz, from, to, cause}，失败不发；冰面到期融化不发", () => {
    const owner = {};
    const got: unknown[] = [];
    events.on("terrainChanged", owner, e => got.push(e));
    const r = rig();
    try {
        r.nav.setCell(20, 20, 4);
        assert.equal(r.ca.apply("burn", 20, 20), false);
        assert.deepEqual(got, [], "失败不发");
        r.ca.apply("freeze", 20, 20);
        r.ca.apply("melt", 20, 20);
        r.nav.setCell(21, 20, 12);
        r.ca.apply("smash", 21, 20);
        r.ca.apply("chop", 2, 6);   // 块 (0,0) 的树
        r.ca.apply("freeze", 20, 20);
        r.ca.update(21);
        assert.deepEqual(got, [
            { gx: 20, gz: 20, from: 4, to: 10, cause: "freeze" },
            { gx: 20, gz: 20, from: 10, to: 4, cause: "melt" },
            { gx: 21, gz: 20, from: 12, to: 11, cause: "smash" },
            { gx: 2, gz: 6, from: 6, to: 8, cause: "chop" },
            { gx: 20, gz: 20, from: 4, to: 10, cause: "freeze" },
        ]);
        assert.equal(r.nav.kind(20, 20), 4, "到期融化了，但不是动作，不发");
    } finally { events.offAll(owner); r.done(); }
});

test("藤蔓墙烧掉后不长回：10 个游戏日后、存档往返后仍是草地；同一圈里的密灌木 30 分钟长回", () => {
    const locks = new LockStampRegistry();
    locks.add(spot("vine", "vineWall", ["fire"]));
    locks.add(spot("bush", "bush", ["fire"], { x: 320 }));
    setChunkStamp([locks.stamp]);
    const r = rig();
    try {
        // (83, 80) 在藤蔓墙环上（格子 166~168 米，离中心 6~8 米）；(163, 80) 在密灌木环上
        assert.equal(r.nav.kind(83, 80), 13);
        assert.equal(r.nav.kind(163, 80), 14);
        assert.equal(r.ca.apply("chop", 163, 80), false, "密灌木不能砍");
        assert.equal(r.ca.apply("chop", 83, 80), false, "藤蔓墙不能砍");
        assert.equal(r.ca.apply("burn", 83, 80), true);
        assert.equal(r.ca.apply("burn", 163, 80), true);
        assert.equal(r.nav.kind(83, 80), 0);
        assert.equal(r.nav.kind(163, 80), 0);
        assert.equal(r.we.isPermanent(83, 80), true);
        assert.equal(r.we.isPermanent(163, 80), false);
        pass(r, 1799);
        assert.equal(r.nav.kind(163, 80), 0, "密灌木 1799 秒还没长回");
        pass(r, 2);
        assert.equal(r.nav.kind(163, 80), 14, "密灌木 1801 秒长回");
        pass(r, 10 * 1440);
        assert.equal(r.nav.kind(83, 80), 0, "藤蔓墙 10 个游戏日后仍是草地");
        // 存档往返
        const save = JSON.parse(JSON.stringify(r.we.serialize())) as WorldEditsSave;
        assert.deepEqual(save.p, [[2, 2, 531]], "永久标记写进存档：块 (2,2) 的块内索引 (80-64)×32+(83-64) = 531");
        const b = rig();
        try {
            b.clock.seconds = r.clock.seconds;
            b.we.deserialize(save);
            assert.equal(b.nav.kind(83, 80), 0);
            assert.equal(b.we.isPermanent(83, 80), true);
            pass(b, 30 * 1440);
            assert.equal(b.nav.kind(83, 80), 0, "读档后 30 个游戏日仍是草地");
            assert.deepEqual(b.we.serialize(), { ...save, h: save.h + 720 });
        } finally { b.done(); }
    } finally { r.done(); setChunkStamp(null); }
});

test("永久标记：没有藤蔓墙时存档不带 p 字段；格子被再次改动时标记清掉；坏数据跳过", () => {
    const locks = new LockStampRegistry();
    locks.add(spot("vine", "vineWall", ["fire"]));
    setChunkStamp([locks.stamp]);
    const r = rig();
    const warn = console.warn;
    let warned = 0;
    console.warn = () => { warned++; };
    try {
        r.ca.apply("chop", 2, 6);
        assert.deepEqual(Object.keys(r.we.serialize()), ["v", "h", "c"], "没有永久标记时和 3.3 之前一样");
        r.ca.apply("burn", 83, 80);
        assert.equal(r.we.isPermanent(83, 80), true);
        r.nav.setCell(83, 80, 8);   // 别的改动盖上去
        assert.equal(r.we.isPermanent(83, 80), false, "再次改动清掉标记");
        // 坏数据：标记指向没有改动的格子、坐标越界、不是数组
        r.we.deserialize({ v: 1, h: 0, c: [], p: [[2, 2, 5], [99999, 0, 1], "x" as unknown as number[]] });
        assert.equal(warned, 1, "坏数据合并打一次警告");
        assert.equal(r.we.isPermanent(83, 80), false);
    } finally { console.warn = warn; r.done(); setChunkStamp(null); }
});
