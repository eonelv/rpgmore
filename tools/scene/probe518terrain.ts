/**
 * 5.18 台地、灵桥、摘星峰顶探针（开发用，不写场景）：给 src/data/Terrain5 的 TERRACE_LAYOUT、BRIDGE_LAYOUT
 * 和 layout5 里要挪的锁点（mingyue_waterfall、qixia_bridgeCliff、canglong_cloudLadder、canglong_peakTop）找坐标。
 *
 * 用法：cd tools && npx tsx scene/probe518terrain.ts [terrace|qixia|ladder|moon|peak]   缺省全部
 *
 * 做法：世界按场景里的聚落、锁点印章生成（要挪的锁点不算），台地坡环和灵桥按格子叠在上面
 * （和 TerraceRegistry.stamp、stampSpiritBridge 同一套几何：格子类型只看噪声、和高度无关，台地只把坡上一圈改成山体），
 * 不重建世界。判定直接调 TerrainStamps 的 checkTerrace、checkSpiritBridge 和 lockAudit 的 auditSpot。
 * 最后由 levelCheck、lockAudit 在真实场景（Game.ts 同样的登记顺序）上复核。
 *
 * - terrace：望月台的湖边高台。平顶要是陆地，坡环不压道路，离已有摆放点足够远；台地摆上以后，平顶中心的
 *   瀑布锁点（needs climb）auditSpot 要通过（不带能力上不去，带攀爬上得去）。
 * - qixia / ladder：先从窗口里最近的道路出发，按不带能力标出走得到的格子；找一端走得到、另一端落在走不到的
 *   "口袋"里的灵桥（桥下全是水或山 ≥ 10 格），把锁点摆进口袋，按灵视维度（--spirit）auditSpot 要通过。
 *   qixia 再补到 6 座（互相隔开），每补一座都复核锁点。
 * - moon：望月台岸边到湖心岛的月光灵桥，桥下全是水；一段直的或两段 L 形（每段都要过 checkSpiritBridge）。
 * - peak：摘星峰里从出生点不带能力走得到的最高的一格（"徒步登顶"）。
 */
import { readFileSync } from "node:fs";
import { LOCK_AUDIT_RADIUS } from "../../src/data/World.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { baseTerrainHeight, groundY, setChunkStamp, spawnWorldPoint } from "../../src/world/WorldGen.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockSpotFromProps, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { SpiritBridgeInfo, TerraceInfo, checkSpiritBridge, checkTerrace, terraceHeightAt, terraceTop } from "../../src/world/TerrainStamps.ts";
import { auditSpot, passableFor } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { LOCK_LAYOUT } from "./layout5.ts";

// 可以一次给多个探针名（按命令行顺序无关，执行顺序固定为 terrace → moon → qixia → ladder → peak）；不给参数等于 all
const ARGS = process.argv.length > 2 ? process.argv.slice(2) : ["all"];
const run = (k: string) => ARGS.includes("all") || ARGS.includes(k);

// ── 世界：场景里的聚落、锁点印章（要挪的锁点不算） ──
const MOVING = new Set(["mingyue_waterfall", "qixia_bridgeCliff", "canglong_cloudLadder", "canglong_peakTop"]);
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const spots = lv.spots.filter(s => !MOVING.has(s.id));
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of spots) lockReg.add(s);
setChunkStamp([townReg.stamp, lockReg.stamp]);
const nav = new NavGrid();

// ── 叠加层：台地坡环、灵桥 ──
const terrOver: TerraceInfo[] = [];
const bridgeOver: SpiritBridgeInfo[] = [];
function onBridge(b: SpiritBridgeInfo, gx: number, gz: number): boolean {
    return b.alongX ? gz === b.gz && gx >= b.gx && gx < b.gx + b.length : gx === b.gx && gz >= b.gz && gz < b.gz + b.length;
}
function kindAt(gx: number, gz: number): number {
    let k = nav.kind(gx, gz);
    if (terrOver.length) {
        const wx = (gx + 0.5) * CELL, wz = (gz + 0.5) * CELL;
        for (const t of terrOver) {
            const d = Math.hypot(wx - t.x, wz - t.z);
            if (d > t.radius && d <= t.radius + t.slope && k !== Cell.Water) k = Cell.Mountain;
        }
    }
    for (const b of bridgeOver) if (onBridge(b, gx, gz)) k = Cell.SpiritBridge;
    return k;
}
const proxy = { kind: kindAt } as unknown as NavGrid;

