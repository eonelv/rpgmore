/**
 * 世界改动的数值：过期时间、存档的时间精度、过期检查的频率和每次上限、格子改动的动作表、临时改动（冻水）的计时。
 * 来源：设计/17-存档与服务器.md §2（世界改动"带时间戳的项过期后丢弃"，2~20 KB）、§2.1、§8；
 * 设计/05-世界能力.md §4.1（冰面持续 20 秒）、§4.5（击碎岩石）、§4.8（烧掉的灌木 30 分钟长回、藤蔓墙不长回）、§7（格子改动通用化）。
 * 任务 2.5 定过期规则（写进设计 17 §2.1）；任务 3.2 加动作表和临时改动计时。
 *
 * 时间单位：都是 GameClock.seconds 的秒（现实秒，游戏 1 小时 = 60 秒，1 天 = 1440 秒，见 core/GameClock）。
 * 过期用游戏时间判断，不用 Date.now（计划修订 #83）。休息跳过时间（GameClock.skipTo）也会让树长回来。
 *
 * 任务 3.3 加锁点和锁点印章的参数（设计 05 §5）。
 *
 * 不依赖 Laya；只 import core/ 和 data/（实现计划 §2.1）。
 */
import { AbilityId } from "./Abilities";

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
    /**
     * 0 = Cell.Grass 草地：砍掉的灌木、烧掉的灌木（Bush → Grass）过 1 个游戏日（现实 24 分钟）长回来。
     * 设计 05 §4.8 写的是"被烧掉的灌木在现实时间 30 分钟后重新长出来"，2.5 定的砍掉的灌木是 1 个游戏日
     * （现实 24 分钟）。两者都是"灌木 → 草地"，存档里记的是改动后的类型、不记原因（17 §2.1 的表按改动查），
     * 区分不开，所以烧和砍用同一个过期时间：1 个游戏日。理由见 docs/进度/3.2.md"设计决定"。
     */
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

// ───────── 格子改动的动作表（任务 3.2，设计 05 §7：chopResult 扩展成通用的格子改动） ─────────

/**
 * 格子改动的动作。
 * - chop 砍：玩家走到树、灌木旁边砍（game/world/ChopController）
 * - burn 烧：火箭（设计 05 §4.8）
 * - freeze 冻：冰箭把水面冻成冰面（设计 05 §4.1）
 * - smash 破：破岩击碎带裂纹的岩石（设计 05 §4.5）
 * - melt 融：冰面融化（冰箭的冰面到期，或火箭融化冰墙；3.2 只做冰面）
 */
export type CellAction = "chop" | "burn" | "freeze" | "smash" | "melt";

/**
 * 动作的结果：改成什么格子、算不算临时改动。
 * temp = true 的不写进存档（设计 05 §7"冻水是临时改动，不存档"），到期后恢复成改动前的格子。
 */
export interface CellActionResult {
    /** 改动后的格子类型（WorldConfig 的 Cell 编号） */
    readonly to: number;
    /** 临时改动：不写进 WorldEdits，按帧计时，到期恢复 */
    readonly temp: boolean;
}

/**
 * 动作 → 结果表：外层键是动作，内层键是**改动前的格子类型**（Cell 编号），查不到 = 这个动作对这种格子无效。
 * 编号写字面量（Cell 在 world/，data/ 不能反向依赖 world/，实现计划 §2.1）：
 * 4 = Water 水，6 = Tree 树，7 = Bush 灌木，10 = Ice 冰面，12 = CrackedRock 可破岩石，13 = VineWall 藤蔓墙，14 = Thicket 密灌木（3.3）；
 * 结果：0 = Grass 草地，8 = Stump 树桩，10 = Ice 冰面，11 = Rubble 碎石。
 *
 * 设计 05 §4.8 的"枯木"、"冰墙"现在没有对应的格子类型（世界生成不产生，也没有人用），不在表里；
 * 加了格子类型之后在这里加一行即可，不用改逻辑代码。
 */
