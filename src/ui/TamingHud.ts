/**
 * 驯服界面（任务 4.7；设计 06 §2）：屏幕下方居中，一行提示（方向和失衡次数）+ 驯服条。手机上同样用摇杆完成。
 * 提示写“长按”（要一直按住，不是按一下）。没按对持续一小会儿时那一行换成红字说明原因，驯服条也变红，按对后恢复。
 *
 * 读的是结构接口 TamingView（game/actors/Taming 满足），不 import game 的类（实现计划 §2.1）。
 * 位置：tamingLayout（纯函数），和钓鱼界面一样在操作提示的矩形里，显示时组装根让操作提示让开。
 * 每帧 update() 读一次：文字变了才改，进度按 TAME_HUD_STEPS 档重画；节点构造时建好，帧循环里不 new。
 */
import { UI_Z } from "./Layers";
import { HintRect } from "./kit/Hint";
import { paperCard, FALLBACK, TEXT_COLOR } from "./kit/Skins";
import { hintLayout } from "./TutorialLayout";
import { TAME_DIR_TEXT, TAME_MAX_SLIPS, TameDir, TameMiss } from "../data/Mounts";

export interface TamingView {
    readonly active: boolean;
    readonly progress: number;
    readonly slips: number;
    readonly prompt: TameDir;
    /** 没按对的原因；按对为 null */
    readonly miss: TameMiss | null;
}

export const TAME_HUD_W_MAX = 320;
export const TAME_TEXT_H = 26;
export const TAME_BAR_H = 14;
const GAP = 4;
export const TAME_HUD_H = TAME_TEXT_H + GAP + TAME_BAR_H;
export const TAME_HUD_STEPS = 100;
const COLOR_FILL = "#ffb74d";
const COLOR_MISS = "#b82319";

/** 那一行文字（纯函数）。touch：手机说"摇杆一直推"，电脑说"长按" */
export function tamingHudText(v: TamingView, touch: boolean): string {
    if (!v.active) return "";
    const left = Math.max(0, TAME_MAX_SLIPS - v.slips);
    const dir = `${touch ? "摇杆一直推" : "长按"} ${TAME_DIR_TEXT[v.prompt]}`;
    const tail = `　还能失衡 ${left} 次`;
    switch (v.miss) {
        case "idle": return `${touch ? "摇杆松开了" : "松手了"}！${dir}${tail}`;
        case "mixed": return `${touch ? "推斜了" : "松开别的方向键"}！${dir}${tail}`;
        case "wrong": return `方向不对！${dir}${tail}`;
        default: return `${dir}${tail}`;
    }
}

export function tamingStep(p: number): number {
    if (!(p > 0)) return 0;
    return p >= 1 ? TAME_HUD_STEPS : Math.floor(p * TAME_HUD_STEPS);
}

/** 位置（纯函数）：操作提示矩形里，宽 min(TAME_HUD_W_MAX, 提示宽)，水平居中、贴底 */
export function tamingLayout(W: number, H: number, touch: boolean, inset: number): HintRect {
    const hint = hintLayout(W, H, touch, inset);
    const w = Math.min(TAME_HUD_W_MAX, hint.w);
    return { x: Math.round(hint.x + (hint.w - w) / 2), y: hint.y + hint.h - TAME_HUD_H, w, h: TAME_HUD_H };
}

export class TamingHud {
    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private fill = new Laya.Sprite();
    private text = new Laya.Text();
    private rect: HintRect = { x: 0, y: 0, w: 0, h: 0 };
    private shownStep = -1;
    private shownText = "";
    private shownMiss = false;

    constructor(private view: TamingView, private layout: () => HintRect, private touch: boolean) {
        const r = this.root;
        r.name = "tamingHud";
        r.mouseEnabled = false;
        r.visible = false;
        r.addChild(this.bg);
        r.addChild(this.fill);
        const t = this.text;
        t.fontSize = 18;
        t.bold = true;
        t.color = "#482617";
        t.stroke = 0;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.mouseEnabled = false;
        r.addChild(t);
        Laya.stage.addChild(r);
        r.zOrder = UI_Z.castBar;
        this.relayout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
    }

    get showing(): boolean { return this.view.active; }
    get place(): Readonly<HintRect> { return this.rect; }
    /** 当前文字（测试用） */
    get line(): string { return this.shownText; }
    get step(): number { return this.shownStep; }

    update() {
        const on = this.view.active;
        this.root.visible = on;
        if (!on) { this.shownStep = -1; this.shownText = ""; return; }
        const s = tamingHudText(this.view, this.touch);
        if (s !== this.shownText) { this.shownText = s; this.text.text = s; }
        const miss = this.view.miss !== null;
        const st = tamingStep(this.view.progress);
        if (st === this.shownStep && miss === this.shownMiss) return;
        if (miss !== this.shownMiss) this.text.color = miss ? COLOR_MISS : "#482617";
        this.shownStep = st;
        this.shownMiss = miss;
        const g = this.fill.graphics;
        g.clear();
        const w = Math.round(this.rect.w * st / TAME_HUD_STEPS);
        if (w > 0) g.drawRect(0, TAME_TEXT_H + GAP, w, TAME_BAR_H, miss ? COLOR_MISS : COLOR_FILL);
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private relayout() {
        const p = this.layout(), q = this.rect;
        q.x = p.x; q.y = p.y; q.w = p.w; q.h = p.h;
        this.root.pos(p.x, p.y);
        this.root.graphics.clear();
        paperCard(this.root.graphics, -6, -5, p.w + 12, p.h + 10);
        this.text.width = p.w;
        this.text.height = TAME_TEXT_H;
        this.text.pos(0, 0);
        const g = this.bg.graphics;
        g.clear();
        g.drawRect(0, TAME_TEXT_H + GAP, p.w, TAME_BAR_H, FALLBACK.slot, FALLBACK.panelLine, 1);
        this.shownStep = -1;
    }
}
