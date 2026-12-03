/**
 * 大招效果落到场景上（5.7 接线，批次 B）：把 Ultimate.ts 的纯函数计划按时间推进，经注入的入口打怪、射箭、冲刺。
 *
 * - 万箭归宗：arrowStormPlan 的 30 支箭在 3 秒内均匀射出（第 i 支在 i / 30 × 3 秒），每支 skillMul = 0.5，元素取释放时的元素。
 * - 天罚：judgementBolts 的落雷每 JUDGEMENT_BOLT_INTERVAL 秒落一道，落点 2.5 米内的每个目标受 250% 伤害（走箭的伤害公式），带释放时的元素。
 * - 凤翔：主角向前冲刺 30 米、0.6 秒、途中无敌（Player.requestLeap 的 backward = false）；
 *   冲刺期间每帧检查路径上的目标，每只结算一次 800% 火伤并点燃。
 * - 绝对零度：12 米内的普通怪、精英冻结 3 秒，首领减速 80% 3 秒；3 秒后对仍活着的目标补一次 600% 冰伤。
 *
 * 伤害都走 hit()（组装根给 CombatRules.resolveArrow + Status.wrap 过的 damage，和箭的命中一样会叠元素层、发 monsterHit）。
 * 效果持续期间暂停 UltimateEnergy 的命中回能（energy.paused），结束后再等 ULTIMATE_ENERGY_PAUSE_TAIL 秒（最后一支箭还在飞）。
 * 不依赖 Laya，不用 Math.random（rng 由组装根注入）。
 */
import type { Vec2 } from "../../core/Types";
import {
    JUDGEMENT_BOLT_HIT_RADIUS, JUDGEMENT_BOLT_INTERVAL, ULTIMATE_ENERGY_PAUSE_TAIL, type UltimateId,
} from "../../data/Ultimates";
import type { ShotInfo } from "../../world/Targets";
import {
    absoluteZeroHit, absoluteZeroPlan, arrowStormPlan, judgementBolts, onPhoenixPath, phoenixDash,
    type ArrowStormPlan, type JudgementBolt, type PhoenixDash, type Rng,
} from "./Ultimate";

/** 大招能打的目标（MonsterManager.targets 的元素满足） */
export interface UltimateTarget {
    readonly id: number;
    readonly pos: Vec2;
    readonly dead: boolean;
    readonly hitRadius?: number;
    readonly stats?: { readonly tier?: string };
}

/** 组装根注入的入口 */
export interface UltimateHost {
    /** 当前所有能打的目标 */
    readonly targets: readonly UltimateTarget[];
    /** 主角位置和面向（弧度，方向 = (sin h, cos h)） */
    readonly playerPos: Vec2;
    readonly playerHeading: number;
    /** 当前箭的元素（PlayerCombat.element） */
    element(): string;
    /** 是不是雷暴天 */
    storm(): boolean;
    /** 朝地面点 (x, z) 射一支箭（从主角手上射出，不追踪） */
    fireArrow(x: number, z: number, shot: ShotInfo): void;
    /** 对目标结算一次 skillMul 倍率、element 元素的伤害（叠 stacks 层元素） */
    hit(target: UltimateTarget, skillMul: number, element: string, stacks: number, dirX: number, dirZ: number): void;
    /** 主角现在能不能冲刺（凤翔放之前查，冲不出去就不扣能量） */
    canDash(): boolean;
    /** 主角向 (dx, dz) 冲刺：dist 米、time 秒、无敌 invuln 秒；不能冲（死亡、滑翔中等）时返回 false */
    dash(dx: number, dz: number, dist: number, time: number, invuln: number): boolean;
    /** 给目标点燃（火元素） */
    burn(target: UltimateTarget): void;
    /** 冻结 / 减速 */
    freeze(target: UltimateTarget, duration: number): void;
    slow(target: UltimateTarget, mul: number, duration: number): void;
    /** 落雷、冲刺的表现（可以不给） */
    boltFx?(x: number, z: number): void;
    /** 命中回能暂停开关（UltimateEnergy.paused） */
    pauseEnergy(paused: boolean): void;
}

/** 首领（areaBoss、domainBoss）：绝对零度只减速。和 Status.isBoss 同一口径 */
function isBoss(t: UltimateTarget): boolean {
    const tier = t.stats ? t.stats.tier : undefined;
    return tier === "areaBoss" || tier === "domainBoss";
}

