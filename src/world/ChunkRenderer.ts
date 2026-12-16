import { hash2, fbm, valueNoise } from "./Noise";
import { createWaterMaterial } from "./WaterShader";
import { MeshBuilder, RGB } from "./MeshBuilder";
import { drawFarm, drawFence } from "./FarmRender";
import { GroundBuilder, createGroundMaterial } from "./GroundMesh";
import {
    BARK_TILE, FOLIAGE_TILE, STONE_TILE, TEX_GAIN,
    barkTexture, foliageTexture, leafCardTexture, pineTexture, graniteTexture, plankTexture, strataTexture,
} from "./TerrainTextures";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, SEED } from "./WorldConfig";
import { spiritBridgeDayVisible } from "./TerrainStamps";
import { LP, biomeLook } from "./Biome";
import {
    ChunkData, MOUNTAIN_TRAIL_HALF, SAND_NOISE, WATER_NOISE, waterY, DECK_CLEARANCE, chunkHasMountainTrail,
    mountainTrailDistance, onRegularRoad,
    gridHeight, groundY, terrainHeight, terrainNoise, trailGroundKind,
} from "./WorldGen";

/**
 * 现在是不是夜晚（灵桥画完整还是残段，设计 05 §4.4"白天只出现半透明的残桥，夜晚才完整"）。
 * 缺省按白天（残段）：world 层不 import game，查不到 GameClock。组装根在建世界前调用 setSpiritBridgeNight，
 * 把查询接到 GameClock（phase === "night" 时返回 true），见 docs/进度/5.10.md。
 */
let spiritBridgeNight: () => boolean = () => false;

/** 注入"现在是不是夜晚"的查询（组装根调用，参数是一个函数） */
export function setSpiritBridgeNight(fn: () => boolean) {
    spiritBridgeNight = fn;
}

export const COLORS: Record<number, RGB> = {
    [Cell.Grass]: [0.36, 0.62, 0.30],
    [Cell.Sand]: [0.86, 0.80, 0.55],
    [Cell.Road]: [0.94, 0.73, 0.45],
    [Cell.Bridge]: [0.55, 0.38, 0.22],
    [Cell.Water]: [0.45, 0.42, 0.30],   // 水底
    [Cell.Rock]: [0.50, 0.50, 0.52],
    [Cell.Tree]: [0.30, 0.55, 0.26],
    [Cell.Bush]: [0.33, 0.58, 0.28],
    [Cell.Stump]: [0.40, 0.58, 0.28],
    [Cell.Mountain]: [0.52, 0.49, 0.45],   // 小地图用的颜色，3D 中按高度另行着色
    [Cell.Structure]: [0.84, 0.38, 0.16],
    [Cell.Fence]: [0.49, 0.32, 0.17],
    // 任务 3.13：锁点格子。不按地貌调色（cellColor 直接返回这里的值），哪个地貌里都是同一个颜色，好认
    [Cell.Ice]: [0.70, 0.86, 0.95],           // 冰面：浅蓝白（3D 里是水面上的一层冰）
    [Cell.Rubble]: [0.64, 0.62, 0.58],        // 碎石地：浅灰，比 Rock 亮、偏暖
    [Cell.CrackedRock]: [0.32, 0.30, 0.29],   // 可破岩石：比 Rock 暗很多
    [Cell.VineWall]: [0.16, 0.34, 0.12],      // 藤蔓墙：深橄榄绿
    [Cell.Thicket]: [0.10, 0.30, 0.18],       // 密灌木：比 Bush 深、偏蓝的墨绿
    // 任务 5.10：灵桥、灵门。冷色、半透明（3D 另画），和小地图上的水、普通桥差得开
    [Cell.SpiritBridge]: [0.55, 0.78, 0.95],  // 灵桥：冷蓝，比水亮、比冰偏青
    [Cell.SpiritGate]: [0.62, 0.55, 0.90],    // 灵门：冷紫，和灵桥、藤蔓墙都差得开
    // 任务 5.18：深谷（滑翔锁）。暗褐色的谷底，地面已经由锁点高度钩子压低，画面按普通地面画
    [Cell.Chasm]: [0.30, 0.24, 0.20],
};
const MTN_GRASS: RGB = [0.34, 0.52, 0.28];
const MTN_ROCK: RGB = [0.56, 0.52, 0.50];
const MTN_ROCK_HI: RGB = [0.60, 0.58, 0.56];
const SNOW: RGB = [0.94, 0.95, 0.98];
/** 雪线（米） */
const SNOW_LINE = 24;

function mix(a: RGB, b: RGB, t: number): RGB {
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function smoothstep(a: number, b: number, x: number): number {
    const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
    return t * t * (3 - 2 * t);
}

/**
 * 山体顶点的草地权重（0~1）：低处、缓坡长草，高处、陡坡露出岩石。
 * 草地层盖在岩石层上，用这个权重做 alpha 裁切，草和岩石的分界是参差的
 */
function mountainGrass(h: number, slope: number): number {
    return 1 - smoothstep(0.52, 0.96, slope + Math.max(0, h - 16) * 0.035);
}

/**
 * 山体岩石的颜色（乘岩石贴图）：越高越浅 -> 积雪；雪线附近犬牙交错，陡坡上积不住雪。
 * snowLine 按地貌取（LP.SnowLine，默认 SNOW_LINE；北域很低，整座山都是雪，只有陡坡露出岩石）
 */
function mountainRockColor(h: number, slope: number, jitter: number, snowLine = SNOW_LINE): RGB {
    const c = mix(MTN_ROCK, MTN_ROCK_HI, (h - 10) / 14);
    const snow = (h - snowLine + jitter * 4) / 3 - slope * 0.8;
    return mix(c, SNOW, snow);
}

/** 默认草色和山上草色的比例：山上的草按这个比例从地貌草色变暗 */
const MTN_GRASS_RATIO: RGB = [
    MTN_GRASS[0] / COLORS[Cell.Grass][0], MTN_GRASS[1] / COLORS[Cell.Grass][1], MTN_GRASS[2] / COLORS[Cell.Grass][2],
];

/** 外观参数的拷贝（biomeLook 返回共享数组，要长期保留的先拷贝一份） */
function copyLook(wx: number, wz: number, out = new Float32Array(LOOK_LEN)): Float32Array {
    out.set(biomeLook(wx, wz));
    return out;
}
const LOOK_LEN = biomeLook(0, 0).length;

function lookLeaf(L: Float32Array): RGB { return [L[LP.LeafR], L[LP.LeafG], L[LP.LeafB]]; }

/**
 * 格子在小地图上的颜色：草地、树、灌木、树桩按地貌草色调色，沙地用地貌沙色，其余用 COLORS。
 * (wx,wz) 是格子中心
 */
export function cellColor(kind: number, wx: number, wz: number): RGB {
    const base = COLORS[kind] ?? [1, 0, 1];
    if (kind === Cell.Sand) {
        const L = biomeLook(wx, wz);
        return [L[LP.SandR], L[LP.SandG], L[LP.SandB]];
    }
    if (kind === Cell.Grass || kind === Cell.Tree || kind === Cell.Bush || kind === Cell.Stump) {
        const L = biomeLook(wx, wz), g = COLORS[Cell.Grass];
        return [
            Math.min(1, base[0] * L[LP.GrassR] / g[0]),
            Math.min(1, base[1] * L[LP.GrassG] / g[1]),
            Math.min(1, base[2] * L[LP.GrassB] / g[2]),
        ];
    }
    return base;
}

/** 山体格子每边细分的段数：寻路格子 2 米，山体网格 1 米 */
const MTN_SUB = 2;
/** 山体细分网格的间距（米） */
const MTN_STEP = CELL / MTN_SUB;

/**
 * 山体表面的岩石起伏 [-1,1)：两层噪声（波长 6 米、3 米），叠加在地形高度上。
 * 是世界坐标的函数，相邻块在共享边上算出同样的值，没有接缝
 */
function mountainDetail(wx: number, wz: number): number {
    return fbm(wx / 6, wz / 6, 2, SEED + 1300) * 2 - 1;
}
const TRUNK: RGB = [0.40, 0.27, 0.16];
/** 默认叶色，灌木按地貌叶色相对它的比例调色 */
const LEAF: RGB = [0.16, 0.42, 0.20];
const LEAF_LIGHT: RGB = [0.42, 0.62, 0.24];
const LEAF_YELLOW: RGB = [0.74, 0.66, 0.20];
const LEAF_RED: RGB = [0.62, 0.16, 0.12];
const BUSH: RGB = [0.22, 0.50, 0.22];
const BUSH_DARK: RGB = [0.14, 0.36, 0.17];
const BUSH_LIGHT: RGB = [0.40, 0.62, 0.26];
const FLOWER_COLORS: RGB[] = [[0.95, 0.92, 0.85], [0.95, 0.75, 0.25], [0.85, 0.45, 0.70], [0.65, 0.55, 0.92]];
const BERRY: RGB = [0.78, 0.12, 0.14];
/** 散落石头的颜色（乘石头贴图，所以带 TEX_GAIN） */
const GRANITE: RGB = [0.64 * TEX_GAIN, 0.585 * TEX_GAIN, 0.56 * TEX_GAIN];
const STRATA: RGB = [0.66 * TEX_GAIN, 0.57 * TEX_GAIN, 0.45 * TEX_GAIN];
const MOSS: RGB = [0.30 * TEX_GAIN, 0.46 * TEX_GAIN, 0.22 * TEX_GAIN];

// ---- 任务 3.13：锁点格子的模型颜色（乘贴图的带 TEX_GAIN） ----
/** 冰面（base 层，纯顶点色） */
const ICE_SHEET: RGB = [0.78, 0.90, 0.97];
/** 可破岩石：比 GRANITE 暗、略偏暖 */
const CRACKED: RGB = [0.40 * TEX_GAIN, 0.37 * TEX_GAIN, 0.35 * TEX_GAIN];
/** 裂缝里露出的暗色（base 层），不用纯黑 */
const CRACK_CORE: RGB = [0.12, 0.10, 0.09];
const VINE: RGB = [0.16, 0.32, 0.10];
const VINE_LIGHT: RGB = [0.26, 0.44, 0.14];
const THICKET: RGB = [0.08, 0.28, 0.16];
const THICKET_LIGHT: RGB = [0.16, 0.40, 0.20];
const THORN: RGB = [0.26, 0.18, 0.12];
/** 藤蔓墙高度（米，另加 0~0.35 的逐格变化） */
const VINE_WALL_H = 2.3;
/** 藤蔓墙、密灌木脚下草地相对普通草地的颜色比例（按 COLORS 算，地面也跟着变暗） */
const PLANT_GROUND_TINT: Record<number, RGB> = {
    [Cell.VineWall]: [0.6, 0.75, 0.6],
    [Cell.Thicket]: [0.6, 0.75, 0.7],
};

const POST: RGB = [0.40, 0.27, 0.15];
const RAIL: RGB = [0.50, 0.34, 0.19];

function wildflower(m: MeshBuilder, x: number, y: number, z: number, rot: number, petal: RGB) {
    for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 0.4 + rot, u = Math.cos(a), v = Math.sin(a);
        m.tri(x, y, z, x + u * 0.15 - v * 0.08, y + 0.07, z + v * 0.15 + u * 0.08,
            x + u * 0.15 + v * 0.08, y + 0.06, z + v * 0.15 - u * 0.08, petal, x, y - 1, z);
    }
    m.cone(x, y + 0.012, z, 0.06, 0.06, [1, 0.62, 0.06], 4);
}

function shade(c: RGB, f: number): RGB {
    return [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)];
}

/**
 * 地形网格按材质分层：
 * - ground：地面（草地、沙地、道路和山路的砂石、山体岩石、水底），一层网格按真实地形高度画，
 *   地面 shader 在像素里按顶点权重混合几种贴图（见 GroundMesh），没有叠层，不会重合闪烁
 * - base：纯顶点色（树/石头等物件、桥的栏杆和桥墩）
 * - plank：桥面，木板贴图 × 顶点色
 * - granite / strata：散落的石头（Cell.Rock），花岗岩 / 层状砂岩贴图，法线投影 UV
 * - foliage / bark：蕨丛的单片叶子（树叶贴图）、树干树枝（树皮贴图），法线投影 UV
 * - leafcard / pine：叶簇面片、松枝（双面裁切）
 */
export type TerrainLayer = "ground" | "base" | "plank" | "granite" | "strata" | "foliage" | "bark" | "leafcard" | "pine" | "spirit";

/**
 * 树和灌木用的网格：蕨叶（树叶贴图）、叶簇面片（双面裁切）、松枝（双面裁切）、树干（树皮贴图）、花和果子（纯顶点色）。
 * far = true 是远处的块：叶簇面片数量减半（单片放大补上）、松枝切面减少、不画花和果子
 */
interface Veg { leaf: MeshBuilder; card: MeshBuilder; pine: MeshBuilder; bark: MeshBuilder; base: MeshBuilder; far: boolean }

/**
 * 一团树冠 / 灌木叶簇：一圈斜着往外、往下探出的叶簇面片（贴图里叶片以外是透明的），没有实心的叶团。
 * 轮廓是一簇簇参差的叶尖，不是一个多面体球。三角形数 = cards × 2
 */
function crown(v: Veg, x: number, yc: number, z: number, rx: number, ry: number, rz: number,
    col: RGB, top: RGB, rand: (i: number) => number, cards: number) {
    // 远处：面片数量减半，单片放大一些，树冠的轮廓大小不变
    const grow = v.far ? 1.3 : 1;
    if (v.far) cards = Math.ceil(cards / 2);
    const rot = rand(100) * Math.PI * 2;
    for (let i = 0; i < cards; i++) {
        // 在球面上均匀撒点（上面多、底下不放）
        const yy = 0.95 - ((i + 0.5) / cards) * 1.35;
        const rad = Math.sqrt(1 - yy * yy);
        const a = rot + i * 2.4 + (rand(110 + i) - 0.5) * 0.5;
        const ca = Math.cos(a), sa = Math.sin(a);
        const d = [ca * rad, yy, sa * rad];                 // 往外的方向
        const u = [-sa, 0, ca];                             // 水平切线
        // 另一条边：往外 + 沿球面往下，面片相对球面斜着约 50°，正面和轮廓上都看得见
        let vx = d[0] * 0.8 + yy * ca, vy = d[1] * 0.8 - rad, vz = d[2] * 0.8 + yy * sa;
        const vl = Math.hypot(vx, vy, vz) || 1;
        vx /= vl; vy /= vl; vz /= vl;
        const p = [x + d[0] * rx * 0.78, yc + d[1] * ry * 0.78, z + d[2] * rz * 0.78];
        const half = Math.min(rx, rz) * (0.5 + rand(130 + i) * 0.16) * grow;
        // 法线：往外偏上，受光像一整个球
        const nl = Math.hypot(d[0], d[1] + 0.5, d[2]) || 1;
        const c = shade(mix(col, top, (yy + 0.4) / 1.35), 0.9 + rand(150 + i) * 0.2);
        v.card.card(p, u, [vx, vy, vz], half, [d[0] / nl, (d[1] + 0.5) / nl, d[2] / nl], c, Math.floor(rand(170 + i) * 4));
    }
}
export interface ChunkMesh { mesh: Laya.Mesh; layer: TerrainLayer }

