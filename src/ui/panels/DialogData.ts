/**
 * 对话界面的显示数据（纯函数，不依赖 Laya）：FGUI 对话界面 eone/game/module/dialog/DialogUI 用它拼文字，tools/test 直接测。
 *
 * - choiceRows：翻完句子后右侧的选项行（数据里的 0~2 个选项 + 固定的"告辞"），已经接过的任务不再出现。
 * - bodyUbb：当前这一句的 UBB（旁白灰色斜体，主角前面加"你："）。
 * - pagerUbb：翻页菱形点 + "2 / 3"。
 * - speakerOf：名字牌上显示哪个 NPC（当前句是别的 NPC 说的就换成他，主角和旁白时仍是对话发起的 NPC）。
 * - autoDelay：自动播放时一句停留多久。
 */
import { DialogChoice, DialogLine, DialogTable, SPEAKER_NARRATOR, SPEAKER_PLAYER } from "../../data/Dialogs";
import { NPCS, NpcDef, TOWNS } from "../../data/Npcs";

/** 选项的种类：任务（接取、记下）、追问（跳到另一段）、告辞（直接结束） */
export type ChoiceKind = "quest" | "talk" | "bye";

/** 右侧一行选项 */
export interface ChoiceRow {
    /** 选项文字 */
    text: string;
    kind: ChoiceKind;
    /** 右侧小标签（"接取任务""追问"，没有时为空） */
    tag: string;
    /** 快捷键文字（"1""2"，告辞是 "Esc"） */
    key: string;
    /** 追问的那段已经看过（文字变暗） */
    seen: boolean;
    /** 数据里的选项下标（Dialog.choose 用）；固定的"告辞"是 -1 */
    index: number;
}

/** 颜色（和设计稿 design/README 配色一致） */
export const DIALOG_COLOR = {
    body: "#ece4d0",
    dim: "#a59f8e",
    mute: "#6f7a80",
    jade: "#5fc0b2",
    gold: "#e8b54a",
    dotOn: "#f1e2b4",
    dotRead: "#8c7a52",
    dotOff: "#4a4434",
} as const;

export const BYE_TEXT = "告辞";
export const BYE_KEY = "Esc";
export const TAG_ACCEPT = "接取任务";
export const TAG_ASK = "追问";
/** 主角说话时正文前缀 */
export const PLAYER_PREFIX = "你：";

/** 自动播放：一句的基础停留（秒）和每个字加的时间 */
export const AUTO_BASE = 1.6;
export const AUTO_PER_CHAR = 0.06;

/** 自动播放时这一句停留多久（秒） */
export function autoDelay(text: string): number {
    return Math.round((AUTO_BASE + AUTO_PER_CHAR * text.length) * 100) / 100;
}

/** 一个选项归哪类：有 action 的是任务（.accept 结尾的标"接取任务"）；只 goto 的是追问；都没有的是告辞 */
export function choiceKind(c: DialogChoice): ChoiceKind {
    if (c.action) return "quest";
    if (c.goto) return "talk";
    return "bye";
}

function choiceTag(c: DialogChoice): string {
    if (c.action) return c.action.endsWith(".accept") ? TAG_ACCEPT : "";
    if (c.goto) return TAG_ASK;
    return "";
}

/** choiceRows 的查询（都可以不传） */
export interface ChoiceFilter {
    /** 某段对话看过没有（看过的追问变暗） */
    seen?: (id: string) => boolean;
    /**
     * 这个动作现在还能用吗：动作是某个任务的接取动作、而那个任务已经接过或完成时返回 false。
     * 不是接取动作的（例如 quest.main1.bow）返回 true。
     */
    offered?: (action: string) => boolean;
    /** 对话表：追问要沿 goto 往下看，分支里的任务都接过了就不再显示这个追问 */
    table?: DialogTable;
}

/** 从 id 这段对话开始沿 goto 能走到的全部选项动作（去重，防环） */
export function branchActions(table: DialogTable, id: string): string[] {
    const out: string[] = [];
    const visited = new Set<string>();
    const stack = [id];
    while (stack.length) {
        const cur = stack.pop()!;
        if (visited.has(cur) || !Object.prototype.hasOwnProperty.call(table, cur)) continue;
        visited.add(cur);
        for (const c of table[cur].choices ?? []) {
            if (c.action && out.indexOf(c.action) < 0) out.push(c.action);
            if (c.goto) stack.push(c.goto);
        }
    }
    return out;
}

