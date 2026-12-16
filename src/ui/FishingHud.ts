/**
 * 钓鱼界面（任务 4.4；设计 10 §2.1、§8）。
 * - 一行文字：抛竿、等鱼、"上钩了！"、拉线时的鱼名和操作、结果（fishHudText，纯函数）。屏幕下方居中，占操作提示的位置。
 * - 上钩时手机震动（navigator.vibrate 可用时；可注入，测试用假的）。
 * - 拉力条：底条（bar_bg）、绿区、指针，下面一根细的进度条（bar_fill_spirit，3 秒满）。皮肤见 ui/kit/Skins 的 FISH_BAR_SKINS，
 *   图片没加载时画纯色块（ui/kit/Assets 的 paintSkin）。
 *
 * 读的是结构接口 FishingView（game/world/Fishing 满足），不 import game 的类（实现计划 §2.1）。
 * 位置：fishingLayout（纯函数），在操作提示的位置里（和传送读条一样，显示时操作提示让开）。
 * 每帧 update() 读一次：指针只改 x（不重画），进度按 FISH_HUD_STEPS 档重画，绿区变了才重画底条；节点构造时建好，帧循环里不 new。
 * 3D 浮漂没做（Fishing.bobber 给了位置，见 docs/进度/4.4.md）。
 */
import { UI_Z } from "./Layers";
import { HintRect } from "./kit/Hint";
import { UiAssets, paintSkin } from "./kit/Assets";
import { paperCard, FALLBACK, FISH_BAR_SKINS, TEXT_COLOR } from "./kit/Skins";
import { hintLayout } from "./TutorialLayout";

/** 结构接口（game/world/Fishing 满足） */
export interface FishingView {
    readonly state: string;
    readonly pointer: number;
    readonly zoneLo: number;
    readonly zoneHi: number;
    readonly progress: number;
    readonly fishName: string;
    readonly endReason: string | null;
}

/** 界面的最大宽度、高度（文字一行 + 拉力条 + 进度条） */
export const FISH_HUD_W_MAX = 300;
export const FISH_TEXT_H = 22;
export const FISH_BAR_H = 16;
export const FISH_PROG_H = 6;
const GAP = 4;
export const FISH_HUD_H = FISH_TEXT_H + GAP + FISH_BAR_H + GAP + FISH_PROG_H;
/** 进度、指针按这么多档重画 */
export const FISH_HUD_STEPS = 100;
/** 上钩时震动多久（毫秒） */
export const FISH_VIBRATE_MS = 200;
const COLOR_ZONE = "#4caf50";
const COLOR_POINTER = "#fff3c4";
const COLOR_PROG = "#08766f";
const COLOR_BITE = "#b82319";

/** 显示与否：这几个状态显示（idle 不显示） */
export function fishHudVisible(state: string): boolean {
    return state === "cast" || state === "wait" || state === "bite" || state === "reel" || state === "caught" || state === "escaped";
}

/** 那一行文字（纯函数）。touch：手机上说"按住交互键"，电脑上说"按住 E" */
export function fishHudText(v: FishingView, touch: boolean): string {
    const key = touch ? "交互键" : "E";
    switch (v.state) {
        case "cast": return "抛竿…";
        case "wait": return "等鱼上钩…";
        case "bite": return `上钩了！快按 ${key}`;
        case "reel": return `${v.fishName}：按住 ${key} 收线，松开放线`;
        case "caught": return `钓到了${v.fishName}！`;
        case "escaped":
            switch (v.endReason) {
                case "early": return "收早了，鱼吓跑了";
                case "late": return "没来得及收线，鱼跑了";
                case "snap": return "线断了，鱼跑了";
                default: return "鱼挣脱了";
            }
        default: return "";
    }
}

/** 0~1 → 档（非法值按 0） */
export function fishStep(p: number): number {
    if (!(p > 0)) return 0;
    return p >= 1 ? FISH_HUD_STEPS : Math.floor(p * FISH_HUD_STEPS);
}

/**
 * 位置（纯函数）：和传送读条（ui/TutorialLayout 的 castBarLayout）一样放在操作提示的矩形里，宽 min(FISH_HUD_W_MAX, 提示宽)、
 * 水平居中、贴底。操作提示的位置已经避开了按钮、摇杆区、技能栏、小地图、任务栏（bottomSlot）；
 * 钓鱼界面显示时组装根让操作提示让开（hint.setCovered(... || fishingHud.showing)）。
 * 不另找操作提示上面的位置：手机竖屏（421.7×750）时任务栏和操作提示之间只有 50 像素，放不下。
 * 三种屏幕 × 电脑/手机 × DEBUG 底部 0/54 在 tools/test/fishing.test.ts 里检查
 */
export function fishingLayout(W: number, H: number, touch: boolean, inset: number): HintRect {
    const hint = hintLayout(W, H, touch, inset);
    const w = Math.min(FISH_HUD_W_MAX, hint.w);
    return { x: Math.round(hint.x + (hint.w - w) / 2), y: hint.y + hint.h - FISH_HUD_H, w, h: FISH_HUD_H };
}

/** 默认的震动：navigator.vibrate 可用时调用（电脑浏览器、小游戏没有时什么都不做） */
function defaultVibrate(ms: number) {
    try {
        const n = typeof navigator !== "undefined" ? navigator as Navigator & { vibrate?: (p: number) => boolean } : null;
        if (n && typeof n.vibrate === "function") n.vibrate(ms);
    } catch (e) { /* 有的环境调用会抛（权限、iframe），忽略 */ }
}

