/**
 * 锁点连通检查（任务 3.3，设计 05 §5.2，实现计划 §3.3"阶段 3 起每次提交都跑"）。
 *
 * 用法：cd tools && npm run lockAudit                       检查 assets/Scene.ls 里的全部 LockSpotPoint
 *       npm run lockAudit -- --spots 文件.json                再检查一个测试用的锁点列表（JSON 数组，见 SpotJson）
 *       npm run lockAudit -- --spots 文件.json --no-scene     只检查列表，不读场景
 *       npm run lockAudit -- --spirit --glide                  另外检查灵视、滑翔（5.10，缺省不查）
 * 有错误时退出码为 1。
 *
 * 对每个锁点：
 * 1. 从锁点向外找最近的道路格子（Road、Bridge），要在印章外圈之外、LOCK_AUDIT_RADIUS 米的范围内。
 * 2. 不带需要的能力时（能力为空；组合锁再分别去掉每一项），从这条道路必须走不到锁点。
 * 3. 带上需要的能力时必须走得到。
 * 4. 印章和需要的能力对得上（例如护城河要游泳，data/World 的 LOCK_STAMP_OPENS）。
 *
 * "走得到"的模型（按格子四邻接，和寻路不穿墙角的规则等价）：一个格子能过，当且仅当
 * - 带着这些能力它本来就可走（world/WorldConfig 的 isWalkableFor：游泳过水、攀爬过山），或者
 * - 有一个动作能把它改成可走的格子，而且这个动作不要能力或者要的能力在身上（data/World 的 CELL_ACTIONS、CELL_ACTION_NEEDS）：
 *   砍（不要能力）：树、灌木；烧（火箭）：灌木、藤蔓墙；冻（冰箭）：水；破（破岩）：裂岩。
 * 缺省只检查会改地形的能力（游泳、攀爬、火箭、冰箭、破岩）。另有两个可选维度（任务 5.10，AuditOptions，缺省关）：
 * - 灵视（--spirit）：isWalkableFor 在掩码带 spiritSight 时放行灵桥、灵门（WorldConfig，5.2），格子模型直接能检查。
 * - 滑翔（--glide）：不是格子可走，是从高处跨过一段走不过去的间隙。跨越距离 = 落差 × 滑翔比，
 *   滑翔比用 data/Locomotion 的 GLIDE_SPEED / GLIDE_DESCENT 算（16 / 2 = 8），不写死。
 * 没打开的维度和风、雷箭、环境抗性、渡海一样，只需要它们的锁点报"跳过"不报错；灵息门槛（stamina）也不检查。
 * 缺省（两个维度都关）时结果和 5.10 之前逐条相同。
 *
 * 世界数据：用和游戏同一套 generateChunk，印章钩子按 [聚落, 锁点] 的顺序挂上（场景里的 TownArea 也读进来）。
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ABILITY_BITS, AbilityId } from "../src/data/Abilities.ts";
import {
    CELL_ACTIONS, CELL_ACTION_NEEDS, CellAction, LOCK_AUDIT_RADIUS, LOCK_REACH_RADIUS, LOCK_STAMP_GATED, LOCK_STAMP_OPENS, lockGateCells, lockGateFront,
} from "../src/data/World.ts";
import { TOWNS } from "../src/data/Npcs.ts";
import { NavGrid } from "../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../src/world/WorldGen.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockSpotFromProps, outerRadius } from "../src/world/LockStamps.ts";
import { TOWN_GROUND_GRASS, TOWN_GROUND_PATH, TownInfo, TownRegistry } from "../src/world/Towns.ts";
import { GLIDE_DESCENT, GLIDE_MIN_HEIGHT } from "../src/data/Locomotion.ts";
import { MECHANISMS, UPDRAFT_LIFT, UPDRAFT_RADIUS, UPDRAFT_RISE_SPEED } from "../src/data/Mechanisms.ts";
import { IsletRegistry, SpiritBridgeRegistry, TerraceRegistry, ThunderPassInfo, ThunderPassRegistry, glideReach } from "../src/world/TerrainStamps.ts";
import { newPlaceInfo, placeAt } from "../src/world/Areas.ts";
import type { IsletInfo, SpiritBridgeInfo, TerraceInfo } from "../src/world/TerrainStamps.ts";
// 5.18 集成：台地、灵桥表在 src/data/Terrain（和组装根读同一份）
import { BRIDGE_LAYOUT, ISLET_LAYOUT, TERRACE_LAYOUT, THUNDER_PASS_LAYOUT } from "../src/data/Terrain.ts";

/** 会改地形可走性的能力：只有这几项能在格子模型里检查（阶段 3 起的缺省集合，不要改，否则场景的审计结论会变） */
export const TERRAIN_ABILITIES: readonly AbilityId[] = ["swim", "climb", "fire", "ice", "breakRock"];

