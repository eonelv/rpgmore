/**
 * 任务 5.10 的测试：山体台地（高度钩子 + 判定）、灵桥（跨度约束 + 印章）、白天残桥、
 * lockAudit 的灵视和滑翔维度（缺省关时结果不变）、滑翔跨越距离、画面（灵桥、灵门的层和颜色）。
 * 期望值写字面量（计划修订 #51）。世界生成用固定种子，同一位置每次结果相同。
 *
 * 用到的真实地形：
 * - 块 (2,2) 正中（世界 160,160）：平坦草地，原地面高度约 0.15 米（同 lockspots.test）；
 * - 格子 (-308..-291, -334)：一行草地 | 14 格水 | 草地，水面地面高度 -1.85 米（铺灵桥用）。
 */
import { test, assert } from "./run.ts";
import { baseTerrainHeight, generateChunk, groundY, setChunkStamp, setHeightHook, terrainHeight } from "../../src/world/WorldGen.ts";
import { CELL, CHUNK_CELLS, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { lockSpotFromProps } from "../../src/world/LockStamps.ts";
import {
    GLIDE_RATIO, SPIRIT_BRIDGE_SPAN_CELLS, TERRACE_RISE_MIN, TERRACE_SLOPE_MIN, SpiritBridgeRegistry, TerraceRegistry,
    checkSpiritBridge, checkTerrace, glideReach, spiritBridgeDayVisible, stampSpiritBridge,
} from "../../src/world/TerrainStamps.ts";
import { COLORS, buildChunkMeshes, setSpiritBridgeNight, shallowShoreDepth } from "../../src/world/ChunkRenderer.ts";
import { MAP_TERRACE_COLOR } from "../../src/ui/Minimap.ts";
import { auditSpots, auditedAbilities, canReach, glideLandings } from "../lockAudit.ts";

const N = CHUNK_CELLS;

/** 挂上高度钩子跑 fn，用完一定撤掉（钩子是全局的） */
function withHeight<T>(reg: TerraceRegistry, fn: () => T): T {
    setHeightHook(reg.hook);
    try { return fn(); } finally { setHeightHook(null); }
}

// ───────────────────────── 数值 ─────────────────────────

test("数值：台地 8 米、坡度 0.5、灵桥 10 格；滑翔比 8 由 16 / 2 算出", () => {
    assert.equal(TERRACE_RISE_MIN, 8);
    assert.equal(TERRACE_SLOPE_MIN, 0.5);
    assert.equal(SPIRIT_BRIDGE_SPAN_CELLS, 10);
    assert.equal(GLIDE_RATIO, 8);
});

test("滑翔跨越距离：落差 × 8；落差 ≤ 0 为 0", () => {
    assert.equal(glideReach(8), 64);
    assert.equal(glideReach(6), 48);
    assert.equal(glideReach(60), 480, "设计 05 §4.3：60 米高的山峰能滑约 480 米");
    assert.equal(glideReach(0), 0);
    assert.equal(glideReach(-3), 0);
});

// ───────────────────────── 山体台地 ─────────────────────────

test("台地判定：高出周围 ≥ 8 米且四周陡坡才算；差一米不算（合成地形，平地高 0）", () => {
    // 合成的台地：平顶半径 10、坡宽 8，平顶高 top，坡上线性降到 0，外面是 0
    const shape = (top: number, slope: number) => (wx: number, wz: number) => {
        const d = Math.hypot(wx, wz);
        // 1e-6：采样点正好落在圆上时 hypot 有舍入误差，按圆内算
        if (d <= 10 + 1e-6) return top;
        if (d >= 10 + slope) return 0;
        return top * (10 + slope - d) / slope;
    };
    const t = (slope: number) => ({ x: 0, z: 0, radius: 10, slope });
    const ok = checkTerrace(t(8), shape(8, 8));
    assert.equal(ok.ok, true, ok.errors.join("；"));
    assert.equal(ok.rise.toFixed(3), "8.000");
    assert.equal(ok.minSlope.toFixed(3), "1.000");
    // 差一米：高出 7 米不算
    const low = checkTerrace(t(8), shape(7, 8));
    assert.equal(low.ok, false);
    assert.equal(low.rise.toFixed(3), "7.000");
    assert.deepEqual(low.errors, ["高出周围 7.0 米，应 ≥ 8 米"]);
    // 坡太缓：高出 8 米，但坡宽 20 米（坡度 0.4 < 0.5），能走上去，不算
    const gentle = checkTerrace(t(20), shape(8, 20));
    assert.equal(gentle.ok, false);
    assert.equal(gentle.minSlope.toFixed(3), "0.400");
    assert.deepEqual(gentle.errors, ["四周最缓的坡度 0.40，应 ≥ 0.5（陡坡不可走）"]);
    // 刚好 0.5（坡宽 16）算
    assert.equal(checkTerrace(t(16), shape(8, 16)).ok, true);
});

test("台地注册（真实地形，块 2,2）：rise 10 合格并抬高地面；rise 9 实际只高出 7.8 米，不合格不登记", () => {
    const reg = new TerraceRegistry();
    const bad = reg.add({ id: "low", x: 160, z: 160, radius: 10, rise: 9, slope: 8 });
    assert.equal(bad.ok, false);
    assert.equal(bad.rise.toFixed(3), "7.829");
    assert.equal(reg.all.length, 0, "不合格的不登记");
    const good = reg.add({ id: "t", x: 160, z: 160, radius: 10, rise: 10, slope: 8 });
    assert.equal(good.ok, true, good.errors.join("；"));
    assert.equal(good.rise.toFixed(3), "8.829");
    assert.equal(good.minSlope.toFixed(3), "1.142");
    assert.equal(reg.all.length, 1);
    // 没挂钩子：高度和原来一样
    const h0 = terrainHeight(160, 160);
    assert.equal(h0.toFixed(4), "0.1477");
    withHeight(reg, () => {
        // 平顶：圆内原地面最高处（约 0.82 米）+ 10
        assert.equal(terrainHeight(160, 160).toFixed(3), "10.820");
        assert.equal(groundY(165, 160).toFixed(3), "10.820");
        // baseTerrainHeight 不受钩子影响
        assert.equal(baseTerrainHeight(160, 160), h0);
        // 坡脚以外不改
        assert.equal(terrainHeight(160 + 30, 160), (() => { setHeightHook(null); const v = terrainHeight(190, 160); setHeightHook(reg.hook); return v; })());
    });
    assert.equal(terrainHeight(160, 160), h0, "撤掉钩子后恢复");
});

test("台地印章：坡上的格子改成山体，平顶和坡脚外不动；不带攀爬上不去", () => {
    const reg = new TerraceRegistry();
    assert.equal(reg.add({ id: "t", x: 160, z: 160, radius: 10, rise: 10, slope: 8 }).ok, true);
    setHeightHook(reg.hook);
    setChunkStamp([reg.stamp]);
    try {
        const c = generateChunk(2, 2);
        const at = (wx: number, wz: number) => c.kindLocal(Math.floor(wx / CELL) - 2 * N, Math.floor(wz / CELL) - 2 * N);
        assert.notEqual(at(160, 160), Cell.Mountain, "平顶中心");
        assert.equal(at(160 + 14, 160), Cell.Mountain, "坡上");
        assert.equal(at(160, 160 - 14), Cell.Mountain, "坡上");
        assert.notEqual(at(160 + 24, 160), Cell.Mountain, "坡脚外");
        // 一圈坡都是山体：从外面到中心的四个方向都要过山体
        assert.equal(isWalkableFor(Cell.Mountain, 0), false);
        assert.equal(isWalkableFor(Cell.Mountain, ABILITY_BITS.climb), true);
        assert.equal(reg.onTop(160, 160), true);
        assert.equal(reg.onTop(160 + 14, 160), false);
    } finally {
        setChunkStamp(null);
        setHeightHook(null);
    }
});

// ───────────────────────── 灵桥 ─────────────────────────

const ROW_GX = -308, ROW_GZ = -334;

test("灵桥跨度：桥下 14 格水合格；只跨 9 格不合格（放不下不缩短、不铺）", () => {
    const nav = new NavGrid();
    const kindAt = (gx: number, gz: number) => nav.kind(gx, gz);
    // 草地 | 14 格水 | 草地
    const row: number[] = [];
    for (let i = 0; i < 17; i++) row.push(nav.kind(ROW_GX + i, ROW_GZ));
    assert.deepEqual(row, [1, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1, 1]);
    const ok = checkSpiritBridge({ id: "a", gx: ROW_GX, gz: ROW_GZ, alongX: true, length: 16 }, kindAt, groundY);
    assert.equal(ok.ok, true, ok.errors.join("；"));
    assert.equal(ok.span, 14);
    // 刚好 10 格也合格
    assert.equal(checkSpiritBridge({ id: "b", gx: ROW_GX + 1, gz: ROW_GZ, alongX: true, length: 10 }, kindAt, groundY).ok, true);
    // 只跨 9 格：不合格
    const short = checkSpiritBridge({ id: "c", gx: ROW_GX + 1, gz: ROW_GZ, alongX: true, length: 9 }, kindAt, groundY);
    assert.equal(short.ok, false);
    assert.equal(short.span, 9);
    assert.deepEqual(short.errors, ["桥下只跨 9 格，应 ≥ 10 格"]);
    // 注册表：不合格的不登记
    const reg = new SpiritBridgeRegistry();
    assert.equal(reg.add({ id: "c", gx: ROW_GX + 1, gz: ROW_GZ, alongX: true, length: 9 }, kindAt, groundY).ok, false);
    assert.equal(reg.all.length, 0);
    assert.equal(reg.add({ id: "a", gx: ROW_GX, gz: ROW_GZ, alongX: true, length: 16 }, kindAt, groundY).ok, true);
    assert.equal(reg.all.length, 1);
});

test("灵桥防滑翔：桥头 3 米内有高出 2 米以上的起飞点就不合格", () => {
    const kindAt = (gx: number) => (gx >= 1 && gx <= 12 ? Cell.Water : Cell.Grass);
    const b = { id: "x", gx: 0, gz: 0, alongX: true, length: 14 };
    // 平地：合格
    assert.equal(checkSpiritBridge(b, kindAt, () => 0).ok, true);
    // 起点桥头 (0,0) 中心在 (1,1)，旁边 2 米处有个 2.5 米高的土包
    const hill = (wx: number, wz: number) => (Math.hypot(wx - 3, wz - 1) < 0.6 ? 2.5 : 0);
    const r = checkSpiritBridge(b, kindAt, hill);
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors, ["桥头 (0, 0) 周围 3 米内有高出 2.5 米的起飞点，应 ≤ 2 米"]);
    // 正好 2 米：允许
    assert.equal(checkSpiritBridge(b, kindAt, (wx, wz) => (Math.hypot(wx - 3, wz - 1) < 0.6 ? 2 : 0)).ok, true);
});

