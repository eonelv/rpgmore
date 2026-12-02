/**
 * 天赋加点、重置、效果结算（设计 04 §4.1、§4.2）。纯逻辑，实现 core/Save 的 Persistent（saveKey "talents"）。
 *
 * - 加点：check 门槛（等级点数、层门槛、层内上限、系已开放），emit talentChanged。
 * - 重置：清零全部点，每个被清掉的天赋各发一次 talentChanged（points 0）；营火旁免费（atCampfire 由调用方传入）。
 * - 开放：箭术系开局；元素系镜中客首杀后；游侠系古藤之母首杀后（计划修订 #113）。首杀状态由调用方注入（defeated 回调）。
 * - 效果结算：汇总已点天赋，给 Stats 的 talentBonus（静态属性加成），以及一组纯函数算出需要 5.1 等接线的数值。
 *
 * 等级、境界从外部注入（game/combat/Progression 的 getter），本文件不 import Progression（计划修订 #28：不 import 具体类）。
 * 不依赖 Laya；只 import data/ 和 core/GameEvents、core/Save 的类型与纯函数。不用 Math.random。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import {
    HIGH_GROUND_MIN_HEIGHT, SLOT_COUNT, TIER_COUNT, PER_TIER_GATE, TALENT_TREES, TalentTreeId, TREE_UNLOCK,
    maxPerTalent, talentDef, talentPoints, talentTree,
} from "../../data/Talents";
import type { StatBonus } from "./Stats";

/** 存档结构：tree → 扁平点数数组（长度 TIER_COUNT×SLOT_COUNT，索引 (tier-1)*SLOT_COUNT+slot） */
export type TalentsSave = Record<string, number[]>;

/** 加点失败原因（中文，可直接显示） */
export type SpendError =
    | "noPoint"      // 没有可用天赋点
    | "locked"       // 这个系还没开放
    | "gate"         // 没到这一层的门槛
    | "capped"       // 这个天赋已到上限
    | "badTarget";   // tree/tier/slot 越界

/** 加点结果 */
export interface SpendResult {
    ok: boolean;
    /** 失败原因（ok 为 false 时有） */
    error?: SpendError;
    /** 成功时：加点后这个天赋的点数 */
    points?: number;
}

/** 外部注入：首领是否已被打过（BossRecords.defeated），用于判断系是否开放 */
export type DefeatedFn = (bossId: string) => boolean;
/** 外部注入：当前等级、境界（Progression） */
export interface LevelSource {
    readonly level: number;
    readonly realm: number;
}

const FLAT_LEN = TIER_COUNT * SLOT_COUNT;

function idx(tier: number, slot: number): number {
    return (tier - 1) * SLOT_COUNT + slot;
}

/**
 * 天赋状态：每系一份扁平点数数组。
 * @param src 等级、境界来源（Progression）
 * @param defeated 首领首杀查询（BossRecords.defeated），用来判断系是否开放
 */
export class Talents implements Persistent<TalentsSave> {
    readonly saveKey = "talents";

    private readonly src: LevelSource;
    private readonly defeated: DefeatedFn;
    /** tree id → 扁平点数数组 */
    private readonly pts = new Map<TalentTreeId, number[]>();

    constructor(src: LevelSource, defeated: DefeatedFn) {
        this.src = src;
        this.defeated = defeated;
        for (const t of TALENT_TREES) this.pts.set(t.id, new Array(FLAT_LEN).fill(0));
    }

    /** 这个系是否已开放（开局开放的返回 true；否则看对应首领是否首杀） */
    unlocked(tree: TalentTreeId | string): boolean {
        if (!talentTree(tree)) return false;
        const boss = TREE_UNLOCK[tree as TalentTreeId];
        return boss === null || this.defeated(boss);
    }

    /** 某个天赋当前点数（越界或系不存在返回 0） */
    pointsAt(tree: TalentTreeId | string, tier: number, slot: number): number {
        const arr = this.pts.get(tree as TalentTreeId);
        if (!arr || !talentDef(tree, tier, slot)) return 0;
        return arr[idx(tier, slot)];
    }

    /** 某个系已投入的总点数 */
    treeSpent(tree: TalentTreeId | string): number {
        const arr = this.pts.get(tree as TalentTreeId);
        if (!arr) return 0;
        let s = 0;
        for (const v of arr) s += v;
        return s;
    }

