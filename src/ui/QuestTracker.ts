/**
 * 任务追踪栏（任务 3.14）：屏幕右侧、小地图（手机上是右上按钮）下面，列出正在追踪的任务（最多 MAX_TRACKED 个）。
 *
 * - 每条：任务名（主线和区域任务颜色不同）+ 当前步骤说明；需要计数（need > 1）时后面跟"进度/需要"
 * - 标题栏可以点击折叠/展开；折叠后只剩标题栏"任务（N）"。没有追踪的任务时整栏隐藏
 * - 不每帧重建：组装根在 questUpdated 和读档之后调用 refresh()。refresh 返回步骤变化（任务完成、新目标），
 *   组装根把它换成提示（questToastText：例如"任务完成：风起长原""新目标：和驿丞说说话"）
 * - hitTest(x, y)：点在栏上时为 true，组装根并到 blocked 里（不触发寻路、射击、摇杆）
 * - 提示组件的事件卡片排在栏的下面：onEventTop 回调给出卡片顶边，组装根转给 Toast.setEventTop
 * - 手机横屏时栏换到小地图左边（side），见 questTrackerLayout
 * - 3.16：每条在任务名那一行右边显示目标距离（"约 480 米"，distances 注入，updateDistances 每帧调，档位变了才改文字）
 * - 3.14b：onEventArea 给出提示卡片区（顶边、右边、宽、同屏最多几张）。手机横屏时卡片排在栏下面、和栏同宽；
 *   同屏张数按卡片区下面的按钮/技能栏算，保证卡片不压按钮
 * - 当前建议行（"除任务外该去哪、干什么"，game/quest/Advice）：栏的最下面常驻一行（最多两行字），组装根 setAdvice(text) 给文字。
 *   没有追踪的任务时只剩这一行（不画标题栏）；折叠只收起任务，建议行照常显示。布局总是给它留位置（ADVICE_ROW_H），
 *   建议文字变化时栏不跳位置。屏幕太挤时（375×667 物理像素的手机竖屏加 DEBUG 底部 54）不显示建议行（adviceH = 0）。
 *   点建议行调 onAdviceClick（组装根打开说明面板的"当前建议"页；手机上没有"说明"按钮，这是手机打开说明面板的入口）
 * - 电脑上栏排在主界面按钮（ui/PcButtons：小地图下方的背包、角色、地图、说明）下面；底边让开技能栏上方的元素、坐骑、喝药按钮
 *
 * 位置由纯函数 questTrackerLayout 算（tools/test/questtracker.test.ts 检查三种屏幕下不和小地图、右上按钮、
 * 右下技能/攻击按钮重叠）。只用 Laya.Sprite + graphics + Laya.Text。不依赖 game 层，数据来源是结构类型 QuestTrackerSource
 */
import { MAX_TRACKED } from "../data/Quests";
import { UI_Z } from "./Layers";
import { layoutTouchButtons, topRightButtonsBottom } from "./TouchControls";
import { skillBarLayout } from "./SkillBarHud";
import { PC_TOP_ROW_BOTTOM, pcButtonsLayout } from "./PcButtons";
import { FALLBACK, TEXT_COLOR } from "./kit/Skins";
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
/** 电脑上的顶边：小地图下方那一排主界面按钮（ui/PcButtons）的下边 + 间隔 8 */
const TOP_DESKTOP = PC_TOP_ROW_BOTTOM + 8;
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
/** 建议行的字号、颜色 */
const ADVICE_FONT = 14;
export const ADVICE_COLOR = "#bfe6a0";
/** 左右内边距 */
const PAD_X = 8;
/** 任务名、步骤文字的字号和行高 */
const NAME_FONT = 15;
const STEP_FONT = 14;
const LINE_H = 17;
/** 栏底色的透明度 */
const BG_ALPHA = 0.6;
/** 提示卡片离栏底边的距离 */
export const TRACKER_TOAST_GAP = 8;
/** side 位置：栏右边离舞台右边的距离（小地图边长 200 + 边距 10 + 间隔 10）、顶边、栏左边的最小 x（左上状态区右边约 317 + 间隔） */
const MINIMAP_RESERVE = 220;
const SIDE_TOP = 10;
const SIDE_LEFT_MIN = 330;
/**
 * column 位置下面给提示卡片留的高度：间隔 8 + EVENT_MAX_VISIBLE 张单行卡片（ui/kit/Toast：字号 16 + 上下内边距 6 × 2 = 28 高，
 * 卡片间隔 6）。空间不够时追踪栏少显示几条（至少 1 条），保证卡片不压到下面的按钮
 */
