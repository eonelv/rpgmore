/**
 * 锁点奖励和隐藏宝箱（任务 5.12；设计 12 §3"✓ 锁点已完成：拿到奖励"、§7，16 §3.2 锁点宝箱，05 §4.4 灵视看见隐藏宝箱，08 §4–§5 锁点表）。
 *
 * 发奖：
 * - 锁点的 reward 查 data/Explore 的 SPOT_REWARDS。shrine（Shrines 管）、windmill（Windmill 管）和查不到的编号不在这里发。
 * - update(x, z) 每帧调用（在 LockSpots.update 之后）：锁点到达过（注入的 reached）、还没领、主角在 LOCK_REACH_RADIUS 内、
 *   宝箱看得见（隐藏宝箱要开着灵视）时，调注入的 sink 发奖。sink 返回 true = 发成了，记为已领、调 onClaimed；
 *   返回 false（背包满等）= 没发成，主角走出半径再走进来时重试（不每帧重试，避免刷屏）。
 * - 符文（5.6b 还没做）和传说图纸（占位）的回调可以不给：不给时不发、不记为已领，系统做好以后走过去就能领。
 * - 世界能力（ability，5.18：摘星峰顶给滑翔）：sink.ability 调 Abilities.grant；已经有这项能力时 grant 什么都不做，
 *   回调仍返回 true（记为已领），所以不会重复发 abilityGained。
 * - 按 reached 轮询而不是只听 reachSpot：旧存档里已经到过的锁点没领过奖励，走回去就能领。
 *
 * 隐藏宝箱（设计 05 §4.4）：kind "chest" 且 needs 里有 HIDDEN_CHEST_ABILITY（灵视）的锁点。
 * - chests：每个由本类发奖的宝箱锁点一个标记（chest、gear、rune、legendaryRecipe 类奖励的 chest 锁点），
 *   update 时刷新 visible（= 不是隐藏的，或者灵视开着）和 claimed。画宝箱模型的一方只画 visible && !claimed 的。
 * - 隐藏宝箱灵视关着时打不开（看不见就摸不着）；LockSpots 的到达判定用"已获得的能力"，不管灵视开没开，所以这里另判。
 *
 * 存档（Persistent，saveKey "spotRewards"）：已领奖励的锁点 id（排序）。旧存档没有这个键 → 都没领。
 * 存档里有、场景里没有的 id 原样保留。读档不调回调。剧情碎片收集情况由 loreIds() 从已领的锁点算出。
 *
 * 跨 game 子目录只用注入的函数（计划修订 #28）。不依赖 Laya，可在 Node 里测试。
 */
import type { Persistent } from "../../core/Save";
import { HIDDEN_CHEST_ABILITY, SPOT_REWARDS, SpotRewardDef } from "../../data/Explore";
import { LOCK_REACH_RADIUS } from "../../data/World";
import type { LockSpotInfo } from "../../world/LockStamps";

/** 发奖需要的锁点字段（LockSpotInfo 的子集） */
export type RewardSpotRef = Pick<LockSpotInfo, "id" | "x" | "z" | "kind" | "reward" | "needs">;

/** 本类负责发的奖励（去掉 shrine、windmill） */
export type SpotReward = Exclude<SpotRewardDef, { type: "shrine" } | { type: "windmill" }>;

/**
 * 发奖的回调（组装根实现）。返回 true = 发成了；false = 没发成（下次走进来重试）。
 */
