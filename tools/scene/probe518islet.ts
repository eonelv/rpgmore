/**
 * 5.18 验收第 2 项探针（开发用）：湖心岛游泳路线。按"歇脚陆块最小格数"分口径（1、20、100、1000 格；更小的陆块当水），
 * 量从出生点到寒潭蛟巢穴的最小每段连续游泳格数，并用 0-1 BFS 找总游泳格最少的路线，打印每段水和上岸的陆块。
 * 世界和 levelCheck 一样挂上聚落、锁点、台地、小岛、灵桥。用法：cd tools && npx tsx scene/probe518islet.ts
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { CELL, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { setChunkStamp, setHeightHook, spawnWorldPoint } from "../../src/world/WorldGen.ts";
import { LockStampRegistry } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt } from "../../src/world/Areas.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { buildTerrain } from "../lockAudit.ts";
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const t = buildTerrain(lv.towns, lv.spots);
const tr = new TownRegistry(); for (const x of lv.towns) tr.add(x);
const lr = new LockStampRegistry(); for (const s of lv.spots) lr.add(s);
setHeightHook([t.terraces.hook, t.islets.hook, lr.heightHook]);
setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.bridges.stamp]);
const nav = new NavGrid();
const spawn = spawnWorldPoint();
const lair = lv.lairs.find(l => l.bossId === "coldPoolDragon")!;
const ox = -100, oz = -500, w = 1300, h = 1100, N = w * h;
const kind = new Uint8Array(N);
for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) kind[z * w + x] = nav.kind(x + ox, z + oz);
const walk0 = (k: number) => isWalkableFor(k, 0), walkS = (k: number) => isWalkableFor(k, ABILITY_BITS.swim);
// 陆块编号和大小
const comp = new Int32Array(N).fill(-1); const size: number[] = [];
for (let s = 0; s < N; s++) { if (comp[s] >= 0 || !walk0(kind[s])) continue; const id = size.length; const q = [s]; comp[s] = id;
  for (let i = 0; i < q.length; i++) { const j = q[i], x = j % w, z = (j / w) | 0; for (const [a, b] of [[x+1,z],[x-1,z],[x,z+1],[x,z-1]]) { if (a<0||b<0||a>=w||b>=h) continue; const k2 = b*w+a; if (comp[k2] >= 0 || !walk0(kind[k2])) continue; comp[k2] = id; q.push(k2); } }
  size.push(q.length); }
const S = (Math.floor(spawn.z / CELL) - oz) * w + Math.floor(spawn.x / CELL) - ox;
const T = (Math.floor(lair.z / CELL) - oz) * w + Math.floor(lair.x / CELL) - ox;
console.log(`主陆地 #${comp[S]} ${size[comp[S]]} 格；巢穴岛 #${comp[T]} ${size[comp[T]]} 格`);
const pi = newPlaceInfo();
const wname = (j: number) => { placeAt((j % w + ox + .5) * CELL, (((j / w) | 0) + oz + .5) * CELL, pi); return pi.placeName; };
// minRest：歇脚陆块最小格数；小于它的陆地当水
const isRest = (j: number, minRest: number) => walk0(kind[j]) && size[comp[j]] >= minRest;
function minimax(minRest: number): number {
  const best = new Int32Array(N).fill(1 << 30); // 按"当前连续水"做 BFS，带上限二分
  const ok = (cap: number) => { best.fill(1 << 30); const q = [S]; best[S] = 0;
    for (let i = 0; i < q.length; i++) { const j = q[i], x = j % w, z = (j / w) | 0, c = best[j];
      for (const [a, b] of [[x+1,z],[x-1,z],[x,z+1],[x,z-1]]) { if (a<0||b<0||a>=w||b>=h) continue; const k2 = b*w+a; if (!walkS(kind[k2])) continue;
        const nc = isRest(k2, minRest) ? 0 : c + 1; if (nc > cap || nc >= best[k2]) continue; best[k2] = nc; q.push(k2); } }
    return best[T] < (1 << 30); };
  let lo = 0, hi = 400; if (!ok(hi)) return -1; while (lo < hi) { const m = (lo + hi) >> 1; if (ok(m)) hi = m; else lo = m + 1; } return lo;
}
// 总游泳格最少的路线（0-1 BFS），打印水段与落脚陆块
function minWater(minRest: number) {
  const d = new Int32Array(N).fill(1 << 30), par = new Int32Array(N).fill(-1); const dq: number[] = new Array(2 * N); let hd = N, tl = N;
  d[S] = 0; dq[tl++] = S;
  while (hd < tl) { const j = dq[hd++], x = j % w, z = (j / w) | 0;
    for (const [a, b] of [[x+1,z],[x-1,z],[x,z+1],[x,z-1]]) { if (a<0||b<0||a>=w||b>=h) continue; const k2 = b*w+a; if (!walkS(kind[k2])) continue;
      const c = isRest(k2, minRest) ? 0 : 1; if (d[j] + c >= d[k2]) continue; d[k2] = d[j] + c; par[k2] = j; if (c) dq[tl++] = k2; else dq[--hd] = k2; } }
  const path: number[] = []; for (let j = T; j >= 0; j = par[j]) path.push(j); path.reverse();
  const out: string[] = []; let st = -1;
  for (let i = 0; i <= path.length; i++) { const wet = i < path.length && !isRest(path[i], minRest);
    if (wet && st < 0) st = i;
    if (!wet && st >= 0) { const a = path[st], b = path[i - 1], land = i < path.length ? path[i] : -1;
      out.push(`${i - st} 格 (${a % w + ox},${((a / w) | 0) + oz})→(${b % w + ox},${((b / w) | 0) + oz}) 上岸 #${land >= 0 ? comp[land] : "?"}(${land >= 0 ? size[comp[land]] : 0}格,${land >= 0 ? wname(land) : ""})`); st = -1; } }
  console.log(`  总游泳 ${d[T]} 格；水段：\n    ` + out.join("\n    "));
}
for (const r of [1, 20, 100, 1000]) { console.log(`歇脚陆块 ≥ ${r} 格：最小每段 ${minimax(r)} 格`); minWater(r); }
