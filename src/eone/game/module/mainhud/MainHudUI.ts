import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { UIString } from "../../strings/UIString";
import { UIConst } from "../common/UIConst";
import { HudHost } from "./HudHost";
import { QuestRender } from "./QuestRender";
import { MAX_REALM } from "../../../../data/Balance";
import { MAX_TRACKED } from "../../../../data/Quests";
import { NO_ELEMENT, elementDef, elementUsable } from "../../../../data/Elements";
import { TOUCH_BUTTONS, TOP_RIGHT_BUTTONS } from "../../../../data/Input";
import { ULTIMATE_SLOT_LEVEL } from "../../../../data/Ultimates";
import {
    HUD_ELEMENTS, UltButtonState, WHEEL_ACTIONS, WHEEL_ICONS, bigMapRect, cooldownFraction, cooldownLabel, cooldownLabelKey, hpFraction, iconIsPath,
    keyLabel, skillIconKey, ultButtonState, ultimateIconKey, wheelVisible,
} from "../../../../ui/HudData";
import {
    LOCO_HINT, STAMINA_RING_COLOR, STAMINA_RING_LOW_COLOR, StaminaRingFade, locoHintKind, locoHintRect, staminaRingFraction, staminaRingLow,
    staminaRingPos, staminaRingWanted,
} from "../../../../ui/HudLoco";
import {
    HudCircle, HudRect, closeMapRect, minimapRect, pcMenuLayout, pcWheelLayout, placeRect, portraitRect, rectsOverlap, ringRect, statusLayout, weatherRect,
} from "../../../../ui/HudLayout";
import { FullFade, GhostBar, xpFraction } from "../../../../ui/HudViews";
import { TRACKER_COLOR, TRACKER_ENTRY_H, bucketText, distanceBucket, trackerHeaderText, trackerStepLine } from "../../../../ui/QuestTracker";
import { layoutTouchButtons } from "../../../../ui/TouchControls";

/** 技能盘的一个按钮 */
interface Wheel {
    id: string;
    btn: fgui.GButton;
    style: fgui.Controller;
    icon: fgui.GLoader;
    cd: fgui.GImage;
    cdText: fgui.GTextField;
    lvReq: fgui.GTextField;
    caption: fgui.GTextField;
    hi: fgui.GObject;
    keyBg: fgui.GObject;
    key: fgui.GTextField;
    /** 大招能量满时的发光圈（5.17） */
    glow: fgui.GObject;
    /** 布局给的显隐（不在这个布局里、被大地图盖住时为 false）；实际显示还要看 wheelVisible（灵视键获得后才出现） */
    laid: boolean;
    shownVisible: boolean;
    shownGlow: boolean;
    /** 当前圆（舞台像素）；null = 这个布局里没有它（隐藏） */
    place: HudCircle | null;
    /** 上次显示的状态（变了才改） */
    shownStyle: number;
    shownStep: number;
    shownLabel: number;
    shownCaption: string;
    shownIcon: string;
}

/**
 * MainHudUI - 主界面（MainHud/MainHudUI，设计稿 design/01_主界面.png），电脑和手机共用。
 *
 * - 左上状态区（StatusPanel）：头像、等级、生命（白色残影）、灵息、能量、经验、金币、药瓶、当前元素
 * - 右上：小地图金环（小地图本身是 ui/Minimap，画在 FGUI 下面）、北、地名牌、天气和时段（电脑）
 * - 电脑：小地图左边一列按钮（地图、背包、角色、说明），右下技能盘（攻击、技 1~3、翻滚、喝药、坐骑、元素点），点了 = 按快捷键
 * - 手机：按钮的手指判定还在 ui/TouchControls（摇杆、按住、多指），这里只按同样的圆画出来，不接点击
 * - 任务栏：标题（点击折叠）、任务条（QuestRender）、当前建议行（点击打开说明面板）。状态在 ui/HudModel
 * - 5.17：大招键（能量遮罩、满了发光、10 级前上锁）、灵视键（获得后出现、开着金圈）、游泳攀爬滑翔时头顶的灵息圈、
 *   滑翔攀爬的操作提示（ui/HudLoco）；数据从 HudHost.deps 的可选字段读，没注入时不显示
 *
 * 位置全部按舞台大小在代码里摆（ui/HudLayout、ui/QuestTracker 的纯函数），组件铺满舞台、自身不挡点击。
 * 数据从 HudHost.deps 读，每帧 update 只在显示内容变化时改文字和图片。
 */
