/**
 * 全游戏的数值常量和公式。
 * 来源：设计/02-角色成长与数值.md（§2 属性、§3 标准值、§3.1 怪物标准值、§4 伤害、§4.1 等级差、§6 经验、§7 境界、§8 死亡）
 *
 * 规则（实现计划 §2.1、§3.2）：
 * - 只放纯数据和纯函数，不依赖 Laya 运行时，tools/ 直接在 Node 里 import 本文件做测试和数值模拟。
 * - 只能 import core/ 的类型和常量，不能 import world/、game/、ui/。
 * - 改了设计 02 的公式或表格，必须同一次提交改这里（实现计划 §3.2）。
 *
 * 公式由 tools/balanceSim.ts 的副本（0.5 已和设计 02 核对、测试通过）迁移而来，逻辑和数值不变。
 * 阶段 0 游戏逻辑还没有接入这些公式（主角 HP 10、箭伤 1 仍是原代码的值），接入在阶段 1（任务 1.5 等）。
 *
 * 设计 02 §5 的区域等级段属于区域内容，按计划 §2.2 放到 data/Areas.ts（后续任务），这里不放。
 */

// 游戏时间常量的本体在 core/GameClock.ts（core 不能依赖 data，见计划修订 #31），这里重新导出给 tools 和后续玩法代码用
export {
    HOURS_PER_DAY, REAL_SECONDS_PER_DAY, REAL_SECONDS_PER_HOUR, START_HOUR,
    DAWN_START, DAY_START, DUSK_START, NIGHT_START,
    MOON_CYCLE_DAYS, FULL_MOON_PHASE, MOON_CHANGE_HOUR,
} from "../core/GameClock";

// ───────────────────────── §2 属性的基础值和上限 ─────────────────────────

/** 基础暴击率 5%（比例 0~1），设计 02 §2 */
export const BASE_CRIT_RATE = 0.05;
/** 暴击率上限 75%（比例），设计 02 §2 */
export const MAX_CRIT_RATE = 0.75;
/** 基础暴击伤害 150%（暴击系数，倍数），设计 02 §2 */
export const BASE_CRIT_DMG = 1.5;
/** 元素精通：每点 +0.1% 元素伤害和元素状态时长（比例/点），设计 02 §2 */
export const MASTERY_PER_POINT = 0.001;
/** 元素精通加成上限 +100%（比例），设计 02 §2 */
export const MAX_MASTERY_BONUS = 1;
/** 普攻间隔基础 0.5 秒（秒），设计 02 §2；实际间隔 = 0.5 ÷ (1 + 攻速)，设计 01 §2。阶段 0 的射箭节奏仍用 data/Player.ts 的 ATTACK_TIME */
export const BASE_ATTACK_INTERVAL = 0.5;
/** 攻击速度加成上限 +50%（比例），设计 02 §2 */
export const MAX_ATTACK_SPEED_BONUS = 0.5;
/** 移动速度词条加成上限 +20%（比例），设计 02 §2。基础移动速度 14 米/秒见 data/Player.ts 的 PLAYER_SPEED */
export const MAX_MOVE_SPEED_BONUS = 0.2;
/** 灵息（体力条）基础值（点），设计 02 §2、设计 05 */
export const BASE_STAMINA = 100;
/** 冷却缩减上限 40%（比例），设计 02 §2 */
export const MAX_COOLDOWN_REDUCTION = 0.4;

// ───────────────────────── §3 标准值 ─────────────────────────

/** 每级基础属性涨幅（倍数），g(L) = 1.05^(L−1)，设计 02 §3 */
export const LEVEL_GROWTH = 1.05;
/** 1 级基础攻击（点），基础攻击 = 20 × g(L)，设计 02 §3 */
export const BASE_ATK = 20;
/** 1 级基础生命（点），基础生命 = 200 × g(L)，设计 02 §3 */
export const BASE_HP = 200;
/** 每级基础防御（点/级），基础防御 = 18 × L，设计 02 §3 */
export const BASE_DEF_PER_LEVEL = 18;
/** 标准装备（同级蓝装 +5）的攻击倍数，设计 02 §3 */
export const STD_ATK_MUL = 1.6;
/** 标准装备的生命倍数，设计 02 §3 */
export const STD_HP_MUL = 1.5;
/** 标准装备的防御倍数，设计 02 §3 */
export const STD_DEF_MUL = 2;