test("灵桥印章：只改桥覆盖的格子；没有灵视走不过，开灵视能走", () => {
    const nav0 = new NavGrid();
    const reg = new SpiritBridgeRegistry();
    assert.equal(reg.add({ id: "a", gx: ROW_GX, gz: ROW_GZ, alongX: true, length: 16 }, (x, z) => nav0.kind(x, z), groundY).ok, true);
    setChunkStamp([reg.stamp]);
    try {
        const nav = new NavGrid();
        const row: number[] = [];
        for (let i = -1; i < 17; i++) row.push(nav.kind(ROW_GX + i, ROW_GZ));
        assert.deepEqual(row, [1, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1]);
        // 隔壁一行不动
        assert.equal(nav.kind(ROW_GX + 5, ROW_GZ + 1), nav0.kind(ROW_GX + 5, ROW_GZ + 1));
        assert.equal(nav.walkable(ROW_GX + 5, ROW_GZ), false);
        assert.equal(nav.walkable(ROW_GX + 5, ROW_GZ, ABILITY_BITS.spiritSight), true);
    } finally {
        setChunkStamp(null);
    }
    // 单独对块调用：返回改了的格子数（这一行在块 (-10,-11) 里的 16 格）
    const c = generateChunk(-10, -11);
    assert.equal(stampSpiritBridge(c, { id: "a", gx: ROW_GX, gz: ROW_GZ, alongX: true, length: 16 }), 16);
    assert.equal(stampSpiritBridge(c, { id: "a", gx: ROW_GX, gz: ROW_GZ, alongX: true, length: 16 }), 0, "再铺一次没有变化");
});