/** 运行时与编辑器共用。只有实体层投影，低画质由主光关闭阴影贴图。 */
export function terrainSprite(part: ChunkMesh, material: Laya.Material): Laya.MeshSprite3D {
    const sprite = new Laya.MeshSprite3D(part.mesh);
    const renderer = sprite.meshRenderer;
    renderer.sharedMaterial = material;
    renderer.castShadow = part.layer === "ground" || part.layer === "base" || part.layer === "bark"
        || part.layer === "granite" || part.layer === "strata";
    renderer.receiveShadow = true;
    return sprite;
}

/** 地面用草地贴图的格子：草地以及长在草地上的树、灌木、树桩 */
function isGrassGround(kind: number): boolean {
    return kind === Cell.Grass || kind === Cell.Tree || kind === Cell.Bush || kind === Cell.Stump
        || kind === Cell.Rock || kind === Cell.Structure || kind === Cell.Fence;
}

function isSandGround(kind: number): boolean {
    return kind === Cell.Sand;
}

/** 任务 3.13：藤蔓墙、密灌木脚下也是草地（按 PLANT_GROUND_TINT 压暗） */
function isPlantWallGround(kind: number): boolean {
    return kind === Cell.VineWall || kind === Cell.Thicket;
}

/** 任务 3.13：碎石地、可破岩石的地面露出底层，用岩石贴图 */
function isRubbleGround(kind: number): boolean {
    return kind === Cell.Rubble || kind === Cell.CrackedRock;
}
const RUBBLE_GROUND = shade(COLORS[Cell.Rubble], TEX_GAIN);
const CRACKED_GROUND = shade(COLORS[Cell.CrackedRock], 1.25 * TEX_GAIN);

/** 先上下左右，再对角 */
const NEIGHBORS8: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

function isPath(kind: number): boolean {
    return kind === Cell.Bridge || kind === Cell.Road || kind === Cell.SpiritBridge;
}

/**
 * 山路砂石的顶点 alpha：路面中心 0.97，路边外 0.55。
 * 贴图 alpha 在 [0.55, 0.85]，地面 shader 里砂石盖住下面的条件是 顶点alpha × 贴图alpha ≥ 0.5：
 * 顶点 alpha ≥ 0.91 处全部盖住，≤ 0.59 处全部不盖，中间按贴图噪声出参差的边。
 * 过渡带以路面半宽为中心、宽 1.6 米，所以看到的路宽和可走格子的宽度一致
 */
function trailAlpha(d: number): number {
    const t = (MOUNTAIN_TRAIL_HALF + 0.8 - d) / 1.6;
    return t <= 0 ? 0 : 0.55 + 0.42 * Math.min(1, t);
}

/**
 * 把一个块的数据构建成渲染网格（地形 + 树/石头/灌木/桥），按“每帧时间预算”调用。
 * kindGlobal：按全局格子坐标查类型，用来看相邻块边缘的格子（草地过渡、桥栏杆在块之间要连续）。
 * far = true 构建远处用的简化版（省显存）：地形和物件的位置、轮廓不变，只去掉远处看不清的小东西——
 * 不画碎石、花和果子，叶簇面片减半，松枝切面减少
 */
export function buildChunkMeshes(data: ChunkData, kindGlobal: (gx: number, gz: number) => number, far = false): ChunkMesh[] {
    const it = buildChunkMeshesSteps(data, kindGlobal, far);
    for (; ;) {
        const r = it.next();
        if (r.done) return r.value;
    }
}

/**
 * 分步版的 buildChunkMeshes：每画完一行格子 yield 一次，调用方可以把一个块的构建分摊到好几帧里
 * （树多的块构建一次要十几到几十毫秒，一帧做完会明显掉帧）。
 * 中途放弃（调用迭代器的 return()）时，已经切分出来的 Mesh 会被销毁，不会泄漏
 */
export function* buildChunkMeshesSteps(data: ChunkData, kindGlobal: (gx: number, gz: number) => number,
    far = false): Generator<void, ChunkMesh[], void> {
    const builders: Discardable[] = [];
    let finished = false;
    try {
        const out = yield* buildSteps(data, kindGlobal, far, builders);
        finished = true;
        return out;
    } finally {
        if (!finished) for (const b of builders) b.discard();
    }
}

interface Discardable { discard(): void }

