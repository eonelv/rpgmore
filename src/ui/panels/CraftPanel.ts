/**
 * 制作面板（任务 4.6，设计 10 §4）：页签 = 制作台（工坊、营火、药炉，data/Recipes 的 CRAFT_STATIONS）。
 * 每个配方一行：产物格子（装备带品质框）、名字和品质、产物说明、消耗（素材 现有/需要、金币）、制作按钮。
 * 条件不满足时按钮灰掉，消耗行用警告色写原因（制作台不够时写缺哪个制作台；5.20 没学会的配方写从哪学，按钮写"未学会"）。配方多于一页时翻页。
 *
 * 用法（组装根，见 docs/进度/4.6.md"集成说明"）：
 *   const cp = new CraftPanel({ assets, craft: crafting, gold: wallet });
 *   cp.panel.onOpen / onClose = 暂停和挡输入（和背包面板一样）
 *   家园面板的工坊、营火入口：cp.openFor("workshop") / cp.openFor("campfire")
 *
 * ui 不 import game：制作只认本文件的结构接口 CraftView（game/items/Crafting 满足）。文字都来自 data/Recipes。
 * 节点都在构造时建好（每页 CRAFT_PAGE_MAX 行），refresh 只改文字、可见性和格子内容。
 */
import { Panel } from "../kit/Panel";
import { UiAssets } from "../kit/Assets";
import { Slot, SlotView } from "../kit/Slot";
import { TEXT_COLOR, equipIcon } from "../kit/Skins";
import { ITEM_TEMPLATES, QUALITIES } from "../../data/Items";
import {
    CRAFT_STATIONS, CRAFT_TABS, CraftResult, CraftStation, RECIPE_LOCKED_BUTTON, RecipeDef, consumableDef, consumableIcon, craftTabFor, craftText,
    recipe, recipeMatName, recipeName, recipeQualityName, recipesAt,
} from "../../data/Recipes";
import { PANEL_COLOR } from "./PanelData";
import { Button, styleText } from "./Widgets";

// ───────────────────────── 结构接口 ─────────────────────────

/** 制作（game/items/Crafting 满足） */
export interface CraftView {
    check(id: string): CraftResult;
    craft(id: string): CraftResult;
    have(matId: string): number;
    stationLevel(station: CraftStation): number;
    consumableCount(id: string): number;
    equipLevel(def: RecipeDef): number;
}

export interface CraftPanelDeps {
    assets: UiAssets;
    craft: CraftView;
    gold: { readonly gold: number };
}

// ───────────────────────── 布局常量（像素） ─────────────────────────

export const CRAFT_PANEL_W = 1000;
export const CRAFT_PANEL_H = 640;
/** 配方行的最大、最小行高 */
export const CRAFT_ROW_H = 72;
export const CRAFT_ROW_MIN = 48;
/** 每页最多几行（节点按这个数建） */
export const CRAFT_PAGE_MAX = 10;
const ICON_MAX = 64;
const GAP = 8;
export const CRAFT_BTN_W = 96;
export const CRAFT_BTN_H = 32;
const PAGE_BTN_W = 96;
const STATUS_H = 22;
const FONT = 15;
const TITLE_FONT = 17;

// ───────────────────────── 纯函数 ─────────────────────────

/** 配方一行的文字 */
export interface CraftRowText {
    title: string;
    /** 产物说明：装备写等级，消耗品写效果和已有数量 */
    desc: string;
    cost: string;
    /** 消耗行用警告色 */
    warn: boolean;
    button: string;
    enabled: boolean;
    /** 标题颜色（装备用品质色） */
    color: string;
}

