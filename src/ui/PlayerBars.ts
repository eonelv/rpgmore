/**
 * 左上角的主角状态条（任务 1.8，设计 19 §3）：
 *   生命条（带扣血后延迟消退的白色残影，条上写"当前/上限"）
 *   灵息细条（只在消耗或未满时显示，回满 1.5 秒后淡出）
 *   大招能量细条、经验细条
 *   一行文字：等级（满级后显示境界）和经验、金币；生命条右边是药瓶图标（1.7 合并前不显示）
 *
 * 数据只通过 ui/HudViews 的结构接口读（计划修订 #64），不 import game/ 的类。每帧现读，所以读档后不用另外刷新
 * （实现计划 §3.1 第 12 条）；上限变了（升级、读档）时残影直接跟上，不当作扣血。
 *
 * 性能：节点和图形都在构造和 layout（RESIZE）时建好；每帧只改填充条的 scaleX 和灵息条的 alpha，
 * 文字和药瓶图标只在数值变化时更新（不每帧改 Text.text），帧循环里不 new。
 * 时间：真实 dt（§3.1 第 11 条）。
 *
 * 灵息显示在生命条下方的细条，没做设计 19 §3 的"角色头顶圆环"：圆环要在 3D 场景里每帧把头顶投影到屏幕，
 * 和伤害数字一样需要相机，PlayerBars 就不再是纯 2D 了；阶段 1 先用细条，头顶圆环留给以后（见 1.8 日志）。
 */
import { MAX_REALM } from "../data/Balance";
import {
    FullFade, GhostBar, HudEnergyView, HudLifeView, HudPlayerView, HudProgressView, HudWalletView, levelLabel, xpFraction,
} from "./HudViews";
import { uiLayer } from "./Layers";

/** PlayerBars 读取的数据（Game.ts 传入；life 在 1.7 合并后再给，之前为 null） */
export interface PlayerBarsSources {
    player: HudPlayerView;
    progress: HudProgressView;
    wallet: HudWalletView;
    energy: HudEnergyView;
    life: HudLifeView | null;
}

/** 离屏幕左边、上边的距离（像素） */
const MARGIN = 10;
/** 生命条宽度的上限和下限（像素）；实际宽度按屏幕宽度和小地图让位算 */
const BAR_W_MAX = 260;
const BAR_W_MIN = 100;
/** 右上角给小地图留的宽度（像素）：Minimap 小地图边长 200 + 右边距 10 + 间隔 10 */
const MINIMAP_RESERVE = 220;
/** 各条的高度（像素） */
const HP_H = 18;
const STAMINA_H = 6;
const ENERGY_H = 4;
const XP_H = 5;
/** 条与条之间的间隔（像素） */
const GAP = 3;
/** 生命条上的数字、下面那行文字的字号（像素） */
const HP_FONT = 13;
const INFO_FONT = 15;
/** 信息行里等级文字和金币之间的距离（像素） */
const INFO_SPACING = 16;
/** 信息行的高度（像素） */
const INFO_H = 20;
/** 药瓶图标：宽、高、间隔、和生命条的距离（像素） */
const POTION_W = 9;
const POTION_H = 14;
const POTION_GAP = 4;
const POTION_LEFT = 8;
/** 颜色 */
const COLOR_BG = "#000000";
const BG_ALPHA = 0.45;
const COLOR_HP = "#d23a32";
const COLOR_HP_LOW = "#ff6a3a";
const COLOR_GHOST = "#ffffff";
const COLOR_STAMINA = "#57d27a";
const COLOR_ENERGY = "#e0b43a";
const COLOR_XP = "#5aa8ff";
const COLOR_POTION = "#e0485a";
const COLOR_POTION_EMPTY = "#555555";
const COLOR_TEXT = "#ffffff";
const COLOR_STROKE = "#000000";
/** 生命低于这个比例时生命条换成亮色（提醒快死了） */
const HP_LOW_FRAC = 0.3;
/** 残影的透明度 */
const GHOST_ALPHA = 0.85;

/** 各条的竖直位置（相对容器顶部，像素） */
const Y_HP = 0;
const Y_STAMINA = Y_HP + HP_H + GAP;
const Y_ENERGY = Y_STAMINA + STAMINA_H + GAP;
const Y_XP = Y_ENERGY + ENERGY_H + GAP;
const Y_INFO = Y_XP + XP_H + GAP;

/** 整块状态区底边离屏幕顶部的距离（像素）：Hud 的 DEBUG 文字排在它下面 */
/** 状态区底边：信息行最多两行（窄屏时金币换到第二行，1.8 复核问题 2） */
export const PLAYER_BARS_BOTTOM = MARGIN + Y_INFO + INFO_H * 2;

/** 一根条：背景 + （残影）+ 填充，填充用 scaleX 表示比例 */
interface Bar {
    bg: Laya.Sprite;
    fill: Laya.Sprite;
    ghost: Laya.Sprite | null;
    h: number;
    color: string;
    /** 上次设置的比例（没变就不改 scaleX） */
    frac: number;
}