/**
 * 审计的能力维度开关（任务 5.10）。缺省全关：结果和 5.10 之前逐条相同。
 * - spiritSight：灵视也当格子能力检查（带灵视时灵桥、灵门可走，WorldConfig.isWalkableFor）；
 * - glide：滑翔也检查（能从高处跨越间隙，glideLandings）。
 * 场景里灵视、滑翔锁点的地形（灵桥、台地）要等 5.18 摆好再打开，否则它们没锁住会报错。命令行用 --spirit、--glide 打开。
 */
export interface AuditOptions {
    spiritSight?: boolean;
    glide?: boolean;
    /**
     * 5.18：按锁点给出"走到这里时身上一定已经有"的能力掩码，审计的每一种情况（不带能力、缺一项、全带）都带上它。
     * 缺省用 reachAssumedMask（SWIM_REACH_PLACES 里的锁点带游泳）；传 () => 0 关掉。
     */
    assumedMask?: (s: LockSpotInfo) => number;
    /**
     * 5.18：上升气流柱（updraftModel：要展开滑翔滑进柱子才抬升，抬升量按游戏的上升速度和上限算）。
     * 缺省是 data/Mechanisms 里的风车、常年气流、热气流（AUDIT_UPDRAFTS）；传 [] 关掉
     */
    updrafts?: readonly { x: number; z: number; radius?: number }[];
}

/** 审计缺省挂的气流柱（风车不查风箭、热气流不查时段，都按有） */
export const AUDIT_UPDRAFTS: readonly { x: number; z: number; radius?: number }[] = MECHANISMS
    .filter(m => (m.kind === "updraft" || m.kind === "windmill" || m.kind === "thermal") && typeof m.x === "number" && typeof m.z === "number")
    .map(m => ({ x: m.x as number, z: m.z as number, radius: m.radius }));

/**
 * 气流柱在审计里的模型（5.18 改严，和游戏 game/world/Mechanisms.updraftLift + Locomotion.lift 一致）：
 * - 只有正在滑翔（这次滑翔途中离地到过 GLIDE_MIN_HEIGHT 米、展开了）时滑进柱子才抬升；站在柱子里起跳不算；
 * - 进柱子后可以松开方向键悬停：每秒升 UPDRAFT_RISE_SPEED 米、同时照常每秒降 GLIDE_DESCENT 米，
 *   每根柱子每次滑翔最多升 UPDRAFT_LIFT 米，所以净升高 = UPDRAFT_LIFT × (1 − GLIDE_DESCENT / UPDRAFT_RISE_SPEED)；
 * - 升完从柱子里朝任一方向滑出，出柱以后照常下沉。参数都从 data/Mechanisms、data/Locomotion 读。
 * 不建模：连着滑进第二根柱子（现在的气流柱相隔都远）；风车不查风箭、热气流不查时段（都按有）
 */
export interface UpdraftModel {
    /** 格子 (gx, gz) 的中心在不在某根气流柱里 */
    inColumn(gx: number, gz: number): boolean;
    /** 滑进柱子后最多净升高多少米 */
    readonly netLift: number;
}

/** 悬停在一根柱子里最多净升高多少米 */
export const UPDRAFT_NET_LIFT = UPDRAFT_LIFT * (1 - GLIDE_DESCENT / UPDRAFT_RISE_SPEED);

export function updraftModel(cols: readonly { x: number; z: number; radius?: number }[]): UpdraftModel {
    return {
        netLift: UPDRAFT_NET_LIFT,
        inColumn(gx, gz) {
            const x = (gx + 0.5) * CELL, z = (gz + 0.5) * CELL;
            for (const c of cols) { const r = c.radius ?? UPDRAFT_RADIUS; if ((x - c.x) ** 2 + (z - c.z) ** 2 <= r * r) return true; }
            return false;
        },
    };
}

/**
 * 只有游过去才到的小地名（5.18 决定 1）：望月台和道路之间隔着水，从出生点步行一格都到不了，游泳在同区渔歌渡就拿到。
 * levelCheck 的连通检查和这里的锁点审计都按"带着游泳"算。原来定义在 levelCheck，5.18 挪到这里，levelCheck 重新导出
 */
export const SWIM_REACH_PLACES: readonly string[] = ["望月台"];

const assumedPlace = newPlaceInfo();
/** 锁点所在小地名在 SWIM_REACH_PLACES 里时返回游泳位，否则 0 */
export function reachAssumedMask(s: Pick<LockSpotInfo, "x" | "z">): number {
    placeAt(s.x, s.z, assumedPlace);
    return SWIM_REACH_PLACES.indexOf(assumedPlace.placeName) >= 0 ? ABILITY_BITS.swim : 0;
}

/** 按开关算出这次能检查的能力 */
export function auditedAbilities(opts: AuditOptions = {}): AbilityId[] {
    const out: AbilityId[] = [...TERRAIN_ABILITIES];
    // 5.18：雷（雷门圈的门口由机关打开）缺省就查，见 mechanismNav；冰本来就在 TERRAIN_ABILITIES 里，急流圈的急流也在 mechanismNav 里建模
    out.push("thunder");
    if (opts.spiritSight) out.push("spiritSight");
    if (opts.glide) out.push("glide");
    return out;
}

