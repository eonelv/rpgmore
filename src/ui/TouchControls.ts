import { TOP_RIGHT_ANCHOR, TOP_RIGHT_BUTTONS, TOUCH_BUTTONS, TouchButtonDef, TouchButtonId } from "../data/Input";
import { UI_Z } from "./Layers";
import { PANEL_ACTIONS } from "../core/InputMap";

/** 触屏按钮（id 和文字来自 data/Input 的 TOUCH_BUTTONS、TOP_RIGHT_BUTTONS，和 InputMap 读的是同一张表） */
export type TouchButton = TouchButtonId;

/** 攻击键半径占屏幕短边的比例：其他按钮的 dx、dy、r 都以它为单位 */
export const BUTTON_R_FRAC = 0.1;
/**
 * 攻击键中心离屏幕右边、下边的距离（攻击键半径的倍数）。从屏幕下边算，不让 DEBUG 面板（左下角的 GM 键，不在右边）
 */
export const ATTACK_INSET = 1.75;
/** 摇杆静止时的中心：离屏幕左边 x、下边 y（攻击键半径的倍数）；同样不让 DEBUG 面板，GM 键在摇杆底座下面 */
export const STICK_REST = { x: 2.7, y: 3.15 } as const;
/** 摇杆半径占屏幕短边的比例 */
export const STICK_R_FRAC = 0.12;

/** 摇杆整体的不透明度：不操作时 IDLE，按住时 ACTIVE；松手 IDLE_DELAY 秒后渐变回 IDLE */
export const STICK_ALPHA = { IDLE: 0.4, ACTIVE: 1, IDLE_DELAY: 2, FADE_IN: 0.1, FADE_OUT: 0.5 } as const;

/**
 * 摇杆这一帧的不透明度（纯函数）：按住时 FADE_IN 秒升到 ACTIVE；没按住、离上次松手不到 IDLE_DELAY 秒时保持；
 * 之后 FADE_OUT 秒降到 IDLE（都是匀速）
 * @param alpha 上一帧的值 @param holding 摇杆正被按着 @param idle 离上次松手过了多少秒 @param dt 这一帧的秒数
 */
export function stickAlpha(alpha: number, holding: boolean, idle: number, dt: number): number {
    const A = STICK_ALPHA;
    const span = A.ACTIVE - A.IDLE;
    if (holding) return Math.min(A.ACTIVE, alpha + span * dt / A.FADE_IN);
    if (idle < A.IDLE_DELAY) return alpha;
    return Math.max(A.IDLE, alpha - span * dt / A.FADE_OUT);
}

/** 一个按钮在舞台上的位置（像素） */
export interface ButtonPlace {
    id: TouchButton;
    /** 属于哪一组："attack" = 以攻击键为原点的右下组；"topRight" = 小地图下方的右上组 */
    group: "attack" | "topRight";
    x: number;
    y: number;
    r: number;
}

/**
 * 全部触屏按钮的位置（纯函数，不碰 Laya；tools/test/touchlayout.test.ts 用它检查重叠）。
 * @param W 舞台宽 @param H 舞台高 @param _bottomInset 底部留给 DEBUG 面板的高度。面板入口（GM 键）在左下角，右下组不再让它（参数留着，调用方不用改）
 * 右下组：R = 屏幕短边 × BUTTON_R_FRAC，攻击键中心 (W − ATTACK_INSET·R, H − ATTACK_INSET·R)。
 * 右上组：原点 (W − TOP_RIGHT_ANCHOR.right, TOP_RIGHT_ANCHOR.top)，dx、dy、r 同样以 R 为单位
 * @param extra、extraTop 额外的右下组、右上组按钮（测试用：还没进 data/Input 表的按钮先按同样的规则检查位置，5.17）；运行时不传
 */
export function layoutTouchButtons(W: number, H: number, _bottomInset = 0, extra: readonly TouchButtonDef[] = [],
    extraTop: readonly TouchButtonDef[] = []): ButtonPlace[] {
    const R = Math.min(W, H) * BUTTON_R_FRAC;
    const ax = W - R * ATTACK_INSET, ay = H - R * ATTACK_INSET;
    const ox = W - TOP_RIGHT_ANCHOR.right, oy = TOP_RIGHT_ANCHOR.top;
    const out: ButtonPlace[] = [];
    const add = (defs: readonly TouchButtonDef[], group: ButtonPlace["group"], cx: number, cy: number) => {
        for (const d of defs) out.push({ id: d.id, group, x: cx + d.dx * R, y: cy + d.dy * R, r: d.r * R });
    };
    add(TOUCH_BUTTONS, "attack", ax, ay);
    if (extra.length > 0) add(extra, "attack", ax, ay);
    add(TOP_RIGHT_BUTTONS, "topRight", ox, oy);
    if (extraTop.length > 0) add(extraTop, "topRight", ox, oy);
    return out;
}

