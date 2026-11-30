/**
 * 操作提示（任务 3.10，设计 19 §5"操作提示"一级、设计 21；计划修订 #110 ③）。
 *
 * | 级别 | 位置和样子 | 持续 | 同一条再来 |
 * |---|---|---|---|
 * | 操作提示 | 屏幕下方居中的一行（最多两行）文字；手机上同时高亮对应的按钮 | HINT_LIFE 秒，或做了对应操作后提前消失 | 正在显示或在排队时不再加入 |
 * 同屏只有 1 条；新来的排队（上限 HINT_QUEUE_MAX，满了丢最早排队的那条），当前这条消失后接着显示。
 * "做了对应操作"：done(action) —— 当前这条的 action 相同就开始淡出；排队里 action 相同的直接丢掉（已经会了）。
 *
 * 位置由组装根给的 layout 函数算（ui/TutorialLayout 的 hintLayout：避开摇杆区、右下按钮、技能栏），
 * 这里不认识具体的界面，只按给的矩形排。读条时（ui/CastBar 用同一个位置）组装根调 setCovered(true) 让开。
 *
 * 计时：update(dt) 用帧的真实 dt（和 Toast 一样，面板打开时照常走完）。
 * 结构：HintModel 是纯逻辑（不依赖 Laya，tools/test/hint.test.ts 直接测），Hint 是显示（节点构造时建好，帧循环里不 new）。
 */
import { UI_Z } from "../Layers";
import { FALLBACK, TEXT_COLOR } from "./Skins";

// ───────────────────────── 常量 ─────────────────────────

/** 一条操作提示最长显示多久（秒） */
export const HINT_LIFE = 6;
/** 排队上限 */
export const HINT_QUEUE_MAX = 3;
/** 淡入、淡出（秒，包含在持续时间里） */
export const HINT_FADE_IN = 0.2;
export const HINT_FADE_OUT = 0.4;
/** 字号、上下内边距（像素）；高度按两行算，ui/TutorialLayout 的 HINT_H 用它 */
export const HINT_FONT = 17;
const HINT_LINE = 21;
const HINT_PAD_Y = 7;
const HINT_PAD_X = 12;
/** 提示框的高度：两行字 + 上下内边距 */
export const HINT_BOX_H = HINT_LINE * 2 + HINT_PAD_Y * 2;
const BG_ALPHA = 0.75;
/** 文字颜色：按键部分没有单独上色（一行字里按键已经写清楚） */
const HINT_COLOR = "#fff3c4";

// ───────────────────────── 纯逻辑 ─────────────────────────

export interface HintEntry {
    id: string;
    text: string;
    /** 手机上高亮的按钮；null = 不高亮 */
    button: string | null;
    /** 做了这个操作就消失；null = 只按时间消失 */
    action: string | null;
    age: number;
    life: number;
}

/** 透明度：淡入、停留、淡出 */
export function hintAlpha(age: number, life: number): number {
    if (!(life > 0)) return 0;
    const a = Math.min(1, age / HINT_FADE_IN, (life - age) / HINT_FADE_OUT);
    return a > 0 ? a : 0;
}

export class HintModel {
    /** 正在显示的那一条 */
    current: HintEntry | null = null;
    readonly queue: HintEntry[] = [];
    /** 排队满被丢掉的条数（DEBUG） */
    dropped = 0;
    /** 当前那条变了（显示、换下一条、消失）的计数，视图据此重填文字 */
    revision = 0;
    /** 高亮的按钮变了：off 先于 on（组装根接 TouchControls.highlight） */
    onButton: ((id: string, on: boolean) => void) | null = null;
    /** 一条开始显示时调用（排队时不调，排队里被丢掉的永远不调）。组装根记进消息记录（ui/kit/MessageLog） */
    onShown: ((text: string) => void) | null = null;

    /** 加一条。同一个 id 正在显示或在排队时不加入，返回 false */
    show(id: string, text: string, button: string | null = null, action: string | null = null): boolean {
        if (!id || !text) return false;
        if (this.current && this.current.id === id) return false;
        for (const e of this.queue) if (e.id === id) return false;
        const e: HintEntry = { id, text, button, action, age: 0, life: HINT_LIFE };
        if (!this.current) { this.setCurrent(e); return true; }
        this.queue.push(e);
        while (this.queue.length > HINT_QUEUE_MAX) { this.queue.shift(); this.dropped++; }
        return true;
    }