/** buildChunkMeshesSteps 的实际实现；用到的构建器登记到 builders，中途放弃时由调用方清理 */
function* buildSteps(data: ChunkData, kindGlobal: (gx: number, gz: number) => number, far: boolean,
    builders: Discardable[]): Generator<void, ChunkMesh[], void> {
    const mb = new MeshBuilder();
    const ground = new GroundBuilder();
    const plank = new MeshBuilder(true);
    const granite = new MeshBuilder(true, STONE_TILE);
    const strata = new MeshBuilder(true, STONE_TILE);
    const foliage = new MeshBuilder(true, FOLIAGE_TILE);
    const bark = new MeshBuilder(true, BARK_TILE);
    const leafcard = new MeshBuilder(true);
    const pine = new MeshBuilder(true);
    // 5.10：灵桥、灵门（半透明，纯顶点色）
    const spirit = new MeshBuilder();
    const veg: Veg = { leaf: foliage, card: leafcard, pine, bark, base: mb, far };
    builders.push(mb, ground, plank, granite, strata, foliage, bark, leafcard, pine, spirit);
    const gx0 = data.cx * CHUNK_CELLS, gz0 = data.cz * CHUNK_CELLS;
    granite.uvOriginX = strata.uvOriginX = foliage.uvOriginX = bark.uvOriginX = gx0 * CELL;
    granite.uvOriginZ = strata.uvOriginZ = foliage.uvOriginZ = bark.uvOriginZ = gz0 * CELL;
    const N = CHUNK_CELLS;
    // 本块 + 外面一圈格子的类型（画面用）。
    // 山路格子在数据里是 Road，但画面上按原来的地面（山体/草地）画，路面另画成一条边缘参差的砂石带（trail 层），
    // 不按格子画，所以山路不会是一格一格的方块
    const M = N + 2;
    const K = new Int8Array(M * M);
    const TR = new Uint8Array(M * M);   // 1 = 山路格子
    for (let z = -1; z <= N; z++)
        for (let x = -1; x <= N; x++) {
            let k = x >= 0 && z >= 0 && x < N && z < N ? data.kindLocal(x, z) : kindGlobal(gx0 + x, gz0 + z);
            if (k === Cell.Road) {
                const wx = (gx0 + x + 0.5) * CELL, wz = (gz0 + z + 0.5) * CELL;
                if (mountainTrailDistance(wx, wz) <= MOUNTAIN_TRAIL_HALF && !onRegularRoad(wx, wz)) {
                    k = trailGroundKind(wx, wz);
                    TR[(z + 1) * M + x + 1] = 1;
                } else if (onRegularRoad(wx, wz) && !onRegularRoad(wx, wz, 3.4)) {
                    // 主路保留完整通行宽度，外侧是草肩。桥头留出木板宽度。
                    const gx = gx0 + x, gz = gz0 + z;
                    if (!NEIGHBORS8.some(([dx, dz]) => kindGlobal(gx + dx, gz + dz) === Cell.Bridge)) k = Cell.Grass;
                }
            }
            K[(z + 1) * M + x + 1] = k;
        }
    const isTrail = (lx: number, lz: number) => TR[(lz + 1) * M + lx + 1] === 1;
    const kindAt = (lx: number, lz: number) => lx < -1 || lz < -1 || lx > N || lz > N ? -1 : K[(lz + 1) * M + lx + 1];
    /** 从 (lx,lz) 沿 (dx,dz) 连续的道路/桥格子数 */
    const pathRun = (lx: number, lz: number, dx: number, dz: number) => {
        let n = 0;
        while (n < 6 && isPath(kindAt(lx + dx * (n + 1), lz + dz * (n + 1)))) n++;
        return n;
    };
    /** 按全局格子坐标查类型：本块和外面一圈用 K，再远的查相邻块 */
    const kindG = (gx: number, gz: number) => {
        const k = kindAt(gx - gx0, gz - gz0);
        return k >= 0 ? k : kindGlobal(gx, gz);
    };
    const bigStones = new BigStoneCache(kindG);

    // 顶点数据（(N+1)x(N+1)），用世界坐标/全局格子计算，相邻块共享边缘，没有接缝
    // H：高度。挨着道路的顶点压平一点并且不低于可走高度（按顶点处理，路边和草地之间没有台阶缝）
    // MG：山体上的草地权重（按高度和坡度），坡度用多算一圈的原始高度 R 求
    // AG：草地层的顶点 alpha = 0.5 + 0.5 × 周围 4 格的草地权重平均（草地格算 1，山体格算 MG）
    // AS：沙地层的顶点 alpha，同理
    const V = N + 1;
    const RW = V + 2;
    const R = new Float32Array(RW * RW);
    for (let z = -1; z <= V; z++)
        for (let x = -1; x <= V; x++)
            R[(z + 1) * RW + x + 1] = gridHeight(gx0 + x, gz0 + z);
    // TA：山路砂石层的顶点 alpha，按顶点到山路中心线的距离算（连续的，所以路边是平滑的曲线而不是格子边）
    // 和 R 一样多算一圈（下标 (z+1)*RW+x+1），用来判断外面一圈格子是不是挨着山路
    const TA = new Float32Array(RW * RW);
    if (chunkHasMountainTrail(data.cx, data.cz)) {
        for (let z = -1; z <= V; z++)
            for (let x = -1; x <= V; x++)
                TA[(z + 1) * RW + x + 1] = trailAlpha(mountainTrailDistance((gx0 + x) * CELL, (gz0 + z) * CELL));
    }
    const H = new Float32Array(V * V);
    // GX/GZ：原始地形的坡度（高度对 x、z 的偏导），用来算平滑法线
    const GX = new Float32Array(V * V);
    const GZ = new Float32Array(V * V);
    const MG = new Float32Array(V * V);
    const AG = new Float32Array(V * V);
    const AS = new Float32Array(V * V);
    for (let z = 0; z <= N; z++) {
        for (let x = 0; x <= N; x++) {
            const ri = (z + 1) * RW + x + 1;
            let h = R[ri];
            const ddx = (R[ri + 1] - R[ri - 1]) / (2 * CELL), ddz = (R[ri + RW] - R[ri - RW]) / (2 * CELL);
            const slope = Math.hypot(ddx, ddz);
            GX[z * V + x] = ddx;
            GZ[z * V + x] = ddz;
            const mg = mountainGrass(h, slope);
            let road = false, g = 0, s = 0, w = 0;
            for (let j = -1; j <= 0; j++) {
                for (let i = -1; i <= 0; i++) {
                    const k = kindAt(x + i, z + j);
                    if (k === Cell.Road) road = true;
                    if (isGrassGround(k)) g++;
                    else if (k === Cell.Mountain) g += mg;
                    if (isSandGround(k)) s++;
                    else if (k === Cell.Water) w++;
                    // 3.13：藤蔓墙、密灌木长在草地上；冰面原来是水，地面和水格子一样（冰层另画，见 iceCell）
                    if (isPlantWallGround(k)) g++;
                    if (k === Cell.Ice) w++;
                }
            }
            // 沙滩挨着水的顶点：水格子也算沙地，沙子一直铺到水下，裁切发生在水面以下，
            // 不会在岸上露出水底的颜色；岸线由水面与地形相交 + 泡沫决定
            if (s > 0) {
                s += w;
            } else if (w > 0) {
                // 四邻全是水格的顶点（s===0）：若地形接近水面，也铺沙地贴图以遮盖水底深褐色。
                // depth>0 表示在水下；depth<0 表示地形高于水面（以当地水位为准）。
                // smoothstep(0.2, 1.6, depth)：0.2m 以内全沙，1.6m 以下无沙，过渡藏在水面以下不可见。
                const depth = waterY((gx0 + x) * CELL, (gz0 + z) * CELL) - h;
                const sf = 1 - smoothstep(0.2, 1.6, depth);
                if (sf > 0) s = 4 * sf;
            }
            if (road) h = Math.max(h, waterY((gx0 + x) * CELL, (gz0 + z) * CELL) + DECK_CLEARANCE) - 0.02;
            H[z * V + x] = h;
            MG[z * V + x] = mg;
            AG[z * V + x] = 0.5 + 0.5 * (g / 4);
            AS[z * V + x] = 0.5 + 0.5 * (s / 4);
        }
    }

    // VG：草地层的顶点颜色 = 周围 4 格草色的平均（山体格用山上的草色，石头格偏暗，各带逐格的深浅变化）。
    // 颜色在格子内渐变，看不出一格一格的色块；平地和山体的草地层在共享边上用同一份颜色，交界处没有色差
    // 草色按顶点所在位置的地貌取（世界坐标的连续函数，相邻块在共享边上一致）
    // SL：顶点处的雪线（米）
    const VGR = new Float32Array(V * V), VGG = new Float32Array(V * V), VGB = new Float32Array(V * V);
    const SL = new Float32Array(V * V);
    // VS：沙地的顶点颜色 = 地貌沙色 × 周围 4 格的逐格深浅平均
    const VSR = new Float32Array(V * V), VSG = new Float32Array(V * V), VSB = new Float32Array(V * V);
    for (let z = 0; z <= N; z++) {
        for (let x = 0; x <= N; x++) {
            const L = biomeLook((gx0 + x) * CELL, (gz0 + z) * CELL);
            const patch = valueNoise((gx0 + x) / 6, (gz0 + z) / 6, SEED + 5650) - 0.5;
            const flat: RGB = [L[LP.GrassR] * (1 + patch * 0.36), L[LP.GrassG] * (1 + patch * 0.15), L[LP.GrassB] * (1 - patch * 0.16)];
            const mtn: RGB = [flat[0] * MTN_GRASS_RATIO[0], flat[1] * MTN_GRASS_RATIO[1], flat[2] * MTN_GRASS_RATIO[2]];
            SL[z * V + x] = L[LP.SnowLine];
            let r = 0, g = 0, b = 0, sf = 0;
            for (let j = -1; j <= 0; j++) {
                for (let i = -1; i <= 0; i++) {
                    const k = kindAt(x + i, z + j), jt = hash2(gx0 + x + i, gz0 + z + j, SEED + 3);
                    const c = k === Cell.Mountain ? mtn : flat;
                    // 即使低画质关闭动态阴影，树根与岩石周围仍有连续的接触暗部。
                    const f = k === Cell.Mountain ? 0.94 + jt * 0.12
                        : k === Cell.Rock || k === Cell.Tree ? 0.57 + jt * 0.10
                        : k === Cell.Bush ? 0.74 + jt * 0.08 : 0.97 + jt * 0.06;
                    r += c[0] * f; g += c[1] * f; b += c[2] * f;
                    // 3.13：藤蔓墙、密灌木脚下的草更暗（没有这两种格子时不进这里，颜色和原来逐位相同）
                    const pt = PLANT_GROUND_TINT[k];
                    if (pt) { r += c[0] * f * (pt[0] - 1); g += c[1] * f * (pt[1] - 1); b += c[2] * f * (pt[2] - 1); }
                    sf += 0.97 + jt * 0.06;
                }
            }
            const s = TEX_GAIN / 4, vi = z * V + x;
            VGR[vi] = Math.min(1, r * s); VGG[vi] = Math.min(1, g * s); VGB[vi] = Math.min(1, b * s);
            VSR[vi] = Math.min(1, L[LP.SandR] * sf * s);
            VSG[vi] = Math.min(1, L[LP.SandG] * sf * s);
            VSB[vi] = Math.min(1, L[LP.SandB] * sf * s);
        }
    }

    /**
     * 格子顶点 (x,z) 处的山体岩石颜色：和山体细分网格在同一位置算出的完全一样
     * （格子顶点在山体边缘时起伏权重是 0，高度、坡度就是 H、GX/GZ），平地和山体在交界处颜色一致
     */
    const rockColorAt = (x: number, z: number): RGB => {
        const k = z * V + x, wx = (gx0 + x) * CELL, wz = (gz0 + z) * CELL;
        const jit = valueNoise(wx / 3, wz / 3, SEED + 3);
        const lit = 0.84 + 0.32 * (mountainDetail(wx, wz) * 0.5 + 0.5);
        return shade(mountainRockColor(H[k], Math.hypot(GX[k], GZ[k]) * 1.2, jit, SL[k]), lit * TEX_GAIN);
    };
    const WATER_UNDER = shade(COLORS[Cell.Water], TEX_GAIN);
    /**
     * 平地格子顶点的底层（被草地、沙地盖住的地方露出来的那层），按周围 4 格取，优先级：
     * 道路（砂石）> 山体（岩石）> 水、桥（水底）> 沙地 > 草地。返回颜色，rock 写岩石权重
     */
    let underRock = 0;
    const underAt = (x: number, z: number): RGB => {
        let road = false, mtn = false, wet = false, sandy = false;
        let rubble = 0;   // 3.13：0 没有，1 碎石地，2 可破岩石
        for (let j = -1; j <= 0; j++)
            for (let i = -1; i <= 0; i++) {
                const k = kindAt(x + i, z + j);
                if (k === Cell.Road) road = true;
                else if (k === Cell.Mountain) mtn = true;
                else if (k === Cell.Water || k === Cell.Bridge) wet = true;
                else if (isSandGround(k)) sandy = true;
                // 3.13：冰面按水格子算；碎石地、可破岩石露出岩石底层（可破岩石优先，颜色更暗）
                if (k === Cell.Ice) wet = true;
                if (isRubbleGround(k)) rubble = k === Cell.CrackedRock ? 2 : Math.max(rubble, 1);
            }
        underRock = 0;
        const vi = z * V + x;
        if (road) return GRAVEL_COL;
        if (mtn) { underRock = 1; return rockColorAt(x, z); }
        if (rubble > 0) { underRock = 1; return rubble === 2 ? CRACKED_GROUND : RUBBLE_GROUND; }
        if (wet) return WATER_UNDER;
        if (sandy) return [VSR[vi], VSG[vi], VSB[vi]];
        return [VGR[vi], VGG[vi], VGB[vi]];
    };
    /** 平地格子顶点在地面网格里的下标（相邻格子共用；切分出新 Mesh 后重建） */
    const coarseIds = new Int32Array(V * V).fill(-1);
    let coarseEpoch = ground.epoch;
    const coarseIndex = (x: number, z: number): number => {
        if (coarseEpoch !== ground.epoch) { coarseIds.fill(-1); coarseEpoch = ground.epoch; }
        const k = z * V + x;
        if (coarseIds[k] >= 0) return coarseIds[k];
        const sx = GX[k], sz = GZ[k], inv = 1 / Math.hypot(sx, 1, sz);
        const u = underAt(x, z), ta = TA[(z + 1) * RW + x + 1];
        const id = ground.addVertex((gx0 + x) * CELL, H[k], (gz0 + z) * CELL, -sx * inv, inv, -sz * inv, underRock,
            VGR[k], VGG[k], VGB[k], AG[k], VSR[k], VSG[k], VSB[k], AS[k], u[0], u[1], u[2], ta, x * CELL, z * CELL);
        coarseIds[k] = id;
        return id;
    };
    /** 平地格子的地面：4 个顶点 + 2 个三角形，按真实高度 */
    const flatCell = (lx: number, lz: number) => {
        ground.reserve(4);
        const a = coarseIndex(lx, lz), b = coarseIndex(lx + 1, lz);
        const c = coarseIndex(lx + 1, lz + 1), d = coarseIndex(lx, lz + 1);
        ground.addTri(a, b, c);
        ground.addTri(a, c, d);
    };
    // ---- 山体细分网格 ----
    // 山体格子每边细分成 MTN_SUB 段，顶点带平滑法线和逐顶点颜色，并叠加岩石起伏 mountainDetail，
    // 看不出一格一格的大三角面。
    // DW：起伏的权重（格子顶点）。只有周围 4 格都是山体、且都不挨着山路的顶点才起伏：
    // - 山体与草地/道路相接的边上权重为 0，细分出来的中间顶点仍在原来的直线上，和旁边不细分的格子没有缝；
    // - 山路格子的四个角权重都是 0，路面高度仍等于 terrainHeight（角色站立的高度）。
    const FN = N * MTN_SUB, FV = FN + 1;
    let hasMtn = false;
    for (let z = 0; z < N && !hasMtn; z++)
        for (let x = 0; x < N; x++) if (kindAt(x, z) === Cell.Mountain) { hasMtn = true; break; }
    const FH = new Float32Array(hasMtn ? FV * FV : 0);       // 高度
    const FNR = new Float32Array(hasMtn ? FV * FV * 3 : 0);  // 法线
    const FRC = new Float32Array(hasMtn ? FV * FV * 3 : 0);  // 岩石层颜色
    const FGC = new Float32Array(hasMtn ? FV * FV * 3 : 0);  // 草地层颜色
    const FAG = new Float32Array(hasMtn ? FV * FV : 0);      // 草地层 alpha
    const FTA = new Float32Array(hasMtn ? FV * FV : 0);      // 山路砂石层 alpha
    const FSC = new Float32Array(hasMtn ? FV * FV * 3 : 0);  // 沙地颜色
    const FAS = new Float32Array(hasMtn ? FV * FV : 0);      // 沙地 alpha
    if (hasMtn) {
        const roughCell = (lx: number, lz: number) => {
            if (kindAt(lx, lz) !== Cell.Mountain || isTrail(lx, lz)) return false;
            const t = (lz + 1) * RW + lx + 1;
            return TA[t] === 0 && TA[t + 1] === 0 && TA[t + RW] === 0 && TA[t + RW + 1] === 0;
        };
        const DW = new Float32Array(V * V);
        for (let z = 0; z <= N; z++)
            for (let x = 0; x <= N; x++)
                DW[z * V + x] = roughCell(x - 1, z - 1) && roughCell(x, z - 1) && roughCell(x - 1, z) && roughCell(x, z) ? 1 : 0;
        // 起伏噪声多算一圈，块边缘的顶点也能用中心差分求坡度（相邻块的法线一致）
        const NW = FN + 3;
        const DN = new Float32Array(NW * NW);
        const ox = gx0 * CELL, oz = gz0 * CELL;
        for (let j = -1; j <= FN + 1; j++)
            for (let i = -1; i <= FN + 1; i++)
                DN[(j + 1) * NW + i + 1] = mountainDetail(ox + i * MTN_STEP, oz + j * MTN_STEP);
        for (let j = 0; j <= FN; j++) {
            const cz0 = Math.min(Math.floor(j / MTN_SUB), N - 1), tz = j / MTN_SUB - cz0;
            for (let i = 0; i <= FN; i++) {
                const cx0 = Math.min(Math.floor(i / MTN_SUB), N - 1), tx = i / MTN_SUB - cx0;
                const c00 = cz0 * V + cx0, c10 = c00 + 1, c01 = c00 + V, c11 = c01 + 1;
                const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
                const lerp = (A: Float32Array) => A[c00] * w00 + A[c10] * w10 + A[c01] * w01 + A[c11] * w11;
                const di = (j + 1) * NW + i + 1, d = DN[di];
                const mg = lerp(MG);
                // 裸露的岩石起伏大，长草的缓坡起伏小
                const amp = lerp(DW) * (0.25 + 0.95 * (1 - mg));
                const h = lerp(H) + amp * d;
                const sx = lerp(GX) + amp * (DN[di + 1] - DN[di - 1]) / (2 * MTN_STEP);
                const sz = lerp(GZ) + amp * (DN[di + NW] - DN[di - NW]) / (2 * MTN_STEP);
                const inv = 1 / Math.hypot(sx, 1, sz);
                const k = j * FV + i, k3 = k * 3;
                FH[k] = h;
                FNR[k3] = -sx * inv; FNR[k3 + 1] = inv; FNR[k3 + 2] = -sz * inv;
                FAG[k] = lerp(AG);
                const t00 = (cz0 + 1) * RW + cx0 + 1;
                FTA[k] = TA[t00] * w00 + TA[t00 + 1] * w10 + TA[t00 + RW] * w01 + TA[t00 + RW + 1] * w11;
                // 颜色逐顶点算：雪线、岩石深浅按连续的噪声变化；凹处暗、凸处亮，岩面更有体积感
                const wx = ox + i * MTN_STEP, wz = oz + j * MTN_STEP;
                const jit = valueNoise(wx / 3, wz / 3, SEED + 3);
                const lit = 0.84 + 0.32 * (d * 0.5 + 0.5);
                const rc = shade(mountainRockColor(h, Math.hypot(sx, sz) * 1.2, jit, lerp(SL)), lit * TEX_GAIN);
                FRC[k3] = rc[0]; FRC[k3 + 1] = rc[1]; FRC[k3 + 2] = rc[2];
                // 草地层颜色用格子顶点颜色 VG 的插值：和旁边平地的草地层在共享边上完全一样
                FGC[k3] = lerp(VGR); FGC[k3 + 1] = lerp(VGG); FGC[k3 + 2] = lerp(VGB);
                FSC[k3] = lerp(VSR); FSC[k3 + 1] = lerp(VSG); FSC[k3 + 2] = lerp(VSB);
                FAS[k] = lerp(AS);
            }
        }
    }
    /** 细分网格上 (u,v)（单位：细分格）处的山体表面高度 */
    const fineY = (u: number, v: number) => {
        const i0 = Math.min(Math.floor(u), FN - 1), j0 = Math.min(Math.floor(v), FN - 1);
        const tx = u - i0, tz = v - j0, k = j0 * FV + i0;
        return (FH[k] * (1 - tx) + FH[k + 1] * tx) * (1 - tz) + (FH[k + FV] * (1 - tx) + FH[k + FV + 1] * tx) * tz;
    };
    /**
     * 细分网格顶点 (i,j) 在地面网格里的下标，没有就新加一个。相邻的面共用顶点。
     * 山体顶点的底层是岩石（岩石权重 1），草地、沙地、山路按各自的 alpha 盖在上面（shader 里合成）
     */
    const fineIds = new Int32Array(hasMtn ? FV * FV : 0).fill(-1);
    let fineEpoch = ground.epoch;
    const mtnIndex = (i: number, j: number): number => {
        if (fineEpoch !== ground.epoch) {
            // 顶点满了切分出了新的 Mesh，之前的下标作废
            fineIds.fill(-1);
            fineEpoch = ground.epoch;
        }
        const k = j * FV + i, k3 = k * 3;
        if (fineIds[k] >= 0) return fineIds[k];
        const lx = i * MTN_STEP, lz = j * MTN_STEP;
        const id = ground.addVertex(gx0 * CELL + lx, FH[k], gz0 * CELL + lz, FNR[k3], FNR[k3 + 1], FNR[k3 + 2], 1,
            FGC[k3], FGC[k3 + 1], FGC[k3 + 2], FAG[k], FSC[k3], FSC[k3 + 1], FSC[k3 + 2], FAS[k],
            FRC[k3], FRC[k3 + 1], FRC[k3 + 2], FTA[k], lx, lz);
        fineIds[k] = id;
        return id;
    };
    /** 画一个山体格子（细分成 MTN_SUB × MTN_SUB 个平滑四边形） */
    const mountainCell = (lx: number, lz: number) => {
        for (let sj = 0; sj < MTN_SUB; sj++) {
            for (let si = 0; si < MTN_SUB; si++) {
                const i = lx * MTN_SUB + si, j = lz * MTN_SUB + sj;
                const k = j * FV + i;
                const ha = FH[k], hb = FH[k + 1], hc = FH[k + FV + 1], hd = FH[k + FV];
                // 四个顶点必须和之前共用的顶点在同一个 Mesh 里
                ground.reserve(4);
                const a = mtnIndex(i, j), b = mtnIndex(i + 1, j);
                const c = mtnIndex(i + 1, j + 1), d = mtnIndex(i, j + 1);
                // 沿高度差较小的对角线切开，山脊、山沟的走向不会被三角形切成锯齿
                if (Math.abs(ha - hc) <= Math.abs(hb - hd)) {
                    ground.addTri(a, b, c); ground.addTri(a, c, d);
                } else {
                    ground.addTri(a, b, d); ground.addTri(b, c, d);
                }
            }
        }
    };

    yield;
    const cellLook = new Float32Array(LOOK_LEN);
    for (const yard of data.yards) drawFarm(mb, yard, far);
    for (let lz = 0; lz < N; lz++) {
        for (let lx = 0; lx < N; lx++) {
            const kind = kindAt(lx, lz);
            const gx = gx0 + lx, gz = gz0 + lz;
            const x0 = gx * CELL, x1 = x0 + CELL, z0 = gz * CELL, z1 = z0 + CELL;
            const i00 = lz * V + lx, i10 = i00 + 1, i01 = i00 + V, i11 = i01 + 1;
            const h00 = H[i00], h10 = H[i10], h01 = H[i01], h11 = H[i11];
            const jitter = hash2(gx, gz, SEED + 3);
            const hAvg = (h00 + h10 + h01 + h11) / 4;
            const slope = (Math.max(h00, h10, h01, h11) - Math.min(h00, h10, h01, h11)) / CELL;
            const cxw = (x0 + x1) / 2, czw = (z0 + z1) / 2;
            // 格子中心的地貌外观（拷贝一份，下面会多次用到）
            const look = copyLook(cxw, czw, cellLook);
            const snowLine = look[LP.SnowLine];
            // 地面：一层网格，按真实高度
            if (kind === Cell.Mountain) mountainCell(lx, lz);
            else flatCell(lx, lz);
            // tMax > 0 表示格子挨着山路
            const t00 = (lz + 1) * RW + lx + 1;
            const tMax = Math.max(TA[t00], TA[t00 + 1], TA[t00 + RW + 1], TA[t00 + RW]);

            const baseY = Math.max(Math.min(h00, h10, h01, h11), (h00 + h11) * 0.5 - 0.32);
            const r = hash2(gx, gz, SEED + 99);
            // 芦苇：挨着水的草地、沙地格子（只是画面，格子仍然可以走）
            if ((kind === Cell.Grass || kind === Cell.Sand) && !far && look[LP.Reed] > 0 &&
                hash2(gx, gz, SEED + 5400) < look[LP.Reed]) {
                let wet = false;
                for (const [dx, dz] of NEIGHBORS8) if (kindAt(lx + dx, lz + dz) === Cell.Water) { wet = true; break; }
                if (wet) reedCell(veg, gx, gz, cxw, baseY, czw, look);
            }
            // 用矮草和碎石衔接路肩、围栏与空地。只在近景生成，位置按地面三角形插值。
            if (!far && kind === Cell.Grass && slope < 0.72 && tMax === 0 && r < 0.52) {
                const border = NEIGHBORS8.some(([dx, dz]) => {
                    const k = kindAt(lx + dx, lz + dz);
                    return k === Cell.Road || k === Cell.Fence || k === Cell.Rock || k === Cell.Sand;
                });
                const patch = valueNoise(cxw / 8, czw / 8, SEED + 5570);
                const turf = look[LP.GrassB] < 0.48 && look[LP.GrassG] > 0.38;
                if (turf && (border || (patch > 0.36 && r < 0.23))) {
                    const y = (h00 + h11) / 2;
                    const blade: RGB = [look[LP.GrassR] * 0.86, look[LP.GrassG] * 0.93, look[LP.GrassB] * 0.48];
                    for (let j = 0; j < 5; j++) {
                        const a = j * 2.4 + jitter * 6.28, u = Math.sin(a), v = Math.cos(a);
                        const ht = 0.22 + 0.36 * hash2(gx, gz, SEED + 5571 + j);
                        const x = cxw + u * 0.12, z = czw + v * 0.12;
                        mb.tri(x - v * 0.11, y - 0.06, z + u * 0.11, x + v * 0.11, y - 0.06, z - u * 0.11,
                            x + u * ht * 0.65, y + ht, z + v * ht * 0.65, shade(blade, 0.9 + j * 0.09), cxw, y - 1, czw);
                    }
                }
                if (r < 0.036 && (border || patch > 0.61)) {
                    const stone: RGB = [0.64, 0.59, 0.53];
                    const y = (h00 + h11) / 2;
                    for (let i = 0; i < 3; i++) {
                        const size = i ? 0.14 + i * 0.05 : 0.37;
                        mb.boulder(cxw + (i - 1) * 0.39, y - size * 0.49, czw + i % 2 * 0.3, size,
                            shade(stone, 0.88 + i * 0.09), j => hash2(gx + j, gz, SEED + 5670 + i));
                    }
                } else if (turf && ((border && r < 0.33) || (r < 0.15 && patch > 0.5))) {
                    const petal: RGB = jitter < 0.52 ? [1, 0.81, 0.16] : [1, 0.98, 0.83];
                    for (let i = 0; i < 4; i++) {
                        const u = 0.15 + 0.7 * hash2(gx, gz, SEED + 5580 + i);
                        const v = 0.15 + 0.7 * hash2(gx, gz, SEED + 5590 + i);
                        const y = h00 * (1 - Math.max(u, v)) + h11 * Math.min(u, v) + (u > v ? h10 : h01) * Math.abs(u - v);
                        const x = x0 + u * CELL, z = z0 + v * CELL;
                        const tip = y + 0.24 + 0.24 * u;
                        veg.leaf.leaf(x, y - 0.03, z, x + 0.06, tip, z, 0.045, 0.02, [0.38, 0.59, 0.13]);
                        wildflower(mb, x + 0.06, tip, z, jitter, petal);
                    }
                }
            }
            // 在树根和孤岩两侧沿坡面聚集白花与剑形草叶，根部使用和地面相同的对角线插值。
            if (!far && (kind === Cell.Rock || kind === Cell.Tree) && look[LP.GrassG] > 0.68 && slope < 0.8 &&
                NEIGHBORS8.some(([dx, dz]) => kindAt(lx + dx, lz + dz) === Cell.Grass) && (kind === Cell.Rock || r < 0.3)) {
                const radius = kind === Cell.Tree ? 0.54 : 0.99;
                for (let j = 0; j < 4; j++) {
                    const a = jitter * 6.28 + j * 1.64;
                    const dx = Math.sin(a) * radius, dz = Math.cos(a) * radius;
                    const u = 0.5 + dx / CELL, v = 0.5 + dz / CELL;
                    const y = h00 * (1 - Math.max(u, v)) + h11 * Math.min(u, v) + (u > v ? h10 : h01) * Math.abs(u - v);
                    const x = cxw + dx, z = czw + dz;
                    for (let i = 0; i < 5; i++) {
                        const b = a + i * 2.4, sx = Math.cos(b), sz = Math.sin(b);
                        const len = 0.34 + hash2(gx + i, gz + j, SEED + 5652) * 0.41;
                        mb.tri(x - sz * 0.16, y - 0.11, z + sx * 0.16, x + sz * 0.16, y - 0.11, z - sx * 0.16,
                            x + sx * 0.36, y + len, z + sz * 0.36, i % 2 ? [0.41, 0.59, 0.08] : [0.65, 0.75, 0.14], x, y - 1, z);
                    }
                    if (j !== 1) wildflower(mb, x, y + 0.4, z, a, j ? [1, 0.79, 0.1] : [1, 1, 0.92]);
                }
            }
            switch (kind) {
                case Cell.Fence:
                    drawFence(mb, x0, czw, (h00 + h01) / 2, (h10 + h11) / 2);
                    break;
                case Cell.Tree:
                    treeCell(veg, gx, gz, cxw, baseY, czw, 0.65 + r * 0.4, lookLeaf(look), false, look);
                    break;
                case Cell.Mountain: {
                    // 山上的装饰（只是画面，山体格子本来就不可走）：长草的地方有树，裸露的岩石上有大石块
                    // 山路和路边不放（tMax > 0 表示格子挨着山路）。雪线很低（北域）时山上只有零星的雪松
                    const snowy = snowLine < 0;
                    if ((!snowy && hAvg > snowLine - 3) || tMax > 0 || isTrail(lx, lz)) break;
                    if (snowy) {
                        if (r < 0.014 && slope < 1.0) {
                            const fx = 0.25 + 0.5 * hash2(gx, gz, SEED + 101), fz = 0.25 + 0.5 * hash2(gx, gz, SEED + 102);
                            const py = fineY((lx + fx) * MTN_SUB, (lz + fz) * MTN_SUB);
                            treeCell(veg, gx, gz, x0 + fx * CELL, py - 0.25 - slope * 0.3, z0 + fz * CELL, 0.9,
                                mix(lookLeaf(look), SNOW, 0.35), true, look, 0);
                        }
                        break;
                    }
                    const cg = (MG[i00] + MG[i10] + MG[i01] + MG[i11]) / 4;
                    // 偏离格子中心，避免排成网格；高度取细分网格上该点的高度，往下埋一点防止在坡上悬空
                    const fx = 0.25 + 0.5 * hash2(gx, gz, SEED + 101), fz = 0.25 + 0.5 * hash2(gx, gz, SEED + 102);
                    const px = x0 + fx * CELL, pz = z0 + fz * CELL;
                    const py = fineY((lx + fx) * MTN_SUB, (lz + fz) * MTN_SUB);
                    if (cg > 0.45 && slope < 1.3 && r < 0.025 + cg * 0.065) {
                        // 越高越偏黄，山顶附近有整棵变红的
                        // 秋色丘陵、山谷（红叶权重高）整座山都偏秋色
                        const leaf0 = lookLeaf(look);
                        const autumn = Math.max(smoothstep(snowLine - 16, snowLine - 4, py), Math.min(1, look[LP.Red] * 1.2));
                        const red = hash2(gx, gz, SEED + 103) < autumn * 0.7;
                        const leaf = red ? mix(leaf0, LEAF_RED, 0.55 + autumn * 0.45)
                            : mix(leaf0, LEAF_YELLOW, autumn * 0.85);
                        const s = (0.75 + hash2(gx, gz, SEED + 104) * 0.6) * (0.8 + cg * 0.2);
                        treeCell(veg, gx, gz, px, py - 0.25 - slope * 0.3, pz, s, leaf, true, look);
                    } else if (cg < 0.5 && r > 0.93) {
                        const bc = shade(mountainRockColor(hAvg, 0, jitter, snowLine), 0.92 + jitter * 0.12);
                        mb.boulder(px, py - slope * 0.4, pz, 0.6 + hash2(gx, gz, SEED + 105) * 0.8, bc,
                            i => hash2(gx * 64 + i, gz, SEED + 106));
                    }
                    break;
                }
                case Cell.Rock: {
                    // 大石头脚下的格子：大石头已经挡住了，不再放小石头（否则会从大石头里戳出来）
                    const near = bigStones.cover(cxw, czw);
                    if (near > 0) break;
                    let rockN = 0;
                    for (const [dx, dz] of NEIGHBORS8) if (kindAt(lx + dx, lz + dz) === Cell.Rock) rockN++;
                    const hs = (k: number) => hash2(gx, gz, SEED + 4200 + k);
                    // 石林里：约三成格子只有碎石（露出草地，石头之间有空隙），其余尺寸差别大
                    // 零散的单块石头基本占满格子，保证看起来挡路
                    const inField = rockN >= 3;
                    const strataZone = inField || look[LP.StrataBias] > 0.2 ? stoneZone(cxw, czw) : 0;
                    if (inField && hs(1) < 0.3) {
                        if (!far) pebbles(granite, strata, gx, gz, x0, z0, baseY, bigStones, strataZone, 2);
                        break;
                    }
                    const scale = inField ? 0.5 + hs(0) * 0.55 : 0.85 + hs(0) * 0.2;
                    stoneCell(granite, strata, gx, gz, cxw, baseY, czw, jitter, scale, stoneHeightScale(cxw, czw), strataZone, far);
                    if (!far && !inField && strataZone === 0) {
                        for (let j = 0; j < 2; j++) {
                            const a = jitter * 6.28 + j * 1.1, size = j ? 0.28 : 0.47;
                            const x = cxw + Math.cos(a) * 0.84, z = czw + Math.sin(a) * 0.84;
                            granite.rock(x, groundY(x, z) - 0.08, z, size, size * 0.84, size * 1.27, a, GRANITE,
                                n => hs(110 + j * 128 + n), 1, undefined, 5);
                        }
                    } else if (!far) pebbles(granite, strata, gx, gz, x0, z0, baseY, bigStones, strataZone, 0);
                    break;
                }
                case Cell.Bush:
                    bushCell(veg, gx, gz, cxw, baseY, czw, jitter, look);
                    break;
                case Cell.Stump:
                    veg.bark.box(cxw, baseY, czw, 0.45, 0.3, 0.45, shade(TRUNK, TEX_GAIN), shade([0.75, 0.6, 0.4], TEX_GAIN));
                    break;
                case Cell.Bridge: {
                    // 桥沿着道路/桥格子连得更长的方向延伸，木板横铺（垂直于桥的方向）
                    const alongX = pathRun(lx, lz, 1, 0) + pathRun(lx, lz, -1, 0) >= pathRun(lx, lz, 0, 1) + pathRun(lx, lz, 0, -1);
                    buildBridgeCell(mb, plank, kindAt, lx, lz, x0, z0, alongX, Math.min(h00, h10, h01, h11), jitter);
                    break;
                }
                // ---- 任务 3.13：锁点格子 ----
                case Cell.Ice:
                    iceCell(mb, x0, z0);
                    break;
                case Cell.Rubble:
                    // 碎石地：地面是岩石贴图（underAt），上面撒一把碎石；远处只靠地面
                    if (!far) pebbles(granite, strata, gx, gz, x0, z0, baseY, bigStones, stoneZone(cxw, czw), 3);
                    break;
                case Cell.CrackedRock:
                    crackedRockCell(granite, mb, gx, gz, cxw, baseY, czw, jitter, far);
                    break;
                case Cell.VineWall:
                    vineWallCell(veg, kindAt, lx, lz, gx, gz, x0, z0, baseY, jitter);
                    break;
                case Cell.Thicket:
                    thicketCell(veg, gx, gz, cxw, baseY, czw, jitter);
                    break;
                // ---- 任务 5.10：灵桥、灵门（半透明冷色，和普通木桥分开） ----
                case Cell.SpiritBridge: {
                    const alongX = pathRun(lx, lz, 1, 0) + pathRun(lx, lz, -1, 0) >= pathRun(lx, lz, 0, 1) + pathRun(lx, lz, 0, -1);
                    spiritBridgeCell(spirit, kindAt, lx, lz, gx, gz, x0, z0, alongX);
                    break;
                }
                case Cell.SpiritGate:
                    spiritGateCell(spirit, gx, gz, x0, z0, baseY);
                    break;
            }
        }
        yield;
    }
    // 大石头由中心所在的块来画（相邻块按同样的全局规则算出同一批大石头，不会重复也不会漏）
    bigStones.ensure(gx0 * CELL, gz0 * CELL, (gx0 + N) * CELL, (gz0 + N) * CELL);
    for (const s of bigStones.all()) {
        const sgx = Math.floor(s.x / CELL), sgz = Math.floor(s.z / CELL);
        if (sgx >= gx0 && sgx < gx0 + N && sgz >= gz0 && sgz < gz0 + N) drawBigStone(granite, strata, s);
    }
    const out: ChunkMesh[] = [];
    for (const m of mb.build()) out.push({ mesh: m, layer: "base" });
    for (const m of ground.build()) out.push({ mesh: m, layer: "ground" });
    for (const m of plank.build()) out.push({ mesh: m, layer: "plank" });
    for (const m of granite.build()) out.push({ mesh: m, layer: "granite" });
    for (const m of strata.build()) out.push({ mesh: m, layer: "strata" });
    for (const m of foliage.build()) out.push({ mesh: m, layer: "foliage" });
    for (const m of bark.build()) out.push({ mesh: m, layer: "bark" });
    for (const m of leafcard.build()) out.push({ mesh: m, layer: "leafcard" });
    for (const m of pine.build()) out.push({ mesh: m, layer: "pine" });
    for (const m of spirit.build()) out.push({ mesh: m, layer: "spirit" });
    return out;
}