export class UltimateEffects {
    private storm: ArrowStormPlan | null = null;
    private stormT = 0;
    private stormNext = 0;
    private stormFrom: Vec2 = { x: 0, z: 0 };
    private stormElement = "none";

    private bolts: JudgementBolt[] = [];
    private boltNext = 0;
    private boltT = 0;
    private boltFrom: Vec2 = { x: 0, z: 0 };
    private boltElement = "none";

    private dashPlan: PhoenixDash | null = null;
    private dashT = 0;
    private dashFrom: Vec2 = { x: 0, z: 0 };
    private dashHit = new Set<number>();

    private frozen: UltimateTarget[] = [];
    private thawT = 0;
    private thawMul = 0;

    /** 目标快照：hit 打死目标时 MonsterManager 会从 targets 数组里 splice，边遍历边打会跳过下一只 */
    private snap: UltimateTarget[] = [];

    /** 效果结束后还要暂停回能的秒数 */
    private tail = 0;
    private paused = false;

    /** 射箭用的复用 ShotInfo（ArrowManager.fire 会拷贝字段） */
    private shot: ShotInfo = { charge: 0, perfect: false, pierce: 0, skillMul: 1, heavy: false, charged: false, crit: false, element: "none", elementStacks: 1 };

    constructor(private host: UltimateHost, private rng: Rng) { }

    /** 有效果正在进行（测试和 DEBUG 用） */
    get busy(): boolean {
        return !!this.storm || this.boltNext < this.bolts.length || !!this.dashPlan || this.frozen.length > 0;
    }

    /** 这个大招现在能不能放（只看效果本身的条件：凤翔要能冲刺）。组装根在 Ultimate.cast 之前查，不能放就不扣能量 */
    canStart(id: UltimateId): boolean {
        return id !== "phoenix" || this.host.canDash();
    }

    /** 释放：Ultimate.cast 返回 "ok" 后调用。返回 false = 效果没能开始（凤翔冲不出去），能量已经扣了 */
    start(id: UltimateId): boolean {
        const h = this.host, p = h.playerPos;
        switch (id) {
            case "arrowStorm":
                this.storm = arrowStormPlan(h.playerHeading, this.rng);
                this.stormT = 0; this.stormNext = 0;
                this.stormFrom.x = p.x; this.stormFrom.z = p.z;
                this.stormElement = h.element();
                break;
            case "judgement":
                this.bolts = judgementBolts(h.storm(), this.rng);
                this.boltNext = 0; this.boltT = 0;
                this.boltFrom.x = p.x; this.boltFrom.z = p.z;
                this.boltElement = h.element();
                break;
            case "phoenix": {
                const d = phoenixDash(h.playerHeading);
                if (!h.dash(Math.sin(d.heading), Math.cos(d.heading), d.dist, d.time, d.invuln)) return false;
                this.dashPlan = d; this.dashT = 0;
                this.dashFrom.x = p.x; this.dashFrom.z = p.z;
                this.dashHit.clear();
                break;
            }
            case "absoluteZero": {
                const plan = absoluteZeroPlan();
                const r2 = plan.radius * plan.radius;
                this.frozen.length = 0;
                for (const t of this.snapshot()) {
                    if (t.dead) continue;
                    const dx = t.pos.x - p.x, dz = t.pos.z - p.z;
                    if (dx * dx + dz * dz > r2) continue;
                    const z = absoluteZeroHit(isBoss(t));
                    if (z.boss) h.slow(t, plan.bossSlow, z.duration); else h.freeze(t, z.duration);
                    this.frozen.push(t);
                }
                this.thawT = plan.duration;
                this.thawMul = plan.thawMul;
                break;
            }
            default:
                return false;
        }
        this.setPaused(true);
        return true;
    }