export class PlayerBars {
    private root = new Laya.Sprite();
    private hp: Bar;
    private stamina: Bar;
    private energy: Bar;
    private xp: Bar;
    /** 灵息条（背景 + 填充）的容器，整体改 alpha */
    private staminaBox = new Laya.Sprite();
    private hpText = new Laya.Text();
    private levelText = new Laya.Text();
    private goldText = new Laya.Text();
    private potions = new Laya.Sprite();
    private ghostBar = new GhostBar();
    private staminaFade = new FullFade();
    private width = BAR_W_MAX;
    /** 上次显示的值（变了才更新文字、图标、颜色）。NaN 表示还没显示过 */
    private shownHp = NaN;
    private shownMaxHp = NaN;
    private shownDead = false;
    private shownLevel = NaN;
    private shownRealm = NaN;
    private shownXp = NaN;
    private shownXpNeed = NaN;
    private shownMaxed = false;
    private shownGold = NaN;
    private shownPotions = NaN;
    private shownMaxPotions = NaN;
    private hpLow = false;
    /** 上一帧的生命上限：上限变了（升级、读档）时残影直接跟上 */
    private lastMaxHp = NaN;

    constructor(private s: PlayerBarsSources) {
        const r = this.root;
        r.mouseEnabled = false;
        r.pos(MARGIN, MARGIN);
        this.hp = this.makeBar(r, Y_HP, HP_H, COLOR_HP, true);
        this.staminaBox.mouseEnabled = false;
        r.addChild(this.staminaBox);
        this.stamina = this.makeBar(this.staminaBox, Y_STAMINA, STAMINA_H, COLOR_STAMINA, false);
        this.staminaBox.alpha = 0;
        this.energy = this.makeBar(r, Y_ENERGY, ENERGY_H, COLOR_ENERGY, false);
        this.xp = this.makeBar(r, Y_XP, XP_H, COLOR_XP, false);
        this.setupText(this.hpText, HP_FONT, 2);
        this.hpText.align = "center"; this.hpText.valign = "middle";
        this.hpText.pos(0, Y_HP);
        this.setupText(this.levelText, INFO_FONT, 3);
        this.levelText.pos(0, Y_INFO);
        this.setupText(this.goldText, INFO_FONT, 3);
        this.goldText.pos(0, Y_INFO);
        r.addChild(this.hpText);
        r.addChild(this.levelText);
        r.addChild(this.goldText);
        this.potions.mouseEnabled = false;
        this.potions.visible = false;
        r.addChild(this.potions);
        uiLayer("bars").addChild(r);
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
        this.ghostBar.reset(this.hpFrac());
        this.lastMaxHp = s.player.maxHp;
        this.update(0);
    }

