/**
 * 首领血条（任务 3.14）：和首领战斗时显示在屏幕上方，没有战斗时隐藏。
 *
 * - 名字、血条（填充用 scaleX 表示比例）、阶段刻度（BOSS_PHASE_THRESHOLDS 去掉开头的 1：60%、25%）
 * - 狂暴时血条换色并写"狂暴"；阶段切换无敌时血条变灰并写"无敌"
 * - update(dt) 每帧调用：只改填充的 scaleX 和显隐，颜色、状态字只在变了时改，不分配内存
 *
 * 和区域横幅（ui/AreaBanner：标题在 舞台高 × 0.16 处，字号 64，整宽居中）的关系：横幅不动，血条让位。
 * 宽屏：血条放在顶部（y = 10），夹在左上状态区（右边最多到 x ≈ 317）和小地图（x ≥ W − 210）之间，在横幅标题之上。
 * 这块宽度不够 BOSS_BAR_W_MIN 时（竖屏），改到横幅副标题下面、右上按钮左边、追踪栏上面，见 bossBarLayout。
 *
 * 5.17（兼容阶段 5 首领，字段都可选，旧首领不填照旧）：
 * - 镜像（镜中客）：血条只跟本体（active 必须一直是本体，镜像不换血条）；状态字写"镜像 ×n"（还剩几个镜像），灵视开着时写"灵视中"提示能看本体
 * - 空中（雷翼苍鹏）：盘旋时状态字"空中"、血条变暗（打不到）；俯冲时"俯冲·可反击"、血条亮色
 * - 状态字：无敌时只写"无敌"，否则按 俯冲、空中、狂暴、镜像 拼成一行（bossStatusText），状态键 bossStatusKey 变了才重新拼字
 *
 * 位置由纯函数 bossBarLayout 算（tools/test/questtracker.test.ts 检查）。只用 Laya.Sprite + graphics + Laya.Text。
 * 不依赖 game 层，数据来源是结构类型 BossBarSource（game/actors/BossController 满足）
 */
import { BOSS_PHASE_THRESHOLDS } from "../data/Bosses";
import { uiLayer } from "./Layers";
import { layoutTouchButtons } from "./TouchControls";
import { questTrackerLayout } from "./QuestTracker";
import { FALLBACK, TEXT_COLOR } from "./kit/Skins";

// ───────────────────────── 数据来源（结构类型） ─────────────────────────

/** 正在战斗的首领（和 game/actors/BossBrain 同形的子集） */
export interface BossBarTarget {
    readonly def: { readonly name: string };
    readonly hp: number;
    readonly maxHp: number;
    readonly phase: number;
    readonly enraged: boolean;
    readonly invulnerable: boolean;
    /** 还剩几个镜像（镜中客，5.9）；没有镜像机制的首领不填 */
    readonly mirrors?: number;
    /** 在空中（雷翼苍鹏盘旋，5.9）：地面上打不到 */
    readonly airborne?: boolean;
    /** 正在俯冲（可以反击） */
    readonly diving?: boolean;
}

/** 血条的数据来源：active 为 null 时隐藏。spiritSight：灵视开着（镜像首领时状态字提示"灵视中"），不填当作关着 */
export interface BossBarSource {
    readonly active: BossBarTarget | null;
    readonly spiritSight?: boolean;
}

// ───────────────────────── 常量 ─────────────────────────

