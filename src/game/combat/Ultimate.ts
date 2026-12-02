/**
 * 大招释放框架和效果结算（任务 5.7，设计 04 §3.3、01 §9）。纯逻辑，实现 core/Save 的 Persistent（saveKey "ultimate"）。
 *
 * - 能量：复用任务 1.2 的 UltimateEnergy（上限 100，获取方式见设计 01 §9）。本文件只在释放成功时 spend()。
 * - 释放：cast() 由组装根在 R 键按下时调用。能量不满、等级低于 10（大招槽没开放）、当前大招没解锁、
 *   没装备大招，都失败且不消耗能量。
 * - 装备：equip(id) 换当前大招（面板在 5.17 或以后做，这里只提供入口）；低于解锁等级也能装备，
 *   但放不出来（和技能栏"技能自己的解锁等级也要满足"同一思路，game/combat/Skills.ts）。
 * - 效果结算是纯函数（arrowStormPlan、judgementBolts、phoenixDash、absoluteZeroPlan），
 *   只算出数值和落点；箭、落雷、冲刺、无敌、冻结落到场景上由组装根接（见 docs/进度/5.7.md 集成说明）。
 *
 * 等级从外部注入（game/combat/Progression 的 getter），本文件不 import Progression（计划修订 #28：不 import 具体类）。
 * 不依赖 Laya；只 import data/ 和 core/GameEvents、core/Save 的类型。不用 Math.random，随机由调用方注入 rng。
 */
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    ABSOLUTE_ZERO_BOSS_SLOW, ABSOLUTE_ZERO_FREEZE, ABSOLUTE_ZERO_RADIUS, ABSOLUTE_ZERO_THAW_MUL,
    ARROW_STORM_ARROW_MUL, ARROW_STORM_ARROWS, ARROW_STORM_DURATION, ARROW_STORM_RANGE, ARROW_STORM_SPREAD_DEG,
    DEFAULT_ULTIMATE, JUDGEMENT_BOLT_MUL, JUDGEMENT_BOLTS, JUDGEMENT_BOLTS_STORM, JUDGEMENT_RADIUS,
    PHOENIX_DASH_DIST, PHOENIX_DASH_TIME, PHOENIX_MUL, PHOENIX_PATH_WIDTH,
    ULTIMATE_SLOT_LEVEL, UltimateId, ultimateDef,
} from "../../data/Ultimates";
import type { UltimateEnergy } from "./UltimateEnergy";

/** 存档结构（设计没要求能量跨存档保留，01 §9 和 1.2 都写了"能量不存档"；任务 5.7 明确要求存，以任务为准） */
export interface UltimateSave {
    /** 当前装备的大招 id */
    id: string;
    /** 当前能量 */
    energy: number;
}

/** 外部注入：当前等级（Progression.level） */
export interface UltimateLevelSource {
    readonly level: number;
}

/** 为什么不能释放："ok" = 可以 */
export type UltimateBlock = "ok" | "noEnergy" | "slotLocked" | "locked" | "empty";

/** [0, 1) 的随机源（测试注入固定序列；不传时用一个固定序列，结果可复现） */
export type Rng = () => number;

/** 万箭归宗一支箭的计划 */
export interface ArrowStormArrow {
    /** 朝向（弧度，和 Mover.heading 同一约定：方向 = (sin h, cos h)） */
    heading: number;
    /** 落点距离（米） */
    dist: number;
    /** 这支箭的倍率（比例） */
    mul: number;
}

/** 万箭归宗的释放计划 */
export interface ArrowStormPlan {
    /** 扇形中线朝向（弧度） */
    center: number;
    /** 扇形总角度（度） */
    spreadDeg: number;
    /** 持续（秒） */
    duration: number;
    arrows: ArrowStormArrow[];
}

/** 一道落雷的计划 */
export interface JudgementBolt {
    /** 落点（相对释放位置的偏移，米） */
    x: number;
    z: number;
    /** 这道雷的倍率（比例） */
    mul: number;
}

/** 凤翔的冲刺计划 */
export interface PhoenixDash {
    /** 冲刺方向（弧度） */
    heading: number;
    /** 冲刺距离（米） */
    dist: number;
    /** 冲刺用时（秒） */
    time: number;
    /** 冲刺途中无敌（秒，= time） */
    invuln: number;
    /** 路径上的伤害倍率（比例） */
    mul: number;
    /** 路径判定宽度（米，总宽） */
    pathWidth: number;
    /** 冲刺终点（相对释放位置的偏移，米） */
    endX: number;
    endZ: number;
}

