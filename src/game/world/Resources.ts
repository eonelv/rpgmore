/**
 * 资源点和采集（任务 4.3；设计 10 §2、§3、§8，07 §3.2、§4.1，12 §7）。
 *
 * 三类普通资源点由世界生成确定（generateResources，纯函数，hash2(格子, SEED)）：
 * - 草药：草地格，挨着树或灌木（林地边缘）的概率高、空旷草地的概率低。靠近按交互键采集。
 * - 矿脉：可走格，四邻接有岩石或山体（岩石旁）。不能放在岩石格上：world/Projectiles 的 blocked() 会让箭停在岩石格前。
 *   射中 ORE_HITS（3）次后出铜矿。矿脉作为"只给箭的目标"注册到 MonsterManager（addArrowTarget）：
 *   箭能射中，**不进自动瞄准**（MonsterManager.nearest 不看它），也不进命中反馈（reactorFor）。
 *   燃烧、反应这类附带伤害（HitInfo.elementStacks === 0）不算次数，只算箭的直接命中。
 * - 普通宝箱：每 6×6 块（384 米）的大块最多 1 个。靠近按交互键打开，掉金币、1 件绿或蓝装、素材（data/Drops 的 rollChest）。
 *   开过的宝箱不恢复（data/World 的 CHEST_RESPAWN_SECONDS = −1，理由见那里的注释）。
 * 只在 data/World 的 RESOURCE_AREAS 里的区域生成（阶段 4 是长风原、赤枫丘）。
 *
 * 稀有素材点来自场景（editor/ResourcePoint → RarePointInfo）：条件（天气、时段）满足时出现；条件结束后再留
 * RARE_LINGER_SECONDS（60 秒，帧 dt 累计）才消失；60 秒到时主角还站在它的半径里（正在采），等主角离开或采完才消失。
 *
 * 采集记录（Persistent，saveKey "resources"）：资源点 → 采集时的 GameClock.seconds（和 WorldEdits 一样用游戏时钟，
 * 休息跳过时间也算），RESOURCE_RESPAWN_SECONDS（600 秒 = 现实 10 分钟）后恢复。没有并进 WorldEdits："worldEdits" 的
 * 时间精度是游戏 1 小时（60 秒），而且只记格子类型改动；资源点不改格子，10 分钟的恢复要精确到秒。
 *
 * 采集量：基数（data/World 的 HERB_YIELD 等）× gatherMul（清晨 ×1.2；雨天、雷暴的草药 ×1.5），小数部分按确定性随机进位
 * （gatherYield），期望值正好等于基数 × 倍数。
 *
 * 画面：每 REFRESH_SECONDS 秒选出离主角最近的、没被采的资源点（上限按画质档位，data/World 的 RESOURCE_RENDER_CAPS），
 * 写进 views，由 world/ResourceRender 画。小地图不画资源点。
 *
 * 依赖：core、data、world（WorldGen、Areas、Noise）、同目录的 AreaLevel；跨 game 子目录只用结构接口
 * （ArrowTargetHost、MaterialSink 结构、掉落函数）。不依赖 Laya，可在 Node 里测试。
 */
import { registerReadout } from "../../core/Debug";
import type { Persistent } from "../../core/Save";
import { LOOT_SALT, DropResult, newDropResult, rollChest } from "../../data/Drops";
import { MATERIALS, materialDef } from "../../data/Materials";
import {
    CHEST_REGION_CHUNKS, CHEST_RESPAWN_SECONDS, CHEST_TRIES, DAWN_GATHER_MUL, GATHER_HOLD_SECONDS, HERB_EDGE_CHANCE, HERB_OPEN_CHANCE,
    HERB_YIELD, ORE_CHANCE, ORE_HITS, ORE_YIELD, RAIN_HERB_MUL, RARE_LINGER_SECONDS, RARE_YIELD, RESOURCE_AREAS, RESOURCE_BLOCK_CELLS,
    RESOURCE_INTERACT_RANGE, RESOURCE_RENDER_CAPS, RESOURCE_RESPAWN_SECONDS, RarePointInfo,
} from "../../data/World";
import type { HitInfo } from "../../world/Targets";
import { newPlaceInfo, placeAt } from "../../world/Areas";
import { hash2 } from "../../world/Noise";
import { CELL, CHUNK_CELLS, Cell, SEED, chunkKey } from "../../world/WorldConfig";
import { ChunkData, generateChunk, groundY } from "../../world/WorldGen";
import { areaLevelAt } from "./AreaLevel";

// ───────────────────────── 纯函数：位置生成 ─────────────────────────

/** 资源点的种类 */
export type ResourceKind = "herb" | "ore" | "chest";

/** 生成出来的一个普通资源点（只和世界生成有关，不含采集状态） */
export interface ResourceSpec {
    kind: ResourceKind;
    /** 全局格子坐标（资源点的唯一键） */
    gx: number;
    gz: number;
    /** 产出的素材 id（宝箱为空串：宝箱的素材在开箱时按区域选） */
    materialId: string;
    /** 所在区域名（RESOURCE_AREAS 的键） */
    area: string;
}

/** 位置生成用的 salt（SEED + 用途常量，和已有的用途不重复） */
const SALT_BLOCK = SEED + 4310, SALT_ROLL = SEED + 4311, SALT_CHEST = SEED + 4312, SALT_CHEST_CELL = SEED + 4313;
/** 采集量进位用的 salt */
const SALT_YIELD = SEED + 4314;

const place = newPlaceInfo();
/** 世界坐标处的区域名 */
function areaNameAt(x: number, z: number): string {
    return placeAt(x, z, place).areaName;
}

