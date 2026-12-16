import { fbm, hash2, ridgedFbm, valueNoise } from "./Noise";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, SEED, isWalkableKind } from "./WorldConfig";
import { BP, biomeParams } from "./Biome";

/**
 * 程序化世界生成（纯函数，确定性）。
 *
 * 道路网（稀疏）：
 * 1. 主干道：世界按 REGION（512 米）划分大区，每个大区有一个枢纽点（落在陆地上），
 *    相邻（上下左右）大区的枢纽之间修一条弯曲的主干道，路宽约 13 米。
 *    主干道只跨窄水面（修桥）；遇到大水面时依次尝试向两侧绕行，都绕不开就不修这一段。
 * 2. 小路：每个大区 0~2 条，从主干道中段分叉出去，路宽约 4 米，只跨很窄的溪流，
 *    遇到宽水面就在岸边结束。
 * 3. 草坡和山脊可走，陡壁需要攀爬，水面需要桥、冰或游泳。
 *
 * 连通性：不再保证任意两点可达（大湖、山脉会挡路）。
 * 块内被围住且不临山的小块空地会填成灌木；寻路找不到路时会走到离目标最近的可达位置。
 */

export const WATER_Y = -2.0;

/** 水位基准之上留出桥面和冰层的净空。 */
export const DECK_CLEARANCE = 0.15;

// 牧歌坪西溪绕过出生点西侧，穿主路后汇入浅潭。坐标固定在世界中。
function brookX(z: number): number {
    return -12 + 5 * Math.sin(z / 19) + 2 * Math.sin(z / 8);
}

/** 牧歌坪与外区平滑衔接。外区保持关卡摆放使用的原始水位与地形。 */
function pastureWeight(x: number, z: number): number {
    return (1 - smoothstep(90, 130, Math.abs(z))) * (1 - smoothstep(100, 180, Math.abs(x)));
}

export function waterY(x: number, z: number): number {
    const level = WATER_Y;
    if (x < -105 || x > 85 || z < -180 || z > 130) return level;
    const weight = (1 - smoothstep(35, 95, Math.abs(x + 10))) * (1 - smoothstep(90, 150, Math.abs(z + 24)));
    const stream = WATER_Y + 1.4 * (1 - smoothstep(12, 16, z)) + 1.8 * (1 - smoothstep(-32, -28, z));
    return level + weight * (stream - level);
}

/** 水体判定阈值（与 generateChunk 一致） */
export const WATER_NOISE = 0.36;
/** 沙地判定阈值：地形噪声在 [WATER_NOISE, SAND_NOISE) 之间是沙地（与 generateChunk 一致） */
export const SAND_NOISE = 0.395;
/** 小水坑被抬到这个噪声值（沙地，略高于水面） */
const POND_FLOOR = WATER_NOISE + 0.012;

/** 最近一次 terrainNoise 算出的、不含地貌偏移的原始地形噪声（成片石林按它判定，湖区、海区的石林不会消失或暴增） */
let lastRawNoise = 0;

/**
 * 地形噪声（大致在 [0,1)，加了地貌偏移后可能略超出），小于 WATER_NOISE 是水。
 * 原始噪声加上地貌的水面偏移（BP.Water）和细节噪声（BP.Detail）。
 * 只保留大尺度低洼处（前 2 层 octave 的噪声 coarse 足够低）的水；
 * coarse 不够低、只因为细节噪声凹下去形成的小水坑被抬到水面以上（变成沙地），这里也就不会修桥。
 * 沼泽（BP.Pond）保留这些小水坑。按 coarse 和地貌参数平滑过渡，地形高度仍然连续。
 * 最后挖出河网（BP.River）
 */
export function terrainNoise(wx: number, wz: number): number {
    const p = biomeParams(wx, wz);
    const off = p[BP.Water], pond = p[BP.Pond], detail = p[BP.Detail], river = p[BP.River];
    const raw = fbm(wx / 140, wz / 140, 4, SEED);
    lastRawNoise = raw;
    let n = raw + off;
    if (detail > 0) n += detail * (fbm(wx / 35, wz / 35, 2, SEED + 5100) - 0.5) * 2;
    if (n < POND_FLOOR && pond < 1) {
        const coarse = fbm(wx / 140, wz / 140, 2, SEED) + off;   // 只取 n 的低频两层：大尺度的起伏
        const w = smoothstep(0.28, 0.34, coarse) * (1 - pond);
        n += (POND_FLOOR - n) * w;
    }
    if (river > 0) {
        // 河道：低频噪声 0.5 等值线附近的窄带
        const d = Math.abs(fbm(wx / 700, wz / 700, 3, SEED + 5300) - 0.5);
        if (d < RIVER_OUT) n -= river * RIVER_DEPTH * (1 - smoothstep(RIVER_IN, RIVER_OUT, d));
    }
    if (wx > -46 && wx < 22 && wz > -92 && wz < 88) {
        const d = Math.abs(wx - brookX(wz));
        const end = smoothstep(60, 90, Math.abs(wz + 2));
        const width = 5 + 1.3 * Math.sin(wz / 10) + 4 * smoothstep(52, 73, wz);
        // 河槽、浅滩、河堤连续过渡，宽窄变化的水线也参与桥梁规划。
        const bed = 0.23 + 0.13 * smoothstep(0, width, d) + 0.12 * smoothstep(width, width + 8, d);
        n += (bed - n) * (1 - end) * (1 - smoothstep(width + 4, width + 14, d));
    }
    return n;
}

/** 河道：河网噪声离 0.5 不到 RIVER_IN 的地方压得最低，RIVER_OUT 外不受影响；RIVER_DEPTH 是地形噪声最多压低多少 */
const RIVER_IN = 0.004;
const RIVER_OUT = 0.016;
const RIVER_DEPTH = 0.22;

/** 不含山体的基础地形高度（米）：以水岸（n = WATER_NOISE）为基准，按地貌的起伏倍数缩放，水岸高度不随地貌变 */
function worldHeight(wx: number, wz: number, n: number): number {
    const relief = biomeParams(wx, wz)[BP.Relief];
    return (WATER_NOISE - 0.5) * 14 + (n - WATER_NOISE) * 14 * relief + rollingHills(wx, wz, n, relief);
}

/** 缓坡的最大高度（米，乘地貌的起伏倍数） */
const HILL_HEIGHT = 5;
/**
 * 陆地上弧线起伏的大土坡（米）：波长约 70 米的低频噪声，坡顶圆、坡脚缓。
 * 只抬高不压低；离水岸近（沙滩一带）逐渐压平，水岸线、桥头和水面不受影响。
 * 格子类型按 terrainNoise 判定，和高度无关，所以不会改变哪里是水、沙地、草地
 */
function rollingHills(wx: number, wz: number, n: number, relief: number): number {
    const land = smoothstep(SAND_NOISE, SAND_NOISE + 0.06, n);
    if (land <= 0) return 0;
    const f = fbm(wx / 70, wz / 70, 2, SEED + 5400);
    return smoothstep(0.3, 0.75, f) * HILL_HEIGHT * relief * land;
}

function baseHeight(wx: number, wz: number, n: number, mountain: number): number {
    const weight = pastureWeight(wx, wz);
    if (!weight) return worldHeight(wx, wz, n);
    const local = pastureHeight(wx, wz, n, mountain);
    return weight === 1 ? local : weight * local + (1 - weight) * worldHeight(wx, wz, n);
}

