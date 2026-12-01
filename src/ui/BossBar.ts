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
}

/** 血条的数据来源：active 为 null 时隐藏 */
export interface BossBarSource {
    readonly active: BossBarTarget | null;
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

const COLOR_BG = "#000000";
const BG_ALPHA = 0.55;
const COLOR_FILL = "#c0392b";
const COLOR_ENRAGED = "#ff5a1f";
const COLOR_INVULN = "#8a8f98";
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
    private shownState = "";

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
        const color = a.invulnerable ? COLOR_INVULN : a.enraged ? COLOR_ENRAGED : COLOR_FILL;
        if (color !== this.shownColor) { this.shownColor = color; this.drawFill(); }
        const state = bossStateText(a.enraged, a.invulnerable);
        if (state !== this.shownState) {
            this.shownState = state;
            this.stateText.text = state;
            this.stateText.color = a.invulnerable ? COLOR_STATE_INVULN : COLOR_STATE_ENRAGED;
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
        g.drawRect(0, 0, p.w, BOSS_BAR_H, COLOR_BG, FALLBACK.panelLine, 1);
        this.bg.pos(0, by);
        this.fill.pos(0, by);
        if (this.shownColor) this.drawFill();
        const tg = this.ticks.graphics;
        tg.clear();
        for (const tx of phaseTickXs(p.w)) tg.drawLine(tx, by - 2, tx, by + BOSS_BAR_H + 2, COLOR_TICK, 2);
        this.nameText.pos(0, 0);
        this.nameText.size(p.w * 0.7, NAME_H);
        this.stateText.pos(p.w * 0.7, 2);
        this.stateText.size(p.w * 0.3, NAME_H);
    }

    private drawFill() {
        const g = this.fill.graphics;
        g.clear();
        g.drawRect(0, 0, this.place.w, BOSS_BAR_H, this.shownColor);
    }
}
