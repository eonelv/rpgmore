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
import { LOCK_AUDIT_RADIUS, LOCK_STAMP_CELL } from "../../src/data/World.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../../src/world/WorldConfig.ts";
import { setChunkStamp } from "../../src/world/WorldGen.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockSpotFromProps, outerRadius } from "../../src/world/LockStamps.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { auditSpot, passableFor, TERRAIN_ABILITIES } from "../lockAudit.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";
import { LOCK_LAYOUT, isPlaceholder } from "./layout5.ts";

interface Spec { id: string; place: string; props: LockSpotProps; }

const AREA_BY_PREFIX: [string, string][] = [["mingyue_", "明月湖"], ["miwu_", "迷雾林"], ["qixia_", "栖霞谷"], ["canglong_", "苍龙岭"]];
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
const SPECS = ONLY.length ? ALL_SPECS.filter(s => ONLY.indexOf(s.id) >= 0) : ALL_SPECS;
/** 失败原因分类计数（数字换成 #） */
const reasonCount = new Map<string, number>();

// ── 世界：挂上场景里的聚落、锁点印章 ──
const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
const townReg = new TownRegistry();
for (const t of lv.towns) townReg.add(t);
const lockReg = new LockStampRegistry();
for (const s of lv.spots) lockReg.add(s);
setChunkStamp([townReg.stamp, lockReg.stamp]);
const nav = new NavGrid();

const CLEAR = new Set<number>([Cell.Tree, Cell.Bush, Cell.Rock, Cell.Stump]);
/** 和 LockStamps.stampLock 同一套几何：一个格子被锁点 s 盖章后的类型 */
function stampCell(kind: number, gx: number, gz: number, s: LockSpotInfo): number {
    const outer = outerRadius(s);
    const x0 = gx * CELL, x1 = x0 + CELL, z0 = gz * CELL, z1 = z0 + CELL;
    if (x1 < s.x - outer || x0 > s.x + outer || z1 < s.z - outer || z0 > s.z + outer) return kind;
    const nx = Math.max(x0 - s.x, 0, s.x - x1), fx = Math.max(Math.abs(x0 - s.x), Math.abs(x1 - s.x));
    const nz = Math.max(z0 - s.z, 0, s.z - z1), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z1 - s.z));
    if (nx * nx + nz * nz > outer * outer) return kind;
    if (fx * fx + fz * fz <= s.inner * s.inner) return CLEAR.has(kind) ? Cell.Grass : kind;
    if (s.stamp !== "none" && kind !== Cell.Mountain) return LOCK_STAMP_CELL[s.stamp];
    return kind;
}
const overlays: LockSpotInfo[] = [];
const kindAt = (gx: number, gz: number) => { let k = nav.kind(gx, gz); for (const s of overlays) k = stampCell(k, gx, gz, s); return k; };
const proxy = { kind: kindAt } as unknown as NavGrid;

// ── 间距 ──
interface Disk { x: number; z: number; r: number; label: string; }
const fixed: Disk[] = [
    ...lv.towns.map(t => ({ x: t.x, z: t.z, r: t.radius, label: "聚落 " + t.id })),
    ...lv.lairs.map(l => ({ x: l.x, z: l.z, r: l.radius, label: "巢穴 " + l.bossId })),
    ...lv.npcs.map(n => ({ x: n.x, z: n.z, r: 2, label: "NPC " + n.npcId })),
    ...lv.spots.map(s => ({ x: s.x, z: s.z, r: outerRadius(s) + 2, label: "锁点 " + s.id })),
];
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
    const terrain = (sp.props.needs ?? []).filter(n => (TERRAIN_ABILITIES as readonly string[]).indexOf(n) >= 0);
    const cands: { s: LockSpotInfo; d: number; score: number }[] = [];
    for (let z = Math.round(c.z) - 400; z <= c.z + 400; z += STEP) {
        for (let x = Math.round(c.x) - 400; x <= c.x + 400; x += STEP) {
            placeAt(x, z, pi);
            if (pi.placeName !== sp.place || pi.areaName !== area) continue;
            const s = lockSpotFromProps(sp.props, x, z, sp.id);
            const o = outerRadius(s);
            if (fixed.some(f => Math.hypot(f.x - x, f.z - z) < f.r + o + GAP)) continue;
            if (overlays.some(f => Math.hypot(f.x - x, f.z - z) < outerRadius(f) + o + GAP + 2)) continue;
            if (roadCut(s) > 0) continue;
            const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
            overlays.push(s);
            const ok = isWalkableFor(kindAt(gx, gz), s.needsMask);
            const score = ok && terrain.length ? enclosure(s) : 0;
            overlays.pop();
            if (!ok) continue;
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
            const r = auditSpot(proxy, cd.s, LOCK_AUDIT_RADIUS);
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
        results.push({ id: sp.id, place: sp.place, x: chosen.s.x, z: chosen.s.z, stamp: chosen.s.stamp, status: chosen.status,
            tried: chosen.tried, candidates: cands.length, notes: chosen.notes });
    } else {
        results.push({ id: sp.id, place: sp.place, error: "没有找到", candidates: cands.length, fails });
    }
    console.log(`${sp.id.padEnd(26)} ${chosen ? `(${chosen.s.x}, ${chosen.s.z}) ${chosen.status} 试了 ${chosen.tried}/${cands.length}` : `没有找到（候选 ${cands.length}）`}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
setChunkStamp(null);
for (const [k, n] of [...reasonCount].sort((a, b) => b[1] - a[1])) console.log(`REASON ${n}  ${k}`);
console.log("RESULT " + JSON.stringify(results));
