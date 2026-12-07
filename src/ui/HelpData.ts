/**
 * 说明面板（ui/HelpPanel）的文字：按键说明表、折行。纯数据和纯函数，不依赖 Laya（tools/test/help.test.ts 测）。
 *
 * 按键说明以 data/Input 的 INPUT_BINDINGS 为准：键位从表里读，这里只写每个动作是干什么的（ACTION_HELP）。
 * DEBUG 动作（debugFar、debugPeak、小键盘的渲染层开关）不列。鼠标的分工见 game/actors/PlayerInput 文件头。
 * 手机按钮从 TOUCH_BUTTONS、TOP_RIGHT_BUTTONS 读按钮上的字（只读，不改那两张表）。
 */
import type { InputAction } from "../core/InputMap";
import { INPUT_BINDINGS, TOP_RIGHT_BUTTONS, TOUCH_BUTTONS } from "../data/Input";
import { keyDisplayName } from "./HudData";

/** 面板里的一行：head = 小标题；dim = 次要（说明、空列表） */
export interface HelpLine {
    text: string;
    head?: boolean;
    dim?: boolean;
}

/** 每个玩家能用的动作是干什么的（顺序 = 操作页里列出的顺序） */
export const ACTION_HELP: readonly { action: InputAction; text: string }[] = [
    { action: "attack", text: "射箭：按住连射，自动瞄准最近的敌人" },
    { action: "charge", text: "蓄力：按住，满蓄松开伤害更高" },
    { action: "dodge", text: "翻滚：躲开地上的红圈" },
    { action: "sprint", text: "冲刺：按住，消耗灵息（骑马时也能冲刺）" },
    { action: "interact", text: "交互：交谈、采集、开宝箱、钓鱼、驯马、家园建筑；旁边没有这些时按住砍面前的树" },
    { action: "element", text: "切换元素：无 → 风 → 火（没拿到的跳过）" },
    { action: "skill1", text: "技能 1" },
    { action: "skill2", text: "技能 2" },
    { action: "skill3", text: "技能 3" },
    { action: "potion", text: "喝药" },
    { action: "mount", text: "召唤坐骑 / 下马" },
    // 5.0：键先绑上，功能在 5.2（灵视）、5.7（大招）做完前按了没反应
    { action: "spiritSight", text: "灵视开关（获得灵视后）" },
    { action: "ultimate", text: "大招（能量满时）" },
    { action: "map", text: "开关大地图" },
    { action: "bag", text: "背包" },
    { action: "character", text: "角色（属性、装备、能力）" },
    { action: "talent", text: "天赋（10 级起每级 1 点）" },
    { action: "skills", text: "换技能、装符文（脱战时）" },
    { action: "mountPanel", text: "坐骑面板：选当前坐骑、看马厩容量" },
    { action: "menu", text: "关闭最上层的面板" },
];

/** 只给开发用的动作（不列在说明里） */
export function isDebugAction(a: string): boolean {
    return a.indexOf("debug") === 0;
}

/** 动作的键（显示文字，"/" 分隔）；没有绑定返回 "" */
function keysOf(action: InputAction): string {
    const out: string[] = [];
    for (const b of INPUT_BINDINGS.keys) if (b.action === action) for (const k of b.keys) out.push(keyDisplayName(k));
    return out.join(" / ");
}

/** 电脑的按键说明（键盘 + 鼠标） */
export function pcKeyLines(): HelpLine[] {
    const m = INPUT_BINDINGS.move;
    const first = (ks: readonly string[], i: number) => keyDisplayName(ks[i] ?? ks[0]);
    const wasd = [m.up, m.left, m.down, m.right].map(k => first(k, 0)).join(" ");
    const arrows = [m.up, m.left, m.down, m.right].map(k => first(k, 1)).join("");
    const out: HelpLine[] = [{ text: "电脑", head: true }, { text: `${wasd} / ${arrows}　移动` }];
    for (const h of ACTION_HELP) {
        const k = keysOf(h.action);
        if (k) out.push({ text: `${k}　${h.text}` });
    }
    out.push(
        { text: "鼠标左键　点 3D 世界射箭（按住连射）" },
        { text: "鼠标右键　点地面自动走过去，点树走过去砍" },
        { text: "左键或右键点小地图 / 大地图　走到地图上那个位置；大地图上点激活过的风铃石传送" },
        { text: "滚轮　缩放镜头" },
        { text: "点左上角头像　角色（和 C 键一样）" },
        { text: "点小地图下面的地名　开关大地图（和 M 键一样）" },
        { text: "屏幕上的按钮（小地图左边、右下技能盘）和对应的快捷键效果一样", dim: true },
    );
    return out;
}

