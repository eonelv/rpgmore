/**
 * 锁点"看见"、地图问号、能力解锁提示、首次到达锁点的经验（任务 3.9a；设计 12 §3、§4，05 §5.4，02 §6.2）。
 *
 * 看见：
 * - update(dt, x, z) 每帧调用，帧 dt 累计到 SIGHT_CHECK_INTERVAL（0.5 秒）检查一次（设计 12 §3）。
 * - 可见距离 = 雾全白距离 × 0.9。雾全白距离由注入的 fogEnd(x, z) 给（游戏里应接 Weather 的当前值，见 docs/进度/3.9.md 集成说明）；
 *   不注入时用 fogWhiteAt：按 world/Biome 的 biomeWeather 算"起雾 + 过渡"（上限 145，和 Weather 的 FOG_MAX 相同），
 *   再按持续的雨、风沙变近（和 Weather 同一个公式，但不算阵雨、阵沙）。
 * - 距离内、还没看见的锁点，在两点之间每 SIGHT_RAY_STEP（4 米）采样 groundY 做射线（lineOfSight）；地面高过视线就算被挡住。
 *   groundY 是确定性的地形高度函数，块没加载也能算（设计 12 §3）。
 * - 带光柱的锁点 2 倍可见距离：阶段 3 没有光柱，不做（偏离写在日志）。
 * - 走到锁点（reachSpot）也算看见。
 *
 * 地图问号（markers，结构上满足 ui/Minimap 的 MapSpotSource）：每个锁点一个对象，构造时建好，检查时只改 state：
 * - "unknown"：没看见，不画
 * - "locked"：看见了、当前能力不够（灰色问号）
 * - "open"：看见了、现在能去（金色问号）
 * - "done"：到达过（✓，LockSpots.hasReached）
 * 可达按 LockSpots 的 spotReachable：needs ⊆ 已有能力 且 stamina ≤ 灵息上限。**阶段 3 没有灵息上限接口，按无穷大处理**（神龛在阶段 4）。
 *
 * 能力解锁提示（设计 12 §4）：收到 abilityGained 时，before = 现在的能力去掉这一项，after = 现在的能力，
 * 用 LockSpots.newlyReachable(before, after) 统计"已发现的 N 个、未发现的 M 个"，按 unlockHintText 出文字（onUnlockHint 回调，
 * 组装根转 Toast）；已发现的里离主角最近的 UNLOCK_BLINK_COUNT（3）个在小地图上闪烁 UNLOCK_BLINK_SECONDS（10）秒，
 * 大地图上这次变金色的全部闪烁同样的时间（blinkAll）。
 *
 * 首次到达锁点的经验：收到 reachSpot 时给 lockSpotXp(锁点所在的区域等级) = 升级所需 × 0.3。
 * LockSpots 读档不发 reachSpot，所以读档不会重复给。
 *
 * 存档（Persistent，saveKey "lockSeen"）：看见过的锁点 id（排序）。读档不发回调、不给经验。
 * 跨 game 子目录只用结构接口（计划修订 #28）：锁点列表和 hasReached / newlyReachable（LockSpots 满足）、能力 mask 都是注入的。
 * 不依赖 Laya，可在 Node 里测试。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { ABILITY_BITS } from "../../data/Abilities";
import { lockSpotXp } from "../../data/Balance";
import {
    SIGHT_CHECK_INTERVAL, SIGHT_EYE_HEIGHT, SIGHT_FOG_DEFAULT, SIGHT_FOG_MUL, SIGHT_RAY_STEP, SIGHT_TARGET_HEIGHT,
    UNLOCK_BLINK_COUNT, UNLOCK_BLINK_SECONDS,
} from "../../data/Explore";
import { WP, biomeWeather } from "../../world/Biome";
import { groundY } from "../../world/WorldGen";

// ───────────────────────── 纯函数 ─────────────────────────

/**
 * 地形射线（设计 12 §3）：从 (ax, az) 地面上 eye 米看 (bx, bz) 地面上 target 米，中间每 step 米采样一次 ground，
 * 有一个采样点的地面高过视线就看不见。两端点本身不采样。ground 默认 world/WorldGen 的 groundY。
 */
