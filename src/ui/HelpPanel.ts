/**
 * 说明面板：只从主界面按钮打开（电脑：小地图左边按钮列的"说明"，FGUI 主界面；没有快捷键，G、H 键留给 DEBUG）。
 * 用 ui/kit/Panel（和背包、角色面板同一套）：打开时组装根暂停玩法、挡游戏输入（Game.ts 的面板 onOpen / onClose 循环）。
 *
 * 三个页签：
 * - 操作：全部按键，电脑和手机分开（当前平台的在前），键位读 data/Input（ui/HelpData 的 controlLines）；
 * - 当前建议：game/quest/Advice 算出的全部建议（任务栏下面那一行只显示第一条）；
 * - 消息记录：最近的提示（ui/kit/MessageLog），新的在上。
 * 内容超过一页时下面有"上一页 / 下一页"。文字按内容区宽度折行（HelpData.wrapText，按字数估计宽度）。
 *
 * update(dt) 每帧调：关着时直接返回；开着时建议或消息记录变了才重画，消息记录页每 5 秒重画一次（"N 分钟前"会变）。
 */
import { Panel } from "./kit/Panel";
import { UiAssets } from "./kit/Assets";
import { TEXT_COLOR } from "./kit/Skins";
import { MessageLog, messageLine } from "./kit/MessageLog";
import { HelpLine, adviceLines, controlLines, pageCount, wrapLines } from "./HelpData";

export const HELP_PANEL_W = 760;
export const HELP_PANEL_H = 600;
export const HELP_TABS = ["操作", "当前建议", "消息记录"] as const;
const FONT = 16;
const LINE_H = 23;
/** 底部翻页那一行的高度 */
const PAGER_H = 32;
const PAGER_BTN_W = 90;
/** 消息记录页多久重画一次（秒） */
const LOG_REDRAW = 5;
const HEAD_COLOR = "#07635d";

export interface HelpPanelDeps {
    assets: UiAssets;
    touch: boolean;
    /** 当前建议（AdviceState.list）和它的版本号 */
    advice: () => readonly { text: string }[];
    adviceRevision: () => number;
    log: MessageLog;
    /** 现在的时间（秒，和记消息时用的同一个钟） */
    now: () => number;
}

export class HelpPanel {
    readonly panel: Panel;
    private rows: Laya.Text[] = [];
    private pager = new Laya.Sprite();
    private prevBtn = new Laya.Sprite();
    private nextBtn = new Laya.Sprite();
    private pageText = new Laya.Text();
    private lines: HelpLine[] = [];
    private perPage = 1;
    private page = 0;
    private units = 40;
    private shownAdvice = -1;
    private shownLog = -1;
    private logClock = 0;

    constructor(private d: HelpPanelDeps) {
        const p = this.panel = new Panel({ key: "help", title: "说明", width: HELP_PANEL_W, height: HELP_PANEL_H, tabs: HELP_TABS }, d.assets);
        const c = p.content;
        this.pager.mouseEnabled = true;
        c.addChild(this.pager);
        for (const [btn, label, step] of [[this.prevBtn, "上一页", -1], [this.nextBtn, "下一页", 1]] as const) {
            btn.mouseEnabled = true;
            const t = this.text();
            t.text = label;
            t.align = "center";
            t.valign = "middle";
            t.size(PAGER_BTN_W, PAGER_H);
            btn.addChild(t);
            btn.size(PAGER_BTN_W, PAGER_H);
            btn.on(Laya.Event.CLICK, this, () => this.turn(step));
            this.pager.addChild(btn);
        }
        const pt = this.pageText;
        pt.fontSize = FONT;
        pt.color = "#482617";
        pt.align = "center";
        pt.valign = "middle";
        pt.mouseEnabled = false;
        this.pager.addChild(pt);
        p.onLayout = (w, h) => this.layout(w, h);
        p.onTab = () => { this.page = 0; this.layout(p.contentWidth, p.contentHeight); };
    }

    get isOpen(): boolean { return this.panel.isOpen; }
    /** 当前页签（0 操作、1 当前建议、2 消息记录） */
    get tab(): number { return this.panel.tab; }
    /** 当前页显示的文字（测试用） */
    get texts(): string[] { return this.rows.filter(r => r.visible).map(r => r.text); }
    /** 当前第几页、共几页（测试用） */
    get pageInfo(): { page: number; pages: number } { return { page: this.page, pages: pageCount(this.lines.length, this.perPage) }; }

