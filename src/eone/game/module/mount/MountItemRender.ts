import { leatherRow } from "../common/Illustration";
import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";
import { MountRowData } from "./MountHost";

/**
 * MountItemRender - 坐骑列表的一行（Mount/MountItem）：名字、毛色、状态、说明。当前坐骑描金边（sel 控制器），
 * 没驯服的变暗。点击由 MountUI 处理。
 */
export class MountItemRender extends RenderBase {
    private _nameText: fgui.GTextField;
    private _coat: fgui.GTextField;
    private _tag: fgui.GTextField;
    private _desc: fgui.GRichTextField;
    private _sel: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        leatherRow(this);
        this._nameText = this.getChild("mountName").asTextField;
        this._coat = this.getChild("coat").asTextField;
        this._tag = this.getChild("tag").asTextField;
        this._desc = this.getChild("desc") as fgui.GRichTextField;
        this._sel = this.getController("sel");
        this.getChild("selFrame").asGraph.drawRect(2, "#f2c46e", "#094844", [8, 8, 8, 8]);
    }

    protected onRenderRelease(): void {
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as MountRowData : null;
        if (!d) {
            this._nameText.text = "";
            this._coat.text = "";
            this._tag.text = "";
            this._desc.text = "";
            this._sel.selectedIndex = 0;
            return;
        }
        this._nameText.text = d.name;
        this._coat.text = d.coat;
        this._tag.text = d.tag;
        this._desc.text = d.desc;
        this._sel.selectedIndex = d.current ? 1 : 0;
        this.grayed = !d.owned;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