/**
 * 一个灌木格子（不可走，可以砍）的模型，按格子哈希从四种造型里选一种：
 * 0 圆团灌木（几团叶簇挤在一起）；1 开花的灌木；2 结红果的深色灌木；
 * 3 蕨丛/高草（一簇从中心向外铺开的单片叶子，中间垫一小团叶簇）。
 * 叶簇是底暗顶亮的低多边形团块；尺寸基本占满格子，成片的灌木格子会连成一整片树篱
 */
function bushCell(v: Veg, gx: number, gz: number, x: number, y: number, z: number, jitter: number, look: Float32Array) {
    const rnd = (k: number) => (i: number) => hash2(gx * 101 + i, gz * 83 + k, SEED + 4500);
    const h = (k: number) => hash2(gx, gz, SEED + 4600 + k);
    const variant = Math.floor(h(0) * 4);
    const R = CELL * 0.5;
    // 叶子乘树叶贴图，颜色要补偿贴图的平均亮度；按地貌叶色相对默认叶色的比例调色（荒原偏黄、北域发白）
    const tint: RGB = [look[LP.LeafR] / LEAF[0], look[LP.LeafG] / LEAF[1], look[LP.LeafB] / LEAF[2]];
    const T = (c: RGB) => shade([c[0] * tint[0], c[1] * tint[1], c[2] * tint[2]], TEX_GAIN);
    // 每格的叶色在深绿和黄绿之间变化
    const base = T(mix(BUSH_DARK, BUSH, 0.55 + jitter * 0.45));
    const light = T(mix(BUSH, BUSH_LIGHT, 0.4 + h(1) * 0.6));

    /** 一团叶簇：中心 (cx,cz)，半径 r，高 hh */
    const clump = (cx: number, cz: number, r: number, hh: number, k: number, col = base, top = light) =>
        crown(v, cx, y + hh * 0.42, cz, r, hh * 0.5, r * (0.85 + h(40 + k) * 0.3), col, top, rnd(k), k === 0 ? 7 : 5);

    /** 叶簇外围的一圈小团，返回它们的位置，用于放花和果子 */
    const ring = (n: number, dist: number, r: number, hh: number, col?: RGB, top?: RGB) => {
        const pts: number[][] = [];
        const a0 = h(2) * Math.PI * 2;
        for (let k = 0; k < n; k++) {
            const a = a0 + (k / n) * Math.PI * 2 + (h(10 + k) - 0.5) * 0.8;
            const d = dist * (0.8 + h(20 + k) * 0.4);
            const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
            const s = 0.8 + h(30 + k) * 0.4;
            clump(px, pz, r * s, hh * s, k + 1, col, top);
            pts.push([px, y + hh * s * 0.85, pz, r * s]);
        }
        return pts;
    };

    /** 在叶簇表面散落小凸起（花、果子）；远处的块不画 */
    const dots = (pts: number[][], cols: RGB[], per: number, size: number) => {
        if (v.far) return;
        let k = 0;
        for (const [px, py, pz, r] of pts) {
            for (let i = 0; i < per; i++, k++) {
                const a = h(60 + k) * Math.PI * 2, d = r * (0.2 + h(80 + k) * 0.5);
                const c = cols[Math.floor(h(100 + k) * cols.length)];
                v.base.stud(px + Math.cos(a) * d, py - d * 0.35, pz + Math.sin(a) * d, size, shade(c, 0.85), c);
            }
        }
    };

    switch (variant) {
        case 0: {
            clump(x, z, R * 0.7, 1.3 + h(3) * 0.4, 0);
            ring(3 + (h(4) < 0.5 ? 1 : 0), R * 0.55, R * 0.5, 0.9 + h(5) * 0.3);
            break;
        }
        case 1: {
            // 花色每格一种（偶尔两种混开）
            const c1 = FLOWER_COLORS[Math.floor(h(6) * FLOWER_COLORS.length)];
            const c2 = h(7) < 0.3 ? FLOWER_COLORS[Math.floor(h(8) * FLOWER_COLORS.length)] : c1;
            const hh = 1.1 + h(3) * 0.3;
            clump(x, z, R * 0.65, hh, 0);
            const pts = ring(3, R * 0.5, R * 0.48, 0.85);
            pts.push([x, y + hh * 0.9, z, R * 0.6]);
            dots(pts, [c1, c2], 3, 0.13);
            break;
        }
        case 2: {
            const dark = T(shade(BUSH_DARK, 0.95 + jitter * 0.15));
            const top = T(mix(BUSH_DARK, BUSH, 0.6));
            const hh = 1.0 + h(3) * 0.3;
            clump(x, z, R * 0.72, hh, 0, dark, top);
            const pts = ring(4, R * 0.55, R * 0.45, 0.8, dark, top);
            pts.push([x, y + hh * 0.9, z, R * 0.6]);
            dots(pts, [BERRY], 2, 0.1);
            break;
        }
        default: {
            // 蕨丛：中间垫一小团矮叶簇，周围一圈对折的单片叶子从中心向外铺开
            clump(x, z, R * 0.4, 0.45, 0, base, base);
            const n = 6 + Math.floor(h(3) * 3);
            for (let k = 0; k < n; k++) {
                const a = (k / n) * Math.PI * 2 + h(120 + k) * 0.5;
                const d = R * (0.75 + h(140 + k) * 0.45);
                const tipY = y + 0.15 + h(160 + k) * 0.35;
                v.leaf.leaf(x + Math.cos(a) * R * 0.12, y + 0.05, z + Math.sin(a) * R * 0.12,
                    x + Math.cos(a) * d, tipY, z + Math.sin(a) * d,
                    0.16 + h(180 + k) * 0.1, 0.12 + h(200 + k) * 0.1, mix(base, light, 0.3 + h(220 + k) * 0.7));
            }
            break;
        }
    }
}

