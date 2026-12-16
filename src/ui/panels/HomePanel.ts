/**
 * 家园面板（任务 4.5，设计 13 §3）：三个页签。
 * - 建筑：6 座建筑一行一座（图标、名字和等级、现在和下一级的效果、下一级的消耗和现有数量、建造/升级按钮）。
 * - 营火：休息到清晨、正午、黄昏、午夜（4 个按钮），状态行写结果。
 * - 仓库：两组格子并排（宽屏左右、窄屏上下）——左边背包、右边仓库。"装备"模式点背包格子存入、点仓库格子取出；
 *   仓库装备多于一页（60 格）时翻页。"素材"模式按种类整组存取（每种上限 999）。
 *
 * 用法（组装根，见 docs/进度/4.5.md"集成说明"）：
 *   const hp = new HomePanel({ assets, home, bag: inventory, gold: wallet });
 *   hp.panel.onOpen / onClose = 暂停和挡输入（和背包面板一样）
 *   交互键靠近家园建筑：hp.openFor(home.nearestBuilding(x, z))
 *   建成、休息之后面板自己 refresh；外部改了背包时 hp.refresh()（关着时直接返回）
 *
 * ui 不 import game：家园、背包只认本文件的结构接口 HomeView、HomeBagView（game/home/Home、game/items/Inventory 满足）。
 * 节点都在构造时建好，refresh 只改文字、可见性和格子内容。
 */
import { Panel } from "../kit/Panel";
import { UiAssets, paintSkin, paintTexture } from "../kit/Assets";
import { SlotGrid, SLOT_SIZE } from "../kit/Slot";
import { FALLBACK, TEXT_COLOR, matIcon } from "../kit/Skins";
import type { RestTarget } from "../../core/GameClock";
import {
    ANY_WOOD, ANY_WOOD_NAME, HOME_BUILDINGS, HOME_REST_OPTIONS, HOME_TABS, HomeBuildResult, HomeBuildingDef, HomeBuildingId, HomeCost,
    HomeRestResult, HomeStoreResult, homeBuildText, homeIcon, homeRestText, homeStoreText, homeTabFor,
} from "../../data/Home";
import { MATERIALS } from "../../data/Materials";
import { PANEL_COLOR, PanelItem, itemName, itemSlotView } from "./PanelData";
import { Button, styleText } from "./Widgets";
import { GridFit, fitGrid } from "./InventoryPanel";

// ───────────────────────── 结构接口 ─────────────────────────

/** 家园（game/home/Home 满足） */
export interface HomeView {
    readonly isOpen: boolean;
    level(id: string): number;
    nextCost(id: string): HomeCost | null;
    have(matId: string): number;
    check(id: string): HomeBuildResult;
    build(id: string): HomeBuildResult;
    rest(target: RestTarget): HomeRestResult;
    readonly storedItems: readonly PanelItem[];
    readonly storageCapacity: number;
    storedMaterial(id: string): number;
    depositItem(uid: number): HomeStoreResult;
    withdrawItem(index: number): HomeStoreResult;
    depositMaterial(id: string, n: number): HomeStoreResult;
    withdrawMaterial(id: string, n: number): HomeStoreResult;
}

/** 背包（game/items/Inventory 满足） */
export interface HomeBagView {
    readonly items: readonly PanelItem[];
    readonly capacity: number;
    materialCount(id: string): number;
}

export interface HomePanelDeps {
    assets: UiAssets;
    home: HomeView;
    bag: HomeBagView;
    gold: { readonly gold: number };
    /** 营火页"做料理"按钮（4.6）：组装根打开制作面板的营火页；不给时不显示按钮 */
    cook?: () => void;
}

// ───────────────────────── 布局常量（像素） ─────────────────────────

export const HOME_PANEL_W = 1000;
export const HOME_PANEL_H = 640;
/** 建筑行的最大行高、最小行高；图标边长不超过行高 − 8 */
export const HOME_ROW_H = 84;
export const HOME_ROW_MIN = 60;
const ICON_MAX = 72;
const GAP = 8;
/** 建造按钮宽高 */
export const BUILD_BTN_W = 96;
export const BUILD_BTN_H = 32;
/** 营火按钮 */
const REST_BTN_W = 120;
const REST_BTN_H = 40;
/** 仓库页顶栏 */
export const STORE_BAR_H = 30;
const STORE_BTN_W = 96;
/** 仓库每页格数（和背包 60 格一样） */
export const STORE_PAGE = 60;
/** 宽屏阈值（同背包面板） */
const WIDE_MIN = 560;
const FONT = 15;
const TITLE_FONT = 17;

