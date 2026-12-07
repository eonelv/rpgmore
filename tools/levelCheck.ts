/**
 * 关卡摆放检查（任务 3.11）：读 assets/Scene.ls，检查长风原、赤枫丘的摆放能不能让主线第 1–2 章走通。
 *
 * 用法：cd tools && npx tsx levelCheck.ts       检查 assets/Scene.ls，有错误时退出码为 1
 * 测试：tools/test/level.test.ts 调 checkLevel(场景文本)。
 *
 * 检查项：
 * 1. 引用：任务（data/Quests）的 talk 目标 NPC、boss 目标首领、reach 目标锁点在场景里都有；TOWNS、NPCS、BOSSES 每项恰好摆一个
 * 2. 小地名：聚落在设计 08 的小地名（十里亭驿 → 十里亭，枫林村 → 红叶坡）；巢穴在 data/Bosses 的 place；NPC 和所属聚落同一个小地名；
 *    锁点在 scene/layout311.ts 记的小地名（表里没有的锁点按 id 前缀查区域：changfeng_ → 长风原，chifeng_ → 赤枫丘）
 * 3. 可走（世界生成挂上场景里的聚落、锁点印章，和游戏一致）：NPC 站的格子、刷怪点中心、每只怪的出生位置可走；
 *    锁点中心带着它需要的能力可走；聚落、巢穴圈内可走格子不少于 LEVEL_OPEN_MIN；锁点印章没有盖掉道路格子（lockAudit 不查这一条）
 *    从出生点不带能力走得到每个 NPC、巢穴、刷怪点（四邻接，和 lockAudit 同一套走法）
 * 4. 距离：NPC 在所属聚落半径内、两两 ≥ NPC_GAP_MIN；巢穴离聚落中心、出生点 ≥ LAIR_DIST_MIN；刷怪点不在巢穴圈里
 * 5. 主线数量：牧歌坪的狼刷怪点合计 ≥ main1 要杀的狼数；晚枫亭巢穴周围 BUSH_SEARCH_RADIUS 米内的灌木（Cell.Bush）≥ main2 要砍的数
 * 6. 刷怪点（3.15，3.11 复核建议）：在 scene/layout311.ts 记的小地名；怪物种类在所在区域的怪物表里（AREA_MONSTERS，设计 08）；
 *    每个区域的精英营地数量不超过 ELITE_CAMPS_PER_AREA（设计 08 §2"精英营地 2"）
 * 7. 风铃石（3.9b）：编号唯一；每个区域 WAYSTONES_PER_AREA（3）个；在 scene/layout311.ts 记的小地名；中心可走、半径 6 米（补药范围）内
 *    可走 ≥ LEVEL_OPEN_MIN；从出生点不带能力走得到；离 NPC ≥ WAYSTONE_NPC_GAP_MIN（交互键不和交谈抢）；不在巢穴圈里。
 *    聚落 TOWN_WAYSTONE 里写了的聚落（十里亭驿、枫林村）圈里必须有一个。场景里一个风铃石都没有时只记一条注（等 .meta）
 * 8. 观天石（4.2）：编号唯一；在 scene/layout311.ts 记的小地名；中心可走；从出生点不带能力走得到；离 NPC、风铃石 ≥ WAYSTONE_NPC_GAP_MIN；
 *    聚落 TOWN_WEATHER_STONE（十里亭驿、枫林村）圈里各一块。场景里一块都没有时只记一条注（等 .meta）
 * 9. 稀有素材点（4.3）：编号唯一；素材在素材表里且是稀有素材；天气、时段是合法值且至少有一项；在 scene/layout311.ts 记的小地名；
 *    半径内全部可走；从出生点不带能力走得到；离 NPC、风铃石、观天石 ≥ WAYSTONE_NPC_GAP_MIN；不在巢穴圈里。
 *    场景里一个都没有时只记一条注（等 .meta）
 * 10. 家园（4.5）：场景里恰好一个聚落 id 为 HOME_TOWN_ID 的 TownArea（不在 TOWNS 里，不按聚落查 NPC），位置和半径和 data/Home 一致、
 *    在 HOME_PLACE（望乡坡）；盖章前圈内全是自然地貌（没有道路、桥、水、山，印章不压道路），盖章后全部可走；
 *    锁点（含外环）、巢穴、刷怪点、风铃石、观天石、稀有素材点、其他聚落都不和家园圈重叠；每个建筑槽位在圈内、可走、
 *    两两相距 > 2 × HOME_INTERACT_RANGE；从出生点不带能力走得到落点
 *
 * 只读 Scene.ls，不经过编辑器组件；组件属性等于缺省值时 Laya 不写进文件，这里按编辑器组件的字段初值补（DEFAULTS）。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BOSSES, BOSS_LAIR_RADIUS_MAX, BOSS_LAIR_RADIUS_MIN } from "../src/data/Bosses.ts";
import { NPCS, TOWNS } from "../src/data/Npcs.ts";
import { QUESTS } from "../src/data/Quests.ts";
import { ABILITY_BITS } from "../src/data/Abilities.ts";
import { BASE_STAMINA } from "../src/data/Balance.ts";
import { SWIM_SPEED, SWIM_STAMINA_RATE } from "../src/data/Locomotion.ts";
import { UNIT_DEFS } from "../src/data/Units.ts";
import { newPlaceInfo, placeAt } from "../src/world/Areas.ts";
import { LockSpotInfo, LockStampRegistry, outerRadius } from "../src/world/LockStamps.ts";
import { NavGrid } from "../src/world/NavGrid.ts";
import { SpawnInfo, spawnPosition } from "../src/world/Spawns.ts";
import { TownInfo, TownRegistry } from "../src/world/Towns.ts";
import { CELL, Cell, isWalkableFor, isWalkableKind } from "../src/world/WorldConfig.ts";
import { setChunkStamp, setHeightHook, spawnWorldPoint } from "../src/world/WorldGen.ts";
import { buildTerrain, parseScene, SWIM_REACH_PLACES } from "./lockAudit.ts";
import * as L311 from "./scene/layout311.ts";
import * as L5 from "./scene/layout5.ts";
import { WEATHER_IDS, WEATHER_STONE_DEFAULTS, WeatherStoneInfo } from "../src/data/Weather.ts";
import { MATERIALS } from "../src/data/Materials.ts";
import { RESOURCE_POINT_DEFAULTS, RarePointInfo } from "../src/data/World.ts";
import { HOME_BUILDINGS, HOME_INTERACT_RANGE, HOME_LANDING, HOME_PLACE, HOME_RADIUS, HOME_TOWN_ID, HOME_X, HOME_Z } from "../src/data/Home.ts";
import { SPOT_REWARDS, WAYSTONES_PER_AREA, WAYSTONE_DEFAULTS, WAYSTONE_INTERACT_RANGE, WAYSTONE_REFILL_RANGE, WaystoneInfo } from "../src/data/Explore.ts";

/** NPC 之间的最小间距（米） */
export const NPC_GAP_MIN = 4;
/** 巢穴中心离聚落中心、出生点的最小距离（米） */
export const LAIR_DIST_MIN = 150;
/** 聚落、巢穴圈内可走格子的最低比例 */
export const LEVEL_OPEN_MIN = 0.9;
/** 数灌木的范围：晚枫亭巢穴中心周围多少米 */
export const BUSH_SEARCH_RADIUS = 200;

