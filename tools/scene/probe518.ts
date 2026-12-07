/**
 * 5.18 锁点坐标探针（开发用，不写场景）：给 layout5 里的占位锁点和还没摆的四区锁点找坐标。
 *
 * 用法：cd tools && npx tsx scene/probe518.ts
 *
 * 规则（和 levelCheck、lockAudit 一致）：
 * - 中心在指定小地名里；带着 needs 时中心格子（内圈清障后）可走；
 * - 离聚落、巢穴、NPC、已有锁点足够远；有印章时不压道路；
 * - needs 里有地形能力（游泳、攀爬、火、冰、破岩）时 auditSpot 必须通过。候选锁点的印章按格子叠在已生成的
 *   地形上（和 LockStamps.stampLock 同一套几何），不重建世界；最后由 levelCheck / lockAudit 在真实场景上复核。
 * 只需要非地形能力的锁点（风、雷、灵视、滑翔、寒、毒）审计会跳过，这里取离小地名中心最近的合规位置。
 */
import { readFileSync } from "node:fs";
import { ABILITY_BITS, AbilityId } from "../../src/data/Abilities.ts";
import { LOCK_AUDIT_RADIUS, lockGateCells } from "../../src/data/World.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { GLIDE_MIN_HEIGHT } from "../../src/data/Locomotion.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockCellKind, lockHeightAt, lockSpotFromProps, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { auditSpot, auditedAbilities, buildTerrain, passableFor } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { LOCK_LAYOUT, isPlaceholder } from "./layout5.ts";
import { LOCK_LAYOUT as LOCK_LAYOUT_311 } from "./layout311.ts";

interface Spec { id: string; place: string; props: LockSpotProps; }

const AREA_BY_PREFIX: [string, string][] = [["changfeng_", "长风原"], ["chifeng_", "赤枫丘"],
    ["mingyue_", "明月湖"], ["miwu_", "迷雾林"], ["qixia_", "栖霞谷"], ["canglong_", "苍龙岭"]];
const areaOfId = (id: string) => AREA_BY_PREFIX.find(([p]) => id.startsWith(p))![1];

const spec = (id: string, place: string, needs: AbilityId[], kind: string, reward: string, stamp: string, inner: number): Spec =>
    ({ id, place, props: { spotId: id, needs, kind, reward, stamp, inner } as LockSpotProps });

/** 还没摆的四区锁点（设计 08 §7–§9 的锁点表）。摘星峰顶（需要"无"）不在这里，见日志 */
const NEW_SPECS: Spec[] = [
    // 迷雾林
    spec("miwu_fogAltar", "千年树", ["wind"], "shrine", "shrine", "none", 4),
    spec("miwu_vineTomb", "古木林", ["fire"], "chest", "purpleGear", "vineWall", 4),
    spec("miwu_treeCrown", "千年树", ["climb"], "shrine", "shrine", "none", 3),
    spec("miwu_cliffFar", "藏鹿径", ["glide"], "chest", "skillRune_fog", "none", 3),
    spec("miwu_undergroundRiver", "古木林", ["swim", "breakRock"], "chest", "legendaryAffixRecipe", "crackedRock", 4),
    // 栖霞谷
    // 瀑布后的洞府：天然地形缺游泳也能爬进去，加护城河（要游泳），找外圈被山围住的位置（要攀爬）
    spec("qixia_grotto", "听泉潭", ["swim", "climb"], "shrine", "shrine", "moat", 3),
    spec("qixia_bridgeCliff", "回风谷", ["spiritSight"], "chest", "lockChest", "none", 3),
    spec("qixia_windTop", "回风谷", ["glide"], "shrine", "shrine", "none", 3),
    spec("qixia_oldRoad", "霞光坡", ["breakRock"], "chest", "purpleGear", "crackedRock", 4),
    spec("qixia_bronzeCauldron", "枫林渡", ["thunder"], "chest", "legendaryAffixRecipe", "none", 3),
    // 苍龙岭
    spec("canglong_eagleNest", "断云崖", ["climb"], "shrine", "shrine", "none", 3),
    spec("canglong_farIsle", "雪松坳", ["glide", "swim"], "shrine", "shrine", "moat", 4),
    spec("canglong_iceCave", "雪松坳", ["coldResist", "fire"], "chest", "lockChest", "vineWall", 4),
    spec("canglong_thunderGate", "摘星峰", ["thunder"], "chest", "purpleGear", "none", 3),
    spec("canglong_crackedTunnel", "龙脊道", ["breakRock"], "chest", "legendaryAffixRecipe", "crackedRock", 4),
    spec("canglong_poisonMine", "断云崖", ["poisonResist"], "chest", "lockChest", "none", 3),
];

