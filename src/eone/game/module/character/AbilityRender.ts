import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * AbilityRenderData - 世界能力一格（放在 RenderData.data 里）
 */
export interface AbilityRenderData {
    icon: string;
    caption: string;
    lit: boolean;
}

/**
 * AbilityRender - 世界能力墙的一格（Character/AbilityRender）：圆框、图标（没获得是剪影）、名字
 */
export class AbilityRender extends RenderBase {
    private static readonly COLOR_ON = "#075952";
    private static readonly COLOR_OFF = "#794728";

    private _iconLoader: fgui.GLoader;
    private _titleText: fgui.GTextField;
    private _lit: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        this._iconLoader = this.getChild("icon").asLoader;
        this._titleText = this.getChild("title").asTextField;
        this._titleText.stroke = 0;
        this._titleText.fontSize = 14;
        this._iconLoader.setSize(54, 54);
        this._iconLoader.setXY(5, 2);
        this._lit = this.getController("lit");
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as AbilityRenderData : null;
        if (!d) {
            this._iconLoader.url = null;
            this._titleText.text = "";
            return;
        }
        this._iconLoader.url = d.icon;
        this._titleText.text = d.caption;
        this._titleText.color = d.lit ? AbilityRender.COLOR_ON : AbilityRender.COLOR_OFF;
        this._lit.selectedIndex = d.lit ? 1 : 0;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
