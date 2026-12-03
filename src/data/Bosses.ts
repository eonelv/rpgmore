/**
 * 区域首领表和首领战的通用数值（任务 3.6；5.9 加寒潭蛟、古藤之母、镜中客、雷翼苍鹏）。
 * 来源：设计/09-怪物与首领.md §5.1（巢穴、阶段、预警、狂暴、失败、首杀、再次挑战）、§5.2（出生单元首领）、§6（区域首领 1 小时复活）；
 * 设计/08-区域设计.md §4、§5（巢穴在风车岗、晚枫亭；首杀奖励风箭、火箭）、§6–§9（湖心岛、千年树、听泉潭、断云崖；
 * 首杀奖励冰箭、攀爬、灵视、雷箭）；设计/04-技能天赋与元素.md §2.3（亲和、弱点）；
 * 设计/02-角色成长与数值.md §3.1（区域首领 = 普通 × 40 生命、× 2 攻击，档次 "areaBoss" 在 data/Balance 的 MONSTER_TIERS）。
 *
 * - 首领本体是一只特殊的怪物（game/actors/Monster），外观、速度、亲和、弱点放在 body（UnitDef 结构）里。
 *   body 不放进 data/Units 的 UNIT_DEFS：那张表会出现在刷怪点的下拉框里，而且 configCheck 要求每个种类都有掉落表，
 *   首领的掉落走来源表（bossFirst / bossRepeat），不走种类表。
 * - body.hpMul、atkMul 都是 1：首领的倍数完全由档次 areaBoss（×40、×2）给出，和设计 02 §3.1 一致。
 * - 标"3.6 定""5.9 定"的数值设计没有写，运行验收时可以按手感调。
 * - 5.9 的四个首领的特殊机制（潜水、藤蔓墙、镜像、空中盘旋等）在 game/actors/bosses/，技能种类见 BossSkillKind。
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

// ───────────────────────── 5.9 首领机制的通用数值 ─────────────────────────

/** 雷翼苍鹏雷暴天的攻击倍数（设计 09 §5.2"雷暴时伤害 +50%"） */
export const BOSS_STORM_ATK_MUL = 1.5;
/** 镜中客灵符的灵视时长（秒，设计 09 §5.2、08 §8"30 秒灵视"） */
export const BOSS_TALISMAN_SECONDS = 30;
/** 主角走到灵符这么近（米）就捡起（5.9 定） */
export const BOSS_TALISMAN_PICKUP = 1.5;
/** 灵符在地上的蓝色标记半径（米，5.9 定） */
export const BOSS_TALISMAN_MARKER = 1;
/** 镜像槽位数（只），等于镜中客的镜像个数（设计 09 §5.2"分 3 个镜像"），技能的 count 不能超过它 */
export const BOSS_DECOY_MAX = 3;
/**
 * 首领机制的蓝色标记（灵符、避雷石）从第几个安全区标记开始编号：0~3 留给全场火焰的安全区（Encounter.safe 最多 4 个），
 * 两者不会互相覆盖（5.9 定）
 */
export const BOSS_MARKER_BASE = 4;
/** 首领机制随机序列（镜像站位、落雷散布）的种子偏移：SeededRng(SEED + BOSS_MECH_SALT, bossKey(id))（5.9 定） */
export const BOSS_MECH_SALT = 5901;
/** 雷翼苍鹏盘旋的高度（米，离地；5.9 定）。盘旋时打不着 */
export const ROC_FLY_HEIGHT = 12;
/** 雷翼苍鹏盘旋的圆的半径（× 巢穴半径，圆心是巢穴中心；5.9 定） */
export const ROC_CIRCLE_RING = 0.5;
/** 雷翼苍鹏盘旋的角速度（弧度/秒；5.9 定） */
export const ROC_CIRCLE_SPEED = 0.5;
/** 雷翼苍鹏起飞时高度上升的速度（米/秒；纯表现，5.9 定） */
export const ROC_CLIMB_SPEED = 12;

// ───────────────────────── 表结构 ─────────────────────────

