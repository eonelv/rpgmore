/**
 * 主角射箭：按攻击键时停下、锁定射程内最近的怪物、转身拉弓；拉满松手时再瞄一次并放箭。
 * 由 0.3 从 Main.ts 拆出（attack、faceTarget、releaseArrow、atkTarget、muzzle、ATTACK_RANGE），逻辑和数值不变。
 */
// 自动瞄准距离 ATTACK_RANGE 是玩法数值，0.4 移到 data/Player.ts
import { ATTACK_RANGE } from "../../data/Player";
import { Monster } from "../actors/Monster";
import { MonsterManager } from "../actors/MonsterManager";
import { Player } from "../actors/Player";
import { PlayerNavigator } from "../actors/PlayerNavigator";
import { ArrowManager } from "../../world/Projectiles";
import { groundY } from "../../world/WorldGen";

export class PlayerCombat {
    /** 开始拉弓时调用（在取消路径之前）。原来 attack 会清空砍树目标，由组装根接到 ChopController.cancel */
    onAttack: () => void = () => { };
    /** 这一箭锁定的怪物（按下攻击键时选好，松手时再瞄一次） */
    private atkTarget: Monster | null = null;
    private muzzle = new Laya.Vector3();

    constructor(private player: Player, private monsters: MonsterManager, private arrows: ArrowManager,
        private navigator: PlayerNavigator) { }

    /** 攻击键：停下脚步，转向射程内最近的怪物（没有就朝面前）开始拉弓 */
    attack() {
        const p = this.player;
        if (!p.canAttack) return;
        this.onAttack();
        if (p.path.length || p.pending || p.finalTarget) this.navigator.cancel();
        this.atkTarget = this.monsters.nearest(p.pos, ATTACK_RANGE);
        this.faceTarget();
        p.startAttack();
    }

    /** 每帧推进主角的动作；这一帧松手时放箭 */
    update(dt: number) {
        if (this.player.animate(dt)) this.releaseArrow();
    }

    /**
     * 这一帧被石头砸中 hits 次（RockManager.update 的返回值）。砸中了才扣血：
     * Player.hurt 会 emit playerHurt，HurtFlash 监听后闪红（原来是 Main 里的 if (hits > 0) { hurt; flashHurt }）
     */
    takeRockHits(hits: number) {
        if (hits > 0) this.player.hurt(hits);
    }

    private faceTarget() {
        const p = this.player, t = this.atkTarget;
        if (!t || t.dead) return;
        p.heading = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
        p.syncNode();
    }

    /** 拉满松手：从弓的位置射出一支箭 */
    private releaseArrow() {
        const p = this.player;
        this.faceTarget();
        p.muzzle(this.muzzle);
        const t = this.atkTarget && !this.atkTarget.dead ? this.atkTarget : null;
        if (t) this.arrows.fire(this.muzzle, t.pos.x, t.centerY, t.pos.z, t);
        else {
            // 没有目标：朝面前 20 米处齐胸高的位置射（上下坡时箭跟着地势走）
            const tx = p.pos.x + Math.sin(p.heading) * 20, tz = p.pos.z + Math.cos(p.heading) * 20;
            this.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null);
        }
        this.atkTarget = null;
    }
}
