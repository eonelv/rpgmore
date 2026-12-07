/**
 * 5.18 任务 3 诊断（开发用）：月光灵桥分段后，从望月台到湖心岛沿桥走一遍，量每段连续灵桥格数、所需时间和灵息。
 * 世界和 lockAudit 一样挂上台地、小岛、灵桥。
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { LockStampRegistry } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { BASE_STAMINA } from "../../src/data/Balance.ts";
import { PLAYER_SPEED } from "../../src/data/Player.ts";
import { SPIRIT_SIGHT_STAMINA_RATE } from "../../src/data/Locomotion.ts";
import { MOON_SEGMENT_MAX_CELLS, SPIRIT_WALK_BUDGET } from "../../src/data/Terrain.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { buildTerrain } from "../lockAudit.ts";
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const t = buildTerrain(lv.towns, lv.spots);
for (const e of t.errors) console.log("地形错误：" + e);
const tr = new TownRegistry(); for (const x of lv.towns) tr.add(x);
const lr = new LockStampRegistry(); for (const s of lv.spots) lr.add(s);
setHeightHook([t.terraces.hook, t.islets.hook, lr.heightHook]);
setChunkStamp([tr.stamp, lr.stamp, t.terraces.stamp, t.islets.stamp, t.bridges.stamp]);
const nav = new NavGrid();
// 路线：(829, 96) 沿 z 到 (829, 12)，再沿 x 到 (668, 12)
const path: [number, number][] = [];
for (let gz = 97; gz >= 12; gz--) path.push([829, gz]);
for (let gx = 828; gx >= 667; gx--) path.push([gx, 12]);
const segs: number[] = [];
let run = 0, line = "";
for (const [gx, gz] of path) {
    const k = nav.kind(gx, gz);
    line += k === Cell.SpiritBridge ? "=" : k === Cell.Water ? "~" : ".";
    if (k === Cell.SpiritBridge) run++; else { if (run) segs.push(run); run = 0; }
}
if (run) segs.push(run);
console.log("路线（= 灵桥 . 陆地 ~ 水）：" + line);
const fullCells = BASE_STAMINA / SPIRIT_SIGHT_STAMINA_RATE * PLAYER_SPEED / 2;
console.log(`满灵息一口气 ${fullCells} 格；每段上限（${SPIRIT_WALK_BUDGET * 100}%）${MOON_SEGMENT_MAX_CELLS} 格`);
for (const n of segs) {
    const sec = n * 2 / PLAYER_SPEED;
    console.log(`  一段 ${n} 格 ${n * 2} 米，${sec.toFixed(1)} 秒，灵息 ${(sec * SPIRIT_SIGHT_STAMINA_RATE).toFixed(0)}${n > MOON_SEGMENT_MAX_CELLS ? "  超过上限" : ""}`);
}
if (path.some(([gx, gz]) => nav.kind(gx, gz) === Cell.Water)) console.log("路线上还有水：桥没接上");
setChunkStamp(null); setHeightHook(null);
