/**
 * 背包面板（任务 2.7b，设计 19 §4）：装备格 60 个（按部位、品质筛选）、装备详情（装备按钮）、素材袋、金币、装备对比 tooltip。
 *
 * 用法（组装根，见 docs/进度/2.7b.md"集成说明"）：
 *   const bag = new InventoryPanel({ assets, inv: inventory, rules, gold: wallet, touch: !!touchControls });
 *   bag.panel.onOpen / onClose = 暂停和挡输入（2.7a 的约定，本类不覆盖它们）
 *   input.bind("bag", this, () => bag.toggle());
 *   每帧 bag.update(dt)（真实 dt，长按计时；面板关着时直接返回）
 *   装备栏变化（Inventory.onEquipChanged）后 bag.refresh()（关着时直接返回）
 *
 * 交互：
 * - 点格子（按下）选中，右侧（窄屏在下方）显示详情和"装备"按钮；饰品显示"装到饰品 1""装到饰品 2"两个按钮。
 *   详情在装备本身的属性下面接"和身上的对比"（detailCompareLines，规则和 tooltip 一样），选中就能看出比身上的好还是差。
 *   详情放不下时按行滚动（DetailView：拖动或滚轮），按钮固定在底部。
 * - 电脑上鼠标悬停在格子上弹出对比 tooltip，移开消失；手机上长按 LONG_PRESS_TIME 秒弹出，松手消失。
 * - 同一时间只开一个面板：open() 先关掉其他面板（背包和角色面板一样大、叠在一起时下面那个完全看不见）。
 * - 打开时如果背包读档有修正（Inventory.loadWarnings，#90），面板顶部显示一行简短提示（每次读档只提示一次），详情打到控制台。
 *
 * 只读数据走 PanelData 的结构接口（不 import game/）。节点在构造时建好，refresh 只改内容。
 */
import { Panel } from "../kit/Panel";
import { UiAssets } from "../kit/Assets";
import { SLOT_SIZE, SlotGrid, Slot, colsFor } from "../kit/Slot";
import { TEXT_COLOR } from "../kit/Skins";
import { MATERIALS } from "../../data/Materials";
import {
    InventoryView, ItemRules, LoadNotice, PANEL_COLOR, PanelItem, QUALITY_FILTERS, QualityFilter, SLOT_FILTERS, SlotFilter,
    bagCountLabel, detailActions, filterSort, goldLabel, itemLines, itemSlotView, materialLabel, materialRows, materialSlotView,
    nextFilter, qualityFilterLabel, runAction, slotFilterLabel, itemName, EQUIP_SLOT_NAMES,
} from "./PanelData";
import { compareLines, detailCompareLines } from "./Compare";
import { Button, DETAIL_MIN_H, DetailView, LongPress, TOOLTIP_MAX_LINES, Tooltip, styleText } from "./Widgets";

// ───────────────────────── 布局常量（像素） ─────────────────────────

/** 面板期望的宽高（屏幕放不下时 Panel 缩小）。宽 1000：横屏舞台 1334 下 60 格按 64 像素排成 10 × 6，右边放详情 */
export const BAG_PANEL_W = 1000;
export const BAG_PANEL_H = 640;
/** 内容区宽度不小于这个值时，详情放在格子右边；否则放在格子下面 */
export const WIDE_MIN = 560;
/** 顶部一行（筛选按钮、格数、金币）的高度、按钮宽度上限 */
export const BAR_H = 30;
const FILTER_W_MAX = 120;
/** 读档修正提示占的高度 */
export const NOTICE_H = 22;
/** 各块之间的间隔 */
export const GAP = 8;
/** 宽屏时详情框的宽度 */
export const DETAIL_W = 240;
/** 背包详情框最多显示的行数：装备本身（名字、品质行、主属性 2、数值词条 2、玩法词条 1）+ 对比标题 1 + 对比两段（同 tooltip） */
export const BAG_DETAIL_LINES = 8 + 1 + TOOLTIP_MAX_LINES;
/** 窄屏时详情框比 DETAIL_MIN_H 多要的高度（2 行 × 19 像素，放对比段；竖屏格子边长约少 1~2 像素） */
export const BAG_DETAIL_EXTRA = 38;
/** 格子最小边长（再小手指点不准） */
export const SLOT_MIN = 24;
/** 素材行：图标边长、行高、宽屏时每行两列 */
const MAT_ICON = 40;
const MAT_ROW_H = 48;
const MAT_COL_W = 260;
const BAR_FONT = 15;

