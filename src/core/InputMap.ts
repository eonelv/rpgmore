/**
 * 输入映射（实现计划 §2.3、设计 19 §2）：游戏逻辑只认"动作"，不认按键。
 * 这里把键盘、鼠标、触屏按钮翻译成动作：
 * - held(action)：这个动作现在是否按住（每帧轮询，例如按住连射）
 * - bind(action, owner, fn)：动作被按下的一瞬间（键盘 KEY_DOWN、触屏按钮按下）。按住不放时的键盘自动重复不算（2.7b）
 * - readMove(out)：移动方向（WASD / 方向键 / 摇杆）
 * - onPoint：手机轻点 / 鼠标右键按下（寻路、点树砍树）
 * - onPrimaryDown + primaryHeld：鼠标左键按下 / 是否按着（射击，按住连射；只有电脑上有）
 * - 触屏笔记本（1.11，设计 19 §2.3 规则 A）：电脑分支里手指的按下不算左键，只有轻点才调 onPoint；
 *   第一次见到手指调 onFirstTouch（整个会话一次）。分流和轻点判定在 core/PointerKind（纯逻辑）
 * - onWheel / onRotate / onPinch：滚轮、拖动转镜头、双指缩放（原样转发坐标和数值）
 *
 * 键位表（键名 → 动作、触屏按钮 → 动作）在 data/Input.ts（计划修订 #37）。core/ 不能 import data/，
 * 所以由组装根把表传给构造函数；键名在构造时按 Laya.Keyboard 的属性名解析成键码，解析不了的键 console.error 后忽略。
 * core/ 不能 import ui/，所以触屏控件（ui/TouchControls）由组装根创建后传进来，这里只认 TouchInput 接口。
 * Laya 只在构造时才读取，模块本身可以在 Node 里加载。
 *
 * 面板打开时挡住游戏输入（任务 2.7a，计划修订 #91）：组装根在面板打开时设 blocked = true，全部关闭时设回 false。
 * blocked 期间：
 * - held() 只对 PANEL_ACTIONS（bag、character、menu、map）照常返回；其余动作都返回 false（不会按住连射、冲刺、砍树）；
 * - readMove 输出 0（键盘和摇杆都不走）；primaryHeld 为 false；
 * - 键盘 / 触屏按钮按下只触发 PANEL_ACTIONS 的回调（I、C 键能关面板），其余动作不触发；
 * - onPoint、onPrimaryDown、onWheel、onRotate、onPinch 不转发（点面板不会寻路、射击，拖动不转镜头）。
 *   面板自己的点击走 Laya 节点事件（面板节点 mouseEnabled），和这里无关，不受影响。
 * 从 blocked 切回 false 时清掉鼠标左键的按住状态，免得关面板那一下被当成按住射击。
 */

import { DEFAULT_TAP_RULE, NativePointerLike, PointerKind, PointerRouter, TapRule, TouchSession, classifyPointer } from "./PointerKind";

/**
 * 游戏动作（§2.3 定稿后只能加不能改）。sprint（冲刺，设计 19 §2.1 Shift）由 1.2 加入；
 * bag（背包，I 键）、character（角色，C 键）由 2.7a 加入（设计 19 §2.1）。
 * jump（跳：空中展开滑翔、攀爬中蹬墙，设计 19 §2.1"空格"）由 5.0 加入：不单独绑键，和 dodge 共用空格，
 * 5.1 的 PlayerMovement 按移动状态决定空格是翻滚还是跳（InputMap 只认动作，不知道主角状态）
 */
export type Action = "move" | "attack" | "charge" | "dodge" | "skill1" | "skill2" | "skill3"
    | "ultimate" | "element" | "potion" | "interact" | "spiritSight" | "mount" | "map" | "lockOn" | "menu"
    | "sprint" | "bag" | "character" | "jump" | "talent" | "skills" | "mountPanel";

