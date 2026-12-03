/**
 * 5.18 点位探针（开发用，不写场景）：给四区的刷怪点、精英营地、风铃石、观天石、稀有素材点找坐标，
 * 结果按 layout5 的 LayoutEntry 格式打印，可直接贴进表里。
 *
 * 用法：cd tools && npx tsx scene/probe518pts.ts
 *
 * 规则（和 levelCheck 一致，再留一点余量）：
 * - 中心在指定小地名、中心格子可走；圈内可走 ≥ 90%（稀有素材点 100%，风铃石按补药半径 6 米）；
 * - 不进巢穴圈；刷怪点、野外风铃石离聚落圈 ≥ 30 米；聚落里的风铃石、观天石在聚落圈内；
 * - 离 NPC、风铃石、观天石 ≥ WAYSTONE_NPC_GAP_MIN；离锁点外环 ≥ 6 米；
 * - 已选的点之间：半径之和 + gap（刷怪点 40 米，石头和素材点 10 米）。
 * 先摆聚落里的石头，再摆野外风铃石、稀有素材点，最后摆刷怪点（离石头远一点）。最后由 levelCheck 在真实场景上复核。
 */
import { readFileSync } from "node:fs";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { setChunkStamp, spawnWorldPoint } from "../../src/world/WorldGen.ts";
import { RESOURCE_POINT_LAYOUT as L5_RP, SPAWN_LAYOUT as L5_SPAWN, WAYSTONE_LAYOUT as L5_WS, WEATHER_STONE_LAYOUT as L5_WST } from "./layout5.ts";
import { LockStampRegistry, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { parseLevel, SCENE_FILE, WAYSTONE_NPC_GAP_MIN, LEVEL_OPEN_MIN, SWIM_REACH_PLACES } from "../levelCheck.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";

type Kind = "spawn" | "waystone" | "stone" | "rare";
interface Spec {
    kind: Kind; name: string; area: string; place: string;
    /** 圈半径（刷怪点 radius、风铃石补药半径、素材点 radius；观天石 2） */
    r: number;
    /** 在这个聚落圈里（聚落里的风铃石、观天石） */
    town?: string;
    props: Record<string, unknown>;
}

const AREA_TOWN: Record<string, string> = { 明月湖: "yuge", 迷雾林: "shoulin", 栖霞谷: "xiayin", 苍龙岭: "longji" };
const TOWN_NAME: Record<string, string> = { yuge: "渔歌渡", shoulin: "守林人小屋", xiayin: "霞隐观", longji: "龙脊驿" };
const AREA_PREFIX: Record<string, string> = { 明月湖: "mingyue", 迷雾林: "miwu", 栖霞谷: "qixia", 苍龙岭: "canglong" };

const specs: Spec[] = [];
// 聚落里的风铃石、观天石
for (const area of Object.keys(AREA_TOWN)) {
    const t = AREA_TOWN[area], pre = AREA_PREFIX[area];
    specs.push({ kind: "waystone", name: `waystone_${t}`, area, place: "", r: 6, town: t, props: { waystoneId: `${pre}_${t}`, waystoneName: TOWN_NAME[t] } });
    specs.push({ kind: "stone", name: `weatherstone_${t}`, area, place: "", r: 2, town: t, props: { stoneId: `${pre}_${t}_stone`, stoneName: `${TOWN_NAME[t]}观天石` } });
}
// 野外风铃石：每区 2 个（聚落 1 + 野外 2 = 3，设计 08 §2）
const WILD_WAYSTONES: [string, string, string][] = [
    ["明月湖", "芦花滩", "luhua"], ["明月湖", "望月台", "wangyue"],
    ["迷雾林", "萤火洞", "yinghuo"], ["迷雾林", "藏鹿径", "canglu"],
    ["栖霞谷", "霞光坡", "xiaguang"], ["栖霞谷", "听泉潭", "tingquan"],
    ["苍龙岭", "雪松坳", "xuesong"], ["苍龙岭", "断云崖", "duanyun"],
];
for (const [area, place, k] of WILD_WAYSTONES) {
    specs.push({ kind: "waystone", name: `waystone_${k}`, area, place, r: 6, props: { waystoneId: `${AREA_PREFIX[area]}_${k}`, waystoneName: place } });
}
// 稀有素材点（设计 08：萤芝 夜晚萤火洞、霞露 晴天清晨霞光坡、雷晶 雷暴天断云崖；月华鳞是鱼，不占资源点）
specs.push({ kind: "rare", name: "rare_glowcap", area: "迷雾林", place: "萤火洞", r: 3, props: { pointId: "miwu_glowcap", materialId: "glowcap", period: "night", radius: 3 } });
specs.push({ kind: "rare", name: "rare_glowDew", area: "栖霞谷", place: "霞光坡", r: 3, props: { pointId: "qixia_glowDew", materialId: "glowDew", weather: "clear", period: "dawn", radius: 3 } });
specs.push({ kind: "rare", name: "rare_thunderCrystal", area: "苍龙岭", place: "断云崖", r: 3, props: { pointId: "canglong_thunderCrystal", materialId: "thunderCrystal", weather: "storm", radius: 3 } });
// 刷怪点：每区 8 个普通 + 2 个精英营地（设计 08 §2：刷怪点 8~12、精英营地 2；怪物按设计 08 §6–§9）
const sp = (area: string, place: string, name: string, kind: string, count: number, radius: number, elite = false): Spec =>
    ({ kind: "spawn", name, area, place, r: radius, props: { kind, count, radius, clearRandom: true, ...(elite ? { elite: true } : {}) } });
specs.push(
    // 明月湖：水蛙、芦苇妖、水鬼（夜晚）
    sp("明月湖", "芦花滩", "luhua_frogs", "frog", 3, 10), sp("明月湖", "芦花滩", "luhua_reeds", "reedWraith", 2, 10),
    sp("明月湖", "芦花滩", "luhua_frogs_b", "frog", 3, 10), sp("明月湖", "渔歌渡", "yuge_frogs", "frog", 2, 8),
    sp("明月湖", "望月台", "wangyue_drowned", "drowned", 2, 10), sp("明月湖", "望月台", "wangyue_reeds", "reedWraith", 2, 10),
    sp("明月湖", "湖心岛", "huxin_drowned", "drowned", 2, 8), sp("明月湖", "渔歌渡", "yuge_reeds", "reedWraith", 2, 8),
    sp("明月湖", "芦花滩", "luhua_camp_elite", "reedWraith", 1, 6, true), sp("明月湖", "望月台", "wangyue_camp_elite", "frog", 2, 8, true),
    // 迷雾林：雾狼、蘑菇人、藤蔓怪
    sp("迷雾林", "古木林", "gumu_wolves", "mistWolf", 3, 10), sp("迷雾林", "古木林", "gumu_mushrooms", "mushroom", 3, 10),
    sp("迷雾林", "萤火洞", "yinghuo_mushrooms", "mushroom", 3, 10), sp("迷雾林", "萤火洞", "yinghuo_vines", "vine", 2, 8),
    sp("迷雾林", "藏鹿径", "canglu_wolves", "mistWolf", 3, 10), sp("迷雾林", "藏鹿径", "canglu_wolves_b", "mistWolf", 2, 10),
    sp("迷雾林", "千年树", "qiannian_vines", "vine", 2, 8), sp("迷雾林", "千年树", "qiannian_wolves", "mistWolf", 3, 10),
    sp("迷雾林", "萤火洞", "yinghuo_camp_elite", "mushroom", 2, 8, true), sp("迷雾林", "千年树", "qiannian_camp_elite", "vine", 1, 6, true),
    // 栖霞谷：花妖、山魈、幽灵
    sp("栖霞谷", "霞光坡", "xiaguang_flowers", "flowerSprite", 3, 10), sp("栖霞谷", "霞光坡", "xiaguang_flowers_b", "flowerSprite", 2, 10),
    sp("栖霞谷", "霞光坡", "xiaguang_mandrills", "mandrill", 2, 10), sp("栖霞谷", "枫林渡", "fenglindu_ghosts", "ghost", 2, 10),
    sp("栖霞谷", "回风谷", "huifeng_mandrills", "mandrill", 3, 10), sp("栖霞谷", "回风谷", "huifeng_flowers", "flowerSprite", 2, 10),
    sp("栖霞谷", "听泉潭", "tingquan_ghosts", "ghost", 2, 10), sp("栖霞谷", "听泉潭", "tingquan_flowers", "flowerSprite", 2, 10),
    sp("栖霞谷", "回风谷", "huifeng_camp_elite", "mandrill", 1, 6, true), sp("栖霞谷", "听泉潭", "tingquan_camp_elite", "ghost", 2, 8, true),
    // 苍龙岭：雪狼、岩鹰、雷鸟（雷暴天）
    sp("苍龙岭", "龙脊道", "longji_wolves", "snowWolf", 3, 10), sp("苍龙岭", "龙脊道", "longji_eagles", "eagle", 2, 10),
    sp("苍龙岭", "雪松坳", "xuesong_wolves", "snowWolf", 3, 10), sp("苍龙岭", "雪松坳", "xuesong_wolves_b", "snowWolf", 3, 10),
    sp("苍龙岭", "断云崖", "duanyun_eagles", "eagle", 2, 10), sp("苍龙岭", "断云崖", "duanyun_thunderbirds", "thunderBird", 2, 10),
    sp("苍龙岭", "摘星峰", "zhaixing_eagles", "eagle", 2, 10), sp("苍龙岭", "摘星峰", "zhaixing_wolves", "snowWolf", 2, 10),
    sp("苍龙岭", "断云崖", "duanyun_camp_elite", "eagle", 1, 6, true), sp("苍龙岭", "雪松坳", "xuesong_camp_elite", "snowWolf", 2, 8, true),
);

// ── 世界：挂上场景里的聚落、锁点印章（和 levelCheck 一致） ──
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of lv.spots) lockReg.add(s);
setChunkStamp([townReg.stamp, lockReg.stamp]);
const nav = new NavGrid();
const walk = (x: number, z: number) => isWalkableFor(nav.kind(Math.floor(x / CELL), Math.floor(z / CELL)), 0);

