/**
 * 符文表（任务 5.6b）。
 * 来源：设计/04-技能天赋与元素.md §3.4（每个技能 3 种符文，共 36 种；符文来源分布；"符文对应的技能解锁等级 ≤ 来源的区域等级"），
 * 设计/08-区域设计.md §4–§14（区域等级段、首领、聚落、界山守关首领），设计/09-怪物与首领.md §4（精英）。
 *
 * - 符文的名字和效果按设计 04 §3.4 原文转写；效果里设计写了的数（20°、+50%、×3、+20%、2 秒、6 支 90%、1 秒、2 秒 50%、
 *   半径 3 米 ×2、12 米、8 米、1 秒 60%、2 个 30%、300%、6 米 2 个、1 层、5 灵息、×0.7、30°、×3、+40%、6 米、30 米、2 秒）照抄；
 *   设计没写、实现需要的标"5.6b 定"。
 * - 每个符文挂一个来源（RuneSource），按设计 04 §3.4 的来源分布：中间区域锁点 3、中间区域首领首杀 9、中间区域精英 9、
 *   四域首领首杀 8（每个 2）、四域聚落声望商店 4、界山守关首领 3。阶段 5 拿不到的（落日原以后、四域、界山）照表录入。
 * - 只放数据和查表函数，不依赖 Laya。符文的获得、装备、存档在 game/combat/Runes.ts；效果在 game/combat/Skills.ts 的读取点。
 */
import type { SkillId } from "./Skills";

/** 符文来源的种类（设计 04 §3.4"符文来源分布"表的 6 行） */
export type RuneSourceKind =
    /** 中间区域锁点奖励（赤枫丘、明月湖、迷雾林各 1 个"技能符文"） */
    | "lockSpot"
    /** 中间区域首领首杀（每个首领 1 个，固定） */
    | "boss"
    /** 中间区域精英（按技能解锁等级对应的区域掉落，5% 概率） */
    | "elite"
    /** 四域首领首杀（每个 2 个） */
    | "domainBoss"
    /** 四域聚落声望商店（每域 1 个） */
    | "domainShop"
    /** 界山守关首领（每个 1 个） */
    | "gateBoss";

/** 一个符文的来源 */
export interface RuneSource {
    readonly kind: RuneSourceKind;
    /** 区域名（设计 08 的区域标题，例如"赤枫丘"、"北域"、"界山"） */
    readonly area: string;
    /**
     * 来源的区域等级（设计 08：首领取首领等级；精英、锁点取区域等级段的上限；四域首领 52、四域聚落 52（四域等级段上限）、界山守关 60）。
     * 规则（设计 04 §3.4）：符文对应技能的解锁等级 ≤ 这个等级
     */
    readonly level: number;
    /**
     * 引用：boss = 首领 id（data/Bosses 已有的用同一个 id；落日原以后的首领还没有数据，先起 id）；
     * lockSpot = data/Explore 的 SPOT_REWARDS 键或锁点说明；elite = 区域名；domainShop = 聚落名；domainBoss / gateBoss = 首领 id
     */
    readonly ref: string;
    /** 面板显示的出处（例如"首领首杀：焚枫者（赤枫丘）"） */
    readonly label: string;
}

/** 一个符文（设计 04 §3.4 一格） */
export interface RuneDef {
    /** 符文 id：技能 id + "_" + 英文名，全局唯一 */
    readonly id: string;
    /** 属于哪个技能 */
    readonly skill: SkillId;
    /** 设计表里的列：A、B、C */
    readonly col: "A" | "B" | "C";
    /** 显示名（设计原文，冒号前） */
    readonly name: string;
    /** 效果（设计原文，冒号后） */
    readonly desc: string;
    /** 图标名（5.19 出的 assets/gen/icons/rune/，FGUI Skill 包里同名） */
    readonly icon: string;
    /** 来源 */
    readonly source: RuneSource;
}

// ───────── 来源（设计 08 的首领和区域等级） ─────────

/** 中间区域精英掉落符文的概率（设计 04 §3.4"5% 概率"） */
export const RUNE_ELITE_DROP_CHANCE = 0.05;

/** 符文系统的存档键（core/Save 的 Persistent.saveKey） */
export const RUNE_SAVE_KEY = "runes";

const boss = (area: string, level: number, ref: string, name: string): RuneSource =>
    ({ kind: "boss", area, level, ref, label: `首领首杀：${name}（${area}）` });
const elite = (area: string, level: number): RuneSource =>
    ({ kind: "elite", area, level, ref: area, label: `${area}精英掉落（5%）` });
