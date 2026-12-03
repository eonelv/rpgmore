/**
 * 主角移动状态机（任务 5.1，设计 05 §3、§4.1、§4.2、§4.3）。纯逻辑，不依赖 Laya，可在 Node 里直接测试。
 *
 * 对外状态只有 core/Types 的五种（walk/swim/climb/glide/ride）。内部多两个阶段：
 * - fall（自由下落）：对外报 walk，另有 falling 标志和 airHeight > 0 区分
 * - slide（攀爬灵息耗尽后沿坡面滑下）：对外报 climb（还贴在山壁上，不能攻击、不恢复灵息）
 * 这样不改 Types、不改 GameEvents 也能表达。
 *
 * 职责划分：
 * - 本类决定这一帧的状态、水平位移、空中高度、灵息消耗和事件（溺水、着地、状态切换）
 * - 空中（滑翔、下落）记录绝对高度 y，离地高度 = y − 当前位置的地面高度（复核退回第 6 条）。
 *   地面高度和"这里能不能站"由调用方通过 ctx.groundAt / ctx.canStand 提供，本类不 import world/
 * - 空中的水平位移在本类里先用 canStand 检查：撞到不可站的格子就停住，滑翔转下落（设计 05 §4.3）。
 *   所以 flying 的位移调用方可以直接应用（不用再检查）
 * - 游泳、攀爬、滑落的位移由调用方用带能力掩码的 moveFree 应用（贴墙滑动、被地形挡住）
 * - 灵息恢复不在这里：调用方按 canRegen 决定是否调用 Stamina.update（设计 05 §3"在水里和攀爬中不恢复"）
 *
 * 本任务不做：灵视（5.2）、冰雷元素（5.3）、上升气流（5.11）、灵鹤飞行（5.13）。
 */
import type { LocomotionState } from "../../core/Types";
import { ABILITY_BITS } from "../../data/Abilities";
import {
    CLIMB_RAIN_MUL, CLIMB_RETRY_STAMINA, CLIMB_SLIDE_MAX_TIME, CLIMB_SLIDE_SPEED, CLIMB_SPEED, CLIMB_STAMINA_RATE,
    CLIMB_STAND_SLOPE, CLIMB_START_HOLD, DROWN_HP_PCT, FALL_DAMAGE_PCT_PER_M, FALL_MIN_HEIGHT, FALL_SPEED, GLIDE_DESCENT,
    GLIDE_MIN_HEIGHT, GLIDE_SPEED, GLIDE_STAMINA_RATE, SLOPE_SAMPLE_DIST, SWIM_SPEED, SWIM_STAMINA_RATE, WALL_KICK_COST,
    WALL_KICK_DIST, WADE_SHORE_CELLS,
} from "../../data/Locomotion";
import { Stamina } from "./Stamina";

/** 内部阶段：对外的 walk 拆成"站在地上"和"自由下落"，对外的 climb 拆成"攀爬"和"滑落" */
type Phase = "ground" | "swim" | "climb" | "slide" | "glide" | "fall" | "ride";

/** 状态机发出的事件（Player 负责 emit；这里不 import GameEvents，保持可在 Node 测试） */
export type LocoEvent =
    /** 移动状态变了 */
    | { kind: "locomotionChanged"; state: LocomotionState; prev: LocomotionState }
    /** 游泳中灵息耗尽溺水：hpLost 是要扣的生命，pos 是溺水处（回岸前） */
    | { kind: "drowned"; pos: { x: number; z: number }; hpLost: number }
    /** 滑翔或下落着地：fallHeight 是落差（米），damage 是摔伤（0 = 没摔伤） */
    | { kind: "glideLanded"; pos: { x: number; z: number }; fallHeight: number; damage: number };

