/**
 * 区域等级（任务 3.1，设计 02 §5、§10；设计 15 §2）：世界坐标处的怪物等级 / 掉落等级。
 *
 * - areaLevelAt(wx, wz)：纯函数（除了注入的首领巢穴），确定性，返回整数。怪物生成时调用一次，不扫描块。
 * - 等级段在 data/Areas.ts；本文件负责把"位置"换算成段内的深度 0~1：
 *   · 出生单元的中间 9 个区域、外圈单元的中间区域：深度 = √(中心项 × 道路项)（data/Areas 的 areaDepth）。
 *     中心项按扭曲坐标里到区域中心的距离；道路项按到道路的近似距离（见 roadDistance）。
 *   · 四域：深度 = 离中间 3×3 区域的距离 / 域的厚度（"靠近中间一侧 38，最外侧 52"），不看道路。
 *   · 界山：深度 = 1 − 到单元接缝（山脊）的距离 / SEAM_HALF，山脊处取上限。
 * - 首领巢穴（3.6 / 3.11 之后才有位置）：setBossLair(x, z) 注入，同一区域里的点按 data/Areas 的规则提高到上限附近。
 *   没注入时，"靠近首领"用"离区域中心远"代替。
 * - 外圈单元：t = |ux| + |uz|（设计 15 §2），基础等级 60 + 6 × (t − 1)，加区域偏移。
 *   界山两侧的单元层级一定差 1，界山按较低的那一层算；较低一层是出生单元（t = 0）时就是出生单元的界山（52–60）。
 *
 * 依赖 world/（Biome 的区域判定、WorldGen 的路面判定、Areas 的区域名），不依赖 Laya，tools/ 里可以直接测。
 */
import {
    HOME_AREA_BANDS, HOME_DOMAIN_BAND, HOME_SEAM_BAND, LevelBand, OUTER_CENTER_OFFSET, OUTER_DOMAIN_OFFSET, OUTER_SEAM_OFFSET,
    ROAD_FAR, ROAD_NEAR, CENTER_FAR, CENTER_NEAR, areaDepth, bossProximity, levelInBand, outerBaseLevel, ramp,
} from "../../data/Areas";
import { AREA, AreaRef, SEAM_HALF, Slot, UNIT, areaOf, newAreaRef, warped } from "../../world/Biome";
import { areaName } from "../../world/Areas";
import { REGION, onRegularRoad } from "../../world/WorldGen";

/** 中间 3×3 区域的外边线到单元中心的距离（米，扭曲坐标） */
const INNER_EDGE = 1.5 * AREA;
/** 四域的外边线（界山内侧）到单元中心的距离（米，扭曲坐标） */
const DOMAIN_OUTER = UNIT / 2 - SEAM_HALF;

/** 单元层级 t = |ux| + |uz|（设计 15 §2） */
export function unitTier(ux: number, uz: number): number {
    return Math.abs(ux) + Math.abs(uz);
}

/**
 * 到道路的近似距离（米，世界坐标）。WorldGen 没有导出"到最近道路的距离"，也不能改 WorldGen，所以：
 * - 在主干道 / 小路的路面上（onRegularRoad，读的是块的道路缓存）：0；
 * - 否则按道路网格近似：主干道连接相邻大区（REGION = 512 米）的枢纽，枢纽在大区中心附近，
 *   所以主干道大致沿 x = k·REGION、z = k·REGION 两组直线走，取到最近一条线的距离。
 * 枢纽抖动最多 ±0.2 个大区、主干道会弯，误差约 100 米以内；这个误差只影响段内的高低，不会越出等级段。
 */
export function roadDistance(wx: number, wz: number): number {
    if (onRegularRoad(wx, wz)) return 0;
    const dx = Math.abs(wx - Math.round(wx / REGION) * REGION);
    const dz = Math.abs(wz - Math.round(wz / REGION) * REGION);
    return dx < dz ? dx : dz;
}

// ───────────────────────── 首领巢穴注入 ─────────────────────────

interface Lair { x: number; z: number; }
/** 区域编号 -> 这个区域的首领巢穴（世界坐标）。一个区域一个巢穴，后注入的替换前一个 */
const lairs = new Map<number, Lair>();
const lairRef = newAreaRef();

/**
 * 注入一个首领巢穴的位置（世界坐标，米），按所在区域登记。给 3.6 的 BossLair / 3.11 的场景摆放用。
 * 返回注销函数。巢穴只影响它所在的区域
 */
export function setBossLair(x: number, z: number): () => void {
    const key = areaOf(x, z, lairRef).key;
    const lair = { x, z };
    lairs.set(key, lair);
    return () => { if (lairs.get(key) === lair) lairs.delete(key); };
}

/** 清掉全部注入的巢穴（测试、重建场景用） */
export function clearBossLairs(): void {
    lairs.clear();
}

// ───────────────────────── 区域等级 ─────────────────────────

/** areaLevelAt 的详细结果（DEBUG 用） */
export interface AreaLevelInfo {
    area: AreaRef;
    /** 等级段 */
    lo: number;
    hi: number;
    /** 段内深度 0~1 */
    depth: number;
    level: number;
}

