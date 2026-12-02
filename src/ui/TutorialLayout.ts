/**
 * 新手引导三个界面的位置（任务 3.10，纯函数，不碰 Laya；tools/test/hint.test.ts 按 3 种屏幕 × 电脑/手机 × DEBUG 底部 0/54 检查）：
 * - 操作提示（ui/kit/Hint）、传送读条（ui/CastBar）：屏幕下方居中（bottomSlot）。
 * - 重大横幅（ui/kit/MajorBanner）：区域横幅（AreaBanner）副标题下面、居中（majorLayout）。
 *
 * 要避开的东西（obstacles）：
 * - 小地图（右上 200×200，离右边、上边 10）；
 * - 任务栏：按追踪满 MAX_TRACKED 条、展开时的位置算（questTrackerLayout），追踪的条数变了提示也不跳位置；
 * - 手机：全部触屏按钮的命中圆（1.15r，右下组含技 1~3、右上组的背包、角色）的外接矩形；
 *   摇杆区：屏幕左 45%、从摇杆静止位置的上缘（再留 STICK_MARGIN）到底；
 * - 电脑：右下技能盘的圆（ui/HudLayout 的 pcWheelLayout）的外接矩形。
 * 和区域横幅的关系（让位规则）：重大横幅总是排在区域横幅副标题下面（bannerBottom + MAJOR_GAP 起），两者可以同时显示、不重叠，
 * 所以重大横幅不必等区域横幅放完；区域横幅（zOrder 0）位置不动，让位的是重大横幅。
 * 首领血条窄屏时也放在副标题下面（ui/BossBar），重大横幅只在首领战之外出（回访在首杀之后），这里不避开它。
 */
import { MAX_TRACKED } from "../data/Quests";
import { bannerBottom } from "./BossBar";
import { questTrackerLayout } from "./QuestTracker";
import { pcWheelLayout } from "./HudLayout";
import { ATTACK_INSET, BUTTON_R_FRAC, layoutTouchButtons } from "./TouchControls";
import { talkPromptRect } from "./panels/TalkPrompt";
import { HINT_BOX_H, HintRect } from "./kit/Hint";

/** 舞台上的一块矩形（x0 ≤ x < x1，y0 ≤ y < y1） */
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** 和障碍、屏幕边留的间隔（像素） */
export const TUTORIAL_UI_GAP = 6;
const SIDE = 10;
/** 操作提示的最大宽度 */
export const HINT_W_MAX = 440;
/** 读条：宽、高（文字一行 + 条） */
export const CAST_W_MAX = 280;
export const CAST_H = 40;
/** 重大横幅：最大宽、最小宽（放不下时往下挪）、高（两行字） */
export const MAJOR_W_MAX = 520;
export const MAJOR_W_MIN = 220;
export const MAJOR_H = 60;
const MAJOR_GAP = 6;
/** 摇杆静止位置上缘再往上留的距离 */
const STICK_MARGIN = 10;
/** 触屏按钮命中半径（TouchControls.buttonAt） */
const HIT = 1.15;
/** 小地图 */
const MINIMAP = 200, MINIMAP_MARGIN = 10;

/** 要避开的矩形（见文件头） */
export function tutorialObstacles(W: number, H: number, touch: boolean, inset: number): Box[] {
    const out: Box[] = [];
    out.push({ x0: W - MINIMAP_MARGIN - MINIMAP, y0: MINIMAP_MARGIN, x1: W - MINIMAP_MARGIN, y1: MINIMAP_MARGIN + MINIMAP });
    const t = questTrackerLayout(W, H, touch, inset, MAX_TRACKED, false);
    out.push({ x0: t.x, y0: t.y, x1: t.x + t.w, y1: t.y + t.h });
    if (touch) {
        for (const b of layoutTouchButtons(W, H, inset)) {
            const r = b.r * HIT;
            out.push({ x0: b.x - r, y0: b.y - r, x1: b.x + r, y1: b.y + r });
        }
        // 摇杆：TouchControls.layout 的 stickR = 0.12 × 短边，静止时中心离下边 ATTACK_INSET 个攻击键半径（和攻击键对称）
        const R = Math.min(W, H) * 0.12;
        const restY = H - inset - Math.min(W, H) * BUTTON_R_FRAC * ATTACK_INSET;
        out.push({ x0: 0, y0: restY - R - STICK_MARGIN, x1: W * 0.45, y1: H });
    } else {
        for (const c of pcWheelLayout(W, H, inset)) {
            out.push({ x0: c.x - c.r, y0: c.y - c.r, x1: c.x + c.r, y1: c.y + c.r });
        }
    }
    // 靠近 NPC 时的交谈提示框（电脑"按 E 交谈"、手机"交谈"，都在屏幕下方居中）
    const tp = talkPromptRect(W, H);
    out.push({ x0: tp.x, y0: tp.y, x1: tp.x + tp.w, y1: tp.y + tp.h });
    return out;
}