const lock = (area: string, level: number, ref: string, place: string): RuneSource =>
    ({ kind: "lockSpot", area, level, ref, label: `锁点奖励：${place}（${area}）` });
const domainBoss = (area: string, ref: string, name: string): RuneSource =>
    ({ kind: "domainBoss", area, level: 52, ref, label: `域首领首杀：${name}（${area}）` });
const domainShop = (area: string, town: string): RuneSource =>
    ({ kind: "domainShop", area, level: 52, ref: town, label: `${town}声望商店（${area}）` });
const gateBoss = (ref: string, name: string): RuneSource =>
    ({ kind: "gateBoss", area: "界山", level: 60, ref, label: `守关首领：${name}（界山）` });

/**
 * 36 个符文（设计 04 §3.4，按技能顺序，每个技能 A、B、C）。
 * 来源的分配（5.6b 定，规则"技能解锁等级 ≤ 区域等级"，同时尽量让主题对上）见 docs/进度/5.6b.md 的表
 */
export const RUNES: readonly RuneDef[] = [
    // 散射（1 级）
    { id: "scatter_focus", skill: "scatter", col: "A", name: "聚焦", desc: "扇形改为 20°，每支 +50%", icon: "icon_rune_scatter_a",
        source: boss("长风原", 6, "galeWolfKing", "裂风狼王") },
    { id: "scatter_boomerang", skill: "scatter", col: "B", name: "回旋", desc: "箭飞到尽头后飞回", icon: "icon_rune_scatter_b",
        source: elite("长风原", 6) },
    { id: "scatter_elements", skill: "scatter", col: "C", name: "元素散射", desc: "5 支箭依次为不同元素", icon: "icon_rune_scatter_c",
        source: boss("赤枫丘", 12, "mapleBurner", "焚枫者") },
    // 后跃射击（5 级）
    { id: "backleap_mine", skill: "backleap", col: "A", name: "地雷", desc: "起跳处留下爆炸陷阱", icon: "icon_rune_backleap_a",
        source: elite("赤枫丘", 12) },
    { id: "backleap_doubleJump", skill: "backleap", col: "B", name: "二段跳", desc: "可以连用两次", icon: "icon_rune_backleap_b",
        source: lock("赤枫丘", 12, "skillRune", "斜阳岭悬崖洞") },
    { id: "backleap_smoke", skill: "backleap", col: "C", name: "迷雾", desc: "落地处生成遮挡视线的烟雾", icon: "icon_rune_backleap_c",
        source: lock("迷雾林", 20, "skillRune_fog", "林中断崖的对岸") },
    // 穿云箭（10 级）
    { id: "pierce_wide", skill: "pierce", col: "A", name: "贯日", desc: "宽度 ×3", icon: "icon_rune_pierce_a",
        source: lock("明月湖", 16, "skillRune_lake", "望月台下的瀑布后") },
    { id: "pierce_charge", skill: "pierce", col: "B", name: "蓄能", desc: "每穿透 1 个目标伤害 +20%", icon: "icon_rune_pierce_b",
        source: boss("落日原", 30, "beaconGeneral", "烽火将军") },
    { id: "pierce_sky", skill: "pierce", col: "C", name: "天穹", desc: "改为向上射，2 秒后落下一道巨箭", icon: "icon_rune_pierce_c",
        source: domainBoss("西域", "sandTombKeeper", "黄沙守陵者") },
    // 绊索陷阱（15 级）
    { id: "trap_chain", skill: "trap", col: "A", name: "连锁", desc: "陷阱之间连线，碰到连线也触发", icon: "icon_rune_tripwire_a",
        source: elite("明月湖", 16) },
    { id: "trap_iceCage", skill: "trap", col: "B", name: "冰牢", desc: "触发后冻结区域", icon: "icon_rune_tripwire_b",
        source: boss("明月湖", 16, "coldPoolDragon", "寒潭蛟") },
    { id: "trap_lure", skill: "trap", col: "C", name: "诱饵", desc: "陷阱吸引附近怪物", icon: "icon_rune_tripwire_c",
        source: boss("迷雾林", 20, "vineMother", "古藤之母") },
    // 追魂箭（20 级）
    { id: "homing_pack", skill: "homing", col: "A", name: "群狼", desc: "改为 6 支，每支 90%", icon: "icon_rune_homing_a",
        source: elite("迷雾林", 20) },
    { id: "homing_pin", skill: "homing", col: "B", name: "钉魂", desc: "命中后目标被钉住 1 秒", icon: "icon_rune_homing_b",
        source: elite("栖霞谷", 24) },
    { id: "homing_echo", skill: "homing", col: "C", name: "回响", desc: "每支命中后在 2 秒后再造成一次 50% 伤害", icon: "icon_rune_homing_c",
        source: boss("栖霞谷", 24, "mirrorGuest", "镜中客") },
    // 箭雨（25 级）
    { id: "rain_follow", skill: "rain", col: "A", name: "移动箭雨", desc: "跟随玩家", icon: "icon_rune_arrowRain_a",
        source: elite("苍龙岭", 28) },
    { id: "rain_focus", skill: "rain", col: "B", name: "集中", desc: "半径 3 米，伤害 ×2", icon: "icon_rune_arrowRain_b",
        source: boss("苍龙岭", 28, "thunderRoc", "雷翼苍鹏") },
    { id: "rain_cloud", skill: "rain", col: "C", name: "元素云", desc: "箭雨落地时触发一次当前元素的反应", icon: "icon_rune_arrowRain_c",
        source: domainBoss("东域", "canglan", "沧澜") },
    // 震地箭（30 级）
    { id: "quake_fissure", skill: "quake", col: "A", name: "地裂", desc: "击飞改为沿直线 12 米的地裂", icon: "icon_rune_quake_a",
        source: elite("落日原", 30) },
    { id: "quake_gravity", skill: "quake", col: "B", name: "引力", desc: "改为把 8 米内敌人拉向落点", icon: "icon_rune_quake_b",
        source: boss("乱石林", 34, "bellGolem", "钟魂石巨") },
    { id: "quake_aftershock", skill: "quake", col: "C", name: "余震", desc: "1 秒后再震一次，伤害 60%", icon: "icon_rune_quake_c",
        source: elite("乱石林", 34) },
    // 影分身（35 级）
    { id: "decoy_twin", skill: "decoy", col: "A", name: "双影", desc: "2 个分身，各 30% 伤害", icon: "icon_rune_shadow_a",
        source: elite("落星泽", 38) },
    { id: "decoy_swap", skill: "decoy", col: "B", name: "换位", desc: "再按一次技能键与分身换位", icon: "icon_rune_shadow_b",
        source: boss("落星泽", 38, "fallenStarHusk", "坠星之骸") },
    { id: "decoy_blast", skill: "decoy", col: "C", name: "爆影", desc: "分身消失时爆炸，300%", icon: "icon_rune_shadow_c",
        source: domainBoss("南域", "venomQueen", "万毒之后") },
    // 元素爆发（40 级）
    { id: "burst_chain", skill: "burst", col: "A", name: "链爆", desc: "引爆后状态传到 6 米内 2 个目标", icon: "icon_rune_elemBurst_a",
        source: domainBoss("北域", "frostOverlord", "玄冰霸主") },
    { id: "burst_keep", skill: "burst", col: "B", name: "保留", desc: "引爆后保留 1 层状态", icon: "icon_rune_elemBurst_b",
        source: domainShop("北域", "雪狐营地") },
    { id: "burst_drain", skill: "burst", col: "C", name: "汲取", desc: "每引爆 1 层回 5 灵息", icon: "icon_rune_elemBurst_c",
        source: domainBoss("南域", "venomQueen", "万毒之后") },
    // 连珠箭（45 级）
    { id: "barrage_move", skill: "barrage", col: "A", name: "移动连射", desc: "射击时可以移动，速度 ×0.7", icon: "icon_rune_barrage_a",
        source: domainShop("东域", "潮音港") },
    { id: "barrage_spread", skill: "barrage", col: "B", name: "散连", desc: "每箭在扇形 30° 内随机方向", icon: "icon_rune_barrage_b",
        source: domainShop("南域", "藤桥寨") },
    { id: "barrage_finale", skill: "barrage", col: "C", name: "收束", desc: "最后一箭伤害 ×3", icon: "icon_rune_barrage_c",
        source: domainBoss("北域", "frostOverlord", "玄冰霸主") },
    // 风行（50 级）
    { id: "windwalk_gale", skill: "windwalk", col: "A", name: "疾风", desc: "持续期间普攻攻速 +40%", icon: "icon_rune_windWalk_a",
        source: domainShop("西域", "月泉绿洲") },
    { id: "windwalk_wall", skill: "windwalk", col: "B", name: "风墙", desc: "起步处留下一道 6 米风墙，击退穿过的敌人", icon: "icon_rune_windWalk_b",
        source: domainBoss("西域", "sandTombKeeper", "黄沙守陵者") },
    { id: "windwalk_ride", skill: "windwalk", col: "C", name: "乘风", desc: "持续期间滑翔不耗灵息", icon: "icon_rune_windWalk_c",
        source: domainBoss("东域", "canglan", "沧澜") },
    // 鹰眼（55 级）
    { id: "eagleEye_throat", skill: "eagleEye", col: "A", name: "锁喉", desc: "持续期间首次命中必定冻结/燃烧/感电/风蚀（按当前元素）", icon: "icon_rune_eagleEye_a",
        source: gateBoss("gateNorth", "镇岳") },
    { id: "eagleEye_insight", skill: "eagleEye", col: "B", name: "洞察", desc: "显示 30 米内所有隐身怪和隐藏宝箱", icon: "icon_rune_eagleEye_b",
        source: gateBoss("gateEast", "潮帝") },
    { id: "eagleEye_hunt", skill: "eagleEye", col: "C", name: "猎杀", desc: "持续期间击杀会刷新鹰眼持续时间 2 秒", icon: "icon_rune_eagleEye_c",
        source: gateBoss("gateSouth", "蛊神") },
];

