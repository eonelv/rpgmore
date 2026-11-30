/**
 * 电脑主界面按钮：每个操作除了快捷键，屏幕上也有一个按钮，按钮上标着快捷键。手机上不建（手机有 ui/TouchControls 的触屏按钮）。
 *
 * 两组：
 * - 小地图下方一排（top）：背包 I、角色 C、地图 M、说明。宽度和小地图一样（右边距 10、宽 200），顶边 = 小地图下边 + 10。
 *   任务栏（ui/QuestTracker）在电脑上排在这一排下面（PC_TOP_ROW_BOTTOM）。
 * - 技能栏旁边一排（action）：切换元素 Q（显示当前元素名）、坐骑 X、喝药 F（显示剩余药瓶数）。
 *   宽屏放在技能栏正上方，和三个格子一一对齐；窄屏（1334 高 750 时舞台宽 < 832）放在技能栏左边同一行。
 *   理由：操作提示（ui/TutorialLayout 的 hintLayout，宽 440 居中）窄屏时横向碰到技能栏，会被顶到技能栏正上方，
 *   放在上方就会和它重叠；放在左边同一行时操作提示照样被技能栏顶上去，两者不重叠（tools/test/pcbuttons.test.ts 检查）。
 *   任务栏、提示卡片的底边让开这一排（questTrackerLayout 的 bottomLimit）。
 *
 * 点按钮的效果和按快捷键完全一样：有动作的按钮调 trigger(action)，组装根接 InputMap.trigger（和按键走同一个 fire）；
 * "说明"没有快捷键，调 onHelp。点按钮时不寻路、不射箭：组装根把 hitTest 并进 PlayerInput 的 blocked。
 * 大地图打开时，被大地图盖住的按钮隐藏（窄窗口时小地图下方那一排在大地图范围里），不响应点击。
 *
 * 快捷键文字从 data/Input 的 INPUT_BINDINGS 读（keyLabel），改键位表时按钮跟着变。
 * 位置由纯函数 pcButtonsLayout 算（tools/test/pcbuttons.test.ts 检查和小地图、任务栏、技能栏、提示卡片、GM 面板入口不重叠）。
 */
import type { InputAction } from "../core/InputMap";
import { INPUT_BINDINGS } from "../data/Input";
import { UI_Z } from "./Layers";
import { skillBarLayout } from "./SkillBarHud";
import { FALLBACK, TEXT_COLOR } from "./kit/Skins";

// ───────────────────────── 常量（像素） ─────────────────────────

/** 小地图（ui/Minimap：边长 200，离右边、上边 10） */
const MINIMAP = 200, MINIMAP_MARGIN = 10;
/** 上面一排：顶边、高、按钮间隔 */
export const PC_TOP_ROW_Y = MINIMAP_MARGIN + MINIMAP + 10;
export const PC_TOP_ROW_H = 30;
const TOP_GAP = 6;
/** 上面一排的下边：电脑任务栏的顶边 = 它 + 8（ui/QuestTracker） */
export const PC_TOP_ROW_BOTTOM = PC_TOP_ROW_Y + PC_TOP_ROW_H;
/** 技能栏上方一排：高（两行字）、离技能栏上边的距离 */
export const PC_ACTION_H = 38;
const ACTION_GAP = 8;
/** 字号 */
const TOP_FONT = 13;
const ACTION_FONT = 13;
const KEY_FONT = 11;
/** 操作提示的最大宽度（= ui/TutorialLayout 的 HINT_W_MAX；这里不 import 它，免得循环引用，测试核对两者相等） */
export const PC_HINT_W = 440;
const BG_ALPHA = 0.75;

// ───────────────────────── 快捷键文字（纯函数） ─────────────────────────

/** Laya 键名 → 显示给玩家的文字（"NUMBER_1" → "1"，"SPACE" → "空格"） */
export function keyDisplayName(name: string): string {
    const special: Record<string, string> = {
        SPACE: "空格", SHIFT: "Shift", ESCAPE: "Esc", UP: "↑", DOWN: "↓", LEFT: "←", RIGHT: "→", ENTER: "回车", TAB: "Tab",
    };
    if (special[name]) return special[name];
    const m = /^NUMBER_(\d)$/.exec(name);
    if (m) return m[1];
    return name;
}

/** 一个动作在键位表里的全部键（显示文字）；没有绑定返回空数组 */
export function actionKeys(action: InputAction): string[] {
    const out: string[] = [];
    for (const b of INPUT_BINDINGS.keys) if (b.action === action) for (const k of b.keys) out.push(keyDisplayName(k));
    return out;
}

/** 按钮上标的快捷键：第一个键；没有绑定返回 "" */
export function keyLabel(action: InputAction): string {
    const k = actionKeys(action);
    return k.length > 0 ? k[0] : "";
}

