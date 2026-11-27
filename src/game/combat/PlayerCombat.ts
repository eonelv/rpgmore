/**
 * 主角射箭：按攻击键时停下、锁定射程内最近的怪物、转身拉弓；拉满松手时再瞄一次并放箭。
 * 由 0.3 从 Main.ts 拆出（attack、faceTarget、releaseArrow、atkTarget、muzzle、ATTACK_RANGE），逻辑和数值不变。
 *
 * 1.2 加入：
 * - 蓄力（beginCharge / releaseCharge）：松手时按蓄力时间算 ShotInfo（game/actors/Charge），通过 arrows.fire(..., shot) 传给 1.5
 * - 普攻也传 ShotInfo `{ charge: 0, perfect: false, pierce: 0, skillMul: 1 }`，另带 crit（极限闪避后的下一箭必暴击）
 * - 翻滚（dodge）：转给 Player.requestDodge；开始翻滚时取消寻路
 * - 极限闪避：请求子弹时间（time.slowMo，数值来自 data/Feedback），大招能量 +15
 * - 大招能量（energy）：只累计
 * - 音效 / 事件的调用点：onBowDraw、onArrowFired、onChargeFull、onPerfectDodge 回调字段，由组装根接到 GameEvents / 音频
 */
// 自动瞄准距离 ATTACK_RANGE 是玩法数值，0.4 移到 data/Player.ts
import { registerReadout } from "../../core/Debug";
import { ATTACK_RANGE } from "../../data/Player";
import { SLOW_MO_SCALE, SLOW_MO_TIME } from "../../data/Feedback";
import type { PlayerShot } from "../actors/Charge";
import { Monster } from "../actors/Monster";
import { MonsterManager } from "../actors/MonsterManager";
import { Player } from "../actors/Player";
import { PlayerNavigator } from "../actors/PlayerNavigator";
import { ArrowManager } from "../../world/Projectiles";
import { groundY } from "../../world/WorldGen";
import { UltimateEnergy } from "./UltimateEnergy";

/** 子弹时间的请求接口（core/TimeScale 满足它） */
export interface SlowMoSink {
    slowMo(scale: number, sec: number): void;
}

export class PlayerCombat {
    /** 开始拉弓时调用（在取消路径之前）。原来 attack 会清空砍树目标，由组装根接到 ChopController.cancel */
    onAttack: () => void = () => { };
    /** 开始拉弓（普攻或蓄力）时调用：拉弓音效 bowDraw */
    onBowDraw: () => void = () => { };
    /**
     * 放箭时调用：放箭音效 arrowRelease；shot.perfect 时完美射击音效 perfectShot。
     * 建议组装根在这里 emit `arrowFired { charge: shot.charge, perfect: shot.perfect }`（实现计划 §2.3）。
     * shot 是复用的对象，回调里不要保存它
     */
    onArrowFired: (shot: Readonly<PlayerShot>) => void = () => { };
    /** 满蓄的一瞬间调用（每次蓄力一次）：满蓄音效 chargeFull；建议组装根 emit `chargeFull {}` */
    onChargeFull: () => void = () => { };
    /** 极限闪避成功时调用（子弹时间和能量已经在这里处理了，回调只做表现：音效、提示） */
    onPerfectDodge: () => void = () => { };
    /** 子弹时间：组装根设为 TimeScale（`combat.time = timeScale`）。为 null 时极限闪避不减速，其余照常 */
    time: SlowMoSink | null = null;
    /** 大招能量（设计 01 §9，阶段 1 只累计） */
    readonly energy = new UltimateEnergy();

    /** 这一箭锁定的怪物（按下攻击键时选好，松手时再瞄一次） */
    private atkTarget: Monster | null = null;
    private muzzle = new Laya.Vector3();
    /** 复用的射击参数（fire 只复制字段，不保存这个对象） */
    private shot: PlayerShot = { charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false };
    private unregisterReadout: () => void;

