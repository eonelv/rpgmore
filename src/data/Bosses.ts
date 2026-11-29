/**
 * 区域首领表和首领战的通用数值（任务 3.6）。
 * 来源：设计/09-怪物与首领.md §5.1（巢穴、阶段、预警、狂暴、失败、首杀、再次挑战）、§5.2（裂风狼王、焚枫者）、§6（区域首领 1 小时复活）；
 * 设计/08-区域设计.md §4、§5（巢穴在风车岗、晚枫亭；首杀奖励风箭、火箭）；设计/04-技能天赋与元素.md §2.3（亲和、弱点）；
 * 设计/02-角色成长与数值.md §3.1（区域首领 = 普通 × 40 生命、× 2 攻击，档次 "areaBoss" 在 data/Balance 的 MONSTER_TIERS）。
 *
 * - 首领本体是一只特殊的怪物（game/actors/Monster），外观、速度、亲和、弱点放在 body（UnitDef 结构）里。
 *   body 不放进 data/Units 的 UNIT_DEFS：那张表会出现在刷怪点的下拉框里，而且 configCheck 要求每个种类都有掉落表，
 *   首领的掉落走来源表（bossFirst / bossRepeat），不走种类表。
 * - body.hpMul、atkMul 都是 1：首领的倍数完全由档次 areaBoss（×40、×2）给出，和设计 02 §3.1 一致。
 * - 标"3.6 定"的数值设计没有写，运行验收时可以按手感调。
 *
 * 纯数据和纯函数，不依赖 Laya（实现计划 §2.1）。
 */
import type { ElementId } from "./Elements";
import type { UnitDef } from "./Units";

// ───────────────────────── 通用规则（设计 09 §5.1） ─────────────────────────

/** 阶段切换的生命比例：第 i 阶段从 BOSS_PHASE_THRESHOLDS[i] × 最大生命开始（100% → 60% → 25%） */
export const BOSS_PHASE_THRESHOLDS: readonly number[] = [1, 0.6, 0.25];
/** 阶段切换时无敌的时长（秒） */
export const BOSS_PHASE_INVULN = 2;
/** 大招预警时长（秒）：技能在地面画出伤害区，这么久之后结算 */
export const BOSS_TELEGRAPH_TIME = 1.0;
/** 战斗超过这么久（秒）开始狂暴：5 分钟 */
export const BOSS_ENRAGE_START = 300;
/** 狂暴后每隔这么久（秒）攻击再加一档 */
export const BOSS_ENRAGE_INTERVAL = 30;
/** 每档狂暴的攻击加成（比例，相加）：第 n 档攻击 × (1 + 0.2n) */
export const BOSS_ENRAGE_STEP = 0.2;
/** 击杀后多久复活（秒，游玩时间）：设计 09 §5.1、§6"现实 1 小时" */
export const BOSS_RESPAWN_SECONDS = 3600;
/** 存档键（core/Save 的 Persistent.saveKey） */
export const BOSS_SAVE_KEY = "bosses";
/** 复活剩余时间的存档精度：存成 1 / 10 秒的整数 */
export const BOSS_SAVE_PRECISION = 10;

/** 巢穴半径的范围（米），设计 09 §5.1"半径 25~40 米"。编辑器组件按它限制 */
export const BOSS_LAIR_RADIUS_MIN = 25;
export const BOSS_LAIR_RADIUS_MAX = 40;
/** 主角离巢穴边缘这么近（米）时生成首领本体（3.6 定） */
export const BOSS_SPAWN_PAD = 40;
/** 主角离巢穴边缘这么远（米）、首领没在战斗时收起本体（3.6 定，大于 BOSS_SPAWN_PAD，避免来回生成） */
export const BOSS_DESPAWN_PAD = 60;
/**
 * 战斗中主角离开巢穴边缘超过这么远（米）算脱战，首领回满血（3.6 定）。
 * 设计里出口是关闭的，正常走不出去；这一条是出口没关好（或被技能推出去）时的兜底，规则同"失败"
 */