/** 起伏随当地水位升降。近水处一侧露岩坎，另一侧留浅滩。 */
function pastureHeight(wx: number, wz: number, n: number, mountain: number): number {
    const relief = biomeParams(wx, wz)[BP.Relief];
    const d = n - WATER_NOISE;
    const datum = waterY(wx, wz);
    if (d <= 0) return datum + d * 17;
    const bank = valueNoise(wx / 48, wz / 48, SEED + 5410);
    const hill = fbm(wx / 76, wz / 76, 2, SEED + 5400);
    const knoll = valueNoise(wx / 24, wz / 24, SEED + 5401);
    const meadow = 6 * smoothstep(0.27, 0.78, hill) + 1.65 * smoothstep(0.32, 0.82, knoll);
    const ledge = 3.6 * smoothstep(0.4, 0.8, bank) * smoothstep(0.012, 0.075, d);
    // 各地貌共用的丘陵骨架。宽坡与窄岩坎交替，两侧不等高，沿水线平滑收束。
    const contour = valueNoise(wx / 108 + knoll * 0.09, wz / 108 + hill * 0.16, SEED + 5462);
    const terraces = 5.5 * smoothstep(0.32, 0.69, contour)
        + 3.2 * smoothstep(0.53, 0.61, contour) + 4.5 * smoothstep(0.71, 0.9, contour);
    // 山体已有独立坡度和盘山路，不能再叠一道陡坎截断原有登顶路线。
    const natural = smoothstep(110, 210, Math.max(Math.abs(wx + 10), Math.abs(wz + 18)));
    const upland = natural * terraces * smoothstep(0.015, 0.22, d) / (1 + 0.055 * mountain);
    // 出生路口的磨坊在低矮草台上，路面和西溪保持原高。
    const rise = wx > 7 && wx < 35 && wz > 0 && wz < 34
        ? 2.7 * (1 - smoothstep(0.32, 1, Math.hypot((wx - 21) / 14, (wz - 17) / 17))) : 0;
    return datum + 14 * d * relief + ledge + (upland + meadow * smoothstep(0.02, 0.16, d)) * relief
        + rise * smoothstep(0, 0.035, d);
}

/** 牧歌坪西岸的草台、后山和湖东山脊，边界自然融入程序地形。 */
function pastureRidge(x: number, z: number): number {
    if (x < -110 || x > 180 || z < -115 || z > 55) return 0;
    const u = x + 5 * Math.sin(z / 13), v = z + 3 * Math.sin(x / 11);
    const shelf = 1 - smoothstep(0.38, 1, Math.hypot((u + 42) / 31, (v - 6) / 44));
    const radius = Math.hypot((u + 55) / 48, (v + 49) / 56);
    const summit = 1 - smoothstep(0.06, 1, radius);
    // 临溪侧分成岩坎与缓坡；向西一侧留连续的登顶坡道。
    const bank = brookX(z) - x + 2 * Math.sin(z / 5);
    const west = 0.32 * smoothstep(6, 23, bank) + 0.24 * smoothstep(22, 28, bank)
        + 0.44 * smoothstep(27, 44, bank);
    const crown = 1 - smoothstep(0.26, 0.48, radius);
    const east = 1 - smoothstep(0.18, 1, Math.hypot((u - 116) / 46, (v + 18) / 58));
    return (10 * shelf + 27 * summit + 7 * crown) * west + 21 * east;
}

/**
 * 不是石头、树、山、水的地面是沙地还是草地。n 为 terrainNoise 的值。
 * 水边 [WATER_NOISE, SAND_NOISE + BP.SandBand) 是沙滩；荒原、大漠另有成片的沙地斑块（BP.SandPatch）
 */
function isSandGround(wx: number, wz: number, n: number): boolean {
    const p = biomeParams(wx, wz);
    if (n < SAND_NOISE + p[BP.SandBand]) return true;
    const patch = p[BP.SandPatch];
    return patch > 0 && fbm(wx / 90, wz / 90, 3, SEED + 5200) < patch;
}

function smoothstep(a: number, b: number, x: number): number {
    const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
    return t * t * (3 - 2 * t);
}

/** 山峰最大高度（米，叠加在基础地形之上） */
const MOUNTAIN_HEIGHT = 42;
/** 山体起点（米），缓坡和峰顶可步行，陡壁需攀爬 */
export const MOUNTAIN_CELL_MIN = 2.2;
/** 道路中心保留的山体比例（山口略微隆起，而不是完全平的峡谷） */
const ROAD_KEEP = 0.04;

/** 不考虑道路山谷的山体高度（米），没有山的地方为 0。只用噪声，不会触发道路生成 */
export function mountainBase(wx: number, wz: number, n: number): number {
    // 山区分布（低频，加地貌偏移 BP.MtnOff）；低洼处（湖泊、沙滩）不长山，水体判定保持不变
    const p = biomeParams(wx, wz);
    const mul = p[BP.MtnMul], off = p[BP.MtnOff];
    if (mul <= 0) return 0;
    const mask = smoothstep(0.52, 0.64, fbm(wx / 240, wz / 240, 3, SEED + 900) + off) * smoothstep(0.40, 0.50, n);
    const ridgeLocal = pastureRidge(wx, wz) * smoothstep(0.36, 0.46, n);
    if (mask <= 0) return ridgeLocal;
    const ridge = ridgedFbm(wx / 110, wz / 110, 5, SEED + 700);
    return ridgeLocal + mask * (0.1 + ridge * ridge * 1.1) * MOUNTAIN_HEIGHT * mul;
}

/** 山体高度（米），没有山的地方为 0。n 为 terrainNoise 的值 */
export function mountainHeight(wx: number, wz: number, n: number): number {
    const b = mountainBase(wx, wz, n);
    // 道路切开山体形成山谷
    return b <= 0 ? 0 : b * roadValley(wx, wz);
}

/** 不含山路修整的地形高度（米） */
function rawHeight(wx: number, wz: number): number {
    const n = terrainNoise(wx, wz);
    const mountain = mountainHeight(wx, wz, n);
    return baseHeight(wx, wz, n, mountain) + mountain;
}

/**
 * 地形高度（米），是世界坐标的连续函数，所以块与块之间不会有接缝。
 * 山路附近的地面压到山路的高度（距中心线 MTN_FLAT 米内完全压平，MTN_FALL 米外恢复原高）
 */
export function terrainHeight(wx: number, wz: number): number {
    const h0 = rawHeight(wx, wz);
    const segs = mountainSegsNearChunk(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE));
    const h = segs.length === 0 || !nearestMountainTrail(segs, wx, wz) ? h0 : h0 + (nearY - h0) * nearF;
    // 高度钩子（任务 5.10）：没挂时原样返回，和改动前逐位相同
    return heightHook ? heightHook(wx, wz, h) : h;
}

// ==================== 高度钩子（任务 5.10） ====================

/**
 * 地形高度钩子：参数是世界坐标和原本的地形高度（米），返回修改后的高度。
 * 只给山体台地印章用（world/TerrainStamps 的 TerraceRegistry）：在印章范围内抬高地面，范围外必须原样返回 h。
 * 要求：确定性（只读注入时固定的数据，不用随机数和时间）、连续（块与块的边上算出同样的值，没有接缝）。
 * 台地的判定（高出周围 ≥ 8 米、四周陡坡）不在这里，WorldGen 只提供挂钩子的位置。
 */
export type HeightHook = (wx: number, wz: number, h: number) => number;
let heightHook: HeightHook | null = null;

