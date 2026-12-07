/**
 * 阶段 5 的地形印章（任务 5.10，设计 05 §5.2）：山体台地、灵桥；5.18 加了小岛、雷门通道。
 *
 * 和 world/LockStamps 的"一圈环"不同：
 * - 山体台地改的是**高度**：挂在 WorldGen 的高度钩子（setHeightHook）上，把一块圆形区域抬成平顶台地，四周是陡坡。
 *   判定"算不算台地"按设计 05 §5.2：高出周围 ≥ TERRACE_RISE_MIN 米，四周坡度不可行走（≥ TERRACE_SLOPE_MIN）。
 * - 灵桥改的是**格子**：在一段水面或深谷上铺一条 SpiritBridge 格子，挂在 WorldGen 的印章钩子（setChunkStamp）上。
 *   约束按设计 05 §5.2：跨越 ≥ SPIRIT_BRIDGE_SPAN_CELLS 格；两端周围 SPIRIT_BRIDGE_LAUNCH_RADIUS 米内没有高于
 *   SPIRIT_BRIDGE_LAUNCH_MAX 米的起飞点（否则滑翔能从低处飞过，灵桥锁不住）。放不下时不缩短、不铺，报原因。
 *
 * 数值写在本文件（5.10 的写入范围不含 data/），设计原文出处写在每个常量上；
 * 滑翔比用 data/Locomotion 的 GLIDE_SPEED / GLIDE_DESCENT 算，不写死 8。
 * 确定性：只读注册时固定的数据，不用随机数和时间。只依赖 world/、data/，不依赖 game/ 和 Laya。
 */
import { CLIMB_STAND_SLOPE, GLIDE_DESCENT, GLIDE_SPEED } from "../data/Locomotion";
import { CELL, CHUNK_CELLS, Cell, chunkKey } from "./WorldConfig";
import { ChunkData, HeightHook, WATER_Y, baseTerrainHeight } from "./WorldGen";

// ───────────────────────── 数值（设计 05 §5.2） ─────────────────────────

/**
 * 台地必须高出周围这么多（米，设计 05 §5.2"高出周围 ≥ 8 米"）。
 * 同一行的"8 米以下不能起滑"也是这个数：高出 7 米不算台地。
 */
export const TERRACE_RISE_MIN = 8;
/**
 * 台地四周算陡坡的坡度（高度差 / 水平距离）。设计只写"四周坡度不可行走"，没给数字；
 * 直接引用 data/Locomotion 的 CLIMB_STAND_SLOPE（5.1 定 0.5）：比它缓的坡按步行能走上去，所以台地四周必须不缓于它。
 */
export const TERRACE_SLOPE_MIN = CLIMB_STAND_SLOPE;
/** 量"周围的地面"时从坡脚再往外量多远（米）。设计没规定，5.10 自定：两格 */
export const TERRACE_SAMPLE_OUT = 4;
/** 量周围地面和坡度时沿圆周取的方向数。设计没规定，5.10 自定 */
export const TERRACE_DIRECTIONS = 16;
/** 灵桥跨越的水面或深谷至少这么多格（设计 05 §5.2"宽 ≥ 10 格（20 米）"） */
export const SPIRIT_BRIDGE_SPAN_CELLS = 10;
/** 灵桥两端周围这么远（米）以内检查起飞点（设计 05 §5.2"周围 3 米内"） */
export const SPIRIT_BRIDGE_LAUNCH_RADIUS = 3;
/** 灵桥两端周围允许的最高起飞点（米，相对桥头地面，设计 05 §5.2"没有高于 2 米的起点"） */
export const SPIRIT_BRIDGE_LAUNCH_MAX = 2;

/** 滑翔比：水平距离 / 下降高度 = 16 / 2 = 8（设计 05 §4.3"滑翔距离 ≈ 高度 × 8"），由 data/Locomotion 算 */
export const GLIDE_RATIO = GLIDE_SPEED / GLIDE_DESCENT;

/** 从高出 drop 米的地方起飞，最远能滑多少米（水平）。drop ≤ 0 时为 0 */
export function glideReach(drop: number): number {
    return drop > 0 ? drop * GLIDE_RATIO : 0;
}

// ───────────────────────── 山体台地 ─────────────────────────

