/**
 * 主界面（FGUI MainHudUI，eone/game/module/mainhud）各块的位置（纯函数，不碰 Laya；tools/test/hudlayout.test.ts 检查）。
 *
 * - 左上状态区（头像、生命、灵息、能量、经验、金币、药瓶）：设计宽 STATUS_W；右边要让开小地图（手机）或菜单列（电脑），
 *   放不下时先缩小（最小 STATUS_MIN_SCALE = 0.5），再缩短条宽。
 * - 右上：小地图（ui/Minimap，边长 200、离右边上边 10）外面套一圈金环，下面是地名牌和天气（手机的天气在金环左上、FPS 那行下面）。
 * - 电脑：小地图左边一列主界面按钮（地图、背包、角色、说明），右下技能盘（pcWheelLayout，和手机右下同一张按钮表）。
 * - 手机：右下、右上的按钮还是 ui/TouchControls 的 layoutTouchButtons（命中检测、手指逻辑都在那边），FGUI 只按同样的圆画出来。
 * 任务栏的位置仍由 ui/QuestTracker 的 questTrackerLayout 算（电脑上它的顶边是 PC_TRACKER_TOP）。
 */

import { TOUCH_BUTTONS, TouchButtonDef } from "../data/Input";

/** 一个圆形按钮（舞台像素） */
export interface HudCircle {
    id: string;
    x: number;
    y: number;
    r: number;
}

/** 一块矩形（舞台像素） */
export interface HudRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** 小地图：边长、离右边和上边的距离（ui/Minimap） */
export const MINIMAP_SIZE = 200;
export const MINIMAP_MARGIN = 10;
/** 金环比小地图每边大 6 像素 */
const RING_PAD = 6;

/** 状态区：设计宽高（缩放前）、条宽、条以外部分的宽（头像 + 间隔 + 药瓶） */
export const STATUS_W = 444;
export const STATUS_H = 150;
export const STATUS_BAR_W = 272;
const STATUS_FIXED_W = STATUS_W - STATUS_BAR_W;
const STATUS_MIN_SCALE = 0.5;
const STATUS_MIN_BAR_W = 60;
/** 状态区最大的底边（Hud 的 DEBUG 文字排在它下面） */
export const STATUS_BOTTOM = STATUS_H;
/** 状态区右边要留给小地图（手机）或菜单列（电脑）的宽度 */
const STATUS_RESERVE_TOUCH = 226;
const STATUS_RESERVE_PC = 304;

/** 电脑菜单列：按钮边长、离舞台右边的距离（左边）、第一个的顶边、间距 */
const MENU_SIZE = 52;
const MENU_RIGHT = 292;
const MENU_TOP = 26;
const MENU_PITCH = 54;
/** 电脑菜单列的按钮（从上到下）。角色面板没有按钮：点左上角头像或按 C；大地图没有按钮：点小地图下面的地名牌或按 M */
export const PC_MENU_IDS = ["bag", "help"] as const;
export type PcMenuId = typeof PC_MENU_IDS[number];

/** 电脑上任务栏的顶边：小地图、地名牌、天气下面 */
export const PC_TRACKER_TOP = 266;

/** 状态区的缩放和条宽 */
export interface StatusPlace {
    scale: number;
    /** 生命条宽（缩放前） */
    barW: number;
    /** 组件宽（缩放前） */
    compW: number;
    /** 屏幕上的宽、高 */
    w: number;
    h: number;
}

/** 状态区：左上角 (0, 0)，宽够时 1 倍；不够时缩小、缩短条宽（见文件头） */
export function statusLayout(W: number, touch: boolean): StatusPlace {
    const avail = W - (touch ? STATUS_RESERVE_TOUCH : STATUS_RESERVE_PC);
    if (avail >= STATUS_W) {
        return { scale: 1, barW: STATUS_BAR_W, compW: STATUS_W, w: STATUS_W, h: STATUS_H };
    }
    const scale = Math.max(STATUS_MIN_SCALE, avail / STATUS_W);
    const barW = Math.max(STATUS_MIN_BAR_W, Math.floor(avail / scale - STATUS_FIXED_W));
    const compW = STATUS_FIXED_W + barW;
    return { scale, barW, compW, w: compW * scale, h: STATUS_H * scale };
}

/** 状态区在屏幕上的矩形 */
export function statusRect(W: number, touch: boolean): HudRect {
    const s = statusLayout(W, touch);
    return { x: 0, y: 0, w: s.w, h: s.h };
}

/** 小地图的矩形（ui/Minimap 的小地图） */
export function minimapRect(W: number): HudRect {
    return { x: W - MINIMAP_MARGIN - MINIMAP_SIZE, y: MINIMAP_MARGIN, w: MINIMAP_SIZE, h: MINIMAP_SIZE };
}