// ───────────────────────── 布局（纯函数） ─────────────────────────

/** 格子网格的排法 */
export interface GridFit { cols: number; size: number; gap: number; w: number; h: number }

/**
 * n 个格子放进 w × h：从 SLOT_SIZE（64）往下找最大的边长，使排出来的高度不超过 h。
 * 边长 ≥ 40 时间隔 6，否则 4。都放不下时用 SLOT_MIN
 */
export function fitGrid(n: number, w: number, h: number): GridFit {
    let last: GridFit = null;
    for (let s = SLOT_SIZE; s >= SLOT_MIN; s--) {
        const gap = s >= 40 ? 6 : 4;
        const cols = Math.max(1, Math.min(n, colsFor(w, s, gap)));
        const rows = Math.ceil(n / cols);
        const gh = rows * (s + gap) - gap, gw = cols * (s + gap) - gap;
        last = { cols, size: s, gap, w: gw, h: gh };
        if (gh <= h) return last;
    }
    return last;
}

/** 背包"装备"页的布局（相对内容区左上角） */
export interface BagLayout {
    wide: boolean;
    /** 读档提示行的 y（没有提示时 -1） */
    noticeY: number;
    gridX: number; gridY: number;
    grid: GridFit;
    detailX: number; detailY: number; detailW: number; detailH: number;
    /** 筛选按钮宽度 */
    filterW: number;
}

/**
 * 内容区 w × h 里怎么排（纯函数，tools/test/panels.test.ts 测）：
 *   顶部一行 BAR_H（筛选按钮、格数和金币）；有读档提示时下面再一行 NOTICE_H；
 *   宽屏：格子在左，详情在右（宽 DETAIL_W）；窄屏：格子在上，详情在下（至少 DETAIL_MIN_H + BAG_DETAIL_EXTRA，
 *   格子排完剩下的高度也给详情）。详情还放不下的内容由 DetailView 滚动。
 */
export function bagLayout(w: number, h: number, notice: boolean, n = 60): BagLayout {
    const wide = w >= WIDE_MIN;
    const noticeY = notice ? BAR_H + GAP / 2 : -1;
    const top = BAR_H + GAP + (notice ? NOTICE_H : 0);
    const filterW = Math.max(0, Math.min(FILTER_W_MAX, Math.floor((w - GAP * 2) / 3)));
    if (wide) {
        const gw = w - DETAIL_W - GAP * 2;
        const grid = fitGrid(n, gw, h - top);
        return { wide, noticeY, gridX: 0, gridY: top, grid, detailX: w - DETAIL_W, detailY: top, detailW: DETAIL_W, detailH: Math.max(0, h - top), filterW };
    }
    const want = Math.min(DETAIL_MIN_H + BAG_DETAIL_EXTRA, Math.max(0, h - top - GAP));
    const grid = fitGrid(n, w, h - top - want - GAP);
    // 格子排完剩下的都给详情（格子用最小边长还放不下时退回 want，和原来一样贴底）
    const dh = Math.max(want, h - top - grid.h - GAP);
    return { wide, noticeY, gridX: 0, gridY: top, grid, detailX: 0, detailY: h - dh, detailW: w, detailH: dh, filterW };
}

// ───────────────────────── 面板 ─────────────────────────

/** 背包面板需要的东西 */
export interface InventoryPanelDeps {
    assets: UiAssets;
    inv: InventoryView;
    rules: ItemRules;
    /** 金币（game/items/Wallet 满足） */
    gold: { readonly gold: number };
    /** 手机（触屏控件存在）：长按弹出对比；否则鼠标悬停弹出 */
    touch: boolean;
}

interface MatRow { slot: Slot; text: Laya.Text }

export class InventoryPanel {
    readonly panel: Panel;
    readonly grid: SlotGrid;
    readonly detail: DetailView;
    readonly tooltip: Tooltip;
    readonly slotFilterBtn: Button;
    readonly qualityFilterBtn: Button;