/** g(L) = 1.05^(L−1)，设计 02 §3 */
export function g(level: number): number {
    return Math.pow(LEVEL_GROWTH, level - 1);
}
/** 基础攻击 = 20 × g(L)，设计 02 §3 */
export function baseAtk(level: number): number {
    return BASE_ATK * g(level);
}
/** 基础生命 = 200 × g(L)，设计 02 §3 */
export function baseHp(level: number): number {
    return BASE_HP * g(level);
}
/** 基础防御 = 18 × L，设计 02 §3 */
export function baseDef(level: number): number {
    return BASE_DEF_PER_LEVEL * level;
}
/** 标准攻击 = 基础攻击 × 1.6，设计 02 §3 */
export function stdAtk(level: number): number {
    return baseAtk(level) * STD_ATK_MUL;
}
/** 标准生命 = 基础生命 × 1.5，设计 02 §3 */
export function stdHp(level: number): number {
    return baseHp(level) * STD_HP_MUL;
}
/** 标准防御 = 基础防御 × 2，设计 02 §3 */
export function stdDef(level: number): number {
    return baseDef(level) * STD_DEF_MUL;
}

// 阶段 1 的 STAGE1_GEAR（主角默认按标准装）和旧装备系数表 GEAR_MUL 已在任务 2.2 删除（计划修订 #82）：
// 主角属性改由 game/combat/Stats 的 recalc 按真实装备汇总。STD_*_MUL 仍用于怪物标准值（§3.1 按标准装校准）。

// ───────────────────────── §3.1 怪物标准值 ─────────────────────────

/**
 * 怪物的暴击率（比例）。设计 02、09 没有写怪物会暴击（暴击来自饰品、词条、天赋，都是玩家侧），
 * 任务 1.1 取 0；以后精英词缀需要暴击时再改设计和这里。
 */
export const MONSTER_CRIT_RATE = 0;
/** 怪物的防御（点）：设计 02 §4.1"怪物没有防御"，玩家打怪不算减伤 */
export const MONSTER_DEF = 0;

/** 普通怪生命 = 4 × 标准攻击(L)（倍数），设计 02 §3.1 */
export const MONSTER_HP_PER_STD_ATK = 4;
/** 普通怪攻击 = 0.086 × 标准生命(L)（倍数），设计 02 §3.1 */
export const MONSTER_ATK_PER_STD_HP = 0.086;

/** 怪物档次倍数（相对普通怪的生命、攻击倍数），设计 02 §3.1 */
export const MONSTER_TIERS = {
    normal: { hp: 1, atk: 1 },
    elite: { hp: 4, atk: 1.5 },
    areaBoss: { hp: 40, atk: 2 },
    /** 域首领、界山守关 */
    domainBoss: { hp: 60, atk: 2.5 },
} as const;
export type MonsterTier = keyof typeof MONSTER_TIERS;

/** 怪物生命（设计 02 §3.1），tier 默认普通怪 */
export function monsterHp(level: number, tier: MonsterTier = "normal"): number {
    return MONSTER_HP_PER_STD_ATK * stdAtk(level) * MONSTER_TIERS[tier].hp;
}
/** 怪物攻击（设计 02 §3.1），tier 默认普通怪 */
export function monsterAtk(level: number, tier: MonsterTier = "normal"): number {
    return MONSTER_ATK_PER_STD_HP * stdHp(level) * MONSTER_TIERS[tier].atk;
}

// ───────────────────────── §4 伤害公式 ─────────────────────────

/** 减伤公式里攻击者等级的系数：减伤 = 防御 / (防御 + 40 × 攻击者等级 + 200)，设计 02 §4 */
export const DR_PER_LEVEL = 40;
/** 减伤公式里的常数项，设计 02 §4 */
export const DR_CONST = 200;
/** 伤害最少 1 点，设计 02 §4 */
export const MIN_DAMAGE = 1;
/** 伤害浮动幅度 ±5%（比例），设计 02 §4 */
export const DAMAGE_VARIANCE = 0.05;

/** 减伤比例 0~1（设计 02 §4）。怪物没有防御，玩家打怪时不用 */
export function damageReduction(defense: number, attackerLevel: number): number {
    return defense / (defense + DR_PER_LEVEL * attackerLevel + DR_CONST);
}