/**
 * 注入（或用 null 取消）高度钩子。和 setChunkStamp 一样要在生成块、建网格之前调用；已经缓存的块和网格不会自动更新。
 * 每次调用整体替换。可以传一个数组（5.18：台地 + 锁点深谷），按数组顺序依次叠加：h = f2(x, z, f1(x, z, h))；
 * 数组里不是函数的项忽略，空数组等于取消。
 */
export function setHeightHook(fn: HeightHook | readonly (HeightHook | null | undefined)[] | null) {
    vertexX.fill(NaN); // 高度钩子变更后，旧顶点不能再用于通行判定。
    if (!fn) { heightHook = null; return; }
    if (typeof fn === "function") { heightHook = fn; return; }
    const list = fn.filter((f): f is HeightHook => typeof f === "function");
    heightHook = list.length === 0 ? null : list.length === 1 ? list[0] : (wx, wz, h) => {
        for (let i = 0; i < list.length; i++) h = list[i](wx, wz, h);
        return h;
    };
}

/** 不经过高度钩子的地形高度（台地判定用它量"原来的地面"，避免拿抬高后的高度和自己比） */
export function baseTerrainHeight(wx: number, wz: number): number {
    const hook = heightHook;
    heightHook = null;
    try { return terrainHeight(wx, wz); } finally { heightHook = hook; }
}

// 网格顶点由寻路、渲染和人物贴地共享。固定容量，行走距离不影响内存占用。
const VERTICES = 16384;
const vertexX = new Float64Array(VERTICES).fill(NaN);
const vertexZ = new Float64Array(VERTICES);
const vertexH = new Float64Array(VERTICES);
export function gridHeight(gx: number, gz: number): number {
    const i = (gx + gz * 193) & (VERTICES - 1);
    if (vertexX[i] !== gx || vertexZ[i] !== gz) {
        vertexH[i] = terrainHeight(gx * CELL, gz * CELL);
        vertexX[i] = gx;
        vertexZ[i] = gz;
    }
    return vertexH[i];
}

/** 沿地面和水面网格的同一条对角线插值，避免角色上下坡时陷入地面。 */
export function groundY(wx: number, wz: number): number {
    if (!pastureWeight(wx, wz)) return Math.max(terrainHeight(wx, wz), WATER_Y + DECK_CLEARANCE);
    const x = Math.floor(wx / CELL), z = Math.floor(wz / CELL);
    const u = wx / CELL - x, v = wz / CELL - z;
    const a = 1 - Math.max(u, v), b = Math.min(u, v), c = Math.abs(u - v);
    const i = u > v ? x + 1 : x, j = u > v ? z : z + 1;
    const land = a * gridHeight(x, z) + b * gridHeight(x + 1, z + 1) + c * gridHeight(i, j);
    const water = a * waterY(x * CELL, z * CELL) + b * waterY((x + 1) * CELL, (z + 1) * CELL)
        + c * waterY(i * CELL, j * CELL);
    return Math.max(land, water + DECK_CLEARANCE);
}

// ==================== 道路网 ====================

/** 大区边长（块数 / 米）。大区 (rx,rz) 覆盖 [(rx-0.5)R, (rx+0.5)R) */
const REGION_CHUNKS = 8;
export const REGION = REGION_CHUNKS * CHUNK_SIZE;

interface RoadStyle {
    /** 路面半宽（米）：离中心线这么远以内的格子是路 */
    half: number;
    /** 山谷：距中心 valleyIn 米内山体压到最低，valleyOut 米外恢复原高 */
    valleyIn: number;
    valleyOut: number;
    /** 能修桥的最长水面（米），更长的水面过不去 */
    maxBridge: number;
}

/** 主干道：路宽约 6~7 格（13 米）。maxBridge 不用，实际按两端枢纽的地貌取（Hub.maxBridge） */
const HIGHWAY: RoadStyle = { half: 6.4, valleyIn: 9, valleyOut: 18, maxBridge: 30 };
/** 小路：路宽约 2 格（4 米） */
const TRAIL: RoadStyle = { half: 2.2, valleyIn: 4, valleyOut: 10, maxBridge: 6 };
/** 块的道路候选范围外扩（米），必须不小于所有 valleyOut 和 half */
const ROAD_MARGIN = 20;

interface Road {
    style: RoadStyle;
    /** 折线顶点 x0,z0,x1,z1,...（世界坐标） */
    pts: number[];
    minX: number; maxX: number; minZ: number; maxZ: number;
}

interface P { x: number; z: number; }

function makeRoad(style: RoadStyle, pts: number[]): Road {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
        minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
        minZ = Math.min(minZ, pts[i + 1]); maxZ = Math.max(maxZ, pts[i + 1]);
    }
    return { style, pts, minX, maxX, minZ, maxZ };
}

/** 两点之间的弯曲折线：横向偏移 = sin(πt) × (bias + 噪声摆动)，两端正好落在 a、b 上 */
const POLY_SEGS = 32;
function bentLine(a: P, b: P, seed: number, bias: number, wiggle: number): number[] {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    const nx = -dz / len, nz = dx / len;
    const pts: number[] = [];
    for (let i = 0; i <= POLY_SEGS; i++) {
        const t = i / POLY_SEGS;
        const off = Math.sin(Math.PI * t) * (bias + wiggle * (valueNoise(t * 4, seed, SEED + 61) * 2 - 1));
        pts.push(a.x + dx * t + nx * off, a.z + dz * t + nz * off);
    }
    return pts;
}

/** 沿折线每米采样，返回第一段长于 maxRun 米的水面的起点（沿线距离），没有返回 Infinity */
function firstLongWater(pts: number[], maxRun: number): number {
    let dist = 0, runStart = -1;
    for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az;
        const L = Math.sqrt(dx * dx + dz * dz);
        const steps = Math.max(1, Math.ceil(L));
        for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
            const t = s / steps, d = dist + L * t;
            if (terrainNoise(ax + dx * t, az + dz * t) < WATER_NOISE) {
                if (runStart < 0) runStart = d;
                if (d - runStart > maxRun) return runStart;
            } else runStart = -1;
        }
        dist += L;
    }
    return Infinity;
}

/** 把折线截断到沿线距离 cut 米处 */
function truncateLine(pts: number[], cut: number): number[] {
    const out = [pts[0], pts[1]];
    let dist = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az;
        const L = Math.sqrt(dx * dx + dz * dz);
        if (dist + L >= cut) {
            const t = L > 0 ? (cut - dist) / L : 0;
            out.push(ax + dx * t, az + dz * t);
            return out;
        }
        out.push(pts[i + 2], pts[i + 3]);
        dist += L;
    }
    return out;
}

function regionKey(rx: number, rz: number): number {
    return (rx + 32768) * 65536 + (rz + 32768);
}

/** 带容量上限的缓存（满了就清空，数据都能重新算出来） */
function cached<T>(map: Map<number, T>, key: number, limit: number, make: () => T): T {
    let v = map.get(key);
    if (v === undefined) {
        if (map.size >= limit) map.clear();
        v = make();
        map.set(key, v);
    }
    return v;
}

/**
 * 大区枢纽。land：是否落在陆地上（水多的地貌所有候选都可能在水里，这时这个枢纽不修主干道）；
 * maxBridge / peaks：按枢纽处的地貌取的主干道最长桥（米）和修山路的山峰数
 */
interface Hub extends P { land: boolean; maxBridge: number; peaks: number; }

/** 找枢纽时最多尝试的候选位置数 */
const HUB_TRIES = 24;

const hubCache = new Map<number, Hub>();
/**
 * 大区的枢纽点（主干道交汇处）：在大区中心附近抖动，依次尝试几个候选位置，取第一个在陆地上的。
 * 大区 (0,0) 的第一个候选是出生点附近的固定位置。
 */
