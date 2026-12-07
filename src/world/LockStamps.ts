/**
 * 锁点印章（任务 3.3，设计 05 §5.2）：让锁点所在的地方"真的锁住"。
 *
 * 一个锁点是一个圆：中心 (x, z)，内圈半径 inner（米）是锁点所在的空地，外面套一圈厚 thickness 格的"锁"：
 * - 水（护城河）：Water，游泳（或冰箭冻住）才能过，最小 5 格
 * - 灌木圈：Thicket（密灌木，不能砍），火箭烧掉才能过，最小 3 格
 * - 裂岩墙：CrackedRock，破岩击碎才能过，最小 2 格
 * - 藤蔓墙：VineWall，火箭烧掉才能过，最小 2 格（设计表里没有，按墙取裂岩墙的值）
 * - 无：天然的锁（湖心岛等），不改地形，只登记锁点
 * 山体台地要改地形高度（groundY），不是改格子类型就能做到，阶段 3 不做（见 docs/进度/3.3.md）。
 * 5.18 加了四种（data/World 的 LOCK_STAMP_LAYERS）：灵门圈 SpiritGate；藤门圈 外 VineWall、内 SpiritGate；
 * 深谷圈 Chasm；深谷水圈 外 Chasm、内 Water。这四种的环也盖掉山体（LOCK_STAMP_OVER_MOUNTAIN），
 * 深谷两种还用高度钩子把环和内圈压低 LOCK_CHASM_DEPTH 米（lockHeightAt、LockStampRegistry.heightHook）。
 *
 * 多层的环（5.18）：外半径往里按层切成同心环带，每层的厚度是该层最小厚度，多出来的厚度全部给最内层。
 * 环格子按"伸出该层内边界的最外一层"归层（离中心最远的角超过第 k 层的内半径，就归第 k 层，k 取最小）：
 * 最外层完整覆盖自己的环带（宽度在任何方向都不小于该层厚度），里面的层最多被外层吃掉一格。
 *
 * 几何（保证环的宽度在任何方向都不小于 thickness × CELL 米）：
 * - 格子整个落在内圈里（离中心最远的角 ≤ inner）：内圈格子。树、灌木、岩石、树桩清成草地，其余不动
 * - 否则，格子和环带 [inner, inner + thickness × CELL] 有重叠（离中心最近的点 ≤ 外半径）：环格子，换成印章的格子类型
 *   （山体不动：山体本来就过不去，换掉反而可能给攀爬让出一条更容易的路）
 * - 再往外的格子一律不动
 * 这样内圈里能走的格子都在半径 inner 的圆内，外面能走的格子都在外半径的圆外，两者之间至少隔着环带的宽度。
 *
 * 确定性（实现计划 §3.1 第 1 条）：只读注入时就固定的锁点数据，只改印章范围（外半径的包围盒）内的格子。
 * 和 world/Towns 一样挂在 WorldGen 的印章钩子上，约定先聚落后锁点：setChunkStamp([towns.stamp, locks.stamp])。
 *
 * 编辑器组件 editor/LockSpotPoint 和 tools/lockAudit 共用这里的 lockSpotFromProps，所以组件属性的缺省值只在这里写一份。
 * 只依赖 world/、data/、core/，不依赖 game/ 和 Laya。
 */
import { ABILITIES, AbilityId, abilityMask } from "../data/Abilities";
import {
    LOCK_CHASM_DEPTH, LOCK_CHASM_RAMP, LOCK_INNER_DEFAULT, LOCK_INNER_MAX, LOCK_INNER_MIN, LOCK_SPOT_KINDS, LOCK_STAMP_KINDS,
    LOCK_STAMP_LAYERS, LOCK_STAMP_MIN_CELLS, LOCK_STAMP_OVER_MOUNTAIN, LOCK_STAMP_SINKS, inLockGate,
    LOCK_THICKNESS_MAX, LockSpotKind, LockStampKind,
} from "../data/World";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, chunkKey } from "./WorldConfig";
import { ChunkData, WATER_Y } from "./WorldGen";

