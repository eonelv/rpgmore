import { bindFrame } from "../common/Illustration";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { PANEL_COLOR } from "../../../../ui/panels/PanelData";
import { MOUNTS } from "../../../../data/Mounts";
import { MountHost, MountRowData, mountRows, selectText, stableInfoText } from "./MountHost";
import { MountItemRender } from "./MountItemRender";

/**
 * MountUI - 坐骑面板（Mount/MountUI，任务 5.13；设计 06 §5）：马厩等级和容量、全部坐骑（已驯服的写毛色、标出当前坐骑，
 * 没驯服的写获取地点和前置），点已驯服的坐骑设为当前坐骑（按 X 召唤的那只）。
 *
 * 数据走 MountHost.deps（组装根注入）。打开关闭和天赋面板一样走 PanelHost.onOpen/onClose（暂停、挡输入）。
 * 面板注册（FunID、UILogic 的 registerUI 和 setExtension）和按键由规划者接线，见 docs/进度/5.13.md。
 */
export class MountUI extends CoreUI {
    private static readonly STATUS_OK = "#5CCB5F";

    private _stableInfo: fgui.GTextField;
    private _mountList: fgui.GList;
    private _status: fgui.GTextField;
    private _rows: MountRowData[] = [];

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
        return MountHost.PKG;
    }

    protected getUIName(): string {
        return "MountUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Center_Center;
        this._relationTypeY = fgui.RelationType.Middle_Middle;
        const ui = this._displayObject;
        bindFrame(ui);
        this._stableInfo = ui.getChild("stableInfo").asTextField;
        this._mountList = ui.getChild("mountList").asList;
        this._status = ui.getChild("status").asTextField;

        this._mountList.itemRenderer = Laya.Handler.create(this, this.renderMount, null, false);
        this._mountList.on(fgui.Events.CLICK_ITEM, this, this.onMountClick);

        this.setStatus("", false);
        this.refresh();
        PanelHost.onOpen("mount");
    }

    public onResize(): void {
        super.onResize();
        PanelHost.fit(this._displayObject);
    }

    protected onRemoved(): void {
        this._mountList.off(fgui.Events.CLICK_ITEM, this, this.onMountClick);
        this._mountList.itemRenderer = null;
        PanelHost.onClose("mount");
    }

    /** 驯服、选择、马厩升级后重画（没打开时直接返回） */
    public refresh(): void {
        if (!this.isOpenning()) {
            return;
        }
        const deps = MountHost.deps;
        if (!deps) {
            return;
        }
        this._rows = mountRows(deps.mount);
        this._stableInfo.text = stableInfoText(deps.stableLevel(), deps.mount.ownedIds.length);
        this._mountList.numItems = this._rows.length;
        this.applyStatus();
    }

    private renderMount(index: number, render: MountItemRender): void {
        const rd = RenderData.create();
        rd.data = this._rows[index];
        render.renderData = rd;
    }

    private onMountClick(item: MountItemRender): void {
        const d = item && item.renderData ? item.renderData.data as MountRowData : null;
        const deps = MountHost.deps;
        if (!d || !deps) {
            return;
        }
        const def = MOUNTS[d.id];
        const r = d.owned ? selectText(deps.mount.select(d.id), def, deps.mount.riding) : selectText("notOwnedRow", def, false);
        this.setStatus(r.text, r.ok);
        this.refresh();
    }

    private setStatus(text: string, ok: boolean): void {
        this._statusText = text;
        this._statusOk = ok;
    }

    private applyStatus(): void {
        this._status.text = this._statusText;
        this._status.color = this._statusOk ? MountUI.STATUS_OK : PANEL_COLOR.warn;
    }
}
