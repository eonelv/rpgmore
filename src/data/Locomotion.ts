/**
 * 移动状态机（任务 5.1）的数值常量。
 * 来源：设计/05-世界能力.md §3（灵息）、§4.1（游泳）、§4.2（攀爬）、§4.3（滑翔）。
 *
 * 灵息上限、恢复速度、翻滚/冲刺消耗在 data/Player.ts 和 data/Balance.ts，本文件只放
 * 游泳、攀爬、滑翔、坠落、溺水的数值；状态机逻辑在 game/actors/Locomotion.ts。
 * 不依赖 Laya（实现计划 §2.1）。
 */

// ---------------- 游泳（设计 05 §4.1） ----------------
/** 游泳速度（米/秒） */
export const SWIM_SPEED = 9;
/** 游泳每秒消耗的灵息（点/秒） */
export const SWIM_STAMINA_RATE = 8;
/**
 * 离岸这么多格（含）以内算涉水：按步行处理（步行速度、可以攻击和翻滚、灵息照常恢复、不耗灵息），
 * 更远才进入游泳（设计 05 §4.1"浅水（离岸 ≤ 1 格）可以涉水行走"）
 */
export const WADE_SHORE_CELLS = 1;

// ---------------- 攀爬（设计 05 §4.2） ----------------
/** 朝山体持续移动这么久才开始攀爬（秒） */
export const CLIMB_START_HOLD = 0.3;
/** 攀爬速度（沿坡面，米/秒） */
export const CLIMB_SPEED = 5;
/** 攀爬每秒消耗的灵息（点/秒） */
export const CLIMB_STAMINA_RATE = 12;
/** 雨天岩壁湿滑：攀爬灵息消耗的倍数（设计 05 §4.2、07） */
export const CLIMB_RAIN_MUL = 1.5;
/**
 * 攀爬中蹬墙沿坡面向上移动的距离（米，设计 05 §4.2"向上蹬 3 米"）。
 * 按坡面距离算（不是垂直高度）：水平位移 = 3 / √(1 + 坡度²)，不会超过 3 米，不会一步跨过挡路的格子
 */
export const WALL_KICK_DIST = 3;
/** 蹬墙的位移分成不超过这么长的小段检查阻挡（米）。小于格子边长 2 米的一半，不会跨过一格障碍。表现/实现参数 */
export const WALL_KICK_SUBSTEP = 0.5;
/** 蹬墙消耗的灵息（点） */
export const WALL_KICK_COST = 25;
/**
 * 坡度（高度差/水平距离）不小于这个值的山体格才算"陡坡"：朝坡上推才累计攀爬蓄力；攀爬中坡度小于它自动站立
 * （设计 05 §4.2"坡度小的格子"）。设计没给数值，5.1 自定 0.5（约 26 度）。比它缓的山体格按步行走过去。
 * 盘山小路是 Road 格子不是 Mountain，不走攀爬，不受这个值影响。
 */
export const CLIMB_STAND_SLOPE = 0.5;
/** 算坡度时在两侧各取多远的地面高度（米，中心差分）。设计未规定，5.1 自定 */
export const SLOPE_SAMPLE_DIST = 1;
/**
 * 攀爬灵息耗尽后沿坡面往下滑的水平速度（米/秒，设计 05 §3"攀爬中耗尽：滑落"）。设计未规定，5.1 自定。
 * 滑到不是山体、或坡度小于 CLIMB_STAND_SLOPE、或被挡住时停下站立
 */
export const CLIMB_SLIDE_SPEED = 8;
/** 滑落最长持续多久（秒）：防止在很长的陡坡上一直滑。到时间就地站立。设计未规定，5.1 自定 */
export const CLIMB_SLIDE_MAX_TIME = 3;
/**
 * 攀爬耗尽后，灵息恢复到这么多（点）才能重新开始攀爬（离开山体不解除）。设计未规定，5.1 自定
 * （防止"耗尽 → 滑落 → 立刻又爬 → 又耗尽"的循环）
 */
export const CLIMB_RETRY_STAMINA = 30;

// ---------------- 滑翔（设计 05 §4.3） ----------------
/** 离地至少这么高才能展开滑翔（米） */
export const GLIDE_MIN_HEIGHT = 6;
/** 滑翔水平速度（米/秒） */
export const GLIDE_SPEED = 16;
/** 滑翔下降速度（米/秒）。滑翔距离 ≈ 高度 × (GLIDE_SPEED / GLIDE_DESCENT) = 高度 × 8 */
export const GLIDE_DESCENT = 2;
/** 滑翔每秒消耗的灵息（点/秒） */
export const GLIDE_STAMINA_RATE = 6;

// ---------------- 坠落、溺水（设计 05 §3、§4.3） ----------------
/** 落差达到这个高度（米）才会摔伤；不满这个高度直接落地不扣血 */
export const FALL_MIN_HEIGHT = 8;
/** 落差每超过 FALL_MIN_HEIGHT 一米扣的生命比例（3%，用主角 maxHp 算） */
export const FALL_DAMAGE_PCT_PER_M = 0.03;
/**
 * 自由下落的垂直速度（米/秒）。设计未规定，5.1 自定：只影响下落到地面要几帧，
 * 摔伤按落差（开始下落时的绝对高度 − 落点地面高度）算，和这个速度无关。下落中离地高度 ≥ GLIDE_MIN_HEIGHT
 * 且有滑翔能力时按跳可以转成滑翔。
 */
export const FALL_SPEED = 20;
/** 溺水扣的生命比例（25%，用主角 maxHp 算），设计 05 §3"游泳中耗尽：扣 25% 生命" */
export const DROWN_HP_PCT = 0.25;

/**
 * 判定"走下陡坎开始下落"的单帧地面骤降阈值（米）。设计未规定，5.1 自定：
 * 一帧内地面比上一帧低超过这个值，视为走下悬崖，进入自由下落。
 * 设得较大（普通坡道一帧降不了这么多），避免走缓坡误判成下落、破坏现有行走手感。
 */
export const FALL_LEDGE_DROP = 3;

// ---------------- shoreCells 判定（Player.shoreCells 用） ----------------
/**
 * 八邻域搜不到岸时返回的"远离岸边"值。只要 > WADE_SHORE_CELLS 就行；
 * 更远的距离不影响判定（涉水只看 ≤ WADE_SHORE_CELLS 格）
 */
export const SHORE_FAR = 2;

// ---------------- 灵视（设计 05 §4.4，任务 5.2） ----------------
/** 灵视开启时每秒消耗的灵息（点/秒，设计 05 §4.4"开启时每秒消耗 5 灵息"） */
export const SPIRIT_SIGHT_STAMINA_RATE = 5;
/**
 * 灵视开着时雾色和环境光的 RGB 系数（设计 05 §4.4"画面变成冷色调"，没给数值；批次 B 接线定）：
 * 红、绿压低，蓝略提高
 */
export const SPIRIT_SIGHT_TINT: readonly [number, number, number] = [0.7, 0.85, 1.15];
