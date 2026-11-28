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
    LOCK_INNER_DEFAULT, LOCK_INNER_MAX, LOCK_INNER_MIN, LOCK_SPOT_KINDS, LOCK_STAMP_CELL, LOCK_STAMP_KINDS, LOCK_STAMP_MIN_CELLS,
    LOCK_THICKNESS_MAX, LockSpotKind, LockStampKind,
} from "../data/World";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, chunkKey } from "./WorldConfig";
import { ChunkData } from "./WorldGen";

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
    return {
        id, x, z, needs, needsMask: abilityMask(needs), stamina,
        kind: kind as LockSpotKind, reward: p.reward ?? LOCK_SPOT_DEFAULTS.reward,
        stamp: st, inner, thickness,
    };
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
    const ringKind = s.stamp === "none" ? -1 : LOCK_STAMP_CELL[s.stamp];
    const in2 = s.inner * s.inner, out2 = outer * outer;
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
            const near2 = nx * nx + nz * nz;
            if (near2 > out2) continue;
            const i = lz * N + lx;
            const kind = k[i];
            const far2 = fx * fx + fz * fz;
            let to = kind;
            if (far2 <= in2) {
                if (CLEAR_INNER.has(kind)) to = Cell.Grass;
            } else if (ringKind >= 0 && kind !== Cell.Mountain) {
                to = ringKind;
            }
            if (to !== kind) { k[i] = to; changed++; }
        }
    }
    return changed;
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
}
