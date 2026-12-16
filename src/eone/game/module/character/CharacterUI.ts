import { illustration } from "../common/Illustration";
import { ITEM_TEMPLATES } from "../../../../data/Items";
import { ABILITIES } from "../../../../data/Abilities";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { ItemRender } from "../common/ItemRender";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { AbilityRender } from "./AbilityRender";
import { StatRender } from "./StatRender";
import {
    EQUIP_SLOT_IDS, EQUIP_SLOT_NAMES, EquipSlotId, PANEL_COLOR, STAT_ROWS, abilityCells, detailActions, formatStat, itemLines,
    itemName, runAction, statApplied, UNAPPLIED_TAG,
} from "../../../../ui/panels/PanelData";

/** 元素增伤一行：属性键（Stats 里的字段）、数值颜色 */
interface ElemRow {
    key: "windDmg" | "fireDmg" | "iceDmg" | "thunderDmg";
    color: string;
}

/**
 * CharacterUI - 角色（Character/CharacterUI）：装备、属性、世界能力三个页签。
 *
 * - 左边人物展台在装备页显示：战力、4 个装备栏（ItemRender）、名字和等级。点装备栏选中，切到装备页显示详情和"卸下"。
 * - 装备页：选中装备的详情（ui/panels/PanelData.itemLines），卸下按钮。
 * - 属性页：基础属性（StatRender，PanelData.STAT_ROWS，未生效的灰色标注）、元素增伤。
 * - 世界能力页：13 个能力（AbilityRender），没获得的是剪影。
 *
 * 战力：第一版按 攻击 × (1 + 暴击率 × (暴击伤害 − 1)) + 生命 / 10 + 防御 × 2 估算，只用来对比强弱。
 */
export class CharacterUI extends CoreUI {
    private static readonly ELEM_ROWS: readonly ElemRow[] = [
        { key: "windDmg", color: "#9fe8d8" }, { key: "fireDmg", color: "#ffb84a" },
        { key: "iceDmg", color: "#bfe8ff" }, { key: "thunderDmg", color: "#e6d24a" },
    ];
    private static readonly SLOT_NAMES: readonly string[] = ["slotBow", "slotArmor", "slotAmulet", "slotRing"];
    private static readonly STATUS_OK = "#35701a";

    private _tab: fgui.Controller;
    private _slots: ItemRender[] = [];
    private _power: fgui.GTextField;
    private _nameLine: fgui.GRichTextField;
    private _preview: fgui.GLoader;
    private _abilityHint: fgui.GTextField;
    private _detail: fgui.GRichTextField;
    private _status: fgui.GTextField;
    private _btnUnequip: fgui.GButton;
    private _statList: fgui.GList;
    private _elemList: fgui.GList;
    private _abilityList: fgui.GList;
    private _secAb: fgui.GRichTextField;