// ───────── 效果参数（设计原文的数；"5.6b 定"的是设计没写、实现需要的） ─────────

/** 聚焦：扇形总角度（度） */
export const RUNE_FOCUS_SPREAD = 20;
/** 聚焦：每支箭倍率乘数（"每支 +50%" 按 ×1.5，80% → 120%） */
export const RUNE_FOCUS_MUL = 1.5;
/** 回旋：飞回的箭的倍率乘数（和去程一样。5.6b 定） */
export const RUNE_BOOMERANG_MUL = 1;
/** 元素散射：5 支箭依次用的元素（从当前元素开始轮流；设计 04 §2 的四种元素） */
export const RUNE_SCATTER_ELEMENTS: readonly string[] = ["wind", "fire", "ice", "thunder"];

/** 地雷：爆炸倍率（和后跃射击的一箭一样 200%。5.6b 定） */
export const RUNE_MINE_MUL = 2;
/** 地雷：怪物进入这个距离（米，加怪物命中半径）就爆炸。5.6b 定（和绊索陷阱的触发距离一样） */
export const RUNE_MINE_TRIGGER = 1.5;
/** 地雷：爆炸半径（米）。5.6b 定 */
export const RUNE_MINE_RADIUS = 3;
/** 地雷：多久没触发就消失（秒）。5.6b 定 */
export const RUNE_MINE_LIFETIME = 20;
/** 地雷：最多同时几颗（多的替换最早的）。5.6b 定 */
export const RUNE_MINE_MAX = 3;
/** 二段跳：第一次释放后多少秒内可以再放一次（不进冷却；过了这个时间或放完第二次才开始冷却）。5.6b 定 */
export const RUNE_DOUBLE_JUMP_WINDOW = 3;
/** 迷雾：烟雾半径（米）。5.6b 定 */
export const RUNE_SMOKE_RADIUS = 4;
/** 迷雾：烟雾持续时间（秒）。5.6b 定 */
export const RUNE_SMOKE_DURATION = 5;

