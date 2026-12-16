/**
 * 任务 3.13 的测试：五种锁点格子（冰面 10、碎石 11、可破岩石 12、藤蔓墙 13、密灌木 14）的颜色和 3D 模型。
 * 期望值写字面量（计划修订 #51）。
 *
 * ChunkRenderer 和 MeshBuilder 在模块顶层不用 Laya，只在生成 Mesh（Laya.PrimitiveMesh._createMesh）时才用，
 * 所以测试里临时装一个假 Laya：_createMesh 只记下三角形数和数据的校验和，其余属性一律返回占位对象。用完恢复。
 */
import { test, assert } from "./run.ts";
import { COLORS, buildChunkMeshes, cellColor } from "../../src/world/ChunkRenderer.ts";
import { MeshBuilder } from "../../src/world/MeshBuilder.ts";
import { ChunkData, generateChunk } from "../../src/world/WorldGen.ts";
import { CHUNK_CELLS, Cell } from "../../src/world/WorldConfig.ts";

const NEW_KINDS = [Cell.Ice, Cell.Rubble, Cell.CrackedRock, Cell.VineWall, Cell.Thicket];

interface FakeMesh { tris: number; hash: number }

/** 什么都接受的占位对象 */
const STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : STUB),
    apply: () => STUB, construct: () => STUB, set: () => true,
});

function fnv(h: number, b: Uint8Array): number {
    for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; }
    return h;
}

function withFakeLaya<T>(fn: () => T): T {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = new Proxy({}, {
        get: (_t, k) => k === "PrimitiveMesh" ? {
            _createMesh: (_d: unknown, v: Float32Array, idx: Uint16Array): FakeMesh => {
                let h = fnv(2166136261, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
                h = fnv(h, new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength));
                return { tris: idx.length / 3, hash: h };
            },
        } : STUB,
    });
    try { return fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
}

/** 各层三角形数（不算地面层） */
function layerTris(data: ChunkData, kindGlobal: (gx: number, gz: number) => number, far: boolean): Record<string, number> {
    return withFakeLaya(() => {
        const out: Record<string, number> = {};
        for (const m of buildChunkMeshes(data, kindGlobal, far)) {
            if (m.layer === "ground") continue;
            out[m.layer] = (out[m.layer] ?? 0) + (m.mesh as unknown as FakeMesh).tris;
        }
        return out;
    });
}

/** 用无草花装饰的沙地隔离被测模型，避免把环境三角形计进锁点。 */
function bareChunkWith(kind: number, cells: [number, number][]): ChunkData {
    const d = new ChunkData(100, 100);
    d.kinds.fill(Cell.Sand);
    for (const [lx, lz] of cells) d.kinds[lz * CHUNK_CELLS + lx] = kind;
    return d;
}

const ALL_GRASS = () => Cell.Grass;

test("COLORS 里五种新格子都有颜色（字面量），不是缺省的品红", () => {
    assert.deepEqual(COLORS[10], [0.70, 0.86, 0.95]);
    assert.deepEqual(COLORS[11], [0.64, 0.62, 0.58]);
    assert.deepEqual(COLORS[12], [0.32, 0.30, 0.29]);
    assert.deepEqual(COLORS[13], [0.16, 0.34, 0.12]);
    assert.deepEqual(COLORS[14], [0.10, 0.30, 0.18]);
    for (const k of NEW_KINDS) assert.notDeepEqual(COLORS[k], [1, 0, 1], `格子 ${k}`);
});

test("cellColor 对五种新格子不返回品红，也不按地貌调色（长风原、北域、荒原都一样）", () => {
    // (0,0) 出生点附近、(3000,-2000)、(-5000,4000)：不同地貌
    for (const [wx, wz] of [[1, 1], [3000, -2000], [-5000, 4000]]) {
        for (const k of NEW_KINDS) {
            const c = cellColor(k, wx, wz);
            assert.notDeepEqual(c, [1, 0, 1], `格子 ${k} 在 (${wx},${wz})`);
            assert.deepEqual(c, COLORS[k], `格子 ${k} 在 (${wx},${wz})`);
        }
    }
    // 不认识的格子仍然是品红（缺省分支没改）
    assert.deepEqual(cellColor(99, 0, 0), [1, 0, 1]);
});

test("小地图上新格子和相邻的普通格子颜色差得开（RGB 欧氏距离 ≥ 0.09）", () => {
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // 小地图上水是固定的 (0.22, 0.45, 0.78)（Minimap 里写死），冰面要和它分开
    const water = [0.22, 0.45, 0.78];
    const near: Record<number, number[][]> = {
        [Cell.Ice]: [water, COLORS[Cell.Sand], COLORS[Cell.Grass]],
        [Cell.Rubble]: [COLORS[Cell.Rock], COLORS[Cell.Grass], COLORS[Cell.Road]],
        [Cell.CrackedRock]: [COLORS[Cell.Rock], COLORS[Cell.Rubble], COLORS[Cell.Grass], COLORS[Cell.Mountain]],
        [Cell.VineWall]: [COLORS[Cell.Grass], COLORS[Cell.Bush], COLORS[Cell.Tree], COLORS[Cell.Thicket]],
        [Cell.Thicket]: [COLORS[Cell.Grass], COLORS[Cell.Bush], COLORS[Cell.Tree]],
    };
    for (const k of NEW_KINDS)
        for (const o of near[k]) assert.ok(dist(COLORS[k], o) >= 0.09, `格子 ${k} 和 ${o} 太接近：${dist(COLORS[k], o)}`);
});

test("每种新格子单独一格都会生成非空网格（近处，字面量三角形数）", () => {
    const at: [number, number][] = [[16, 16]];
    assert.deepEqual(layerTris(bareChunkWith(Cell.Ice, at), ALL_GRASS, false), { base: 2 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.Rubble, at), ALL_GRASS, false), { granite: 36, strata: 24 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.CrackedRock, at), ALL_GRASS, false), { base: 20, granite: 47 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.VineWall, at), ALL_GRASS, false), { base: 10, leafcard: 20 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.Thicket, at), ALL_GRASS, false), { base: 24, leafcard: 56 });
});