/** 一步的结果 */
export interface LocoStep {
    /** 这一帧的水平位移（米，世界坐标）。takeover 为 false 时为 0，由调用方的正常移动决定 */
    dx: number;
    dz: number;
    /**
     * 是否由状态机接管移动：true 时调用方不要再做 WASD 移动和寻路推进，按 dx/dz 走。
     * 游泳、攀爬、滑落、滑翔、下落、以及"正朝陡坡蓄力准备攀爬"时为 true；站在地上（含涉水）和骑乘时为 false
     */
    takeover: boolean;
    /**
     * 位移已经检查过（滑翔、下落、着地、溺水回岸）：调用方直接把位置加上 dx/dz，不再检查阻挡。
     * false 时按地形阻挡应用（moveFree，带能力掩码；蹬墙那一帧位移较长，调用方要分小段应用）
     */
    flying: boolean;
    /** 这一帧着地了（滑翔或下落降到地面）。落点已经检查过能站，不能站时 dx/dz 为 0 */
    landed: boolean;
    /**
     * 这一帧蹬了墙：沿坡面向上移动的距离（米，设计 05 §4.2"向上蹬 3 米"；0 = 没蹬）。
     * 对应的水平位移已经加进 dx/dz，调用方不用另算，这个字段给音效、动画用
     */
    wallKick: number;
    /** 这一帧发生的事件（溺水、着地、状态切换），按发生顺序 */
    events: LocoEvent[];
}

/** 一帧的输入（由 Player 收集） */
export interface LocoContext {
    /** 当前水平位置（米） */
    x: number;
    z: number;
    /** 脚下那一格的格子类型（world/WorldConfig 的 Cell 编号） */
    cellKind: number;
    /** 这一格离最近岸边几格（只有水里有意义；≥ 0。岸上、山里传 0） */
    shoreCells: number;
    /** 移动输入方向（世界坐标，不必归一化；没有输入时为 0） */
    dirX: number;
    dirZ: number;
    /** 这一帧按了跳（空格；和翻滚共用，区分逻辑在调用方）。只在按下的那一帧为 true */
    jumpPressed: boolean;
    /** 帧时长（秒，玩法 dt） */
    dt: number;
    /** 能力位掩码（data/Abilities 的 ABILITY_BITS） */
    abilities: number;
    /** 是否雨天（攀爬消耗 ×1.5；由调用方传入，本类不读天气系统） */
    raining: boolean;
    /** 主角生命上限（点，坠落和溺水按它算扣血） */
    maxHp: number;
    /** 水格子的编号（world/WorldConfig 的 Cell.Water；传入是为了不 import world/） */
    waterKind: number;
    /** 山体格子的编号（Cell.Mountain） */
    mountainKind: number;
    /** 是否在骑乘（由 Mount 决定；本类只把它并进状态，不接管移动） */
    riding: boolean;
    /** 滑翔不耗灵息（5.6b 风行「乘风」；由调用方传入，本类不读技能系统）。不传按 false */
    glideFree?: boolean;
    /** 地面高度（米，绝对值）。坡度、空中离地高度、着地判断用 */
    groundAt: (x: number, z: number) => number;
    /** 主角能不能站在 (x, z)（带能力掩码和主角半径）。着地落点、滑落停下用 */
    canStand: (x: number, z: number) => boolean;
    /**
     * 空中能不能飞过 (x, z)：和 canStand 一样，但水面算能飞过（设计 05 §5.2 默认滑翔可以飞越水面）。
     * 树、岩石、建筑、没有攀爬能力时的山体都挡住
     */
    canFly: (x: number, z: number) => boolean;
}

/** 内部阶段 → 对外状态（下落对外报 walk，滑落对外报 climb） */
function toState(phase: Phase): LocomotionState {
    if (phase === "ground" || phase === "fall") return "walk";
    if (phase === "slide") return "climb";
    return phase;
}

/** 没有位移的一步 */
function still(takeover: boolean, ev: LocoEvent[]): LocoStep {
    return { dx: 0, dz: 0, takeover, flying: false, landed: false, wallKick: 0, events: ev };
}

