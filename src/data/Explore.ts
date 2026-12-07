/**
 * 探索和传送点的数值（任务 3.9，设计 12 §2–§5、§9；设计 02 §6.2 的经验倍数在 data/Balance.ts）。
 *
 * 不依赖 Laya；只放纯数据和类型（实现计划 §2.1）。
 */

// ───────────────────────── 锁点"看见" ─────────────────────────

/** 每隔多少秒检查一次可见距离内的锁点（设计 12 §3："每 0.5 秒"） */
export const SIGHT_CHECK_INTERVAL = 0.5;
/** 视线射线的采样间隔（米，设计 12 §3："每 4 米采样一次 groundY"） */
export const SIGHT_RAY_STEP = 4;
/** 可见距离 = 雾全白距离 × 0.9（设计 12 §3） */
export const SIGHT_FOG_MUL = 0.9;
/**
 * 读不到雾距离时用的雾全白距离（米）。取 world/Weather 的 FOG_MAX（145，雾全白距离的上限）：
 * 平原起雾 70 + 过渡 75 = 145，可见距离 = 145 × 0.9 ≈ 130 米，和设计 12 §3"晴天约 130 米"一致
 */
export const SIGHT_FOG_DEFAULT = 145;
/** 视线两端离地面的高度（米）：主角眼睛高约 1.6 米；锁点按提示物（宝箱发光、建筑轮廓）的高度约 1.5 米 */
export const SIGHT_EYE_HEIGHT = 1.6;
export const SIGHT_TARGET_HEIGHT = 1.5;

// ───────────────────────── 能力解锁提示 ─────────────────────────

/** 获得能力后小地图上闪烁的金色问号数（最近的几个）和闪烁时长（秒），设计 12 §4 */
export const UNLOCK_BLINK_COUNT = 3;
export const UNLOCK_BLINK_SECONDS = 10;

// ───────────────────────── 风铃石（传送点） ─────────────────────────

/** 一个风铃石的运行时数据（editor/WaystonePoint.toInfo、tools/levelCheck 读 Scene.ls 都给这个） */
export interface WaystoneInfo {
    /** 唯一编号，如 "changfeng_shili"（存档引用） */
    id: string;
    /** 显示名，如 "十里亭驿" */
    name: string;
    /** 位置（世界坐标，米） */
    x: number;
    z: number;
}

/** 组件属性缺省值：editor/WaystonePoint 的字段初值必须和这里一致（Laya 不把等于缺省值的属性写进 Scene.ls） */
export const WAYSTONE_DEFAULTS = { waystoneId: "", waystoneName: "" } as const;

/** 走到风铃石这个距离（米，水平）内按交互键激活（和 NPC 交谈的 TALK_RANGE 3 米同一个量级，石头大一些取 4 米） */
export const WAYSTONE_INTERACT_RANGE = 4;
/** 站在已激活的风铃石这个距离（米）内补满药瓶（计划修订 #66） */
export const WAYSTONE_REFILL_RANGE = 6;
/** 传送读条时长（秒，设计 12 §5） */
export const TELEPORT_CAST_SECONDS = 2;
/** 读条中主角移动超过这个距离（米）就取消 */
export const TELEPORT_MOVE_CANCEL = 0.3;
/** 传送落点：风铃石旁边多少米（站在石头上会和石头的模型重叠） */
export const TELEPORT_LAND_OFFSET = 2;
/** 每个区域摆几个风铃石（设计 08 §2：聚落 1 个 + 野外 2 个） */
export const WAYSTONES_PER_AREA = 3;

// ───────────────────────── 风车顶的宝箱（风车机关，设计 08 §4、21 §3 37:00） ─────────────────────────

/** 风车机关所在的锁点（tools/scene/layout311 的 LOCK_LAYOUT）：风车立在锁点中心，宝箱挂在吊臂下 */
export const WINDMILL_SPOT_ID = "changfeng_windmillTop";
/** 吊臂伸出的方向和长度（米，向 +x）：吊篮和宝箱落在风车中心东边这么远 */
export const WINDMILL_ARM = 2.4;
/** 风车的箭靶：中心离地高度、半径（米）。主角没目标时平射（离地约 1.4 米），靶子从地面罩到 6 米高，朝风车射就能中 */
export const WINDMILL_HIT_Y = 3, WINDMILL_HIT_RADIUS = 3;
/** 箭靶 id：怪物从 1 自增、矿脉从 2^29、首领从 2^30，风车用 2^28 */
export const WINDMILL_TARGET_ID = 1 << 28;
/** 吊篮放下要多久（秒） */
export const WINDMILL_LOWER_SECONDS = 3;
/** 吊篮挂着时离地多高（米）：够不着 */
export const WINDMILL_BASKET_HIGH = 6;
/** 吊篮落地后，走到宝箱这个距离（米，水平）内按交互键打开 */
export const WINDMILL_CHEST_RANGE = 2.5;
/** 用别的箭射风车时提示"要用风箭"，两次提示至少隔这么久（秒） */
export const WINDMILL_HINT_INTERVAL = 4;
/** 宝箱里的饰品：品质和部位（设计 08 §4"教学奖励：蓝色饰品"；饰品拆分后给护身符），等级取主角等级 */
export const WINDMILL_REWARD = { quality: "blue", slot: "amulet" } as const;
/** 饰品的随机种子偏移（SEED + 这个值） */
export const WINDMILL_REWARD_SALT = 0x77d1;