export class MainHudUI extends CoreUI {
    /** 技能盘按钮的外圈半径（WheelBtn 80×80 里的圆，tools/gen/fgui_art.py 的 ring_*） */
    private static readonly WHEEL_R = 37;
    /** 冷却遮罩按 1/60 圈量化 */
    private static readonly MASK_STEPS = 60;
    /** 生命低于这个比例时生命条变亮 */
    private static readonly HP_LOW = 0.3;
    private static readonly HP_LOW_COLOR = "#ffb08a";
    private static readonly MENU_ICONS: Readonly<Record<string, string>> = { bag: "bag", help: "quest" };
    private static readonly MENU_NAMES: Readonly<Record<string, string>> = { bag: "btnBag", help: "btnHelp" };
    private static readonly WHEEL_IDS: readonly string[] = [
        "attack", "skill1", "skill2", "skill3", "dodge", "potion", "mount", "chop", "bag", "element", "ultimate", "spirit",
    ];
    /** 大招能量满时状态区能量条的颜色（平时是图本身的颜色） */
    private static readonly ULT_FULL_COLOR = "#ffe9a8";

    private _root: fgui.GComponent;
    private _status: fgui.GComponent;
    private _lv: fgui.GTextField;
    private _elemIcon: fgui.GLoader;
    private _elemName: fgui.GTextField;
    private _hpBg: fgui.GObject;
    private _hpLag: fgui.GImage;
    private _hpFill: fgui.GImage;
    private _hpText: fgui.GTextField;
    private _flaskCount: fgui.GTextField;
    private _flask: fgui.GObject;
    private _spiritParts: fgui.GObject[] = [];
    private _spiritFill: fgui.GImage;
    private _ultFill: fgui.GImage;
    private _expFill: fgui.GImage;
    private _thinBgs: fgui.GObject[] = [];
    private _expPct: fgui.GTextField;
    private _gold: fgui.GTextField;
    private _ring: fgui.GObject[] = [];
    private _place: fgui.GTextField;
    private _placeBg: fgui.GObject;
    /** 地名牌上的透明点击区：点它开关大地图（手机没有 M 键） */
    private _placeHit: fgui.GObject;
    /** 头像上的透明点击区：点它打开角色面板 */
    private _portraitHit: fgui.GObject;
    private _weather: fgui.GTextField;
    private _menu: Map<string, fgui.GButton> = new Map();
    private _questHead: fgui.GButton;
    private _questList: fgui.GList;
    private _advice: fgui.GButton;
    private _wheels: Wheel[] = [];
    private _pips: fgui.GButton[] = [];
    /** 元素点上次显示的状态（能用、选中） */
    private _pipShown: string[] = [];

    private _ringBg: fgui.GObject;
    private _staminaRing: fgui.GImage;
    private _locoHint: fgui.GTextField;
    private _locoHintBg: fgui.GObject;
    private _ringFade = new StaminaRingFade();
    /** 灵息圈位置的计算结果（复用，不每帧 new） */
    private _ringPos = { x: 0, y: 0 };
    private _head = { x: 0, y: 0 };
    private _ultState: UltButtonState = { style: 2, mask: 0, full: false };
    private _ghost = new GhostBar();
    private _spiritFade = new FullFade();
    private _lastMaxHp = NaN;
    private _shown: Record<string, string | number | boolean> = {};
    private _modelVer = -1;
    private _rowBuckets: number[] = [];
    private _bigMap = false;
    private _W = 0;
    private _H = 0;

    protected onInit(): void {
        this.uiType = UIType.UI_MAIN;
        this.uiLayer = UILayer.UI_LAYER_MAIN;
        this.bNeedMask = false;
    }

    protected getPkgName(): string {
        return UIConst.PKG_MAIN_HUD;
    }

