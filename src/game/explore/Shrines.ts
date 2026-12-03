/**
 * 神龛（任务 5.12；设计 05 §3"每座神龛 +10"，12 §6）。
 *
 * - 神龛就是 kind "shrine" 的锁点（长风原的灌木洞、浮石，赤枫丘的灌木迷宫、滑翔落点，tools/scene/layout311 的 LOCK_LAYOUT）。
 * - 激活：update() 每帧查一次，锁点"到达过"（注入的 reached，游戏里是 LockSpots.hasReached）而神龛还没激活时激活它：
 *   灵息上限 = BASE_STAMINA + 已激活数 × SHRINE_STAMINA_BONUS，写进注入的灵息对象（Player.stamina）的 max，
 *   当前灵息回满（5.12 定：激活时给一次满灵息，让玩家马上感觉到上限变了），发 shrineActivated{spotId, newMax}，调 onActivated。
 *   按 reached 轮询而不是只听 reachSpot：旧存档里已经到过神龛、但没有 "shrines" 键时，读档后第一帧补激活（reachSpot 读档不会重发）。
 * - 首次激活的经验（设计 12 §6）：到达锁点时 SpotSight 已经按 lockSpotXp 给过，这里不重复给。
 * - 存档（Persistent，saveKey "shrines"）：已激活的神龛 id（排序）。旧存档没有这个键 → 按没有激活处理。
 *   存档里有、场景里没有的 id 原样保留、照样算进上限（灵息上限是永久成长，场景临时移除神龛不该让上限掉下去）。
 *   读档不发事件、不调 onActivated，但会把上限写进灵息对象。
 *
 * 跨 game 子目录只用注入的函数和结构接口（计划修订 #28）。不依赖 Laya，可在 Node 里测试。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { BASE_STAMINA } from "../../data/Balance";
import { SHRINE_STAMINA_BONUS } from "../../data/Explore";
import type { LockSpotInfo } from "../../world/LockStamps";

/** 神龛判断需要的锁点字段（LockSpotInfo 的子集） */
export type ShrineSpotRef = Pick<LockSpotInfo, "id" | "kind">;

/** 灵息对象：game/actors/Stamina 满足这个形状 */
export interface ShrineStamina {
    max: number;
    value: number;
}

export interface ShrinesOptions {
    /** 场景里的锁点（只取 kind "shrine" 的） */
    spots: readonly ShrineSpotRef[];
    /** 锁点到达过没有（游戏里 id => lockSpots.hasReached(id)） */
    reached: (id: string) => boolean;
    /** 灵息对象（游戏里 player.stamina）；不给时只算 staminaMax，不写 */
    stamina?: ShrineStamina | null;
}

export interface ShrinesSave {
    v: number;
    active: string[];
}

const FORMAT = 1;

/** n 座神龛激活后的灵息上限 */
export function shrineStaminaMax(n: number): number {
    return BASE_STAMINA + Math.max(0, n) * SHRINE_STAMINA_BONUS;
}

/** 激活时的提示文字 */
export function shrineActivatedText(newMax: number): string {
    return `神龛激活了：灵息上限 +${SHRINE_STAMINA_BONUS}（现在 ${newMax}）`;
}

export class Shrines implements Persistent<ShrinesSave> {
    readonly saveKey = "shrines";
    /** 场景里的神龛 id（列表顺序） */
    readonly ids: readonly string[];
    /** 激活时调用（读档不调）：组装根出提示 toast.event(shrineActivatedText(newMax))、请求保存 */
    onActivated: ((spotId: string, newMax: number) => void) | null = null;
    private readonly active = new Set<string>();
    private stamina: ShrineStamina | null;

    constructor(private readonly opts: ShrinesOptions) {
        this.ids = opts.spots.filter(s => s.kind === "shrine").map(s => s.id);
        this.stamina = opts.stamina ?? null;
        this.apply();
    }

    /** 已激活的神龛数（含存档里有、场景里没有的） */
    get count(): number {
        return this.active.size;
    }

    /** 当前的灵息上限（SpotSight / LockSpots 的 staminaMax 参数也用这个） */
    get staminaMax(): number {
        return shrineStaminaMax(this.active.size);
    }

    isActive(id: string): boolean {
        return this.active.has(id);
    }

    /** 换灵息对象（主角重建时）：马上写入当前上限 */
    setStamina(stamina: ShrineStamina | null): void {
        this.stamina = stamina;
        this.apply();
    }

    /** 每帧调用（在 LockSpots.update 之后）：到达过而没激活的神龛激活 */
    update(): void {
        for (const id of this.ids) {
            if (!this.active.has(id) && this.opts.reached(id)) this.activate(id);
        }
    }

    /** 激活一座神龛（已激活或不是神龛返回 false） */
    activate(id: string): boolean {
        if (this.active.has(id) || this.ids.indexOf(id) < 0) return false;
        this.active.add(id);
        const newMax = this.staminaMax;
        this.apply();
        if (this.stamina) this.stamina.value = this.stamina.max;
        events.emit("shrineActivated", { spotId: id, newMax });
        if (this.onActivated) this.onActivated(id, newMax);
        return true;
    }

    serialize(): ShrinesSave {
        return { v: FORMAT, active: Array.from(this.active).sort() };
    }

    /** 读档：坏数据按没有激活处理；不发事件。写入灵息上限（当前值超过上限时压到上限） */
    deserialize(data: ShrinesSave | undefined): void {
        this.active.clear();
        if (data && typeof data === "object" && data.v === FORMAT && Array.isArray(data.active)) {
            for (const id of data.active) if (typeof id === "string" && id) this.active.add(id);
        }
        this.apply();
    }

    /** 把上限写进灵息对象 */
    private apply(): void {
        const s = this.stamina;
        if (!s) return;
        s.max = this.staminaMax;
        if (s.value > s.max) s.value = s.max;
    }
}
