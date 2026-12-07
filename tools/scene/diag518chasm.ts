/**
 * 5.18 诊断（开发用，不写场景）：滑翔锁点（深谷圈、深谷水圈）周围的地面高度，看落差够不够起滑（GLIDE_MIN_HEIGHT）。
 *
 * 用法：cd tools && npx tsx scene/diag518chasm.ts
 *
 * 世界和 lockAudit 一样挂上台地、锁点深谷的高度钩子。每个锁点打印：中心原来的高度、压低后的高度、
 * 外沿外 30 米内地面高度的范围（起飞点），以及最高的起飞点相对压低后中心的落差。
 */
import { readFileSync } from "node:fs";
import { GLIDE_MIN_HEIGHT } from "../../src/data/Locomotion.ts";
import { LockStampRegistry, outerRadius } from "../../src/world/LockStamps.ts";
import { baseTerrainHeight, groundY, setHeightHook } from "../../src/world/WorldGen.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { buildTerrain } from "../lockAudit.ts";

const IDS = ["changfeng_floatStone", "chifeng_glideLanding", "miwu_cliffFar", "qixia_windTop", "mingyue_glideToIsland", "canglong_farIsle"];
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const terrain = buildTerrain(lv.towns, lv.spots);
const lr = new LockStampRegistry();
for (const s of lv.spots) lr.add(s);
setHeightHook([terrain.terraces.hook, lr.heightHook]);
try {
    for (const id of IDS) {
        const s = lv.spots.find(x => x.id === id);
        if (!s) { console.log(`${id}：场景里没有`); continue; }
        const o = outerRadius(s);
        let hi = -Infinity, lo = Infinity;
        for (let a = 0; a < 64; a++) {
            const c = Math.cos(a / 64 * Math.PI * 2), sn = Math.sin(a / 64 * Math.PI * 2);
            for (let r = o + 1; r <= o + 30; r += 2) {
                const h = groundY(s.x + c * r, s.z + sn * r);
                hi = Math.max(hi, h); lo = Math.min(lo, h);
            }
        }
        const center = groundY(s.x, s.z);
        const drop = hi - center;
        console.log(`${id.padEnd(24)} (${s.x}, ${s.z}) 印章 ${s.stamp} 外半径 ${o}  中心原高 ${baseTerrainHeight(s.x, s.z).toFixed(1)}  压低后 ${center.toFixed(1)}  ` +
            `外沿外 30 米 ${lo.toFixed(1)}~${hi.toFixed(1)}  最大落差 ${drop.toFixed(1)}${drop < GLIDE_MIN_HEIGHT ? "（不够起滑）" : ""}`);
    }
} finally {
    setHeightHook(null);
}