function regionHub(rx: number, rz: number): Hub {
    return cached(hubCache, regionKey(rx, rz), 4096, () => {
        let x = rx * REGION, z = rz * REGION, land = false;
        for (let k = 0; k < HUB_TRIES && !land; k++) {
            if (rx === 0 && rz === 0 && k === 0) { x = 34; z = 52; }
            else {
                // 前 8 个候选和改动前的算法一样，后面的换一个种子
                const s = k < 8 ? 0 : 97;
                x = (rx + (hash2(rx * 8 + k, rz, SEED + 41 + s) - 0.5) * 0.4) * REGION;
                z = (rz + (hash2(rx, rz * 8 + k, SEED + 43 + s) - 0.5) * 0.4) * REGION;
            }
            land = terrainNoise(x, z) > WATER_NOISE + 0.06;
        }
        const p = biomeParams(x, z);
        return { x, z, land, maxBridge: p[BP.Bridge], peaks: Math.round(p[BP.Peaks]) };
    });
}

/** 遇到大水面时依次尝试的横向绕行量（米） */
const DETOURS = [0, 70, -70, 140, -140, 200, -200];

const edgeCache = new Map<number, Road | null>();
/** 枢纽 (rx,rz) 到 +x（dir=0）或 +z（dir=1）方向相邻枢纽的主干道；绕不开大水面时为 null */
function highwayEdge(rx: number, rz: number, dir: 0 | 1): Road | null {
    return cached(edgeCache, regionKey(rx, rz) * 2 + dir, 8192, () => {
        const a = regionHub(rx, rz), b = dir === 0 ? regionHub(rx + 1, rz) : regionHub(rx, rz + 1);
        if (!a.land || !b.land) return null;
        // 两端有一端在湖区、海区，就能修长桥
        const maxBridge = Math.max(a.maxBridge, b.maxBridge);
        const seed = Math.floor(hash2(rx, rz * 2 + dir, SEED + 63) * 1e6);
        for (const bias of DETOURS) {
            const pts = bentLine(a, b, seed, bias, 35);
            if (firstLongWater(pts, maxBridge) === Infinity) return makeRoad(HIGHWAY, pts);
        }
        return null;
    });
}

const trailCache = new Map<number, Road[]>();
/** 大区 (rx,rz) 的小路：从它的 +x/+z 主干道中段分叉出去 */
function regionTrails(rx: number, rz: number): Road[] {
    return cached(trailCache, regionKey(rx, rz), 4096, () => {
        const out: Road[] = [];
        const count = Math.floor(hash2(rx, rz, SEED + 71) * 3);   // 0~2 条
        for (let i = 0; i < count; i++) {
            const h = (s: number) => hash2(rx * 4 + i, rz, SEED + s);
            const edge = highwayEdge(rx, rz, h(73) < 0.5 ? 0 : 1);
            if (!edge) continue;
            // 起点：主干道折线上的某个顶点（中段）
            const seg = Math.floor(POLY_SEGS * (0.25 + h(75) * 0.5));
            const p = edge.pts;
            const sx = p[seg * 2], sz = p[seg * 2 + 1];
            const tx = p[seg * 2 + 2] - sx, tz = p[seg * 2 + 3] - sz;
            const tl = Math.sqrt(tx * tx + tz * tz) || 1;
            // 方向：大致垂直于主干道，随机偏转 ±0.4 弧度，伸向一侧
            const side = h(77) < 0.5 ? 1 : -1;
            const ang = Math.atan2(tz / tl, tx / tl) + side * Math.PI / 2 + (h(79) - 0.5) * 0.8;
            const len = 90 + h(81) * 130;
            const end = { x: sx + Math.cos(ang) * len, z: sz + Math.sin(ang) * len };
            let pts = bentLine({ x: sx, z: sz }, end, Math.floor(h(83) * 1e6), 0, 16);
            // 遇到宽水面就在岸边结束
            const cut = firstLongWater(pts, TRAIL.maxBridge);
            if (cut !== Infinity) {
                if (cut < 30) continue;
                pts = truncateLine(pts, cut - 3);
            }
            out.push(makeRoad(TRAIL, pts));
        }
        return out;
    });
}

const chunkRoadCache = new Map<number, Road[]>();
/**
 * 可能影响块 (cx,cz) 的道路（外扩 ROAD_MARGIN 米后包围盒相交）。
 * 枢纽抖动 ±0.2 个大区，主干道绕行最多偏离连线约 0.46 个大区，小路从主干道再伸出最多 0.45 个大区，
 * 看周围 5x5 个大区拥有的道路就足够（结果按块缓存）。
 */
function roadsNearChunk(cx: number, cz: number): Road[] {
    return cached(chunkRoadCache, regionKey(cx, cz), 4096, () => {
        const x0 = cx * CHUNK_SIZE - ROAD_MARGIN, x1 = (cx + 1) * CHUNK_SIZE + ROAD_MARGIN;
        const z0 = cz * CHUNK_SIZE - ROAD_MARGIN, z1 = (cz + 1) * CHUNK_SIZE + ROAD_MARGIN;
        const rx = Math.round((cx + 0.5) * CHUNK_SIZE / REGION), rz = Math.round((cz + 0.5) * CHUNK_SIZE / REGION);
        const out: Road[] = [];
        const add = (r: Road | null) => {
            if (r && r.maxX >= x0 && r.minX <= x1 && r.maxZ >= z0 && r.minZ <= z1) out.push(r);
        };
        for (let j = -2; j <= 2; j++) {
            for (let i = -2; i <= 2; i++) {
                add(highwayEdge(rx + i, rz + j, 0));
                add(highwayEdge(rx + i, rz + j, 1));
                for (const t of regionTrails(rx + i, rz + j)) add(t);
            }
        }
        // 主干道排在前面，判定路面时优先
        out.sort((a, b) => (a.style === HIGHWAY ? 0 : 1) - (b.style === HIGHWAY ? 0 : 1));
        return out;
    });
}

/** 点到折线的距离（米），超过 limit 时可能返回不精确的较大值 */
function lineDistance(r: Road, x: number, z: number, limit: number): number {
    if (x < r.minX - limit || x > r.maxX + limit || z < r.minZ - limit || z > r.maxZ + limit) return Infinity;
    const p = r.pts;
    let best = Infinity;
    for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - x, ez = az + dz * t - z;
        const d2 = ex * ex + ez * ez;
        if (d2 < best) best = d2;
    }
    return Math.sqrt(best);
}

/** 道路山谷系数：山体高度乘以它（道路中心 ROAD_KEEP，远处 1） */
function roadValley(wx: number, wz: number): number {
    let f = 1;
    for (const r of roadsNearChunk(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE))) {
        const s = r.style;
        const d = lineDistance(r, wx, wz, s.valleyOut);
        if (d < s.valleyOut) f = Math.min(f, ROAD_KEEP + (1 - ROAD_KEEP) * smoothstep(s.valleyIn, s.valleyOut, d));
    }
    return f;
}