/** 一个锁点的运行时数据（设计 05 §5.1 的 LockSpot，加上印章的几何） */
export interface LockSpotInfo {
    /** 唯一编号，如 "cfy_island_01"（任务目标、存档引用它） */
    id: string;
    /** 中心（世界坐标，米） */
    x: number;
    z: number;
    /** 需要的能力（全部都要有），例如 ["swim"] 或 ["fire", "spiritSight"] */
    needs: AbilityId[];
    /** needs 的位掩码（data/Abilities） */
    needsMask: number;
    /** 额外的灵息门槛（游泳距离），0 = 没有 */
    stamina: number;
    /** 种类 */
    kind: LockSpotKind;
    /** 奖励表编号（设计 16），阶段 3 只登记不发 */
    reward: string;
    /** 印章类型 */
    stamp: LockStampKind;
    /** 内圈半径（米） */
    inner: number;
    /** 环的厚度（格子数），已经按最小尺寸抬高过 */
    thickness: number;
    /** 门口方向（度，0 = +x，90 = +z；5.18 雷门圈、急流圈用，见 data/World 的 LOCK_STAMP_GATED），缺省 0 */
    gateAngle?: number;
}

/** 编辑器组件的属性（editor/LockSpotPoint 的字段；tools/lockAudit 从 Scene.ls 读出的也是这些） */
export interface LockSpotProps {
    spotId?: string;
    needs?: readonly string[];
    stamina?: number;
    kind?: string;
    reward?: string;
    stamp?: string;
    inner?: number;
    thickness?: number;
    gateAngle?: number;
}

/**
 * 组件属性的缺省值。editor/LockSpotPoint 的字段初值必须和这里一致：
 * Laya 序列化场景时等于缺省值的属性不写进 Scene.ls，tools/lockAudit 读不到的属性按这里补。
 */
export const LOCK_SPOT_DEFAULTS = {
    spotId: "",
    stamina: 0,
    kind: "chest" as LockSpotKind,
    reward: "",
    stamp: "none" as LockStampKind,
    inner: LOCK_INNER_DEFAULT,
    thickness: 0,
    gateAngle: 0,
};

const ABILITY_IDS = new Set<string>(ABILITIES.map(a => a.id));
const KIND_IDS = new Set<string>(LOCK_SPOT_KINDS.map(k => k.id));
const STAMP_IDS = new Set<string>(LOCK_STAMP_KINDS.map(k => k.id));

/** 内圈里清成草地的格子类型（自然障碍） */
const CLEAR_INNER = new Set<number>([Cell.Tree, Cell.Bush, Cell.Rock, Cell.Stump]);

/** 印章环实际的厚度（格子数）：不小于设计 05 §5.2 的最小尺寸，不大于 LOCK_THICKNESS_MAX；没有印章时为 0 */
export function stampThickness(stamp: LockStampKind, cells: number): number {
    if (stamp === "none") return 0;
    const min = LOCK_STAMP_MIN_CELLS[stamp];
    const n = isFinite(cells) ? Math.round(cells) : 0;
    return Math.max(min, Math.min(LOCK_THICKNESS_MAX, n));
}

/** 锁点影响的最大半径（米）：有印章时是环的外半径，没有印章时是内圈半径 */
export function outerRadius(s: Pick<LockSpotInfo, "inner" | "thickness">): number {
    return s.inner + s.thickness * CELL;
}

/**
 * 把组件属性转成运行时数据。不认识的能力、种类、印章类型丢掉或按缺省值，并把问题写进 warnings（编辑器和 lockAudit 显示）。
 * fallbackId：属性里没填 id 时用的编号（节点名）。
 */
export function lockSpotFromProps(p: LockSpotProps, x: number, z: number, fallbackId: string, warnings: string[] = []): LockSpotInfo {
    const id = (p.spotId || fallbackId || "").trim();
    if (!id) warnings.push(`锁点 (${x.toFixed(1)}, ${z.toFixed(1)})：没有 id`);
    const needs: AbilityId[] = [];
    for (const n of p.needs ?? []) {
        if (ABILITY_IDS.has(n)) { if (needs.indexOf(n as AbilityId) < 0) needs.push(n as AbilityId); }
        else warnings.push(`锁点 ${id}：不认识的能力 "${n}"，已忽略`);
    }
    let kind = p.kind ?? LOCK_SPOT_DEFAULTS.kind;
    if (!KIND_IDS.has(kind)) { warnings.push(`锁点 ${id}：不认识的种类 "${kind}"，按宝箱`); kind = LOCK_SPOT_DEFAULTS.kind; }
    let stamp = p.stamp ?? LOCK_SPOT_DEFAULTS.stamp;
    if (!STAMP_IDS.has(stamp)) { warnings.push(`锁点 ${id}：不认识的印章 "${stamp}"，按无印章`); stamp = LOCK_SPOT_DEFAULTS.stamp; }
    const innerRaw = p.inner ?? LOCK_SPOT_DEFAULTS.inner;
    const inner = Math.max(LOCK_INNER_MIN, Math.min(LOCK_INNER_MAX, isFinite(innerRaw) ? innerRaw : LOCK_SPOT_DEFAULTS.inner));
    const st = stamp as LockStampKind;
    const thickness = stampThickness(st, p.thickness ?? LOCK_SPOT_DEFAULTS.thickness);
    const stamina = Math.max(0, isFinite(p.stamina ?? 0) ? (p.stamina ?? 0) : 0);
    const ga = p.gateAngle ?? LOCK_SPOT_DEFAULTS.gateAngle;
    const gateAngle = isFinite(ga) ? ((ga % 360) + 360) % 360 : 0;
    return {
        id, x, z, needs, needsMask: abilityMask(needs), stamina,
        kind: kind as LockSpotKind, reward: p.reward ?? LOCK_SPOT_DEFAULTS.reward,
        stamp: st, inner, thickness, gateAngle,
    };
}