export function lineOfSight(ax: number, az: number, bx: number, bz: number,
    ground: (x: number, z: number) => number = groundY,
    eye = SIGHT_EYE_HEIGHT, target = SIGHT_TARGET_HEIGHT, step = SIGHT_RAY_STEP): boolean {
    const dx = bx - ax, dz = bz - az;
    const len = Math.sqrt(dx * dx + dz * dz);
    const ya = ground(ax, az) + eye, yb = ground(bx, bz) + target;
    const n = Math.floor(len / step);
    for (let i = 1; i <= n; i++) {
        const t = i * step / len;
        if (t >= 1) break;
        if (ground(ax + dx * t, az + dz * t) > ya + (yb - ya) * t) return false;
    }
    return true;
}

/** 雾全白距离的上限（米），和 world/Weather 的 FOG_MAX 相同（加载边界在雾里） */
const FOG_CAP = SIGHT_FOG_DEFAULT;

/**
 * (x, z) 处的雾全白距离（米），按地貌的天气参数算（和 world/Weather 同一个公式，不算阵雨、阵沙的时间起伏）。
 * 平原 70 + 75 = 145，沼泽 30 + 85 = 115（再按持续的雨变近）
 */
export function fogWhiteAt(x: number, z: number): number {
    const w = biomeWeather(x, z);
    const rain = Math.min(1, w[WP.Rain]), dust = Math.min(1, w[WP.Dust]);
    const thick = Math.max(rain * 0.35, dust * 0.5);
    const start = w[WP.FogStart] * (1 - thick);
    const range = Math.min(w[WP.FogRange], FOG_CAP - start);
    return start + range;
}

/** 可见距离 = 雾全白距离 × 0.9（设计 12 §3）；雾距离不是正数（读不到）时按 SIGHT_FOG_DEFAULT（145 米） */
export function sightRange(fogEnd: number): number {
    return (fogEnd > 0 && isFinite(fogEnd) ? fogEnd : SIGHT_FOG_DEFAULT) * SIGHT_FOG_MUL;
}

/** 地图上锁点标记的状态 */
export type SpotMarkState = "unknown" | "locked" | "open" | "done";

/** 一个锁点在地图上的状态：到达过 ✓；没看见不画；看见了按能不能去分灰、金 */
export function spotMarkState(seen: boolean, reached: boolean, reachable: boolean): SpotMarkState {
    if (reached) return "done";
    if (!seen) return "unknown";
    return reachable ? "open" : "locked";
}

/**
 * 获得能力时的提示文字（设计 12 §4 第 3 条）。seen = 已发现的、因为这项能力变成可达的个数，unseen = 未发现的个数。
 * 两者都是 0 时返回 null（不提示）
 */
export function unlockHintText(seen: number, unseen: number): string | null {
    if (seen > 0 && unseen > 0) return `你之前见过的 ${seen} 个地方现在可以去了，出生单元里还有 ${unseen} 处等你发现`;
    if (seen > 0) return `你之前见过的 ${seen} 个地方现在可以去了`;
    if (unseen > 0) return `出生单元里有 ${unseen} 处新的地方可以去了，等你发现`;
    return null;
}

// ───────────────────────── 接口 ─────────────────────────

/** 锁点（LockSpotInfo 的子集） */
export interface SightSpot {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly needsMask: number;
    readonly stamina: number;
}

/** 锁点的到达状态和可达计算（game/world/LockSpots 满足） */
export interface SightLockSource {
    readonly spots: readonly SightSpot[];
    hasReached(id: string): boolean;
    newlyReachable(before: number, after: number, staminaMax?: number): string[];
}

/** 地图上的一个锁点标记（ui/Minimap 的 MapSpotMarker 满足） */
export interface SpotMarker {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    state: SpotMarkState;
    /** 小地图上正在闪烁（获得能力后最近的 3 个，10 秒） */
    blink: boolean;
    /** 大地图上正在闪烁（获得能力后这次变金色的全部，10 秒） */
    blinkBig: boolean;
}

