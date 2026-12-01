import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { UIConst } from "./UIConst";

/**
 * ItemRenderData - ItemRender 显示用的数据（放在 RenderData.data 里）
 */
export interface ItemRenderData {
    /** 图标 URL（外部图片路径或 ui://） */
    icon: string;
    /** 品质 id；null = 不画品质框（素材） */
    quality: string | null;
    /** 角标：装备写等级，素材写数量；0 = 不显示 */
    level?: number;
    count?: number;
    /** 是否已装备（显示"装"标） */
    equipped?: boolean;
    /** 是否新获得（右上红点） */
    isNew?: boolean;
    /** 是否选中 */
    selected?: boolean;
}

/**
 * ItemRender - 物品格子（Common/ItemRender）：品质框、图标、等级或数量、已装备标、新获得红点、选中框。
 * 背包装备格、角色装备栏、素材行都用它。数据通过 renderData.data（ItemRenderData）传入，null 显示空格子。
 */
export class ItemRender extends RenderBase {
    private _iconLoader: fgui.GLoader;
    private _lv: fgui.GTextField;
    private _eqTag: fgui.GObject;
    private _eqText: fgui.GTextField;
    private _newDot: fgui.GObject;
    private _quality: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        this._iconLoader = this.getChild("icon").asLoader;
        this._lv = this.getChild("lv").asTextField;
        this._eqTag = this.getChild("eqTag");
        this._eqText = this.getChild("eqText").asTextField;
        this._newDot = this.getChild("newDot");
        this._quality = this.getController("quality");
        this._eqText.text = UIString.EQUIPPED_TAG;
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        this.show(data ? data.data as ItemRenderData : null);
    }

    public get renderData(): RenderData {
        return super.renderData;
    }

    /** 直接设置显示（不经过 RenderData，角色装备栏这种固定格子用）。null 显示空格子 */
    public show(d: ItemRenderData | null): void {
        if (!d) {
            this._iconLoader.url = null;
            this._quality.selectedIndex = 0;
            this._lv.text = "";
            this.setFlags(false, false);
            this.selected = false;
            return;
        }
        this._iconLoader.url = d.icon;
        this._quality.selectedIndex = d.quality ? (UIConst.QUALITY_PAGE[d.quality] || 0) : 0;
        if (d.count) {
            this._lv.text = String(d.count);
        } else if (d.level) {
            this._lv.text = UIString.LV + d.level;
        } else {
            this._lv.text = "";
        }
        this.setFlags(!!d.equipped, !!d.isNew);
        this.selected = !!d.selected;
    }

    private setFlags(equipped: boolean, isNew: boolean): void {
        this._eqTag.visible = equipped;
        this._eqText.visible = equipped;
        this._newDot.visible = isNew;
    }
}