test("白天残桥：两端各露出 ceil(长 × 0.3) 格，中间断开", () => {
    const vis = (len: number) => Array.from({ length: len }, (_, i) => (spiritBridgeDayVisible(i, len) ? 1 : 0)).join("");
    assert.equal(vis(10), "1110000111");
    assert.equal(vis(14), "11111000011111");
    assert.equal(vis(3), "101");
    assert.equal(vis(1), "1");
    assert.equal(spiritBridgeDayVisible(0, 0), false);
});

// ───────────────────────── 画面 ─────────────────────────

/** 和 cellvisuals.test 一样的假 Laya：_createMesh 只记三角形数 */
const STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : STUB),
    apply: () => STUB, construct: () => STUB, set: () => true,
});
function spiritTris(kinds: (lx: number, lz: number) => number): number {
    const g = globalThis as any, old = g.Laya;
    g.Laya = new Proxy({}, { get: (_t, k) => (k === "PrimitiveMesh" ? { _createMesh: (_d: unknown, _v: Float32Array, idx: Uint16Array) => ({ tris: idx.length / 3 }) } : STUB) });
    try {
        const d = generateChunk(100, 100);
        for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) d.kinds[lz * N + lx] = kinds(lx, lz);
        const kg = (gx: number, gz: number) => {
            const lx = gx - 100 * N, lz = gz - 100 * N;
            return lx >= 0 && lz >= 0 && lx < N && lz < N ? d.kinds[lz * N + lx] : Cell.Grass;
        };
        let n = 0;
        for (const m of buildChunkMeshes(d, kg, false)) if (m.layer === "spirit") n += (m.mesh as any).tris;
        return n;
    } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
}