function isTreeLike(k: number): boolean { return k === Cell.Tree || k === Cell.Bush; }
function isRockLike(k: number): boolean { return k === Cell.Rock || k === Cell.Mountain; }
/** 资源点可以放的地面（草地、沙地；不放在道路、桥、树桩上） */
function isOpenGround(k: number): boolean { return k === Cell.Grass || k === Cell.Sand; }

/** 块内 (lx, lz) 的 8 邻接里有没有满足 pred 的格子（调用方保证不在块边上） */
function near8(k: Uint8Array, lx: number, lz: number, pred: (kind: number) => boolean): boolean {
    const N = CHUNK_CELLS;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && pred(k[(lz + dz) * N + lx + dx])) return true;
    }
    return false;
}
/** 4 邻接 */
function near4(k: Uint8Array, lx: number, lz: number, pred: (kind: number) => boolean): boolean {
    const N = CHUNK_CELLS, i = lz * N + lx;
    return pred(k[i - 1]) || pred(k[i + 1]) || pred(k[i - N]) || pred(k[i + N]);
}
/** 4 邻接全部可走（宝箱四面都能走到） */
function open4(k: Uint8Array, lx: number, lz: number): boolean {
    const N = CHUNK_CELLS, i = lz * N + lx;
    return isOpenGround(k[i - 1]) && isOpenGround(k[i + 1]) && isOpenGround(k[i - N]) && isOpenGround(k[i + N]);
}

/**
 * 一个块里的普通资源点（纯函数：同一个 data 永远得到同样的结果，写进 out 并返回 out，先清空）。
 * data 应该是世界生成的原始块（generateChunk，含聚落、锁点印章），不是 NavGrid 里叠了改动的块：
 * 资源点的位置只看生成时的地形，砍树、烧灌木不会让它挪位置。
 * - 草药、矿脉：块切成 RESOURCE_BLOCK_CELLS × RESOURCE_BLOCK_CELLS 的小块，每个小块用 hash2 选一个格子判定；
 *   块边上的格子不用（邻接判断不跨块）。
 * - 宝箱：每 CHEST_REGION_CHUNKS × CHEST_REGION_CHUNKS 块的大块用 hash2 选一个块，在里面试 CHEST_TRIES 个格子。
 * 所在区域不在 RESOURCE_AREAS 里的点不要。
 */
export function generateResources(data: ChunkData, out: ResourceSpec[] = []): ResourceSpec[] {
    out.length = 0;
    const N = CHUNK_CELLS, B = RESOURCE_BLOCK_CELLS, k = data.kinds;
    const gx0 = data.cx * N, gz0 = data.cz * N;
    // 宝箱：这个块是不是所在大块选中的块
    let chestI = -1;
    const R = CHEST_REGION_CHUNKS;
    const rx = Math.floor(data.cx / R), rz = Math.floor(data.cz / R);
    const pick = Math.floor(hash2(rx, rz, SALT_CHEST) * R * R);
    if (rx * R + (pick % R) === data.cx && rz * R + Math.floor(pick / R) === data.cz) {
        for (let t = 0; t < CHEST_TRIES; t++) {
            const lx = 1 + Math.floor(hash2(data.cx * 16 + t, data.cz, SALT_CHEST_CELL) * (N - 2));
            const lz = 1 + Math.floor(hash2(data.cx, data.cz * 16 + t, SALT_CHEST_CELL) * (N - 2));
            const i = lz * N + lx;
            if (!isOpenGround(k[i]) || !open4(k, lx, lz)) continue;
            const gx = gx0 + lx, gz = gz0 + lz;
            const area = areaNameAt((gx + 0.5) * CELL, (gz + 0.5) * CELL);
            if (!RESOURCE_AREAS[area]) break;
            chestI = i;
            out.push({ kind: "chest", gx, gz, materialId: "", area });
            break;
        }
    }
    for (let bz = 0; bz < N / B; bz++) {
        for (let bx = 0; bx < N / B; bx++) {
            const h = hash2(gx0 / B + bx, gz0 / B + bz, SALT_BLOCK);
            const lx = bx * B + Math.floor(h * B), lz = bz * B + Math.floor(((h * B) % 1) * B);
            if (lx === 0 || lz === 0 || lx === N - 1 || lz === N - 1) continue;
            const i = lz * N + lx;
            if (i === chestI || !isOpenGround(k[i])) continue;
            const gx = gx0 + lx, gz = gz0 + lz;
            const r = hash2(gx, gz, SALT_ROLL);
            let kind: ResourceKind | null = null;
            if (near4(k, lx, lz, isRockLike)) { if (r < ORE_CHANCE) kind = "ore"; }
            else if (k[i] === Cell.Grass) {
                if (r < (near8(k, lx, lz, isTreeLike) ? HERB_EDGE_CHANCE : HERB_OPEN_CHANCE)) kind = "herb";
            }
            if (!kind) continue;
            const area = areaNameAt((gx + 0.5) * CELL, (gz + 0.5) * CELL);
            const a = RESOURCE_AREAS[area];
            if (!a) continue;
            out.push({ kind, gx, gz, materialId: kind === "herb" ? a.herb : a.ore, area });
        }
    }
    return out;
}

/** 资源点的唯一键（全局格子坐标），存档和 Map 用。|gx|、|gz| < 2^20 */
export function resourceKey(gx: number, gz: number): number {
    return (gx + 1048576) * 2097152 + (gz + 1048576);
}

// ───────────────────────── 纯函数：采集量、交互优先级、稀有点条件 ─────────────────────────