    protected getUIName(): string {
        return "MainHudUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Left_Left;
        this._relationTypeY = fgui.RelationType.Top_Top;
        const ui = this._displayObject;
        this._root = ui;
        ui.opaque = false;
        this.bindStatus(ui.getChild("status").asCom);
        this._ring = ["mmRing", "mmNorth", "mmNorthText"].map(n => ui.getChild(n));
        this._place = ui.getChild("place").asTextField;
        this._placeBg = ui.getChild("placeBg");
        this._placeHit = ui.getChild("placeHit");
        this._placeHit.onClick(this, this.onPlaceClick);
        this._weather = ui.getChild("weather").asTextField;
        for (const id of Object.keys(MainHudUI.MENU_NAMES)) {
            const b = ui.getChild(MainHudUI.MENU_NAMES[id]).asButton;
            b.icon = UIConst.hudIcon(MainHudUI.MENU_ICONS[id]);
            b.title = id === "help" ? "" : keyLabel(id as "bag");
            b.getChild("keyBg").visible = id !== "help";
            b.data = id;
            b.onClick(this, this.onMenuClick);
            this._menu.set(id, b);
        }
        this._questHead = ui.getChild("questHead").asButton;
        this._questList = ui.getChild("questList").asList;
        this._advice = ui.getChild("advice").asButton;
        this._questHead.onClick(this, this.onQuestHead);
        this._advice.onClick(this, this.onAdvice);
        this._questList.itemRenderer = Laya.Handler.create(this, this.renderQuest, null, false);
        this._questList.touchable = false;
        for (const id of MainHudUI.WHEEL_IDS) {
            this._wheels.push(this.bindWheel(id, ui.getChild("w_" + id).asButton));
        }
        this._ringBg = ui.getChild("staminaRingBg");
        this._staminaRing = ui.getChild("staminaRing").asImage;
        this._staminaRing.fillMethod = fgui.FillMethod.Radial360;
        this._staminaRing.fillOrigin = fgui.FillOrigin.Top;
        this._staminaRing.fillClockwise = true;
        this._locoHint = ui.getChild("locoHint").asTextField;
        this._locoHintBg = ui.getChild("locoHintBg");
        this._ringFade = new StaminaRingFade();
        for (let i = 0; i < 3; i++) {
            const p = ui.getChild("elem" + i).asButton;
            p.data = i;
            p.onClick(this, this.onPipClick);
            this._pips.push(p);
        }
        this._shown = {};
        this._modelVer = -1;
        this._lastMaxHp = NaN;
        HudHost.view = this;
        this.update(0);
    }

    public onResize(): void {
        super.onResize();
        if (!this._root) {
            return;
        }
        this._root.setScale(1, 1);
        this._root.setXY(0, 0);
        this.layout();
    }

    protected onRemoved(): void {
        for (const b of this._menu.values()) {
            b.offClick(this, this.onMenuClick);
        }
        this._placeHit.offClick(this, this.onPlaceClick);
        this._portraitHit.offClick(this, this.onPortraitClick);
        this._questHead.offClick(this, this.onQuestHead);
        this._advice.offClick(this, this.onAdvice);
        this._questList.itemRenderer = null;
        for (const w of this._wheels) {
            w.btn.offClick(this, this.onWheelClick);
        }
        for (const p of this._pips) {
            p.offClick(this, this.onPipClick);
        }
        this._menu.clear();
        this._wheels = [];
        this._pips = [];
        if (HudHost.view === this) {
            HudHost.view = null;
        }
    }

    // ── 每帧 ──

    public update(dt: number): void {
        const deps = HudHost.deps;
        if (!deps || !this._root) {
            return;
        }
        if (Laya.stage.width !== this._W || Laya.stage.height !== this._H) {
            this.layout();
        }
        const big = deps.bigMap();
        if (big !== this._bigMap) {
            this._bigMap = big;
            this.layout();
        }
        if (deps.model.version !== this._modelVer) {
            this.layoutTracker();
        }
        this.updateStatus(dt);
        this.updateWheels();
        this.updateLoco(dt);
        this.updateDistances();
        this.setText(this._place, "place", this._bigMap ? UIString.HUD_CLOSE_MAP : deps.place());
        this.setText(this._weather, "weather", deps.weather());
    }

    // ── 状态区 ──

