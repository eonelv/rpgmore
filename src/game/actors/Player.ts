/**
 * 主角：卡通弓手。射箭动作的时间轴、生命和死亡状态（由 0.2 从 world/Actors.ts 拆出）。
 *
 * 1.2 加入蓄力（ChargeTimer）、翻滚和极限闪避（DodgeControl）、灵息（Stamina）。规则在同目录的纯逻辑类里，这里只做状态切换和动作姿势。
 * 动作状态：普攻（atkT：拉弓 → 放箭 → 后摇）、蓄力（charge：举弓拉满并保持，可以慢走）、翻滚（dodge.motion），三者互斥。
 * - 翻滚可以取消普攻后摇和蓄力；拉弓（放箭之前）按翻滚先缓冲，放箭后马上翻（设计 01 §5"可以取消普攻后摇"）。
 *   3.5：技能都是瞬发的，只有后跃射击有持续的动作（后跃复用翻滚的时间轴，见 requestLeap），后跃中按翻滚返回 busy，所以翻滚取消不了技能。
 * - 时间：animate、dodgeStep 用玩法 dt（gdt）；即将命中的敌方攻击按敌人的时间倒计时（tickIncoming(edt)；组装根没接时退回 gdt）
 *
 * 1.7：生命扣到 0 时死亡（不再保底 1 点）。死亡中所有动作锁定：不能移动（moveFree、advance 不动）、射击、蓄力、翻滚，
 * 也不再受伤；模型向后倒下。回血、药瓶、生命上限随等级、死亡惩罚和复活的时机都在 PlayerLife，这里只提供 dead 状态和 revive()。
 */
import { events } from "../../core/GameEvents";
import type { LocomotionState } from "../../core/Types";
import { ATTACK_FIRE, ATTACK_HOLD, ATTACK_RAISE, ATTACK_TIME, CHARGE_FULL_TIME, PLAYER_SPEED } from "../../data/Player";
import { ArcherModel, DRAW_MAX } from "../../world/Archer";
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { Vec2 } from "../../world/PathFinder";
import { groundY } from "../../world/WorldGen";
import { CELL, Cell } from "../../world/WorldConfig";
import { FALL_LEDGE_DROP, SHORE_FAR } from "../../data/Locomotion";
import { ABILITY_BITS } from "../../data/Abilities";
import { playerStats } from "../combat/Stats";
import { ChargeTimer, PlayerShot, shotFromCharge } from "./Charge";
import { DodgeControl, DodgeStart } from "./Dodge";
import { LocoContext, LocoStep, Locomotion } from "./Locomotion";
import { Stamina } from "./Stamina";

// 移动速度、射箭节奏是玩法数值，0.4 移到 data/Player.ts

/** 死亡时模型向后倒下的角度（度，绕本地 X 轴；表现参数） */
const FALL_ANGLE = -90;
/** 倒下用时（秒；表现参数） */
const FALL_TIME = 0.3;