/**
 * 技能种类：
 * - pounce：冲锋扑咬。预警圈画在主角当前位置，结算时首领冲到圈中心，主角在圈里受伤
 * - cyclone：旋风冲锋（裂风狼王 3 阶段的简化）。首领周围一个大圈 + 主角位置一个小圈，结算时两圈都判定，然后冲向小圈
 * - summon：召唤（狼群 / 自爆小怪），没有伤害区，前摇是嚎叫（不画圈）
 * - ignite：点燃地面。预警圈画在主角位置，结算时圈里受伤，并留下一块持续掉血的火焰区域
 * - inferno：全场火焰。整个巢穴画红圈，另画 safeCount 个蓝色安全区；结算时在巢穴里、又不在安全区里的受伤
 *
 * 5.9 新增（由 game/actors/bosses/ 的首领机制处理，BossController 转交）：
 * - breath：寒潭蛟探头喷冰息。浮出水面，从本体朝主角画 count 个圈（一条线），结算时主角在任一圈里受伤；之后露头 exposeTime 秒
 * - freezeLake：寒潭蛟冻湖。整个巢穴画圈，结算时把巢穴里的水冻成冰（组装根做），holdTime 秒后画圈打碎，站在冰上的受 shatterMul
 * - grab：古藤之母藤蔓抓人。主角位置画圈，结算时圈里受伤并被定身 rootTime 秒（翻滚挣脱），定身期间每 squeezeTick 秒受 squeezeMul
 * - vineWall：古藤之母藤蔓墙。从巢穴中心向外画 count 道墙（一串圈），结算时圈里受伤、墙变成藤蔓墙格子（火箭烧开），wallTime 秒后收回
 * - mirror：镜中客分身。结算时本体和 count 个镜像站到一圈上（本体位置随机），打镜像反伤；镜像 mirrorTime 秒后消失，打中本体时全碎
 * - dive：雷翼苍鹏俯冲。主角位置画圈，前摇期间从空中扑下（可以打），结算时圈里受伤，落地 groundTime 秒（可以打）后飞起
 * - lightning：雷翼苍鹏落雷。主角位置画圈（雷暴天 stormCount 个），主角站在避雷石旁时落雷改打首领
 */
export type BossSkillKind = "pounce" | "cyclone" | "summon" | "ignite" | "inferno"
    | "breath" | "freezeLake" | "grab" | "vineWall" | "mirror" | "dive" | "lightning";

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
    /** summon：每次召唤几只；5.9 的 breath：冰息的圈数，vineWall：墙的道数，mirror：镜像个数，lightning：平时落雷的个数 */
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

    // --- 5.9 新技能的参数（只有对应种类读） ---

    /** breath：相邻两个圈的间距（米，第 1 个圈在本体前方这么远）；vineWall：墙上相邻两个预警圈的间距（米） */
    readonly spacing?: number;
    /** breath：喷完之后露在水面上的时间（秒，可以打） */
    readonly exposeTime?: number;
    /** freezeLake：冰面保持多久后打碎（秒） */
    readonly holdTime?: number;
    /** freezeLake：打碎时站在冰上的伤害倍率（× 首领攻击） */
    readonly shatterMul?: number;
    /** grab：定身时长（秒） */
    readonly rootTime?: number;
    /** grab：定身期间绞杀的间隔（秒） */
    readonly squeezeTick?: number;
    /** grab：每次绞杀的伤害倍率（× 首领攻击） */
    readonly squeezeMul?: number;
    /** vineWall：墙保持多久（秒，没被烧掉的到时收回） */
    readonly wallTime?: number;
    /** vineWall：墙从离中心这么远（米）开始，一直到巢穴边缘 */
    readonly wallInner?: number;
    /** vineWall：主角身边这么近（米）的格子不长墙（不把主角关在墙里） */
    readonly clearRadius?: number;
    /** mirror：镜像存在多久（秒） */
    readonly mirrorTime?: number;
    /** mirror：本体和镜像站的圆的半径（米，圆心是分身时本体的位置） */
    readonly ring?: number;
    /** mirror：打中镜像一次，主角受到的反伤倍率（× 首领攻击） */
    readonly reflectMul?: number;
    /** mirror：镜像扑咬的伤害倍率（× 首领攻击） */
    readonly biteMul?: number;
    /** dive：落地后停留多久（秒，可以打） */
    readonly groundTime?: number;
    /** lightning：雷暴天落雷的个数（第 1 个在主角位置，其余散在周围） */
    readonly stormCount?: number;
    /** lightning：其余落雷离主角多远（米） */
    readonly scatter?: number;
}

/** 一个阶段：用哪些技能（按顺序轮流，冷却中或用不了的跳过），技能之间隔多久 */
export interface BossPhaseDef {
    /** 技能 id（BossDef.skills 的键），按顺序轮流 */
    readonly skills: readonly string[];
    /** 一个技能结算后到下一个技能开始的最短间隔（秒，3.6 定）。间隔里首领照常追击、普通扑咬 */
    readonly gap: number;
}

