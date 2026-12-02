import { CELL, CHUNK_CELLS, NAV_KEEP_RADIUS, chunkKey, isWalkableFor } from "./WorldConfig";

/** 一个块的改动（exportEdits / importEdits 用）：cells 是 [块内格子索引, 新类型]，索引 = lz * CHUNK_CELLS + lx */
export interface EditChunk {
    cx: number;
    cz: number;
    cells: [number, number][];
}
import { ChunkData, generateChunk } from "./WorldGen";

/**
 * 寻路数据层：与画面分离。
 * 每块的数据是 32x32 字节，按需生成（纯函数、确定性），所以未加载画面的块也能参与寻路。
 */
export class NavGrid {
    private chunks = new Map<number, ChunkData>();
    /**
     * 玩家对世界的修改（砍树等）：chunkKey -> (格子索引 -> 新类型)。
     * 块数据被回收后重新生成时，会再把这些修改叠加上去，所以修改是永久的。
     * 这份记录很小，以后做存档时直接序列化即可。
     */
    private edits = new Map<number, Map<number, number>>();
    /** 每次修改 +1，可用于判断缓存的路径是否过期 */
    version = 0;
    /** 格子被修改后的回调（用于重建该块的画面） */
    onCellChanged: (cx: number, cz: number, gx: number, gz: number) => void = () => { };

    getChunk(cx: number, cz: number): ChunkData {
        const key = chunkKey(cx, cz);
        let c = this.chunks.get(key);
        if (!c) {
            c = generateChunk(cx, cz);
            const e = this.edits.get(key);
            if (e) for (const [i, kind] of e) c.kinds[i] = kind;
            this.chunks.set(key, c);
        }
        return c;
    }

    kind(gx: number, gz: number): number {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        return this.getChunk(cx, cz).kindLocal(gx - cx * CHUNK_CELLS, gz - cz * CHUNK_CELLS);
    }

    /** 修改一个格子的类型，立即对之后的寻路生效 */
    setCell(gx: number, gz: number, kind: number) {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const c = this.getChunk(cx, cz);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        if (c.kinds[i] === kind) return;
        c.kinds[i] = kind;
        const key = chunkKey(cx, cz);
        let e = this.edits.get(key);
        if (!e) { e = new Map(); this.edits.set(key, e); }
        e.set(i, kind);
        this.version++;
        this.onCellChanged(cx, cz, gx, gz);
    }

    /**
     * 临时修改一个格子，不记进 edits（任务 3.2：冻水成冰面）。立即对寻路生效、触发 onCellChanged，
     * 但因为不进 edits：① 不会被 exportEdits 导出，所以不存档；② 块被回收重新生成时不会再叠加，
     * 读档、刷新后自然消失（符合设计 05 §7"冻水是临时改动，不存档"）。
     * 过期恢复（融化）由 game/world/CellActions 按帧计时后调用 setCellTemp 改回原类型。
     * 注意：这个格子上如果本来有永久改动（edits 里有记录），临时改动盖在上面，改回时要传回原来的类型。
     */
    setCellTemp(gx: number, gz: number, kind: number) {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const c = this.getChunk(cx, cz);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        if (c.kinds[i] === kind) return;
        c.kinds[i] = kind;
        this.version++;
        this.onCellChanged(cx, cz, gx, gz);
    }

    // ───────── 改动的读写（任务 2.5 新增，只加方法，上面的逻辑不变） ─────────

    /** 这个块的寻路数据现在是否在缓存里（不在缓存里的块下次 getChunk 时才生成并叠加改动） */
    isCached(cx: number, cz: number): boolean {
        return this.chunks.has(chunkKey(cx, cz));
    }

    /** 格子的改动类型；没有改动返回 -1 */
    editOf(gx: number, gz: number): number {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const e = this.edits.get(chunkKey(cx, cz));
        const k = e ? e.get((gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS)) : undefined;
        return k === undefined ? -1 : k;
    }

    /** 导出全部改动（副本，调用方可以随意修改）。块按 chunkKey 升序、格子按索引升序，结果稳定 */
    exportEdits(): EditChunk[] {
        const out: EditChunk[] = [];
        const keys = Array.from(this.edits.keys()).sort((a, b) => a - b);
        for (const key of keys) {
            const e = this.edits.get(key);
            if (!e || e.size === 0) continue;
            const cells: [number, number][] = [];
            for (const [i, kind] of e) cells.push([i, kind]);
            cells.sort((a, b) => a[0] - b[0]);
            out.push({ cx: Math.floor(key / 65536) - 32768, cz: (key % 65536) - 32768, cells });
        }
        return out;
    }