// ── 间距：已有摆放点 ──
interface Disk { x: number; z: number; r: number; }
const fixed: Disk[] = [
    ...lv.towns.map(t => ({ x: t.x, z: t.z, r: t.radius })),
    ...lv.lairs.map(l => ({ x: l.x, z: l.z, r: l.radius })),
    ...lv.npcs.map(n => ({ x: n.x, z: n.z, r: 2 })),
    ...spots.map(s => ({ x: s.x, z: s.z, r: outerRadius(s) })),
    ...lv.spawns.map(s => ({ x: s.x, z: s.z, r: s.radius })),
    ...lv.waystones.map(w => ({ x: w.x, z: w.z, r: 6 })),
    ...lv.weatherStones.map(w => ({ x: w.x, z: w.z, r: 2 })),
    ...lv.rarePoints.map(p => ({ x: p.x, z: p.z, r: p.radius })),
];
const clearOf = (x: number, z: number, extra: number) => fixed.every(f => Math.hypot(f.x - x, f.z - z) >= f.r + extra);
const isRoad = (k: number) => k === Cell.Road || k === Cell.Bridge;
const isGap = (k: number) => k === Cell.Water || k === Cell.Mountain;
const isLand = (k: number) => !isRoad(k) && isWalkableFor(k, 0);
const pi = newPlaceInfo();
const placeOf = (gx: number, gz: number) => { placeAt((gx + 0.5) * CELL, (gz + 0.5) * CELL, pi); return { area: pi.areaName, place: pi.placeName }; };
const wc = (g: number) => (g + 0.5) * CELL;
const spotProps = (id: string) => LOCK_LAYOUT.find(e => e.props.spotId === id)!.props as unknown as LockSpotProps;

// ───────────────────────── 台地 ─────────────────────────