/** 采集的种类（宝箱不是采集，不吃倍数） */
export type GatherKind = "herb" | "ore" | "rare";

/**
 * 采集量倍数（纯函数）：清晨（phase "dawn"）×DAWN_GATHER_MUL（设计 07 §3.2）；
 * 草药在雨天（"rain"，雷暴 "storm" 也有雨，按雨算）×RAIN_HERB_MUL（设计 07 §4.1）。两者相乘。
 */
export function gatherMul(kind: GatherKind, phase: string, weather: string): number {
    let m = 1;
    if (phase === "dawn") m *= DAWN_GATHER_MUL;
    if (kind === "herb" && (weather === "rain" || weather === "storm")) m *= RAIN_HERB_MUL;
    return m;
}

/**
 * 一次采集得到几个（纯函数）：base × gatherMul，整数部分必得，小数部分是再多 1 个的概率（r ∈ [0,1)）。
 * 例：草药 2 个、清晨 → 2.4，r < 0.4 时 3 个，否则 2 个，期望 2.4。
 */
export function gatherYield(kind: GatherKind, base: number, phase: string, weather: string, r: number): number {
    const v = base * gatherMul(kind, phase, weather);
    const whole = Math.floor(v + 1e-9);
    return whole + (r < v - whole - 1e-9 ? 1 : 0);
}

/** 交互键这一下做什么（4.3 的完整顺序） */
/** 4.4 加了 "fish"（钓鱼：开始抛竿，或者钓鱼进行中的收线） */
export type InteractAction = "none" | "talk" | "waystone" | "weatherStone" | "resource" | "fish" | "chop";

/** interactPriority 的输入 */
export interface InteractNear {
    dialogOpen: boolean;
    nearNpc: boolean;
    nearWaystone: boolean;
    nearWeatherStone: boolean;
    nearResource: boolean;
    /** 4.4：站在能钓鱼的水边（game/world/Fishing 的 canStart）；不传 = false */
    nearWater?: boolean;
    /** 4.4：钓鱼进行中（Fishing.active）：交互键只给钓鱼用；不传 = false */
    fishing?: boolean;
}

/**
 * 交互键的优先级（纯函数）：对话开着 → 什么都不做；NPC > 风铃石 > 观天石 > 资源点（草药、宝箱、稀有素材）> 钓鱼（水边，4.4）> 砍树。
 * 钓鱼进行中（fishing）时除了对话开着，一律返回 "fish"。nearWater、fishing 不传时返回值和 4.3 一样。
 * game/explore/Waystones 的 interactTarget 只认识 NPC、风铃石、砍树（加了可选的 nearResource），观天石由组装根另判，
 * 所以完整顺序写在这里，组装根按它接（见 docs/进度/4.3.md 集成说明）。
 */
export function interactPriority(n: InteractNear): InteractAction {
    if (n.dialogOpen) return "none";
    // 4.4：钓鱼进行中，交互键只给钓鱼用（按下收线、按住拉线），旁边有 NPC、草药也不抢
    if (n.fishing) return "fish";
    if (n.nearNpc) return "talk";
    if (n.nearWaystone) return "waystone";
    if (n.nearWeatherStone) return "weatherStone";
    if (n.nearResource) return "resource";
    // 4.4：水边，排在资源点之后、砍树之前
    if (n.nearWater) return "fish";
    return "chop";
}

/** 稀有素材点的条件满不满足（纯函数）：weather、period 为空串表示不限，两项都要满足 */
export function rareConditionMet(p: Pick<RarePointInfo, "weather" | "period">, weather: string, phase: string): boolean {
    return (!p.weather || p.weather === weather) && (!p.period || p.period === phase);
}

// ───────────────────────── 运行时 ─────────────────────────

/** 游戏时钟（core/GameClock 满足） */
export interface ResourceClock {
    readonly seconds: number;
    readonly phase: string;
}

/**
 * 只给箭的目标（结构上满足 world/Targets 的 ArrowTarget 和 game/combat/Status 的 StatusTarget）。
 * MonsterManager.addArrowTarget 收它，箭打中时调 onArrowHit
 */
export interface OreTarget {
    readonly kind: string;
    readonly id: number;
    readonly pos: { x: number; z: number };
    readonly centerY: number;
    readonly hitRadius: number;
    readonly def: { readonly size: number };
    readonly dead: boolean;
    onArrowHit(amount: number, hit?: HitInfo): void;
}

/** 收矿脉箭靶的一方（game/actors/MonsterManager 满足）：箭能射中，不进自动瞄准 */
export interface ArrowTargetHost {
    addArrowTarget(t: OreTarget): void;
    removeArrowTarget(t: OreTarget): void;
}

/** 收素材（game/items/Inventory 满足）：返回因为满了丢掉的数量 */
export interface ResourceMaterialSink {
    addMaterial(id: string, n: number): number;
}