// ───────────────────────── 纯函数 ─────────────────────────

/** 一项素材的名字（ANY_WOOD = 任意木材） */
export function homeMatName(id: string): string {
    if (id === ANY_WOOD) return ANY_WOOD_NAME;
    return Object.prototype.hasOwnProperty.call(MATERIALS, id) ? MATERIALS[id].name : id;
}

/** 建筑一行的文字 */
export interface HomeRowText {
    title: string;
    effect: string;
    cost: string;
    /** 消耗行用警告色（不够或条件不满足） */
    warn: boolean;
    button: string;
    enabled: boolean;
}

/**
 * 建筑一行显示什么（纯函数）。level 当前等级；cost 下一级消耗（满级为 null）；have(素材) 现有数量；check 下一级的检查结果
 */
export function homeRowText(def: HomeBuildingDef, level: number, cost: HomeCost | null, have: (id: string) => number, gold: number,
    check: HomeBuildResult): HomeRowText {
    const title = `${def.name}　${level > 0 ? (def.maxLevel > 1 ? `${level}/${def.maxLevel} 级` : "已建") : "未建"}`;
    const now = level > 0 ? def.effects[level - 1] : def.desc;
    const next = level < def.maxLevel ? def.effects[level] : "";
    const effect = next ? `${level > 0 ? "现在：" : ""}${now}　→　${next}` : `${now}（最高等级）`;
    if (!cost || check === "max") return { title, effect, cost: "", warn: false, button: "已满级", enabled: false };
    const button = level > 0 ? "升级" : "建造";
    if (check === "locked") return { title, effect, cost: homeBuildText("locked", def, level + 1), warn: true, button, enabled: false };
    const parts = cost.mats.map(m => `${homeMatName(m.id)} ${have(m.id)}/${m.count}`);
    parts.push(`金币 ${Math.floor(gold)}/${cost.gold}`);
    return { title, effect, cost: parts.join("　"), warn: check !== "ok", button, enabled: check === "ok" };
}

/** 建筑页的排法：行高、图标边长、文字宽（纯函数，tools/test/home.test.ts 测） */
export interface HomeRowsLayout { rowH: number; icon: number; textX: number; textW: number; btnX: number }
export function homeRowsLayout(w: number, h: number, n = HOME_BUILDINGS.length): HomeRowsLayout {
    const rowH = Math.max(HOME_ROW_MIN, Math.min(HOME_ROW_H, Math.floor(h / Math.max(1, n))));
    const icon = Math.min(ICON_MAX, rowH - GAP);
    const textX = icon + GAP;
    const btnX = Math.max(textX, w - BUILD_BTN_W);
    return { rowH, icon, textX, textW: Math.max(0, btnX - textX - GAP), btnX };
}

/** 仓库页的排法（纯函数）：宽屏两组格子左右并排，窄屏上下 */
export interface StoreLayout { wide: boolean; leftX: number; leftY: number; left: GridFit; rightX: number; rightY: number; right: GridFit; labelH: number }
export function storeLayout(w: number, h: number): StoreLayout {
    const labelH = 20, top = STORE_BAR_H + GAP;
    const wide = w >= WIDE_MIN;
    if (wide) {
        const gw = Math.floor((w - GAP * 2) / 2), gh = h - top - labelH;
        const g = fitGrid(STORE_PAGE, gw, gh);
        return { wide, leftX: 0, leftY: top + labelH, left: g, rightX: gw + GAP * 2, rightY: top + labelH, right: g, labelH };
    }
    const gh = Math.floor((h - top - labelH * 2 - GAP) / 2);
    const g = fitGrid(STORE_PAGE, w, gh);
    return { wide, leftX: 0, leftY: top + labelH, left: g, rightX: 0, rightY: top + labelH + gh + GAP + labelH, right: g, labelH };
}

