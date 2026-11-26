/**
 * 主角的玩法数值：生命、回血、移动速度、射箭节奏、攻击距离。
 * 来源：设计/00-游戏概要需求.md §6.2（移动速度）；其余沿用原代码（任务 0.4 从 game/actors/Player.ts、
 * game/combat/PlayerCombat.ts 搬来，数值不变）。
 *
 * 阶段 1 接入设计 02 的属性后，PLAYER_HP 由 Balance 的生命公式取代；设计 01 §2 的射程 28 米、
 * 回血"脱战 5 秒后每秒 3%"也在阶段 1 才替换这里的值。阶段 0 保持原行为。
 *
 * 不依赖 Laya（实现计划 §2.1）。
 */

/** 主角的血量（点）；被石头砸中扣 1 点，最少剩 1 点（打不死）。沿用原代码 */
export const PLAYER_HP = 10;
/** 多久没挨打开始回血（秒）。沿用原代码 */
export const REGEN_DELAY = 3;
/** 回血速率（点/秒）。沿用原代码 */
export const REGEN_RATE = 1;
/** 主角移动速度（米/秒），设计 00 §6.2"步行 14 米/秒"、设计 02 §2（计划修订 #20） */
export const PLAYER_SPEED = 14;

// 一次射箭动作的时间轴（秒，从按下攻击开始计）：举弓 → 拉满 → ATTACK_FIRE 时松手 → 收弓，ATTACK_TIME 后可以射下一箭。沿用原代码
/** 举弓结束、开始拉满（秒） */
export const ATTACK_RAISE = 0.12;
/** 松手放箭的时刻（秒）；在这之前站在原地不能移动 */
export const ATTACK_FIRE = 0.28;
/** 保持瞄准到这个时刻，之后开始收弓（秒） */
export const ATTACK_HOLD = 0.42;
/** 整个射箭动作的时长，之后才能射下一箭（秒） */
export const ATTACK_TIME = 0.6;

/** 射箭时自动瞄准这个距离内最近的怪物（米）。沿用原代码（原 PlayerCombat.ts 的 ATTACK_RANGE） */
export const ATTACK_RANGE = 26;
