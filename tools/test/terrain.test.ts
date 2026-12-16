import { test, assert } from "./run.ts";
import { buildWaterMesh } from "../../src/world/ChunkRenderer.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { Cell, CELL } from "../../src/world/WorldConfig.ts";
import { DECK_CLEARANCE, groundY, spawnPoint, terrainHeight, waterY } from "../../src/world/WorldGen.ts";

test("牧歌坪：无能力可以从出生点走过西溪桥，到草台和后山峰顶", () => {
    const nav = new NavGrid();
    const start = spawnPoint();
    const queue = [[start.gx, start.gz]];
    const seen = new Set<string>();
    const yards = nav.getChunk(0, 0).yards;
    assert.deepEqual(yards.map(y => [y.x, y.z, y.mill]), [[21, 17, true], [11, 29, false], [47, 33, false]]);
    const targets = new Set(["-5,26", "-21,3", "-29,-24"]);
    for (const yard of yards) {
        const x = Math.floor(yard.x / CELL), z = Math.floor(yard.z / CELL);
        assert.equal(nav.kind(x, z), Cell.Structure);
        assert.ok(!nav.walkable(x, z));
        targets.add(x + "," + (z + 2));
    }
    for (let i = 0; i < queue.length && targets.size; i++) {
        const [x, z] = queue[i];
        targets.delete(x + "," + z);
        for (const [a, b] of [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]) {
            if (a < -50 || a > 32 || b < -52 || b > 40) continue;
            const key = a + "," + b;
            if (seen.has(key)) continue;
            seen.add(key);
            if (nav.walkable(a, b)) queue.push([a, b]);
        }
    }
    assert.deepEqual([...targets], []);
    assert.equal(nav.kind(-5, 26), Cell.Bridge);
    assert.ok(groundY(-57, -47) > 30);
    assert.ok(groundY(-41, 7) > groundY(35, 53) + 5);
});

test("路旁小院：栅栏有碰撞，任务区外也能生成农舍，出生路口留空", () => {
    const nav = new NavGrid();
    const start = spawnPoint();
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) {
        if (x * x + z * z <= 25) assert.notEqual(nav.kind(start.gx + x, start.gz + z), Cell.Tree);
    }
    const fence = nav.getChunk(0, 0).kinds.indexOf(Cell.Fence);
    assert.ok(fence >= 0 && !nav.walkable(fence % 32, Math.floor(fence / 32)));
    assert.equal(nav.getChunk(17, 3).yards.length, 1);
});

test("西溪：两级落差、河床、水岸和桥面共用当地水位", () => {
    const nav = new NavGrid();
    const samples = [[-14, -48], [-14, -4], [-8, 32]];
    let last = Infinity;
    for (const [x, z] of samples) {
        const y = waterY(x, z);
        assert.ok(last - y > 1);
        last = y;
        assert.equal(nav.kind(Math.floor(x / CELL), Math.floor(z / CELL)), Cell.Water);
        assert.ok(terrainHeight(x, z) < y - 1);
        assert.ok(terrainHeight(x - 12, z) > y && terrainHeight(x + 12, z) > y);
        assert.equal(groundY(x, z), y + DECK_CLEARANCE);
    }
    assert.equal(groundY(-9, 53), waterY(-9, 53) + DECK_CLEARANCE);
});

test("西溪跨块：两岸相邻水网格共边顶点的高度、深度和白沫权重一致", () => {
    const g = globalThis as any, old = g.Laya;
    g.Laya = {
        VertexMesh: { getVertexDeclaration: () => null },
        PrimitiveMesh: { _createMesh: (_: unknown, v: Float32Array) => v },
    };
    try {
        const edge = (cz: number) => {
            const verts = buildWaterMesh(-1, cz) as unknown as Float32Array;
            const row: number[][] = [];
            for (let i = 0; i < verts.length; i += 10) {
                if (verts[i + 2] === 0 && verts[i + 6] > 0) row.push([...verts.slice(i, i + 10)]);
            }
            return row.sort((a, b) => a[0] - b[0]);
        };
        const north = edge(-1);
        assert.ok(north.length >= 3);
        assert.deepEqual(north, edge(0));
        const south = buildWaterMesh(-1, 0) as unknown as Float32Array;
        assert.ok(south.some((v, i) => i % 10 === 9 && v > 0.5 && south[i - 3] > 0.4));
    } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
});
