/**
 * 全局时间缩放（设计 01 §5、§6；任务 1.3）：命中时的"顿帧"和极限闪避的"子弹时间"。
 *
 * 用法（每帧，由 Game.ts 接线）：
 *   timeScale.tick(dt);                       // 帧开始时调用一次，dt 是真实帧间隔（已截断到 MAX_DT）
 *   monsters.update(timeScale.scaledEnemy(dt)); // 敌人：受顿帧和子弹时间影响
 *   arrows.update(timeScale.scaled(dt));        // 其余玩法逻辑：只受顿帧影响
 *   hud.update(dt);                             // UI、伤害数字、镜头震动：用真实 dt
 *
 * 两个通道（为什么不是一个）：设计 01 §5 的子弹时间是"敌人 ×0.3 速度"，主角保持正常速度才有闪避后反打的意义；
 * 顿帧则是整个画面一起停顿。所以请求分两种目标：
 * - "all"：影响全部玩法逻辑（顿帧用这个）。scaled() 和 scaledEnemy() 都受影响。
 * - "enemy"：只影响敌人和敌方投射物（子弹时间用这个）。只有 scaledEnemy() 受影响。
 * 同一通道里多个请求同时有效时取最慢（倍率最小）的一个，不相乘。
 *
 * 持续时间按**真实时间**倒计时：顿帧 0.04 秒就是现实中停 0.04 秒，不会因为自己把时间放慢而被拉长。
 * tick 把一帧切成若干段（每个请求到期处切开）分段积分，所以即使帧间隔比顿帧还长（例如 0.05 秒的帧里
 * 有 0.04 秒的顿帧），算出来的游戏时间也是准确的，不会整帧冻住。
 *
 * 纯逻辑，不依赖 Laya（tools/test/timescale.test.ts 直接测试）。core/ 不能 import data/，
 * 所以倍率和时长由调用方从 data/Feedback.ts 读出来传进来。
 */

/** 请求影响哪些系统："all" = 全部玩法逻辑；"enemy" = 只影响敌人 */
export type TimeScaleTarget = "all" | "enemy";

/** 同时保留的请求数上限。超出时替换剩余时间最短的那个（同倍率的请求会合并，正常情况下用不满） */
export const TIME_SCALE_SLOTS = 8;

/** 一个时间缩放请求（槽位预先分配，帧循环里不 new） */
interface Slot {
    /** 倍率（0~1） */
    scale: number;
    /** 剩余真实时间（秒）；<= 0 = 空槽 */
    left: number;
    target: TimeScaleTarget;
}

export class TimeScale {
    private readonly slots: Slot[] = [];
    /** 上一次 tick 这一帧的平均倍率：游戏时间 / 真实时间 */
    private allFactor = 1;
    private enemyFactor = 1;

    constructor() {
        for (let i = 0; i < TIME_SCALE_SLOTS; i++) this.slots.push({ scale: 1, left: 0, target: "all" });
    }

    /**
     * 请求一段时间缩放。从下一次 tick 开始生效。
     * @param scale 倍率，0~1（超出范围截断；>= 1 的请求没有意义，直接忽略）
     * @param sec 持续的真实时间（秒），<= 0 忽略
     * @param target 影响范围，默认 "all"
     */
    request(scale: number, sec: number, target: TimeScaleTarget = "all"): void {
        if (!(sec > 0) || !(scale < 1)) return;
        const s = Math.max(0, scale);
        // 同目标、同倍率的请求合并：剩余时间取较长的，不累加（连续命中不会把顿帧越叠越长）
        let empty: Slot | null = null, shortest: Slot | null = null;
        for (const slot of this.slots) {
            if (slot.left > 0) {
                if (slot.scale === s && slot.target === target) {
                    if (sec > slot.left) slot.left = sec;
                    return;
                }
                if (!shortest || slot.left < shortest.left) shortest = slot;
            } else if (!empty) empty = slot;
        }
        const slot = empty || shortest;
        slot.scale = s;
        slot.left = sec;
        slot.target = target;
    }

    /** 顿帧：全部玩法逻辑在 sec 秒（真实时间）内按 scale 运行 */
    hitStop(sec: number, scale: number): void {
        this.request(scale, sec, "all");
    }

    /** 子弹时间：敌人在 sec 秒（真实时间）内按 scale 运行，主角不受影响 */
    slowMo(scale: number, sec: number): void {
        this.request(scale, sec, "enemy");
    }

    /**
     * 帧开始时调用一次：按真实时间推进全部请求，算出这一帧两个通道的平均倍率。
     * @param realDt 真实帧间隔（秒）
     */
    tick(realDt: number): void {
        if (!(realDt > 0) || !isFinite(realDt)) return;   // 非有限值忽略（复核建议 1）
        let rest = realDt, all = 0, enemy = 0;
        // 每段到下一个请求到期为止，段内倍率不变；段数不超过槽位数 + 1
        while (rest > 0) {
            let seg = rest, sAll = 1, sEnemy = 1;
            for (const slot of this.slots) {
                if (slot.left <= 0) continue;
                if (slot.left < seg) seg = slot.left;
                if (slot.target === "all") { if (slot.scale < sAll) sAll = slot.scale; }
                else if (slot.scale < sEnemy) sEnemy = slot.scale;
            }
            all += seg * sAll;
            enemy += seg * Math.min(sAll, sEnemy);
            for (const slot of this.slots) if (slot.left > 0) slot.left -= seg;
            rest -= seg;
        }
        this.allFactor = all / realDt;
        this.enemyFactor = enemy / realDt;
    }

    /** 玩法逻辑用的 dt（受顿帧影响）。传入的应该是和 tick 相同的真实 dt */
    scaled(dt: number): number {
        return dt * this.allFactor;
    }

    /** 敌人用的 dt（受顿帧和子弹时间影响，取较慢的） */
    scaledEnemy(dt: number): number {
        return dt * this.enemyFactor;
    }

    /** 上一帧玩法逻辑的平均倍率（1 = 正常） */
    get factor(): number { return this.allFactor; }

    /** 上一帧敌人的平均倍率（1 = 正常） */
    get enemyFactorValue(): number { return this.enemyFactor; }

    /** 还有没有生效中的请求 */
    get active(): boolean {
        for (const slot of this.slots) if (slot.left > 0) return true;
        return false;
    }

    /** 清除全部请求，立即恢复正常速度（重新开始、传送、死亡复活时用） */
    clear(): void {
        for (const slot of this.slots) slot.left = 0;
        this.allFactor = 1;
        this.enemyFactor = 1;
    }

    /** DEBUG 读数，例如 "×1.00 / 敌人 ×0.30" */
    describe(): string {
        return `×${this.allFactor.toFixed(2)} / 敌人 ×${this.enemyFactor.toFixed(2)}`;
    }
}