/** 仓库页数（至少 1 页） */
export function storePages(capacity: number): number {
    return Math.max(1, Math.ceil(capacity / STORE_PAGE));
}

// ───────────────────────── 面板 ─────────────────────────

interface Row { view: Laya.Sprite; icon: Laya.Sprite; title: Laya.Text; effect: Laya.Text; cost: Laya.Text; btn: Button; def: HomeBuildingDef }

export class HomePanel {
    readonly panel: Panel;
    readonly rows: Row[] = [];
    readonly restButtons: Button[] = [];
    /** 营火页"做料理"按钮（4.6；没注入 cook 时隐藏） */
    readonly cookBtn: Button;
    readonly bagGrid: SlotGrid;
    readonly storeGrid: SlotGrid;
    readonly modeBtn: Button;
    readonly prevBtn: Button;
    readonly nextBtn: Button;

    private readonly d: HomePanelDeps;
    private readonly pages: Laya.Sprite[] = [new Laya.Sprite(), new Laya.Sprite(), new Laya.Sprite()];
    private readonly status = new Laya.Text();
    private readonly restInfo = new Laya.Text();
    private readonly bagLabel = new Laya.Text();
    private readonly storeLabel = new Laya.Text();
    private readonly matIds = Object.keys(MATERIALS);
    /** 仓库页："equip" 装备、"mat" 素材 */
    private mode: "equip" | "mat" = "equip";
    private page = 0;
    private statusText = "";
    /** 素材模式下左右两组格子当前对应的素材 id */
    private bagMats: string[] = [];
    private storeMats: string[] = [];
    private w = 0;
    private h = 0;
    private readonly offAssets: () => void;

    constructor(deps: HomePanelDeps) {
        this.d = deps;
        const p = this.panel = new Panel({ key: "home", title: "家园", width: HOME_PANEL_W, height: HOME_PANEL_H, tabs: HOME_TABS }, deps.assets);
        const c = p.content;
        for (const pg of this.pages) { pg.mouseEnabled = true; c.addChild(pg); }

        // 建筑页
        for (const def of HOME_BUILDINGS) {
            const view = new Laya.Sprite();
            view.mouseEnabled = true;
            const icon = new Laya.Sprite();
            icon.mouseEnabled = false;
            const title = new Laya.Text(), effect = new Laya.Text(), cost = new Laya.Text();
            styleText(title, TITLE_FONT, TEXT_COLOR.title);
            styleText(effect, FONT - 1, TEXT_COLOR.body);
            styleText(cost, FONT - 1, TEXT_COLOR.dim);
            for (const label of [title, effect, cost]) {
                label.stroke = 0;
                label.color = "#482617";
            }
            title.bold = true;
            const btn = new Button(deps.assets, "建造", BUILD_BTN_W, BUILD_BTN_H);
            btn.onClick = () => this.onBuild(def.id);
            for (const n of [icon, title, effect, cost]) view.addChild(n);
            view.addChild(btn.view);
            this.pages[0].addChild(view);
            this.rows.push({ view, icon, title, effect, cost, btn, def });
        }

        // 营火页
        styleText(this.restInfo, FONT, TEXT_COLOR.body);
        this.restInfo.text = "在营火旁休息：时间跳到下一个所选时刻，药瓶补满";
        this.pages[1].addChild(this.restInfo);
        for (const o of HOME_REST_OPTIONS) {
            const b = new Button(deps.assets, `休息到${o.label}`, REST_BTN_W, REST_BTN_H);
            b.onClick = () => this.onRest(o.target, o.label);
            this.pages[1].addChild(b.view);
            this.restButtons.push(b);
        }
        this.cookBtn = new Button(deps.assets, "做料理", REST_BTN_W, REST_BTN_H);
        this.cookBtn.onClick = () => { if (this.d.cook) this.d.cook(); };
        this.cookBtn.view.visible = !!deps.cook;
        this.pages[1].addChild(this.cookBtn.view);

        // 仓库页
        this.modeBtn = new Button(deps.assets, "看素材", STORE_BTN_W, STORE_BAR_H);
        this.modeBtn.onClick = () => { this.mode = this.mode === "equip" ? "mat" : "equip"; this.page = 0; this.statusText = ""; this.refresh(); };
        this.prevBtn = new Button(deps.assets, "上一页", STORE_BTN_W, STORE_BAR_H);
        this.prevBtn.onClick = () => { if (this.page > 0) { this.page--; this.refresh(); } };
        this.nextBtn = new Button(deps.assets, "下一页", STORE_BTN_W, STORE_BAR_H);
        this.nextBtn.onClick = () => { if (this.page < storePages(this.d.home.storageCapacity) - 1) { this.page++; this.refresh(); } };
        for (const b of [this.modeBtn, this.prevBtn, this.nextBtn]) this.pages[2].addChild(b.view);
        styleText(this.bagLabel, FONT, TEXT_COLOR.body);
        styleText(this.storeLabel, FONT, TEXT_COLOR.body);
        for (const field of [this.bagLabel,this.storeLabel]) {
            field.stroke = 0;
            field.color = "#482617";
        }
        this.pages[2].addChild(this.bagLabel);
        this.pages[2].addChild(this.storeLabel);
        this.bagGrid = new SlotGrid(deps.assets, STORE_PAGE, 10, SLOT_SIZE, 6);
        this.storeGrid = new SlotGrid(deps.assets, STORE_PAGE, 10, SLOT_SIZE, 6);
        this.bagGrid.onSelect = i => this.onBagSlot(i);
        this.storeGrid.onSelect = i => this.onStoreSlot(i);
        this.pages[2].addChild(this.bagGrid.view);
        this.pages[2].addChild(this.storeGrid.view);

        // 状态行（三页共用，在内容区底部）
        styleText(this.status, FONT, "#922919");
        this.status.stroke = 0;
        c.addChild(this.status);

        p.onLayout = (w, h) => this.layout(w, h);
        p.onTab = () => { this.statusText = ""; this.showPage(); this.refresh(); };
        this.offAssets = deps.assets.onChange(() => { if (this.panel.isOpen) this.refresh(); });
        this.showPage();
    }

