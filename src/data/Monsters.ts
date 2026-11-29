/**
 * 全怪物通用的战斗数值：攻击前摇、扑咬判定、受击僵直、击退、死亡溶解、同时追击上限、地面预警圈。任务 1.4 新建。
 * 来源：设计/01-战斗系统.md §6（死亡溶解 0.6 秒）、§7（普通怪预警 0.6 秒、同时追击上限 8 只）；
 * 设计/09-怪物与首领.md §2（冲锋：前摇 0.6 秒）；设计/23-性能预算.md §3（同时追击的怪物 8 只）。
 * 设计没写的数值由 1.4 定，标"1.4 定"，运行验收时按手感调。
 *
 * 各种类的配置（用哪种攻击、投石距离和冷却）在 data/Units.ts 的 UNIT_DEFS 里。
 * 不依赖 Laya（实现计划 §2.1）。
 *
 * 1.10a：加放弃追击（离出生点、徘徊 5 秒、回家回血、够不着放弃后的冷静期）、怪物对象池、受击/前摇的缩放和投石高度、预警圈贴图参数；
 * 同时追击上限和预警圈上限移到 data/Quality.ts（按画质档位取值，设计 23 §3）。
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

// ---- 仇恨与放弃追击（设计 01 §7） ----
// 同时追击主角的怪物上限按画质档位取（data/Quality.ts 的 chasers：高 8 / 中 8 / 低 6）

/** 够不着主角（主角下水、上山，或寻路到不了）时，走到最近处后徘徊这么久放弃追击（秒）。设计 01 §7"徘徊 5 秒后放弃" */
export const LOITER_GIVE_UP = 5;
/** 放弃追击回出生点的途中，每秒回最大生命的这个比例（0~1）。到家时直接回满。1.10a 定：5 秒回满 */
export const RETURN_REGEN_RATE = 0.2;
/** 回家时离出生点这么近（米）就算到家：回满血、恢复按仇恨距离判断。1.10a 定（和闲逛的随机落点相比足够小） */
export const RETURN_ARRIVE = 2;
/** 回家最多走这么久（秒），超过就算到家（回家的路被砍树、建造堵住时不会一直回不去）。1.10a 定 */
export const RETURN_TIMEOUT = 20;
/**
 * 因够不着主角而放弃后（1.10a 复核修改 2）：放弃时主角站在可走的格子上（岛上、寻路范围外）就在这么多秒内
 * 不因仇恨距离重新追（秒）；主角在水里、山上时则一直等到主角回到可走的格子。1.10a 定：约为一次"追过去 + 徘徊 + 回家"的 2 倍
 */
export const UNREACHABLE_REAGGRO_CD = 30;
/**
 * 冷静期里被主角打中，最多重新追这么多次（次）；用完后挨打也不追，直到冷静期结束（主角上岸或倒计时到）。
 * 1.10a 定：被打至少回头一次（不会显得"打不还手"），又不会在主角站在水里连射时无限来回
 */
export const UNREACHABLE_REPROVOKE_MAX = 1;

// ---- 怪物模型对象池（实现计划 §3.1 第 8 条） ----

/** 每种怪物最多保留多少个空闲模型（个），多出来的销毁。1.10a 定：高档活跃上限 60 的一半 */
export const MONSTER_POOL_FREE_MAX = 30;

// ---- 刷怪点复活（设计 09 §6，任务 2.6） ----

/**
 * 刷怪点的怪被杀后多久复活（秒，按游玩时间累计，离线不计；见 game/actors/SpawnTimers.ts）。
 * 设计 09 §6"刷怪点被清空后，现实 5 分钟复活"。每杀一只重新计时，到时间后这个刷怪点被杀的怪全部复活
 */
export const SPAWN_RESPAWN_SECONDS = 300;
/** 存档里剩余时间保留的小数位（10 = 0.1 秒），向上取整，读档后不会提前复活。2.6 定 */
export const SPAWN_SAVE_PRECISION = 10;
/**
 * 存档最多记多少个计时中的刷怪点（个），超过时只存最近击杀的。设计 17 §2 刷怪一项 2 KB：
 * 一条约 40~60 字节（10 字左右的节点名、3~5 只怪），32 条约 1.3~2 KB。2.6 定
 */
export const SPAWN_SAVE_MAX = 32;

// ---- 模型的表现（原 game/actors/Monster.ts 里的字面量，1.10a 移到这里，数值不变） ----

/** 挨打抖动的最大形变（比例）：刚挨打时横向放大、纵向压扁这么多，HIT_SHAKE 秒内回到 1 */
export const HIT_SQUASH = 0.35;
/** 攻击前摇：前这段比例的进度慢慢压扁，之后猛地拉长（0~1） */
export const WINDUP_SQUASH_PART = 0.75;
/** 攻击前摇：压扁到最扁时纵向缩短的比例 */
export const WINDUP_SQUASH = 0.25;
/** 攻击前摇：出手前纵向拉长的比例 */
export const WINDUP_STRETCH = 0.25;
/** 攻击前摇：横向形变 = 纵向形变 × 这个系数（反方向） */
export const WINDUP_WIDTH_K = 0.6;
/** 扔石头的出手高度 = 地面 + 体型 × THROW_HEIGHT_PER_SIZE + THROW_HEIGHT_PAD（米，头顶上方） */
export const THROW_HEIGHT_PER_SIZE = 1.15;
export const THROW_HEIGHT_PAD = 0.2;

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

