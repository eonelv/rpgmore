/**
 * 5.18 断云崖捷径探针（开发用，只读，不写场景）：给断云崖常驻雷石（data/Mechanisms 的 canglong_duanyunStone）找一小段捷径。
 *
 * 用法：cd tools && npx tsx scene/probe518duanyun.ts map [x0 z0 x1 z1 step]   粗图（每 step 米一个字符，取格子类型；缺省断云崖到摘星峰）
 *       cd tools && npx tsx scene/probe518duanyun.ts path x0 z0 x1 z1         两点之间不带能力的步行最短路（格子数 × CELL 米）
 *
 * 世界挂法和 lockAudit 的 auditSpots 一样：印章 [聚落, 锁点, 台地坡环, 小岛, 灵桥]，高度钩子 [台地, 小岛, 锁点深谷]。
 * 图例同 probe518mech：. 草 , 沙 = 路 # 桥 ~ 水 o 岩石 T 树 b 灌木 s 树桩 ^ 山 i 冰 r 碎石 c 裂岩 v 藤墙 t 密灌木 B 灵桥 G 灵门 X 深谷
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockStampRegistry } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt } from "../../src/world/Areas.ts";
import { buildTerrain, passableFor } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";

const CH = ".,=#~oTbs^ircvtBGX";
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const t = buildTerrain(lv.towns, lv.spots);
for (const e of t.errors) console.log("地形错误：" + e);
const tr = new TownRegistry(); for (const x of lv.towns) tr.add(x);
const lr = new LockStampRegistry(); for (const s of lv.spots) lr.add(s);
setHeightHook([t.terraces.hook, t.islets.hook, lr.heightHook]);
setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.bridges.stamp]);
const nav = new NavGrid();
const pi = newPlaceInfo();

/** 不带能力的步行最短路（四邻接 BFS，限定在包围盒外扩 pad 米内）；返回格子数，走不到返回 -1 */
export function walkCells(x0: number, z0: number, x1: number, z1: number, pad = 400, mask = 0): number {
    const ax = Math.floor((Math.min(x0, x1) - pad) / CELL), az = Math.floor((Math.min(z0, z1) - pad) / CELL);
    const bx = Math.floor((Math.max(x0, x1) + pad) / CELL), bz = Math.floor((Math.max(z0, z1) + pad) / CELL);
    const w = bx - ax + 1, h = bz - az + 1;
    const dist = new Int32Array(w * h).fill(-1), q = new Int32Array(w * h);
    const sx = Math.floor(x0 / CELL) - ax, sz = Math.floor(z0 / CELL) - az;
    const tx = Math.floor(x1 / CELL) - ax, tz = Math.floor(z1 / CELL) - az;
    let hd = 0, tl = 0;
    dist[sz * w + sx] = 0; q[tl++] = sz * w + sx;
    while (hd < tl) {
        const i = q[hd++], x = i % w, z = (i / w) | 0;
        if (x === tx && z === tz) return dist[i];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, nz = z + dz;
            if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
            const j = nz * w + nx;
            if (dist[j] >= 0 || !passableFor(nav.kind(nx + ax, nz + az), mask)) continue;
            dist[j] = dist[i] + 1; q[tl++] = j;
        }
    }
    return -1;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KIND_WATER = 4;

/** 从 (x0, z0) 出发、不带能力的步行距离场（格子数，-1 走不到），区域 [ax, ax+w) × [az, az+h) */
function field(ax: number, az: number, w: number, h: number, x0: number, z0: number): Int32Array {
    const dist = new Int32Array(w * h).fill(-1), q = new Int32Array(w * h);
    const s = (Math.floor(z0 / CELL) - az) * w + Math.floor(x0 / CELL) - ax;
    let hd = 0, tl = 0;
    dist[s] = 0; q[tl++] = s;
    while (hd < tl) {
        const i = q[hd++], x = i % w, z = (i / w) | 0;
        for (const [dx, dz] of DIRS) {
            const nx = x + dx, nz = z + dz;
            if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
            const j = nz * w + nx;
            if (dist[j] >= 0 || !passableFor(nav.kind(nx + ax, nz + az), 0)) continue;
            dist[j] = dist[i] + 1; q[tl++] = j;
        }
    }
    return dist;
}

/**
 * 找捷径切口：横竖直线、只穿过不可走且不是水的格子、长度 ≤ maxLen 米，两端都能走。
 * 省的路 = 原步行距离 − (起点到切口一端 + 切口长 + 切口另一端到终点)，按省的路排序。
 */