/** 一块台地：圆形平顶，中心 (x,z)，平顶半径 radius 米，顶面比圆内原地面最高处再高 rise 米，坡宽 slope 米 */
export interface TerraceInfo {
    id: string;
    x: number;
    z: number;
    /** 平顶半径（米） */
    radius: number;
    /** 顶面比圆内原地面最高处高多少（米）；判定看的是比周围高多少，见 checkTerrace */
    rise: number;
    /** 坡的水平宽度（米）：从平顶边缘到坡脚。坡度约为 rise / slope */
    slope: number;
}

/** 台地顶面的绝对高度：圆内原地面的最高处 + rise（用 baseTerrainHeight，不受钩子自己影响） */
export function terraceTop(t: TerraceInfo): number {
    let top = -Infinity;
    const r = t.radius;
    for (let dz = -r; dz <= r; dz += CELL)
        for (let dx = -r; dx <= r; dx += CELL)
            if (dx * dx + dz * dz <= r * r) top = Math.max(top, baseTerrainHeight(t.x + dx, t.z + dz));
    return top + t.rise;
}

/**
 * 台地在 (wx,wz) 处的高度：平顶内是 top，坡上从 top 线性降到原地面，坡脚以外不改（返回 h）。
 * 只抬高不压低：取 max(原高度, 坡面)，原来更高的山不会被削平。距离的连续函数，块与块之间没有接缝。
 */
export function terraceHeightAt(t: TerraceInfo, top: number, wx: number, wz: number, h: number): number {
    const d = Math.hypot(wx - t.x, wz - t.z);
    if (d <= t.radius) return Math.max(h, top);
    const foot = t.radius + t.slope;
    if (d >= foot) return h;
    const f = (foot - d) / t.slope;   // 平顶边缘 1，坡脚 0
    return Math.max(h, h + (top - h) * f);
}

/** checkTerrace 的结果 */
export interface TerraceCheck {
    ok: boolean;
    /** 顶面最低处比周围最高处高出多少（米） */
    rise: number;
    /** 四周最缓的坡度 */
    minSlope: number;
    errors: string[];
}

/**
 * 台地判定（设计 05 §5.2"高出周围 ≥ 8 米，四周坡度不可行走"）。heightAt 是挂上台地后的地面高度。
 * - 高出周围：平顶边缘一圈的最低处，比坡脚和坡脚外 TERRACE_SAMPLE_OUT 米两圈的最高处高 ≥ TERRACE_RISE_MIN 米；
 * - 四周陡坡：每个方向上，从平顶边缘到坡脚的平均坡度 ≥ TERRACE_SLOPE_MIN。
 * 两条都满足才算台地。高出 7 米（差一米）不算。
 */
export function checkTerrace(t: Pick<TerraceInfo, "x" | "z" | "radius" | "slope">,
    heightAt: (wx: number, wz: number) => number): TerraceCheck {
    const errors: string[] = [];
    const foot = t.radius + t.slope, out = foot + TERRACE_SAMPLE_OUT;
    let topMin = Infinity, aroundMax = -Infinity, minSlope = Infinity;
    for (let i = 0; i < TERRACE_DIRECTIONS; i++) {
        const a = (i / TERRACE_DIRECTIONS) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const hTop = heightAt(t.x + c * t.radius, t.z + s * t.radius);
        const hFoot = heightAt(t.x + c * foot, t.z + s * foot);
        const hOut = heightAt(t.x + c * out, t.z + s * out);
        topMin = Math.min(topMin, hTop);
        aroundMax = Math.max(aroundMax, hOut, hFoot);
        minSlope = Math.min(minSlope, t.slope > 0 ? (hTop - hFoot) / t.slope : Infinity);
    }
    const rise = topMin - aroundMax;
    // 1e-6：采样点正好落在圆上时 hypot 有舍入误差，"高出 8 米"不能因为少了 1e-15 米就判不合格
    if (!(rise >= TERRACE_RISE_MIN - 1e-6)) errors.push(`高出周围 ${rise.toFixed(1)} 米，应 ≥ ${TERRACE_RISE_MIN} 米`);
    if (!(minSlope >= TERRACE_SLOPE_MIN - 1e-6)) errors.push(`四周最缓的坡度 ${minSlope.toFixed(2)}，应 ≥ ${TERRACE_SLOPE_MIN}（陡坡不可走）`);
    return { ok: errors.length === 0, rise, minSlope, errors };
}

/**
 * 台地注册表：add 登记台地并返回判定结果，hook 挂到 WorldGen.setHeightHook。
 * 登记时就算好每块台地的顶面高度（之后不再变），钩子里只做距离比较，块边上算出同样的值。
 * 不合格的台地不登记（设计 05 §5.2 的约束；放不下就不抬，由调用方报错）。
 */