    /**
     * 用 list 整体替换全部改动（读档用，在 warmUp 之后调用也正确）：
     * - 缓存里的块立即更新：每个类型真的变了的格子写入新类型，并逐格调用 onCellChanged（和 setCell 走同一条通知路径，
     *   块边上的格子会连同邻块重建画面）。原来有改动、list 里没有的格子恢复成生成时的类型（为此重新生成该块，只在中途换档时发生）。
     * - 不在缓存里的块不用处理，以后 getChunk 时自然叠加新的改动。
     * 坏条目（索引不是 0–1023 的整数、类型不是 0–255 的整数）跳过。返回缓存块里实际变化的格子数。
     */
    importEdits(list: readonly EditChunk[]): number {
        const old = this.edits;
        const next = new Map<number, Map<number, number>>();
        const max = CHUNK_CELLS * CHUNK_CELLS;
        for (const ec of list) {
            const key = chunkKey(ec.cx, ec.cz);
            let e = next.get(key);
            for (const [i, kind] of ec.cells) {
                if (!(Number.isInteger(i) && i >= 0 && i < max && Number.isInteger(kind) && kind >= 0 && kind <= 255)) continue;
                if (!e) { e = new Map(); next.set(key, e); }
                e.set(i, kind);
            }
        }
        this.edits = next;
        /** 缓存块里变了的格子，每 3 个数一组：cx, cz, 块内索引 */
        const changed: number[] = [];
        for (const [key, c] of this.chunks) {
            const ne = next.get(key), oe = old.get(key);
            let base: ChunkData | null = null;
            if (oe) for (const i of oe.keys()) {
                if (ne && ne.has(i)) continue;
                if (!base) base = generateChunk(c.cx, c.cz);
                if (c.kinds[i] !== base.kinds[i]) { c.kinds[i] = base.kinds[i]; changed.push(c.cx, c.cz, i); }
            }
            if (ne) for (const [i, kind] of ne) {
                if (c.kinds[i] !== kind) { c.kinds[i] = kind; changed.push(c.cx, c.cz, i); }
            }
        }
        if (changed.length) this.version++;
        for (let j = 0; j < changed.length; j += 3) {
            const cx = changed[j], cz = changed[j + 1], i = changed[j + 2];
            this.onCellChanged(cx, cz, cx * CHUNK_CELLS + (i % CHUNK_CELLS), cz * CHUNK_CELLS + Math.floor(i / CHUNK_CELLS));
        }
        return changed.length / 3;
    }

    /**
     * 去掉一个格子的改动，让它回到生成时的类型 baseKind（过期长回、改回原样时用）。
     * baseKind 由调用方给出（生成一个块约 3 毫秒，调用方可以缓存）；只有块在缓存里时才会用到，块不在缓存里时可以传 -1。
     * 缓存里的类型真的变了才 version++ 并调用 onCellChanged。没有改动返回 false。
     */
    revertCell(gx: number, gz: number, baseKind: number): boolean {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const key = chunkKey(cx, cz);
        const e = this.edits.get(key);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        if (!e || !e.has(i)) return false;
        e.delete(i);
        if (e.size === 0) this.edits.delete(key);
        const c = this.chunks.get(key);
        if (c && baseKind >= 0 && c.kinds[i] !== baseKind) {
            c.kinds[i] = baseKind;
            this.version++;
            this.onCellChanged(cx, cz, gx, gz);
        }
        return true;
    }

    get editCount() {
        let n = 0;
        for (const e of this.edits.values()) n += e.size;
        return n;
    }

    /**
     * 全局格子坐标是否可走。
     * abilities 是能力位掩码（data/Abilities，任务 3.2 加的可选参数）：不传或传 0 时和原来完全一样
     * （怪物、普通寻路都不传）；带游泳时水可走、带攀爬时山可走、带灵视时灵桥和灵门可走（isWalkableFor，任务 5.2）。
     * 掩码原样传给 isWalkableFor，本方法不解释任何一位。
     */
    walkable(gx: number, gz: number, abilities = 0): boolean {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const kind = this.getChunk(cx, cz).kindLocal(gx - cx * CHUNK_CELLS, gz - cz * CHUNK_CELLS);
        return isWalkableFor(kind, abilities);
    }

    walkableWorld(wx: number, wz: number, abilities = 0): boolean {
        return this.walkable(Math.floor(wx / CELL), Math.floor(wz / CELL), abilities);
    }

    /** 回收离玩家太远的寻路数据 */
    trim(playerCx: number, playerCz: number) {
        for (const [key, c] of this.chunks) {
            if (Math.abs(c.cx - playerCx) > NAV_KEEP_RADIUS || Math.abs(c.cz - playerCz) > NAV_KEEP_RADIUS) {
                this.chunks.delete(key);
            }
        }
    }

    get cachedCount() { return this.chunks.size; }

    /** 在 (gx,gz) 周围 radius 格内找最近的可走格子。abilities 同 walkable，不传时和原来一样 */
    nearestWalkable(gx: number, gz: number, radius = 4, abilities = 0): { gx: number; gz: number } | null {
        if (this.walkable(gx, gz, abilities)) return { gx, gz };
        for (let r = 1; r <= radius; r++) {
            let best: { gx: number; gz: number } | null = null, bestD = Infinity;
            for (let dz = -r; dz <= r; dz++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                    if (this.walkable(gx + dx, gz + dz, abilities)) {
                        const d = dx * dx + dz * dz;
                        if (d < bestD) { bestD = d; best = { gx: gx + dx, gz: gz + dz }; }
                    }
                }
            }
            if (best) return best;
        }
        return null;
    }

    /** 格子直线是否无阻挡（用于路径平滑）。沿线段采样，检查角色半径覆盖到的格子。abilities 同 walkable */
    lineClear(ax: number, az: number, bx: number, bz: number, radius = 0.45, abilities = 0): boolean {
        const dx = bx - ax, dz = bz - az;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const steps = Math.ceil(dist / (CELL * 0.25));
        for (let i = 0; i <= steps; i++) {
            const t = steps === 0 ? 0 : i / steps;
            const x = ax + dx * t, z = az + dz * t;
            if (!this.walkableWorld(x - radius, z - radius, abilities) || !this.walkableWorld(x + radius, z - radius, abilities) ||
                !this.walkableWorld(x - radius, z + radius, abilities) || !this.walkableWorld(x + radius, z + radius, abilities)) {
                return false;
            }
        }
        return true;
    }
}