const ALL_SPECS: Spec[] = [
    ...LOCK_LAYOUT.filter(isPlaceholder).map(e => ({ id: String(e.props.spotId), place: e.place, props: e.props as unknown as LockSpotProps })),
    ...NEW_SPECS,
];
/** 环境变量 ONLY=id1,id2 只探这几个（诊断用） */
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
/**
 * 环境变量 MOVE=id1,id2（5.18 滑翔锁）：给两张摆放表里已经摆好的锁点重新找坐标，props 按表里的。
 * 这些锁点不算进世界（不盖印章）和间距
 */
const MOVE = (process.env.MOVE ?? "").split(",").filter(Boolean);
const PLACED = [...LOCK_LAYOUT_311, ...LOCK_LAYOUT];
const MOVE_SPECS: Spec[] = MOVE.map(id => {
    const e = PLACED.find(p => p.props.spotId === id);
    if (!e) throw new Error(`两张摆放表里都没有锁点 ${id}`);
    return { id, place: e.place, props: e.props as unknown as LockSpotProps };
});
const SPECS = MOVE.length ? MOVE_SPECS : ONLY.length ? ALL_SPECS.filter(s => ONLY.indexOf(s.id) >= 0) : ALL_SPECS;
/** 5.18：灵视、滑翔也审计（和 lockAudit --spirit --glide 一样） */
const AUDIT_OPTS = { spiritSight: true, glide: true };
const AUDITED = auditedAbilities(AUDIT_OPTS) as readonly string[];
/** 失败原因分类计数（数字换成 #） */
const reasonCount = new Map<string, number>();

// ── 世界：挂上场景里的聚落、锁点印章 ──
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
/** 场景里留着的锁点（要挪的不算） */
const keptSpots = lv.spots.filter(s => MOVE.indexOf(s.id) < 0);
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of keptSpots) lockReg.add(s);
// 5.18：台地、灵桥和游戏一样挂上（印章 [聚落, 锁点, 台地坡环, 灵桥]，高度钩子 [台地, 锁点深谷, 候选深谷]）。
// 以前不挂，望月台台地看不见，滑翔锁点量不到台地的落差
const terrainReg = buildTerrain(lv.towns, keptSpots);
for (const e of terrainReg.errors) console.log("地形错误：" + e);
setChunkStamp([townReg.stamp, lockReg.stamp, terrainReg.terraces.stamp, terrainReg.bridges.stamp]);
const nav = new NavGrid();

/** 一个格子被锁点 s 盖章后的类型：直接调 LockStamps.lockCellKind（5.18，和 stampLock 同一套几何，含多层环、盖山体） */
function stampCell(kind: number, gx: number, gz: number, s: LockSpotInfo): number {
    const x0 = gx * CELL, x1 = x0 + CELL, z0 = gz * CELL, z1 = z0 + CELL;
    const nx = Math.max(x0 - s.x, 0, s.x - x1), fx = Math.max(Math.abs(x0 - s.x), Math.abs(x1 - s.x));
    const nz = Math.max(z0 - s.z, 0, s.z - z1), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z1 - s.z));
    return lockCellKind(s, Math.hypot(nx, nz), Math.hypot(fx, fz), kind, undefined, x0 + CELL / 2, z0 + CELL / 2);
}
const overlays: LockSpotInfo[] = [];
// 5.18：深谷印章压低地面。groundY 每次现算（经过高度钩子），挂一个读叠加层的钩子，滑翔模型就能看到候选深谷的高度。
// 场景里已有的锁点深谷由 lockReg.heightHook 负责
setHeightHook([terrainReg.terraces.hook, lockReg.heightHook, (wx, wz, h) => { for (const s of overlays) h = lockHeightAt(s, wx, wz, h); return h; }]);
const kindAt = (gx: number, gz: number) => { let k = nav.kind(gx, gz); for (const s of overlays) k = stampCell(k, gx, gz, s); return k; };
const proxy = { kind: kindAt } as unknown as NavGrid;