/** 伤害计算的输入（设计 02 §4） */
export interface DamageInput {
    /** 攻击者攻击 */
    atk: number;
    /** 技能倍率，普攻 1 */
    skillMul?: number;
    /** 增伤合计（相加），例如 0.3 表示 +30% */
    bonus?: number;
    /** 暴击系数：暴击时为暴击伤害（如 1.5），否则 1 */
    crit?: number;
    /** 元素系数，无元素 1 */
    element?: number;
    /** 等级差系数 */
    levelFactor?: number;
    /** 目标减伤比例，0~1 */
    reduction?: number;
    /** 浮动系数 0.95~1.05，由调用方随机（伤害浮动属于纯表现，计划 §3.1）；默认 1（不浮动） */
    variance?: number;
}

/**
 * 伤害公式（设计 02 §4），返回未取整的伤害，最少 1：
 * 攻击 × 技能倍率 × (1 + 增伤合计) × 暴击系数 × 元素系数 × 等级差系数 × (1 − 减伤) × 浮动
 */
export function damage(i: DamageInput): number {
    const v =
        i.atk *
        (i.skillMul ?? 1) *
        (1 + (i.bonus ?? 0)) *
        (i.crit ?? 1) *
        (i.element ?? 1) *
        (i.levelFactor ?? 1) *
        (1 - (i.reduction ?? 0)) *
        (i.variance ?? 1);
    return Math.max(MIN_DAMAGE, v);
}

// ───────────────────────── §4.1 等级差系数 ─────────────────────────
// d = 怪物等级 − 玩家等级，玩家打怪和怪打玩家两列共用同一个 d（设计 02 §4.1，计划修订 #11）

/** 玩家打高级怪：每级 −7%（比例/级），设计 02 §4.1 */
export const LF_PLAYER_HIT_DOWN_PER_LEVEL = 0.07;
/** 玩家打高级怪的系数下限，设计 02 §4.1 */
export const LF_PLAYER_HIT_MIN = 0.3;
/** 玩家打低级怪：每级 +3%（比例/级），设计 02 §4.1 */
export const LF_PLAYER_HIT_UP_PER_LEVEL = 0.03;
/** 玩家打低级怪的系数上限，设计 02 §4.1 */
export const LF_PLAYER_HIT_MAX = 1.5;
/** 高级怪打玩家：每级 +6%（比例/级），设计 02 §4.1 */
export const LF_MONSTER_HIT_UP_PER_LEVEL = 0.06;
/** 高级怪打玩家的系数上限，设计 02 §4.1 */
export const LF_MONSTER_HIT_MAX = 2.0;
/** 低级怪打玩家：每级 −5%（比例/级），设计 02 §4.1 */
export const LF_MONSTER_HIT_DOWN_PER_LEVEL = 0.05;
/** 低级怪打玩家的系数下限，设计 02 §4.1 */
export const LF_MONSTER_HIT_MIN = 0.3;

/**
 * 玩家打怪的等级差系数（设计 02 §4.1）。
 * d = 怪物等级 − 玩家等级。d>0：max(0.3, 1−0.07d)；d<0：min(1.5, 1+0.03|d|)；d=0：1。
 */
export function levelFactorPlayerHit(d: number): number {
    if (d > 0) return Math.max(LF_PLAYER_HIT_MIN, 1 - LF_PLAYER_HIT_DOWN_PER_LEVEL * d);
    if (d < 0) return Math.min(LF_PLAYER_HIT_MAX, 1 + LF_PLAYER_HIT_UP_PER_LEVEL * -d);
    return 1;
}

/**
 * 怪打玩家的等级差系数（设计 02 §4.1）。
 * d 同样是"怪物等级 − 玩家等级"。d>0：min(2.0, 1+0.06d)；d<0：max(0.3, 1−0.05|d|)；d=0：1。
 */
export function levelFactorMonsterHit(d: number): number {
    if (d > 0) return Math.min(LF_MONSTER_HIT_MAX, 1 + LF_MONSTER_HIT_UP_PER_LEVEL * d);
    if (d < 0) return Math.max(LF_MONSTER_HIT_MIN, 1 - LF_MONSTER_HIT_DOWN_PER_LEVEL * -d);
    return 1;
}

// ───────────────────────── §6 经验 ─────────────────────────