function cuts(x0: number, z0: number, x1: number, z1: number, maxLen: number, top: number, pad = 300): void {
    const ax = Math.floor((Math.min(x0, x1) - pad) / CELL), az = Math.floor((Math.min(z0, z1) - pad) / CELL);
    const bx = Math.floor((Math.max(x0, x1) + pad) / CELL), bz = Math.floor((Math.max(z0, z1) + pad) / CELL);
    const w = bx - ax + 1, h = bz - az + 1;
    const dA = field(ax, az, w, h, x0, z0), dB = field(ax, az, w, h, x1, z1);
    const base = dA[(Math.floor(z1 / CELL) - az) * w + Math.floor(x1 / CELL) - ax];
    console.log(`(${x0}, ${z0}) → (${x1}, ${z1})：原步行 ${base < 0 ? "走不到" : base * CELL + " 米"}，切口最长 ${maxLen} 米（CELL ${CELL}）`);
    const maxCells = Math.max(1, Math.round(maxLen / CELL));
    const found: { save: number; px: number; pz: number; qx: number; qz: number; k: number; path: string; hs: number[] }[] = [];
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
        const p = z * w + x;
        if (dA[p] < 0) continue;
        for (const [dx, dz] of DIRS) {
            let path = "";
            for (let k = 1; k <= maxCells + 1; k++) {
                const nx = x + dx * k, nz = z + dz * k;
                if (nx < 0 || nz < 0 || nx >= w || nz >= h) break;
                const kind = nav.kind(nx + ax, nz + az);
                if (passableFor(kind, 0)) {
                    const qi = nz * w + nx;
                    if (k >= 2 && dB[qi] >= 0) {
                        const total = dA[p] + k + dB[qi];
                        const save = (base < 0 ? 1e6 : base) - total;
                        if (save > 0) {
                            const hs: number[] = [];
                            for (let m = 0; m <= k; m++) hs.push(groundY((x + dx * m + ax + 0.5) * CELL, (z + dz * m + az + 0.5) * CELL));
                            found.push({ save, px: x + ax, pz: z + az, qx: nx + ax, qz: nz + az, k, path, hs });
                        }
                    }
                    break;
                }
                if (kind === KIND_WATER) break;
                path += CH[kind] ?? "?";
            }
        }
    }
    found.sort((a, b) => b.save - a.save);
    const shown: typeof found = [];
    for (const f of found) {
        if (shown.length >= top) break;
        if (shown.some(s => Math.abs(s.px - f.px) + Math.abs(s.pz - f.pz) <= 6 || Math.abs(s.qx - f.qx) + Math.abs(s.qz - f.qz) <= 6)) continue;
        shown.push(f);
        const c = (g: number) => ((g + 0.5) * CELL).toFixed(0);
        console.log(`  省 ${(f.save * CELL).toString().padStart(4)} 米  (${c(f.px)}, ${c(f.pz)}) → (${c(f.qx)}, ${c(f.qz)})  切 ${(f.k - 1) * CELL} 米 [${f.path}]  高度 ${f.hs[0].toFixed(1)} → ${f.hs[f.hs.length - 1].toFixed(1)}，中间最高 ${Math.max(...f.hs).toFixed(1)}`);
    }
    if (!shown.length) console.log("  没有能省路的切口");
}

// ───────── 5.18 断云崖通道：八邻接路程、斜切通道搜索、不限范围的连通 ─────────

/** 八邻接的一步：[dx, dz, 代价]，代价单位 0.4 米（直走一格 2 米 = 5，斜走一格 2.83 米 ≈ 7） */
const D8: readonly [number, number, number][] = [[1, 0, 5], [-1, 0, 5], [0, 1, 5], [0, -1, 5], [1, 1, 7], [1, -1, 7], [-1, 1, 7], [-1, -1, 7]];
export const UNIT8 = 0.4;

/**
 * 八邻接步行距离场（单位 UNIT8 米，-1 走不到）。斜走要两边的直邻都能走（不切墙角）。
 * pass 是窗口 [ax, ax+w) × [az, az+h) 里每格能不能走（1 / 0）。
 */