/** 血条宽度上下限（像素） */
export const BOSS_BAR_W_MAX = 420;
export const BOSS_BAR_W_MIN = 200;
/** 血条高度 */
export const BOSS_BAR_H = 14;
/** 名字行高度（名字在血条上面） */
const NAME_H = 20;
const NAME_FONT = 16;
const STATE_FONT = 14;
/** 顶部位置的上边距 */
const TOP_Y = 10;
/** 左边让给状态区的宽度：状态区设计宽 444（ui/HudLayout 的 STATUS_W）+ 间隔 6 */
export const BOSS_LEFT_RESERVE = 450;
/** 右边让给小地图的宽度：小地图边长 200 + 边距 10 + 间隔 10（手机） */
export const BOSS_RIGHT_RESERVE = 220;
/** 电脑：右边还有小地图左边那一列菜单按钮（ui/HudLayout 的 pcMenuLayout，左边在 W − 292）+ 间隔 8 */
export const BOSS_RIGHT_RESERVE_PC = 300;
/** 窄屏时离舞台左边的距离、离横幅和右边按钮/追踪栏的间隔 */
const NARROW_SIDE = 10;
const NARROW_GAP = 6;
/** 区域横幅标题的顶边（AreaBanner：round(H × 0.16)） */
export function bannerTitleTop(H: number): number { return Math.round(H * 0.16); }
/** 区域横幅副标题的底边（AreaBanner：副标题在标题顶边 + 80，字号 30，加描边按 38 高算） */
export function bannerBottom(H: number): number { return bannerTitleTop(H) + 80 + 38; }

const COLOR_BG = "#40251f";
const BG_ALPHA = 0.55;
const COLOR_FILL = "#c0392b";
const COLOR_ENRAGED = "#ff5a1f";
const COLOR_INVULN = "#8a8f98";
/** 空中盘旋（打不到）时血条的颜色、俯冲（可反击）时的颜色（5.17） */
const COLOR_AIRBORNE = "#7a4a52";
const COLOR_DIVING = "#ff7a3c";
const COLOR_STATE_DIVING = "#ffe27a";
const COLOR_STATE_INFO = "#bfe6ff";
const COLOR_TICK = "#f4e2b0";
const COLOR_STATE_ENRAGED = "#ffb46a";
const COLOR_STATE_INVULN = "#cfd6e0";

// ───────────────────────── 纯逻辑 ─────────────────────────

/** 血量比例，限制在 0~1（maxHp 不正时为 0） */
export function bossHpFraction(hp: number, maxHp: number): number {
    if (!(maxHp > 0)) return 0;
    const f = hp / maxHp;
    return f <= 0 ? 0 : f >= 1 ? 1 : f;
}

/** 阶段刻度在血条上的 x（相对血条左边，像素）：BOSS_PHASE_THRESHOLDS 去掉开头的 1 */
export function phaseTickXs(w: number): number[] {
    return BOSS_PHASE_THRESHOLDS.slice(1).map(t => Math.round(w * t));
}

/** 状态字：无敌优先于狂暴；都不是时是空串 */
export function bossStateText(enraged: boolean, invulnerable: boolean): string {
    return invulnerable ? "无敌" : enraged ? "狂暴" : "";
}

/** 状态的位：无敌 1、俯冲 2、空中 4、狂暴 8、灵视中 16；镜像数放在 32 以上（mirrors × 32） */
const ST_INVULN = 1, ST_DIVING = 2, ST_AIR = 4, ST_ENRAGED = 8, ST_SIGHT = 16, ST_MIRROR_UNIT = 32;

/**
 * 状态键（纯函数，数字，每帧比较不分配）：俯冲优先于空中（俯冲时不算空中）；灵视中只在还有镜像时算
 */
export function bossStatusKey(t: BossBarTarget, sight = false): number {
    const m = t.mirrors && t.mirrors > 0 ? Math.floor(t.mirrors) : 0;
    let k = m * ST_MIRROR_UNIT;
    if (t.invulnerable) k |= ST_INVULN;
    if (t.diving) k |= ST_DIVING;
    else if (t.airborne) k |= ST_AIR;
    if (t.enraged) k |= ST_ENRAGED;
    if (m > 0 && sight) k |= ST_SIGHT;
    return k;
}

/** 状态字（由 bossStatusKey 拼出，键变了才调）：无敌时只写"无敌"；否则按 俯冲·可反击、空中、狂暴、镜像 ×n（灵视中）的顺序，两个空格隔开 */
export function bossStatusText(key: number): string {
    // 无敌时只写"无敌"（和 3.14 一样：阶段切换无敌期间别的状态不重要）
    if (key & ST_INVULN) return "无敌";
    const parts: string[] = [];
    if (key & ST_DIVING) parts.push("俯冲·可反击");
    if (key & ST_AIR) parts.push("空中");
    if (key & ST_ENRAGED) parts.push("狂暴");
    const m = Math.floor(key / ST_MIRROR_UNIT);
    if (m > 0) parts.push(key & ST_SIGHT ? `镜像 ×${m}（灵视中）` : `镜像 ×${m}`);
    return parts.join("  ");
}