    /** 全部系已投入的总点数 */
    spent(): number {
        let s = 0;
        this.pts.forEach(arr => { for (const v of arr) s += v; });
        return s;
    }

    /** 当前等级、境界给的总天赋点 */
    totalPoints(): number {
        return talentPoints(this.src.level, this.src.realm);
    }

    /** 还能用的天赋点 */
    available(): number {
        return Math.max(0, this.totalPoints() - this.spent());
    }

    /** 第 N 层门槛：本系要投入 PER_TIER_GATE × (N − 1) 点 */
    tierGate(tier: number): number {
        return PER_TIER_GATE * Math.max(0, tier - 1);
    }

    /** 这一层是否已解锁（本系投入够门槛） */
    tierUnlocked(tree: TalentTreeId | string, tier: number): boolean {
        return this.treeSpent(tree) >= this.tierGate(tier);
    }

    /**
     * 这个天赋能不能点（不实际加点）。按顺序检查：目标合法 → 系开放 → 有可用点 → 没到层内上限 → 到了层门槛。
     */
    canSpend(tree: TalentTreeId | string, tier: number, slot: number): SpendError | null {
        const arr = this.pts.get(tree as TalentTreeId);
        if (!arr || !talentDef(tree, tier, slot)) return "badTarget";
        if (!this.unlocked(tree)) return "locked";
        if (this.available() <= 0) return "noPoint";
        if (arr[idx(tier, slot)] >= maxPerTalent(tier)) return "capped";
        if (this.treeSpent(tree) < this.tierGate(tier)) return "gate";
        return null;
    }

    /** 加 1 点。成功时 emit talentChanged（points 为加点后的值） */
    spend(tree: TalentTreeId | string, tier: number, slot: number): SpendResult {
        const err = this.canSpend(tree, tier, slot);
        if (err) return { ok: false, error: err };
        const arr = this.pts.get(tree as TalentTreeId)!;
        const n = ++arr[idx(tier, slot)];
        events.emit("talentChanged", { tree: tree as string, tier, slot, points: n });
        return { ok: true, points: n };
    }

    /**
     * 重置全部天赋，点数清零。营火旁免费（atCampfire 为 true 才执行，由调用方判断"是否在营火旁"）。
     * 每个被清掉（原来有点）的天赋各发一次 talentChanged（points 0）。
     * @returns 是否执行了重置（atCampfire 为 false 时不执行，返回 false）
     */
    reset(atCampfire: boolean): boolean {
        if (!atCampfire) return false;
        this.pts.forEach((arr, tree) => {
            for (let tier = 1; tier <= TIER_COUNT; tier++) {
                for (let slot = 0; slot < SLOT_COUNT; slot++) {
                    const i = idx(tier, slot);
                    if (arr[i] > 0) {
                        arr[i] = 0;
                        events.emit("talentChanged", { tree, tier, slot, points: 0 });
                    }
                }
            }
        });
        return true;
    }

    serialize(): TalentsSave {
        const out: TalentsSave = {};
        for (const t of TALENT_TREES) out[t.id] = this.pts.get(t.id)!.slice();
        return out;
    }

    /**
     * 恢复。坏数据逐条修正不抛异常：不是对象 → 全清零；某系不是数组 → 这系清零；
     * 单项不是非负有限数 → 按 0；小数向下取整；超过该层上限 → 截到上限；多余的索引忽略。
     * 不校验门槛和总点数（存档可能来自更高等级 / 不同开放状态，按原样恢复已点的）。
     */
    deserialize(data: TalentsSave | undefined): void {
        for (const t of TALENT_TREES) this.pts.get(t.id)!.fill(0);
        if (!data || typeof data !== "object" || Array.isArray(data)) return;
        for (const t of TALENT_TREES) {
            const raw = (data as Record<string, unknown>)[t.id];
            if (!Array.isArray(raw)) continue;
            const arr = this.pts.get(t.id)!;
            for (let tier = 1; tier <= TIER_COUNT; tier++) {
                for (let slot = 0; slot < SLOT_COUNT; slot++) {
                    const i = idx(tier, slot);
                    const v = raw[i];
                    if (typeof v !== "number" || !isFinite(v) || v <= 0) continue;
                    arr[i] = Math.min(maxPerTalent(tier), Math.floor(v));
                }
            }
        }
    }
}