/** 主角移动状态机 */
export class Locomotion {
    private phase: Phase = "ground";
    /** 空中的绝对高度（米；只在滑翔、下落中有意义） */
    private y = 0;
    /** 离地高度（米；滑翔、下落中 > 0）= y − 当前位置的地面高度，每帧更新 */
    private air = 0;
    /** 这一段落差的起点（绝对高度，米）：走下坎或转入下落时的 y。着地时落差 = 它 − 落点地面高度 */
    private fallFromY = 0;
    /** 朝陡坡持续推了多久（秒）。达到 CLIMB_START_HOLD 才开始攀爬 */
    private pushT = 0;
    /** 滑落了多久（秒） */
    private slideT = 0;
    /** 攀爬耗尽后锁住攀爬：灵息恢复到 CLIMB_RETRY_STAMINA 前不能重新开始攀爬 */
    private climbLock = false;
    /** 站在地上且脚下是水（涉水） */
    private wet = false;
    /** 最后站立的岸边位置（溺水时回到这里） */
    private shoreX = 0;
    private shoreZ = 0;
    /** 被定身还剩多久（秒；藤蔓怪、古藤之母抓人。翻滚挣脱由调用方调 breakRoot） */
    private rooted = 0;
    /**
     * 当前这段游泳/攀爬/滑翔的灵息是否已经耗尽并触发过后果（溺水、滑落、收起滑翔）。
     * 耗尽只触发一次，离开该状态时清掉。
     */
    private spent = false;
    /** 这一帧的坡度梯度（地面高度对 x、z 的变化率），grad() 写入 */
    private gX = 0;
    private gZ = 0;
    /** 本帧的事件（复用同一个数组，调用方当帧读完） */
    private ev: LocoEvent[] = [];

    /** 当前对外状态 */
    get state(): LocomotionState { return toState(this.phase); }
    /**
     * 在水里：游泳，或站在水格子上涉水。怪物的"湿"环境元素、雷导电读它，涉水也算湿。
     * 涉水按步行处理（能攻击、翻滚、恢复灵息），只是这里为 true
     */
    get inWater(): boolean { return this.phase === "swim" || (this.phase === "ground" && this.wet); }
    /** 离地高度（米） */
    get airHeight(): number { return this.air; }

    /**
     * 上升气流把滑翔中的主角抬高 m 米（5.11 接线）。只在滑翔阶段生效，其他阶段忽略。
     * 落差起点跟着抬高：之后收伞下落，摔伤从新的高度算
     */
    lift(m: number) {
        if (this.phase !== "glide" || !(m > 0)) return;
        this.y += m;
        this.air += m;
        if (this.y > this.fallFromY) this.fallFromY = this.y;
    }
    /** 空中的绝对高度（米）；不在空中时为 -Infinity（Mover.airY 用：取它和地面高度的较大值） */
    get airY(): number { return this.phase === "glide" || this.phase === "fall" ? this.y : -Infinity; }
    /** 正在自由下落（没展开滑翔） */
    get falling(): boolean { return this.phase === "fall"; }
    /** 被定身中（不能移动） */
    get rootedNow(): boolean { return this.rooted > 0; }
    /**
     * 现在能不能攻击：游泳、攀爬（含滑落）中不能（设计 05 §4.1，攀爬同样不能）；
     * 滑翔、下落中也不能（双手张开，没有弓）。站在地上（含涉水）和骑乘时可以
     */
    get canAttack(): boolean { return this.phase === "ground" || this.phase === "ride"; }
    /** 现在能不能召唤坐骑：游泳、攀爬中不能（设计 06 §4"不能召唤：游泳中、攀爬中"） */
    get canSummonMount(): boolean { return this.phase !== "swim" && this.phase !== "climb" && this.phase !== "slide"; }
    /** 现在能不能翻滚：只有站在地上（含涉水）或骑乘时可以。空中、深水、攀爬中空格是"跳" */
    get canDodge(): boolean { return this.phase === "ground" || this.phase === "ride"; }
    /** 现在灵息能不能恢复：游泳、攀爬、滑落中不能（设计 05 §3）；涉水在可站立的地方，照常恢复 */
    get canRegen(): boolean { return this.phase !== "swim" && this.phase !== "climb" && this.phase !== "slide"; }
    /** 攀爬耗尽后还没解锁（灵息没恢复到 CLIMB_RETRY_STAMINA） */
    get climbLocked(): boolean { return this.climbLock; }
    /** 最后站立的岸边（溺水回岸用；没下过水时是 (0, 0)，调用方应在开局 setShore 一次） */
    get shorePos(): { x: number; z: number } { return { x: this.shoreX, z: this.shoreZ }; }

    /** 记录岸边位置（开局、以及每次站在非水格子上时由 step 自动更新） */
    setShore(x: number, z: number) { this.shoreX = x; this.shoreZ = z; }

