import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { ItemRender } from "../common/ItemRender";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { MaterialRender } from "./MaterialRender";
import { MATERIALS } from "../../../../data/Materials";
import { ItemSlot, Quality, QUALITY_ORDER } from "../../../../data/Items";
import {
    EQUIP_SLOT_NAMES, LoadNotice, PANEL_COLOR, PanelItem, detailActions, filterSort, itemLines, itemName,
    MaterialRow, materialRows, runAction,
} from "../../../../ui/panels/PanelData";
import { compareLines, detailCompareLines } from "../../../../ui/panels/Compare";
import { LONG_PRESS_TIME, tooltipPos } from "../../../../ui/panels/Widgets";

/**
 * BagUI - 背包（Bag/BagUI）：装备、素材两个页签。
 *
 * - 装备页：部位、品质筛选（品质按"这一档及以上"），60 格（ItemRender，虚拟列表），右侧详情（装备属性 + 和身上的对比）、
 *   一个"装备"按钮。电脑上悬停格子弹出对比提示框，手机上长按弹出。
 * - 素材页：素材袋（MaterialRender），按素材表顺序，只列数量 > 0 的。
 * - 读档修正（Inventory.loadWarnings）只提示一次，显示在页签右边。
 *
 * 数据走 PanelHost.deps（组装根注入）；筛选、排序、详情文字、对比文字复用 ui/panels/PanelData、Compare 的纯函数。
 */
export class BagUI extends CoreUI {
    /** 部位筛选按钮 → 部位（null = 全部） */
    private static readonly SLOT_CHIPS: readonly [string, ItemSlot | null][] = [
        ["chipAll", null], ["chipBow", "bow"], ["chipArmor", "armor"], ["chipAmulet", "amulet"], ["chipRing", "ring"],
    ];
    /** 品质筛选按钮 → 最低品质（null = 全部） */
    private static readonly QUALITY_CHIPS: readonly [string, Quality | null][] = [
        ["chipQAll", null], ["chipQGreen", "green"], ["chipQBlue", "blue"], ["chipQPurple", "purple"], ["chipQOrange", "orange"],
    ];
    private static readonly STATUS_OK = "#5CCB5F";
    /** 动作按钮的宽（两个按钮并排时） */
    private static readonly ACT_W = 108;

    private readonly _loadNotice = new LoadNotice();

    private _tab: fgui.Controller;
    private _itemList: fgui.GList;
    private _matList: fgui.GList;
    private _matEmpty: fgui.GObject;
    private _gold: fgui.GTextField;
    private _count: fgui.GRichTextField;
    private _notice: fgui.GTextField;
    private _detail: fgui.GRichTextField;
    private _status: fgui.GTextField;
    private _btnAct1: fgui.GButton;
    private _btnAct2: fgui.GButton;
    private _tooltip: fgui.GComponent;
    private _tooltipText: fgui.GRichTextField;
    private _slotChips: fgui.GButton[] = [];
    private _qualityChips: fgui.GButton[] = [];