/** 构造参数 */
export interface ResourceOptions {
    clock: ResourceClock;
    /** 收素材的背包 */
    materials: ResourceMaterialSink;
    /** (x, z) 处现在的天气 id（游戏里是 WeatherState.current，含 DEBUG 强制天气）；不给按晴 */
    weatherAt?: (x: number, z: number) => string;
    /** 矿脉箭靶的宿主；不给时矿脉打不了（测试可以不给） */
    arrows?: ArrowTargetHost | null;
    /** 宝箱掉落（游戏里是 Loot.dropResult，金币、装备、素材从宝箱弹出来再拾取）；不给时宝箱开了什么都不掉 */
    drop?: (r: Readonly<DropResult>, x: number, z: number) => void;
    /** 玩家等级（宝箱的等级差规则）；不给按区域等级 */
    playerLevel?: () => number;
    /** 稀有素材点（editor/ResourceCollector） */
    rarePoints?: readonly RarePointInfo[];
    /**
     * 不生成资源点的地方（游戏里是聚落圈和锁点印章的外圈，4.3 复核必须修改 2）：返回 true 的格子中心跳过。
     * 不给时不排除。只在块加载时查，不进帧循环
     */
    exclude?: (x: number, z: number) => boolean;
    /** 块的原始数据（默认 generateChunk）。测试可以换成小地图 */
    baseChunk?: (cx: number, cz: number) => ChunkData;
    /** 注册 DEBUG 读数（测试里关掉） */
    debug?: boolean;
}

/** 一个运行时的普通资源点（块加载时建，块卸载时丢） */
export interface ResourceNode extends ResourceSpec {
    readonly key: number;
    /** 格子中心（米） */
    readonly x: number;
    readonly z: number;
    readonly y: number;
    /** 矿脉的箭靶（其他种类为 null） */
    readonly ore: OreNodeTarget | null;
}

/** 画面要画的一项（world/ResourceRender 读） */
export interface ResourceViewItem {
    /** "herb" | "ore" | "chest" | "rare" */
    kind: string;
    /** 稀有素材的素材 id（其他种类为空串，画面按它挑颜色） */
    materialId: string;
    x: number;
    y: number;
    z: number;
    /** 绕 y 轴的朝向（度），按格子哈希固定 */
    rot: number;
    /** 唯一键（画面按它判断是不是同一个，可以不读） */
    key: number;
}

/** 稀有素材点的运行时状态 */
interface RareState {
    info: RarePointInfo;
    /** 现在看得见（出现了、没被采） */
    visible: boolean;
    /** 条件结束后还剩多少秒消失（< 0 = 条件满足中或已消失） */
    linger: number;
    y: number;
}

/** 存档内容 */
export interface ResourcesSave {
    v: number;
    /** 普通资源点：[gx, gz, 采集时的 GameClock.seconds（整数）, ...] 扁平数组 */
    n: number[];
    /** 开过的宝箱：[gx, gz, ...]（不恢复，CHEST_RESPAWN_SECONDS = −1 时） */
    c: number[];
    /** 稀有素材点：[[id, 采集时间], ...] */
    r: [string, number][];
}

const FORMAT = 1;
/** 选画面、箭靶的间隔（秒，真实 dt 累计） */
const REFRESH_SECONDS = 0.2;
/** 画面的范围（米）：超出的不画 */
const VIEW_RADIUS = 72;
/** 矿脉注册成箭靶的范围（米）和上限（个） */
const ORE_TARGET_RADIUS = 40;
const ORE_TARGET_MAX = 12;
/** 矿脉箭靶 id 的起点：怪物从 1 开始自增，首领从 2^30 开始（data/Bosses 的 BOSS_ID_BASE），矿脉用 2^29 起 */
export const ORE_ID_BASE = 1 << 29;
/** 过期记录的清理间隔（秒，真实 dt 累计） */
const PRUNE_SECONDS = 10;
/** 画面项上限（最高档） */
const VIEW_MAX = Math.max(RESOURCE_RENDER_CAPS.high, RESOURCE_RENDER_CAPS.mid, RESOURCE_RENDER_CAPS.low);
/** 矿脉箭靶的命中半径和中心高度（米） */
const ORE_HIT_RADIUS = 0.9, ORE_CENTER_Y = 0.55;

/** 矿脉的箭靶：每个矿脉节点一个（块加载时建） */
export class OreNodeTarget implements OreTarget {
    readonly kind = "resource_ore";
    readonly pos: { x: number; z: number };
    readonly centerY: number;
    readonly hitRadius = ORE_HIT_RADIUS;
    readonly def = { size: 1 };
    /** 已经出矿（或节点被丢弃）：箭不再追它 */
    dead = false;
    /** 这一轮已经射中的次数 */
    hits = 0;
    /** 已经注册在宿主那里 */
    registered = false;
    constructor(readonly id: number, x: number, z: number, y: number, private owner: Resources, readonly key: number) {
        this.pos = { x, z };
        this.centerY = y + ORE_CENTER_Y;
    }
    onArrowHit(_amount: number, hit?: HitInfo) {
        // 燃烧跳伤、反应伤害（elementStacks = 0）不算次数
        if (this.dead || (hit && hit.elementStacks === 0)) return;
        this.hits++;
        this.owner.oreHit(this);
    }
}

export class Resources implements Persistent<ResourcesSave> {
    readonly saveKey = "resources";
    /** 采集回调：素材进了背包（组装根在这里 emit itemGained{source:"gather"}、出拾取提示）。lost = 背包满丢掉的数量 */
    onGathered: ((materialId: string, count: number, lost: number, kind: GatherKind, x: number, z: number) => void) | null = null;
    /** 开了一个宝箱（组装根可以出提示、音效） */
    onChestOpened: ((x: number, z: number) => void) | null = null;
    /** 矿脉被射中（还没出矿）：hits 是已经射中的次数（组装根可以出火花、提示 "1/3"） */
    onOreHit: ((x: number, z: number, hits: number) => void) | null = null;
    /** 稀有素材点出现 / 消失（组装根可以出提示） */
    onRareChanged: ((id: string, materialId: string, visible: boolean) => void) | null = null;

