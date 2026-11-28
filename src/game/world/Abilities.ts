/**
 * 已获得的世界能力和元素（任务 3.3，设计 05 §2、§7；设计 17 §2"能力：已获得的世界能力、元素（位掩码）"）。
 *
 * - has(id)：有没有这项能力（实现计划 §3.1 第 3 条"通过注入的只读接口读状态"，例如 abilities.has(id)）
 * - mask()：能力位掩码（data/Abilities 的 ABILITY_BITS），交给寻路和可走判断（NavGrid、PathService 的 abilities 参数）
 * - grant(id)：授予，第一次授予时发 abilityGained，重复授予什么都不做；授予后请求保存（设计 17 §5"获得能力时"自动保存）
 * - 监听 bossKilled：first = true 时按 rewardFor(bossId) 授予。首领奖励表在 data/Bosses（3.6 在写），本类不 import 它，
 *   由组装根注入 rewardFor（见 docs/进度/3.3.md 集成说明）。first = false（重复击杀）不授予
 *
 * 元素（风、火、冰、雷）也是能力（data/Abilities 里的 wind、fire、ice、thunder），和其他能力存在同一个位掩码里。
 * 3.4 的元素切换现在用的是 data/Elements 的 DEFAULT_UNLOCKED_ELEMENTS（开局就有风火），接不接本类由规划者定。
 *
 * 存档（Persistent，saveKey "abilities"）：{ v: 1, m: 位掩码 }。位掩码按 ABILITY_BITS 解释，不认识的位（以后的新能力、坏数据）丢掉。
 * 读档不发 abilityGained（实现计划 §3.1 第 12 条：读档不发变化事件）。
 *
 * 不依赖 Laya，可在 Node 里测试。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { ABILITIES, ABILITY_BITS, AbilityId, NO_ABILITIES } from "../../data/Abilities";

/** 存档内容 */
export interface AbilitiesSave {
    /** 格式版本 */
    v: number;
    /** 已获得能力的位掩码 */
    m: number;
}

/** 首领 id → 奖励的能力 id；首领没有能力奖励时返回 null。组装根从 data/Bosses 包一层注入 */
export type BossRewardLookup = (bossId: string) => string | null;

/** 能力系统的只读接口（给寻路、锁点、UI 注入用；不要把整个 Abilities 传出去） */
export interface AbilitiesReader {
    has(id: string): boolean;
    mask(): number;
}

/** 存档格式版本 */
const FORMAT = 1;
/** 所有已知能力位的并集：读档时丢掉不认识的位 */
const ALL_BITS = ABILITIES.reduce((m, a) => m | ABILITY_BITS[a.id], 0);

/** id 是不是已知的能力 */
export function isAbilityId(id: string): id is AbilityId {
    return Object.prototype.hasOwnProperty.call(ABILITY_BITS, id);
}

export class Abilities implements Persistent<AbilitiesSave>, AbilitiesReader {
    readonly saveKey = "abilities";
    private bits = NO_ABILITIES;

    /**
     * @param rewardFor 首领奖励查询（组装根注入）；不传则 bossKilled 不授予任何能力
     */
    constructor(private rewardFor: BossRewardLookup | null = null) {
        events.on("bossKilled", this, e => this.onBossKilled(e.bossId, e.first));
    }

    destroy() {
        events.offAll(this);
    }

    /** 有没有能力 id；不认识的 id 返回 false */
    has(id: string): boolean {
        return isAbilityId(id) && (this.bits & ABILITY_BITS[id]) !== 0;
    }

    /** 能力位掩码（寻路、isWalkableFor 用） */
    mask(): number {
        return this.bits;
    }

    /** 已获得的能力 id，顺序同 data/Abilities 的 ABILITIES（能力面板、DEBUG 用） */
    list(): AbilityId[] {
        return ABILITIES.filter(a => (this.bits & ABILITY_BITS[a.id]) !== 0).map(a => a.id);
    }

    /**
     * 授予能力。第一次授予返回 true，发 abilityGained 并请求保存；已经有了或者 id 不认识返回 false，什么都不发。
     */
    grant(id: string): boolean {
        if (!isAbilityId(id)) {
            console.warn(`[Abilities] 不认识的能力 "${id}"，没有授予`);
            return false;
        }
        const bit = ABILITY_BITS[id];
        if (this.bits & bit) return false;
        this.bits |= bit;
        events.emit("abilityGained", { ability: id });
        events.emit("saveRequested", { reason: "abilityGained" });
        return true;
    }

    /** 首领被杀：首杀时按奖励表授予（重复击杀、没有奖励的首领不授予） */
    private onBossKilled(bossId: string, first: boolean) {
        if (!first || !this.rewardFor) return;
        const id = this.rewardFor(bossId);
        if (id) this.grant(id);
    }

    serialize(): AbilitiesSave {
        return { v: FORMAT, m: this.bits };
    }

    /** 读档：坏数据（版本不对、不是非负整数）按没有能力处理；不认识的位丢掉。不发事件 */
    deserialize(data: AbilitiesSave | undefined): void {
        this.bits = NO_ABILITIES;
        if (data === undefined) return;
        if (!data || typeof data !== "object" || data.v !== FORMAT || !Number.isInteger(data.m) || data.m < 0) {
            console.warn("[Abilities] 存档里的能力数据不对，按没有能力处理");
            return;
        }
        this.bits = data.m & ALL_BITS;
    }
}