export const CELL_ACTIONS: Readonly<Record<CellAction, Readonly<Record<number, CellActionResult>>>> = {
    /** 砍：树 → 树桩（可走，3 个游戏日长回），灌木 → 草地（1 个游戏日长回）。原来的 chopResult */
    chop: {
        6: { to: 8, temp: false },
        7: { to: 0, temp: false },
    },
    /**
     * 烧：灌木 → 草地（和砍一样，1 个游戏日长回，见 EDIT_EXPIRE_SECONDS 的注释）；藤蔓墙 → 草地，永久。
     *
     * 藤蔓墙不长回（设计 05 §4.8，3.2 已知问题 1，任务 3.3 选方案 b）：过期表按改动后的类型查，烧掉的藤蔓墙和
     * 烧掉的灌木都是草地，区分不开，所以 game/world/CellActions 烧藤蔓墙后调 WorldEdits.markPermanent，
     * 给这个格子加永久标记（写进存档），过期检查跳过它。哪些"改动前的类型"要加永久标记见 PERMANENT_FROM。
     * 不选方案 a（新的"烧痕地"格子类型）的理由见 docs/进度/3.3.md。
     * 密灌木（14，3.3 的灌木圈印章）烧掉也是草地，和灌木一样 30 分钟长回（CellActions 补 extendLife），不能砍。
     */
    burn: {
        7: { to: 0, temp: false },
        13: { to: 0, temp: false },
        14: { to: 0, temp: false },
    },
    /** 冻：水 → 冰面，临时（设计 05 §7"冻水是临时改动，不存档"） */
    freeze: {
        4: { to: 10, temp: true },
    },
    /** 破：可破岩石 → 碎石，永久（设计 05 §4.5"击碎记录写进世界改动存档，和砍树一样"） */
    smash: {
        12: { to: 11, temp: false },
    },
    /** 融：冰面 → 水。冰面本身是临时改动，融化就是把临时改动去掉，结果不另外记 */
    melt: {
        10: { to: 4, temp: false },
    },
};

/**
 * 永久改动的来源（任务 3.3）：动作 → 改动前的格子类型列表。这些格子被这个动作改了以后永久保留，
 * 不按 EDIT_EXPIRE_SECONDS 长回（WorldEdits.markPermanent，写进存档）。
 * 13 = VineWall 藤蔓墙：设计 05 §4.8"被烧掉的灌木会……重新长出来（藤蔓墙不会）"。
 * 破岩（12 → 11 碎石）不用列：碎石本来就不在过期表里，是永久的。
 */
export const PERMANENT_FROM: Readonly<Partial<Record<CellAction, readonly number[]>>> = {
    burn: [13],
};

/**
 * 每个动作要哪项能力才能做（任务 3.3，tools/lockAudit 判断"带着这些能力能不能打开这个格子"用）。
 * null = 不要能力，谁都能做：砍（树、灌木）、融（冰面自己会化）。
 * 烧 = 火箭（设计 05 §4.8），冻 = 冰箭（§4.1），破 = 破岩（§4.5）。
 */
/**
 * 元素箭落点作用到格子的半径（米，批次 C 接线）。冰 6 米是设计 05 §4.1；火、破岩设计没写范围，接线定：
 * 火烧落点 1.5 米（射中一段墙烧开一个口子，不会把整片灌木点光），满蓄破岩 1 米（只碎射中的那块）
 */
export const ARROW_BURN_RADIUS = 1.5;
export const ARROW_FREEZE_RADIUS = 6;
export const ARROW_SMASH_RADIUS = 1;

export const CELL_ACTION_NEEDS: Readonly<Record<CellAction, AbilityId | null>> = {
    chop: null,
    burn: "fire",
    freeze: "ice",
    smash: "breakRock",
    melt: null,
};