/** 测试用锁点列表的一项：LockSpotPoint 的属性 + 位置 */
export interface SpotJson extends LockSpotProps {
    x: number;
    z: number;
}

/** 一个锁点的检查结果 */
export interface SpotResult {
    id: string;
    /** pass 通过 / fail 有错误 / skip 跳过（只需要非地形能力） */
    status: "pass" | "fail" | "skip";
    errors: string[];
    notes: string[];
    /** 用作起点的道路格子（全局格子坐标），找不到为 null */
    road: { gx: number; gz: number } | null;
}

const ACTIONS = Object.keys(CELL_ACTIONS) as CellAction[];

/** 带着能力 mask 时，这种格子能不能过（自身可走，或者有能用的动作把它变成可走） */
export function passableFor(kind: number, mask: number): boolean {
    if (isWalkableFor(kind, mask)) return true;
    for (const a of ACTIONS) {
        const r = CELL_ACTIONS[a][kind];
        if (!r) continue;
        const need = CELL_ACTION_NEEDS[a];
        if (need !== null && (mask & ABILITY_BITS[need]) === 0) continue;
        if (isWalkableFor(r.to, mask)) return true;
    }
    return false;
}

/**
 * 在锁点周围找最近的道路格子（Road、Bridge，格子中心在印章外圈之外），按到锁点的直线距离，一样近取先找到的。
 * 按方环向外扫；方环是切比雪夫距离，第 r 圈找到以后再扫到 ceil(r·√2) 圈，保证欧氏距离最近。
 */
function nearestRoad(nav: NavGrid, s: LockSpotInfo, half: number): { gx: number; gz: number } | null {
    const cgx = Math.floor(s.x / CELL), cgz = Math.floor(s.z / CELL);
    const outer2 = outerRadius(s) ** 2;
    let best: { gx: number; gz: number } | null = null, bestD = Infinity, lim = half;
    for (let r = 0; r <= lim; r++) {
        for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                const gx = cgx + dx, gz = cgz + dz;
                const k = nav.kind(gx, gz);
                if (k !== Cell.Road && k !== Cell.Bridge) continue;
                const wx = (gx + 0.5) * CELL - s.x, wz = (gz + 0.5) * CELL - s.z;
                const d = wx * wx + wz * wz;
                if (d <= outer2 || d >= bestD) continue;
                bestD = d; best = { gx, gz };
            }
        }
        if (best && lim === half) lim = Math.min(half, Math.ceil(r * Math.SQRT2));
    }
    return best;
}

/**
 * 滑翔跨越（任务 5.10）：从格子 (gx,gz) 起飞，沿 (dx,dz) 方向能落到哪些格子。
 * 起飞点离地面要 ≥ GLIDE_MIN_HEIGHT 米才能展开（设计 05 §4.3"离地 6 米以上时按跳展开滑翔"）：
 * 这里按"起飞格比落点格高出的落差"算，落差 < GLIDE_MIN_HEIGHT 不能滑；
 * 水平距离 ≤ glideReach(落差)（落差 × 滑翔比，滑翔比由 data/Locomotion 算）。
 * 落点必须是带着这些能力可走的格子。中途碰到比滑翔高度还高的地面就停（碰到不可走的格子结束滑翔）。
 */
export function glideLandings(nav: NavGrid, gx: number, gz: number, dx: number, dz: number, mask: number, maxCells: number,
    visit: (gx: number, gz: number) => void, air: GlideAir = {}) {
    // 5.18：从气流柱里滑出时起点是空中的高度 air.y0、已经展开（air.deployed），不要求落差
    const y0 = air.y0 ?? groundY((gx + 0.5) * CELL, (gz + 0.5) * CELL);
    let deployed = air.deployed ?? false;
    for (let i = 1; i <= maxCells; i++) {
        const tx = gx + dx * i, tz = gz + dz * i;
        const dist = i * CELL;
        const y = groundY((tx + 0.5) * CELL, (tz + 0.5) * CELL);
        // 滑翔中这一点的高度：起飞高度 − 已经下降的高度（水平距离 / 滑翔比 = dist × 下降 / 水平）
        const flyY = y0 - dist / glideReach(1);
        if (y > flyY) return;   // 撞上地面，结束滑翔
        if (flyY - y >= GLIDE_MIN_HEIGHT) deployed = true;
        // 展开着滑进气流柱：交给调用方从这里悬停升高再滑出（5.18）
        if (deployed && air.onColumn && air.inColumn?.(tx, tz)) air.onColumn(tx, tz, flyY);
        if (!air.deployed) {
            const drop = y0 - y;
            if (drop < GLIDE_MIN_HEIGHT) continue;   // 落差不够，不能从这里起滑落到这一格
            if (dist > glideReach(drop)) continue;
        }
        if (passableFor(nav.kind(tx, tz), mask)) visit(tx, tz);
    }
}