test("远处（far）只放简化版：碎石只靠地面，其余减面", () => {
    const at: [number, number][] = [[16, 16]];
    assert.deepEqual(layerTris(bareChunkWith(Cell.Ice, at), ALL_GRASS, true), { base: 2 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.Rubble, at), ALL_GRASS, true), {});
    assert.deepEqual(layerTris(bareChunkWith(Cell.CrackedRock, at), ALL_GRASS, true), { base: 20, granite: 25 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.VineWall, at), ALL_GRASS, true), { base: 10, leafcard: 12 });
    assert.deepEqual(layerTris(bareChunkWith(Cell.Thicket, at), ALL_GRASS, true), { leafcard: 32 });
});

test("相邻的藤蔓墙连成一面墙：中间不画侧面（单格 10 个墙体三角形，两格 16，三格一排 22）", () => {
    const wallTris = (cells: [number, number][]) => layerTris(bareChunkWith(Cell.VineWall, cells), ALL_GRASS, false).base;
    assert.equal(wallTris([[16, 16]]), 10);
    assert.equal(wallTris([[16, 16], [17, 16]]), 16);
    assert.equal(wallTris([[16, 16], [17, 16], [18, 16]]), 22);
    // 块边上的墙看相邻块的格子：相邻块也是藤蔓墙时，朝块外的那一面不画
    const edge = bareChunkWith(Cell.VineWall, [[31, 16]]);
    const outside = (gx: number, gz: number) => gx === 100 * CHUNK_CELLS + 32 && gz === 100 * CHUNK_CELLS + 16 ? Cell.VineWall : Cell.Grass;
    assert.equal(layerTris(edge, ALL_GRASS, false).base, 10);
    assert.equal(layerTris(edge, outside, false).base, 8);
});

test("竖排两格藤蔓墙（南北方向）也连成墙：上面一格不画南侧、下面一格不画北侧（3.13 复核建议 1）", () => {
    const wallTris = (cells: [number, number][]) => layerTris(bareChunkWith(Cell.VineWall, cells), ALL_GRASS, false).base;
    // 单格 10 = 顶面 2 + 四个侧面 8；竖排两格 = 2 × 10 − 挨着的两个侧面 4 = 16
    assert.equal(wallTris([[16, 16], [16, 17]]), 16);
    assert.equal(wallTris([[16, 16], [16, 17], [16, 18]]), 22);
});

