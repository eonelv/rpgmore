/**
 * 物品格子（任务 2.7a）：格子背景（slot_bg 9 宫格）、图标、品质框、数量角标、选中高亮。
 *
 * 节点在构造时一次建好；set() 只改纹理、文字和可见性，不新建节点。背包面板（2.7b）用 SlotGrid 按格数一次建好全部格子，
 * 刷新时逐格 set()，不要每次刷新 new Slot。
 *
 * 显示的数据只有 SlotView（结构接口）：ui/ 不 import game/ 的 ItemInstance，由 2.7b 把装备、素材转成 SlotView。
 * 点击：格子接收鼠标，按下时调 onSelect(index)（由 SlotGrid 统一转发）。
 */
import type { Quality } from "../../data/Items";
import { UiAssets, paintSkin, paintTexture } from "./Assets";
import { FALLBACK, QUALITY_FRAME_SIZE, TEXT_COLOR, qualityFrame } from "./Skins";

/** 格子默认边长（像素，slot_bg 原图 64） */
export const SLOT_SIZE = 64;
/** 图标在格子里的边长占比（品质框中间透明区 48 / 64） */
const ICON_FRAC = 48 / 64;
/** 数量角标的字号（像素）、离右下角的距离 */
const COUNT_FONT = 14;
const COUNT_INSET = 4;
/** 选中高亮：描边颜色、线宽（像素） */
const SELECT_COLOR = "#ffe08a";
const SELECT_LINE = 3;
/** 图标缺失时的占位：品质色方块的透明度 */
const MISSING_ALPHA = 0.6;

/** 一个格子要显示的东西；null = 空格 */
export interface SlotView {
    /** 图标 URL（Skins.equipIcon / matIcon） */
    readonly icon: string;
    /** 品质；素材没有品质时传 null，不画品质框 */
    readonly quality: Quality | null;
    /** 数量角标；<= 1 不显示 */
    readonly count: number;
    /** 图标缺失时退路方块的颜色（一般用品质色） */
    readonly color?: string;
}

/** 数量角标的文字：<= 1 不显示（纯函数，测试用） */
export function countLabel(n: number): string {
    return n > 1 ? String(Math.floor(n)) : "";
}

export class Slot {
    readonly view = new Laya.Sprite();
    private readonly bg = new Laya.Sprite();
    private readonly icon = new Laya.Sprite();
    private readonly frame = new Laya.Sprite();
    private readonly sel = new Laya.Sprite();
    private readonly count = new Laya.Text();
    private data: SlotView | null = null;
    private _selected = false;
    private size = SLOT_SIZE;

    constructor(private readonly assets: UiAssets, size = SLOT_SIZE) {
        const v = this.view;
        v.mouseEnabled = true;
        for (const s of [this.bg, this.icon, this.frame, this.sel]) { s.mouseEnabled = false; v.addChild(s); }
        const c = this.count;
        c.fontSize = COUNT_FONT;
        c.color = TEXT_COLOR.body;
        c.stroke = 3;
        c.strokeColor = TEXT_COLOR.stroke;
        c.align = "right";
        c.mouseEnabled = false;
        v.addChild(c);
        this.resize(size);
    }

    get selected(): boolean { return this._selected; }
    get current(): SlotView | null { return this.data; }

    /** 改边长（像素）并重画 */
    resize(size: number) {
        this.size = size;
        this.view.size(size, size);
        this.count.size(size - COUNT_INSET * 2, COUNT_FONT + 2);
        this.count.pos(COUNT_INSET, size - COUNT_INSET - COUNT_FONT - 2);
        const g = this.bg.graphics;
        g.clear();
        paintSkin(g, this.assets, "slot_bg", 0, 0, size, size, FALLBACK.slot, FALLBACK.slotLine);
        this.paintSel();
        this.paintItem();
    }

    /** 显示 v（null = 空格） */
    set(v: SlotView | null) {
        const d = this.data;
        if (d === v || (d && v && d.icon === v.icon && d.quality === v.quality && d.count === v.count && d.color === v.color)) return;
        this.data = v;
        this.paintItem();
    }

    set selected(on: boolean) {
        if (on === this._selected) return;
        this._selected = on;
        this.paintSel();
    }

    /** 图片加载完以后重画（SlotGrid 监听 assets.onChange 统一调用） */
    repaint() {
        const g = this.bg.graphics;
        g.clear();
        paintSkin(g, this.assets, "slot_bg", 0, 0, this.size, this.size, FALLBACK.slot, FALLBACK.slotLine);
        this.paintItem();
    }