/**
 * 临时冰面的持续时间（现实秒，按帧 dt 累计，不用 Date.now，计划修订 #83）。
 * 设计 05 §4.1："冰箭把一片水面冻成 6 米半径的冰面，持续 20 秒（雪天 40 秒）"。
 * 雪天加倍由调用方决定（3.4 元素系统知道天气），这里只给基础值；半径也由调用方决定（3.2 只改单格）。
 * 读档、刷新后临时改动消失（不在存档里），所以这里的计时不需要跨存档。
 */
export const ICE_SECONDS = 20;

/**
 * 烧掉的灌木长回的时间（游戏时间秒，GameClock.seconds）。设计 05 §4.8："被烧掉的灌木会在现实时间 30 分钟后重新长出来"。
 * 现实 30 分钟 = 1800 游戏时钟秒（GameClock 的秒就是现实秒，1 游戏日 = 1440 秒 = 现实 24 分钟）。
 * 选游戏时间而不是累计游玩时间：WorldEdits 的过期整套按 GameClock.seconds 算（存档里已有，休息跳过时间也算），
 * 另起一套累计游玩时间要再存一份并和现有过期规则对齐，代价大、收益小。
 * 过期表按"改动后的类型"查（灌木和被烧的灌木都变成草地，1440 秒），所以烧的额外时间（这个值减 1440）由
 * WorldEdits.extendLife 按格子记在内存里，不写存档：读档后按 1440 秒算，最多早 6 分钟长回。
 */
export const BURN_REGROW_SECONDS = 1800;

// ───────── 锁点和锁点印章（任务 3.3，设计 05 §5） ─────────

/** 锁点种类（设计 05 §5.1 的 kind） */
export type LockSpotKind = "chest" | "shrine" | "lore" | "rare" | "boss" | "portal";

/** 锁点种类和显示名（编辑器下拉、configCheck 用），顺序同设计 05 §5.1 */
export const LOCK_SPOT_KINDS: readonly { readonly id: LockSpotKind; readonly name: string }[] = [
    { id: "chest", name: "宝箱" },
    { id: "shrine", name: "神龛" },
    { id: "lore", name: "剧情碎片" },
    { id: "rare", name: "稀有素材" },
    { id: "boss", name: "首领" },
    { id: "portal", name: "传送门" },
];

/**
 * 锁点印章的类型（设计 05 §5.2）。none = 天然的锁（湖心岛、山顶台地），不改地形。
 * 山体台地（"高出周围 ≥ 8 米，四周坡度不可行走"）要改地形高度，阶段 3 不做，见 docs/进度/3.3.md。
 */
export type LockStampKind = "none" | "moat" | "bush" | "crackedRock" | "vineWall";
/** 会改地形的印章类型 */
export type LockStampShape = Exclude<LockStampKind, "none">;

/** 印章类型和显示名（编辑器下拉用） */
export const LOCK_STAMP_KINDS: readonly { readonly id: LockStampKind; readonly name: string }[] = [
    { id: "none", name: "无（天然的锁）" },
    { id: "moat", name: "水（护城河）" },
    { id: "bush", name: "灌木圈" },
    { id: "crackedRock", name: "裂岩墙" },
    { id: "vineWall", name: "藤蔓墙" },
];

/**
 * 印章环的最小厚度（格子数，1 格 = 2 米），设计 05 §5.2 的表：
 * - 水（护城河）宽 ≥ 5 格（10 米）：翻滚 6 米、灵鹿跳 4 米
 * - 灌木圈厚 ≥ 3 格（6 米）：灵鹿能跳 1 格灌木
 * - 裂岩墙厚 ≥ 2 格
 * - 藤蔓墙：表里没有，按"墙"和裂岩墙一样取 2 格（3.3 定，见 docs/进度/3.3.md）
 * 编辑器里填的厚度小于这个值时按这个值算（world/LockStamps 的 stampThickness）。
 */
export const LOCK_STAMP_MIN_CELLS: Readonly<Record<LockStampShape, number>> = {
    moat: 5,
    bush: 3,
    crackedRock: 2,
    vineWall: 2,
};

