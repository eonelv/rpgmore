/**
 * 风铃石（传送点，任务 3.9b；设计 12 §5，08 §2，计划修订 #66、#105）。
 *
 * - 激活：interact()——主角在 WAYSTONE_INTERACT_RANGE（4 米）内时激活最近的风铃石（永久，存档），调 onActivated。
 *   交互键和 NPC 交谈、砍树是同一个 interact，优先级 NPC > 风铃石 > 砍树（interactTarget，组装根按它接，见 docs/进度/3.9.md）。
 * - 传送：requestTeleport(i)——大地图上点了第 i 个已激活的风铃石（ui/Minimap.waystoneAt 给下标）。
 *   战斗中（注入的 inCombat，游戏里是 !PlayerLife.outOfCombat：5 秒内受过或造成过伤害）、死亡中、已经在读条时拒绝（返回原因）。
 *   读条 TELEPORT_CAST_SECONDS（2 秒，帧 dt 累计）；读条中移动超过 TELEPORT_MOVE_CANCEL（0.3 米）、受伤、进入战斗都取消。
 *   读条结束调 onTeleport(x, z)（落点 = 风铃石东边 TELEPORT_LAND_OFFSET 米），由组装根移动主角、预热块、镜头对准。
 *   不做一键前往（计划修订 #105），传送只能去已激活的风铃石。
 * - 复活点：nearestActive(x, z)——离死亡位置最近的已激活风铃石，PlayerLife 的 respawnAt 用它；没有时 PlayerLife 退回出生点。
 * - 补药瓶：update 里主角在已激活风铃石 WAYSTONE_REFILL_RANGE（6 米）内时调 refill（游戏里是 PlayerLife.refillPotions），
 *   每次走进范围补一次（计划修订 #66）。
 * - 地图：markers（每个风铃石一个，满足 ui/Minimap 的 MapWaystoneSource），只画 active 的。
 * - 存档（Persistent，saveKey "waystones"）：已激活的风铃石 id（排序）。读档不调 onActivated。
 *
 * 不依赖 Laya；跨 game 子目录只用注入的函数（计划修订 #28）。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { Vec2 } from "../../core/Types";
import {
    TELEPORT_CAST_SECONDS, TELEPORT_LAND_OFFSET, TELEPORT_MOVE_CANCEL, WAYSTONE_INTERACT_RANGE, WAYSTONE_REFILL_RANGE, WaystoneInfo,
} from "../../data/Explore";

/**
 * interact 键这一下做什么（优先级 NPC > 风铃石 > 砍树；对话开着时什么都不做）。
 * nearResource（4.3，可选，默认 false）：附近有能按键采的资源点时，排在风铃石之后、砍树之前返回 "resource"。
 * 不传时返回值和以前完全一样。观天石由组装根另判，完整顺序见 game/world/Resources 的 interactPriority
 */
export function interactTarget(nearNpc: boolean, dialogOpen: boolean, nearWaystone: boolean, nearResource = false): "talk" | "waystone" | "resource" | "chop" | "none" {
    if (dialogOpen) return "none";
    if (nearNpc) return "talk";
    if (nearWaystone) return "waystone";
    return nearResource ? "resource" : "chop";
}

/** 传送被拒绝 / 取消的原因 */
export type TeleportBlock = "inactive" | "combat" | "dead" | "casting" | "moved" | "hurt";

/** 拒绝、取消时的提示文字 */
export function teleportBlockText(r: TeleportBlock): string {
    switch (r) {
        case "inactive": return "这块风铃石还没有激活";
        case "combat": return "战斗中不能传送";
        case "dead": return "倒地中不能传送";
        case "casting": return "正在传送";
        case "moved": return "移动了，传送取消";
        case "hurt": return "受到攻击，传送取消";
    }
}

/** 激活时的提示文字 */
export function waystoneActivatedText(name: string): string {
    return `风铃石已激活：${name}（打开大地图点它可以传送回来）`;
}

/** 地图上的一个风铃石（ui/Minimap 的 MapWaystone） */
export interface WaystoneMarker {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly label: string;
    active: boolean;
}