/**
 * 环的各层（从外到内）：格子类型和该层的外、内半径（米）。没有印章时为空。
 * 每层厚度取 LOCK_STAMP_LAYERS 的最小厚度，s.thickness 比各层之和多出来的全部给最内层。
 */
export function ringLayers(s: Pick<LockSpotInfo, "stamp" | "inner" | "thickness">): { cell: number; outer: number; inner: number }[] {
    if (s.stamp === "none") return [];
    const defs = LOCK_STAMP_LAYERS[s.stamp];
    const extra = Math.max(0, s.thickness - LOCK_STAMP_MIN_CELLS[s.stamp]);
    const out: { cell: number; outer: number; inner: number }[] = [];
    let r = outerRadius(s);
    for (let i = 0; i < defs.length; i++) {
        const t = defs[i].min + (i === defs.length - 1 ? extra : 0);
        const inner = i === defs.length - 1 ? s.inner : r - t * CELL;
        out.push({ cell: defs[i].cell, outer: r, inner });
        r = inner;
    }
    return out;
}

/**
 * 一个格子盖上锁点印章后的类型（几何见文件头）。near、far 是格子离锁点中心最近、最远的点的距离（米），
 * kind 是盖印章前的类型。印章范围外（near > 外半径）原样返回。stampLock 和 tools 的探针共用。
 */
export function lockCellKind(s: LockSpotInfo, near: number, far: number, kind: number,
    layers: readonly { cell: number; outer: number; inner: number }[] = ringLayers(s), wx = NaN, wz = NaN): number {
    if (near > outerRadius(s)) return kind;
    if (far <= s.inner) return CLEAR_INNER.has(kind) ? Cell.Grass : kind;
    if (layers.length === 0) return kind;
    if (kind === Cell.Mountain && !LOCK_STAMP_OVER_MOUNTAIN.has(s.stamp as never)) return kind;
    // 5.18 急流圈：门口（data/World 的 inLockGate，wx、wz 是格子中心）是水道；雷门圈的门口和环一样是岩石，由机关打开
    if (s.stamp === "rapidsGate" && !isNaN(wx) && inLockGate(s, wx, wz)) return Cell.Water;
    for (const l of layers) if (far > l.inner) return l.cell;
    return layers[layers.length - 1].cell;
}

/**
 * 对单个块应用一个锁点的印章（几何见文件头）。块和锁点的外半径包围盒不相交时直接返回。导出给测试单独调用。
 * 返回改了的格子数。
 */
export function stampLock(data: ChunkData, s: LockSpotInfo): number {
    const N = CHUNK_CELLS;
    const gx0 = data.cx * N, gz0 = data.cz * N;
    const outer = outerRadius(s);
    const minX = gx0 * CELL, minZ = gz0 * CELL, maxX = (gx0 + N) * CELL, maxZ = (gz0 + N) * CELL;
    if (s.x + outer < minX || s.x - outer > maxX || s.z + outer < minZ || s.z - outer > maxZ) return 0;
    const layers = ringLayers(s);
    const k = data.kinds;
    let changed = 0;
    for (let lz = 0; lz < N; lz++) {
        const z0 = (gz0 + lz) * CELL, z1 = z0 + CELL;
        // 离中心最近、最远的 z 分量
        const nz = Math.max(z0 - s.z, 0, s.z - z1), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z1 - s.z));
        if (nz > outer) continue;
        for (let lx = 0; lx < N; lx++) {
            const x0 = (gx0 + lx) * CELL, x1 = x0 + CELL;
            const nx = Math.max(x0 - s.x, 0, s.x - x1), fx = Math.max(Math.abs(x0 - s.x), Math.abs(x1 - s.x));
            const near = Math.hypot(nx, nz);
            if (near > outer) continue;
            const i = lz * N + lx;
            const kind = k[i];
            const to = lockCellKind(s, near, Math.hypot(fx, fz), kind, layers, x0 + CELL / 2, z0 + CELL / 2);
            if (to !== kind) { k[i] = to; changed++; }
        }
    }
    return changed;
}