// ───────────────────────── 按钮表和布局（纯函数） ─────────────────────────

export type PcButtonId = "bag" | "character" | "map" | "help" | "element" | "mount" | "potion";

export interface PcButtonDef {
    id: PcButtonId;
    /** 按下触发的动作；null = 没有快捷键（说明） */
    action: InputAction | null;
    /** 按钮上的名字（element、potion 的名字由组装根每帧给：当前元素、剩余药瓶） */
    name: string;
    group: "top" | "action";
}

/** 按钮表（顺序 = 从左到右） */
export const PC_BUTTONS: readonly PcButtonDef[] = [
    { id: "bag", action: "bag", name: "背包", group: "top" },
    { id: "character", action: "character", name: "角色", group: "top" },
    { id: "map", action: "map", name: "地图", group: "top" },
    { id: "help", action: null, name: "说明", group: "top" },
    { id: "element", action: "element", name: "元素", group: "action" },
    { id: "mount", action: "mount", name: "坐骑", group: "action" },
    { id: "potion", action: "potion", name: "喝药", group: "action" },
];

/** 一个按钮的矩形（舞台像素） */
export interface PcButtonPlace {
    id: PcButtonId;
    group: "top" | "action";
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * 全部按钮的位置。
 * top：x 从 W − 210 到 W − 10 平分 4 份（间隔 6），y = PC_TOP_ROW_Y，高 PC_TOP_ROW_H。
 * action：宽屏和技能栏（skillBarLayout，电脑）的三个格子同 x、同宽，底边 = 技能栏上边 − 8，高 PC_ACTION_H；
 *   居中的操作提示（宽 min(PC_HINT_W, W − 20)）横向碰到这个位置时（窄屏），改放到技能栏左边同一行（间隔 8，同高同宽）。
 * @param bottomInset 底部留给 DEBUG 面板的高度（和技能栏传同一个值）
 */
export function pcButtonsLayout(W: number, H: number, bottomInset = 0): PcButtonPlace[] {
    const out: PcButtonPlace[] = [];
    const tops = PC_BUTTONS.filter(b => b.group === "top");
    const x0 = W - MINIMAP_MARGIN - MINIMAP;
    const tw = (MINIMAP - TOP_GAP * (tops.length - 1)) / tops.length;
    tops.forEach((b, i) => out.push({ id: b.id, group: "top", x: x0 + i * (tw + TOP_GAP), y: PC_TOP_ROW_Y, w: tw, h: PC_TOP_ROW_H }));
    const acts = PC_BUTTONS.filter(b => b.group === "action");
    const slots = skillBarLayout(W, H, acts.length, false, bottomInset);
    const hw = Math.max(0, Math.min(PC_HINT_W, W - 20));
    const hintRight = Math.round((W - hw) / 2) + hw;
    const aboveLeft = slots[0].x - slots[0].size / 2;
    // 操作提示横向不碰技能栏时，它停在屏幕最下面（或被交谈提示顶到技能栏的高度），横向也碰不到正上方这一排
    if (hintRight <= aboveLeft) {
        acts.forEach((b, i) => {
            const s = slots[i];
            const top = s.y - s.size / 2;
            out.push({ id: b.id, group: "action", x: s.x - s.size / 2, y: top - ACTION_GAP - PC_ACTION_H, w: s.size, h: PC_ACTION_H });
        });
    } else {
        // 技能栏左边同一行：从右往左排，和技能栏同样的格子宽和间隔
        const pitch = slots.length > 1 ? slots[1].x - slots[0].x : slots[0].size + ACTION_GAP;
        acts.forEach((b, i) => {
            const s = slots[0], k = acts.length - i;
            out.push({ id: b.id, group: "action", x: aboveLeft - ACTION_GAP - s.size - (k - 1) * pitch, y: s.y - s.size / 2, w: s.size, h: s.size });
        });
    }
    return out;
}

/** 大地图的矩形（ui/Minimap.layout 的 big：边长 min(W, H) − 80，居中） */
export function bigMapRect(W: number, H: number): { x: number; y: number; w: number; h: number } {
    const s = Math.min(W, H) - 80;
    return { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s };
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 按钮上的文字：上面一排"背包 I"（没有快捷键只写名字）；下面一排两行"风元素\nQ" */
export function pcButtonText(def: Pick<PcButtonDef, "action" | "group">, name: string): string {
    const k = def.action ? keyLabel(def.action) : "";
    if (def.group === "top") return k ? `${name} ${k}` : name;
    return name;
}

// ───────────────────────── 显示 ─────────────────────────

interface Btn {
    def: PcButtonDef;
    view: Laya.Sprite;
    text: Laya.Text;
    key: Laya.Text | null;
    place: PcButtonPlace;
    name: string;
    hidden: boolean;
}

export class PcButtons {
    /** 说明按钮（没有快捷键）：组装根打开说明面板 */
    onHelp: () => void = () => { };

    private root = new Laya.Sprite();
    private buttons: Btn[] = [];
    private bigMap = false;

    /**
     * @param trigger 有动作的按钮被点时调用（组装根接 InputMap.trigger，和按快捷键走同一条路）
     * @param bottomInset 底部留给 DEBUG 面板的高度（和技能栏传同一个值）
     */
    constructor(private trigger: (action: InputAction) => void, private bottomInset = 0) {
        const root = this.root;
        root.name = "pcButtons";
        // 根节点要 mouseEnabled，Laya 的命中检测才会进入子节点（同 ui/kit/Panel 的说明）
        root.mouseEnabled = true;
        for (const def of PC_BUTTONS) {
            const view = new Laya.Sprite();
            view.mouseEnabled = true;
            const text = this.makeText(def.group === "top" ? TOP_FONT : ACTION_FONT);
            view.addChild(text);
            let key: Laya.Text | null = null;
            if (def.group === "action") {
                key = this.makeText(KEY_FONT);
                key.color = TEXT_COLOR.dim;
                key.text = def.action ? keyLabel(def.action) : "";
                view.addChild(key);
            }
            const b: Btn = { def, view, text, key, place: { id: def.id, group: def.group, x: 0, y: 0, w: 0, h: 0 }, name: def.name, hidden: false };
            view.on(Laya.Event.CLICK, this, (e?: Laya.Event) => this.press(b, e));
            root.addChild(view);
            this.buttons.push(b);
            text.text = pcButtonText(def, def.name);
        }
        Laya.stage.addChild(root);
        // 和任务栏同层（ui/Layers 的 questTracker）：盖住状态条和 DEBUG 文字，被小地图 / 大地图、提示、面板盖住
        root.zOrder = UI_Z.questTracker;
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
    }

    /** 改按钮上的名字（元素按钮：当前元素；喝药按钮：剩余药瓶）。没变时不改文字 */
    setName(id: PcButtonId, name: string) {
        const b = this.buttons.find(x => x.def.id === id);
        if (!b || b.name === name) return;
        b.name = name;
        b.text.text = pcButtonText(b.def, name);
    }

    /** 大地图开着：被它盖住的按钮隐藏、不响应（每帧调，变了才重排） */
    setBigMap(big: boolean) {
        if (big === this.bigMap) return;
        this.bigMap = big;
        this.applyHidden();
    }

    /** 舞台坐标 (x, y) 在某个显示中的按钮上（组装根并进 blocked：点按钮不寻路、不射箭） */
    hitTest(x: number, y: number): boolean {
        for (const b of this.buttons) {
            if (b.hidden) continue;
            const p = b.place;
            if (x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h) return true;
        }
        return false;
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        for (const b of this.buttons) b.view.offAllCaller(this);
        this.root.destroy(true);
        this.onHelp = () => { };
    }

    private press(b: Btn, e?: Laya.Event) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (b.hidden) return;
        if (b.def.action) this.trigger(b.def.action);
        else this.onHelp();
    }

    private makeText(size: number): Laya.Text {
        const t = new Laya.Text();
        t.fontSize = size;
        t.color = TEXT_COLOR.body;
        t.stroke = 2;
        t.strokeColor = TEXT_COLOR.stroke;
        t.align = "center";
        t.valign = "middle";
        t.mouseEnabled = false;
        return t;
    }

    private layout() {
        const places = pcButtonsLayout(Laya.stage.width, Laya.stage.height, this.bottomInset);
        for (const b of this.buttons) {
            const p = places.find(q => q.id === b.def.id);
            if (!p) continue;
            b.place = p;
            b.view.pos(p.x, p.y);
            b.view.size(p.w, p.h);
            const g = b.view.graphics;
            g.clear();
            g.drawRect(0, 0, p.w, p.h, FALLBACK.tooltip, FALLBACK.panelLine, 1);
            b.view.alpha = BG_ALPHA;
            if (b.key) {
                // 两行：名字在上，快捷键在下
                b.text.pos(0, 2);
                b.text.size(p.w, p.h * 0.55);
                b.key.pos(0, p.h * 0.55);
                b.key.size(p.w, p.h * 0.45 - 2);
            } else {
                b.text.pos(0, 0);
                b.text.size(p.w, p.h);
            }
        }
        this.applyHidden();
    }

    private applyHidden() {
        const big = bigMapRect(Laya.stage.width, Laya.stage.height);
        for (const b of this.buttons) {
            b.hidden = this.bigMap && overlaps(b.place, big);
            b.view.visible = !b.hidden;
        }
    }
}