/** 两个矩形有没有交集（贴边不算） */
export function boxesOverlap(a: Box, b: Box): boolean {
    return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function rectBox(r: HintRect): Box { return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }; }

/**
 * 屏幕下方居中、宽 min(wMax, W − 20)、高 h 的位置：从底边（减 inset、间隔）开始，压到障碍就挪到它上面，直到不压为止
 */
export function bottomSlot(W: number, H: number, touch: boolean, inset: number, wMax: number, h: number): HintRect {
    const w = Math.max(0, Math.min(wMax, W - SIDE * 2));
    const x = Math.round((W - w) / 2);
    const obs = tutorialObstacles(W, H, touch, inset);
    let bottom = H - inset - TUTORIAL_UI_GAP;
    for (let guard = 0; guard < obs.length + 1; guard++) {
        const me: Box = { x0: x, y0: bottom - h, x1: x + w, y1: bottom };
        let hit: Box | null = null;
        for (const o of obs) if (boxesOverlap(me, o) && (!hit || o.y0 < hit.y0)) hit = o;
        if (!hit) break;
        bottom = Math.floor(hit.y0) - TUTORIAL_UI_GAP;
    }
    return { x, y: bottom - h, w, h };
}

/** 操作提示的位置 */
export function hintLayout(W: number, H: number, touch: boolean, inset: number): HintRect {
    return bottomSlot(W, H, touch, inset, HINT_W_MAX, HINT_BOX_H);
}

/** 传送读条的位置：在操作提示的矩形里居中、贴底（读条时操作提示让开，两者不会同时显示） */
export function castBarLayout(W: number, H: number, touch: boolean, inset: number): HintRect {
    const h = hintLayout(W, H, touch, inset);
    const w = Math.min(CAST_W_MAX, h.w);
    return { x: Math.round(h.x + (h.w - w) / 2), y: h.y + h.h - CAST_H, w, h: CAST_H };
}

/**
 * 重大横幅的位置：从区域横幅副标题下面（bannerBottom + 6）开始，在这一条横带里找障碍之间最宽的空隙，
 * 空隙够 MAJOR_W_MIN 就在空隙里居中（宽 ≤ MAJOR_W_MAX）；不够就挪到这条带里最低的障碍下面再找
 */
export function majorLayout(W: number, H: number, touch: boolean, inset: number): HintRect {
    const obs = tutorialObstacles(W, H, touch, inset);
    const h = MAJOR_H;
    let y = bannerBottom(H) + MAJOR_GAP;
    for (let guard = 0; guard < obs.length + 1; guard++) {
        const band = obs.filter(o => o.y0 < y + h && y < o.y1).sort((a, b) => a.x0 - b.x0);
        // 横带里的空隙
        let bestL = 0, bestW = -1, cursor = SIDE;
        for (const o of band) {
            const gapR = o.x0 - TUTORIAL_UI_GAP;
            if (gapR - cursor > bestW) { bestW = gapR - cursor; bestL = cursor; }
            cursor = Math.max(cursor, o.x1 + TUTORIAL_UI_GAP);
        }
        if (W - SIDE - cursor > bestW) { bestW = W - SIDE - cursor; bestL = cursor; }
        if (bestW >= MAJOR_W_MIN || band.length === 0) {
            const w = Math.max(0, Math.min(MAJOR_W_MAX, bestW));
            return { x: Math.round(bestL + (bestW - w) / 2), y, w, h };
        }
        let low = y;
        for (const o of band) low = Math.max(low, o.y1);
        y = Math.ceil(low) + TUTORIAL_UI_GAP;
    }
    return { x: SIDE, y, w: Math.max(0, W - SIDE * 2), h };
}

/** 测试用：矩形和全部障碍都不重叠、在屏幕内 */
export function rectClear(r: HintRect, W: number, H: number, touch: boolean, inset: number): boolean {
    if (r.x < 0 || r.y < 0 || r.x + r.w > W || r.y + r.h > H - inset) return false;
    const me = rectBox(r);
    for (const o of tutorialObstacles(W, H, touch, inset)) if (boxesOverlap(me, o)) return false;
    return true;
}