/** 摆放表：长风原、赤枫丘（layout311）+ 四区（layout5，5.18）。小地名按表核对 */
const LOCK_LAYOUT = [...L311.LOCK_LAYOUT, ...L5.LOCK_LAYOUT];
const SPAWN_LAYOUT = [...L311.SPAWN_LAYOUT, ...L5.SPAWN_LAYOUT];
const WAYSTONE_LAYOUT = [...L311.WAYSTONE_LAYOUT, ...L5.WAYSTONE_LAYOUT];
const WEATHER_STONE_LAYOUT = [...L311.WEATHER_STONE_LAYOUT, ...L5.WEATHER_STONE_LAYOUT];
const RESOURCE_POINT_LAYOUT = [...L311.RESOURCE_POINT_LAYOUT, ...L5.RESOURCE_POINT_LAYOUT];

/** 聚落应在的小地名（设计 08 §4–§9） */
export const TOWN_PLACE: Readonly<Record<string, string>> = {
    shili: "十里亭", fenglin: "红叶坡",
    // 5.18：四区聚落（坐标见 tools/scene/layout5 的 TOWN_LAYOUT）
    yuge: "渔歌渡", shoulin: "古木林", xiayin: "枫林渡", longji: "龙脊道",
};
/**
 * 每个区域可以刷的怪物种类（设计 08 §4 长风原"狼、小恶魔、野猪"、§5 赤枫丘"林猴、野猪、枫叶精"；
 * 小恶魔是"全区域野外随机"，设计 09 §3）。表里没有的区域不查
 */
export const AREA_MONSTERS: Readonly<Record<string, readonly string[]>> = {
    长风原: ["wolf", "imp", "boar"],
    赤枫丘: ["monkey", "boar", "mapleSprite", "imp"],
    // 5.18：设计 08 §6–§9（小恶魔全区域野外随机）
    明月湖: ["frog", "reedWraith", "drowned", "imp"],
    迷雾林: ["mistWolf", "mushroom", "vine", "imp"],
    栖霞谷: ["flowerSprite", "mandrill", "ghost", "imp"],
    苍龙岭: ["snowWolf", "eagle", "thunderBird", "imp"],
};
/** 每个区域的精英营地上限（个），设计 08 §2"精英营地 2" */
export const ELITE_CAMPS_PER_AREA = 2;

/** 风铃石离 NPC 的最小距离（米）：交互范围 4 米 + 交谈 3 米，站在两者之间时不会同时够得着 */
export const WAYSTONE_NPC_GAP_MIN = WAYSTONE_INTERACT_RANGE + 3;
/** 圈里必须有风铃石的聚落（设计 08 §4"十里亭驿：传送点"、§2"聚落 1 个"） */
export const TOWN_WAYSTONE: readonly string[] = ["shili", "fenglin", "yuge", "shoulin", "xiayin", "longji"];
/** 圈里必须有观天石的聚落（4.2，设计 07 §4.4"聚落里的观天石"；5.18 加四区） */
export const TOWN_WEATHER_STONE: readonly string[] = ["shili", "fenglin", "yuge", "shoulin", "xiayin", "longji"];
/** 要检查风铃石数量的区域（阶段 3 的两个 + 5.18 的四个） */
export const WAYSTONE_AREAS: readonly string[] = ["长风原", "赤枫丘", "明月湖", "迷雾林", "栖霞谷", "苍龙岭"];

/**
 * 只有游过去才到的小地名（5.18）：望月台整片和陆地不连，带着游泳 99.9% 可达；游泳在同区渔歌渡获得（设计 08 §6）。
 * 这里的刷怪点、风铃石、观天石、素材点按"从出生点带着游泳走得到"检查。定义挪到 lockAudit（锁点审计也用），这里重新导出
 */
export { SWIM_REACH_PLACES };

/** 锁点 id 前缀 → 区域名 */
const SPOT_AREA_PREFIX: readonly [string, string][] = [
    ["changfeng_", "长风原"], ["chifeng_", "赤枫丘"],
    ["mingyue_", "明月湖"], ["miwu_", "迷雾林"], ["qixia_", "栖霞谷"], ["canglong_", "苍龙岭"],
];

/** 编辑器组件字段初值（必须和 src/editor/NpcPoint.ts、BossLair.ts、SpawnPoint.ts 一致） */
const DEFAULTS = {
    npc: { npcId: "postmaster" },
    lair: { bossId: "galeWolfKing", radius: 30 },
    spawn: { kind: "wolf", count: 3, radius: 8, clearRandom: true, elite: false },
};

export interface NpcNode { name: string; npcId: string; x: number; z: number; }
export interface LairNode { name: string; bossId: string; x: number; z: number; radius: number; }

/** 从场景读出的全部摆放内容 */
export interface LevelContent {
    towns: TownInfo[];
    npcs: NpcNode[];
    lairs: LairNode[];
    spots: LockSpotInfo[];
    spawns: SpawnInfo[];
    /** 风铃石（3.9b） */
    waystones: WaystoneInfo[];
    /** 观天石（4.2） */
    weatherStones: WeatherStoneInfo[];
    /** 稀有素材点（4.3） */
    rarePoints: RarePointInfo[];
    warnings: string[];
}

interface SceneNode {
    name?: string;
    transform?: { localPosition?: { x?: number; z?: number } };
    _$comp?: ({ scriptPath?: string } & Record<string, unknown>)[];
    _$child?: SceneNode[];
}

const str = (v: unknown, d: string) => typeof v === "string" ? v : d;
const num = (v: unknown, d: number) => typeof v === "number" && isFinite(v) ? v : d;

