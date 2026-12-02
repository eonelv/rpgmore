import { DialogTable } from "../../../../data/Dialogs";
import { NpcDef } from "../../../../data/Npcs";
import { Dialog } from "../../../../game/quest/Dialog";
import { UI_Z } from "../../../../ui/Layers";
import { FALLBACK, TEXT_COLOR } from "../../../../ui/kit/Skins";
import { TALK_PROMPT_H, talkPromptRect } from "../../../../ui/panels/TalkPrompt";
import { styleText } from "../../../../ui/panels/Widgets";
import { UIMgr } from "../../../core/ui/UIMgr";
import { FunID } from "../FunID";

export interface DialogHostDeps {
    /** 对话表（data/Dialogs 的 DIALOGS） */
    dialogs: DialogTable;
    /** 手机：继续提示改成"轻点继续"，选项不显示快捷键 */
    touch: boolean;
    /** 某段对话看过没有（选项里看过的追问变暗）。组装根传 SeenDialogs.has */
    seen: (id: string) => boolean;
    /** 选项动作现在还能用吗（接取动作对应的任务已经接过或完成时 false）。组装根按 QuestManager.status 判断 */
    offered: (action: string) => boolean;
}

/**
 * DialogHost - NPC 对话的会话（组装根 Game.ts 创建一个）：持有对话状态机，打开关闭 FGUI 对话界面 DialogUI，转发回调。
 * 满足 game/actors/NpcManager 的 TalkUi 接口（openWith、open）。
 *
 * - openWith(npc)：开始 NPC 的对话并打开 DialogUI（FunID.DIALOG）。坏对话 id 时不打开。
 * - 对话结束（选完、告辞）时关掉界面；界面被关掉（Esc、开背包）时结束对话。两边互相调用不会循环：Dialog.close 在已结束时不再发 onEnd。
 * - 暂停、挡输入由 DialogUI 打开关闭时调 PanelHost.onOpen / onClose（和背包、角色一样）。
 * - setPrompt：屏幕下方的"按 E 交谈"提示（对话开着时隐藏）。
 *
 * DialogUI 由 UIMgr 创建，通过 DialogHost.active 拿到当前会话。
 */
export class DialogHost {
    /** 当前的会话（DialogUI 读它）；destroy 后为 null */
    public static active: DialogHost | null = null;

    public readonly dialog: Dialog;
    public readonly touch: boolean;
    public readonly seen: (id: string) => boolean;
    public readonly offered: (action: string) => boolean;
    public readonly dialogs: DialogTable;
    /** 选项触发动作时调用（交给任务系统） */
    public onAction: (id: string) => void = () => { };
    /** 进入一段对话时调用（存档标记"看过"） */
    public onSeen: (id: string) => void = () => { };
    /** 手机上点了靠近提示框（组装根让它和按一下交互键一样） */
    public onPromptTap: () => void = () => { };

    private _npc: NpcDef | null = null;
    private readonly _prompt = new Laya.Sprite();
    private readonly _promptText = new Laya.Text();

    constructor(deps: DialogHostDeps) {
        this.touch = deps.touch;
        this.seen = deps.seen;
        this.offered = deps.offered;
        this.dialogs = deps.dialogs;
        const d = this.dialog = new Dialog(deps.dialogs);
        d.onShown = id => this.onSeen(id);
        d.onAction = id => this.onAction(id);
        d.onEnd = () => UIMgr.ins.closeUI(FunID.DIALOG);

        // 手机上提示框可以点（点它 = 按交互键）；电脑上不接收鼠标
        this._prompt.mouseEnabled = this.touch;
        if (this.touch) {
            this._prompt.on(Laya.Event.CLICK, this, () => this.onPromptTap());
        }
        this._prompt.visible = false;
        styleText(this._promptText, 16, TEXT_COLOR.body);
        this._promptText.align = "center";
        this._promptText.valign = "middle";
        this._prompt.addChild(this._promptText);
        Laya.stage.addChild(this._prompt);
        this._prompt.zOrder = UI_Z.toast;
        Laya.stage.on(Laya.Event.RESIZE, this, this.placePrompt);
        DialogHost.active = this;
    }

    /** 对话是否开着（从 openWith 到结束；NpcManager、交互键优先级读它） */
    public get open(): boolean {
        return this.dialog.active;
    }

    /** 对话发起的 NPC（名字牌、头像用） */
    public get npc(): NpcDef | null {
        return this._npc;
    }

    /** 打开和某个 NPC 的对话（用它的 dialog 字段）。已经开着时不重复打开 */
    public openWith(npc: NpcDef): void {
        if (this.dialog.active) {
            return;
        }
        this._npc = npc;
        if (!this.dialog.start(npc.dialog)) {
            return;
        }
        this._prompt.visible = false;
        UIMgr.ins.openUI(FunID.DIALOG);
    }

    /** DialogUI 关闭时调用（Esc、被别的界面顶掉、对话结束都走这里） */
    public onUiClosed(): void {
        this.dialog.close();
    }

    /** 设置靠近提示文字（空字符串隐藏）。组装根每帧按 npcs.nearest 调 */
    public setPrompt(text: string): void {
        if (!text || this.dialog.active) {
            this._prompt.visible = false;
            return;
        }
        if (this._promptText.text !== text) {
            this._promptText.text = text;
        }
        if (!this._prompt.visible) {
            this._prompt.visible = true;
            this.placePrompt();
        }
    }

    /** 舞台坐标 (x, y) 落在显示着的提示框上（手机：点提示框时不当成点地面） */
    public promptHit(x: number, y: number): boolean {
        const p = this._prompt;
        return p.visible && x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height;
    }

    public destroy(): void {
        Laya.stage.off(Laya.Event.RESIZE, this, this.placePrompt);
        this._prompt.destroy(true);
        this.dialog.onEnd = () => { };
        this.onPromptTap = () => { };
        if (DialogHost.active === this) {
            DialogHost.active = null;
        }
    }

    private placePrompt(): void {
        const r = talkPromptRect(Laya.stage.width, Laya.stage.height);
        this._prompt.pos(r.x, r.y);
        this._prompt.size(r.w, TALK_PROMPT_H);
        this._promptText.size(r.w, TALK_PROMPT_H);
        const g = this._prompt.graphics;
        g.clear();
        g.drawRect(0, 0, r.w, TALK_PROMPT_H, FALLBACK.tooltip, FALLBACK.panelLine, 1);
    }
}