// ── 间距 ──
interface Disk { x: number; z: number; r: number; label: string; }
const fixed: Disk[] = [
    ...lv.towns.map(t => ({ x: t.x, z: t.z, r: t.radius, label: "聚落 " + t.id })),
    ...lv.lairs.map(l => ({ x: l.x, z: l.z, r: l.radius, label: "巢穴 " + l.bossId })),
    ...lv.npcs.map(n => ({ x: n.x, z: n.z, r: 2, label: "NPC " + n.npcId })),
    ...keptSpots.map(s => ({ x: s.x, z: s.z, r: outerRadius(s) + 2, label: "锁点 " + s.id })),
    // 5.18：风铃石、天气石、稀有素材点也要避开（晚枫亭风铃石被灵门圈围住过，levelCheck 报中心不可走）
    ...lv.waystones.map(w => ({ x: w.x, z: w.z, r: 6, label: "风铃石" })),
    ...lv.weatherStones.map(w => ({ x: w.x, z: w.z, r: 2, label: "天气石" })),
    ...lv.rarePoints.map(p => ({ x: p.x, z: p.z, r: p.radius, label: "稀有素材点" })),
];

/**
 * 滑翔锁点（5.18）：外沿外 2~30 米的地面比压低后的中心最多高多少（米）。候选要先放进 overlays，高度钩子才看得到它的深谷。
 * 不够 GLIDE_MIN_HEIGHT + 1 的候选直接跳过；够的按它从大到小排
 */
/** 环境变量 DROP_R（米，缺省 30）：量落差的范围；SLACK（米，缺省 1）：落差门槛 = GLIDE_MIN_HEIGHT + SLACK；SEARCH（米，缺省 400）：搜索窗口半边长 */
const DROP_R = Number(process.env.DROP_R ?? 30);
const SLACK = Number(process.env.SLACK ?? 1);
const SEARCH = Number(process.env.SEARCH ?? 400);
function glideDrop(s: LockSpotInfo): number {
    const o = outerRadius(s), c = groundY(s.x, s.z);
    let hi = -Infinity;
    for (let a = 0; a < 12; a++) {
        const cx = Math.cos(a / 12 * Math.PI * 2), sz = Math.sin(a / 12 * Math.PI * 2);
        for (let r = o + 2; r <= o + DROP_R; r += 4) hi = Math.max(hi, groundY(s.x + cx * r, s.z + sz * r));
    }
    return hi - c;
}
const GAP = 6;

function roadCut(s: LockSpotInfo): number {
    if (s.stamp === "none") return 0;
    const o = outerRadius(s);
    let cut = 0;
    for (let gz = Math.floor((s.z - o) / CELL); gz <= Math.floor((s.z + o) / CELL); gz++)
        for (let gx = Math.floor((s.x - o) / CELL); gx <= Math.floor((s.x + o) / CELL); gx++) {
            const k = kindAt(gx, gz);
            if ((k === Cell.Road || k === Cell.Bridge) && stampCell(k, gx, gz, s) !== k) cut++;
        }
    return cut;
}

/** 印章外的一圈里不带能力过不去的比例：越大越像一块被围住的地方 */
function enclosure(s: LockSpotInfo): number {
    const r0 = s.inner + CELL, r1 = outerRadius(s) + 20;
    let n = 0, blocked = 0;
    for (let gz = Math.floor((s.z - r1) / CELL); gz <= Math.floor((s.z + r1) / CELL); gz++)
        for (let gx = Math.floor((s.x - r1) / CELL); gx <= Math.floor((s.x + r1) / CELL); gx++) {
            const dx = (gx + 0.5) * CELL - s.x, dz = (gz + 0.5) * CELL - s.z, d = Math.hypot(dx, dz);
            if (d < r0 || d > r1) continue;
            n++;
            if (!passableFor(kindAt(gx, gz), 0)) blocked++;
        }
    return n ? blocked / n : 0;
}

const pi = newPlaceInfo();
const STEP = 8, MAX_AUDITS = 100000, MAX_SECONDS_PER_SPOT = 120;
const results: Record<string, unknown>[] = [];
const t0 = Date.now();