    get isOpen(): boolean { return this.panel.isOpen; }
    /** 状态行（测试用） */
    get statusLine(): string { return this.statusText; }
    get storeMode(): "equip" | "mat" { return this.mode; }
    get storePage(): number { return this.page; }

    /** 打开：先关掉其他面板；按靠近的建筑选页签（营火 → 营火页，仓库 → 仓库页，其他 → 建筑页） */
    openFor(id: HomeBuildingId | null) {
        if (!this.d.home.isOpen) return;
        if (!this.panel.isOpen) {
            Panel.closeAll();
            this.statusText = "";
            this.panel.selectTab(homeTabFor(id));
            this.showPage();
            this.panel.open();   // open 里调 onLayout → layout → refresh
        } else this.panel.selectTab(homeTabFor(id));
    }

    close() { this.panel.close(); }

    /** 重新读数据并重画（面板关着时直接返回） */
    refresh() {
        if (!this.panel.isOpen) return;
        this.panel.gold = this.d.gold.gold;
        const t = this.panel.tab;
        if (t === 0) this.refreshRows();
        else if (t === 2) this.refreshStore();
        else {
            const url = "resources/ui/journey/camp.png";
            const g = this.pages[1].graphics;
            g.clear();
            const columns = Math.max(1, Math.floor((this.w + GAP) / (REST_BTN_W + GAP)));
            const height = this.h - Math.ceil((this.restButtons.length + 1) / columns) * (REST_BTN_H + GAP) - 72;
            if (height > 30 && !paintTexture(g, this.d.assets, url, 0, 34, this.w, height)) this.d.assets.ensure(url);
        }
        this.status.text = this.statusText;
    }

    destroy() {
        this.offAssets();
        this.bagGrid.destroy();
        this.storeGrid.destroy();
        this.panel.destroy();
    }

    // ── 建筑页 ──

    /** 第 i 行现在的文字（测试用） */
    rowText(i: number): HomeRowText {
        const r = this.rows[i], h = this.d.home, id = r.def.id;
        return homeRowText(r.def, h.level(id), h.nextCost(id), m => h.have(m), this.d.gold.gold, h.check(id));
    }

