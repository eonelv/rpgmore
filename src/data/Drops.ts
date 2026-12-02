/**
 * 掉落表和掉落物的玩法数值。
 * 来源：设计/16-经济与掉落.md §3.1（DropTable 结构）、§3.2（品质概率、防脸黑）、§3.3（掉落等级、等级差）、§3.4（素材掉落）、
 * §4（金币流）、§7（掉落物实体）；设计/10-采集与制作.md §3.1（长风原普通素材）；设计/23-性能预算.md §3（掉落物光柱上限）。
 * 任务 1.6 新建（金币、素材）；任务 2.3 补全装备掉落（来源表、品质权重、保底、防脸黑、等级差换金币）。
 *
 * - 设计 16 §3.1 的 DropTable 拆成两张表：DROP_TABLES（按怪物种类：金币基数、素材）和 SOURCE_TABLES（按来源：
 *   普通怪、精英、精英营地宝箱、锁点宝箱、区域首领首杀 / 重复、外圈首领：金币倍数、抽取次数、品质权重、保底、防脸黑）。
 *   原因：素材跟怪物种类走，装备品质跟来源走；同一种狼既可能是普通怪也可能是精英。
 * - rollDrop（怪物）和 rollSourceDrop（宝箱、首领，2.3 还没有调用方）都是纯函数：同样的输入永远得到同样的结果
 *   （实现计划 §3.1 第 1 条）。随机数只用 core/Rng 的 hash，不用 Math.random。
 * - 装备掉落只给出"生成什么"（品质、等级、生成种子 seed），真正的 ItemInstance 由 game/items/Loot 调
 *   generateItem(new SeededRng(SEED + ITEM_GEN_SALT, seed), …) 生成（需要背包分配的唯一 id，data/ 不能 import game/）。
 * - 防脸黑的计数器由调用方保存（Loot 的 "loot" 存档），作为参数传入，结果里返回新值。
 * - 标"1.6 定""2.3 定"的数值是设计没有写、由对应任务定的，运行验收时可以按手感调。
 *
 * 只依赖 core/ 和 data/（实现计划 §2.1），不依赖 Laya。
 */
import { hash, int } from "../core/Rng";
import { QUALITY_ORDER, Quality } from "./Items";
import { QUALITY_CAPS } from "./Quality";

// ───────────────────────── 表结构 ─────────────────────────

/** 一种素材的掉落（设计 16 §3.1 的 mats 项） */
export interface MatDrop {
    /** 素材 id（data/Materials.ts 的键） */
    readonly id: string;
    /** 掉落概率 0~1 */
    readonly chance: number;
    /** 数量范围 [最少, 最多]（整数，含两端） */
    readonly count: readonly [number, number];
}

/** 一种怪物的掉落表（金币和素材；装备看来源表 SOURCE_TABLES） */
export interface DropTable {
    /** 金币范围 [min, max]，1 级时的值；实际 = 范围内均匀取值 × 1.09^(L−1)，四舍五入 */
    readonly gold: readonly [number, number];
    /** 素材掉落，每项独立判定 */
    readonly mats: readonly MatDrop[];
}

// ───────────────────────── 数值 ─────────────────────────

/** 金币的等级成长：× GOLD_GROWTH^(L−1)，设计 16 §3.1 */
export const GOLD_GROWTH = 1.09;

/**
 * 普通怪 1 级的金币范围。由设计 16 §4 反推（1.6 定）：30 级普通怪每只约 20 金币，
 * 1.09^29 ≈ 12.17，所以 1 级平均 ≈ 20 / 12.17 ≈ 1.64。取 [1.3, 2.0]（平均 1.65）：
 * 1 级掉 1~2 金币，30 级掉 16~24 金币（平均约 20.1），60 级平均约 266。
 */
export const NORMAL_GOLD: readonly [number, number] = [1.3, 2.0];

