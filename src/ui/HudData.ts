/**
 * 主界面（FGUI MainHudUI）用到的纯数据和纯逻辑，不碰 Laya（tools/test/hudlayout.test.ts、skills.test.ts 检查）：
 * - 快捷键文字（从 data/Input 的 INPUT_BINDINGS 读，改键位表时按钮上的字跟着变）
 * - 技能冷却的显示（比例、秒数文字）和技能栏要读的状态接口 SkillBarView（game/combat/Skills 的 SkillSystem 满足）
 * - 技能盘每个按钮按下触发的动作、图标
 * - 大地图的矩形（主界面在大地图打开时把被盖住的部分藏起来）
 * - 大招按钮、灵视按钮的状态（5.17）：要读的接口 HudUltimateView、HudSpiritView，按钮显隐 wheelVisible
 */
import type { InputAction } from "../core/InputMap";
import { INPUT_BINDINGS } from "../data/Input";

// ───────────────────────── 快捷键文字 ─────────────────────────

/** Laya 键名 → 显示给玩家的文字（"NUMBER_1" → "1"，"SPACE" → "空格"） */
export function keyDisplayName(name: string): string {
    const special: Record<string, string> = {
        SPACE: "空格", SHIFT: "Shift", ESCAPE: "Esc", UP: "↑", DOWN: "↓", LEFT: "←", RIGHT: "→", ENTER: "回车", TAB: "Tab",
    };
    if (special[name]) {
        return special[name];
    }
    const m = /^NUMBER_(\d)$/.exec(name);
    if (m) {
        return m[1];
    }
    return name;
}

/** 一个动作在键位表里的全部键（显示文字）；没有绑定返回空数组 */
export function actionKeys(action: InputAction): string[] {
    const out: string[] = [];
    for (const b of INPUT_BINDINGS.keys) {
        if (b.action !== action) {
            continue;
        }
        for (const k of b.keys) {
            out.push(keyDisplayName(k));
        }
    }
    return out;
}

/** 按钮上标的快捷键：第一个键；没有绑定返回 "" */
export function keyLabel(action: InputAction): string {
    const k = actionKeys(action);
    return k.length > 0 ? k[0] : "";
}

// ───────────────────────── 技能冷却 ─────────────────────────

/** 技能栏要读的状态（SkillSystem 满足） */
export interface SkillBarView {
    readonly slotCount: number;
    /** 槽 i 的技能名；空槽 null */
    slotName(i: number): string | null;
    /** 槽 i 是否已开放（按当前等级） */
    slotUnlocked(i: number): boolean;
    /** 槽 i 的开放等级 */
    slotUnlockLevel(i: number): number;
    /** 冷却还剩多少秒（0 = 可用） */
    cooldownLeft(i: number): number;
    /** 这一次冷却的总时长（秒） */
    cooldownTotal(i: number): number;
}

/** 冷却遮罩的比例 0~1（1 = 刚开始冷却，0 = 可用）。total ≤ 0 时为 0 */
export function cooldownFraction(left: number, total: number): number {
    if (!(left > 0) || !(total > 0)) {
        return 0;
    }
    return Math.min(1, left / total);
}

/**
 * 剩余秒数的显示键（数字，用来判断要不要改文字，不分配字符串）：≥ 1 秒显示整数（向上取整），< 1 秒显示一位小数，0 = 不显示
 */
export function cooldownLabelKey(left: number): number {
    if (!(left > 0)) {
        return 0;
    }
    if (left >= 1) {
        return Math.ceil(left);
    }
    return Math.ceil(left * 10) / 10;
}

/** 剩余秒数的文字（由 cooldownLabelKey 得来）："" = 不显示 */
export function cooldownLabel(key: number): string {
    if (!(key > 0)) {
        return "";
    }
    return key >= 1 ? String(key) : key.toFixed(1);
}

// ───────────────────────── 技能盘按钮 ─────────────────────────

/** 技能盘 / 触屏按钮 id → 按下触发的动作（攻击键接 charge：点按普攻、按住蓄力，和触屏攻击键一样） */
export const WHEEL_ACTIONS: Readonly<Record<string, InputAction>> = {
    attack: "charge", skill1: "skill1", skill2: "skill2", skill3: "skill3", dodge: "dodge", potion: "potion", mount: "mount",
    chop: "interact", bag: "bag", element: "element",
    // 5.17：大招（R）、灵视（V）。按钮 id 要和 data/Input 的 TOUCH_BUTTONS 一致（由规划者加表项，见 docs/进度/5.17.md 集成说明）
    ultimate: "ultimate", spirit: "spiritSight",
};

/** 按钮图标（MainHud 包的 hud_<key>）；技能键按槽里的技能（SKILL_ICONS） */
export const WHEEL_ICONS: Readonly<Record<string, string>> = {
    attack: "bow", dodge: "speed", potion: "potion", mount: "horse", chop: "oak", bag: "bag", spirit: "eye", ultimate: "star",
};

/** 技能 id（data/Skills）→ 图标（MainHud 包的 hud_<key>） */
export const SKILL_ICONS: Readonly<Record<string, string>> = {
    scatter: "scatter", backleap: "leap",
};