export interface WaystonesOptions {
    /** 主角位置（每帧读） */
    pos: Vec2;
    /** 战斗中（游戏里 () => !life.outOfCombat） */
    inCombat: () => boolean;
    /** 死亡 / 倒地中（游戏里 () => player.dead || life.downed） */
    dead?: () => boolean;
    /** 补满药瓶（游戏里 () => life.refillPotions()） */
    refill?: (() => void) | null;
    /** 不监听 playerHurt（测试直接调 onHurt） */
    noEvents?: boolean;
}

export interface WaystonesSave {
    v: number;
    active: string[];
}

const FORMAT = 1;

export class Waystones implements Persistent<WaystonesSave> {
    readonly saveKey = "waystones";
    readonly markers: WaystoneMarker[];
    /** 激活时调用（读档不调）：组装根出提示 toast.event(waystoneActivatedText(name))、请求保存 */
    onActivated: ((id: string, name: string) => void) | null = null;
    /** 存档里有、场景里没有的风铃石 id（原样写回） */
    private readonly unknown: string[] = [];
    /** 读条开始（组装根显示读条、音效） */
    onCastStart: ((index: number) => void) | null = null;
    /** 读条被取消（原因见 TeleportBlock，组装根出提示） */
    onCastCancel: ((reason: TeleportBlock) => void) | null = null;
    /** 读条结束：把主角移到 (x, z)（组装根：移动主角、取消寻路、预热块、镜头 snap、天气 update(0)） */
    onTeleport: ((x: number, z: number, index: number) => void) | null = null;

    private castIndex = -1;
    private castT = 0;
    private castX = 0;
    private castZ = 0;
    /** 主角上一帧在不在某个已激活风铃石的补药范围里（走进范围那一下补一次） */
    private inRefill = false;
    private landing: Vec2 = { x: 0, z: 0 };

    constructor(stones: readonly WaystoneInfo[], private opts: WaystonesOptions) {
        this.markers = stones.map(s => ({ id: s.id, x: s.x, z: s.z, label: s.name, active: false }));
        if (!opts.noEvents) events.on("playerHurt", this, () => this.onHurt());
    }

    destroy() {
        events.offAll(this);
    }

    /** 已激活的个数 */
    get activeCount(): number {
        let n = 0;
        for (const m of this.markers) if (m.active) n++;
        return n;
    }

    isActive(id: string): boolean {
        const m = this.markers.find(w => w.id === id);
        return !!m && m.active;
    }

    /** 正在读条（-1 = 没有）；castProgress 0~1（读条 UI 用） */
    get casting(): number { return this.castIndex; }
    get castProgress(): number { return this.castIndex < 0 ? 0 : Math.min(1, this.castT / TELEPORT_CAST_SECONDS); }

    /** 交互范围内最近的风铃石下标（激活没激活都算），没有返回 -1。组装根判断 interactTarget 的 nearWaystone 用 */
    nearestInRange(x: number, z: number, range = WAYSTONE_INTERACT_RANGE): number {
        let best = -1, bestD = range * range;
        const ms = this.markers;
        for (let i = 0; i < ms.length; i++) {
            const dx = ms[i].x - x, dz = ms[i].z - z, d = dx * dx + dz * dz;
            if (d <= bestD) { bestD = d; best = i; }
        }
        return best;
    }

    /**
     * 按交互键：交互范围内有风铃石时返回 true（这一帧用掉交互键，不砍树）；还没激活的就激活。
     * 没有风铃石在范围内返回 false
     */
    interact(): boolean {
        const p = this.opts.pos;
        const i = this.nearestInRange(p.x, p.z);
        if (i < 0) return false;
        const m = this.markers[i];
        if (!m.active) {
            m.active = true;
            if (this.onActivated) this.onActivated(m.id, m.label);
        }
        return true;
    }

    /** 离 (x, z) 最近的已激活风铃石；没有时 null（复活点用） */
    nearestActive(x: number, z: number): WaystoneMarker | null {
        let best: WaystoneMarker | null = null, bestD = Infinity;
        for (const m of this.markers) {
            if (!m.active) continue;
            const d = (m.x - x) * (m.x - x) + (m.z - z) * (m.z - z);
            if (d < bestD) { bestD = d; best = m; }
        }
        return best;
    }

    /** 风铃石 m 旁边的落点（传送、复活都落在这里，不站在石头上）。返回的对象复用 */
    landingOf(m: { x: number; z: number }): Vec2 {
        this.landing.x = m.x + TELEPORT_LAND_OFFSET;
        this.landing.z = m.z;
        return this.landing;
    }