// ==================== 山路 ====================
//
// 高的山上修一条盘山小路，从山顶一直通到山脚（山体高度低于 MOUNTAIN_CELL_MIN 的地方，常常就是主干道的山谷）。
// 1. 每个大区找最多 PEAKS_PER_REGION 座山体高度超过 PEAK_MIN 的山峰。
// 2. 以山峰为中心在 MTN_GRID 米的粗网格上做 Dijkstra（16 个方向），超过坡度上限的边代价极高，
//    所以路会沿等高线斜着绕上去，自然形成之字形。
// 3. 折线做 Chaikin 平滑、按 MTN_SAMPLE 米重采样，取原始地形高度后平滑，
//    再从山脚往上逐点把坡度夹到 MTN_GRADE 以内（太陡的地方挖低）。
// 4. terrainHeight 把山路附近的地面压到路面高度（两侧形成挖方的岩壁），路面格子是 Road。

/** 山体高度超过这个值（米）的山峰修山路 */
const PEAK_MIN = 14;
/** 同一大区两座修路山峰的最小间距（米） */
const PEAK_SPACING = 200;
/** 找山峰的采样间距（米） */
const PEAK_STEP = 16;
/** 山路坡度上限（高度差 / 水平距离），0.3 约 17° */
export const MTN_GRADE = 0.3;
/** 规划山路的粗网格间距（米）和半径（格），半径决定山路最远伸出 176 米 */
const MTN_GRID = 8;
const MTN_GRID_R = 22;
/** 山路折线的采样间距（米） */
const MTN_SAMPLE = 3;
/** 山路路面半宽（米） */
const MTN_HALF = 1.8;
/** 距中心线 MTN_FLAT 米内地面压到路面高度，MTN_FALL 米外恢复原高 */
const MTN_FLAT = 3.5;
const MTN_FALL = 10;
/** 路面与原始地形的高度差上限（米），再往上修挖方/填方太大就在这里结束 */
const MTN_MAX_CUT = 5;
/** 之字形相邻两段中心线的最小间距（米），保证两段路面之间留出过渡的坡 */
const MTN_GAP = 2 * MTN_HALF + 3;

/** 16 个方向：上下左右、对角、马步，方便走出接近等高线的斜线 */
const MTN_DIRS = [
    [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
    [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1],
];

/**
 * 山路的终点只能落在已有道路（主干道、小路）上，这样山路一定和道路网连通。
 * 只到“山体结束”不够：山脚常常是大片散石（terrainNoise > 0.66）、密林，或者被群山围住的小盆地，
 * 路在那里结束就走不出去
 */
function isTrailGoal(x: number, z: number, n: number, m: number): boolean {
    if (m >= MOUNTAIN_CELL_MIN) return false;
    for (const r of roadsNearChunk(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE))) {
        if (lineDistance(r, x, z, r.style.half) <= r.style.half - 1) return true;
    }
    return false;
}

/** 从山峰 peak 规划一条下到山脚的路，返回 x,z,y 三元组（山脚 -> 山顶）；找不到返回 null */
function planMountainTrail(peak: P): number[] | null {
    const R = MTN_GRID_R, W = 2 * R + 1, n = W * W;
    const hs = new Float32Array(n);
    /** 0 未采样，1 可以修路经过，2 终点，3 水（不能走） */
    const type = new Uint8Array(n);
    const sample = (i: number) => {
        if (type[i] !== 0) return type[i];
        const x = peak.x + (i % W - R) * MTN_GRID, z = peak.z + (((i / W) | 0) - R) * MTN_GRID;
        const tn = terrainNoise(x, z);
        const m = mountainHeight(x, z, tn);
        hs[i] = baseHeight(x, z, tn, m) + m;
        return type[i] = tn < WATER_NOISE ? 3 : isTrailGoal(x, z, tn, m) ? 2 : 1;
    };
    const dist = new Float32Array(n).fill(Infinity);
    const parent = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new MinHeap();
    const start = R * W + R;
    sample(start);
    dist[start] = 0;
    heap.push(start, 0);
    let goal = -1;
    while (heap.size > 0) {
        const cur = heap.pop();
        if (done[cur]) continue;
        done[cur] = 1;
        if (type[cur] === 2) { goal = cur; break; }
        const cx = cur % W, cz = (cur / W) | 0;
        for (const [dx, dz] of MTN_DIRS) {
            const nx = cx + dx, nz = cz + dz;
            if (nx < 0 || nz < 0 || nx >= W || nz >= W) continue;
            const ni = nz * W + nx;
            if (done[ni] || sample(ni) === 3) continue;
            const L = Math.sqrt(dx * dx + dz * dz) * MTN_GRID;
            const g = Math.abs(hs[ni] - hs[cur]) / L;
            const cost = L * (1 + 0.5 * g + 80 * Math.max(0, g - MTN_GRADE));
            if (dist[cur] + cost < dist[ni]) {
                dist[ni] = dist[cur] + cost;
                parent[ni] = cur;
                heap.push(ni, dist[ni]);
            }
        }
    }
    if (goal < 0) return null;

    // 网格路径（parent 链从山脚指回山顶，正好是山脚 -> 山顶的顺序）
    let line: number[] = [];
    for (let i = goal; i >= 0; i = parent[i]) {
        line.push(peak.x + (i % W - R) * MTN_GRID, peak.z + (((i / W) | 0) - R) * MTN_GRID);
    }
    // Chaikin 平滑两次（保留两端）
    for (let it = 0; it < 2; it++) {
        const out = [line[0], line[1]];
        for (let i = 0; i + 3 < line.length; i += 2) {
            const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
            out.push(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25, ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75);
        }
        out.push(line[line.length - 2], line[line.length - 1]);
        line = out;
    }
    // 按 MTN_SAMPLE 米重采样
    const xs: number[] = [], zs: number[] = [];
    let carry = 0;
    xs.push(line[0]); zs.push(line[1]);
    for (let i = 0; i + 3 < line.length; i += 2) {
        const ax = line[i], az = line[i + 1], dx = line[i + 2] - ax, dz = line[i + 3] - az;
        const L = Math.sqrt(dx * dx + dz * dz);
        let s = MTN_SAMPLE - carry;
        for (; s <= L; s += MTN_SAMPLE) { xs.push(ax + dx * s / L); zs.push(az + dz * s / L); }
        carry = L - (s - MTN_SAMPLE);
    }
    xs.push(line[line.length - 2]); zs.push(line[line.length - 1]);
    // 路面高度：原始地形 -> 平滑 -> 从山脚往上夹坡度
    const m = xs.length;
    let ys = xs.map((x, i) => rawHeight(x, zs[i]));
    for (let it = 0; it < 4; it++) {
        const s = ys.slice();
        for (let i = 1; i < m - 1; i++) s[i] = ys[i - 1] * 0.25 + ys[i] * 0.5 + ys[i + 1] * 0.25;
        ys = s;
    }
    ys[0] = Math.max(ys[0], waterY(xs[0], zs[0]) + DECK_CLEARANCE);
    for (let i = 1; i < m; i++) {
        const d = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]) * MTN_GRADE;
        ys[i] = Math.min(Math.max(ys[i], ys[i - 1] - d), ys[i - 1] + d);
    }
    // 路面与原始地形差太多（山顶附近找不到足够长的缓坡）的地方不再往上修，避免挖出很深的沟
    // 平滑后之字形的两段可能挨得太近甚至交叉（高度不同），那里地面没法同时贴合两段路面，也在这里结束
    const out: number[] = [];
    for (let i = 0; i < m; i++) {
        if (i > 0 && Math.abs(rawHeight(xs[i], zs[i]) - ys[i]) > MTN_MAX_CUT) break;
        let clash = false;
        for (let j = 0; j < i && !clash; j++) {
            const d = Math.hypot(xs[i] - xs[j], zs[i] - zs[j]);
            // 沿路距离远大于直线距离：是另一段路
            clash = d < MTN_GAP && (i - j) * MTN_SAMPLE > 2 * d + 6 && Math.abs(ys[i] - ys[j]) > 0.5;
        }
        if (clash) break;
        out.push(xs[i], zs[i], ys[i]);
    }
    return out;
}

