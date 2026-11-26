/**
 * 主角的玩法数值：生命、回血、移动速度、射箭节奏、攻击距离。
 * 来源：设计/00-游戏概要需求.md §6.2（移动速度）；其余沿用原代码（任务 0.4 从 game/actors/Player.ts、
 * game/combat/PlayerCombat.ts 搬来，数值不变）。
 *
 * 任务 1.1（计划修订 #33）：攻击距离改为设计 01 §3 的 28 米；回血改为设计 01 §8 的"脱战 5 秒后每秒回 3% 生命"
 * （OUT_OF_COMBAT_DELAY、REGEN_PCT_PER_SEC）。主角生命改由 game/combat/Stats.ts 按设计 02 §3 计算。
 * 旧常量 PLAYER_HP、REGEN_DELAY、REGEN_RATE 仍被 game/actors/Player.ts 使用，保留到任务 1.7 接入新规则时删除。
 *
 * 不依赖 Laya（实现计划 §2.1）。
 */

/**
 * 主角的血量（点）；被石头砸中扣 1 点，最少剩 1 点（打不死）。沿用原代码。
 * @deprecated 生命改由 game/combat/Stats.ts 的 playerStats() 计算（1 级标准装 300），任务 1.7 删除
 */
export const PLAYER_HP = 10;
/**
 * 多久没挨打开始回血（秒）。沿用原代码。
 * @deprecated 改用 OUT_OF_COMBAT_DELAY，任务 1.7 删除
 */
export const REGEN_DELAY = 3;
/**
 * 回血速率（点/秒）。沿用原代码。
 * @deprecated 改用 REGEN_PCT_PER_SEC（按生命上限的比例），任务 1.7 删除
 */
export const REGEN_RATE = 1;
/** 脱战判定：这么久没有受到或造成伤害后开始自然回血（秒），设计 01 §8 */
export const OUT_OF_COMBAT_DELAY = 5;
/** 脱战后每秒回复生命上限的比例（比例/秒，3%），设计 01 §8 */
export const REGEN_PCT_PER_SEC = 0.03;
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

/** 射程：射箭时自动瞄准这个距离内最近的怪物（米），设计 01 §3"射程 28 米"（任务 1.1 由原代码的 26 改为 28，计划修订 #33） */
export const ATTACK_RANGE = 28;