function probeTerrace() {
    const place = "望月台", area = "明月湖";
    const c = placeCenter(place)!;
    const R = 6, RISE = 10, SLOPE = 8, foot = R + SLOPE;
    const props = spotProps("mingyue_waterfall");
    const cands: { t: TerraceInfo; water: number; d: number; rise: number }[] = [];
    for (let z = Math.round(c.z) - 400; z <= c.z + 400; z += 4) {
        for (let x = Math.round(c.x) - 400; x <= c.x + 400; x += 4) {
            placeAt(x, z, pi);
            if (pi.placeName !== place || pi.areaName !== area) continue;
            if (!clearOf(x, z, foot + 6)) continue;
            let ok = true, water = 0;
            const r = foot + 2;
            scan: for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++)
                for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
                    const d = Math.hypot(wc(gx) - x, wc(gz) - z);
                    if (d > r) continue;
                    const k = nav.kind(gx, gz);
                    if (isRoad(k)) { ok = false; break scan; }               // 坡环不压道路
                    if (d <= R && !passableFor(k, 0)) { ok = false; break scan; }   // 平顶是陆地
                    if (d > R && d <= foot && k === Cell.Water) water++;
                }
            if (!ok) continue;
            const t: TerraceInfo = { id: "mingyue_wangyueTerrace", x, z, radius: R, rise: RISE, slope: SLOPE };
            const top = terraceTop(t);
            const chk = checkTerrace(t, (wx, wz) => terraceHeightAt(t, top, wx, wz, baseTerrainHeight(wx, wz)));
            if (!chk.ok) continue;
            cands.push({ t, water, d: Math.hypot(x - c.x, z - c.z), rise: chk.rise });
        }
    }
    // auditSpot 要在 LOCK_AUDIT_RADIUS 米内有道路做起点：先把包围盒里的道路格子列出来，只留有路的候选，按到路的距离排
    const roads: [number, number][] = [];
    const RR = LOCK_AUDIT_RADIUS - 10;
    for (let gz = Math.floor((c.z - 400 - RR) / CELL); gz <= Math.floor((c.z + 400 + RR) / CELL); gz++)
        for (let gx = Math.floor((c.x - 400 - RR) / CELL); gx <= Math.floor((c.x + 400 + RR) / CELL); gx++)
            if (isRoad(nav.kind(gx, gz))) roads.push([wc(gx), wc(gz)]);
    const roadD = (x: number, z: number) => { let m = Infinity; for (const [rx, rz] of roads) m = Math.min(m, Math.hypot(rx - x, rz - z)); return m; };
    const withRoad = cands.map(cd => ({ ...cd, road: roadD(cd.t.x, cd.t.z) })).filter(cd => cd.road < RR);
    withRoad.sort((a, b) => a.road - b.road || a.water - b.water);
    console.log(`台地候选 ${cands.length}，400 米内有道路的 ${withRoad.length}（包围盒里道路格子 ${roads.length}）`);
    const reasons = new Map<string, number>();
    let tried = 0;
    for (const cd of withRoad.slice(0, 600)) {
        tried++;
        terrOver.push(cd.t);
        const s = lockSpotFromProps(props, cd.t.x, cd.t.z, "mingyue_waterfall");
        const r = auditSpot(proxy, s, LOCK_AUDIT_RADIUS);
        if (r.status === "pass") {
            console.log(`TERRACE ${JSON.stringify(cd.t)}  高出周围 ${cd.rise.toFixed(1)} 米，坡环里的水 ${cd.water} 格，试了 ${tried}`);
            console.log(`SPOT mingyue_waterfall (${cd.t.x}, ${cd.t.z}) 道路起点 ${JSON.stringify(r.road)}`);
            fixed.push({ x: cd.t.x, z: cd.t.z, r: foot });
            return;
        }
        if (tried <= 3) console.log(`  (${cd.t.x}, ${cd.t.z}) 离路 ${cd.road.toFixed(0)} 米，不过：${r.errors.join("；")}`);
        for (const e of r.errors) { const k = e.replace(/-?\d+/g, "#"); reasons.set(k, (reasons.get(k) ?? 0) + 1); }
        terrOver.pop();
    }
    for (const [k, n] of reasons) console.log(`REASON ${n}  ${k}`);
    console.log("TERRACE 没有找到");
}

// ───────────────────────── 口袋灵桥（栖霞谷、云梯） ─────────────────────────

interface Win { ox: number; oz: number; w: number; reach: Uint8Array; }
/** 以 (cx,cz) 为中心、半边 half 格的窗口里，从最近的道路格子不带能力走得到的格子 */
function reachWindow(cx: number, cz: number, half: number): Win {
    const cgx = Math.floor(cx / CELL), cgz = Math.floor(cz / CELL);
    const ox = cgx - half, oz = cgz - half, w = half * 2 + 1;
    let best = -1, bd = Infinity;
    for (let lz = 0; lz < w; lz++) for (let lx = 0; lx < w; lx++) {
        if (!isRoad(kindAt(lx + ox, lz + oz))) continue;
        const d = (lx - half) ** 2 + (lz - half) ** 2;
        if (d < bd) { bd = d; best = lz * w + lx; }
    }
    const reach = new Uint8Array(w * w);
    if (best < 0) return { ox, oz, w, reach };
    const q = new Int32Array(w * w);
    let h = 0, t = 0;
    reach[best] = 1; q[t++] = best;
    while (h < t) {
        const i = q[h++], lx = i % w, lz = (i / w) | 0;
        for (const [x, z] of [[lx - 1, lz], [lx + 1, lz], [lx, lz - 1], [lx, lz + 1]]) {
            if (x < 0 || z < 0 || x >= w || z >= w) continue;
            const j = z * w + x;
            if (reach[j]) continue;
            if (passableFor(kindAt(x + ox, z + oz), 0)) { reach[j] = 1; q[t++] = j; } else reach[j] = 2;
        }
    }
    return { ox, oz, w, reach };
}
const reached = (W: Win, gx: number, gz: number) => {
    const lx = gx - W.ox, lz = gz - W.oz;
    if (lx < 0 || lz < 0 || lx >= W.w || lz >= W.w) return -1;
    return W.reach[lz * W.w + lx] === 1 ? 1 : 0;
};

