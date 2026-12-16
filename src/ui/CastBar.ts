/**
 * 传送读条（任务 3.10，计划修订 #109 ⑤）：风铃石传送读条时屏幕下方居中显示"传送中…"和进度条。
 *
 * 读的是结构接口 CastSource（game/explore/Waystones 满足：casting = 正在读条的风铃石下标，−1 = 没有；castProgress 0~1），
 * 不 import game 的类（实现计划 §2.1）。位置是 ui/TutorialLayout 的 castBarLayout（和操作提示同一条底线，
 * 读条时组装根让操作提示让开：hint.setCovered(castBar.showing)）。
 * 每帧 update() 读一次；进度按 CAST_STEPS 档重画，档没变不画；节点构造时建好，帧循环里不 new。
 */
import { UI_Z } from "./Layers";
import { paperCard, FALLBACK, TEXT_COLOR } from "./kit/Skins";
import type { HintRect } from "./kit/Hint";

export interface CastSource {
    readonly casting: number;
    readonly castProgress: number;
}

/** 读条上的文字 */
export const CAST_TEXT = "传送中…";
/** 进度条按这么多档重画 */
export const CAST_STEPS = 100;
const TEXT_H = 20;
const BAR_H = 10;
const COLOR_FILL = "#08766f";

/** 进度对应的档（0 ~ CAST_STEPS），非法值按 0 */
export function castStep(p: number): number {
    if (!(p > 0)) return 0;
    return p >= 1 ? CAST_STEPS : Math.floor(p * CAST_STEPS);
}

export class CastBar {
    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private fill = new Laya.Sprite();
    private text = new Laya.Text();
    private rect: HintRect = { x: 0, y: 0, w: 0, h: 0 };
    private shownStep = -1;

    /** label：读条上的文字（4.7 召唤坐骑用"召唤坐骑…"）；不给时 CAST_TEXT */
    constructor(private src: CastSource, private layout: () => HintRect, label: string = CAST_TEXT) {
        const r = this.root;
        r.name = "castBar";
        r.mouseEnabled = false;
        r.visible = false;
        r.addChild(this.bg);
        r.addChild(this.fill);
        const t = this.text;
        t.text = label;
        t.fontSize = 16;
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

    /** 正在读条（组装根据此让操作提示让开） */
    get showing(): boolean { return this.src.casting >= 0; }

    get place(): Readonly<HintRect> { return this.rect; }

    /** 当前画的档（测试用；没显示时 −1） */
    get step(): number { return this.shownStep; }

    update() {
        const on = this.showing;
        this.root.visible = on;
        if (!on) { this.shownStep = -1; return; }
        const s = castStep(this.src.castProgress);
        if (s === this.shownStep) return;
        this.shownStep = s;
        this.drawFill();
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private drawFill() {
        const g = this.fill.graphics;
        g.clear();
        const w = Math.round(this.rect.w * this.shownStep / CAST_STEPS);
        if (w > 0) g.drawRect(0, TEXT_H + 4, w, BAR_H, COLOR_FILL);
    }

    private relayout() {
        const p = this.layout(), q = this.rect;
        q.x = p.x; q.y = p.y; q.w = p.w; q.h = p.h;
        this.root.pos(p.x, p.y);
        this.root.graphics.clear();
        paperCard(this.root.graphics, -6, -5, p.w + 12, p.h + 10);
        this.text.width = p.w;
        this.text.pos(0, 0);
        const g = this.bg.graphics;
        g.clear();
        g.drawRect(0, TEXT_H + 4, p.w, BAR_H, FALLBACK.slot, FALLBACK.panelLine, 1);
        if (this.shownStep >= 0) this.drawFill();
    }
}
