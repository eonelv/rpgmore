/**
 * 锁点的运行时状态（任务 3.3，设计 05 §5、设计 12 §4）。
 *
 * - update(pos)：主角第一次进入某个锁点的半径（LOCK_REACH_RADIUS 米，水平距离）时发 reachSpot{spotId}，每个锁点只发一次。
 *   到过的锁点写进存档（Persistent，saveKey "lockSpots"），读档后不再发（任务目标不会被重复推进）。读档不发事件。
 * - isReachable / reachableIds：当前能力下哪些锁点可达。规则同设计 12 §4："needs ⊆ 已有能力 且 stamina ≤ 灵息上限"。
 *   这是按规则判断（锁点的门槛），不做寻路；地形真的锁住由 tools/lockAudit 在开发时保证。
 * - newlyReachable(before, after)：获得能力前后的位掩码 → 刚刚变为可达的锁点（设计 05 §5.4"有 N 处新的地方可以去了"，3.9 用）。
 *
 * 锁点数据来自 editor/LockSpotCollector（场景里的 LockSpotPoint），组装根把同一份列表交给 world/LockStamps 的印章和本类。
 * 时间：不计时，只看位置；每帧在主角移动之后调一次（见 docs/进度/3.3.md 集成说明）。
 * 不依赖 Laya，可在 Node 里测试。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { Vec2 } from "../../core/Types";
import { LOCK_REACH_RADIUS } from "../../data/World";
import type { LockSpotInfo } from "../../world/LockStamps";

/** 锁点判断需要的字段（LockSpotInfo 的子集，测试可以只给这些） */
export type LockSpotRef = Pick<LockSpotInfo, "id" | "x" | "z" | "needsMask" | "stamina">;

/** 存档内容：到过的锁点 id（排序） */
export interface LockSpotsSave {
    v: number;
    reached: string[];
}

const FORMAT = 1;

/** 带着能力 mask、灵息上限 staminaMax 时，锁点 s 按规则可不可达 */
export function spotReachable(s: Pick<LockSpotInfo, "needsMask" | "stamina">, mask: number, staminaMax = Infinity): boolean {
    return (s.needsMask & ~mask) === 0 && s.stamina <= staminaMax;
}

export class LockSpots implements Persistent<LockSpotsSave> {
    readonly saveKey = "lockSpots";
    private reached = new Set<string>();
    private readonly r2 = LOCK_REACH_RADIUS * LOCK_REACH_RADIUS;

    constructor(readonly spots: readonly LockSpotRef[]) { }

    /** 到过这个锁点没有 */
    hasReached(id: string): boolean {
        return this.reached.has(id);
    }

    /** 到过的锁点数 */
    get reachedCount(): number {
        return this.reached.size;
    }

    /**
     * 每帧调用：主角位置 pos（米）。进入还没到过的锁点半径时发 reachSpot（保存由监听 reachSpot 的任务系统或定时保存负责）。
     * 同一帧进入几个锁点时按列表顺序各发一次。
     * mask（计划修订 #102）：主角当前的能力。缺少锁点要求的能力时走到也不算到达（例如灵视锁点没有印章，地形上走得到）。
     * 不传时不检查能力（旧调用方、测试）。灵息门槛不在这里判断，由地形保证
     */
    update(pos: Vec2, mask?: number) {
        for (const s of this.spots) {
            if (this.reached.has(s.id)) continue;
            if (mask !== undefined && (s.needsMask & ~mask) !== 0) continue;
            const dx = pos.x - s.x, dz = pos.z - s.z;
            if (dx * dx + dz * dz > this.r2) continue;
            this.reached.add(s.id);
            events.emit("reachSpot", { spotId: s.id });
        }
    }

    /**
     * 不靠走到、由机关完成的锁点（5.11 雷石激活、避雷针首次引雷；5.C 复核必须修 M2）：记为到达并发 reachSpot，和走到一样。
     * 已经到过的不重复发，返回 false；id 为空也返回 false。不检查能力（能打开机关就说明能力够了）
     */
    markReached(id: string): boolean {
        if (!id || this.reached.has(id)) return false;
        this.reached.add(id);
        events.emit("reachSpot", { spotId: id });
        return true;
    }

    /** 带着能力 mask 时 id 这个锁点可不可达；没有这个锁点返回 false */
    isReachable(id: string, mask: number, staminaMax = Infinity): boolean {
        for (const s of this.spots) if (s.id === id) return spotReachable(s, mask, staminaMax);
        return false;
    }

    /** 带着能力 mask 时可达的锁点 id（列表顺序） */
    reachableIds(mask: number, staminaMax = Infinity): string[] {
        return this.spots.filter(s => spotReachable(s, mask, staminaMax)).map(s => s.id);
    }

    /** 能力从 before 变成 after 后，刚刚变为可达的锁点 id（列表顺序） */
    newlyReachable(before: number, after: number, staminaMax = Infinity): string[] {
        return this.spots.filter(s => !spotReachable(s, before, staminaMax) && spotReachable(s, after, staminaMax)).map(s => s.id);
    }

    serialize(): LockSpotsSave {
        return { v: FORMAT, reached: Array.from(this.reached).sort() };
    }

    /** 读档：坏数据逐项跳过；不在当前锁点列表里的 id 也保留（场景改了以后锁点可能暂时没摆），不发事件 */
    deserialize(data: LockSpotsSave | undefined): void {
        this.reached.clear();
        if (!data || typeof data !== "object" || data.v !== FORMAT || !Array.isArray(data.reached)) return;
        for (const id of data.reached) if (typeof id === "string" && id) this.reached.add(id);
    }
}
