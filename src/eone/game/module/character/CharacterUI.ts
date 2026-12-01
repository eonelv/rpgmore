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
 * - 左边人物展台三个页签都显示：战力、4 个装备栏（ItemRender）、名字和等级。点装备栏选中，切到装备页显示详情和"卸下"。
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
    private static readonly SLOT_NAMES: readonly string[] = ["slotBow", "slotArmor", "slotTrinket1", "slotTrinket2"];
    private static readonly STATUS_OK = "#5CCB5F";

    private _tab: fgui.Controller;
    private _slots: ItemRender[] = [];
    private _power: fgui.GTextField;
    private _nameLine: fgui.GRichTextField;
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
        this._btnUnequip = ui.getChild("btnUnequip").asButton;
        this._statList = ui.getChild("statList").asList;
        this._elemList = ui.getChild("elemList").asList;
        this._abilityList = ui.getChild("abilityList").asList;
        this._secAb = ui.getChild("secAb") as fgui.GRichTextField;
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

        this._selSlot = null;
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
        if (tab === 0) {
            this.refreshDetail();
            return;
        }
        if (tab === 1) {
            this._statList.numItems = STAT_ROWS.length;
            this._elemList.numItems = CharacterUI.ELEM_ROWS.length;
            return;
        }
        const cells = abilityCells(deps.abilities);
        this._secAb.text = UIString.fmt(UIString.ABILITY_HEAD, cells.filter(c => c.lit).length, cells.length);
        this._abilityList.numItems = cells.length;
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
            this._detail.text = PanelHost.ubb([{ text: hint, color: PANEL_COLOR.dim }]);
            this._btnUnequip.visible = false;
            this.applyStatus();
            return;
        }
        this._detail.text = PanelHost.ubb(itemLines(sel, deps.rules));
        this._btnUnequip.visible = true;
        this.applyStatus();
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
        this._status.color = this._statusOk ? CharacterUI.STATUS_OK : PANEL_COLOR.warn;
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
            color: on ? PANEL_COLOR.body : PANEL_COLOR.dim,
        };
        render.renderData = rd;
    }

    private renderElem(index: number, render: StatRender): void {
        const row = CharacterUI.ELEM_ROWS[index];
        const st = PanelHost.deps.stats() as unknown as Record<string, number>;
        const v = st[row.key] || 0;
        const rd = RenderData.create();
        rd.data = {
            icon: UIConst.statIcon(row.key),
            label: UIString.ELEM_NAMES[row.key],
            value: v > 0 ? "+" + Math.round(v * 100) + "%" : UIString.NONE_VALUE,
            color: v > 0 ? row.color : PANEL_COLOR.dim,
        };
        render.renderData = rd;
    }

    // ── 世界能力页 ──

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