    /** 画面要画的项（前 viewCount 项有效；预分配，帧循环里不 new） */
    readonly views: ResourceViewItem[] = [];
    viewCount = 0;
    /** 画质档位（"high" | "mid" | "low"），由组装根设成 core/Quality 的 tier；决定 views 的上限 */
    tier: "high" | "mid" | "low" = "high";

    private clock: ResourceClock;
    private materials: ResourceMaterialSink;
    private weatherAt: (x: number, z: number) => string;
    private arrows: ArrowTargetHost | null;
    private drop: ((r: Readonly<DropResult>, x: number, z: number) => void) | null;
    private playerLevel: (() => number) | null;
    private baseChunk: (cx: number, cz: number) => ChunkData;
    /** 加载着的块的资源点：chunkKey → 节点 */
    private chunks = new Map<number, ResourceNode[]>();
    /** 同一批节点的扁平列表（每块一项，遍历用，不用 Map 迭代器） */
    private lists: ResourceNode[][] = [];
    /** 资源点键 → 节点（加载着的） */
    private byKey = new Map<number, ResourceNode>();
    /** 等着生成资源点的块（chunkKey）：生成原始块约 3 毫秒，每帧最多做 1 块 */
    private pending: number[] = [];
    /** nearestInteractable 的结果（复用，帧循环里不 new） */
    private near: { kind: "herb" | "chest" | "rare"; node: ResourceNode | null; rare: RarePointInfo | null } = { kind: "herb", node: null, rare: null };
    /** 普通资源点的采集时间：resourceKey → GameClock.seconds */
    private harvested = new Map<number, number>();
    /** 开过的宝箱 */
    private opened = new Set<number>();
    /** 稀有素材点 */
    private rares: RareState[] = [];
    /** 稀有素材点的采集时间：id → GameClock.seconds */
    private rareHarvested = new Map<string, number>();
    private nextOreId = ORE_ID_BASE;
    private acc = REFRESH_SECONDS;
    private pruneAcc = 0;
    /** 采集后占住交互键的剩余时间（秒） */
    private holdLeft = 0;
    /** prune 的回调（预先绑定，不每次新建闭包） */
    private pruneNow = 0;
    private pruneFn = (t: number, k: number) => { if (this.pruneNow - t >= RESOURCE_RESPAWN_SECONDS) this.harvested.delete(k); };
    private pruneRareFn = (t: number, k: string) => { if (this.pruneNow - t >= RESOURCE_RESPAWN_SECONDS) this.rareHarvested.delete(k); };
    /** 选画面用的距离（和 views 一一对应） */
    private viewD: number[] = [];
    /** 本轮要注册成箭靶的矿脉（预分配） */
    private oreWant: OreNodeTarget[] = [];
    private oreWantD: number[] = [];
    /** 已注册的矿脉 */
    private oreLive: OreNodeTarget[] = [];
    private specs: ResourceSpec[] = [];
    private dropOut = newDropResult();
    private unregister: () => void = () => { };

    private readonly exclude: ((x: number, z: number) => boolean) | null;
    constructor(o: ResourceOptions) {
        this.exclude = o.exclude ?? null;
        this.clock = o.clock;
        this.materials = o.materials;
        this.weatherAt = o.weatherAt ?? (() => "clear");
        this.arrows = o.arrows ?? null;
        this.drop = o.drop ?? null;
        this.playerLevel = o.playerLevel ?? null;
        this.baseChunk = o.baseChunk ?? generateChunk;
        for (const info of o.rarePoints ?? []) {
            const d = materialDef(info.materialId);
            if (!d) { console.warn(`[Resources] 稀有素材点 ${info.id} 的素材 "${info.materialId}" 不在素材表里，忽略`); continue; }
            this.rares.push({ info, visible: false, linger: -1, y: groundY(info.x, info.z) });
        }
        for (let i = 0; i < VIEW_MAX; i++) {
            this.views.push({ kind: "", materialId: "", x: 0, y: 0, z: 0, rot: 0, key: 0 });
            this.viewD.push(0);
        }
        if (o.debug !== false) this.unregister = registerReadout("资源点", () => this.describe());
    }

    destroy() {
        for (const t of this.oreLive) this.unregisterOre(t);
        this.oreLive.length = 0;
        this.unregister();
    }

    // ───────── 块 ─────────