/** 山峰位置：从采样点出发，按 4 米步长爬到局部最高处 */
function climbToPeak(x: number, z: number): P {
    let h = rawHeight(x, z);
    for (let it = 0; it < 16; it++) {
        let bx = x, bz = z;
        for (const [dx, dz] of MTN_DIRS) {
            if (Math.abs(dx) > 1 || Math.abs(dz) > 1) break;   // 只用前 8 个方向
            const hh = rawHeight(x + dx * 4, z + dz * 4);
            if (hh > h) { h = hh; bx = x + dx * 4; bz = z + dz * 4; }
        }
        if (bx === x && bz === z) break;
        x = bx; z = bz;
    }
    return { x, z };
}

const mtnTrailCache = new Map<number, number[][]>();
/** 大区 (rx,rz) 内的山路（每条是 x,z,y 三元组，山脚 -> 山顶） */
function regionMountainTrails(rx: number, rz: number): number[][] {
    return cached(mtnTrailCache, regionKey(rx, rz), 1024, () => {
        const cands: { x: number; z: number; m: number }[] = [];
        const x0 = (rx - 0.5) * REGION + PEAK_STEP / 2, z0 = (rz - 0.5) * REGION + PEAK_STEP / 2;
        for (let z = z0; z < (rz + 0.5) * REGION; z += PEAK_STEP) {
            for (let x = x0; x < (rx + 0.5) * REGION; x += PEAK_STEP) {
                const m = mountainHeight(x, z, terrainNoise(x, z));
                if (m >= PEAK_MIN) cands.push({ x, z, m });
            }
        }
        cands.sort((a, b) => b.m - a.m);
        const peaks: P[] = [];
        const maxPeaks = regionHub(rx, rz).peaks;   // 每个大区的山峰数按枢纽处的地貌取
        for (const c of cands) {
            if (peaks.length >= maxPeaks) break;
            if (peaks.some(p => Math.hypot(p.x - c.x, p.z - c.z) < PEAK_SPACING)) continue;
            peaks.push(climbToPeak(c.x, c.z));
        }
        const out: number[][] = [];
        for (const p of peaks) {
            const t = planMountainTrail(p);
            if (t && t.length >= 6) out.push(t);
        }
        return out;
    });
}

const mtnSegCache = new Map<number, Float64Array>();
/**
 * 可能影响块 (cx,cz) 的山路线段，每段 6 个数 ax,az,ay,bx,bz,by。
 * 山路离候选采样点最远约 MTN_GRID_R × MTN_GRID × √2 + 爬峰偏移 64 ≈ 315 米，小于一个大区（512 米），
 * 所以隔两个大区的山路碰不到本块，看周围 3x3 个大区就够了
 */
function mountainSegsNearChunk(cx: number, cz: number): Float64Array {
    return cached(mtnSegCache, regionKey(cx, cz), 4096, () => {
        const x0 = cx * CHUNK_SIZE - MTN_FALL, x1 = (cx + 1) * CHUNK_SIZE + MTN_FALL;
        const z0 = cz * CHUNK_SIZE - MTN_FALL, z1 = (cz + 1) * CHUNK_SIZE + MTN_FALL;
        const rx = Math.round((cx + 0.5) * CHUNK_SIZE / REGION), rz = Math.round((cz + 0.5) * CHUNK_SIZE / REGION);
        const out: number[] = [];
        for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) {
                for (const t of regionMountainTrails(rx + i, rz + j)) {
                    for (let k = 0; k + 5 < t.length; k += 3) {
                        const ax = t[k], az = t[k + 1], bx = t[k + 3], bz = t[k + 4];
                        if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
                        out.push(ax, az, t[k + 2], bx, bz, t[k + 5]);
                    }
                }
            }
        }
        return new Float64Array(out);
    });
}

/**
 * nearestMountainTrail 的结果：
 * nearD：到最近山路中心线的距离（米）；
 * nearF：地面压向路面的程度（0~1，取各线段的最大值）；
 * nearY：路面高度，按 1/(d⁴+0.05) 加权平均附近各线段的高度。
 * 之字形相邻的两段路离得很近时，中间的地面在两段的高度之间平滑过渡，不会因为“最近的线段”切换而出现台阶；
 * 站在某段路的中心线上时权重几乎全在这段上，路面就是它自己的高度
 */
let nearD = Infinity, nearY = 0, nearF = 0;
function nearestMountainTrail(s: Float64Array, x: number, z: number): boolean {
    let best = Infinity, wSum = 0, ySum = 0, f = 0;
    for (let i = 0; i < s.length; i += 6) {
        const ax = s[i], az = s[i + 1], dx = s[i + 3] - ax, dz = s[i + 4] - az;
        if (Math.min(ax, ax + dx) - x > MTN_FALL || x - Math.max(ax, ax + dx) > MTN_FALL ||
            Math.min(az, az + dz) - z > MTN_FALL || z - Math.max(az, az + dz) > MTN_FALL) continue;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - x, ez = az + dz * t - z;
        const d2 = ex * ex + ez * ez;
        if (d2 < best) best = d2;
        if (d2 >= MTN_FALL * MTN_FALL) continue;
        const fi = 1 - smoothstep(MTN_FLAT, MTN_FALL, Math.sqrt(d2));
        const w = fi / (d2 * d2 + 0.05);
        wSum += w;
        ySum += w * (s[i + 2] + (s[i + 5] - s[i + 2]) * t);
        if (fi > f) f = fi;
    }
    nearD = Math.sqrt(best);
    nearF = f;
    nearY = wSum > 0 ? ySum / wSum : 0;
    return f > 0;
}

class MinHeap {
    private idx: number[] = [];
    private key: number[] = [];
    get size() { return this.idx.length; }
    push(i: number, k: number) {
        const a = this.idx, b = this.key;
        let n = a.length;
        a.push(i); b.push(k);
        while (n > 0) {
            const p = (n - 1) >> 1;
            if (b[p] <= k) break;
            a[n] = a[p]; b[n] = b[p];
            n = p;
        }
        a[n] = i; b[n] = k;
    }
    pop(): number {
        const a = this.idx, b = this.key;
        const top = a[0];
        const li = a.pop()!, lk = b.pop()!;
        const len = a.length;
        if (len > 0) {
            let n = 0;
            for (; ;) {
                let c = 2 * n + 1;
                if (c >= len) break;
                if (c + 1 < len && b[c + 1] < b[c]) c++;
                if (b[c] >= lk) break;
                a[n] = a[c]; b[n] = b[c];
                n = c;
            }
            a[n] = li; b[n] = lk;
        }
        return top;
    }
}

/**
 * 离 (wx,wz) 最近的山路终点（山路的最高处，世界坐标），在周围 5x5 个大区里找；没有山路返回 null。
 * exclude：跳过离这些点 20 米以内的终点（去过的山顶）；
 * minTopY：只要路面最高处不低于这个高度（米）的山路，半路截断的矮山路不算山顶
 */
export function nearestMountainTop(wx: number, wz: number, exclude: P[] = [], minTopY = 15): P | null {
    const rx = Math.round(wx / REGION), rz = Math.round(wz / REGION);
    let best: P | null = null, bestD = Infinity;
    for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
            for (const t of regionMountainTrails(rx + i, rz + j)) {
                const x = t[t.length - 3], z = t[t.length - 2];
                if (t[t.length - 1] < minTopY) continue;
                if (exclude.some(e => Math.hypot(x - e.x, z - e.z) < 20)) continue;
                const d = Math.hypot(x - wx, z - wz);
                if (d < bestD) { bestD = d; best = { x, z }; }
            }
        }
    }
    return best;
}