// ==================== 任务 3.13：锁点格子 ====================

/**
 * 冰面（可走）：水面上方一张不透明的浅蓝白平板，高度略低于可走高度，角色正好站在冰上。
 * 地面按水格子画（水底、水面照旧），冰板盖住水面。2 个三角形，远近一样。
 * 每格的明暗略有变化，成片的冰面能看出一块块的冰
 */
function iceCell(mb: MeshBuilder, x0: number, z0: number) {
    const x1 = x0 + CELL, z1 = z0 + CELL;
    const iceY = (x: number, z: number) => waterY(x, z) + DECK_CLEARANCE - 0.03;
    const gx = Math.floor(x0 / CELL), gz = Math.floor(z0 / CELL);
    const c = shade(ICE_SHEET, 0.94 + hash2(gx, gz, SEED + 5600) * 0.08);
    mb.quad([x0, iceY(x0, z0), z0], [x1, iceY(x1, z0), z0],
        [x1, iceY(x1, z1), z1], [x0, iceY(x0, z1), z1], c,
        [(x0 + x1) / 2, iceY(x0, z0) - 10, (z0 + z1) / 2]);
}

/**
 * 可破岩石（不可走）：一整块基本占满格子的暗色岩石（和 stoneCell 的圆石同一个 rock 图元，颜色换成 CRACKED），
 * 一纵一横两道穿过石头的深色细长盒子当裂缝：石头表面凹凸不平，盒子在有的地方露出来、有的地方藏在石头里，
 * 看起来是一条条参差的裂缝，石头像裂成了四块。近处脚下再加一块碎石。
 * 三角形：近处 35（石头）+ 20（两道裂缝）+ 12（碎石）= 67；远处 25 + 20 = 45
 */
function crackedRockCell(granite: MeshBuilder, mb: MeshBuilder, gx: number, gz: number,
    x: number, y: number, z: number, jitter: number, far: boolean) {
    const h = (k: number) => hash2(gx, gz, SEED + 5700 + k);
    const rnd = (k: number) => (i: number) => hash2(gx * 97 + i, gz * 89 + k, SEED + 5800);
    const R = CELL * 0.5;
    const ht = 1.5 + h(0) * 0.4;
    const col = shade(CRACKED, 0.9 + jitter * 0.2);
    granite.rock(x, y, z, R * 0.98, R * (0.88 + h(1) * 0.1), ht, h(2) * Math.PI * 2, col, rnd(0), 1.06, undefined, far ? 5 : 7);
    // 裂缝：偏离中心一点，长度刚好穿出石头两侧；高度到石头顶的九成，在斜的顶面上也露出一截
    const ox = (h(3) - 0.5) * 0.5, oz = (h(4) - 0.5) * 0.5;
    const len = CELL * 1.02, w = 0.07;
    mb.box(x + ox, y - 0.1, z, w, ht * 0.92, len, CRACK_CORE, shade(CRACK_CORE, 1.3));
    mb.box(x, y - 0.1, z + oz, len, ht * 0.8, w, CRACK_CORE, shade(CRACK_CORE, 1.3));
    if (!far) {
        const a = h(5) * Math.PI * 2, d = R * 0.95;
        granite.rock(x + Math.cos(a) * d, y - 0.1, z + Math.sin(a) * d, 0.3, 0.26, 0.35, a, shade(col, 0.95), rnd(1), 1.1, undefined, 4);
    }
}

/**
 * 藤蔓墙（不可走）：约 2.3~2.65 米高的平顶绿墙。墙体是一块纯顶点色的实心块（base 层），
 * 只画顶面和朝外的侧面：挨着藤蔓墙的一侧不画面、墙体一直伸到格子边上，相邻格子连成一整面墙；
 * 朝外的一侧往里缩 0.2 米。墙体外面包两团叶簇（leafcard 层，crown），轮廓是参差的叶尖。
 * 不按地貌调色，哪里都是同一种深绿，和普通灌木、密灌木（圆团、更矮）区分开。
 * 三角形：墙体 2~10 + 叶簇 20（远处叶簇减半为 10，crown 自己处理）
 */
function vineWallCell(v: Veg, kindAt: (lx: number, lz: number) => number, lx: number, lz: number,
    gx: number, gz: number, x0: number, z0: number, y: number, jitter: number) {
    const h = (k: number) => hash2(gx, gz, SEED + 5900 + k);
    const rnd = (k: number) => (i: number) => hash2(gx * 61 + i, gz * 67 + k, SEED + 6000);
    const ht = VINE_WALL_H + h(0) * 0.35;
    const inset = 0.2;
    const wall = (dx: number, dz: number) => kindAt(lx + dx, lz + dz) === Cell.VineWall;
    const wW = wall(-1, 0), wE = wall(1, 0), wN = wall(0, -1), wS = wall(0, 1);
    const ax = x0 + (wW ? 0 : inset), bx = x0 + CELL - (wE ? 0 : inset);
    const az = z0 + (wN ? 0 : inset), bz = z0 + CELL - (wS ? 0 : inset);
    const y0 = y - 0.2, y1 = y + ht;
    const ref = [(ax + bx) / 2, y + ht / 2, (az + bz) / 2];
    const side = shade(VINE, 0.85 + jitter * 0.2), top = shade(VINE_LIGHT, 0.9 + jitter * 0.15);
    v.base.quad([ax, y1, az], [bx, y1, az], [bx, y1, bz], [ax, y1, bz], top, ref);
    if (!wN) v.base.quad([ax, y0, az], [bx, y0, az], [bx, y1, az], [ax, y1, az], side, ref);
    if (!wS) v.base.quad([ax, y0, bz], [bx, y0, bz], [bx, y1, bz], [ax, y1, bz], side, ref);
    if (!wW) v.base.quad([ax, y0, az], [ax, y0, bz], [ax, y1, bz], [ax, y1, az], side, ref);
    if (!wE) v.base.quad([bx, y0, az], [bx, y0, bz], [bx, y1, bz], [bx, y1, az], side, ref);
    // 叶簇：下面一团宽的盖住墙身，上面一团盖住墙顶的边，叶色比墙体亮一点
    const leaf = shade(VINE, TEX_GAIN * (0.95 + h(1) * 0.15)), light = shade(VINE_LIGHT, TEX_GAIN);
    const cx = (x0 + x0 + CELL) / 2 + (h(2) - 0.5) * 0.4, cz = (z0 + z0 + CELL) / 2 + (h(3) - 0.5) * 0.4;
    crown(v, cx, y + ht * 0.4, cz, CELL * 0.62, ht * 0.3, CELL * 0.62, leaf, light, rnd(0), 5);
    crown(v, cx, y + ht * 0.85, cz, CELL * 0.55, ht * 0.18, CELL * 0.55, leaf, light, rnd(1), 5);
}

/**
 * 密灌木（不可走，只能烧）：和 bushCell 的圆团灌木（造型 0）同样的叶簇图元（crown），
 * 但更高（中间一团约 1.8~2.1 米）、更宽（外圈 4 团伸出格子边，成片时没有缝）、颜色更深偏蓝，不出蕨丛和开花的造型；
 * 近处在叶簇表面加几根深褐色的刺（stud）。不按地貌调色。
 * 三角形：近处 叶簇 (8 + 4×5)×2 = 56 + 刺 6×4 = 24，共 80；远处叶簇减半约 30
 */
function thicketCell(v: Veg, gx: number, gz: number, x: number, y: number, z: number, jitter: number) {
    const h = (k: number) => hash2(gx, gz, SEED + 6100 + k);
    const rnd = (k: number) => (i: number) => hash2(gx * 103 + i, gz * 79 + k, SEED + 6200);
    const R = CELL * 0.5;
    const col = shade(mix(THICKET, THICKET_LIGHT, jitter * 0.3), TEX_GAIN);
    const top = shade(mix(THICKET, THICKET_LIGHT, 0.6 + h(0) * 0.4), TEX_GAIN);
    const hh = 1.8 + h(1) * 0.3;
    crown(v, x, y + hh * 0.42, z, R * 0.9, hh * 0.5, R * 0.9, col, top, rnd(0), 8);
    const a0 = h(2) * Math.PI * 2;
    const pts: number[][] = [];
    for (let k = 0; k < 4; k++) {
        const a = a0 + (k / 4) * Math.PI * 2 + (h(10 + k) - 0.5) * 0.6;
        const d = R * (0.6 + h(20 + k) * 0.2), s = 0.85 + h(30 + k) * 0.3;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, ch = 1.4 * s;
        crown(v, px, y + ch * 0.42, pz, R * 0.65 * s, ch * 0.5, R * 0.65 * s, col, top, rnd(k + 1), 5);
        pts.push([px, y + ch * 0.8, pz]);
    }
    if (v.far) return;
    for (let k = 0; k < 6; k++) {
        const p = pts[k % 4], a = h(40 + k) * Math.PI * 2, d = 0.25 + h(50 + k) * 0.3;
        v.base.stud(p[0] + Math.cos(a) * d, p[1] - h(60 + k) * 0.4, p[2] + Math.sin(a) * d, 0.12, THORN, shade(THORN, 1.2));
    }
}

// ───────────────────────── 任务 5.10：灵桥、灵门、浅水岸 ─────────────────────────

/** 灵桥桥面高度（米）：略高于可走高度，半透明，能看见下面的水 */
function spiritDeckY(x: number, z: number): number {
    return waterY(x, z) + DECK_CLEARANCE + 0.05;
}
/** 灵桥桥面厚度（米） */
const SPIRIT_DECK_THICK = 0.12;
/** 灵桥顶点 alpha（半透明，设计 05 §4.4"半透明的残桥"） */
const SPIRIT_ALPHA = 0.55;
/** 灵门拱高（米） */
const SPIRIT_GATE_H = 3.2;
/**
 * 一段连续灵桥里，这一格排第几、这段有多长（按 kindAt 往两端数，遇到不是灵桥的格子就停）。
 * 白天残段用它决定这一格画不画（spiritBridgeDayVisible）。
 */
function spiritBridgeRun(kindAt: (lx: number, lz: number) => number, lx: number, lz: number, alongX: boolean): [number, number] {
    const dx = alongX ? 1 : 0, dz = alongX ? 0 : 1;
    let back = 0, fwd = 0;
    while (back < 64 && kindAt(lx - dx * (back + 1), lz - dz * (back + 1)) === Cell.SpiritBridge) back++;
    while (fwd < 64 && kindAt(lx + dx * (fwd + 1), lz + dz * (fwd + 1)) === Cell.SpiritBridge) fwd++;
    return [back, back + fwd + 1];
}

/**
 * 灵桥（任务 5.10，设计 05 §4.4）：半透明冷色桥面，和普通木桥（plank 层、暖色）分开。
 * 白天只画残段（两端各一段，中间断开），夜晚画整段；画哪个由 spiritBridgeNight 决定（组装根按 GameClock 注入，见 docs/进度/5.10.md）。
 * 不画栏杆：灵桥是灵体，没有木桩。2 个三角形（残段缺口不画，0 个）。
 */
function spiritBridgeCell(mb: MeshBuilder, kindAt: (lx: number, lz: number) => number,
    lx: number, lz: number, gx: number, gz: number, x0: number, z0: number, alongX: boolean) {
    const [pos, len] = spiritBridgeRun(kindAt, lx, lz, alongX);
    if (!spiritBridgeNight() && !spiritBridgeDayVisible(pos, len)) return;
    const x1 = x0 + CELL, z1 = z0 + CELL;
    const y00 = spiritDeckY(x0, z0), y10 = spiritDeckY(x1, z0);
    const y11 = spiritDeckY(x1, z1), y01 = spiritDeckY(x0, z1);
    const c = shade(COLORS[Cell.SpiritBridge], 0.9 + hash2(gx, gz, SEED + 7100) * 0.15);
    mb.quad([x0, y00, z0], [x1, y10, z0], [x1, y11, z1], [x0, y01, z1], c, [(x0 + x1) / 2, y00 - 10, (z0 + z1) / 2],
        undefined, [SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA]);
    // 侧面：只在不接灵桥的边上画一条薄边，看得出桥有厚度
    const side = shade(c, 0.75);
    const edges: [number, number, number, number, number, number][] = [
        [0, -1, x0, z0, x1, z0], [0, 1, x0, z1, x1, z1], [-1, 0, x0, z0, x0, z1], [1, 0, x1, z0, x1, z1],
    ];
    for (const [dx, dz, ax, az, bx, bz] of edges) {
        if (kindAt(lx + dx, lz + dz) === Cell.SpiritBridge) continue;
        const ay = spiritDeckY(ax, az), by = spiritDeckY(bx, bz);
        mb.quad([ax, ay - SPIRIT_DECK_THICK, az], [bx, by - SPIRIT_DECK_THICK, bz], [bx, by, bz], [ax, ay, az], side, [ax, ay - SPIRIT_DECK_THICK, az],
            undefined, [SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA]);
    }
}