/** glideLandings 的空中参数（5.18 气流柱） */
export interface GlideAir {
    /** 起点的绝对高度（缺省是起点格子的地面高度） */
    y0?: number;
    /** 起点已经在滑翔（从气流柱里滑出）：落点不要求落差 */
    deployed?: boolean;
    inColumn?: (gx: number, gz: number) => boolean;
    /** 展开着滑过气流柱格子 (gx, gz) 时调用，flyY 是这时的绝对高度 */
    onColumn?: (gx: number, gz: number, flyY: number) => void;
}

/**
 * 从道路格子 start 出发，带着能力 mask，能不能走到锁点（格子中心离锁点中心不超过 LOCK_REACH_RADIUS 米的任一格子）。
 * 只在以锁点为中心、半边长 half 格的窗口里搜，窗口外当作走不通。四邻接广度优先。
 * glide = true 时（5.10）每个能到的格子还能沿四个方向滑翔跨越（glideLandings），落点也算能到；
 * 不传或传 false 时和改动前完全一样。
 */
export function canReach(nav: NavGrid, s: Pick<LockSpotInfo, "x" | "z">, start: { gx: number; gz: number }, mask: number, half: number,
    glide = false, reach = LOCK_REACH_RADIUS, updraft?: UpdraftModel): boolean {
    const cgx = Math.floor(s.x / CELL), cgz = Math.floor(s.z / CELL);
    const ox = cgx - half, oz = cgz - half, w = half * 2 + 1;
    const seen = new Uint8Array(w * w);
    const queue = new Int32Array(w * w);
    const r2 = reach * reach;
    const sx = start.gx - ox, sz = start.gz - oz;
    if (sx < 0 || sz < 0 || sx >= w || sz >= w) return false;
    if (!passableFor(nav.kind(start.gx, start.gz), mask)) return false;
    let head = 0, tail = 0;
    seen[sz * w + sx] = 1; queue[tail++] = sz * w + sx;
    // 滑翔一次最远跨多少格：窗口里最大的落差也到不了这么远；按窗口半边长截断
    const glideCells = half;
    // 5.18 气流柱：每个柱子格子记下滑进来时的最高高度，更高才重新从这里滑出
    const columnBest = new Map<number, number>();
    const air: GlideAir = updraft ? { inColumn: (x, z) => updraft.inColumn(x, z), onColumn } : {};
    const fromColumn: GlideAir = { deployed: true };
    while (head < tail) {
        const i = queue[head++];
        const lx = i % w, lz = (i / w) | 0;
        const gx = lx + ox, gz = lz + oz;
        const dx = (gx + 0.5) * CELL - s.x, dz = (gz + 0.5) * CELL - s.z;
        if (dx * dx + dz * dz <= r2) return true;
        if (lx > 0) visit(lx - 1, lz);
        if (lx < w - 1) visit(lx + 1, lz);
        if (lz > 0) visit(lx, lz - 1);
        if (lz < w - 1) visit(lx, lz + 1);
        if (glide) for (const [ddx, ddz] of GLIDE_DIRS) glideLandings(nav, gx, gz, ddx, ddz, mask, glideCells, land, air);
    }
    return false;
    function onColumn(cx: number, cz: number, flyY: number) {
        const k = (cz - oz) * w + (cx - ox);
        if (cx < ox || cz < oz || cx - ox >= w || cz - oz >= w) return;
        const best = columnBest.get(k);
        if (best !== undefined && best >= flyY) return;
        columnBest.set(k, flyY);
        // 悬停升高后朝四个方向滑出（不再接第二根柱子）
        fromColumn.y0 = flyY + updraft!.netLift;
        for (const [ddx, ddz] of GLIDE_DIRS) glideLandings(nav, cx, cz, ddx, ddz, mask, glideCells, land, fromColumn);
    }
    function visit(x: number, z: number) {
        const j = z * w + x;
        if (seen[j]) return;
        seen[j] = 1;
        if (passableFor(nav.kind(x + ox, z + oz), mask)) queue[tail++] = j;
    }
    function land(gx: number, gz: number) {
        const x = gx - ox, z = gz - oz;
        if (x < 0 || z < 0 || x >= w || z >= w) return;
        const j = z * w + x;
        if (seen[j]) return;
        seen[j] = 1;
        queue[tail++] = j;
    }
}

/**
 * 5.18 机关锁的地形模型：雷门圈、急流圈的门口格子（data/World 的 lockGateCells，和印章、机关表同一份）按能力改成：
 * - 雷门圈：带雷时当作碎石（雷石 / 避雷针把门口改成 GATE_OPEN_CELL = 碎石），不带时是岩石；
 * - 急流圈：不带冰时门口的水当作岩石（急流 12 米/秒，比游泳 9 米/秒快，逆流游不上去，最简单的建模是不可走）；
 *   带冰时原样（水能冻成冰面，passableFor 走冻的动作）。
 * 别的印章原样返回 nav。只改 kind，canReach、glideLandings 照常用
 */
