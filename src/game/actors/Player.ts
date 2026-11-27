/**
 * 主角：卡通弓手。射箭动作的时间轴、血量和回血（由 0.2 从 world/Actors.ts 拆出）。
 *
 * 1.2 加入蓄力（ChargeTimer）、翻滚和极限闪避（DodgeControl）、灵息（Stamina）。规则在同目录的纯逻辑类里，这里只做状态切换和动作姿势。
 * 动作状态：普攻（atkT：拉弓 → 放箭 → 后摇）、蓄力（charge：举弓拉满并保持，可以慢走）、翻滚（dodge.motion），三者互斥。
 * - 翻滚可以取消普攻后摇和蓄力；拉弓（放箭之前）按翻滚先缓冲，放箭后马上翻（设计 01 §5"可以取消普攻后摇"）。设计里"不能取消技能"一条要等技能系统（任务 3.5）上线后再加。
 * - 时间：animate、dodgeStep 用玩法 dt（gdt）；即将命中的敌方攻击按敌人的时间倒计时（tickIncoming(edt)；组装根没接时退回 gdt）
 */
import { events } from "../../core/GameEvents";
import { ATTACK_FIRE, ATTACK_HOLD, ATTACK_RAISE, ATTACK_TIME, CHARGE_FULL_TIME, PLAYER_SPEED, REGEN_DELAY, REGEN_RATE } from "../../data/Player";
import { ArcherModel, DRAW_MAX } from "../../world/Archer";
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { Vec2 } from "../../world/PathFinder";
import { groundY } from "../../world/WorldGen";
import { playerStats } from "../combat/Stats";
import { ChargeTimer, PlayerShot, shotFromCharge } from "./Charge";
import { DodgeControl, DodgeStart } from "./Dodge";
import { Stamina } from "./Stamina";

// 生命、回血、移动速度、射箭节奏是玩法数值，0.4 移到 data/Player.ts

/** 主角：卡通弓手 */
export class Player extends Mover {
    /** 生命上限（点）：1 级标准装 300（设计 02 §3，计划修订 #52，任务 1.4）。升级后的上限在 1.7 处理 */
    readonly maxHp = playerStats(1).maxHp;
    hp = this.maxHp;
    private sinceHurt = 0;
    private model: ArcherModel;
    /** 射箭动作进行到第几秒；< 0 = 没在射箭 */
    private atkT = -1;
    private lastX: number;
    private lastZ: number;

    // ---- 1.2：蓄力、翻滚、灵息 ----
    /** 灵息（翻滚、冲刺消耗） */
    readonly stamina = new Stamina();
    /** 翻滚、翻滚缓冲、极限闪避 */
    private dodge = new DodgeControl(this.stamina);
    /** 蓄力计时 */
    private charge = new ChargeTimer();
    /** 这一箭的蓄力时间（秒，0 = 普攻）。放箭时由 PlayerCombat 通过 shotCharge 读取 */
    private shotChargeT = 0;
    /** 松开蓄力（≥ ATTACK_FIRE）时这一帧立即放箭 */
    private fireNow = false;
    /** 极限闪避后，下一箭必定暴击（设计 01 §5）。PlayerCombat 放箭时 consumeNextShotCrit() 读取并清掉 */
    private nextCrit = false;
    /** tickIncoming 被调用过：即将命中的攻击改按敌人的时间倒计时 */
    private enemyClock = false;
    /** 这一帧的移动输入方向（世界坐标，不必归一化；没有输入时为 0）。PlayerMovement 每帧写入，翻滚方向用 */
    moveDirX = 0;
    moveDirZ = 0;
    /** 刚好满蓄的那一帧调用（满蓄提示：音效、闪光），由 PlayerCombat 设置 */
    onChargeFull: () => void = () => { };
    /** 开始翻滚时调用（取消寻路等），由 PlayerCombat 设置 */
    onDodgeStart: () => void = () => { };
    /** 极限闪避成功时调用（子弹时间、能量），由 PlayerCombat 设置 */
    onPerfectDodge: () => void = () => { };

    constructor(scene: Laya.Scene3D, pos: Vec2, nav: NavGrid) {
        const model = new ArcherModel();
        scene.addChild(model.root);
        super(model.root, pos, PLAYER_SPEED, nav);
        this.model = model;
        this.lastX = pos.x;
        this.lastZ = pos.z;
    }

    /** 现在能不能开始射下一箭（普攻动作、蓄力、翻滚中都不能） */
    get canAttack() { return this.atkT < 0 && !this.charge.active && !this.dodge.motion.active; }