/** 贯日：命中判定宽度乘数（设计"宽度 ×3"，按目标命中半径 ×3） */
export const RUNE_WIDE_SCALE = 3;
/** 蓄能：每穿透 1 个目标伤害 +20%（按基础倍率累加：第 n 个目标 × (1 + 0.2 × (n − 1))） */
export const RUNE_CHARGE_PER_PIERCE = 0.2;
/** 天穹：巨箭落下的延迟（秒） */
export const RUNE_SKY_DELAY = 2;
/** 天穹：巨箭落地的伤害半径（米）。5.6b 定 */
export const RUNE_SKY_RADIUS = 3;
/** 天穹：向上射的表现箭和巨箭落下的高度（米）。5.6b 定 */
export const RUNE_SKY_HEIGHT = 20;

/** 冰牢：触发时用的元素和叠层（叠满 = 冻结，冻结时长、首领减速按 data/Elements 的 ice.full） */
export const RUNE_ICE_CAGE_ELEMENT = "ice";
export const RUNE_ICE_CAGE_STACKS = 3;
/** 诱饵：陷阱吸引怪物的半径（米）。5.6b 定 */
export const RUNE_LURE_RADIUS = 10;

/** 群狼：支数和每支倍率 */
export const RUNE_PACK_ARROWS = 6;
export const RUNE_PACK_MUL = 0.9;
/** 钉魂：钉住（定身）秒数 */
export const RUNE_PIN_TIME = 1;
/** 回响：延迟（秒）和倍率乘数 */
export const RUNE_ECHO_DELAY = 2;
export const RUNE_ECHO_MUL = 0.5;
/** 回响：同时等待中的回响最多几个（预分配，多的丢掉。5.6b 定） */
export const RUNE_ECHO_MAX = 24;