/** 解析场景：锁点、聚落用 lockAudit 的 parseScene（同一套缺省值），NPC、巢穴、刷怪点在这里读 */
export function parseLevel(text: string): LevelContent {
    const base = parseScene(text);
    const out: LevelContent = { towns: base.towns, spots: base.spots, npcs: [], lairs: [], spawns: [], waystones: [], weatherStones: [], rarePoints: [], warnings: [...base.warnings] };
    const walk = (n: SceneNode, px: number, pz: number) => {
        const x = px + num(n.transform?.localPosition?.x, 0), z = pz + num(n.transform?.localPosition?.z, 0);
        const name = n.name ?? "";
        for (const c of n._$comp ?? []) {
            const sp = str(c.scriptPath, "").replace(/\\/g, "/");
            if (sp.endsWith("editor/NpcPoint.ts")) {
                out.npcs.push({ name, npcId: str(c.npcId, DEFAULTS.npc.npcId), x, z });
            } else if (sp.endsWith("editor/BossLair.ts")) {
                const r = num(c.radius, DEFAULTS.lair.radius);
                out.lairs.push({ name, bossId: str(c.bossId, DEFAULTS.lair.bossId), x, z,
                    radius: Math.min(BOSS_LAIR_RADIUS_MAX, Math.max(BOSS_LAIR_RADIUS_MIN, r)) });
            } else if (sp.endsWith("editor/WaystonePoint.ts")) {
                // 编号为空用节点名、名字为空用编号（和 editor/WaystonePoint.toInfo 一致）
                const id = str(c.waystoneId, WAYSTONE_DEFAULTS.waystoneId) || name;
                out.waystones.push({ id, name: str(c.waystoneName, WAYSTONE_DEFAULTS.waystoneName) || id, x, z });
            } else if (sp.endsWith("editor/WeatherStonePoint.ts")) {
                // 编号为空用节点名、名字为空用编号（和 editor/WeatherStonePoint.toInfo 一致）
                const id = str(c.stoneId, WEATHER_STONE_DEFAULTS.stoneId) || name;
                out.weatherStones.push({ id, name: str(c.stoneName, WEATHER_STONE_DEFAULTS.stoneName) || id, x, z });
            } else if (sp.endsWith("editor/ResourcePoint.ts")) {
                // 编号为空用节点名（和 editor/ResourcePoint.toInfo 一致）
                const D = RESOURCE_POINT_DEFAULTS;
                out.rarePoints.push({
                    id: str(c.pointId, D.pointId) || name, materialId: str(c.materialId, D.materialId),
                    weather: str(c.weather, D.weather), period: str(c.period, D.period), radius: Math.max(1, num(c.radius, D.radius)), x, z,
                });
            } else if (sp.endsWith("editor/SpawnPoint.ts")) {
                out.spawns.push({
                    id: name, kind: str(c.kind, DEFAULTS.spawn.kind), x, z,
                    count: Math.max(1, Math.round(num(c.count, DEFAULTS.spawn.count))),
                    radius: Math.max(1, num(c.radius, DEFAULTS.spawn.radius)),
                    clearRandom: typeof c.clearRandom === "boolean" ? c.clearRandom : DEFAULTS.spawn.clearRandom,
                    elite: typeof c.elite === "boolean" ? c.elite : DEFAULTS.spawn.elite,
                });
            }
        }
        for (const ch of n._$child ?? []) walk(ch, x, z);
    };
    walk(JSON.parse(text) as SceneNode, 0, 0);
    return out;
}

/** 任务里引用的 NPC、首领、锁点 id，以及 main1 要杀的狼数、main2 要砍的灌木数 */
export function questRefs() {
    const npcs = new Set<string>(), bosses = new Set<string>(), spots = new Set<string>();
    let wolves = 0, bushes = 0;
    for (const q of Object.values(QUESTS)) {
        for (const s of q.steps) {
            const g = s.goal;
            if (g.type === "talk") npcs.add(g.npc);
            else if (g.type === "boss") bosses.add(g.boss);
            else if (g.type === "reach" && g.spot !== undefined) spots.add(g.spot);
            else if (g.type === "kill" && q.id === "main1" && g.kind === "wolf") wolves = Math.max(wolves, g.count);
            else if (g.type === "use" && q.id === "main2" && g.cause === "chop" && g.from === Cell.Bush) bushes = Math.max(bushes, g.count);
        }
    }
    return { npcs, bosses, spots, wolves, bushes };
}

/** 检查结果 */
export interface LevelResult {
    errors: string[];
    notes: string[];
    content: LevelContent;
}

const place = newPlaceInfo();
function placeOf(x: number, z: number): { area: string; place: string } {
    placeAt(x, z, place);
    return { area: place.areaName, place: place.placeName };
}

/** 圆内格子中心可走的比例（mask：带着这些能力算可走，缺省不带能力） */
function openRatio(nav: NavGrid, x: number, z: number, r: number, mask = 0): number {
    let tot = 0, ok = 0;
    for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
        for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
            const cx = (gx + 0.5) * CELL - x, cz = (gz + 0.5) * CELL - z;
            if (cx * cx + cz * cz > r * r) continue;
            tot++;
            if (isWalkableFor(nav.kind(gx, gz), mask)) ok++;
        }
    }
    return tot ? ok / tot : 0;
}

function countKind(nav: NavGrid, x: number, z: number, r: number, kind: number): number {
    let n = 0;
    for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
        for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
            const cx = (gx + 0.5) * CELL - x, cz = (gz + 0.5) * CELL - z;
            if (cx * cx + cz * cz <= r * r && nav.kind(gx, gz) === kind) n++;
        }
    }
    return n;
}

const cellOf = (x: number, z: number) => ({ gx: Math.floor(x / CELL), gz: Math.floor(z / CELL) });

/**
 * 水生首领（本体 canSwim，例如湖心岛的寒潭蛟）：巢穴本来就在水里，主线先给游泳再打它（main3 → main3b）。
 * 它的巢穴按带着游泳检查：圈内水格算可走，从出生点带着游泳走得到
 */
const lairSwims = (bossId: string): boolean => (BOSSES[bossId]?.body as { canSwim?: boolean } | undefined)?.canSwim === true;

/** 连通检查窗口在摆放点包围盒外扩的距离（米） */
const REACH_PAD = 200;
/** 目标点附近多少格内有一格连通就算走得到 */
const REACH_NEAR_CELLS = 3;

/** 从出生点不带能力（四邻接）走不到的点的 label */
function unreachableFromSpawn(nav: NavGrid, spawn: { x: number; z: number }, pts: { label: string; x: number; z: number }[], mask = 0): string[] {
    const xs = [spawn.x, ...pts.map(p => p.x)], zs = [spawn.z, ...pts.map(p => p.z)];
    const ox = Math.floor((Math.min(...xs) - REACH_PAD) / CELL), oz = Math.floor((Math.min(...zs) - REACH_PAD) / CELL);
    const w = Math.ceil((Math.max(...xs) + REACH_PAD) / CELL) - ox + 1, h = Math.ceil((Math.max(...zs) + REACH_PAD) / CELL) - oz + 1;
    const seen = new Uint8Array(w * h), queue = new Int32Array(w * h);
    const s = cellOf(spawn.x, spawn.z);
    let head = 0, tail = 0;
    const start = (s.gz - oz) * w + (s.gx - ox);
    seen[start] = 1; queue[tail++] = start;
    while (head < tail) {
        const i = queue[head++];
        const lx = i % w, lz = (i / w) | 0;
        const visit = (x: number, z: number) => {
            if (x < 0 || z < 0 || x >= w || z >= h) return;
            const j = z * w + x;
            if (seen[j]) return;
            seen[j] = 1;
            if (isWalkableFor(nav.kind(x + ox, z + oz), mask)) queue[tail++] = j;
        };
        visit(lx - 1, lz); visit(lx + 1, lz); visit(lx, lz - 1); visit(lx, lz + 1);
    }
    const reached = (x: number, z: number) => {
        const g = cellOf(x, z);
        for (let dz = -REACH_NEAR_CELLS; dz <= REACH_NEAR_CELLS; dz++) {
            for (let dx = -REACH_NEAR_CELLS; dx <= REACH_NEAR_CELLS; dx++) {
                const lx = g.gx + dx - ox, lz = g.gz + dz - oz;
                if (lx < 0 || lz < 0 || lx >= w || lz >= h) continue;
                if (seen[lz * w + lx] && isWalkableFor(nav.kind(g.gx + dx, g.gz + dz), mask)) return true;
            }
        }
        return false;
    };
    return pts.filter(p => !reached(p.x, p.z)).map(p => p.label);
}

/**
 * 游泳一口气最远多少米（设计 05 §3、§4.1）：初始灵息上限 BASE_STAMINA ÷ 游泳耗灵息 SWIM_STAMINA_RATE × 游泳速度 SWIM_SPEED
 * = 100 ÷ 8 × 9 = 112.5 米
 */
