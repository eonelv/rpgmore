/**
 * 战斗规则的接线（阶段 1 批次 B，规划者）：把 1.2、1.4、1.5 之间需要"规则判断"的连接放在这里，Game.ts 只创建它（实现计划 §4.1）。
 *
 * - 箭的伤害（1.5 的 DamageResolver）：主角属性按当前等级算，怪物属性来自 ArrowTarget.stats；
 *   完美射击再 ×1.2 并必定暴击（设计 01 §4），极限闪避后的下一箭必定暴击（设计 01 §5，ShotInfo.crit）。
 * - 怪物打主角（1.4 的 hurtPlayer、投石）：翻滚的无敌时间里不扣血（设计 01 §5，1.4 复核建议 4）。
 *   扑咬和石头都在这里判断，两条路径共用一个入口。
 * - 怪物攻击前摇开始时告诉主角"即将命中"，用于极限闪避（1.2 的 incomingHit）。
 * - 主角升级：更新怪物用来算伤害的主角属性（1.4 的 defender）。
 * - 射箭、满蓄、开始拉弓的回调转成事件（arrowFired、chargeFull、bowDraw），音效和以后的 HUD、教程都监听事件。
 * - 批次 C：扑咬和投石把来源位置传给主角（playerHurt.from，受击方向指示用）。
 * - 3.4（元素）：元素箭的元素系数 = (1 + 元素精通加成) × 抗性倍数（亲和 0.5、弱点 1.3，data/Elements 的 resistMul），
 *   前一项由 Damage.calc 按 elemental 算，后一项作为 elementMul 传入；风蚀的"受到伤害 +15%"算进增伤合计 bonus
 *   （设计 02 §4"增伤合计相加"），从注入的 status（game/combat/Status 的 ElementStatus）读。
 *   燃烧跳伤和反应伤害走 resolveElemental（注入 ElementStatus.resolver）：同一套公式，不暴击、不浮动。
 *
 * 伤害浮动、暴击判定用 Math.random：属于纯表现（实现计划 §3.1 第 1 条）。
 */
import { events } from "../../core/GameEvents";
import { ElementResist, isElemental, resistMul } from "../../data/Elements";
import { PERFECT_SHOT_MUL } from "../../data/Projectile";
import { critRateWith } from "../../data/DayNight";
import type { Vec2 } from "../../core/Types";
import type { ArrowTarget, DamageResolver, ShotInfo } from "../../world/Targets";
import type { PlayerShot } from "../actors/Charge";
import { MIN_DAMAGE, damage, damageReduction } from "../../data/Balance";
import { calc, levelFactorOf } from "./Damage";
import type { ElementalDamage, StatusTarget } from "./Status";
import { Stats, StatsSource, masteryBonus } from "./Stats";

/** 主角上这一层要用到的部分（结构接口，不 import game/actors 的具体类，计划修订 #28） */
export interface CombatPlayer {
    readonly invulnerable: boolean;
    hurt(damage: number, from?: Vec2): void;
    incomingHit(timeToHit: number): void;
}

/** 怪物管理器上这一层要用到的部分 */
export interface CombatMonsters {
    hurtPlayer: ((dmg: number, from: Vec2) => void) | null;
    defender: Stats;
}

/** 射箭系统上这一层要用到的部分 */
export interface CombatShooter {
    /** 放箭回调（PlayerCombat 的回调字段，参数是 PlayerShot；只 import 类型，计划修订 #28） */
    onArrowFired: (shot: Readonly<PlayerShot>) => void;
    onChargeFull: () => void;
    /** 开始拉弓回调（批次 C 接线转成 bowDraw 事件） */
    onBowDraw: () => void;
}

/** 元素状态上这一层要用到的部分（game/combat/Status 的 ElementStatus 满足） */
export interface CombatStatus {
    /** 目标受到伤害的增加比例（风蚀 0.15，其他 0） */
    damageTakenBonus(target: { id?: number }): number;
    /**
     * 这一箭会触发的反应对本次伤害的倍数（5.3，设计 04 §2.2：融化 ×2、碎冰 ×1.8，其他 1）。
     * 只读不改状态：真正的反应在扣血之后的 onElementHit 里触发。不提供时按 1（和 5.3 之前一样）
     */
    reactionMul?(target: { id?: number }, element: string | undefined): number;
    /**
     * 环境元素对这一下伤害的修正（5.3，设计 04 §2.2：湿 = 雷伤 +30%、火伤 −50%），加进增伤合计。
     * 不提供时按 0
     */
    envDamageMod?(target: { id?: number }, element: string | undefined): number;
}