test("画面：灵桥、灵门在单独的半透明层；白天残桥比夜晚少画；颜色冷色", () => {
    // 一行 10 格灵桥（lz = 5，lx 2..11），两边是水
    const bridge = (lx: number, lz: number) => (lz === 5 && lx >= 2 && lx <= 11 ? Cell.SpiritBridge : lz >= 3 && lz <= 7 ? Cell.Water : Cell.Grass);
    setSpiritBridgeNight(() => true);
    const night = spiritTris(bridge);
    setSpiritBridgeNight(() => false);
    const day = spiritTris(bridge);
    // 夜晚：10 格桥面各 2 + 两侧长边各 10 格 × 2 + 两端各 2 = 20 + 40 + 4 = 64
    assert.equal(night, 64);
    // 白天：两端各 3 格（共 6 格）：桥面 12 + 长边 6 × 2 × 2 = 24 + 两端 4 = 40
    assert.equal(day, 40);
    // 灵门：一格，两根立柱 + 一道横梁 = 6
    assert.equal(spiritTris((lx, lz) => (lx === 4 && lz === 4 ? Cell.SpiritGate : Cell.Grass)), 6);
    // 没有灵桥、灵门：spirit 层没有东西
    assert.equal(spiritTris(() => Cell.Grass), 0);
    // 颜色：冷色（蓝分量最大），和木桥（暖色）不同
    const sb = COLORS[Cell.SpiritBridge], sg = COLORS[Cell.SpiritGate], wb = COLORS[Cell.Bridge];
    assert.deepEqual(sb, [0.55, 0.78, 0.95]);
    assert.deepEqual(sg, [0.62, 0.55, 0.90]);
    assert.ok(sb[2] > sb[0] && sg[2] > sg[0] && wb[0] > wb[2]);
    assert.deepEqual([...MAP_TERRACE_COLOR], [0.74, 0.66, 0.48]);
});

test("浅水岸：离岸一格以内的深水顶点深度压到 0.3，离岸两格以外不变（设计 05 §4.1）", () => {
    // 岸（深度 ≤ 0）旁边的深水（0.8）压到 0.3
    assert.equal(shallowShoreDepth(0.8, 0, 0.8, 0.8, 0.8), 0.3);
    assert.equal(shallowShoreDepth(0.8, -0.2, 0.8, 0.8, 0.8), 0.3);
    // 离岸两格：四邻都是水，不变
    assert.equal(shallowShoreDepth(0.8, 0.4, 0.9, 0.7, 0.6), 0.8);
    // 本来就比 0.3 浅：不变（不加深）
    assert.equal(shallowShoreDepth(0.1, 0, 0.1, 0.1, 0.1), 0.1);
    // 正好 0.3：不变
    assert.equal(shallowShoreDepth(0.3, 0, 0.3, 0.3, 0.3), 0.3);
});

// ───────────────────────── lockAudit ─────────────────────────

test("lockAudit 缺省（不开新维度）：能检查的能力是 5.10 的五项加 5.18 的雷（雷门圈），灵视、滑翔锁点仍然跳过", () => {
    assert.deepEqual(auditedAbilities(), ["swim", "climb", "fire", "ice", "breakRock", "thunder"]);
    assert.deepEqual(auditedAbilities({ spiritSight: true, glide: true }), ["swim", "climb", "fire", "ice", "breakRock", "thunder", "spiritSight", "glide"]);
    const sp = (id: string, needs: string[]) => lockSpotFromProps({ spotId: id, needs }, 160, 160, id);
    const r = auditSpots([sp("s", ["spiritSight"]), sp("g", ["glide"])]);
    assert.deepEqual(r.map(x => x.status), ["skip", "skip"]);
});