/** 山路路面半宽（米），渲染时用来画路面边缘 */
export const MOUNTAIN_TRAIL_HALF = MTN_HALF;

/** 块 (cx,cz) 附近（MTN_FALL 米内）有没有山路 */
export function chunkHasMountainTrail(cx: number, cz: number): boolean {
    return mountainSegsNearChunk(cx, cz).length > 0;
}

/** 到最近山路中心线的距离（米）；MTN_FALL 米内没有山路时返回 Infinity */
export function mountainTrailDistance(wx: number, wz: number): number {
    const segs = mountainSegsNearChunk(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE));
    if (segs.length === 0) return Infinity;
    nearestMountainTrail(segs, wx, wz);
    return nearD;
}

/**
 * 山路格子下面原本的地面类型（渲染用：山路画成连续的砂石带，格子本身按原来的地面画）。
 * 只返回 Mountain / Sand / Grass，不返回会画出模型的类型（石头、树）
 */
export function trailGroundKind(wx: number, wz: number): number {
    const n = terrainNoise(wx, wz);
    if (mountainHeight(wx, wz, n) > MOUNTAIN_CELL_MIN) return Cell.Mountain;
    return isSandGround(wx, wz, n) ? Cell.Sand : Cell.Grass;
}

/** 是否在主干道/小路的路面上（不含山路）。inset 只用于绘制主路草肩。 */
export function onRegularRoad(wx: number, wz: number, inset = 0): boolean {
    for (const r of roadsNearChunk(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE))) {
        const width = r.style.half - (r.style === HIGHWAY ? inset : 0);
        if (lineDistance(r, wx, wz, width) <= width) return true;
    }
    return false;
}

/** 出生点（全局格子坐标）：大区 (0,0) 的枢纽，主干道交汇处 */
export function spawnPoint(): { gx: number; gz: number } {
    const h = regionHub(0, 0);
    return { gx: Math.floor(h.x / CELL), gz: Math.floor(h.z / CELL) };
}

/** 出生点的世界坐标（米）：spawnPoint() 那一格的中心 */
export function spawnWorldPoint(): { x: number; z: number } {
    const s = spawnPoint();
    return { x: (s.gx + 0.5) * CELL, z: (s.gz + 0.5) * CELL };
}

// ==================== 块生成 ====================

export interface Yard {
    x: number;
    z: number;
    mill: boolean;
    floor: number;
}

// 路口磨坊、风车岗的配房、十里亭和红叶坡外围的民居。固定点避开主路、NPC 和任务圈。
const FARM_SITES = [
    [21, 17, 1], [11, 29, 0], [47, 33, 0],
    [431, 409, 0], [457, 421, 0],
    [153, -459, 0], [187, -465, 0], [205, -409, 0],
    [-485, 1041, 0], [-471, 1057, 0], [-405, 1077, 0],
];

/** 小院完全落在所属区块，避免相邻区块加载顺序影响建筑与碰撞。 */
function placeYards(data: ChunkData) {
    const N = CHUNK_CELLS, k = data.kinds;
    const ox = data.cx * N, oz = data.cz * N;
    const index = (x: number, z: number) => z * N + x;
    const clear = (x: number, z: number) => {
        const kind = k[index(x, z)];
        return kind === Cell.Grass || kind === Cell.Tree || kind === Cell.Sand;
    };
    function build(x: number, z: number, mill: boolean): boolean {
        if (x < 2 || z < 2 || x >= N - 2 || z >= N - 2) return false;
        let low = Infinity, high = -Infinity;
        for (let j = -1; j <= 2; j++) for (let i = -1; i <= 2; i++) {
            if (i < 2 && j < 2 && !clear(x + i, z + j)) return false;
            const y = gridHeight(ox + x + i, oz + z + j);
            low = Math.min(low, y);
            high = Math.max(high, y);
        }
        if (high - low > 1.55 || !clear(x, z + 2)) return false;
        const wx = (ox + x + 0.5) * CELL, wz = (oz + z + 0.5) * CELL;
        data.yards.push({ x: wx, z: wz, mill, floor: high + 0.08 });
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
            const p = index(x + i, z + j);
            if (Math.abs(i) < 2 && Math.abs(j) < 2) k[p] = Cell.Structure;
            else if (k[p] === Cell.Tree) k[p] = Cell.Grass;
        }
        // 两段矮栅栏，门前留六米通道，不能压住路、河道或邻院。
        if (z + 3 < N) for (let col = x - 1; col <= x + 1; col++) {
            const p = index(col, z + 3);
            if (k[p] === Cell.Tree) k[p] = Cell.Grass;
        }
        if (z + 3 < N) for (const side of [-1, 1]) {
            for (let step = 2; step <= 4; step++) {
                const col = x + side * step;
                if (col < 0 || col >= N || k[index(col, z + 3)] !== Cell.Grass) break;
                k[index(col, z + 3)] = Cell.Fence;
            }
        }
        return true;
    }
    for (const [x, z, mill] of FARM_SITES) {
        build(Math.floor(x / CELL) - ox, Math.floor(z / CELL) - oz, !!mill);
    }
    // 手工任务区以外，沿陆路寻找平缓空地。保留连续的无人地带。
    if (Math.abs(data.cx) <= 12 && data.cz >= -14 && data.cz <= 31) return;
    // 阶段 5 手工摆放区（tools/scene/layout5）：北部三地、明月湖的湖心岛与两岸。
    // 随机小院有实体碰撞，不能盖住刷怪点、观天石或锁点。
    const { cx, cz } = data;
    if (cx >= -33 && cx <= 33 && cz >= -35 && cz <= -13) return;
    if (cx >= 10 && cx <= 33 && cz >= -13 && cz <= 10 &&
        (cz <= 0 || cz >= 5 || cx >= 21)) return;
    if (hash2(data.cx, data.cz, SEED + 5700) > 0.34 || k.indexOf(Cell.Road) < 0) return;
    for (let z = 5; z < N - 5; z += 2) for (let x = 5; x < N - 5; x += 2) {
        if (k[index(x, z)] !== Cell.Grass) continue;
        if (![index(x - 5, z), index(x + 5, z), index(x, z + 5)].some(p => k[p] === Cell.Road)) continue;
        if (build(x, z, hash2(data.cx, data.cz, SEED + 5702) < 0.18)) return;
    }
}

export class ChunkData {
    readonly yards: Yard[] = [];
    /** 每个格子的类型，索引 = lz * CHUNK_CELLS + lx */
    readonly kinds = new Uint8Array(CHUNK_CELLS * CHUNK_CELLS);
    constructor(readonly cx: number, readonly cz: number) { }

    kindLocal(lx: number, lz: number): number {
        return this.kinds[lz * CHUNK_CELLS + lx];
    }
    walkableLocal(lx: number, lz: number): boolean {
        return isWalkableKind(this.kinds[lz * CHUNK_CELLS + lx]);
    }
}

/** 块内完全被围住（不接触块边缘、没有道路）且小于这个格子数的空地填成灌木 */
const POCKET_MAX = 40;