interface BCand { b: SpiritBridgeInfo; e: [number, number]; pocket: boolean; mtn: number; d: number; cells: [number, number][]; }
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function bridgeCands(W: Win, idPrefix: string, area: string, cx: number, cz: number, maxLen: number): BCand[] {
    const out: BCand[] = [];
    const seen = new Set<string>();
    for (let lz = 0; lz < W.w; lz++) for (let lx = 0; lx < W.w; lx++) {
        if (W.reach[lz * W.w + lx] !== 1) continue;
        const ax = lx + W.ox, az = lz + W.oz;
        if (!isLand(kindAt(ax, az))) continue;
        for (const [dx, dz] of DIRS) {
            if (!isGap(kindAt(ax + dx, az + dz))) continue;
            let end = -1, mtn = 0;
            for (let i = 1; i <= maxLen; i++) {
                const k = kindAt(ax + dx * i, az + dz * i);
                if (isGap(k)) { if (k === Cell.Mountain) mtn++; continue; }
                if (isLand(k)) end = i;
                break;
            }
            if (end < 0 || end - 1 < 10) continue;
            const ex = ax + dx * end, ez = az + dz * end;
            const r = reached(W, ex, ez);
            if (r < 0) continue;
            const gx = Math.min(ax, ex), gz = Math.min(az, ez);
            const key = `${gx},${gz},${dx !== 0}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (placeOf(ax, az).area !== area || placeOf(ex, ez).area !== area) continue;
            const cells: [number, number][] = [];
            for (let i = 0; i <= end; i++) cells.push([ax + dx * i, az + dz * i]);
            if (!cells.every(([x, z]) => clearOf(wc(x), wc(z), 3))) continue;
            const b: SpiritBridgeInfo = { id: idPrefix, gx, gz, alongX: dx !== 0, length: end + 1 };
            if (!checkSpiritBridge(b, kindAt, groundY).ok) continue;
            const mx = (ax + ex) / 2, mz = (az + ez) / 2;
            out.push({ b, e: [ex, ez], pocket: r === 0, mtn: mtn / (end - 1), d: Math.hypot(wc(mx) - cx, wc(mz) - cz), cells });
        }
    }
    return out;
}

const cellDist = (a: [number, number][], b: [number, number][]) => {
    let m = Infinity;
    for (const [x0, z0] of a) for (const [x1, z1] of b) m = Math.min(m, Math.hypot(x0 - x1, z0 - z1) * CELL);
    return m;
};

/** 在口袋里给锁点找位置：离桥头 8–60 米、在 placeOK 的小地名里、离摆放点和灵桥足够远、中心格子不带能力可站 */
function pocketSpot(cd: BCand, chosen: BCand[], id: string, area: string, placeOK: (p: string) => boolean): LockSpotInfo | null {
    const props = spotProps(id);
    const [ex, ez] = cd.e;
    const seen = new Set<number>([ex * 100003 + ez]);
    const q: [number, number][] = [[ex, ez]];
    const cells: [number, number, number][] = [];
    for (let h = 0; h < q.length && q.length < 20000; h++) {
        const [x, z] = q[h];
        const d = Math.hypot(x - ex, z - ez) * CELL;
        if (d > 60) continue;
        cells.push([x, z, d]);
        for (const [dx, dz] of DIRS) {
            const nx = x + dx, nz = z + dz, key = nx * 100003 + nz;
            if (seen.has(key)) continue;
            seen.add(key);
            if (passableFor(kindAt(nx, nz), 0)) q.push([nx, nz]);
        }
    }
    cells.sort((a, b) => a[2] - b[2]);
    const allB = [...chosen.flatMap(c => c.cells), ...cd.cells];
    for (const [x, z, d] of cells) {
        if (d < 8) continue;
        if (!isWalkableFor(kindAt(x, z), 0)) continue;
        const p = placeOf(x, z);
        if (p.area !== area || !placeOK(p.place)) continue;
        const s = lockSpotFromProps(props, wc(x), wc(z), id);
        if (!clearOf(s.x, s.z, outerRadius(s) + 6)) continue;
        if (allB.some(([bx, bz]) => Math.hypot(bx - x, bz - z) * CELL < outerRadius(s) + 2)) continue;
        return s;
    }
    return null;
}

function probePocketBridges(label: string, id: string, area: string, place: string, idPrefix: string, count: number, half: number, maxLen: number) {
    const c = placeCenter(place)!;
    const t0 = Date.now();
    const W = reachWindow(c.x, c.z, half);
    const cands = bridgeCands(W, idPrefix, area, c.x, c.z, maxLen);
    console.log(`${label}：窗口 ${W.w}×${W.w} 格，候选灵桥 ${cands.length}（口袋 ${cands.filter(x => x.pocket).length}），${((Date.now() - t0) / 1000).toFixed(1)}s`);
    cands.sort((a, b) => Number(b.pocket) - Number(a.pocket) || b.mtn - a.mtn || a.d - b.d);
    const chosen: BCand[] = [];
    let spot: LockSpotInfo | null = null;
    let tried = 0;
    for (const cd of cands.filter(x => x.pocket)) {
        if (++tried > 300) break;
        // 先要本小地名，找不到再放宽到本区域（见日志）
        const s = pocketSpot(cd, chosen, id, area, p => p === place) ?? pocketSpot(cd, chosen, id, area, () => true);
        if (!s) continue;
        bridgeOver.push(cd.b);
        const r = auditSpot(proxy, s, LOCK_AUDIT_RADIUS, { spiritSight: true });
        if (r.status === "pass") { chosen.push(cd); spot = s; break; }
        bridgeOver.pop();
    }
    if (spot) {
        const sp = placeOf(Math.floor(spot.x / CELL), Math.floor(spot.z / CELL));
        console.log(`SPOT ${id} (${spot.x}, ${spot.z}) ${sp.area}·${sp.place}，口袋灵桥试了 ${tried}`);
    } else console.log(`SPOT ${id} 没有找到口袋（试了 ${tried}）`);
    for (const cd of cands) {
        if (chosen.length >= count) break;
        if (chosen.some(o => o.b.gx === cd.b.gx && o.b.gz === cd.b.gz && o.b.alongX === cd.b.alongX)) continue;
        if (chosen.some(o => cellDist(o.cells, cd.cells) < 24)) continue;
        bridgeOver.push(cd.b);
        if (spot && auditSpot(proxy, spot, LOCK_AUDIT_RADIUS, { spiritSight: true }).status !== "pass") { bridgeOver.pop(); continue; }
        chosen.push(cd);
    }
    chosen.forEach((cd, i) => {
        cd.b.id = count > 1 ? `${idPrefix}${i + 1}` : idPrefix;
        const a = placeOf(cd.cells[0][0], cd.cells[0][1]), e = placeOf(cd.e[0], cd.e[1]);
        console.log(`BRIDGE ${JSON.stringify(cd.b)}  ${a.place} → ${e.place}，山 ${(cd.mtn * 100).toFixed(0)}%${cd.pocket ? "，通口袋" : ""}`);
    });
    for (const cd of chosen) for (const [x, z] of cd.cells) fixed.push({ x: wc(x), z: wc(z), r: 2 });
    if (spot) fixed.push({ x: spot.x, z: spot.z, r: outerRadius(spot) });
}

// ───────────────────────── 月光灵桥 ─────────────────────────

function probeMoon() {
    // 包围盒：望月台、湖心岛两个小地名中心外扩
    const a = placeCenter("望月台")!, b = placeCenter("湖心岛")!;
    const pad = 450;
    const x0 = Math.floor((Math.min(a.x, b.x) - pad) / CELL), x1 = Math.floor((Math.max(a.x, b.x) + pad) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - pad) / CELL), z1 = Math.floor((Math.max(a.z, b.z) + pad) / CELL);
    const w = x1 - x0 + 1, hgt = z1 - z0 + 1;
    const t0 = Date.now();
    const kinds = new Uint8Array(w * hgt);
    for (let z = 0; z < hgt; z++) for (let x = 0; x < w; x++) kinds[z * w + x] = kindAt(x + x0, z + z0);
    const idx = (x: number, z: number) => (x < 0 || z < 0 || x >= w || z >= hgt) ? -1 : z * w + x;
    // hit[d][i]：从水格 i 沿方向 d 一直走水，碰到的第一个非水格子（-1 = 出界）
    const hit = DIRS.map(([dx, dz]) => {
        const h = new Int32Array(w * hgt).fill(-2);
        const get = (x: number, z: number): number => {
            const path: number[] = [];
            let cx = x, cz = z, res = -1;
            for (;;) {
                const i = idx(cx, cz);
                if (i < 0) { res = -1; break; }
                if (kinds[i] !== Cell.Water) { res = i; break; }
                if (h[i] !== -2) { res = h[i]; break; }
                path.push(i);
                cx += dx; cz += dz;
            }
            for (const p of path) h[p] = res;
            return res;
        };
        return get;
    });
    const okCell = (i: number) => { const x = i % w, z = (i / w) | 0; return clearOf(wc(x + x0), wc(z + z0), 3); };
    let best: { segs: SpiritBridgeInfo[]; total: number } | null = null;
    let starts = 0;
    for (let z = 0; z < hgt; z++) for (let x = 0; x < w; x++) {
        const i = z * w + x;
        if (!isLand(kinds[i])) continue;
        const p = placeOf(x + x0, z + z0);
        if (p.place !== "望月台") continue;
        for (let d1 = 0; d1 < 4; d1++) {
            const [dx, dz] = DIRS[d1];
            const n1 = idx(x + dx, z + dz);
            if (n1 < 0 || kinds[n1] !== Cell.Water) continue;
            starts++;
            if (!okCell(i)) continue;
            for (let j = 1; ; j++) {
                const ci = idx(x + dx * j, z + dz * j);
                if (ci < 0 || kinds[ci] !== Cell.Water || !okCell(ci)) {
                    // 直的一段：走到头是湖心岛的陆地
                    if (ci >= 0 && isLand(kinds[ci]) && j - 1 >= 10) {
                        const ex = ci % w, ez = (ci / w) | 0;
                        if (placeOf(ex + x0, ez + z0).place === "湖心岛" && (!best || j < best.total)) {
                            best = { segs: [seg(x, z, ex, ez)], total: j };
                        }
                    }
                    break;
                }
                if (best && j >= best.total) break;
                if (j < 10) continue;
                const cx = ci % w, cz = (ci / w) | 0;
                for (const d2 of dx !== 0 ? [2, 3] : [0, 1]) {
                    const e = hit[d2](cx + DIRS[d2][0], cz + DIRS[d2][1]);
                    if (e < 0 || !isLand(kinds[e])) continue;
                    const ex = e % w, ez = (e / w) | 0;
                    const m = Math.abs(ex - cx) + Math.abs(ez - cz);
                    if (m - 1 < 10) continue;
                    if (best && j + m >= best.total) continue;
                    if (placeOf(ex + x0, ez + z0).place !== "湖心岛") continue;
                    // 第二段格子都要离摆放点够远
                    let ok = true;
                    for (let k = 1; k <= m && ok; k++) if (!okCell(idx(cx + DIRS[d2][0] * k, cz + DIRS[d2][1] * k))) ok = false;
                    if (!ok) continue;
                    best = { segs: [seg(x, z, cx, cz), seg(cx, cz, ex, ez)], total: j + m };
                }
            }
        }
    }
    function seg(ax: number, az: number, bx: number, bz: number): SpiritBridgeInfo {
        const alongX = az === bz;
        return { id: "", gx: Math.min(ax, bx) + x0, gz: Math.min(az, bz) + z0, alongX, length: Math.abs(ax - bx) + Math.abs(az - bz) + 1 };
    }
    console.log(`月光灵桥：岸边起点 ${starts}，${((Date.now() - t0) / 1000).toFixed(1)}s`);
    if (!best) { console.log("MOON 没有找到"); return; }
    best.segs.forEach((s, i) => {
        s.id = best!.segs.length > 1 ? `mingyue_moonBridge${i + 1}` : "mingyue_moonBridge";
        const r = checkSpiritBridge(s, kindAt, groundY);
        console.log(`BRIDGE ${JSON.stringify(s)}  跨 ${r.span} 格 ${r.ok ? "合格" : "不合格：" + r.errors.join("；")}`);
        bridgeOver.push(s);
    });
    console.log(`MOON 总长 ${best.total + 1} 格（${(best.total + 1) * CELL} 米）`);
}

// ───────────────────────── 摘星峰顶 ─────────────────────────

function probePeak() {
    const BX0 = -2400, BX1 = 2400, BZ0 = -2400, BZ1 = 1000;
    const ox = Math.floor(BX0 / CELL), oz = Math.floor(BZ0 / CELL);
    const bw = Math.ceil(BX1 / CELL) - ox + 1, bh = Math.ceil(BZ1 / CELL) - oz + 1;
    const seen = new Uint8Array(bw * bh), q = new Int32Array(bw * bh);
    const sp = spawnWorldPoint();
    const st = (Math.floor(sp.z / CELL) - oz) * bw + (Math.floor(sp.x / CELL) - ox);
    let h = 0, t = 0;
    seen[st] = 1; q[t++] = st;
    const t0 = Date.now();
    while (h < t) {
        const i = q[h++], lx = i % bw, lz = (i / bw) | 0;
        for (const [x, z] of [[lx - 1, lz], [lx + 1, lz], [lx, lz - 1], [lx, lz + 1]]) {
            if (x < 0 || z < 0 || x >= bw || z >= bh) continue;
            const j = z * bw + x;
            if (seen[j]) continue;
            if (passableFor(kindAt(x + ox, z + oz), 0)) { seen[j] = 1; q[t++] = j; } else seen[j] = 2;
        }
    }
    console.log(`摘星峰：从出生点不带能力走得到 ${t} 格，${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const props = spotProps("canglong_peakTop");
    const c = placeCenter("摘星峰")!;
    let best: { x: number; z: number; y: number } | null = null;
    for (let z = Math.round(c.z) - 400; z <= c.z + 400; z += 2) for (let x = Math.round(c.x) - 400; x <= c.x + 400; x += 2) {
        placeAt(x, z, pi);
        if (pi.placeName !== "摘星峰" || pi.areaName !== "苍龙岭") continue;
        const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
        const j = (gz - oz) * bw + (gx - ox);
        if (seen[j] !== 1 || !isWalkableFor(kindAt(gx, gz), 0)) continue;
        const s = lockSpotFromProps(props, wc(gx), wc(gz), "canglong_peakTop");
        if (!clearOf(s.x, s.z, outerRadius(s) + 6)) continue;
        const y = groundY(s.x, s.z);
        if (!best || y > best.y) best = { x: s.x, z: s.z, y };
    }
    console.log(best ? `SPOT canglong_peakTop (${best.x}, ${best.z}) 地面高 ${best.y.toFixed(1)} 米` : "SPOT canglong_peakTop 没有找到");
}

if (run("terrace")) probeTerrace();
if (run("moon")) probeMoon();
// 5.18：窗口 200 格、桥长 40 格时回风谷里没有口袋（候选 384，口袋 0），放大到 300 格、80 格
if (run("qixia")) probePocketBridges("栖霞谷灵桥", "qixia_bridgeCliff", "栖霞谷", "回风谷", "qixia_spiritBridge", 6, 300, 80);
if (run("ladder")) probePocketBridges("苍龙岭云梯", "canglong_cloudLadder", "苍龙岭", "龙脊道", "canglong_cloudLadder", 1, 200, 40);
if (run("peak")) probePeak();
setChunkStamp(null);
