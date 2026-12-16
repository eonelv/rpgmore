import { illustration } from "../common/Illustration";
import { DialogLine, SPEAKER_NARRATOR, SPEAKER_PLAYER } from "../../../../data/Dialogs";
import { NPCS, portraitUrl } from "../../../../data/Npcs";
import { isRepeat } from "../../../../core/InputMap";
import {
    ChoiceRow, DIALOG_COLOR, autoDelay, badgeChar, bodyUbb, choiceRows, escapeUbb, pagerUbb, speakerOf, speakerSub,
} from "../../../../ui/panels/DialogData";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { ChoiceRender } from "./ChoiceRender";
import { DialogHost } from "./DialogHost";

/**
 * DialogUI - NPC 对话（Dialog/DialogUI）：屏幕下方的对话栏，探出的圆形头像、名字牌、正文、翻页点；翻完后右侧出选项。
 *
 * - 状态 line（控制器 state = 0）：全文宽，右下"空格 点击继续"。点对话栏、按空格或回车翻页；最后一句没有选项时结束对话。
 * - 状态 choice（state = 1）：右上方选项（ChoiceRender，数据里的选项 + "告辞"）。点选项或按 1、2 选，Esc 告辞。
 * - 自动：开着时每句按字数停一会儿自动翻页，到选项停下。回顾：正文换成这次对话里说过的最近几句，再点一次或点对话栏回去。
 *   跳过：直接翻到这段的最后一句（有选项时出选项）。
 *
 * 对话状态机在 DialogHost.active.dialog，这里只负责显示和输入。打开关闭时调 PanelHost.onOpen / onClose（暂停、挡游戏输入）。
 */
export class DialogUI extends CoreUI {
    /** 状态页 */
    private static readonly PAGE_LINE = 0;
    private static readonly PAGE_CHOICE = 1;
    /** 回顾时显示最近几句 */
    private static readonly REVIEW_LINES = 4;
    /** 离舞台下边、左右的距离 */
    private static readonly MARGIN_BOTTOM = 20;
    private static readonly MARGIN_SIDE = 12;
    /** 键码：空格、回车、1、2、3（小键盘 1~3 也算） */
    private static readonly KEY_SPACE = 32;
    private static readonly KEY_ENTER = 13;
    private static readonly KEY_DIGIT_1 = 49;
    private static readonly KEY_NUMPAD_1 = 97;

    private _state: fgui.Controller;
    private _portrait: fgui.GLoader;
    private _badgeText: fgui.GTextField;
    private _nameText: fgui.GTextField;
    private _nameSub: fgui.GTextField;
    private _chipAuto: fgui.GButton;
    private _chipReview: fgui.GButton;
    private _chipSkip: fgui.GButton;
    private _body: fgui.GRichTextField;
    private _pager: fgui.GRichTextField;
    private _hint: fgui.GTextField;
    private _hintKey: fgui.GObject;
    private _hintKeyText: fgui.GObject;
    private _choiceList: fgui.GList;