/**
 * 只在开发和排查时用的动作，不进入正式键位表（设计 19 没有它们）。
 * debugFar：前往 1~2 公里外的随机地点；debugPeak：去最近的山顶；
 * debugLayer1~6：开关 DEBUG 面板的第 1~6 个渲染层；debugMsaa：开关 MSAA
 */
export type DebugAction = "debugFar" | "debugPeak"
    | "debugLayer1" | "debugLayer2" | "debugLayer3" | "debugLayer4" | "debugLayer5" | "debugLayer6" | "debugMsaa";

export type InputAction = Action | DebugAction;

/** blocked（面板打开）期间仍然有效的动作：开关面板和菜单的键（关面板要能用同一个键） */
export const PANEL_ACTIONS: readonly InputAction[] = ["bag", "character", "menu", "map", "talent", "skills", "mountPanel"];

/**
 * 触屏控件需要提供的接口（ui/TouchControls 满足它）。
 * 回调用方法语法声明，这样按钮 id 是具体字符串联合类型的实现也能赋值进来
 */
export interface TouchInput {
    /** 摇杆输入：x 向右、z 向下（朝镜头）为正，长度 0~1 */
    readonly moveX: number;
    readonly moveZ: number;
    held(id: string): boolean;
    onTap(x: number, y: number): void;
    onRotate(dx: number, dy: number): void;
    onPinch(ratio: number): void;
    onPress(id: string): void;
}

/** readMove 的输出 */
export interface MoveInput {
    /** 屏幕坐标系下的方向：x 向右、z 向下（朝镜头）为正 */
    x: number;
    z: number;
    /** 速度系数：键盘总是 1，摇杆按推的幅度（0~1） */
    k: number;
}

/** 一个动作绑定的键：键名是 Laya.Keyboard 的静态属性名，例如 "J"、"SPACE"、"NUMBER_1" */
export interface KeyBinding {
    action: InputAction;
    keys: readonly string[];
}

/** 一个触屏按钮按下时触发的动作（id 是 ui/TouchControls 的按钮 id） */
export interface TouchBinding {
    action: InputAction;
    id: string;
}

/** InputMap 的完整输入表（默认表是 data/Input.ts 的 INPUT_BINDINGS） */
export interface InputBindings {
    keys: readonly KeyBinding[];
    /** 移动用的四个方向，各自的键名 */
    move: { up: readonly string[]; down: readonly string[]; left: readonly string[]; right: readonly string[] };
    touch: readonly TouchBinding[];
}

/** 键名 → Laya 键码。解析不了的键名报错并跳过，其他键照常可用 */
function resolveKeys(names: readonly string[], action: string): number[] {
    const K = Laya.Keyboard as unknown as Record<string, unknown>;
    const out: number[] = [];
    for (const n of names) {
        const code = K[n];
        if (typeof code === "number") out.push(code);
        else console.error(`[InputMap] 动作 "${action}" 的键名 "${n}" 不是 Laya.Keyboard 的键，已忽略`);
    }
    return out;
}

interface Binding { owner: unknown; fn: () => void; }

/** Laya.Event.button 的取值：2 = 鼠标右键（0 左键、1 中键） */
const RIGHT_BUTTON = 2;

/** "见过手指触摸"是整个页面会话的状态：InputMap 重建（重开一局）也不再提示 */
const touchSession: TouchSession = { touchSeen: false };

/** Laya 事件 → 指针类型（看原生事件：TouchEvent = 手指 / 笔，MouseEvent = 鼠标，见 core/PointerKind） */
function kindOf(e: Laya.Event): PointerKind {
    return classifyPointer(e.nativeEvent as unknown as NativePointerLike);
}

/** 键盘事件是不是按住不放时的自动重复（原生 KeyboardEvent.repeat）。拿不到原生事件时当作不是 */
export function isRepeat(e: { nativeEvent?: unknown }): boolean {
    const ne = e ? e.nativeEvent as { repeat?: unknown } : null;
    return !!ne && ne.repeat === true;
}