/** 绝对零度对一个目标的结算 */
export interface AbsoluteZeroHit {
    /** 是否首领（首领减速而不是冻结） */
    boss: boolean;
    /** 控制时长（秒）：普通怪冻结、首领减速，时长相同 */
    duration: number;
    /** 移速乘数：普通怪 0（冻住），首领 1 − 减速比例 */
    moveMul: number;
    /** 解冻（或减速结束）时的伤害倍率（比例） */
    thawMul: number;
}

/** 绝对零度的释放计划 */
export interface AbsoluteZeroPlan {
    /** 范围半径（米） */
    radius: number;
    /** 冻结时长（秒） */
    duration: number;
    /** 首领减速比例 */
    bossSlow: number;
    /** 解冻伤害倍率（比例） */
    thawMul: number;
}

/**
 * 大招状态：当前装备的大招和能量。
 * @param energy 能量累计器（任务 1.2 的 UltimateEnergy；组装根传 PlayerCombat.energy）
 * @param src 等级来源（Progression）
 */
export class Ultimate implements Persistent<UltimateSave> {
    readonly saveKey = "ultimate";

    private readonly energy: UltimateEnergy;
    private readonly src: UltimateLevelSource;
    private equipped: UltimateId | null = DEFAULT_ULTIMATE;

    constructor(energy: UltimateEnergy, src: UltimateLevelSource) {
        this.energy = energy;
        this.src = src;
    }

    /** 当前能量 */
    get value(): number { return this.energy.value; }
    /** 能量上限 */
    get max(): number { return this.energy.max; }
    /** 能量满了 */
    get full(): boolean { return this.energy.full; }

    /** 当前装备的大招 id（null = 没装备） */
    get id(): UltimateId | null { return this.equipped; }

    /** 大招槽在这个等级是否开放 */
    slotOpen(level = this.src.level): boolean { return level >= ULTIMATE_SLOT_LEVEL; }

    /** 某个大招在这个等级是否已解锁 */
    unlocked(id: string, level = this.src.level): boolean {
        const def = ultimateDef(id);
        return !!def && level >= def.unlockLevel;
    }

    /**
     * 装备一个大招（面板调用）。id 不在表里返回 false，不改变当前装备。
     * 低于解锁等级也能装备（放不出来），和技能栏一致。
     */
    equip(id: string): boolean {
        if (!ultimateDef(id)) return false;
        this.equipped = id as UltimateId;
        return true;
    }

    /** 加能量（命中、受击、极限闪避的调用点在 UltimateEnergy 自己的事件监听里，组装根不用再接） */
    gain(n: number) { this.energy.add(n); }

    /** 能不能放（按顺序检查：能量满 → 槽开放 → 有装备 → 大招已解锁） */
    check(level = this.src.level): UltimateBlock {
        if (!this.energy.full) return "noEnergy";
        if (!this.slotOpen(level)) return "slotLocked";
        if (!this.equipped) return "empty";
        if (!this.unlocked(this.equipped, level)) return "locked";
        return "ok";
    }

    /**
     * 释放当前装备的大招。成功时消耗全部能量并发 ultimateCast（id、pos）；失败不消耗、不发事件。
     * pos 由调用方传入（主角位置），只进事件，不影响判定。
     * @returns 失败原因；成功返回 "ok"
     */
    cast(pos: Vec2, level = this.src.level): UltimateBlock {
        const block = this.check(level);
        if (block !== "ok") return block;
        const id = this.equipped!;
        this.energy.spend();
        events.emit("ultimateCast", { id, pos });
        return "ok";
    }

    serialize(): UltimateSave {
        return { id: this.equipped ?? "", energy: this.energy.value };
    }

    /** 恢复状态。只改装备和能量，不触发释放（读档不发 ultimateCast） */
    deserialize(data: UltimateSave | undefined): void {
        if (!data) {
            this.equipped = DEFAULT_ULTIMATE;
            this.energy.spend();
            return;
        }
        this.equipped = ultimateDef(data.id) ? data.id as UltimateId : DEFAULT_ULTIMATE;
        this.energy.spend();
        if (typeof data.energy === "number") this.energy.add(data.energy);
    }
}

// ---------------- 效果结算（纯函数，数值全部来自 data/Ultimates） ----------------

/**
 * 万箭归宗的释放计划（设计 04 §3.3：前方扇形箭雨，总倍率 1500%）。
 * 30 支箭在 60° 扇形里均匀分布（两端正好在 ±30°），距离在 (0, range] 上由 rng 决定，每支 50%。
 * 箭按时间均匀铺开：第 i 支在 i / 30 × 3 秒时落地，组装根自己排。
 * @param center 扇形中线朝向（弧度，主角面向）
 * @param rng [0, 1) 随机源，决定每支箭的落点距离
 */