export class TerraceRegistry {
    readonly all: TerraceInfo[] = [];
    private tops: number[] = [];

    add(t: TerraceInfo): TerraceCheck {
        const top = terraceTop(t);
        const r = checkTerrace(t, (wx, wz) => terraceHeightAt(t, top, wx, wz, baseTerrainHeight(wx, wz)));
        if (!r.ok) return r;
        this.all.push(t);
        this.tops.push(top);
        return r;
    }

    /** 高度钩子：依次叠加覆盖到 (wx,wz) 的台地；范围外原样返回 h */
    hook: HeightHook = (wx, wz, h) => {
        for (let i = 0; i < this.all.length; i++) {
            const t = this.all[i];
            const foot = t.radius + t.slope;
            if (Math.abs(wx - t.x) >= foot || Math.abs(wz - t.z) >= foot) continue;
            h = terraceHeightAt(t, this.tops[i], wx, wz, h);
        }
        return h;
    };

    /**
     * 印章钩子：坡上的格子改成山体（Mountain）。格子模型里"不可走"就是山体：
     * 本作的可走性只看格子类型、不看高度，坡上不改格子的话不带攀爬也能直接走上台地（设计 05 §5.2"四周坡度不可行走"）。
     * 格子中心落在 (平顶半径, 坡脚] 之间的算坡；水不改（台地脚下是水时仍是水，游泳上不去，坡面另有山体挡着）。
     * 平顶上的格子不动。挂在锁点之后：setChunkStamp([towns.stamp, locks.stamp, terraces.stamp, bridges.stamp])。
     */
    stamp = (data: ChunkData): void => {
        if (this.all.length === 0) return;
        const N = CHUNK_CELLS, gx0 = data.cx * N, gz0 = data.cz * N;
        for (const t of this.all) {
            const foot = t.radius + t.slope;
            if (t.x + foot < gx0 * CELL || t.x - foot > (gx0 + N) * CELL ||
                t.z + foot < gz0 * CELL || t.z - foot > (gz0 + N) * CELL) continue;
            for (let lz = 0; lz < N; lz++)
                for (let lx = 0; lx < N; lx++) {
                    const d = Math.hypot((gx0 + lx + 0.5) * CELL - t.x, (gz0 + lz + 0.5) * CELL - t.z);
                    if (d <= t.radius || d > foot) continue;
                    const i = lz * N + lx;
                    if (data.kinds[i] !== Cell.Water) data.kinds[i] = Cell.Mountain;
                }
        }
    };

    /** (wx,wz) 在某块台地的平顶上（小地图给台地着色用） */
    onTop(wx: number, wz: number): boolean {
        for (const t of this.all) {
            const dx = wx - t.x, dz = wz - t.z;
            if (dx * dx + dz * dz <= t.radius * t.radius) return true;
        }
        return false;
    }

    /** 和窗口 [x0,x1]×[z0,z1]（米）有重叠的台地（lockAudit 判断"附近有没有台地"用） */
    near(x0: number, z0: number, x1: number, z1: number): TerraceInfo[] {
        return this.all.filter(t => {
            const r = t.radius + t.slope;
            return t.x + r >= x0 && t.x - r <= x1 && t.z + r >= z0 && t.z - r <= z1;
        });
    }
}

// ───────────────────────── 灵桥 ─────────────────────────

/** 一座灵桥：从格子 (gx,gz) 沿 x 或 z 方向铺 length 格，宽 width 格 */
export interface SpiritBridgeInfo {
    id: string;
    gx: number;
    gz: number;
    /** 沿 x（true）还是沿 z（false）延伸 */
    alongX: boolean;
    /** 桥长（格），两端桥头之间的整段 */
    length: number;
    /** 桥宽（格），缺省 1 */
    width?: number;
}

/** checkSpiritBridge 的结果 */
export interface BridgeCheck {
    ok: boolean;
    /** 桥下连续跨越的水面/深谷格数 */
    span: number;
    errors: string[];
}

/** 桥下算"要跨越"的格子：不带能力走不过去的水、山体、深谷（Chasm，5.18），桥头的陆地不算 */
export function isGap(kind: number): boolean {
    return kind === Cell.Water || kind === Cell.Mountain || kind === Cell.Chasm;
}

