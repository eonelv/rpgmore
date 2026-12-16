/**
 * 面板框架（任务 2.7a，计划修订 #77）：全屏遮罩 + 背景（9 宫格 panel_large）+ 标题栏 + 关闭按钮 + 页签 + 内容区。
 * 背包、角色面板（2.7b）在 content 里放自己的节点。
 *
 * 打开和关闭的约定：
 * - open() / close() / toggle()。打开时调 onOpen，关闭时调 onClose；重复 open / close 不重复调用。
 * - 关闭的途径：关闭按钮、点遮罩（面板外侧）、代码调用 close()。三种都走 close()，都调 onClose。
 * - 暂停和挡输入不在这里做（由组装根在 onOpen / onClose 里处理）：timeScale.pause(panel.key) / resume(panel.key)，
 *   input.blocked = touch.suspended = Panel.anyOpen。见 docs/进度/2.7a.md"接口说明"。
 * - 多个面板可以同时打开（按打开先后叠放，后开的在上）；Panel.anyOpen 表示还有没有开着的面板。
 *   Panel.top 是最上层（最后打开）的面板，Panel.closeTop() / closeAll() 给菜单键和地图键用（2.7b 加）。
 *
 * 图层：面板根节点直接加到舞台，zOrder = UI_Z.panel（HUD、触屏按钮之上，DEBUG 面板之下）。
 * 不用 uiLayer("panel")：uiLayer 的容器 mouseEnabled = false，Laya 的命中检测不会进入它的子节点，面板就点不到了。
 *
 * 点击：遮罩铺满舞台、接收鼠标，所以点面板外侧不会落到 3D 世界的节点上。但 Laya 的鼠标事件仍然会冒泡到舞台，
 * InputMap、TouchControls 听的是舞台事件，所以还要靠 InputMap.blocked、TouchControls.suspended 挡住游戏输入。
 *
 * 布局：面板居中，宽高不超过舞台减去 PANEL_MARGIN（窄屏时缩小，内容区跟着变）。舞台尺寸变了重新布局并调 onLayout。
 */
import { UI_Z } from "../Layers";
import { UiAssets, paintSkin } from "./Assets";
import { FALLBACK, TEXT_COLOR } from "./Skins";

/** 面板离舞台边缘至少留这么多（像素） */
export const PANEL_MARGIN = 12;
/** 标题栏高度（像素，title_bar 原图 48） */
export const TITLE_H = 48;
/** 关闭按钮边长（像素，btn_close 原图 48） */
export const CLOSE_SIZE = 40;
/** 页签高度（像素，tab_* 原图 40）、最大宽度（像素，原图 96）、页签之间的间隔 */
export const TAB_H = 36;
export const TAB_W_MAX = 96;
export const TAB_GAP = 4;
/** 内容区离面板边框的内边距（像素，panel_large 的 9 宫格边距 24） */
export const CONTENT_PAD = 20;
/** 遮罩的颜色和透明度 */
const MASK_COLOR = "#000000";
const MASK_ALPHA = 0.45;
/** 标题、页签文字的字号（像素） */
const TITLE_FONT = 28;
const TAB_FONT = 19;

/** 面板的矩形（舞台坐标，像素） */
export interface Rect { x: number; y: number; w: number; h: number }

/**
 * 面板在舞台上的位置：居中，宽高不超过 舞台 − 2 × PANEL_MARGIN（纯函数，tools/test/ui.test.ts 测）
 */
export function panelRect(stageW: number, stageH: number, w: number, h: number): Rect {
    const pw = Math.max(0, Math.min(w, stageW - PANEL_MARGIN * 2));
    const ph = Math.max(0, Math.min(h, stageH - PANEL_MARGIN * 2));
    return { x: Math.round((stageW - pw) / 2), y: Math.round((stageH - ph) / 2), w: pw, h: ph };
}

/**
 * 面板里的内容区（相对面板左上角）：标题栏下面、页签下面，四周留 CONTENT_PAD（纯函数）
 */
export function contentRect(pw: number, ph: number, hasTabs: boolean): Rect {
    const top = TITLE_H + (hasTabs ? TAB_H : 0) + CONTENT_PAD / 2;
    return { x: CONTENT_PAD, y: top, w: Math.max(0, pw - CONTENT_PAD * 2), h: Math.max(0, ph - top - CONTENT_PAD) };
}