export function mechanismNav(nav: NavGrid, s: LockSpotInfo, mask: number): NavGrid {
    if (!LOCK_STAMP_GATED.has(s.stamp as never)) return nav;
    const gate = new Set(lockGateCells(s).map(([gx, gz]) => gx + "," + gz));
    const thunder = (mask & ABILITY_BITS.thunder) !== 0, ice = (mask & ABILITY_BITS.ice) !== 0;
    const kind = (gx: number, gz: number): number => {
        const k = nav.kind(gx, gz);
        if (!gate.has(gx + "," + gz)) return k;
        if (s.stamp === "thunderGate") return thunder ? Cell.Rubble : k;
        return k === Cell.Water && !ice ? Cell.Rock : k;
    };
    return { kind } as unknown as NavGrid;
}

/** 雷门圈：主角要能（门还关着）走到门外雷石 / 避雷针这么近（米）以内，才射得到、引得了雷。5.18 定（ROD_RANGE 是 20，取一半） */
export const GATE_SHOOT_RANGE = 10;

/** 滑翔的四个方向（和走路的四邻接一致） */
const GLIDE_DIRS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** 检查一个锁点（nav 必须已经挂好印章钩子生成）。opts 缺省全关，和 5.10 之前一样 */
export function auditSpot(nav: NavGrid, s: LockSpotInfo, radius = LOCK_AUDIT_RADIUS, opts: AuditOptions = {}): SpotResult {
    const res: SpotResult = { id: s.id, status: "pass", errors: [], notes: [], road: null };
    const half = Math.ceil(radius / CELL);
    // 5.18：一种印章可以要几项能力（LOCK_STAMP_OPENS 是数组），每一项都要在 needs 里
    if (s.stamp !== "none") {
        const lack = LOCK_STAMP_OPENS[s.stamp].filter(n => s.needs.indexOf(n) < 0);
        if (lack.length) res.errors.push(`印章 ${s.stamp} 要 [${LOCK_STAMP_OPENS[s.stamp].join(", ")}] 才能打开，但需要的能力里没有 [${lack.join(", ")}]（needs = [${s.needs.join(", ")}]）`);
    }
    const audited = auditedAbilities(opts);
    const terrain = s.needs.filter(n => audited.indexOf(n) >= 0);
    // 5.18：needs 为空 = 设计里的"需要无"（摘星峰顶，徒步登顶，设计 08 §9），没有要锁住的能力，跳过（用户定）
    if (s.needs.length === 0) {
        res.notes.push("需要的能力为空（设计里的\"无\"），没有要锁住的能力，跳过");
        res.status = res.errors.length ? "fail" : "skip";
        return res;
    }
    if (terrain.length === 0) {
        res.notes.push(`只需要非地形能力 [${s.needs.join(", ")}]，地形模型检查不了，跳过`);
        res.status = res.errors.length ? "fail" : "skip";
        return res;
    }
    if (terrain.length < s.needs.length) res.notes.push(`只检查地形能力 [${terrain.join(", ")}]，其余 [${s.needs.filter(n => terrain.indexOf(n) < 0).join(", ")}] 不检查`);
    if (s.stamina > 0) res.notes.push(`灵息门槛 ${s.stamina} 不检查`);
    const road = nearestRoad(nav, s, half);
    res.road = road;
    if (!road) {
        res.errors.push(`锁点 ${radius} 米内（印章外）没有道路`);
        res.status = "fail";
        return res;
    }
    // 5.18：走到这里时身上一定已有的能力（SWIM_REACH_PLACES 里带游泳）；needs 里本来就有的不算
    // 5.18 急流圈：急流锁的是游泳的人（逆流游不上去），按带着游泳检查
    const assumedRaw = (opts.assumedMask ?? reachAssumedMask)(s) | (s.stamp === "rapidsGate" ? ABILITY_BITS.swim : 0);
    const needBits = terrain.reduce((m, n) => m | ABILITY_BITS[n], 0);
    const assumed = assumedRaw & ~needBits;
    if (assumed) res.notes.push(`按走到这里时已有的能力 [${(Object.keys(ABILITY_BITS) as AbilityId[]).filter(n => assumed & ABILITY_BITS[n]).join(", ")}] 检查（SWIM_REACH_PLACES）`);
    // 5.18：needs 里这次不检查的能力（缺省不查灵视、滑翔，风、雷、抗性一直不查）按"已经有了"处理：
    // 每一种情况都带上，只检查地形能力那几项锁没锁住（藤门圈缺省时只查火、深谷水圈缺省时只查游泳）
    const given = s.needs.filter(n => terrain.indexOf(n) < 0 && ABILITY_BITS[n] !== undefined).reduce((m, n) => m | ABILITY_BITS[n], 0);
    const full = needBits | assumed | given;
    // 滑翔不是格子能力：掩码里有 glide 位时，canReach 额外允许滑翔跨越（5.10）
    const glides = (m: number) => (m & ABILITY_BITS.glide) !== 0;
    const lift = updraftModel(opts.updrafts ?? AUDIT_UPDRAFTS);
    // 不带能力：空集合（加上已有的）；组合锁再分别去掉每一项（只带其余几项）
    const without: { mask: number; label: string }[] = [{ mask: assumed | given, label: "不带能力" }];
    if (terrain.length > 1) for (const n of terrain) without.push({ mask: full & ~ABILITY_BITS[n], label: `缺 ${n}` });
    for (const w of without) {
        if (canReach(mechanismNav(nav, s, w.mask), s, road, w.mask, half, glides(w.mask), LOCK_REACH_RADIUS, lift)) {
            res.errors.push(`${w.label}时从道路 (${road.gx}, ${road.gz}) 走得到锁点：没有锁住`);
        }
    }
    if (!canReach(mechanismNav(nav, s, full), s, road, full, half, glides(full), LOCK_REACH_RADIUS, lift)) {
        res.errors.push(`带上 [${terrain.join(", ")}] 时从道路 (${road.gx}, ${road.gz}) 走不到锁点`);
    }
    // 5.18 雷门圈：门还关着的时候要走得到门外的雷石 / 避雷针附近（lockGateFront），不然射不到、引不了雷
    if (s.stamp === "thunderGate") {
        const closed = full & ~ABILITY_BITS.thunder, f = lockGateFront(s);
        if (!canReach(mechanismNav(nav, s, closed), f, road, closed, half, glides(closed), GATE_SHOOT_RANGE, lift)) {
            res.errors.push(`门关着时从道路 (${road.gx}, ${road.gz}) 走不到门外机关 (${f.x}, ${f.z}) ${GATE_SHOOT_RANGE} 米内`);
        }
    }
    if (res.errors.length) res.status = "fail";
    return res;
}