/**
 * 印章环铺的格子类型（Cell 编号写字面量，理由同 CELL_ACTIONS）：
 * 4 = Water 水，14 = Thicket 密灌木，12 = CrackedRock 可破岩石，13 = VineWall 藤蔓墙。
 * 灌木圈用密灌木而不是普通灌木（7）：普通灌木不要能力就能砍掉，锁不住（见 WorldConfig 的 Cell.Thicket）。
 */
export const LOCK_STAMP_CELL: Readonly<Record<LockStampShape, number>> = {
    moat: 4,
    bush: 14,
    crackedRock: 12,
    vineWall: 13,
};

/**
 * 每种印章由哪项能力打开（设计 05 §4）：水 → 游泳；灌木、藤蔓墙 → 火箭（烧）；裂岩 → 破岩。
 * configCheck 和 tools/lockAudit 用来检查锁点的 needs 和印章是否对得上。
 */
export const LOCK_STAMP_OPENS: Readonly<Record<LockStampShape, AbilityId>> = {
    moat: "swim",
    bush: "fire",
    crackedRock: "breakRock",
    vineWall: "fire",
};

/** 锁点内圈（锁点所在的空地）默认半径（米）。内圈里的树、灌木、岩石、树桩清成草地 */
export const LOCK_INNER_DEFAULT = 6;
/** 内圈半径的范围（米） */
export const LOCK_INNER_MIN = 2;
export const LOCK_INNER_MAX = 40;
/** 印章环厚度的上限（格子数），防止误填一个巨大的环 */
export const LOCK_THICKNESS_MAX = 20;

/** 主角进入锁点这个半径（米，水平距离）算"到达"，发 reachSpot（设计 11 的任务目标用） */
export const LOCK_REACH_RADIUS = 3;

/**
 * tools/lockAudit 连通检查的搜索范围（米）：以锁点为中心、边长 2 倍这个值的正方形。
 * 找最近的道路、走得到走不到都只在这个范围里算，范围外当作走不通。400 米约 13×13 块，生成约 0.5 秒。
 */
export const LOCK_AUDIT_RADIUS = 400;

// ───────── 资源点和采集（任务 4.3，设计 10 §2、§3、§8；07 §3.2、§4.1；12 §7） ─────────
// 时间单位同上：GameClock.seconds（现实秒）。资源点的位置、产出、恢复都在 game/world/Resources.ts

/** 普通资源点（草药、矿脉、稀有素材点）被采后多久恢复（秒）：设计 10 §2"现实 10 分钟后恢复" */
export const RESOURCE_RESPAWN_SECONDS = 600;
/**
 * 普通宝箱开过后多久恢复（秒）；-1 = 不恢复（4.3 定）。设计 12 §7 把普通宝箱算进区域完成度（§8 宝箱 15%），
 * 每 10 分钟刷新一次的绿蓝装宝箱会让 16 §4 的金币、装备流失控，所以宝箱开一次就没了。理由见 docs/进度/4.3.md
 */
export const CHEST_RESPAWN_SECONDS = -1;
/** 稀有素材点：条件结束后再留多久（秒，玩法时间，帧 dt 累计）：设计 10 §8"条件结束后 1 分钟内消失" */
export const RARE_LINGER_SECONDS = 60;
/** 交互采集的距离（米，水平）：草药、宝箱；稀有素材点用编辑器里填的半径 */
export const RESOURCE_INTERACT_RANGE = 2.5;
/** 采集或开箱后占住交互键的时间（秒）：按住交互键时不会紧接着砍旁边的树（4.3 定） */
export const GATHER_HOLD_SECONDS = 0.4;
/** 矿脉要射中几次才出矿：设计 10 §2"射击矿脉 3 次" */
export const ORE_HITS = 3;