/**
 * 灵桥判定（设计 05 §5.2"灵桥跨越的深谷/水面：宽 ≥ 10 格（20 米）……要求周围 3 米内没有高于 2 米的起点"）：
 * - 跨越：桥下最长一段连续水面/深谷 ≥ SPIRIT_BRIDGE_SPAN_CELLS 格；
 * - 防滑翔：两端桥头周围 SPIRIT_BRIDGE_LAUNCH_RADIUS 米内，没有比桥头高出 SPIRIT_BRIDGE_LAUNCH_MAX 米以上的起飞点。
 * kindAt 是铺桥前的格子类型；heightAt 是地面高度。不合格时 ok = false，调用方不铺、不缩短。
 */
export function checkSpiritBridge(b: SpiritBridgeInfo, kindAt: (gx: number, gz: number) => number,
    heightAt: (wx: number, wz: number) => number): BridgeCheck {
    const errors: string[] = [];
    const dx = b.alongX ? 1 : 0, dz = b.alongX ? 0 : 1;
    let span = 0, run = 0;
    for (let i = 0; i < b.length; i++) {
        if (isGap(kindAt(b.gx + dx * i, b.gz + dz * i))) { run++; if (run > span) span = run; }
        else run = 0;
    }
    if (span < SPIRIT_BRIDGE_SPAN_CELLS) errors.push(`桥下只跨 ${span} 格，应 ≥ ${SPIRIT_BRIDGE_SPAN_CELLS} 格`);
    const ends: [number, number][] = [[b.gx, b.gz], [b.gx + dx * (b.length - 1), b.gz + dz * (b.length - 1)]];
    const r = SPIRIT_BRIDGE_LAUNCH_RADIUS;
    for (const [ex, ez] of ends) {
        const cx = (ex + 0.5) * CELL, cz = (ez + 0.5) * CELL;
        const base = heightAt(cx, cz);
        let hi = -Infinity;
        for (let oz = -r; oz <= r; oz++)
            for (let ox = -r; ox <= r; ox++)
                if (ox * ox + oz * oz <= r * r) hi = Math.max(hi, heightAt(cx + ox, cz + oz));
        if (hi - base > SPIRIT_BRIDGE_LAUNCH_MAX)
            errors.push(`桥头 (${ex}, ${ez}) 周围 ${r} 米内有高出 ${(hi - base).toFixed(1)} 米的起飞点，应 ≤ ${SPIRIT_BRIDGE_LAUNCH_MAX} 米`);
    }
    return { ok: errors.length === 0, span, errors };
}

/** 把一座灵桥铺到块上（只改桥覆盖的、落在本块里的格子），返回改了的格子数 */
export function stampSpiritBridge(data: ChunkData, b: SpiritBridgeInfo): number {
    const N = CHUNK_CELLS, gx0 = data.cx * N, gz0 = data.cz * N;
    const w = Math.max(1, b.width ?? 1);
    const dx = b.alongX ? 1 : 0, dz = b.alongX ? 0 : 1;
    let changed = 0;
    for (let i = 0; i < b.length; i++)
        for (let j = 0; j < w; j++) {
            const lx = b.gx + dx * i + dz * j - gx0, lz = b.gz + dz * i + dx * j - gz0;
            if (lx < 0 || lz < 0 || lx >= N || lz >= N) continue;
            const k = lz * N + lx;
            if (data.kinds[k] !== Cell.SpiritBridge) { data.kinds[k] = Cell.SpiritBridge; changed++; }
        }
    return changed;
}

/**
 * 灵桥注册表：add 先判定，合格的才登记，不合格的不铺并返回原因（放不下不缩短）。
 * stamp 挂到 WorldGen.setChunkStamp，约定在锁点之后：[towns.stamp, locks.stamp, bridges.stamp]。
 */
export class SpiritBridgeRegistry {
    readonly all: SpiritBridgeInfo[] = [];
    private byChunk = new Map<number, SpiritBridgeInfo[]>();
    /** 铺了灵桥的块坐标，成对存放 [cx0, cz0, cx1, cz1, …]（5.10 接线：昼夜切换后只重建这些块） */
    readonly chunks: number[] = [];

    add(b: SpiritBridgeInfo, kindAt: (gx: number, gz: number) => number,
        heightAt: (wx: number, wz: number) => number): BridgeCheck {
        const r = checkSpiritBridge(b, kindAt, heightAt);
        if (!r.ok) return r;
        this.all.push(b);
        const w = Math.max(1, b.width ?? 1);
        const x1 = b.gx + (b.alongX ? b.length - 1 : w - 1), z1 = b.gz + (b.alongX ? w - 1 : b.length - 1);
        const N = CHUNK_CELLS;
        for (let cz = Math.floor(b.gz / N); cz <= Math.floor(z1 / N); cz++)
            for (let cx = Math.floor(b.gx / N); cx <= Math.floor(x1 / N); cx++) {
                const key = chunkKey(cx, cz);
                let list = this.byChunk.get(key);
                if (!list) { list = []; this.byChunk.set(key, list); this.chunks.push(cx, cz); }
                list.push(b);
            }
        return r;
    }