    private _rows: ChoiceRow[] = [];
    /** 这次对话里显示过的句子（回顾用） */
    private _history: DialogLine[] = [];
    private _auto: boolean = false;
    private _review: boolean = false;
    /** onDisplay 跑过（加载中被关掉时 onRemoved 不做事） */
    private _shown: boolean = false;

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = false;
        this.bMaskClose = false;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return UIConst.PKG_DIALOG;
    }

    protected getUIName(): string {
        return "DialogUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        const ui = this._displayObject;
        this._state = ui.getController("state");
        this._portrait = ui.getChild("portrait").asLoader;
        this._badgeText = ui.getChild("badgeText").asTextField;
        this._nameText = ui.getChild("nameText").asTextField;
        this._nameSub = ui.getChild("nameSub").asTextField;
        this._chipAuto = ui.getChild("chipAuto").asButton;
        this._chipReview = ui.getChild("chipReview").asButton;
        this._chipSkip = ui.getChild("chipSkip").asButton;
        this._body = ui.getChild("body") as fgui.GRichTextField;
        this._pager = ui.getChild("pager") as fgui.GRichTextField;
        this._hint = ui.getChild("hint").asTextField;
        this._hintKey = ui.getChild("hintKey");
        this._hintKeyText = ui.getChild("hintKeyText");
        this._choiceList = ui.getChild("choiceList").asList;
        for (const name of ["body", "pager", "hint"]) {
            const field = ui.getChild(name).asTextField;
            field.stroke = 0;
            field.color = DIALOG_COLOR.body;
        }
        this._nameSub.color = "#fff0c4";
        for (const name of ["panel", "cornerTL", "cornerTR", "cornerBL", "cornerBR", "vline"]) {
            ui.getChild(name).visible = false;
        }
        illustration(ui, "postmaster", 118, -303, 384, 380);
        illustration(ui, "dialogue", 0, 65, 1000, 215, 1);
        this._choiceList.setXY(660, -130);
        this._choiceList.setSize(290, 160);
        this._body.setXY(64, 112);
        this._body.width = 875;
        this._body.fontSize = 21;
        ui.getChild("pager").x = 67;
        ui.getChild("namebar").x = 64;
        this._nameText.x = 91;
        this._nameSub.x = 180;
        this._body.ubbEnabled = true;
        this._pager.ubbEnabled = true;

        // 三个小按钮自己管选中状态（ChipBtn 默认是单选模式，点了取消不掉）
        for (const chip of [this._chipAuto, this._chipReview, this._chipSkip]) {
            chip.mode = fgui.ButtonMode.Common;
            chip.selected = false;
        }
        this._chipAuto.onClick(this, this.onAutoClick);
        this._chipReview.onClick(this, this.onReviewClick);
        this._chipSkip.onClick(this, this.onSkipClick);
        ui.onClick(this, this.onPanelClick);
        this._choiceList.itemRenderer = Laya.Handler.create(this, this.renderChoice, null, false);
        this._choiceList.on(fgui.Events.CLICK_ITEM, this, this.onChoiceClick);
        Laya.stage.on(Laya.Event.KEY_DOWN, this, this.onKeyDown);

        const host = DialogHost.active;
        const touch = !!host && host.touch;
        this._hint.text = touch ? UIString.DIALOG_TAP : UIString.DIALOG_CLICK;
        this._hintKey.visible = !touch;
        this._hintKeyText.visible = !touch;

        this._history = [];
        this._auto = false;
        this._review = false;
        this._shown = true;
        this.refresh();
        PanelHost.onOpen("dialog");
    }

    /** 放在舞台下方居中；窄屏（竖屏手机）等比缩小 */
    public onResize(): void {
        super.onResize();
        const v = this._displayObject;
        if (!v) {
            return;
        }
        const W = Laya.stage.width;
        const H = Laya.stage.height;
        const s = Math.min(H / 612, (W - DialogUI.MARGIN_SIDE * 2) / v.width);
        v.setScale(s, s);
        v.setXY(Math.round((W - v.width * s) / 2), Math.round(H - DialogUI.MARGIN_BOTTOM * s - v.height * s));
    }

    protected onRemoved(): void {
        if (!this._shown) {
            // 包还在加载时就被关掉：没绑过事件，只结束对话
            DialogHost.active?.onUiClosed();
            return;
        }
        this._shown = false;
        Laya.timer.clear(this, this.onAutoTick);
        Laya.stage.off(Laya.Event.KEY_DOWN, this, this.onKeyDown);
        this._chipAuto.offClick(this, this.onAutoClick);
        this._chipReview.offClick(this, this.onReviewClick);
        this._chipSkip.offClick(this, this.onSkipClick);
        this._displayObject.offClick(this, this.onPanelClick);
        this._choiceList.off(fgui.Events.CLICK_ITEM, this, this.onChoiceClick);
        this._choiceList.itemRenderer = null;
        this._rows = [];
        this._history = [];
        this._portrait.url = null;
        DialogHost.active?.onUiClosed();
        PanelHost.onClose("dialog");
    }

    /** 按当前句、选项重画 */
    private refresh(): void {
        const host = DialogHost.active;
        if (!this._shown || !host || !host.dialog.active) {
            return;
        }
        const d = host.dialog;
        const line = d.current;
        if (line && this._history[this._history.length - 1] !== line) {
            this._history.push(line);
        }
        const npc = speakerOf(line ? line.who : "", host.npc);
        this._nameText.text = npc ? npc.name : "";
        this._nameSub.text = speakerSub(npc);
        this._badgeText.text = badgeChar(npc);
        const ui = this._displayObject;
        const illustrated = npc?.id === "postmaster";
        ui.getChild("postmaster").visible = illustrated;
        for (const name of ["portrait", "portraitBg", "portraitRing", "badge", "badgeText"]) {
            ui.getChild(name).visible = !!npc && !illustrated;
        }
        for (const name of ["portrait", "portraitBg", "portraitRing"]) {
            ui.getChild(name).y = name === "portraitRing" ? -115 : -107;
        }
        ui.getChild("badge").setXY(36, 8);
        this._badgeText.setXY(45, 17);
        this._portrait.url = npc && !illustrated ? portraitUrl(npc) : null;

        const choosing = d.atEnd && !this._review && d.choices.length > 0;
        this._state.selectedIndex = choosing ? DialogUI.PAGE_CHOICE : DialogUI.PAGE_LINE;
        this._chipAuto.selected = this._auto;
        this._chipReview.selected = this._review;
        this._chipSkip.visible = d.hasNext && !this._review;

        if (this._review) {
            this._body.text = this.reviewUbb();
            this._pager.text = "";
            this._hint.text = UIString.DIALOG_BACK;
            this._choiceList.numItems = 0;
            Laya.timer.clear(this, this.onAutoTick);
            return;
        }
        this._hint.text = host.touch ? UIString.DIALOG_TAP : UIString.DIALOG_CLICK;
        this._body.text = bodyUbb(line);
        this._pager.text = pagerUbb(d.lineIndex, d.lineCount);
        this._rows = choosing ? choiceRows(d.choices, { seen: host.seen, offered: host.offered, table: host.dialogs }).map(r => host.touch ? { ...r, key: "" } : r) : [];
        this._choiceList.numItems = this._rows.length;
        this.scheduleAuto();
    }

    // ── 翻页、选项 ──

    /** 翻页：还有下一句就翻；最后一句没有选项时结束；有选项时不动（必须选） */
    private advance(): void {
        const d = DialogHost.active?.dialog;
        if (!d || !d.active) {
            return;
        }
        if (d.hasNext) {
            d.next();
            this.refresh();
            return;
        }
        if (d.choices.length === 0) {
            d.advance();
        }
    }

    /** 选第 i 个选项（choiceRows 的行下标） */
    private pick(row: number): void {
        const r = this._rows[row];
        const d = DialogHost.active?.dialog;
        if (!r || !d) {
            return;
        }
        if (r.index < 0) {
            d.close();
            return;
        }
        d.choose(r.index);
        if (d.active) {
            this.refresh();
        }
    }

    private onPanelClick(evt: Laya.Event): void {
        const t = evt.target as Laya.Node;
        for (const o of [this._chipAuto, this._chipReview, this._chipSkip, this._choiceList]) {
            if (o.displayObject === t || o.displayObject.contains(t)) {
                return;
            }
        }
        if (this._review) {
            this._review = false;
            this.refresh();
            return;
        }
        this.advance();
    }

    private onChoiceClick(item: fgui.GObject): void {
        this.pick(this._choiceList.childIndexToItemIndex(this._choiceList.getChildIndex(item)));
    }

    private renderChoice(index: number, render: ChoiceRender): void {
        const rd = RenderData.create();
        rd.data = this._rows[index];
        render.renderData = rd;
    }

    private onKeyDown(e: Laya.Event): void {
        if (isRepeat(e)) {
            return;
        }
        const k = e.keyCode;
        if (k === DialogUI.KEY_SPACE || k === DialogUI.KEY_ENTER) {
            if (this._review) {
                this._review = false;
                this.refresh();
            } else if (this._state.selectedIndex === DialogUI.PAGE_LINE) {
                this.advance();
            }
            return;
        }
        if (this._state.selectedIndex !== DialogUI.PAGE_CHOICE) {
            return;
        }
        const n = k >= DialogUI.KEY_NUMPAD_1 ? k - DialogUI.KEY_NUMPAD_1 : k - DialogUI.KEY_DIGIT_1;
        // 数字键只对编了号的选项有效（"告辞"是 Esc，由组装根的菜单键关界面）
        const row = this._rows.findIndex(r => r.key === String(n + 1));
        if (n >= 0 && n < 9 && row >= 0) {
            this.pick(row);
        }
    }

    // ── 自动、回顾、跳过 ──

    private onAutoClick(): void {
        this._auto = !this._auto;
        if (this._auto) {
            this._review = false;
        }
        this.refresh();
    }

    private onReviewClick(): void {
        this._review = !this._review;
        this.refresh();
    }

    private onSkipClick(): void {
        const d = DialogHost.active?.dialog;
        if (!d) {
            return;
        }
        while (d.hasNext) {
            d.next();
        }
        this.refresh();
    }

    /** 自动开着、还有下一句时按这句的字数定时翻页（到选项、最后一句停下） */
    private scheduleAuto(): void {
        Laya.timer.clear(this, this.onAutoTick);
        const d = DialogHost.active?.dialog;
        if (!this._auto || !d || !d.hasNext || !d.current) {
            return;
        }
        Laya.timer.once(Math.round(autoDelay(d.current.text) * 1000), this, this.onAutoTick);
    }

    private onAutoTick(): void {
        if (this._auto && !this._review) {
            this.advance();
        }
    }

    /** 回顾：最近几句，每句前面是说话人 */
    private reviewUbb(): string {
        const host = DialogHost.active;
        const lines = this._history.slice(-DialogUI.REVIEW_LINES);
        return lines.map(l => {
            const who = l.who === SPEAKER_PLAYER ? UIString.DIALOG_PLAYER
                : l.who === SPEAKER_NARRATOR ? ""
                    : (Object.prototype.hasOwnProperty.call(NPCS, l.who) ? NPCS[l.who].name : (host?.npc?.name ?? ""));
            const head = who ? `[color=${DIALOG_COLOR.gold}]${escapeUbb(who)}：[/color]` : "";
            return `[size=15]${head}[color=${DIALOG_COLOR.dim}]${escapeUbb(l.text)}[/color][/size]`;
        }).join("\n");
    }
}