test("lockAudit 灵视维度：水中小岛只连一座灵桥，不带灵视走不到、带灵视走得到", () => {
    // 合成地形：21×21 的水，正中 3×3 的岛，岛到西岸一条 9 格灵桥。窗口里绕不过去，只能过桥
    const nav = new NavGrid();
    // 块 (2,2) 一带：实测 29×29 格内落差只有 3.05 米，不够起滑（块 (100,100) 有 19 米落差，滑翔能飞过去）
    const cx = 2 * N + 16, cz = 2 * N + 16;
    for (let dz = -14; dz <= 14; dz++)
        for (let dx = -14; dx <= 14; dx++)
            nav.setCell(cx + dx, cz + dz, Math.max(Math.abs(dx), Math.abs(dz)) <= 10 ? Cell.Water : Cell.Grass);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nav.setCell(cx + dx, cz + dz, Cell.Grass);
    for (let dx = -10; dx <= -2; dx++) nav.setCell(cx + dx, cz, Cell.SpiritBridge);
    const target = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL };
    const start = { gx: cx - 12, gz: cz };
    assert.equal(canReach(nav, target, start, 0, 14), false, "不带灵视");
    assert.equal(canReach(nav, target, start, ABILITY_BITS.swim, 14), true, "对照：游泳能过");
    assert.equal(canReach(nav, target, start, ABILITY_BITS.spiritSight, 14), true, "带灵视过灵桥");
    // 滑翔开着也过不去：岛和岸都是平地，落差不够起滑
    assert.equal(canReach(nav, target, start, ABILITY_BITS.glide, 14, true), false, "滑翔跨不过平地水面");
});

test("lockAudit 滑翔维度：从台地顶上起飞能跨过去，不带滑翔下不去也跨不过；落差不足不能起滑", () => {
    // 台地平顶高约 10.8 米，周围地面约 0~4 米。从平顶边缘往外滑：
    const reg = new TerraceRegistry();
    assert.equal(reg.add({ id: "t", x: 160, z: 160, radius: 10, rise: 10, slope: 8 }).ok, true);
    setHeightHook(reg.hook);
    setChunkStamp([reg.stamp]);
    try {
        const nav = new NavGrid();
        // 平顶上一格往 +x 滑
        const gx = Math.floor(168 / CELL), gz = Math.floor(160 / CELL);
        const got: number[] = [];
        glideLandings(nav, gx, gz, 1, 0, 0, 40, (x) => got.push(x - gx));
        // 坡上是山体，不带攀爬不能落；坡脚外（≥ 9 格）的草地能落
        // 往外第 1~4 格在坡上（山体），第 5 格起是坡脚外的地面
        assert.ok(got.length > 0, "能落到坡脚外");
        assert.equal(got[0], 5);
        // 落差不足：从坡脚外的平地起飞，什么也落不到
        const flat: number[] = [];
        glideLandings(nav, gx + 12, gz, 1, 0, 0, 40, (x) => flat.push(x));
        assert.deepEqual(flat, []);
    } finally {
        setChunkStamp(null);
        setHeightHook(null);
    }
});

test("lockAudit：场景缺省结果（40 个锁点，通过 26、跳过 14、0 错误；5.18 加了四区 27 个，挂上 layout5 的台地、灵桥；三个雷门圈锁点通过）", async () => {
    const { readFileSync } = await import("node:fs");
    const { parseScene, buildTerrain } = await import("../lockAudit.ts");
    const text = readFileSync(new URL("../../assets/Scene.ls", import.meta.url), "utf8");
    const s = parseScene(text);
    const terrain = buildTerrain(s.towns, s.spots);
    assert.deepEqual(terrain.errors, []);
    const res = auditSpots(s.spots, s.towns, undefined, {}, terrain);
    assert.equal(res.length, 40);
    assert.equal(res.filter(r => r.status === "pass").length, 26);
    assert.equal(res.filter(r => r.status === "skip").length, 14);
    assert.deepEqual(res.flatMap(r => r.errors), []);
    assert.deepEqual(res.filter(r => r.status === "skip").map(r => r.id), [
        "changfeng_windmillTop", "changfeng_mugeWell", "changfeng_floatStone", "chifeng_wanfengScroll", "chifeng_glideLanding",
        "mingyue_glideToIsland",
        "miwu_fireflyGate", "miwu_fogAltar", "miwu_cliffFar",
        "qixia_bridgeCliff", "qixia_windTop",
        "canglong_cloudLadder", "canglong_peakTop", "canglong_poisonMine",
    ]);
    for (const id of ["mingyue_lightningRod", "qixia_bronzeCauldron", "canglong_thunderGate", "mingyue_iceCave"]) {
        assert.equal(res.find(r => r.id === id)!.status, "pass", id);
    }
});
