/**
 * 任务追踪栏的纯逻辑（任务 3.14、3.14b、3.16）：位置、条数、提示卡片区、步骤变化、距离文字。不碰 Laya。
 * 显示在 FGUI 主界面（eone/game/module/mainhud/MainHudUI 的任务栏）。
 *
 * - 每条：任务名（主线和区域任务颜色不同）+ 当前步骤说明（need > 1 时跟"进度/需要"）+ 目标距离
 * - 标题栏可以折叠；没有追踪的任务时只剩最下面的当前建议行（game/quest/Advice）
 * - 组装根在 questUpdated 和读档之后刷新，diffTracked 给出步骤变化，questToastText 换成提示
 * - 手机横屏时栏换到小地图左边（side），见 questTrackerLayout；提示卡片区排在栏下面（onEventArea → Toast.setEventArea）
 * - 电脑上栏排在小地图、地名牌、天气下面（ui/HudLayout 的 PC_TRACKER_TOP），底边让开右下技能盘
 *
 * tools/test/questtracker.test.ts 检查三种屏幕下不和小地图、右上按钮、右下技能/攻击按钮重叠
 */
import { MAX_TRACKED } from "../data/Quests";
import { PC_TRACKER_TOP, pcWheelLayout } from "./HudLayout";
import { layoutTouchButtons, topRightButtonsBottom } from "./TouchControls";
import { TEXT_COLOR } from "./kit/Skins";
import { EVENT_CARD_GAP, EVENT_CARD_H, EVENT_CARD_RIGHT, EVENT_CARD_W_MAX, EVENT_MAX_VISIBLE, EventArea } from "./kit/Toast";

// ───────────────────────── 数据来源（结构类型） ─────────────────────────

/** 一条追踪中的任务（和 game/quest/QuestManager 的 TrackedQuest 同形） */
export interface QuestTrackerEntry {
    readonly id: string;
    readonly name: string;
    /** "main" = 主线，其他 = 区域任务 */
    readonly kind: string;
    /** 当前步骤下标 */
    readonly step: number;
    readonly stepCount: number;
    /** 当前步骤的说明 */
    readonly text: string;
    readonly progress: number;
    readonly need: number;
}

/** 目标距离的来源（game/quest/QuestGuide 满足）：米；没有位置返回负数 */
export interface QuestDistanceSource {
    distanceOf(questId: string): number;
}

/** 追踪栏的数据来源（QuestManager 满足这个接口） */
export interface QuestTrackerSource {
    tracked(): readonly QuestTrackerEntry[];
    /** 可选：任务状态。有的话用 "done" 判断任务完成；没有时按"移出时停在最后一步"判断 */
    status?(id: string): string;
}

// ───────────────────────── 常量 ─────────────────────────

/** 栏宽上限（像素）；窄屏时是 舞台宽 − 2 × 边距 */
export const TRACKER_W_MAX = 230;
/** 离舞台右边的距离（和小地图的右边距 10 对齐） */
const RIGHT = 10;
/** 电脑上的顶边：小地图、地名牌、天气下面（ui/HudLayout） */
const TOP_DESKTOP = PC_TRACKER_TOP;
/** 手机上离右上按钮命中圆下缘的距离 */
const TOP_GAP_TOUCH = 10;
/** 离下面的按钮（手机）或技能栏（电脑）的最小距离 */
export const TRACKER_BOTTOM_GAP = 6;
/** 标题栏高度、每条任务的高度、底部内边距（像素） */
export const TRACKER_HEADER_H = 22;
export const TRACKER_ENTRY_H = 38;
const PAD_BOTTOM = 4;
/** 当前建议行的高度（两行字 + 上下内边距），总是留着 */
export const ADVICE_ROW_H = 40;
/** 建议行的颜色 */
export const ADVICE_COLOR = "#bfe6a0";
/** 提示卡片离栏底边的距离 */
export const TRACKER_TOAST_GAP = 8;
/** side 位置：栏右边离舞台右边的距离（小地图边长 200 + 边距 10 + 间隔 10）、顶边（让开金环左上的 FPS 和天气两行，ui/Hud、ui/HudLayout 的 weatherRect）、栏左边的最小 x（左上状态区右边约 317 + 间隔） */
const MINIMAP_RESERVE = 220;
const SIDE_TOP = 38;
const SIDE_LEFT_MIN = 330;
/**
 * column 位置下面给提示卡片留的高度：间隔 8 + EVENT_MAX_VISIBLE 张单行卡片（ui/kit/Toast：字号 16 + 上下内边距 6 × 2 = 28 高，
 * 卡片间隔 6）。空间不够时追踪栏少显示几条（至少 1 条），保证卡片不压到下面的按钮
 */