/** 箭的目标上可能有的元素抗性（Monster.def 是 UnitDef，带 affinity、weakness；ArrowTarget 只声明了 size） */
type ResistTarget = { readonly def?: ElementResist };

/**
 * 装备词条的增伤（计划修订 #107，设计 02 §4"增伤合计相加"）：
 * 对精英/首领增伤（目标 tier 不是 normal 时）+ 这一击元素对应的元素增伤（风、火、冰、雷）
 */
export function gearBonus(a: Readonly<Stats>, target: { readonly tier?: string }, element: string | undefined): number {
    let b = 0;
    if (target.tier !== undefined && target.tier !== "normal") b += a.eliteDmg ?? 0;
    switch (element) {
        case "fire": b += a.fireDmg ?? 0; break;
        case "wind": b += a.windDmg ?? 0; break;
        case "ice": b += a.iceDmg ?? 0; break;
        case "thunder": b += a.thunderDmg ?? 0; break;
    }
    return b;
}

export class CombatRules {
    /** 主角当前属性（升级时重算，不必每箭都算） */
    private attacker: Stats;
    /** 元素状态（3.4）：组装根设为 ElementStatus。为 null 时没有风蚀增伤，其余照常 */
    status: CombatStatus | null = null;
    /**
     * 主角暴击率的额外加成（任务 4.1，设计 07 §3.2 黄昏"残阳"暴击率 +5%）：组装根设为 DayNight.critBonus，每箭现读。
     * 为 null 或返回 0 时和 4.1 之前一样。加完不超过暴击率上限（data/DayNight 的 critRateWith）。只影响箭伤（燃烧跳伤、反应伤害不暴击）
     */
    critBonus: (() => number) | null = null;
    /**
     * 天气的元素增伤（任务 4.2，设计 07 §4.1：晴火伤 +10%、雨火伤 −30% 雷伤 +20% 等）：组装根设为 WeatherState.weatherBonus，
     * 每击现读，加进增伤合计（和装备元素增伤相加，设计 02 §4）。箭伤、燃烧跳伤、反应伤害都加。为 null 时为 0（和 4.2 之前一样）
     */
    weatherBonus: ((element: string | undefined) => number) | null = null;
    /** 加了暴击率的主角属性（复用一个对象，不每箭 new） */
    private boosted: Stats = null;

    /** @param stats 主角当前属性（组装根给 () => recalc(等级, 身上装备)，任务 2.2） */
    constructor(private player: CombatPlayer, private monsters: CombatMonsters, shooter: CombatShooter, private stats: StatsSource) {
        this.refresh();
        // 扑咬：无敌时不扣血
        monsters.hurtPlayer = (dmg, from) => this.takeHit(dmg, from);
        events.on("levelUp", this, () => this.refresh());
        shooter.onArrowFired = shot => events.emit("arrowFired", { charge: shot.charge, perfect: shot.perfect });
        shooter.onChargeFull = () => events.emit("chargeFull", {});
        shooter.onBowDraw = () => events.emit("bowDraw", {});
    }

    /**
     * 按主角当前等级重算属性，并更新怪物看到的主角属性。升级时自动调用；
     * 读档恢复了等级后（不会发 levelUp）由组装根调用一次（批次 B 接线复核问题 1）
     */
    refresh() {
        this.attacker = this.stats();
        this.monsters.defender = this.attacker;
    }