/**
 * 灵门（任务 5.10，设计 05 §4.4）：两根半透明冷色立柱加一道拱，没有门板（开着灵视才能穿过，门本身是空的）。
 * 立柱 2 个三角形级别的薄片，拱是一条横梁。远近一样。
 */
function spiritGateCell(mb: MeshBuilder, gx: number, gz: number, x0: number, z0: number, baseY: number) {
    const c = shade(COLORS[Cell.SpiritGate], 0.9 + hash2(gx, gz, SEED + 7200) * 0.15);
    const al = [SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA, SPIRIT_ALPHA];
    const y0 = baseY, y1 = baseY + SPIRIT_GATE_H;
    const inset = 0.25, cx = x0 + CELL / 2, cz = z0 + CELL / 2;
    // 两根立柱（薄片，朝向格子中心）
    mb.quad([x0 + inset, y0, cz - 0.08], [x0 + inset, y0, cz + 0.08], [x0 + inset, y1, cz + 0.08], [x0 + inset, y1, cz - 0.08], c, [cx, y0, cz], undefined, al);
    mb.quad([x0 + CELL - inset, y0, cz - 0.08], [x0 + CELL - inset, y0, cz + 0.08], [x0 + CELL - inset, y1, cz + 0.08], [x0 + CELL - inset, y1, cz - 0.08], c, [cx, y0, cz], undefined, al);
    // 拱：立柱顶上的横梁
    mb.quad([x0 + inset, y1 - 0.12, cz - 0.08], [x0 + CELL - inset, y1 - 0.12, cz - 0.08],
        [x0 + CELL - inset, y1 + 0.12, cz + 0.08], [x0 + inset, y1 + 0.12, cz + 0.08], shade(c, 1.15), [cx, y1, cz], undefined, al);
}

/** 灵桥、灵门的材质：半透明、不写深度（后面的水、地面仍看得见），纯顶点色 */
function spiritMaterial(): Laya.BlinnPhongMaterial {
    const m = terrainMaterial(null);
    m.lock = false;
    m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_TRANSPARENT;
    m.depthWrite = false;
    m.cull = Laya.RenderState.CULL_NONE;
    m.lock = true;
    return m;
}

/** 棕榈离水最远多少米 */
const PALM_WATER_DIST = 21;
/** 地形噪声高于这个值的地方离水一定很远，不用再采样（省时间） */
const PALM_NOISE_MAX = 0.47;

/**
 * 点 (x,z) 处的树是棕榈的概率（0 = 不会是棕榈）。
 * 在周围 8 个方向 × 3 圈（7 / 14 / 21 米）采样地形：
 * - 一个水面采样点都没有 => 0，不在水附近不长棕榈（只看地形噪声不行：地势平缓的地方噪声值低，但离水可以很远）；
 * - 有水：沙地采样点越多（沙滩越大）概率越高，大沙滩边上成片（约 85%），只有一条窄沙边的水边零星几棵（约 15%）
 */
function palmChance(x: number, z: number): number {
    if (terrainNoise(x, z) > PALM_NOISE_MAX) return 0;
    let water = 0, sand = 0;
    for (let ring = 1; ring <= 3; ring++) {
        const d = ring * PALM_WATER_DIST / 3;
        for (let k = 0; k < 8; k++) {
            const a = (k + ring * 0.5) * Math.PI / 4;
            const n = terrainNoise(x + Math.cos(a) * d, z + Math.sin(a) * d);
            if (n < WATER_NOISE) water++;
            else if (n < SAND_NOISE) sand++;
        }
    }
    if (water === 0) return 0;
    return 0.15 + 0.7 * smoothstep(0.1, 0.35, sand / 24);
}

/**
 * 选树种：0 松树、1 阔叶、2 红叶、3 棕榈、4 枯树、5 柳树。
 * 1. 水边棕榈：palmChance × LP.PalmShore；
 * 2. 松树：LP.PineBase + LP.PineStand × 松林噪声（山上另有规则）；
 * 3. 其余按各树种权重（LP.Broad / Red / Dead / Willow / Palm）抽取，柳树只长在水边。
 * 过渡带的权重是两种地貌插值的结果，两边的树混生。look 为空时用改动前的规则
 */
function pickTree(x: number, z: number, mountain: boolean, look: Float32Array | undefined, h: (k: number) => number): number {
    const shore = mountain ? 0 : palmChance(x, z);   // > 0 表示在水边
    const palmP = look ? Math.min(0.95, shore * look[LP.PalmShore]) : shore;
    if (h(0) < palmP) return 3;
    // 松树成片：低频噪声划出松林，松林里绝大多数是松树，松林外只有零星几棵；山上松树本来就多
    const stand = smoothstep(0.45, 0.6, fbm(x / 45, z / 45, 2, SEED + 4700));
    const pineP = mountain ? 0.3 + 0.62 * stand
        : look ? look[LP.PineBase] + look[LP.PineStand] * stand : 0.05 + 0.87 * stand;
    if (h(6) < pineP) return 0;
    // 山上：阔叶和秋色红叶（颜色由调用方按高度给），不出枯树、柳树、棕榈
    if (!look || mountain) return h(7) < 0.66 ? 1 : 2;
    const broad = look[LP.Broad], red = look[LP.Red], dead = look[LP.Dead];
    const willow = shore > 0 ? look[LP.Willow] : 0, palm = mountain ? 0 : look[LP.Palm];
    const sum = broad + red + dead + willow + palm;
    if (sum <= 0) return 1;
    let t = h(7) * sum;
    if ((t -= broad) < 0) return 1;
    if ((t -= red) < 0) return 2;
    if ((t -= dead) < 0) return 4;
    if ((t -= willow) < 0) return 5;
    return 3;
}

const DEAD_BARK: RGB = [0.44, 0.38, 0.32];

/** 枯树：微微倾斜的树干，3~5 根往上斜伸的枯枝（近处的枝梢再分一根细枝），没有叶子 */
function deadTree(v: Veg, x: number, y: number, z: number, s: number, rot: number, h: (k: number) => number) {
    const col = shade(DEAD_BARK, (0.85 + h(2) * 0.25) * TEX_GAIN);
    const ht = (2.6 + h(3) * 1.4) * s;
    const tx = x + Math.cos(rot) * 0.3 * s, tz = z + Math.sin(rot) * 0.3 * s;
    v.bark.prism(x, y, z, 0.24 * s, tx, y + ht, tz, 0.06 * s, col, 5, rot);
    const n = 3 + Math.floor(h(4) * 3);
    for (let k = 0; k < n; k++) {
        const t = 0.35 + 0.55 * (k + h(5 + k) * 0.5) / n;
        const bx = x + (tx - x) * t, by = y + ht * t, bz = z + (tz - z) * t;
        const a = rot + k * 2.4 + (h(10 + k) - 0.5) * 0.8;
        const out = (0.7 + h(20 + k) * 0.8) * s * (1 - t * 0.4), up = (0.4 + h(30 + k) * 0.7) * s;
        const ex = bx + Math.cos(a) * out, ey = by + up, ez = bz + Math.sin(a) * out;
        v.bark.prism(bx, by, bz, 0.09 * s * (1 - t * 0.5), ex, ey, ez, 0.025 * s, col, 4, a);
        if (!v.far && h(40 + k) < 0.6) {
            const a2 = a + (h(50 + k) - 0.5) * 1.8, l2 = out * 0.45;
            v.bark.prism(ex, ey, ez, 0.03 * s, ex + Math.cos(a2) * l2, ey + l2 * 0.6, ez + Math.sin(a2) * l2, 0.01 * s, col, 3, a2);
        }
    }
}

/** 柳树：粗短的树干，扁宽的树冠，树冠边上一圈垂下来的叶帘 */
function willowTree(v: Veg, x: number, y: number, z: number, s: number, rot: number, leaf: RGB,
    h: (k: number) => number, rnd: (k: number) => (i: number) => number) {
    const T = (c: RGB, f = 1) => shade(c, f * TEX_GAIN);
    const top = y + 2.3 * s;
    const lean = (h(3) - 0.5) * 0.6 * s;
    const tx = x + Math.cos(rot) * lean, tz = z + Math.sin(rot) * lean;
    v.bark.prism(x, y, z, 0.32 * s, tx, top, tz, 0.2 * s, T(TRUNK, 0.8 + h(2) * 0.2), 6, rot);
    const col = T(mix(leaf, LEAF_LIGHT, 0.35)), light = T(mix(leaf, LEAF_LIGHT, 0.7));
    crown(v, tx, top + 0.8 * s, tz, 1.6 * s, 0.75 * s, 1.5 * s, col, light, rnd(0), 12);
    // 叶帘：树冠边上一圈竖着的叶簇面片，上沿藏在树冠里，下沿垂到树冠下面
    const n = v.far ? 7 : 12;
    for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * Math.PI * 2 + (h(60 + k) - 0.5) * 0.4;
        const r = (1.25 + h(70 + k) * 0.4) * s, half = (0.6 + h(80 + k) * 0.25) * s;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nl = Math.hypot(ca, 0.3, sa);
        v.card.card([tx + ca * r, top + 0.7 * s - half, tz + sa * r], [-sa, 0, ca], [0, 1, 0], half,
            [ca / nl, 0.3 / nl, sa / nl], shade(col, 0.85 + h(90 + k) * 0.25), Math.floor(h(100 + k) * 4));
    }
}

const REED: RGB = [0.56, 0.56, 0.30];
const REED_HEAD: RGB = [0.42, 0.30, 0.18];

/** 芦苇：1~2 丛细长的竖叶，部分叶尖顶着褐色的穗（只是画面，格子仍然可以走） */
function reedCell(v: Veg, gx: number, gz: number, x: number, y: number, z: number, look: Float32Array) {
    const h = (k: number) => hash2(gx, gz, SEED + 5500 + k);
    const base = shade(mix(lookLeaf(look), REED, 0.6), TEX_GAIN);
    const clumps = 1 + Math.floor(h(0) * 2);
    for (let c = 0; c < clumps; c++) {
        const cx = x + (h(1 + c) - 0.5) * CELL * 0.7, cz = z + (h(4 + c) - 0.5) * CELL * 0.7;
        const n = 5 + Math.floor(h(7 + c) * 4);
        for (let k = 0; k < n; k++) {
            const q = (i: number) => h(10 + c * 64 + k * 4 + i);
            const a = q(0) * Math.PI * 2, lean = 0.12 + q(1) * 0.35, ht = 0.9 + q(2) * 0.9;
            const ex = cx + Math.cos(a) * lean, ey = y + ht, ez = cz + Math.sin(a) * lean;
            v.leaf.leaf(cx + Math.cos(a) * 0.05, y - 0.05, cz + Math.sin(a) * 0.05, ex, ey, ez, 0.05, 0.03,
                shade(base, 0.85 + q(3) * 0.3));
            if (k % 3 === 0) v.base.stud(ex, ey - 0.22, ez, 0.06, REED_HEAD, shade(REED_HEAD, 1.2));
        }
    }
}

/**
 * 一棵树，按格子哈希从几种造型里选一种（选法见 pickTree；force ≥ 0 时直接用这一种）：
 * 0 松树（树干 + 四层错位的分面松冠）；1 阔叶树（主干分出三根枝，四团叶簇）；
 * 2 红叶树（浅色树干分出三根枝，五团红叶）；3 棕榈（两节弯曲的树干 + 七片弧形长叶）。
 * 阔叶树与松树的实体树冠画在 base 层，树干树枝画在 bark 层（树皮贴图），棕榈的长叶和果子画在 base 层（纯顶点色）。
 * 高度 4~6 米。s 是整体缩放，leaf 是基础叶色，mountain 为 true 时不出棕榈、红叶树用传入的秋色。
 * 棕榈只出现在水边，松树按低频噪声成片分布、大小不一
 */