    private bindStatus(c: fgui.GComponent): void {
        this._status = c;
        this._portraitHit = c.getChild("portraitHit");
        this._portraitHit.onClick(this, this.onPortraitClick);
        this._lv = c.getChild("lv").asTextField;
        this._elemIcon = c.getChild("elemIcon").asLoader;
        this._elemName = c.getChild("elemName").asTextField;
        this._hpBg = c.getChild("hpBg");
        this._hpLag = c.getChild("hpLag").asImage;
        this._hpFill = c.getChild("hpFill").asImage;
        this._hpText = c.getChild("hpText").asTextField;
        this._flask = c.getChild("flask");
        this._flaskCount = c.getChild("flaskCount").asTextField;
        this._spiritParts = ["spiritLabel", "spiritBg", "spiritFill"].map(n => c.getChild(n));
        this._spiritFill = c.getChild("spiritFill").asImage;
        this._ultFill = c.getChild("ultFill").asImage;
        this._expFill = c.getChild("expFill").asImage;
        this._thinBgs = ["spiritBg", "ultBg", "expBg"].map(n => c.getChild(n));
        this._expPct = c.getChild("expPct").asTextField;
        this._gold = c.getChild("gold").asTextField;
        for (const img of [this._hpLag, this._hpFill, this._spiritFill, this._ultFill, this._expFill]) {
            img.fillMethod = fgui.FillMethod.Horizontal;
            img.fillOrigin = fgui.FillOrigin.Left;
        }
    }

    private updateStatus(dt: number): void {
        const d = HudHost.deps;
        const p = d.player;
        const frac = hpFraction(p.hp, p.maxHp, !!p.dead);
        if (p.maxHp !== this._lastMaxHp) {
            this._lastMaxHp = p.maxHp;
            this._ghost.reset(frac);
        } else {
            this._ghost.update(dt, frac);
        }
        this._hpFill.fillAmount = this._ghost.value;
        this._hpLag.fillAmount = this._ghost.ghost;
        const low = this._ghost.value < MainHudUI.HP_LOW;
        if (this._shown.hpLow !== low) {
            this._shown.hpLow = low;
            this._hpFill.color = low ? MainHudUI.HP_LOW_COLOR : "#ffffff";
        }
        const hpText = p.dead ? UIString.HUD_DEAD : UIString.fmt(UIString.HUD_HP, Math.max(0, Math.ceil(p.hp)), Math.round(p.maxHp));
        this.setText(this._hpText, "hp", hpText);

        const st = p.stamina;
        this._spiritFade.update(dt, st.value, st.max);
        const a = this._spiritFade.alpha;
        if (this._shown.spiritAlpha !== a) {
            this._shown.spiritAlpha = a;
            for (const o of this._spiritParts) {
                o.alpha = a;
            }
        }
        this._spiritFill.fillAmount = st.max > 0 ? st.value / st.max : 0;
        const e = d.energy;
        this._ultFill.fillAmount = e.max > 0 ? e.value / e.max : 0;
        // 5.17：能量满了能量条变亮（大招键同时发光）
        const ultFull = e.max > 0 && e.value >= e.max;
        if (this._shown.ultFull !== ultFull) {
            this._shown.ultFull = ultFull;
            this._ultFill.color = ultFull ? MainHudUI.ULT_FULL_COLOR : "#ffffff";
        }
        const g = d.progress;
        const xf = xpFraction(g, MAX_REALM);
        this._expFill.fillAmount = xf;
        this.setText(this._expPct, "expPct", UIString.fmt(UIString.HUD_EXP_PCT, Math.floor(xf * 100)));
        this.setText(this._lv, "lv", String(g.maxed ? g.realm : g.level));
        this.setText(this._gold, "gold", String(Math.floor(d.wallet.gold)));
        this.setText(this._flaskCount, "flask", String(d.life.potions));
        const el = d.element();
        if (this._shown.elem !== el) {
            this._shown.elem = el;
            const def = el === "none" ? null : elementDef(el);
            this._elemIcon.url = def ? UIConst.hudIcon(el) : "";
            this._elemName.text = def ? def.name : "";
        }
    }

    // ── 技能盘 / 触屏按钮 ──

    private bindWheel(id: string, btn: fgui.GButton): Wheel {
        btn.data = id;
        btn.onClick(this, this.onWheelClick);
        const cd = btn.getChild("cd").asImage;
        cd.fillMethod = fgui.FillMethod.Radial360;
        cd.fillOrigin = fgui.FillOrigin.Top;
        cd.fillClockwise = false;
        return {
            id, btn, style: btn.getController("style"), icon: btn.getChild("icon").asLoader, cd, cdText: btn.getChild("cdText").asTextField,
            lvReq: btn.getChild("lvReq").asTextField, caption: btn.getChild("caption").asTextField, hi: btn.getChild("hi"),
            keyBg: btn.getChild("keyBg"), key: btn.getChild("title").asTextField, place: null, glow: btn.getChild("glow"),
            laid: false, shownVisible: false, shownGlow: false,
            shownStyle: -1, shownStep: -1, shownLabel: -1, shownCaption: "", shownIcon: "",
        };
    }

