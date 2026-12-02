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
import { CELL_ACTIONS, CELL_ACTION_NEEDS, CellAction, LOCK_AUDIT_RADIUS, LOCK_REACH_RADIUS, LOCK_STAMP_OPENS } from "../src/data/World.ts";
import { TOWNS } from "../src/data/Npcs.ts";
import { NavGrid } from "../src/world/NavGrid.ts";
import { CELL, Cell, isWalkableFor } from "../src/world/WorldConfig.ts";
import { groundY, setChunkStamp } from "../src/world/WorldGen.ts";
import { LockSpotInfo, LockSpotProps, LockStampRegistry, lockSpotFromProps, outerRadius } from "../src/world/LockStamps.ts";
import { TOWN_GROUND_GRASS, TOWN_GROUND_PATH, TownInfo, TownRegistry } from "../src/world/Towns.ts";
import { GLIDE_MIN_HEIGHT } from "../src/data/Locomotion.ts";
import { glideReach } from "../src/world/TerrainStamps.ts";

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
}

/** 按开关算出这次能检查的能力 */
export function auditedAbilities(opts: AuditOptions = {}): AbilityId[] {
    const out: AbilityId[] = [...TERRAIN_ABILITIES];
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
    visit: (gx: number, gz: number) => void) {
    const y0 = groundY((gx + 0.5) * CELL, (gz + 0.5) * CELL);
    for (let i = 1; i <= maxCells; i++) {
        const tx = gx + dx * i, tz = gz + dz * i;
        const dist = i * CELL;
        const y = groundY((tx + 0.5) * CELL, (tz + 0.5) * CELL);
        // 滑翔中这一点的高度：起飞高度 − 已经下降的高度（水平距离 / 滑翔比 = dist × 下降 / 水平）
        const flyY = y0 - dist / glideReach(1);
        if (y > flyY) return;   // 撞上地面，结束滑翔
        const drop = y0 - y;
        if (drop < GLIDE_MIN_HEIGHT) continue;   // 落差不够，不能从这里起滑落到这一格
        if (dist > glideReach(drop)) continue;
        if (passableFor(nav.kind(tx, tz), mask)) visit(tx, tz);
    }
}

/**
 * 从道路格子 start 出发，带着能力 mask，能不能走到锁点（格子中心离锁点中心不超过 LOCK_REACH_RADIUS 米的任一格子）。
 * 只在以锁点为中心、半边长 half 格的窗口里搜，窗口外当作走不通。四邻接广度优先。
 * glide = true 时（5.10）每个能到的格子还能沿四个方向滑翔跨越（glideLandings），落点也算能到；
 * 不传或传 false 时和改动前完全一样。
 */
export function canReach(nav: NavGrid, s: Pick<LockSpotInfo, "x" | "z">, start: { gx: number; gz: number }, mask: number, half: number,
    glide = false): boolean {
    const cgx = Math.floor(s.x / CELL), cgz = Math.floor(s.z / CELL);
    const ox = cgx - half, oz = cgz - half, w = half * 2 + 1;
    const seen = new Uint8Array(w * w);
    const queue = new Int32Array(w * w);
    const r2 = LOCK_REACH_RADIUS * LOCK_REACH_RADIUS;
    const sx = start.gx - ox, sz = start.gz - oz;
    if (sx < 0 || sz < 0 || sx >= w || sz >= w) return false;
    if (!passableFor(nav.kind(start.gx, start.gz), mask)) return false;
    let head = 0, tail = 0;
    seen[sz * w + sx] = 1; queue[tail++] = sz * w + sx;
    // 滑翔一次最远跨多少格：窗口里最大的落差也到不了这么远；按窗口半边长截断
    const glideCells = half;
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
        if (glide) {
            for (const [ddx, ddz] of GLIDE_DIRS) glideLandings(nav, gx, gz, ddx, ddz, mask, glideCells, land);
        }
    }
    return false;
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

/** 滑翔的四个方向（和走路的四邻接一致） */
const GLIDE_DIRS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** 检查一个锁点（nav 必须已经挂好印章钩子生成）。opts 缺省全关，和 5.10 之前一样 */
export function auditSpot(nav: NavGrid, s: LockSpotInfo, radius = LOCK_AUDIT_RADIUS, opts: AuditOptions = {}): SpotResult {
    const res: SpotResult = { id: s.id, status: "pass", errors: [], notes: [], road: null };
    const half = Math.ceil(radius / CELL);
    if (s.stamp !== "none" && s.needs.indexOf(LOCK_STAMP_OPENS[s.stamp]) < 0) {
        res.errors.push(`印章 ${s.stamp} 要 ${LOCK_STAMP_OPENS[s.stamp]} 才能打开，但需要的能力里没有（needs = [${s.needs.join(", ")}]）`);
    }
    const audited = auditedAbilities(opts);
    const terrain = s.needs.filter(n => audited.indexOf(n) >= 0);
    if (s.needs.length === 0) {
        res.errors.push("没有填需要的能力");
        res.status = "fail";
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
    const full = terrain.reduce((m, n) => m | ABILITY_BITS[n], 0);
    // 滑翔不是格子能力：掩码里有 glide 位时，canReach 额外允许滑翔跨越（5.10）
    const glides = (m: number) => (m & ABILITY_BITS.glide) !== 0;
    // 不带能力：空集合；组合锁再分别去掉每一项（只带其余几项）
    const without: { mask: number; label: string }[] = [{ mask: 0, label: "不带能力" }];
    if (terrain.length > 1) for (const n of terrain) without.push({ mask: full & ~ABILITY_BITS[n], label: `缺 ${n}` });
    for (const w of without) {
        if (canReach(nav, s, road, w.mask, half, glides(w.mask))) {
            res.errors.push(`${w.label}时从道路 (${road.gx}, ${road.gz}) 走得到锁点：没有锁住`);
        }
    }
    if (!canReach(nav, s, road, full, half, glides(full))) {
        res.errors.push(`带上 [${terrain.join(", ")}] 时从道路 (${road.gx}, ${road.gz}) 走不到锁点`);
    }
    if (res.errors.length) res.status = "fail";
    return res;
}

/**
 * 检查一组锁点：按 [聚落, 锁点] 挂上印章钩子，用一份新的 NavGrid 生成；检查完撤掉钩子。
 * 编号重复的锁点报错。
 */
export function auditSpots(spots: readonly LockSpotInfo[], towns: readonly TownInfo[] = [], radius = LOCK_AUDIT_RADIUS,
    opts: AuditOptions = {}): SpotResult[] {
    const townReg = new TownRegistry();
    for (const t of towns) townReg.add(t);
    const lockReg = new LockStampRegistry();
    for (const s of spots) lockReg.add(s);
    setChunkStamp([townReg.stamp, lockReg.stamp]);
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
    }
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
    const n = report(auditSpots(spots, towns, LOCK_AUDIT_RADIUS, opts));
    if (n > 0) process.exitCode = 1;
}
