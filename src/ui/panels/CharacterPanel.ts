/**
 * 角色面板（任务 2.7b，设计 19 §4）：4 个装备栏、属性列表（设计 02 §2）、世界能力图标墙。
 *
 * 用法（组装根，见 docs/进度/2.7b.md"集成说明"）：
 *   const ch = new CharacterPanel({ assets, inv: inventory, stats: () => playerStatsNow(), level: () => progression.level,
 *       rules, abilities: null });
 *   ch.panel.onOpen / onClose = 暂停和挡输入；input.bind("character", this, () => ch.toggle());
 *   装备栏变化、升级后 ch.refresh()（关着时直接返回）
 *
 * 三个页签：装备（装备栏 + 详情，宽屏时右边加属性列表）、属性、世界能力（2.7b 第 1 次复核：竖屏一页放不下）。
 * 交互：点装备栏的格子选中，详情框显示这件装备和"卸下"按钮（背包满时卸下失败，状态行写原因）。
 * 属性列表的数值来自注入的 stats()（= recalc(等级, 装备)），格式见 PanelData.statLines。
 * 能力墙：阶段 2 没有能力系统（abilities 传 null），显示 13 个剪影和"获得地点：？"。
 * 同一时间只开一个面板：open() 先关掉其他面板。
 */
import { Panel } from "../kit/Panel";
import { UiAssets, paintSkin } from "../kit/Assets";
import { SLOT_SIZE, SlotGrid } from "../kit/Slot";
import { FALLBACK, TEXT_COLOR } from "../kit/Skins";
import {
    AbilitiesView, EQUIP_SLOT_IDS, EQUIP_SLOT_NAMES, EquipSlotId, InventoryView, ItemRules, PANEL_COLOR, PanelStats, STAT_ROWS,
    ABILITY_PLACEHOLDER_COUNT, abilityCells, detailActions, itemLines, itemName, itemSlotView, runAction, statLines,
} from "./PanelData";
import { DETAIL_MIN_H, DetailView, TextList, styleText } from "./Widgets";

// ───────────────────────── 布局常量（像素） ─────────────────────────

export const CHAR_PANEL_W = 1000;
export const CHAR_PANEL_H = 640;
/** 装备页左栏（装备栏 + 详情）宽度；内容区比 CHAR_WIDE_MIN 窄时详情占满宽度，右边不放属性列表 */
const LEFT_W = 300;
export const CHAR_WIDE_MIN = 560;
const GAP = 8;
/** 装备栏格子下面的槽名高度 */
const SLOT_LABEL_H = 20;
/** 属性列表：字号、行高 */
const STAT_FONT = 16;
const STAT_LINE_H = 22;
/** 小标题字号、高度 */
const HEAD_FONT = 16;
const HEAD_H = 24;
/** 能力墙：每格宽度（放得下"获得地点：？" 6 个 11 像素的字）、图标边长、说明高度、间隔 */
const ABILITY_CELL_W = 72;
const ABILITY_ICON = 44;
const ABILITY_CAPTION_H = 16;
const ABILITY_GAP = 8;
const ABILITY_FONT = 11;
/** 剪影的颜色和透明度 */
const SILHOUETTE = "#3a434d";
const SILHOUETTE_ALPHA = 0.7;
/** 能力墙最多几格（设计 05 §2 共 13 项，留余量） */
const ABILITY_MAX = 16;

// ───────────────────────── 布局（纯函数） ─────────────────────────

/**
 * 三个页签（2.7b 第 1 次复核：竖屏内容区只有 282~358 × 526，一页放不下）：
 *   0 装备：装备栏 4 格 + 详情；宽屏时右边再放属性列表（换装、卸下时直接看到变化）。
 *   1 属性：属性列表。
 *   2 世界能力：能力图标墙，按宽度换行。
 */
export const CHAR_TABS: readonly string[] = ["装备", "属性", "世界能力"];

/** 一个矩形（相对内容区左上角，像素） */
export interface Box { x: number; y: number; w: number; h: number }

export interface CharLayout {
    wide: boolean;
    slotSize: number;
    /** 页签 0：装备栏（含槽名）、详情；宽屏时的属性列表（窄屏为 null） */
    slots: Box;
    detail: Box;
    sideStats: Box | null;
    /** 页签 1：属性列表 */
    stats: Box;
    /** 页签 2：能力墙（n 格全部的范围）和列数 */
    wall: Box;
    wallCols: number;
}

/** 属性列表的高度（像素，不含小标题） */
export const STATS_H = STAT_ROWS.length * STAT_LINE_H;
/** 属性列表的宽度（最长一行"灵息上限  100（未生效）"约 14 个 16 像素的字） */
export const STATS_W = 230;

