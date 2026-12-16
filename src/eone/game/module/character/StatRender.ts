import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * StatRenderData - 属性一行（放在 RenderData.data 里）
 */
export interface StatRenderData {
    icon: string;
    label: string;
    value: string;
    /** 数值颜色 */
    color: string;
}

/**
 * StatRender - 属性列表的一格（Character/StatRender）：图标、名字、数值
 */
export class StatRender extends RenderBase {
    private _iconLoader: fgui.GLoader;
    private _titleText: fgui.GTextField;
    private _value: fgui.GTextField;

    protected onConstruct(): void {
        super.onConstruct();
        this._iconLoader = this.getChild("icon").asLoader;
        this._titleText = this.getChild("title").asTextField;
        this._value = this.getChild("value").asTextField;
        this.width = 320;
        this.getChild("bg").visible = false;
        this._iconLoader.setSize(34, 32);
        this._iconLoader.setXY(0, 1);
        this._titleText.setXY(42, 0);
        this._titleText.width = 204;
        for (const field of [this._titleText, this._value]) {
            field.stroke = 0;
            field.color = "#482617";
            field.fontSize = 18;
        }
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as StatRenderData : null;
        if (!d) {
            this._iconLoader.url = null;
            this._titleText.text = "";
            this._value.text = "";
            return;
        }
        this._iconLoader.url = d.icon;
        this._titleText.text = d.label;
        this._value.text = d.value;
        this._value.color = d.color;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