    private updateWheels(): void {
        const d = HudHost.deps;
        const touch = d.model.touch;
        const spiritOwned = !!d.spiritSight && d.spiritSight.owned();
        for (const w of this._wheels) {
            if (!w.place) {
                continue;
            }
            // 灵视键获得灵视后才出现（5.17）：显隐变了才改，同时告诉 HudModel（电脑上点那个位置不算点按钮）
            const vis = w.laid && wheelVisible(w.id, spiritOwned);
            if (w.shownVisible !== vis) {
                w.shownVisible = vis;
                w.btn.visible = vis;
                d.model.setWheelHidden(w.id, !wheelVisible(w.id, spiritOwned));
            }
            if (!vis) {
                continue;
            }
            const slot = w.id.indexOf("skill") === 0 ? Number(w.id.slice(5)) - 1 : -1;
            let style = w.id === "attack" ? 0 : 1;
            let iconKey = WHEEL_ICONS[w.id] || "";
            let step = 0;
            let label = 0;
            let glow = false;
            if (w.id === "ultimate") {
                // 大招键：遮罩盖住没充满的部分，满了金圈发光；大招槽没开时上锁写开放等级（没注入时按没开处理）
                const st = d.ultimate ? ultButtonState(d.ultimate, this._ultState) : null;
                style = st ? st.style : 2;
                step = st ? Math.ceil(st.mask * MainHudUI.MASK_STEPS) : 0;
                glow = !!st && st.full;
                iconKey = style === 2 ? "lock" : ultimateIconKey(d.ultimate ? d.ultimate.id : null);
                if (w.shownStyle !== style) {
                    w.lvReq.text = style === 2 ? UIString.fmt(UIString.HUD_LV_REQ, ULTIMATE_SLOT_LEVEL) : "";
                }
            } else if (w.id === "spirit") {
                // 灵视键：开着时金圈
                style = d.spiritSight && d.spiritSight.active ? 0 : 1;
            }
            if (w.id === "element") {
                // 元素键（只有手机有）：图标是当前元素，"无"时空着
                const el = d.element();
                iconKey = el !== NO_ELEMENT ? el : "";
            }
            if (slot >= 0) {
                const sk = d.skills;
                const open = sk.slotUnlocked(slot);
                const sid = d.skillId(slot);
                style = open ? 1 : 2;
                iconKey = open ? skillIconKey(sid) : "lock";
                const left = open ? sk.cooldownLeft(slot) : 0;
                step = Math.ceil(cooldownFraction(left, sk.cooldownTotal(slot)) * MainHudUI.MASK_STEPS);
                label = cooldownLabelKey(left);
                if (w.shownStyle !== style) {
                    w.lvReq.text = open ? "" : UIString.fmt(UIString.HUD_LV_REQ, sk.slotUnlockLevel(slot));
                }
            }
            if (w.shownStyle !== style) {
                w.shownStyle = style;
                w.style.selectedIndex = style;
            }
            if (w.shownIcon !== iconKey) {
                w.shownIcon = iconKey;
                // 5.6a 的新技能、大招用素材图（gen/icons/skill/），路径直接给 GLoader
                w.icon.url = !iconKey ? "" : iconIsPath(iconKey) ? iconKey : UIConst.hudIcon(iconKey);
            }
            if (w.shownGlow !== glow) {
                w.shownGlow = glow;
                w.glow.visible = glow;
            }
            if (w.shownStep !== step) {
                w.shownStep = step;
                w.cd.visible = step > 0;
                w.cd.fillAmount = step / MainHudUI.MASK_STEPS;
            }
            if (w.shownLabel !== label) {
                w.shownLabel = label;
                w.cdText.text = cooldownLabel(label);
            }
            // 手机：按钮中间写名字（砍树键靠近 NPC 时是"交谈"），药瓶键后面跟剩余数；电脑只有药瓶键写剩余数（在图标右下）
            const caption = touch ? this.touchCaption(w.id) + (w.id === "potion" ? " " + d.life.potions : "") : (w.id === "potion" ? String(d.life.potions) : "");
            if (w.shownCaption !== caption) {
                w.shownCaption = caption;
                w.caption.text = caption;
            }
            w.hi.visible = HudHost.highlighted(w.id);
        }
        const el = d.element();
        const unlocked = d.unlocked();
        for (let i = 0; i < this._pips.length; i++) {
            const p = this._pips[i];
            if (!p.visible) {
                continue;
            }
            const id = HUD_ELEMENTS[i];
            const usable = elementUsable(id, unlocked);
            const key = `${usable ? 1 : 0}${el === id ? 1 : 0}`;
            if (this._pipShown[i] === key) {
                continue;
            }
            this._pipShown[i] = key;
            p.getController("on").selectedIndex = el === id ? 1 : 0;
            p.icon = UIConst.hudIcon(usable ? id : "lock");
        }
    }