export function arrowStormPlan(center: number, rng: Rng): ArrowStormPlan {
    const arrows: ArrowStormArrow[] = [];
    const spread = ARROW_STORM_SPREAD_DEG * Math.PI / 180;
    const n = ARROW_STORM_ARROWS;
    for (let i = 0; i < n; i++) {
        const heading = center - spread / 2 + spread * i / (n - 1);
        const u = rng();
        arrows.push({ heading, dist: (u > 0 ? u : 0) * ARROW_STORM_RANGE, mul: ARROW_STORM_ARROW_MUL });
    }
    return { center, spreadDeg: ARROW_STORM_SPREAD_DEG, duration: ARROW_STORM_DURATION, arrows };
}

/** 万箭归宗的总倍率（所有箭的倍率之和，比例；设计 1500% = 15） */
export function arrowStormTotalMul(plan: ArrowStormPlan): number {
    let s = 0;
    for (const a of plan.arrows) s += a.mul;
    return s;
}

/**
 * 天罚的落雷（设计 04 §3.3：8 道，雷暴天 16 道，每道 250%，带当前元素）。
 * 落点在半径 JUDGEMENT_RADIUS 的圆内均匀分布（rng 给角度和半径），相对释放位置。
 * 当前元素由组装根在落雷时取（PlayerCombat.element），这里不涉及。
 * @param storm 是否雷暴天（调用方传入，data/Weather 的 id === "storm"）
 */
export function judgementBolts(storm: boolean, rng: Rng): JudgementBolt[] {
    const n = storm ? JUDGEMENT_BOLTS_STORM : JUDGEMENT_BOLTS;
    const out: JudgementBolt[] = [];
    for (let i = 0; i < n; i++) {
        const ang = rng() * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, rng())) * JUDGEMENT_RADIUS;
        out.push({ x: Math.sin(ang) * r, z: Math.cos(ang) * r, mul: JUDGEMENT_BOLT_MUL });
    }
    return out;
}

/**
 * 凤翔的冲刺计划（设计 04 §3.3：冲刺 30 米，路径上 800% 伤害并点燃，途中无敌）。
 * 无敌时长 = 冲刺用时。点燃用火元素的燃烧（data/Elements 的 fire.burn），由组装根附加。
 * 方向约定和 Mover.heading 相同：终点偏移 = (sin h, cos h) × dist。
 */
export function phoenixDash(heading: number): PhoenixDash {
    return {
        heading,
        dist: PHOENIX_DASH_DIST,
        time: PHOENIX_DASH_TIME,
        invuln: PHOENIX_DASH_TIME,
        mul: PHOENIX_MUL,
        pathWidth: PHOENIX_PATH_WIDTH,
        endX: Math.sin(heading) * PHOENIX_DASH_DIST,
        endZ: Math.cos(heading) * PHOENIX_DASH_DIST,
    };
}

/**
 * 一个点是否在凤翔的路径上：到冲刺线段（起点到终点）的距离 ≤ 路径宽度的一半。
 * 起点是释放位置，终点是 start + (endX, endZ)。
 */
export function onPhoenixPath(dash: PhoenixDash, start: Vec2, x: number, z: number): boolean {
    const ex = start.x + dash.endX, ez = start.z + dash.endZ;
    const dx = ex - start.x, dz = ez - start.z;
    const len2 = dx * dx + dz * dz;
    let t = 0;
    if (len2 > 0) {
        t = ((x - start.x) * dx + (z - start.z) * dz) / len2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
    }
    const px = start.x + dx * t - x, pz = start.z + dz * t - z;
    const half = dash.pathWidth / 2;
    return px * px + pz * pz <= half * half;
}

/** 绝对零度的释放计划（设计 04 §3.3：12 米、冻结 3 秒、首领减速 80%、解冻 600%） */
export function absoluteZeroPlan(): AbsoluteZeroPlan {
    return {
        radius: ABSOLUTE_ZERO_RADIUS,
        duration: ABSOLUTE_ZERO_FREEZE,
        bossSlow: ABSOLUTE_ZERO_BOSS_SLOW,
        thawMul: ABSOLUTE_ZERO_THAW_MUL,
    };
}

/**
 * 绝对零度对一个目标的结算。范围内才有效（调用方先用半径筛）；boss 为 true 时减速而不是冻结。
 * moveMul：普通怪 0（冻住不动），首领 0.2（减速 80%）。
 */
export function absoluteZeroHit(boss: boolean): AbsoluteZeroHit {
    return {
        boss,
        duration: ABSOLUTE_ZERO_FREEZE,
        moveMul: boss ? 1 - ABSOLUTE_ZERO_BOSS_SLOW : 0,
        thawMul: ABSOLUTE_ZERO_THAW_MUL,
    };
}