    /** 被定身 t 秒（取剩余时间和 t 的较大值） */
    root(t: number) { if (t > this.rooted) this.rooted = t; }
    /** 挣脱定身（翻滚成功时由 Player 调用） */
    breakRoot() { this.rooted = 0; }

    /**
     * 回到站在地上的初始状态（5.A 第二次复核新问题 1）：复活、传送后调用。
     * 清掉空中高度、落差起点、滑落、攀爬蓄力和锁、定身、耗尽标记。不发 locomotionChanged（复活、传送不是一次状态切换）。
     * 岸边位置设成新位置（溺水会回到这里）
     */
    reset(x: number, z: number) {
        this.phase = "ground";
        this.y = 0; this.air = 0; this.fallFromY = 0;
        this.pushT = 0; this.slideT = 0; this.climbLock = false;
        this.wet = false; this.rooted = 0; this.spent = false;
        this.shoreX = x; this.shoreZ = z;
    }

    /**
     * 被拖动 (dx, dz) 米（水鬼把主角拖进水里）。本类不持有位置，只原样返回位移，
     * 由调用方用无阻挡的方式应用（拖进水里不受"没有游泳能力会被挡住"的限制）。
     */
    pull(dx: number, dz: number): { dx: number; dz: number } { return { dx, dz }; }

    /**
     * 推进一帧。返回这一帧的位移、着地标记和事件。
     * stamina 由调用方持有（Player.stamina），消耗直接写进它。
     */
    step(ctx: LocoContext, stamina: Stamina): LocoStep {
        const ev = this.ev;
        ev.length = 0;
        if (ctx.dt > 0 && this.rooted > 0) this.rooted = Math.max(0, this.rooted - ctx.dt);

        // 骑乘由 Mount 决定进退：进入时切到 ride，不接管移动（坐骑照步行分支走，速度由 PlayerMovement 处理，复核退回第 3 条）
        if (ctx.riding) {
            this.air = 0;
            this.wet = false;
            this.enter("ride", ev);
            return still(false, ev);
        }
        if (this.phase === "ride") this.enter("ground", ev);

        switch (this.phase) {
            case "swim": return this.stepSwim(ctx, stamina, ev);
            case "climb": return this.stepClimb(ctx, stamina, ev);
            case "slide": return this.stepSlide(ctx, stamina, ev);
            case "glide":
            case "fall": return this.stepAir(ctx, stamina, ev);
            default: return this.stepGround(ctx, stamina, ev);
        }
    }

    /**
     * 进入一个阶段。对外状态变了就发 locomotionChanged。
     * 离开游泳/攀爬/滑翔时清掉"已耗尽"标记。进入下落时落差起点重设为当前高度（复核退回第 7 条：
     * 滑翔中收伞或耗尽转下落，摔伤按转下落时的高度算，不按起滑高度算）。
     */
    private enter(next: Phase, ev: LocoEvent[]) {
        if (next === this.phase) return;
        const prev = toState(this.phase), state = toState(next);
        this.phase = next;
        this.spent = false;
        if (next === "fall") this.fallFromY = this.y;
        if (state !== prev) ev.push({ kind: "locomotionChanged", state, prev });
    }

    /**
     * 持续消耗 rate 点/秒，并判断这一帧是否"耗尽"。
     * 耗尽 = 扣完后灵息为 0，且本段还没触发过。进入状态前就已经是 0 也算耗尽（只触发一次）。
     */
    private drainAndCheck(stamina: Stamina, rate: number, dt: number): boolean {
        stamina.drain(rate * dt);
        if (this.spent) return false;
        if (stamina.value <= 0) { this.spent = true; return true; }
        return false;
    }

    /** 算这一点的地面梯度（中心差分，两侧各取 SLOPE_SAMPLE_DIST 米），写进 gX/gZ，返回坡度（梯度长度） */
    private grad(ctx: LocoContext): number {
        const d = SLOPE_SAMPLE_DIST, g = ctx.groundAt, x = ctx.x, z = ctx.z;
        this.gX = (g(x + d, z) - g(x - d, z)) / (2 * d);
        this.gZ = (g(x, z + d) - g(x, z - d)) / (2 * d);
        return Math.sqrt(this.gX * this.gX + this.gZ * this.gZ);
    }