/** 配方一行显示什么（纯函数）。r 是 view.check 的结果 */
export function craftRowText(def: RecipeDef, r: CraftResult, view: Pick<CraftView, "have" | "consumableCount" | "equipLevel">, gold: number): CraftRowText {
    const o = def.output;
    const q = recipeQualityName(def);
    const title = q ? `${recipeName(def)}（${q}）` : recipeName(def);
    const color = o.kind === "equip" ? QUALITIES[o.quality].color : TEXT_COLOR.title;
    let desc: string;
    if (o.kind === "equip") desc = `${view.equipLevel(def)} 级装备，词条随机（等级不超过 ${o.maxLevel}）`;
    else {
        const c = consumableDef(o.id);
        desc = `${c ? c.desc : ""}　已有 ${view.consumableCount(o.id)}`;
    }
    const parts = def.mats.map(m => `${recipeMatName(m.id)} ${view.have(m.id)}/${m.count}`);
    if (def.gold > 0) parts.push(`金币 ${Math.floor(gold > 0 ? gold : 0)}/${def.gold}`);
    let cost = parts.join("　");
    if (r === "station" || r === "bagFull" || r === "stackFull" || r === "unknown") cost = craftText(r, def);
    // 5.20：没学会的配方照常列出，消耗行写从哪学，按钮写"未学会"且不可点
    if (r === "locked") cost = def.learnFrom || craftText(r, def);
    const button = r === "locked" ? RECIPE_LOCKED_BUTTON : "制作";
    return { title, desc, cost, warn: r !== "ok", button, enabled: r === "ok", color };
}

/** 配方行的排法（纯函数）：行高、每页行数、图标边长、文字宽、按钮位置 */
export interface CraftRowsLayout { rowH: number; perPage: number; icon: number; textX: number; textW: number; btnX: number }
export function craftRowsLayout(w: number, h: number, n: number): CraftRowsLayout {
    const fit = Math.max(1, Math.floor(h / CRAFT_ROW_MIN));
    const perPage = Math.max(1, Math.min(CRAFT_PAGE_MAX, n, fit));
    const rowH = Math.max(CRAFT_ROW_MIN, Math.min(CRAFT_ROW_H, Math.floor(h / perPage)));
    const icon = Math.min(ICON_MAX, rowH - GAP);
    const textX = icon + GAP;
    const btnX = Math.max(textX, w - CRAFT_BTN_W);
    return { rowH, perPage, icon, textX, textW: Math.max(0, btnX - textX - GAP), btnX };
}

/** 页数（至少 1 页） */
export function craftPages(n: number, perPage: number): number {
    return Math.max(1, Math.ceil(n / Math.max(1, perPage)));
}

/** 配方产物的格子显示（装备：模板图标 + 品质框；消耗品：消耗品图标，没有品质框） */
export function recipeSlotView(def: RecipeDef): SlotView {
    const o = def.output;
    if (o.kind === "equip") {
        const t = Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, o.templateId) ? ITEM_TEMPLATES[o.templateId] : null;
        return { icon: equipIcon(t ? t.icon : o.templateId), quality: o.quality, count: 1, color: QUALITIES[o.quality].color };
    }
    return { icon: consumableIcon(o.id), quality: null, count: o.count, color: TEXT_COLOR.dim };
}

// ───────────────────────── 面板 ─────────────────────────

interface Row { view: Laya.Sprite; slot: Slot; title: Laya.Text; desc: Laya.Text; cost: Laya.Text; btn: Button; id: string }

export class CraftPanel {
    readonly panel: Panel;
    readonly rows: Row[] = [];
    readonly prevBtn: Button;
    readonly nextBtn: Button;

    private readonly d: CraftPanelDeps;
    private readonly status = new Laya.Text();
    private readonly pageText = new Laya.Text();
    private page = 0;
    private perPage = CRAFT_PAGE_MAX;
    private statusText = "";
    private readonly offAssets: () => void;