    private refreshRows() {
        for (let i = 0; i < this.rows.length; i++) {
            const r = this.rows[i], t = this.rowText(i);
            r.title.text = t.title;
            r.effect.text = t.effect;
            r.cost.text = t.cost;
            r.cost.color = t.warn ? "#b82319" : "#704629";
            r.btn.label = t.button;
            r.btn.enabled = t.enabled;
            this.paintIcon(r);
        }
    }

    private paintIcon(r: Row) {
        const g = r.icon.graphics, s = r.icon.width;
        g.clear();
        const url = homeIcon(r.def.id);
        if (!paintTexture(g, this.d.assets, url, 0, 0, s, s)) {
            this.d.assets.ensure(url);
            paintSkin(g, this.d.assets, "slot_bg", 0, 0, s, s, FALLBACK.slot, FALLBACK.slotLine);
        }
        r.icon.alpha = this.d.home.level(r.def.id) > 0 ? 1 : 0.55;
    }

    private onBuild(id: HomeBuildingId) {
        const h = this.d.home;
        const r = h.build(id);
        const def = HOME_BUILDINGS.find(b => b.id === id) ?? null;
        this.statusText = homeBuildText(r, def, r === "ok" ? h.level(id) : h.level(id) + 1);
        this.refresh();
    }

    // ── 营火页 ──

    private onRest(target: RestTarget, label: string) {
        this.statusText = homeRestText(this.d.home.rest(target), label);
        this.refresh();
    }

    // ── 仓库页 ──

    private refreshStore() {
        const h = this.d.home, cap = h.storageCapacity, pages = storePages(cap);
        if (this.page >= pages) this.page = pages - 1;
        this.modeBtn.label = this.mode === "equip" ? "看素材" : "看装备";
        const equip = this.mode === "equip";
        this.prevBtn.view.visible = this.nextBtn.view.visible = equip && pages > 1;
        this.prevBtn.enabled = this.page > 0;
        this.nextBtn.enabled = this.page < pages - 1;
        if (equip) {
            const bag = this.d.bag.items;
            this.bagGrid.setItems(bag.map(itemSlotView));
            const st = h.storedItems, from = this.page * STORE_PAGE;
            const shown: ReturnType<typeof itemSlotView>[] = [];
            for (let i = from; i < Math.min(st.length, from + STORE_PAGE); i++) shown.push(itemSlotView(st[i]));
            this.storeGrid.setItems(shown);
            this.bagLabel.text = `背包 ${bag.length}/${this.d.bag.capacity}（点一件存入）`;
            this.storeLabel.text = cap > 0
                ? `仓库 ${st.length}/${cap}${pages > 1 ? `　第 ${this.page + 1}/${pages} 页` : ""}（点一件取出）`
                : "还没有建仓库";
        } else {
            this.bagMats = this.matIds.filter(id => this.d.bag.materialCount(id) > 0);
            this.storeMats = this.matIds.filter(id => h.storedMaterial(id) > 0);
            this.bagGrid.setItems(this.bagMats.map(id => ({ icon: matIcon(id), quality: null as null, count: this.d.bag.materialCount(id) })));
            this.storeGrid.setItems(this.storeMats.map(id => ({ icon: matIcon(id), quality: null as null, count: h.storedMaterial(id) })));
            this.bagLabel.text = "背包素材（点一种全部存入）";
            this.storeLabel.text = cap > 0 ? "仓库素材（点一种全部取出）" : "还没有建仓库";
        }
        for (const g of [this.bagGrid, this.storeGrid]) for (const s of g.slots) s.selected = false;
    }

    private onBagSlot(i: number) {
        const h = this.d.home;
        if (this.mode === "equip") {
            const it = i >= 0 && i < this.d.bag.items.length ? this.d.bag.items[i] : null;
            if (!it) return;
            const r = h.depositItem(it.uid);
            this.statusText = r === "ok" ? `存入：${itemName(it)}` : homeStoreText(r);
        } else {
            const id = this.bagMats[i];
            if (!id) return;
            const r = h.depositMaterial(id, this.d.bag.materialCount(id));
            this.statusText = r === "ok" ? `存入：${homeMatName(id)}` : homeStoreText(r);
        }
        this.refresh();
    }