    /** 站在地上（含涉水）：看这一帧要不要进深水、或朝陡坡蓄力攀爬 */
    private stepGround(ctx: LocoContext, stamina: Stamina, ev: LocoEvent[]): LocoStep {
        this.air = 0;
        this.wet = ctx.cellKind === ctx.waterKind;
        // 岸上才更新"最后站立的岸边"（溺水回这里）。水里（含涉水）不更新，否则溺水点会被当成岸
        if (!this.wet) { this.shoreX = ctx.x; this.shoreZ = ctx.z; }
        // 攀爬耗尽后的锁：灵息恢复到 CLIMB_RETRY_STAMINA 才解除。不因"离开山体"解除：
        // 否则滑到坡底踩一下草地再推回去，会带着约 0 的灵息重新攀爬、马上又耗尽，循环不止
        if (this.climbLock && stamina.value >= CLIMB_RETRY_STAMINA) this.climbLock = false;

        const pushing = ctx.dirX !== 0 || ctx.dirZ !== 0;
        // 有攀爬能力、站在山体上、坡度够陡、朝坡上推：累计 0.3 秒才开始攀爬（复核退回第 4 条：缓坡按步行走过去）
        if (pushing && ctx.cellKind === ctx.mountainKind && (ctx.abilities & ABILITY_BITS.climb) !== 0) {
            const slope = this.grad(ctx);
            const uphill = ctx.dirX * this.gX + ctx.dirZ * this.gZ > 0;
            if (slope >= CLIMB_STAND_SLOPE && uphill) {
                if (!this.climbLock) {
                    this.pushT += ctx.dt;
                    if (this.pushT >= CLIMB_START_HOLD) {
                        this.pushT = 0;
                        this.enter("climb", ev);
                        return this.stepClimb(ctx, stamina, ev);
                    }
                }
                // 还没开始爬（或灵息没恢复、锁着）：接管移动，顶在山壁上（不让 14 米/秒的步行直接走上陡坡）
                return still(true, ev);
            }
        }
        this.pushT = 0;

        // 走进深水（离岸 > 1 格）：有游泳能力才进（没有时由 NavGrid 挡住，走不到这里）。浅水涉水按步行
        if (this.wet && ctx.shoreCells > WADE_SHORE_CELLS && (ctx.abilities & ABILITY_BITS.swim) !== 0) {
            this.enter("swim", ev);
            return this.stepSwim(ctx, stamina, ev);
        }
        return still(false, ev);
    }

    /**
     * 通知"走下了坎"（由 Player 比较前后两帧的地面高度，骤降超过 FALL_LEDGE_DROP 时调用）。
     * fromY 是走下坎之前的地面高度（绝对值，下落从这里开始），groundNow 是现在脚下的地面高度。
     * 只有站在地上时生效：进入自由下落。本作没有平地起跳（空格在平地 = 翻滚），离地只发生在走下陡坎。
     */
    dropOff(fromY: number, groundNow: number) {
        if (this.phase !== "ground" || !(fromY > groundNow)) return;
        this.y = fromY;
        this.fallFromY = fromY;
        this.air = fromY - groundNow;
        this.wet = false;
        this.phase = "fall";
        this.spent = false;
    }

    /** 游泳（深水） */
    private stepSwim(ctx: LocoContext, stamina: Stamina, ev: LocoEvent[]): LocoStep {
        this.air = 0;
        this.wet = false;
        // 离开水面或回到浅水：按站在地上处理（涉水是步行，设计 05 §4.1）
        if (ctx.cellKind !== ctx.waterKind || ctx.shoreCells <= WADE_SHORE_CELLS) {
            this.enter("ground", ev);
            return this.stepGround(ctx, stamina, ev);
        }
        if (this.drainAndCheck(stamina, SWIM_STAMINA_RATE, ctx.dt)) {
            // 灵息耗尽：溺水，扣 25% 生命，回到最后站立的岸边
            return this.drown(ctx, ev);
        }
        const { dx, dz } = this.moveDir(ctx, SWIM_SPEED);
        return { dx, dz, takeover: true, flying: false, landed: false, wallKick: 0, events: ev };
    }

