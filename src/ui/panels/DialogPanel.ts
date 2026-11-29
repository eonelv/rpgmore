/**
 * 对话框（任务 3.7，设计 11 §8：头像 + 名字 + 最多 4 句，点击翻页，任务选项不超过 2 个）。
 * 用 2.7a 的 Panel。打开时游戏暂停、挡住游戏输入，和背包面板的接线方式一样（组装根在 panel.onOpen/onClose 里处理）。
 *
 * 用法（组装根，见 docs/进度/3.7.md 集成说明）：
 *   const dlg = new DialogPanel({ assets, dialogs: DIALOGS, touch });
 *   dlg.panel.onOpen = 暂停和挡输入；
 *   dlg.onPanelClose = 恢复暂停；   // 不要覆盖 panel.onClose，面板用它结束对话状态机
 *   input.bind("interact", this, () => { if (npcs.tryTalk(dlg)) return; });  // 靠近 NPC 时 E 优先交谈
 *   dlg.onAction = id => ...   // 选项触发的动作 id，交给 3.8 的任务系统
 *   dlg.onSeen = id => seen.mark(id)   // 看过的对话（存档）
 *   每帧 dlg.setPrompt(npcs.nearest ? "按 E 交谈" : "")   // 靠近提示（手机上是"交谈"）
 *
 * 头像：按 data/Npcs 的 portrait 字段拼路径（portraitUrl），图片没加载到时画 NPC 配色的占位色块。
 * 同一时间只开一个面板：open() 先关掉其他面板（和背包、角色面板一样）。
 */
import { DIALOGS, DialogDef, DialogTable, SPEAKER_NARRATOR, SPEAKER_PLAYER } from "../../data/Dialogs";
import { NPCS, NpcDef, portraitUrl } from "../../data/Npcs";
import { Dialog } from "../../game/quest/Dialog";
import { UI_Z } from "../Layers";
import { TALK_PROMPT_H, talkPromptRect } from "./TalkPrompt";
import { UiAssets, paintSkin, paintTexture } from "../kit/Assets";
import { Panel } from "../kit/Panel";
import { FALLBACK, TEXT_COLOR } from "../kit/Skins";
import { Button, styleText } from "./Widgets";

// ───────────────────────── 布局常量（像素） ─────────────────────────

export const DIALOG_PANEL_W = 760;
export const DIALOG_PANEL_H = 320;
/** 头像边长 */
const PORTRAIT = 96;
/** 头像和文字之间的间隔 */
const GAP = 12;
/** 正文字号、行高 */
const BODY_FONT = 18;
const BODY_LINE_H = 26;
/** 名字字号 */
const NAME_FONT = 20;
/** 选项按钮高度、宽度、间隔 */
const CHOICE_H = 36;
const CHOICE_W = 220;
const CHOICE_GAP = 10;
/** 继续提示的字号 */
const HINT_FONT = 14;
/** 靠近提示的高度、字号（屏幕下方居中） */
const PROMPT_H = TALK_PROMPT_H;
const PROMPT_FONT = 16;

/** 主角、旁白的显示名和占位色 */
const SPEAKER_NAME: Record<string, string> = { [SPEAKER_PLAYER]: "你", [SPEAKER_NARRATOR]: "" };
const SPEAKER_COLOR: Record<string, string> = { [SPEAKER_PLAYER]: "#7a8a9a", [SPEAKER_NARRATOR]: "#5a6672" };

export interface DialogPanelDeps {
    assets: UiAssets;
    /** 对话表（data/Dialogs 的 DIALOGS） */
    dialogs: DialogTable;
    /** 手机上选项用点击、继续提示改成"轻点继续"（电脑是"点击继续"） */
    touch: boolean;
}

export class DialogPanel {
    readonly panel: Panel;
    /** 对话逻辑状态机（面板驱动它） */
    readonly dialog: Dialog;
    /** 选项触发动作时调用（交给 3.8） */
    onAction: (id: string) => void = () => { };
    /** 进入一段对话时调用（存档标记"看过"） */
    onSeen: (id: string) => void = () => { };
    /**
     * 面板关闭时调用（关闭按钮、点遮罩、Esc、对话结束都走这里）。
     * 组装根把它接到暂停恢复上，不要直接覆盖 panel.onClose（面板自己用 onClose 结束对话状态机）。
     */
    onPanelClose: () => void = () => { };