export interface SpotRewardSink {
    /** 锁点宝箱：按 data/Drops 的来源表抽（rollSourceDrop(source, 区域等级, hash(spot.id), 0, …)），掉在锁点中心（loot.dropResult） */
    chest(spot: RewardSpotRef, source: "lockChest"): boolean;
    /** 一件指定品质的装备（generateItem，等级取主角等级，进背包；背包满返回 false） */
    gear(spot: RewardSpotRef, quality: "purple"): boolean;
    /** 剧情碎片：提示、记录（已领的记录在本类存档里） */
    lore(loreId: string, name: string, spot: RewardSpotRef): boolean;
    /** 技能符文（5.6b）：给符文 id。不给时这类奖励暂不发 */
    rune?: ((runeId: string, spot: RewardSpotRef) => boolean) | null;
    /** 传说词条图纸（占位，没有图纸系统）。不给时这类奖励暂不发 */
    legendaryRecipe?: ((spot: RewardSpotRef) => boolean) | null;
    /**
     * 世界能力（5.18，摘星峰顶给滑翔）：组装根调 Abilities.grant。已经有了也返回 true（记为已领），
     * 提示由 abilityGained 的演示横幅出（Tutorial），已经有了的不再发事件。不给时这类奖励暂不发
     */
    ability?: ((abilityId: string, spot: RewardSpotRef) => boolean) | null;
}

export interface SpotRewardsOptions {
    spots: readonly RewardSpotRef[];
    /** 锁点到达过没有（游戏里 id => lockSpots.hasReached(id)） */
    reached: (id: string) => boolean;
    /** 灵视开着没有（游戏里 () => spiritSight.active）；不给时按关着 */
    sightActive?: () => boolean;
    /** (x, z) 处的隐藏宝箱现在被别的效果显示出来没有（5.6b 鹰眼「洞察」：主角 30 米内）；不给时没有 */
    revealed?: (x: number, z: number) => boolean;
    sink: SpotRewardSink;
}

/** 地图 / 画面上的一个宝箱 */
export interface ChestMarker {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    /** 隐藏宝箱（要灵视才看得见） */
    readonly hidden: boolean;
    /** 现在看得见（不是隐藏的，或者灵视开着） */
    visible: boolean;
    /** 已经领过 */
    claimed: boolean;
}

export interface SpotRewardsSave {
    v: number;
    claimed: string[];
}

const FORMAT = 1;

/** 锁点 s 的奖励（本类发的那些）；shrine、windmill、查不到的返回 null */
export function spotReward(s: Pick<RewardSpotRef, "reward">): SpotReward | null {
    const d = Object.prototype.hasOwnProperty.call(SPOT_REWARDS, s.reward) ? SPOT_REWARDS[s.reward] : undefined;
    if (!d || d.type === "shrine" || d.type === "windmill") return null;
    return d;
}

/** 是不是隐藏宝箱：宝箱锁点、需要灵视 */
export function isHiddenChest(s: Pick<RewardSpotRef, "kind" | "needs">): boolean {
    return s.kind === "chest" && s.needs.indexOf(HIDDEN_CHEST_ABILITY) >= 0;
}

/** 领到奖励时的提示文字（组装根可以用；宝箱、紫装的具体物品由 sink 自己提示） */
export function spotRewardText(r: SpotReward): string {
    switch (r.type) {
        case "chest": return "打开了锁点宝箱";
        case "gear": return "打开了锁点宝箱：得到一件紫色装备";
        case "rune": return "得到了技能符文";
        case "lore": return `得到剧情碎片「${r.name}」`;
        case "legendaryRecipe": return "得到了传说词条图纸";
        case "ability": return "得到了新的能力";
    }
}

export class SpotRewards implements Persistent<SpotRewardsSave> {
    readonly saveKey = "spotRewards";
    /** 由本类发奖的宝箱锁点（画宝箱、灵视显示隐藏宝箱用） */
    readonly chests: ChestMarker[] = [];
    /** 领到奖励时调用（读档不调）：组装根请求保存、提示 */
    onClaimed: ((spotId: string, reward: SpotReward) => void) | null = null;

    private readonly entries: { spot: RewardSpotRef; reward: SpotReward; hidden: boolean; chest: ChestMarker | null }[] = [];
    private readonly claimed = new Set<string>();
    /** 这次在半径里没发成的锁点：走出半径后删掉，再走进来重试 */
    private readonly failed = new Set<string>();
    private readonly r2 = LOCK_REACH_RADIUS * LOCK_REACH_RADIUS;