for (const sp of SPECS) {
    const area = areaOfId(sp.id);
    const c = placeCenter(sp.place);
    if (!c) { results.push({ id: sp.id, error: `找不到小地名 ${sp.place}` }); continue; }
    const terrain = (sp.props.needs ?? []).filter(n => AUDITED.indexOf(n) >= 0);
    const glides = (sp.props.needs ?? []).indexOf("glide") >= 0;
    const cands: { s: LockSpotInfo; d: number; score: number }[] = [];
    /** 各筛选条件排除的候选数（诊断用） */
    const rej = { place: 0, gap: 0, road: 0, walk: 0, drop: 0 };
    let bestDrop = -Infinity;
    for (let z = Math.round(c.z) - SEARCH; z <= c.z + SEARCH; z += STEP) {
        for (let x = Math.round(c.x) - SEARCH; x <= c.x + SEARCH; x += STEP) {
            placeAt(x, z, pi);
            if (pi.placeName !== sp.place || pi.areaName !== area) { rej.place++; continue; }
            // 5.18 机关锁：环境变量 ANGLE 覆盖门口方向（每个方向跑一次）
            const s = lockSpotFromProps(process.env.ANGLE !== undefined ? { ...sp.props, gateAngle: Number(process.env.ANGLE) } : sp.props, x, z, sp.id);
            const o = outerRadius(s);
            if (fixed.some(f => Math.hypot(f.x - x, f.z - z) < f.r + o + GAP)) { rej.gap++; continue; }
            if (overlays.some(f => Math.hypot(f.x - x, f.z - z) < outerRadius(f) + o + GAP + 2)) { rej.gap++; continue; }
            if (roadCut(s) > 0) { rej.road++; continue; }
            // 5.18 机关锁：急流圈的门口原来就要是水（水道），雷门圈的门口原来要是不带能力能过的地面（开门后通得出去）
            if (s.stamp === "rapidsGate" && lockGateCells(s).some(([gx, gz]) => nav.kind(gx, gz) !== Cell.Water)) { rej.walk++; continue; }
            if (s.stamp === "thunderGate" && lockGateCells(s).some(([gx, gz]) => !passableFor(nav.kind(gx, gz), 0))) { rej.walk++; continue; }
            const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
            overlays.push(s);
            const ok = isWalkableFor(kindAt(gx, gz), s.needsMask);
            const score = !ok ? 0 : glides ? glideDrop(s) : terrain.length ? enclosure(s) : 0;
            overlays.pop();
            if (!ok) { rej.walk++; continue; }
            if (glides) bestDrop = Math.max(bestDrop, score);
            if (glides && score < GLIDE_MIN_HEIGHT + SLACK) { rej.drop++; continue; }
            cands.push({ s, d: Math.hypot(x - c.x, z - c.z), score });
        }
    }
    let chosen: { s: LockSpotInfo; status: string; notes: string[]; tried: number } | null = null;
    const fails: string[] = [];
    if (terrain.length) {
        cands.sort((a, b) => b.score - a.score || a.d - b.d);
        let tried = 0;
        const ts = Date.now();
        for (const cd of cands.slice(0, MAX_AUDITS)) {
            if ((Date.now() - ts) / 1000 > MAX_SECONDS_PER_SPOT) { fails.push(`超时：试了 ${tried} 个`); break; }
            tried++;
            overlays.push(cd.s);
            const r = auditSpot(proxy, cd.s, LOCK_AUDIT_RADIUS, AUDIT_OPTS);
            overlays.pop();
            if (r.status === "pass") { chosen = { s: cd.s, status: r.status, notes: r.notes, tried }; break; }
            if (fails.length < 3) fails.push(`(${cd.s.x}, ${cd.s.z}) score ${cd.score.toFixed(2)}: ${r.errors.join("；")}`);
            for (const e of r.errors) { const k = sp.id + " | " + e.replace(/-?\d+/g, "#"); reasonCount.set(k, (reasonCount.get(k) ?? 0) + 1); }
        }
    } else {
        cands.sort((a, b) => a.d - b.d);
        if (cands.length) chosen = { s: cands[0].s, status: "skip", notes: ["只需要非地形能力，取离小地名中心最近的合规位置"], tried: 0 };
    }
    if (chosen) {
        overlays.push(chosen.s);
        results.push({ id: sp.id, place: sp.place, x: chosen.s.x, z: chosen.s.z, stamp: chosen.s.stamp, gateAngle: chosen.s.gateAngle, status: chosen.status,
            tried: chosen.tried, candidates: cands.length, notes: chosen.notes });
    } else {
        results.push({ id: sp.id, place: sp.place, error: "没有找到", candidates: cands.length, fails });
    }
    if (!chosen || process.env.VERBOSE) console.log(`  排除：小地名 ${rej.place}、间距 ${rej.gap}、压道路 ${rej.road}、中心不可走 ${rej.walk}、落差不够 ${rej.drop}` +
        (glides ? `；候选里最大落差 ${bestDrop.toFixed(1)} 米` : ""));
    console.log(`${sp.id.padEnd(26)} ${chosen ? `(${chosen.s.x}, ${chosen.s.z}) ${chosen.status} 试了 ${chosen.tried}/${cands.length}` : `没有找到（候选 ${cands.length}）`}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
setChunkStamp(null);
setHeightHook(null);
for (const [k, n] of [...reasonCount].sort((a, b) => b[1] - a[1])) console.log(`REASON ${n}  ${k}`);
console.log("RESULT " + JSON.stringify(results));