/** 能力墙 n 格排成 cols 列的宽高（像素，不含小标题） */
export function wallSize(n: number, cols: number): { w: number; h: number } {
    if (n <= 0) return { w: 0, h: 0 };
    const c = Math.max(1, Math.min(cols, n)), rows = Math.ceil(n / Math.max(1, cols));
    return { w: c * (ABILITY_CELL_W + ABILITY_GAP) - ABILITY_GAP, h: rows * (ABILITY_ICON + ABILITY_CAPTION_H + ABILITY_GAP) - ABILITY_GAP };
}

/** 能力墙第 i 格的左上角（相对能力墙） */
export function wallPos(i: number, cols: number): { x: number; y: number } {
    const c = Math.max(1, cols);
    return { x: (i % c) * (ABILITY_CELL_W + ABILITY_GAP), y: Math.floor(i / c) * (ABILITY_ICON + ABILITY_CAPTION_H + ABILITY_GAP) };
}

/**
 * 内容区 w × h 里怎么排（纯函数，tools/test/panels.test.ts 在 375×667、1080×2340、1334×750 三种舞台下检查都在内容区里）。
 * 每页顶上一行小标题（HEAD_H）。n = 能力墙格数（abilityCells 的长度）
 */
export function charLayout(w: number, h: number, n: number = ABILITY_PLACEHOLDER_COUNT): CharLayout {
    const wide = w >= CHAR_WIDE_MIN;
    const leftW = wide ? LEFT_W : w;
    const slotSize = Math.max(32, Math.min(SLOT_SIZE, Math.floor((leftW - GAP * 3) / 4)));
    const slots: Box = { x: 0, y: HEAD_H, w: slotSize * 4 + GAP * 3, h: slotSize + SLOT_LABEL_H };
    const dy = slots.y + slots.h + GAP;
    const dh = Math.max(0, h - dy);
    const detail: Box = { x: 0, y: dy, w: leftW, h: wide ? dh : Math.min(DETAIL_MIN_H, dh) };
    const sx = LEFT_W + GAP * 2;
    const sideStats: Box | null = wide ? { x: sx, y: HEAD_H, w: Math.min(STATS_W, w - sx), h: STATS_H } : null;
    const stats: Box = { x: 0, y: HEAD_H, w: Math.min(STATS_W, w), h: STATS_H };
    const wallCols = Math.max(1, Math.floor((w + ABILITY_GAP) / (ABILITY_CELL_W + ABILITY_GAP)));
    const ws = wallSize(n, wallCols);
    return { wide, slotSize, slots, detail, sideStats, stats, wall: { x: 0, y: HEAD_H, w: ws.w, h: ws.h }, wallCols };
}

// ───────────────────────── 面板 ─────────────────────────

export interface CharacterPanelDeps {
    assets: UiAssets;
    inv: InventoryView;
    rules: ItemRules;
    /** 主角当前属性（= recalc(等级, 装备)，组装根的 playerStatsNow） */
    stats: () => PanelStats;
    /** 主角等级（标题显示） */
    level: () => number;
    /** 世界能力（阶段 2 传 null） */
    abilities: AbilitiesView | null;
}

interface AbilityNode { view: Laya.Sprite; icon: Laya.Text; caption: Laya.Text }

export class CharacterPanel {
    readonly panel: Panel;
    readonly slots: SlotGrid;
    readonly detail: DetailView;

    private readonly d: CharacterPanelDeps;
    /** 三个页签的根节点 */
    private readonly pages: Laya.Sprite[] = [];
    private readonly slotLabels: Laya.Text[] = [];
    private readonly headEquip = new Laya.Text();
    private readonly headSide = new Laya.Text();
    private readonly headStats = new Laya.Text();
    private readonly headWall = new Laya.Text();
    /** 装备页右边的属性列表（只有宽屏显示） */
    private readonly sideStats = new TextList(STAT_ROWS.length, STAT_FONT, STAT_LINE_H);
    /** 属性页的属性列表 */
    private readonly stats = new TextList(STAT_ROWS.length, STAT_FONT, STAT_LINE_H);
    private readonly wall = new Laya.Sprite();
    private readonly abilities: AbilityNode[] = [];
    private selSlot: EquipSlotId | null = null;
    private status = "";
    private L: CharLayout = null;
    private readonly offAssets: () => void;

