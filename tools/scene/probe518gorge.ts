/**
 * 5.18 任务 2 探针（开发用，不写场景）：给灵桥崖 qixia_bridgeCliff 在回风谷找位置和一座跨深谷的灵桥。
 *
 * 用法：cd tools && npx tsx scene/probe518gorge.ts
 *
 * 做法：世界按场景生成（qixia_bridgeCliff 不算；灵桥不登记 qixia_spiritBridge1，它以前通霞光坡的口袋，跨水）。
 * 候选锁点用峡谷圈（gorge：内圈 3 米、深谷 10 格，地面不压低），按格子叠在世界上（LockStamps.lockCellKind）；
 * 灵桥从内圈边沿着四个方向之一铺过深谷，落到环外第一块陆地，按铺桥前的格子过 checkSpiritBridge。
 * 要求：中心在回风谷；离摆放点够远，离 qixia_windTop ≥ WIND_TOP_GAP 米；不压道路；环里原来没有水（跨的是山谷，不是水）；
 * auditSpot（--spirit --glide）通过；另外只带滑翔时也走不到（canReach，带滑翔跨越）。
 */
import { readFileSync } from "node:fs";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { LOCK_AUDIT_RADIUS } from "../../src/data/World.ts";
import { BRIDGE_LAYOUT, TERRACE_LAYOUT } from "../../src/data/Terrain.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockCellKind, lockSpotFromProps, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { SpiritBridgeInfo, checkSpiritBridge } from "../../src/world/TerrainStamps.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { auditSpot, buildTerrain, canReach } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { LOCK_LAYOUT } from "./layout5.ts";

const ID = "qixia_bridgeCliff", PLACE = "回风谷", AREA = "栖霞谷";
const DROP_BRIDGE = "qixia_spiritBridge1";
const WIND_TOP_GAP = 80;
const SEARCH = 500, STEP = 8, MAX_TRIES = 400;

const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const kept = lv.spots.filter(s => s.id !== ID);
const windTop = lv.spots.find(s => s.id === "qixia_windTop")!;
const bridgeList = BRIDGE_LAYOUT.filter(b => b.id !== DROP_BRIDGE);
const terrain = buildTerrain(lv.towns, kept, TERRACE_LAYOUT, bridgeList);
for (const e of terrain.errors) console.log("地形错误：" + e);
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of kept) lockReg.add(s);
setHeightHook([terrain.terraces.hook, lockReg.heightHook]);
setChunkStamp([townReg.stamp, lockReg.stamp, terrain.terraces.stamp, terrain.bridges.stamp]);
const nav = new NavGrid();

const base = LOCK_LAYOUT.find(e => e.props.spotId === ID)!;
const props: LockSpotProps = { ...(base.props as unknown as LockSpotProps), stamp: "gorge", inner: 3, thickness: 10 };

let curSpot: LockSpotInfo | null = null;
let curBridge: SpiritBridgeInfo | null = null;
function spotKind(s: LockSpotInfo, gx: number, gz: number, k: number): number {
    const x0 = gx * CELL, x1 = x0 + CELL, z0 = gz * CELL, z1 = z0 + CELL;
    const nx = Math.max(x0 - s.x, 0, s.x - x1), fx = Math.max(Math.abs(x0 - s.x), Math.abs(x1 - s.x));
    const nz = Math.max(z0 - s.z, 0, s.z - z1), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z1 - s.z));
    return lockCellKind(s, Math.hypot(nx, nz), Math.hypot(fx, fz), k);
}
const onBridge = (b: SpiritBridgeInfo, gx: number, gz: number) =>
    b.alongX ? gz === b.gz && gx >= b.gx && gx < b.gx + b.length : gx === b.gx && gz >= b.gz && gz < b.gz + b.length;
function kindAt(gx: number, gz: number): number {
    let k = nav.kind(gx, gz);
    if (curSpot) k = spotKind(curSpot, gx, gz, k);
    if (curBridge && onBridge(curBridge, gx, gz)) k = Cell.SpiritBridge;
    return k;
}
const proxy = { kind: kindAt } as unknown as NavGrid;

interface Disk { x: number; z: number; r: number; }
const fixed: Disk[] = [
    ...lv.towns.map(t => ({ x: t.x, z: t.z, r: t.radius })),
    ...lv.lairs.map(l => ({ x: l.x, z: l.z, r: l.radius })),
    ...lv.npcs.map(n => ({ x: n.x, z: n.z, r: 2 })),
    ...kept.map(s => ({ x: s.x, z: s.z, r: outerRadius(s) + 2 })),
    ...lv.spawns.map(s => ({ x: s.x, z: s.z, r: s.radius })),
    ...lv.waystones.map(w => ({ x: w.x, z: w.z, r: 6 })),
    ...lv.weatherStones.map(w => ({ x: w.x, z: w.z, r: 2 })),
    ...lv.rarePoints.map(p => ({ x: p.x, z: p.z, r: p.radius })),
];
// 留着的灵桥格子：新锁点的环不能压上去
const bridgeCells: [number, number][] = [];
for (const b of bridgeList) for (let i = 0; i < b.length; i++) bridgeCells.push(b.alongX ? [b.gx + i, b.gz] : [b.gx, b.gz + i]);
const wc = (g: number) => (g + 0.5) * CELL;
const pi = newPlaceInfo();
const placeOf = (gx: number, gz: number) => { placeAt(wc(gx), wc(gz), pi); return { area: pi.areaName, place: pi.placeName }; };