export const BOSS_LEAVE_PAD = 10;
/** 没在战斗时首领在巢穴中心附近闲逛的半径（米，3.6 定） */
export const BOSS_WANDER_RADIUS = 3;
/** 首领战同屏预警圈上限（个，首领控制器自己的预警圈池，不占普通怪的名额；3.6 定） */
export const BOSS_TELEGRAPH_MAX = 24;
/** 同时存在的火焰区域上限（个），超过时最早的那个熄灭（3.6 定） */
export const BOSS_FIRE_ZONE_MAX = 6;
/** 一个首领同时存在的召唤物上限（只），召唤技能的 count 不能超过它（3.6 定） */
export const BOSS_MINION_MAX = 6;
/** 召唤物出生在首领周围这么远（米） */
export const BOSS_SUMMON_RING = 4;
/** 全场火焰的第 1 个安全区放在主角朝巢穴中心方向这么远（米）的地方，保证 1 秒预警内跑得到（3.6 的简化，见日志） */
export const BOSS_SAFE_NEAR = 6;
/** 其余安全区放在离巢穴中心 半径 × 这个比例 的圆上 */
export const BOSS_SAFE_RING = 0.5;
/**
 * 首领本体和召唤物的怪物编号从这里开始（MonsterManager 给普通怪从 1 自增，两边不会撞号；
 * 编号用于伤害数字合并、命中反馈、元素状态，3.6 定）
 */
export const BOSS_ID_BASE = 1 << 30;
/** 首领掉落种子的 salt 偏移（加在 SEED + LOOT_SALT 上，和怪物掉落的序列区分开） */
export const BOSS_DROP_SALT = 3601;
/**
 * 放技能、阶段切换时每帧给本体一个这么长的僵直（秒）：本体停下、不开新的普通扑咬（MonsterBrain.stagger 取较长者，不累加）。
 * 只要比一帧长就行（3.6 定）
 */
export const BOSS_HOLD = 0.1;
/** 冲锋（扑咬、旋风冲锋）结算后冲到落点时，在落点前这么远（米）停下（纯表现；伤害在结算那一刻判定，3.6 定） */
export const BOSS_DASH_STOP = 1;
/** 自爆召唤物引爆前的预警（秒）：和大招预警一样 1 秒 */
export const BOSS_EXPLODE_WINDUP = BOSS_TELEGRAPH_TIME;

// ───────────────────────── 表结构 ─────────────────────────

/**
 * 技能种类：
 * - pounce：冲锋扑咬。预警圈画在主角当前位置，结算时首领冲到圈中心，主角在圈里受伤
 * - cyclone：旋风冲锋（裂风狼王 3 阶段的简化）。首领周围一个大圈 + 主角位置一个小圈，结算时两圈都判定，然后冲向小圈
 * - summon：召唤（狼群 / 自爆小怪），没有伤害区，前摇是嚎叫（不画圈）
 * - ignite：点燃地面。预警圈画在主角位置，结算时圈里受伤，并留下一块持续掉血的火焰区域
 * - inferno：全场火焰。整个巢穴画红圈，另画 safeCount 个蓝色安全区；结算时在巢穴里、又不在安全区里的受伤
 */
export type BossSkillKind = "pounce" | "cyclone" | "summon" | "ignite" | "inferno";

/** 召唤物的行为：bite = 普通怪的追击和扑咬（MonsterBrain）；explode = 追上后停下引爆（预警 1 秒，范围伤害，自己死掉） */
export type MinionMode = "bite" | "explode";

/** 一个首领技能 */
export interface BossSkillDef {
    readonly id: string;
    readonly name: string;
    readonly kind: BossSkillKind;
    /** 前摇（秒）：预警圈画出到结算。有伤害区的技能都是 BOSS_TELEGRAPH_TIME */
    readonly windup: number;
    /** 冷却（秒）：结算后多久才能再用 */
    readonly cd: number;
    /** 伤害倍率（× 首领攻击）；召唤为 0 */
    readonly skillMul: number;
    /** 伤害圈半径（米）：pounce / ignite 是主角位置的圈，cyclone 是首领周围的圈 */
    readonly radius: number;
    /** cyclone：冲锋落点圈的半径（米） */
    readonly dashRadius?: number;
    /** summon：召唤的怪物种类（data/Units 的 id，外观和速度用它） */
    readonly minion?: string;
    /** summon：每次召唤几只 */
    readonly count?: number;
    /** summon：召唤物的行为 */
    readonly mode?: MinionMode;
    /** summon：召唤物的生命 / 攻击倍数（相对普通怪标准值）；不填用 minion 种类自己的 hpMul、atkMul */
    readonly minionHpMul?: number;
    readonly minionAtkMul?: number;
    /** explode：离主角这么近（米）开始引爆 */
    readonly explodeTrigger?: number;
    /** explode：爆炸半径（米） */
    readonly explodeRadius?: number;
    /** ignite：火焰区域持续时间（秒） */
    readonly zoneTime?: number;
    /** ignite：火焰区域每跳的间隔（秒） */
    readonly zoneTick?: number;
    /** ignite：火焰区域每跳的伤害倍率（× 首领攻击） */
    readonly zoneTickMul?: number;
    /** inferno：安全区个数 */
    readonly safeCount?: number;
    /** inferno：安全区半径（米） */
    readonly safeRadius?: number;
}

