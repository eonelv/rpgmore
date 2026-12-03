/**
 * 主界面里跟移动状态有关的两块（任务 5.17，纯逻辑，不碰 Laya；tools/test/hud5.test.ts 检查）：
 * - 灵息圈（设计 19 §3"灵息消耗时出现在角色头顶（圆环）"）：游泳、攀爬、滑翔时显示在主角头顶，离开这些状态后淡出；
 *   灵息低于 STAMINA_RING_LOW 时变红。左上状态区的灵息条照旧（满了隐藏）。
 * - 操作提示（设计 19 §5"操作提示：屏幕下方按键图标"）：攀爬时"空格 蹬墙"、灵息不够蹬墙时"灵息不足"，
 *   空中离地够高、有滑翔能力时"空格 展开滑翔"，滑翔中"空格 收起滑翔"。手机上写翻滚键（空格和翻滚键是同一个动作）。
 *   位置在新手引导操作提示（ui/TutorialLayout 的 hintLayout）上方，两者可以同时显示、不重叠。
 *
 * 状态从结构接口 HudLocoView 读（game/actors/Player 满足），ui 不 import game。
 * 常量是界面表现参数（像素、秒、比例），和 ui/HudViews 一样放在 ui/；判断滑翔、蹬墙的门槛从 data/Locomotion 读。
 */
import type { LocomotionState } from "../core/Types";
import { GLIDE_MIN_HEIGHT, WALL_KICK_COST } from "../data/Locomotion";
import type { HintRect } from "./kit/Hint";
import type { Box } from "./TutorialLayout";
import { TUTORIAL_UI_GAP, boxesOverlap, hintLayout, tutorialObstacles } from "./TutorialLayout";

/** 主角的移动状态（game/actors/Player 满足） */
export interface HudLocoView {
    readonly locomotion: LocomotionState;
    /** 离地高度（米）：滑翔、下落中 > 0 */
    readonly airHeight: number;
}

// ───────────────────────── 灵息圈 ─────────────────────────

/** 灵息圈：外径（像素，FGUI 图 stamina_ring 64×64）、圈心在头顶往上多少像素 */
export const STAMINA_RING_SIZE = 64;
export const STAMINA_RING_RISE = 70;
/** 没有头顶投影时（组装根没注入 headScreen）圈心的位置：舞台宽的一半、舞台高 × 这个比例（镜头跟着主角，主角大致在屏幕中间） */
export const STAMINA_RING_FALLBACK_Y = 0.36;
/** 灵息低于这个比例时圈变红 */
export const STAMINA_RING_LOW = 0.25;
/** 离开游泳、攀爬、滑翔后淡出用时（秒，真实时间）；进入时立刻显示 */
export const STAMINA_RING_FADE = 0.4;
/** 圈的颜色：平时、灵息低 */
export const STAMINA_RING_COLOR = "#8fe8d6";
export const STAMINA_RING_LOW_COLOR = "#ff6a4a";

/** 这个移动状态要不要显示灵息圈：游泳、攀爬、滑翔（都在耗灵息、不恢复） */
export function staminaRingWanted(state: LocomotionState): boolean {
    return state === "swim" || state === "climb" || state === "glide";
}

/** 灵息圈的显隐：进入耗灵息的状态立刻显示，离开后 STAMINA_RING_FADE 秒淡出 */
export class StaminaRingFade {
    /** 当前透明度 0~1 */
    alpha = 0;

    update(dt: number, wanted: boolean): number {
        if (wanted) {
            this.alpha = 1;
        } else if (this.alpha > 0) {
            const t = dt > 0 ? dt : 0;
            this.alpha = Math.max(0, this.alpha - t / STAMINA_RING_FADE);
        }
        return this.alpha;
    }
}

/** 圈的填充比例 0~1 */
export function staminaRingFraction(value: number, max: number): number {
    if (!(max > 0)) {
        return 0;
    }
    const f = value / max;
    return f > 1 ? 1 : f > 0 ? f : 0;
}

/** 圈是不是红色（灵息低） */
export function staminaRingLow(value: number, max: number): boolean {
    return staminaRingFraction(value, max) < STAMINA_RING_LOW;
}

/** 圈的左上角（舞台像素）：head 是主角头顶的舞台坐标，没有时用 STAMINA_RING_FALLBACK_Y。结果写进 out */
export function staminaRingPos(W: number, H: number, head: { x: number; y: number } | null, out: { x: number; y: number }): { x: number; y: number } {
    const cx = head ? head.x : W / 2;
    const cy = head ? head.y - STAMINA_RING_RISE : H * STAMINA_RING_FALLBACK_Y;
    out.x = Math.round(cx - STAMINA_RING_SIZE / 2);
    out.y = Math.round(cy - STAMINA_RING_SIZE / 2);
    return out;
}