export class InputMap {
    /** 手机轻点 / 鼠标右键按下：舞台坐标 */
    onPoint: (x: number, y: number) => void = () => { };
    /** 鼠标左键按下（只有电脑上有）：舞台坐标 */
    onPrimaryDown: (x: number, y: number) => void = () => { };
    /** 鼠标滚轮：Laya 事件的 delta */
    onWheel: (delta: number) => void = () => { };
    /** 触屏拖动转镜头：本次移动的像素（已按屏幕大小归一） */
    onRotate: (dx: number, dy: number) => void = () => { };
    /** 触屏双指缩放：两指距离的比值（> 1 = 张开） */
    onPinch: (ratio: number) => void = () => { };
    /** 电脑分支第一次检测到手指触摸（触屏笔记本），整个会话只调一次。组装根接屏幕提示 */
    onFirstTouch: () => void = () => { };

    private keys: [InputAction, number[]][];
    private moveKeys: { up: number[]; down: number[]; left: number[]; right: number[] };
    private touchButtons: readonly TouchBinding[];
    private binds = new Map<InputAction, Binding[]>();
    /** 鼠标左键是否按着。Laya 没有查询鼠标按键状态的接口，自己记：按下置 true，松开、移出画布、窗口失焦置 false */
    private primaryDown = false;
    /** 电脑上挂了原生监听的画布（destroy 时移除）；手机上为 null */
    private canvas: HTMLCanvasElement | null = null;
    private readonly onContextMenu = (e: Event) => e.preventDefault();
    private readonly onCanvasLeave = () => { this.primaryDown = false; };
    /** 电脑分支的指针分流（手机上为 null） */
    private router: PointerRouter | null = null;
    private _blocked = false;

    /**
     * 面板打开时由组装根设为 true：游戏输入不再穿透到游戏里（规则见文件头）。
     * 设回 false 时清掉鼠标左键按住状态
     */
    get blocked(): boolean { return this._blocked; }
    set blocked(v: boolean) {
        if (this._blocked === v) return;
        this._blocked = v;
        this.primaryDown = false;
    }

    /**
     * @param bindings 键位表和触屏按钮表（data/Input.ts 的 INPUT_BINDINGS）
     * @param touch 触屏控件；电脑上传 null，改为监听舞台的鼠标左右键。
     * 监听注册顺序和拆分前一致：触屏控件（已在外面创建）或鼠标左键按下 → 滚轮 → 键盘；0.6 新增的鼠标监听排在最后
     * @param tapRule 电脑分支里手指轻点的阈值（默认和 ui/TouchControls 一样：15 像素、350 毫秒）
     */
    constructor(bindings: InputBindings, private touch: TouchInput | null, tapRule: TapRule = DEFAULT_TAP_RULE) {
        this.keys = bindings.keys.map(b => [b.action, resolveKeys(b.keys, b.action)] as [InputAction, number[]]);
        const m = bindings.move;
        this.moveKeys = {
            up: resolveKeys(m.up, "move.up"), down: resolveKeys(m.down, "move.down"),
            left: resolveKeys(m.left, "move.left"), right: resolveKeys(m.right, "move.right"),
        };
        this.touchButtons = bindings.touch;
        if (touch) {
            touch.onTap = (x, y) => { if (!this._blocked) this.onPoint(x, y); };
            touch.onRotate = (dx, dy) => { if (!this._blocked) this.onRotate(dx, dy); };
            touch.onPinch = ratio => { if (!this._blocked) this.onPinch(ratio); };
            touch.onPress = id => this.pressButton(id);
        } else {
            // Laya 只在左键时派发 MOUSE_DOWN / MOUSE_UP，右键派发的是 RIGHT_MOUSE_DOWN / RIGHT_MOUSE_UP。
            // 手指的触摸也派发 MOUSE_DOWN（nativeEvent 是 TouchEvent），由 router 分流：鼠标、触控笔照旧射击，手指等抬起判轻点
            const r = this.router = new PointerRouter(tapRule, touchSession);
            r.onPrimary = (x, y) => {
                if (this._blocked) return;
                this.primaryDown = true;
                this.onPrimaryDown(x, y);
            };
            r.onTap = (x, y) => { if (!this._blocked) this.onPoint(x, y); };
            r.onFirstTouch = () => {
                console.log("[InputMap] 检测到触屏：轻点地面寻路、点树砍树");
                this.onFirstTouch();
            };
            Laya.stage.on(Laya.Event.MOUSE_DOWN, this, (e: Laya.Event) => {
                const kind = kindOf(e);
                // 鼠标仍用 stage.mouseX/Y（和改动前一样）；手指用这根手指自己的位置（多指时 mouseX 是最后动的那根）
                if (kind === "touch") r.down(kind, e.touchId, e.touchPos.x, e.touchPos.y, performance.now());
                else r.down(kind, 0, Laya.stage.mouseX, Laya.stage.mouseY, performance.now());
            });
        }
        Laya.stage.on(Laya.Event.MOUSE_WHEEL, this, (e: Laya.Event) => { if (!this._blocked) this.onWheel(e.delta); });
        // 只认按下的那一下：引擎对每个原生 keydown 都派发 KEY_DOWN，按住不放时浏览器的自动重复（repeat = true）也会来，
        // 不过滤的话按住 I 面板会反复开关、按住 F 会连喝（2.7b，计划修订 #92 ④）。按住类的动作用 held() 轮询，不受影响
        Laya.stage.on(Laya.Event.KEY_DOWN, this, (e: Laya.Event) => { if (!isRepeat(e)) this.pressKey(e.keyCode); });
        if (!touch) this.listenMouse();
    }