    private touchCaption(id: string): string {
        // 攻击键只画弓的图标，不写字
        if (id === "attack") {
            return "";
        }
        if (id === "element") {
            return elementDef(HudHost.deps.element())?.name ?? "";
        }
        const def = TOUCH_BUTTONS.find(b => b.id === id) || TOP_RIGHT_BUTTONS.find(b => b.id === id);
        return HudHost.label(id) || (def ? def.label : "");
    }

    // ── 灵息圈、操作提示（5.17） ──

    private updateLoco(dt: number): void {
        const d = HudHost.deps;
        const loco = d.loco;
        const st = d.player.stamina;
        // 灵息圈：游泳、攀爬、滑翔时在头顶，离开后淡出；大地图开着时不画
        const a = loco && !this._bigMap ? this._ringFade.update(dt, staminaRingWanted(loco.locomotion)) : 0;
        if (this._shown.ringAlpha !== a) {
            this._shown.ringAlpha = a;
            this._ringBg.visible = this._staminaRing.visible = a > 0;
            this._ringBg.alpha = this._staminaRing.alpha = a;
        }
        if (a > 0) {
            const head = d.headScreen && d.headScreen(this._head) ? this._head : null;
            const p = staminaRingPos(this._W, this._H, head, this._ringPos);
            if (this._shown.ringX !== p.x || this._shown.ringY !== p.y) {
                this._shown.ringX = p.x;
                this._shown.ringY = p.y;
                this._ringBg.setXY(p.x, p.y);
                this._staminaRing.setXY(p.x, p.y);
            }
            this._staminaRing.fillAmount = staminaRingFraction(st.value, st.max);
            const low = staminaRingLow(st.value, st.max);
            if (this._shown.ringLow !== low) {
                this._shown.ringLow = low;
                this._staminaRing.color = low ? STAMINA_RING_LOW_COLOR : STAMINA_RING_COLOR;
            }
        }
        // 操作提示：种类变了才换字
        const kind = loco && !this._bigMap && !d.player.dead ? locoHintKind(loco, st.value, !!d.canGlide && d.canGlide()) : LOCO_HINT.none;
        if (this._shown.locoKind === kind) {
            return;
        }
        this._shown.locoKind = kind;
        const on = kind !== LOCO_HINT.none;
        this._locoHint.visible = this._locoHintBg.visible = on;
        if (on) {
            this._locoHint.text = this.locoHintText(kind, d.model.touch);
        }
    }

    private locoHintText(kind: number, touch: boolean): string {
        const key = touch ? UIString.HUD_LOCO_KEY_TOUCH : keyLabel("dodge");
        switch (kind) {
            case LOCO_HINT.glideOpen:
                return UIString.fmt(UIString.HUD_LOCO_GLIDE_OPEN, key);
            case LOCO_HINT.glideClose:
                return UIString.fmt(UIString.HUD_LOCO_GLIDE_CLOSE, key);
            case LOCO_HINT.climb:
                return UIString.fmt(UIString.HUD_LOCO_CLIMB, key);
            default:
                return UIString.HUD_LOCO_CLIMB_TIRED;
        }
    }

    // ── 任务栏 ──

    private layoutTracker(): void {
        const m = HudHost.deps.model;
        this._modelVer = m.version;
        const r = m.trackerRects();
        const p = m.place;
        this._questHead.visible = !!r.head;
        if (r.head) {
            this._questHead.setXY(r.head.x, r.head.y);
            this._questHead.setSize(r.head.w, r.head.h);
            this._questHead.title = trackerHeaderText(m.list.length, m.collapsed);
        }
        const rows = Math.min(p.rows, MAX_TRACKED);
        this._questList.visible = !!r.rows;
        if (r.rows) {
            this._questList.setXY(r.rows.x, r.rows.y);
            this._questList.setSize(p.w, rows * TRACKER_ENTRY_H);
        }
        this._rowBuckets = [];
        this._questList.numItems = r.rows ? rows : 0;
        this._advice.visible = !!r.advice;
        if (r.advice) {
            this._advice.setXY(r.advice.x, r.advice.y);
            this._advice.setSize(r.advice.w, r.advice.h);
            this._advice.title = m.advice;
        }
    }