    constructor(private player: Player, private monsters: MonsterManager, private arrows: ArrowManager,
        private navigator: PlayerNavigator) {
        player.onChargeFull = () => this.onChargeFull();
        player.onDodgeStart = () => {
            if (player.path.length || player.pending || player.finalTarget) this.navigator.cancel();
        };
        player.onPerfectDodge = () => {
            if (this.time) this.time.slowMo(SLOW_MO_SCALE, SLOW_MO_TIME);
            this.energy.perfectDodge();
            this.onPerfectDodge();
        };
        // DEBUG 读数：灵息、大招能量、蓄力、无敌、即将命中的攻击数、下一箭必暴击
        this.unregisterReadout = registerReadout("主角动作", () => {
            const st = player.stamina;
            return `灵息 ${Math.round(st.value)}/${st.max} 能量 ${Math.round(this.energy.value)}/${this.energy.max}`
                + ` 蓄力 ${player.chargeTime.toFixed(2)}s${player.invulnerable ? " 无敌" : ""}`
                + ` 来袭 ${player.incomingCount}${player.nextShotCrit ? " 下一箭必暴" : ""}`;
        });
    }

    /** 正在蓄力 */
    get charging() { return this.player.charging; }

    /** 攻击键：停下脚步，转向射程内最近的怪物（没有就朝面前）开始拉弓。返回是否开始了（正在射箭、蓄力、翻滚时不能） */
    attack(): boolean {
        if (!this.prepare()) return false;
        this.player.startAttack();
        this.onBowDraw();
        return true;
    }

    /** 蓄力键按下（K / 手机攻击键）：和 attack 一样停下、选目标、转身，然后开始蓄力。返回是否开始了 */
    beginCharge(): boolean {
        if (!this.prepare()) return false;
        this.player.startCharge();
        this.onBowDraw();
        return true;
    }

    /** 蓄力键松开：不足 0.3 秒按普攻射出，否则按蓄力时间射出（Player.releaseCharge） */
    releaseCharge() {
        const p = this.player;
        if (!p.charging) return;
        // 蓄力期间目标可能死了或走远了：重新选一次（普攻不重选，和原来一样）
        if (!this.atkTarget || this.atkTarget.dead) this.atkTarget = this.monsters.nearest(p.pos, ATTACK_RANGE);
        p.releaseCharge();
    }

    /** 翻滚键：有移动输入时按移动方向，否则朝面向（规则见 Player.requestDodge） */
    dodge() {
        this.player.requestDodge();
    }

    /** 每帧推进主角的动作；这一帧松手时放箭。蓄力时一直面向目标（可以边慢走边瞄） */
    update(dt: number) {
        if (this.player.charging) this.faceTarget();
        if (this.player.animate(dt)) this.releaseArrow();
    }

    /**
     * @deprecated 批次 B 接线起石头伤害改走 CombatRules.takeHit（带翻滚无敌判断），这里不判断无敌，不要再调用；1.7 删除。
     * 这一帧被石头砸中的伤害合计 dmg（RockManager.update 的返回值；1.4 起是按 Damage.calc 算好的伤害，之前是命中次数）。
     * 砸中了才扣血：Player.hurt 会 emit playerHurt，HurtFlash 监听后闪红（原来是 Main 里的 if (hits > 0) { hurt; flashHurt }）
     */
    takeRockHits(dmg: number) {
        if (dmg > 0) this.player.hurt(dmg);
    }

    destroy() {
        this.energy.destroy();
        this.unregisterReadout();
    }

    /** 普攻和蓄力共用的开头：能射才继续；停下脚步、选目标、转身 */
    private prepare(): boolean {
        const p = this.player;
        if (!p.canAttack) return false;
        this.onAttack();
        if (p.path.length || p.pending || p.finalTarget) this.navigator.cancel();
        this.atkTarget = this.monsters.nearest(p.pos, ATTACK_RANGE);
        this.faceTarget();
        return true;
    }

    private faceTarget() {
        const p = this.player, t = this.atkTarget;
        if (!t || t.dead) return;
        p.heading = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
        p.syncNode();
    }

    /** 拉满松手：从弓的位置射出一支箭（带上这一箭的射击参数） */
    private releaseArrow() {
        const p = this.player;
        this.faceTarget();
        p.muzzle(this.muzzle);
        const shot = p.fillShot(this.shot);
        const t = this.atkTarget && !this.atkTarget.dead ? this.atkTarget : null;
        if (t) this.arrows.fire(this.muzzle, t.pos.x, t.centerY, t.pos.z, t, shot);
        else {
            // 没有目标：朝面前 20 米处齐胸高的位置射（上下坡时箭跟着地势走）
            const tx = p.pos.x + Math.sin(p.heading) * 20, tz = p.pos.z + Math.cos(p.heading) * 20;
            this.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
        }
        this.atkTarget = null;
        this.onArrowFired(shot);
    }
}