export function field8(pass: Uint8Array, w: number, h: number, sx: number, sz: number): Int32Array {
    const dist = new Int32Array(w * h).fill(-1);
    if (sx < 0 || sz < 0 || sx >= w || sz >= h || !pass[sz * w + sx]) return dist;
    const B: number[][] = Array.from({ length: 8 }, () => []);
    let left = 1, d = 0;
    dist[sz * w + sx] = 0; B[0].push(sz * w + sx);
    while (left > 0) {
        const b = B[d & 7];
        while (b.length) {
            const i = b.pop()!; left--;
            if (dist[i] !== d) continue;
            const x = i % w, z = (i / w) | 0;
            for (const [dx, dz, c] of D8) {
                const nx = x + dx, nz = z + dz;
                if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
                const j = nz * w + nx;
                if (!pass[j]) continue;
                if (dx && dz && (!pass[z * w + nx] || !pass[nz * w + x])) continue;
                const nd = d + c;
                if (dist[j] < 0 || nd < dist[j]) { dist[j] = nd; B[nd & 7].push(j); left++; }
            }
        }
        d++;
    }
    return dist;
}

/** 窗口里每格能不能走（kindAt 缺省是当前世界） */
export function passWindow(ax: number, az: number, w: number, h: number, mask = 0,
    kindAt: (gx: number, gz: number) => number = (gx, gz) => nav.kind(gx, gz)): Uint8Array {
    const p = new Uint8Array(w * h);
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) p[z * w + x] = passableFor(kindAt(x + ax, z + az), mask) ? 1 : 0;
    return p;
}

/** 一条直线通道覆盖的格子：轴线从 (ex, ez) 到 (wx, wz)，格子中心离轴线 ≤ hw 米、沿轴线在 [0, len] 内 */
export function stripCells(ex: number, ez: number, wx: number, wz: number, hw: number): [number, number][] {
    const len = Math.hypot(wx - ex, wz - ez), ux = (wx - ex) / len, uz = (wz - ez) / len;
    const gx0 = Math.floor((Math.min(ex, wx) - hw - CELL) / CELL), gx1 = Math.floor((Math.max(ex, wx) + hw + CELL) / CELL);
    const gz0 = Math.floor((Math.min(ez, wz) - hw - CELL) / CELL), gz1 = Math.floor((Math.max(ez, wz) + hw + CELL) / CELL);
    const out: [number, number][] = [];
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
        const cx = (gx + 0.5) * CELL - ex, cz = (gz + 0.5) * CELL - ez;
        const a = cx * ux + cz * uz, p = Math.abs(-cx * uz + cz * ux);
        if (a >= 0 && a <= len && p <= hw) out.push([gx, gz]);
    }
    return out;
}

/**
 * 斜切通道搜索：东口候选是从起点走得到、紧挨不可走格子的格子（框 ebox 内），西口候选是从终点走得到的边界格子（框 wbox 内）。
 * 每一对连一条半宽 hw 米的直线通道（任意角度），路程按八邻接算：
 *   省的路 = 原路程 − (起点到东口 + 通道直线长 + 西口到终点)。
 * 通道里有水的不要（游泳会多出路）；报坡度、通道里原本就能走的格子数（会把别处连进来）、沿线原地面最高处。
 */