/**
 * 已点天赋里能直接进 Stats 的静态属性加成（设计 04 §4.2），按 Stats 字段汇总：
 * 锐目 → critRate，快弦 → attackSpeed，心算 → critDmg，精研 → mastery，长息 → maxStamina，健步 → moveSpeed。
 * 其中快弦、长息、健步对应的 attackSpeed、maxStamina、moveSpeed 游戏里还没有读取方（ui/panels/PanelData 的 UNAPPLIED_STATS），
 * 所以表里 wired 为 false、面板标"（未生效）"；数值照样写进 Stats，读取方接上后自动生效。
 * 其余天赋（战斗循环内的增伤、移动/地形相关的）不在这里，留给各自的接线任务。
 * 返回值直接加到 Stats（recalc 的结果上），是 game/combat/Stats.applyTalentBonus 的入参。
 */
export function talentStatBonus(t: Talents): StatBonus {
    const pt = (tree: TalentTreeId, tier: number, slot: number) => t.pointsAt(tree, tier, slot);
    const d = talentDef;
    const per = (tree: TalentTreeId, tier: number, slot: number) => {
        const def = d(tree, tier, slot);
        return def ? def.perPoint : 0;
    };
    return {
        critRate: pt("archery", 1, 0) * per("archery", 1, 0),      // 锐目
        attackSpeed: pt("archery", 1, 1) * per("archery", 1, 1),   // 快弦
        critDmg: pt("archery", 2, 2) * per("archery", 2, 2),       // 心算
        mastery: pt("element", 1, 0) * per("element", 1, 0),       // 精研
        maxStamina: pt("ranger", 1, 0) * per("ranger", 1, 0),      // 长息
        moveSpeed: pt("ranger", 1, 2) * per("ranger", 1, 2),       // 健步
    };
}

// ---------------- 未接线效果的纯函数（接收 5.1 等将来注入的数值，不改 Player.ts） ----------------

/**
 * 游侠·水性/岩手：游泳、攀爬灵息消耗倍率（设计 04 §4.2，每点 −10%，最低 0）。
 * 5.1 的移动状态机把基础消耗乘以这个倍率。
 * @param swimPoints 水性点数（tier2 slotB）
 * @param climbPoints 岩手点数（tier2 slotC）
 */
export function locomotionStaminaMul(swimPoints: number, climbPoints: number): { swim: number; climb: number } {
    const swimPer = talentDef("ranger", 2, 1)!.perPoint;
    const climbPer = talentDef("ranger", 2, 2)!.perPoint;
    return {
        swim: Math.max(0, 1 - Math.max(0, swimPoints) * swimPer),
        climb: Math.max(0, 1 - Math.max(0, climbPoints) * climbPer),
    };
}

/**
 * 游侠·疾行：游泳和攀爬速度倍率（每点 +7%）。5.1 注入基础速度，乘以它。
 * @param dashPoints 疾行点数（tier3 slotA）
 */
export function swimClimbSpeedMul(dashPoints: number): number {
    return 1 + Math.max(0, dashPoints) * talentDef("ranger", 3, 0)!.perPoint;
}

/**
 * 游侠·鹰隼：滑翔距离倍率（每点 +50%）。5.1 滑翔逻辑注入基础距离。
 * @param hawkPoints 鹰隼点数（tier5 slotB）
 */
export function glideDistanceMul(hawkPoints: number): number {
    return 1 + Math.max(0, hawkPoints) * talentDef("ranger", 5, 1)!.perPoint;
}

/**
 * 游侠·居高：比目标高 heightDiff 米时的伤害倍率（高出 HIGH_GROUND_MIN_HEIGHT 米以上才生效，每点 +7%）。
 * 战斗循环注入玩家与目标的高度差。
 * @param highGroundPoints 居高点数（tier4 slotA）
 * @param heightDiff 玩家高出目标的米数（可负）
 */
export function highGroundMul(highGroundPoints: number, heightDiff: number): number {
    if (!(heightDiff > HIGH_GROUND_MIN_HEIGHT) || highGroundPoints <= 0) return 1;
    return 1 + highGroundPoints * talentDef("ranger", 4, 0)!.perPoint;
}