    open() {
        if (this.panel.isOpen) return;
        Panel.closeAll();   // 同一时间只开一个面板（和背包、角色面板一样）
        this.panel.open();
    }

    close() { this.panel.close(); }

    toggle() {
        if (this.panel.isOpen) this.close();
        else this.open();
    }

    /** 切到某一页签并打开 */
    openTab(i: number) {
        this.open();
        this.panel.selectTab(i);
    }

    /** 每帧调用（真实 dt）。关着时什么都不做 */
    update(dt: number) {
        if (!this.panel.isOpen) return;
        const tab = this.panel.tab;
        if (tab === 1 && this.d.adviceRevision() !== this.shownAdvice) this.rebuild();
        else if (tab === 2) {
            this.logClock += dt > 0 ? dt : 0;
            if (this.d.log.revision !== this.shownLog || this.logClock >= LOG_REDRAW) this.rebuild();
        }
    }

    destroy() {
        this.prevBtn.offAllCaller(this);
        this.nextBtn.offAllCaller(this);
        this.panel.destroy();
    }

    private text(): Laya.Text {
        const t = new Laya.Text();
        t.fontSize = FONT;
        t.color = TEXT_COLOR.body;
        t.stroke = 2;
        t.strokeColor = TEXT_COLOR.stroke;
        t.mouseEnabled = false;
        return t;
    }

    private layout(w: number, h: number) {
        this.perPage = Math.max(1, Math.floor((h - PAGER_H - 6) / LINE_H));
        const lineWidth = w >= 575 && this.panel.tab !== 2 ? Math.floor(w * .52) : w;
        this.units = Math.floor(lineWidth / FONT);
        while (this.rows.length < this.perPage) {
            const t = this.text();
            t.visible = false;
            this.panel.content.addChild(t);
            this.rows.push(t);
        }
        this.rows.forEach((t, i) => { t.pos(0, i * LINE_H); t.size(lineWidth, LINE_H); });
        this.pager.pos(0, h - PAGER_H);
        this.pager.size(w, PAGER_H);
        this.prevBtn.pos(0, 0);
        this.nextBtn.pos(w - PAGER_BTN_W, 0);
        this.pageText.pos(PAGER_BTN_W, 0);
        this.pageText.size(Math.max(0, w - PAGER_BTN_W * 2), PAGER_H);
        for (const b of [this.prevBtn, this.nextBtn]) {
            const g = b.graphics;
            g.clear();
            g.drawRect(0, 0, PAGER_BTN_W, PAGER_H, "#08766f", "#ca8b45", 1);
        }
        this.rebuild();
    }

    /** 按当前页签重新取文字、折行、分页 */
    private rebuild() {
        const d = this.d, tab = this.panel.tab;
        let src: HelpLine[];
        if (tab === 0) src = controlLines(d.touch);
        else if (tab === 1) { src = adviceLines(d.advice()); this.shownAdvice = d.adviceRevision(); }
        else {
            const now = d.now();
            src = d.log.entries.length > 0
                ? d.log.entries.map(e => ({ text: messageLine(e, now) }))
                : [{ text: "还没有提示", dim: true }];
            this.shownLog = d.log.revision;
            this.logClock = 0;
        }
        this.lines = wrapLines(src, this.units);
        const pages = pageCount(this.lines.length, this.perPage);
        if (this.page >= pages) this.page = pages - 1;
        this.draw();
    }

    private turn(step: number) {
        const pages = pageCount(this.lines.length, this.perPage);
        const p = Math.max(0, Math.min(pages - 1, this.page + step));
        if (p === this.page) return;
        this.page = p;
        this.draw();
    }

    private draw() {
        const start = this.page * this.perPage;
        for (let i = 0; i < this.rows.length; i++) {
            const r = this.rows[i], l = i < this.perPage ? this.lines[start + i] : undefined;
            r.visible = !!l;
            if (!l) continue;
            r.text = l.text;
            r.bold = !!l.head;
            r.stroke = 0;
            r.bold = !!l.head;
            r.color = l.head ? HEAD_COLOR : l.dim ? "#794728" : "#482617";
        }
        const pages = pageCount(this.lines.length, this.perPage);
        this.pager.visible = pages > 1;
        this.pageText.text = `${this.page + 1} / ${pages}`;
        this.prevBtn.alpha = this.page > 0 ? 1 : 0.4;
        this.nextBtn.alpha = this.page < pages - 1 ? 1 : 0.4;
    }
}