    /** 每帧（玩法 dt） */
    update(dt: number) {
        if (!(dt > 0)) return;
        const h = this.host;
        // 万箭归宗：第 i 支在 i / n × duration 秒射出
        const s = this.storm;
        if (s) {
            this.stormT += dt;
            const n = s.arrows.length;
            while (this.stormNext < n && this.stormNext / n * s.duration <= this.stormT) {
                const a = s.arrows[this.stormNext++];
                const sh = this.shot;
                sh.skillMul = a.mul;
                sh.element = this.stormElement;
                h.fireArrow(this.stormFrom.x + Math.sin(a.heading) * a.dist, this.stormFrom.z + Math.cos(a.heading) * a.dist, sh);
            }
            if (this.stormNext >= n) this.storm = null;
        }
        // 天罚：每 JUDGEMENT_BOLT_INTERVAL 秒一道
        if (this.boltNext < this.bolts.length) {
            this.boltT += dt;
            while (this.boltNext < this.bolts.length && this.boltNext * JUDGEMENT_BOLT_INTERVAL <= this.boltT) {
                const b = this.bolts[this.boltNext++];
                this.strikeBolt(this.boltFrom.x + b.x, this.boltFrom.z + b.z, b.mul);
            }
        }
        // 凤翔：冲刺期间（含结束那一帧）检查路径上的目标，每只一次
        const d = this.dashPlan;
        if (d) {
            this.dashT += dt;
            // 主角实际冲过的距离（起点到当前位置在冲刺方向上的投影，5.17 / 批次 B 复核建议 8）：
            // 撞墙提前停下时不再往前推，墙后的怪不受伤
            const sx = Math.sin(d.heading), sz = Math.cos(d.heading);
            const pp = h.playerPos;
            const travelled = Math.max(0, Math.min(d.dist, (pp.x - this.dashFrom.x) * sx + (pp.z - this.dashFrom.z) * sz));
            for (const t of this.snapshot()) {
                if (t.dead || this.dashHit.has(t.id)) continue;
                if (!onPhoenixPath(d, this.dashFrom, t.pos.x, t.pos.z)) continue;
                // 只打主角已经冲过的那一段：目标在起点方向上的投影不超过实际走过的距离
                const along = (t.pos.x - this.dashFrom.x) * sx + (t.pos.z - this.dashFrom.z) * sz;
                if (along > travelled + (t.hitRadius ?? 0)) continue;
                this.dashHit.add(t.id);
                h.hit(t, d.mul, "fire", 0, Math.sin(d.heading), Math.cos(d.heading));
                if (!t.dead) h.burn(t);
            }
            if (this.dashT >= d.time) this.dashPlan = null;
        }
        // 绝对零度：到时对仍活着的目标补 600% 冰伤
        if (this.frozen.length > 0) {
            this.thawT -= dt;
            if (this.thawT <= 0) {
                const p = h.playerPos;
                for (const t of this.frozen) {
                    if (t.dead) continue;
                    h.hit(t, this.thawMul, "ice", 0, t.pos.x - p.x, t.pos.z - p.z);
                }
                this.frozen.length = 0;
            }
        }
        // 回能暂停：所有效果结束后再等一会儿（箭还在飞）
        if (this.paused) {
            if (this.busy) this.tail = ULTIMATE_ENERGY_PAUSE_TAIL;
            else {
                this.tail -= dt;
                if (this.tail <= 0) this.setPaused(false);
            }
        }
    }

    /** 读档、换场景：清掉进行中的效果，恢复回能 */
    clear() {
        this.storm = null;
        this.bolts = [];
        this.boltNext = 0;
        this.dashPlan = null;
        this.dashHit.clear();
        this.frozen.length = 0;
        this.tail = 0;
        this.setPaused(false);
    }

    private strikeBolt(x: number, z: number, mul: number) {
        const h = this.host;
        if (h.boltFx) h.boltFx(x, z);
        for (const t of this.snapshot()) {
            if (t.dead) continue;
            const r = JUDGEMENT_BOLT_HIT_RADIUS + (t.hitRadius ?? 0);
            const dx = t.pos.x - x, dz = t.pos.z - z;
            if (dx * dx + dz * dz > r * r) continue;
            h.hit(t, mul, this.boltElement, 1, dx, dz);
        }
    }

    private snapshot(): readonly UltimateTarget[] {
        const s = this.snap, src = this.host.targets;
        s.length = 0;
        for (let i = 0; i < src.length; i++) s.push(src[i]);
        return s;
    }

    private setPaused(on: boolean) {
        if (this.paused === on) return;
        this.paused = on;
        this.host.pauseEnergy(on);
    }
}