    stamp = (data: ChunkData): void => {
        const list = this.byChunk.get(chunkKey(data.cx, data.cz));
        if (!list) return;
        for (const b of list) stampSpiritBridge(data, b);
    };
}

// ───────────────────────── 小岛（5.18 任务 3：把长灵桥分段） ─────────────────────────

/** 一座小岛：圆心 (x,z)、半径 radius（米）。圆里的水改成草地，地面抬到水面以上 */
export interface IsletInfo {
    id: string;
    x: number;
    z: number;
    radius: number;
}

/** 小岛顶面比水面高多少（米） */
export const ISLET_ABOVE_WATER = 0.6;
/** 小岛外沿的水下斜坡宽度（米）：从顶面线性降回原湖底，高度连续 */
export const ISLET_RAMP = 4;

/** 小岛在 (wx,wz) 处的地面高度，h 是原高度；只抬不压，范围外原样 */
export function isletHeightAt(t: IsletInfo, wx: number, wz: number, h: number): number {
    const top = WATER_Y + ISLET_ABOVE_WATER;
    if (h >= top) return h;
    const d = Math.hypot(wx - t.x, wz - t.z);
    if (d <= t.radius) return top;
    if (d >= t.radius + ISLET_RAMP) return h;
    const f = (t.radius + ISLET_RAMP - d) / ISLET_RAMP;
    return h + (top - h) * f;
}

/**
 * 小岛注册表：stamp 把格子中心在圆里的水（Water）改成草地，hook 抬高地面。
 * 挂法：印章 [聚落, 锁点, 台地坡环, 小岛, 灵桥]（灵桥登记时要看到小岛），高度钩子 [台地, 小岛, 锁点深谷]。
 */
export class IsletRegistry {
    readonly all: IsletInfo[] = [];

    add(t: IsletInfo) {
        this.all.push(t);
    }

    hook: HeightHook = (wx, wz, h) => {
        for (const t of this.all) {
            const r = t.radius + ISLET_RAMP;
            if (Math.abs(wx - t.x) >= r || Math.abs(wz - t.z) >= r) continue;
            h = isletHeightAt(t, wx, wz, h);
        }
        return h;
    };

    stamp = (data: ChunkData): void => {
        if (this.all.length === 0) return;
        const N = CHUNK_CELLS, gx0 = data.cx * N, gz0 = data.cz * N;
        for (const t of this.all) {
            if (t.x + t.radius < gx0 * CELL || t.x - t.radius > (gx0 + N) * CELL ||
                t.z + t.radius < gz0 * CELL || t.z - t.radius > (gz0 + N) * CELL) continue;
            for (let lz = 0; lz < N; lz++)
                for (let lx = 0; lx < N; lx++) {
                    const d = Math.hypot((gx0 + lx + 0.5) * CELL - t.x, (gz0 + lz + 0.5) * CELL - t.z);
                    if (d > t.radius) continue;
                    const i = lz * N + lx;
                    if (data.kinds[i] === Cell.Water) data.kinds[i] = Cell.Grass;
                }
        }
    };
}

// ───────────────────────── 白天残桥、夜晚完整（画面） ─────────────────────────

/** 白天每端露出的残段占整座桥长的比例。设计只写"白天只出现半透明的残桥，夜晚才完整"，没给比例，5.10 自定 */
export const SPIRIT_BRIDGE_DAY_FRACTION = 0.3;

/**
 * 灵桥上的一格白天看不看得见（设计 05 §4.4"夜晚灵桥更长：白天只出现半透明的残桥，夜晚才完整"；07 §3.2"夜晚：灵桥完整"）。
 * pos 是这格在一段连续灵桥里的位置（0 起），len 是这段的格数。白天两端各露出 ceil(len × 0.3) 格，中间断开；夜晚全部显示。
 * 只影响画面，不影响可走（5.2 定：可走只看灵视开关）。确定性，不随机。
 */
export function spiritBridgeDayVisible(pos: number, len: number): boolean {
    if (len <= 0) return false;
    const stub = Math.ceil(len * SPIRIT_BRIDGE_DAY_FRACTION);
    return Math.min(pos, len - 1 - pos) < stub;
}

