import { ChoiceRow, DIALOG_COLOR } from "../../../../ui/panels/DialogData";
import { RenderBase } from "../../RenderBase";
import { RenderData } from "../../RenderData";

/**
 * ChoiceRender - 对话选项的一行（Dialog/ChoiceRender）：标记圆（! … ×）、选项文字、小标签、快捷键。
 * RenderData.data 是 ui/panels/DialogData 的 ChoiceRow；key 为空时（手机）不显示键帽。
 */
export class ChoiceRender extends RenderBase {
    private static readonly KIND_PAGE: Readonly<Record<string, number>> = { quest: 0, talk: 1, bye: 2 };

    private _kind: fgui.Controller;
    private _titleText: fgui.GTextField;
    private _tag: fgui.GTextField;
    private _tagQuest: fgui.GObject;
    private _tagTalk: fgui.GObject;
    private _key: fgui.GTextField;
    private _keyBg: fgui.GObject;

    protected onConstruct(): void {
        super.onConstruct();
        this._kind = this.getController("kind");
        this._titleText = this.getChild("title").asTextField;
        this._tag = this.getChild("tag").asTextField;
        this._tagQuest = this.getChild("tagQuest");
        this._tagTalk = this.getChild("tagTalk");
        this._key = this.getChild("key").asTextField;
        this._keyBg = this.getChild("keyBg");
    }

    public set renderData(rd: RenderData) {
        super.renderData = rd;
        const d = rd ? rd.data as ChoiceRow : null;
        if (!d) {
            this._titleText.text = "";
            this._tag.text = "";
            this._key.text = "";
            return;
        }
        this._kind.selectedIndex = ChoiceRender.KIND_PAGE[d.kind];
        this._titleText.text = d.text;
        this._titleText.color = d.seen ? DIALOG_COLOR.mute : d.kind === "bye" ? DIALOG_COLOR.dim : DIALOG_COLOR.body;
        this._tag.text = d.tag;
        this._tag.color = d.seen ? DIALOG_COLOR.mute : d.kind === "talk" ? DIALOG_COLOR.jade : DIALOG_COLOR.gold;
        this._tagQuest.visible = !!d.tag;
        this._tagTalk.visible = !!d.tag;
        this._key.text = d.key;
        this._keyBg.visible = !!d.key;
        this._key.visible = !!d.key;
    }

    public get renderData(): RenderData {
        return super.renderData;
    }
}