/** 普通怪掉 1 种本区域普通素材的概率，设计 16 §3.4 */
export const NORMAL_MAT_CHANCE = 0.6;
/** 普通怪素材数量（设计 16 §3.4 "掉 1 种"，数量按 1 个） */
export const NORMAL_MAT_COUNT: readonly [number, number] = [1, 1];
/** 精英掉素材的概率，设计 16 §3.4 "精英 100%" */
export const ELITE_MAT_CHANCE = 1;
/** 精英素材数量，设计 16 §3.4 "2~3 个" */
export const ELITE_MAT_COUNT: readonly [number, number] = [2, 3];
/**
 * 精英金币倍数（2.3 定，1.6 暂定 ×1）。设计 16 §4 把精英和宝箱合计 2000/小时，没有给单只的倍数。
 * 取 ×5，和设计 02 §6.2 精英经验"普通 × 5"一致：30 级精英约 100 金币；按每小时 10 只精英 + 2 个精英营地宝箱
 * （SOURCE_TABLES.eliteCamp ×25，约 500 金币）合计约 2000（tools/dropSim 验算）。
 */
export const ELITE_GOLD_MUL = 5;

/** 金币的物品 id（itemGained 事件和 Wallet 用） */
export const GOLD_ID = "gold";

/**
 * 每种怪物的掉落表，键是怪物种类 id（data/Units.ts 的 UNIT_DEFS）。
 * 素材分配（1.6 定，设计 10 §3.1 长风原：橡木、车前草、铜矿、狼皮、鲫鱼）：
 * - 狼 → 狼皮：设计 10 §3.1 的"兽材"就是怪物掉落，狼皮直接对应狼。
 * - 小恶魔 → 铜矿：它扔石头，身上带矿石说得通。
 * - 史莱姆 → 车前草：在草地上爬，体内裹着草叶。
 * - 幽灵 → 橡木：在林间游荡，掉落附着的木片（设计 09 里幽灵属于栖霞谷，阶段 1 仍刷在长风原，按长风原素材给）。
 * - 鲫鱼只来自钓鱼（设计 10 §2.1），不由怪物掉落。
 */