    /** 复活点（PlayerLife 的 respawnAt）：离死亡位置最近的已激活风铃石的落点；没有时 null（PlayerLife 用出生点） */
    respawnAt(x: number, z: number): Vec2 | null {
        const m = this.nearestActive(x, z);
        return m ? { x: m.x + TELEPORT_LAND_OFFSET, z: m.z } : null;
    }

    /** 大地图上点了第 index 个风铃石：开始读条。返回 null = 开始了；否则是拒绝的原因 */
    requestTeleport(index: number): TeleportBlock | null {
        const m = this.markers[index];
        if (!m || !m.active) return "inactive";
        if (this.opts.dead && this.opts.dead()) return "dead";
        if (this.opts.inCombat()) return "combat";
        if (this.castIndex >= 0) return "casting";
        this.castIndex = index;
        this.castT = 0;
        this.castX = this.opts.pos.x;
        this.castZ = this.opts.pos.z;
        if (this.onCastStart) this.onCastStart(index);
        return null;
    }

    /** 取消读条（组装根：打开面板、翻滚等也可以调） */
    cancelCast(reason: TeleportBlock = "moved") {
        if (this.castIndex < 0) return;
        this.castIndex = -1;
        this.castT = 0;
        if (this.onCastCancel) this.onCastCancel(reason);
    }

    /** 主角受伤（playerHurt 的处理）：读条中就取消 */
    onHurt() {
        if (this.castIndex >= 0) this.cancelCast("hurt");
    }

    /** 每帧调用：dt = 玩法 dt（gdt）。推进读条、检查取消条件、走进已激活风铃石旁边时补药瓶 */
    update(dt: number) {
        const p = this.opts.pos;
        // 补药瓶：走进范围那一下补一次（站着不动不会每帧调 refill）
        const near = this.nearActiveWithin(p.x, p.z, WAYSTONE_REFILL_RANGE);
        if (near && !this.inRefill && this.opts.refill && !(this.opts.dead && this.opts.dead())) this.opts.refill();
        this.inRefill = near;
        if (this.castIndex < 0 || !(dt > 0)) return;
        const dx = p.x - this.castX, dz = p.z - this.castZ;
        if (dx * dx + dz * dz > TELEPORT_MOVE_CANCEL * TELEPORT_MOVE_CANCEL) { this.cancelCast("moved"); return; }
        if (this.opts.dead && this.opts.dead()) { this.cancelCast("dead"); return; }
        if (this.opts.inCombat()) { this.cancelCast("combat"); return; }
        this.castT += dt;
        if (this.castT < TELEPORT_CAST_SECONDS) return;
        const i = this.castIndex;
        this.castIndex = -1;
        this.castT = 0;
        const l = this.landingOf(this.markers[i]);
        // 落点就在风铃石旁边：落地后的下一帧主角进入补药范围，补一次药（进入范围只补一次，3.9 复核建议 3 改注释）
        if (this.onTeleport) this.onTeleport(l.x, l.z, i);
    }

    serialize(): WaystonesSave {
        const ids = this.markers.filter(m => m.active).map(m => m.id);
        for (const id of this.unknown) if (ids.indexOf(id) < 0) ids.push(id);
        return { v: FORMAT, active: ids.sort() };
    }

    /**
     * 读档：坏数据按没有激活处理。不在场景里的 id 原样保留、下次保存时写回（场景临时移除或改摆放后不丢存档，
     * 和 LockSpots、SpotSight 一致，3.9 复核建议 2）。不调 onActivated
     */
    deserialize(data: WaystonesSave | undefined): void {
        for (const m of this.markers) m.active = false;
        this.unknown.length = 0;
        this.castIndex = -1;
        this.castT = 0;
        this.inRefill = false;
        if (!data || typeof data !== "object" || data.v !== FORMAT || !Array.isArray(data.active)) return;
        for (const id of data.active) {
            if (typeof id !== "string") continue;
            const m = this.markers.find(w => w.id === id);
            if (m) m.active = true;
            else if (id && this.unknown.indexOf(id) < 0) this.unknown.push(id);
        }
    }

    private nearActiveWithin(x: number, z: number, r: number): boolean {
        const r2 = r * r;
        for (const m of this.markers) {
            if (!m.active) continue;
            const dx = m.x - x, dz = m.z - z;
            if (dx * dx + dz * dz <= r2) return true;
        }
        return false;
    }
}