// 同屏预警圈上限按画质档位取（data/Quality.ts 的 telegraphs：高 16 / 中 12 / 低 8，计划修订 #57）。
// 只有追击中的怪会攻击，投石的预警会持续到落地、可能和下一次前摇重叠，所以按每只 2 个算。超出时新的预警不画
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
/** 预警圈贴图的边长（像素，运行时生成） */
export const TELEGRAPH_TEX_SIZE = 64;
/** 外圈贴图里环的宽度（占半径的比例） */
export const TELEGRAPH_RING_WIDTH = 0.12;
/** 外圈内外边缘的柔化宽度（占环宽的比例） */
export const TELEGRAPH_RING_SOFT = 0.3;
/** 填充圆盘边缘的柔化宽度（占半径的比例） */
export const TELEGRAPH_DISC_SOFT = 0.08;
/** 填充最小时的大小（占半径的比例）：进度 0 时也露出一个小点，提示圈心 */
export const TELEGRAPH_FILL_MIN = 0.08;

// ---- 冲锋（任务 3.15，设计 09 §2"冲锋：直线冲向玩家，前摇 0.6 秒，应对：侧向翻滚"、§3 野猪"冲锋撞树会眩晕 2 秒"） ----
// 流程：主角进入 CHARGE_START_RANGE 开始前摇（锁定朝向和目标点，目标点画预警圈）→ 前摇结束后沿锁定方向直线冲刺，
// 冲刺途中身体碰到主角就命中一次；冲到目标点再往前 CHARGE_OVERSHOOT 米停下，途中撞到不可走的格子就停下并眩晕。
// 设计没写的数值标"3.15 定"，运行验收时按手感调。

/** 冲锋前摇（秒），设计 09 §2 */
export const CHARGE_WINDUP = 0.6;
/** 主角进入这个距离（米）开始冲锋前摇。3.15 定：比扑咬远得多，冲锋是"隔一段距离冲过来" */
export const CHARGE_START_RANGE = 10;
/** 冲刺速度（米/秒）。3.15 定：10 米约 0.6 秒，主角翻滚 6 米 0.35 秒（data/Player），看到前摇后翻得开 */
export const CHARGE_SPEED = 16;
/** 冲过锁定的目标点后再冲多远（米）。3.15 定 */
export const CHARGE_OVERSHOOT = 3;
/** 一次冲刺最远（米）。3.15 定：CHARGE_START_RANGE + CHARGE_OVERSHOOT 再留一点 */
export const CHARGE_MAX_DIST = 14;
/** 冲刺途中主角中心离怪物中心不超过这么远（米）就算撞中。3.15 定：野猪命中半径 0.8 + 主角身体约 0.4 */
export const CHARGE_HIT_RADIUS = 1.2;
/** 冲锋目标点预警圈的半径（米）。3.15 定 */
export const CHARGE_TELE_RADIUS = 1.5;
/** 两次冲锋的间隔（秒，实际按 ATTACK_CD_JITTER 浮动）。3.15 定 */
export const CHARGE_CD = 3.5;
/** 冲刺途中撞到不可走的格子（树、岩石、山体、水边等）后的眩晕（秒），设计 09 §3 野猪"冲锋撞树会眩晕 2 秒" */
export const CHARGE_WALL_STUN = 2;

// ---- 自爆（任务 3.15，设计 09 §2"自爆：追上后自爆，范围伤害；应对：远处击杀"） ----
// 数值和焚枫者召唤的枫叶精（data/Bosses 的 mb_sprites：预警 1 秒、2.8 米起爆、半径 2.5 米）一致，测试核对两边相同

/** 自爆前摇（秒）：和首领召唤物的引爆预警 BOSS_EXPLODE_WINDUP 一样 1 秒 */
export const EXPLODE_WINDUP = 1.0;
/** 主角进入这个距离（米）开始引爆（mb_sprites.explodeTrigger） */
export const EXPLODE_TRIGGER = 2.8;
/** 爆炸半径（米）：前摇结束时主角中心在圈里就受伤（mb_sprites.explodeRadius） */
export const EXPLODE_RADIUS = 2.5;

// ---- 精英（任务 3.15，设计 09 §4、§6；生命 ×4、攻击 ×1.5 在 data/Balance 的 MONSTER_TIERS.elite，经验 ×5 是 ELITE_XP_MUL） ----

/** 普通刷怪点的怪替换成精英的概率，设计 09 §4"普通刷怪点 5% 概率替换成精英" */
export const ELITE_REPLACE_CHANCE = 0.05;
/** 精英替换的随机种子 salt（SEED + 这个数，world/Spawns 的 spawnIsElite） */
export const ELITE_ROLL_SALT = 31501;
/** 精英营地（勾了"精英"的刷怪点）被杀后多久复活（秒，按游玩时间累计），设计 09 §6"精英营地 现实 30 分钟" */
export const ELITE_CAMP_RESPAWN_SECONDS = 1800;
/** 精英的体型倍数（模型、命中半径一起放大）。3.15 定：设计 09 §4 的金色描边、头顶名字没做，先用放大 1.3 倍区分 */
export const ELITE_SIZE_MUL = 1.3;