/** 摇杆静止时的中心和半径（舞台像素；ui/TutorialLayout 按它避开摇杆区） */
export function stickRest(W: number, H: number): { x: number; y: number; r: number } {
    const S = Math.min(W, H), R = S * BUTTON_R_FRAC;
    return { x: STICK_REST.x * R, y: H - STICK_REST.y * R, r: S * STICK_R_FRAC };
}

/** 右上组按钮的下边缘（舞台 y，像素）：提示组件的"事件"卡片排在它下面（ui/kit/Toast.setEventTop） */
export function topRightButtonsBottom(W: number, H: number): number {
    let b: number = TOP_RIGHT_ANCHOR.top;
    for (const p of layoutTouchButtons(W, H)) if (p.group === "topRight") b = Math.max(b, p.y + p.r);
    return b;
}

/** 两组按钮的定义，按创建顺序：右下组在前（和 0.6 之前一致），右上组在后 */
const ALL_BUTTONS: readonly TouchButtonDef[] = [...TOUCH_BUTTONS, ...TOP_RIGHT_BUTTONS];

interface Btn {
    id: TouchButton; label: string; x: number; y: number; r: number; view: Laya.Sprite; text: Laya.Text; held: number | null;
    /** 现在显示（shown 回调的结果，5.17） */
    on: boolean;
    /** 开关面板的按钮（动作在 PANEL_ACTIONS 里）：suspended 时也响应，用来关面板（2.7b） */
    panelKey: boolean;
    /** 操作提示高亮（3.10，highlight） */
    hi?: boolean;
}

/** 一根手指当前在干什么 */
interface Finger {
    role: "stick" | "cam" | "btn";
    btn?: Btn;
    x: number; y: number;
    downX: number; downY: number; downTime: number;
    /** 离按下的位置超过 TAP_MOVE，不算点击 */
    moved: boolean;
    /** 参与过双指缩放，不算点击 */
    pinched: boolean;
}

/** 手指移动不超过这么多像素、按下不超过 TAP_TIME 毫秒算一次点击（点地面寻路、点树砍树） */
const TAP_MOVE = 15;
const TAP_TIME = 350;
/** 操作提示高亮的描边颜色（3.10） */
const HIGHLIGHT_LINE = "#ffd75a";
/** 摇杆死区（摇杆半径的比例） */
const DEADZONE = 0.15;

/**
 * 手机上的触屏操作：
 * - 左手边（屏幕左侧 45%）按下出现摇杆，拖动控制移动，力度决定速度；
 * - 其他区域单指拖动旋转镜头（左右转视角、上下调俯仰），双指捏合缩放；
 * - 右下角操作区：攻击（按住连射）、砍树（按住连砍）、坐骑、翻滚、喝药、技1~技3；
 * - 右上角小地图下方：背包、角色（2.7a）；
 * - 轻点（没拖动）还是原来的点击：点地面寻路、点树走过去砍、点小地图寻路。
 * 只读输入，不直接操作角色和相机，Main 每帧读取 moveX / moveZ / held() 和回调
 *
 * suspended（2.7a）：面板打开时由组装根设为 true。之后新的手指按下不处理（面板自己的点击走 Laya 节点事件，不受影响；
 * 例外是开关面板的按钮，见 panelHit，2.7b），
 * 已经按着的摇杆和按钮立即松开（摇杆回原位、moveX/moveZ 清零），免得打开面板时手指还按着攻击键或摇杆，关面板后继续生效。
 */
export class TouchControls {
    /** 摇杆输入：x 向右、z 向下（朝镜头）为正，长度 0~1 */
    moveX = 0;
    moveZ = 0;
    /** 点击（没拖动）：舞台坐标 */
    onTap: (x: number, y: number) => void = () => { };
    /** 拖动旋转镜头：本次移动的像素（已按屏幕大小归一） */
    onRotate: (dx: number, dy: number) => void = () => { };
    /** 双指缩放：两指距离的比值（> 1 = 张开 = 拉近） */
    onPinch: (ratio: number) => void = () => { };
    /** 按钮按下的一瞬间 */
    onPress: (id: TouchButton) => void = () => { };
    /**
     * 舞台坐标落在开着的面板本体上（组装根设成 Panel.hitBody）。suspended 时，面板外侧按到开关面板的按钮（背包、角色）
     * 照常调 onPress，再点一次背包按钮就能关背包；按在面板本体上的不算（竖屏时面板盖住了按钮，点的是面板里的东西）
     */
    panelHit: (x: number, y: number) => boolean = () => false;
    /** 这个位置被盖在按钮上面的界面（大地图）挡住了：按钮按不到、不出摇杆，按下照常算点击（组装根设） */
    covered: (x: number, y: number) => boolean = () => false;
    /**
     * 按钮现在显示吗（5.17）：不显示的按钮不画、按不到，正按着的立即松开。组装根设成 ui/HudData 的 wheelVisible
     * （灵视键获得灵视后才出现）。每帧 update 里读
     */
    shown: (id: string) => boolean = () => true;