/** 满级（级），设计 02 §6、设计 00 §6.3 */
export const MAX_LEVEL = 60;
/** 升级经验基数：升到 L+1 所需 = 100 × 1.09^(L−1)，设计 02 §6.1 */
export const XP_BASE = 100;
/** 经验每级涨幅（倍数），设计 02 §6.1、§6.2 */
export const XP_GROWTH = 1.09;
/** 普通怪经验基数：普通怪经验 = 4 × 1.09^(L−1)，L 为怪物等级，设计 02 §6.2 */
export const MONSTER_XP_BASE = 4;
/** 精英经验 = 普通 × 5，设计 02 §6.2 */
export const ELITE_XP_MUL = 5;
/** 区域首领首次击杀经验 = 升级所需(L) × 1.5，设计 02 §6.2 */
export const AREA_BOSS_FIRST_XP_MUL = 1.5;
/** 区域首领再次击杀经验 = 首次 × 0.2，设计 02 §6.2 */
export const AREA_BOSS_REPEAT_XP_MUL = 0.2;
/** 点亮小地名经验 = 升级所需(区域等级) × 0.5，每个小地名一次，设计 02 §6.2 */
export const PLACE_XP_MUL = 0.5;
/** 首次到达锁点经验 = 升级所需(区域等级) × 0.3，设计 02 §6.2 */
export const LOCK_SPOT_XP_MUL = 0.3;
/** 主线任务经验 = 升级所需(L) × 0.8~1.5（具体值由任务表给），设计 02 §6.2 */
export const MAIN_QUEST_XP_MUL = { min: 0.8, max: 1.5 } as const;
/** 支线、悬赏经验 = 升级所需(L) × 0.2~0.5，设计 02 §6.2 */
export const SIDE_QUEST_XP_MUL = { min: 0.2, max: 0.5 } as const;
/** 经验来源目标比例：怪物 40%（任务 35%、探索 25%），设计 02 §6.2 */
export const MONSTER_XP_SHARE = 0.4;
/** 经验递减从玩家高出 5 级开始（d = 玩家等级 − 怪物等级 ≥ 5），设计 02 §6.2 */
export const XP_DECAY_START = 5;
/** 经验递减：每多 1 级 −15%（比例/级），系数 = 1 − 0.15 × (d − 4)，设计 02 §6.2 */
export const XP_DECAY_PER_LEVEL = 0.15;
/** 经验递减公式里的偏移 4（d − 4），设计 02 §6.2 */
export const XP_DECAY_OFFSET = 4;
/** 经验递减的下限 10%（比例），设计 02 §6.2 */
export const XP_DECAY_MIN = 0.1;

/** 升到 L+1 级所需经验（设计 02 §6.1），四舍五入成整数：经验全部是整数 */
export function xpToNext(level: number): number {
    return Math.round(XP_BASE * Math.pow(XP_GROWTH, level - 1));
}
/** 从 from 级升到 to 级的总经验（设计 02 §6.1） */
export function totalXp(from: number, to: number): number {
    let s = 0;
    for (let l = from; l < to; l++) s += xpToNext(l);
    return s;
}
/** 区域首领首杀经验 = 升级所需(首领等级) × 1.5（比例），设计 02 §6.2 */
export const BOSS_FIRST_XP_MUL = 1.5;
/** 再次击杀首领的经验 = 首杀 × 0.2（比例），设计 02 §6.2 */
export const BOSS_REPEAT_XP_MUL = 0.2;
/** 区域首领经验（设计 02 §6.2）：level 为首领等级，first = 本存档第一次击杀。不做等级差递减（设计只对普通怪写了递减） */
export function bossXp(level: number, first: boolean): number {
    const x = xpToNext(level) * BOSS_FIRST_XP_MUL;
    return Math.round(first ? x : x * BOSS_REPEAT_XP_MUL);
}
/** 点亮小地名的经验 = 升级所需(区域等级) × 0.5（设计 02 §6.2，任务 3.9）。level 为小地名所在位置的区域等级 */
export function placeXp(areaLevel: number): number {
    return Math.round(xpToNext(areaLevel) * PLACE_XP_MUL);
}
/** 首次到达锁点的经验 = 升级所需(区域等级) × 0.3（设计 02 §6.2，任务 3.9）。level 为锁点所在位置的区域等级 */
export function lockSpotXp(areaLevel: number): number {
    return Math.round(xpToNext(areaLevel) * LOCK_SPOT_XP_MUL);
}
/** 普通怪经验（设计 02 §6.2），L 为怪物等级；不含档次倍数和递减。四舍五入成整数 */
export function monsterXp(level: number): number {
    return Math.round(MONSTER_XP_BASE * Math.pow(XP_GROWTH, level - 1));
}