    constructor(deps: CharacterPanelDeps) {
        this.d = deps;
        const p = this.panel = new Panel({ key: "character", title: "角色", width: CHAR_PANEL_W, height: CHAR_PANEL_H, tabs: CHAR_TABS }, deps.assets);
        const c = p.content;
        for (let i = 0; i < CHAR_TABS.length; i++) {
            const page = new Laya.Sprite();
            page.mouseEnabled = true;
            c.addChild(page);
            this.pages.push(page);
        }
        const [equipPage, statsPage, wallPage] = this.pages;
        const heads: [Laya.Text, string, Laya.Sprite][] = [
            [this.headEquip, "装备", equipPage], [this.headSide, "属性", equipPage],
            [this.headStats, "属性", statsPage], [this.headWall, "世界能力", wallPage],
        ];
        for (const [t, label, page] of heads) {
            styleText(t, HEAD_FONT, TEXT_COLOR.title);
            t.text = label;
            page.addChild(t);
        }
        const g = this.slots = new SlotGrid(deps.assets, EQUIP_SLOT_IDS.length, EQUIP_SLOT_IDS.length, SLOT_SIZE, GAP);
        g.onSelect = i => this.pick(i);
        equipPage.addChild(g.view);
        for (const s of EQUIP_SLOT_IDS) {
            const t = new Laya.Text();
            styleText(t, 13, PANEL_COLOR.dim);
            t.align = "center";
            t.text = EQUIP_SLOT_NAMES[s];
            equipPage.addChild(t);
            this.slotLabels.push(t);
        }
        const det = this.detail = new DetailView(deps.assets);
        det.onAction = () => this.act();
        equipPage.addChild(det.view);
        equipPage.addChild(this.sideStats.view);
        statsPage.addChild(this.stats.view);
        this.wall.mouseEnabled = false;
        wallPage.addChild(this.wall);
        for (let i = 0; i < ABILITY_MAX; i++) {
            const view = new Laya.Sprite();
            view.mouseEnabled = false;
            const icon = new Laya.Text();
            styleText(icon, 20, TEXT_COLOR.dim);
            icon.align = "center"; icon.valign = "middle";
            icon.size(ABILITY_ICON, ABILITY_ICON);
            icon.pos((ABILITY_CELL_W - ABILITY_ICON) / 2, 0);
            const caption = new Laya.Text();
            styleText(caption, ABILITY_FONT, PANEL_COLOR.dim);
            caption.align = "center";
            caption.size(ABILITY_CELL_W, ABILITY_CAPTION_H);
            caption.pos(0, ABILITY_ICON + 2);
            view.addChild(icon);
            view.addChild(caption);
            view.visible = false;
            this.wall.addChild(view);
            this.abilities.push({ view, icon, caption });
        }
        p.onLayout = (w, h) => this.layout(w, h);
        p.onTab = () => { this.showPage(); this.refresh(); };
        this.offAssets = deps.assets.onChange(() => { if (this.panel.isOpen) this.refresh(); });
        this.showPage();
    }

    get isOpen(): boolean { return this.panel.isOpen; }
    /** 选中的装备栏（null = 没有） */
    get selected(): EquipSlotId | null { return this.selSlot; }
    /** 属性页的文字（测试用） */
    get statTexts(): string[] { return listTexts(this.stats); }
    /** 装备页右边属性列表的文字（只有宽屏显示；测试用） */
    get sideStatTexts(): string[] { return this.sideStats.view.visible ? listTexts(this.sideStats) : []; }
    /** 能力墙的说明文字（测试用） */
    get abilityTexts(): string[] { return this.abilities.filter(a => a.view.visible).map(a => a.caption.text); }

    open() {
        if (this.panel.isOpen) return;
        Panel.closeAll();
        this.status = "";
        this.panel.open();   // open 里会调 onLayout → layout → refresh
    }

    close() { this.panel.close(); }

    toggle() {
        if (this.panel.isOpen) this.close();
        else this.open();
    }

