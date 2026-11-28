/**
 * 对话的纯逻辑状态机（任务 3.7）：当前句、翻页、选项、跳转、结束。不依赖 Laya，能在 tools/test 里直接跑。
 *
 * 用法（ui/panels/DialogPanel 驱动，组装根注入对话表和回调）：
 *   const d = new Dialog(DIALOGS);
 *   d.start("postmaster_greet");         // 开一段对话；坏 id（表里没有）→ 立即结束
 *   d.current;                           // 当前这一句（who, text），结束后为 null
 *   d.hasNext; d.next();                 // 还有没有下一句；翻到下一句
 *   d.atEnd;                             // 句子翻完了（该显示选项或结束）
 *   d.choices;                           // 当前可选项（0~2 个），只在 atEnd 时非空
 *   d.choose(i);                         // 选第 i 个：goto 跳到另一段、action 发 onAction、end/无跳转则结束
 *   d.active;                            // 对话是否还开着
 *
 * 事件：
 *   onAction(id)  选项触发动作时调用（交给 3.8 的任务系统；阶段 3 只是转出去）。
 *   onEnd(id)     对话结束时调用一次，id 是最后停留的那段对话 id（存档标记"看过"用）。
 *   onShown(id)   每进入一段对话（start 或 goto）调用一次，id 是这段对话 id（存档标记"看过"用）。
 *
 * 坏数据：start / goto 指向不存在的对话 id 时记一次 console.warn 并结束（不抛异常）；
 * 空 lines 的对话直接进入 atEnd（显示选项或结束）。
 */
import { DialogChoice, DialogDef, DialogLine, DialogTable } from "../../data/Dialogs";

export type { DialogTable };

export class Dialog {
    private table: DialogTable;
    private def: DialogDef | null = null;
    /** 当前句下标 */
    private i = 0;

    /** 进入一段对话时调用（start / goto 成功时），参数是这段对话 id */
    onShown: (id: string) => void = () => { };
    /** 选项触发动作时调用 */
    onAction: (id: string) => void = () => { };
    /** 对话结束时调用一次 */
    onEnd: (id: string) => void = () => { };

    constructor(table: DialogTable) {
        this.table = table;
    }

    /** 对话是否开着 */
    get active(): boolean {
        return this.def !== null;
    }

    /** 当前这一段对话的 id（没开着时为 null） */
    get id(): string | null {
        return this.def ? this.def.id : null;
    }

    /** 当前这一句（who, text）；句子翻完或没开着时为 null */
    get current(): DialogLine | null {
        if (!this.def) return null;
        return this.i < this.def.lines.length ? this.def.lines[this.i] : null;
    }

    /** 当前是第几句（从 0 开始；没开着时 -1） */
    get lineIndex(): number {
        return this.def ? this.i : -1;
    }

    /** 这段对话共几句 */
    get lineCount(): number {
        return this.def ? this.def.lines.length : 0;
    }

    /** 还有没有下一句可以翻 */
    get hasNext(): boolean {
        return !!this.def && this.i < this.def.lines.length - 1;
    }

    /** 句子已经翻到最后（该显示选项，或没有选项时结束）。没开着时为 false */
    get atEnd(): boolean {
        return !!this.def && this.i >= this.def.lines.length - 1;
    }

    /** 当前可选项（只有在 atEnd 时才有；否则空数组） */
    get choices(): readonly DialogChoice[] {
        if (!this.def || !this.atEnd) return [];
        return this.def.choices ?? [];
    }

    /** 开始一段对话。坏 id（表里没有）记一次警告并结束，返回是否成功进入 */
    start(id: string): boolean {
        return this.enter(id);
    }

    /**
     * 翻到下一句。还有下一句时翻并返回 true；已经在最后一句（atEnd）时不动，返回 false。
     * 面板点"继续"：hasNext 时 next()，否则按 choices 决定显示选项还是 advance() 结束。
     */
    next(): boolean {
        if (!this.def) return false;
        if (this.i < this.def.lines.length - 1) {
            this.i++;
            return true;
        }
        return false;
    }

    /**
     * 翻完最后一句、没有选项时推进对话（结束）。有选项时不做任何事（必须 choose）。
     * 面板点"继续"且 atEnd 且没有选项时调它。
     */
    advance(): void {
        if (!this.def || !this.atEnd) return;
        if (this.choices.length === 0) this.finish();
    }

    /**
     * 选第 i 个选项（只在 atEnd 且有选项时有效，越界忽略）。
     * 先发 action（如果有），再按 goto 跳转 / end / 无跳转结束。
     */
    choose(i: number): void {
        const list = this.choices;
        if (i < 0 || i >= list.length) return;
        const c = list[i];
        if (c.action) this.onAction(c.action);
        if (c.goto) {
            // 跳到另一段：坏 goto 当作结束（enter 内部已 warn）
            this.enter(c.goto);
        } else {
            this.finish();
        }
    }

    /** 立即结束（面板关闭按钮、Esc）。已经结束的不重复发 onEnd */
    close(): void {
        if (this.def) this.finish();
    }

    /** 进入一段对话（start / goto 共用）。坏 id：warn + 结束，返回 false */
    private enter(id: string): boolean {
        const def = this.table[id];
        if (!def) {
            console.warn(`[Dialog] 对话 "${id}" 不存在，结束对话`);
            this.finish();
            return false;
        }
        this.def = def;
        this.i = 0;
        this.onShown(id);
        return true;
    }

    private finish(): void {
        const id = this.def ? this.def.id : "";
        this.def = null;
        this.i = 0;
        if (id) this.onEnd(id);
    }
}