/**
 * 首杀奖励：世界能力或元素 id（data/Abilities 的 AbilityId）。由 3.3 收到 bossKilled 后授予（Game.ts 查 BOSSES[id].reward）。
 * 5.9 加冰箭 ice、攀爬 climb、灵视 spiritSight、雷箭 thunder（设计 08 §6–§9）
 */
export type BossReward = "wind" | "fire" | "ice" | "climb" | "spiritSight" | "thunder";

/** 避雷石（5.9，雷翼苍鹏"站到避雷石旁能把落雷引到它身上"） */
export interface BossStonesDef {
    /** 个数 */
    readonly count: number;
    /** 所在圆的半径（× 巢穴半径，圆心是巢穴中心），均匀分布，起始角度是 BossLairInfo.stoneAngle */
    readonly ring: number;
    /** 主角离石头这么近（米）算"站在旁边" */
    readonly radius: number;
    /** 引过去的落雷扣首领最大生命的比例（不受亲和影响；仍受阶段阈值限制） */
    readonly dmgFrac: number;
    /** 被引雷打中后落地多久（秒，可以打） */
    readonly stun: number;
}

/** 一个区域首领 */
export interface BossDef {
    readonly id: string;
    readonly name: string;
    /** 所在区域和小地名（显示和日志用） */
    readonly area: string;
    readonly place: string;
    /** 等级（级） */
    readonly level: number;
    /** 亲和元素（伤害 ×0.5）和弱点元素（伤害 ×1.3），和 body 里的一致。没有亲和为 "none"（古藤之母） */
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
    /** 避雷石（5.9，雷翼苍鹏）。位置见 lairStones */
    readonly stones?: BossStonesDef;
}

/** 场景里的一个巢穴（editor/BossLair 的 toInfo 产出，editor/BossCollector 收集） */
export interface BossLairInfo {
    readonly bossId: string;
    /** 巢穴中心（世界坐标，米） */
    readonly x: number;
    readonly z: number;
    /** 巢穴半径（米） */
    readonly radius: number;
    /** 避雷石所在圆的起始角度（度，5.9；0 = 正东 +X，逆时针）。不填按 0。只有带 stones 的首领用 */
    readonly stoneAngle?: number;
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

// ───────────────────────── 5.9：明月湖、迷雾林、栖霞谷、苍龙岭 ─────────────────────────
// 数值出处：等级、亲和、弱点、奖励、机制来自设计 09 §5.2 表和 08 §6–§9；"3 个镜像""30 秒灵视""雷暴 +50%"是设计原文；
// 其余（技能倍率、半径、冷却、时长、速度、体型、巢穴半径）设计没写，都是"5.9 定"，见 docs/进度/5.9.md。
// 首领 id 和 data/Quests（BOSS_COLD_POOL_DRAGON 等）、data/Talents（TREE_UNLOCK）里已经用的一致。

/**
 * 寒潭蛟（明月湖湖心岛，16 级，亲冰弱雷，首杀给冰箭）。
 * 平时潜在水里（无敌、看不见，跟着主角游）；放冰息时探头，喷完露在水面上 exposeTime 秒，只有这段时间能打。
 * 2 阶段起会冻湖：巢穴里的水冻成冰（冻着的时候它也被冰封在水面上，可以打），holdTime 秒后打碎，站在冰上的受伤落水。
 * 3 阶段冰息变长（寒潮）
 */
const COLD_POOL_DRAGON: BossDef = {
    id: "coldPoolDragon", name: "寒潭蛟", area: "明月湖", place: "湖心岛",
    level: 16, affinity: "ice", weakness: "thunder", reward: "ice",
    lairRadius: 35, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "寒潭蛟", color: [0.3, 0.5, 0.7], chaseColor: [0.55, 0.85, 1],
        speed: 6, aggro: 35, leash: 70, size: 2.8, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: [], throwRange: 10, throwCd: 3, affinity: "ice", weakness: "thunder", canSwim: true,
    },
    phases: [
        { skills: ["cd_breath"], gap: 8 },
        { skills: ["cd_breath", "cd_freeze"], gap: 7 },
        { skills: ["cd_torrent", "cd_freeze"], gap: 6 },
    ],
    skills: {
        cd_breath: {
            id: "cd_breath", name: "冰息", kind: "breath", windup: BOSS_TELEGRAPH_TIME, cd: 0, skillMul: 1.6, radius: 2.5,
            count: 4, spacing: 3, exposeTime: 4,
        },
        cd_freeze: {
            id: "cd_freeze", name: "冰封湖面", kind: "freezeLake", windup: BOSS_TELEGRAPH_TIME, cd: 24, skillMul: 0, radius: 0,
            holdTime: 6, shatterMul: 2.2,
        },
        cd_torrent: {
            id: "cd_torrent", name: "寒潮", kind: "breath", windup: BOSS_TELEGRAPH_TIME, cd: 0, skillMul: 1.8, radius: 3,
            count: 5, spacing: 3.5, exposeTime: 3,
        },
    },
};