/**
 * 检查一组锁点：按 [聚落, 锁点] 挂上印章钩子，用一份新的 NavGrid 生成；检查完撤掉钩子。
 * 编号重复的锁点报错。
 */
export function auditSpots(spots: readonly LockSpotInfo[], towns: readonly TownInfo[] = [], radius = LOCK_AUDIT_RADIUS,
    opts: AuditOptions = {}, terrain: AuditTerrain = {}): SpotResult[] {
    const townReg = new TownRegistry();
    for (const t of towns) townReg.add(t);
    const lockReg = new LockStampRegistry();
    for (const s of spots) lockReg.add(s);
    // 台地、灵桥（5.18）：和组装根（Game.ts）一样，先挂高度钩子 [台地, 锁点深谷]，印章顺序 [聚落, 锁点, 台地坡环, 灵桥]；
    // 锁点深谷（深谷圈、深谷水圈）压低地面，滑翔模型（glideLandings 按 groundY 算落差）看到的是压低后的高度
    // 5.18 任务 3：小岛在台地之后、灵桥之前；高度钩子 [台地, 小岛, 锁点深谷]
    const stamps = [townReg.stamp, lockReg.stamp];
    if (terrain.terraces) stamps.push(terrain.terraces.stamp);
    if (terrain.islets) stamps.push(terrain.islets.stamp);
    if (terrain.passes) stamps.push(terrain.passes.stamp);
    if (terrain.bridges) stamps.push(terrain.bridges.stamp);
    setHeightHook([terrain.terraces?.hook, terrain.islets?.hook, terrain.passes?.hook, lockReg.heightHook]);
    setChunkStamp(stamps);
    try {
        const nav = new NavGrid();
        const out: SpotResult[] = [];
        const ids = new Set<string>();
        for (const s of spots) {
            const r = auditSpot(nav, s, radius, opts);
            if (ids.has(s.id)) { r.errors.push("编号重复"); r.status = "fail"; }
            ids.add(s.id);
            out.push(r);
        }
        return out;
    } finally {
        setChunkStamp(null);
        setHeightHook(null);
    }
}

/** auditSpots 的地形印章（5.18）：已登记好的台地、灵桥注册表，审计时和游戏一样挂上 */
export interface AuditTerrain {
    terraces?: TerraceRegistry;
    bridges?: SpiritBridgeRegistry;
    /** 小岛（5.18 任务 3） */
    islets?: IsletRegistry;
    /** 雷门通道（5.18 断云崖捷径）：门关着，按 THUNDER_PASS_LAYOUT 的样子 */
    passes?: ThunderPassRegistry;
}

/**
 * 5.18：把 layout5 的 TERRACE_LAYOUT、BRIDGE_LAYOUT 登记成注册表，顺序和组装根（Game.ts）一样：先台地，再灵桥。
 * 灵桥登记时要检查格子和地面高度：先挂台地高度钩子和 [聚落, 锁点, 台地坡环] 印章，用一份临时 NavGrid 读格子，登记完撤掉钩子。
 * 不合格的台地、灵桥不登记，原因放进 errors
 */
