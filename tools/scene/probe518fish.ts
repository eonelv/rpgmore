/**
 * 5.18 鱼表探针（只读）：找迷雾林古木林、栖霞谷、苍龙岭雪松坳里能钓鱼的水边世界坐标。
 * 用法：cd tools && npx tsx scene/probe518fish.ts
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell } from "../../src/world/WorldConfig.ts";
import { setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockStampRegistry } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { placeAt, newPlaceInfo } from "../../src/world/Areas.ts";
import { buildTerrain } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";

const c = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const tr = new TownRegistry(); for (const x of c.towns) tr.add(x);
const lr = new LockStampRegistry(); for (const x of c.spots) lr.add(x);
const t = buildTerrain(c.towns, c.spots);
setHeightHook([t.terraces.hook, t.islets.hook, t.passes.hook, lr.heightHook]);
setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.passes.stamp, t.bridges.stamp]);
const nav = new NavGrid();

const want = ["古木林", "雪松坳"];
const biomes = ["栖霞谷", "迷雾林", "苍龙岭"];
const found: Record<string, string[]> = {};
const info = newPlaceInfo();
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
for (let gz = -1600; gz <= 200; gz += 1) for (let gx = -1400; gx <= 1400; gx += 1) {
    if (nav.kind(gx, gz) !== Cell.Water) continue;
    let shore = false;
    for (const [dx, dz] of DIRS) if (nav.kind(gx + dx, gz + dz) !== Cell.Water && nav.kind(gx + dx, gz + dz) !== Cell.Mountain) { shore = true; break; }
    if (!shore) continue;
    const x = (gx + 0.5) * CELL, z = (gz + 0.5) * CELL;
    placeAt(x, z, info);
    const k = biomes.includes(info.areaName) ? info.areaName : "";
    const p = want.includes(info.placeName) ? info.placeName : "";
    if (!k && !p) continue;
    for (const tag of [k, p]) {
        if (!tag) continue;
        (found[tag] ??= []);
        if (found[tag].length < 3) found[tag].push(`(${x.toFixed(0)}, ${z.toFixed(0)}) ${info.areaName}/${info.placeName}`);
    }
}
for (const tag of [...want, ...biomes]) console.log(`${tag}：${(found[tag] ?? ["没有水边"]).join("；")}`);