    /**
     * 鼠标左键现在是否按着（手机上总是 false）。
     * 引擎 3.4.2 在画布 pointerdown 时 setPointerCapture，按住拖出画布时浏览器可能不发 mouseleave，
     * 所以这里再检查鼠标是否还在舞台范围内，出界就当作松开
     */
    get primaryHeld(): boolean {
        if (!this.primaryDown || this._blocked) return false;
        const x = Laya.stage.mouseX, y = Laya.stage.mouseY;
        if (x < 0 || y < 0 || x > Laya.stage.width || y > Laya.stage.height) this.primaryDown = false;
        return this.primaryDown;
    }

    /** 这个动作现在是否按住（键盘任一绑定键按下，或对应的触屏按钮按着） */
    held(action: InputAction): boolean {
        if (this._blocked && PANEL_ACTIONS.indexOf(action) < 0) return false;
        const I = Laya.InputManager;
        for (const [a, codes] of this.keys) {
            if (a !== action) continue;
            for (const c of codes) if (I.hasKeyDown(c)) return true;
        }
        const t = this.touch;
        if (!t) return false;
        for (const b of this.touchButtons) if (b.action === action && t.held(b.id)) return true;
        return false;
    }

    /** 动作被按下的一瞬间调用 fn。owner 用于 unbindAll */
    bind(action: InputAction, owner: unknown, fn: () => void) {
        let list = this.binds.get(action);
        if (!list) { list = []; this.binds.set(action, list); }
        list.push({ owner, fn });
    }

    /** 注销 owner 的全部按下回调 */
    unbindAll(owner: unknown) {
        this.binds.forEach(list => {
            for (let i = list.length - 1; i >= 0; i--) if (list[i].owner === owner) list.splice(i, 1);
        });
    }