test("朝南跨块的藤蔓墙连成一面墙：块 (100,100) 最下一行和块 (100,101) 第一行（3.13 复核建议 1）", () => {
    const G = 100 * CHUNK_CELLS;
    // 上面的块：墙在 [16,31]，下面的块里 (gx, gz) = (G+16, G+32) 也是藤蔓墙 => 南侧不画
    const upper = bareChunkWith(Cell.VineWall, [[16, 31]]);
    const below = (gx: number, gz: number) => gx === G + 16 && gz === G + 32 ? Cell.VineWall : Cell.Grass;
    assert.equal(layerTris(upper, ALL_GRASS, false).base, 10);
    assert.equal(layerTris(upper, below, false).base, 8);
    // 下面的块：墙在 [16,0]，上面的块里 (G+16, G+31) 也是藤蔓墙 => 北侧不画
    const lower = new ChunkData(100, 101);
    lower.kinds.fill(Cell.Sand);
    lower.kinds[0 * CHUNK_CELLS + 16] = Cell.VineWall;
    const above = (gx: number, gz: number) => gx === G + 16 && gz === G + 31 ? Cell.VineWall : Cell.Grass;
    assert.equal(layerTris(lower, ALL_GRASS, false).base, 10);
    assert.equal(layerTris(lower, above, false).base, 8);
    // 两块合起来：2 × 10 − 4 = 16，和同一块里竖排两格一样
    assert.equal(layerTris(upper, below, false).base + layerTris(lower, above, false).base, 16);
});

test("一整块全是藤蔓墙 / 密灌木 / 可破岩石：三角形数（字面量，性能估算用）", () => {
    const full = (kind: number, far: boolean) => {
        const d = new ChunkData(100, 100);
        d.kinds.fill(kind);
        const t = layerTris(d, () => kind, far);
        return Object.values(t).reduce((a, b) => a + b, 0);
    };
    assert.equal(full(Cell.VineWall, false), 22528);
    assert.equal(full(Cell.VineWall, true), 14336);
    assert.equal(full(Cell.Thicket, false), 81920);
    assert.equal(full(Cell.CrackedRock, false), 68608);
    // 对照：一整块普通灌木、普通岩石
    assert.equal(full(Cell.Bush, false), 71544);
    assert.equal(full(Cell.Rock, false), 46599);
});

test("晴日牧歌场景基线（6 个真实块 × 近 / 远网格校验和）", () => {
    const cache = new Map<string, ChunkData>();
    const chunk = (cx: number, cz: number) => {
        const k = cx + "," + cz;
        let c = cache.get(k);
        if (!c) { c = generateChunk(cx, cz); cache.set(k, c); }
        return c;
    };
    const N = CHUNK_CELLS;
    const kg = (gx: number, gz: number) => chunk(Math.floor(gx / N), Math.floor(gz / N)).kindLocal(((gx % N) + N) % N, ((gz % N) + N) % N);
    const enc = new TextEncoder();
    const sum = (cx: number, cz: number, far: boolean) => withFakeLaya(() => {
        let h = 2166136261;
        for (const m of buildChunkMeshes(chunk(cx, cz), kg, far)) {
            h = fnv(h, enc.encode(m.layer));
            const f = m.mesh as unknown as FakeMesh;
            h = fnv(h, new Uint8Array(new Uint32Array([f.hash, f.tris]).buffer));
        }
        return h;
    });
    const got = [[0, 0], [1, 0], [3, 2], [-2, 5], [6, -4], [-7, -3]].flatMap(([cx, cz]) => [sum(cx, cz, false), sum(cx, cz, true)]);
    // 这几块都没有 10~14 号格子
    for (const [cx, cz] of [[0, 0], [1, 0], [3, 2], [-2, 5], [6, -4], [-7, -3]])
        for (const k of chunk(cx, cz).kinds) assert.ok(k < 10 || k === Cell.Structure || k === Cell.Fence, `块 (${cx},${cz}) 有格子 ${k}`);
    assert.deepEqual(got, EXPECTED_SUMS);
});

/** 晴日牧歌近远景基线，含折面岩石、分层树冠和瓦顶磨坊。 */
const EXPECTED_SUMS = [
    2158661136, 1132987505, 144172677, 342429522, 1871912831, 1935272414,
    2367010677, 517582991, 1204661160, 2107338789, 2621529231, 1034440296,
];

test("木栅和帆架：横梁、斜梁和竖梁有封口，截面保持宽度和厚度", () => {
    for (const [x, y] of [[2, 0], [1.2, 1.6], [0, -2]]) {
        const m = new MeshBuilder();
        const points: number[][] = [];
        m.quad = (a, b, c, d) => { points.push(a, b, c, d); };
        m.beam(0, 0, x, y, 1, 0.2, 0.16, [1, 1, 1]);
        assert.equal(points.length, 24);
        for (const [u, v, z] of points) {
            assert.ok(Math.abs(Math.abs(u * y - v * x) / 2 - 0.1) < 1e-6);
            assert.ok(Math.abs(Math.abs(z - 1) - 0.08) < 1e-6);
        }
    }
});
