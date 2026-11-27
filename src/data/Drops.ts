/**
 * 掉落表（阶段 1：只有金币和素材）和掉落物的玩法数值。
 * 来源：设计/16-经济与掉落.md §3.1（DropTable 结构）、§3.4（素材掉落）、§4（金币流）、§7（掉落物实体）；
 * 设计/10-采集与制作.md §3.1（长风原普通素材）；设计/23-性能预算.md §3（掉落物光柱上限）。任务 1.6 新建。
 *
 * - 结构沿用设计 16 §3.1 的 DropTable，阶段 1 只用 gold 和 mats 两个字段；rolls、quality、guaranteed 在 2.3 加。
 * - 掉落计算 rollDrop() 是纯函数：给定怪物种类、等级、是否精英、两个整数种子键，结果固定（实现计划 §3.1 第 1 条）。
 *   随机数只用 core/Rng 的 hash（基于 hash2 和世界 SEED），不用 Math.random。
 * - 标"1.6 定"的数值是设计没有写、由本任务定的，运行验收时可以按手感调。
 *
 * 只依赖 core/（实现计划 §2.1），不依赖 Laya。
 */
import { hash, int } from "../core/Rng";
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

/** 一种怪物的掉落表（阶段 1 子集） */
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
 * 精英金币倍数（1.6 定）。设计 16 §4 把精英金币和宝箱合在一起算（2000/小时），没有给单只的倍数；
 * 阶段 1 还没有精英（1.4 才在事件里带 elite），先按 ×1，2.3（掉落表完整版）再定。
 */
export const ELITE_GOLD_MUL = 1;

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

// ───────────────────────── 掉落计算（纯函数） ─────────────────────────

/**
 * 掉落随机的用途常量。core/Rng 的约定是 salt = 世界 SEED + 每种用途一个固定常量；
 * data/ 不能 import world/WorldConfig 的 SEED，所以由调用方（game/items/Loot）传入 SEED + LOOT_SALT
 */
export const LOOT_SALT = 160601;
/** 把两个种子键混成一个整数时，salt 再加的偏移（和取随机数的 salt 区分开） */
const LOOT_MIX_OFFSET = 1;
/** 混合后的整数范围 */
const MIX_RANGE = 0x7fffffff;

/** 一次掉落里最多的素材条目数（DropResult 预分配用） */
export const MAX_MAT_ENTRIES = 4;

/** 掉落结果。由调用方预分配并复用（帧循环里不 new） */
export interface DropResult {
    /** 金币数 */
    gold: number;
    /** 素材条目数（mats 的前 matCount 项有效） */
    matCount: number;
    /** 素材条目：id 和数量 */
    mats: { id: string; count: number }[];
}

/** 新建一个空的 DropResult（初始化时调用一次） */
export function newDropResult(): DropResult {
    const mats: { id: string; count: number }[] = [];
    for (let i = 0; i < MAX_MAT_ENTRIES; i++) mats.push({ id: "", count: 0 });
    return { gold: 0, matCount: 0, mats };
}

/** 金币的等级系数 1.09^(L−1)；等级小于 1 按 1 */
export function goldLevelMul(level: number): number {
    return Math.pow(GOLD_GROWTH, Math.max(1, level) - 1);
}

/** 区间 [lo, hi] 内的整数，r ∈ [0,1) */
function intIn(range: readonly [number, number], r: number): number {
    return range[0] + Math.floor(r * (range[1] - range[0] + 1));
}

/**
 * 计算一只怪物的掉落（纯函数，结果写进 out 并返回 out）。
 * @param kind 怪物种类；没有掉落表时金币为 0、不掉素材
 * @param level 怪物等级
 * @param elite 是否精英：素材 100% 掉 2~3 个（设计 16 §3.4）
 * @param keyA 种子键 1（怪物唯一编号；没有时由调用方用位置代替）
 * @param keyB 种子键 2（击杀序号）
 * @param salt 随机用途的 salt，游戏里是 SEED + LOOT_SALT
 * 同样的 (kind, level, elite, keyA, keyB, salt) 永远得到同样的结果。keyA、keyB 按 32 位整数取（hash2 的约定）。
 */
export function rollDrop(kind: string, level: number, elite: boolean, keyA: number, keyB: number, salt: number,
    out: DropResult): DropResult {
    out.gold = 0;
    out.matCount = 0;
    const t = Object.prototype.hasOwnProperty.call(DROP_TABLES, kind) ? DROP_TABLES[kind] : undefined;
    if (!t) return out;
    // 两个键混成一个序列编号，第 i 个随机数 = hash(i, stream, salt)
    const stream = int(keyA, keyB, salt + LOOT_MIX_OFFSET, MIX_RANGE);
    let i = 0;
    const g = t.gold[0] + (t.gold[1] - t.gold[0]) * hash(i++, stream, salt);
    out.gold = Math.round(g * goldLevelMul(level) * (elite ? ELITE_GOLD_MUL : 1));
    for (const m of t.mats) {
        // 每项固定消耗两个随机数（概率、数量），保证后面的条目不受前面是否掉落影响
        const rc = hash(i++, stream, salt), rn = hash(i++, stream, salt);
        const chance = elite ? ELITE_MAT_CHANCE : m.chance;
        if (rc >= chance || out.matCount >= MAX_MAT_ENTRIES) continue;
        const e = out.mats[out.matCount++];
        e.id = m.id;
        e.count = intIn(elite ? ELITE_MAT_COUNT : m.count, rn);
    }
    return out;
}