export function newAreaLevelInfo(): AreaLevelInfo {
    return { area: newAreaRef(), lo: 1, hi: 1, depth: 0, level: 1 };
}

/** 中间区域的深度：√(中心项 × 道路项)，有巢穴时按首领项提高。(x,z) 是扭曲坐标 */
function centerDepth(a: AreaRef, x: number, z: number, wx: number, wz: number): number {
    const ax = a.slot % 3 - 1, az = Math.floor(a.slot / 3) - 1;
    const cx = a.ux * UNIT + ax * AREA, cz = a.uz * UNIT + az * AREA;
    const center = ramp(Math.hypot(x - cx, z - cz), CENTER_NEAR, CENTER_FAR);
    const road = center > 0 ? ramp(roadDistance(wx, wz), ROAD_NEAR, ROAD_FAR) : 0;
    const lair = lairs.get(a.key);
    const boss = lair ? bossProximity(Math.hypot(wx - lair.x, wz - lair.z)) : null;
    return areaDepth(center, road, boss);
}

/** 四域的深度：离中间 3×3 区域越远越深。(x,z) 是扭曲坐标 */
function domainDepth(a: AreaRef, x: number, z: number): number {
    const lx = Math.abs(x - a.ux * UNIT), lz = Math.abs(z - a.uz * UNIT);
    return ramp(lx > lz ? lx : lz, INNER_EDGE, DOMAIN_OUTER);
}

/** 界山的深度：离山脊（单元接缝）越近越深。(x,z) 是扭曲坐标 */
function seamDepth(a: AreaRef, x: number, z: number): number {
    const d = a.slot === Slot.SeamX ? Math.abs(x - (a.ux * UNIT + UNIT / 2)) : Math.abs(z - (a.uz * UNIT + UNIT / 2));
    return 1 - ramp(d, 0, SEAM_HALF);
}

function setBand(out: AreaLevelInfo, lo: number, hi: number): void {
    out.lo = lo;
    out.hi = hi;
}

/** 世界坐标处的区域等级和明细，写到 out */
export function areaLevelInfo(wx: number, wz: number, out: AreaLevelInfo): AreaLevelInfo {
    const a = areaOf(wx, wz, out.area);
    // areaOf 刚算过扭曲坐标，还在 warped 里
    const x = warped.x, z = warped.z;
    const t = unitTier(a.ux, a.uz);
    let depth: number;
    if (a.slot < Slot.North) {
        depth = centerDepth(a, x, z, wx, wz);
        if (t === 0) setBand(out, HOME_AREA_BANDS[a.slot].lo, HOME_AREA_BANDS[a.slot].hi);
        else setBand(out, outerBaseLevel(t) + OUTER_CENTER_OFFSET[0], outerBaseLevel(t) + OUTER_CENTER_OFFSET[1]);
    } else if (a.slot <= Slot.West) {
        depth = domainDepth(a, x, z);
        if (t === 0) setBand(out, HOME_DOMAIN_BAND.lo, HOME_DOMAIN_BAND.hi);
        else setBand(out, outerBaseLevel(t) + OUTER_DOMAIN_OFFSET[0], outerBaseLevel(t) + OUTER_DOMAIN_OFFSET[1]);
    } else {
        depth = seamDepth(a, x, z);
        // 接缝另一侧的单元：SeamX 在东边 (ux+1, uz)，SeamZ 在南边 (ux, uz+1)
        const t2 = a.slot === Slot.SeamX ? unitTier(a.ux + 1, a.uz) : unitTier(a.ux, a.uz + 1);
        const low = t < t2 ? t : t2;
        if (low === 0) setBand(out, HOME_SEAM_BAND.lo, HOME_SEAM_BAND.hi);
        else setBand(out, outerBaseLevel(low) + OUTER_SEAM_OFFSET[0], outerBaseLevel(low) + OUTER_SEAM_OFFSET[1]);
    }
    out.depth = depth;
    out.level = levelInBand(out.lo, out.hi, depth);
    return out;
}

const tmpInfo = newAreaLevelInfo();

/**
 * 世界坐标 (wx, wz) 处的区域等级（整数，级）。确定性：同一个点、同样的巢穴注入，结果永远相同。
 * 怪物生成时调用一次；掉落、宝箱的"区域等级"也用它
 */
export function areaLevelAt(wx: number, wz: number): number {
    return areaLevelInfo(wx, wz, tmpInfo).level;
}

/** 等级段的显示："1–6" */
function bandText(lo: number, hi: number): string {
    return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

/** DEBUG 读数："长风原 · 等级 3（段 1–6）" */
export function describeAreaLevel(x: number, z: number): string {
    const r = areaLevelInfo(x, z, tmpInfo);
    return `${areaName(r.area)} · 等级 ${r.level}（段 ${bandText(r.lo, r.hi)}）`;
}

/** 区域的等级段（出生单元的中间区域；给 configCheck / 测试核对用） */
export function homeBand(slot: number): LevelBand | null {
    return slot >= 0 && slot < HOME_AREA_BANDS.length ? HOME_AREA_BANDS[slot] : null;
}