/** 页签宽度：平分标题栏下面的宽度，不超过 TAB_W_MAX（纯函数） */
export function tabWidth(pw: number, count: number): number {
    if (count <= 0) return 0;
    const avail = pw - CONTENT_PAD * 2 - TAB_GAP * (count - 1);
    return Math.max(0, Math.min(TAB_W_MAX, Math.floor(avail / count)));
}

export interface PanelOptions {
    /** 面板的键，暂停用（timeScale.pause(key)），例如 "bag" */
    key: string;
    title: string;
    /** 期望的宽高（像素）；屏幕放不下时缩小 */
    width: number;
    height: number;
    /** 页签文字；不传或空数组 = 没有页签 */
    tabs?: readonly string[];
}

interface Tab { view: Laya.Sprite; text: Laya.Text }

/** 当前开着的面板（Panel.anyOpen 用） */
const openSet = new Set<Panel>();

export class Panel {
    /** 还有没有开着的面板（组装根据此设 InputMap.blocked、TouchControls.suspended） */
    static get anyOpen(): boolean { return openSet.size > 0; }

    /** 最上层（最后打开）的面板；没有开着的返回 null（2.7b：Esc 先关最上层） */
    static get top(): Panel | null {
        let last: Panel | null = null;
        openSet.forEach(p => { last = p; });   // Set 按加入顺序遍历，open 时才加入，所以最后一个就是最后打开的
        return last;
    }

    /** 关掉最上层的面板（2.7b，菜单键）。没有开着的面板时什么都不做，返回 false */
    static closeTop(): boolean {
        const t = Panel.top;
        if (!t) return false;
        t.close();
        return true;
    }