export const TRACKER_TOAST_RESERVE = TRACKER_TOAST_GAP + EVENT_MAX_VISIBLE * 28 + (EVENT_MAX_VISIBLE - 1) * 6;

/** 距离文字的宽度（像素，任务名那一行右边）和字号 */
const DIST_W = 72;
const DIST_FONT = 13;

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

function bucketText(b: number): string {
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

/** 区间 [x0, x1) 内、离底部最近的障碍的上缘：手机是右下组按钮命中圆（1.15r），电脑是技能栏方块和它上方的主界面按钮 */
function bottomLimit(W: number, H: number, touch: boolean, bottomInset: number, x0: number, x1: number, skillCount: number): number {
    let lowest = H - bottomInset;
    if (touch) {
        for (const b of layoutTouchButtons(W, H, bottomInset)) {
            if (b.group !== "attack") continue;
            const hr = b.r * 1.15;
            if (b.x + hr <= x0 || b.x - hr >= x1) continue;
            lowest = Math.min(lowest, b.y - hr);
        }
    } else {
        for (const s of skillBarLayout(W, H, skillCount, false, bottomInset)) {
            if (s.x + s.size / 2 <= x0 || s.x - s.size / 2 >= x1) continue;
            lowest = Math.min(lowest, s.y - s.size / 2);
        }
        for (const b of pcButtonsLayout(W, H, bottomInset)) {
            if (b.group !== "action" || b.x + b.w <= x0 || b.x >= x1) continue;
            lowest = Math.min(lowest, b.y);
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
 *   （栏左边不碰左上状态区 SIDE_LEFT_MIN）时，栏放到小地图左边、顶部 y = 10。
 *   这时首领血条让开它（ui/BossBar 的 bossBarLayout 按 questTrackerLayout 的 x 收窄右边界）。
 * 用哪种只看屏幕和 bottomInset，不看当前条数，免得接任务时栏跳位置。
 * @param count 追踪的任务数 @param collapsed 折叠 @param skillCount 电脑技能栏的槽数（默认 3）
 */
export function questTrackerLayout(W: number, H: number, touch: boolean, bottomInset: number,
    count: number, collapsed: boolean, skillCount = 3): TrackerPlace {
    const w = Math.min(TRACKER_W_MAX, W - RIGHT * 2);
    const n = Math.min(count, MAX_TRACKED);
    const touchTop = touch ? Math.ceil(topRightButtonsBottom(W, H)) + TOP_GAP_TOUCH : TOP_DESKTOP;
    let mode: TrackerPlace["mode"] = "column";
    let x = W - RIGHT - w, y = touchTop;
    let limit = bottomLimit(W, H, touch, bottomInset, x, x + w, skillCount);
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
            const sLimit = bottomLimit(W, H, touch, bottomInset, sx, sx + w, skillCount);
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
    const eventMax = eventCardsFit(areaTop, bottomLimit(W, H, touch, bottomInset, eventRight - eventW, eventRight, skillCount));
    return { x, y, w, h, rows, limit, mode, eventTop, areaTop, eventRight, eventW, eventMax, adviceH };
}

/** 任务部分（标题栏 + rows 条）的高度；建议行排在它下面 */
export function trackerQuestsH(rows: number): number {
    return TRACKER_HEADER_H + (rows > 0 ? rows * TRACKER_ENTRY_H + PAD_BOTTOM : 0);
}

// ───────────────────────── 显示 ─────────────────────────

interface Row {
    name: Laya.Text;
    step: Laya.Text;
    /** 目标距离（任务名那一行右边） */
    dist: Laya.Text;
    /** 当前显示的距离档（distanceBucket）；NaN = 要重设 */
    distBucket: number;
}

export class QuestTracker {
    /** 提示卡片的顶边变了（栏的高度、显隐、屏幕尺寸变化时）：组装根转给 Toast.setEventTop */
    onEventTop: ((y: number) => void) | null = null;
    /** 提示卡片区变了（3.14b）：组装根转给 Toast.setEventArea（接了它就不用再接 onEventTop） */
    onEventArea: ((a: EventArea) => void) | null = null;
    /** 目标距离（3.16，组装根设 QuestGuide）；null = 不显示距离 */
    distances: QuestDistanceSource | null = null;
    /** 点了建议行：组装根打开说明面板的"当前建议"页 */
    onAdviceClick: (() => void) | null = null;

    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private header = new Laya.Sprite();
    private headerText = new Laya.Text();
    private rows: Row[] = [];
    /** 当前建议行（栏的最下面） */
    private adviceText = new Laya.Text();
    private list: readonly QuestTrackerEntry[] = [];
    private collapsed = false;
    private place: TrackerPlace = {
        x: 0, y: 0, w: 0, h: 0, rows: 0, limit: 0, mode: "column", eventTop: 0, areaTop: 0, eventRight: 0, eventW: 0, eventMax: EVENT_MAX_VISIBLE, adviceH: 0,
    };
    private lastArea = "";
    private drawnW = -1;
    private drawnH = -1;
    private lastEventTop = NaN;
    private primed = false;

    constructor(private src: QuestTrackerSource, private touch: boolean, private bottomInset = 0) {
        const root = this.root;
        root.name = "questTracker";
        root.mouseEnabled = true;
        this.bg.mouseEnabled = false;
        root.addChild(this.bg);

        const hd = this.header;
        hd.mouseEnabled = true;
        hd.on(Laya.Event.CLICK, this, this.toggle);
        root.addChild(hd);
        const ht = this.headerText;
        ht.fontSize = NAME_FONT;
        ht.bold = true;
        ht.color = TRACKER_COLOR.header;
        ht.stroke = 2;
        ht.strokeColor = TEXT_COLOR.stroke;
        ht.mouseEnabled = false;
        ht.pos(PAD_X, (TRACKER_HEADER_H - LINE_H) / 2 + 1);
        hd.addChild(ht);

        for (let i = 0; i < MAX_TRACKED; i++) {
            const name = this.makeText(NAME_FONT, true);
            const step = this.makeText(STEP_FONT, false);
            step.color = TRACKER_COLOR.step;
            const dist = this.makeText(DIST_FONT, false);
            dist.color = TRACKER_COLOR.step;
            dist.align = "right";
            this.rows.push({ name, step, dist, distBucket: NaN });
        }
        const at = this.adviceText;
        at.fontSize = ADVICE_FONT;
        at.color = ADVICE_COLOR;
        at.stroke = 2;
        at.strokeColor = TEXT_COLOR.stroke;
        at.wordWrap = true;
        at.leading = 2;
        at.valign = "middle";
        at.overflow = Laya.Text.HIDDEN;
        at.mouseEnabled = true;
        at.on(Laya.Event.CLICK, this, () => { if (this.onAdviceClick) this.onAdviceClick(); });
        root.addChild(at);
        root.visible = false;
        Laya.stage.addChild(root);
        root.zOrder = UI_Z.questTracker;
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
    }

    /** 当前是否折叠 */
    get isCollapsed() { return this.collapsed; }

    /** 栏的范围（舞台像素；测试、组装根用） */
    get rect(): Readonly<TrackerPlace> { return this.place; }

    /** 提示卡片该排的顶边（questTrackerLayout 的 eventTop）：组装根转给 Toast.setEventTop */
    get eventTop(): number { return this.place.eventTop; }

    /**
     * 重新读追踪列表并重画（questUpdated、读档之后调用，不要每帧调）。
     * 返回和上一次相比的步骤变化；第一次调用和 silent = true（读档）时只重画，返回空数组
     */
    refresh(silent = false): QuestTrackerChange[] {
        const next = this.src.tracked();
        const st = this.src.status ? (id: string) => this.src.status!(id) : undefined;
        const changes = silent || !this.primed ? [] : diffTracked(this.list, next, st);
        this.primed = true;
        this.list = next;
        this.layout();
        return changes;
    }

    /**
     * 每帧调用（3.16）：按 distances 更新每条的距离文字。档位（distanceBucket）没变时不改文字，不分配内存。
     * 没有 distances、隐藏或折叠时什么都不做
     */
    updateDistances() {
        const src = this.distances;
        if (!src || !this.root.visible) return;
        const list = this.list, rows = this.place.rows;
        for (let i = 0; i < rows; i++) {
            const r = this.rows[i];
            const b = distanceBucket(src.distanceOf(list[i].id));
            if (b === r.distBucket) continue;
            r.distBucket = b;
            r.dist.text = bucketText(b);
        }
    }

    /** 当前建议（任务栏下面那一行）：组装根在 AdviceState 变了时调。文字没变时不重画 */
    setAdvice(text: string) {
        if (this.adviceText.text === text) return;
        this.adviceText.text = text;
        this.layout();
    }

    /** 当前建议行的文字（测试用） */
    get advice(): string { return this.adviceText.text; }

    /** 折叠/展开（点标题栏） */
    toggle() {
        this.collapsed = !this.collapsed;
        this.layout();
    }

    /** 舞台坐标 (x, y) 在栏上（标题栏、展开的列表或建议行） */
    hitTest(x: number, y: number): boolean {
        if (!this.root.visible) return false;
        const p = this.place;
        // 没有建议文字时建议行不画，那一块也不挡点击
        const h = this.adviceText.visible ? p.h : p.h - p.adviceH;
        return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + h;
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.header.offAllCaller(this);
        this.adviceText.offAllCaller(this);
        this.root.destroy(true);
        this.onAdviceClick = null;
        this.onEventTop = null;
        this.onEventArea = null;
        this.distances = null;
    }

    private makeText(size: number, bold: boolean): Laya.Text {
        const t = new Laya.Text();
        t.fontSize = size;
        t.bold = bold;
        t.stroke = 2;
        t.strokeColor = TEXT_COLOR.stroke;
        t.wordWrap = false;
        t.overflow = Laya.Text.ELLIPSIS;
        t.mouseEnabled = false;
        t.visible = false;
        this.root.addChild(t);
        return t;
    }

    /** 按列表、折叠状态、舞台尺寸重排（不新建节点） */
    private layout() {
        const list = this.list, n = list.length;
        const p = questTrackerLayout(Laya.stage.width, Laya.stage.height, this.touch, this.bottomInset, n, this.collapsed);
        this.place = p;
        const root = this.root;
        const hasAdvice = !!this.adviceText.text && p.adviceH > 0;
        root.visible = n > 0 || hasAdvice;
        root.pos(p.x, p.y);
        this.header.visible = this.headerText.visible = n > 0;
        // 建议行：任务部分下面（没有任务时在最上面）。布局总是留着这一行，没有文字时栏背景不画到这里
        const questsH = n > 0 ? trackerQuestsH(p.rows) : 0;
        const bgH = hasAdvice ? questsH + p.adviceH : questsH;
        const at = this.adviceText;
        at.visible = hasAdvice;
        at.pos(PAD_X, questsH + 2);
        at.size(p.w - PAD_X * 2, ADVICE_ROW_H - 4);
        if (root.visible && (p.w !== this.drawnW || bgH !== this.drawnH)) {
            this.drawnW = p.w; this.drawnH = bgH;
            const g = this.bg.graphics;
            g.clear();
            g.drawRect(0, 0, p.w, bgH, FALLBACK.tooltip, FALLBACK.panelLine, 1);
            this.bg.alpha = BG_ALPHA;
        }
        if (n > 0) {
            const w = p.w;
            const hg = this.header.graphics;
            hg.clear();
            hg.drawRect(0, 0, w, TRACKER_HEADER_H, FALLBACK.title);
            this.header.size(w, TRACKER_HEADER_H);
            const ht = this.headerText;
            const title = trackerHeaderText(n, this.collapsed);
            if (ht.text !== title) ht.text = title;
            ht.size(w - PAD_X * 2, LINE_H);
            for (let i = 0; i < this.rows.length; i++) {
                const r = this.rows[i], q = i < p.rows ? list[i] : null;
                r.name.visible = r.step.visible = !!q;
                r.dist.visible = !!q && !!this.distances;
                // 这一行可能换了任务：距离档作废，下面 updateDistances 重设
                r.distBucket = NaN;
                if (!q) continue;
                const top = TRACKER_HEADER_H + i * TRACKER_ENTRY_H + 2;
                r.name.color = q.kind === "main" ? TRACKER_COLOR.main : TRACKER_COLOR.area;
                if (r.name.text !== q.name) r.name.text = q.name;
                // 有距离来源时任务名让出右边 DIST_W 给距离
                r.name.size(w - PAD_X * 2 - (this.distances ? DIST_W : 0), LINE_H);
                r.name.pos(PAD_X, top);
                r.dist.size(DIST_W, LINE_H);
                r.dist.pos(w - PAD_X - DIST_W, top + 1);
                const line = trackerStepLine(q);
                if (r.step.text !== line) r.step.text = line;
                r.step.size(w - PAD_X * 2, LINE_H);
                r.step.pos(PAD_X, top + LINE_H + 1);
            }
        } else {
            // 没有任务、只剩建议行：任务的文字全部藏起来
            for (const r of this.rows) { r.name.visible = r.step.visible = r.dist.visible = false; r.distBucket = NaN; }
        }
        this.updateDistances();
        const et = this.eventTop;
        if (et !== this.lastEventTop) {
            this.lastEventTop = et;
            if (this.onEventTop) this.onEventTop(et);
        }
        const area = `${p.areaTop},${p.eventRight},${p.eventW},${p.eventMax}`;
        if (area !== this.lastArea) {
            this.lastArea = area;
            if (this.onEventArea) this.onEventArea(this.eventArea);
        }
    }

    /** 提示卡片区（3.14b）：组装根转给 Toast.setEventArea */
    get eventArea(): EventArea {
        const p = this.place;
        return { top: p.areaTop, right: p.eventRight, width: p.eventW, max: p.eventMax };
    }
}