    private readonly assets: UiAssets;
    private readonly touch: boolean;
    /** 当前对话的 NPC（头像、名字用） */
    private npc: NpcDef | null = null;
    /** 头像节点 */
    private readonly portrait = new Laya.Sprite();
    /** 说话人名字 */
    private readonly nameText = new Laya.Text();
    /** 当前这一句 */
    private readonly body = new Laya.Text();
    /** "点击继续"提示 */
    private readonly hint = new Laya.Text();
    /** 选项按钮（最多 2 个，复用） */
    private readonly choiceBtns: Button[] = [];
    /** 靠近提示（屏幕下方居中，不属于面板） */
    private readonly prompt = new Laya.Sprite();
    private readonly promptText = new Laya.Text();
    private readonly offAssets: () => void;

    constructor(deps: DialogPanelDeps) {
        this.assets = deps.assets;
        this.touch = deps.touch;
        const p = this.panel = new Panel({ key: "dialog", title: "对话", width: DIALOG_PANEL_W, height: DIALOG_PANEL_H }, deps.assets);
        const c = p.content;
        this.portrait.mouseEnabled = false;
        c.addChild(this.portrait);
        styleText(this.nameText, NAME_FONT, TEXT_COLOR.title);
        c.addChild(this.nameText);
        styleText(this.body, BODY_FONT, TEXT_COLOR.body);
        this.body.wordWrap = true;
        this.body.leading = 4;
        c.addChild(this.body);
        styleText(this.hint, HINT_FONT, TEXT_COLOR.dim);
        this.hint.text = deps.touch ? "轻点继续" : "点击继续";
        c.addChild(this.hint);
        for (let i = 0; i < 2; i++) {
            const b = new Button(deps.assets, "", CHOICE_W, CHOICE_H);
            const idx = i;
            b.onClick = () => this.pick(idx);
            b.view.visible = false;
            c.addChild(b.view);
            this.choiceBtns.push(b);
        }
        // 点内容区（选项之外）翻页
        c.on(Laya.Event.CLICK, this, this.onContentClick);
        p.onLayout = () => this.layout();

        // 靠近提示
        this.prompt.mouseEnabled = false;
        this.prompt.visible = false;
        styleText(this.promptText, PROMPT_FONT, TEXT_COLOR.body);
        this.promptText.align = "center";
        this.promptText.valign = "middle";
        this.prompt.addChild(this.promptText);
        Laya.stage.addChild(this.prompt);
        this.prompt.zOrder = UI_Z.toast;
        Laya.stage.on(Laya.Event.RESIZE, this, this.placePrompt);

        const d = this.dialog = new Dialog(deps.dialogs);
        d.onShown = id => this.onSeen(id);
        d.onAction = id => this.onAction(id);
        d.onEnd = () => this.panel.close();
        // 面板被关掉时（关闭按钮、点遮罩、Esc、对话自然结束都走 Panel.close）结束对话状态机，
        // 再通知组装根恢复暂停。dialog.close 在已经结束时不再发 onEnd，不会循环。
        p.onClose = () => { d.close(); this.onPanelClose(); };
        this.offAssets = deps.assets.onChange(() => { if (this.panel.isOpen) this.refresh(); });
    }

    /** 对话是否开着（NpcManager.tryTalk 读它，避免重复打开） */
    get open(): boolean { return this.panel.isOpen; }

    /** 打开和某个 NPC 的对话（用它的默认对话 id）。已经开着时不重复打开 */
    openWith(npc: NpcDef) {
        if (this.panel.isOpen) return;
        this.npc = npc;
        Panel.closeAll();
        if (!this.dialog.start(npc.dialog)) return;   // 坏对话 id：Dialog 已结束，不打开面板
        this.panel.open();   // open 里调 onLayout → layout → refresh
    }

    /** 设置靠近提示文字（空字符串隐藏）。组装根每帧按 npcs.nearest 调 */
    setPrompt(text: string) {
        if (!text || this.panel.isOpen) { this.prompt.visible = false; return; }
        if (this.promptText.text !== text) this.promptText.text = text;
        this.prompt.visible = true;
        this.placePrompt();
    }

    close() { this.panel.close(); }

    destroy() {
        this.offAssets();
        Laya.stage.offAllCaller(this);
        this.prompt.destroy(true);
        this.panel.destroy();
    }