export interface SpotSightOptions {
    locks: SightLockSource;
    /** 当前能力位掩码（Abilities.mask） */
    mask: () => number;
    /** (x, z) 处的雾全白距离（米）。不给时用 fogWhiteAt */
    fogEnd?: ((x: number, z: number) => number) | null;
    /** 地面高度，默认 groundY（测试注入平地、假山） */
    ground?: (x: number, z: number) => number;
    /** 区域等级（areaLevelAt），首次到达锁点经验用 */
    areaLevel: (x: number, z: number) => number;
    /** 给主角加经验（组装根：progression.gain + 升级时发 levelUp） */
    gainXp?: ((amount: number) => void) | null;
    /** 不监听 GameEvents（测试直接调 onAbilityGained / onReach） */
    noEvents?: boolean;
}

/** 存档内容 */
export interface SpotSightSave {
    v: number;
    seen: string[];
}

const FORMAT = 1;

// ───────────────────────── 逻辑 ─────────────────────────

export class SpotSight implements Persistent<SpotSightSave> {
    readonly saveKey = "lockSeen";
    /** 第一次看见某个锁点时调用（读档不调）。组装根可以在这里发 spotSeen 事件 */
    onSeen: ((spotId: string) => void) | null = null;
    /** 获得能力后的提示（文字非空时才调）。组装根：toast.event(text) */
    onUnlockHint: ((text: string, seen: number, unseen: number) => void) | null = null;
    /** 首次到达锁点给了经验后调用（提示用） */
    onReachXp: ((spotId: string, xp: number) => void) | null = null;

    /** 地图标记（每个锁点一个，顺序同锁点列表；对象不换，只改字段） */
    readonly markers: SpotMarker[];
    /** 累计时间（秒，帧 dt）：地图上金色问号的脉动、闪烁用 */
    time = 0;

    private seen = new Set<string>();
    private acc = SIGHT_CHECK_INTERVAL;   // 第一帧就检查一次
    private blinkLeft = 0;
    private px = 0;
    private pz = 0;
    private ground: (x: number, z: number) => number;
    private byId = new Map<string, number>();

    constructor(private opts: SpotSightOptions) {
        this.ground = opts.ground || groundY;
        this.markers = opts.locks.spots.map((s, i) => {
            this.byId.set(s.id, i);
            return { id: s.id, x: s.x, z: s.z, state: "unknown" as SpotMarkState, blink: false, blinkBig: false };
        });
        if (!opts.noEvents) {
            events.on("abilityGained", this, e => this.onAbilityGained(e.ability));
            events.on("reachSpot", this, e => this.onReach(e.spotId));
        }
    }

    destroy() {
        events.offAll(this);
    }

    /** 看见过这个锁点没有 */
    hasSeen(id: string): boolean {
        return this.seen.has(id);
    }

    /** 看见过的锁点数 */
    get seenCount(): number {
        return this.seen.size;
    }

    /** 大地图上的闪烁还剩多久（秒，> 0 时这次变金色的全部闪烁） */
    get blinkAll(): boolean {
        return this.blinkLeft > 0;
    }

    /** 每帧调用：dt = 帧秒数，(x, z) = 主角位置（米） */
    update(dt: number, x: number, z: number) {
        this.px = x;
        this.pz = z;
        if (dt > 0) {
            this.time += dt;
            if (this.blinkLeft > 0) {
                this.blinkLeft -= dt;
                if (this.blinkLeft <= 0) for (const m of this.markers) { m.blink = false; m.blinkBig = false; }
            }
            this.acc += dt;
        }
        if (this.acc < SIGHT_CHECK_INTERVAL) return;
        this.acc = 0;
        this.check(x, z);
        this.refresh();
    }

    /** 检查一次可见距离内的锁点（update 每 0.5 秒调一次；测试直接调） */
    check(x: number, z: number) {
        const fog = this.opts.fogEnd ? this.opts.fogEnd(x, z) : fogWhiteAt(x, z);
        const r = sightRange(fog), r2 = r * r;
        for (const s of this.opts.locks.spots) {
            if (this.seen.has(s.id)) continue;
            const dx = s.x - x, dz = s.z - z;
            if (dx * dx + dz * dz > r2) continue;
            if (!lineOfSight(x, z, s.x, s.z, this.ground)) continue;
            this.markSeen(s.id);
        }
    }