    /** 读移动方向：键盘四方向各 ±1；摇杆有输入时以摇杆为准，速度系数为推的幅度。blocked 时输出 0 */
    readMove(out: MoveInput) {
        if (this._blocked) { out.x = 0; out.z = 0; out.k = 1; return; }
        const I = Laya.InputManager, M = this.moveKeys;
        const down = (codes: number[]) => codes.some(c => I.hasKeyDown(c));
        let mx = 0, mz = 0;
        if (down(M.up)) mz -= 1;
        if (down(M.down)) mz += 1;
        if (down(M.left)) mx -= 1;
        if (down(M.right)) mx += 1;
        let k = 1;
        const t = this.touch;
        if (t && (t.moveX || t.moveZ)) {
            mx = t.moveX; mz = t.moveZ;
            k = Math.min(1, Math.hypot(mx, mz));
        }
        out.x = mx; out.z = mz; out.k = k;
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        if (this.canvas) {
            this.canvas.removeEventListener("contextmenu", this.onContextMenu);
            this.canvas.removeEventListener("mouseleave", this.onCanvasLeave);
            this.canvas = null;
        }
        this.primaryDown = false;
        if (this.router) { this.router.clear(); this.router = null; }
        this.onFirstTouch = () => { };
        this.binds.clear();
    }

    /**
     * 电脑上的右键、左键松开、失焦、右键菜单（0.6 新增）。
     * - 右键按下 → onPoint（原来左键的寻路 / 点树砍树）
     * - 左键松开、窗口失焦（舞台 BLUR）、鼠标移出画布 → 停止连射。手指的 MOUSE_UP / MOUSE_MOVE 转给 router 判轻点（1.11）
     *   移出画布听原生 mouseleave：Laya 的 MOUSE_OUT 是节点级的翻出事件，不保证派发到舞台
     * - 画布上屏蔽浏览器右键菜单。引擎 3.4.2 初始化时也设了 canvas.oncontextmenu，这里再挂一个自己的，destroy 时移除
     */
    private listenMouse() {
        // Laya 对左键以外的所有按键（中键、侧键）都派发 RIGHT_MOUSE_DOWN，只认右键，保持中键无操作（和原来一样）
        Laya.stage.on(Laya.Event.RIGHT_MOUSE_DOWN, this, (e: Laya.Event) => {
            if (e.button === RIGHT_BUTTON && !this._blocked) this.onPoint(Laya.stage.mouseX, Laya.stage.mouseY);
        });
        const r = this.router;
        Laya.stage.on(Laya.Event.MOUSE_UP, this, (e: Laya.Event) => {
            const kind = kindOf(e);
            // 手指抬起不影响鼠标左键的按住状态（手指本来就不会把它置为 true）
            if (kind !== "touch") { this.primaryDown = false; return; }
            const ne = e.nativeEvent as unknown as NativePointerLike;
            r.up(kind, e.touchId, e.touchPos.x, e.touchPos.y, performance.now(), !!ne && ne.type === "touchcancel");
        });
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, (e: Laya.Event) => {
            const kind = kindOf(e);
            if (kind === "touch") r.move(kind, e.touchId, e.touchPos.x, e.touchPos.y);
        });
        Laya.stage.on(Laya.Event.BLUR, this, () => { this.primaryDown = false; r.clear(); });
        const canvas = Laya.Browser.mainCanvas ? Laya.Browser.mainCanvas.source : null;
        if (!canvas) return;
        canvas.addEventListener("contextmenu", this.onContextMenu);
        canvas.addEventListener("mouseleave", this.onCanvasLeave);
        this.canvas = canvas;
    }

    /**
     * 从界面按钮触发一个动作（FGUI 主界面的按钮用，eone/game/module/mainhud/MainHudUI）：和按下绑定的键走同一个 fire，效果完全一样，
     * blocked 时同样只有 PANEL_ACTIONS 生效。只触发"按下的一瞬间"，不影响 held()（主界面按钮都是点按类动作）
     */
    trigger(action: InputAction) {
        this.fire(action);
    }

    private pressKey(code: number) {
        for (const [a, codes] of this.keys) if (codes.indexOf(code) >= 0) this.fire(a);
    }

    private pressButton(id: string) {
        for (const b of this.touchButtons) if (b.id === id) this.fire(b.action);
    }

    private fire(action: InputAction) {
        if (this._blocked && PANEL_ACTIONS.indexOf(action) < 0) return;
        const list = this.binds.get(action);
        if (!list) return;
        for (const b of list.slice()) b.fn();
    }
}