/** 主角：卡通弓手 */
export class Player extends Mover {
    /**
     * 元素状态用的编号（5.8）：怪物编号从 1 起自增，主角用 0，和它们不冲突。
     * 水蛙吐水弹给主角加"湿"时，状态系统按这个编号存（StatusTarget.id）
     */
    readonly id = 0;
    /** 生命上限（点）。初始值是 1 级裸装 200，只是占位：读档后 PlayerLife.refresh 按等级和装备（Stats.recalc）设置（2.2） */
    maxHp = playerStats(1).maxHp;
    /** 当前生命（点，0 ~ maxHp）。回血、喝药由 PlayerLife 写 */
    hp = this.maxHp;
    /** 已死亡（1.7）：hurt 扣到 0 时为 true，revive 后为 false */
    private _dead = false;
    /** 死后过了多久（秒，倒下动画用） */
    private deadT = 0;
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
    /** 移动状态机（5.1）：游泳、攀爬、滑翔、下落、骑乘。纯逻辑，Player 每帧喂它输入 */
    private loco = new Locomotion();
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
        // 滑翔、下落时节点放在空中的绝对高度（Mover 的通用入口，5.1）；不在空中时为 -Infinity，和原来一样贴地
        this.airY = () => this.loco.airY;
    }

    /** 现在能不能开始射下一箭（普攻动作、蓄力、翻滚中、死亡后都不能；游泳和攀爬中也不能，设计 05 §4.1、§4.2） */
    get canAttack() {
        return !this._dead && this.atkT < 0 && !this.charge.active && !this.dodge.motion.active && this.loco.canAttack;
    }

    /** 能不能开始一次冲刺（5.7 凤翔，批次 B 复核退回 5）：没死、不在翻滚 / 后跃中、移动状态允许翻滚（不在滑翔、攀爬、下落中） */
    get canDash(): boolean { return !this._dead && !this.dodge.motion.active && this.loco.canDodge; }
    /** 翻滚不耗灵息的判断（5.6a 风行，转给 DodgeControl.costFree） */
    setDodgeCostFree(f: () => boolean) { this.dodge.costFree = f; }

    /** 已死亡（1.7；HUD 读，计划修订 #64 的 HudPlayerView.dead） */
    get dead() { return this._dead; }

    /** 正在拉弓（普攻的箭还没射出去）：这段时间站在原地不能移动 */
    get drawing() { return this.atkT >= 0 && this.atkT < ATTACK_FIRE; }

    /** 正在蓄力（可以慢走，移速 ×CHARGE_MOVE_MUL） */
    get charging() { return this.charge.active; }
    /** 已经蓄了多久（秒；没在蓄力时为 0） */
    get chargeTime() { return this.charge.active ? this.charge.t : 0; }
    /** 正在翻滚（含 3.5 的后跃） */
    get dodging() { return this.dodge.motion.active; }
    /** 正在后跃（3.5 后跃射击） */
    get leaping() { return this.dodge.motion.backward; }
    /** 无敌（翻滚的前 0.25 秒；3.5 后跃射击整个后跃过程）。1.4 的怪物伤害、1.7 的受伤处理读它，为 true 时不扣血 */
    get invulnerable() { return this.dodge.motion.invulnerable; }
    /** 极限闪避后的下一箭必定暴击（还没射出） */
    get nextShotCrit() { return this.nextCrit; }
    /** 记录中的即将命中主角的敌方攻击数（DEBUG 读数用） */
    get incomingCount() { return this.dodge.incoming.count; }

    // ---------------- 5.1：移动状态（5.0 的占位换成状态机的真实值） ----------------

    /** 当前移动状态（walk/swim/climb/glide/ride；自由下落对外仍报 walk，用 falling 区分） */
    get locomotion(): LocomotionState { return this.loco.state; }
    /** 在水里（游泳，或站在水格子上涉水。怪物的"湿"环境元素、雷导电读它，涉水也算湿） */
    get inWater(): boolean { return this.loco.inWater; }
    /** 离地高度（米；滑翔、下落中 > 0） */
    get airHeight(): number { return this.loco.airHeight; }
    /** 正在自由下落（没展开滑翔） */
    get falling(): boolean { return this.loco.falling; }
    /** 被定身中（藤蔓怪、古藤之母抓人） */
    get rooted(): boolean { return this.loco.rootedNow; }
    /** 现在能不能召唤坐骑（游泳、攀爬中不能，设计 06 §4） */
    get canSummonMount(): boolean { return this.loco.canSummonMount; }
    /**
     * 是否雨天（攀爬消耗 ×1.5）。组装根注入 WeatherState 的判断，每帧现读；不设时按不下雨。
     * 状态机不读天气系统（设计 05 §4.2 的雨天由调用方传入）
     */
    raining: () => boolean = () => false;
    /** 是否在骑乘（4.7）。组装根注入 () => mount.riding；不设时不骑 */
    riding: () => boolean = () => false;
    /** 滑翔不耗灵息（5.6b 风行「乘风」）。组装根注入 () => skills.glideFree；不设时照常扣 */
    glideFree: () => boolean = () => false;

    /** 被定身 t 秒（取剩余时间和 t 的较大值；翻滚成功时挣脱） */
    root(t: number): void { this.loco.root(t); }
    /** 上升气流抬高滑翔（5.11，转给 Locomotion.lift；不在滑翔时忽略）。节点高度由 airY 跟着变 */
    liftGlide(m: number): void { this.loco.lift(m); }
    /**
     * 被拖动 (dx, dz) 米（水鬼把主角拖进水里）。无阻挡应用：拖进水里不受"没有游泳能力会被挡住"的限制。
     * 不改变面向（被拖不是主动移动）
     */
    pull(dx: number, dz: number): void {
        if (this._dead) return;
        const d = this.loco.pull(dx, dz);
        this.pos.x += d.dx;
        this.pos.z += d.dz;
        this.syncNode();
    }

    /**
     * 地面高度（米）。默认就是 WorldGen.groundY；状态机的坡度、空中高度和 moveFree 的走下坎检测都读它。
     * 留成字段只是为了测试能换成可控的地形（真实地形是程序生成的），游戏里不改
     */
    groundAt: (x: number, z: number) => number = groundY;

    /** 复用的状态机输入（每帧现填，不 new） */
    private locoCtx: LocoContext = {
        x: 0, z: 0, cellKind: 0, shoreCells: 0, dirX: 0, dirZ: 0,
        jumpPressed: false, dt: 0, abilities: 0, raining: false, maxHp: 100,
        waterKind: Cell.Water, mountainKind: Cell.Mountain, riding: false, glideFree: false,
        groundAt: (x, z) => this.groundAt(x, z), canStand: (x, z) => this.canStand(x, z),
        canFly: (x, z) => this.canStand(x, z, ABILITY_BITS.swim),
    };

    /**
     * 推进移动状态机一帧（5.1，PlayerMovement 在移动分支里调用）。
     * 返回这一帧的位移建议：takeover 为 true 时 PlayerMovement 按 dx/dz 移动（不再走步行 moveFree），
     * flying 为 true 时位移不检查阻挡（滑翔、下落、溺水回岸）。
     * 状态切换、溺水、着地的事件在这里 emit。
     */
    stepLocomotion(dt: number, dirX: number, dirZ: number, jumpPressed: boolean): LocoStep {
        const c = this.locoCtx;
        c.x = this.pos.x; c.z = this.pos.z;
        const gx = Math.floor(this.pos.x / CELL), gz = Math.floor(this.pos.z / CELL);
        c.cellKind = this.nav.kind(gx, gz);
        c.shoreCells = this.shoreCells(gx, gz, c.cellKind);
        c.dirX = dirX; c.dirZ = dirZ;
        c.jumpPressed = jumpPressed;
        c.dt = dt;
        c.abilities = this.abilities ? this.abilities() : 0;
        c.raining = this.raining();
        c.maxHp = this.maxHp;
        c.riding = this.riding();
        c.glideFree = this.glideFree();
        const step = this.loco.step(c, this.stamina);
        this.emitLoco(step);
        return step;
    }

    /**
     * 状态机事件转成 GameEvents（事件对象每次新建：状态切换和溺水每秒最多一次，不进热路径）。
     * 溺水、摔伤扣血走 hurt（复核退回第 8 条）：发 playerHurt、扣到 0 时死亡。
     * 溺水的顺序：先发 drowned、再扣血，位移（回岸）由 PlayerMovement 在这之后应用——
     * 扣血致死时 moveFlying 在死亡中不动，主角倒在溺水处，复活由 PlayerLife 放到复活点（不先拉回岸再倒下）
     */
    private emitLoco(step: LocoStep) {
        for (const e of step.events) {
            if (e.kind === "locomotionChanged") events.emit("locomotionChanged", { state: e.state, prev: e.prev });
            else if (e.kind === "drowned") {
                events.emit("drowned", { pos: { x: e.pos.x, z: e.pos.z }, hpLost: e.hpLost });
                this.hurt(e.hpLost);
            } else {
                events.emit("glideLanded", { pos: { x: e.pos.x, z: e.pos.z }, fallHeight: e.fallHeight, damage: e.damage });
                if (e.damage > 0) this.hurt(e.damage);
            }
        }
    }

    /** 离最近岸边多少格（不在水里返回 0）。八邻域里有非水格子就是 1 格内（涉水按步行） */
    private shoreCells(gx: number, gz: number, kind: number): number {
        if (kind !== Cell.Water) return 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            if (this.nav.kind(gx + dx, gz + dz) !== Cell.Water) return 1;
        }
        return SHORE_FAR;   // 更远的距离不影响判定（涉水只看 ≤ 1 格），不用再搜
    }

    /**
     * 从高处掉下（5.1）：fromY 是走下坎之前的地面高度，groundNow 是现在脚下的。
     * moveFree 发现地面骤降超过 FALL_LEDGE_DROP 时调用；在地上走时才生效（游泳、攀爬、滑翔、下落中不重复触发）
     */
    dropOff(fromY: number, groundNow: number): void { this.loco.dropOff(fromY, groundNow); }

    /** 翻滚成功时挣脱定身（设计：翻滚可以挣脱） */
    private breakRoot(): void { this.loco.breakRoot(); }

    /**
     * 被打中：扣 damage 点血（怪物按 Damage.calc 算好的伤害，任务 1.4）。扣到 0 时死亡（1.7）：打断蓄力、普攻、翻滚，放弃寻路路径。
     * from 是伤害来源的水平位置（可选），复制一份放进事件。
     * 活着时每次调用都 emit playerHurt（PlayerLife 监听它重置脱战计时，hpAfter 为 0 时开始死亡流程）；已经死了的不再受伤、不发事件
     */
    hurt(damage: number, from?: Vec2) {
        if (this._dead) return;
        const before = this.hp;
        this.hp = Math.max(0, this.hp - (damage > 0 ? damage : 0));   // 负数、NaN 按 0 处理
        if (this.hp <= 0) this.die();
        // from：伤害来源的水平位置（批次 C 接线），受击方向指示用。事件对象每次新建：受击频率低（每秒几次），不进帧循环
        events.emit("playerHurt", from ? { dmg: before - this.hp, hpAfter: this.hp, from: { x: from.x, z: from.z } } : { dmg: before - this.hp, hpAfter: this.hp });
    }

    /**
     * 在 (x, z) 复活（PlayerLife 在倒地结束时调用）：生命、灵息回满，站起来，解除死亡状态。
     * 寻路标记由组装根在 PlayerLife.onRevive 里取消
     */
    revive(x: number, z: number) {
        this._dead = false;
        this.deadT = 0;
        this.hp = this.maxHp;
        this.stamina.value = this.stamina.max;
        // 倒地期间怪物照样会预告攻击，复活时清掉，免得一复活就误判极限闪避
        this.dodge.incoming.clear();
        this.cancelPath();
        this.finalTarget = null;
        this.pos.x = x;
        this.pos.z = z;
        this.lastX = x;
        this.lastZ = z;
        // 移动状态机回到地面（滑翔中死亡后复活不会浮在空中，5.A 第二次复核新问题 1）
        this.loco.reset(x, z);
        this.model.root.transform.localRotationEulerX = 0;
        this.syncNode();
    }

    /**
     * 传送到 (x, z)（3.9b 风铃石，计划修订 #109）：只移动，不回血、不回灵息、不改死亡状态（和 revive 区分）。
     * 清掉路径和即将命中的预告（离开了原来的怪），取消蓄力
     */
    teleport(x: number, z: number) {
        this.dodge.incoming.clear();
        this.cancelCharge();
        this.cancelPath();
        this.finalTarget = null;
        this.pos.x = x;
        this.pos.z = z;
        this.lastX = x;
        this.lastZ = z;
        // 移动状态机回到地面（下落中传送不会按原来的落差摔伤，5.A 第二次复核新问题 1）
        this.loco.reset(x, z);
        this.syncNode();
    }

    /** 骑乘时模型抬高多少米（4.7，组装根上马时设 MOUNT_RIDE_HEIGHT、下马设 0）。只影响画面，不影响 centerY 和命中 */
    rideLift = 0;
    private liftTmp = new Laya.Vector3();

    syncNode() {
        super.syncNode();
        // Mover 的构造函数里就会调 syncNode，那时本类的字段还没初始化（rideLift、liftTmp 是 undefined），所以用真值判断
        if (this.rideLift && this.liftTmp) {
            const t = this.node.transform, p = t.position;
            this.liftTmp.setValue(p.x, p.y + this.rideLift, p.z);
            t.position = this.liftTmp;
        }
    }

    /**
     * 自由移动，并检测从高处掉下（5.1）：这一步地面高度骤降超过 FALL_LEDGE_DROP 时进入下落。
     * 滑翔、下落、溺水回岸的无阻挡位移走 moveFlying，不经过这里，不会重复触发。
     */
    moveFree(dx: number, dz: number) {
        if (this._dead) return;
        const y0 = this.groundAt(this.pos.x, this.pos.z);
        super.moveFree(dx, dz);
        const g1 = this.groundAt(this.pos.x, this.pos.z);
        if (y0 - g1 > FALL_LEDGE_DROP) this.loco.dropOff(y0, g1);
    }

    /**
     * 不再检查阻挡的位移（5.1）：滑翔、下落、着地、溺水回岸用。空中的撞墙和落点状态机已经用 canStand 检查过
     * （复核退回第 9 条），这里直接应用；也不走 moveFree 的落差检测（下落本身就是掉落，不能再触发一次）。
     * 有位移时面向跟着转（和 moveFree 一样）
     */
    moveFlying(dx: number, dz: number) {
        if (this._dead) return;
        if (dx !== 0 || dz !== 0) this.heading = Math.atan2(dx, dz);
        this.pos.x += dx;
        this.pos.z += dz;
        this.syncNode();
    }

    /** 死亡中不沿路径走（返回 false = 没走到终点，PlayerMovement 不会续接分段寻路） */
    advance(dt: number): boolean {
        if (this._dead) return false;
        return super.advance(dt);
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
     * 取消蓄力和普攻，不放箭，同时清掉拉弓中缓冲的翻滚（2.7b：打开面板时调用；取消蓄力的几行和 requestDodge 一样，
     * 清翻滚缓冲和 die() 一样。不清的话 atkT 归零后下一帧会开始缓冲的翻滚，2.C 第二步复核）
     */
    cancelCharge() {
        this.charge.stop();
        this.atkT = -1;
        this.fireNow = false;
        this.shotChargeT = 0;
        this.dodge.clearBuffer();
    }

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
        if (this._dead) return "busy";
        // 5.1：游泳、攀爬、滑翔、下落中空格是"跳"（PlayerMovement 交给状态机），不翻滚
        if (!this.loco.canDodge) return "busy";
        let dx = this.moveDirX, dz = this.moveDirZ;
        if (!dx && !dz) { dx = Math.sin(this.heading); dz = Math.cos(this.heading); }
        const r = this.dodge.tryStart(dx, dz, this.drawing);
        if (r === "started" || r === "perfect") {
            this.charge.stop();
            this.atkT = -1;
            this.fireNow = false;
            this.heading = Math.atan2(this.dodge.motion.dirX, this.dodge.motion.dirZ);
            this.syncNode();
            this.breakRoot();   // 5.1：翻滚成功挣脱定身
            this.onDodgeStart();
            if (r === "perfect") {
                this.nextCrit = true;
                this.onPerfectDodge();
            }
        }
        return r;
    }

    /**
     * 后跃（3.5 后跃射击）：朝 (dx, dz) 位移 dist 米、用时 time 秒，前 invuln 秒无敌；不扣灵息，不判极限闪避。
     * 复用翻滚的时间轴（DodgeMotion.startCustom）：位移由 PlayerMovement 照常调 dodgeStep，撞墙停下；无敌走 invulnerable。
     * 位移期间保持现在的面向（面朝目标往后跳）。开始时取消蓄力和普攻、调 onDodgeStart（取消寻路）。
     * 死亡或已经在翻滚 / 后跃时返回 false。
     * backward = false（5.7 凤翔的冲刺）：向前冲，面向跟着位移方向；滑翔、攀爬、下落中不能冲（和翻滚同一条件）
     */
    requestLeap(dx: number, dz: number, dist: number, time: number, invuln: number, backward = true): boolean {
        if (this._dead) return false;
        if (!backward && !this.loco.canDodge) return false;
        if (!this.dodge.tryLeap(dx, dz, dist, time, invuln, backward)) return false;
        this.charge.stop();
        this.atkT = -1;
        this.fireNow = false;
        this.shotChargeT = 0;
        this.onDodgeStart();
        return true;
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
        const back = m.backward;
        const d = m.step(dt);
        if (d <= 0) return;
        const dx = m.dirX * d, dz = m.dirZ * d;
        const x0 = this.pos.x, z0 = this.pos.z, h0 = this.heading;
        this.moveFree(dx, dz);
        // 后跃（3.5）：moveFree 会把面向转到位移方向，改回原来的面向（面朝目标往后跳）
        if (back) { this.heading = h0; this.syncNode(); }
        if (Math.abs(this.pos.x - x0 - dx) > 1e-6 || Math.abs(this.pos.z - z0 - dz) > 1e-6) m.stop();
    }

    /** 每帧更新动作；返回 true = 这一帧松手放箭 */
    animate(dt: number): boolean {
        const moving = Math.abs(this.pos.x - this.lastX) + Math.abs(this.pos.z - this.lastZ) > 1e-4;
        this.lastX = this.pos.x;
        this.lastZ = this.pos.z;

        // 1.7：死亡中只播倒下（绕本地 X 轴向后倒，FALL_TIME 秒倒平），不推进任何动作
        if (this._dead) {
            this.deadT += dt;
            this.model.root.transform.localRotationEulerX = FALL_ANGLE * Math.min(1, this.deadT / FALL_TIME);
            this.model.pose(dt, false, 0, 0, false);
            return false;
        }

        // 1.2：灵息恢复（水里和攀爬中不恢复，设计 05 §3）、翻滚缓冲、即将命中的攻击（组装根没接敌人时间时用 gdt）
        if (this.loco.canRegen) this.stamina.update(dt);
        this.dodge.update(dt);
        if (!this.enemyClock) this.dodge.incoming.update(dt);
        // 拉弓时按的翻滚：箭射出去之后（上一帧已放箭）马上翻
        if (this.dodge.buffered && !this.drawing && !this.fireNow) this.requestDodge();

        if (this.dodge.motion.active) {
            // 后跃（3.5）：举着弓往后滑（占位姿势，没有专门的动画）；翻滚照旧
            if (this.dodge.motion.backward) this.model.pose(dt, false, 1, 0, false);
            else this.model.poseRoll(dt, this.dodge.motion.progress);
            return false;
        }
        // 5.1：游泳、攀爬、滑翔的姿势（占位，world/Archer 的入口）。不举弓，覆盖后面的射箭姿势
        const loco = this.loco.state;
        if (loco === "swim") { this.model.poseSwim(dt, moving); return false; }
        if (loco === "climb") { this.model.poseClimb(dt, moving); return false; }
        if (loco === "glide" || this.loco.falling) { this.model.poseGlide(dt); return false; }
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

    /** 生命扣到 0：进入死亡状态，打断所有动作 */
    private die() {
        this._dead = true;
        this.deadT = 0;
        this.charge.stop();
        this.atkT = -1;
        this.fireNow = false;
        this.shotChargeT = 0;
        this.nextCrit = false;
        this.dodge.motion.cancel();
        this.dodge.clearBuffer();
        this.dodge.incoming.clear();
        this.cancelPath();
        this.finalTarget = null;
    }

    /** 箭离弦的世界坐标 */
    muzzle(out: Laya.Vector3) {
        const m = ArcherModel.MUZZLE, c = Math.cos(this.heading), s = Math.sin(this.heading);
        out.setValue(this.pos.x + m[0] * c + m[2] * s, groundY(this.pos.x, this.pos.z) + m[1] + (this.rideLift || 0), this.pos.z - m[0] * s + m[2] * c);
    }
}