    /** 按当前能力、到达状态重算每个标记的 state（检查时、获得能力时、到达时调） */
    refresh() {
        const mask = this.opts.mask(), locks = this.opts.locks;
        const spots = locks.spots;
        for (let i = 0; i < spots.length; i++) {
            const s = spots[i];
            // 可达：needs ⊆ 已有能力 且 stamina ≤ 灵息上限（阶段 3 没有灵息上限，按无穷大，stamina 不挡）
            const reachable = (s.needsMask & ~mask) === 0;
            this.markers[i].state = spotMarkState(this.seen.has(s.id), locks.hasReached(s.id), reachable);
        }
    }

    /**
     * 获得能力 ability（abilityGained 的处理）：统计、提示、闪烁。返回 { seen, unseen }（测试用）。
     * 调用时 mask() 已经包含这项能力（Abilities.grant 先改位再发事件）
     */
    onAbilityGained(ability: string): { seen: number; unseen: number } {
        const after = this.opts.mask();
        const bit = Object.prototype.hasOwnProperty.call(ABILITY_BITS, ability) ? ABILITY_BITS[ability as keyof typeof ABILITY_BITS] : 0;
        const before = after & ~bit;
        const ids = this.opts.locks.newlyReachable(before, after);
        let seen = 0, unseen = 0;
        for (const m of this.markers) { m.blink = false; m.blinkBig = false; }
        const seenIdx: number[] = [];
        for (const id of ids) {
            if (this.seen.has(id)) {
                seen++;
                const i = this.byId.get(id);
                if (i !== undefined) seenIdx.push(i);
            } else unseen++;
        }
        this.refresh();
        if (seenIdx.length) {
            // 大地图：这次变金色的全部闪烁；小地图：离主角最近的 3 个闪烁
            for (const i of seenIdx) this.markers[i].blinkBig = true;
            const px = this.px, pz = this.pz, ms = this.markers;
            seenIdx.sort((a, b) => Math.hypot(ms[a].x - px, ms[a].z - pz) - Math.hypot(ms[b].x - px, ms[b].z - pz));
            for (let k = 0; k < seenIdx.length && k < UNLOCK_BLINK_COUNT; k++) ms[seenIdx[k]].blink = true;
            this.blinkLeft = UNLOCK_BLINK_SECONDS;
        }
        const text = unlockHintText(seen, unseen);
        if (text && this.onUnlockHint) this.onUnlockHint(text, seen, unseen);
        return { seen, unseen };
    }

    /** 到达锁点（reachSpot 的处理）：算看见，给首次到达经验。返回给的经验（不认识的锁点 0） */
    onReach(spotId: string): number {
        const i = this.byId.get(spotId);
        if (i === undefined) return 0;
        const s = this.opts.locks.spots[i];
        if (!this.seen.has(spotId)) this.markSeen(spotId);
        const xp = lockSpotXp(this.opts.areaLevel(s.x, s.z));
        if (this.opts.gainXp) this.opts.gainXp(xp);
        if (this.onReachXp) this.onReachXp(spotId, xp);
        this.refresh();
        return xp;
    }

    serialize(): SpotSightSave {
        return { v: FORMAT, seen: Array.from(this.seen).sort() };
    }

    /** 读档：坏数据逐项跳过；不在当前锁点列表里的 id 也保留（场景改了以后锁点可能暂时没摆）。不发回调 */
    deserialize(data: SpotSightSave | undefined): void {
        this.seen.clear();
        this.blinkLeft = 0;
        for (const m of this.markers) { m.blink = false; m.blinkBig = false; }
        if (data && typeof data === "object" && data.v === FORMAT && Array.isArray(data.seen)) {
            for (const id of data.seen) if (typeof id === "string" && id) this.seen.add(id);
        }
        this.acc = SIGHT_CHECK_INTERVAL;
        this.refresh();
    }

    private markSeen(id: string) {
        this.seen.add(id);
        if (this.onSeen) this.onSeen(id);
    }
}