    private renderQuest(index: number, render: QuestRender): void {
        const q = HudHost.deps.model.list[index];
        render.setSize(this._questList.width, TRACKER_ENTRY_H);
        const rd = RenderData.create();
        if (q) {
            const b = this.distBucket(q.id);
            this._rowBuckets[index] = b;
            rd.data = { kind: q.kind, name: q.name, step: trackerStepLine(q), dist: bucketText(b), color: q.kind === "main" ? TRACKER_COLOR.main : TRACKER_COLOR.area };
        }
        render.renderData = rd;
    }

    /** 距离档变了才重画那一条 */
    private updateDistances(): void {
        if (!this._questList.visible) {
            return;
        }
        const list = HudHost.deps.model.list;
        for (let i = 0; i < this._questList.numItems; i++) {
            const q = list[i];
            if (!q || this.distBucket(q.id) === this._rowBuckets[i]) {
                continue;
            }
            this.renderQuest(i, this._questList.getChildAt(i) as unknown as QuestRender);
        }
    }

    private distBucket(id: string): number {
        const src = HudHost.deps.distances;
        return src ? distanceBucket(src.distanceOf(id)) : -1;
    }

    // ── 布局 ──

    private layout(): void {
        const d = HudHost.deps;
        if (!d || !this._root) {
            return;
        }
        const W = Laya.stage.width;
        const H = Laya.stage.height;
        this._W = W;
        this._H = H;
        const touch = d.model.touch;
        this._root.setSize(W, H);
        d.model.resize(W, H);
        const big = this._bigMap ? bigMapRect(W, H) : null;
        const hide = (r: HudRect) => !!big && rectsOverlap(r, big);

        const s = statusLayout(W, touch);
        this.fitStatus(s.barW);
        this._status.setScale(s.scale, s.scale);
        this._status.setXY(0, 0);
        this._status.visible = !hide({ x: 0, y: 0, w: s.w, h: s.h });

        const ring = ringRect(W);
        const mm = minimapRect(W);
        this._ring[0].setXY(ring.x, ring.y);
        this._ring[1].setXY(mm.x + mm.w / 2 - 12, ring.y - 6);
        this._ring[2].setXY(mm.x + mm.w / 2 - 12, ring.y - 6);
        for (const o of this._ring) {
            o.visible = !this._bigMap;
        }
        // 地名牌：平时在小地图下部，大地图打开时移到大地图下面、写"收起地图"；点它开关大地图
        const pl = this._bigMap ? closeMapRect(W, H) : placeRect(W, touch);
        this._placeBg.setXY(pl.x, pl.y);
        this._place.setXY(pl.x, pl.y);
        this._placeHit.setXY(pl.x, pl.y);
        const pr = portraitRect(W, touch);
        d.model.setTapRects(this._status.visible ? [pl, pr] : [pl]);
        const wr = weatherRect(W, touch);
        this._weather.setXY(wr.x, wr.y);
        this._weather.setSize(wr.w, wr.h);
        this._weather.align = touch ? "right" : "center";
        this._weather.visible = !this._bigMap;

        for (const m of pcMenuLayout(W)) {
            const b = this._menu.get(m.id);
            b.setXY(m.x, m.y);
            b.visible = !touch && !hide(m);
        }

        const circles = touch ? layoutTouchButtons(W, H, d.model.inset) : pcWheelLayout(W, H, d.model.inset);
        for (const w of this._wheels) {
            const c = circles.find(x => x.id === w.id);
            w.place = c ? { id: c.id, x: c.x, y: c.y, r: c.r } : null;
            if (!c) {
                w.laid = false;
                w.btn.visible = false;
                continue;
            }
            const k = c.r / MainHudUI.WHEEL_R;
            w.btn.setScale(k, k);
            // WheelBtn 的 downEffect = scale，FGUI 会把轴心设到中心（不当锚点）：缩放绕中心，左上角往外多出 pivot × 80 × (1 − k)。
            // 按轴心算，按钮中心才落在 c 上（以前按左上角算，攻击键 k ≈ 2 时画面比命中圆偏左上约 40 像素）
            w.btn.setXY(c.x - 40 * k - w.btn.pivotX * 80 * (1 - k), c.y - 40 * k - w.btn.pivotY * 80 * (1 - k));
            w.laid = !hide({ x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
            // 真正的显隐在 updateWheels 里按 wheelVisible 定（灵视键获得前藏着）
            const shown = wheelVisible(w.id, !!d.spiritSight && d.spiritSight.owned());
            w.btn.visible = w.laid && shown;
            w.shownVisible = w.btn.visible;
            d.model.setWheelHidden(w.id, !shown);
            w.btn.touchable = !touch;
            const action = WHEEL_ACTIONS[w.id];
            const key = touch || !action ? "" : keyLabel(w.id === "attack" ? "attack" : action);
            w.key.text = key;
            w.key.visible = w.keyBg.visible = !!key;
            const capW = key.length <= 1 ? 22 : 10 + key.length * 12;
            w.keyBg.width = capW;
            w.keyBg.x = 40 - capW / 2;
            // 手机：名字在按钮下部；电脑：药瓶数在图标右上（右下是快捷键）
            if (touch) {
                w.caption.setXY(0, 50);
                w.caption.width = 80;
            } else {
                w.caption.setXY(48, 10);
                w.caption.width = 26;
            }
            w.shownStyle = -1;
            w.shownCaption = "\u0000";
        }
        // 操作提示条（5.17）：新手引导操作提示的上方
        const lh = locoHintRect(W, H, touch, d.model.inset);
        this._locoHintBg.setXY(lh.x, lh.y);
        this._locoHintBg.setSize(lh.w, lh.h);
        this._locoHint.setXY(lh.x, lh.y);
        this._locoHint.setSize(lh.w, lh.h);
        this._shown.locoKind = -1;
        for (let i = 0; i < this._pips.length; i++) {
            const p = this._pips[i];
            const c = touch ? null : circles.find(x => x.id === "elem" + i);
            p.visible = !!c && i < HUD_ELEMENTS.length && !hide({ x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
            if (c) {
                const k = c.r / 17;
                p.setScale(k, k);
                p.setXY(c.x - 17 * k, c.y - 17 * k);
            }
            this._pipShown[i] = "";
        }
        this.layoutTracker();
        this._questHead.visible = this._questHead.visible && !this._bigMap;
        this._questList.visible = this._questList.visible && !this._bigMap;
        this._advice.visible = this._advice.visible && !this._bigMap;
    }

    /** 状态区条宽（缩放前）：生命条和三根细条一起缩短，药瓶跟在生命条右边 */
    private fitStatus(barW: number): void {
        const thinW = barW - 36;
        this._hpBg.width = barW;
        this._hpLag.width = this._hpFill.width = barW - 2;
        this._hpText.width = barW;
        for (const o of this._thinBgs) {
            o.width = thinW;
        }
        for (const o of [this._spiritFill, this._ultFill, this._expFill]) {
            o.width = thinW - 2;
        }
        const right = 114 + barW;
        this._flask.x = right + 6;
        this._flaskCount.x = right + 24;
        this._expPct.x = right + 4;
        this._elemIcon.x = right - 46;
        this._elemName.x = right - 26;
        this._status.width = right + 58;
    }

    // ── 点击 ──

    private onMenuClick(evt: Laya.Event): void {
        const id = fgui.GObject.cast(evt.currentTarget).data as string;
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        if (id === "help") {
            d.onHelp();
            return;
        }
        d.trigger(id as "bag");
    }

    /** 点地名牌：开关大地图（和 M 键一样） */
    private onPlaceClick(): void {
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        d.trigger("map");
    }

    /** 点头像：开关角色面板（和 C 键一样） */
    private onPortraitClick(): void {
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        d.trigger("character");
    }

    private onWheelClick(evt: Laya.Event): void {
        const id = fgui.GObject.cast(evt.currentTarget).data as string;
        const d = HudHost.deps;
        const action = WHEEL_ACTIONS[id];
        if (!d || !action || d.model.touch) {
            return;
        }
        d.trigger(action);
    }

    private onPipClick(): void {
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        d.trigger("element");
    }

    private onQuestHead(): void {
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        d.model.toggle();
    }

    private onAdvice(): void {
        const d = HudHost.deps;
        if (!d) {
            return;
        }
        d.onAdviceClick();
    }

    private setText(t: fgui.GTextField, key: string, text: string): void {
        if (this._shown[key] === text) {
            return;
        }
        this._shown[key] = text;
        t.text = text;
    }
}