function corridors(x0: number, z0: number, x1: number, z1: number, maxLen: number, hw: number, top: number, minSave: number,
    ebox: [number, number, number, number], wbox: [number, number, number, number], pad = 300): void {
    const ax = Math.floor((Math.min(x0, x1) - pad) / CELL), az = Math.floor((Math.min(z0, z1) - pad) / CELL);
    const bx = Math.floor((Math.max(x0, x1) + pad) / CELL), bz = Math.floor((Math.max(z0, z1) + pad) / CELL);
    const w = bx - ax + 1, h = bz - az + 1;
    const pass = passWindow(ax, az, w, h);
    const g = (v: number, o: number) => Math.floor(v / CELL) - o;
    const dA = field8(pass, w, h, g(x0, ax), g(z0, az)), dB = field8(pass, w, h, g(x1, ax), g(z1, az));
    const baseU = dA[g(z1, az) * w + g(x1, ax)];
    console.log(`(${x0}, ${z0}) → (${x1}, ${z1})：原路程（八邻接）${baseU < 0 ? "走不到" : (baseU * UNIT8).toFixed(0) + " 米"}；通道半宽 ${hw} 米，最长 ${maxLen} 米`);
    if (baseU < 0) return;
    const base = baseU * UNIT8;
    const boundary = (i: number, x: number, z: number) => {
        for (const [dx, dz] of DIRS) {
            const nx = x + dx, nz = z + dz;
            if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
            if (!pass[nz * w + nx] && nav.kind(nx + ax, nz + az) !== KIND_WATER) return true;
        }
        return false;
    };
    const cand = (d: Int32Array, box: [number, number, number, number]) => {
        const out: number[] = [];
        for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
            const i = z * w + x, wx = (x + ax + 0.5) * CELL, wz = (z + az + 0.5) * CELL;
            if (d[i] < 0 || wx < box[0] || wx > box[2] || wz < box[1] || wz > box[3]) continue;
            if (boundary(i, x, z)) out.push(i);
        }
        return out;
    };
    const E = cand(dA, ebox), W = cand(dB, wbox);
    console.log(`  东口候选 ${E.length}，西口候选 ${W.length}`);
    type F = { save: number; e: number; wi: number; len: number; grade: number; walk: number; maxH: number; cells: number; hE: number; hW: number; wl: string };
    const found: F[] = [];
    for (const e of E) {
        const ex = (e % w + ax + 0.5) * CELL, ez = (((e / w) | 0) + az + 0.5) * CELL;
        for (const wi of W) {
            const wx = (wi % w + ax + 0.5) * CELL, wz = (((wi / w) | 0) + az + 0.5) * CELL;
            const len = Math.hypot(wx - ex, wz - ez);
            if (len < 8 || len > maxLen) continue;
            const save = base - (dA[e] * UNIT8 + len + dB[wi] * UNIT8);
            if (save < minSave) continue;
            let water = false, walk = 0;
            const cells = stripCells(ex, ez, wx, wz, hw);
            for (const [gx, gz] of cells) {
                const k = nav.kind(gx, gz);
                if (k === KIND_WATER) { water = true; break; }
                const cx = (gx + 0.5) * CELL, cz = (gz + 0.5) * CELL;
                if (passableFor(k, 0) && Math.hypot(cx - ex, cz - ez) > 4 && Math.hypot(cx - wx, cz - wz) > 4) walk++;
            }
            if (water) continue;
            let maxH = -Infinity;
            for (let t = 0; t <= len; t += 2) maxH = Math.max(maxH, groundY(ex + (wx - ex) * t / len, ez + (wz - ez) * t / len));
            const hE = groundY(ex, ez), hW = groundY(wx, wz);
            const wl: string[] = [];
            for (const [gx, gz] of cells) {
                const cx = (gx + 0.5) * CELL, cz = (gz + 0.5) * CELL;
                if (passableFor(nav.kind(gx, gz), 0) && Math.hypot(cx - ex, cz - ez) > 4 && Math.hypot(cx - wx, cz - wz) > 4) wl.push(`${cx.toFixed(0)},${cz.toFixed(0)}`);
            }
            found.push({ save, e, wi, len, grade: Math.abs(hE - hW) / len, walk, maxH, cells: cells.length, hE, hW, wl: wl.join(" ") });
        }
    }
    found.sort((a, b) => b.save - a.save || a.len - b.len);
    const shown: F[] = [];
    const near = (a: number, b: number) => Math.abs(a % w - b % w) + Math.abs(((a / w) | 0) - ((b / w) | 0)) <= 4;
    for (const f of found) {
        if (shown.length >= top) break;
        if (shown.some(s => near(s.e, f.e) && near(s.wi, f.wi))) continue;
        shown.push(f);
        const c = (i: number) => `(${((i % w + ax + 0.5) * CELL).toFixed(0)}, ${((((i / w) | 0) + az + 0.5) * CELL).toFixed(0)})`;
        const ang = Math.atan2(((f.wi / w) | 0) - ((f.e / w) | 0), f.wi % w - f.e % w) * 180 / Math.PI;
        console.log(`  省 ${f.save.toFixed(0).padStart(4)} 米  东口 ${c(f.e)} → 西口 ${c(f.wi)}  长 ${f.len.toFixed(0)} 米 方向 ${ang.toFixed(0)}°  ` +
            `高 ${f.hE.toFixed(1)} → ${f.hW.toFixed(1)} 坡 ${f.grade.toFixed(3)}  沿线原地面最高 ${f.maxH.toFixed(1)}  ${f.cells} 格，其中原本可走 ${f.walk}` +
            (f.wl ? `\n      原本可走的格子中心：${f.wl}` : ""));
    }
    if (!shown.length) console.log(`  没有省 ≥ ${minSave} 米的通道`);
}