/** 集中：半径（米）和伤害乘数 */
export const RUNE_RAIN_FOCUS_RADIUS = 3;
export const RUNE_RAIN_FOCUS_MUL = 2;
/** 元素云：第一波按叠满（3 层）给当前元素，触发反应或叠满状态（5.6b 定的解读） */
export const RUNE_CLOUD_STACKS = 3;

/** 地裂：长度（米） */
export const RUNE_FISSURE_LENGTH = 12;
/** 地裂：半宽（米，加怪物命中半径）。5.6b 定 */
export const RUNE_FISSURE_HALF_WIDTH = 1.5;
/** 引力：拉人半径（米） */
export const RUNE_GRAVITY_RADIUS = 8;
/** 余震：延迟（秒）和倍率乘数 */
export const RUNE_AFTERSHOCK_DELAY = 1;
export const RUNE_AFTERSHOCK_MUL = 0.6;

/** 双影：分身个数和每个的模仿倍率 */
export const RUNE_TWIN_COUNT = 2;
export const RUNE_TWIN_MIMIC = 0.3;
/** 双影：第二个分身离主角多远（米，向主角右侧）。5.6b 定 */
export const RUNE_TWIN_OFFSET = 2;
/** 换位：冲到分身位置用时（秒，期间无敌）。5.6b 定 */
export const RUNE_SWAP_TIME = 0.15;
/** 爆影：爆炸倍率 */
export const RUNE_BLAST_MUL = 3;
/** 爆影：爆炸半径（米）。5.6b 定 */
export const RUNE_BLAST_RADIUS = 4;

/** 链爆：传播半径（米）和目标数 */
export const RUNE_CHAIN_RADIUS = 6;
export const RUNE_CHAIN_COUNT = 2;
/** 保留：引爆后保留几层 */
export const RUNE_KEEP_STACKS = 1;
/** 汲取：每引爆 1 层回多少灵息 */
export const RUNE_DRAIN_STAMINA = 5;

/** 移动连射：射击时的移速倍数 */
export const RUNE_BARRAGE_MOVE_MUL = 0.7;
/** 散连：扇形总角度（度） */
export const RUNE_BARRAGE_SPREAD = 30;
/** 收束：最后一箭的伤害乘数 */
export const RUNE_FINALE_MUL = 3;

/** 疾风：普攻攻速加成（比例） */
export const RUNE_GALE_ATTACK_SPEED = 0.4;
/** 风墙：长度（米） */
export const RUNE_WALL_LENGTH = 6;
/** 风墙：半厚度（米，加怪物命中半径）。5.6b 定 */
export const RUNE_WALL_HALF_THICK = 1;
/** 风墙：击退距离（米）。5.6b 定 */
export const RUNE_WALL_KNOCK = 4;
/** 风墙：一道风墙最多记几只已经击退过的怪（预分配；同一只怪一道墙只推一次）。5.6b 定 */
export const RUNE_WALL_MAX_HITS = 32;

/** 洞察：显示隐身怪和隐藏宝箱的半径（米） */
export const RUNE_INSIGHT_RADIUS = 30;
/** 猎杀：每次击杀给鹰眼加多少秒（不超过鹰眼的总时长。上限是 5.6b 定） */
export const RUNE_HUNT_EXTEND = 2;

// ───────── 查表 ─────────

/** 按 id 查符文；没有返回 undefined */
export function runeDef(id: string | null | undefined): RuneDef | undefined {
    if (!id) return undefined;
    for (const r of RUNES) if (r.id === id) return r;
    return undefined;
}

/** 这个技能的 3 个符文（按 A、B、C） */
export function runesOf(skill: string): RuneDef[] {
    return RUNES.filter(r => r.skill === skill);
}

/** 这个首领（中间区域首领、域首领、守关首领）首杀给的符文 */
export function runesFromBoss(bossId: string): RuneDef[] {
    return RUNES.filter(r => (r.source.kind === "boss" || r.source.kind === "domainBoss" || r.source.kind === "gateBoss") && r.source.ref === bossId);
}

/** 这个区域的精英可能掉的符文（中间区域，设计 04 §3.4） */
export function runesFromElite(area: string): RuneDef[] {
    return RUNES.filter(r => r.source.kind === "elite" && r.source.area === area);
}