/**
 * 古藤之母（迷雾林千年树，20 级，无亲和弱火，首杀给攀爬）。
 * 扎根不动（速度 0，靠近了照样扑咬）；藤蔓抓人（定身，翻滚挣脱，没挣脱时每秒绞一下）；
 * 2 阶段起召唤藤蔓墙切割场地（藤蔓墙格子，火箭烧开）、召唤雾狼
 */
const VINE_MOTHER: BossDef = {
    id: "vineMother", name: "古藤之母", area: "迷雾林", place: "千年树",
    level: 20, affinity: "none", weakness: "fire", reward: "climb",
    lairRadius: 30, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "古藤之母", color: [0.3, 0.42, 0.2], chaseColor: [0.45, 0.65, 0.25],
        speed: 0, aggro: 35, leash: 60, size: 3.4, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: ["bite"], throwRange: 10, throwCd: 3, weakness: "fire",
    },
    phases: [
        { skills: ["vm_grab"], gap: 3 },
        { skills: ["vm_wall", "vm_grab", "vm_wolves"], gap: 3 },
        { skills: ["vm_wolves", "vm_wall", "vm_grab"], gap: 2 },
    ],
    skills: {
        vm_grab: {
            id: "vm_grab", name: "藤蔓缠身", kind: "grab", windup: BOSS_TELEGRAPH_TIME, cd: 5, skillMul: 0.8, radius: 2.5,
            rootTime: 3, squeezeTick: 1, squeezeMul: 0.3,
        },
        vm_wall: {
            id: "vm_wall", name: "藤蔓墙", kind: "vineWall", windup: BOSS_TELEGRAPH_TIME, cd: 20, skillMul: 1, radius: 1.5,
            count: 2, spacing: 4, wallTime: 25, wallInner: 5, clearRadius: 2,
        },
        vm_wolves: {
            id: "vm_wolves", name: "召唤雾狼", kind: "summon", windup: BOSS_TELEGRAPH_TIME, cd: 25, skillMul: 0, radius: 0,
            minion: "mistWolf", count: 3, mode: "bite",
        },
    },
};

/**
 * 镜中客（栖霞谷听泉潭，24 级，亲风弱雷，首杀给灵视）。
 * 分身：本体和 3 个镜像站到一圈上（本体在哪个位置随机）。打镜像会反伤、镜像碎掉；打中本体时镜像全碎。
 * 每次分身掉一张灵符（地上的蓝圈），捡起后 30 秒灵视，灵视下镜像看不见。3 阶段多一招镜中风暴
 */
const MIRROR_GUEST: BossDef = {
    id: "mirrorGuest", name: "镜中客", area: "栖霞谷", place: "听泉潭",
    level: 24, affinity: "wind", weakness: "thunder", reward: "spiritSight",
    lairRadius: 30, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "镜中客", color: [0.7, 0.72, 0.85], chaseColor: [0.85, 0.75, 1],
        speed: 6.5, aggro: 30, leash: 60, size: 2, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "wind", weakness: "thunder",
    },
    phases: [
        { skills: ["mg_split", "mg_slash"], gap: 3 },
        { skills: ["mg_split", "mg_gust", "mg_slash"], gap: 3 },
        { skills: ["mg_split", "mg_storm", "mg_gust", "mg_slash"], gap: 2 },
    ],
    skills: {
        mg_split: {
            id: "mg_split", name: "镜花水月", kind: "mirror", windup: BOSS_TELEGRAPH_TIME, cd: 25, skillMul: 0, radius: 0,
            count: 3, mirrorTime: 20, ring: 8, reflectMul: 0.6, biteMul: 0.5,
        },
        mg_slash: { id: "mg_slash", name: "风刃", kind: "pounce", windup: BOSS_TELEGRAPH_TIME, cd: 5, skillMul: 1.4, radius: 3 },
        mg_gust: {
            id: "mg_gust", name: "回风", kind: "cyclone", windup: BOSS_TELEGRAPH_TIME, cd: 9, skillMul: 1.8, radius: 6, dashRadius: 3,
        },
        mg_storm: {
            id: "mg_storm", name: "镜中风暴", kind: "cyclone", windup: BOSS_TELEGRAPH_TIME, cd: 14, skillMul: 2.2, radius: 9, dashRadius: 3,
        },
    },
};