    /**
     * 块加载时调用（组装根接 ChunkManager.onChunkLoaded）：排进队列，update 里每帧最多生成 1 块
     * （要重新生成原始块数据，约 3 毫秒）。立即生成用 loadChunkNow
     */
    loadChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        if (this.chunks.has(key) || this.pending.indexOf(key) >= 0) return;
        this.pending.push(key);
    }

    /** 立即生成一块的资源点（测试、读档后的预热） */
    loadChunkNow(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        const pi = this.pending.indexOf(key);
        if (pi >= 0) this.pending.splice(pi, 1);
        if (this.chunks.has(key)) return;
        const specs = generateResources(this.baseChunk(cx, cz), this.specs);
        const list: ResourceNode[] = [];
        for (const s of specs) {
            const x = (s.gx + 0.5) * CELL, z = (s.gz + 0.5) * CELL;
            if (this.exclude && this.exclude(x, z)) continue;
            const y = groundY(x, z);
            const k = resourceKey(s.gx, s.gz);
            const ore = s.kind === "ore" ? new OreNodeTarget(this.nextOreId++, x, z, y, this, k) : null;
            const n: ResourceNode = { kind: s.kind, gx: s.gx, gz: s.gz, materialId: s.materialId, area: s.area, key: k, x, z, y, ore };
            if (ore) ore.dead = !this.available(n);
            list.push(n);
            this.byKey.set(k, n);
        }
        this.chunks.set(key, list);
        this.lists.push(list);
        this.acc = REFRESH_SECONDS;   // 下一帧重新选画面
    }

    /** 块卸载时调用（组装根接 ChunkManager.onChunkUnloaded）：丢掉这一块的资源点（采集记录保留） */
    unloadChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        const pi = this.pending.indexOf(key);
        if (pi >= 0) this.pending.splice(pi, 1);
        const list = this.chunks.get(key);
        if (!list) return;
        for (const n of list) if (n.ore) {
            n.ore.dead = true;
            if (n.ore.registered) this.unregisterOre(n.ore);
            const i = this.oreLive.indexOf(n.ore);
            if (i >= 0) this.oreLive.splice(i, 1);
        }
        for (const n of list) this.byKey.delete(n.key);
        this.chunks.delete(key);
        const li = this.lists.indexOf(list);
        if (li >= 0) this.lists.splice(li, 1);
        this.acc = REFRESH_SECONDS;
    }

    /** 加载着的资源点（测试、DEBUG） */
    nodes(): ResourceNode[] {
        const out: ResourceNode[] = [];
        for (const l of this.lists) for (const n of l) out.push(n);
        return out;
    }

    // ───────── 状态 ─────────

    /** 普通资源点现在能不能采（没采过、或者采过已经恢复） */
    available(n: Pick<ResourceNode, "kind" | "key">): boolean {
        if (n.kind === "chest" && CHEST_RESPAWN_SECONDS < 0) return !this.opened.has(n.key);
        const t = this.harvested.get(n.key);
        if (t === undefined) return true;
        const respawn = n.kind === "chest" ? CHEST_RESPAWN_SECONDS : RESOURCE_RESPAWN_SECONDS;
        return this.clock.seconds - t >= respawn;
    }

    /** 稀有素材点现在看不看得见 */
    rareVisible(id: string): boolean {
        const s = this.rares.find(r => r.info.id === id);
        return !!s && s.visible;
    }

    /** 稀有素材点被采过、还没恢复 */
    private rareHarvestedNow(id: string): boolean {
        const t = this.rareHarvested.get(id);
        return t !== undefined && this.clock.seconds - t < RESOURCE_RESPAWN_SECONDS;
    }

    /** 采集后占住交互键中（按住交互键时不会紧接着砍旁边的树） */
    get holding(): boolean {
        return this.holdLeft > 0;
    }

    // ───────── 每帧 ─────────

    /**
     * 每帧调用：dt 用玩法 dt（暂停时为 0，稀有素材点的 60 秒不走），主角位置 (px, pz)。
     * 稀有素材点每帧判断条件；画面和矿脉箭靶每 REFRESH_SECONDS 秒重选一次
     */
    update(dt: number, px: number, pz: number) {
        if (this.pending.length > 0) {
            const key = this.pending[0];
            this.loadChunkNow(Math.floor(key / 65536) - 32768, (key % 65536) - 32768);
        }
        if (this.holdLeft > 0) this.holdLeft -= dt;
        this.updateRares(dt, px, pz);
        this.acc += dt;
        if (this.acc >= REFRESH_SECONDS) {
            this.acc = 0;
            this.refresh(px, pz);
        }
        this.pruneAcc += dt;
        if (this.pruneAcc >= PRUNE_SECONDS) { this.pruneAcc = 0; this.prune(); }
    }

    private updateRares(dt: number, px: number, pz: number) {
        const phase = this.clock.phase;
        for (const s of this.rares) {
            const p = s.info;
            const met = rareConditionMet(p, this.weatherAt(p.x, p.z), phase) && !this.rareHarvestedNow(p.id);
            if (met) {
                s.linger = -1;
                if (!s.visible) this.setRare(s, true);
                continue;
            }
            if (!s.visible) continue;
            if (this.rareHarvestedNow(p.id)) { this.setRare(s, false); continue; }
            // 条件结束：开始（或继续）倒计时
            if (s.linger < 0) s.linger = RARE_LINGER_SECONDS;
            s.linger -= dt;
            if (s.linger > 0) continue;
            s.linger = 0;
            // 时间到了，主角还在半径里（正在采）：等他离开或采完
            const dx = px - p.x, dz = pz - p.z;
            if (dx * dx + dz * dz <= p.radius * p.radius) continue;
            s.linger = -1;
            this.setRare(s, false);
        }
    }

    private setRare(s: RareState, on: boolean) {
        s.visible = on;
        this.acc = REFRESH_SECONDS;
        if (this.onRareChanged) this.onRareChanged(s.info.id, s.info.materialId, on);
    }

    /** 选画面（最近的 cap 个）和矿脉箭靶（ORE_TARGET_RADIUS 内最近的 ORE_TARGET_MAX 个） */
    private refresh(px: number, pz: number) {
        const cap = RESOURCE_RENDER_CAPS[this.tier] ?? RESOURCE_RENDER_CAPS.high;
        this.viewCount = 0;
        const want = this.oreWant, wantD = this.oreWantD;
        want.length = 0; wantD.length = 0;
        const v2 = VIEW_RADIUS * VIEW_RADIUS, o2 = ORE_TARGET_RADIUS * ORE_TARGET_RADIUS;
        for (const s of this.rares) {
            if (!s.visible) continue;
            const d = (s.info.x - px) ** 2 + (s.info.z - pz) ** 2;
            if (d <= v2) this.offerView("rare", s.info.materialId, s.info.x, s.y, s.info.z, 0, -1 - this.rares.indexOf(s), d, cap);
        }
        for (const list of this.lists) {
            for (const n of list) {
                const d = (n.x - px) ** 2 + (n.z - pz) ** 2;
                if (d > v2) continue;
                if (!this.available(n)) continue;
                this.offerView(n.kind, "", n.x, n.y, n.z, hash2(n.gx, n.gz, SALT_ROLL) * 360, n.key, d, cap);
                if (n.ore && d <= o2) this.offerOre(n.ore, d);
            }
        }
        // 箭靶：不在 want 里的注销，新的注册
        for (let i = this.oreLive.length - 1; i >= 0; i--) {
            const t = this.oreLive[i];
            if (want.indexOf(t) < 0) { this.unregisterOre(t); this.oreLive.splice(i, 1); }
        }
        for (const t of want) {
            if (t.registered) continue;
            t.dead = false;
            if (this.arrows) { this.arrows.addArrowTarget(t); t.registered = true; this.oreLive.push(t); }
        }
    }

    /** 按距离插进 views（保持前 cap 个最近的，插入排序） */
    private offerView(kind: string, mat: string, x: number, y: number, z: number, rot: number, key: number, d: number, cap: number) {
        const V = this.views, D = this.viewD;
        let j = this.viewCount;
        if (j >= cap) { if (d >= D[cap - 1]) return; j = cap - 1; }
        else this.viewCount++;
        // 往前挪：把比 d 远的往后推一格（推出去的最后一项丢掉）
        const tmp = V[j];
        while (j > 0 && D[j - 1] > d) { V[j] = V[j - 1]; D[j] = D[j - 1]; j--; }
        V[j] = tmp;
        D[j] = d;
        tmp.kind = kind; tmp.materialId = mat; tmp.x = x; tmp.y = y; tmp.z = z; tmp.rot = rot; tmp.key = key;
    }

    private offerOre(t: OreNodeTarget, d: number) {
        const W = this.oreWant, D = this.oreWantD;
        let j = W.length;
        if (j >= ORE_TARGET_MAX) { if (d >= D[j - 1]) return; j--; W[j] = t; D[j] = d; }
        else { W.push(t); D.push(d); }
        while (j > 0 && D[j - 1] > d) { W[j] = W[j - 1]; D[j] = D[j - 1]; W[j - 1] = t; D[j - 1] = d; j--; }
    }

    private unregisterOre(t: OreNodeTarget) {
        if (t.registered && this.arrows) this.arrows.removeArrowTarget(t);
        t.registered = false;
        t.hits = 0;
        // 注销后算死亡：身上还挂着的燃烧、扩散不会再打到它（4.3 复核必须修改 1：否则 MonsterManager.damage 会把它当怪物调 hurt）
        t.dead = true;
    }

    /** 清掉已经恢复的采集记录（不影响结果，只让存档和 Map 不越来越大） */
    private prune() {
        this.pruneNow = this.clock.seconds;
        this.harvested.forEach(this.pruneFn);
        this.rareHarvested.forEach(this.pruneRareFn);
    }

    // ───────── 交互 ─────────

    /** (px, pz) 附近能按交互键采的东西（草药、宝箱、看得见的稀有素材点）；没有返回 null。矿脉不能按键采。返回的对象复用，下次调用前读完 */
    nearestInteractable(px: number, pz: number): { kind: "herb" | "chest" | "rare"; node: ResourceNode | null; rare: RarePointInfo | null } | null {
        let bestD = Infinity, node: ResourceNode | null = null, rare: RarePointInfo | null = null;
        for (const s of this.rares) {
            if (!s.visible) continue;
            const d = (s.info.x - px) ** 2 + (s.info.z - pz) ** 2;
            if (d <= s.info.radius * s.info.radius && d < bestD) { bestD = d; rare = s.info; }
        }
        const r2 = RESOURCE_INTERACT_RANGE * RESOURCE_INTERACT_RANGE;
        const cx = Math.floor(px / (CELL * CHUNK_CELLS)), cz = Math.floor(pz / (CELL * CHUNK_CELLS));
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            const list = this.chunks.get(chunkKey(cx + dx, cz + dz));
            if (!list) continue;
            for (const n of list) {
                if (n.kind === "ore") continue;
                const d = (n.x - px) ** 2 + (n.z - pz) ** 2;
                if (d > r2 || d >= bestD || !this.available(n)) continue;
                bestD = d; node = n; rare = null;
            }
        }
        const o = this.near;
        if (rare) { o.kind = "rare"; o.node = null; o.rare = rare; return o; }
        if (node) { o.kind = node.kind as "herb" | "chest"; o.node = node; o.rare = null; return o; }
        return null;
    }

    /** 附近有没有能按交互键采的东西（交互优先级的 nearResource 用；采集后占住交互键的那一小段也算） */
    canInteract(px: number, pz: number): boolean {
        return this.holding || this.nearestInteractable(px, pz) !== null;
    }

    /**
     * 按交互键（组装根在 interactPriority 返回 "resource" 时调用）：采最近的草药、稀有素材，或打开宝箱。
     * 返回 true = 这一下用掉了（采到了，或者在占住交互键的时间里）
     */
    interact(px: number, pz: number): boolean {
        const t = this.nearestInteractable(px, pz);
        if (!t) return this.holding;
        this.holdLeft = GATHER_HOLD_SECONDS;
        const now = this.clock.seconds;
        if (t.rare) {
            const p = t.rare;
            this.rareHarvested.set(p.id, now);
            this.give(p.materialId, gatherYield("rare", RARE_YIELD, this.clock.phase, this.weatherAt(p.x, p.z), hash2(hashStr(p.id), Math.floor(now), SALT_YIELD)), "rare", p.x, p.z);
            const s = this.rares.find(r => r.info === p);
            if (s) { s.linger = -1; this.setRare(s, false); }
            return true;
        }
        const n = t.node!;
        if (n.kind === "chest") { this.openChest(n); return true; }
        this.harvested.set(n.key, now);
        this.acc = REFRESH_SECONDS;
        this.give(n.materialId, gatherYield("herb", HERB_YIELD, this.clock.phase, this.weatherAt(n.x, n.z), hash2(n.gx, n.gz + Math.floor(now), SALT_YIELD)), "herb", n.x, n.z);
        return true;
    }

    private openChest(n: ResourceNode) {
        if (CHEST_RESPAWN_SECONDS < 0) this.opened.add(n.key);
        else this.harvested.set(n.key, this.clock.seconds);
        this.acc = REFRESH_SECONDS;
        const a = RESOURCE_AREAS[n.area];
        const level = areaLevelAt(n.x, n.z);
        const ctx = this.playerLevel ? { playerLevel: this.playerLevel() } : undefined;
        rollChest(level, n.gx, n.gz, SEED + LOOT_SALT, a ? a.chestMats : [], this.dropOut, ctx);
        if (this.drop) this.drop(this.dropOut, n.x, n.z);
        if (this.onChestOpened) this.onChestOpened(n.x, n.z);
    }

    /** 矿脉被箭射中（OreNodeTarget 调）：满 ORE_HITS 次出矿 */
    oreHit(t: OreNodeTarget) {
        if (t.hits < ORE_HITS) { if (this.onOreHit) this.onOreHit(t.pos.x, t.pos.z, t.hits); return; }
        const n = this.byKey.get(t.key) ?? null;
        t.dead = true;
        this.harvested.set(t.key, this.clock.seconds);
        this.acc = REFRESH_SECONDS;
        if (!n) return;
        this.give(n.materialId, gatherYield("ore", ORE_YIELD, this.clock.phase, this.weatherAt(n.x, n.z), hash2(n.gx, n.gz + Math.floor(this.clock.seconds), SALT_YIELD)), "ore", n.x, n.z);
    }

    private give(id: string, count: number, kind: GatherKind, x: number, z: number) {
        if (count <= 0 || !MATERIALS[id]) return;
        const lost = this.materials.addMaterial(id, count);
        if (this.onGathered) this.onGathered(id, count - lost, lost, kind, x, z);
    }

    // ───────── 存档 ─────────

    serialize(): ResourcesSave {
        this.prune();
        const n: number[] = [];
        this.harvested.forEach((t, k) => {
            const gx = Math.floor(k / 2097152) - 1048576, gz = (k % 2097152) - 1048576;
            n.push(gx, gz, Math.floor(t));
        });
        const c: number[] = [];
        this.opened.forEach(k => c.push(Math.floor(k / 2097152) - 1048576, (k % 2097152) - 1048576));
        const r: [string, number][] = [];
        this.rareHarvested.forEach((t, id) => r.push([id, Math.floor(t)]));
        return { v: FORMAT, n, c, r };
    }

    deserialize(data: ResourcesSave | undefined): void {
        this.harvested.clear();
        this.opened.clear();
        this.rareHarvested.clear();
        this.acc = REFRESH_SECONDS;
        if (!data || typeof data !== "object") return;
        const int = (v: unknown) => typeof v === "number" && Number.isInteger(v) && Math.abs(v) < 1048576;
        const time = (v: unknown) => typeof v === "number" && isFinite(v);
        if (Array.isArray(data.n)) for (let i = 0; i + 2 < data.n.length; i += 3) {
            const gx = data.n[i], gz = data.n[i + 1], t = data.n[i + 2];
            // 比读档时刻还晚的时间（坏数据、时钟被改）夹到读档时刻：从现在起 10 分钟恢复，不会一直不恢复（4.3 复核建议，同 WorldEdits）
            if (int(gx) && int(gz) && time(t)) this.harvested.set(resourceKey(gx, gz), Math.min(t, this.clock.seconds));
        }
        if (Array.isArray(data.c)) for (let i = 0; i + 1 < data.c.length; i += 2) {
            const gx = data.c[i], gz = data.c[i + 1];
            if (int(gx) && int(gz)) this.opened.add(resourceKey(gx, gz));
        }
        if (Array.isArray(data.r)) for (const e of data.r) {
            if (Array.isArray(e) && typeof e[0] === "string" && time(e[1])) this.rareHarvested.set(e[0], Math.min(e[1], this.clock.seconds));
        }
        // 读档后矿脉的已射中次数清零（不存档）
        // 没注册的矿脉保持死亡（第 2 次复核建议 2：否则燃烧跳伤会打到已注销的矿脉）
        for (const l of this.lists) for (const n of l) if (n.ore) { n.ore.hits = 0; n.ore.dead = !n.ore.registered || !this.available(n); }
    }

    describe(): string {
        let total = 0, avail = 0;
        for (const l of this.lists) for (const n of l) { total++; if (this.available(n)) avail++; }
        const rare = this.rares.filter(r => r.visible).map(r => r.info.id).join(",") || "无";
        return `${avail}/${total} 可采，画 ${this.viewCount}，矿脉箭靶 ${this.oreLive.length}，宝箱已开 ${this.opened.size}，稀有 ${rare}`;
    }
}

/** 字符串 → 32 位整数（稀有素材点 id 进哈希用） */
function hashStr(s: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return h | 0;
}