// ───────────────────────── 神龛和锁点奖励（任务 5.12，设计 05 §3、§4.4，12 §6、§7，16 §3.2，08 §4–§5） ─────────────────────────

/** 每座神龛激活后灵息上限加多少（设计 05 §3、12 §6："每座神龛 +10"） */
export const SHRINE_STAMINA_BONUS = 10;

/**
 * 锁点奖励的种类（LockSpotInfo.reward 查 SPOT_REWARDS 得到）：
 * - shrine：神龛，由 game/explore/Shrines 处理（灵息上限），SpotRewards 不管
 * - windmill：风车顶的宝箱，由 game/explore/Windmill 处理，SpotRewards 不管
 * - chest：锁点宝箱，按 data/Drops 的来源表抽（设计 16 §3.2"锁点宝箱"）
 * - gear：一件指定品质的装备（设计 08 的锁点表"紫装"）
 * - rune：技能符文（5.6b 实现符文系统，这里只给 id）
 * - lore：剧情碎片（设计 12 §7、11）
 * - legendaryRecipe：传说词条图纸（占位，没有图纸系统）
 * - ability：一项世界能力（5.18 偏差 4：摘星峰顶给滑翔，设计 08 §9）。组装根调 Abilities.grant，重复授予什么都不做
 */
export type SpotRewardDef =
    | { readonly type: "shrine" }
    | { readonly type: "windmill" }
    | { readonly type: "chest"; readonly source: "lockChest" }
    | { readonly type: "gear"; readonly quality: "purple" }
    | { readonly type: "rune"; readonly runeId: string }
    | { readonly type: "lore"; readonly loreId: string; readonly name: string }
    | { readonly type: "legendaryRecipe" }
    | { readonly type: "ability"; readonly abilityId: string };

/**
 * 奖励表编号 → 奖励（编号是 tools/scene/layout311 的 LOCK_LAYOUT 里锁点的 reward，按设计 08 §4、§5 锁点表的奖励起名）。
 * 不在表里的编号不发奖励（SpotRewards 忽略）。
 * - skillRune 的符文 id：设计 04 §3.4 只说"赤枫丘锁点奖励 1 个技能符文"，具体挂哪个由 5.6b 的 RuneDefs 定；
 *   这里先填后跃射击的"二段跳"（斜阳岭崖洞，攀上去的地方；后跃射击在 1 级就有，满足"技能解锁等级 ≤ 区域等级"），5.12 定，5.6b 可以改
 * - 剧情碎片名：设计 08 §4"驿站旧事 1"、§5"焚枫者的来历"；§6~§9"沉船的主人""守林人的誓言""霞隐观主""苍鹏与守山人"（5.18，编号见 tools/scene/layout5）
 */
export const SPOT_REWARDS: Readonly<Record<string, SpotRewardDef>> = {
    shrine: { type: "shrine" },
    tutorialBlueTrinket: { type: "windmill" },
    lockChest: { type: "chest", source: "lockChest" },
    purpleGear: { type: "gear", quality: "purple" },
    skillRune: { type: "rune", runeId: "backleap_doubleJump" },
    // 5.18：迷雾林林中断崖的对岸、明月湖望月台下的瀑布后（data/Runes 的 source.ref）
    skillRune_fog: { type: "rune", runeId: "backleap_smoke" },
    skillRune_lake: { type: "rune", runeId: "pierce_wide" },
    lore_stationTale1: { type: "lore", loreId: "lore_stationTale1", name: "驿站旧事 1" },
    lore_mapleBurnerOrigin: { type: "lore", loreId: "lore_mapleBurnerOrigin", name: "焚枫者的来历" },
    lore_shipOwner: { type: "lore", loreId: "lore_shipOwner", name: "沉船的主人" },
    lore_wardenOath: { type: "lore", loreId: "lore_wardenOath", name: "守林人的誓言" },
    lore_xiayinMaster: { type: "lore", loreId: "lore_xiayinMaster", name: "霞隐观主" },
    lore_rocGuardian: { type: "lore", loreId: "lore_rocGuardian", name: "苍鹏与守山人" },
    legendaryAffixRecipe: { type: "legendaryRecipe" },
    // 5.18 偏差 4：摘星峰顶（canglong_peakTop）给滑翔（设计 08 §9"登上摘星峰 → 滑翔"）；main6 的 ability: glide 留着当保底
    ability_glide: { type: "ability", abilityId: "glide" },
};

/**
 * 隐藏宝箱：needs 里有这项能力的宝箱锁点（kind "chest"）平时看不见，开着灵视才显示、才能打开（设计 05 §4.4"看见隐藏宝箱"）。
 * 判定规则 5.12 定：设计没有单独的隐藏宝箱表，按"要灵视才能到的宝箱"算（长风原的十里亭酒窖）
 */
export const HIDDEN_CHEST_ABILITY = "spiritSight";

/** 锁点紫装的随机种子偏移（SEED + 这个值 + 锁点 id 的哈希），和风车宝箱的 WINDMILL_REWARD_SALT 错开（5.12 定） */
export const SPOT_REWARD_SALT = 0x5120;
