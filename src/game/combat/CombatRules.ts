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
 *
 * 伤害浮动、暴击判定用 Math.random：属于纯表现（实现计划 §3.1 第 1 条）。
 */
import { events } from "../../core/GameEvents";
import { PERFECT_SHOT_MUL } from "../../data/Projectile";
import type { Vec2 } from "../../core/Types";
import type { ArrowTarget, DamageResolver, ShotInfo } from "../../world/Targets";
import type { PlayerShot } from "../actors/Charge";
import { calc } from "./Damage";
import { Progression } from "./Progression";
import { Stats, playerStats } from "./Stats";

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

export class CombatRules {
    /** 主角当前属性（升级时重算，不必每箭都算） */
    private attacker: Stats;

    constructor(private player: CombatPlayer, private monsters: CombatMonsters, shooter: CombatShooter, private progression: Progression) {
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
        this.attacker = playerStats(this.progression.level);
        this.monsters.defender = this.attacker;
    }

    /** 箭的伤害（注入 ArrowManager.resolver）。怪物没有 stats 时（不应发生）退回 1 点 */
    readonly resolveArrow: DamageResolver = (target: ArrowTarget, shot: ShotInfo) => {
        const def = target.stats;
        if (!def) return { amount: 1, crit: false };
        const r = calc({
            attacker: this.attacker,
            defender: def,
            side: "playerHitsMonster",
            rand: Math.random,
            skillMul: shot.skillMul * (shot.perfect ? PERFECT_SHOT_MUL : 1),
            forceCrit: shot.perfect || !!shot.crit,
        });
        return { amount: r.amount, crit: r.crit };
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
