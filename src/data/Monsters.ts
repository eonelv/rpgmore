/**
 * 全怪物通用的战斗数值：攻击前摇、扑咬判定、受击僵直、击退、死亡溶解、同时追击上限、地面预警圈。任务 1.4 新建。
 * 来源：设计/01-战斗系统.md §6（死亡溶解 0.6 秒）、§7（普通怪预警 0.6 秒、同时追击上限 8 只）；
 * 设计/09-怪物与首领.md §2（冲锋：前摇 0.6 秒）；设计/23-性能预算.md §3（同时追击的怪物 8 只）。
 * 设计没写的数值由 1.4 定，标"1.4 定"，运行验收时按手感调。
 *
 * 各种类的配置（用哪种攻击、投石距离和冷却）在 data/Units.ts 的 UNIT_DEFS 里。
 * 不依赖 Laya（实现计划 §2.1）。
 */

// ---- 命中半径（world/Targets.ts 的 ArrowTarget.hitRadius，计划修订 #18） ----

/** 命中半径 = 体型 × HIT_RADIUS_PER_SIZE + HIT_RADIUS_PAD（米）。沿用原 ArrowManager 的 size * 0.6 + 0.2 */
export const HIT_RADIUS_PER_SIZE = 0.6;
/** 命中半径的固定加量（米） */
export const HIT_RADIUS_PAD = 0.2;

// ---- 扑咬（近战，设计 01 §7、设计 09 §2"冲锋：前摇 0.6 秒"） ----

/** 扑咬前摇（秒）：普通怪的预警时长，设计 01 §7"普通怪 0.6 秒"、设计 09 §2 */
export const BITE_WINDUP = 0.6;
/** 主角进入这个距离（米）开始扑咬前摇。1.4 定：比追击停下的距离（1.6 米）略大，停下前就能起手 */
export const BITE_START_RANGE = 2.2;
/**
 * 扑咬的覆盖距离（米）：判定圆从怪物身前 0 米延伸到这个距离，圆心在身前 BITE_REACH / 2，半径 BITE_REACH / 2。
 * 前摇开始时锁定朝向和判定圆，地面预警圈画的就是这个圆。1.4 定
 */
export const BITE_REACH = 2.6;
/** 判定时给主角身体留的余量（米）：主角中心离判定圆边缘不到这么远也算咬中。1.4 定（主角半径约 0.45） */
export const BITE_HIT_PAD = 0.3;
/** 两次扑咬的间隔（秒，实际按 ATTACK_CD_JITTER 浮动）。1.4 定 */
export const BITE_CD = 1.6;
/** 扑咬出手时向前扑的距离（米）。纯表现，1.4 定 */
export const BITE_LUNGE = 0.8;
/** 向前扑的时长（秒）。1.4 定 */
export const BITE_LUNGE_TIME = 0.12;

/** 攻击冷却的随机浮动（比例）：实际冷却 = 冷却 × (1 − 浮动 ~ 1 + 浮动)。沿用原投石的 ±20% */
export const ATTACK_CD_JITTER = 0.2;
/** 刚生成时投石冷却取 冷却 × (这个比例 ~ 1)，避免同一块刷出的怪同时扔。沿用原代码的 0.5 */
export const INITIAL_CD_MIN = 0.5;

// ---- 投石的预警（设计 01 §7"所有范围攻击都先在地面画预警"） ----

/** 投石落点预警圈的半径（米）。石头砸中判定半径 0.6 米，加上主角身体，1.4 定为 1 米 */
export const THROW_TELEGRAPH_RADIUS = 1;
/** 石头瞄准的高度：落点地面以上这么高（米）。和 game/actors/Player.ts 的 centerY（地面 + 0.8）一致 */
export const ROCK_AIM_HEIGHT = 0.8;

// ---- 受击（设计 01 §6；击退距离和闪白时长在 data/Feedback.ts） ----

/** 受击僵直（秒）：被击退时这段时间不能移动、不能开始新的攻击（已经在前摇的攻击照常打出）。1.4 定 */
export const HIT_STUN = 0.25;
/** 击退的滑动时长（秒）：击退距离在这段时间内匀速滑完，不瞬移。1.3 建议 0.1~0.15，1.4 定 0.12 */
export const KNOCKBACK_TIME = 0.12;
/** 击退/前扑时检查可走的身体半径（米），和 world/Mover 的 RADIUS 一致 */
export const SLIDE_PROBE_RADIUS = 0.45;

// ---- 死亡（设计 01 §6"倒地 + 溶解 0.6 秒"） ----

/** 死亡动画时长（秒），设计 01 §6；结束后回收 */
export const DEATH_TIME = 0.6;
/** 倒地：前这一段比例的时间里向侧面倒下（0~1）。1.4 定 */
export const DEATH_TILT_PART = 0.35;
/** 倒地的角度（度）。1.4 定 */
export const DEATH_TILT_DEG = 80;
/** 溶解：整个动画期间沉入地面的深度（体型的倍数）。1.4 定 */
export const DEATH_SINK = 0.9;
/** 溶解：结束时缩小到原大小的多少（比例）。1.4 定 */
export const DEATH_END_SCALE = 0.3;

// ---- 仇恨 ----

/** 同时追击主角的怪物上限（只），设计 01 §7、设计 23 §3 高档和中档（低档 6 只，画质分档未实现） */
export const MAX_CHASERS = 8;

// ---- 追击和闲逛的寻路节奏（原 game/actors/Monster.ts 里的字面量，1.4 移到这里，数值不变） ----

/** 追击时离主角这么近就不再走（米） */
export const CHASE_STOP = 1.6;
/** 追击时两次寻路的最短间隔（秒） */
export const CHASE_REPATH = 0.4;
/** 追击时主角移动超过这个距离的平方（米²，即 2 米）就重新寻路 */
export const CHASE_MOVED2 = 4;
/** 闲逛的思考间隔：最短（秒） */
export const WANDER_THINK_MIN = 2;
/** 闲逛的思考间隔：随机加量（秒） */
export const WANDER_THINK_RAND = 3;
/** 刚生成时的思考延迟上限（秒） */
export const SPAWN_THINK_RAND = 2;

// ---- 地面预警圈（world/Telegraph.ts） ----

/**
 * 同屏预警圈上限（个）。设计 23 §3 没有单列预警圈；只有追击中的怪会攻击（上限 8 只），
 * 投石的预警会持续到落地、可能和下一次前摇重叠，所以按每只 2 个算 16。超出时新的预警不画（计数在 DEBUG 读数里）
 */
export const TELEGRAPH_MAX = 16;
/** 预警圈颜色（0~1 RGB），红色 */
export const TELEGRAPH_COLOR: readonly [number, number, number] = [1, 0.12, 0.08];
/** 外圈（边框）的不透明度：亮档 / 暗档（闪烁时交替） */
export const TELEGRAPH_RING_ALPHA = 0.85;
export const TELEGRAPH_RING_ALPHA_DIM = 0.3;
/** 内部填充的不透明度 */
export const TELEGRAPH_FILL_ALPHA = 0.4;
/** 最后这段比例的时间里外圈闪烁（0~1）。1.4 定 */
export const TELEGRAPH_BLINK_PART = 0.3;
/** 闪烁频率（次/秒）。1.4 定 */
export const TELEGRAPH_BLINK_FREQ = 12;
/** 贴花离地面的高度（米），避免和地面 z-fighting；坡上会有一部分埋进地里 */
export const TELEGRAPH_LIFT = 0.12;
