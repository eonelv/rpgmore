import { leatherRow } from "../common/Illustration";
import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * SkillRenderData - 技能列表的一格（放在 RenderData.data 里）。
 */
export interface SkillRenderData {
    /** 技能 id（SkillId） */
    id: string;
    /** 技能名 */
    name: string;
    /** 图标 url（没有图标为空串） */
    icon: string;
    /** 第二行：解锁等级、冷却、装在哪个槽 */
    info: string;
    /** 说明 */
    desc: string;
    /** 已学会（没学会时整格变暗） */
    learned: boolean;
    /** 已装在某个槽 */
    equipped: boolean;
}

/**
 * SkillRender - 技能列表的一格（Skill/SkillRender）：图标、名字、解锁和冷却、说明。点一下装到选中的槽（由 SkillUI 处理点击）。
 */
export class SkillRender extends RenderBase {
    private _iconLoader: fgui.GLoader;
    private _nameText: fgui.GTextField;
    private _info: fgui.GTextField;
    private _desc: fgui.GRichTextField;
    private _equipped: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        leatherRow(this);
        this._iconLoader = this.getChild("icon").asLoader;
        this._nameText = this.getChild("skillName").asTextField;
        this._info = this.getChild("info").asTextField;
        this._desc = this.getChild("desc") as fgui.GRichTextField;
        this._equipped = this.getController("equipped");
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as SkillRenderData : null;
        if (!d) {
            this._iconLoader.url = null;
            this._nameText.text = "";
            this._info.text = "";
            this._desc.text = "";
            this._equipped.selectedIndex = 0;
            this.grayed = false;
            return;
        }
        this._iconLoader.url = d.icon || null;
        this._nameText.text = d.name;
        this._info.text = d.info;
        this._desc.text = d.desc;
        this._equipped.selectedIndex = d.equipped ? 1 : 0;
        this.grayed = !d.learned;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
