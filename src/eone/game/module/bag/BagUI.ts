import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { ItemRender } from "../common/ItemRender";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { MATERIALS } from "../../../../data/Materials";
import { ITEM_TEMPLATES, ItemSlot, Quality, QUALITY_ORDER } from "../../../../data/Items";
import {
    EQUIP_SLOT_NAMES, LoadNotice, PanelItem, detailActions, filterSort, itemLines, itemName,
    MaterialRow, materialRows, runAction,
} from "../../../../ui/panels/PanelData";
import { compareLines } from "../../../../ui/panels/Compare";
import { LONG_PRESS_TIME, tooltipPos } from "../../../../ui/panels/Widgets";

/**
 * BagUI - 背包（Bag/BagUI）：装备、素材两个页签。
 *
 * - 装备页：部位、品质筛选（品质按"这一档及以上"），60 格（ItemRender，虚拟列表），右侧详情（装备属性 + 和身上的对比）、
 *   一个"装备"按钮。电脑上悬停格子弹出对比提示框，手机上长按弹出。
 * - 素材页：素材袋（ItemRender），按素材表顺序，可选中看来源。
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
    private static readonly STATUS_OK = "#35701a";
    private _tall = false;
    private _shell: fgui.GLoader;
    private _tabs: fgui.GLoader;
    private _paper: fgui.GLoader;
    private _filterBg: fgui.GLoader;
    private _filter: fgui.GButton;
    private _filtersOpen = false;
    private _matIndex = 0;

    private readonly _loadNotice = new LoadNotice();

    private _tab: fgui.Controller;
    private _itemList: fgui.GList;
    private _matList: fgui.GList;
    private _gold: fgui.GTextField;
    private _count: fgui.GRichTextField;
    private _notice: fgui.GTextField;
    private _preview: fgui.GLoader;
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
        this._gold = ui.getChild("gold").asTextField;
        this._count = ui.getChild("count") as fgui.GRichTextField;
        this._notice = ui.getChild("notice").asTextField;
        this._status = ui.getChild("status").asTextField;
        this._btnAct1 = ui.getChild("btnAct1").asButton;
        this._btnAct2 = ui.getChild("btnAct2").asButton;
        this.setupArt(ui);
        this._tooltip = ui.getChild("tooltip").asCom;
        this._tooltipText = this._tooltip.getChild("title") as fgui.GRichTextField;
        this._count.ubbEnabled = true;
        PanelHost.ink(this._tooltipText);
        this._tooltipText.fontSize = 16;
        this._tooltip.getChild("bg").visible = false;
        BagUI.sprite(this._tooltip, "paperTip", "paper", 0);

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
        this._matList.defaultItem = this._itemList.defaultItem;
        this._matList.on(fgui.Events.CLICK_ITEM, this, this.onMatClick);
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

    /** 06、09 号稿分别以原始图集坐标布局，整组缩放，点击和比较框共用同一坐标系。 */
    public onResize(): void {
        super.onResize();
        const ui = this._displayObject;
        const W = Laya.stage.width, H = Laya.stage.height;
        const tall = this._tall = H > W;
        ui.setSize(tall ? 941 : 1670, tall ? 1672 : 941);
        const scale = Math.min(W / ui.width, H / ui.height);
        ui.setScale(scale, scale);
        ui.setXY((W - ui.width * scale) / 2, (H - ui.height * scale) / 2);

        const place = BagUI.place;
        this._shell.url = BagUI.art(tall ? "tall" : "wide");
        place(this._shell, 0, 0, ui.width, ui.height);
        place(this._paper, tall ? 49 : 956, tall ? 1034 : 209, tall ? 843 : 573, tall ? 524 : 646);
        place(this._tabs, tall ? 163 : 241, tall ? 189 : 146, tall ? 548 : 531, 98);
        place(ui.getChild("tabEquip"), tall ? 165 : 241, tall ? 190 : 146, 270, 94);
        place(ui.getChild("tabMat"), tall ? 449 : 516, tall ? 190 : 146, 254, 94);
        place(ui.getChild("btnClose"), tall ? 800 : 1497, tall ? 88 : 52, 104, 104);
        place(this._gold, tall ? 586 : 1254, tall ? 108 : 73, 160, 65);
        place(this._filter, tall ? 720 : 797, tall ? 204 : 157, tall ? 136 : 145, 70);
        place(this._count, tall ? 125 : 236, tall ? 1570 : 846, 280, 55);
        place(this._notice, tall ? 516 : 896, tall ? 1570 : 848, tall ? 340 : 510, 56);
        place(this._status, tall ? 130 : 991, tall ? 1363 : 647, tall ? 680 : 505, 43);

        // 64 设计单位一格，虚拟列表始终按原格宽计算行列和滚动距离。
        for (const list of [this._itemList, this._matList]) {
            const columns = tall ? 6 : 7, rows = tall ? 6 : 5;
            list.lineGap = list.columnGap = 4;
            list.columnCount = columns;
            place(list, tall ? 112 : 166, tall ? 311 : 270, columns * 68 - 4, rows * 68 - 4);
            list.setScale((tall ? 744 : 774) / list.width, (tall ? 690 : 535) / list.height);
        }
        this._tooltip.setScale(1.45, 1.45);
        this.hideTip();
        this.refresh();
    }

    private static art(id: string): string { return "resources/ui/bag/" + id + ".png"; }

    private static place(obj: fgui.GObject, x: number, y: number, w: number, h: number): void {
        obj.setSize(w, h, true);
        obj.setXY(x, y);
    }

    private static sprite(parent: fgui.GComponent, name: string, source: string, index = parent.numChildren): fgui.GLoader {
        let image = parent.getChild(name) as fgui.GLoader;
        if (!image) {
            image = new fgui.GLoader();
            image.name = name;
            image.touchable = false;
            image.fill = fgui.LoaderFillType.ScaleFree;
            parent.addChildAt(image, index);
        }
        if (source) image.url = BagUI.art(source);
        return image;
    }

    private setupArt(ui: fgui.GComponent): void {
        for (const name of ["frame", "detail", "detailBg", "matEmpty", "tabLine", "goldIco"]) {
            ui.getChild(name).visible = false;
        }
        this._shell = BagUI.sprite(ui, "leather", "", 0);
        this._paper = BagUI.sprite(ui, "sheet", "paper", 1);
        this._tabs = BagUI.sprite(ui, "tabArt", "", 2);
        this._preview = BagUI.sprite(ui, "illustration", "", 3);
        this._preview.align = "center";
        this._preview.verticalAlign = "middle";
        this._preview.fill = fgui.LoaderFillType.Scale;
        for (const name of ["tabEquip", "tabMat", "btnClose"]) {
            const btn = ui.getChild(name).asButton;
            btn.opaque = true;
            for (let i = 0; i < btn.numChildren; i++) btn.getChildAt(i).visible = false;
        }
        this._filter = ui.getChild("filterToggle") as fgui.GButton;
        if (!this._filter) {
            this._filter = fgui.UIPackage.createObject(UIConst.PKG_COMMON, "BtnWarm").asButton;
            this._filter.name = "filterToggle";
            ui.addChild(this._filter);
        }
        this._filterBg = BagUI.sprite(ui, "filters", "filters");
        this._filterBg.touchable = true;
        this._filter.titleFontSize = 28;
        this._filter.onClick(this, this.toggleFilters);
        for (const button of [this._btnAct1, this._btnAct2]) {
            button.getChild("bg").visible = false;
            button.getChild("bgDown").visible = false;
            BagUI.sprite(button, "brass", "action", 0);
            const caption = button.getChild("title").asTextField;
            caption.letterSpacing = 0;
            caption.stroke = 3;
            caption.strokeColor = "#54230e";
            caption.bold = true;
            caption.color = "#fff0bc";
        }
        this._detail = ui.getChild("paperText") as fgui.GRichTextField;
        if (!this._detail) {
            this._detail = new fgui.GRichTextField();
            this._detail.name = "paperText";
            this._detail.ubbEnabled = true;
            this._detail.autoSize = fgui.AutoSizeType.None;
            this._detail.align = "center";
            this._detail.touchable = false;
            ui.addChild(this._detail);
        }
        this._detail.leading = 5;
        this._count.fontSize = 27;
        this._count.color = "#ffdda0";
        this._notice.fontSize = 21;
        this._status.fontSize = 24;
        this._status.align = this._gold.align = "center";
        this._gold.bold = true;
        this._gold.color = "#ffdc75";
        this._gold.strokeColor = "#57240b";
        this._gold.stroke = 3;
        PanelHost.ink(this._status);
        this._filtersOpen = false;
    }

    private toggleFilters(): void {
        this._filtersOpen = !this._filtersOpen;
        this.hideTip();
        this.refreshChips();
    }

    private layoutPreview(url: string, title: string, body: string, rows: number, color = "#672773"): void {
        const tall = this._tall, place = BagUI.place;
        const artHeight = tall ? 300 : Math.max(62, Math.min(345, 410 - 33 * rows));
        const textY = tall ? 1090 : 200 + artHeight;
        const textH = (tall ? 1360 : this._statusText ? 648 : 678) - textY;
        this._preview.url = url;
        const top = url === BagUI.art("empty") ? 249 : 185;
        place(this._preview, tall ? 94 : 984, tall ? 1074 : top, tall ? 350 : 518, tall ? 300 : artHeight - (top - 185));
        place(this._detail, tall ? 427 : 1006, textY, tall ? 422 : 474, textH);
        const font = Math.max(19, Math.min(31, Math.floor((textH - 64) / Math.max(1, rows)) - 5));
        this._detail.fontSize = font;
        const ornament = title.length <= 6 ? "[color=#a66532]◇[/color]" : "";
        this._detail.text = ornament + " [size=42][b][color=" + color + "]" + title +
            "[/color][/b][/size] " + ornament + "\n" + body;
    }

    private action(button: fgui.GButton, label: string, second = false, pair = false): void {
        button.visible = !!label;
        if (!label) return;
        const w = pair ? (this._tall ? 310 : 246) : (this._tall ? 480 : 380);
        const center = this._tall ? 470 : 1243;
        button.title = label;
        button.titleFontSize = pair ? 29 : label.length > 3 ? 38 : 52;
        BagUI.place(button, center + (pair ? (second ? 0 : -w) : -w / 2), this._tall ? 1390 : 685, w, 122);
        BagUI.place(button.getChild("brass"), 0, 0, w, 122);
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
        this._filter.offClick(this, this.toggleFilters);
        this._matList.off(fgui.Events.CLICK_ITEM, this, this.onMatClick);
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
        this._gold.text = Math.floor(Math.max(0, deps.gold.gold)).toLocaleString("en-US");
        this._gold.fontSize = Math.min(42, Math.floor(245 / this._gold.text.length));
        this._tabs.url = BagUI.art(this._tab.selectedIndex === 0 ? "equip" : "mat");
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
            this._selUid = this._list.length ? this._list[0].uid : -1;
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
        this.drawSlot(render, !it);
        render.renderData = rd;
    }

    private refreshDetail(): void {
        const deps = PanelHost.deps;
        const sel = this.selectedItem();
        if (!sel) {
            const filtered = !this._list.length && !!(this._slotFilter || this._minQuality);
            this.layoutPreview(BagUI.art("empty"), filtered ? "没有符合条件的装备" : this._list.length ? "选择装备" : "背包空空",
                filtered ? "试试其他部位或品质" : this._list.length ? "点选物品查看属性" : "获得的装备会收在这里", 1);
            this.action(this._btnAct1, filtered ? "清除筛选" : "");
            this._btnAct2.visible = false;
            this.applyStatus();
            return;
        }
        const lines = itemLines(sel, deps.rules).slice(1);
        const colors = { white: "#54301e", green: "#24612b", blue: "#164a80", purple: "#672773", orange: "#993c08" };
        const template = ITEM_TEMPLATES[sel.templateId];
        const icon = sel.templateId === "bow_longwind" ? BagUI.art("longwind") :
            template && /^icon_(bow_01|armor_0[12]|trinket_0[12])$/.test(template.icon)
                ? BagUI.art(template.icon) : UIConst.equipIcon(sel.templateId);
        this.layoutPreview(icon, itemName(sel), PanelHost.paper(lines), lines.length, colors[sel.quality]);
        const acts = detailActions(sel, null);
        this.action(this._btnAct1, acts[0] ? acts[0].label : "", false, acts.length === 2);
        this.action(this._btnAct2, acts[1] ? acts[1].label : "", true, true);
        this.applyStatus();
    }

    private drawSlot(render: ItemRender, empty: boolean): void {
        const stamp = BagUI.sprite(render, "windmill", "slot", 1);
        BagUI.place(stamp, 0, 0, 64, 64);
        stamp.visible = empty;
        render.getChild("bg").visible = !empty;
    }

    private onItemClick(item: ItemRender): void {
        const it = this.itemAtRender(item);
        this._selUid = it ? it.uid : -1;
        if (this._filtersOpen) this.toggleFilters();
        this.setStatus("", false);
        this._itemList.refreshVirtualList();
        this.refreshDetail();
    }

    private onAct1(): void {
        if (!this._list.length && (this._slotFilter || this._minQuality)) {
            this._slotFilter = this._minQuality = null;
            this.setStatus("", false);
            this.refresh();
            return;
        }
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
        this._filtersOpen = false;
        this._slotFilter = BagUI.SLOT_CHIPS[i][1];
        this.hideTip();
        this.refresh();
    }

    private onQualityChip(evt: Laya.Event): void {
        const i = this._qualityChips.indexOf(fgui.GObject.cast(evt.currentTarget) as fgui.GButton);
        if (i < 0) {
            return;
        }
        this._filtersOpen = false;
        this._minQuality = BagUI.QUALITY_CHIPS[i][1];
        this.hideTip();
        this.refresh();
    }

    private refreshChips(): void {
        this._filter.visible = this._tab.selectedIndex === 0;
        this._filter.title = this._filtersOpen ? "收起" : this._slotFilter || this._minQuality ? "筛选 •" : "筛选";
        const ui = this._displayObject;
        this._filterBg.visible = this._filter.visible && this._filtersOpen;
        if (this._filterBg.visible) {
            ui.setChildIndex(this._filterBg, ui.numChildren - 1);
            BagUI.place(this._filterBg, this._tall ? 96 : 177, this._tall ? 292 : 248, 754, 164);
        }
        const chips = this._slotChips.concat(this._qualityChips);
        chips.forEach((chip, i) => {
            chip.visible = this._filter.visible && this._filtersOpen;
            if (!chip.visible) return;
            ui.setChildIndex(chip, ui.numChildren - 1);
            chip.setScale(2.1, 2.2);
            const slotCount = this._slotChips.length;
            const column = i < slotCount ? i : i - slotCount;
            chip.setXY((this._tall ? 127 : 208) + column * 140, (this._tall ? 310 : 266) + (i < slotCount ? 0 : 65));
        });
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
        this._matIndex = Math.max(0, Math.min(this._matIndex, this._mats.length - 1));
        this._count.text = "素材  " + this._mats.length + " 种";
        this._matList.numItems = Math.max(this._tall ? 36 : 35, this._mats.length);
        const m = this._mats[this._matIndex];
        if (!m) {
            this.layoutPreview(BagUI.art("empty"), "素材袋空空", "采集的素材会收在这里", 1);
            return;
        }
        const def = MATERIALS[m.id];
        const area = def ? UIString.fmt(def.rare ? UIString.MAT_RARE : UIString.MAT_AREA, def.area) : "";
        const large = ["oak", "plantain", "copper", "wolfHide", "creekFish", "windbell", "daisy", "maple"];
        const icon = large.indexOf(m.id) >= 0 ? BagUI.art("icon_mat_" + m.id) : UIConst.matIcon(m.id);
        this.layoutPreview(icon, m.name, area + "\n持有  " + m.count + (m.full ? "（已满）" : ""), 2);
    }

    private onMatClick(item: ItemRender): void {
        const index = item.renderData.param0 as number;
        if (index >= this._mats.length) return;
        this._matIndex = index;
        this.refreshMats();
    }

    private renderMat(index: number, render: ItemRender): void {
        const m = this._mats[index];
        const rd = RenderData.create();
        rd.param0 = index;
        if (m) rd.data = { icon: UIConst.matIcon(m.id), quality: null, count: m.count, selected: this._matIndex === index };
        this.drawSlot(render, !m);
        render.renderData = rd;
    }

    private onTabChanged(): void {
        this._filtersOpen = false;
        this.hideTip();
        this.cancelPress();
        this.refresh();
    }

    // ── 对比提示框（电脑悬停、手机长按） ──

    private onStageMove(): void {
        const deps = PanelHost.deps;
        if (this._filtersOpen || !deps || deps.touch || this._tab.selectedIndex !== 0) {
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
        if (this._filtersOpen || !deps || !deps.touch || this._tab.selectedIndex !== 0) {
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
        this._tooltipText.text = PanelHost.paper(compareLines(it, deps.inv, deps.rules));
        this._tooltip.height = this._tooltipText.height + 30;
        BagUI.place(this._tooltip.getChild("paperTip"), 0, 0, this._tooltip.width, this._tooltip.height);
        const child = this.renderOfIndex(index);
        if (!child) {
            this.hideTip();
            return;
        }
        const ui = this._displayObject;
        const r = child.localToGlobalRect(0, 0, child.width, child.height);
        const tl = ui.globalToLocal(r.x, r.y);
        const br = ui.globalToLocal(r.x + r.width, r.y + r.height);
        const pos = tooltipPos(tl.x, tl.y, br.x - tl.x, br.y - tl.y, this._tooltip.width * this._tooltip.scaleX, this._tooltip.height * this._tooltip.scaleY, ui.width, ui.height);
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
        this._status.color = this._statusOk ? BagUI.STATUS_OK : "#b82319";
    }
}