/** 一个阶段：用哪些技能（按顺序轮流，冷却中或用不了的跳过），技能之间隔多久 */
export interface BossPhaseDef {
    /** 技能 id（BossDef.skills 的键），按顺序轮流 */
    readonly skills: readonly string[];
    /** 一个技能结算后到下一个技能开始的最短间隔（秒，3.6 定）。间隔里首领照常追击、普通扑咬 */
    readonly gap: number;
}

/** 首杀奖励：世界能力或元素 id（data/Abilities 的 AbilityId，元素 "wind"、"fire"）。由 3.3 收到 bossKilled 后授予 */
export type BossReward = "wind" | "fire";

/** 一个区域首领 */
export interface BossDef {
    readonly id: string;
    readonly name: string;
    /** 所在区域和小地名（显示和日志用） */
    readonly area: string;
    readonly place: string;
    /** 等级（级） */
    readonly level: number;
    /** 亲和元素（伤害 ×0.5）和弱点元素（伤害 ×1.3），和 body 里的一致 */
    readonly affinity: ElementId;
    readonly weakness: ElementId;
    /** 首杀奖励 */
    readonly reward: BossReward;
    /** 默认巢穴半径（米）；场景里的 BossLair 可以改 */
    readonly lairRadius: number;
    /** 击杀后复活时间（秒，游玩时间） */
    readonly respawn: number;
    /** 本体的种类配置（外观、速度、体型、亲和、弱点；hpMul、atkMul 为 1） */
    readonly body: UnitDef;
    /** 3 个阶段（生命 100%~60%、60%~25%、25% 以下） */
    readonly phases: readonly [BossPhaseDef, BossPhaseDef, BossPhaseDef];
    /** 技能表：id → 技能 */
    readonly skills: Readonly<Record<string, BossSkillDef>>;
}

/** 场景里的一个巢穴（editor/BossLair 的 toInfo 产出，editor/BossCollector 收集） */
export interface BossLairInfo {
    readonly bossId: string;
    /** 巢穴中心（世界坐标，米） */
    readonly x: number;
    readonly z: number;
    /** 巢穴半径（米） */
    readonly radius: number;
}

// ───────────────────────── 首领表（设计 09 §5.2） ─────────────────────────

/**
 * 裂风狼王（长风原风车岗，6 级，亲风弱火，首杀给风箭）。
 * 1 阶段冲锋扑咬；2 阶段召唤 4 只狼；3 阶段"旋风遮挡视野、在旋风中间冲锋"简化为旋风冲锋（首领周围大圈 + 冲向主角），不做遮挡视野
 */
const GALE_WOLF_KING: BossDef = {
    id: "galeWolfKing", name: "裂风狼王", area: "长风原", place: "风车岗",
    level: 6, affinity: "wind", weakness: "fire", reward: "wind",
    lairRadius: 30, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "裂风狼王", color: [0.42, 0.46, 0.55], chaseColor: [0.55, 0.35, 0.7],
        speed: 7, aggro: 30, leash: 60, size: 2.2, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "wind", weakness: "fire",
    },
    phases: [
        { skills: ["wk_pounce"], gap: 3 },
        { skills: ["wk_summon", "wk_pounce"], gap: 3 },
        { skills: ["wk_cyclone", "wk_pounce"], gap: 2.5 },
    ],
    skills: {
        wk_pounce: { id: "wk_pounce", name: "冲锋扑咬", kind: "pounce", windup: BOSS_TELEGRAPH_TIME, cd: 5, skillMul: 1.5, radius: 3 },
        wk_summon: {
            id: "wk_summon", name: "召唤狼群", kind: "summon", windup: BOSS_TELEGRAPH_TIME, cd: 20, skillMul: 0, radius: 0,
            minion: "wolf", count: 4, mode: "bite",
        },
        wk_cyclone: {
            id: "wk_cyclone", name: "旋风冲锋", kind: "cyclone", windup: BOSS_TELEGRAPH_TIME, cd: 7, skillMul: 2, radius: 7, dashRadius: 3,
        },
    },
};