export const TRACKER_TOAST_RESERVE = TRACKER_TOAST_GAP + EVENT_MAX_VISIBLE * 28 + (EVENT_MAX_VISIBLE - 1) * 6;

/** 文字颜色：主线任务名用暖金色，区域任务用正文色，步骤说明用次要色 */
export const TRACKER_COLOR = {
    main: "#f6c25a",
    area: TEXT_COLOR.body,
    step: TEXT_COLOR.dim,
    header: TEXT_COLOR.title,
} as const;

// ───────────────────────── 纯逻辑 ─────────────────────────

/** 步骤那一行的文字：need > 1 时后面加" 进度/需要" */
export function trackerStepLine(q: QuestTrackerEntry): string {
    return q.need > 1 ? `${q.text} ${Math.min(q.progress, q.need)}/${q.need}` : q.text;
}

/**
 * 距离的显示档：负数或非法（没有位置）→ -1；< 10 米 → 0（"就在附近"）；其他四舍五入到 10 米。
 * 任务栏每帧比较档位，档位变了才改文字
 */
export function distanceBucket(d: number): number {
    if (!(d >= 0) || !isFinite(d)) return -1;
    if (d < 10) return 0;
    return Math.round(d / 10) * 10;
}

/** 距离文字："约 480 米"；< 10 米"就在附近"；没有位置空串 */
export function distanceText(d: number): string {
    return bucketText(distanceBucket(d));
}

export function bucketText(b: number): string {
    return b < 0 ? "" : b === 0 ? "就在附近" : `约 ${b} 米`;
}

/** 标题栏文字："任务（N）"，后面跟展开 ▾ / 折叠 ▸ */
export function trackerHeaderText(count: number, collapsed: boolean): string {
    return `任务（${count}）${collapsed ? "▸" : "▾"}`;
}

/** 一次 refresh 看到的变化 */
export interface QuestTrackerChange {
    /** done = 任务完成；step = 换到下一步；new = 新出现在追踪栏（接取） */
    type: "done" | "step" | "new";
    id: string;
    name: string;
    /** 新步骤的说明（done 时是空串） */
    text: string;
}

/**
 * 两次 tracked() 之间的变化（纯函数）。
 * - 上次有、这次没有：status(id) === "done"（没有 status 时：上次停在最后一步）算完成，否则是取消追踪，不报
 * - 上次没有、这次有：new；步骤下标变了：step；只是计数变了：不报
 */
export function diffTracked(prev: readonly QuestTrackerEntry[], next: readonly QuestTrackerEntry[],
    status?: (id: string) => string): QuestTrackerChange[] {
    const out: QuestTrackerChange[] = [];
    for (const p of prev) {
        if (next.some(n => n.id === p.id)) continue;
        const done = status ? status(p.id) === "done" : p.step === p.stepCount - 1;
        if (done) out.push({ type: "done", id: p.id, name: p.name, text: "" });
    }
    for (const n of next) {
        const p = prev.find(x => x.id === n.id);
        if (!p) out.push({ type: "new", id: n.id, name: n.name, text: n.text });
        else if (p.step !== n.step) out.push({ type: "step", id: n.id, name: n.name, text: n.text });
    }
    return out;
}

/** 变化对应的提示文字 */
export function questToastText(c: QuestTrackerChange): string {
    return c.type === "done" ? `任务完成：${c.name}` : `新目标：${c.text}`;
}