    /** 每帧调用，dt 是真实时间（秒） */
    update(dt: number) {
        const s = this.s, p = s.player;
        // 生命：上限变了（升级、读档）直接跟上，不显示残影
        const frac = this.hpFrac();
        if (p.maxHp !== this.lastMaxHp) { this.lastMaxHp = p.maxHp; this.ghostBar.reset(frac); }
        else this.ghostBar.update(dt, frac);
        this.setFrac(this.hp, this.ghostBar.value);
        this.setGhost(this.hp, this.ghostBar.ghost);
        const low = this.ghostBar.value < HP_LOW_FRAC;
        if (low !== this.hpLow) { this.hpLow = low; this.drawFill(this.hp, low ? COLOR_HP_LOW : COLOR_HP); }
        const hpNow = Math.ceil(p.hp), dead = !!p.dead;
        if (hpNow !== this.shownHp || p.maxHp !== this.shownMaxHp || dead !== this.shownDead) {
            this.shownHp = hpNow; this.shownMaxHp = p.maxHp; this.shownDead = dead;
            this.hpText.text = dead ? "倒下" : `${Math.max(0, hpNow)}/${Math.round(p.maxHp)}`;
        }

        // 灵息：未满时显示，回满后 1.5 秒淡出
        const st = p.stamina;
        this.staminaFade.update(dt, st.value, st.max);
        if (this.staminaBox.alpha !== this.staminaFade.alpha) this.staminaBox.alpha = this.staminaFade.alpha;
        if (this.staminaFade.alpha > 0) this.setFrac(this.stamina, st.max > 0 ? st.value / st.max : 0);

        // 大招能量、经验
        const e = s.energy;
        this.setFrac(this.energy, e.max > 0 ? e.value / e.max : 0);
        const g = s.progress;
        this.setFrac(this.xp, xpFraction(g, MAX_REALM));
        const xpInt = Math.floor(g.xp);
        if (g.level !== this.shownLevel || g.realm !== this.shownRealm || g.maxed !== this.shownMaxed
            || xpInt !== this.shownXp || g.xpNeeded !== this.shownXpNeed) {
            this.shownLevel = g.level; this.shownRealm = g.realm; this.shownMaxed = g.maxed;
            this.shownXp = xpInt; this.shownXpNeed = g.xpNeeded;
            this.levelText.text = levelLabel(g, MAX_REALM);
            this.placeGold();
        }

        // 金币
        const gold = Math.floor(s.wallet.gold);
        if (gold !== this.shownGold) { this.shownGold = gold; this.goldText.text = `金币 ${gold}`; this.placeGold(); }

        // 药瓶（1.7 合并前 life 为 null，不显示）
        const life = s.life;
        if (!life) {
            if (this.potions.visible) this.potions.visible = false;
            this.shownPotions = NaN;
        } else if (life.potions !== this.shownPotions || life.maxPotions !== this.shownMaxPotions) {
            this.shownPotions = life.potions; this.shownMaxPotions = life.maxPotions;
            this.drawPotions(life.potions, life.maxPotions);
            this.potions.visible = true;
        }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    /** 按屏幕宽度定条宽：不压到右上角的小地图 */
    private layout() {
        const avail = Laya.stage.width - MARGIN - MINIMAP_RESERVE - this.potionsWidth(this.s.life ? this.s.life.maxPotions : 0);
        const w = Math.round(Math.max(BAR_W_MIN, Math.min(BAR_W_MAX, avail)));
        this.width = w;
        for (const b of [this.hp, this.stamina, this.energy, this.xp]) {
            b.bg.graphics.clear();
            b.bg.graphics.drawRect(0, 0, w, b.h, COLOR_BG);
            this.drawFill(b, b === this.hp && this.hpLow ? COLOR_HP_LOW : b.color);
            if (b.ghost) {
                b.ghost.graphics.clear();
                b.ghost.graphics.drawRect(0, 0, w, b.h, COLOR_GHOST);
            }
        }
        this.hpText.size(w, HP_H);
        this.potions.pos(w + POTION_LEFT, Y_HP + (HP_H - POTION_H) / 2);
        this.placeGold();
    }

    /**
     * 金币跟在等级文字后面；信息行超过小地图左边（stage.width − MARGIN − MINIMAP_RESERVE）时换到第二行（1.8 复核问题 2）。
     * 只在等级、金币文字或屏幕尺寸变了时调用
     */
    private placeGold() {
        const maxW = Laya.stage.width - MARGIN - MINIMAP_RESERVE;
        const x = Math.ceil(this.levelText.textWidth) + INFO_SPACING;
        if (x + Math.ceil(this.goldText.textWidth) <= maxW) this.goldText.pos(x, Y_INFO);
        else this.goldText.pos(0, Y_INFO + INFO_H);
    }

    private makeBar(parent: Laya.Sprite, y: number, h: number, color: string, withGhost: boolean): Bar {
        const bg = new Laya.Sprite();
        bg.alpha = BG_ALPHA;
        bg.mouseEnabled = false;
        bg.pos(0, y);
        parent.addChild(bg);
        let ghost: Laya.Sprite | null = null;
        if (withGhost) {
            ghost = new Laya.Sprite();
            ghost.alpha = GHOST_ALPHA;
            ghost.mouseEnabled = false;
            ghost.pos(0, y);
            parent.addChild(ghost);
        }
        const fill = new Laya.Sprite();
        fill.mouseEnabled = false;
        fill.pos(0, y);
        parent.addChild(fill);
        return { bg, fill, ghost, h, color, frac: NaN };
    }

    private drawFill(b: Bar, color: string) {
        b.fill.graphics.clear();
        b.fill.graphics.drawRect(0, 0, this.width, b.h, color);
    }

    private setFrac(b: Bar, frac: number) {
        const f = frac > 1 ? 1 : frac > 0 ? frac : 0;
        if (f === b.frac) return;
        b.frac = f;
        b.fill.scaleX = f;
    }

    private setGhost(b: Bar, frac: number) {
        const g = b.ghost;
        if (g && g.scaleX !== frac) g.scaleX = frac;
    }

    private setupText(t: Laya.Text, size: number, stroke: number) {
        t.fontSize = size;
        t.color = COLOR_TEXT;
        t.stroke = stroke;
        t.strokeColor = COLOR_STROKE;
        t.mouseEnabled = false;
    }

    private hpFrac(): number {
        const p = this.s.player;
        if (p.dead) return 0;
        return p.maxHp > 0 ? p.hp / p.maxHp : 0;
    }

    private potionsWidth(max: number): number {
        return max > 0 ? POTION_LEFT + max * (POTION_W + POTION_GAP) : 0;
    }

    /** 画 max 个小瓶子，前 count 个是满的。只在数量变化时调用 */
    private drawPotions(count: number, max: number) {
        const g = this.potions.graphics;
        g.clear();
        const neckW = Math.round(POTION_W * 0.45), neckH = Math.round(POTION_H * 0.3);
        for (let i = 0; i < max; i++) {
            const x = i * (POTION_W + POTION_GAP);
            const c = i < count ? COLOR_POTION : COLOR_POTION_EMPTY;
            g.drawRect(x + (POTION_W - neckW) / 2, 0, neckW, neckH, c);
            g.drawRect(x, neckH, POTION_W, POTION_H - neckH, c, COLOR_STROKE, 1);
        }
        // 药瓶上限变了（1.7 合并或以后加瓶子），条宽要重新让位
        this.layout();
    }
}
