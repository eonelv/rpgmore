/**
 * 世界改动（砍树、砍灌木）的持久化数值：过期时间、存档的时间精度、过期检查的频率和每次上限。
 * 来源：设计/17-存档与服务器.md §2（世界改动"带时间戳的项过期后丢弃"，2~20 KB）、§8；任务 2.5 定，规则写进设计 17 §2。
 *
 * 时间单位：都是 GameClock.seconds 的秒（现实秒，游戏 1 小时 = 60 秒，1 天 = 1440 秒，见 core/GameClock）。
 * 过期用游戏时间判断，不用 Date.now（计划修订 #83）。休息跳过时间（GameClock.skipTo）也会让树长回来。
 *
 * 不依赖 Laya；只 import core/（实现计划 §2.1）。
 */

/** 游戏 1 天对应的 GameClock 秒数（= core/GameClock 的 REAL_SECONDS_PER_DAY，这里写字面量方便读表） */
const DAY = 1440;

/**
 * 过期时间表：按**改动后的格子类型**查（WorldConfig 的 Cell 编号），值是过期需要的秒数。
 * 过期后去掉这条改动，格子恢复成世界生成时的类型（树长回来、灌木长回来）。
 * 表里没有的类型 = 永久改动（以后的击碎岩石、开路等，需要过期的再加一行）。
 */
export const EDIT_EXPIRE_SECONDS: Readonly<Record<number, number>> = {
    /** 8 = Cell.Stump 树桩：砍掉的树过 3 个游戏日（现实 72 分钟）长回来 */
    8: 3 * DAY,
    /** 0 = Cell.Grass 草地：砍掉的灌木（Bush → Grass）过 1 个游戏日（现实 24 分钟）长回来 */
    0: 1 * DAY,
};

/** 存档里时间的精度（秒）：存 floor(时间 / 60)，即精确到游戏 1 小时。读档后最多早 60 秒过期 */
export const EDIT_TIME_STEP = 60;

/** 过期检查的间隔（现实秒，按帧 dt 累计）。每次检查遍历全部改动（5000 条约 0.2 毫秒），不每帧遍历 */
export const EXPIRE_CHECK_SECONDS = 10;

/** 一次检查最多恢复的格子数；超过的下一帧接着做（休息跳过一天后可能同时过期很多） */
export const EXPIRE_MAX_PER_CHECK = 128;

/**
 * 一次检查最多重新生成几个块的原始数据（恢复缓存里的块需要知道生成时的类型，生成一块约 3 毫秒）。
 * 用完了剩下的下一帧接着做。
 */
export const EXPIRE_MAX_BASE_GEN = 1;

/** 原始块数据缓存的块数（判断"改回原样"、恢复格子时用，每块 1 KB） */
export const BASE_CACHE_CHUNKS = 4;

/**
 * 长回来的格子要空出的距离（米）：单位中心到格子边的距离小于它时视为站在格子上，这次不长，下次检查再试。
 * 单位碰撞半径是 0.45 米（world/Mover），留 0.05 米余量。
 */
export const REGROW_CLEARANCE = 0.5;