    /** 正在拉弓（普攻的箭还没射出去）：这段时间站在原地不能移动 */
    get drawing() { return this.atkT >= 0 && this.atkT < ATTACK_FIRE; }

    /** 正在蓄力（可以慢走，移速 ×CHARGE_MOVE_MUL） */
    get charging() { return this.charge.active; }
    /** 已经蓄了多久（秒；没在蓄力时为 0） */
    get chargeTime() { return this.charge.active ? this.charge.t : 0; }
    /** 正在翻滚 */
    get dodging() { return this.dodge.motion.active; }
    /** 无敌（翻滚的前 0.25 秒）。1.4 的怪物伤害、1.7 的受伤处理读它，为 true 时不扣血 */
    get invulnerable() { return this.dodge.motion.invulnerable; }
    /** 极限闪避后的下一箭必定暴击（还没射出） */
    get nextShotCrit() { return this.nextCrit; }
    /** 记录中的即将命中主角的敌方攻击数（DEBUG 读数用） */
    get incomingCount() { return this.dodge.incoming.count; }

    /**
     * 被打中：扣 damage 点血（怪物按 Damage.calc 算好的伤害，任务 1.4），但不会死（死亡在 1.7）。
     * 每次调用都 emit playerHurt（血已经是 1 时 dmg 为 0，闪红照常）
     */
    hurt(damage: number) {
        const before = this.hp;
        this.hp = Math.max(1, this.hp - damage);
        this.sinceHurt = 0;
        events.emit("playerHurt", { dmg: before - this.hp, hpAfter: this.hp });
    }

    /** 身体中心的高度（石头的命中判定用） */
    get centerY() { return groundY(this.pos.x, this.pos.z) + 0.8; }

    /** 开始普攻（J / 左键 / 蓄力不足时）。不能射时什么都不做 */
    startAttack() {
        if (!this.canAttack) return;
        this.atkT = 0;
        this.shotChargeT = 0;
    }

    /** 开始蓄力（K / 手机攻击键）。返回是否开始了 */
    startCharge(): boolean {
        if (!this.canAttack) return false;
        this.charge.start();
        return true;
    }

    /**
     * 松开蓄力。蓄满 ATTACK_FIRE（普攻拉弓的时长）的这一帧立即放箭，倍率和穿透由 PlayerCombat 按 shotCharge 算（< 0.3 秒是普攻）；
     * 没蓄满的接着普攻的时间轴拉完再放，所以点按 K 不会比普攻射得快
     */
    releaseCharge() {
        if (!this.charge.active) return;
        const t = this.charge.t;
        this.charge.stop();
        if (t < ATTACK_FIRE) {
            this.atkT = t;
            this.shotChargeT = 0;
        } else {
            this.atkT = ATTACK_FIRE;
            this.shotChargeT = t;
            this.fireNow = true;
        }
    }

    /** 这一帧放出的箭的蓄力时间（秒，0 = 普攻）。animate 返回 true 之后读 */
    get shotCharge() { return this.shotChargeT; }

    /**
     * 填写这一箭的射击参数（animate 返回 true 之后调用）：按蓄力时间算倍率、穿透、完美射击（设计 01 §4），
     * 并取走"下一箭必定暴击"（极限闪避，设计 01 §5）。不 new
     */
    fillShot(out: PlayerShot): PlayerShot {
        shotFromCharge(this.shotChargeT, out);
        out.crit = this.consumeNextShotCrit();
        return out;
    }

    /** 读出并清掉"下一箭必定暴击" */
    consumeNextShotCrit(): boolean {
        const c = this.nextCrit;
        this.nextCrit = false;
        return c;
    }

    /**
     * 请求翻滚：有移动输入时按移动方向，否则朝面向。灵息不足不翻；拉弓中缓冲到放箭后。
     * 开始翻滚时取消蓄力和普攻后摇；有敌方攻击在 0.15 秒内命中时是极限闪避（下一箭必暴击，并调用 onPerfectDodge）
     */
    requestDodge(): DodgeStart {
        let dx = this.moveDirX, dz = this.moveDirZ;
        if (!dx && !dz) { dx = Math.sin(this.heading); dz = Math.cos(this.heading); }
        const r = this.dodge.tryStart(dx, dz, this.drawing);
        if (r === "started" || r === "perfect") {
            this.charge.stop();
            this.atkT = -1;
            this.fireNow = false;
            this.heading = Math.atan2(this.dodge.motion.dirX, this.dodge.motion.dirZ);
            this.syncNode();
            this.onDodgeStart();
            if (r === "perfect") {
                this.nextCrit = true;
                this.onPerfectDodge();
            }
        }
        return r;
    }