    private paintItem() {
        const d = this.data, s = this.size;
        const ig = this.icon.graphics, fg = this.frame.graphics;
        ig.clear();
        fg.clear();
        this.count.text = d ? countLabel(d.count) : "";
        if (!d) return;
        const is = Math.round(s * ICON_FRAC), io = Math.round((s - is) / 2);
        if (!paintTexture(ig, this.assets, d.icon, io, io, is, is)) {
            this.assets.ensure(d.icon);
            ig.drawRect(io, io, is, is, d.color || FALLBACK.slotLine);
            this.icon.alpha = MISSING_ALPHA;
        } else this.icon.alpha = 1;
        if (d.quality) {
            const fs = Math.round(s * QUALITY_FRAME_SIZE / SLOT_SIZE);
            const fo = Math.round((s - fs) / 2);
            if (!paintTexture(fg, this.assets, qualityFrame(d.quality), fo, fo, fs, fs) && d.color)
                fg.drawRect(fo + 1, fo + 1, fs - 2, fs - 2, null, d.color, 2);
        }
    }

    private paintSel() {
        const g = this.sel.graphics;
        g.clear();
        if (this._selected) g.drawRect(1, 1, this.size - 2, this.size - 2, null, SELECT_COLOR, SELECT_LINE);
    }
}

/**
 * 一组固定数量的格子（背包 60 格、装备栏 4 格）。构造时按 count 一次建好，之后不再 new。
 * 按 cols 列排开，格子间隔 gap。setItems 逐格 set，多出的格子显示为空。
 */
export class SlotGrid {
    readonly view = new Laya.Sprite();
    readonly slots: Slot[] = [];
    /** 点了第 index 格 */
    onSelect: (index: number) => void = () => { };
    private _selected = -1;
    private readonly offAssets: () => void;

    constructor(private readonly assets: UiAssets, count: number, private cols: number, private slotSize = SLOT_SIZE, private gap = 6) {
        this.view.mouseEnabled = true;
        for (let i = 0; i < count; i++) {
            const s = new Slot(assets, slotSize);
            s.view.on(Laya.Event.MOUSE_DOWN, this, () => this.select(i));
            this.view.addChild(s.view);
            this.slots.push(s);
        }
        this.layout();
        this.offAssets = assets.onChange(() => { for (const s of this.slots) s.repaint(); });
    }

    get selected(): number { return this._selected; }

    /** 整组的宽高（像素） */
    get width(): number { return gridSize(this.slots.length, this.cols, this.slotSize, this.gap).w; }
    get height(): number { return gridSize(this.slots.length, this.cols, this.slotSize, this.gap).h; }

    /** 改列数和格子大小（面板宽度变化时） */
    relayout(cols: number, slotSize: number, gap = this.gap) {
        this.cols = cols; this.slotSize = slotSize; this.gap = gap;
        for (const s of this.slots) s.resize(slotSize);
        this.layout();
    }

    /** 按顺序显示 items；items 比格子少时后面的格子为空，多的忽略 */
    setItems(items: readonly (SlotView | null)[]) {
        for (let i = 0; i < this.slots.length; i++) this.slots[i].set(i < items.length ? items[i] : null);
    }

    /** 选中第 i 格（-1 = 取消选中）并调 onSelect */
    select(i: number) {
        if (i >= this.slots.length) return;
        if (this._selected >= 0) this.slots[this._selected].selected = false;
        this._selected = i;
        if (i >= 0) this.slots[i].selected = true;
        this.onSelect(i);
    }

    destroy() {
        this.offAssets();
        this.view.destroy(true);
    }

    private layout() {
        this.slots.forEach((s, i) => {
            const p = gridPos(i, this.cols, this.slotSize, this.gap);
            s.view.pos(p.x, p.y);
        });
        const sz = gridSize(this.slots.length, this.cols, this.slotSize, this.gap);
        this.view.size(sz.w, sz.h);
    }
}

/** 第 i 格的左上角（纯函数） */
export function gridPos(i: number, cols: number, size: number, gap: number): { x: number; y: number } {
    const c = Math.max(1, cols);
    return { x: (i % c) * (size + gap), y: Math.floor(i / c) * (size + gap) };
}

/** count 格排成 cols 列的总宽高（纯函数） */
export function gridSize(count: number, cols: number, size: number, gap: number): { w: number; h: number } {
    if (count <= 0) return { w: 0, h: 0 };
    const c = Math.max(1, Math.min(cols, count)), rows = Math.ceil(count / Math.max(1, cols));
    return { w: c * size + (c - 1) * gap, h: rows * size + (rows - 1) * gap };
}

/** 给定宽度最多能排几列（至少 1 列；纯函数，2.7b 按内容区宽度选列数） */
export function colsFor(width: number, size: number, gap: number): number {
    return Math.max(1, Math.floor((width + gap) / (size + gap)));
}