/** 追踪栏的位置和大小（舞台像素） */
export interface TrackerPlace {
    x: number;
    y: number;
    w: number;
    /** 当前高度（标题栏 + 显示的条数） */
    h: number;
    /** 实际显示几条（放不下时少显示） */
    rows: number;
    /** 往下最多能到的 y（下面按钮/技能栏的上缘减间隔） */
    limit: number;
    /** "column" = 小地图（手机：右上按钮）下面；"side" = 小地图左边、顶部（手机横屏） */
    mode: "column" | "side";
    /** 提示卡片该排的顶边（栏隐藏时组装根照样用它） */
    eventTop: number;
    /**
     * 提示卡片区（3.14b，onEventArea → Toast.setEventArea）的顶边、右边（舞台 x）和卡片宽：
     * column 和 eventTop 相同、靠舞台右边、宽 min(320, W − 20)；side 排在栏下面、和栏对齐、和栏同宽。
     * eventTop 保持 3.14 的含义（卡片靠舞台右边时的顶边），给还在用 onEventTop 的组装根
     */
    areaTop: number;
    eventRight: number;
    eventW: number;
    /** 同屏最多几张单行卡片（1 ~ EVENT_MAX_VISIBLE）：卡片区往下到按钮/技能栏的上缘减间隔能放几张 */
    eventMax: number;
    /** 建议行的高度：ADVICE_ROW_H；屏幕太挤（放了建议行就放不下 1 张提示卡片）时 0，不显示建议行 */
    adviceH: number;
}

/** 从 top 往下、到 limit 为止能放几张单行事件卡片（至少 1 张，最多 EVENT_MAX_VISIBLE） */
export function eventCardsFit(top: number, limit: number): number {
    const n = Math.floor((limit - top + EVENT_CARD_GAP) / (EVENT_CARD_H + EVENT_CARD_GAP));
    return Math.max(1, Math.min(EVENT_MAX_VISIBLE, n));
}

/** 区间 [x0, x1) 内、离底部最近的障碍的上缘：手机是右下组按钮命中圆（1.15r），电脑是技能盘的圆（ui/HudLayout 的 pcWheelLayout） */
function bottomLimit(W: number, H: number, touch: boolean, bottomInset: number, x0: number, x1: number): number {
    let lowest = H - bottomInset;
    if (touch) {
        for (const b of layoutTouchButtons(W, H, bottomInset)) {
            if (b.group !== "attack") continue;
            const hr = b.r * 1.15;
            if (b.x + hr <= x0 || b.x - hr >= x1) continue;
            lowest = Math.min(lowest, b.y - hr);
        }
    } else {
        for (const c of pcWheelLayout(W, H, bottomInset)) {
            if (c.x + c.r <= x0 || c.x - c.r >= x1) {
                continue;
            }
            lowest = Math.min(lowest, c.y - c.r);
        }
    }
    return Math.floor(lowest) - TRACKER_BOTTOM_GAP;
}

/** 一个位置能放几条（按展开算；最下面的建议行 adviceH 先扣掉） */
function fitRows(top: number, limit: number, adviceH: number): number {
    return Math.max(0, Math.floor((limit - top - TRACKER_HEADER_H - PAD_BOTTOM - adviceH) / TRACKER_ENTRY_H));
}

/**
 * 追踪栏布局（纯函数，不碰 Laya）。宽 min(TRACKER_W_MAX, W − 20)。
 * column（默认）：靠右；顶边电脑是小地图下方主界面按钮下面（258），手机是右上按钮（背包、角色）下面 10。
 *   底边上限：和栏横向有交集的右下按钮命中圆（手机）或技能栏方块（电脑）的上缘，再减 TRACKER_BOTTOM_GAP；
 *   提示卡片排在栏下面，所以条数按"栏 + TRACKER_TOAST_RESERVE 不超过上限"算（至少 1 条）。
 * side：手机上 column 放不下 MAX_TRACKED 条（横屏：喝药键顶到 y ≈ 365，右上按钮底在 316），而小地图左边还有地方
 *   （栏左边不碰左上状态区 SIDE_LEFT_MIN）时，栏放到小地图左边、顶部 y = SIDE_TOP（FPS、天气两行下面）。
 *   这时首领血条让开它（ui/BossBar 的 bossBarLayout 按 questTrackerLayout 的 x 收窄右边界）。
 * 用哪种只看屏幕和 bottomInset，不看当前条数，免得接任务时栏跳位置。
 * @param count 追踪的任务数 @param collapsed 折叠
 */