export const DROP_TABLES: Readonly<Record<string, DropTable>> = {
    wolf: { gold: NORMAL_GOLD, mats: [{ id: "wolfHide", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    imp: { gold: NORMAL_GOLD, mats: [{ id: "copper", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    slime: { gold: NORMAL_GOLD, mats: [{ id: "plantain", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    ghost: { gold: NORMAL_GOLD, mats: [{ id: "oak", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    // 赤枫丘（4.3 改用设计 10 §3.1 赤枫丘的素材，3.15 时借用的长风原素材换掉）：
    // 野猪 → 猪鬃（兽材），林猴 → 枫木（树上的猴子），枫叶精 → 野菊（草叶花瓣）
    boar: { gold: NORMAL_GOLD, mats: [{ id: "boarBristle", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    monkey: { gold: NORMAL_GOLD, mats: [{ id: "maple", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    mapleSprite: { gold: NORMAL_GOLD, mats: [{ id: "daisy", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
};

/**
 * 阶段 5 四个区域的掉落表（5.14，设计 16 §3.4"每只怪物 60% 掉 1 种本区域普通素材"，设计 10 §3.1，设计 09 §3）。
 *
 * 键是怪物种类 id，和 data/Units.ts 的 UNIT_DEFS 将来的键一致（任务 5.8 在写那张表，本任务不改它）。
 * 不放进 DROP_TABLES：tools/configCheck.ts 要求 DROP_TABLES 的每个键都是已有的怪物种类，5.8 还没加这些怪。
 * 5.8 接线时把这张表并进 DROP_TABLES（见 docs/进度/5.14.md 集成说明）。
 *
 * 素材分配照设计 09 §3 的"特殊"列和设计 10 §3.1 的兽材列，其余按怪物和素材的对应关系定（5.14 定，见进度日志）：
 * - 明月湖：水蛙 → 蛙皮（兽材），芦苇妖 → 芦根（藏在芦苇里），水鬼 → 柳木。
 * - 迷雾林：雾狼 → 雾狼毛（兽材），蘑菇人 → 雾菇，藤蔓怪 → 古木。
 * - 栖霞谷：花妖 → 花粉（花粉致盲），山魈 → 桃木。幽灵已经在 DROP_TABLES 里（掉橡木），不在这里重复。
 * - 苍龙岭：雪狼 → 雪狼皮（设计 09 §3"掉雪狼皮"），岩鹰 → 鹰羽（兽材），雷鸟 → 雷羽（设计 09 §3"掉雷羽"）。
 *
 * 精英和普通用同一张表：rollDrop 的 elite 参数已经把素材概率换成 100%、数量换成 2~3 个（设计 16 §3.4），
 * 不需要另写一张精英表。雪狼皮"雪天掉率加倍"（设计 08 §9）是天气条件，rollDrop 不读天气，见进度日志。
 */
export const AREA_DROP_TABLES: Readonly<Record<string, DropTable>> = {
    frog: { gold: NORMAL_GOLD, mats: [{ id: "frogSkin", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    reedWraith: { gold: NORMAL_GOLD, mats: [{ id: "reedRoot", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    drowned: { gold: NORMAL_GOLD, mats: [{ id: "willow", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    mistWolf: { gold: NORMAL_GOLD, mats: [{ id: "mistWolfFur", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    mushroom: { gold: NORMAL_GOLD, mats: [{ id: "mistShroom", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    vine: { gold: NORMAL_GOLD, mats: [{ id: "ancientWood", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    flowerSprite: { gold: NORMAL_GOLD, mats: [{ id: "pollen", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    mandrill: { gold: NORMAL_GOLD, mats: [{ id: "peachWood", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    snowWolf: { gold: NORMAL_GOLD, mats: [{ id: "snowWolfHide", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    eagle: { gold: NORMAL_GOLD, mats: [{ id: "eagleFeather", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
    thunderBird: { gold: NORMAL_GOLD, mats: [{ id: "thunderFeather", chance: NORMAL_MAT_CHANCE, count: NORMAL_MAT_COUNT }] },
};

// ───────────────────────── 掉落物实体（game/items/Loot） ─────────────────────────

/** 拾取范围（米）：主角进入这个水平距离后，掉落物飞向主角。设计 16 §7（素材和金币 3 米） */
export const PICKUP_RADIUS = 3;
/** 掉落物飞到离主角这么近（米）时算拾取完成（1.6 定） */
export const PICKUP_DONE_RADIUS = 0.5;
/** 吸附的初速度（米/秒）（1.6 定） */
export const MAGNET_SPEED0 = 6;
/** 吸附加速度（米/秒²）：主角跑速 14 米/秒，约 0.3 秒后就能追上（1.6 定） */
export const MAGNET_ACCEL = 60;
/** 未拾取的掉落物存在多久后消失（秒，玩法时间）（1.6 定，设计没有写） */
export const LOOT_LIFETIME = 60;
/** 消失前最后这么多秒闪烁提示（秒）（1.6 定） */
export const LOOT_BLINK_TIME = 5;
/** 弹出动画时长（秒）：从怪物身上抛到地面的抛物线（1.6 定） */
export const POP_TIME = 0.45;
/** 弹出的最高点（米，相对地面）（1.6 定） */
export const POP_HEIGHT = 1.4;
/** 弹出的水平散开距离范围（米）：同一次掉多个物品时不叠在一起（1.6 定） */
export const POP_SPREAD: readonly [number, number] = [0.6, 1.5];
// 同屏掉落物上限按画质档位取（data/Quality 的 lootBeams：高 30 / 中 20 / 低 12，设计 23 §3；1.10a）。
// 超出时最老的掉落物直接记入（等于自动拾取），不会丢东西
/**
 * 高档的同屏掉落物上限（个）。
 * @deprecated 只为 tools/test/loot.test.ts 的旧断言保留；逻辑代码读 `capsFor(quality.tier).lootBeams`
 */
export const MAX_LOOT = QUALITY_CAPS.high.lootBeams;


// ───────────────────────── 装备掉落：来源表（设计 16 §3.2） ─────────────────────────

/** 掉落来源（设计 16 §3.2 的行）。怪物死亡用 normal / elite；宝箱和首领 2.3 只有数据和函数，还没有调用方 */
export type DropSource = "normal" | "elite" | "eliteCamp" | "lockChest" | "bossFirst" | "bossRepeat" | "outerBoss";

/** 全部来源（固定顺序，dropSim 和 configCheck 用） */
export const DROP_SOURCES: readonly DropSource[] = ["normal", "elite", "eliteCamp", "lockChest", "bossFirst", "bossRepeat", "outerBoss"];

/** 一种来源的装备掉落 */
export interface SourceTable {
    /** 显示名 */
    readonly name: string;
    /**
     * 金币倍数：金币 = 金币基数（怪物掉落表的 gold，宝箱和首领用 NORMAL_GOLD）× 1.09^(L−1) × goldMul，四舍五入。
     * 普通怪 1、精英 ELITE_GOLD_MUL；宝箱和首领 2.3 定（设计 16 §4 只给了合计，见 SOURCE_TABLES 的注释）
     */
    readonly goldMul: number;
    /** 抽取次数。整数部分必抽，小数部分是再多抽 1 次的概率：普通怪 0.15 = 15% 抽 1 次（设计 16 §3.2） */
    readonly rolls: number;
    /** 每次抽取时各品质的权重（设计 16 §3.2 的百分比，原样转写） */
    readonly quality: Readonly<Record<Quality, number>>;
    /** 保底：每项是一个最低品质，本次至少有 1 件不低于它；没有时把最低的一件升到这个品质（设计 16 §3.2 首杀"保底 1 件紫"） */
    readonly guaranteed?: readonly Quality[];
    /** 是否参与防脸黑计数（设计 16 §3.2 最后一条，只有精英） */
    readonly pity?: boolean;
}

/** 防脸黑：连续这么多次精英掉落没有紫装（或更好）时，下一次必出紫装（设计 16 §3.2） */
export const PITY_LIMIT = 8;
/** 防脸黑必出的品质，也是"出了就清零"的最低品质 */
export const PITY_QUALITY: Quality = "purple";

/**
 * 来源表（设计 16 §3.2）。金币倍数是 2.3 定的（设计 16 §4 只给 30 级 1 小时"精英、宝箱 2000"的合计）：
 * - 精英 ×5：和设计 02 §6.2 精英经验"普通 × 5"一致，30 级每只约 100 金币。
 * - 精英营地宝箱 ×25：30 级约 500 金币；每小时 10 只精英 + 2 个营地宝箱 ≈ 1000 + 1000 = 2000（tools/dropSim 验算）。
 * - 锁点宝箱 ×30、区域首领首杀 ×50 / 重复 ×20、外圈首领 ×60：一次性或低频的奖励，按"比营地宝箱多一点"排。
 */
export const SOURCE_TABLES: Readonly<Record<DropSource, SourceTable>> = {
    normal: { name: "普通怪", goldMul: 1, rolls: 0.15, quality: { white: 60, green: 32, blue: 7.5, purple: 0.5, orange: 0 } },
    elite: { name: "精英", goldMul: ELITE_GOLD_MUL, rolls: 1, quality: { white: 10, green: 45, blue: 38, purple: 7, orange: 0 }, pity: true },
    eliteCamp: { name: "精英营地宝箱", goldMul: 25, rolls: 2, quality: { white: 0, green: 40, blue: 48, purple: 12, orange: 0 } },
    lockChest: { name: "锁点宝箱", goldMul: 30, rolls: 2, quality: { white: 0, green: 20, blue: 55, purple: 25, orange: 0 } },
    bossFirst: { name: "区域首领（首杀）", goldMul: 50, rolls: 3, quality: { white: 0, green: 0, blue: 40, purple: 60, orange: 0 }, guaranteed: ["purple"] },
    bossRepeat: { name: "区域首领（重复）", goldMul: 20, rolls: 2, quality: { white: 0, green: 20, blue: 55, purple: 25, orange: 0 } },
    outerBoss: { name: "外圈首领", goldMul: 60, rolls: 3, quality: { white: 0, green: 0, blue: 30, purple: 62, orange: 8 } },
};

// ───────────────────────── 等级差（设计 16 §3.3） ─────────────────────────

/** 等级差 d = 玩家等级 − 区域等级 ≥ 这个值时，不再掉白装和绿装，换成金币（设计 16 §3.3） */
export const LEVEL_GAP_NO_JUNK = 10;
/**
 * 等级差换金币的倍数（2.3 定），0 = 不换：每件被换掉的装备 = 区域等级普通怪的平均金币（NORMAL_GOLD 平均 × 1.09^(L−1)）× 倍数，
 * 四舍五入。白 ×1、绿 ×2：30 级区域约 20 / 40 金币。这是"出售价"的占位，商店（阶段 4）定了出售价后改成按出售价换。
 * 金币按区域等级算（不按玩家等级），回访旧区域不会变成刷金币的地方。
 */
export const LEVEL_GAP_GOLD: Readonly<Record<Quality, number>> = { white: 1, green: 2, blue: 0, purple: 0, orange: 0 };

// ───────────────────────── 掉落物实体（装备） ─────────────────────────

/** 装备的拾取半径（米，水平距离）：走到这么近才拾取，不吸附（设计 16 §7"装备需要靠近 1.5 米"） */
export const EQUIP_PICKUP_RADIUS = 1.5;
/**
 * 不低于这个品质的装备掉落物不会因超时消失（2.3 定）。设计 16 §7 写"掉落物 60 秒未拾取消失"；
 * 紫装很稀有（普通怪约 1300 只 1 件、精英 7%），因为背包满或没注意到而在 60 秒后消失损失太大，和 #55"不丢东西"相悖。
 * 同屏上限仍然有效：超出时照 #55 直接入背包；背包满时最老的紫装以下装备提前消失，紫装及以上保留（2.3 复核后定）。不存档，刷新页面后地上的掉落物和其他掉落物一样没有了。
 */
export const LOOT_KEEP_QUALITY: Quality = "purple";
/** 背包满提示的最短间隔（秒，玩法时间，帧 dt 累计）（2.3 定）：同时有多件装备拾不起来时不刷屏 */
export const FULL_HINT_INTERVAL = 3;

// ───────────────────────── 掉落计算（纯函数） ─────────────────────────

/**
 * 掉落随机的用途常量。core/Rng 的约定是 salt = 世界 SEED + 每种用途一个固定常量；
 * data/ 不能 import world/WorldConfig 的 SEED，所以由调用方（game/items/Loot）传入 SEED + LOOT_SALT
 */
export const LOOT_SALT = 160601;
/** 把两个种子键混成一个整数时，salt 再加的偏移（和取随机数的 salt 区分开） */
const LOOT_MIX_OFFSET = 1;
/** 每件装备的生成种子：salt 再加的偏移 */
const ITEM_SEED_OFFSET = 3;
/** 来源掉落（宝箱、首领）的序列：salt 再加的偏移，和怪物掉落的序列区分开 */
const SOURCE_MIX_OFFSET = 4;
/** 混合后的整数范围 */
const MIX_RANGE = 0x7fffffff;

/** 一次掉落里最多的素材条目数（DropResult 预分配用） */
export const MAX_MAT_ENTRIES = 4;
/** 一次掉落里最多的装备件数（DropResult 预分配用；来源表的抽取次数向上取整不能超过它，configCheck 应检查） */
export const MAX_ITEM_ENTRIES = 4;

/** 一件要生成的装备。真正的 ItemInstance 由 game/items/Loot 调 generateItem 生成 */
export interface ItemDrop {
    quality: Quality;
    /** 装备等级 = 掉落处的区域等级（设计 16 §3.3） */
    level: number;
    /** 生成种子：generateItem(new SeededRng(SEED + ITEM_GEN_SALT, seed), …)（2.1 的约定） */
    seed: number;
}

/** 掉落结果。由调用方预分配并复用（帧循环里不 new） */
export interface DropResult {
    /** 金币数（含等级差换来的金币） */
    gold: number;
    /** 素材条目数（mats 的前 matCount 项有效） */
    matCount: number;
    /** 素材条目：id 和数量 */
    mats: { id: string; count: number }[];
    /** 装备件数（items 的前 itemCount 项有效） */
    itemCount: number;
    items: ItemDrop[];
    /** 等级差规则换掉的装备件数和换来的金币（已计入 gold） */
    convertedCount: number;
    convertedGold: number;
    /** 防脸黑计数器的新值（不参与计数的来源原样返回传入值） */
    pity: number;
    /** 这次掉落是否触发了防脸黑 */
    pityTriggered: boolean;
}

/** 掉落的上下文：玩家等级（等级差）和防脸黑计数器。都可以不给 */
export interface DropContext {
    /** 玩家等级；不给时按区域等级（没有等级差） */
    playerLevel?: number;
    /** 防脸黑计数器：连续多少次精英掉落没出紫装；不给时按 0 */
    pity?: number;
}

/** 新建一个空的 DropResult（初始化时调用一次） */
export function newDropResult(): DropResult {
    const mats: { id: string; count: number }[] = [];
    for (let i = 0; i < MAX_MAT_ENTRIES; i++) mats.push({ id: "", count: 0 });
    const items: ItemDrop[] = [];
    for (let i = 0; i < MAX_ITEM_ENTRIES; i++) items.push({ quality: "white", level: 1, seed: 0 });
    return { gold: 0, matCount: 0, mats, itemCount: 0, items, convertedCount: 0, convertedGold: 0, pity: 0, pityTriggered: false };
}

/** 金币的等级系数 1.09^(L−1)；等级小于 1 按 1 */
export function goldLevelMul(level: number): number {
    return Math.pow(GOLD_GROWTH, Math.max(1, level) - 1);
}

/** 区间 [lo, hi] 内的整数，r ∈ [0,1) */
function intIn(range: readonly [number, number], r: number): number {
    return range[0] + Math.floor(r * (range[1] - range[0] + 1));
}

/** 品质的序号（QUALITY_ORDER 里的位置，越大越好）；未知品质 −1 */
export function qualityRank(q: Quality): number {
    return QUALITY_ORDER.indexOf(q);
}

/** 按权重选品质；r ∈ [0,1)。跳过权重为 0 的品质；全为 0 时返回最低品质 */
export function pickQuality(weights: Readonly<Record<Quality, number>>, r: number): Quality {
    let total = 0;
    for (const q of QUALITY_ORDER) total += Math.max(0, weights[q]);
    let x = r * total;
    let last: Quality = QUALITY_ORDER[0];
    for (const q of QUALITY_ORDER) {
        if (!(weights[q] > 0)) continue;
        last = q;
        x -= weights[q];
        if (x < 0) return q;
    }
    return last;
}

/** 等级差规则下一件装备换的金币（区域等级 level） */
export function levelGapGold(q: Quality, level: number): number {
    return Math.round((NORMAL_GOLD[0] + NORMAL_GOLD[1]) / 2 * goldLevelMul(level) * LEVEL_GAP_GOLD[q]);
}

/** 防脸黑计数器取合法值：非负整数，NaN、负数等按 0 */
export function validPity(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** 清空结果（金币、素材、装备、防脸黑） */
function clearResult(out: DropResult, ctx: DropContext | undefined) {
    out.gold = 0;
    out.matCount = 0;
    out.itemCount = 0;
    out.convertedCount = 0;
    out.convertedGold = 0;
    out.pity = validPity(ctx ? ctx.pity : undefined);
    out.pityTriggered = false;
}

/**
 * 装备部分（rollDrop 和 rollSourceDrop 共用）。从序列 stream 的第 i 个随机数开始取，消耗的个数固定为
 * 1（是否多抽 1 次）+ MAX_ITEM_ENTRIES（每次抽取的品质），和抽中几件、保底、防脸黑无关；以后加步骤只能加在末尾。
 * 每件装备的生成种子按 (stream, 抽取序号) 另外哈希，不占序列位置。
 * 顺序：抽品质 → 防脸黑 → 保底 → 更新防脸黑计数 → 等级差换金币。
 */
function rollItems(t: SourceTable, level: number, stream: number, i: number, salt: number, ctx: DropContext | undefined, out: DropResult) {
    const pity0 = out.pity;
    const whole = Math.floor(t.rolls);
    const extra = hash(i++, stream, salt) < t.rolls - whole ? 1 : 0;
    const n = Math.min(MAX_ITEM_ENTRIES, whole + extra);
    const L = Math.max(1, Math.floor(level));
    for (let k = 0; k < MAX_ITEM_ENTRIES; k++) {
        const r = hash(i++, stream, salt);
        if (k >= n) continue;
        const e = out.items[out.itemCount++];
        e.quality = pickQuality(t.quality, r);
        e.level = L;
        e.seed = int(stream, k, salt + ITEM_SEED_OFFSET, MIX_RANGE);
    }
    const pityRank = qualityRank(PITY_QUALITY);
    // 防脸黑：之前已经连续 PITY_LIMIT 次没出紫装，这次第一件必出紫装（第 9 次必出）
    if (t.pity && pity0 >= PITY_LIMIT && out.itemCount > 0 && qualityRank(out.items[0].quality) < pityRank) {
        out.items[0].quality = PITY_QUALITY;
        out.pityTriggered = true;
    }
    // 保底：缺哪个最低品质，就把最低的一件升上去
    if (t.guaranteed) {
        for (const g of t.guaranteed) {
            const gr = qualityRank(g);
            let low = -1, has = false;
            for (let k = 0; k < out.itemCount; k++) {
                const qr = qualityRank(out.items[k].quality);
                if (qr >= gr) { has = true; break; }
                if (low < 0 || qr < qualityRank(out.items[low].quality)) low = k;
            }
            if (!has && low >= 0) out.items[low].quality = g;
        }
    }
    if (t.pity) {
        let hit = false;
        for (let k = 0; k < out.itemCount; k++) if (qualityRank(out.items[k].quality) >= pityRank) hit = true;
        out.pity = hit ? 0 : pity0 + 1;
    }
    // 等级差：白、绿换成金币。放在防脸黑计数之后：换掉的白绿装本来就不是紫装，计数照常 +1
    const pl = ctx && typeof ctx.playerLevel === "number" && isFinite(ctx.playerLevel) ? ctx.playerLevel : L;
    if (pl - L >= LEVEL_GAP_NO_JUNK) {
        let w = 0;
        for (let k = 0; k < out.itemCount; k++) {
            const it = out.items[k];
            if (LEVEL_GAP_GOLD[it.quality] > 0) {
                out.convertedCount++;
                out.convertedGold += levelGapGold(it.quality, L);
                continue;
            }
            // 保留的往前挪（复制字段，预分配的条目对象不换）
            if (w !== k) {
                const a = out.items[w];
                a.quality = it.quality; a.level = it.level; a.seed = it.seed;
            }
            w++;
        }
        out.itemCount = w;
        out.gold += out.convertedGold;
    }
}

/**
 * 计算一只怪物的掉落（纯函数，结果写进 out 并返回 out）。
 * @param kind 怪物种类；没有掉落表时什么都不掉（金币、素材、装备都没有）
 * @param level 怪物等级，当作区域等级（装备等级、金币、等级差都按它）
 * @param elite 是否精英：素材 100% 掉 2~3 个（设计 16 §3.4），金币 × ELITE_GOLD_MUL，装备按来源表 elite（含防脸黑）
 * @param keyA 种子键 1（怪物唯一编号；没有时由调用方用位置代替）
 * @param keyB 种子键 2（击杀序号）
 * @param salt 随机用途的 salt，游戏里是 SEED + LOOT_SALT
 * @param ctx 玩家等级（等级差）和防脸黑计数器；不给时没有等级差、计数器按 0
 * 同样的参数永远得到同样的结果。keyA、keyB 按 32 位整数取（hash2 的约定）。
 * 随机序列的位置：0 金币；每项素材 2 个（概率、数量）；之后是装备（rollItems）。素材不按等级衰减（设计 16 §3.4）。
 * 1.6 的金币和素材结果不变（序列前段没动），只是精英金币从 ×1 改成 ×5。
 */
export function rollDrop(kind: string, level: number, elite: boolean, keyA: number, keyB: number, salt: number,
    out: DropResult, ctx?: DropContext): DropResult {
    clearResult(out, ctx);
    const t = Object.prototype.hasOwnProperty.call(DROP_TABLES, kind) ? DROP_TABLES[kind] : undefined;
    if (!t) return out;
    const src = SOURCE_TABLES[elite ? "elite" : "normal"];
    // 两个键混成一个序列编号，第 i 个随机数 = hash(i, stream, salt)
    const stream = int(keyA, keyB, salt + LOOT_MIX_OFFSET, MIX_RANGE);
    let i = 0;
    const g = t.gold[0] + (t.gold[1] - t.gold[0]) * hash(i++, stream, salt);
    out.gold = Math.round(g * goldLevelMul(level) * src.goldMul);
    for (const m of t.mats) {
        // 每项固定消耗两个随机数（概率、数量），保证后面的条目不受前面是否掉落影响
        const rc = hash(i++, stream, salt), rn = hash(i++, stream, salt);
        const chance = elite ? ELITE_MAT_CHANCE : m.chance;
        if (rc >= chance || out.matCount >= MAX_MAT_ENTRIES) continue;
        const e = out.mats[out.matCount++];
        e.id = m.id;
        e.count = intIn(elite ? ELITE_MAT_COUNT : m.count, rn);
    }
    rollItems(src, level, stream, i, salt, ctx, out);
    return out;
}

/**
 * 计算宝箱或首领的掉落（纯函数）：金币和装备，没有素材（设计 16 §3.2 没给宝箱和首领的素材，以后按需加）。
 * 2.3 还没有调用方（锁点宝箱、首领在阶段 3），只有测试和 tools/dropSim。
 * @param source 来源；normal、elite 也能用（没有怪物种类，金币基数按 NORMAL_GOLD）
 * @param level 区域等级
 * @param keyA 种子键 1（例如宝箱 / 首领 id 的哈希）
 * @param keyB 种子键 2（例如开启 / 击杀次数）
 * @param salt 同 rollDrop（SEED + LOOT_SALT），内部另加偏移，和怪物掉落的序列不相关
 */
export function rollSourceDrop(source: DropSource, level: number, keyA: number, keyB: number, salt: number,
    out: DropResult, ctx?: DropContext): DropResult {
    clearResult(out, ctx);
    const t = SOURCE_TABLES[source];
    if (!t) return out;
    // 来源也进种子：同一组键的锁点宝箱和首领不会掉一模一样的东西
    const stream = int(int(keyA, keyB, salt + SOURCE_MIX_OFFSET, MIX_RANGE), DROP_SOURCES.indexOf(source), salt + SOURCE_MIX_OFFSET, MIX_RANGE);
    let i = 0;
    const g = NORMAL_GOLD[0] + (NORMAL_GOLD[1] - NORMAL_GOLD[0]) * hash(i++, stream, salt);
    out.gold = Math.round(g * goldLevelMul(level) * t.goldMul);
    rollItems(t, level, stream, i, salt, ctx, out);
    return out;
}

// ───────────────────────── 普通宝箱（任务 4.3，设计 12 §7） ─────────────────────────

/**
 * 普通宝箱的来源表（4.3 定）。设计 12 §7 写"金币、绿蓝装、素材"，16 §3.2 的来源表没有普通宝箱这一行。
 * 单独放一张表、不加进 DROP_SOURCES / SourceTable 的 DropSource：DROP_SOURCES 是设计 16 §3.2 表格的原样转写
 * （loot.test、dropSim 按行逐项核对），普通宝箱还要掉素材，rollSourceDrop 不掉素材。
 * - 金币 ×8：30 级约 160 金币，比精英（×5）多一点、比营地宝箱（×25）少很多；一个区域约 16 个、开一次就没了，
 *   合计约 2600 金币，是一次性的探索奖励，不进 16 §4 的每小时金币流。
 * - 装备 1 件，只有绿、蓝（各 60 / 40）。
 * - 素材 1 种，2~3 个，从宝箱所在区域的普通素材里选（调用方传入候选列表）。
 */
export const CHEST_TABLE: SourceTable = { name: "普通宝箱", goldMul: 8, rolls: 1, quality: { white: 0, green: 60, blue: 40, purple: 0, orange: 0 } };
/** 普通宝箱的素材数量 [最少, 最多] */
export const CHEST_MAT_COUNT: readonly [number, number] = [2, 3];
/** 普通宝箱的序列：salt 再加的偏移，和怪物、来源掉落的序列区分开 */
const CHEST_MIX_OFFSET = 5;

/**
 * 计算一个普通宝箱的掉落（纯函数，写进 out 并返回 out）：金币、1 件绿或蓝装、1 种素材 2~3 个。
 * @param level 区域等级
 * @param keyA、keyB 种子键（宝箱所在的全局格子坐标）
 * @param mats 素材候选（宝箱所在区域的普通素材）；空列表时不掉素材
 * 随机序列的位置：0 金币；1 选素材；2 素材数量；之后是装备（rollItems）
 */
export function rollChest(level: number, keyA: number, keyB: number, salt: number, mats: readonly string[],
    out: DropResult, ctx?: DropContext): DropResult {
    clearResult(out, ctx);
    const stream = int(keyA, keyB, salt + CHEST_MIX_OFFSET, MIX_RANGE);
    let i = 0;
    const g = NORMAL_GOLD[0] + (NORMAL_GOLD[1] - NORMAL_GOLD[0]) * hash(i++, stream, salt);
    out.gold = Math.round(g * goldLevelMul(level) * CHEST_TABLE.goldMul);
    const rm = hash(i++, stream, salt), rn = hash(i++, stream, salt);
    if (mats.length > 0) {
        const e = out.mats[out.matCount++];
        e.id = mats[Math.min(mats.length - 1, Math.floor(rm * mats.length))];
        e.count = intIn(CHEST_MAT_COUNT, rn);
    }
    rollItems(CHEST_TABLE, level, stream, i, salt, ctx, out);
    return out;
}
