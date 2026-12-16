/**
 * 重大提示横幅（任务 3.10，设计 19 §5"重大"一级；计划修订 #110 ③）。
 *
 * | 级别 | 位置和样子 | 持续 | 同一条再来 |
 * |---|---|---|---|
 * | 重大 | 中上的横幅（区域横幅副标题下面，ui/TutorialLayout 的 majorLayout） | MAJOR_LIFE = 5 秒，点击提前关闭 | 正在显示或在排队时不再加入 |
 * 同一时间只显示一条，其余排队（设计 19 §5"同一时间只显示一条重大提示，其余排队"），排队上限 MAJOR_QUEUE_MAX，满了丢最早的。
 *
 * 和区域横幅（AreaBanner）的让位规则：位置上已经让开（排在副标题下面，见 ui/TutorialLayout），两者可以同时显示，
 * 不必等区域横幅放完。和操作提示：窄屏（手机竖屏）时两者的位置可能上下重叠，横幅显示期间组装根让操作提示让开
 * （hint.setCovered(major.showing && rectsOverlap(...))），重大优先。
 *
 * 计时用帧的真实 dt。MajorModel 是纯逻辑（tools/test/hint.test.ts 测），MajorBanner 是显示（节点构造时建好，帧循环里不 new）。
 * 点击：根节点接收鼠标（Laya 节点的 CLICK 事件），点一下当前这条立即淡出。
 */
import { UI_Z } from "../Layers";
import { FALLBACK, TEXT_COLOR } from "./Skins";

/** 一条重大提示显示多久（秒）。设计 19 §5 原来是 3 秒，玩家来不及读完，改成 5 秒（说明面板的消息记录里也能翻到） */
export const MAJOR_LIFE = 5;
/** 排队上限 */
export const MAJOR_QUEUE_MAX = 4;
export const MAJOR_FADE_IN = 0.25;
export const MAJOR_FADE_OUT = 0.4;
const MAJOR_FONT = 22;
const PAD_X = 14;
const BG_ALPHA = 0.85;
const MAJOR_COLOR = "#ffe9a8";

export interface MajorEntry { text: string; age: number; life: number }

export function majorAlpha(age: number, life: number): number {
    if (!(life > 0)) return 0;
    const a = Math.min(1, age / MAJOR_FADE_IN, (life - age) / MAJOR_FADE_OUT);
    return a > 0 ? a : 0;
}

export class MajorModel {
    current: MajorEntry | null = null;
    readonly queue: MajorEntry[] = [];
    dropped = 0;
    revision = 0;
    /** 一条开始显示时调用（排队时不调，排队满被丢掉的永远不调）。组装根记进消息记录（ui/kit/MessageLog） */
    onShown: ((text: string) => void) | null = null;

    /** 加一条；同一条文字正在显示或排队时不加入，返回 false */
    show(text: string): boolean {
        if (!text) return false;
        if (this.current && this.current.text === text) return false;
        for (const e of this.queue) if (e.text === text) return false;
        const e: MajorEntry = { text, age: 0, life: MAJOR_LIFE };
        if (!this.current) { this.current = e; this.revision++; if (this.onShown) this.onShown(text); return true; }
        this.queue.push(e);
        while (this.queue.length > MAJOR_QUEUE_MAX) { this.queue.shift(); this.dropped++; }
        return true;
    }

    /** 点击关闭：当前这条立即开始淡出（淡出完接着放排队的下一条） */
    dismiss() {
        const c = this.current;
        if (c) c.life = Math.min(c.life, c.age + MAJOR_FADE_OUT);
    }

    update(dt: number) {
        const c = this.current;
        if (!c) return;
        c.age += dt > 0 && isFinite(dt) ? dt : 0;
        if (c.age < c.life) return;
        const n = this.queue.length > 0 ? this.queue.shift()! : null;
        if (n) n.age = 0;
        this.current = n;
        this.revision++;
        if (n && this.onShown) this.onShown(n.text);
    }

    clear() {
        this.queue.length = 0;
        if (this.current) { this.current = null; this.revision++; }
    }
}

/** 横幅的矩形（ui/TutorialLayout 的 majorLayout 给） */
export interface MajorRect { x: number; y: number; w: number; h: number }

export class MajorBanner {
    readonly model = new MajorModel();
    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private text = new Laya.Text();
    private shownRev = -1;
    private rect: MajorRect = { x: 0, y: 0, w: 0, h: 0 };

    constructor(private layout: () => MajorRect) {
        const r = this.root;
        r.name = "majorBanner";
        r.visible = false;
        r.mouseEnabled = true;
        this.bg.alpha = BG_ALPHA;
        this.bg.mouseEnabled = false;
        r.addChild(this.bg);
        const t = this.text;
        t.fontSize = MAJOR_FONT;
        t.bold = true;
        t.color = MAJOR_COLOR;
        t.stroke = 4;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.valign = "middle";
        t.wordWrap = true;
        t.mouseEnabled = false;
        r.addChild(t);
        Laya.stage.addChild(r);
        r.zOrder = UI_Z.major;
        r.on(Laya.Event.CLICK, this, this.onClick);
        this.relayout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
    }

    show(text: string): boolean { return this.model.show(text); }
    clear() { this.model.clear(); }
    /** 正在显示（组装根据此让操作提示让开） */
    get showing(): boolean { return this.model.current !== null; }
    get place(): Readonly<MajorRect> { return this.rect; }

    update(dt: number) {
        const m = this.model;
        m.update(dt);
        const c = m.current;
        if (m.revision !== this.shownRev) {
            this.shownRev = m.revision;
            if (c && this.text.text !== c.text) this.text.text = c.text;
        }
        this.root.visible = !!c;
        if (c) this.root.alpha = majorAlpha(c.age, c.life);
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.model.clear();
        this.root.offAllCaller(this);
        this.root.destroy(true);
    }

    private onClick(e?: Laya.Event) {
        if (e && e.stopPropagation) e.stopPropagation();
        this.model.dismiss();
    }

    private relayout() {
        const p = this.layout(), q = this.rect;
        q.x = p.x; q.y = p.y; q.w = p.w; q.h = p.h;
        this.root.pos(p.x, p.y);
        this.root.size(p.w, p.h);
        const g = this.bg.graphics;
        g.clear();
        g.drawRect(0, 0, p.w, p.h, FALLBACK.slot, FALLBACK.panelLine, 2);
        g.drawRect(4, 4, p.w - 8, p.h - 8, "#07635d", "#ffda8e", 1);
        const t = this.text;
        t.pos(PAD_X, 0);
        t.width = Math.max(0, p.w - PAD_X * 2);
        t.height = p.h;
    }
}

/** 两个矩形有没有交集（组装根判断操作提示要不要给重大横幅让开） */
export function rectsOverlap(a: MajorRect, b: MajorRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