    /** 溺水：发事件（扣血由调用方经 hurt 做）、回到岸边、切回 walk。位移用 flying（无阻挡）应用，直接落到岸上 */
    private drown(ctx: LocoContext, ev: LocoEvent[]): LocoStep {
        const hpLost = Math.round(ctx.maxHp * DROWN_HP_PCT);
        ev.push({ kind: "drowned", pos: { x: ctx.x, z: ctx.z }, hpLost });
        this.enter("ground", ev);
        return {
            dx: this.shoreX - ctx.x, dz: this.shoreZ - ctx.z,
            takeover: true, flying: true, landed: false, wallKick: 0, events: ev,
        };
    }

    /** 攀爬 */
    private stepClimb(ctx: LocoContext, stamina: Stamina, ev: LocoEvent[]): LocoStep {
        this.air = 0;
        this.wet = false;
        const slope = this.grad(ctx);
        // 离开山体，或爬到坡度小的台地：自动站立
        if (ctx.cellKind !== ctx.mountainKind || slope < CLIMB_STAND_SLOPE) {
            this.enter("ground", ev);
            return this.stepGround(ctx, stamina, ev);
        }
        const rate = CLIMB_STAMINA_RATE * (ctx.raining ? CLIMB_RAIN_MUL : 1);
        // 灵息耗尽：沿坡面滑落，锁住攀爬直到灵息恢复（复核退回第 10 条）
        if (this.drainAndCheck(stamina, rate, ctx.dt)) {
            this.climbLock = true;
            this.slideT = 0;
            this.enter("slide", ev);
            return this.stepSlide(ctx, stamina, ev);
        }
        let { dx, dz } = this.moveDir(ctx, CLIMB_SPEED);
        // 蹬墙：按跳沿坡面向上 3 米（坡面距离），消耗 25 灵息。灵息不足或被定身时不蹬（复核退回第 5 条）
        let wallKick = 0;
        if (ctx.jumpPressed && this.rooted <= 0 && stamina.tryUse(WALL_KICK_COST)) {
            wallKick = WALL_KICK_DIST;
            // 坡面上 L 米对应的水平距离 = L / √(1 + 坡度²)，方向 = 梯度方向（正上坡）
            const h = WALL_KICK_DIST / Math.sqrt(1 + slope * slope) / slope;
            dx += this.gX * h;
            dz += this.gZ * h;
        }
        return { dx, dz, takeover: true, flying: false, landed: false, wallKick, events: ev };
    }

    /**
     * 滑落（攀爬灵息耗尽）：沿坡面往下（梯度反方向）以 CLIMB_SLIDE_SPEED 滑，不耗灵息、不恢复。
     * 离开山体、滑到缓坡、前面站不住、或滑满 CLIMB_SLIDE_MAX_TIME 秒时停下站立。
     */
    private stepSlide(ctx: LocoContext, stamina: Stamina, ev: LocoEvent[]): LocoStep {
        this.air = 0;
        this.wet = false;
        const slope = this.grad(ctx);
        this.slideT += ctx.dt;
        if (ctx.cellKind !== ctx.mountainKind || slope < CLIMB_STAND_SLOPE || this.slideT > CLIMB_SLIDE_MAX_TIME) {
            this.enter("ground", ev);
            return this.stepGround(ctx, stamina, ev);
        }
        const k = -CLIMB_SLIDE_SPEED * ctx.dt / slope;
        const dx = this.gX * k, dz = this.gZ * k;
        if (!ctx.canStand(ctx.x + dx, ctx.z + dz)) {
            this.enter("ground", ev);
            return this.stepGround(ctx, stamina, ev);
        }
        return { dx, dz, takeover: true, flying: false, landed: false, wallKick: 0, events: ev };
    }