/** 手机的操作说明（摇杆、手势、按钮） */
export function touchKeyLines(): HelpLine[] {
    const label = (id: string) => {
        for (const b of TOUCH_BUTTONS) if (b.id === id) return b.label;
        for (const b of TOP_RIGHT_BUTTONS) if (b.id === id) return b.label;
        return id;
    };
    return [
        { text: "手机", head: true },
        { text: "屏幕左侧按住拖动　摇杆移动" },
        { text: "其他地方拖动　转镜头；双指捏合　缩放" },
        { text: "轻点　点地面走过去，点树走过去砍，点小地图走到那里" },
        { text: `${label("attack")}　点按射箭（自动瞄准），按住蓄力、松开发射` },
        { text: `${label("chop")}　交互：靠近人、草药、宝箱、水边、野马、家园建筑时字会变；按住砍树` },
        { text: `${label("dodge")}　翻滚` },
        { text: `${label("potion")}　喝药` },
        { text: `${label("mount")}　召唤坐骑 / 下马` },
        { text: `${label("element")}　切换元素：无 → 风 → 火 → 无（按钮上显示当前元素）` },
        { text: `${label("skill1")} ${label("skill2")} ${label("skill3")}　技能` },
        { text: `${label("ultimate")}　大招（能量满时；技能圈左边，10 级解锁）` },
        { text: `${label("bag")}（小地图下面）　背包` },
        { text: `${label("spirit")}（背包左边）　灵视开关（获得灵视后出现）` },
        { text: "左上角头像　角色" },
        { text: "小地图下面的地名　开关大地图（开着时写\"收起地图\"）；大地图右上角的 ×　关上" },
    ];
}

/** 操作页：当前平台的在前，另一种在后 */
export function controlLines(touch: boolean): HelpLine[] {
    const pc = pcKeyLines(), mob = touchKeyLines();
    return touch ? [...mob, { text: "" }, ...pc] : [...pc, { text: "" }, ...mob];
}

/** 当前建议页 */
export function adviceLines(list: readonly { text: string }[]): HelpLine[] {
    const out: HelpLine[] = [{ text: "任务栏写着任务目标；这里是任务以外现在可以做的事，排在前面的更要紧", dim: true }];
    if (list.length === 0) out.push({ text: "现在没有别的建议，跟着任务栏走就好", dim: true });
    list.forEach((a, i) => out.push({ text: `${i + 1}. ${a.text}` }));
    return out;
}

// ───────────────────────── 折行 ─────────────────────────

/** 一个字符的宽度（字号的倍数）：中文和全角按 1，其余按 0.55（够用的估计，不量字） */
export function charWidth(ch: string): number {
    const c = ch.charCodeAt(0);
    return c >= 0x2e80 || (c >= 0x2190 && c <= 0x21ff) ? 1 : 0.55;
}

/**
 * 按宽度折行：maxUnits 是一行最多多少个"字号宽"（内容宽 / 字号）。不拆英文单词（这里的文字几乎都是中文，够用）；
 * 后续行缩进两个空格以外不做别的处理。空文字返回 [""]（保留空行）
 */
export function wrapText(text: string, maxUnits: number): string[] {
    if (!text) return [""];
    const lim = Math.max(4, maxUnits);
    const out: string[] = [];
    let line = "", w = 0;
    for (const ch of text) {
        const cw = charWidth(ch);
        if (w + cw > lim && line) {
            out.push(line);
            line = "  ";
            w = 1.1;
        }
        line += ch;
        w += cw;
    }
    out.push(line);
    return out;
}

/** 把若干行按宽度折好（每个折出来的行带原来的样式） */
export function wrapLines(lines: readonly HelpLine[], maxUnits: number): HelpLine[] {
    const out: HelpLine[] = [];
    for (const l of lines) for (const t of wrapText(l.text, maxUnits)) out.push({ text: t, head: l.head, dim: l.dim });
    return out;
}

/** 分页：总行数、每页行数 → 页数（至少 1） */
export function pageCount(total: number, perPage: number): number {
    return Math.max(1, Math.ceil(total / Math.max(1, perPage)));
}