    private readonly d: InventoryPanelDeps;
    private readonly equipPage = new Laya.Sprite();
    private readonly matPage = new Laya.Sprite();
    private readonly barText = new Laya.Text();
    private readonly noticeText = new Laya.Text();
    private readonly matEmpty = new Laya.Text();
    private readonly matRows: MatRow[] = [];
    private readonly matIds: string[] = Object.keys(MATERIALS);
    private readonly loadNotice = new LoadNotice();
    private readonly press = new LongPress();
    private slotF: SlotFilter = "all";
    private qualF: QualityFilter = "all";
    /** 当前显示的装备（筛选、排序后） */
    private list: PanelItem[] = [];
    /** 选中的装备 uid；没有为 -1 */
    private selUid = -1;
    /** 详情框的状态行（操作结果） */
    private status = "";
    /** 本次打开要显示的读档提示（空 = 没有） */
    private notice = "";
    /** 悬停或长按中的格子（tooltip 显示的是它）；没有为 -1 */
    private tipIndex = -1;
    private w = 0;
    private h = 0;
    private readonly offAssets: () => void;

    constructor(deps: InventoryPanelDeps) {
        this.d = deps;
        const p = this.panel = new Panel({ key: "bag", title: "背包", width: BAG_PANEL_W, height: BAG_PANEL_H, tabs: ["装备", "素材"] }, deps.assets);
        const c = p.content;
        for (const page of [this.equipPage, this.matPage]) { page.mouseEnabled = true; c.addChild(page); }

        // 顶部一行
        this.slotFilterBtn = new Button(deps.assets, slotFilterLabel("all"), FILTER_W_MAX, BAR_H);
        this.slotFilterBtn.onClick = () => { this.slotF = nextFilter(SLOT_FILTERS, this.slotF); this.hideTip(); this.refresh(); };
        this.qualityFilterBtn = new Button(deps.assets, qualityFilterLabel("all"), FILTER_W_MAX, BAR_H);
        this.qualityFilterBtn.onClick = () => { this.qualF = nextFilter(QUALITY_FILTERS, this.qualF); this.hideTip(); this.refresh(); };
        this.equipPage.addChild(this.slotFilterBtn.view);
        this.equipPage.addChild(this.qualityFilterBtn.view);
        styleText(this.barText, BAR_FONT, TEXT_COLOR.body);
        this.barText.align = "right";
        this.barText.valign = "middle";
        c.addChild(this.barText);
        styleText(this.noticeText, BAR_FONT - 1, PANEL_COLOR.warn);
        c.addChild(this.noticeText);

        // 装备格
        const g = this.grid = new SlotGrid(deps.assets, deps.inv.capacity, 10, SLOT_SIZE, 6);
        g.onSelect = i => this.pick(i);
        g.slots.forEach((s, i) => {
            s.view.on(Laya.Event.MOUSE_OVER, this, () => { if (!this.d.touch) this.showTip(i); });
            s.view.on(Laya.Event.MOUSE_OUT, this, () => this.onSlotOut(i));
            s.view.on(Laya.Event.MOUSE_DOWN, this, () => { if (this.d.touch) this.press.down(i); });
        });
        this.equipPage.addChild(g.view);
        const det = this.detail = new DetailView(deps.assets, BAG_DETAIL_LINES);
        det.onAction = i => this.act(i);
        this.equipPage.addChild(det.view);

        // 素材袋：素材表有几种就建几行
        styleText(this.matEmpty, BAR_FONT, PANEL_COLOR.dim);
        this.matEmpty.text = "素材袋是空的";
        this.matPage.addChild(this.matEmpty);
        for (let i = 0; i < this.matIds.length; i++) {
            const slot = new Slot(deps.assets, MAT_ICON);
            slot.view.mouseEnabled = false;
            const text = new Laya.Text();
            styleText(text, BAR_FONT, TEXT_COLOR.body);
            text.valign = "middle";
            this.matPage.addChild(slot.view);
            this.matPage.addChild(text);
            this.matRows.push({ slot, text });
        }

        // tooltip 在最上面
        this.tooltip = new Tooltip(deps.assets);
        c.addChild(this.tooltip.view);

        p.onLayout = (w, h) => this.layout(w, h);
        p.onTab = () => { this.hideTip(); this.press.up(); this.showPage(); this.refresh(); };
        // 手机：手指在哪里抬起都结束长按（抬起时可能已经移出格子）
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onStageUp);
        this.offAssets = deps.assets.onChange(() => { if (this.panel.isOpen) this.repaint(); });
        this.showPage();
    }

    get isOpen(): boolean { return this.panel.isOpen; }
    /** 当前筛选（测试用） */
    get filters(): { slot: SlotFilter; quality: QualityFilter } { return { slot: this.slotF, quality: this.qualF }; }
    /** 当前显示的装备（测试用） */
    get shown(): readonly PanelItem[] { return this.list; }
    /** 选中的装备 uid（-1 = 没有） */
    get selected(): number { return this.selUid; }
    /** 顶部的读档提示（空 = 没有） */
    get noticeShown(): string { return this.notice; }

    /** 打开：先关掉其他面板，查读档提示，再打开并刷新 */
    open() {
        if (this.panel.isOpen) return;
        Panel.closeAll();
        this.notice = this.loadNotice.check(this.d.inv.loadWarnings) || "";
        this.status = "";
        this.hideTip();
        this.press.up();
        this.panel.open();   // open 里会调 onLayout → layout → refresh
    }

    close() {
        this.hideTip();
        this.press.up();
        this.panel.close();
    }

    toggle() {
        if (this.panel.isOpen) this.close();
        else this.open();
    }

    /** 每帧调用（真实 dt）：长按计时。面板关着时直接返回 */
    update(dt: number) {
        if (!this.panel.isOpen) return;
        const i = this.press.update(dt);
        if (i >= 0) this.showTip(i);
    }

    /** 重新读背包数据并重画（装备变化后调用；面板关着时直接返回） */
    refresh() {
        if (!this.panel.isOpen) return;
        const inv = this.d.inv;
        this.barText.text = `${bagCountLabel(inv.items.length, inv.capacity)}   ${goldLabel(this.d.gold.gold)}`;
        this.noticeText.text = this.notice;
        this.noticeText.visible = !!this.notice;
        if (this.panel.tab === 0) this.refreshEquip();
        else this.refreshMats();
    }

    destroy() {
        this.offAssets();
        Laya.stage.offAllCaller(this);
        this.grid.destroy();
        this.panel.destroy();
    }

    // ── 装备页 ──

    private refreshEquip() {
        this.slotFilterBtn.label = slotFilterLabel(this.slotF);
        this.qualityFilterBtn.label = qualityFilterLabel(this.qualF);
        const list = this.list = filterSort(this.d.inv.items, this.slotF, this.qualF);
        this.grid.setItems(list.map(itemSlotView));
        let sel: PanelItem | null = null;
        for (let i = 0; i < this.grid.slots.length; i++) {
            const on = i < list.length && list[i].uid === this.selUid;
            this.grid.slots[i].selected = on;
            if (on) sel = list[i];
        }
        if (!sel) this.selUid = -1;
        if (sel) {
            const acts = detailActions(sel, null);
            const lines = itemLines(sel, this.d.rules).concat(detailCompareLines(sel, this.d.inv, this.d.rules));
            this.detail.set(lines, acts.map(a => a.label), this.status);
        } else this.detail.set([{ text: "点格子查看装备", color: PANEL_COLOR.dim }], [], this.status);
        // 悬停中的格子内容变了（装备后），tooltip 跟着更新
        if (this.tipIndex >= 0) this.showTip(this.tipIndex);
    }

    /** 点了第 i 格（按下） */
    private pick(i: number) {
        const it = i >= 0 && i < this.list.length ? this.list[i] : null;
        this.selUid = it ? it.uid : -1;
        this.status = "";
        this.refresh();
    }

    /** 详情框第 i 个按钮 */
    private act(i: number) {
        const it = this.selectedItem();
        if (!it) return;
        const a = detailActions(it, null)[i];
        if (!a) return;
        const err = runAction(this.d.inv, it, a);
        this.status = err ? err : `已装备到${EQUIP_SLOT_NAMES[a.slot]}：${itemName(it)}`;
        if (!err) this.selUid = -1;
        this.refresh();
    }

    private selectedItem(): PanelItem | null {
        for (const it of this.list) if (it.uid === this.selUid) return it;
        return null;
    }

    // ── 对比 tooltip ──

    private showTip(i: number) {
        const it = i >= 0 && i < this.list.length ? this.list[i] : null;
        if (!it || !this.panel.isOpen || this.panel.tab !== 0) { this.hideTip(); return; }
        this.tipIndex = i;
        const s = this.grid.slots[i].view, g = this.grid.view, p = this.panel;
        const ox = p.contentX, oy = p.contentY;
        const ax = ox + this.equipPage.x + g.x + s.x, ay = oy + this.equipPage.y + g.y + s.y;
        this.tooltip.show(compareLines(it, this.d.inv, this.d.rules), ax, ay, s.width, s.height, ox, oy);
    }

    private hideTip() {
        this.tipIndex = -1;
        this.tooltip.hide();
    }

    private onSlotOut(i: number) {
        if (this.d.touch) this.press.up();
        if (this.tipIndex === i) this.hideTip();
    }

    private onStageUp() {
        if (!this.d.touch) return;
        if (this.press.up()) this.hideTip();
    }

    // ── 素材页 ──

    private refreshMats() {
        const rows = materialRows(this.d.inv);
        const wide = this.w >= WIDE_MIN;
        const cols = wide ? Math.max(1, Math.floor(this.w / MAT_COL_W)) : 1;
        const colW = Math.floor(this.w / cols);
        const top = BAR_H + GAP + (this.notice ? NOTICE_H : 0);
        this.matEmpty.visible = rows.length === 0;
        this.matEmpty.pos(0, top);
        for (let i = 0; i < this.matRows.length; i++) {
            const r = this.matRows[i], m = rows[i];
            r.slot.view.visible = r.text.visible = !!m;
            if (!m) continue;
            const x = (i % cols) * colW, y = top + Math.floor(i / cols) * MAT_ROW_H;
            r.slot.set(materialSlotView({ ...m, count: 1 }));
            r.slot.view.pos(x, y);
            r.text.text = materialLabel(m);
            r.text.color = m.full ? PANEL_COLOR.warn : TEXT_COLOR.body;
            r.text.size(colW - MAT_ICON - GAP * 2, MAT_ICON);
            r.text.pos(x + MAT_ICON + GAP, y);
        }
    }

    /** 素材页的行文字（测试用） */
    get materialTexts(): string[] {
        return this.matRows.filter(r => r.text.visible).map(r => r.text.text);
    }

    // ── 布局 ──

    private showPage() {
        const t = this.panel.tab;
        this.equipPage.visible = t === 0;
        this.matPage.visible = t === 1;
        this.slotFilterBtn.view.visible = this.qualityFilterBtn.view.visible = t === 0;
    }

    private layout(w: number, h: number) {
        this.w = w; this.h = h;
        const L = bagLayout(w, h, !!this.notice, this.grid.slots.length);
        this.slotFilterBtn.resize(L.filterW, BAR_H);
        this.qualityFilterBtn.resize(L.filterW, BAR_H);
        this.slotFilterBtn.view.pos(0, 0);
        this.qualityFilterBtn.view.pos(L.filterW + GAP, 0);
        const bx = L.filterW * 2 + GAP * 2;
        this.barText.size(Math.max(0, w - bx), BAR_H);
        this.barText.pos(bx, 0);
        this.noticeText.size(w, NOTICE_H);
        this.noticeText.pos(0, Math.max(0, L.noticeY));
        this.grid.relayout(L.grid.cols, L.grid.size, L.grid.gap);
        this.grid.view.pos(L.gridX, L.gridY);
        this.detail.view.pos(L.detailX, L.detailY);
        this.detail.resize(L.detailW, L.detailH);
        this.showPage();
        this.hideTip();
        this.refresh();
    }

    private repaint() {
        this.slotFilterBtn.paint();
        this.qualityFilterBtn.paint();
        this.detail.resize(this.detail.view.width, this.detail.view.height);
        for (const r of this.matRows) r.slot.repaint();
    }
}
