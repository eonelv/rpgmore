/**
 * 默认键位表和触屏按钮表（来源：设计/19-操作与界面.md §2.1、§2.2；计划修订 #25、#36、#37）。
 *
 * 只放数据，不依赖 Laya：键名是 Laya.Keyboard 的静态属性名（"J"、"SPACE"、"NUMBER_1"），
 * 由 core/InputMap 在运行时解析成键码。core/ 不能 import data/，所以由组装根（Game.ts）把 INPUT_BINDINGS 传给 InputMap。
 * 触屏按钮的 id 和显示文字也在这里，ui/TouchControls 读同一张表建按钮，两边不用再手动对齐。
 *
 * 鼠标不在表里：左键（点 3D 世界射击，按住连射）、右键（寻路 / 点树砍树）的分工见 game/actors/PlayerInput。
 */
import type { InputAction, InputBindings } from "../core/InputMap";

/** 屏幕右下角操作区的按钮 id（位置和外观在 ui/TouchControls） */
export type TouchButtonId = "attack" | "chop" | "far" | "peak" | "dodge" | "potion";

/** 一个触屏按钮：按下触发的动作、按钮 id、按钮上的文字 */
export interface TouchButtonDef {
    action: InputAction;
    id: TouchButtonId;
    label: string;
    /**
     * 位置和大小（计划修订 #59：加按钮只改这张表）：相对攻击键中心的偏移和半径，单位都是"攻击键半径 R"。
     * 例如 dx = -2.1 表示在攻击键中心左边 2.1R 处；r = 0.62 表示半径 0.62R
     */
    dx: number;
    dy: number;
    r: number;
}

/**
 * 触屏按钮表。顺序就是 TouchControls 创建按钮的顺序（决定叠放和点击检测的先后），和 0.6 之前一致
 */
export const TOUCH_BUTTONS: readonly TouchButtonDef[] = [
    // 攻击键接 charge（1.2，设计 19 §2.2）：点按 = 普攻，按住 0.3 秒以上 = 蓄力，松开发射。和 K 键的规则相同，见 game/actors/PlayerInput
    { action: "charge", id: "attack", label: "攻击", dx: 0, dy: 0, r: 1 },
    { action: "interact", id: "chop", label: "砍树", dx: -2.1, dy: 0.3, r: 0.62 },
    { action: "debugPeak", id: "peak", label: "去山顶", dx: -1.75, dy: -1.6, r: 0.62 },
    { action: "debugFar", id: "far", label: "去远方", dx: 0.05, dy: -2.2, r: 0.62 },
    // 翻滚（1.2，批次 B 接线加入）：设计 19 §2.2 的草图放在攻击键下方，但攻击键离屏幕下边只有 1.5R、放不下，改放在砍树键和去山顶键左侧（计划修订 #61）
    { action: "dodge", id: "dodge", label: "翻滚", dx: -2.9, dy: -0.85, r: 0.55 },
    // 喝药（1.7）：放在去山顶键和去远方键上方。按上面的位置逐个算过：和所有按钮的间隔 ≥ 0.31R（最近的是去远方 0.31R、去山顶 0.33R），
    // 向上离攻击键中心 3.55R，竖屏和横屏都在屏幕内（攻击键中心离下边 1.5R，屏幕短边 = 10R）
    { action: "potion", id: "potion", label: "药", dx: -1.2, dy: -3.0, r: 0.55 },
];

/** 默认键位：InputMap 读取的完整输入表 */
export const INPUT_BINDINGS: InputBindings = {
    keys: [
        { action: "attack", keys: ["J"] },            // 按住连射（左键点 3D 世界也是射击）
        { action: "charge", keys: ["K"] },            // 按住蓄力，松开发射（1.2）
        { action: "dodge", keys: ["SPACE"] },         // 翻滚（1.2）
        { action: "sprint", keys: ["SHIFT"] },        // 按住冲刺，消耗灵息（1.2）
        { action: "interact", keys: ["E"] },          // 按住砍面前的树
        { action: "potion", keys: ["F"] },            // 喝药（1.7）
        { action: "map", keys: ["M"] },
        { action: "debugFar", keys: ["G"] },
        { action: "debugPeak", keys: ["H"] },
        { action: "debugLayer1", keys: ["NUMBER_1"] },
        { action: "debugLayer2", keys: ["NUMBER_2"] },
        { action: "debugLayer3", keys: ["NUMBER_3"] },
        { action: "debugLayer4", keys: ["NUMBER_4"] },
        { action: "debugLayer5", keys: ["NUMBER_5"] },
        { action: "debugLayer6", keys: ["NUMBER_6"] },
        { action: "debugMsaa", keys: ["NUMBER_0"] },
    ],
    move: { up: ["W", "UP"], down: ["S", "DOWN"], left: ["A", "LEFT"], right: ["D", "RIGHT"] },
    touch: TOUCH_BUTTONS,
};
