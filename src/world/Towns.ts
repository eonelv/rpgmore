/**
 * 聚落注册表（任务 3.7，参照 world/Spawns.ts 的 SpawnRegistry）。
 *
 * 一个聚落是世界里的一块圆形区域（editor/TownArea 摆放，toInfo 转成 TownInfo）。
 * 聚落的作用是"地面印章"：世界生成时（generateChunk 的印章钩子 setChunkStamp）把范围内的树、灌木、
 * 岩石清掉，地面换成聚落地面（Grass 或 Road，由 TownArea 决定），让聚落所在地平整、可通行、没有野树野石。
 *
 * 确定性（实现计划 §3.1 第 1 条）：stamp 只读聚落数据（注入后就固定），同一个块每次生成结果相同；
 * 不在任何聚落圆内的格子一律不改，所以没有聚落的块和没有钩子时完全一样。
 *
 * 和 world/ 的依赖方向一致：只依赖 world/ 和 core/，不依赖 game/。
 */
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, chunkKey } from "./WorldConfig";
import { ChunkData } from "./WorldGen";

/** 一个聚落的运行时数据（和编辑器组件分离，运行时和编辑器预览共用） */
export interface TownInfo {
    /** 聚落 id（data/Npcs 的 TOWNS 的键，NPC 的 town 字段引用它） */
    id: string;
    /** 聚落名（编辑器预览、调试显示用） */
    name: string;
    /** 中心（世界坐标，米） */
    x: number;
    z: number;
    /** 半径（米）：印章作用范围 */
    radius: number;
    /** 聚落地面的格子类型（Cell.Grass 或 Cell.Road） */
    ground: number;
}

/** 印章覆盖哪些格子类型（自然地貌：草、沙、树、灌木、石头、树桩）。水、路、桥、山体、临时/锁点格子不动 */
const STAMP_OVER = new Set<number>([Cell.Grass, Cell.Sand, Cell.Tree, Cell.Bush, Cell.Rock, Cell.Stump]);

/** 聚落地面只能是这两种（editor/TownArea 的下拉、configCheck 用） */
export const TOWN_GROUND_GRASS = Cell.Grass;
export const TOWN_GROUND_PATH = Cell.Road;

/**
 * 对单个块应用一个聚落的印章：把中心在半径内的、属于自然地貌的格子换成聚落地面。
 * 块和聚落不相交时直接返回（不改任何格子）。导出给测试单独调用。
 */
export function stampTown(data: ChunkData, t: TownInfo): void {
    const N = CHUNK_CELLS;
    const gx0 = data.cx * N, gz0 = data.cz * N;
    // 块的世界范围和聚落包围盒不相交就跳过
    const minX = gx0 * CELL, minZ = gz0 * CELL, maxX = (gx0 + N) * CELL, maxZ = (gz0 + N) * CELL;
    if (t.x + t.radius < minX || t.x - t.radius > maxX || t.z + t.radius < minZ || t.z - t.radius > maxZ) return;
    const r2 = t.radius * t.radius;
    const k = data.kinds;
    for (let lz = 0; lz < N; lz++) {
        for (let lx = 0; lx < N; lx++) {
            const i = lz * N + lx;
            const kind = k[i];
            if (!STAMP_OVER.has(kind)) continue;
            const wx = (gx0 + lx + 0.5) * CELL, wz = (gz0 + lz + 0.5) * CELL;
            const dx = wx - t.x, dz = wz - t.z;
            if (dx * dx + dz * dz <= r2) k[i] = t.ground;
        }
    }
}

/** 按覆盖到的块索引所有聚落（一个聚落半径可能跨几个块） */
export class TownRegistry {
    private byChunk = new Map<number, TownInfo[]>();
    readonly all: TownInfo[] = [];

    add(t: TownInfo) {
        this.all.push(t);
        // 聚落包围盒覆盖到的所有块都登记（半径可能跨多块）
        const c0x = Math.floor((t.x - t.radius) / CHUNK_SIZE), c1x = Math.floor((t.x + t.radius) / CHUNK_SIZE);
        const c0z = Math.floor((t.z - t.radius) / CHUNK_SIZE), c1z = Math.floor((t.z + t.radius) / CHUNK_SIZE);
        for (let cz = c0z; cz <= c1z; cz++) {
            for (let cx = c0x; cx <= c1x; cx++) {
                const key = chunkKey(cx, cz);
                let list = this.byChunk.get(key);
                if (!list) { list = []; this.byChunk.set(key, list); }
                list.push(t);
            }
        }
    }

    /** 覆盖到 (cx,cz) 块的聚落 */
    inChunk(cx: number, cz: number): TownInfo[] {
        return this.byChunk.get(chunkKey(cx, cz)) ?? [];
    }

    /**
     * 印章钩子：对一个刚生成的块应用所有覆盖它的聚落。setChunkStamp(registry.stamp) 注入。
     * 没有覆盖这个块的聚落时什么都不做（不在任何聚落内的块保持原样）。
     */
    stamp = (data: ChunkData): void => {
        const list = this.byChunk.get(chunkKey(data.cx, data.cz));
        if (!list) return;
        for (const t of list) stampTown(data, t);
    };
}