    /**
     * 敌人的攻击将在 timeToHit 秒（敌人的时间）后命中主角。1.4 的怪物在攻击前摇开始时调用（近战扑咬、投石都可以）。
     * 没人调用时不会触发极限闪避，翻滚的其他效果照常
     */
    incomingHit(timeToHit: number) {
        this.dodge.incoming.add(timeToHit);
    }

    /** 用敌人的时间（edt）推进即将命中的攻击。组装根在怪物更新之后调用；调用过一次之后 animate 不再用 gdt 推进它 */
    tickIncoming(edt: number) {
        this.enemyClock = true;
        this.dodge.incoming.update(edt);
    }

    /**
     * 翻滚位移（PlayerMovement 在翻滚时代替正常移动调用，dt = gdt）。沿翻滚方向走这一帧的距离，按 NavGrid 检查能不能站；
     * 任何一个轴被挡住就算撞墙，之后不再位移（动作和无敌照常走完）
     */
    dodgeStep(dt: number) {
        const m = this.dodge.motion;
        const d = m.step(dt);
        if (d <= 0) return;
        const dx = m.dirX * d, dz = m.dirZ * d;
        const x0 = this.pos.x, z0 = this.pos.z;
        this.moveFree(dx, dz);
        if (Math.abs(this.pos.x - x0 - dx) > 1e-6 || Math.abs(this.pos.z - z0 - dz) > 1e-6) m.stop();
    }

    /** 每帧更新动作；返回 true = 这一帧松手放箭 */
    animate(dt: number): boolean {
        const moving = Math.abs(this.pos.x - this.lastX) + Math.abs(this.pos.z - this.lastZ) > 1e-4;
        this.lastX = this.pos.x;
        this.lastZ = this.pos.z;

        this.sinceHurt += dt;
        if (this.sinceHurt >= REGEN_DELAY && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + REGEN_RATE * dt);

        // 1.2：灵息恢复、翻滚缓冲、即将命中的攻击（组装根没接敌人时间时用 gdt）
        this.stamina.update(dt);
        this.dodge.update(dt);
        if (!this.enemyClock) this.dodge.incoming.update(dt);
        // 拉弓时按的翻滚：箭射出去之后（上一帧已放箭）马上翻
        if (this.dodge.buffered && !this.drawing && !this.fireNow) this.requestDodge();

        if (this.dodge.motion.active) {
            this.model.poseRoll(dt, this.dodge.motion.progress);
            return false;
        }
        if (this.charge.active) {
            if (this.charge.update(dt)) this.onChargeFull();
            const t = this.charge.t;
            // 和普攻同样的举弓、拉弦曲线，拉满后保持
            const k = Math.min(1, Math.max(0, (t - ATTACK_RAISE * 0.5) / (ATTACK_FIRE - ATTACK_RAISE * 0.5)));
            this.model.poseCharge(dt, moving, Math.min(1, t / ATTACK_RAISE), DRAW_MAX * k * (2 - k), t >= CHARGE_FULL_TIME);
            return false;
        }

        let aim = 0, draw = 0, nocked = false, fired = this.fireNow;
        this.fireNow = false;
        if (this.atkT >= 0) {
            const before = this.atkT;
            const t = this.atkT = before + dt;
            fired = fired || (before < ATTACK_FIRE && t >= ATTACK_FIRE);
            if (t >= ATTACK_TIME) this.atkT = -1;
            else {
                aim = t < ATTACK_RAISE ? t / ATTACK_RAISE
                    : t < ATTACK_HOLD ? 1 : 1 - (t - ATTACK_HOLD) / (ATTACK_TIME - ATTACK_HOLD);
                if (t < ATTACK_FIRE) {
                    nocked = true;
                    const k = Math.max(0, (t - ATTACK_RAISE * 0.5) / (ATTACK_FIRE - ATTACK_RAISE * 0.5));
                    draw = DRAW_MAX * k * (2 - k);   // 先快后慢地拉满
                }
            }
        }
        this.model.pose(dt, moving, aim, draw, nocked);
        return fired;
    }

    /** 箭离弦的世界坐标 */
    muzzle(out: Laya.Vector3) {
        const m = ArcherModel.MUZZLE, c = Math.cos(this.heading), s = Math.sin(this.heading);
        out.setValue(this.pos.x + m[0] * c + m[2] * s, groundY(this.pos.x, this.pos.z) + m[1], this.pos.z - m[0] * s + m[2] * c);
    }
}
