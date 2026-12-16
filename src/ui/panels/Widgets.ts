/**
 * 面板里用的小部件（任务 2.7b）：固定行数的文字列表、按钮、tooltip，以及长按计时和 tooltip 位置的纯逻辑。
 *
 * 节点都在构造时建好，刷新时只改文字、颜色、可见性（实现计划 §3.1 第 8 条：不在刷新里 new 节点）。
 * 按钮皮肤用 paintSkin 画（项目只加载 laya.ui2，没有旧版 Laya.Image / Laya.Button，见 2.7a 日志设计决定 1）。
 * LongPress、tooltipPos 是纯逻辑，tools/test/panels.test.ts 直接测。
 */
import type { TextLine } from "./PanelData";
import { UiAssets, paintSkin } from "../kit/Assets";
import { FALLBACK, TEXT_COLOR } from "../kit/Skins";

// ───────────────────────── 常量 ─────────────────────────

/** 手机长按多久弹出对比 tooltip（秒，真实时间） */
export const LONG_PRESS_TIME = 0.45;
/** tooltip 离格子的距离、离舞台边缘至少留的距离（像素） */
export const TOOLTIP_GAP = 8;
/** tooltip 宽度（像素）、内边距、字号、行高 */
export const TOOLTIP_W = 240;
const TOOLTIP_PAD = 10;
const TOOLTIP_FONT = 15;
const TOOLTIP_LINE_H = 20;
/** tooltip 最多显示的行数：名字 1 + 两段 ×（对比对象 1 + 10 项属性）（饰品拆分前的上限，留着当余量） */
export const TOOLTIP_MAX_LINES = 23;
/** tooltip 背景透明度 */
const TOOLTIP_ALPHA = 0.94;
/** 按钮文字字号 */
const BUTTON_FONT = 16;

// ───────────────────────── 纯逻辑 ─────────────────────────

/**
 * 长按计时（手机上长按格子弹出对比）。down(i) 开始计时，update(dt) 到时间的那一帧返回 i（只返回一次），
 * up() / cancel() 结束。pressed 表示长按已经触发、手指还没松开（这期间显示 tooltip）
 */
export class LongPress {
    private t = -1;
    private idx = -1;
    private fired = false;

    constructor(private readonly hold = LONG_PRESS_TIME) { }

    /** 正在计时或已触发的格子；没有为 -1 */
    get index(): number { return this.idx; }
    /** 已经触发、还没松开 */
    get pressed(): boolean { return this.fired; }

    down(i: number) {
        this.idx = i;
        this.t = 0;
        this.fired = false;
    }

    /** 推进 dt 秒（真实时间）。触发的那一帧返回格子下标，否则 -1 */
    update(dt: number): number {
        if (this.t < 0 || this.fired) return -1;
        this.t += dt > 0 && isFinite(dt) ? dt : 0;
        if (this.t < this.hold) return -1;
        this.fired = true;
        return this.idx;
    }

    /** 松开或移出：结束。返回松开前是否已经触发 */
    up(): boolean {
        const f = this.fired;
        this.t = -1;
        this.idx = -1;
        this.fired = false;
        return f;
    }
}

/**
 * tooltip 的位置（舞台坐标）：优先放在格子右边，放不下放左边；竖直方向和格子顶边对齐，超出舞台时往上挪。
 * 都放不下（窄屏）时放在格子上方或下方并水平居中。结果一定在舞台内（舞台比 tooltip 小时贴左上）
 * @param ax ay aw ah 格子的舞台矩形 @param w h tooltip 宽高 @param W H 舞台宽高
 */
