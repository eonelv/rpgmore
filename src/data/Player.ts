/**
 * 主角的玩法数值：回血、药瓶、倒地、移动速度、射箭节奏、攻击距离。
 * 来源：设计/00-游戏概要需求.md §6.2（移动速度）；其余沿用原代码（任务 0.4 从 game/actors/Player.ts、
 * game/combat/PlayerCombat.ts 搬来，数值不变）。
 *
 * 任务 1.1（计划修订 #33）：攻击距离改为设计 01 §3 的 28 米；回血改为设计 01 §8 的"脱战 5 秒后每秒回 3% 生命"
 * （OUT_OF_COMBAT_DELAY、REGEN_PCT_PER_SEC）。主角生命改由 game/combat/Stats.ts 按设计 02 §3 计算。
 * 任务 1.7：删除旧常量 PLAYER_HP、REGEN_DELAY、REGEN_RATE（回血改由 game/actors/PlayerLife 按 OUT_OF_COMBAT_DELAY、REGEN_PCT_PER_SEC 处理）；
 * 新增药瓶（POTION_SLOTS、POTION_HEAL_PCT）和倒地时长（DEATH_DOWN_TIME）。
 *
 * 不依赖 Laya（实现计划 §2.1）。
 */

/** 脱战判定：这么久没有受到或造成伤害后开始自然回血（秒），设计 01 §8 */
export const OUT_OF_COMBAT_DELAY = 5;
/** 脱战后每秒回复生命上限的比例（比例/秒，3%），设计 01 §8 */
export const REGEN_PCT_PER_SEC = 0.03;

// ---------------- 任务 1.7：药瓶、死亡 ----------------
/** 药瓶格数（格），设计 01 §8"药瓶：3 格"（家园升级到 5 格在阶段 4） */
export const POTION_SLOTS = 3;
/** 每格药瓶回复生命上限的比例（40%），设计 01 §8 */
export const POTION_HEAL_PCT = 0.4;
/**
 * 死亡后倒地多久再复活（秒，玩法时间）。设计没有规定，1.7 自定：够看清"倒下了"，又不拖节奏。
 * 倒地期间不能移动、射击、蓄力、翻滚、喝药
 */
export const DEATH_DOWN_TIME = 1.5;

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

// ---------------- 任务 1.2：蓄力、翻滚、灵息、大招能量 ----------------

// 蓄力射击（设计 01 §4）：按住 K（手机长按攻击键）开始计时，松手按蓄力时间决定这一箭的倍率和穿透
/** 蓄力不足这个时间（秒）松手视为普攻，设计 01 §4"< 0.3 秒视为普攻"；手机攻击键"按住 0.3 秒以上 = 蓄力"也用它（设计 19 §2.2） */
export const CHARGE_MIN_TIME = 0.3;
/** 满蓄时间（秒），设计 01 §4"≥ 1.0 秒满蓄"。全项目只在这里定义（计划修订 #59；重击标记由 Charge.ts 写进 ShotInfo.heavy） */
export const CHARGE_FULL_TIME = 1.0;
/** 蓄力 CHARGE_MIN_TIME 时的技能倍率（150%），设计 01 §4 */
export const CHARGE_MUL_MIN = 1.5;
/** 蓄力接近满蓄时的技能倍率（300%），0.3–1.0 秒之间线性插值，设计 01 §4 */
export const CHARGE_MUL_MAX = 3;
/** 满蓄的技能倍率（400%），设计 01 §4 */
export const CHARGE_FULL_MUL = 4;
/** 未满蓄的蓄力箭能穿透的目标数（个），设计 01 §4"穿透 1 个目标" */
export const CHARGE_PIERCE = 1;
/** 满蓄箭能穿透的目标数：全部，设计 01 §4 */
export const CHARGE_FULL_PIERCE = Infinity;
/** 完美射击窗口：满蓄后这么久之内松手（秒），设计 01 §4"满蓄时 0.15 秒内放手"。×1.2 和必暴击由 1.5 的 resolver 按 ShotInfo.perfect 处理 */
export const PERFECT_SHOT_WINDOW = 0.15;
/** 蓄力时的移速系数，设计 01 §4"蓄力时移速 ×0.4" */
export const CHARGE_MOVE_MUL = 0.4;

// 翻滚（设计 01 §5）
/** 翻滚位移（米） */
export const DODGE_DIST = 6;
/** 翻滚总时长（秒） */
export const DODGE_TIME = 0.35;
/** 翻滚开始后的无敌时间（秒），设计 01 §5"前 0.25 秒无敌" */
export const DODGE_INVULN_TIME = 0.25;
/** 翻滚消耗的灵息（点），设计 01 §5、设计 05 §3 */
export const DODGE_STAMINA_COST = 20;
/**
 * 翻滚的输入缓冲（秒）：拉弓的 0.28 秒（ATTACK_FIRE）内按空格不能立刻翻滚（只能取消后摇），先记住，放箭后马上翻。
 * 设计没有规定，是手感参数（1.2 自定），要不小于 ATTACK_FIRE，否则拉弓刚开始时按的翻滚会丢
 */
export const DODGE_BUFFER_TIME = 0.3;
/** 极限闪避窗口：敌人攻击命中前这么久之内开始翻滚（秒），设计 01 §5 */
export const PERFECT_DODGE_WINDOW = 0.15;
/** 同时记录的"即将命中主角"的敌方攻击数上限（个）。超出时丢掉最晚命中的那个；不是设计数值，只是固定数组的容量 */
export const INCOMING_HIT_SLOTS = 8;

// 灵息（设计 05 §3）。上限是 data/Balance.ts 的 BASE_STAMINA（100）
/** 停止消耗灵息这么久之后开始恢复（秒） */
export const STAMINA_REGEN_DELAY = 1;
/** 灵息恢复速度（点/秒） */
export const STAMINA_REGEN_RATE = 35;
/** 冲刺每秒消耗的灵息（点/秒） */
export const SPRINT_STAMINA_RATE = 10;
/** 冲刺时的移速系数 */
export const SPRINT_SPEED_MUL = 1.5;

// 大招能量（设计 01 §9）：阶段 1 只累计，不做大招
/** 能量上限（点） */
export const ULT_ENERGY_MAX = 100;
/** 普攻命中 +2 */
export const ULT_GAIN_HIT = 2;
/** 蓄力命中 +8 */
export const ULT_GAIN_CHARGED_HIT = 8;
/** 极限闪避 +15 */
export const ULT_GAIN_PERFECT_DODGE = 15;
/** 受击 +3 */
export const ULT_GAIN_HURT = 3;
