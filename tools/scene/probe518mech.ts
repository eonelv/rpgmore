/**
 * 5.18 机关摆放探针（开发用，只读，不写场景）：打出机关相关锁点、首领巢穴周围的格子图和高度，给雷门、冰洞急流、
 * 避雷针、回风谷气流、雾区找坐标用。
 *
 * 用法：cd tools && npx tsx scene/probe518mech.ts
 *       R=60 npx tsx scene/probe518mech.ts          半径（米，缺省 40）
 *       ONLY=canglong_thunderGate npx tsx scene/probe518mech.ts
 *
 * 世界挂法和 probe518 / lockAudit 一样：印章 [聚落, 锁点, 台地坡环, 灵桥]，高度钩子 [台地, 锁点深谷]。
 * 图例：. 草 , 沙 = 路 # 桥 ~ 水 o 岩石 T 树 b 灌木 s 树桩 ^ 山 i 冰 r 碎石 c 裂岩 v 藤墙 t 密灌木 B 灵桥 G 灵门 X 深谷 @ 中心
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook, WATER_Y } from "../../src/world/WorldGen.ts";
import { LockStampRegistry, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { buildTerrain } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";

const R = Number(process.env.R ?? 40);
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const CH = ".,=#~oTbs^ircvtBGX";

const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of lv.spots) lockReg.add(s);
const terrainReg = buildTerrain(lv.towns, lv.spots);
for (const e of terrainReg.errors) console.log("地形错误：" + e);
setChunkStamp([townReg.stamp, lockReg.stamp, terrainReg.terraces.stamp, terrainReg.bridges.stamp]);
setHeightHook([terrainReg.terraces.hook, lockReg.heightHook]);
const nav = new NavGrid();
const pi = newPlaceInfo();

function dump(label: string, cx: number, cz: number, r = R) {
    placeAt(cx, cz, pi);
    const gcx = Math.floor(cx / CELL), gcz = Math.floor(cz / CELL), n = Math.ceil(r / CELL);
    console.log(`\n=== ${label} 中心 (${cx.toFixed(1)}, ${cz.toFixed(1)}) 格 (${gcx}, ${gcz}) ${pi.areaName}/${pi.placeName} ` +
        `地面 ${groundY(cx, cz).toFixed(1)}（水面 ${WATER_Y}）===`);
    console.log(`    gx ${gcx - n} … ${gcx + n}（左到右），gz ${gcz - n} … ${gcz + n}（上到下）`);
    for (let gz = gcz - n; gz <= gcz + n; gz++) {
        let row = "";
        for (let gx = gcx - n; gx <= gcx + n; gx++) {
            if (gx === gcx && gz === gcz) { row += "@"; continue; }
            const k = nav.kind(gx, gz);
            row += CH[k] ?? "?";
        }
        console.log(String(gz).padStart(6) + " " + row);
    }
    // 高度：每 8 米一个样本
    const hs: string[] = [];
    for (let dz = -r; dz <= r; dz += 8) {
        let line = "";
        for (let dx = -r; dx <= r; dx += 8) line += groundY(cx + dx, cz + dz).toFixed(0).padStart(4);
        hs.push(line);
    }
    console.log("    高度（每 8 米，左上是 -R,-R）：\n" + hs.join("\n"));
}

const SPOT_IDS = ["canglong_thunderGate", "mingyue_iceCave", "mingyue_lightningRod", "qixia_bronzeCauldron",
    "qixia_windTop", "qixia_bridgeCliff", "miwu_fogAltar"];
for (const id of SPOT_IDS) {
    if (ONLY.length && ONLY.indexOf(id) < 0) continue;
    const s = lv.spots.find(x => x.id === id);
    if (!s) { console.log(`\n=== ${id}：场景里没有 ===`); continue; }
    console.log(`\n锁点 ${id}: stamp ${s.stamp} inner ${s.inner} thickness ${s.thickness} 外半径 ${outerRadius(s)} needs [${s.needs.join(",")}]`);
    dump(id, s.x, s.z);
}
for (const l of lv.lairs) {
    if (ONLY.length && ONLY.indexOf(l.bossId) < 0) continue;
    console.log(`\n巢穴 ${l.bossId}: (${l.x}, ${l.z}) 半径 ${l.radius} stoneAngle ${(l as { stoneAngle?: number }).stoneAngle ?? "-"}`);
}
for (const place of ["千年树", "断云崖", "回风谷"]) {
    const c = placeCenter(place);
    console.log(`小地名中心 ${place}: ${c ? `(${c.x.toFixed(1)}, ${c.z.toFixed(1)})` : "找不到"}`);
}
for (const lid of ["thunderRoc", "vineMother"]) {
    if (ONLY.length && ONLY.indexOf(lid) < 0) continue;
    const l = lv.lairs.find(x => x.bossId === lid);
    if (l) dump("巢穴 " + lid, l.x, l.z, Math.max(R, l.radius + 10));
}
setChunkStamp(null);
setHeightHook(null);