export function buildTerrain(towns: readonly TownInfo[], spots: readonly LockSpotInfo[],
    terraceList: readonly TerraceInfo[] = TERRACE_LAYOUT, bridgeList: readonly SpiritBridgeInfo[] = BRIDGE_LAYOUT,
    isletList: readonly IsletInfo[] = ISLET_LAYOUT, passList: readonly ThunderPassInfo[] = THUNDER_PASS_LAYOUT):
    { terraces: TerraceRegistry; bridges: SpiritBridgeRegistry; islets: IsletRegistry; passes: ThunderPassRegistry; errors: string[] } {
    const errors: string[] = [];
    const terraces = new TerraceRegistry();
    for (const t of terraceList) {
        const r = terraces.add(t);
        if (!r.ok) errors.push(`台地 ${t.id} 不合格：${(r as { errors?: string[] }).errors?.join("；") ?? ""}`);
    }
    const islets = new IsletRegistry();
    for (const t of isletList) islets.add(t);
    const passes = new ThunderPassRegistry();
    for (const t of passList) passes.add(t);
    const bridges = new SpiritBridgeRegistry();
    const townReg = new TownRegistry();
    for (const t of towns) townReg.add(t);
    const lockReg = new LockStampRegistry();
    for (const s of spots) lockReg.add(s);
    // 灵桥的桥头高度判定要看到锁点深谷压低后的地面（和游戏一样的钩子顺序）
    setHeightHook([terraces.hook, islets.hook, passes.hook, lockReg.heightHook]);
    setChunkStamp([townReg.stamp, lockReg.stamp, terraces.stamp, islets.stamp, passes.stamp]);
    try {
        const nav = new NavGrid();
        for (const b of bridgeList) {
            const r = bridges.add(b, (gx, gz) => nav.kind(gx, gz), groundY);
            if (!r.ok) errors.push(`灵桥 ${b.id} 不合格：${r.errors.join("；")}`);
        }
    } finally {
        setChunkStamp(null);
        setHeightHook(null);
    }
    return { terraces, bridges, islets, passes, errors };
}

// ───────────────────────── 读场景 ─────────────────────────

/** Scene.ls 里的一个节点（只用到的字段） */
interface SceneNode {
    name?: string;
    transform?: {
        localPosition?: { x?: number; y?: number; z?: number };
        localRotationEuler?: { x?: number; y?: number; z?: number };
        localRotation?: { x?: number; y?: number; z?: number; w?: number };
        localScale?: { x?: number; y?: number; z?: number };
    };
    _$comp?: ({ scriptPath?: string } & Record<string, unknown>)[];
    _$child?: SceneNode[];
}

/** 从场景读出的内容 */
export interface SceneContent {
    spots: LockSpotInfo[];
    towns: TownInfo[];
    warnings: string[];
}

/** TownArea 字段的初值（Laya 不把等于初值的属性写进 Scene.ls）。必须和 src/editor/TownArea.ts 一致 */
const TOWN_DEFAULTS = { townId: "shili", radius: 28, paved: false };

function hasTransformBeyondTranslation(n: SceneNode): boolean {
    const t = n.transform;
    if (!t) return false;
    const e = t.localRotationEuler, q = t.localRotation, sc = t.localScale;
    if (e && ((e.x ?? 0) !== 0 || (e.y ?? 0) !== 0 || (e.z ?? 0) !== 0)) return true;
    if (q && ((q.x ?? 0) !== 0 || (q.y ?? 0) !== 0 || (q.z ?? 0) !== 0)) return true;
    if (sc && ((sc.x ?? 1) !== 1 || (sc.y ?? 1) !== 1 || (sc.z ?? 1) !== 1)) return true;
    return false;
}

/**
 * 解析 Scene.ls（JSON）：递归找挂了 editor/LockSpotPoint.ts、editor/TownArea.ts 的节点。
 * 世界坐标 = 各级父节点 localPosition 之和（父节点有旋转或缩放时坐标会不准，记一条警告）。
 */
export function parseScene(text: string): SceneContent {
    const root = JSON.parse(text) as SceneNode;
    const out: SceneContent = { spots: [], towns: [], warnings: [] };
    const walk = (n: SceneNode, px: number, pz: number, parentTransformed: boolean) => {
        const lp = n.transform?.localPosition;
        const x = px + (lp?.x ?? 0), z = pz + (lp?.z ?? 0);
        for (const c of n._$comp ?? []) {
            const sp = typeof c.scriptPath === "string" ? c.scriptPath.replace(/\\/g, "/") : "";
            if (sp.endsWith("editor/LockSpotPoint.ts")) {
                if (parentTransformed) out.warnings.push(`锁点节点 ${n.name}：父节点有旋转或缩放，lockAudit 只按位置相加，坐标可能不准`);
                out.spots.push(lockSpotFromProps(c as LockSpotProps, x, z, n.name ?? "", out.warnings));
            } else if (sp.endsWith("editor/TownArea.ts")) {
                const townId = typeof c.townId === "string" ? c.townId : TOWN_DEFAULTS.townId;
                const radius = typeof c.radius === "number" ? c.radius : TOWN_DEFAULTS.radius;
                const paved = typeof c.paved === "boolean" ? c.paved : TOWN_DEFAULTS.paved;
                out.towns.push({
                    id: townId, name: TOWNS[townId] ? TOWNS[townId].name : townId, x, z,
                    radius: Math.max(4, radius), ground: paved ? TOWN_GROUND_PATH : TOWN_GROUND_GRASS,
                });
            }
        }
        const t = parentTransformed || hasTransformBeyondTranslation(n);
        for (const ch of n._$child ?? []) walk(ch, x, z, t);
    };
    walk(root, 0, 0, false);
    return out;
}

