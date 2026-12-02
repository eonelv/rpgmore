import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * TalentRenderData - 天赋一格（放在 RenderData.data 里）。tier/slot 用来在点击时定位要加哪一点。
 */
export interface TalentRenderData {
    /** 系 id（TalentTreeId） */
    tree: string;
    /** 层（1~5） */
    tier: number;
    /** 层内序号（0~2） */
    slot: number;
    /** 天赋名 */
    name: string;
    /** 说明（未生效的天赋已带"（未生效）"） */
    desc: string;
    /** 已点点数 */
    points: number;
    /** 这一层的点数上限 */
    max: number;
    /** 能不能点（false 时整格变暗） */
    canSpend: boolean;
}

/**
 * TalentRender - 天赋列表的一格（Talent/TalentRender）：名字、点数、说明。点一下加 1 点（由 TalentUI 处理点击）。
 */
export class TalentRender extends RenderBase {
    private _nameText: fgui.GTextField;
    private _points: fgui.GTextField;
    private _desc: fgui.GRichTextField;

    protected onConstruct(): void {
        super.onConstruct();
        this._nameText = this.getChild("talentName").asTextField;
        this._points = this.getChild("points").asTextField;
        this._desc = this.getChild("desc") as fgui.GRichTextField;
    }

    protected onRenderRelease(): void {
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as TalentRenderData : null;
        if (!d) {
            this._nameText.text = "";
            this._points.text = "";
            this._desc.text = "";
            return;
        }
        this._nameText.text = d.name;
        this._points.text = `${d.points}/${d.max}`;
        this._desc.text = d.desc;
        // 点不了的格子整体变暗，提示还没到门槛、没点或没开放
        this.grayed = !d.canSpend && d.points === 0;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