// ───────────────────────── 雷门通道（5.18 断云崖捷径） ─────────────────────────

/** 雷门通道（同 data/Terrain 的 ThunderPassDef） */
export interface ThunderPassInfo {
    id: string;
    ex: number;
    ez: number;
    wx: number;
    wz: number;
    halfWidth: number;
    gateFrom: number;
    gateLen: number;
}

/** 通道两侧地面接回原地形的斜坡宽度（米），同 data/Terrain 的 THUNDER_PASS_RAMP */
const PASS_RAMP = 4;

function passCoord(t: ThunderPassInfo, x: number, z: number): { a: number; p: number; len: number } {
    const len = Math.hypot(t.wx - t.ex, t.wz - t.ez), ux = (t.wx - t.ex) / len, uz = (t.wz - t.ez) / len;
    const dx = x - t.ex, dz = z - t.ez;
    return { a: dx * ux + dz * uz, p: Math.abs(-dx * uz + dz * ux), len };
}

/**
 * 雷门通道注册表（5.18）。add 时按原地形（baseTerrainHeight，不经钩子）记下两端高度。
 * - stamp：通道格子（格子中心离轴线 ≤ halfWidth、沿轴线在 [0, 长度]）铺成道路，门那一段（[gateFrom, gateFrom + gateLen)）铺岩石；
 *   门的格子由机关表的雷石打开（WorldEdits 存档，不在这里）。通道两侧保持原来的山体：带攀爬本来就能翻过这道山脊，
 *   通道只是捷径，门锁的是"不带攀爬时少绕的那段路"。
 *   通道和门的格子划分和 data/Terrain 的 thunderPassPart 同一套几何（测试核对）。
 * - hook：离轴线 ≤ halfWidth + CELL 的地面压成两端高度的直线插值，再往外 PASS_RAMP 米斜坡接回原地面。
 * 挂法：印章 [聚落, 锁点, 台地坡环, 小岛, 雷门通道, 灵桥]，高度钩子 [台地, 小岛, 雷门通道, 锁点深谷]。
 */
export class ThunderPassRegistry {
    readonly all: ThunderPassInfo[] = [];
    private ends: [number, number][] = [];

    add(t: ThunderPassInfo, heightAt: (wx: number, wz: number) => number = baseTerrainHeight) {
        this.all.push(t);
        this.ends.push([heightAt(t.ex, t.ez), heightAt(t.wx, t.wz)]);
    }

    hook: HeightHook = (wx, wz, h) => {
        for (let i = 0; i < this.all.length; i++) {
            const t = this.all[i];
            const c = passCoord(t, wx, wz), flat = t.halfWidth + CELL, edge = flat + PASS_RAMP;
            if (c.a < -edge || c.a > c.len + edge || c.p > edge) continue;
            const f = Math.min(1, Math.max(0, c.a / c.len));
            const y = this.ends[i][0] + (this.ends[i][1] - this.ends[i][0]) * f;
            // 离压平区（沿轴线 [0, len]、离轴线 ≤ flat 的长方形）多远
            const d = Math.hypot(Math.max(0, -c.a, c.a - c.len), Math.max(0, c.p - flat));
            if (d >= PASS_RAMP) continue;
            h = y + (h - y) * (d / PASS_RAMP);
        }
        return h;
    };

    stamp = (data: ChunkData): void => {
        if (this.all.length === 0) return;
        const N = CHUNK_CELLS, gx0 = data.cx * N, gz0 = data.cz * N;
        for (const t of this.all) {
            const m = t.halfWidth + CELL;
            if (Math.max(t.ex, t.wx) + m < gx0 * CELL || Math.min(t.ex, t.wx) - m > (gx0 + N) * CELL ||
                Math.max(t.ez, t.wz) + m < gz0 * CELL || Math.min(t.ez, t.wz) - m > (gz0 + N) * CELL) continue;
            for (let lz = 0; lz < N; lz++)
                for (let lx = 0; lx < N; lx++) {
                    const c = passCoord(t, (gx0 + lx + 0.5) * CELL, (gz0 + lz + 0.5) * CELL);
                    if (c.a < 0 || c.a > c.len || c.p > t.halfWidth) continue;
                    data.kinds[lz * N + lx] = c.a >= t.gateFrom && c.a < t.gateFrom + t.gateLen ? Cell.Rock : Cell.Road;
                }
        }
    };
}