/**
 * 印章钩子（任务 3.7）：地形生成完以后对块数据做覆盖，例如聚落清掉树和岩石（world/Towns.ts 的 TownRegistry.stamp）。
 * - 由组装根在生成任何块之前注入（setChunkStamp），编辑器由 editor/WorldPreview 注入；没注入时 generateChunk 和原来完全一样。
 * - 钩子必须是确定性的（只读注入时就固定的数据），并且不能改不在印章范围内的块，否则同一块两次生成的结果会不同。
 * - NavGrid、WorldEdits（长回时的原始类型）都经过 generateChunk，所以都能看到印章后的结果。
 * - 可以串多个（任务 3.3）：传数组时按数组顺序依次调用。约定先聚落后锁点：
 *   setChunkStamp([towns.stamp, locks.stamp])，锁点的环盖在聚落地面之上。
 */
export type ChunkStamp = (data: ChunkData) => void;
/** 当前的钩子链，按顺序调用；空数组 = 没有钩子 */
let chunkStamps: readonly ChunkStamp[] = [];

/**
 * 注入（或用 null 取消）印章钩子。已经缓存的块不会重新生成，所以要在生成块之前调用。
 * - 传一个函数：只挂这一个（3.7 的写法，仍然可用）
 * - 传数组：按数组顺序串起来（3.3），数组会被复制，之后改原数组不影响
 * - 传 null 或空数组：撤掉全部钩子
 * 每次调用都整体替换之前挂的钩子。
 */
export function setChunkStamp(fn: ChunkStamp | readonly ChunkStamp[] | null) {
    if (!fn) chunkStamps = [];
    else if (typeof fn === "function") chunkStamps = [fn];
    else chunkStamps = fn.filter(f => typeof f === "function");
}

export function generateChunk(cx: number, cz: number): ChunkData {
    const data = new ChunkData(cx, cz);
    const k = data.kinds;
    const N = CHUNK_CELLS;
    const gx0 = cx * N, gz0 = cz * N;
    const roads = roadsNearChunk(cx, cz);
    const mtnSegs = mountainSegsNearChunk(cx, cz);

    // 1. 地形 + 道路
    for (let lz = 0; lz < N; lz++) {
        for (let lx = 0; lx < N; lx++) {
            const gx = gx0 + lx, gz = gz0 + lz;
            const wx = (gx + 0.5) * CELL, wz = (gz + 0.5) * CELL;
            const n = terrainNoise(wx, wz);
            const raw = lastRawNoise;
            let kind: number = Cell.Grass;
            if (mountainHeight(wx, wz, n) > MOUNTAIN_CELL_MIN) {
                if (!pastureWeight(wx, wz)) kind = Cell.Mountain;
                else {
                    // 同渲染网格的四角取坡度，平缓山肩、草台和顶峰保留为可走地面。
                    const a = gridHeight(gx, gz), b = gridHeight(gx + 1, gz);
                    const c = gridHeight(gx, gz + 1), d = gridHeight(gx + 1, gz + 1);
                    const rise = Math.max(Math.abs(a - b), Math.abs(c - d), Math.abs(a - c), Math.abs(b - d));
                    if (rise > CELL * 0.86) kind = Cell.Mountain;
                    else if (rise < CELL * 0.58 && Math.max(a, b, c, d) < 22 &&
                        hash2(gx, gz, SEED + 5608) < 0.13 * smoothstep(0.34, 0.7, valueNoise(wx / 22, wz / 22, SEED + 5609))) {
                        kind = Cell.Tree;
                    }
                }
            }
            else if (n < WATER_NOISE) kind = Cell.Water;
            else {
                // 各阈值按地貌取（biomeParams 返回共享数组，先读出来）
                const p = biomeParams(wx, wz);
                const rockTh = p[BP.RockTh], forestTh = p[BP.ForestTh], forestDens = p[BP.ForestDens];
                const scatterRock = p[BP.ScatterRock], scatterTree = p[BP.ScatterTree];
                if (n < SAND_NOISE + p[BP.SandBand]) kind = Cell.Sand;
                else if (raw > rockTh) kind = Cell.Rock;   // 成片的石林（按不含地貌偏移的原始噪声判定）
                else {
                    const forest = fbm(wx / 70, wz / 70, 3, SEED + 500);
                    const r = hash2(gx, gz, SEED + 7);
                    if (forest > forestTh && r < forestDens) kind = Cell.Tree;
                    else if (r < scatterRock) kind = Cell.Rock;                // 零散的石头
                    else if (r < scatterRock + scatterTree) kind = Cell.Tree;  // 零散的树
                    else if (isSandGround(wx, wz, n)) kind = Cell.Sand;        // 荒原、大漠的沙地斑块
                }
            }
            for (const r of roads) {
                if (lineDistance(r, wx, wz, r.style.half) <= r.style.half) {
                    // 路遇到水变成桥（能走到这里的水面都已经确认足够窄），遇到树/石头直接开路
                    kind = kind === Cell.Water ? Cell.Bridge : Cell.Road;
                    break;
                }
            }
            // 山路：穿过山体、树、石头直接开路（规划时已避开水面）
            if (kind !== Cell.Road && kind !== Cell.Bridge && kind !== Cell.Water &&
                mtnSegs.length > 0 && nearestMountainTrail(mtnSegs, wx, wz) && nearD <= MTN_HALF) {
                kind = Cell.Road;
            }
            k[lz * N + lx] = kind;
        }
    }

    // 2. 块内被完全围住的小块空地 -> 灌木（大片草地、接触块边缘的空地保持原样）
    const comp = new Int32Array(N * N).fill(-1);
    const queue = new Int32Array(N * N);
    for (let s = 0; s < N * N; s++) {
        if (comp[s] >= 0 || !isWalkableKind(k[s])) continue;
        let head = 0, tail = 0, open = false;
        comp[s] = s; queue[tail++] = s;
        while (head < tail) {
            const i = queue[head++];
            const lx = i % N, lz = (i / N) | 0;
            if (lx === 0 || lz === 0 || lx === N - 1 || lz === N - 1 || k[i] === Cell.Road || k[i] === Cell.Bridge) open = true;
            if (lx > 0) visit(i - 1);
            if (lx < N - 1) visit(i + 1);
            if (lz > 0) visit(i - N);
            if (lz < N - 1) visit(i + N);
        }
        if (!open && tail < POCKET_MAX) for (let j = 0; j < tail; j++) k[queue[j]] = Cell.Bush;
        function visit(j: number) {
            // 攀上岩壁就能落脚的平台保持空旷，不用灌木封住。
            if (k[j] === Cell.Mountain) open = true;
            if (comp[j] < 0 && isWalkableKind(k[j])) { comp[j] = s; queue[tail++] = j; }
        }
    }
    // 先保留林下灌丛，再疏伐乔木。渲染、采集和寻路都读取相同的结果。
    for (let i = 0; i < k.length; i++) {
        if (k[i] !== Cell.Tree) continue;
        const x = gx0 + i % N, z = gz0 + Math.floor(i / N);
        const grove = smoothstep(0.36, 0.76, valueNoise(x / 14, z / 14, SEED + 5642));
        // 林地留成小片，出生路口留出镜头和角色转身的空间。
        const keep = 0.22 + 0.3 * grove;
        if ((x - 17) ** 2 + (z - 26) ** 2 <= 25 || hash2(x, z, SEED + 5643) > keep) k[i] = Cell.Grass;
    }
    placeYards(data);
    // 3. 印章（3.7 聚落、3.3 锁点）：按挂的顺序覆盖；没有钩子时是空循环
    for (let i = 0; i < chunkStamps.length; i++) chunkStamps[i](data);
    return data;
}
