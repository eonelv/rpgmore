/**
 * 大招能量（任务 1.2，设计 01 §9）：阶段 1 只累计，不做大招。纯逻辑 + 事件监听，不依赖 Laya。
 * - 上限 100
 * - 普攻命中 +2、蓄力命中 +8：监听 monsterHit 和 monsterKilled（击杀的那一箭也是一次命中），带 heavy 的算蓄力命中。
 *   事件的 charged = 蓄力 ≥ 0.3 秒（计划修订 #59 接线后），heavy = 满蓄或完美射击；两者任一为真都算蓄力命中
 * - 受击 +3：监听 playerHurt（dmg 为 0 的也算：怪物确实打中了）
 * - 极限闪避 +15：由 PlayerCombat 在 Player.onPerfectDodge 里调用 perfectDodge()
 * 能量不存档（设计没有要求跨存档保留）。
 */
import { events } from "../../core/GameEvents";
import { ULT_ENERGY_MAX, ULT_GAIN_CHARGED_HIT, ULT_GAIN_HIT, ULT_GAIN_HURT, ULT_GAIN_PERFECT_DODGE } from "../../data/Player";

export class UltimateEnergy {
    /** 当前能量（点，0 ~ ULT_ENERGY_MAX） */
    value = 0;
    readonly max = ULT_ENERGY_MAX;

    /** @param listen 是否监听事件（测试纯累计时可以传 false） */
    constructor(listen = true) {
        if (!listen) return;
        events.on("monsterHit", this, e => this.hit(!!e.charged || !!e.heavy));
        events.on("monsterKilled", this, e => this.hit(!!e.charged || !!e.heavy));
        events.on("playerHurt", this, () => this.add(ULT_GAIN_HURT));
    }

    /** 能量满了（可以放大招） */
    get full(): boolean { return this.value >= this.max; }

    /**
     * 暂停命中回能（5.7 接线）：大招效果持续期间（万箭归宗的箭、落雷、冲刺路径、解冻伤害）命中不回能，
     * 否则一次万箭归宗 30 支箭就能回 60 点。受击、极限闪避照常加
     */
    paused = false;

    /** 一箭命中：charged = 蓄力命中 */
    hit(charged: boolean) {
        if (this.paused) return;
        this.add(charged ? ULT_GAIN_CHARGED_HIT : ULT_GAIN_HIT);
    }

    /** 极限闪避成功 */
    perfectDodge() {
        this.add(ULT_GAIN_PERFECT_DODGE);
    }

    /** 加能量，不超过上限 */
    add(n: number) {
        if (n > 0) this.value = Math.min(this.max, this.value + n);
    }

    /** 放大招后清空（阶段 1 没有调用方） */
    spend() {
        this.value = 0;
    }

    destroy() {
        events.offAll(this);
    }
}