/** 血条颜色：无敌灰 > 俯冲亮橙 > 空中暗红 > 狂暴橙 > 平时红 */
export function bossFillColor(key: number): string {
    if (key & ST_INVULN) return COLOR_INVULN;
    if (key & ST_DIVING) return COLOR_DIVING;
    if (key & ST_AIR) return COLOR_AIRBORNE;
    if (key & ST_ENRAGED) return COLOR_ENRAGED;
    return COLOR_FILL;
}

/** 状态字颜色：无敌灰白、俯冲亮黄、狂暴橙、只有空中或镜像时浅蓝 */
export function bossStatusColor(key: number): string {
    if (key & ST_INVULN) return COLOR_STATE_INVULN;
    if (key & ST_DIVING) return COLOR_STATE_DIVING;
    if (key & ST_ENRAGED) return COLOR_STATE_ENRAGED;
    return COLOR_STATE_INFO;
}

/** 血条整块的位置（舞台像素）：x、y 是名字行左上角，barY 是血条顶边，h 是整块高度 */
export interface BossBarPlace {
    x: number;
    y: number;
    w: number;
    h: number;
    barY: number;
    /** 是否用了窄屏位置（横幅副标题下面） */
    narrow: boolean;
}

/**
 * 血条布局（纯函数）。
 * 宽屏：顶部 y = 10，在 [BOSS_LEFT_RESERVE, W − BOSS_RIGHT_RESERVE] 里居中（手机横屏追踪栏在顶部时右边界收到栏左边 − 6），
 *   宽 min(420, 可用宽)；在横幅标题上面。
 * 可用宽 < BOSS_BAR_W_MIN 时（竖屏）：放到横幅副标题下面（bannerBottom + 6），左边离舞台 10，
 * 右边到 手机：右上按钮命中圆的左缘 − 6；电脑：任务追踪栏的左边 − 6。手机上这条带子的下面是追踪栏的顶边，测试检查不重叠
 * @param touch 手机（右上有背包、角色按钮） @param bottomInset 底部留给 DEBUG 面板的高度（影响追踪栏放哪，和 QuestTracker 传同一个值）
 */
export function bossBarLayout(W: number, H: number, touch: boolean, bottomInset = 0): BossBarPlace {
    const h = NAME_H + BOSS_BAR_H;
    // 手机横屏时追踪栏在小地图左边、顶部（questTrackerLayout 的 side）：右边界收到栏的左边
    const tr = questTrackerLayout(W, H, touch, bottomInset, 0, false);
    const right = tr.mode === "side" ? tr.x - NARROW_GAP : W - (touch ? BOSS_RIGHT_RESERVE : BOSS_RIGHT_RESERVE_PC);
    const avail = right - BOSS_LEFT_RESERVE;
    if (avail >= BOSS_BAR_W_MIN) {
        const w = Math.min(BOSS_BAR_W_MAX, avail);
        const x = Math.round(BOSS_LEFT_RESERVE + (avail - w) / 2);
        return { x, y: TOP_Y, w, h, barY: TOP_Y + NAME_H, narrow: false };
    }
    let nr = tr.x;
    if (touch) {
        nr = W - NARROW_SIDE;
        for (const b of layoutTouchButtons(W, H)) if (b.group === "topRight") nr = Math.min(nr, b.x - b.r * 1.15);
    }
    const x = NARROW_SIDE;
    const w = Math.max(0, Math.floor(Math.min(BOSS_BAR_W_MAX, nr - NARROW_GAP - x)));
    const y = bannerBottom(H) + NARROW_GAP;
    return { x, y, w, h, barY: y + NAME_H, narrow: true };
}

// ───────────────────────── 显示 ─────────────────────────

