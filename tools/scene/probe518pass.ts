/**
 * 5.18 断云崖雷门通道探针：门格子、雷石位置、通道坡度；门关/开 × 能力 组合下 雷石→主路、主路→脊路 的步行距离（八邻接）。
 * 用法：cd tools && npx tsx scene/probe518pass.ts
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockStampRegistry } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { THUNDER_PASS_LAYOUT, thunderPassCells, thunderPassFront } from "../../src/data/Terrain.ts";
import { MECHANISMS } from "../../src/data/Mechanisms.ts";
import { buildTerrain, passableFor } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";

const c = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const tr = new TownRegistry(); for (const x of c.towns) tr.add(x);
const lr = new LockStampRegistry(); for (const x of c.spots) lr.add(x);
const t = buildTerrain(c.towns, c.spots);
setHeightHook([t.terraces.hook, t.islets.hook, t.passes.hook, lr.heightHook]);
setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.passes.stamp, t.bridges.stamp]);
const nav = new NavGrid();
const P = THUNDER_PASS_LAYOUT[0];
const cells = thunderPassCells(P);
const stone = MECHANISMS.find(m => m.id === "canglong_duanyunStone")!;
console.log(`通道 ${P.id}：地面 ${cells.floor.length} 格，门 ${cells.gate.length} 格 ${JSON.stringify(cells.gate)}`);
console.log(`雷石 (${stone.x}, ${stone.z}) = thunderPassFront ${JSON.stringify(thunderPassFront(P))}`);
console.log(`门格子种类：${cells.gate.map(([x, z]) => nav.kind(x, z)).join(",")}；地面格子非道路：${cells.floor.filter(([x, z]) => nav.kind(x, z) !== Cell.Road).length}`);
const ye = groundY(P.ex, P.ez), yw = groundY(P.wx, P.wz), len = Math.hypot(P.wx - P.ex, P.wz - P.ez);
console.log(`东口高 ${ye.toFixed(2)}，西口高 ${yw.toFixed(2)}，长 ${len.toFixed(1)} 米，坡度 ${(Math.abs(ye - yw) / len).toFixed(3)}`);
let maxStep = 0;
for (const [x, z] of cells.floor) for (const [dx, dz] of [[1, 0], [0, 1]]) {
    if (!cells.floor.some(([a, b]) => a === x + dx && b === z + dz)) continue;
    maxStep = Math.max(maxStep, Math.abs(groundY((x + .5) * CELL, (z + .5) * CELL) - groundY((x + dx + .5) * CELL, (z + dz + .5) * CELL)));
}
console.log(`通道里相邻格最大高差 ${maxStep.toFixed(2)} 米`);

const gateSet = new Set(cells.gate.map(([x, z]) => `${x},${z}`));
const H = 260;
/** 八邻接距离（斜走不切角），from 世界坐标 → 任一目标格子集合 */
function dist(mask: number, open: boolean, fx: number, fz: number, goal: (gx: number, gz: number) => boolean): number {
    const ox = Math.floor(fx / CELL) - H, oz = Math.floor(fz / CELL) - H, w = 2 * H + 1;
    const d = new Float64Array(w * w).fill(Infinity);
    const pass = (gx: number, gz: number) => (open && gateSet.has(`${gx},${gz}`)) ? true : passableFor(nav.kind(gx, gz), mask);
    // 起点：离 (fx,fz) 最近的可走格子
    let s = -1, best = Infinity;
    for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) {
        const gx = Math.floor(fx / CELL) + x, gz = Math.floor(fz / CELL) + z;
        if (pass(gx, gz) && x * x + z * z < best) { best = x * x + z * z; s = (gz - oz) * w + (gx - ox); }
    }
    if (s < 0) return NaN;
    // 简单 Dijkstra（二叉堆）
    const heap: [number, number][] = [[0, s]]; d[s] = 0;
    const push = (v: [number, number]) => { heap.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
        const [dd, i] = pop(); if (dd > d[i]) continue;
        const lx = i % w, lz = (i / w) | 0, gx = lx + ox, gz = lz + oz;
        if (goal(gx, gz)) return dd * CELL;
        for (let ddz = -1; ddz <= 1; ddz++) for (let ddx = -1; ddx <= 1; ddx++) {
            if (!ddx && !ddz) continue;
            const nx = lx + ddx, nz = lz + ddz; if (nx < 0 || nz < 0 || nx >= w || nz >= w) continue;
            if (!pass(gx + ddx, gz + ddz)) continue;
            if (ddx && ddz && (!pass(gx + ddx, gz) || !pass(gx, gz + ddz))) continue;
            const nd = dd + (ddx && ddz ? Math.SQRT2 : 1), j = nz * w + nx;
            if (nd < d[j]) { d[j] = nd; push([nd, j]); }
        }
    }
    return Infinity;
}
// 主路：x∈[-92,-68] 的道路格（通道西口附近 z∈[-1960,-1840]）
const mainRoad = (gx: number, gz: number) => { const x = (gx + .5) * CELL, z = (gz + .5) * CELL; return x >= -92 && x <= -68 && z >= -1960 && z <= -1840 && nav.kind(gx, gz) === Cell.Road && !(gx * CELL > -75 && Math.abs(z - P.wz) < 6); };
// 门西侧的通道格子（沿轴线过了门）
const westOfGate = (gx: number, gz: number) => cells.floor.some(([a, b]) => a === gx && b === gz) && ((gx + .5) * CELL - P.ex) * (P.wx - P.ex) + ((gz + .5) * CELL - P.ez) * (P.wz - P.ez) > (P.gateFrom + P.gateLen + 2) * len;
const masks: [string, number][] = [["不带能力", 0], ["游泳", ABILITY_BITS.swim], ["攀爬", ABILITY_BITS.climb], ["破岩", ABILITY_BITS.breakRock],
    ["火冰", ABILITY_BITS.fire | ABILITY_BITS.ice], ["全部（不含攀爬）", ABILITY_BITS.swim | ABILITY_BITS.fire | ABILITY_BITS.ice | ABILITY_BITS.breakRock]];
for (const [label, m] of masks) {
    const closed = dist(m, false, stone.x!, stone.z!, mainRoad), opened = dist(m, true, stone.x!, stone.z!, mainRoad);
    const cw = dist(m, false, stone.x!, stone.z!, westOfGate);
    console.log(`${label}：雷石→主路 门关 ${closed.toFixed(0)} 米，门开 ${opened.toFixed(0)} 米；门关时雷石→门西通道 ${cw.toFixed(0)} 米`);
}

if (process.argv.includes("--grid")) {
    const ch: Record<number, string> = { [Cell.Road]: "=", [Cell.Rock]: "#", [Cell.Mountain]: "^", [Cell.Grass]: ".", [Cell.Tree]: "T" };
    const [gx0, gz0] = cells.gate[0];
    for (let z = gz0 - 6; z <= gz0 + 8; z++) {
        let row = `${String(z).padStart(5)} `;
        for (let x = gx0 - 8; x <= gx0 + 8; x++) row += gateSet.has(`${x},${z}`) ? "G" : (ch[nav.kind(x, z)] ?? "?");
        console.log(row);
    }
}
