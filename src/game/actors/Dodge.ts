/**
 * 翻滚和极限闪避的规则（任务 1.2，设计 01 §5）。纯逻辑，不依赖 Laya，tools/test/player.test.ts 测试。
 *
 * DodgeMotion：一次翻滚的时间轴。位移 6 米、用时 0.35 秒（匀速）、前 0.25 秒无敌。
 *   撞墙时由调用方（Player）调用 stop()：之后不再位移，但动作和无敌照常走完。
 *
 * IncomingHits：敌人告诉主角"我的攻击将在 t 秒后命中你"（Player.incomingHit，由 1.4 的怪物在攻击前摇开始时调用）。
 *   主角开始翻滚时，如果有攻击在 0.15 秒内就要命中，就是极限闪避（consumeWithin 返回 true，并清掉这些攻击）。
 *   固定 INCOMING_HIT_SLOTS 个槽位，构造时分配，帧循环里不 new。没人调用 add 时永远不会触发极限闪避，其余照常。
 */
import {
    DODGE_BUFFER_TIME, DODGE_DIST, DODGE_INVULN_TIME, DODGE_STAMINA_COST, DODGE_TIME, INCOMING_HIT_SLOTS, PERFECT_DODGE_WINDOW,
} from "../../data/Player";
import { Stamina } from "./Stamina";

/** 翻滚的时间轴和方向 */
export class DodgeMotion {
    /** 翻滚开始后过了多久（秒）；< 0 = 没在翻滚 */
    private t = -1;
    /** 撞墙后不再位移 */
    private stopped = false;
    /** 翻滚方向（水平，已归一化） */
    dirX = 0;
    dirZ = 1;

    /** 正在翻滚 */
    get active(): boolean { return this.t >= 0; }
    /** 处于无敌时间（翻滚开始后的前 DODGE_INVULN_TIME 秒） */
    get invulnerable(): boolean { return this.t >= 0 && this.t < DODGE_INVULN_TIME; }
    /** 动作进度 0~1（没在翻滚时为 0） */
    get progress(): number { return this.t < 0 ? 0 : Math.min(1, this.t / DODGE_TIME); }

    /** 朝 (dx, dz) 开始翻滚；方向为 0 时沿 +Z */
    start(dx: number, dz: number) {
        const len = Math.sqrt(dx * dx + dz * dz);
        if (len > 0) { this.dirX = dx / len; this.dirZ = dz / len; }
        else { this.dirX = 0; this.dirZ = 1; }
        this.t = 0;
        this.stopped = false;
    }

    /** 撞墙：剩下的时间不再位移 */
    stop() { this.stopped = true; }

    /** 立即结束（死亡、传送等以后用） */
    cancel() { this.t = -1; }

    /** 推进 dt 秒，返回这一帧应该移动的距离（米）。总位移正好 DODGE_DIST */
    step(dt: number): number {
        if (this.t < 0 || !(dt > 0)) return 0;
        const d = Math.min(dt, DODGE_TIME - this.t);
        this.t += dt;
        if (this.t >= DODGE_TIME) this.t = -1;
        return this.stopped || d <= 0 ? 0 : d * DODGE_DIST / DODGE_TIME;
    }
}

/** 即将命中主角的敌方攻击（各自还剩多少秒命中） */
export class IncomingHits {
    /** 每个槽位还剩多少秒命中；<= 0 = 空槽 */
    private left: number[] = [];

    constructor() {
        for (let i = 0; i < INCOMING_HIT_SLOTS; i++) this.left.push(0);
    }

    /** 记录一次攻击：timeToHit 秒后命中（<= 0 或非有限值忽略）。槽位满时替换最晚命中的那个 */
    add(timeToHit: number) {
        if (!(timeToHit > 0) || !isFinite(timeToHit)) return;
        const L = this.left;
        let slot = -1, latest = 0;
        for (let i = 0; i < L.length; i++) {
            if (L[i] <= 0) { slot = i; break; }
            if (L[i] > latest) { latest = L[i]; slot = i; }
        }
        if (L[slot] > 0 && L[slot] <= timeToHit) return;   // 满了，新的比已有的都晚：不记
        L[slot] = timeToHit;
    }

    /** 推进 dt 秒（敌人的时间 edt，攻击前摇按敌人的时间走）；到时间的攻击已经命中或落空，清掉 */
    update(dt: number) {
        if (!(dt > 0)) return;
        const L = this.left;
        for (let i = 0; i < L.length; i++) if (L[i] > 0) L[i] -= dt;
    }

    /** 有没有攻击在 window 秒之内命中；有就清掉这些攻击（已经被闪过）并返回 true */
    consumeWithin(window: number): boolean {
        const L = this.left;
        let hit = false;
        for (let i = 0; i < L.length; i++) {
            if (L[i] > 0 && L[i] <= window + 1e-9) { L[i] = 0; hit = true; }
        }
        return hit;
    }

    /** 当前记录的攻击数 */
    get count(): number {
        let n = 0;
        for (const v of this.left) if (v > 0) n++;
        return n;
    }

    clear() {
        for (let i = 0; i < this.left.length; i++) this.left[i] = 0;
    }
}

/**
 * tryStart 的结果：
 * started 开始翻滚；perfect 开始翻滚且是极限闪避；buffered 正在拉弓（普攻前摇不能取消），先记下，放箭后再翻；
 * noStamina 灵息不足；busy 已经在翻滚
 */
export type DodgeStart = "started" | "perfect" | "buffered" | "noStamina" | "busy";

/** 翻滚的决策：灵息、前摇缓冲、极限闪避判定（纯逻辑，Player 持有一个） */
export class DodgeControl {
    readonly motion = new DodgeMotion();
    readonly incoming = new IncomingHits();
    /** 缓冲的翻滚请求还剩多久有效（秒） */
    private buffer = 0;

    constructor(private stamina: Stamina) { }

    /** 有缓冲的翻滚请求（拉弓结束后应再调用一次 tryStart） */
    get buffered(): boolean { return this.buffer > 0; }

    /**
     * 请求朝 (dx, dz) 翻滚（调用方已经处理了"没有方向时朝面向"）。
     * @param drawing 正在拉弓（普攻箭还没射出）：不能取消，缓冲 DODGE_BUFFER_TIME 秒
     */
    tryStart(dx: number, dz: number, drawing: boolean): DodgeStart {
        if (this.motion.active) return "busy";
        if (drawing) { this.buffer = DODGE_BUFFER_TIME; return "buffered"; }
        this.buffer = 0;
        if (!this.stamina.tryUse(DODGE_STAMINA_COST)) return "noStamina";
        this.motion.start(dx, dz);
        return this.incoming.consumeWithin(PERFECT_DODGE_WINDOW) ? "perfect" : "started";
    }

    /** 推进缓冲计时（玩法 dt） */
    update(dt: number) {
        if (this.buffer > 0) this.buffer -= dt;
    }

    /** 清掉缓冲的请求 */
    clearBuffer() { this.buffer = 0; }
}