    private onStoreSlot(i: number) {
        const h = this.d.home;
        if (this.mode === "equip") {
            const idx = this.page * STORE_PAGE + i;
            const it = idx >= 0 && idx < h.storedItems.length ? h.storedItems[idx] : null;
            if (!it) return;
            const r = h.withdrawItem(idx);
            this.statusText = r === "ok" ? `取出：${itemName(it)}` : homeStoreText(r);
        } else {
            const id = this.storeMats[i];
            if (!id) return;
            const r = h.withdrawMaterial(id, h.storedMaterial(id));
            this.statusText = r === "ok" ? `取出：${homeMatName(id)}` : homeStoreText(r);
        }
        this.refresh();
    }

    // ── 布局 ──

    private showPage() {
        const t = this.panel.tab;
        this.pages.forEach((p, i) => { p.visible = i === t; });
    }

    private layout(w: number, h: number) {
        this.w = w; this.h = h;
        const statusH = 22, bodyH = Math.max(0, h - statusH - GAP);
        this.status.size(w, statusH);
        this.status.pos(0, h - statusH);
        // 建筑页
        const columns = w >= 740 ? 2 : 1;
        const cardW = Math.floor((w - (columns - 1) * GAP) / columns);
        const rowH = Math.floor(bodyH / Math.ceil(this.rows.length / columns));
        const L = homeRowsLayout(cardW, rowH, 1);
        this.rows.forEach((r, i) => {
            r.view.pos((i % columns) * (cardW + GAP), Math.floor(i / columns) * rowH);
            r.view.size(cardW, rowH);
            const g = r.view.graphics;
            g.clear();
            if (columns === 2) g.drawRect(0, 0, cardW, rowH - 6, "#ffebc477", "#ba8752", 1);
            else g.drawRect(0, rowH - 2, cardW, 1, "#ba8752");
            r.icon.size(L.icon, L.icon);
            r.icon.pos(0, Math.floor((rowH - L.icon) / 2));
            const lh = Math.floor((rowH - 4) / 3);
            r.title.size(L.textW, lh); r.title.pos(L.textX, 3);
            r.effect.size(L.textW, lh); r.effect.pos(L.textX, 3 + lh);
            r.cost.size(cardW - L.textX, lh); r.cost.pos(L.textX, 2 + lh * 2);
            r.cost.fontSize = columns === 2 ? 13 : FONT - 1;
            r.cost.overflow = r.effect.overflow = "shrink";
            r.btn.resize(BUILD_BTN_W, BUILD_BTN_H);
            r.btn.view.pos(L.btnX - 5, Math.floor((rowH - BUILD_BTN_H) / 2));
        });
        // 营火页
        this.restInfo.size(w, 24);
        this.restInfo.pos(0, 2);
        this.restInfo.stroke = 0;
        this.restInfo.color = "#482617";
        const buttons = [...this.restButtons, this.cookBtn];
        const cols = Math.max(1, Math.min(buttons.length, Math.floor((w + GAP) / (REST_BTN_W + GAP))));
        const top = Math.max(36, bodyH - Math.ceil(buttons.length / cols) * (REST_BTN_H + GAP));
        buttons.forEach((b, i) => b.view.pos((i % cols) * (REST_BTN_W + GAP) + Math.floor((w + GAP - cols * (REST_BTN_W + GAP)) / 2), top + Math.floor(i / cols) * (REST_BTN_H + GAP)));
        // 仓库页
        const S = storeLayout(w, bodyH);
        this.modeBtn.view.pos(0, 0);
        this.prevBtn.view.pos(STORE_BTN_W + GAP, 0);
        this.nextBtn.view.pos((STORE_BTN_W + GAP) * 2, 0);
        this.bagGrid.relayout(S.left.cols, S.left.size, S.left.gap);
        this.storeGrid.relayout(S.right.cols, S.right.size, S.right.gap);
        this.bagGrid.view.pos(S.leftX, S.leftY);
        this.storeGrid.view.pos(S.rightX, S.rightY);
        this.bagLabel.size(S.wide ? Math.floor(w / 2) : w, S.labelH);
        this.bagLabel.pos(S.leftX, S.leftY - S.labelH);
        this.storeLabel.size(S.wide ? Math.floor(w / 2) : w, S.labelH);
        this.storeLabel.pos(S.rightX, S.rightY - S.labelH);
        this.showPage();
        this.refresh();
    }
}
