/**
 * 指针类型分流和轻点判定（任务 1.11，触屏笔记本规则 A，见设计 19 §2.3、计划修订 #70）。
 *
 * 带触屏的笔记本、桌面模式的 iPad 上 Laya.Browser.onMobile 为 false，InputMap 走电脑分支。
 * 规则 A：手指的按下按手机的轻点处理（只有轻点才调 onPoint：寻路、点树砍树），不射箭；
 * 鼠标和触控笔照旧（左键按下射箭，按住连射）。
 *
 * 引擎 3.4.2 的 InputManager 不监听 pointer 事件，而是分别监听 mouse* 和 touch*，两路都派发 Laya 的
 * MOUSE_DOWN / MOUSE_MOVE / MOUSE_UP，事件对象的 nativeEvent 是原生的 MouseEvent 或 TouchEvent。
 * 所以这里按 nativeEvent 的形状判断指针类型，不需要自己在画布上监听 pointerdown。
 *
 * 本文件不依赖 Laya，也不 import data/（core 在最底层），可以在 Node 里测试（tools/test/input.test.ts）。
 */

/**
 * 指针类型：
 * - mouse：鼠标（以及无法判断来源的事件，保持原来的行为）
 * - pen：触控笔，按鼠标处理
 * - touch：手指
 * - ignore：手指触摸之后浏览器补发的兼容鼠标事件（引擎只过滤了 100 毫秒以内的），整个丢掉，
 *   否则一次轻点会在触摸那一路寻路之后，又在鼠标那一路射一箭
 */
export type PointerKind = "mouse" | "pen" | "touch" | "ignore";

/**
 * 原生事件里分流要用到的字段（结构类型，测试里用普通对象构造）：
 * - pointerType：PointerEvent 才有（引擎以后改用 pointer 事件时直接生效）
 * - changedTouches：TouchEvent 才有；Safari 的 Touch.touchType 为 "stylus" 表示 Apple Pencil
 * - sourceCapabilities.firesTouchEvents：Chrome 的兼容鼠标事件为 true
 */
export interface NativePointerLike {
    /** 原生事件名，例如 "touchcancel" */
    type?: string;
    pointerType?: string;
    changedTouches?: ArrayLike<{ touchType?: string }>;
    sourceCapabilities?: { firesTouchEvents?: boolean } | null;
}

/** 判断原生事件来自哪种指针。拿不到原生事件（null / undefined）时按鼠标处理，和改动前一样 */
export function classifyPointer(ev: NativePointerLike | null | undefined): PointerKind {
    if (!ev) return "mouse";
    const pt = ev.pointerType;
    if (pt === "touch") return "touch";
    if (pt === "pen") return "pen";
    if (typeof pt === "string") return "mouse";
    const touches = ev.changedTouches;
    if (touches) {
        // 一次事件里只要有一根是手指就算手指；全是笔才算笔
        for (let i = 0; i < touches.length; i++) if (touches[i].touchType !== "stylus") return "touch";
        return touches.length > 0 ? "pen" : "touch";
    }
    if (ev.sourceCapabilities && ev.sourceCapabilities.firesTouchEvents) return "ignore";
    return "mouse";
}

/** 按下时走哪一路：primary = 鼠标左键（射箭）；tap = 等抬起时判断是否轻点；none = 不处理 */
export type DownRoute = "primary" | "tap" | "none";

/** 指针类型 → 按下的处理方式（规则 A：触控笔归入鼠标） */
export function routeDown(kind: PointerKind): DownRoute {
    if (kind === "touch") return "tap";
    if (kind === "ignore") return "none";
    return "primary";
}

/** 轻点的判定阈值 */
export interface TapRule {
    /** 手指离按下的位置超过这么多舞台像素，就算拖动 */
    maxMove: number;
    /** 按住超过这么多毫秒（不含等于），就算长按 */
    maxTime: number;
}

/**
 * 默认阈值：和手机上 ui/TouchControls 的 TAP_MOVE（15 像素）、TAP_TIME（350 毫秒）相同。
 * core/ 不能 import data/，也不能 import ui/，所以这里另写一份；组装根可以通过 InputMap 的构造参数换掉
 * （以后挪到 data/Input.ts 时按计划修订 #37 的做法由 Game.ts 传入）
 */
