/**
 * 蓄力射击的规则（任务 1.2，设计 01 §4）：蓄力时间 → 这一箭的射击参数 ShotInfo。纯函数，不依赖 Laya，tools/test/player.test.ts 测试。
 * - < 0.3 秒：普攻 { charge: 0, perfect: false, pierce: 0, skillMul: 1 }
 * - 0.3–1.0 秒：倍率 150% → 300% 线性，穿透 1 个目标
 * - ≥ 1.0 秒（满蓄）：倍率 400%，穿透全部；满蓄后 0.15 秒内松手 = 完美射击（perfect = true）
 * 完美射击的"伤害再 ×1.2、必定暴击"不算进 skillMul，由 1.5 的伤害计算按 perfect 处理（见 docs/进度/1.5.md 集成说明第 1 条），
 * 避免 ×1.2 被算两次。
 * 3.4：shotElement() 在 shotFromCharge 之后写入这一箭的元素和叠层数（满蓄 3 层、其余 1 层，设计 04 §2.1）。
 * 不并进 shotFromCharge：它的结果在 player.test.ts 里按字段全等断言，元素是 PlayerCombat 的状态，和蓄力时间无关。
 */
import { NO_ELEMENT, stacksForShot } from "../../data/Elements";
import type { ShotInfo } from "../../world/Targets";
import {
    CHARGE_FULL_MUL, CHARGE_FULL_PIERCE, CHARGE_FULL_TIME, CHARGE_MIN_TIME, CHARGE_MUL_MAX, CHARGE_MUL_MIN, CHARGE_PIERCE,
    PERFECT_SHOT_WINDOW,
} from "../../data/Player";

/**
 * 主角射出的一箭：ShotInfo 加上 crit（必定暴击，极限闪避后的下一箭，设计 01 §5）。
 * ShotInfo 还没有这个字段（world/Targets.ts 不在 1.2 的写入范围），集成说明里请规划者在 ShotInfo 加 `crit?: boolean`。
 * PlayerShot 是 ShotInfo 的子类型，可以直接传给 ArrowManager.fire。
 */
export interface PlayerShot extends ShotInfo {
    crit: boolean;
    heavy: boolean;
    charged: boolean;
}

/** 满蓄后 PERFECT_SHOT_WINDOW 秒内松手算完美射击 */
export function isPerfectRelease(charge: number): boolean {
    return charge >= CHARGE_FULL_TIME && charge - CHARGE_FULL_TIME <= PERFECT_SHOT_WINDOW + 1e-9;
}

/** 按蓄力时间（秒）填写 out 并返回它（不 new，帧循环里可以直接用）。charge = 0 就是普攻 */
export function shotFromCharge<T extends ShotInfo>(charge: number, out: T): T {
    if (!(charge >= CHARGE_MIN_TIME)) {
        // 视为普攻（含 0、NaN、负数）
        out.charge = 0;
        out.perfect = false;
        out.pierce = 0;
        out.skillMul = 1;
        out.heavy = false;
        out.charged = false;
    } else if (charge < CHARGE_FULL_TIME) {
        const k = (charge - CHARGE_MIN_TIME) / (CHARGE_FULL_TIME - CHARGE_MIN_TIME);
        out.charge = charge;
        out.perfect = false;
        out.pierce = CHARGE_PIERCE;
        out.skillMul = CHARGE_MUL_MIN + (CHARGE_MUL_MAX - CHARGE_MUL_MIN) * k;
        out.heavy = false;
        out.charged = true;
    } else {
        out.charge = charge;
        out.perfect = isPerfectRelease(charge);
        out.pierce = CHARGE_FULL_PIERCE;
        out.skillMul = CHARGE_FULL_MUL;
        out.heavy = true;      // 满蓄（含完美射击）= 重击（计划修订 #59）
        out.charged = true;
    }
    return out;
}

/**
 * 写入这一箭的元素（3.4）：element 为当前元素（"none" = 无元素），elementStacks 为满蓄（heavy）3 层、其余 1 层。
 * 要在 shotFromCharge 之后调用（读 out.heavy）。不 new，返回 out
 */
export function shotElement<T extends ShotInfo>(element: string, out: T): T {
    out.element = element || NO_ELEMENT;
    out.elementStacks = stacksForShot(!!out.heavy);
    return out;
}

/** 蓄力计时：按住多久了、什么时候满蓄（满蓄提示只发一次） */
export class ChargeTimer {
    /** 蓄力了多久（秒）；< 0 = 没在蓄力 */
    t = -1;

    get active(): boolean { return this.t >= 0; }
    /** 已经满蓄 */
    get full(): boolean { return this.t >= CHARGE_FULL_TIME; }

    start() { this.t = 0; }
    stop() { this.t = -1; }

    /** 推进 dt 秒；这一帧刚好满蓄时返回 true（每次蓄力只返回一次） */
    update(dt: number): boolean {
        if (this.t < 0 || !(dt > 0)) return false;
        const before = this.t;
        this.t += dt;
        return before < CHARGE_FULL_TIME && this.t >= CHARGE_FULL_TIME;
    }
}