/**
 * 经验递减系数（设计 02 §6.2）。d = 玩家等级 − 怪物等级（注意和 §4.1 的 d 方向相反，这是设计原文）；
 * d ≥ 5 时 max(0.1, 1 − 0.15 × (d − 4))，否则 1。满级后按怪物等级和 60 比较（设计 02 §7），调用方传 60 即可。
 */
export function xpDecay(playerLevel: number, monsterLevel: number): number {
    const d = playerLevel - monsterLevel;
    if (d >= XP_DECAY_START) return Math.max(XP_DECAY_MIN, 1 - XP_DECAY_PER_LEVEL * (d - XP_DECAY_OFFSET));
    return 1;
}

// ───────────────────────── §7 满级后：境界 ─────────────────────────

/** 每级境界所需经验（固定），设计 02 §7 */
export const REALM_XP = 14800;
/** 每级境界的基础攻击和基础生命加成 +0.5%（比例/级），设计 02 §7 */
export const REALM_BONUS_PER_LEVEL = 0.005;
/** 境界上限（级），设计 02 §7 */
export const MAX_REALM = 200;
/** 外圈单元每往外一层怪物等级 +6（级/层），设计 02 §5、§7 */
export const OUTER_LEVEL_PER_TIER = 6;

/** 境界给基础攻击和基础生命的倍数 1 + 0.5% × 境界（境界超出上限按上限算），设计 02 §7 */
export function realmMul(realm: number): number {
    return 1 + REALM_BONUS_PER_LEVEL * Math.min(MAX_REALM, Math.max(0, realm));
}
/** 外圈第 t 层（t 从 1 开始）的起始怪物等级 = 60 + 6 × (t − 1)，设计 02 §5 */
export function outerTierLevel(t: number): number {
    return MAX_LEVEL + OUTER_LEVEL_PER_TIER * (t - 1);
}

// ───────────────────────── §8 死亡 ─────────────────────────

/** 死亡时失去身上金币的比例 10%（仓库里的不受影响），设计 02 §8 */
export const DEATH_GOLD_LOSS = 0.1;
/** 死亡地点"遗落标记"的保留时长（秒，10 分钟），设计 02 §8 */
export const DEATH_MARKER_SECONDS = 10 * 60;
/** 主角走到遗落标记这个距离内（米，水平距离）自动拾回金币。设计 02 §8 只写"跑回去拾取"，3 米和掉落物的拾取半径（data/Drops 的 PICKUP_RADIUS）一致（任务 1.7） */
export const DEATH_MARKER_PICKUP_RADIUS = 3;

/** 死亡失去的金币（向下取整，保证不会扣成负数），设计 02 §8 */
export function deathGoldLoss(gold: number): number {
    return Math.floor(Math.max(0, gold) * DEATH_GOLD_LOSS);
}

// ───────────────────────── 存档节奏 ─────────────────────────

/**
 * 自动保存的间隔（毫秒，60 秒），设计 17 §4"自动：每 60 秒"；原 game/SaveManager.ts 的 AUTOSAVE_MS。
 * 存档相关只有下面三个常量，仍放在这里，不单独建 data/Save.ts（2.4 决定：新文件还要等 IDE 生成 .meta，三个常量不值得拆）。
 */
export const AUTOSAVE_MS = 60 * 1000;
/**
 * 保存请求的节流间隔（毫秒，1 秒）：距上次保存不到 1 秒的请求合并成一次，在满 1 秒时补存（任务 2.4）。
 * 页面隐藏（pagehide、visibilitychange）不节流，立即保存，因为页面可能马上被关掉
 */
export const SAVE_THROTTLE_MS = 1000;
/** 单槽存档大小的警告线（字节，200 KB），设计 23 §6"本地存档 ≤ 200 KB / 槽"。按 JSON 序列化后的 UTF-8 字节数算 */
export const SAVE_SIZE_WARN_BYTES = 200 * 1024;