export const SWIM_FULL_METERS = BASE_STAMINA / SWIM_STAMINA_RATE * SWIM_SPEED;
/** 每段连续的水最多用掉多少灵息（湖心岛游泳路线，设计 08 §6、§17）：留 20% 给绕路、停顿、被水鬼拖 */
export const SWIM_REST_BUDGET = 0.8;
/** 每段连续的水最多几格：112.5 × 0.8 ÷ 2 = 45 格（90 米） */
export const SWIM_SEGMENT_MAX_CELLS = Math.floor(SWIM_FULL_METERS * SWIM_REST_BUDGET / CELL);
/** 湖心岛两项连通检查的窗口外扩（米）：200 米时窗口切掉了经芦花滩的那条路，二分出来的段长会偏大（5.18 验收实测） */
export const SWIM_LAIR_PAD = 400;

/** 到得了 target 所需的最小每段连续游泳格数（二分）；hi 格也到不了返回 -1 */
export function minSwimSegment(nav: NavGrid, start: { x: number; z: number }, target: { label: string; x: number; z: number }, hi = 300, pad = SWIM_LAIR_PAD): number {
    if (swimBudgetUnreachable(nav, start, [target], hi, pad).length) return -1;
    let lo = 0;
    while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (swimBudgetUnreachable(nav, start, [target], m, pad).length) lo = m + 1; else hi = m;
    }
    return lo;
}

/**
 * 按灵息算的连通检查（湖心岛游泳路线，每段水一口气游完）：带着游泳从 start 出发，四邻接，在水格（Cell.Water）里每走一格连续游泳格数 +1，
 * 走上不是水的可走格清零，超过 maxCells 就不能再往前。返回走不到的点的 label。
 * 涉水（离岸 ≤ 1 格按步行）这里也算游泳，比游戏里严一点。maxCells = 0 等于不带游泳
 */
export function swimBudgetUnreachable(nav: NavGrid, start: { x: number; z: number }, pts: { label: string; x: number; z: number }[],
    maxCells: number, pad = REACH_PAD): string[] {
    const xs = [start.x, ...pts.map(p => p.x)], zs = [start.z, ...pts.map(p => p.z)];
    const ox = Math.floor((Math.min(...xs) - pad) / CELL), oz = Math.floor((Math.min(...zs) - pad) / CELL);
    const w = Math.ceil((Math.max(...xs) + pad) / CELL) - ox + 1, h = Math.ceil((Math.max(...zs) + pad) / CELL) - oz + 1;
    const UNSEEN = 0x7fff;
    const best = new Int16Array(w * h).fill(UNSEEN);
    // 一格的连续游泳格数只会变小，最多重新入队 maxCells + 1 次，普通数组当队列不会丢格子
    const queue: number[] = [];
    const s = cellOf(start.x, start.z);
    const s0 = (s.gz - oz) * w + (s.gx - ox);
    best[s0] = 0; queue.push(s0);
    const mask = ABILITY_BITS.swim;
    for (let qi = 0; qi < queue.length; qi++) {
        const i = queue[qi];
        const c = best[i], lx = i % w, lz = (i / w) | 0;
        const visit = (x: number, z: number) => {
            if (x < 0 || z < 0 || x >= w || z >= h) return;
            const k = nav.kind(x + ox, z + oz);
            if (!isWalkableFor(k, mask)) return;
            const nc = k === Cell.Water ? c + 1 : 0;
            if (nc > maxCells) return;
            const j = z * w + x;
            if (nc >= best[j]) return;
            best[j] = nc;
            queue.push(j);
        };
        visit(lx - 1, lz); visit(lx + 1, lz); visit(lx, lz - 1); visit(lx, lz + 1);
    }
    const reached = (x: number, z: number) => {
        const g = cellOf(x, z);
        for (let dz = -REACH_NEAR_CELLS; dz <= REACH_NEAR_CELLS; dz++) {
            for (let dx = -REACH_NEAR_CELLS; dx <= REACH_NEAR_CELLS; dx++) {
                const lx = g.gx + dx - ox, lz = g.gz + dz - oz;
                if (lx < 0 || lz < 0 || lx >= w || lz >= h) continue;
                if (best[lz * w + lx] !== UNSEEN) return true;
            }
        }
        return false;
    };
    return pts.filter(p => !reached(p.x, p.z)).map(p => p.label);
}