/**
 * 不限范围的四邻接连通（只在走到的格子上生成块）：走得到报格子数，走不到报起点所在连通块的大小、包围盒、离终点最近的格子。
 * limit 是最多访问的格子数，超过就停（报"超过上限"）。
 */
export function reachUnbounded(x0: number, z0: number, x1: number, z1: number, mask = 0, limit = 3_000_000,
    kindAt: (gx: number, gz: number) => number = (gx, gz) => nav.kind(gx, gz)) {
    const K = (gx: number, gz: number) => (gx + 32768) * 65536 + (gz + 32768);
    const sx = Math.floor(x0 / CELL), sz = Math.floor(z0 / CELL), tx = Math.floor(x1 / CELL), tz = Math.floor(z1 / CELL);
    const seen = new Map<number, number>();
    const qx: number[] = [sx], qz: number[] = [sz];
    seen.set(K(sx, sz), 0);
    let hd = 0, best = Infinity, bestX = sx, bestZ = sz, minX = sx, maxX = sx, minZ = sz, maxZ = sz;
    if (!passableFor(kindAt(sx, sz), mask)) return { found: false, start: false, count: 0, limited: false, best: Infinity, bestX, bestZ, minX, maxX, minZ, maxZ };
    while (hd < qx.length) {
        const x = qx[hd], z = qz[hd++], d = seen.get(K(x, z))!;
        if (x === tx && z === tz) return { found: true, start: true, dist: d, count: seen.size, limited: false, best: 0, bestX: x, bestZ: z, minX, maxX, minZ, maxZ };
        const e = Math.hypot(x - tx, z - tz);
        if (e < best) { best = e; bestX = x; bestZ = z; }
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        if (seen.size > limit) return { found: false, start: true, count: seen.size, limited: true, best, bestX, bestZ, minX, maxX, minZ, maxZ };
        for (const [dx, dz] of DIRS) {
            const nx = x + dx, nz = z + dz, k = K(nx, nz);
            if (seen.has(k) || !passableFor(kindAt(nx, nz), mask)) continue;
            seen.set(k, d + 1); qx.push(nx); qz.push(nz);
        }
    }
    return { found: false, start: true, count: seen.size, limited: false, best, bestX, bestZ, minX, maxX, minZ, maxZ };
}

function printReach(x0: number, z0: number, x1: number, z1: number, mask = 0): void {
    const r = reachUnbounded(x0, z0, x1, z1, mask);
    const m = (g: number) => (g * CELL).toFixed(0);
    if (r.found) { console.log(`(${x0}, ${z0}) → (${x1}, ${z1})：不限范围，步行 ${(r as { dist: number }).dist * CELL} 米（四邻接）`); return; }
    if (!r.start) { console.log(`(${x0}, ${z0})：起点格子不能走`); return; }
    console.log(`(${x0}, ${z0}) → (${x1}, ${z1})：不限范围${r.limited ? "（超过上限，没搜完）" : ""}走不到；起点连通块 ${r.count} 格，` +
        `x ${m(r.minX)}…${m(r.maxX + 1)}，z ${m(r.minZ)}…${m(r.maxZ + 1)}；离终点最近的格子 (${m(r.bestX)}, ${m(r.bestZ)})，还差 ${(r.best * CELL).toFixed(0)} 米`);
}

/**
 * 模拟挖开一条直线通道（轴线 (ex, ez) → (wx, wz)，半宽 hw 米，通道里的格子当成可走），
 * 用八邻接比较挖开前后各点之间的路程（窗口为所有点和通道的包围盒外扩 pad 米）。
 */