// ── 从出生点不带能力能走到的格子（四邻接，和 levelCheck 的 unreachableFromSpawn 一致：目标 3 格内有一格连通就算） ──
const BX0 = -2400, BX1 = 2400, BZ0 = -2400, BZ1 = 1000;
const ox = Math.floor(BX0 / CELL), oz = Math.floor(BZ0 / CELL);
const bw = Math.ceil(BX1 / CELL) - ox + 1, bh = Math.ceil(BZ1 / CELL) - oz + 1;
function flood(mask: number): Uint8Array {
    const seen = new Uint8Array(bw * bh);
    const queue = new Int32Array(bw * bh);
    const sp0 = spawnWorldPoint();
    const start = (Math.floor(sp0.z / CELL) - oz) * bw + (Math.floor(sp0.x / CELL) - ox);
    let head = 0, tail = 0;
    seen[start] = 1; queue[tail++] = start;
    while (head < tail) {
        const i = queue[head++];
        const lx = i % bw, lz = (i / bw) | 0;
        for (const [x, z] of [[lx - 1, lz], [lx + 1, lz], [lx, lz - 1], [lx, lz + 1]]) {
            if (x < 0 || z < 0 || x >= bw || z >= bh) continue;
            const j = z * bw + x;
            if (seen[j]) continue;
            seen[j] = 1;
            if (isWalkableFor(nav.kind(x + ox, z + oz), mask)) queue[tail++] = j;
            else seen[j] = 2;   // 看过但不可走
        }
    }
    return seen;
}
const seenFoot = flood(0), seenSwim = flood(ABILITY_BITS.swim);
/** swim：按带着游泳算（SWIM_REACH_PLACES 里的小地名，和 levelCheck 一致） */
function reachable(x: number, z: number, swim = false): boolean {
    const seen = swim ? seenSwim : seenFoot;
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const lx = gx + dx - ox, lz = gz + dz - oz;
        if (lx < 0 || lz < 0 || lx >= bw || lz >= bh) continue;
        if (seen[lz * bw + lx] === 1) return true;
    }
    return false;
}
function openRatio(x: number, z: number, r: number): number {
    let n = 0, ok = 0;
    for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++)
        for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
            const cx = (gx + 0.5) * CELL, cz = (gz + 0.5) * CELL;
            if ((cx - x) ** 2 + (cz - z) ** 2 > r * r) continue;
            n++;
            if (isWalkableFor(nav.kind(gx, gz), 0)) ok++;
        }
    return n ? ok / n : 0;
}