    /** 箭的伤害（注入 ArrowManager.resolver）。怪物没有 stats 时（不应发生）退回 1 点 */
    readonly resolveArrow: DamageResolver = (target: ArrowTarget, shot: ShotInfo) => {
        const def = target.stats;
        if (!def) return { amount: 1, crit: false };
        const elemental = isElemental(shot.element);
        // 反应倍数（5.3）：融化 ×2、碎冰 ×1.8，乘在技能倍率上（设计 04 §2.2"本次伤害 ×2"）。
        // 没有反应时为 1，和 5.3 之前的伤害完全一样
        const reactMul = this.status && this.status.reactionMul ? this.status.reactionMul(target, shot.element) : 1;
        const r = calc({
            attacker: this.attackerWithBonus(),
            defender: def,
            side: "playerHitsMonster",
            rand: Math.random,
            skillMul: shot.skillMul * (shot.perfect ? PERFECT_SHOT_MUL : 1) * (reactMul > 0 ? reactMul : 1),
            bonus: (this.status ? this.status.damageTakenBonus(target) : 0) + gearBonus(this.attacker, def, shot.element) + this.weatherOf(shot.element) + this.envMod(target, shot.element),
            elemental,
            elementMul: elemental ? resistMul((target as ResistTarget).def, shot.element) : 1,
            forceCrit: shot.perfect || !!shot.crit,
        });
        return { amount: r.amount, crit: r.crit };
    };

    /** 环境元素的伤害修正（湿：雷伤 +30%、火伤 −50%；没注入为 0） */
    private envMod(target: { id?: number }, element: string | undefined): number {
        return this.status && this.status.envDamageMod ? this.status.envDamageMod(target, element) || 0 : 0;
    }

    /** 天气元素增伤（没注入为 0） */
    private weatherOf(element: string | undefined): number {
        return this.weatherBonus ? this.weatherBonus(element) || 0 : 0;
    }

    /** 箭伤用的主角属性：有暴击率加成时是带加成的副本，否则就是 attacker */
    private attackerWithBonus(): Stats {
        const bonus = this.critBonus ? this.critBonus() : 0;
        if (!(bonus > 0)) return this.attacker;
        const b = this.boosted || (this.boosted = { ...this.attacker });
        Object.assign(b, this.attacker);
        b.critRate = critRateWith(this.attacker.critRate, bonus);
        return b;
    }

    /**
     * 元素的附带伤害（燃烧跳伤、反应伤害；注入 ElementStatus.resolver）：
     * 攻击 × skillMul × (1 + bonus) × (1 + 精通加成) × 抗性倍数 × 等级差系数 × (1 − 减伤)，不暴击、不浮动
     * （3.4 定：持续伤害每跳一样，数字好读）。bonus 是 Status 算好的风蚀增伤。
     * 不走 Damage.calc：calc 必定掷一次暴击、一次浮动，要靠固定随机序列才能避开，这依赖 calc 内部正好调用两次
     * 随机数（复核建议）。这里直接拼 data/Balance 的 damage() 纯公式，暴击系数 1、浮动 1 写死，不受 calc 改动影响。
     * 元素系数、等级差系数、减伤和 calc 的 elemental 分支、levelFactorOf、damageReduction 用的是同一套函数，数值一致
     */
    readonly resolveElemental: ElementalDamage = (target: StatusTarget, skillMul: number, element: string, bonus: number) => {
        const def = target.stats;
        if (!def) return 1;
        const a = this.attacker;
        const elementMul = isElemental(element) ? (1 + masteryBonus(a)) * resistMul(target.def, element) : 1;
        const raw = damage({
            atk: a.atk,
            skillMul,
            bonus: bonus + gearBonus(a, def, element) + this.weatherOf(element),
            crit: 1,          // 不暴击
            element: elementMul,
            levelFactor: levelFactorOf(a, def, "playerHitsMonster"),
            reduction: damageReduction(def.def, a.level),
            variance: 1,      // 不浮动
        });
        return Math.max(MIN_DAMAGE, Math.round(raw));
    };

    /** 怪物打中主角（扑咬、石头共用）：翻滚无敌时不扣血。from 是伤害来源的水平位置（受击方向指示用，可以不给） */
    takeHit(dmg: number, from?: Vec2) {
        if (dmg <= 0 || this.player.invulnerable) return;
        this.player.hurt(dmg, from);
    }

    /** 怪物攻击前摇开始：timeToHit 秒后命中（极限闪避的判定窗口） */
    warnIncoming(timeToHit: number) {
        this.player.incomingHit(timeToHit);
    }

    destroy() {
        events.offAll(this);
    }
}