    /** 舞台坐标 (x, y) 落在某个开着的面板本体上（不算遮罩）。2.7b：手机上点面板外侧的右上按钮才算切换 */
    static hitBody(x: number, y: number): boolean {
        let hit = false;
        openSet.forEach(p => {
            const r = p.rect;
            if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) hit = true;
        });
        return hit;
    }

    /** 关掉全部面板（2.7b，面板开着时按 M 先关面板再开地图）。返回关掉的个数 */
    static closeAll(): number {
        const list: Panel[] = [];
        openSet.forEach(p => list.push(p));
        for (let i = list.length - 1; i >= 0; i--) list[i].close();
        return list.length;
    }

    /** 打开时调用（组装根：暂停、挡输入） */
    onOpen: () => void = () => { };
    /** 关闭时调用（关闭按钮、点遮罩、close() 都会调） */
    onClose: () => void = () => { };
    /** 切换页签时调用（index 从 0 开始；open 时不调） */
    onTab: (index: number) => void = () => { };
    /** 布局变了（打开、舞台尺寸变化）时调用；参数是内容区的宽高（像素） */
    onLayout: (w: number, h: number) => void = () => { };

    readonly key: string;
    /** 内容区：2.7b 往这里加节点，坐标相对内容区左上角 */
    readonly content = new Laya.Sprite();

    private readonly root = new Laya.Sprite();
    private readonly mask = new Laya.Sprite();
    private readonly body = new Laya.Sprite();
    private readonly bg = new Laya.Sprite();
    private readonly balance = new Laya.Text();
    private readonly titleText = new Laya.Text();
    private readonly closeBtn = new Laya.Sprite();
    private readonly tabs: Tab[] = [];
    private readonly opts: PanelOptions;
    private _open = false;
    private _tab = 0;
    private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };
    private readonly offAssets: () => void;

    constructor(opts: PanelOptions, private readonly assets: UiAssets) {
        this.opts = opts;
        this.key = opts.key;
        const root = this.root;
        root.name = "panel_" + opts.key;
        root.visible = false;
        // 根节点要 mouseEnabled，Laya 的命中检测才会进入它的子节点（子节点在加入父节点之前设的 mouseEnabled 不会向上传播）
        root.mouseEnabled = true;
        // 遮罩：接收鼠标，点了就关面板
        this.mask.mouseEnabled = true;
        this.mask.on(Laya.Event.CLICK, this, this.close);
        root.addChild(this.mask);
        // 面板本体：接收鼠标（点在面板上不会落到遮罩），子节点在上面
        this.body.mouseEnabled = true;
        root.addChild(this.body);
        this.body.addChild(this.bg);
        const t = this.titleText;
        t.text = opts.title;
        t.fontSize = TITLE_FONT;
        t.bold = true;
        t.color = TEXT_COLOR.title;
        t.stroke = 3;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.valign = "middle";
        t.mouseEnabled = false;
        this.body.addChild(t);
        this.balance.align = "center";
        this.balance.valign = "middle";
        this.balance.color = TEXT_COLOR.title;
        this.balance.bold = true;
        this.balance.mouseEnabled = false;
        this.body.addChild(this.balance);
        (opts.tabs || []).forEach((label, i) => {
            const view = new Laya.Sprite();
            view.mouseEnabled = true;
            view.on(Laya.Event.CLICK, this, () => this.selectTab(i));
            const text = new Laya.Text();
            text.text = label;
            text.fontSize = TAB_FONT;
            text.color = TEXT_COLOR.body;
            text.align = "center";
            text.valign = "middle";
            text.mouseEnabled = false;
            view.addChild(text);
            this.body.addChild(view);
            this.tabs.push({ view, text });
        });
        this.content.mouseEnabled = true;
        this.body.addChild(this.content);
        this.closeBtn.mouseEnabled = true;
        this.closeBtn.on(Laya.Event.CLICK, this, this.close);
        this.body.addChild(this.closeBtn);
        Laya.stage.addChild(root);
        root.zOrder = UI_Z.panel;
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
        this.offAssets = assets.onChange(() => { if (this._open) this.paint(); });
    }

    set gold(value: number) { this.balance.text = String(Math.floor(value)); }

    private get guide() { return this.key === "help"; }
    private get satchel() { return this.key === "craft" || this.key === "home"; }

    private inner(r: Rect): Rect {
        if (this.guide || this.satchel) {
            const x = Math.round(r.w * (this.guide ? .077 : .11));
            const y = Math.round(r.h * (this.guide ? .18 : .28));
            return { x, y, w: r.w - 2 * x, h: Math.round(r.h * (this.guide ? .72 : .58)) };
        }
        return contentRect(r.w, r.h, this.tabs.length > 0);
    }

    get isOpen(): boolean { return this._open; }
    /** 当前页签（从 0 开始；没有页签时为 0） */
    get tab(): number { return this._tab; }
    /** 内容区的宽高（像素） */
    get contentWidth(): number { return this.inner(this.rect).w; }
    get contentHeight(): number { return this.inner(this.rect).h; }

    /** 内容区左上角的舞台坐标（像素；2.7b 的 tooltip 按它把舞台范围换算到内容区坐标） */
    get contentX(): number { return this.rect.x + this.inner(this.rect).x; }
    get contentY(): number { return this.rect.y + this.inner(this.rect).y; }

    set title(v: string) { this.titleText.text = v; }

    open() {
        if (this._open || this.root.destroyed) return;
        this._open = true;
        openSet.add(this);
        // 重新加到舞台末尾：同一 zOrder 里后开的面板在上面
        Laya.stage.addChild(this.root);
        this.root.zOrder = UI_Z.panel;
        this.root.visible = true;
        this.relayout();
        this.onOpen();
    }

    close() {
        if (!this._open) return;
        this._open = false;
        openSet.delete(this);
        this.root.visible = false;
        this.onClose();
    }

    toggle() {
        if (this._open) this.close();
        else this.open();
    }

    /** 切换页签（越界忽略）。和当前页签相同时不调 onTab */
    selectTab(i: number) {
        if (i < 0 || i >= this.tabs.length || i === this._tab) return;
        this._tab = i;
        this.paint();
        this.onTab(i);
    }

    destroy() {
        if (this._open) this.close();
        openSet.delete(this);
        this.offAssets();
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private relayout() {
        if (!this._open) return;
        const W = Laya.stage.width, H = Laya.stage.height;
        const r = this.rect = panelRect(W, H, this.opts.width, this.opts.height);
        this.mask.size(W, H);
        this.body.pos(r.x, r.y);
        this.body.size(r.w, r.h);
        this.titleText.size(r.w - CLOSE_SIZE * 2, TITLE_H);
        this.titleText.pos(CLOSE_SIZE, 0);
        this.closeBtn.size(CLOSE_SIZE, CLOSE_SIZE);
        this.closeBtn.pos(r.w - CLOSE_SIZE - (TITLE_H - CLOSE_SIZE) / 2, (TITLE_H - CLOSE_SIZE) / 2);
        const tw = tabWidth(r.w, this.tabs.length);
        this.tabs.forEach((t, i) => {
            t.view.pos(CONTENT_PAD + i * (tw + TAB_GAP), TITLE_H);
            t.view.size(tw, TAB_H);
            t.text.size(tw, TAB_H);
        });
        if (this.guide || this.satchel) {
            const sx = r.w / 835, sy = r.h / 471;
            this.titleText.pos((this.guide ? 108 : 88) * sx, 14 * sy);
            this.titleText.size(100 * sx, 48 * sy);
            this.titleText.fontSize = Math.min(34, Math.round(34 * sx));
            this.balance.pos(627 * sx, 37 * sy);
            this.balance.size(82 * sx, 33 * sy);
            this.balance.fontSize = Math.min(22, Math.round(18 * sx));
            this.closeBtn.pos((this.guide ? 790 : 773) * sx - CLOSE_SIZE / 2, (this.guide ? 37 : 51) * sy - CLOSE_SIZE / 2);
            const width = (this.guide ? 132 : 114) * sx;
            const height = Math.max(26, 39 * sy);
            this.tabs.forEach((t, i) => {
                t.view.pos((this.guide ? 240 : 120) * sx + i * width, (this.guide ? 33 : 74) * sy);
                t.view.size(width, height);
                t.text.size(width, height);
                t.text.fontSize = Math.min(21, Math.floor(width / (t.text.text.length + .5)));
                t.text.bold = true;
            });
        }
        const c = this.inner(r);
        this.content.pos(c.x, c.y);
        this.content.size(c.w, c.h);
        this.paint();
        this.onLayout(c.w, c.h);
    }

    /** 画背景、标题栏、关闭按钮、页签（皮肤没加载到时画纯色块） */
    private paint() {
        const W = Laya.stage.width, H = Laya.stage.height, r = this.rect;
        const mg = this.mask.graphics;
        mg.clear();
        mg.drawRect(0, 0, W, H, MASK_COLOR);
        this.mask.alpha = MASK_ALPHA;
        const g = this.bg.graphics;
        g.clear();
        const file = this.guide ? "guide" : this.satchel ? "satchel" : "";
        const url = "resources/ui/journey/" + file + ".png";
        const bg = file && this.assets.get(url);
        if (bg) {
            g.drawTexture(bg, 0, 0, r.w, r.h);
            if (this.guide && this.tab !== 2 && r.w >= 680) {
                const road = "resources/ui/journey/road.png";
                const art = this.assets.get(road);
                if (art) g.drawTexture(art, .545 * r.w, .2 * r.h, .38 * r.w, .61 * r.h);
                else this.assets.ensure(road);
            }
        } else {
            if (file) this.assets.ensure(url);
            paintSkin(g, this.assets, "panel_large", 0, 0, r.w, r.h, FALLBACK.panel, FALLBACK.panelLine);
            if (!file) paintSkin(g, this.assets, "title_bar", 0, 0, r.w, TITLE_H, FALLBACK.title, FALLBACK.panelLine);
            else {
                const c = this.inner(r);
                g.drawRect(c.x - 8, c.y - 5, c.w + 16, c.h + 10, "#ffe2b1");
            }
        }
        const cg = this.closeBtn.graphics;
        cg.clear();
        if (bg) this.closeBtn.hitArea = new Laya.Rectangle(0, 0, CLOSE_SIZE, CLOSE_SIZE);
        else if (this.assets.skin("btn_close")) paintSkin(cg, this.assets, "btn_close", 0, 0, CLOSE_SIZE, CLOSE_SIZE);
        else {
            // 退路：暗红方块 + 白色叉
            const s = CLOSE_SIZE, p = s * 0.3;
            cg.drawRect(0, 0, s, s, FALLBACK.close, FALLBACK.panelLine, 1);
            cg.drawLine(p, p, s - p, s - p, TEXT_COLOR.body, 3);
            cg.drawLine(s - p, p, p, s - p, TEXT_COLOR.body, 3);
        }
        this.paintTabs();
    }

    private paintTabs() {
        this.tabs.forEach((t, i) => {
            const on = i === this._tab;
            const g = t.view.graphics;
            g.clear();
            const w = t.view.width, h = t.view.height;
            if (on) paintSkin(g, this.assets, "tab_selected", 0, 0, w, h, FALLBACK.tabSelected, FALLBACK.panelLine);
            else paintSkin(g, this.assets, "tab_normal", 0, 0, w, h, FALLBACK.tab, null);
            t.text.color = on ? TEXT_COLOR.title : TEXT_COLOR.dim;
        });
    }
}