function treeCell(v: Veg, gx: number, gz: number, x: number, y: number, z: number, s: number, leaf: RGB, mountain = false,
    look?: Float32Array, force = -1) {
    const rnd = (k: number) => (i: number) => hash2(gx * 73 + i, gz * 59 + k, SEED + 4300);
    const h = (k: number) => hash2(gx, gz, SEED + 4400 + k);
    const rot = h(1) * Math.PI * 2;
    let variant = force;
    if (variant < 0) variant = pickTree(x, z, mountain, look, h);
    // 牧歌坪院边的两株花树使用原有树格，村口仍然可以通过。
    if (!mountain && force < 0 && ((x === 11 && z === 37) || (x === 57 && z === 35))) { variant = 2; s = 1.11; }
    if (variant === 4) { deadTree(v, x, y, z, s, rot, h); return; }
    if (variant === 5) { willowTree(v, x, y, z, s, rot, leaf, h, rnd); return; }
    // 松林里混合高矮不同的松树
    if (variant === 0) s *= 0.8 + h(5) * 0.72;
    // 叶子和树干乘贴图，颜色要补偿贴图的平均亮度
    const T = (c: RGB, f = 1) => shade(c, f * TEX_GAIN);
    const trunk = T(TRUNK, 0.9 + h(2) * 0.2);
    if (!v.far && !mountain && (variant === 0 || variant === 2) && s > 0.91) {
        for (let j = 0; j < 4; j++) {
            const a = rot + j * 1.57;
            v.bark.prism(x + 0.37 * s * Math.cos(a), y - 0.12, z + 0.37 * s * Math.sin(a), 0.17 * s,
                x, y + 0.73 * s, z, 0.13 * s, shade(trunk, 1.22), 3, a);
        }
    }
    /** 从 (bx,by,bz) 往方位角 a 伸出一根树枝，水平伸出 out、升高 up，返回枝梢 */
    const branch = (bx: number, by: number, bz: number, a: number, out: number, up: number, r0: number, col: RGB) => {
        const ex = bx + Math.cos(a) * out * s, ey = by + up * s, ez = bz + Math.sin(a) * out * s;
        v.bark.prism(bx, by, bz, r0 * s, ex, ey, ez, r0 * 0.45 * s, col, 4, a);
        return [ex, ey, ez];
    };
    // 实体冠层有朝向明确的亮面、侧面和深色底面，远处减少侧面数。
    const clump = (c: number[], r: number, ry: number, col: RGB, top: RGB, k: number) =>
        v.base.blob(c[0], c[1], c[2], r * s * 1.24, ry * s * 1.2, r * (1.05 + h(10 + k) * 0.35) * s,
            shade(col, 0.94), top, rnd(k), v.far ? 3 : 5);

    if (variant === 0) {
        v.bark.prism(x, y, z, 0.25 * s, x, y + 3.9 * s, z, 0.07 * s, trunk, 5, rot);
        const tiers = 4, sides = v.far ? 6 : 10;
        if (!v.far) for (let j = 0; j < 3; j++) {
            branch(x, y + (0.94 + j * 0.21) * s, z, rot + j * 2.1, 0.81, 0.94, 0.1, trunk);
        }
        for (let k = 0; k < tiers; k++) {
            const t = k / (tiers - 1), a = rot + k * 0.88;
            const r = (1.97 - t * 1.17) * s;
            const base = y + (1.72 + k * 0.88) * s;
            const tip = base + (2.22 - 0.54 * t) * s;
            const tx = x + Math.cos(a) * 0.19 * s, tz = z + Math.sin(a) * 0.19 * s;
            const ring = (i: number) => {
                const angle = a + i * 2 * Math.PI / sides;
                const len = r * ((i % 2 ? 0.61 : 0.94) + 0.22 * h(80 + k * 16 + i));
                return [x + Math.cos(angle) * len, base + (0.35 * (i % 2) + h(210 + k * 16 + i) * 0.27) * s, z + Math.sin(angle) * len];
            };
            const first = ring(0);
            let p = first;
            for (let i = 1; i <= sides; i++) {
                const q = i === sides ? first : ring(i);
                const lit = (i % 2 ? 0.08 : 0.37) + 0.3 * t + h(320 + k * 16 + i) * 0.16;
                const col = mountain || !look || look[LP.GrassG] < 0.68 ? shade(leaf, 0.7 + lit) : mix(leaf, [0.79, 0.86, 0.12], lit);
                v.base.tri(p[0], p[1], p[2], q[0], q[1], q[2], tx, tip, tz, col, x, base + 0.2 * s, z);
                if (!v.far) v.base.tri(p[0], p[1], p[2], q[0], q[1], q[2], x, base + 0.1 * s, z,
                    shade(col, 0.63), x, tip, z);
                p = q;
            }
        }
        return;
    }
    if (variant === 1) {
        // 阔叶树：粗短的树干分出两根斜枝，主干继续往上；枝梢各顶一团叶簇，下面再垫一团，树冠宽而蓬松
        const top = y + 1.6 * s;
        v.bark.prism(x, y, z, 0.3 * s, x, top, z, 0.18 * s, trunk, 6, rot);
        const col = T(leaf), light = T(mix(leaf, LEAF_LIGHT, 0.55));
        const tips = [
            branch(x, top, z, rot, 0.15, 1.2, 0.18, trunk),
            branch(x, top - 0.2 * s, z, rot + 2.3, 1.0, 0.9, 0.14, trunk),
            branch(x, top - 0.1 * s, z, rot + 4.2, 0.9, 1.0, 0.13, trunk),
        ];
        clump([tips[0][0], tips[0][1] + 0.5 * s, tips[0][2]], 1.35, 1.0, col, light, 0);
        clump(tips[1], 1.0, 0.8, col, light, 1);
        clump(tips[2], 0.95, 0.75, col, light, 2);
        const a = rot + 1.2;
        clump([x + Math.cos(a) * 0.7 * s, top + 0.9 * s, z + Math.sin(a) * 0.7 * s], 0.9, 0.7, shade(col, 0.9), light, 3);
        return;
    }
    if (variant === 2) {
        // 红叶树：浅色的高树干在 2/3 处分成三根枝，树冠是好几团红叶，又宽又高
        const blossom = !mountain && look && look[LP.GrassG] > 0.68 && look[LP.GrassB] < 0.4;
        const bark = T(blossom ? TRUNK : [0.62, 0.50, 0.40], 0.92 + h(3) * 0.16);
        const top = y + (blossom ? 1.42 : 2.2) * s;
        v.bark.prism(x, y, z, 0.32 * s, x, top, z, 0.2 * s, bark, 6, rot);
        // 平地上的红叶树偏橙红，山上的直接用传进来的秋色
        const red: RGB = blossom ? [0.98, 0.53, 0.67] : mountain ? leaf : mix(LEAF_RED, LEAF_YELLOW, h(4) * 0.35);
        const col: RGB = blossom ? [1, 0.42, 0.61] : T(red, 0.92);
        const light: RGB = blossom ? [1, 0.79, 0.8] : T(mix(red, LEAF_YELLOW, 0.3), 1.05);
        if (blossom) {
            for (let k = 0; k < 4; k++) {
                const a = rot + k * Math.PI / 2;
                const fork = branch(x, top - 0.22 * s, z, a, 0.84, 0.66, 0.18, bark);
                const end = branch(fork[0], fork[1], fork[2], a + 0.23, 0.7, 0.6 + h(30 + k) * 0.54, 0.11, bark);
                clump(end, 0.88, 0.74, col, light, k);
                if (!v.far) {
                    clump([end[0] + Math.cos(a) * 0.68 * s, end[1] - 0.2 * s, end[2] + Math.sin(a) * 0.68 * s],
                        0.55, 0.56, col, light, k + 5);
                    clump([fork[0], end[1] + 0.66 * s, fork[2]], 0.75, 0.76, red, light, k + 9);
                    for (let j = 0; j < 3; j++) {
                        const b = a + (j - 1) * 1.2;
                        clump([end[0] + 0.78 * s * Math.cos(b), end[1] + (0.11 + 0.49 * h(44 + j + k * 3)) * s,
                            end[2] + 0.78 * s * Math.sin(b)], 0.44, 0.48, red, light, 18 + j + k * 3);
                    }
                }
            }
            v.bark.prism(x, top - 0.17 * s, z, 0.2 * s, x, top + 2 * s, z, 0.09 * s, bark, 5, rot);
            clump([x, top + 2.35 * s, z], 1.22, 1, red, light, 4);
            return;
        }
        for (let k = 0; k < 3; k++) {
            const tip = branch(x, top, z, rot + k * 2.1 + (h(20 + k) - 0.5) * 0.6, 1.0 + h(30 + k) * 0.3, 1.1 + h(40 + k) * 0.4, 0.15, bark);
            clump(tip, 1.05, 0.8, col, light, k);
        }
        clump([x, top + 2.0 * s, z], 1.25, 0.95, col, light, 3);
        const a = rot + 1.05;
        clump([x + Math.cos(a) * 0.9 * s, top + 1.6 * s, z + Math.sin(a) * 0.9 * s], 0.9, 0.7, col, light, 4);
        return;
    }
    // 棕榈：两节往一边弯的细树干，顶上七片弧形长叶，中间一小团深色的果子。
    // 成片的棕榈要错落有致：整体大小（约 0.6~1.3 倍）、树干高矮（0.75~1.3 倍）、弯的程度（0.4~1.8 倍）各自随机，
    // 有高有矮、有直有斜，树冠不会排在同一个高度上
    s *= 0.6 + h(5) * 0.7;
    const tall = 0.75 + h(8) * 0.55, lean = 0.4 + h(9) * 1.4;
    const bark = T(TRUNK, 1.2);
    const a0 = rot;
    const mx = x + Math.cos(a0) * 0.25 * lean * s, mz = z + Math.sin(a0) * 0.25 * lean * s, my = y + 2.2 * tall * s;
    const tx = x + Math.cos(a0) * 0.8 * lean * s, tz = z + Math.sin(a0) * 0.8 * lean * s, ty = y + 4.3 * tall * s;
    v.bark.prism(x, y, z, 0.2 * s, mx, my, mz, 0.15 * s, bark, 5, rot);
    v.bark.prism(mx, my, mz, 0.15 * s, tx, ty, tz, 0.11 * s, bark, 5, rot);
    // 果子和长叶画在纯顶点色的 base 层：树叶贴图是一片片小叶子，投影到一整片长叶上会变成斑点
    v.base.blob(tx, ty - 0.1 * s, tz, 0.3 * s, 0.25 * s, 0.3 * s, shade(TRUNK, 0.8), TRUNK, rnd(9), 4);
    // 七片长叶（远处的块五片）：每片是一整条先上扬再下垂的弧形叶片；一高一低交替，树冠上下有层次
    const fronds = v.far ? 5 : 7;
    for (let k = 0; k < fronds; k++) {
        const a = rot + (k / fronds) * Math.PI * 2 + (h(50 + k) - 0.5) * 0.4;
        const high = (k & 1) === 1;
        const len = (high ? 1.5 : 2.0) * (0.9 + h(20 + k) * 0.25) * s;
        const rise = (high ? 0.75 : 0.4) * s;
        const droop = (high ? 0.1 : 0.7 + h(30 + k) * 0.5) * s;
        v.base.frond(tx, ty, tz, Math.cos(a), Math.sin(a), len, rise, droop, 0.34 * s,
            shade(LEAF_LIGHT, (high ? 0.95 : 0.8) + h(40 + k) * 0.2));
    }
}

/**
 * 一个石头格子（不可走）的模型，按格子哈希从几种造型里选一种：
 * 0 圆滚的大石头；1 一大两小的石堆；2 长苔藓的大石头（花岗岩）；
 * 3 叠起来的扁平石板；4 往上收的石柱（层状砂岩）。
 * 朝向、尺寸、颜色都有随机变化。scale 决定水平尺寸（1 = 基本占满格子），
 * hScale 是这一带石头的整体高矮（石林里有的地方高耸、有的地方低矮）。
 * far = true（远处的块）时切面减少：7 -> 5，高大石柱 9 -> 7
 */
function stoneCell(granite: MeshBuilder, strata: MeshBuilder, gx: number, gz: number,
    x: number, y: number, z: number, jitter: number, scale = 1, hScale = 1, strataZone = 0.4, far = false) {
    const seg = far ? 5 : 7;
    const rnd = (k: number) => (i: number) => hash2(gx * 97 + i, gz * 89 + k, SEED + 4000);
    const h = (k: number) => hash2(gx, gz, SEED + 4100 + k);
    // 岩性按区域决定（一片灰色花岗岩、一片黄色砂岩），不再逐格随机混在一起
    // 花岗岩：0 圆石 / 1 石堆 / 2 苔藓石（少）；砂岩：3 石板 / 4 石柱
    const variant = h(0) < strataZone
        ? (h(7) < 0.55 ? 3 : 4)
        : (h(7) < 0.5 ? 0 : h(7) < 0.85 ? 1 : 2);
    const rot = h(1) * Math.PI * 2;
    const R = CELL * 0.5 * scale;   // 格子半宽
    const gcol = shade(GRANITE, 0.9 + jitter * 0.2);
    const scol = shade(STRATA, 0.9 + jitter * 0.2);
    // 偏离格子中心一点（小石头偏得更多，避免一格一个中心）
    const ox = (h(2) - 0.5) * (0.3 + 0.8 * (1 - scale)), oz = (h(3) - 0.5) * (0.3 + 0.8 * (1 - scale));
    switch (variant) {
        case 0: {
            const s = 0.85 + h(4) * 0.3;
            granite.rock(x + ox, y, z + oz, R * 0.95 * s, R * (0.75 + h(5) * 0.2) * s, (1.3 + h(6) * 0.6) * s * hScale, rot, gcol, rnd(0), 1.08, undefined, seg);
            break;
        }
        case 1: {
            granite.rock(x + ox, y, z + oz, R * 0.7, R * 0.6, (1.3 + h(4) * 0.4) * hScale, rot, gcol, rnd(0), 1.05, undefined, seg);
            for (let k = 0; k < 2; k++) {
                const a = rot + k * 2.4 + h(10 + k);
                const d = R * 0.6;
                const s = 0.3 + h(12 + k) * 0.2;
                granite.rock(x + Math.cos(a) * d, y, z + Math.sin(a) * d, R * s, R * s * 0.85, 0.7 * s * 2 * hScale,
                    a, shade(gcol, 0.92 + h(14 + k) * 0.15), rnd(1 + k), 1.1, undefined, seg);
            }
            break;
        }
        case 2: {
            const s = 0.9 + h(4) * 0.25;
            granite.rock(x + ox, y, z + oz, R * 0.92 * s, R * 0.82 * s, (1.1 + h(5) * 0.4) * s * hScale, rot, gcol, rnd(0), 1.12,
                strataZone === 0 ? undefined : shade(MOSS, 0.9 + h(6) * 0.2), seg);
            break;
        }
        case 3: {
            // 2~3 层扁平石板，越往上越小，每层朝向略有偏转
            const n = 2 + (h(4) < 0.5 ? 1 : 0);
            let yy = y;
            for (let k = 0; k < n; k++) {
                const s = 1 - k * 0.24;
                const th = (0.45 + h(5 + k) * 0.25) * hScale;
                strata.rock(x + ox * (1 + k), yy, z + oz * (1 - k), R * 0.95 * s, R * 0.8 * s, th + 0.2, rot + k * 0.4,
                    shade(scol, 0.95 + h(8 + k) * 0.12), rnd(k), 1.02, undefined, seg);
                yy += th;
            }
            break;
        }
        default: {
            // 石柱 + 脚下一块碎石。约三分之一是高大的石柱：高 1.7~2.8 倍、粗 1.3~1.7 倍（粗细不受格子内缩放影响，
            // 可以略微超出格子），石林里高矮差别大，不会一片同样高的石笋
            const s = 0.85 + h(4) * 0.3;
            const big = h(20) < 0.35;
            const tall = big ? 1.7 + h(21) * 1.1 : 0.8 + h(21) * 0.5;
            const fat = big ? (1.3 + h(22) * 0.4) / Math.max(scale, 0.6) : 1;
            const pr = R * fat;
            strata.rock(x + ox, y, z + oz, pr * 0.75 * s, pr * 0.65 * s, (2.2 + h(5) * 0.9) * s * tall * hScale, rot, scol, rnd(0),
                big ? 0.86 : 0.82, undefined, big ? seg + 2 : seg);
            const a = rot + 1.9;
            strata.rock(x + Math.cos(a) * pr * 0.7, y, z + Math.sin(a) * pr * 0.7, pr * 0.3, pr * 0.25, 0.45 * hScale * (big ? 1.5 : 1),
                a, shade(scol, 0.9), rnd(1), 1.1, undefined, seg);
            break;
        }
    }
}

/**
 * 大石头：一颗石头跨好几格，只在成片的石林里出现。
 * 由全局哈希决定，所以相邻块算出完全一样的结果（中心所在的块负责画，其余块只用来避开重叠）
 */
interface BigStone { x: number; z: number; r: number; h: number; rot: number; strata: boolean; moss: boolean; seed: number }
const BIG_STONE_STEP = 10;
const BIG_STONE_REACH = 9;   // 半径上限 + 余量，查覆盖范围时用

class BigStoneCache {
    private map = new Map<number, BigStone | null>();
    constructor(private kindG: (gx: number, gz: number) => number) { }
    private at(ix: number, iz: number): BigStone | null {
        const key = ix * 73856093 + iz * 19349663;
        let s = this.map.get(key);
        if (s !== undefined) return s;
        s = bigStoneAt(ix, iz, this.kindG);
        this.map.set(key, s);
        return s;
    }
    /** 覆盖点 (wx,wz) 的大石头中，距离最近的那颗的“靠近程度”（0 没碰到，1 完全盖住） */
    cover(wx: number, wz: number): number {
        let best = 0;
        const i0 = Math.floor(wx / BIG_STONE_STEP), j0 = Math.floor(wz / BIG_STONE_STEP);
        for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
            const s = this.at(i, j);
            if (!s) continue;
            const t = 1 - Math.hypot(wx - s.x, wz - s.z) / (s.r + 0.6);
            if (t > best) best = t;
        }
        return best;
    }
    /** 可能与本块相交的全部大石头（先把本块及周围一圈网格点算出来，之后 all() 才完整） */
    all(): BigStone[] {
        const out: BigStone[] = [];
        for (const s of this.map.values()) if (s) out.push(s);
        return out;
    }
    /** 保证覆盖矩形 [x0,x1]×[z0,z1]（外扩半径余量）的网格点都已计算 */
    ensure(x0: number, z0: number, x1: number, z1: number) {
        const i0 = Math.floor((x0 - BIG_STONE_REACH) / BIG_STONE_STEP), i1 = Math.floor((x1 + BIG_STONE_REACH) / BIG_STONE_STEP);
        const j0 = Math.floor((z0 - BIG_STONE_REACH) / BIG_STONE_STEP), j1 = Math.floor((z1 + BIG_STONE_REACH) / BIG_STONE_STEP);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.at(i, j);
    }
}

