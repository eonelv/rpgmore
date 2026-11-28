/**
 * 区域等级表和区域内插值公式（任务 3.1）。
 * 来源：设计/02-角色成长与数值.md §5（等级段、插值规则）；设计/15-外圈单元与无尽.md §2（外圈单元等级公式、区域偏移）；
 * 设计/08-区域设计.md §13（四域"靠近中间一侧 38，最外侧 52"）、§14（界山 52–60）。
 *
 * - 区域怎么划分在 world/Biome.ts（areaOf、Slot）。data/ 不能 import world/（实现计划 §2.1），
 *   所以 HOME_AREA_BANDS 按 Biome 的 Slot 下标排列（0~8 中间 3×3，顺序同 Biome 的 CENTER_BIOMES 和 world/Areas 的 HOME_NAMES），
 *   tools/test/arealevel.test.ts 核对名字和 world/Areas 的区域名一致。
 * - 区域内的位置怎么算成"深度"（0 = 下限，1 = 上限）在 game/world/AreaLevel.ts，本文件只放公式和参数（纯函数）。
 *
 * 只依赖 data/Balance（外圈公式），不依赖 Laya（实现计划 §2.1）。
 */
import { outerTierLevel } from "./Balance";

/** 一个等级段 [lo, hi]（级，含两端） */
export interface LevelBand {
    /** 区域名（只用来核对和显示） */
    readonly name: string;
    readonly lo: number;
    readonly hi: number;
}

/** 出生单元中间 3×3 个区域的等级段（按 Biome 的 Slot 下标 0~8），设计 02 §5 */
export const HOME_AREA_BANDS: readonly LevelBand[] = [
    { name: "栖霞谷", lo: 18, hi: 24 },
    { name: "苍龙岭", lo: 20, hi: 28 },
    { name: "迷雾林", lo: 14, hi: 20 },
    { name: "落日原", lo: 24, hi: 30 },
    { name: "长风原", lo: 1, hi: 6 },
    { name: "明月湖", lo: 10, hi: 16 },
    { name: "乱石林", lo: 28, hi: 34 },
    { name: "赤枫丘", lo: 6, hi: 12 },
    { name: "落星泽", lo: 32, hi: 38 },
];

/** 出生单元四个域的等级段：靠近中间一侧 38，最外侧 52（设计 02 §5、设计 08 §13） */
export const HOME_DOMAIN_BAND: LevelBand = { name: "四域", lo: 38, hi: 52 };

/** 出生单元四周界山的等级段：靠域的一侧 52，山脊（单元接缝）60（设计 02 §5、设计 08 §14 守关首领 60 级） */
export const HOME_SEAM_BAND: LevelBand = { name: "界山", lo: 52, hi: 60 };

/**
 * 外圈单元里各类区域相对单元基础等级的偏移 [下限, 上限]（级），设计 15 §2：
 * 中间区域 0~+4，四域 +4~+8，界山 +8~+10
 */
export const OUTER_CENTER_OFFSET: readonly [number, number] = [0, 4];
export const OUTER_DOMAIN_OFFSET: readonly [number, number] = [4, 8];
export const OUTER_SEAM_OFFSET: readonly [number, number] = [8, 10];

/**
 * 外圈单元第 t 层（t ≥ 1）的单元基础等级 60 + 6 × (t − 1)（设计 15 §2）；t < 1 按 1。
 * 公式本身在 data/Balance 的 outerTierLevel（设计 02 §7 已经转写过），这里只做取整和夹住，不重复写常量
 */
export function outerBaseLevel(t: number): number {
    return outerTierLevel(Math.max(1, Math.floor(t)));
}

// ───────────────────────── 区域内插值（设计 02 §5，3.1 定） ─────────────────────────

/**
 * 离区域中心这么远以内（米，扭曲坐标）算"区域中心"，中心项为 0。
 * 中间区域边长 1536 米，聚落和第一批刷怪点一般在中心 128 米内（3.1 定）
 */
export const CENTER_NEAR = 128;
/** 离区域中心这么远（米）中心项到 1：等于半个区域边长（AREA / 2），边线中点和四角都算"最深处" */
export const CENTER_FAR = 768;

/**
 * 离道路这么近以内（米）道路项为 0（取下限）。主干道半宽约 6.4 米，路两侧的空地也算"道路附近"（3.1 定）
 */
export const ROAD_NEAR = 24;
/**
 * 离道路这么远（米）道路项到 1。道路网按 512 米的大区铺（每个大区的枢纽之间修主干道），
 * 离最近一条网格线最远 256 米，取 200 米让大区四角附近一片都算"远离道路"（3.1 定）
 */
export const ROAD_FAR = 200;

/**
 * 首领巢穴：离巢穴这么近以内（米）首领项为 1（取上限），这么远以外为 0，中间线性。
 * 巢穴核心 80 米约等于一场首领战的场地加外围护卫；影响范围 700 米约半个区域（3.1 定）
 */
export const BOSS_CORE = 80;
export const BOSS_REACH = 700;
/**
 * 知道首领位置以后，"离中心远、离道路远"最多只能到等级段的这个比例，上限留给首领附近（3.1 定）。
 * 没有注入首领位置时不用它（离中心远就是上限）
 */
export const BOSS_KNOWN_EDGE_SHARE = 0.75;

/** 把 v 线性映射到 [0,1]：v ≤ a 为 0，v ≥ b 为 1 */
export function ramp(v: number, a: number, b: number): number {
    if (!(v > a)) return 0;
    if (v >= b) return 1;
    return (v - a) / (b - a);
}

/**
 * 区域内的深度（0 = 等级段下限，1 = 上限）：
 * - center：离区域中心的远近 0~1（ramp(离中心距离, CENTER_NEAR, CENTER_FAR)）
 * - road：离道路的远近 0~1（ramp(离道路距离, ROAD_NEAR, ROAD_FAR)）
 * - boss：靠近首领巢穴的程度 0~1；null 表示这个区域没有注入首领位置
 *
 * 没有首领位置：depth = √(center × road)（几何平均：两项都远才深，在路上或在中心都取下限；
 *   两项相等时 depth 就等于它。直接相乘的话两个 0~1 的数乘起来大多很小，一半以上的地方都是下限，见 docs/进度/3.1.md）。
 * 有首领位置：depth = max(BOSS_KNOWN_EDGE_SHARE × √(center × road), boss)（首领附近一定取上限，哪怕巢穴挨着路）。
 */
export function areaDepth(center: number, road: number, boss: number | null): number {
    const open = Math.sqrt(center * road);
    if (boss === null) return open;
    return Math.max(BOSS_KNOWN_EDGE_SHARE * open, boss);
}

/** 离巢穴 dist 米时的首领项 */
export function bossProximity(dist: number): number {
    return 1 - ramp(dist, BOSS_CORE, BOSS_REACH);
}

/**
 * 深度 depth（0~1）在等级段 [lo, hi] 里对应的整数等级：段里的 hi − lo + 1 个等级各占等长的深度区间，
 * 所以 lo 和 hi 和中间的等级一样宽（用四舍五入的话两端只有半格宽）。depth 越界时夹到 [0,1]
 */
export function levelInBand(lo: number, hi: number, depth: number): number {
    const d = depth > 0 ? (depth < 1 ? depth : 1) : 0;
    const span = hi - lo;
    return lo + Math.min(span, Math.floor(d * (span + 1)));
}