    constructor(deps: CraftPanelDeps) {
        this.d = deps;
        const p = this.panel = new Panel({ key: "craft", title: "制作", width: CRAFT_PANEL_W, height: CRAFT_PANEL_H, tabs: CRAFT_TABS }, deps.assets);
        const c = p.content;
        for (let i = 0; i < CRAFT_PAGE_MAX; i++) {
            const view = new Laya.Sprite();
            view.mouseEnabled = true;
            const slot = new Slot(deps.assets);
            slot.view.mouseEnabled = false;
            const title = new Laya.Text(), desc = new Laya.Text(), cost = new Laya.Text();
            styleText(title, TITLE_FONT, TEXT_COLOR.title);
            styleText(desc, FONT - 1, TEXT_COLOR.body);
            styleText(cost, FONT - 1, TEXT_COLOR.dim);
            for (const label of [title, desc, cost]) {
                label.stroke = 0;
                label.color = "#482617";
            }
            title.bold = true;
            const btn = new Button(deps.assets, "制作", CRAFT_BTN_W, CRAFT_BTN_H);
            const row: Row = { view, slot, title, desc, cost, btn, id: "" };
            btn.onClick = () => this.onCraft(row.id);
            view.addChild(slot.view);
            for (const n of [title, desc, cost]) view.addChild(n);
            view.addChild(btn.view);
            c.addChild(view);
            this.rows.push(row);
        }
        this.prevBtn = new Button(deps.assets, "上一页", PAGE_BTN_W, CRAFT_BTN_H);
        this.prevBtn.onClick = () => { if (this.page > 0) { this.page--; this.refresh(); } };
        this.nextBtn = new Button(deps.assets, "下一页", PAGE_BTN_W, CRAFT_BTN_H);
        this.nextBtn.onClick = () => { if (this.page < this.pages - 1) { this.page++; this.refresh(); } };
        c.addChild(this.prevBtn.view);
        c.addChild(this.nextBtn.view);
        styleText(this.pageText, FONT, "#482617");
        this.pageText.stroke = 0;
        c.addChild(this.pageText);
        styleText(this.status, FONT, "#922919");
        this.status.stroke = 0;
        c.addChild(this.status);

        p.onLayout = (w, h) => this.layout(w, h);
        p.onTab = () => { this.page = 0; this.statusText = ""; this.refresh(); };
        this.offAssets = deps.assets.onChange(() => { if (this.panel.isOpen) { for (const r of this.rows) r.slot.repaint(); } });
    }

    get isOpen(): boolean { return this.panel.isOpen; }
    /** 状态行（测试用） */
    get statusLine(): string { return this.statusText; }
    /** 当前页签对应的制作台 */
    get station(): CraftStation { return CRAFT_STATIONS[Math.max(0, Math.min(CRAFT_STATIONS.length - 1, this.panel.tab))].id; }
    get currentPage(): number { return this.page; }
    get pages(): number { return craftPages(this.recipes().length, this.perPage); }

    /** 打开：先关掉其他面板，选中 station 的页签 */
    openFor(station: CraftStation) {
        const tab = craftTabFor(station);
        if (!this.panel.isOpen) {
            Panel.closeAll();
            this.statusText = "";
            this.page = 0;
            this.panel.selectTab(tab);
            this.panel.open();   // open 里调 onLayout → layout → refresh
        } else if (this.panel.tab !== tab) this.panel.selectTab(tab);
    }

    close() { this.panel.close(); }

    /** 重新读数据并重画（面板关着时直接返回） */
    refresh() {
        if (!this.panel.isOpen) return;
        this.panel.gold = this.d.gold.gold;
        const list = this.recipes();
        const pages = craftPages(list.length, this.perPage);
        if (this.page >= pages) this.page = pages - 1;
        const from = this.page * this.perPage;
        for (let i = 0; i < this.rows.length; i++) {
            const r = this.rows[i];
            const def = i < this.perPage ? list[from + i] : undefined;
            r.view.visible = !!def;
            r.id = def ? def.id : "";
            if (!def) { r.slot.set(null); continue; }
            const t = this.rowTextOf(def);
            r.title.text = t.title;
            r.title.color = "#482617";
            r.desc.text = t.desc;
            r.cost.text = t.cost;
            r.cost.color = t.warn ? "#b82319" : "#704629";
            r.btn.label = t.button;
            r.btn.enabled = t.enabled;
            r.slot.set(recipeSlotView(def));
        }
        this.prevBtn.view.visible = this.nextBtn.view.visible = this.pageText.visible = pages > 1;
        this.prevBtn.enabled = this.page > 0;
        this.nextBtn.enabled = this.page < pages - 1;
        this.pageText.text = `第 ${this.page + 1}/${pages} 页`;
        this.status.text = this.statusText;
    }