    private root = new Laya.Sprite();
    private stickBase = new Laya.Sprite();
    private stickKnob = new Laya.Sprite();
    private fingers = new Map<number, Finger>();
    private stickId: number | null = null;
    private stickX = 0; private stickY = 0;
    private stickR = 60;
    private restX = 0; private restY = 0;
    /** 摇杆整体的不透明度（stickAlpha 每帧推进）、离上次松手过了多少秒 */
    private stickAlphaNow: number = STICK_ALPHA.IDLE;
    private stickIdle: number = STICK_ALPHA.IDLE_DELAY;
    private buttons: Btn[] = [];
    /** 双指缩放上一帧两指的距离（0 = 没在缩放） */
    private pinchDist = 0;
    /** 屏幕短边，按钮尺寸、旋转灵敏度按它缩放 */
    private S = 750;
    private _suspended = false;

    /**
     * blocked：这个位置被别的界面占了（例如排查帧率的按钮），不响应。
     * bottomInset：底部留给别的界面的高度，摇杆和按钮整体往上挪
     * showButtons：false = 按钮不画（FGUI 主界面 eone/game/module/mainhud/MainHudUI 按同样的圆画），命中、按住、高亮的逻辑照旧
     */
    constructor(private blocked: (x: number, y: number) => boolean, private bottomInset = 0, private showButtons = true) {
        this.root.mouseEnabled = false;
        this.root.addChild(this.stickBase);
        this.root.addChild(this.stickKnob);
        for (const { id, label, action } of ALL_BUTTONS) {
            const view = new Laya.Sprite();
            const text = new Laya.Text();
            text.text = label;
            text.color = "#ffffff";
            text.stroke = 3;
            text.strokeColor = "#000000";
            text.align = "center"; text.valign = "middle";
            view.addChild(text);
            view.visible = showButtons;
            this.root.addChild(view);
            this.buttons.push({ id, label, x: 0, y: 0, r: 0, view, text, held: null, on: true, panelKey: PANEL_ACTIONS.indexOf(action) >= 0 });
        }
        Laya.stage.addChild(this.root);
        this.root.zOrder = UI_Z.touch;   // 1.8：图层顺序见 ui/Layers
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
        Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onDown);
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onUp);
    }

    /** 面板打开时为 true：不响应新的触摸，已按下的全部松开（见类注释） */
    get suspended(): boolean { return this._suspended; }
    set suspended(v: boolean) {
        if (v === this._suspended) return;
        this._suspended = v;
        if (v) this.releaseAll();
    }

    /** 这个按钮现在是不是按着 */
    held(id: TouchButton): boolean {
        return this.buttons.some(b => b.id === id && b.held !== null);
    }

    /**
     * 改一个按钮的文字（任务 3.7：靠近 NPC 时砍树按钮显示"交谈"，走远恢复"砍树"）。
     * 文字变了字号要重算，否则长文字会超出按钮。组装根每帧按 npcs.nearest 调。
     */
    setLabel(id: TouchButton, label: string) {
        const b = this.buttons.find(x => x.id === id);
        if (!b || b.label === label) return;
        b.label = label;
        b.text.text = label;
        if (b.r > 0) b.text.fontSize = this.labelSize(b);
    }

    /**
     * 高亮一个按钮（任务 3.10 新手引导：手机上的操作提示指着这个按钮）。高亮时描边换成金色、加粗、不透明度提高；
     * on = false 恢复。同一时间可以高亮多个（组装根只高亮操作提示指的那一个）。没有这个按钮时忽略
     */
    highlight(id: TouchButton, on: boolean) {
        const b = this.buttons.find(x => x.id === id);
        if (!b || !!b.hi === on) return;
        b.hi = on;
        if (b.r > 0) this.drawButton(b);
    }

    /** 这个按钮现在是不是高亮着（测试、DEBUG） */
    highlighted(id: TouchButton): boolean {
        return this.buttons.some(b => b.id === id && !!b.hi);
    }

    /** 按钮文字的字号：按按钮半径和文字长度缩放，长文字缩小以免超出 */
    private labelSize(b: Btn): number {
        return Math.round(Math.min(b.r * 0.55, b.r * 1.6 / b.label.length));
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private layout() {
        const W = Laya.stage.width;
        this.S = Math.min(W, Laya.stage.height);
        // 摇杆：平时停在左下角（STICK_REST），手指按下时移到手指的位置
        const rest = stickRest(W, Laya.stage.height);
        this.stickR = rest.r;
        this.restX = rest.x;
        this.restY = rest.y;
        this.drawStick();
        this.placeStick(this.restX, this.restY, 0, 0);
        // 按钮位置：右下组相对攻击键、右上组相对小地图下方，表在 data/Input，换算在 layoutTouchButtons
        const places = layoutTouchButtons(W, Laya.stage.height, this.bottomInset);
        for (const b of this.buttons) {
            const d = places.find(t => t.id === b.id);
            b.x = d.x; b.y = d.y; b.r = d.r;
            b.text.fontSize = this.labelSize(b);
            b.text.size(b.r * 2, b.r * 2);
            b.text.pos(b.x - b.r, b.y - b.r);
            this.drawButton(b);
        }
    }

    private drawStick() {
        const g = this.stickBase.graphics;
        g.clear();
        g.drawCircle(0, 0, this.stickR, "#40251f", "#ffc878", 4);
        const k = this.stickKnob.graphics;
        k.clear();
        k.drawCircle(0, 0, this.stickR * 0.45, "#aa5c35", "#ffe2b1", 4);
        this.applyStickAlpha();
    }

    /** 底座、摇杆头各自的基础不透明度乘上摇杆整体的不透明度 */
    private applyStickAlpha() {
        this.stickBase.alpha = 0.3 * this.stickAlphaNow;
        this.stickKnob.alpha = 0.55 * this.stickAlphaNow;
    }

    /**
     * 每帧调（组装根）：摇杆按住时变不透明，松手 STICK_ALPHA.IDLE_DELAY 秒后渐变回半透明（stickAlpha）
     * @param dt 真实时间（秒）
     */
    update(dt: number) {
        this.syncShown();
        const holding = this.stickId !== null;
        this.stickIdle = holding ? 0 : this.stickIdle + dt;
        const a = stickAlpha(this.stickAlphaNow, holding, this.stickIdle, dt);
        if (a === this.stickAlphaNow) return;
        this.stickAlphaNow = a;
        this.applyStickAlpha();
    }

    /** 按 shown 更新按钮显隐：藏起来的按钮不画；正按着的松开（手指记录保留，但 role 改成 cam，抬起时不算点击） */
    private syncShown() {
        for (const b of this.buttons) {
            const on = this.shown(b.id);
            if (on === b.on) continue;
            b.on = on;
            b.view.visible = this.showButtons && on;
            if (on || b.held === null) continue;
            const f = this.fingers.get(b.held);
            if (f) { f.role = "cam"; f.btn = undefined; f.moved = true; }
            b.held = null;
            this.drawButton(b);
        }
    }

    /** 摇杆整体的不透明度（测试用） */
    get stickOpacity(): number { return this.stickAlphaNow; }

    private placeStick(bx: number, by: number, dx: number, dy: number) {
        this.stickBase.pos(bx, by);
        this.stickKnob.pos(bx + dx, by + dy);
    }

    private drawButton(b: Btn) {
        const g = b.view.graphics;
        g.clear();
        const on = b.held !== null;
        const fill = b.id === "attack" ? (on ? "#11a296" : "#08766f") : (on ? "#a95e32" : "#60311e");
        if (b.hi) {
            g.drawCircle(b.x, b.y, b.r, fill, HIGHLIGHT_LINE, 5);
            b.view.alpha = on ? 0.95 : 0.85;
            return;
        }
        g.drawCircle(b.x, b.y, b.r, fill, "#efb764", 3);
        b.view.alpha = on ? 0.98 : 0.82;
    }

    private buttonAt(x: number, y: number): Btn | null {
        if (this.covered(x, y)) return null;
        for (const b of this.buttons)
            if (b.on && (x - b.x) ** 2 + (y - b.y) ** 2 <= (b.r * 1.15) ** 2) return b;
        return null;
    }

    private onDown(e: Laya.Event) {
        const x = e.touchPos.x, y = e.touchPos.y, id = e.touchId;
        if (this._suspended) {
            // 面板开着：只认开关面板的按钮（不记成按住，按下的这一下就切换面板；suspended 会在回调里变化）
            const pb = this.panelHit(x, y) || this.blocked(x, y) ? null : this.buttonAt(x, y);
            if (pb && pb.panelKey) this.onPress(pb.id);
            return;
        }
        if (this.fingers.has(id) || this.blocked(x, y)) return;
        const f: Finger = { role: "cam", x, y, downX: x, downY: y, downTime: performance.now(), moved: false, pinched: false };
        const b = this.buttonAt(x, y);
        if (b) {
            f.role = "btn"; f.btn = b;
            b.held = id;
            this.drawButton(b);
            this.onPress(b.id);
            // 按钮打开了面板（背包、角色）：回调里已经 suspended 并松开了全部手指，这根手指也不再记（2.7b）
            if (this._suspended) { b.held = null; this.drawButton(b); return; }
        } else if (x < Laya.stage.width * 0.45 && this.stickId === null && !this.covered(x, y)) {
            f.role = "stick";
            this.stickId = id;
            this.stickX = x; this.stickY = y;
            this.placeStick(x, y, 0, 0);
        }
        this.fingers.set(id, f);
        this.startPinchIfTwo();
    }

    private onMove(e: Laya.Event) {
        const f = this.fingers.get(e.touchId);
        if (!f) return;
        const x = e.touchPos.x, y = e.touchPos.y;
        if (!f.moved && Math.hypot(x - f.downX, y - f.downY) > TAP_MOVE) f.moved = true;
        if (f.role === "stick") {
            let dx = x - this.stickX, dy = y - this.stickY;
            const len = Math.hypot(dx, dy);
            if (len > this.stickR) { dx *= this.stickR / len; dy *= this.stickR / len; }
            this.placeStick(this.stickX, this.stickY, dx, dy);
            const m = Math.min(1, len / this.stickR);
            if (m < DEADZONE) { this.moveX = this.moveZ = 0; }
            else {
                // 死区外从 0 开始线性增大，轻推慢走，推到底全速
                const k = (m - DEADZONE) / (1 - DEADZONE) / (len || 1);
                this.moveX = (x - this.stickX) * k;
                this.moveZ = (y - this.stickY) * k;
            }
        } else if (f.role === "cam") {
            const cams = this.camFingers();
            if (cams.length >= 2 && this.pinchDist > 0) {
                // 先更新这根手指的位置，再算两指距离
                f.x = x; f.y = y;
                const d = Math.hypot(cams[0].x - cams[1].x, cams[0].y - cams[1].y);
                if (d > 1) { this.onPinch(d / this.pinchDist); this.pinchDist = d; }
                return;
            }
            if (f.moved) this.onRotate((x - f.x) / this.S, (y - f.y) / this.S);
        }
        f.x = x; f.y = y;
    }

    private onUp(e: Laya.Event) {
        const id = e.touchId;
        const f = this.fingers.get(id);
        if (!f) return;
        this.fingers.delete(id);
        if (f.role === "stick") {
            this.stickId = null;
            this.moveX = this.moveZ = 0;
            this.placeStick(this.restX, this.restY, 0, 0);
        } else if (f.role === "btn" && f.btn) {
            f.btn.held = null;
            this.drawButton(f.btn);
        } else if (f.role === "cam") {
            // 还剩两根以上手指：按剩下的两根重新算缩放基准，不跳变
            if (this.camFingers().length < 2) this.pinchDist = 0;
            else this.startPinchIfTwo();
            if (!f.moved && !f.pinched && performance.now() - f.downTime < TAP_TIME) this.onTap(f.downX, f.downY);
        }
    }

    /** 松开全部手指：摇杆回原位，按钮恢复，缩放基准清零（之后这些手指的 move / up 都找不到记录，自然忽略） */
    private releaseAll() {
        for (const f of this.fingers.values()) {
            if (f.role === "btn" && f.btn) { f.btn.held = null; this.drawButton(f.btn); }
        }
        this.fingers.clear();
        this.stickId = null;
        this.moveX = this.moveZ = 0;
        this.placeStick(this.restX, this.restY, 0, 0);
        this.pinchDist = 0;
    }

    private camFingers(): Finger[] {
        const out: Finger[] = [];
        for (const f of this.fingers.values()) if (f.role === "cam") out.push(f);
        return out;
    }

    /** 屏幕上（摇杆、按钮以外）有两根手指：开始双指缩放，这两根手指松开时不算点击 */
    private startPinchIfTwo() {
        const cams = this.camFingers();
        if (cams.length < 2) return;
        for (const c of cams) c.pinched = true;
        this.pinchDist = Math.max(1, Math.hypot(cams[0].x - cams[1].x, cams[0].y - cams[1].y));
    }
}