export const DEFAULT_TAP_RULE: TapRule = { maxMove: 15, maxTime: 350 };

interface Finger { downX: number; downY: number; downTime: number; dragged: boolean; multi: boolean }

/**
 * 手指轻点判定：按下记位置和时间；移动超过 maxMove（从按下处算起，移回来也不算）就是拖动；
 * 抬起时没拖动、按住时间不超过 maxTime、整个过程中没有别的手指同时按着，才算轻点，返回按下时的位置。
 * 多指（包括双指缩放）不处理：同时按着两根以上手指时，这些手指都不算轻点
 */
export class TapTracker {
    private fingers = new Map<number, Finger>();

    constructor(private rule: TapRule) { }

    /** 现在按着几根手指 */
    get count(): number { return this.fingers.size; }

    down(id: number, x: number, y: number, now: number) {
        const multi = this.fingers.size > 0;
        if (multi) this.fingers.forEach(f => { f.multi = true; });
        this.fingers.set(id, { downX: x, downY: y, downTime: now, dragged: false, multi });
    }

    move(id: number, x: number, y: number) {
        const f = this.fingers.get(id);
        if (f && !f.dragged && Math.hypot(x - f.downX, y - f.downY) > this.rule.maxMove) f.dragged = true;
    }

    /** 抬起：是轻点就返回按下时的位置，否则返回 null。没见过按下的手指（例如按在 DEBUG 面板上）返回 null */
    up(id: number, x: number, y: number, now: number): { x: number; y: number } | null {
        const f = this.fingers.get(id);
        if (!f) return null;
        this.fingers.delete(id);
        if (f.dragged || Math.hypot(x - f.downX, y - f.downY) > this.rule.maxMove) return null;
        if (f.multi || now - f.downTime > this.rule.maxTime) return null;
        return { x: f.downX, y: f.downY };
    }

    /** 触摸被系统取消（touchcancel）：不算轻点 */
    cancel(id: number) { this.fingers.delete(id); }

    clear() { this.fingers.clear(); }
}

/** 整个会话共享的"见过触摸"标记（测试里每个用例传一个新的） */
export interface TouchSession { touchSeen: boolean }

/**
 * 电脑分支的指针分流：鼠标 / 触控笔按下 → onPrimary；手指轻点 → onTap；第一次见到手指 → onFirstTouch（会话内只一次）。
 * InputMap 把 Laya 的 MOUSE_DOWN / MOUSE_MOVE / MOUSE_UP 转进来，这里不碰 Laya
 */
export class PointerRouter {
    onPrimary: (x: number, y: number) => void = () => { };
    onTap: (x: number, y: number) => void = () => { };
    onFirstTouch: () => void = () => { };
    private taps: TapTracker;

    constructor(rule: TapRule, private session: TouchSession) {
        this.taps = new TapTracker(rule);
    }

    /** 按下。返回这次按下走了哪一路（InputMap 据此决定是否把 primaryDown 置为 true） */
    down(kind: PointerKind, id: number, x: number, y: number, now: number): DownRoute {
        const route = routeDown(kind);
        if (route === "primary") this.onPrimary(x, y);
        else if (route === "tap") {
            if (!this.session.touchSeen) {
                this.session.touchSeen = true;
                this.onFirstTouch();
            }
            this.taps.down(id, x, y, now);
        }
        return route;
    }

    move(kind: PointerKind, id: number, x: number, y: number) {
        if (kind === "touch") this.taps.move(id, x, y);
    }

    /** 抬起；cancelled = 系统取消了这次触摸 */
    up(kind: PointerKind, id: number, x: number, y: number, now: number, cancelled: boolean) {
        if (kind !== "touch") return;
        if (cancelled) { this.taps.cancel(id); return; }
        const p = this.taps.up(id, x, y, now);
        if (p) this.onTap(p.x, p.y);
    }

    clear() { this.taps.clear(); }
}