    constructor(private readonly opts: SpotRewardsOptions) {
        for (const spot of opts.spots) {
            const reward = spotReward(spot);
            if (!reward) continue;
            const hidden = isHiddenChest(spot);
            let chest: ChestMarker | null = null;
            if (spot.kind === "chest") {
                chest = { id: spot.id, x: spot.x, z: spot.z, hidden, visible: !hidden, claimed: false };
                this.chests.push(chest);
            }
            this.entries.push({ spot, reward, hidden, chest });
        }
    }

    /** 领过没有 */
    isClaimed(id: string): boolean {
        return this.claimed.has(id);
    }

    /** id 这个宝箱现在看得见吗（不是本类的宝箱返回 false）；已领的也返回看得见与否，画不画由调用方看 claimed */
    chestVisible(id: string): boolean {
        const c = this.chests.find(m => m.id === id);
        return !!c && (!c.hidden || this.sight());
    }

    /** 隐藏宝箱的 id（列表顺序） */
    hiddenChestIds(): string[] {
        return this.chests.filter(c => c.hidden).map(c => c.id);
    }

    /** 已收集的剧情碎片 id（已领的 lore 锁点，列表顺序） */
    loreIds(): string[] {
        const out: string[] = [];
        for (const e of this.entries) if (e.reward.type === "lore" && this.claimed.has(e.spot.id)) out.push(e.reward.loreId);
        return out;
    }

    /** 每帧调用：主角位置 (x, z)（米）。刷新宝箱的 visible / claimed，在半径内的就发奖 */
    update(x: number, z: number): void {
        const sight = this.sight();
        for (const e of this.entries) {
            const id = e.spot.id;
            const visible = !e.hidden || sight || (!!this.opts.revealed && this.opts.revealed(e.spot.x, e.spot.z));
            if (e.chest) { e.chest.visible = visible; e.chest.claimed = this.claimed.has(id); }
            if (this.claimed.has(id)) continue;
            const dx = x - e.spot.x, dz = z - e.spot.z;
            if (dx * dx + dz * dz > this.r2) { this.failed.delete(id); continue; }
            if (!visible || this.failed.has(id) || !this.opts.reached(id)) continue;
            const ok = this.grant(e.spot, e.reward);
            if (ok === null) continue;   // 回调没给（符文、图纸系统还没做）：不算失败，系统做好后马上能领
            if (!ok) { this.failed.add(id); continue; }
            this.claimed.add(id);
            if (e.chest) e.chest.claimed = true;
            if (this.onClaimed) this.onClaimed(id, e.reward);
        }
    }

    serialize(): SpotRewardsSave {
        return { v: FORMAT, claimed: Array.from(this.claimed).sort() };
    }

    /** 读档：坏数据按都没领处理；场景里没有的 id 也保留；不调回调 */
    deserialize(data: SpotRewardsSave | undefined): void {
        this.claimed.clear();
        this.failed.clear();
        if (data && typeof data === "object" && data.v === FORMAT && Array.isArray(data.claimed)) {
            for (const id of data.claimed) if (typeof id === "string" && id) this.claimed.add(id);
        }
        for (const c of this.chests) c.claimed = this.claimed.has(c.id);
    }

    private sight(): boolean {
        return !!this.opts.sightActive && this.opts.sightActive();
    }

    /** 调回调发奖；回调没给返回 null */
    private grant(spot: RewardSpotRef, r: SpotReward): boolean | null {
        const s = this.opts.sink;
        switch (r.type) {
            case "chest": return s.chest(spot, r.source);
            case "gear": return s.gear(spot, r.quality);
            case "lore": return s.lore(r.loreId, r.name, spot);
            case "rune": return s.rune ? s.rune(r.runeId, spot) : null;
            case "legendaryRecipe": return s.legendaryRecipe ? s.legendaryRecipe(spot) : null;
            case "ability": return s.ability ? s.ability(r.abilityId, spot) : null;
        }
    }
}