/** 内圈（小岛、落脚点）压低后至少比水面高这么多（米）：不会沉到水面下 */
const SINK_LAND_ABOVE_WATER = 0.6;
/** 深谷水圈的水压低后至少比水面低这么多（米）：水面画得出来 */
const SINK_WATER_BELOW = 0.5;

/**
 * 下沉印章（深谷圈、深谷水圈，5.18）在 (wx,wz) 处的地面高度，h 是原来的高度；不下沉的印章、范围外原样返回 h。
 * - 外半径往里 LOCK_CHASM_RAMP 米：从 h 线性降到 h − LOCK_CHASM_DEPTH（高度连续）
 * - 再往里（深谷、水、内圈）：h − LOCK_CHASM_DEPTH；内圈不低于水面 + 0.6 米，深谷水圈的水不高于水面 − 0.5 米
 * 只看世界坐标和固定的锁点数据，确定、和块无关。
 */
export function lockHeightAt(s: LockSpotInfo, wx: number, wz: number, h: number,
    layers: readonly { cell: number; outer: number; inner: number }[] = ringLayers(s)): number {
    if (!LOCK_STAMP_SINKS.has(s.stamp as never)) return h;
    const outer = outerRadius(s);
    const d = Math.hypot(wx - s.x, wz - s.z);
    if (d >= outer) return h;
    let low = h - LOCK_CHASM_DEPTH;
    if (d <= s.inner) low = Math.max(low, WATER_Y + SINK_LAND_ABOVE_WATER);
    else {
        const l = layers.find(x => d > x.inner && d <= x.outer) ?? layers[layers.length - 1];
        if (l && l.cell === Cell.Water) low = Math.min(low, WATER_Y - SINK_WATER_BELOW);
    }
    if (d > outer - LOCK_CHASM_RAMP) {
        const t = (outer - d) / LOCK_CHASM_RAMP;
        return h + (low - h) * t;
    }
    return low;
}

/** 按覆盖到的块索引所有锁点（参照 world/Towns 的 TownRegistry） */
export class LockStampRegistry {
    private byChunk = new Map<number, LockSpotInfo[]>();
    readonly all: LockSpotInfo[] = [];

    add(s: LockSpotInfo) {
        this.all.push(s);
        const r = outerRadius(s);
        const c0x = Math.floor((s.x - r) / CHUNK_SIZE), c1x = Math.floor((s.x + r) / CHUNK_SIZE);
        const c0z = Math.floor((s.z - r) / CHUNK_SIZE), c1z = Math.floor((s.z + r) / CHUNK_SIZE);
        for (let cz = c0z; cz <= c1z; cz++) {
            for (let cx = c0x; cx <= c1x; cx++) {
                const key = chunkKey(cx, cz);
                let list = this.byChunk.get(key);
                if (!list) { list = []; this.byChunk.set(key, list); }
                list.push(s);
            }
        }
    }

    /** 覆盖到 (cx,cz) 块的锁点 */
    inChunk(cx: number, cz: number): LockSpotInfo[] {
        return this.byChunk.get(chunkKey(cx, cz)) ?? [];
    }

    /** 按 id 找锁点 */
    byId(id: string): LockSpotInfo | null {
        for (const s of this.all) if (s.id === id) return s;
        return null;
    }

    /**
     * 印章钩子：对刚生成的块按登记顺序应用所有覆盖它的锁点。
     * setChunkStamp([towns.stamp, locks.stamp]) 注入；注入后不要再 add（同一块两次生成结果会不同）。
     */
    stamp = (data: ChunkData): void => {
        const list = this.byChunk.get(chunkKey(data.cx, data.cz));
        if (!list) return;
        for (const s of list) stampLock(data, s);
    };

    /**
     * 高度钩子（5.18）：深谷圈、深谷水圈压低地面（lockHeightAt）；没有下沉印章的地方原样返回 h。
     * 挂在台地之后：setHeightHook([terraces.hook, locks.heightHook])。注入后不要再 add。
     */
    heightHook = (wx: number, wz: number, h: number): number => {
        const list = this.byChunk.get(chunkKey(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE)));
        if (!list) return h;
        for (const s of list) if (LOCK_STAMP_SINKS.has(s.stamp as never)) h = lockHeightAt(s, wx, wz, h);
        return h;
    };

    /** 有没有下沉印章（没有时组装根可以不挂高度钩子） */
    get sinks(): boolean {
        return this.all.some(s => LOCK_STAMP_SINKS.has(s.stamp as never));
    }
}