    /** 重新读装备和属性（装备变化、升级后调用；面板关着时直接返回） */
    refresh() {
        if (!this.panel.isOpen || !this.L) return;
        const inv = this.d.inv;
        this.panel.title = `角色 · 等级 ${this.d.level()}`;
        this.slots.setItems(EQUIP_SLOT_IDS.map(s => { const it = inv.equippedIn(s); return it ? itemSlotView(it) : null; }));
        EQUIP_SLOT_IDS.forEach((s, i) => { this.slots.slots[i].selected = s === this.selSlot; });
        const sel = this.selSlot ? inv.equippedIn(this.selSlot) : null;
        if (sel) {
            const acts = detailActions(sel, this.selSlot);
            this.detail.set(itemLines(sel, this.d.rules), acts.map(a => a.label), this.status);
        } else {
            const hint = this.selSlot ? `${EQUIP_SLOT_NAMES[this.selSlot]}：空` : "点装备栏查看装备";
            this.detail.set([{ text: hint, color: PANEL_COLOR.dim }], [], this.status);
        }
        const lines = statLines(this.d.stats());
        this.stats.set(lines);
        this.sideStats.set(this.L.sideStats ? lines : []);
        const cells = abilityCells(this.d.abilities);
        const ix = (ABILITY_CELL_W - ABILITY_ICON) / 2;
        for (let i = 0; i < this.abilities.length; i++) {
            const a = this.abilities[i], cell = cells[i];
            a.view.visible = !!cell;
            if (!cell) continue;
            a.icon.text = cell.icon;
            a.icon.color = cell.lit ? TEXT_COLOR.title : TEXT_COLOR.dim;
            a.caption.text = cell.caption;
            const g = a.view.graphics;
            g.clear();
            if (cell.lit) paintSkin(g, this.d.assets, "slot_bg", ix, 0, ABILITY_ICON, ABILITY_ICON, FALLBACK.slot, FALLBACK.panelLine);
            else g.drawRect(ix, 0, ABILITY_ICON, ABILITY_ICON, SILHOUETTE, FALLBACK.slotLine, 1);
            a.view.alpha = cell.lit ? 1 : SILHOUETTE_ALPHA;
            const wp = wallPos(i, this.L.wallCols);
            a.view.pos(wp.x, wp.y);
        }
    }

    /** 当前页签里可见内容的矩形（相对内容区左上角；测试用：检查不超出内容区） */
    visibleBoxes(): Box[] {
        const L = this.L, t = this.panel.tab, out: Box[] = [];
        if (!L) return out;
        if (t === 0) {
            out.push(L.slots, L.detail);
            if (L.sideStats) out.push(L.sideStats);
        } else if (t === 1) out.push(L.stats);
        else {
            const n = Math.min(abilityCells(this.d.abilities).length, this.abilities.length);
            for (let i = 0; i < n; i++) {
                const p = wallPos(i, L.wallCols);
                out.push({ x: L.wall.x + p.x, y: L.wall.y + p.y, w: ABILITY_CELL_W, h: ABILITY_ICON + ABILITY_CAPTION_H });
            }
        }
        return out;
    }

    destroy() {
        this.offAssets();
        this.slots.destroy();
        this.panel.destroy();
    }

    private pick(i: number) {
        this.selSlot = i >= 0 && i < EQUIP_SLOT_IDS.length ? EQUIP_SLOT_IDS[i] : null;
        this.status = "";
        this.refresh();
    }

    /** 详情框的按钮（装备栏里只有"卸下"） */
    private act() {
        const s = this.selSlot;
        const it = s ? this.d.inv.equippedIn(s) : null;
        if (!it) return;
        const a = detailActions(it, s)[0];
        const err = runAction(this.d.inv, it, a);
        this.status = err ? err : `已卸下：${itemName(it)}`;
        this.refresh();
    }

    private showPage() {
        this.pages.forEach((p, i) => { p.visible = i === this.panel.tab; });
    }

    private layout(w: number, h: number) {
        const L = this.L = charLayout(w, h, abilityCells(this.d.abilities).length);
        this.headEquip.pos(L.slots.x, L.slots.y - HEAD_H);
        this.slots.relayout(EQUIP_SLOT_IDS.length, L.slotSize, GAP);
        this.slots.view.pos(L.slots.x, L.slots.y);
        this.slotLabels.forEach((t, i) => {
            // 槽名和格子同宽、居中（不往左右多出，第一个不超出内容区左边）
            t.size(L.slotSize, SLOT_LABEL_H);
            t.pos(L.slots.x + i * (L.slotSize + GAP), L.slots.y + L.slotSize + 2);
        });
        this.detail.view.pos(L.detail.x, L.detail.y);
        this.detail.resize(L.detail.w, L.detail.h);
        this.headSide.visible = this.sideStats.view.visible = !!L.sideStats;
        if (L.sideStats) {
            this.headSide.pos(L.sideStats.x, L.sideStats.y - HEAD_H);
            this.sideStats.view.pos(L.sideStats.x, L.sideStats.y);
        }
        this.headStats.pos(L.stats.x, L.stats.y - HEAD_H);
        this.stats.view.pos(L.stats.x, L.stats.y);
        this.headWall.pos(L.wall.x, L.wall.y - HEAD_H);
        this.wall.pos(L.wall.x, L.wall.y);
        this.showPage();
        this.refresh();
    }
}

function listTexts(l: TextList): string[] {
    const out: string[] = [];
    for (let i = 0; i < l.count; i++) out.push(l.textAt(i));
    return out;
}
