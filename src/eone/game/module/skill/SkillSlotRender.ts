import { leatherRow } from "../common/Illustration";
import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * SkillSlotRenderData - 技能栏的一个槽（放在 RenderData.data 里）。
 */
export interface SkillSlotRenderData {
    /** 槽下标（0 起） */
    slot: number;
    /** 第一行：槽名和按键 */
    title: string;
    /** 装的技能名（空槽、未开放时是提示文字） */
    skillName: string;
    /** 图标 url（空槽为空串） */
    icon: string;
    /** 第三行：冷却或开放等级 */
    info: string;
    /** 已开放（没开放时整格变暗） */
    open: boolean;
    /** 当前选中的槽 */
    selected: boolean;
}

/**
 * SkillSlotRender - 技能栏的一个槽（Skill/SkillSlotRender）。点一下选中（由 SkillUI 处理点击），选中时显示金色边框。
 */
export class SkillSlotRender extends RenderBase {
    private _iconLoader: fgui.GLoader;
    private _slotName: fgui.GTextField;
    private _skillName: fgui.GTextField;
    private _info: fgui.GTextField;
    private _sel: fgui.Controller;

    protected onConstruct(): void {
        super.onConstruct();
        leatherRow(this);
        this._iconLoader = this.getChild("icon").asLoader;
        this._slotName = this.getChild("slotName").asTextField;
        this._skillName = this.getChild("skillName").asTextField;
        this._info = this.getChild("info").asTextField;
        this._sel = this.getController("sel");
    }

    protected onRenderRelease(): void {
        this._iconLoader.url = null;
    }

    public set renderData(data: RenderData) {
        super.renderData = data;
        const d = data ? data.data as SkillSlotRenderData : null;
        if (!d) {
            this._iconLoader.url = null;
            this._slotName.text = "";
            this._skillName.text = "";
            this._info.text = "";
            this._sel.selectedIndex = 0;
            this.grayed = false;
            return;
        }
        this._iconLoader.url = d.icon || null;
        this._slotName.text = d.title;
        this._skillName.text = d.skillName;
        this._info.text = d.info;
        this._sel.selectedIndex = d.selected ? 1 : 0;
        this.grayed = !d.open;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
