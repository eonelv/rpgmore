import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * QuestRenderData - 任务追踪一条（放在 RenderData.data 里）
 */
export interface QuestRenderData {
    /** "main" 为主线，其余为支线 */
    kind: string;
    name: string;
    /** 已格式化好的步骤行 */
    step: string;
    /** 距离文本 */
    dist: string;
    /** 任务名颜色（主线暖金、支线正文色） */
    color: string;
}

/**
 * QuestRender - 任务栏的一条（MainHud/QuestRender，38 高）：距离（左）、任务名（右）、步骤
 */
export class QuestRender extends RenderBase {
    private _kind: fgui.Controller;
    private _questName: fgui.GTextField;
    private _step: fgui.GTextField;
    private _dist: fgui.GTextField;

    protected onConstruct(): void {
        super.onConstruct();
        this._kind = this.getController("kind");
        this._questName = this.getChild("title").asTextField;
        this._step = this.getChild("step").asTextField;
        this._dist = this.getChild("dist").asTextField;
        this.getChild("bg").visible = false;
        this._questName.stroke = this._step.stroke = this._dist.stroke = 0;
        this._questName.bold = true;
        this._step.color = "#482617";
        this._dist.color = "#065954";
    }

    public set renderData(rd: RenderData) {
        super.renderData = rd;
        const d = rd ? rd.data as QuestRenderData : null;
        if (!d) {
            this._questName.text = "";
            this._step.text = "";
            this._dist.text = "";
            return;
        }
        this._kind.selectedIndex = d.kind === "main" ? 0 : 1;
        this._questName.text = d.name;
        this._questName.color = d.color;
        this._step.text = d.step;
        this._dist.text = d.dist;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
