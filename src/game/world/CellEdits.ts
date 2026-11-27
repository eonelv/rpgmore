/**
 * 格子改动的通知和后续处理（由 0.3 从 Main.ts 的 onCellChanged 拆出，逻辑不变）：
 * - 把 NavGrid.onCellChanged 转成 GameEvents 的 cellChanged 事件（NavGrid 本身不改）
 * - 监听 cellChanged：重建该块（块边上的格子连同邻块）的画面、让小地图丢掉这一块的缓存；
 *   如果格子变成了阻挡，让主角重新寻路、怪物放弃当前路径
 *
 * 为了和原来的执行顺序完全一致（重建 → 小地图 → 主角 → 怪物），这几步都在同一个监听里按顺序做，
 * 依赖用结构类型传进来，不 import ui/ 和其他系统的类。
 * 砍树的持久化和过期（带时间戳、按块应用）在同目录的 WorldEdits（任务 2.5），它也监听 cellChanged；
 * 读档和树长回来时 NavGrid 照样调用 onCellChanged，所以画面重建、重新寻路都走这里，不用另外处理。
 */
import { events } from "../../core/GameEvents";
import type { ChunkManager } from "../../world/ChunkManager";
import type { NavGrid } from "../../world/NavGrid";
import { CHUNK_CELLS } from "../../world/WorldConfig";

/** 按块缓存了地图画面的界面（ui/Minimap） */
export interface ChunkCacheView {
    invalidate(cx: number, cz: number): void;
}

/** 主角的寻路（game/actors/PlayerNavigator） */
export interface BlockedListener {
    onCellBlocked(): void;
}

/** 怪物集合（game/actors/MonsterManager） */
export interface PathUnits {
    readonly monsters: readonly { cancelPath(): void }[];
}

export class CellEdits {
    /** 这一帧有格子变成了阻挡，等 flush 时通知 */
    private blockedPending = false;
    constructor(private nav: NavGrid, private chunks: ChunkManager, private map: ChunkCacheView,
        private player: BlockedListener, private units: PathUnits) {
        nav.onCellChanged = (cx, cz, gx, gz) => events.emit("cellChanged", { cx, cz, gx, gz });
        events.on("cellChanged", this, e => this.onCellChanged(e.cx, e.cz, e.gx, e.gz));
    }

    destroy() {
        events.offAll(this);
        this.nav.onCellChanged = () => { };
    }

    /** 格子变化时：重建画面；如果有格子变成阻挡，让正在走的单位重新寻路 */
    private onCellChanged(cx: number, cz: number, gx: number, gz: number) {
        this.chunks.rebuild(cx, cz);
        // 地面过渡会读相邻块边缘的格子，块边上的格子变化时邻块也要重建
        const lx = gx - cx * CHUNK_CELLS, lz = gz - cz * CHUNK_CELLS;
        if (lx === 0) this.chunks.rebuild(cx - 1, cz);
        if (lx === CHUNK_CELLS - 1) this.chunks.rebuild(cx + 1, cz);
        if (lz === 0) this.chunks.rebuild(cx, cz - 1);
        if (lz === CHUNK_CELLS - 1) this.chunks.rebuild(cx, cz + 1);
        this.map.invalidate(cx, cz);
        if (this.nav.walkable(gx, gz)) return;   // 只是多了一条路，旧路径仍然有效
        // 同一帧里有多个格子变成阻挡时（例如一批树长回来，2.5），只在 flush 时通知一次（计划修订 #88 ①）
        this.blockedPending = true;
    }

    /**
     * 每帧调用一次（组装根，在世界改动之后）：这一帧有格子变成阻挡时，让主角重新寻路、怪物放弃当前路径。
     * 合并之前每格都调一次，一批 128 格长回会发 128 个寻路请求
     */
    flush() {
        if (!this.blockedPending) return;
        this.blockedPending = false;
        this.player.onCellBlocked();
        for (const m of this.units.monsters) m.cancelPath();   // 怪物下次思考时会自己重新寻路
    }
}
