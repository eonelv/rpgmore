import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";
import { ItemRender } from "../common/ItemRender";

/**
 * MaterialRenderData - 素材袋一行（放在 RenderData.data 里）
 */
export interface MaterialRenderData {
    icon: string;
    name: string;
    /** 第二行：产地、"稀有" */
    sub: string;
    count: number;
    /** 到了上限（数量显示成警告色） */
    full: boolean;
}

/**
 * MaterialRender - 素材袋的一行（Bag/MaterialRender）：图标格、名字、产地、数量
 */
export class MaterialRender extends RenderBase {
    private static readonly COLOR_COUNT = "#f1e2b4";
    private static readonly COLOR_FULL = "#ffb347";

    private _item: ItemRender;
    private _titleText: fgui.GTextField;
    private _area: fgui.GTextField;
    private _count: fgui.GTextField;

    protected onConstruct(): void {
        super.onConstruct();
        this._item = this.getChild("item") as ItemRender;
        this._titleText = this.getChild("title").asTextField;
        this._area = this.getChild("area").asTextField;
        this._count = this.getChild("count").asTextField;
    }

    protected onRenderRelease(): void {
        this._item.show(null);
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as MaterialRenderData : null;
        if (!d) {
            this._item.show(null);
            this._titleText.text = "";
            this._area.text = "";
            this._count.text = "";
            return;
        }
        this._item.show({ icon: d.icon, quality: null });
        this._titleText.text = d.name;
        this._area.text = d.sub;
        this._count.text = String(d.count);
        this._count.color = d.full ? MaterialRender.COLOR_FULL : MaterialRender.COLOR_COUNT;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