    /** 点内容区翻页（点在选项按钮上的不算，按钮自己处理） */
    private onContentClick(e: Laya.Event) {
        // 选项按钮的点击会冒泡到内容区，这里只处理点在按钮之外的
        for (const b of this.choiceBtns) if (b.view.visible && e.target === b.view) return;
        this.advance();
    }

    /** 翻页：还有下一句就翻；翻完且没有选项就结束；有选项时点空白不动（必须选） */
    private advance() {
        const d = this.dialog;
        if (d.hasNext) { d.next(); this.refresh(); return; }
        if (d.choices.length === 0) d.advance();
    }

    private pick(i: number) {
        this.dialog.choose(i);
        if (this.dialog.active) this.refresh();   // 跳到了另一段
    }

    private layout() {
        const w = this.panel.contentWidth, h = this.panel.contentHeight;
        const textX = PORTRAIT + GAP;
        const textW = Math.max(0, w - textX);
        this.portrait.pos(0, 0);
        this.portrait.size(PORTRAIT, PORTRAIT);
        this.nameText.pos(textX, 0);
        this.nameText.size(textW, 28);
        this.body.pos(textX, 32);
        this.body.size(textW, Math.max(0, h - 32 - CHOICE_H - GAP));
        // 选项靠右下排
        const choices = this.dialog.choices;
        for (let i = 0; i < this.choiceBtns.length; i++) {
            const b = this.choiceBtns[i];
            const show = i < choices.length;
            b.view.visible = show;
            if (show) {
                b.label = choices[i].text;
                const x = textX + i * (CHOICE_W + CHOICE_GAP);
                b.view.pos(x, h - CHOICE_H);
            }
        }
        this.hint.pos(textX, h - CHOICE_H);
        this.hint.size(textW, CHOICE_H);
        this.refresh();
    }

    private refresh() {
        const d = this.dialog;
        const line = d.current;
        // 说话人：当前句的 who；旁白没有名字
        const who = line ? line.who : "";
        const npc = who && NPCS[who] ? NPCS[who] : this.npc;
        const name = SPEAKER_NAME[who] !== undefined ? SPEAKER_NAME[who] : (npc ? npc.name : "");
        this.nameText.text = name;
        this.body.text = line ? line.text : "";
        // 头像：优先当前说话的 NPC，其次对话发起的 NPC；主角、旁白用固定色块
        this.paintPortrait(who, npc);
        // 翻完且有选项时隐藏"点击继续"，显示选项
        const choosing = d.atEnd && d.choices.length > 0;
        this.hint.visible = !choosing;
        for (let i = 0; i < this.choiceBtns.length; i++) {
            const b = this.choiceBtns[i];
            const show = choosing && i < d.choices.length;
            b.view.visible = show;
            if (show) b.label = d.choices[i].text;
        }
        // 标题显示对话发起的 NPC 名
        this.panel.title = this.npc ? this.npc.name : "对话";
    }

    private paintPortrait(who: string, npc: NpcDef | null) {
        const g = this.portrait.graphics;
        g.clear();
        const s = PORTRAIT;
        // 主角、旁白：固定色块
        if (who === SPEAKER_PLAYER || who === SPEAKER_NARRATOR || !npc) {
            g.drawRect(0, 0, s, s, SPEAKER_COLOR[who] ?? FALLBACK.slot, FALLBACK.panelLine, 1);
            return;
        }
        const url = portraitUrl(npc);
        this.assets.ensure(url);
        if (!paintTexture(g, this.assets, url, 0, 0, s, s)) {
            // 没有图片：用 NPC 配色的占位色块 + 名字首字
            const c = npc.color;
            const hex = "#" + [c[0], c[1], c[2]].map(v => {
                const h = Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16);
                return h.length < 2 ? "0" + h : h;
            }).join("");
            g.drawRect(0, 0, s, s, hex, FALLBACK.panelLine, 2);
        }
    }

    private placePrompt() {
        const r = talkPromptRect(Laya.stage.width, Laya.stage.height), w = r.w;
        this.prompt.pos(r.x, r.y);
        this.prompt.size(w, PROMPT_H);
        this.promptText.size(w, PROMPT_H);
        const g = this.prompt.graphics;
        g.clear();
        g.drawRect(0, 0, w, PROMPT_H, FALLBACK.tooltip, FALLBACK.panelLine, 1);
    }
}

/** 对话表的类型别名（组装根 import 方便） */
export type { DialogDef };
export { DIALOGS };