export interface FishingHudOptions {
    view: FishingView;
    layout: () => HintRect;
    /** 手机：文字说"交互键" */
    touch: boolean;
    /** UI 图片（不给时画纯色块） */
    assets?: UiAssets | null;
    /** 震动（测试注入）；不给用 navigator.vibrate */
    vibrate?: (ms: number) => void;
}

export class FishingHud {
    private root = new Laya.Sprite();
    private bar = new Laya.Sprite();
    private pointerNode = new Laya.Sprite();
    private prog = new Laya.Sprite();
    private text = new Laya.Text();
    private rect: HintRect = { x: 0, y: 0, w: 0, h: 0 };
    private lastState = "idle";
    private lastText = "";
    private zoneLo = -1;
    private zoneHi = -1;
    private progStep = -1;
    private ptrStep = -1;
    private vibrateFn: (ms: number) => void;
    private offAssets: (() => void) | null = null;
    /** 震动次数（测试用） */
    vibrations = 0;

    constructor(private opts: FishingHudOptions) {
        this.vibrateFn = opts.vibrate || defaultVibrate;
        const r = this.root;
        r.name = "fishingHud";
        r.mouseEnabled = false;
        r.visible = false;
        const t = this.text;
        t.fontSize = 18;
        t.color = "#482617";
        t.stroke = 0;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.mouseEnabled = false;
        r.addChild(t);
        r.addChild(this.bar);
        r.addChild(this.pointerNode);
        r.addChild(this.prog);
        Laya.stage.addChild(r);
        r.zOrder = UI_Z.fishing;
        if (opts.assets) this.offAssets = opts.assets.onChange(() => { this.drawBar(); this.drawProg(); });
        this.relayout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
    }

    get showing(): boolean { return this.root.visible; }
    get place(): Readonly<HintRect> { return this.rect; }
    /** 当前文字（测试用） */
    get label(): string { return this.lastText; }
    /** 当前画的进度档（测试用） */
    get step(): number { return this.progStep; }

    update() {
        const v = this.opts.view;
        const s = v.state;
        if (s === "bite" && this.lastState !== "bite") { this.vibrations++; this.vibrateFn(FISH_VIBRATE_MS); }
        this.lastState = s;
        const on = fishHudVisible(s);
        this.root.visible = on;
        if (!on) return;
        const txt = fishHudText(v, this.opts.touch);
        if (txt !== this.lastText) {
            this.lastText = txt;
            this.text.text = txt;
            this.text.color = s === "bite" ? COLOR_BITE : "#482617";
        }
        // 拉力条只在拉线、结果显示时画
        const barOn = s === "reel" || s === "caught" || (s === "escaped" && v.endReason === "snap");
        this.bar.visible = this.pointerNode.visible = this.prog.visible = barOn;
        if (!barOn) return;
        if (v.zoneLo !== this.zoneLo || v.zoneHi !== this.zoneHi) { this.zoneLo = v.zoneLo; this.zoneHi = v.zoneHi; this.drawBar(); }
        const ps = fishStep(v.pointer);
        if (ps !== this.ptrStep) { this.ptrStep = ps; this.pointerNode.x = Math.round(this.rect.w * ps / FISH_HUD_STEPS); }
        const gs = fishStep(v.progress);
        if (gs !== this.progStep) { this.progStep = gs; this.drawProg(); }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        if (this.offAssets) this.offAssets();
        this.root.destroy(true);
    }

    private get barY(): number { return FISH_TEXT_H + GAP; }
    private get progY(): number { return FISH_TEXT_H + GAP + FISH_BAR_H + GAP; }

    private drawBar() {
        const g = this.bar.graphics, w = this.rect.w, y = this.barY;
        g.clear();
        const a = this.opts.assets;
        if (a) paintSkin(g, a, FISH_BAR_SKINS.bg, 0, y, w, FISH_BAR_H, FALLBACK.slot, FALLBACK.panelLine);
        else g.drawRect(0, y, w, FISH_BAR_H, FALLBACK.slot, FALLBACK.panelLine, 1);
        if (this.zoneHi > this.zoneLo) {
            const x0 = Math.round(w * Math.max(0, this.zoneLo)), x1 = Math.round(w * Math.min(1, this.zoneHi));
            g.drawRect(x0, y + 3, Math.max(1, x1 - x0), FISH_BAR_H - 6, COLOR_ZONE);
        }
    }

    private drawProg() {
        const g = this.prog.graphics, w = this.rect.w, y = this.progY;
        g.clear();
        g.drawRect(0, y, w, FISH_PROG_H, FALLBACK.slot);
        const fw = Math.round(w * Math.max(0, this.progStep) / FISH_HUD_STEPS);
        if (fw <= 0) return;
        const a = this.opts.assets;
        if (a) paintSkin(g, a, FISH_BAR_SKINS.progress, 0, y, fw, FISH_PROG_H, COLOR_PROG, null);
        else g.drawRect(0, y, fw, FISH_PROG_H, COLOR_PROG);
    }

    private relayout() {
        const p = this.opts.layout(), q = this.rect;
        q.x = p.x; q.y = p.y; q.w = p.w; q.h = p.h;
        this.root.pos(p.x, p.y);
        this.root.graphics.clear();
        paperCard(this.root.graphics, -6, -5, p.w + 12, p.h + 10);
        this.text.width = p.w;
        this.text.pos(0, 0);
        // 指针：一根竖线，画一次，之后只改 x（中心在 x = 0）
        const pg = this.pointerNode.graphics;
        pg.clear();
        pg.drawRect(-2, this.barY - 3, 4, FISH_BAR_H + 6, COLOR_POINTER, FALLBACK.panelLine, 1);
        if (this.ptrStep >= 0) this.pointerNode.x = Math.round(p.w * this.ptrStep / FISH_HUD_STEPS);
        this.drawBar();
        this.drawProg();
    }
}