/**
 * 焚枫者（赤枫丘晚枫亭，12 级，亲火弱冰，首杀给火箭）。
 * 点燃地面留下火焰区域；召唤自爆小怪（设计是枫叶精，现在没有这种怪，外观用史莱姆代替，生命 0.5、攻击 2.0 按设计 09 §3 枫叶精的倍数）；
 * 3 阶段全场火焰，只留 3 个安全区
 */
const MAPLE_BURNER: BossDef = {
    id: "mapleBurner", name: "焚枫者", area: "赤枫丘", place: "晚枫亭",
    level: 12, affinity: "fire", weakness: "ice", reward: "fire",
    lairRadius: 30, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "焚枫者", color: [0.75, 0.3, 0.12], chaseColor: [1, 0.45, 0.1],
        speed: 4.5, aggro: 30, leash: 60, size: 2.6, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "fire", weakness: "ice",
    },
    phases: [
        { skills: ["mb_ignite"], gap: 3 },
        { skills: ["mb_sprites", "mb_ignite"], gap: 3 },
        { skills: ["mb_inferno", "mb_ignite", "mb_sprites"], gap: 2.5 },
    ],
    skills: {
        mb_ignite: {
            id: "mb_ignite", name: "点燃地面", kind: "ignite", windup: BOSS_TELEGRAPH_TIME, cd: 4, skillMul: 1.2, radius: 3.5,
            zoneTime: 8, zoneTick: 1, zoneTickMul: 0.25,
        },
        mb_sprites: {
            id: "mb_sprites", name: "召唤枫叶精", kind: "summon", windup: BOSS_TELEGRAPH_TIME, cd: 18, skillMul: 0, radius: 0,
            minion: "mapleSprite", count: 3, mode: "explode", minionHpMul: 0.5, minionAtkMul: 2.0, explodeTrigger: 2.8, explodeRadius: 2.5,
        },
        mb_inferno: {
            id: "mb_inferno", name: "焚天", kind: "inferno", windup: BOSS_TELEGRAPH_TIME, cd: 14, skillMul: 3, radius: 0,
            safeCount: 3, safeRadius: 3.5,
        },
    },
};

/** 首领表，键是首领 id（存在场景的 BossLair 和存档里，不要改名） */
export const BOSSES: Readonly<Record<string, BossDef>> = {
    galeWolfKing: GALE_WOLF_KING,
    mapleBurner: MAPLE_BURNER,
};

/** 按 id 取首领；没有返回 null */
export function bossDef(id: string): BossDef | null {
    return Object.prototype.hasOwnProperty.call(BOSSES, id) ? BOSSES[id] : null;
}

/** 给编辑器属性面板用的下拉选项 */
export const BOSS_ENUM = Object.keys(BOSSES).map(k => ({ name: BOSSES[k].name, value: k }));

/**
 * 狂暴倍数（设计 09 §5.1"战斗超过 5 分钟，首领攻击每 30 秒 +20%"）：
 * 战斗满 300 秒时第 1 档（×1.2），之后每满 30 秒再加一档（330 秒 ×1.4、360 秒 ×1.6…），档位相加不相乘
 */
export function enrageMul(fightTime: number): number {
    if (!(fightTime >= BOSS_ENRAGE_START)) return 1;
    const n = Math.floor((fightTime - BOSS_ENRAGE_START) / BOSS_ENRAGE_INTERVAL) + 1;
    return 1 + BOSS_ENRAGE_STEP * n;
}

/** 首领 id 的整数哈希（掉落种子用；FNV-1a，结果是 32 位无符号整数） */
export function bossKey(id: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}