/** 这个选项还要不要显示：接取动作对应的任务已经接过就不显示；追问分支里有任务、而且全都接过了也不显示 */
export function choiceVisible(c: DialogChoice, f: ChoiceFilter): boolean {
    const offered = f.offered;
    if (!offered) return true;
    if (c.action && !offered(c.action)) return false;
    if (c.goto && !c.action && f.table) {
        const acts = branchActions(f.table, c.goto);
        // 分支里能接的动作都用不了了（只看会被 offered 拦下的接取动作；纯剧情分支照常显示）
        const gated = acts.filter(a => !offered(a));
        if (gated.length > 0 && gated.length === acts.length) return false;
    }
    return true;
}

/**
 * 选项行：数据里还要显示的选项按顺序编号 1、2；最后加固定的"告辞"（Esc）。
 * 数据里已经有"只结束"的选项（没有 action 和 goto，例如"多谢提点"）时不再加"告辞"，免得两个按钮做同一件事。
 * index 是数据里的下标（Dialog.choose 用），隐藏了前面的选项时和行号不同。
 */
export function choiceRows(choices: readonly DialogChoice[], f: ChoiceFilter = {}): ChoiceRow[] {
    const rows: ChoiceRow[] = [];
    choices.forEach((c, i) => {
        if (!choiceVisible(c, f)) return;
        rows.push({
            text: c.text, kind: choiceKind(c), tag: choiceTag(c), key: String(rows.length + 1),
            seen: !!c.goto && !!f.seen && f.seen(c.goto), index: i,
        });
    });
    if (!rows.some(r => r.kind === "bye")) {
        rows.push({ text: BYE_TEXT, kind: "bye", tag: "", key: BYE_KEY, seen: false, index: -1 });
    }
    return rows;
}

/** UBB 里的方括号转义（对话文字里不会出现，防御一下） */
export function escapeUbb(s: string): string {
    return s.replace(/\[/g, "［").replace(/\]/g, "］");
}

/** 当前这一句的正文 UBB；没有句子时空串 */
export function bodyUbb(line: DialogLine | null): string {
    if (!line) return "";
    const t = escapeUbb(line.text);
    if (line.who === SPEAKER_NARRATOR) return `[color=${DIALOG_COLOR.dim}][i]${t}[/i][/color]`;
    if (line.who === SPEAKER_PLAYER) return `[color=${DIALOG_COLOR.jade}]${PLAYER_PREFIX}[/color]${t}`;
    return t;
}

/** 翻页：count 个菱形（看过的暗金、当前亮金、没看的灰）+ "第几 / 共几"。只有 1 句时不显示 */
export function pagerUbb(index: number, count: number): string {
    if (count <= 1 || index < 0) return "";
    const dots: string[] = [];
    for (let i = 0; i < count; i++) {
        const c = i < index ? DIALOG_COLOR.dotRead : i === index ? DIALOG_COLOR.dotOn : DIALOG_COLOR.dotOff;
        dots.push(`[color=${c}]◆[/color]`);
    }
    return `${dots.join(" ")}   [color=${DIALOG_COLOR.mute}]${Math.min(index + 1, count)} / ${count}[/color]`;
}

/** 名字牌上的 NPC：当前句是表里的 NPC 说的就用他，否则（主角、旁白、坏 id）用对话发起的 NPC */
export function speakerOf(who: string, starter: NpcDef | null): NpcDef | null {
    if (who && Object.prototype.hasOwnProperty.call(NPCS, who)) return NPCS[who];
    return starter;
}

/** 名字牌右边的小字：NPC 所在聚落名 */
export function speakerSub(npc: NpcDef | null): string {
    if (!npc) return "";
    return Object.prototype.hasOwnProperty.call(TOWNS, npc.town) ? TOWNS[npc.town].name : "";
}

/** 头像下的徽章字：名字第一个字 */
export function badgeChar(npc: NpcDef | null): string {
    return npc && npc.name ? npc.name.charAt(0) : "";
}