function bigStoneCover(c: BigStoneCache, wx: number, wz: number): number { return c.cover(wx, wz); }

/** 网格点 (ix,iz) 上的大石头（没有则返回 null） */
function bigStoneAt(ix: number, iz: number, kindG: (gx: number, gz: number) => number): BigStone | null {
    const h = (k: number) => hash2(ix, iz, SEED + 4700 + k);
    if (h(0) > 0.7) return null;   // 不是每个网格点都有
    const x = (ix + 0.5) * BIG_STONE_STEP + (h(1) - 0.5) * BIG_STONE_STEP * 0.7;
    const z = (iz + 0.5) * BIG_STONE_STEP + (h(2) - 0.5) * BIG_STONE_STEP * 0.7;
    // 只长在成片的石林里：中心和周围一圈都得是石头格子
    let rock = 0, n = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        n++;
        if (kindG(Math.floor(x / CELL) + dx * 2, Math.floor(z / CELL) + dz * 2) === Cell.Rock) rock++;
    }
    if (rock < n - 1) return null;
    const zone = stoneZone(x, z);
    return {
        x, z,
        r: 2.2 + h(3) * 2.6,          // 直径 4~10 米
        h: (1.4 + h(4) * 2.4) * stoneHeightScale(x, z),
        rot: h(5) * Math.PI * 2,
        strata: h(6) < zone,
        moss: h(7) < 0.12,
        seed: (hash2(ix, iz, SEED + 4800) * 1e9) | 0,
    };
}

/**
 * 这一带石头的整体高矮（0.6~1.6），几十米一个变化，石林里有高耸的石柱区也有低矮的碎石区。
 * 再乘地貌的石头高度倍数（LP.StoneH，乱石林 1.3）
 */
function stoneHeightScale(wx: number, wz: number): number {
    return (0.6 + fbm(wx / 46, wz / 46, 2, SEED + 4900)) * biomeLook(wx, wz)[LP.StoneH];
}

/** 这一带的岩性（0 全是花岗岩，1 全是砂岩），大片渐变，灰色和黄色不会一格一格混在一起；加地貌偏移（LP.StrataBias） */
function stoneZone(wx: number, wz: number): number {
    return fbm(wx / 34, wz / 34, 2, SEED + 5000) + biomeLook(wx, wz)[LP.StrataBias];
}

function drawBigStone(granite: MeshBuilder, strata: MeshBuilder, s: BigStone) {
    const mb = s.strata ? strata : granite;
    const col = shade(s.strata ? STRATA : GRANITE, 0.92 + hash2(s.seed, 1, SEED + 4810) * 0.16);
    const rnd = (i: number) => hash2(s.seed, i, SEED + 4820);
    const rx = s.r * (0.85 + hash2(s.seed, 2, SEED + 4830) * 0.3);
    const rz = s.r * (0.85 + hash2(s.seed, 3, SEED + 4830) * 0.3);
    const bulge = s.strata ? 0.8 + hash2(s.seed, 4, SEED + 4830) * 0.25 : 1.02 + hash2(s.seed, 4, SEED + 4830) * 0.16;
    // 近景主岩保留大折面，与路缘碎石使用相同的分面方式。
    mb.rock(s.x, terrainHeight(s.x, s.z) - 0.4, s.z, rx, rz, s.h, s.rot, col, rnd, bulge,
        s.moss ? shade(MOSS, 0.9 + hash2(s.seed, 5, SEED + 4830) * 0.2) : undefined, 8);
}

/** 格子角落的碎石：只在石头格子旁边出现，打破格子的轮廓 */
function pebbles(granite: MeshBuilder, strata: MeshBuilder, gx: number, gz: number,
    x0: number, z0: number, y: number, big: BigStoneCache, strataZone: number, extra = 0) {
    const h = (k: number) => hash2(gx, gz, SEED + 4950 + k);
    const n = extra + 1 + Math.floor(h(0) * 2);
    for (let k = 0; k < n; k++) {
        const px = x0 + h(10 + k) * CELL, pz = z0 + h(20 + k) * CELL;
        if (big.cover(px, pz) > 0) continue;
        const mb = h(30 + k) < strataZone ? strata : granite;
        const r = 0.16 + h(40 + k) * 0.22;
        const col = shade(mb === strata ? STRATA : GRANITE, 0.85 + h(50 + k) * 0.25);
        // 碎石很小，4 个切面、两圈顶点就够（12 个三角形）
        mb.rock(px, y - 0.1, pz, r, r * (0.75 + h(60 + k) * 0.4), 0.22 + h(70 + k) * 0.28,
            h(80 + k) * Math.PI * 2, col, i => hash2(gx * 17 + k, gz * 13 + i, SEED + 4960), 1.1, undefined, 4);
    }
}

/** 砂石路面：所有格子同一个颜色（不做逐格明暗，否则会拼成棋盘格），深浅变化交给贴图 */
const GRAVEL_COL = shade(COLORS[Cell.Road], TEX_GAIN);
/** 桥面顶部高度 = 可走高度，角色正好站在桥面上 */

const DECK_THICK = 0.22;
const RAIL_H = 0.95;

/**
 * 一个桥格子的模型：木板桥面（贴图）+ 桥面侧边 + 临水一侧的栏杆（立柱、扶手、中栏）+ 立柱下的桥墩。
 * 立柱放在格子边的中点，每段扶手正好一个格子长，相邻格子的栏杆首尾相接。
 */
function buildBridgeCell(mb: MeshBuilder, plank: MeshBuilder, kindAt: (lx: number, lz: number) => number,
    lx: number, lz: number, x0: number, z0: number, alongX: boolean, floorY: number, jitter: number) {
    const x1 = x0 + CELL, z1 = z0 + CELL;
    const cxw = x0 + CELL / 2, czw = z0 + CELL / 2;
    const deck = (x: number, z: number) => waterY(x, z) + DECK_CLEARANCE;

    // 桥面：一个格子 = 一张木板贴图，贴图的 u 是木板长度方向
    const deckCol = shade(COLORS[Cell.Bridge], (0.96 + jitter * 0.08) * TEX_GAIN);
    const uv = alongX
        ? [0, 0, 0, 1, 1, 1, 1, 0]    // 桥沿 x 延伸：木板沿 z 铺，u 对应 z
        : [0, 0, 1, 0, 1, 1, 0, 1];   // 桥沿 z 延伸：木板沿 x 铺，u 对应 x
    plank.quad([x0, deck(x0, z0), z0], [x1, deck(x1, z0), z0], [x1, deck(x1, z1), z1], [x0, deck(x0, z1), z1], deckCol, [cxw, -1000, czw], uv);

    const sideCol = shade(COLORS[Cell.Bridge], 0.78);
    const ref = [cxw, deck(cxw, czw) - DECK_THICK / 2, czw];
    // 四条边：邻格方向 (dx,dz) + 边的两个端点
    const edges: [number, number, number, number, number, number][] = [
        [0, -1, x0, z0, x1, z0],
        [0, 1, x0, z1, x1, z1],
        [-1, 0, x0, z0, x0, z1],
        [1, 0, x1, z0, x1, z1],
    ];
    for (const [dx, dz, ax, az, bx, bz] of edges) {
        const nk = kindAt(lx + dx, lz + dz);
        if (nk === Cell.Bridge) continue;
        // 桥面侧边（与陆地相接处会埋进地形里）
        const a = deck(ax, az), b = deck(bx, bz);
        const top = (a + b) / 2, bot = top - DECK_THICK;
        mb.quad([ax, a - DECK_THICK, az], [bx, b - DECK_THICK, bz], [bx, b, bz], [ax, a, az], sideCol, ref);
        if (nk !== Cell.Water) continue;

        // 栏杆往格子内缩一点
        const inset = 0.12;
        const mx = (ax + bx) / 2 - dx * inset, mz = (az + bz) / 2 - dz * inset;
        const alongEdgeX = dz !== 0;
        // 立柱 + 桥墩（桥墩一直插到水底）
        mb.box(mx, bot, mz, 0.16, top - bot + RAIL_H, 0.16, POST, shade(POST, 1.15));
        if (floorY < bot) mb.box(mx, floorY - 0.2, mz, 0.26, bot - floorY + 0.2, 0.26, shade(POST, 0.85));
        // 扶手和中栏
        mb.box(mx, top + RAIL_H - 0.1, mz, alongEdgeX ? CELL : 0.1, 0.1, alongEdgeX ? 0.1 : CELL, RAIL, shade(RAIL, 1.15));
        mb.box(mx, top + RAIL_H * 0.45, mz, alongEdgeX ? CELL : 0.06, 0.07, alongEdgeX ? 0.06 : CELL, shade(RAIL, 0.92));
    }
}

/** 水深达到这个值（米）时视为最深颜色 */
const WATER_FULL_DEPTH = 2.5;
/**
 * 浅水岸（任务 5.10，设计 05 §4.1"浅水（离岸 ≤ 1 格）可以涉水行走"）：离岸一格（CELL 米）以内的水面顶点，
 * 深度值最多取这么多，水面 shader 按它混出浅水色、更透明，看得出哪一圈能涉水。
 * 大于 shader 的泡沫阈值 0.15，不会多出泡沫；原来就更浅的顶点不变。
 */
const SHALLOW_SHORE_DEPTH = 0.3;

/**
 * 浅水岸判定（任务 5.10，设计 05 §4.1"浅水（离岸 ≤ 1 格）"）：顶点深度 d，四邻的深度 left/right/up/down。
 * 离岸一格（四邻有一个露出水面，深度 ≤ 0）且本身比浅水岸深时，深度压到 SHALLOW_SHORE_DEPTH；否则原样返回。
 * 抽出来是为了测试能直接断言，不依赖 Laya。
 */
export function shallowShoreDepth(d: number, left: number, right: number, up: number, down: number): number {
    if (d > SHALLOW_SHORE_DEPTH && (left <= 0 || right <= 0 || up <= 0 || down <= 0)) return SHALLOW_SHORE_DEPTH;
    return d;
}

/**
 * 块 (cx,cz) 的水面网格（世界坐标），只覆盖有顶点低于水位的格子；没有水返回 null。
 * 顶点色 r = 水深 0~1，水面 shader 用它混合深浅颜色和岸边泡沫；
 * a = 跌水白沫强度，g = 浊水程度（沼泽的黄绿水），b = 冰面程度（北域），都是 0~1，按地貌平滑过渡。
 */
export function buildWaterMesh(cx: number, cz: number): Laya.Mesh | null {
    const N = CHUNK_CELLS;
    const gx0 = cx * CHUNK_CELLS, gz0 = cz * CHUNK_CELLS;
    const D = new Float32Array((N + 1) * (N + 1));
    // 多算一圈（下标 (z+1)*(N+3)+x+1），判断块边上的顶点离岸近不近，相邻块在共享边上结果一致
    const W = N + 3;
    const DE = new Float32Array(W * W);
    for (let z = -1; z <= N + 1; z++)
        for (let x = -1; x <= N + 1; x++)
            DE[(z + 1) * W + x + 1] = (waterY((gx0 + x) * CELL, (gz0 + z) * CELL) - gridHeight(gx0 + x, gz0 + z)) / WATER_FULL_DEPTH;
    for (let z = 0; z <= N; z++)
        for (let x = 0; x <= N; x++) {
            const c = (z + 1) * W + x + 1;
            // 浅水岸（5.10）：上下左右一格内有露出水面的顶点（岸），深度最多取 SHALLOW_SHORE_DEPTH
            D[z * (N + 1) + x] = shallowShoreDepth(DE[c], DE[c - 1], DE[c + 1], DE[c - W], DE[c + W]);
        }

    const verts: number[] = [];
    const idx: number[] = [];
    const vmap = new Int32Array((N + 1) * (N + 1)).fill(-1);
    const vert = (x: number, z: number) => {
        const k = z * (N + 1) + x;
        if (vmap[k] < 0) {
            vmap[k] = verts.length / 10;
            const d = Math.max(0, Math.min(1, D[k]));
            // g = 沼泽浊水程度，b = 冰面程度（按地貌，水面 shader 用它们混色）
            const wx = (gx0 + x) * CELL, wz = (gz0 + z) * CELL;
            const L = biomeLook(wx, wz);
            const fall = Math.abs(waterY(wx, wz + CELL) - waterY(wx, wz - CELL))
                + Math.abs(waterY(wx + CELL, wz) - waterY(wx - CELL, wz));
            verts.push(wx, waterY(wx, wz), wz, 0, 1, 0, d, L[LP.Murk], L[LP.Ice], smoothstep(0.28, 1.2, fall));
        }
        return vmap[k];
    };
    for (let z = 0; z < N; z++) {
        for (let x = 0; x < N; x++) {
            const k = z * (N + 1) + x;
            if (D[k] <= 0 && D[k + 1] <= 0 && D[k + N + 1] <= 0 && D[k + N + 2] <= 0) continue;
            const a = vert(x, z), b = vert(x + 1, z), c = vert(x + 1, z + 1), d = vert(x, z + 1);
            // 从上往下看顺时针（Laya 的正面，与 MeshBuilder 一致）
            idx.push(a, c, d, a, b, c);
        }
    }
    if (idx.length === 0) return null;
    const decl = Laya.VertexMesh.getVertexDeclaration("POSITION,NORMAL,COLOR");
    return Laya.PrimitiveMesh._createMesh(decl, new Float32Array(verts), new Uint16Array(idx));
}

export interface WorldMaterials {
    terrain: Record<TerrainLayer, Laya.Material>;
    water: Laya.Material;
}

function terrainMaterial(tex: Laya.BaseTexture | null): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    if (tex) m.albedoTexture = tex;
    m.lock = true;
    return m;
}

/** 叶簇面片 / 松枝材质：alpha 测试裁出叶片轮廓，双面显示（从背面、从下面也要看得见） */
function leafCardMaterial(tex: Laya.BaseTexture): Laya.BlinnPhongMaterial {
    const m = terrainMaterial(tex);
    m.lock = false;
    m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_CUTOUT;
    // 远处贴图缩小后 alpha 被平均变淡，阈值低一点，远看树冠不会变稀
    m.alphaTestValue = 0.35;
    m.cull = Laya.RenderState.CULL_NONE;
    m.lock = true;
    return m;
}

/** 地形和水面共用的材质（游戏运行和编辑器预览共用） */
export function createWorldMaterials(): WorldMaterials {
    const water = createWaterMaterial();
    water.lock = true;
    return {
        terrain: {
            base: terrainMaterial(null),
            ground: createGroundMaterial(GRAVEL_COL),
            plank: terrainMaterial(plankTexture()),
            granite: terrainMaterial(graniteTexture()),
            strata: terrainMaterial(strataTexture()),
            foliage: terrainMaterial(foliageTexture()),
            bark: terrainMaterial(barkTexture()),
            leafcard: leafCardMaterial(leafCardTexture()),
            pine: leafCardMaterial(pineTexture()),
            spirit: spiritMaterial(),
        },
        water,
    };
}