// ───────────────────────── 操作提示 ─────────────────────────

/** 操作提示的种类（0 = 不显示）。用数字，每帧比较不分配字符串 */
export const LOCO_HINT = { none: 0, glideOpen: 1, glideClose: 2, climb: 3, climbTired: 4 } as const;

/**
 * 这一帧的操作提示（纯函数）：
 * - 攀爬：灵息 ≥ 蹬墙消耗时"蹬墙"，否则"灵息不足"
 * - 滑翔：收起滑翔
 * - 行走、离地 ≥ GLIDE_MIN_HEIGHT（在下落）、有滑翔能力：展开滑翔
 * 游泳、骑乘、站在地上不提示
 */
export function locoHintKind(v: HudLocoView, stamina: number, canGlide: boolean): number {
    switch (v.locomotion) {
        case "climb":
            return stamina >= WALL_KICK_COST ? LOCO_HINT.climb : LOCO_HINT.climbTired;
        case "glide":
            return LOCO_HINT.glideClose;
        case "walk":
            return canGlide && v.airHeight >= GLIDE_MIN_HEIGHT ? LOCO_HINT.glideOpen : LOCO_HINT.none;
        default:
            return LOCO_HINT.none;
    }
}

/** 操作提示条的高 */
export const LOCO_HINT_H = 30;

/**
 * 操作提示条的位置：宽度、左右和新手引导的操作提示（hintLayout）一样，先放在它正上方（隔 TUTORIAL_UI_GAP），
 * 压到障碍（tutorialObstacles：按钮、摇杆、任务栏、交谈提示、小地图）就挪到障碍上面，直到不压为止。两者可以同时显示、不重叠
 */
export function locoHintRect(W: number, H: number, touch: boolean, inset: number): HintRect {
    const hint = hintLayout(W, H, touch, inset);
    const obs = tutorialObstacles(W, H, touch, inset);
    const pushed = locoHintPushed(hint, obs);
    if (pushed.y > H / 3) {
        return pushed;
    }
    // 窄屏（如 800×750 手机）：往上推会一路撞到任务栏、小地图，推出屏幕。改成留在引导提示正上方，
    // 在引导提示的左右范围里找障碍之间最宽的空隙，缩窄放进去（不窄于 LOCO_HINT_W_MIN）
    const y1 = hint.y - TUTORIAL_UI_GAP, y0 = y1 - LOCO_HINT_H;
    const left = hint.x, right = hint.x + hint.w;
    const band = obs.filter(o => o.y0 < y1 && y0 < o.y1 && o.x0 < right && left < o.x1).sort((a, b) => a.x0 - b.x0);
    let bestL = left, bestW = -1, cursor = left;
    for (const o of band) {
        const gapR = o.x0 - TUTORIAL_UI_GAP;
        if (gapR - cursor > bestW) { bestW = gapR - cursor; bestL = cursor; }
        cursor = Math.max(cursor, o.x1 + TUTORIAL_UI_GAP);
    }
    if (right - cursor > bestW) { bestW = right - cursor; bestL = cursor; }
    if (bestW < LOCO_HINT_W_MIN) {
        return pushed;
    }
    const x = Math.ceil(bestL);
    return { x, y: y0, w: Math.floor(bestL + bestW) - x, h: LOCO_HINT_H };
}

/** 操作提示条最窄多宽（窄屏缩窄时的下限；最长的提示"空格 展开滑翔"等放得下） */
export const LOCO_HINT_W_MIN = 240;

/** 和引导提示同宽同位，从它正上方开始，压到障碍就挪到障碍上面 */
function locoHintPushed(hint: HintRect, obs: Box[]): HintRect {
    let bottom = hint.y - TUTORIAL_UI_GAP;
    for (let guard = 0; guard < obs.length + 1; guard++) {
        const me: Box = { x0: hint.x, y0: bottom - LOCO_HINT_H, x1: hint.x + hint.w, y1: bottom };
        let hit: Box | null = null;
        for (const o of obs) {
            if (boxesOverlap(me, o) && (!hit || o.y0 < hit.y0)) {
                hit = o;
            }
        }
        if (!hit) {
            break;
        }
        bottom = Math.floor(hit.y0) - TUTORIAL_UI_GAP;
    }
    return { x: hint.x, y: bottom - LOCO_HINT_H, w: hint.w, h: LOCO_HINT_H };
}