/** 采集量的基数（个，4.3 定，设计没写）：草药 2、矿石 2、稀有素材 1；再乘时段、天气的倍数 */
export const HERB_YIELD = 2;
export const ORE_YIELD = 2;
export const RARE_YIELD = 1;
/** 清晨的采集量倍数：设计 07 §3.2"清晨采集量 +20%"（草药、矿石、稀有素材；宝箱不是采集，不算） */
export const DAWN_GATHER_MUL = 1.2;
/** 雨天草药的采集量倍数：设计 07 §4.1"雨天采集草药量 +50%"（雷暴也有雨，按雨算，和 4.2 燃烧减半一致） */
export const RAIN_HERB_MUL = 1.5;

/**
 * 资源点的密度（4.3 定）。草药、矿脉按 4×4 格（8 米）的小块各选一个格子判定，所以两个同类点至少隔开 1 格以上；
 * 宝箱按 6×6 块（384 米）的大块各放 1 个：一个中间区域 1536 米见方 = 4×4 个大块，约 16 个（设计 12 §7 写 15，
 * 区域边界是扭曲的，实际数量见 docs/进度/4.3.md）
 */
export const RESOURCE_BLOCK_CELLS = 4;
/** 林地边缘（草地格挨着树或灌木）的小块出草药的概率 */
export const HERB_EDGE_CHANCE = 0.15;
/** 空旷草地的小块出草药的概率 */
export const HERB_OPEN_CHANCE = 0.015;
/** 岩石旁（可走格挨着岩石或山体）的小块出矿脉的概率 */
export const ORE_CHANCE = 0.35;
/** 宝箱大块的边长（块数） */
export const CHEST_REGION_CHUNKS = 6;
/** 宝箱在选中的块里最多试几个格子（都不合适就这个大块没有宝箱） */
export const CHEST_TRIES = 8;

/** 同屏画出来的资源点上限（个，按画质档位，最近的优先；4.3 定，设计 23 没有这一行）：手机默认中档 */
export const RESOURCE_RENDER_CAPS: Readonly<Record<"high" | "mid" | "low", number>> = { high: 48, mid: 32, low: 16 };

/**
 * 各区域的资源点产出（素材 id 在 data/Materials.ts，设计 10 §3.1）。表里没有的区域不生成资源点
 * （阶段 4 只有长风原、赤枫丘两个区域有素材）。chestMats：宝箱随机掉其中一种
 */
export const RESOURCE_AREAS: Readonly<Record<string, { readonly herb: string; readonly ore: string; readonly chestMats: readonly string[] }>> = {
    长风原: { herb: "plantain", ore: "copper", chestMats: ["oak", "plantain", "copper", "wolfHide"] },
    赤枫丘: { herb: "daisy", ore: "copper", chestMats: ["maple", "daisy", "copper", "boarBristle"] },
};

/**
 * 砍树得木材（设计 10 §2"木材：砍树，所有有树的地方"；阶段 4 补上，原来砍树不给东西，橡木只有宝箱偶尔掉，家园建不起来）。
 * 区域 → 木材 id；表里没有的区域砍树不给木材。只算树（Cell.Tree → 树桩），砍灌木不给
 */
export const CHOP_WOOD: Readonly<Record<string, string>> = { 长风原: "oak", 赤枫丘: "maple" };
/** 砍倒一棵树给几个木材 */
export const CHOP_WOOD_YIELD = 2;

/** 稀有素材点（editor/ResourcePoint.toInfo、tools/levelCheck 读 Scene.ls 都给这个） */
export interface RarePointInfo {
    id: string;
    /** 素材 id（要是 rare 的素材） */
    materialId: string;
    /** 出现要求的天气（data/Weather 的 WeatherId）；空串 = 不限 */
    weather: string;
    /** 出现要求的时段（core/GameClock 的 DayPhase）；空串 = 不限 */
    period: string;
    /** 交互半径（米） */
    radius: number;
    x: number;
    z: number;
}

/** 编辑器组件 ResourcePoint 的字段初值（字段初值必须和这里一致，tools/levelCheck 读场景时缺省字段按这里补） */
export const RESOURCE_POINT_DEFAULTS = { pointId: "", materialId: "", weather: "", period: "", radius: 2.5 } as const;