/** 检查场景文本（Scene.ls 的内容） */
export function checkLevel(text: string): LevelResult {
    const c = parseLevel(text);
    const errors: string[] = [], notes: string[] = [...c.warnings];
    const refs = questRefs();

    // ── 1. 引用和唯一性 ──
    const count = <T>(list: T[], key: (t: T) => string) => {
        const m = new Map<string, number>();
        for (const t of list) m.set(key(t), (m.get(key(t)) ?? 0) + 1);
        return m;
    };
    const townN = count(c.towns, t => t.id), npcN = count(c.npcs, n => n.npcId), lairN = count(c.lairs, l => l.bossId);
    const spotN = count(c.spots, s => s.id), spawnN = count(c.spawns, s => s.id);
    for (const id of Object.keys(TOWNS)) if ((townN.get(id) ?? 0) !== 1) errors.push(`聚落 ${id}：场景里有 ${townN.get(id) ?? 0} 个，应为 1 个`);
    for (const id of Object.keys(NPCS)) if ((npcN.get(id) ?? 0) !== 1) errors.push(`NPC ${id}：场景里有 ${npcN.get(id) ?? 0} 个，应为 1 个`);
    for (const id of Object.keys(BOSSES)) if ((lairN.get(id) ?? 0) !== 1) errors.push(`首领 ${id}：场景里有 ${lairN.get(id) ?? 0} 个巢穴，应为 1 个`);
    for (const [id, n] of townN) if (!TOWNS[id] && id !== HOME_TOWN_ID) errors.push(`聚落 ${id} 不在 data/Npcs 的 TOWNS 里（${n} 个）`);
    // 家园（4.5）：恰好一个
    if ((townN.get(HOME_TOWN_ID) ?? 0) !== 1) errors.push(`家园（聚落 ${HOME_TOWN_ID}）：场景里有 ${townN.get(HOME_TOWN_ID) ?? 0} 个，应为 1 个`);
    for (const [id, n] of npcN) if (!NPCS[id]) errors.push(`NPC ${id} 不在 data/Npcs 的 NPCS 里（${n} 个）`);
    for (const [id, n] of lairN) if (!BOSSES[id]) errors.push(`首领 ${id} 不在 data/Bosses 里（${n} 个）`);
    for (const [id, n] of spotN) if (n > 1) errors.push(`锁点编号 ${id} 重复 ${n} 次`);
    for (const [id, n] of spawnN) if (n > 1 || !id) errors.push(`刷怪点节点名 "${id}" 重复或为空（${n} 个）`);
    for (const id of refs.npcs) if (!npcN.has(id)) errors.push(`任务要找 NPC ${id}，场景里没有`);
    for (const id of refs.bosses) if (!lairN.has(id)) errors.push(`任务要打首领 ${id}，场景里没有巢穴`);
    for (const id of refs.spots) if (!spotN.has(id)) errors.push(`任务要到锁点 ${id}，场景里没有`);
    // 5.18：每个锁点的奖励 id 都要在 data/Explore 的 SPOT_REWARDS 里（以前只有 shrines.test 查 layout311 的表，四区没覆盖）
    for (const s of c.spots) {
        if (!Object.prototype.hasOwnProperty.call(SPOT_REWARDS, s.reward)) errors.push(`锁点 ${s.id} 的奖励 "${s.reward}" 不在 SPOT_REWARDS 里`);
    }

    // ── 世界数据：挂上场景里的聚落、锁点印章（和游戏一致） ──
    const tr = new TownRegistry();
    for (const t of c.towns) tr.add(t);
    const lr = new LockStampRegistry();
    for (const s of c.spots) lr.add(s);
    // 5.18：台地、灵桥（layout5 的 TERRACE_LAYOUT、BRIDGE_LAYOUT）和游戏一样挂上：印章 [聚落, 锁点, 台地坡环, 灵桥]，加台地高度钩子
    const terrain = buildTerrain(c.towns, c.spots);
    errors.push(...terrain.errors);
    notes.push(`地形：台地 ${terrain.terraces.all.length}、小岛 ${terrain.islets.all.length}、灵桥 ${terrain.bridges.all.length}（src/data/Terrain）`);
    // 5.18 任务 3：小岛在台地之后、灵桥之前；高度钩子 [台地, 小岛, 锁点深谷]，和组装根（Game.ts）一样
    // 雷门通道（5.18 断云崖捷径）在小岛之后、灵桥之前，门关着
    const stamps = [tr.stamp, lr.stamp, terrain.terraces.stamp, terrain.islets.stamp, terrain.passes.stamp, terrain.bridges.stamp];
    setHeightHook([terrain.terraces.hook, terrain.islets.hook, terrain.passes.hook, lr.heightHook]);
    setChunkStamp(stamps);
    try {
        const nav = new NavGrid();
        const spawn = spawnWorldPoint();
        const townById = new Map(c.towns.map(t => [t.id, t]));

        // ── 聚落 ──
        for (const t of c.towns) {
            if (t.id === HOME_TOWN_ID) continue;   // 家园另查（4.5，见下面）
            const p = placeOf(t.x, t.z);
            const want = TOWN_PLACE[t.id];
            if (want && p.place !== want) errors.push(`聚落 ${t.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            if (TOWNS[t.id] && p.area !== TOWNS[t.id].area) errors.push(`聚落 ${t.id} 在区域 ${p.area}，data/Npcs 写的是 ${TOWNS[t.id].area}`);
            const open = openRatio(nav, t.x, t.z, t.radius);
            if (open < LEVEL_OPEN_MIN) errors.push(`聚落 ${t.id} 圈内可走 ${(open * 100).toFixed(1)}%，低于 ${LEVEL_OPEN_MIN * 100}%`);
        }

        // ── NPC ──
        for (const n of c.npcs) {
            const def = NPCS[n.npcId];
            if (!def) continue;
            const t = townById.get(def.town);
            if (!t) { errors.push(`NPC ${n.npcId}：所属聚落 ${def.town} 不在场景里`); continue; }
            const d = Math.hypot(n.x - t.x, n.z - t.z);
            if (d > t.radius) errors.push(`NPC ${n.npcId} 离聚落 ${t.id} 中心 ${d.toFixed(1)} 米，超出半径 ${t.radius} 米`);
            const p = placeOf(n.x, n.z), tp = placeOf(t.x, t.z);
            if (p.place !== tp.place) errors.push(`NPC ${n.npcId} 在 ${p.place}，所属聚落在 ${tp.place}`);
            const g = cellOf(n.x, n.z);
            if (!isWalkableKind(nav.kind(g.gx, g.gz))) errors.push(`NPC ${n.npcId} 站的格子 (${g.gx}, ${g.gz}) 不可走（类型 ${nav.kind(g.gx, g.gz)}）`);
        }
        for (let i = 0; i < c.npcs.length; i++) {
            for (let j = i + 1; j < c.npcs.length; j++) {
                const a = c.npcs[i], b = c.npcs[j];
                const d = Math.hypot(a.x - b.x, a.z - b.z);
                if (d < NPC_GAP_MIN) errors.push(`NPC ${a.npcId} 和 ${b.npcId} 相距 ${d.toFixed(1)} 米，小于 ${NPC_GAP_MIN} 米`);
            }
        }

        // ── 巢穴 ──
        for (const l of c.lairs) {
            const def = BOSSES[l.bossId];
            if (!def) continue;
            const p = placeOf(l.x, l.z);
            if (p.place !== def.place) errors.push(`首领 ${l.bossId} 的巢穴在 ${p.area}·${p.place}，data/Bosses 写的是 ${def.place}`);
            const open = openRatio(nav, l.x, l.z, l.radius, lairSwims(l.bossId) ? ABILITY_BITS.swim : 0);
            if (open < LEVEL_OPEN_MIN) errors.push(`首领 ${l.bossId} 的巢穴圈内可走 ${(open * 100).toFixed(1)}%，低于 ${LEVEL_OPEN_MIN * 100}%`);
            const ds = Math.hypot(l.x - spawn.x, l.z - spawn.z);
            if (ds < LAIR_DIST_MIN) errors.push(`首领 ${l.bossId} 的巢穴离出生点 ${ds.toFixed(0)} 米，小于 ${LAIR_DIST_MIN} 米`);
            for (const t of c.towns) {
                const dt = Math.hypot(l.x - t.x, l.z - t.z);
                if (dt < LAIR_DIST_MIN) errors.push(`首领 ${l.bossId} 的巢穴离聚落 ${t.id} ${dt.toFixed(0)} 米，小于 ${LAIR_DIST_MIN} 米`);
            }
            notes.push(`巢穴 ${l.bossId}：${p.place}，圈内可走 ${(open * 100).toFixed(1)}%，离出生点 ${ds.toFixed(0)} 米`);
        }

        // ── 锁点 ──
        const layoutPlace = new Map(LOCK_LAYOUT.map(e => [String(e.props.spotId), e.place]));
        for (const s of c.spots) {
            const p = placeOf(s.x, s.z);
            const want = layoutPlace.get(s.id);
            if (want && p.place !== want) errors.push(`锁点 ${s.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            const pre = SPOT_AREA_PREFIX.find(([k]) => s.id.startsWith(k));
            if (pre && p.area !== pre[1]) errors.push(`锁点 ${s.id} 在区域 ${p.area}，按编号应在 ${pre[1]}`);
            const g = cellOf(s.x, s.z);
            const k = nav.kind(g.gx, g.gz);
            if (!isWalkableFor(k, s.needsMask)) errors.push(`锁点 ${s.id} 中心格子 (${g.gx}, ${g.gz}) 带着 [${s.needs.join(", ")}] 也不可走（类型 ${k}）`);
            for (const t of c.towns) {
                const d = Math.hypot(s.x - t.x, s.z - t.z);
                if (d < t.radius && s.stamp !== "none") errors.push(`锁点 ${s.id} 的印章在聚落 ${t.id} 圈里`);
            }
        }

        // 锁点的环不能压断道路（3.3 日志：lockAudit 查不出这个问题）：外半径内，没盖章时是 Road、Bridge 的格子盖章后必须还是
        // NavGrid 按需生成块，所以原始格子要在撤掉印章钩子的状态下先读出来
        const stamped = c.spots.filter(s => s.stamp !== "none");
        const rawRoads: { s: LockSpotInfo; cells: [number, number, number][] }[] = [];
        setChunkStamp(null);
        try {
            const raw = new NavGrid();
            for (const s of stamped) {
                const r = outerRadius(s), cells: [number, number, number][] = [];
                for (let gz = Math.floor((s.z - r) / CELL); gz <= Math.floor((s.z + r) / CELL); gz++) {
                    for (let gx = Math.floor((s.x - r) / CELL); gx <= Math.floor((s.x + r) / CELL); gx++) {
                        const k0 = raw.kind(gx, gz);
                        if (k0 === Cell.Road || k0 === Cell.Bridge) cells.push([gx, gz, k0]);
                    }
                }
                rawRoads.push({ s, cells });
            }
        } finally {
            setChunkStamp(stamps);
        }
        for (const { s, cells } of rawRoads) {
            const cut = cells.filter(([gx, gz, k0]) => nav.kind(gx, gz) !== k0).length;
            if (cut > 0) errors.push(`锁点 ${s.id} 的印章盖掉了 ${cut} 格道路`);
        }

        // ── 刷怪点 ──
        const spawnPlace = new Map(SPAWN_LAYOUT.map(e => [e.name, e.place]));
        const camps = new Map<string, number>();
        for (const s of c.spawns) {
            if (!UNIT_DEFS[s.kind]) { errors.push(`刷怪点 ${s.id}：怪物种类 ${s.kind} 不在 data/Units 里`); continue; }
            // 小地名按摆放表核对（3.11 复核建议；表里没有的刷怪点不查），种类按区域怪物表（3.15）
            const p = placeOf(s.x, s.z);
            const want = spawnPlace.get(s.id);
            if (want && p.place !== want) errors.push(`刷怪点 ${s.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            const kinds = AREA_MONSTERS[p.area];
            if (kinds && kinds.indexOf(s.kind) < 0) errors.push(`刷怪点 ${s.id}：${p.area}的怪物表里没有 ${s.kind}（设计 08：${kinds.join("、")}）`);
            if (s.elite) camps.set(p.area, (camps.get(p.area) ?? 0) + 1);
            const g = cellOf(s.x, s.z);
            if (!isWalkableKind(nav.kind(g.gx, g.gz))) errors.push(`刷怪点 ${s.id} 中心格子 (${g.gx}, ${g.gz}) 不可走`);
            for (let i = 0; i < s.count; i++) if (!spawnPosition(s, i, nav)) errors.push(`刷怪点 ${s.id} 第 ${i} 只找不到可走的出生位置`);
            for (const l of c.lairs) {
                const d = Math.hypot(s.x - l.x, s.z - l.z);
                if (d < l.radius + s.radius) errors.push(`刷怪点 ${s.id} 和首领 ${l.bossId} 的巢穴重叠（相距 ${d.toFixed(0)} 米）`);
            }
        }

        for (const [area, n] of camps) {
            if (n > ELITE_CAMPS_PER_AREA) errors.push(`${area}有 ${n} 个精英营地，设计 08 §2 每个区域 ${ELITE_CAMPS_PER_AREA} 个`);
            notes.push(`${area}的精英营地：${n} 个`);
        }

        // ── 风铃石（3.9b） ──
        const wsN = count(c.waystones, w => w.id);
        for (const [id, n] of wsN) if (n > 1 || !id) errors.push(`风铃石编号 "${id}" 重复或为空（${n} 个）`);
        const wsPlace = new Map(WAYSTONE_LAYOUT.map(e => [String(e.props.waystoneId), e.place]));
        const perArea = new Map<string, number>();
        for (const w of c.waystones) {
            const p = placeOf(w.x, w.z);
            perArea.set(p.area, (perArea.get(p.area) ?? 0) + 1);
            const want = wsPlace.get(w.id);
            if (want && p.place !== want) errors.push(`风铃石 ${w.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            const g = cellOf(w.x, w.z);
            if (!isWalkableKind(nav.kind(g.gx, g.gz))) errors.push(`风铃石 ${w.id} 中心格子 (${g.gx}, ${g.gz}) 不可走（类型 ${nav.kind(g.gx, g.gz)}）`);
            const open = openRatio(nav, w.x, w.z, WAYSTONE_REFILL_RANGE);
            if (open < LEVEL_OPEN_MIN) errors.push(`风铃石 ${w.id} 周围 ${WAYSTONE_REFILL_RANGE} 米内可走 ${(open * 100).toFixed(1)}%，低于 ${LEVEL_OPEN_MIN * 100}%`);
            for (const n of c.npcs) {
                const d = Math.hypot(w.x - n.x, w.z - n.z);
                if (d < WAYSTONE_NPC_GAP_MIN) errors.push(`风铃石 ${w.id} 离 NPC ${n.npcId} ${d.toFixed(1)} 米，小于 ${WAYSTONE_NPC_GAP_MIN} 米`);
            }
            for (const l of c.lairs) {
                const d = Math.hypot(w.x - l.x, w.z - l.z);
                if (d < l.radius) errors.push(`风铃石 ${w.id} 在首领 ${l.bossId} 的巢穴圈里（相距 ${d.toFixed(0)} 米）`);
            }
        }
        if (c.waystones.length) {
            for (const a of WAYSTONE_AREAS) {
                const n = perArea.get(a) ?? 0;
                if (n !== WAYSTONES_PER_AREA) errors.push(`${a}有 ${n} 个风铃石，设计 08 §2 每个区域 ${WAYSTONES_PER_AREA} 个`);
            }
            for (const id of TOWN_WAYSTONE) {
                const t = townById.get(id);
                if (t && !c.waystones.some(w => Math.hypot(w.x - t.x, w.z - t.z) <= t.radius)) errors.push(`聚落 ${id} 圈里没有风铃石`);
            }
            for (const [a, n] of perArea) notes.push(`${a}的风铃石：${n} 个`);
        } else {
            notes.push("场景里还没有风铃石（3.9b：等 IDE 生成 WaystonePoint.ts.meta 后跑 layout311 --write）");
        }

        // ── 观天石（4.2） ──
        const stN = count(c.weatherStones, w => w.id);
        for (const [id, n] of stN) if (n > 1 || !id) errors.push(`观天石编号 "${id}" 重复或为空（${n} 个）`);
        const stPlace = new Map(WEATHER_STONE_LAYOUT.map(e => [String(e.props.stoneId), e.place]));
        for (const w of c.weatherStones) {
            const p = placeOf(w.x, w.z);
            const want = stPlace.get(w.id);
            if (want && p.place !== want) errors.push(`观天石 ${w.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            const g = cellOf(w.x, w.z);
            if (!isWalkableKind(nav.kind(g.gx, g.gz))) errors.push(`观天石 ${w.id} 中心格子 (${g.gx}, ${g.gz}) 不可走（类型 ${nav.kind(g.gx, g.gz)}）`);
            for (const n of c.npcs) {
                const d = Math.hypot(w.x - n.x, w.z - n.z);
                if (d < WAYSTONE_NPC_GAP_MIN) errors.push(`观天石 ${w.id} 离 NPC ${n.npcId} ${d.toFixed(1)} 米，小于 ${WAYSTONE_NPC_GAP_MIN} 米`);
            }
            for (const s of c.waystones) {
                const d = Math.hypot(w.x - s.x, w.z - s.z);
                if (d < WAYSTONE_NPC_GAP_MIN) errors.push(`观天石 ${w.id} 离风铃石 ${s.id} ${d.toFixed(1)} 米，小于 ${WAYSTONE_NPC_GAP_MIN} 米`);
            }
        }
        if (c.weatherStones.length) {
            for (const id of TOWN_WEATHER_STONE) {
                const t = townById.get(id);
                if (t && !c.weatherStones.some(w => Math.hypot(w.x - t.x, w.z - t.z) <= t.radius)) errors.push(`聚落 ${id} 圈里没有观天石`);
            }
            notes.push(`观天石：${c.weatherStones.length} 块`);
        } else {
            notes.push("场景里还没有观天石（4.2：等 IDE 生成 WeatherStonePoint.ts.meta 后跑 layout311 --write）");
        }

        // ── 稀有素材点（4.3） ──
        const rpN = count(c.rarePoints, r => r.id);
        for (const [id, n] of rpN) if (n > 1 || !id) errors.push(`稀有素材点编号 "${id}" 重复或为空（${n} 个）`);
        const rpPlace = new Map(RESOURCE_POINT_LAYOUT.map(e => [String(e.props.pointId), e.place]));
        const PERIODS = ["", "dawn", "day", "dusk", "night"];
        for (const r of c.rarePoints) {
            const m = MATERIALS[r.materialId];
            if (!m) errors.push(`稀有素材点 ${r.id} 的素材 "${r.materialId}" 不在素材表里`);
            else if (!m.rare) errors.push(`稀有素材点 ${r.id} 的素材 ${r.materialId} 不是稀有素材`);
            if (r.weather && (WEATHER_IDS as readonly string[]).indexOf(r.weather) < 0) errors.push(`稀有素材点 ${r.id} 的天气 "${r.weather}" 不存在`);
            if (PERIODS.indexOf(r.period) < 0) errors.push(`稀有素材点 ${r.id} 的时段 "${r.period}" 不存在`);
            if (!r.weather && !r.period) errors.push(`稀有素材点 ${r.id} 没有条件（天气、时段都不限），会一直在`);
            const p = placeOf(r.x, r.z);
            const want = rpPlace.get(r.id);
            if (want && p.place !== want) errors.push(`稀有素材点 ${r.id} 在 ${p.area}·${p.place}，应在 ${want}`);
            const ratio = openRatio(nav, r.x, r.z, r.radius);
            if (ratio < 1) errors.push(`稀有素材点 ${r.id} 半径 ${r.radius} 米内可走 ${(ratio * 100).toFixed(0)}%，应全部可走`);
            const near = [...c.npcs.map(n => ({ l: `NPC ${n.npcId}`, x: n.x, z: n.z })), ...c.waystones.map(w => ({ l: `风铃石 ${w.id}`, x: w.x, z: w.z })),
                ...c.weatherStones.map(w => ({ l: `观天石 ${w.id}`, x: w.x, z: w.z }))];
            for (const o of near) {
                const d = Math.hypot(r.x - o.x, r.z - o.z);
                if (d < WAYSTONE_NPC_GAP_MIN) errors.push(`稀有素材点 ${r.id} 离${o.l} ${d.toFixed(1)} 米，小于 ${WAYSTONE_NPC_GAP_MIN} 米`);
            }
            for (const l of c.lairs) if (Math.hypot(r.x - l.x, r.z - l.z) <= l.radius) errors.push(`稀有素材点 ${r.id} 在首领 ${l.bossId} 的巢穴圈里`);
        }
        if (c.rarePoints.length) notes.push(`稀有素材点：${c.rarePoints.length} 个`);
        else notes.push("场景里还没有稀有素材点（4.3：等 IDE 生成 ResourcePoint.ts.meta 后跑 layout311 --write）");

        // ── 家园（4.5） ──
        const home = c.towns.find(t => t.id === HOME_TOWN_ID);
        if (home) {
            if (Math.abs(home.x - HOME_X) > 0.01 || Math.abs(home.z - HOME_Z) > 0.01 || home.radius !== HOME_RADIUS)
                errors.push(`家园在 (${home.x}, ${home.z}) 半径 ${home.radius}，data/Home 写的是 (${HOME_X}, ${HOME_Z}) 半径 ${HOME_RADIUS}`);
            const hp = placeOf(home.x, home.z);
            if (hp.place !== HOME_PLACE) errors.push(`家园在 ${hp.area}·${hp.place}，应在 ${HOME_PLACE}`);
            const open = openRatio(nav, home.x, home.z, home.radius);
            if (open < 1) errors.push(`家园圈内可走 ${(open * 100).toFixed(1)}%，应全部可走`);
            const r = home.radius;
            const overlap = (label: string, x: number, z: number, rr: number) => {
                const d = Math.hypot(x - home.x, z - home.z);
                if (d < r + rr) errors.push(`${label} 和家园重叠（离家园中心 ${d.toFixed(0)} 米）`);
            };
            for (const s of c.spots) overlap(`锁点 ${s.id}`, s.x, s.z, outerRadius(s));
            for (const l of c.lairs) overlap(`首领 ${l.bossId} 的巢穴`, l.x, l.z, l.radius);
            for (const s of c.spawns) overlap(`刷怪点 ${s.id}`, s.x, s.z, s.radius);
            for (const w of c.waystones) overlap(`风铃石 ${w.id}`, w.x, w.z, 0);
            for (const w of c.weatherStones) overlap(`观天石 ${w.id}`, w.x, w.z, 0);
            for (const p of c.rarePoints) overlap(`稀有素材点 ${p.id}`, p.x, p.z, p.radius);
            for (const t of c.towns) if (t !== home) overlap(`聚落 ${t.id}`, t.x, t.z, t.radius);
            for (const n of c.npcs) overlap(`NPC ${n.npcId}`, n.x, n.z, 0);
            for (const b of HOME_BUILDINGS) {
                const x = home.x + b.slot.x, z = home.z + b.slot.z;
                if (Math.hypot(b.slot.x, b.slot.z) + b.footprint / 2 > r) errors.push(`家园建筑 ${b.id} 的槽位超出家园圈`);
                const g = cellOf(x, z);
                if (!isWalkableKind(nav.kind(g.gx, g.gz))) errors.push(`家园建筑 ${b.id} 的槽位 (${g.gx}, ${g.gz}) 不可走`);
            }
            for (let i = 0; i < HOME_BUILDINGS.length; i++) for (let j = i + 1; j < HOME_BUILDINGS.length; j++) {
                const a = HOME_BUILDINGS[i].slot, b = HOME_BUILDINGS[j].slot, d = Math.hypot(a.x - b.x, a.z - b.z);
                if (d <= HOME_INTERACT_RANGE * 2) errors.push(`家园建筑 ${HOME_BUILDINGS[i].id} 和 ${HOME_BUILDINGS[j].id} 相距 ${d.toFixed(1)} 米，交互范围会重叠`);
            }
            notes.push(`家园：${hp.area}·${hp.place} (${home.x}, ${home.z}) 半径 ${r}，圈内可走 ${(open * 100).toFixed(1)}%，离出生点 ${Math.hypot(home.x - spawn.x, home.z - spawn.z).toFixed(0)} 米`);
        }
        // 家园印章不能盖掉道路、桥、水、山：盖章前圈内只能是自然地貌（和 Towns 的 STAMP_OVER 一致）
        if (home) {
            setChunkStamp(null);
            try {
                const raw = new NavGrid();
                const NATURAL = [Cell.Grass, Cell.Sand, Cell.Tree, Cell.Bush, Cell.Rock, Cell.Stump];
                let bad = 0;
                const r = home.radius;
                for (let gz = Math.floor((home.z - r) / CELL); gz <= Math.floor((home.z + r) / CELL); gz++) {
                    for (let gx = Math.floor((home.x - r) / CELL); gx <= Math.floor((home.x + r) / CELL); gx++) {
                        const cx = (gx + 0.5) * CELL - home.x, cz = (gz + 0.5) * CELL - home.z;
                        if (cx * cx + cz * cz > r * r) continue;
                        if (NATURAL.indexOf(raw.kind(gx, gz)) < 0) bad++;
                    }
                }
                if (bad > 0) errors.push(`家园圈内有 ${bad} 格不是自然地貌（道路、桥、水、山等），印章盖不掉或会压断道路`);
            } finally {
                setChunkStamp(stamps);
            }
        }

        // ── 从出生点不带能力走得到：NPC、巢穴、刷怪点（四邻接广度优先，窗口 = 全部摆放点的包围盒外扩 REACH_PAD 米） ──
        const pts: { label: string; x: number; z: number }[] = [
            ...c.npcs.map(n => ({ label: `NPC ${n.npcId}`, x: n.x, z: n.z })),
            ...c.lairs.filter(l => !lairSwims(l.bossId)).map(l => ({ label: `首领 ${l.bossId} 的巢穴`, x: l.x, z: l.z })),
            ...c.spawns.map(s => ({ label: `刷怪点 ${s.id}`, x: s.x, z: s.z })),
            ...c.waystones.map(w => ({ label: `风铃石 ${w.id}`, x: w.x, z: w.z })),
            ...c.weatherStones.map(w => ({ label: `观天石 ${w.id}`, x: w.x, z: w.z })),
            ...c.rarePoints.map(r => ({ label: `稀有素材点 ${r.id}`, x: r.x, z: r.z })),
            ...(home ? [{ label: "家园的落点", x: home.x + HOME_LANDING.x, z: home.z + HOME_LANDING.z }] : []),
        ];
        // 5.18：只有游过去才到的小地名（SWIM_REACH_PLACES）里的点按带着游泳检查，其余不带能力
        const swimPlace = (p: { x: number; z: number }) => SWIM_REACH_PLACES.indexOf(placeOf(p.x, p.z).place) >= 0;
        for (const label of unreachableFromSpawn(nav, spawn, pts.filter(p => !swimPlace(p)))) errors.push(`${label}：从出生点不带能力走不到`);
        const swimPts = pts.filter(swimPlace);
        if (swimPts.length) for (const label of unreachableFromSpawn(nav, spawn, swimPts, ABILITY_BITS.swim)) errors.push(`${label}：从出生点带着游泳也走不到`);
        // 水生首领的巢穴：带着游泳走得到就行（见 lairSwims）
        const swimLairs = c.lairs.filter(l => lairSwims(l.bossId)).map(l => ({ label: `首领 ${l.bossId} 的巢穴`, x: l.x, z: l.z }));
        if (swimLairs.length) for (const label of unreachableFromSpawn(nav, spawn, swimLairs, ABILITY_BITS.swim)) errors.push(`${label}：从出生点带着游泳也走不到`);
        // 5.18 验收第 2 项（设计 08 §17）：水生首领巢穴（湖心岛）不带游泳走不到；带游泳按灵息分段走得到
        // （每段连续的水 ≤ SWIM_SEGMENT_MAX_CELLS 格，上岸清零）。起点：出生点、家园落点
        const starts = [{ name: "出生点", x: spawn.x, z: spawn.z },
            ...(home ? [{ name: "家园", x: home.x + HOME_LANDING.x, z: home.z + HOME_LANDING.z }] : [])];
        for (const l of swimLairs) {
            for (const st of starts) {
                if (swimBudgetUnreachable(nav, st, [l], 0, SWIM_LAIR_PAD).length === 0) errors.push(`${l.label}：从${st.name}不带游泳也走得到（设计 08 §17 要先有游泳）`);
                const need = minSwimSegment(nav, st, l);
                if (need < 0 || need > SWIM_SEGMENT_MAX_CELLS) errors.push(`${l.label}：从${st.name}按灵息游不到（最长一段要 ${need < 0 ? "> 300" : need} 格，上限 ${SWIM_SEGMENT_MAX_CELLS} 格）`);
                notes.push(`${l.label}：从${st.name}不带游泳走不到；带游泳最长一段连续水 ${need} 格（${need * CELL} 米，上限 ${SWIM_SEGMENT_MAX_CELLS} 格 = 一口气 ${SWIM_FULL_METERS} 米的 ${SWIM_REST_BUDGET * 100}%）`);
            }
        }

        // ── 主线数量 ──
        const mugeWolves = c.spawns.filter(s => s.kind === "wolf" && placeOf(s.x, s.z).place === "牧歌坪").reduce((a, s) => a + s.count, 0);
        if (mugeWolves < refs.wolves) errors.push(`牧歌坪的狼刷怪点合计 ${mugeWolves} 只，main1 要杀 ${refs.wolves} 只`);
        notes.push(`牧歌坪的狼：${mugeWolves} 只（main1 要 ${refs.wolves} 只）`);
        const burner = c.lairs.find(l => l.bossId === "mapleBurner");
        if (burner && refs.bushes > 0) {
            const n = countKind(nav, burner.x, burner.z, BUSH_SEARCH_RADIUS, Cell.Bush);
            if (n < refs.bushes) errors.push(`晚枫亭巢穴周围 ${BUSH_SEARCH_RADIUS} 米内只有 ${n} 丛灌木，main2 要砍 ${refs.bushes} 丛`);
            notes.push(`晚枫亭巢穴周围 ${BUSH_SEARCH_RADIUS} 米内灌木 ${n} 丛（main2 要 ${refs.bushes} 丛）`);
        }
    } finally {
        setChunkStamp(null);
        setHeightHook(null);
    }
    return { errors, notes, content: c };
}

export const SCENE_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "Scene.ls");

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const r = checkLevel(readFileSync(SCENE_FILE, "utf8"));
    const c = r.content;
    console.log(`场景 assets/Scene.ls：聚落 ${c.towns.length}、NPC ${c.npcs.length}、巢穴 ${c.lairs.length}、锁点 ${c.spots.length}、刷怪点 ${c.spawns.length}、风铃石 ${c.waystones.length}、观天石 ${c.weatherStones.length}、稀有素材点 ${c.rarePoints.length}`);
    for (const n of r.notes) console.log(`  注：${n}`);
    for (const e of r.errors) console.log(`  错误：${e}`);
    console.log(`\n关卡摆放检查：错误 ${r.errors.length} 个`);
    if (r.errors.length) process.exitCode = 1;
}
