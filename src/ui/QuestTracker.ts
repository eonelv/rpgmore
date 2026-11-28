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
 *
 * 位置由纯函数 questTrackerLayout 算（tools/test/questtracker.test.ts 检查三种屏幕下不和小地图、右上按钮、
 * 右下技能/攻击按钮重叠）。只用 Laya.Sprite + graphics + Laya.Text。不依赖 game 层，数据来源是结构类型 QuestTrackerSource
 */
import { MAX_TRACKED } from "../data/Quests";
import { UI_Z } from "./Layers";
import { layoutTouchButtons, topRightButtonsBottom } from "./TouchControls";
import { skillBarLayout } from "./SkillBarHud";
import { FALLBACK, TEXT_COLOR } from "./kit/Skins";
import { EVENT_MAX_VISIBLE } from "./kit/Toast";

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
/** 电脑上的顶边：小地图上边距 10 + 边长 200 + 间隔 10 */
const TOP_DESKTOP = 220;
/** 手机上离右上按钮命中圆下缘的距离 */
const TOP_GAP_TOUCH = 10;
/** 离下面的按钮（手机）或技能栏（电脑）的最小距离 */
export const TRACKER_BOTTOM_GAP = 6;
/** 标题栏高度、每条任务的高度、底部内边距（像素） */
export const TRACKER_HEADER_H = 22;
export const TRACKER_ENTRY_H = 38;
const PAD_BOTTOM = 4;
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
}

/** 区间 [x0, x1) 内、离底部最近的障碍的上缘：手机是右下组按钮命中圆（1.15r），电脑是技能栏方块 */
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
    }
    return Math.floor(lowest) - TRACKER_BOTTOM_GAP;
}

/** 一个位置能放几条（按展开算） */
function fitRows(top: number, limit: number): number {
    return Math.max(0, Math.floor((limit - top - TRACKER_HEADER_H - PAD_BOTTOM) / TRACKER_ENTRY_H));
}

/**
 * 追踪栏布局（纯函数，不碰 Laya）。宽 min(TRACKER_W_MAX, W − 20)。
 * column（默认）：靠右；顶边电脑是小地图下面 220，手机是右上按钮（背包、角色）下面 10。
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
    const colFit = (top: number, lim: number) => {
        const f = fitRows(top, lim - TRACKER_TOAST_RESERVE);
        return f > 0 ? f : Math.min(1, fitRows(top, lim));
    };
    let fit = colFit(y, limit);
    if (touch && fit < MAX_TRACKED) {
        const sx = W - MINIMAP_RESERVE - w;
        if (sx >= SIDE_LEFT_MIN) {
            const sLimit = bottomLimit(W, H, touch, bottomInset, sx, sx + w, skillCount);
            const sFit = fitRows(SIDE_TOP, sLimit);
            if (sFit > fit) { mode = "side"; x = sx; y = SIDE_TOP; limit = sLimit; fit = sFit; }
        }
    }
    const rows = collapsed ? 0 : Math.min(n, fit);
    const h = TRACKER_HEADER_H + (rows > 0 ? rows * TRACKER_ENTRY_H + PAD_BOTTOM : 0);
    // 卡片在右边（宽 ≤ 320），column 时排在栏下面；side 时栏和卡片横向可能有交集，取右上按钮下面和栏下面里更低的
    const below = n > 0 ? y + h + TRACKER_TOAST_GAP : y;
    const eventTop = mode === "column" ? below : Math.max(touchTop, n > 0 ? below : 0);
    return { x, y, w, h, rows, limit, mode, eventTop };
}

// ───────────────────────── 显示 ─────────────────────────

interface Row {
    name: Laya.Text;
    step: Laya.Text;
}

export class QuestTracker {
    /** 提示卡片的顶边变了（栏的高度、显隐、屏幕尺寸变化时）：组装根转给 Toast.setEventTop */
    onEventTop: ((y: number) => void) | null = null;

    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private header = new Laya.Sprite();
    private headerText = new Laya.Text();
    private rows: Row[] = [];
    private list: readonly QuestTrackerEntry[] = [];
    private collapsed = false;
    private place: TrackerPlace = { x: 0, y: 0, w: 0, h: 0, rows: 0, limit: 0, mode: "column", eventTop: 0 };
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
            this.rows.push({ name, step });
        }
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

    /** 折叠/展开（点标题栏） */
    toggle() {
        this.collapsed = !this.collapsed;
        this.layout();
    }

    /** 舞台坐标 (x, y) 在栏上（标题栏或展开的列表） */
    hitTest(x: number, y: number): boolean {
        if (!this.root.visible) return false;
        const p = this.place;
        return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.header.offAllCaller(this);
        this.root.destroy(true);
        this.onEventTop = null;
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
        root.visible = n > 0;
        root.pos(p.x, p.y);
        if (n > 0) {
            const w = p.w;
            if (w !== this.drawnW || p.h !== this.drawnH) {
                this.drawnW = w; this.drawnH = p.h;
                const g = this.bg.graphics;
                g.clear();
                g.drawRect(0, 0, w, p.h, FALLBACK.tooltip, FALLBACK.panelLine, 1);
                this.bg.alpha = BG_ALPHA;
                const hg = this.header.graphics;
                hg.clear();
                hg.drawRect(0, 0, w, TRACKER_HEADER_H, FALLBACK.title);
                this.header.size(w, TRACKER_HEADER_H);
            }
            const ht = this.headerText;
            const title = trackerHeaderText(n, this.collapsed);
            if (ht.text !== title) ht.text = title;
            ht.size(w - PAD_X * 2, LINE_H);
            for (let i = 0; i < this.rows.length; i++) {
                const r = this.rows[i], q = i < p.rows ? list[i] : null;
                r.name.visible = r.step.visible = !!q;
                if (!q) continue;
                const top = TRACKER_HEADER_H + i * TRACKER_ENTRY_H + 2;
                r.name.color = q.kind === "main" ? TRACKER_COLOR.main : TRACKER_COLOR.area;
                if (r.name.text !== q.name) r.name.text = q.name;
                r.name.size(w - PAD_X * 2, LINE_H);
                r.name.pos(PAD_X, top);
                const line = trackerStepLine(q);
                if (r.step.text !== line) r.step.text = line;
                r.step.size(w - PAD_X * 2, LINE_H);
                r.step.pos(PAD_X, top + LINE_H + 1);
            }
        }
        const et = this.eventTop;
        if (et !== this.lastEventTop) {
            this.lastEventTop = et;
            if (this.onEventTop) this.onEventTop(et);
        }
    }
}
