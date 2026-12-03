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

/** 触屏按钮 id：右下角操作区（TOUCH_BUTTONS）和右上角小地图下方（TOP_RIGHT_BUTTONS）两组（位置和外观在 ui/TouchControls） */
export type TouchButtonId = "attack" | "chop" | "dodge" | "potion" | "bag"
    | "skill1" | "skill2" | "skill3" | "mount" | "element"
    | "ultimate" | "spirit";   // 5.17：大招（技能圈左边）、灵视（右上角背包左边）

/** 一个触屏按钮：按下触发的动作、按钮 id、按钮上的文字 */
export interface TouchButtonDef {
    action: InputAction;
    id: TouchButtonId;
    label: string;
    /**
     * 位置和大小（计划修订 #59：加按钮只改这张表）：相对攻击键中心（TOP_RIGHT_BUTTONS 是相对 TOP_RIGHT_ANCHOR）的偏移和半径，单位都是"攻击键半径 R"。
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
    // 攻击键接 charge（1.2，设计 19 §2.2）：点按 = 普攻，按住 0.3 秒以上 = 蓄力，松开发射。和 K 键的规则相同，见 game/actors/PlayerInput。
    // 攻击键中心离右边、下边各 ATTACK_INSET（ui/TouchControls）。手机只按横屏排（竖屏放不下，计划修订见 docs/进度）
    { action: "charge", id: "attack", label: "攻击", dx: 0, dy: 0, r: 1 },
    // 攻击键左上方的圆环（半径 2.4R，从左下到右上每隔 32.5°：205°、172.5°、140°、107.5°、75°）：翻滚、技1、技2、技3、喝药。
    // 半径和背包、角色键一样（0.55R）。tools/test/touchlayout.test.ts 检查：横屏 1334 / 1624 / 1649 宽、DEBUG 底部 0 / 54 像素下，
    // 命中圆（1.15r）和所有按钮（含右上的背包、角色）至少隔 4 像素，不压小地图，在摇杆区（屏幕左 45%）之外
    { action: "dodge", id: "dodge", label: "翻滚", dx: -2.18, dy: 1.01, r: 0.55 },
    { action: "skill1", id: "skill1", label: "技1", dx: -2.38, dy: -0.31, r: 0.55 },
    { action: "skill2", id: "skill2", label: "技2", dx: -1.84, dy: -1.54, r: 0.55 },
    { action: "skill3", id: "skill3", label: "技3", dx: -0.72, dy: -2.29, r: 0.55 },
    { action: "potion", id: "potion", label: "药", dx: 0.62, dy: -2.32, r: 0.55 },
    // 屏幕底部一排（中心离下边 0.62R，相邻间隔 1.35R），从左到右：坐骑（4.7）、砍树、切换元素（Q 键，3.4：无 → 风 → 火 → 无，
    // 按钮上显示当前元素的图标和名字，见 FGUI 主界面）。半径和背包、角色键一样
    { action: "mount", id: "mount", label: "坐骑", dx: -6.2, dy: 1.13, r: 0.55 },
    { action: "interact", id: "chop", label: "砍树", dx: -4.85, dy: 1.13, r: 0.55 },
    { action: "element", id: "element", label: "元素", dx: -3.5, dy: 1.13, r: 0.55 },
    // 大招（5.17，设计 19 §2.2）：技能圈左边，比技能键稍大。10 级前显示锁（ui/HudData 的 ultButtonState）
    { action: "ultimate", id: "ultimate", label: "大招", dx: -3.3, dy: -1.45, r: 0.6 },
];

/**
 * 右上角、小地图下方的按钮组（任务 2.7a，计划修订 #91，设计 19 §2.2 草图右上角的位置）：背包、角色。
 * TOUCH_BUTTONS 以攻击键为原点，离右上角太远，所以另开一组，原点是"小地图右下角往下 TOP_RIGHT_ANCHOR"：
 *   原点 x = 舞台宽 − TOP_RIGHT_ANCHOR.right，y = TOP_RIGHT_ANCHOR.top（像素，不随屏幕缩放，因为小地图也是固定像素）；
 *   dx、dy、r 和 TOUCH_BUTTONS 一样以攻击键半径 R（= 屏幕短边 × 0.1）为单位。dx 向右为正（这组都是负数），dy 向下为正。
 * 检查（tools/test/touchlayout.test.ts）：竖屏、横屏下和小地图、左上状态区、右下按钮都不重叠，都在屏幕内
 */
export const TOP_RIGHT_ANCHOR = {
    /** 原点离舞台右边的距离（像素）：和小地图的右边距 10 对齐 */
    right: 10,
    /** 原点离舞台上边的距离（像素）：小地图上边距 10 + 边长 200 + 间隔 10 */
    top: 220,
} as const;

export const TOP_RIGHT_BUTTONS: readonly TouchButtonDef[] = [
    // 上缘离原点 0.1R（离小地图下边 10 + 0.1R 像素），右缘离舞台右边 10 + 0.1R。
    // 角色面板没有按钮：点左上角头像打开（FGUI 主界面的 portraitHit）
    { action: "bag", id: "bag", label: "背包", dx: -0.65, dy: 0.65, r: 0.55 },
    // 灵视（5.17）：背包左边，获得灵视后才出现（TouchControls.shown 用 wheelVisible）。交互键旁边放不下，见 docs/进度/5.17.md
    { action: "spiritSight", id: "spirit", label: "灵视", dx: -2.0, dy: 0.65, r: 0.55 },
];

/** 默认键位：InputMap 读取的完整输入表 */
export const INPUT_BINDINGS: InputBindings = {
    keys: [
        { action: "attack", keys: ["J"] },            // 按住连射（左键点 3D 世界也是射击）
        { action: "charge", keys: ["K"] },            // 按住蓄力，松开发射（1.2）
        { action: "dodge", keys: ["SPACE"] },         // 翻滚（1.2）
        { action: "sprint", keys: ["SHIFT"] },        // 按住冲刺，消耗灵息（1.2）
        { action: "interact", keys: ["E"] },          // 按住砍面前的树；靠近 NPC 时优先交谈（3.7，批次 A 接线，见 PlayerInput）
        { action: "element", keys: ["Q"] },           // 切换元素：无 → 风 → 火 → 无（3.4）
        { action: "skill1", keys: ["NUMBER_1"] },     // 技能槽 1~3（3.5，设计 19 §2.1）
        { action: "skill2", keys: ["NUMBER_2"] },
        { action: "skill3", keys: ["NUMBER_3"] },
        { action: "potion", keys: ["F"] },            // 喝药（1.7）
        { action: "mount", keys: ["X"] },             // 召唤 / 收起坐骑（4.7，设计 19 §2.1）
        // 5.0：灵视（设计 19 §2.1 V 键，获得灵视后才有效，由 5.2 判断）、大招（R 键，5.7）
        { action: "spiritSight", keys: ["V"] },
        { action: "ultimate",    keys: ["R"] },
        { action: "map", keys: ["M"] },
        { action: "bag", keys: ["I"] },               // 背包面板（2.7a，设计 19 §2.1）
        { action: "character", keys: ["C"] },         // 角色面板（2.7a）
        { action: "talent", keys: ["T"] },            // 天赋面板（5.5）
        { action: "skills", keys: ["U"] },            // 换技能、符文面板（5.6a / 5.6b）
        { action: "mountPanel", keys: ["N"] },        // 坐骑面板（5.13）：选当前坐骑、看马厩容量
        { action: "menu", keys: ["ESCAPE"] },         // 菜单（设计 19 §2.1）。阶段 2 没有菜单：先关最上层的面板（2.7b，计划修订 #92 ②）
        { action: "debugFar", keys: ["G"] },          // DEBUG：去远方 / 去山顶，只有键盘（4.7 去掉了触屏键，位置给坐骑键）
        { action: "debugPeak", keys: ["H"] },
        // DEBUG 渲染层开关（3.5 从数字键 1~6、0 挪到小键盘，计划修订 #95 ①）：InputMap 不支持组合键（每个键码单独触发动作，
        // 不看修饰键），所以不能用 Shift+数字；F5~F11 也不行，Laya 的键盘监听不阻止浏览器默认行为，F5 会刷新页面、F11 会切全屏。
        // 小键盘要开着 NumLock；没有小键盘的电脑点左下角 DEBUG 面板的按钮
        { action: "debugLayer1", keys: ["NUMPAD_1"] },
        { action: "debugLayer2", keys: ["NUMPAD_2"] },
        { action: "debugLayer3", keys: ["NUMPAD_3"] },
        { action: "debugLayer4", keys: ["NUMPAD_4"] },
        { action: "debugLayer5", keys: ["NUMPAD_5"] },
        { action: "debugLayer6", keys: ["NUMPAD_6"] },
        { action: "debugMsaa", keys: ["NUMPAD_0"] },
    ],
    move: { up: ["W", "UP"], down: ["S", "DOWN"], left: ["A", "LEFT"], right: ["D", "RIGHT"] },
    touch: [...TOUCH_BUTTONS, ...TOP_RIGHT_BUTTONS],
};