function dig(ex: number, ez: number, wx: number, wz: number, hw: number, pts: [number, number][], pad = 300): void {
    const K = (gx: number, gz: number) => (gx + 32768) * 65536 + (gz + 32768);
    const strip = stripCells(ex, ez, wx, wz, hw);
    const set = new Set(strip.map(([gx, gz]) => K(gx, gz)));
    const dug = (gx: number, gz: number) => set.has(K(gx, gz)) ? 0 : nav.kind(gx, gz);
    const xs = [ex, wx, ...pts.map(p => p[0])], zs = [ez, wz, ...pts.map(p => p[1])];
    const ax = Math.floor((Math.min(...xs) - pad) / CELL), az = Math.floor((Math.min(...zs) - pad) / CELL);
    const bx = Math.floor((Math.max(...xs) + pad) / CELL), bz = Math.floor((Math.max(...zs) + pad) / CELL);
    const w = bx - ax + 1, h = bz - az + 1;
    const before = passWindow(ax, az, w, h, 0), after = passWindow(ax, az, w, h, 0, dug);
    let opened = 0;
    for (let i = 0; i < before.length; i++) if (!before[i] && after[i]) opened++;
    console.log(`挖开通道 (${ex}, ${ez}) → (${wx}, ${wz})，半宽 ${hw} 米：${strip.length} 格，新打通 ${opened} 格`);
    const idx = (x: number, z: number) => (Math.floor(z / CELL) - az) * w + Math.floor(x / CELL) - ax;
    const fmt = (u: number) => u < 0 ? "走不到" : (u * UNIT8).toFixed(0) + " 米";
    for (let i = 0; i < pts.length; i++) {
        const [x0, z0] = pts[i];
        const fb = field8(before, w, h, Math.floor(x0 / CELL) - ax, Math.floor(z0 / CELL) - az);
        const fa = field8(after, w, h, Math.floor(x0 / CELL) - ax, Math.floor(z0 / CELL) - az);
        if (!before[idx(x0, z0)]) console.log(`  (${x0}, ${z0}) 挖开前格子本身不能走`);
        for (let j = i + 1; j < pts.length; j++) {
            const [x1, z1] = pts[j];
            console.log(`  (${x0}, ${z0}) → (${x1}, ${z1})：挖开前 ${fmt(fb[idx(x1, z1)])}，挖开后 ${fmt(fa[idx(x1, z1)])}`);
        }
    }
}

const [mode, ...rest] = process.argv.slice(2);
const n = rest.map(Number);
if (mode === "dig") {
    // dig ex ez wx wz hw  x0 z0 x1 z1 ...（后面是要比较的点）
    const pts: [number, number][] = [];
    for (let i = 5; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
    dig(n[0], n[1], n[2], n[3], n[4] || 3, pts);
} else if (mode === "corridor") {
    // 可选第 9–12 个参数：东口框 x0 z0 x1 z1（缺省断云崖盆地西缘一带）
    const eb: [number, number, number, number] = n.length >= 12 ? [n[8], n[9], n[10], n[11]] : [30, -2010, 150, -1790];
    corridors(n[0], n[1], n[2], n[3], n[4] || 200, n[5] || 3, n[6] || 12, n[7] || 60, eb, [-130, -2010, 60, -1790]);
} else if (mode === "reach") {
    printReach(n[0], n[1], n[2], n[3], n[4] || 0);
    printReach(n[2], n[3], n[0], n[1], n[4] || 0);
} else if (mode === "cut") {
    cuts(n[0], n[1], n[2], n[3], n[4] || 40, n[5] || 12);
} else if (mode === "path") {
    const c = walkCells(n[0], n[1], n[2], n[3], n[4] || 400);
    console.log(`(${n[0]}, ${n[1]}) → (${n[2]}, ${n[3]})：直线 ${Math.hypot(n[2] - n[0], n[3] - n[1]).toFixed(0)} 米，步行 ${c < 0 ? "走不到" : c * CELL + " 米"}`);
} else {
    const [x0, z0, x1, z1, step] = n.length >= 4 ? [n[0], n[1], n[2], n[3], n[4] || 8] : [-560, -2240, 460, -1760, 8];
    console.log(`粗图 x ${x0}…${x1}（左到右），z ${z0}…${z1}（上到下），每 ${step} 米`);
    for (let z = z0; z <= z1; z += step) {
        let row = "", hrow = "";
        for (let x = x0; x <= x1; x += step) row += CH[nav.kind(Math.floor(x / CELL), Math.floor(z / CELL))] ?? "?";
        for (let x = x0; x <= x1; x += step * 4) hrow += groundY(x, z).toFixed(0).padStart(4);
        console.log(String(z).padStart(6) + " " + row + (n[5] ? "  " + hrow : ""));
    }
    for (const [x, z] of [[291, -1890], [249, -1904], [-454, -1924], [-175, -2131], [-642, -1458]]) {
        placeAt(x, z, pi);
        console.log(`(${x}, ${z}) ${pi.areaName}/${pi.placeName} 地面 ${groundY(x, z).toFixed(1)} 格 ${CH[nav.kind(Math.floor(x / CELL), Math.floor(z / CELL))]}`);
    }
}
setChunkStamp(null);
setHeightHook(null);