/**
 * 雷翼苍鹏（苍龙岭断云崖，28 级，亲雷弱冰，首杀给雷箭）。
 * 在巢穴上空盘旋（打不着）；俯冲的前摇和落地后的 groundTime 秒可以打。雷暴天攻击 ×1.5（BOSS_STORM_ATK_MUL）。
 * 落雷：主角站在避雷石旁（stones.radius 米内）时，打向主角的落雷改打它（扣最大生命的 stones.dmgFrac，落地 stones.stun 秒）
 */
const THUNDER_ROC: BossDef = {
    id: "thunderRoc", name: "雷翼苍鹏", area: "苍龙岭", place: "断云崖",
    level: 28, affinity: "thunder", weakness: "ice", reward: "thunder",
    lairRadius: 35, respawn: BOSS_RESPAWN_SECONDS,
    body: {
        name: "雷翼苍鹏", color: [0.35, 0.38, 0.5], chaseColor: [0.6, 0.65, 1],
        speed: 8, aggro: 40, leash: 70, size: 2.6, hpMul: 1, atkMul: 1, xpMul: 1,
        attacks: [], throwRange: 10, throwCd: 3, affinity: "thunder", weakness: "ice",
    },
    phases: [
        { skills: ["rc_dive"], gap: 3 },
        { skills: ["rc_bolt", "rc_dive"], gap: 3 },
        { skills: ["rc_storm", "rc_dive", "rc_bolt"], gap: 2.5 },
    ],
    skills: {
        rc_dive: { id: "rc_dive", name: "俯冲", kind: "dive", windup: BOSS_TELEGRAPH_TIME, cd: 5, skillMul: 1.6, radius: 3.5, groundTime: 3 },
        rc_bolt: {
            id: "rc_bolt", name: "落雷", kind: "lightning", windup: BOSS_TELEGRAPH_TIME, cd: 8, skillMul: 1.2, radius: 3,
            count: 1, stormCount: 3, scatter: 6,
        },
        rc_storm: {
            id: "rc_storm", name: "雷霆万钧", kind: "lightning", windup: BOSS_TELEGRAPH_TIME, cd: 12, skillMul: 1.4, radius: 3,
            count: 3, stormCount: 5, scatter: 7,
        },
    },
    stones: { count: 3, ring: 0.7, radius: 4, dmgFrac: 0.04, stun: 4 },
};

/** 首领表，键是首领 id（存在场景的 BossLair 和存档里，不要改名） */
export const BOSSES: Readonly<Record<string, BossDef>> = {
    galeWolfKing: GALE_WOLF_KING,
    mapleBurner: MAPLE_BURNER,
    coldPoolDragon: COLD_POOL_DRAGON,
    vineMother: VINE_MOTHER,
    mirrorGuest: MIRROR_GUEST,
    thunderRoc: THUNDER_ROC,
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

/**
 * 避雷石的位置（5.9）：写进 out 的前 n 项（out 要预先放好对象），返回 n。没有 stones 的首领返回 0。
 * 均匀分布在巢穴中心、半径 lair.radius × stones.ring 的圆上，第 1 块在 stoneAngle 度（0 = +X，逆时针转向 +Z）
 */
export function lairStones(def: BossDef, lair: BossLairInfo, out: { x: number; z: number }[]): number {
    const st = def.stones;
    if (!st) return 0;
    const n = Math.min(st.count, out.length);
    const r = lair.radius * st.ring;
    const a0 = (lair.stoneAngle ?? 0) * Math.PI / 180;
    for (let i = 0; i < n; i++) {
        const a = a0 + Math.PI * 2 * i / st.count;
        out[i].x = lair.x + Math.cos(a) * r;
        out[i].z = lair.z + Math.sin(a) * r;
    }
    return n;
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