const townById = new Map(lv.towns.map(t => [t.id, t]));
interface Chosen { x: number; z: number; r: number; kind: Kind; }
const chosen: Chosen[] = [
    // 已有的风铃石、观天石、稀有素材点、刷怪点（前两区）也参与间距
    // 场景里已经写过的 5.18 点（上一次探针的结果）不算，重新找
    ...lv.waystones.filter(w => !L5_WS.some(e => e.props.waystoneId === w.id)).map(w => ({ x: w.x, z: w.z, r: 0, kind: "waystone" as Kind })),
    ...lv.weatherStones.filter(w => !L5_WST.some(e => e.props.stoneId === w.id)).map(w => ({ x: w.x, z: w.z, r: 0, kind: "stone" as Kind })),
    ...lv.rarePoints.filter(p => !L5_RP.some(e => e.props.pointId === p.id)).map(p => ({ x: p.x, z: p.z, r: p.radius, kind: "rare" as Kind })),
    ...lv.spawns.filter(s => !L5_SPAWN.some(e => e.name === s.id)).map(s => ({ x: s.x, z: s.z, r: s.radius, kind: "spawn" as Kind })),
];
const pi = newPlaceInfo();
const STEP = 4;
const out: Record<Kind, string[]> = { spawn: [], waystone: [], stone: [], rare: [] };
const fails: string[] = [];