    /** 玩家做了 action：当前这条 action 相同就开始淡出；排队里 action 相同的丢掉 */
    done(action: string) {
        for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].action === action) this.queue.splice(i, 1);
        const c = this.current;
        if (c && c.action === action) c.life = Math.min(c.life, c.age + HINT_FADE_OUT);
    }

    /** 每帧调用（真实 dt，秒）；非法值当作 0 */
    update(dt: number) {
        const c = this.current;
        if (!c) return;
        c.age += dt > 0 && isFinite(dt) ? dt : 0;
        if (c.age >= c.life) this.setCurrent(this.queue.length > 0 ? this.queue.shift()! : null);
    }

    /** 清空（关闭操作提示、重置引导） */
    clear() {
        this.queue.length = 0;
        this.setCurrent(null);
    }

    private setCurrent(e: HintEntry | null) {
        const old = this.current;
        if (old === e) return;
        if (old && old.button && this.onButton) this.onButton(old.button, false);
        this.current = e;
        this.revision++;
        if (e) e.age = 0;
        if (e && e.button && this.onButton) this.onButton(e.button, true);
        if (e && this.onShown) this.onShown(e.text);
    }
}

// ───────────────────────── 显示 ─────────────────────────

/** 提示框在舞台上的矩形（像素） */
export interface HintRect { x: number; y: number; w: number; h: number }

/**
 * 操作提示的显示。用法（组装根）：
 *   const hint = new Hint(() => hintLayout(Laya.stage.width, Laya.stage.height, touch, inset));
 *   hint.model.onButton = (id, on) => touch?.highlight(id as TouchButton, on);
 *   hint.show(id, text, button, action);   每帧 hint.update(dt)；做了操作 hint.done(action)
 */
export class Hint {
    readonly model = new HintModel();
    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private text = new Laya.Text();
    private shownRev = -1;
    private covered = false;
    private rect: HintRect = { x: 0, y: 0, w: 0, h: 0 };

    constructor(private layout: () => HintRect) {
        const r = this.root;
        r.name = "hint";
        r.mouseEnabled = false;
        r.visible = false;
        this.bg.alpha = BG_ALPHA;
        r.addChild(this.bg);
        const t = this.text;
        t.fontSize = HINT_FONT;
        t.color = HINT_COLOR;
        t.stroke = 3;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.valign = "middle";
        t.wordWrap = true;
        t.leading = HINT_LINE - HINT_FONT;
        t.mouseEnabled = false;
        r.addChild(t);
        Laya.stage.addChild(r);
        r.zOrder = UI_Z.hint;
        this.relayout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
    }

    show(id: string, text: string, button: string | null = null, action: string | null = null): boolean {
        return this.model.show(id, text, button, action);
    }

    done(action: string) { this.model.done(action); }

    clear() { this.model.clear(); }

    /** 读条时让开（ui/CastBar 用同一个位置）：只是不显示，计时照走 */
    setCovered(v: boolean) { this.covered = v; }

    /** 当前的矩形（测试用） */
    get place(): Readonly<HintRect> { return this.rect; }

    update(dt: number) {
        const m = this.model;
        m.update(dt);
        const c = m.current;
        if (m.revision !== this.shownRev) {
            this.shownRev = m.revision;
            if (c && this.text.text !== c.text) this.text.text = c.text;
        }
        this.root.visible = !!c && !this.covered;
        if (c) this.root.alpha = hintAlpha(c.age, c.life);
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.model.clear();
        this.model.onButton = null;
        this.root.destroy(true);
    }

    private relayout() {
        const p = this.layout();
        const q = this.rect;
        q.x = p.x; q.y = p.y; q.w = p.w; q.h = p.h;
        this.root.pos(p.x, p.y);
        const g = this.bg.graphics;
        g.clear();
        g.drawRect(0, 0, p.w, p.h, FALLBACK.tooltip, FALLBACK.panelLine, 1);
        const t = this.text;
        t.pos(HINT_PAD_X, HINT_PAD_Y);
        t.width = Math.max(0, p.w - HINT_PAD_X * 2);
        t.height = Math.max(0, p.h - HINT_PAD_Y * 2);
    }
}
