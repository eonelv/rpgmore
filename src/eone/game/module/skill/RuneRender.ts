import { leatherRow } from "../common/Illustration";
import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * RuneRenderData - 符文列表的一格（放在 RenderData.data 里，任务 5.6b）。
 */
export interface RuneRenderData {
    /** 符文 id */
    id: string;
    /** 名字（带 A/B/C 列） */
    name: string;
    /** 图标 url */
    icon: string;
    /** 右上角的状态：已装备 / 已获得 / 未获得 */
    state: string;
    /** 效果说明 */
    desc: string;
    /** 来源说明 */
    source: string;
    /** 已获得（没获得时整格变暗） */
    owned: boolean;
    /** 正装着 */
    equipped: boolean;
}

/**
 * RuneRender - 符文列表的一格（Skill/RuneRender）：图标、名字、状态、效果、来源。点一下装备（由 SkillUI 处理点击）。
 */
export class RuneRender extends RenderBase {
    private _iconLoader: fgui.GLoader;
    private _nameText: fgui.GTextField;
    private _state: fgui.GTextField;
    private _desc: fgui.GRichTextField;
    private _source: fgui.GTextField;
    private _equipped: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        leatherRow(this);
        this._iconLoader = this.getChild("icon").asLoader;
        this._nameText = this.getChild("runeName").asTextField;
        this._state = this.getChild("state").asTextField;
        this._desc = this.getChild("desc") as fgui.GRichTextField;
        this._source = this.getChild("source").asTextField;
        this._equipped = this.getController("equipped");
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as RuneRenderData : null;
        if (!d) {
            this._iconLoader.url = null;
            this._nameText.text = "";
            this._state.text = "";
            this._desc.text = "";
            this._source.text = "";
            this._equipped.selectedIndex = 0;
            this.grayed = false;
            return;
        }
        this._iconLoader.url = d.icon || null;
        this._nameText.text = d.name;
        this._state.text = d.state;
        this._desc.text = d.desc;
        this._source.text = d.source;
        this._equipped.selectedIndex = d.equipped ? 1 : 0;
        this.grayed = !d.owned;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
