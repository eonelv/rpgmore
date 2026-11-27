/**
 * 灵息（任务 1.2，设计 05 §3）：游泳、攀爬、滑翔、冲刺、翻滚共用的体力条。纯逻辑，不依赖 Laya。
 * - 上限 100（data/Balance 的 BASE_STAMINA；神龛加上限在以后的任务里改 max）
 * - 停止消耗 1 秒后，每秒恢复 35
 * - 阶段 1 的消耗：翻滚每次 20（tryUse）、冲刺每秒 10（drain）
 * 灵息不存档（读档时总是满的），所以不实现 Persistent。
 * 时间：用玩法 dt（gdt，实现计划 §3.1 第 11 条），由 Player.animate 每帧调用 update。
 */
import { BASE_STAMINA } from "../../data/Balance";
import { STAMINA_REGEN_DELAY, STAMINA_REGEN_RATE } from "../../data/Player";

export class Stamina {
    /** 上限（点） */
    max = BASE_STAMINA;
    /** 当前值（点，0 ~ max） */
    value = BASE_STAMINA;
    /** 距离上一次消耗过了多久（秒） */
    private sinceUse = STAMINA_REGEN_DELAY;

    /** 一次性消耗 amount（翻滚）：够就扣掉并返回 true，不够什么都不做、返回 false */
    tryUse(amount: number): boolean {
        if (this.value < amount) return false;
        this.value -= amount;
        this.sinceUse = 0;
        return true;
    }

    /** 持续消耗（冲刺）：最多扣 amount，不够就扣到 0。返回实际扣掉的量 */
    drain(amount: number): number {
        const used = Math.min(this.value, Math.max(0, amount));
        if (used > 0) {
            this.value -= used;
            this.sinceUse = 0;
        }
        return used;
    }

    /** 推进 dt 秒：停止消耗满 STAMINA_REGEN_DELAY 秒后按 STAMINA_REGEN_RATE 恢复（跨过延迟的那一帧只算延迟之后的部分） */
    update(dt: number) {
        if (!(dt > 0)) return;
        this.sinceUse += dt;
        const regenT = Math.min(dt, this.sinceUse - STAMINA_REGEN_DELAY);
        if (regenT > 0 && this.value < this.max) this.value = Math.min(this.max, this.value + STAMINA_REGEN_RATE * regenT);
    }
}