/** 小地图外面的金环 */
export function ringRect(W: number): HudRect {
    const m = minimapRect(W);
    return { x: m.x - RING_PAD, y: m.y - RING_PAD, w: m.w + RING_PAD * 2, h: m.h + RING_PAD * 2 };
}

/** 地名牌：电脑在金环下沿；手机叠在小地图下部（下面是右上按钮） */
export function placeRect(W: number, touch: boolean): HudRect {
    const m = minimapRect(W);
    const w = 110;
    const h = 26;
    const y = touch ? m.y + m.h - h - 4 : m.y + m.h - 4;
    return { x: m.x + (m.w - w) / 2, y, w, h };
}

/** 大地图打开时的地名牌（写"收起地图"）：大地图下边往下 4 像素、水平居中（bigMapRect：边长 min(W, H) − 80，居中） */
export function closeMapRect(W: number, H: number): HudRect {
    const s = Math.min(W, H) - 80;
    const w = 110;
    return { x: (W - w) / 2, y: (H - s) / 2 + s + 4, w, h: 26 };
}

/** 状态区头像的矩形（StatusPanel 里 12, 10 起 96×96，跟着状态区缩放）：点它打开角色面板 */
export function portraitRect(W: number, touch: boolean): HudRect {
    const k = statusLayout(W, touch).scale;
    return { x: 12 * k, y: 10 * k, w: 96 * k, h: 96 * k };
}

/** 手机上天气一行：在 FPS 那行（ui/Hud，金环左上角、y = 2）下面，右对齐，右边缘比 FPS 那行往左缩 30 像素，不压金环 */
const WEATHER_TOUCH_W = 200;
const WEATHER_TOUCH_TOP = 18;
const WEATHER_TOUCH_RIGHT = 30;

/** 天气、时段一行：电脑在地名牌下面（居中）；手机在 FPS 那行下面（右对齐，任务栏从它下面开始，见 ui/QuestTracker 的 SIDE_TOP） */
export function weatherRect(W: number, touch = false): HudRect {
    if (touch) {
        const r = ringRect(W);
        return { x: r.x + WEATHER_TOUCH_RIGHT - WEATHER_TOUCH_W, y: WEATHER_TOUCH_TOP, w: WEATHER_TOUCH_W, h: 16 };
    }
    return { x: W - 220, y: 236, w: 220, h: 20 };
}

/** 电脑菜单列 */
export function pcMenuLayout(W: number): (HudRect & { id: PcMenuId })[] {
    return PC_MENU_IDS.map((id, i) => ({ id, x: W - MENU_RIGHT, y: MENU_TOP + i * MENU_PITCH, w: MENU_SIZE, h: MENU_SIZE }));
}

/**
 * 电脑技能盘（右下）：和手机同一套排法（data/Input 的 TOUCH_BUTTONS：攻击键外一圈翻滚、技 1~3、喝药，底排坐骑、砍树、元素），
 * 只是单位换成电脑的攻击键半径 PC_ATTACK_R（像素，不随屏幕高度变，窄窗口按 pcWheelScale 缩小）。
 * 攻击键中心离右边、下边 PC_ATTACK_INSET 个半径；和手机一样不让 DEBUG 面板（GM 键在左下角）
 */
const PC_ATTACK_R = 48;
const PC_ATTACK_INSET = 1.75;

/** 窄窗口（宽 < PC_WHEEL_FULL_W）时技能盘按 W / PC_WHEEL_FULL_W 缩小，最小 PC_WHEEL_MIN_SCALE：给操作提示和任务栏留出位置 */
const PC_WHEEL_FULL_W = 800;
const PC_WHEEL_MIN_SCALE = 0.6;

/** 电脑技能盘的缩放 */
export function pcWheelScale(W: number): number {
    return Math.max(PC_WHEEL_MIN_SCALE, Math.min(1, W / PC_WHEEL_FULL_W));
}

/**
 * 电脑技能盘的全部圆（_bottomInset：底部 DEBUG 面板的高度，面板在左下角，技能盘不让它；参数留着，调用方不用改）
 * extra：额外的按钮（测试用，还没进 data/Input 表的按钮按同样的规则排，5.17）；运行时不传
 */
export function pcWheelLayout(W: number, H: number, _bottomInset = 0, extra: readonly TouchButtonDef[] = []): HudCircle[] {
    const R = PC_ATTACK_R * pcWheelScale(W);
    const ax = W - R * PC_ATTACK_INSET;
    const ay = H - R * PC_ATTACK_INSET;
    const defs = extra.length > 0 ? [...TOUCH_BUTTONS, ...extra] : TOUCH_BUTTONS;
    return defs.map(d => ({ id: d.id, x: ax + d.dx * R, y: ay + d.dy * R, r: d.r * R }));
}

/** 两个矩形有没有交集（贴边不算） */
export function rectsOverlap(a: HudRect, b: HudRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