    private _slotFilter: ItemSlot | null = null;
    private _minQuality: Quality | null = null;
    /** 当前显示的装备（筛选、排序后） */
    private _list: PanelItem[] = [];
    private _selUid: number = -1;
    private _statusText: string = "";
    private _statusOk: boolean = false;
    /** 长按中的格子下标；-1 = 没有 */
    private _pressIndex: number = -1;
    /** 提示框显示的格子下标；-1 = 没有 */
    private _tipIndex: number = -1;
    /** 素材页的行 */
    private _mats: MaterialRow[] = [];

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = true;
        this.bMaskClose = true;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return UIConst.PKG_BAG;
    }

    protected getUIName(): string {
        return "BagUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Center_Center;
        this._relationTypeY = fgui.RelationType.Middle_Middle;
        const ui = this._displayObject;
        this._tab = ui.getController("tab");
        this._itemList = ui.getChild("itemList").asList;
        this._matList = ui.getChild("matList").asList;
        this._matEmpty = ui.getChild("matEmpty");
        this._gold = ui.getChild("gold").asTextField;
        this._count = ui.getChild("count") as fgui.GRichTextField;
        this._notice = ui.getChild("notice").asTextField;
        this._detail = (ui.getChild("detail").asCom).getChild("title") as fgui.GRichTextField;
        this._status = ui.getChild("status").asTextField;
        this._btnAct1 = ui.getChild("btnAct1").asButton;
        this._btnAct2 = ui.getChild("btnAct2").asButton;
        this._tooltip = ui.getChild("tooltip").asCom;
        this._tooltipText = this._tooltip.getChild("title") as fgui.GRichTextField;
        this._count.ubbEnabled = true;

        this._slotChips = BagUI.SLOT_CHIPS.map(c => ui.getChild(c[0]).asButton);
        this._qualityChips = BagUI.QUALITY_CHIPS.map(c => ui.getChild(c[0]).asButton);
        for (const b of this._slotChips) {
            b.onClick(this, this.onSlotChip);
        }
        for (const b of this._qualityChips) {
            b.onClick(this, this.onQualityChip);
        }
        this._btnAct1.onClick(this, this.onAct1);
        this._btnAct2.onClick(this, this.onAct2);
        this._tab.on(fgui.Events.STATE_CHANGED, this, this.onTabChanged);

        this._itemList.itemRenderer = Laya.Handler.create(this, this.renderItem, null, false);
        this._itemList.setVirtual();
        this._itemList.on(fgui.Events.CLICK_ITEM, this, this.onItemClick);
        this._matList.itemRenderer = Laya.Handler.create(this, this.renderMat, null, false);
        this._matList.setVirtual();
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onStageMove);
        Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onStageDown);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onStageUp);

        const deps = PanelHost.deps;
        const warn = deps ? this._loadNotice.check(deps.inv.loadWarnings) : null;
        this._notice.text = warn || "";
        this._selUid = -1;
        this.setStatus("", false);
        this.hideTip();
        this._tab.selectedIndex = 0;
        this.refresh();
        PanelHost.onOpen("bag");
    }

    public onResize(): void {
        super.onResize();
        PanelHost.fit(this._displayObject);
    }

    protected onRemoved(): void {
        for (const b of this._slotChips) {
            b.offClick(this, this.onSlotChip);
        }
        for (const b of this._qualityChips) {
            b.offClick(this, this.onQualityChip);
        }
        this._btnAct1.offClick(this, this.onAct1);
        this._btnAct2.offClick(this, this.onAct2);
        this._tab.off(fgui.Events.STATE_CHANGED, this, this.onTabChanged);
        this._itemList.off(fgui.Events.CLICK_ITEM, this, this.onItemClick);
        this._itemList.itemRenderer = null;
        this._matList.itemRenderer = null;
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onStageMove);
        Laya.stage.off(Laya.Event.MOUSE_DOWN, this, this.onStageDown);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onStageUp);
        Laya.timer.clear(this, this.onLongPress);
        this._slotChips = [];
        this._qualityChips = [];
        PanelHost.onClose("bag");
    }

    /** 装备、金币变化后重画（组装根在 Inventory.onEquipChanged 等时调用；没打开时直接返回） */
    public refresh(): void {
        if (!this.isOpenning()) {
            return;
        }
        const deps = PanelHost.deps;
        if (!deps) {
            return;
        }
        this._gold.text = String(Math.floor(Math.max(0, deps.gold.gold)));
        this._count.text = UIString.fmt(UIString.BAG_COUNT, deps.inv.items.length, deps.inv.capacity);
        this.refreshChips();
        if (this._tab.selectedIndex === 0) {
            this.refreshEquip();
            return;
        }
        this.refreshMats();
    }

    // ── 装备页 ──

    private refreshEquip(): void {
        const deps = PanelHost.deps;
        const minRank = this._minQuality ? QUALITY_ORDER.indexOf(this._minQuality) : 0;
        this._list = filterSort(deps.inv.items, this._slotFilter || "all", "all")
            .filter(it => QUALITY_ORDER.indexOf(it.quality) >= minRank);
        if (!this._list.some(it => it.uid === this._selUid)) {
            this._selUid = -1;
        }
        // 60 格都画出来（空格子也显示），和容量一致
        this._itemList.numItems = Math.max(deps.inv.capacity, this._list.length);
        this.refreshDetail();
        if (this._tipIndex >= 0) {
            this.showTip(this._tipIndex);
        }
    }

    private renderItem(index: number, render: ItemRender): void {
        const it = index < this._list.length ? this._list[index] : null;
        const rd = RenderData.create();
        rd.id = it ? it.uid : -1;
        rd.param0 = index;
        if (it) {
            rd.data = { icon: UIConst.equipIcon(it.templateId), quality: it.quality, level: it.level, selected: it.uid === this._selUid };
        }
        render.renderData = rd;
    }

    private refreshDetail(): void {
        const deps = PanelHost.deps;
        const sel = this.selectedItem();
        if (!sel) {
            this._detail.text = PanelHost.ubb([{ text: UIString.PICK_ITEM, color: PANEL_COLOR.dim }]);
            this._btnAct1.visible = false;
            this._btnAct2.visible = false;
            this.applyStatus();
            return;
        }
        const lines = itemLines(sel, deps.rules).concat(detailCompareLines(sel, deps.inv, deps.rules));
        this._detail.text = PanelHost.ubb(lines);
        const acts = detailActions(sel, null);
        this.setActButton(this._btnAct1, acts[0] ? acts[0].label : null);
        this.setActButton(this._btnAct2, acts[1] ? acts[1].label : null);
        if (acts.length === 1) {
            // 按钮带缩放按下效果，轴心在中心；改宽度要忽略轴心，否则会向左偏
            this._btnAct1.setSize(this._btnAct2.x + this._btnAct2.width - this._btnAct1.x, this._btnAct1.height, true);
        }
        this.applyStatus();
    }

    private setActButton(btn: fgui.GButton, label: string | null): void {
        btn.visible = !!label;
        if (!label) {
            return;
        }
        btn.title = label;
        btn.setSize(BagUI.ACT_W, btn.height, true);
    }

    private onItemClick(item: ItemRender): void {
        const it = this.itemAtRender(item);
        this._selUid = it && it.uid !== this._selUid ? it.uid : -1;
        this.setStatus("", false);
        this._itemList.refreshVirtualList();
        this.refreshDetail();
    }

    private onAct1(): void {
        this.act(0);
    }

    private onAct2(): void {
        this.act(1);
    }

    private act(i: number): void {
        const deps = PanelHost.deps;
        const it = this.selectedItem();
        if (!deps || !it) {
            return;
        }
        const a = detailActions(it, null)[i];
        if (!a) {
            return;
        }
        const err = runAction(deps.inv, it, a);
        if (err) {
            this.setStatus(err, false);
            this.refresh();
            return;
        }
        this.setStatus(UIString.fmt(UIString.EQUIPPED, EQUIP_SLOT_NAMES[a.slot], itemName(it)), true);
        this._selUid = -1;
        this.refresh();
    }

    private selectedItem(): PanelItem | null {
        for (const it of this._list) {
            if (it.uid === this._selUid) {
                return it;
            }
        }
        return null;
    }

    private itemAtRender(render: ItemRender): PanelItem | null {
        const rd = render ? render.renderData : null;
        if (!rd) {
            return null;
        }
        const index = rd.param0 as number;
        return index >= 0 && index < this._list.length ? this._list[index] : null;
    }

    // ── 筛选 ──

    private onSlotChip(evt: Laya.Event): void {
        const i = this._slotChips.indexOf(fgui.GObject.cast(evt.currentTarget) as fgui.GButton);
        if (i < 0) {
            return;
        }
        this._slotFilter = BagUI.SLOT_CHIPS[i][1];
        this.hideTip();
        this.refresh();
    }

    private onQualityChip(evt: Laya.Event): void {
        const i = this._qualityChips.indexOf(fgui.GObject.cast(evt.currentTarget) as fgui.GButton);
        if (i < 0) {
            return;
        }
        this._minQuality = BagUI.QUALITY_CHIPS[i][1];
        this.hideTip();
        this.refresh();
    }

    private refreshChips(): void {
        BagUI.SLOT_CHIPS.forEach((c, i) => {
            this._slotChips[i].selected = c[1] === this._slotFilter;
        });
        BagUI.QUALITY_CHIPS.forEach((c, i) => {
            this._qualityChips[i].selected = c[1] === this._minQuality;
        });
    }

    // ── 素材页 ──

    private refreshMats(): void {
        this._mats = materialRows(PanelHost.deps.inv);
        this._matList.numItems = this._mats.length;
        this._matEmpty.visible = this._mats.length === 0;
    }

    private renderMat(index: number, render: MaterialRender): void {
        const m = this._mats[index];
        const def = m ? MATERIALS[m.id] : null;
        const rd = RenderData.create();
        if (m) {
            const area = def ? def.area : "";
            rd.data = {
                icon: UIConst.matIcon(m.id), name: m.name, count: m.count, full: m.full,
                sub: def && def.rare ? UIString.fmt(UIString.MAT_RARE, area) : UIString.fmt(UIString.MAT_AREA, area),
            };
        }
        render.renderData = rd;
    }

    private onTabChanged(): void {
        this.hideTip();
        this.cancelPress();
        this.refresh();
    }

    // ── 对比提示框（电脑悬停、手机长按） ──

    private onStageMove(): void {
        const deps = PanelHost.deps;
        if (!deps || deps.touch || this._tab.selectedIndex !== 0) {
            return;
        }
        const i = this.slotIndexAtMouse();
        if (i === this._tipIndex) {
            return;
        }
        if (i < 0) {
            this.hideTip();
            return;
        }
        this.showTip(i);
    }

    private onStageDown(): void {
        const deps = PanelHost.deps;
        if (!deps || !deps.touch || this._tab.selectedIndex !== 0) {
            return;
        }
        this._pressIndex = this.slotIndexAtMouse();
        Laya.timer.clear(this, this.onLongPress);
        if (this._pressIndex < 0) {
            return;
        }
        Laya.timer.once(LONG_PRESS_TIME * 1000, this, this.onLongPress);
    }

    private onStageUp(): void {
        const deps = PanelHost.deps;
        if (!deps || !deps.touch) {
            return;
        }
        this.cancelPress();
        this.hideTip();
    }

    private onLongPress(): void {
        if (this._pressIndex >= 0) {
            this.showTip(this._pressIndex);
        }
    }

    private cancelPress(): void {
        this._pressIndex = -1;
        Laya.timer.clear(this, this.onLongPress);
    }

    /** 鼠标下面是第几个装备（列表下标）；不在有装备的格子上返回 -1 */
    private slotIndexAtMouse(): number {
        const list = this._itemList;
        const p = list.globalToLocal(Laya.stage.mouseX, Laya.stage.mouseY);
        if (p.x < 0 || p.y < 0 || p.x >= list.width || p.y >= list.height) {
            return -1;
        }
        const lx = p.x + list.scrollPane.posX;
        const ly = p.y + list.scrollPane.posY;
        for (let i = 0; i < list.numChildren; i++) {
            const child = list.getChildAt(i);
            if (lx < child.x || ly < child.y || lx >= child.x + child.width || ly >= child.y + child.height) {
                continue;
            }
            const index = list.childIndexToItemIndex(i);
            return index < this._list.length ? index : -1;
        }
        return -1;
    }

    private showTip(index: number): void {
        const deps = PanelHost.deps;
        const it = index >= 0 && index < this._list.length ? this._list[index] : null;
        if (!deps || !it) {
            this.hideTip();
            return;
        }
        this._tipIndex = index;
        this._tooltipText.text = PanelHost.ubb(compareLines(it, deps.inv, deps.rules));
        this._tooltip.height = this._tooltipText.height + 24;
        const child = this.renderOfIndex(index);
        if (!child) {
            this.hideTip();
            return;
        }
        const ui = this._displayObject;
        const r = child.localToGlobalRect(0, 0, child.width, child.height);
        const tl = ui.globalToLocal(r.x, r.y);
        const br = ui.globalToLocal(r.x + r.width, r.y + r.height);
        const pos = tooltipPos(tl.x, tl.y, br.x - tl.x, br.y - tl.y, this._tooltip.width, this._tooltip.height, ui.width, ui.height);
        this._tooltip.setXY(pos.x, pos.y);
        this._tooltip.visible = true;
        ui.setChildIndex(this._tooltip, ui.numChildren - 1);
    }

    private renderOfIndex(index: number): fgui.GObject | null {
        const list = this._itemList;
        for (let i = 0; i < list.numChildren; i++) {
            if (list.childIndexToItemIndex(i) === index) {
                return list.getChildAt(i);
            }
        }
        return null;
    }

    private hideTip(): void {
        this._tipIndex = -1;
        if (this._tooltip) {
            this._tooltip.visible = false;
        }
    }

    // ── 状态行 ──

    private setStatus(text: string, ok: boolean): void {
        this._statusText = text;
        this._statusOk = ok;
    }

    private applyStatus(): void {
        this._status.text = this._statusText;
        this._status.color = this._statusOk ? BagUI.STATUS_OK : PANEL_COLOR.warn;
    }
}