/**
 * 5.6a 新增的技能 → 素材 S5 的图标（assets/gen/icons/skill/icon_skill_<名>.png，64×64，GLoader 直接按路径加载）。
 * 图标文件名是素材需求单定的，和技能 id 不完全一样（trap → tripwire 等）
 */
const SKILL_GEN_ICONS: Readonly<Record<string, string>> = {
    pierce: "pierce", trap: "tripwire", homing: "homing", rain: "arrowRain", quake: "quake", decoy: "shadow", burst: "elemBurst",
    barrage: "barrage", windwalk: "windWalk", eagleEye: "eagleEye",
};

/** 大招 id（data/Ultimates）→ 素材 S5 的图标名（assets/gen/icons/skill/icon_ult_<名>.png） */
const ULT_GEN_ICONS: Readonly<Record<string, string>> = {
    arrowStorm: "volley", judgement: "smite", phoenix: "phoenix", absoluteZero: "absoluteZero",
};

/** 图标键 → 路径，模块加载时拼好一次（每帧查表不拼字符串） */
function genPaths(table: Readonly<Record<string, string>>, prefix: string): Readonly<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const id of Object.keys(table)) {
        out[id] = `gen/icons/skill/${prefix}${table[id]}.png`;
    }
    return out;
}
const SKILL_GEN_PATHS = genPaths(SKILL_GEN_ICONS, "icon_skill_");
const ULT_GEN_PATHS = genPaths(ULT_GEN_ICONS, "icon_ult_");

/**
 * 按钮图标键：MainHud 包里有的是 hud 键（"scatter"），否则是素材图的路径（含 "/"，见 iconIsPath）；"" = 没有图标。不分配字符串
 */
export function skillIconKey(id: string | null): string {
    if (!id) {
        return "";
    }
    return SKILL_ICONS[id] || SKILL_GEN_PATHS[id] || "";
}

/** 大招按钮的图标键：当前大招的素材图路径；没装备或没有图时用 hud_star */
export function ultimateIconKey(id: string | null): string {
    return (id && ULT_GEN_PATHS[id]) || "star";
}

/** 图标键是素材图路径（直接给 GLoader），不是 MainHud 包的 hud 键 */
export function iconIsPath(key: string): boolean {
    return key.indexOf("/") >= 0;
}

/** 元素点显示的元素（从左到右）；没解锁的画锁 */
export const HUD_ELEMENTS: readonly string[] = ["wind", "fire", "ice"];

/** 生命条比例（死了为 0） */
export function hpFraction(hp: number, maxHp: number, dead: boolean): number {
    if (dead || !(maxHp > 0)) {
        return 0;
    }
    const f = hp / maxHp;
    return f > 1 ? 1 : f > 0 ? f : 0;
}

// ───────────────────────── 大地图 ─────────────────────────

/** 大地图的矩形（ui/Minimap.layout 的 big：边长 min(W, H) − 80，居中） */
export function bigMapRect(W: number, H: number): { x: number; y: number; w: number; h: number } {
    const s = Math.min(W, H) - 80;
    return { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s };
}

// ───────────────────────── 大招、灵视按钮（5.17） ─────────────────────────

/** 大招要读的状态（game/combat/Ultimate 满足：value、max、full、id、slotOpen()） */
export interface HudUltimateView {
    readonly value: number;
    readonly max: number;
    readonly full: boolean;
    /** 当前装备的大招；没装备 null */
    readonly id: string | null;
    /** 大招槽开放了没有（按当前等级） */
    slotOpen(): boolean;
}

/** 灵视要读的状态：active 是开关（game/world/SpiritSight 满足），owned 是"获得了灵视能力"（组装根按 abilities.has 包一层） */
export interface HudSpiritView {
    readonly active: boolean;
    owned(): boolean;
}

/** 大招按钮的样子：style 同 WheelBtn 的 style 控制器（0 金圈 = 能量满，1 银圈 = 充能中，2 锁 = 槽没开）；mask 是没充满的部分 0~1 */
export interface UltButtonState {
    style: number;
    mask: number;
    full: boolean;
}

/**
 * 大招按钮（纯函数，结果写进 out，不分配）：槽没开 → 锁、没有遮罩；开了 → 遮罩盖住没充满的部分（1 − 能量比例），满了换金圈、发光
 */
export function ultButtonState(v: HudUltimateView, out: UltButtonState): UltButtonState {
    if (!v.slotOpen()) {
        out.style = 2;
        out.mask = 0;
        out.full = false;
        return out;
    }
    const f = v.max > 0 ? v.value / v.max : 0;
    const full = v.full || f >= 1;
    out.style = full ? 0 : 1;
    out.mask = full ? 0 : 1 - (f > 0 ? f : 0);
    out.full = full;
    return out;
}

/** 技能盘上的按钮现在显示吗：灵视键获得灵视后才出现（设计 19 §2.2），其余一直显示 */
export function wheelVisible(id: string, spiritOwned: boolean): boolean {
    return id === "spirit" ? spiritOwned : true;
}
