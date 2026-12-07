/**
 * 5.18 机关锁候选核对（开发用，只读）：对给定的候选（锁点 id、坐标、门口方向）打出中心格子、小地名、离原坐标的距离、
 * 门口格子（data/World 的 lockGateCells）盖章前后的类型、门外机关点（lockGateFront）的格子和高度，以及 auditSpot 结果。
 *
 * 用法：cd tools && npx tsx scene/probe518gate.ts id:x:z:angle [id:x:z:angle ...]
 * 世界挂法同 lockAudit 的 auditSpots（含小岛）；候选锁点替换场景里同 id 的锁点。
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockStampRegistry, lockSpotFromProps } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt } from "../../src/world/Areas.ts";
import { LOCK_AUDIT_RADIUS, lockGateCells, lockGateFront } from "../../src/data/World.ts";
import { auditSpot, buildTerrain } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { LOCK_LAYOUT } from "./layout5.ts";

const CH = ".,=#~oTbs^ircvtBGX";
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const pi = newPlaceInfo();

for (const arg of process.argv.slice(2)) {
    const [id, xs, zs, as] = arg.split(":");
    const e = LOCK_LAYOUT.find(l => l.props.spotId === id);
    if (!e) { console.log(`${id}：layout5 里没有`); continue; }
    const cand = lockSpotFromProps({ ...(e.props as object), gateAngle: Number(as) }, Number(xs), Number(zs), id);
    const spots = lv.spots.filter(s => s.id !== id);
    // 盖章前（候选不挂）
    const before = (() => {
        const t = buildTerrain(lv.towns, spots);
        const tr = new TownRegistry(); for (const x of lv.towns) tr.add(x);
        const lr = new LockStampRegistry(); for (const s of spots) lr.add(s);
        setHeightHook([t.terraces.hook, t.islets.hook, lr.heightHook]);
        setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.bridges.stamp]);
        const nav = new NavGrid();
        const m = new Map<string, number>();
        for (const [gx, gz] of lockGateCells(cand)) m.set(gx + "," + gz, nav.kind(gx, gz));
        setChunkStamp(null); setHeightHook(null);
        return m;
    })();
    const all = [...spots, cand];
    const t = buildTerrain(lv.towns, all);
    const tr = new TownRegistry(); for (const x of lv.towns) tr.add(x);
    const lr = new LockStampRegistry(); for (const s of all) lr.add(s);
    setHeightHook([t.terraces.hook, t.islets.hook, lr.heightHook]);
    setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.bridges.stamp]);
    const nav = new NavGrid();
    placeAt(cand.x, cand.z, pi);
    const cgx = Math.floor(cand.x / CELL), cgz = Math.floor(cand.z / CELL);
    const f = lockGateFront(cand);
    const gate = lockGateCells(cand);
    console.log(`\n=== ${id} (${cand.x}, ${cand.z}) 门口 ${cand.gateAngle}° ${pi.areaName}/${pi.placeName}，离原坐标 ${Math.hypot(cand.x - e.x, cand.z - e.z).toFixed(0)} 米`);
    console.log(`  中心格 ${CH[nav.kind(cgx, cgz)]} 地面 ${groundY(cand.x, cand.z).toFixed(1)}；门外机关点 (${f.x}, ${f.z}) 格 ${CH[nav.kind(Math.floor(f.x / CELL), Math.floor(f.z / CELL))]} 地面 ${groundY(f.x, f.z).toFixed(1)}`);
    console.log(`  门口 ${gate.length} 格：` + gate.map(([gx, gz]) => `(${gx},${gz}) ${CH[before.get(gx + "," + gz) ?? 0]}→${CH[nav.kind(gx, gz)]}`).join(" "));
    const r = auditSpot(nav, cand, LOCK_AUDIT_RADIUS, { spiritSight: true, glide: true });
    console.log(`  审计 ${r.status}${r.road ? ` 起点道路 (${r.road.gx},${r.road.gz})` : ""}；${[...r.notes, ...r.errors].join("；")}`);
    const n = Math.ceil((cand.inner + cand.thickness * CELL + 6) / CELL);
    for (let gz = cgz - n; gz <= cgz + n; gz++) {
        let row = "";
        for (let gx = cgx - n; gx <= cgx + n; gx++) row += gx === cgx && gz === cgz ? "@" : (CH[nav.kind(gx, gz)] ?? "?");
        console.log("   " + row);
    }
    setChunkStamp(null); setHeightHook(null);
}