export function tooltipPos(ax: number, ay: number, aw: number, ah: number, w: number, h: number, W: number, H: number): { x: number; y: number } {
    const g = TOOLTIP_GAP;
    const clampX = (x: number) => Math.max(g, Math.min(x, W - w - g));
    const clampY = (y: number) => Math.max(g, Math.min(y, H - h - g));
    let x: number, y: number;
    if (ax + aw + g + w + g <= W) { x = ax + aw + g; y = clampY(ay); }
    else if (ax - g - w >= g) { x = ax - g - w; y = clampY(ay); }
    else {
        x = clampX(ax + aw / 2 - w / 2);
        y = ay - g - h >= g ? ay - g - h : clampY(ay + ah + g);
    }
    return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** 面板文字的统一样式（描边、不接收鼠标） */
export function styleText(t: Laya.Text, size: number, color: string) {
    t.fontSize = size;
    t.color = color;
    t.stroke = 2;
    t.strokeColor = TEXT_COLOR.stroke;
    t.mouseEnabled = false;
}

// ───────────────────────── 文字列表 ─────────────────────────

/** 固定行数的文字列表：构造时建好 maxLines 个 Text，set 只改文字和颜色，多出的行隐藏 */
export class TextList {
    readonly view = new Laya.Sprite();
    private readonly rows: Laya.Text[] = [];
    private _count = 0;

    constructor(maxLines: number, private readonly fontSize = 15, private readonly lineH = 20) {
        this.view.mouseEnabled = false;
        for (let i = 0; i < maxLines; i++) {
            const t = new Laya.Text();
            t.fontSize = fontSize;
            t.color = TEXT_COLOR.body;
            t.stroke = 2;
            t.strokeColor = TEXT_COLOR.stroke;
            t.mouseEnabled = false;
            t.visible = false;
            t.pos(0, i * lineH);
            this.view.addChild(t);
            this.rows.push(t);
        }
    }

    /** 显示的行数 */
    get count(): number { return this._count; }
    /** 显示部分的高度（像素） */
    get height(): number { return this._count * this.lineH; }
    /** 第 i 行现在的文字（测试用） */
    textAt(i: number): string { return i < this._count ? this.rows[i].text : ""; }

    set(lines: readonly TextLine[]) {
        const n = Math.min(lines.length, this.rows.length);
        this._count = n;
        for (let i = 0; i < this.rows.length; i++) {
            const r = this.rows[i];
            if (i >= n) { r.visible = false; continue; }
            const l = lines[i];
            if (r.text !== l.text) r.text = l.text;
            r.color = l.color;
            r.visible = true;
        }
    }
}

// ───────────────────────── 按钮 ─────────────────────────

/** 按钮：btn_normal / btn_disabled 皮肤（缺图时纯色块）+ 居中文字。点击（CLICK）且可用时调 onClick */
export class Button {
    readonly view = new Laya.Sprite();
    onClick: () => void = () => { };
    private readonly text = new Laya.Text();
    private _enabled = true;
    private pressed = false;
    private w = 0;
    private h = 0;

    private press(down: boolean) {
        this.pressed = down && this._enabled;
        this.text.y = this.pressed ? 2 : 0;
        this.paint();
    }

    constructor(private readonly assets: UiAssets, label: string, w: number, h: number) {
        this.view.mouseEnabled = true;
        const t = this.text;
        t.fontSize = BUTTON_FONT;
        t.color = TEXT_COLOR.body;
        t.stroke = 2;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.valign = "middle";
        t.mouseEnabled = false;
        t.text = label;
        this.view.addChild(t);
        this.view.on(Laya.Event.CLICK, this, () => { if (this._enabled && this.view.visible) this.onClick(); });
        this.view.on(Laya.Event.MOUSE_DOWN, this, () => this.press(true));
        this.view.on(Laya.Event.MOUSE_UP, this, () => this.press(false));
        this.view.on(Laya.Event.MOUSE_OUT, this, () => this.press(false));
        this.resize(w, h);
    }

    get label(): string { return this.text.text; }
    set label(v: string) { if (this.text.text !== v) this.text.text = v; }
    get enabled(): boolean { return this._enabled; }
    set enabled(v: boolean) {
        if (v === this._enabled) return;
        this._enabled = v;
        this.press(false);
    }

    resize(w: number, h: number) {
        this.w = w; this.h = h;
        this.view.size(w, h);
        this.text.size(w, h);
        this.paint();
    }

    /** 图片加载完后重画 */
    paint() {
        const g = this.view.graphics;
        g.clear();
        paintSkin(g, this.assets, !this._enabled ? "btn_disabled" : this.pressed ? "btn_pressed" : "btn_normal", 0, 0, this.w, this.h,
            this._enabled ? FALLBACK.button : FALLBACK.tab, FALLBACK.panelLine);
        this.text.color = this._enabled ? TEXT_COLOR.body : TEXT_COLOR.dim;
    }
}

// ───────────────────────── 详情框 ─────────────────────────

/** 详情框最多显示的行数（名字、品质行、主属性 2、数值词条 2、玩法词条 1，留余量）；DetailView 默认的行数上限 */
const DETAIL_MAX_LINES = 9;
/** 详情框的字号、行高、按钮高度、按钮间隔（像素） */
const DETAIL_FONT = 15;
const DETAIL_LINE_H = 19;
export const DETAIL_BUTTON_H = 32;
const DETAIL_BUTTON_GAP = 8;
/** 详情框最多几个按钮（现在只用一个"装备"或"卸下"，留一个余量） */
const DETAIL_MAX_BUTTONS = 2;
/** 详情框需要的最小高度：全部行 + 状态行 + 按钮 */
export const DETAIL_MIN_H = DETAIL_MAX_LINES * DETAIL_LINE_H + DETAIL_LINE_H + DETAIL_BUTTON_H;

/** 滚轮一格滚几行的下限（Laya 的 delta = 0.025 × deltaY，一格约 2.5） */
const DETAIL_WHEEL_MIN = 1;

/**
 * 详情框按行滚动的窗口（纯函数）：total 行内容放进 rows 行。
 * 放得下时 start = 0、全部显示、没有提示行；放不下时最后一行留给提示（"▼ 下面还有 3 行"），内容显示 rows − 1 行，
 * offset 夹到 [0, total − (rows − 1)]
 */
export function detailWindow(total: number, rows: number, offset: number): { start: number; count: number; below: number; hint: boolean } {
    const r = Math.max(0, Math.floor(rows));
    if (total <= r) return { start: 0, count: total, below: 0, hint: false };
    const count = Math.max(0, r - 1);
    const max = Math.max(0, total - count);
    const start = Math.max(0, Math.min(max, Math.floor(offset) || 0));
    return { start, count, below: total - start - count, hint: r > 0 };
}

/** 提示行的文字：下面还有就写"▼ 下面还有 N 行"，已经到底写"▲ 上面还有 N 行" */
export function detailHint(start: number, below: number): string {
    return below > 0 ? `▼ 下面还有 ${below} 行` : `▲ 上面还有 ${start} 行`;
}

/**
 * 装备详情：文字（itemLines，背包里再接对比段）+ 一行状态（操作失败的原因）+ 底部按钮（装备 / 卸下）。
 * 按钮在构造时建好 2 个，set 按需要显示；点了调 onAction(下标)。
 * 文字放不下时按行滚动（detailWindow）：超出的行隐藏，最后一行显示"▼ 下面还有 N 行"；在详情框上下拖动（手机）或滚轮（电脑）翻看。
 * 按钮和状态行固定在底部，不随文字滚动，所以内容再长按钮也看得见。拖动过以后松手不算点按钮。
 * maxLines 是能显示的行数上限（构造时建好这么多行节点），默认 9（角色面板）
 */
export class DetailView {
    readonly view = new Laya.Sprite();
    onAction: (index: number) => void = () => { };
    readonly buttons: Button[] = [];
    private readonly bg = new Laya.Sprite();
    private readonly list: TextList;
    private readonly status = new Laya.Text();
    private w = 0;
    private h = 0;
    private shown = 0;
    /** 全部内容（滚动前） */
    private all: readonly TextLine[] = [];
    /** 滚到第几行 */
    private offset = 0;
    /** 拖动：按下时的舞台 y、按下时的 offset；没在拖为 NaN */
    private dragY = NaN;
    private dragOffset = 0;
    /** 这次按下以后拖动过（松手时不算点按钮） */
    private dragged = false;

    constructor(private readonly assets: UiAssets, private readonly maxLines = DETAIL_MAX_LINES) {
        this.list = new TextList(maxLines, DETAIL_FONT, DETAIL_LINE_H);
        this.view.mouseEnabled = true;
        this.bg.mouseEnabled = false;
        this.view.addChild(this.bg);
        this.list.view.pos(DETAIL_BUTTON_GAP, DETAIL_BUTTON_GAP);
        this.view.addChild(this.list.view);
        const s = this.status;
        s.fontSize = DETAIL_FONT - 1;
        s.color = "#ffb347";
        s.stroke = 2;
        s.strokeColor = TEXT_COLOR.stroke;
        s.mouseEnabled = false;
        this.view.addChild(s);
        for (let i = 0; i < DETAIL_MAX_BUTTONS; i++) {
            const b = new Button(assets, "", 0, DETAIL_BUTTON_H);
            b.onClick = () => { if (!this.dragged) this.onAction(i); };
            b.view.visible = false;
            this.view.addChild(b.view);
            this.buttons.push(b);
        }
        this.view.on(Laya.Event.MOUSE_DOWN, this, this.onDown);
        this.view.on(Laya.Event.MOUSE_WHEEL, this, (e: Laya.Event) => {
            const d = e && e.delta ? e.delta : 0;
            if (d) this.scrollBy(Math.sign(d) * Math.max(DETAIL_WHEEL_MIN, Math.round(Math.abs(d))));
        });
    }

    /** 当前显示的文字（含提示行，测试用） */
    get lines(): string[] {
        const out: string[] = [];
        for (let i = 0; i < this.list.count; i++) out.push(this.list.textAt(i));
        return out;
    }
    /** 全部内容的文字（不管滚到哪里，测试用） */
    get allLines(): string[] { return this.all.map(l => l.text); }
    /** 滚到第几行 */
    get scroll(): number { return this.offset; }
    /** 文字区能放几行（含提示行）：去掉上下边距、按钮，有状态文字时再去掉状态行 */
    get rows(): number {
        const avail = this.h - DETAIL_BUTTON_GAP * 2 - DETAIL_BUTTON_H - (this.status.text ? DETAIL_LINE_H : 0);
        return Math.max(0, Math.min(this.maxLines, Math.floor(avail / DETAIL_LINE_H)));
    }
    get statusText(): string { return this.status.text; }
    /** 显示中的按钮文字（测试用） */
    get buttonLabels(): string[] { return this.buttons.slice(0, this.shown).map(b => b.label); }

    resize(w: number, h: number) {
        this.w = w; this.h = h;
        this.view.size(w, h);
        const g = this.bg.graphics;
        g.clear();
        paintSkin(g, this.assets, "panel_small", 0, 0, w, h, FALLBACK.slot, FALLBACK.slotLine);
        this.showLines();
        this.placeButtons();
        for (const b of this.buttons) b.paint();
    }

    /** 文字、按钮文字（空数组 = 不显示按钮）、状态行 */
    set(lines: readonly TextLine[], buttons: readonly string[], status = "") {
        // 内容变了（换了选中的装备）回到顶部；同样的内容（刷新）保持滚动位置
        if (!sameLines(this.all, lines)) this.offset = 0;
        this.all = lines.slice();
        this.shown = Math.min(buttons.length, this.buttons.length);
        for (let i = 0; i < this.buttons.length; i++) {
            const b = this.buttons[i];
            b.view.visible = i < this.shown;
            if (i < this.shown) b.label = buttons[i];
        }
        if (this.status.text !== status) this.status.text = status;
        this.showLines();
        this.placeButtons();
    }

    /** 滚动 n 行（正 = 往下看），夹到范围内 */
    scrollBy(n: number) {
        this.offset += n;
        this.showLines();
    }

    /** 按 offset 和能放的行数显示窗口里的行 */
    private showLines() {
        const win = detailWindow(this.all.length, this.rows, this.offset);
        this.offset = win.start;
        const out = this.all.slice(win.start, win.start + win.count);
        if (win.hint) out.push({ text: detailHint(win.start, win.below), color: TEXT_COLOR.dim });
        this.list.set(out);
    }

    private onDown() {
        this.dragged = false;
        this.dragY = Laya.stage.mouseY;
        this.dragOffset = this.offset;
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onDrag);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onUp);
    }

    private onDrag() {
        if (isNaN(this.dragY)) return;
        // 手指往上拖 = 往下看
        const n = Math.round((this.dragY - Laya.stage.mouseY) / DETAIL_LINE_H);
        if (n === 0 && !this.dragged) return;
        this.dragged = true;
        this.offset = this.dragOffset + n;
        this.showLines();
    }

    private onUp() {
        this.dragY = NaN;
        // DetailView 只在舞台上挂了这两个监听，按 caller 一起摘掉
        Laya.stage.offAllCaller(this);
    }

    private placeButtons() {
        const n = this.shown, p = DETAIL_BUTTON_GAP;
        const y = this.h - p - DETAIL_BUTTON_H;
        this.status.pos(p, y - DETAIL_LINE_H);
        if (n <= 0) return;
        const bw = Math.max(0, Math.floor((this.w - p * 2 - DETAIL_BUTTON_GAP * (n - 1)) / n));
        for (let i = 0; i < n; i++) {
            const b = this.buttons[i];
            b.resize(bw, DETAIL_BUTTON_H);
            b.view.pos(p + i * (bw + DETAIL_BUTTON_GAP), y);
        }
    }
}