export class BossBar {
    private root = new Laya.Sprite();
    private bg = new Laya.Sprite();
    private fill = new Laya.Sprite();
    private ticks = new Laya.Sprite();
    private nameText = new Laya.Text();
    private stateText = new Laya.Text();
    private place: BossBarPlace;
    /** 上次显示的状态（变了才改） */
    private shownName: string | null = null;
    private shownFrac = -1;
    private shownColor = "";
    private shownKey = -1;

    constructor(private src: BossBarSource, private touch: boolean, private bottomInset = 0) {
        const root = this.root;
        root.name = "bossBar";
        root.mouseEnabled = false;
        for (const s of [this.bg, this.fill, this.ticks]) { s.mouseEnabled = false; root.addChild(s); }
        this.bg.alpha = BG_ALPHA;
        const n = this.nameText;
        n.fontSize = NAME_FONT;
        n.bold = true;
        n.color = TEXT_COLOR.title;
        n.stroke = 3;
        n.strokeColor = TEXT_COLOR.stroke;
        n.mouseEnabled = false;
        root.addChild(n);
        const st = this.stateText;
        st.fontSize = STATE_FONT;
        st.bold = true;
        st.stroke = 3;
        st.strokeColor = TEXT_COLOR.stroke;
        st.align = "right";
        st.mouseEnabled = false;
        root.addChild(st);
        root.visible = false;
        uiLayer("bossBar").addChild(root);
        this.place = bossBarLayout(Laya.stage.width, Laya.stage.height, touch, bottomInset);
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
    }

    /** 当前位置（测试用） */
    get rect(): Readonly<BossBarPlace> { return this.place; }
    /** 正在显示 */
    get visible(): boolean { return this.root.visible; }
    /** 填充的比例（0~1，测试用） */
    get fillScale(): number { return this.fill.scaleX; }

    /** 每帧调用：没有战斗时隐藏；有时只改填充宽度，颜色和文字变了才改 */
    update(_dt: number) {
        const a = this.src.active;
        if (!a) {
            if (this.root.visible) this.root.visible = false;
            return;
        }
        if (!this.root.visible) this.root.visible = true;
        const name = a.def.name;
        if (name !== this.shownName) { this.shownName = name; this.nameText.text = name; }
        const f = bossHpFraction(a.hp, a.maxHp);
        if (f !== this.shownFrac) { this.shownFrac = f; this.fill.scaleX = f; }
        const key = bossStatusKey(a, !!this.src.spiritSight);
        if (key !== this.shownKey) {
            this.shownKey = key;
            const color = bossFillColor(key);
            if (color !== this.shownColor) { this.shownColor = color; this.drawFill(); }
            this.stateText.text = bossStatusText(key);
            this.stateText.color = bossStatusColor(key);
        }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private layout() {
        const p = this.place = bossBarLayout(Laya.stage.width, Laya.stage.height, this.touch, this.bottomInset);
        this.root.pos(p.x, p.y);
        const by = p.barY - p.y;
        const g = this.bg.graphics;
        g.clear();
        g.drawRect(-3, -3, p.w + 6, BOSS_BAR_H + 6, COLOR_BG, FALLBACK.panelLine, 2);
        this.bg.pos(0, by);
        this.fill.pos(0, by);
        if (this.shownColor) this.drawFill();
        const tg = this.ticks.graphics;
        tg.clear();
        for (const tx of phaseTickXs(p.w)) tg.drawLine(tx, by - 2, tx, by + BOSS_BAR_H + 2, COLOR_TICK, 2);
        this.nameText.pos(0, 0);
        // 5.17：状态字可能有两三段（"俯冲·可反击  狂暴  镜像 ×3"），名字占左 45%、状态字占右 55%
        this.nameText.size(p.w * 0.45, NAME_H);
        this.stateText.pos(p.w * 0.45, 2);
        this.stateText.size(p.w * 0.55, NAME_H);
    }

    private drawFill() {
        const g = this.fill.graphics;
        g.clear();
        g.drawRect(0, 0, this.place.w, BOSS_BAR_H, this.shownColor);
    }
}