/** 印章范围里：有道路、原来有水、压到留着的灵桥 → 不行 */
function footprintOK(s: LockSpotInfo): boolean {
    const o = outerRadius(s);
    for (const [bx, bz] of bridgeCells) if (Math.hypot(wc(bx) - s.x, wc(bz) - s.z) < o + 4) return false;
    for (let gz = Math.floor((s.z - o) / CELL); gz <= Math.floor((s.z + o) / CELL); gz++)
        for (let gx = Math.floor((s.x - o) / CELL); gx <= Math.floor((s.x + o) / CELL); gx++) {
            if (Math.hypot(wc(gx) - s.x, wc(gz) - s.z) > o + CELL) continue;
            const k = nav.kind(gx, gz);
            if (k === Cell.Road || k === Cell.Bridge || k === Cell.Water) return false;
        }
    return true;
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** 从内圈沿 (dx,dz) 铺过深谷的灵桥（curSpot 已叠上、curBridge 为空时调用）；铺不了返回 null */
function bridgeFor(s: LockSpotInfo, dx: number, dz: number): SpiritBridgeInfo | null {
    const cgx = Math.floor(s.x / CELL), cgz = Math.floor(s.z / CELL);
    let start = -1, end = -1;
    for (let i = 0; i < 40; i++) {
        const k = kindAt(cgx + dx * i, cgz + dz * i);
        if (start < 0) { if (k === Cell.Chasm) start = i - 1; continue; }
        if (k !== Cell.Chasm) { end = i; break; }
    }
    if (start < 0 || end < 0) return null;
    const ax = cgx + dx * start, az = cgz + dz * start, ex = cgx + dx * end, ez = cgz + dz * end;
    if (!isWalkableFor(kindAt(ax, az), 0) || !isWalkableFor(kindAt(ex, ez), 0)) return null;
    const b: SpiritBridgeInfo = { id: "qixia_gorgeBridge", gx: Math.min(ax, ex), gz: Math.min(az, ez), alongX: dx !== 0, length: Math.abs(ex - ax) + Math.abs(ez - az) + 1 };
    return checkSpiritBridge(b, kindAt, groundY).ok ? b : null;
}

const c = placeCenter(PLACE)!;
const cands: { s: LockSpotInfo; d: number }[] = [];
const rej = { place: 0, gap: 0, wind: 0, foot: 0, center: 0 };
for (let z = Math.round(c.z) - SEARCH; z <= c.z + SEARCH; z += STEP)
    for (let x = Math.round(c.x) - SEARCH; x <= c.x + SEARCH; x += STEP) {
        placeAt(x, z, pi);
        if (pi.placeName !== PLACE || pi.areaName !== AREA) { rej.place++; continue; }
        const s = lockSpotFromProps(props, x, z, ID);
        const o = outerRadius(s);
        if (fixed.some(f => Math.hypot(f.x - x, f.z - z) < f.r + o + 6)) { rej.gap++; continue; }
        if (Math.hypot(windTop.x - x, windTop.z - z) < WIND_TOP_GAP) { rej.wind++; continue; }
        if (!footprintOK(s)) { rej.foot++; continue; }
        curSpot = s;
        const ok = isWalkableFor(kindAt(Math.floor(x / CELL), Math.floor(z / CELL)), 0);
        curSpot = null;
        if (!ok) { rej.center++; continue; }
        cands.push({ s, d: Math.hypot(x - c.x, z - c.z) });
    }
cands.sort((a, b) => a.d - b.d);
console.log(`候选 ${cands.length}；排除：小地名 ${rej.place}、间距 ${rej.gap}、离风顶太近 ${rej.wind}、压路/有水/压灵桥 ${rej.foot}、中心不可走 ${rej.center}`);

const half = Math.ceil(LOCK_AUDIT_RADIUS / CELL);
const reasons = new Map<string, number>();
let tried = 0, found = false;
for (const cd of cands) {
    if (tried >= MAX_TRIES) break;
    const s = cd.s;
    curSpot = s; curBridge = null;
    const bridges = DIRS.map(([dx, dz]) => bridgeFor(s, dx, dz)).filter((b): b is SpiritBridgeInfo => !!b).sort((a, b) => a.length - b.length);
    if (bridges.length === 0) { reasons.set("四个方向都铺不了灵桥", (reasons.get("四个方向都铺不了灵桥") ?? 0) + 1); continue; }
    for (const b of bridges) {
        tried++;
        curBridge = b;
        const r = auditSpot(proxy, s, LOCK_AUDIT_RADIUS, { spiritSight: true, glide: true });
        let glideIn = false;
        if (r.status === "pass" && r.road) glideIn = canReach(proxy, s, r.road, ABILITY_BITS.glide, half, true);
        if (r.status === "pass" && !glideIn) {
            const a = placeOf(b.gx, b.gz), e = placeOf(b.alongX ? b.gx + b.length - 1 : b.gx, b.alongX ? b.gz : b.gz + b.length - 1);
            console.log(`SPOT ${ID} (${s.x}, ${s.z}) ${PLACE}，离风顶 ${Math.hypot(windTop.x - s.x, windTop.z - s.z).toFixed(0)} 米，道路起点 ${JSON.stringify(r.road)}，试了 ${tried}`);
            console.log(`BRIDGE ${JSON.stringify(b)}  ${a.place} → ${e.place}，跨 ${checkSpiritBridge({ ...b }, (gx, gz) => { const keep = curBridge; curBridge = null; const k = kindAt(gx, gz); curBridge = keep; return k; }, groundY).span} 格深谷`);
            found = true;
            break;
        }
        const key = glideIn ? "只带滑翔走得到" : r.errors.map(x => x.replace(/-?\d+/g, "#")).join("；");
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
    if (found) break;
}
curSpot = null; curBridge = null;
if (!found) console.log(`SPOT ${ID} 没有找到（试了 ${tried}）`);
for (const [k, n] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`REASON ${n}  ${k}`);
setChunkStamp(null);
setHeightHook(null);