export function questTrackerLayout(W: number, H: number, touch: boolean, bottomInset: number,
    count: number, collapsed: boolean): TrackerPlace {
    const w = Math.min(TRACKER_W_MAX, W - RIGHT * 2);
    const n = Math.min(count, MAX_TRACKED);
    const touchTop = touch ? Math.ceil(topRightButtonsBottom(W, H)) + TOP_GAP_TOUCH : TOP_DESKTOP;
    let mode: TrackerPlace["mode"] = "column";
    let x = W - RIGHT - w, y = touchTop;
    let limit = bottomLimit(W, H, touch, bottomInset, x, x + w);
    // column：卡片排在栏下面，先扣掉卡片的高度；一条都放不下时退一步不扣（至少 1 条）
    const colFit = (top: number, lim: number, adv: number) => {
        const f = fitRows(top, lim - TRACKER_TOAST_RESERVE, adv);
        return f > 0 ? f : Math.min(1, fitRows(top, lim, adv));
    };
    // 建议行放得下吗：任务按这个位置最多能放的条数算（不看当前条数，免得接任务时建议行忽隐忽现），下面还要能放 1 张卡片
    const adviceFits = (top: number, lim: number, f: number) =>
        top + trackerQuestsH(Math.min(f, MAX_TRACKED)) + ADVICE_ROW_H + TRACKER_TOAST_GAP + EVENT_CARD_H <= lim;
    let adviceH = ADVICE_ROW_H;
    let fit = colFit(y, limit, adviceH);
    if (!adviceFits(y, limit, fit)) { adviceH = 0; fit = colFit(y, limit, 0); }
    if (touch && fit < MAX_TRACKED) {
        const sx = W - MINIMAP_RESERVE - w;
        if (sx >= SIDE_LEFT_MIN) {
            const sLimit = bottomLimit(W, H, touch, bottomInset, sx, sx + w);
            let sAdv = ADVICE_ROW_H;
            let sFit = fitRows(SIDE_TOP, sLimit, sAdv);
            if (!adviceFits(SIDE_TOP, sLimit, sFit)) { sAdv = 0; sFit = fitRows(SIDE_TOP, sLimit, 0); }
            if (sFit > fit) { mode = "side"; x = sx; y = SIDE_TOP; limit = sLimit; fit = sFit; adviceH = sAdv; }
        }
    }
    const rows = collapsed ? 0 : Math.min(n, fit);
    // 没有任务时不画标题栏，只剩建议行
    const h = (n > 0 ? trackerQuestsH(rows) : 0) + adviceH;
    // 卡片在右边（宽 ≤ 320），column 时排在栏下面；side 时栏和卡片横向可能有交集，取右上按钮下面和栏下面里更低的（3.14）。
    // 建议行总是显示，所以卡片总是排在栏下面
    const below = y + h + TRACKER_TOAST_GAP;
    const eventTop = mode === "column" ? below : Math.max(touchTop, below);
    // 卡片区（3.14b）：column 同上；side 排在栏下面、和栏左右对齐、同宽（靠右排在右上按钮下面时，横屏 3 张会压到喝药键和技 1）
    const areaTop = below;
    const eventW = mode === "column" ? Math.min(EVENT_CARD_W_MAX, W - EVENT_CARD_RIGHT * 2) : w;
    const eventRight = mode === "column" ? W - EVENT_CARD_RIGHT : x + w;
    // 同屏张数：卡片区横向范围里最高的障碍上缘（bottomLimit 已减 TRACKER_BOTTOM_GAP）
    const eventMax = eventCardsFit(areaTop, bottomLimit(W, H, touch, bottomInset, eventRight - eventW, eventRight));
    return { x, y, w, h, rows, limit, mode, eventTop, areaTop, eventRight, eventW, eventMax, adviceH };
}

/** 任务部分（标题栏 + rows 条）的高度；建议行排在它下面 */
export function trackerQuestsH(rows: number): number {
    return TRACKER_HEADER_H + (rows > 0 ? rows * TRACKER_ENTRY_H + PAD_BOTTOM : 0);
}


/** 提示卡片区（3.14b）：组装根转给 Toast.setEventArea */
export function trackerEventArea(p: TrackerPlace): EventArea {
    return { top: p.areaTop, right: p.eventRight, width: p.eventW, max: p.eventMax };
}