/** 解析测试用的锁点列表（JSON 数组，每项是 SpotJson） */
export function parseSpotList(text: string, warnings: string[] = []): LockSpotInfo[] {
    const arr = JSON.parse(text) as SpotJson[];
    if (!Array.isArray(arr)) throw new Error("锁点列表应该是 JSON 数组");
    return arr.map((p, i) => lockSpotFromProps(p, Number(p.x), Number(p.z), "spot_" + i, warnings));
}

/** 把结果打成文字，返回错误数 */
export function report(results: readonly SpotResult[], log: (s: string) => void = console.log): number {
    let errors = 0;
    for (const r of results) {
        const mark = r.status === "pass" ? "✓" : r.status === "skip" ? "-" : "✗";
        log(`${mark} ${r.id}${r.road ? `（起点道路 ${r.road.gx},${r.road.gz}）` : ""}`);
        for (const n of r.notes) log(`    注：${n}`);
        for (const e of r.errors) log(`    错误：${e}`);
        errors += r.errors.length;
    }
    const pass = results.filter(r => r.status === "pass").length, skip = results.filter(r => r.status === "skip").length;
    log(`\n锁点连通检查：${results.length} 个锁点，通过 ${pass}，跳过 ${skip}，错误 ${errors} 个`);
    return errors;
}

// ───────────────────────── 命令行 ─────────────────────────

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const args = process.argv.slice(2);
    const toolsDir = dirname(fileURLToPath(import.meta.url));
    const spots: LockSpotInfo[] = [];
    const towns: TownInfo[] = [];
    const warnings: string[] = [];
    if (args.indexOf("--no-scene") < 0) {
        const scenePath = join(toolsDir, "..", "assets", "Scene.ls");
        const scene = parseScene(readFileSync(scenePath, "utf8"));
        console.log(`场景 assets/Scene.ls：${scene.spots.length} 个锁点，${scene.towns.length} 个聚落`);
        spots.push(...scene.spots);
        towns.push(...scene.towns);
        warnings.push(...scene.warnings);
    }
    const li = args.indexOf("--spots");
    if (li >= 0) {
        if (!args[li + 1]) { console.error("--spots 后面要跟锁点列表文件"); process.exit(2); }
        const file = resolve(process.cwd(), args[li + 1]);
        const list = parseSpotList(readFileSync(file, "utf8"), warnings);
        console.log(`锁点列表 ${file}：${list.length} 个锁点`);
        spots.push(...list);
    }
    for (const w of warnings) console.log(`警告：${w}`);
    if (spots.length === 0) console.log("没有锁点要检查（阶段 3 场景里还没摆，3.11 摆放后这里会检查）");
    // 5.10：--spirit 打开灵视维度，--glide 打开滑翔维度；不加时和之前一样
    const opts: AuditOptions = { spiritSight: args.indexOf("--spirit") >= 0, glide: args.indexOf("--glide") >= 0 };
    if (opts.spiritSight || opts.glide) console.log(`额外检查：${[opts.spiritSight ? "灵视" : "", opts.glide ? "滑翔" : ""].filter(Boolean).join("、")}`);
    // 5.18：台地、灵桥（tools/scene/layout5 的 TERRACE_LAYOUT、BRIDGE_LAYOUT）和游戏一样挂上
    // --no-terrain：不挂台地、灵桥（对比用：分清错误是不是地形带来的）
    const terrain = args.indexOf("--no-terrain") >= 0
        ? { terraces: new TerraceRegistry(), bridges: new SpiritBridgeRegistry(), islets: new IsletRegistry(), errors: [] as string[] }
        : buildTerrain(towns, spots);
    for (const e of terrain.errors) console.log(`错误：${e}`);
    console.log(`地形：台地 ${terrain.terraces.all.length}、小岛 ${terrain.islets.all.length}、灵桥 ${terrain.bridges.all.length}（src/data/Terrain）`);
    const n = report(auditSpots(spots, towns, LOCK_AUDIT_RADIUS, opts, terrain));
    if (n > 0 || terrain.errors.length > 0) process.exitCode = 1;
}