    /**
     * 滑翔或自由下落（按 this.phase 区分）。
     * 滑翔：水平 16 米/秒、绝对高度每秒降 2 米、每秒 6 灵息；按跳或灵息耗尽转入下落。
     * 下落：绝对高度每秒降 20 米、没有水平位移；离地 ≥ 6 米时按跳且有滑翔能力转入滑翔。
     * 水平位移前先检查目标能不能站：站不住就停住，滑翔转下落（设计 05 §4.3"碰到不可走的格子时结束滑翔"）。
     * 绝对高度降到目标点的地面高度以下：着地。往下坡滑时离地高度变大，能滑更远（复核退回第 6 条）。
     *
     * 按跳只在一帧里起一次作用：滑翔中按跳收起、下落中按跳展开，不会在同一帧互相触发。
     */
    private stepAir(ctx: LocoContext, stamina: Stamina, ev: LocoEvent[]): LocoStep {
        let gliding = this.phase === "glide";
        if (ctx.jumpPressed) {
            if (gliding) {
                this.enter("fall", ev);
                gliding = false;
            } else if (this.air >= GLIDE_MIN_HEIGHT && (ctx.abilities & ABILITY_BITS.glide) !== 0) {
                this.enter("glide", ev);
                gliding = true;
            }
        }
        // 滑翔耗尽灵息：收起滑翔转入下落（落差从这一刻的高度算）。风行「乘风」期间不扣（5.6b）
        if (gliding && !ctx.glideFree && this.drainAndCheck(stamina, GLIDE_STAMINA_RATE, ctx.dt)) {
            this.enter("fall", ev);
            gliding = false;
        }

        let { dx, dz } = this.moveDir(ctx, gliding ? GLIDE_SPEED : 0);
        // 撞到不可站的格子（树、岩石、建筑、没能力时的水和山）：停住水平位移，结束滑翔
        if ((dx !== 0 || dz !== 0) && !ctx.canFly(ctx.x + dx, ctx.z + dz)) {
            dx = 0; dz = 0;
            if (gliding) { this.enter("fall", ev); gliding = false; }
        }
        this.y -= (gliding ? GLIDE_DESCENT : FALL_SPEED) * ctx.dt;
        const g = ctx.groundAt(ctx.x + dx, ctx.z + dz);
        if (this.y <= g) return this.land(ctx, ev, dx, dz, g, !gliding);
        this.air = this.y - g;
        return { dx, dz, takeover: true, flying: true, landed: false, wallKick: 0, events: ev };
    }

    /**
     * 着地。落差 = 落差起点的绝对高度 − 落点地面高度。
     * 摔伤只在自由下落着地时算：落差满 FALL_MIN_HEIGHT 米不扣，每多 1 米扣 3% 生命（四舍五入）。
     * 滑翔着地不扣血（设计 05 §4.3 只对"不滑翔直接落下"扣血）。
     * 落点检查：前进后的落点站不住就原地落下（不移到那里）；原地也站不住（只会是没有游泳能力时落进水里，
     * 空中只把水当作能飞过）按溺水处理：发 drowned、回最后站立的岸边（设计 05 §8"溺水后回岸"）。
     */
    private land(ctx: LocoContext, ev: LocoEvent[], dx: number, dz: number, g: number, fromFall: boolean): LocoStep {
        if ((dx !== 0 || dz !== 0) && !ctx.canStand(ctx.x + dx, ctx.z + dz)) {
            dx = 0; dz = 0;
            g = ctx.groundAt(ctx.x, ctx.z);
        }
        const fallHeight = Math.max(0, this.fallFromY - g);
        const over = Math.max(0, fallHeight - FALL_MIN_HEIGHT);
        const damage = fromFall ? Math.round(over * FALL_DAMAGE_PCT_PER_M * ctx.maxHp) : 0;
        this.air = 0;
        const lx = ctx.x + dx, lz = ctx.z + dz;
        ev.push({ kind: "glideLanded", pos: { x: lx, z: lz }, fallHeight, damage });
        this.enter("ground", ev);
        if (!ctx.canStand(lx, lz)) {
            ev.push({ kind: "drowned", pos: { x: lx, z: lz }, hpLost: Math.round(ctx.maxHp * DROWN_HP_PCT) });
            dx = this.shoreX - ctx.x; dz = this.shoreZ - ctx.z;
        }
        return { dx, dz, takeover: true, flying: true, landed: true, wallKick: 0, events: ev };
    }

    /** 按输入方向走 speed 米/秒 这一帧的距离（没有输入、被定身、或速度为 0 时不动） */
    private moveDir(ctx: LocoContext, speed: number): { dx: number; dz: number } {
        if (this.rooted > 0 || speed <= 0) return { dx: 0, dz: 0 };
        const len = Math.sqrt(ctx.dirX * ctx.dirX + ctx.dirZ * ctx.dirZ);
        if (len <= 0) return { dx: 0, dz: 0 };
        const step = speed * ctx.dt / len;
        return { dx: ctx.dirX * step, dz: ctx.dirZ * step };
    }
}