    destroy() {
        this.offAssets();
        this.panel.destroy();
    }

    /** 当前页第 i 行的文字（测试用）；没有这一行返回 null */
    rowText(i: number): CraftRowText | null {
        const def = this.rows[i] && this.rows[i].id ? recipe(this.rows[i].id) : null;
        return def ? this.rowTextOf(def) : null;
    }

    private recipes(): RecipeDef[] {
        return recipesAt(this.station);
    }

    private rowTextOf(def: RecipeDef): CraftRowText {
        return craftRowText(def, this.d.craft.check(def.id), this.d.craft, this.d.gold.gold);
    }

    private onCraft(id: string) {
        if (!id) return;
        const def = recipe(id);
        const r = this.d.craft.craft(id);
        this.statusText = craftText(r, def);
        this.refresh();
    }

    private layout(w: number, h: number) {
        const bodyH = Math.max(0, h - STATUS_H - GAP - CRAFT_BTN_H - GAP);
        const L = craftRowsLayout(w, bodyH, Math.min(5, Math.max(1, this.maxRecipes())));
        this.perPage = L.perPage;
        this.rows.forEach((r, i) => {
            r.view.pos(0, i * L.rowH);
            r.view.size(w, L.rowH);
            r.view.graphics.clear();
            r.view.graphics.drawRect(0, L.rowH - 2, w, 1, "#ba8752");
            r.slot.resize(L.icon);
            r.slot.view.pos(0, Math.floor((L.rowH - L.icon) / 2));
            const wide = L.textW >= 480;
            const labelW = wide ? Math.floor(L.textW * .4) : L.textW;
            const lh = Math.floor((L.rowH - 4) / (wide ? 2 : 3));
            r.title.size(labelW, lh); r.title.pos(L.textX, 2);
            r.desc.size(labelW, lh); r.desc.pos(L.textX, 2 + lh);
            r.cost.size(wide ? L.textW - labelW : L.textW, wide ? 2 * lh : lh);
            r.cost.pos(wide ? L.textX + labelW : L.textX, wide ? 2 : 2 + lh * 2);
            for (const field of [r.title, r.desc, r.cost]) {
                field.valign = "middle";
                field.overflow = "shrink";
            }
            r.btn.resize(CRAFT_BTN_W, CRAFT_BTN_H);
            r.btn.view.pos(L.btnX, Math.floor((L.rowH - CRAFT_BTN_H) / 2));
        });
        const by = L.perPage * L.rowH + GAP;
        this.prevBtn.view.pos(0, by);
        this.nextBtn.view.pos(PAGE_BTN_W + GAP, by);
        this.pageText.size(Math.max(0, w - (PAGE_BTN_W + GAP) * 2), CRAFT_BTN_H);
        this.pageText.pos((PAGE_BTN_W + GAP) * 2, by);
        this.pageText.valign = "middle";
        this.status.size(w, STATUS_H);
        this.status.pos(0, h - STATUS_H);
        this.refresh();
    }

    /** 各制作台配方数的最大值（每页行数按它算，换页签时行高不变） */
    private maxRecipes(): number {
        let n = 0;
        for (const s of CRAFT_STATIONS) n = Math.max(n, recipesAt(s.id).length);
        return n;
    }
}