    private _selSlot: EquipSlotId | null = null;
    private _statusText: string = "";
    private _statusOk: boolean = false;

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = true;
        this.bMaskClose = true;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return UIConst.PKG_CHARACTER;
    }

    protected getUIName(): string {
        return "CharacterUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Center_Center;
        this._relationTypeY = fgui.RelationType.Middle_Middle;
        const ui = this._displayObject;
        this._tab = ui.getController("tab");
        this._slots = CharacterUI.SLOT_NAMES.map(n => ui.getChild(n) as ItemRender);
        this._power = ui.getChild("power").asTextField;
        this._nameLine = ui.getChild("nameLine") as fgui.GRichTextField;
        this._detail = (ui.getChild("detail").asCom).getChild("title") as fgui.GRichTextField;
        this._status = ui.getChild("status").asTextField;
        PanelHost.ink(this._detail);
        PanelHost.ink(this._status);
        this._detail.fontSize = 16;
        this._detail.leading = 5;
        for (const name of ["power","powerHead","slotBowLabel","slotArmorLabel","slotAmuletLabel","slotRingLabel","nameLine"]) {
            PanelHost.ink(ui.getChild(name).asTextField);
        }
        this._btnUnequip = ui.getChild("btnUnequip").asButton;
        // 原包的两个滚动视口只有 230 / 80 高，书页按固定七行展示。
        const column = (name: string) => {
            ui.getChild(name).visible = false;
            let list = ui.getChild(name + "Page") as fgui.GList;
            if (!list) {
                list = new fgui.GList();
                list.name = name + "Page";
                list.defaultItem = UIConst.STAT_RENDER;
                list.touchable = false;
                ui.addChild(list);
            }
            return list;
        };
        this._statList = column("statList");
        this._elemList = column("elemList");
        this._abilityList = ui.getChild("abilityList").asList;
        this._secAb = ui.getChild("secAb") as fgui.GRichTextField;
        this._abilityHint = ui.getChild("abilityHint").asTextField;
        for (const name of ["frame","tabLine","stageBg","ring","hero","detailBg","secStatsDot","secStatsLine",
            "secElemDot","secElemLine","secAbDot","secAbLine"]) ui.getChild(name).visible = false;
        illustration(ui, "book", -20, 0, 1040, 640);
        illustration(ui, "traveler", 72, 103, 407, 412, 1);
        illustration(ui, "valley", 509, 57, 417, 332, 1);
        this._preview = illustration(ui, "gearPreview", 535, 231, 156, 216, 1, "");
        this._preview.fill = fgui.LoaderFillType.Scale;
        this._preview.align = "center";
        this._preview.verticalAlign = "middle";
        const place = (name: string, x: number, y: number, w: number, h: number) => {
            const child = ui.getChild(name);
            child.setSize(w, h, true);
            child.setXY(x, y);
        };
        ["tabEquip","tabStats","tabAbility"].forEach((n,i) => place(n, 549 + i * 123, 563, 120, 48));
        place("btnClose", 928, 22, 70, 72);
        const close = ui.getChild("btnClose").asCom;
        for (let i = 0; i < close.numChildren; i++) close.getChildAt(i).visible = false;
        close.opaque = true;
        place("powerHead", 161, 510, 95, 36);
        ui.getChild("powerHead").asTextField.fontSize = 21;
        this._power.fontSize = 25;
        place("power", 232, 506, 140, 44);
        place("nameLine", 342, 78, 135, 26);
        this._nameLine.stroke = 2;
        this._nameLine.strokeColor = "#ffe3b7";
        CharacterUI.SLOT_NAMES.forEach((n,i) => {
            place(n, 543 + i * 94, 106, 80, 80);
            place(n + "Label", 533 + i * 94, 187, 100, 23);
        });
        place("detail", 692, 225, 220, 192);
        place("status", 545, 476, 367, 38);
        place("btnUnequip", 716, 425, 148, 46);
        for (const name of ["secStats", "secElem", "secAb", "abilityHint"]) {
            const field = ui.getChild(name).asTextField;
            PanelHost.ink(field);
            field.fontSize = 20;
            field.align = "center";
        }
        place("secStats", 124, 117, 300, 36);
        place("secElem", 568, 117, 300, 36);
        ui.getChild("secElem").text = "战斗与元素";
        place("statListPage", 121, 173, 330, 314);
        place("elemListPage", 558, 173, 330, 314);
        this._statList.lineGap = this._elemList.lineGap = 10;
        place("secAb", 103, 106, 348, 32);
        place("abilityHint", 536, 400, 370, 110);
        this._abilityHint.leading = 10;
        this._abilityList.columnGap = 25;
        this._abilityList.lineGap = 12;
        place("abilityList", 115, 150, 346, 345);
        this._abilityList.on(fgui.Events.CLICK_ITEM, this, this.onAbilityClick);
        this._nameLine.ubbEnabled = true;
        this._secAb.ubbEnabled = true;

        for (const s of this._slots) {
            s.onClick(this, this.onSlotClick);
        }
        this._btnUnequip.onClick(this, this.onUnequip);
        this._tab.on(fgui.Events.STATE_CHANGED, this, this.refresh);
        this._statList.itemRenderer = Laya.Handler.create(this, this.renderStat, null, false);
        this._elemList.itemRenderer = Laya.Handler.create(this, this.renderElem, null, false);
        this._abilityList.itemRenderer = Laya.Handler.create(this, this.renderAbility, null, false);

        this._selSlot = EQUIP_SLOT_IDS.find(slot => PanelHost.deps?.inv.equippedIn(slot)) ?? null;
        this.setStatus("", false);
        this._tab.selectedIndex = 0;
        this.refresh();
        PanelHost.onOpen("character");
    }

    public onResize(): void {
        super.onResize();
        PanelHost.fit(this._displayObject);
    }

    protected onRemoved(): void {
        for (const s of this._slots) {
            s.offClick(this, this.onSlotClick);
        }
        this._btnUnequip.offClick(this, this.onUnequip);
        this._tab.off(fgui.Events.STATE_CHANGED, this, this.refresh);
        this._statList.itemRenderer = null;
        this._elemList.itemRenderer = null;
        this._abilityList.off(fgui.Events.CLICK_ITEM, this, this.onAbilityClick);
        this._abilityList.itemRenderer = null;
        this._slots = [];
        PanelHost.onClose("character");
    }

    /** 装备、等级变化后重画（没打开时直接返回） */
    public refresh(): void {
        if (!this.isOpenning()) {
            return;
        }
        const deps = PanelHost.deps;
        if (!deps) {
            return;
        }
        const st = deps.stats();
        this._power.text = String(CharacterUI.power(st));
        this._nameLine.text = UIString.fmt(UIString.NAME_LINE, UIString.HERO_NAME, deps.level());
        EQUIP_SLOT_IDS.forEach((slot, i) => {
            const it = deps.inv.equippedIn(slot);
            this._slots[i].show(it ? { icon: UIConst.equipIcon(it.templateId), quality: it.quality, level: it.level, selected: slot === this._selSlot } : null);
            this._slots[i].selected = slot === this._selSlot;
        });
        const tab = this._tab.selectedIndex;
        const ui = this._displayObject;
        for (const name of ["traveler", "power", "powerHead", "nameLine", ...CharacterUI.SLOT_NAMES]) {
            ui.getChild(name).visible = tab === 0;
        }
        for (const name of CharacterUI.SLOT_NAMES) ui.getChild(name + "Label").visible = tab === 0;
        ui.getChild("valley").visible = tab === 2;
        this._preview.visible = false;
        this._statList.visible = this._elemList.visible = tab === 1;
        if (tab === 0) {
            this.refreshDetail();
            return;
        }
        if (tab === 1) {
            this._statList.numItems = 7;
            this._elemList.numItems = STAT_ROWS.length - 7 + CharacterUI.ELEM_ROWS.length;
            return;
        }
        const cells = abilityCells(deps.abilities);
        this._secAb.text = UIString.fmt(UIString.ABILITY_HEAD, cells.filter(c => c.lit).length, cells.length);
        this._abilityList.numItems = cells.length;
        this.showAbility(Math.max(0, cells.findIndex(c => c.lit)));
    }

    /** 战力估算（只用来对比强弱，见类注释） */
    public static power(st: { atk: number; critRate: number; critDmg: number; maxHp: number; def: number }): number {
        const crit = Math.max(0, Math.min(1, st.critRate)) * Math.max(0, st.critDmg - 1);
        return Math.round(st.atk * (1 + crit) * 10 + st.maxHp / 10 + st.def * 2);
    }

    // ── 装备页 ──

    private refreshDetail(): void {
        const deps = PanelHost.deps;
        const sel = this._selSlot ? deps.inv.equippedIn(this._selSlot) : null;
        if (!sel) {
            const hint = this._selSlot ? UIString.fmt(UIString.SLOT_EMPTY, EQUIP_SLOT_NAMES[this._selSlot]) : UIString.PICK_SLOT;
            this._detail.text = PanelHost.paper([{ text: hint, color: PANEL_COLOR.dim }]);
            this._btnUnequip.visible = false;
            this.applyStatus();
            return;
        }
        const icon = ITEM_TEMPLATES[sel.templateId]?.icon;
        this._preview.url = sel.templateId === "bow_longwind" ? "resources/ui/bag/longwind.png" :
            icon && /^icon_(bow_01|armor_0[12]|trinket_0[12])$/.test(icon) ?
                "resources/ui/bag/" + icon + ".png" : UIConst.equipIcon(sel.templateId);
        this._preview.visible = true;
        this._detail.text = PanelHost.paper(itemLines(sel, deps.rules));
        this._btnUnequip.visible = true;
        const full = deps.inv.items.length >= deps.inv.capacity;
        this._btnUnequip.grayed = full;
        this._btnUnequip.touchable = !full;
        this.applyStatus();
        if (full) {
            this._status.color = "#b82319";
            this._status.text = "背包已满，不能卸下";
        }
    }

    private onSlotClick(evt: Laya.Event): void {
        const i = this._slots.indexOf(fgui.GObject.cast(evt.currentTarget) as ItemRender);
        if (i < 0) {
            return;
        }
        const slot = EQUIP_SLOT_IDS[i];
        this._selSlot = slot === this._selSlot ? null : slot;
        this.setStatus("", false);
        this._tab.selectedIndex = 0;
        this.refresh();
    }

    private onUnequip(): void {
        const deps = PanelHost.deps;
        const slot = this._selSlot;
        const it = deps && slot ? deps.inv.equippedIn(slot) : null;
        if (!it) {
            return;
        }
        const err = runAction(deps.inv, it, detailActions(it, slot)[0]);
        if (err) {
            this.setStatus(err, false);
        } else {
            this.setStatus(UIString.fmt(UIString.UNEQUIPPED, itemName(it)), true);
        }
        this.refresh();
    }

    private setStatus(text: string, ok: boolean): void {
        this._statusText = text;
        this._statusOk = ok;
    }

    private applyStatus(): void {
        this._status.text = this._statusText;
        this._status.color = this._statusOk ? CharacterUI.STATUS_OK : "#b82319";
    }

    // ── 属性页 ──

    private renderStat(index: number, render: StatRender): void {
        const row = STAT_ROWS[index];
        const st = PanelHost.deps.stats();
        const on = statApplied(row.key);
        const rd = RenderData.create();
        rd.data = {
            icon: UIConst.statIcon(row.key),
            label: on ? row.label : row.label + UNAPPLIED_TAG,
            value: formatStat(row, st[row.key]),
            color: on ? "#482617" : "#794728",
        };
        render.renderData = rd;
    }

    private renderElem(index: number, render: StatRender): void {
        if (index + 7 < STAT_ROWS.length) return this.renderStat(index + 7, render);
        const row = CharacterUI.ELEM_ROWS[index + 7 - STAT_ROWS.length];
        const st = PanelHost.deps.stats() as unknown as Record<string, number>;
        const v = st[row.key] || 0;
        const rd = RenderData.create();
        rd.data = {
            icon: UIConst.statIcon(row.key),
            label: UIString.ELEM_NAMES[row.key],
            value: v > 0 ? "+" + Math.round(v * 100) + "%" : UIString.NONE_VALUE,
            color: v > 0 ? "#08766f" : "#794728",
        };
        render.renderData = rd;
    }

    // ── 世界能力页 ──

    private onAbilityClick(item: fgui.GObject): void {
        this.showAbility(this._abilityList.getChildIndex(item));
    }

    private showAbility(index: number): void {
        const view = PanelHost.deps.abilities;
        const entry = view && view.entries[index];
        const def = entry && ABILITIES.find(a => a.id === entry.id);
        this._abilityHint.text = def
            ? (entry.obtained ? def.name + "  ·  已获得" : "未解锁") + "\n获取地点  ·  " + def.where
            : "探索地图或击败首领获得世界能力";
    }

    private renderAbility(index: number, render: AbilityRender): void {
        const deps = PanelHost.deps;
        const cell = abilityCells(deps.abilities)[index];
        const entry = deps.abilities ? deps.abilities.entries[index] : null;
        const rd = RenderData.create();
        if (cell) {
            const id = entry ? entry.id : "";
            rd.data = { icon: UIConst.abilityIcon(id, cell.lit), caption: cell.lit ? cell.caption : UIString.ABILITY_UNKNOWN, lit: cell.lit };
        }
        render.renderData = rd;
    }
}
