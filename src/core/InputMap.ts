/**
 * 输入映射（实现计划 §2.3、设计 19 §2）：游戏逻辑只认"动作"，不认按键。
 * 这里把键盘、鼠标、触屏按钮翻译成动作：
 * - held(action)：这个动作现在是否按住（每帧轮询，例如按住连射）
 * - bind(action, owner, fn)：动作被按下的一瞬间（键盘 KEY_DOWN、触屏按钮按下）
 * - readMove(out)：移动方向（WASD / 方向键 / 摇杆）
 * - onPoint / onWheel / onRotate / onPinch：点地面、滚轮、拖动转镜头、双指缩放（原样转发坐标和数值）
 *
 * 键位保持 0.3 拆分前的样子（键位迁移是 0.6）：
 *   J / 空格 → attack；F → interact（砍树，0.6 并入 E）；M → map；左键 / 轻点 → onPoint；
 *   G → debugFar（去远方）；H → debugPeak（去山顶）；数字键 1~6 → debugLayer1~6；0 → debugMsaa。
 *
 * core/ 不能 import ui/，所以触屏控件（ui/TouchControls）由组装根创建后传进来，这里只认 TouchInput 接口。
 * Laya 的键码在构造时才读取，模块本身可以在 Node 里加载。
 */

/** 游戏动作（§2.3 定稿后只能加不能改） */
export type Action = "move" | "attack" | "charge" | "dodge" | "skill1" | "skill2" | "skill3"
    | "ultimate" | "element" | "potion" | "interact" | "spiritSight" | "mount" | "map" | "lockOn" | "menu";

/**
 * 只在开发和排查时用的动作，不进入正式键位表（设计 19 没有它们）。
 * debugFar：前往 1~2 公里外的随机地点；debugPeak：去最近的山顶；
 * debugLayer1~6：开关 DEBUG 面板的第 1~6 个渲染层；debugMsaa：开关 MSAA
 */
export type DebugAction = "debugFar" | "debugPeak"
    | "debugLayer1" | "debugLayer2" | "debugLayer3" | "debugLayer4" | "debugLayer5" | "debugLayer6" | "debugMsaa";

export type InputAction = Action | DebugAction;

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

/** 触屏按钮 → 动作（按钮 id 见 ui/TouchControls 的 TouchButton） */
const TOUCH_BUTTONS: [InputAction, string][] = [
    ["attack", "attack"],
    ["interact", "chop"],
    ["debugFar", "far"],
    ["debugPeak", "peak"],
];

/** 默认键位。调用时才读取 Laya.Keyboard，避免模块加载时依赖 Laya */
function defaultKeys(): [InputAction, number[]][] {
    const K = Laya.Keyboard;
    return [
        ["attack", [K.J, K.SPACE]],
        ["interact", [K.F]],
        ["map", [K.M]],
        ["debugFar", [K.G]],
        ["debugPeak", [K.H]],
        ["debugLayer1", [K.NUMBER_1]],
        ["debugLayer2", [K.NUMBER_2]],
        ["debugLayer3", [K.NUMBER_3]],
        ["debugLayer4", [K.NUMBER_4]],
        ["debugLayer5", [K.NUMBER_5]],
        ["debugLayer6", [K.NUMBER_6]],
        ["debugMsaa", [K.NUMBER_0]],
    ];
}

/** 移动用的四个方向键 */
function defaultMoveKeys() {
    const K = Laya.Keyboard;
    return { up: [K.W, K.UP], down: [K.S, K.DOWN], left: [K.A, K.LEFT], right: [K.D, K.RIGHT] };
}

interface Binding { owner: unknown; fn: () => void; }

export class InputMap {
    /** 鼠标左键按下 / 手机轻点：舞台坐标 */
    onPoint: (x: number, y: number) => void = () => { };
    /** 鼠标滚轮：Laya 事件的 delta */
    onWheel: (delta: number) => void = () => { };
    /** 触屏拖动转镜头：本次移动的像素（已按屏幕大小归一） */
    onRotate: (dx: number, dy: number) => void = () => { };
    /** 触屏双指缩放：两指距离的比值（> 1 = 张开） */
    onPinch: (ratio: number) => void = () => { };

    private keys = defaultKeys();
    private moveKeys = defaultMoveKeys();
    private binds = new Map<InputAction, Binding[]>();

    /**
     * @param touch 触屏控件；电脑上传 null，改为监听舞台的鼠标按下。
     * 监听注册顺序和拆分前一致：触屏控件（已在外面创建）或鼠标按下 → 滚轮 → 键盘
     */
    constructor(private touch: TouchInput | null) {
        if (touch) {
            touch.onTap = (x, y) => this.onPoint(x, y);
            touch.onRotate = (dx, dy) => this.onRotate(dx, dy);
            touch.onPinch = ratio => this.onPinch(ratio);
            touch.onPress = id => this.pressButton(id);
        } else {
            Laya.stage.on(Laya.Event.MOUSE_DOWN, this, () => this.onPoint(Laya.stage.mouseX, Laya.stage.mouseY));
        }
        Laya.stage.on(Laya.Event.MOUSE_WHEEL, this, (e: Laya.Event) => this.onWheel(e.delta));
        Laya.stage.on(Laya.Event.KEY_DOWN, this, (e: Laya.Event) => this.pressKey(e.keyCode));
    }

    /** 这个动作现在是否按住（键盘任一绑定键按下，或对应的触屏按钮按着） */
    held(action: InputAction): boolean {
        const I = Laya.InputManager;
        for (const [a, codes] of this.keys) {
            if (a !== action) continue;
            for (const c of codes) if (I.hasKeyDown(c)) return true;
        }
        const t = this.touch;
        if (!t) return false;
        for (const [a, id] of TOUCH_BUTTONS) if (a === action && t.held(id)) return true;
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

    /** 读移动方向：键盘四方向各 ±1；摇杆有输入时以摇杆为准，速度系数为推的幅度 */
    readMove(out: MoveInput) {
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
        this.binds.clear();
    }

    private pressKey(code: number) {
        for (const [a, codes] of this.keys) if (codes.indexOf(code) >= 0) this.fire(a);
    }

    private pressButton(id: string) {
        for (const [a, b] of TOUCH_BUTTONS) if (b === id) this.fire(a);
    }

    private fire(action: InputAction) {
        const list = this.binds.get(action);
        if (!list) return;
        for (const b of list.slice()) b.fn();
    }
}