function sameLines(a: readonly TextLine[], b: readonly TextLine[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i].text !== b[i].text) return false;
    return true;
}

// ───────────────────────── tooltip ─────────────────────────

/**
 * 对比 tooltip：tooltip_bg 9 宫格背景 + 文字列表，不接收鼠标（不挡住下面的格子，悬停不会闪）。
 * 加在面板的内容区里（面板关闭时一起隐藏）；位置用舞台坐标换算：show 的 ox、oy 是内容区左上角的舞台坐标
 */
export class Tooltip {
    readonly view = new Laya.Sprite();
    private readonly bg = new Laya.Sprite();
    private readonly list = new TextList(TOOLTIP_MAX_LINES, TOOLTIP_FONT, TOOLTIP_LINE_H);

    constructor(private readonly assets: UiAssets) {
        this.view.mouseEnabled = false;
        this.bg.mouseEnabled = false;
        this.view.addChild(this.bg);
        this.list.view.pos(TOOLTIP_PAD, TOOLTIP_PAD);
        this.view.addChild(this.list.view);
        this.view.visible = false;
    }

    get visible(): boolean { return this.view.visible; }
    /** 当前文字（测试用） */
    get lines(): string[] {
        const out: string[] = [];
        for (let i = 0; i < this.list.count; i++) out.push(this.list.textAt(i));
        return out;
    }

    /**
     * 显示在格子旁边。ax ay aw ah 是格子的舞台矩形，ox oy 是 tooltip 父节点（内容区）左上角的舞台坐标
     */
    show(lines: readonly TextLine[], ax: number, ay: number, aw: number, ah: number, ox: number, oy: number) {
        this.list.set(lines);
        const w = TOOLTIP_W, h = this.list.height + TOOLTIP_PAD * 2;
        const g = this.bg.graphics;
        g.clear();
        paintSkin(g, this.assets, "tooltip_bg", 0, 0, w, h, FALLBACK.tooltip, FALLBACK.panelLine);
        this.bg.alpha = TOOLTIP_ALPHA;
        const p = tooltipPos(ax, ay, aw, ah, w, h, Laya.stage.width, Laya.stage.height);
        this.view.pos(p.x - ox, p.y - oy);
        this.view.visible = true;
    }

    hide() {
        this.view.visible = false;
    }
}