for (const s of specs) {
    const town = s.town ? townById.get(s.town) : undefined;
    if (s.town && !town) { fails.push(`${s.name}：场景里没有聚落 ${s.town}`); continue; }
    const c = town ? { x: town.x, z: town.z } : placeCenter(s.place);
    if (!c) { fails.push(`${s.name}：找不到小地名 ${s.place}`); continue; }
    const span = town ? town.radius : 400;
    // 聚落里的石头：目标离中心 15 米（和十里亭驿、枫林村一样），野外的：小地名中心
    const want = town ? 15 : 0;
    const needOpen = s.kind === "rare" ? 1 : LEVEL_OPEN_MIN;
    const gap = s.kind === "spawn" ? 40 : 10;
    let best: { x: number; z: number; score: number } | null = null;
    for (let z = Math.round(c.z) - span; z <= c.z + span; z += STEP) {
        for (let x = Math.round(c.x) - span; x <= c.x + span; x += STEP) {
            placeAt(x, z, pi);
            if (pi.areaName !== s.area) continue;
            if (!town && pi.placeName !== s.place) continue;
            if (town && Math.hypot(x - town.x, z - town.z) > town.radius - 3) continue;
            if (!walk(x, z)) continue;
            if (!reachable(x, z, SWIM_REACH_PLACES.indexOf(pi.placeName) >= 0)) continue;   // 从出生点走得到（levelCheck 同一条；望月台带着游泳）
            if (lv.lairs.some(l => Math.hypot(x - l.x, z - l.z) < l.radius + s.r + 5)) continue;
            if (!town && lv.towns.some(t => Math.hypot(x - t.x, z - t.z) < t.radius + s.r + 30)) continue;
            if (lv.npcs.some(n => Math.hypot(x - n.x, z - n.z) < WAYSTONE_NPC_GAP_MIN + s.r + 1)) continue;
            if (lv.spots.some(p => Math.hypot(x - p.x, z - p.z) < outerRadius(p) + s.r + 6)) continue;
            if (chosen.some(o => {
                const d = Math.hypot(x - o.x, z - o.z);
                // 石头之间按 WAYSTONE_NPC_GAP_MIN；刷怪点离石头、素材点再远 20 米（传送落地不被围）
                const g = (s.kind === "spawn") !== (o.kind === "spawn") ? 20 : (s.kind === "spawn" ? gap : Math.max(gap, WAYSTONE_NPC_GAP_MIN + 1));
                return d < s.r + o.r + g;
            })) continue;
            if (openRatio(x, z, s.r) < needOpen) continue;
            const score = Math.abs(Math.hypot(x - c.x, z - c.z) - want);
            if (!best || score < best.score) best = { x, z, score };
        }
    }
    if (!best) { fails.push(`${s.name}（${s.area}·${s.place || s.town}）：没有合规位置`); continue; }
    chosen.push({ x: best.x, z: best.z, r: s.r, kind: s.kind });
    placeAt(best.x, best.z, pi);
    const props = JSON.stringify(s.props).replace(/"([a-zA-Z]+)":/g, "$1: ").replace(/,/g, ", ").replace(/\{/g, "{ ").replace(/\}/g, " }");
    out[s.kind].push(`    { name: "${s.name}", x: ${best.x}, z: ${best.z}, place: "${pi.placeName}", props: ${props} },`);
}
setChunkStamp(null);
for (const k of ["waystone", "stone", "rare", "spawn"] as Kind[]) {
    console.log(`=== ${k}（${out[k].length}） ===`);
    for (const l of out[k]) console.log(l);
}
console.log(`=== 失败（${fails.length}） ===`);
for (const f of fails) console.log(f);
