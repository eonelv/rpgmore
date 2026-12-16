import { ABILITY_BITS } from "../data/Abilities";

/** 世界的全局参数 */
export const SEED = 20261104;

/** 寻路格子边长（米） */
export const CELL = 2;
/** 每个块的边长（格子数） */
export const CHUNK_CELLS = 32;
/** 每个块的边长（米） */
export const CHUNK_SIZE = CELL * CHUNK_CELLS;

/** 以玩家所在块为中心，最多考虑加载半径内的块（2 => 5x5）；其中只加载距离不超过 LOAD_DIST 的 */
export const LOAD_RADIUS = 2;
/**
 * 玩家到块（最近的边）的距离（米）不超过 LOAD_DIST 才加载，超过 UNLOAD_DIST 就卸载。
 * 雾在 145 米处全白，再远的块看不见，不用留在显存里；两个值差 16 米，在边界来回走不会反复加载。
 * LOAD_DIST 不能超过 LOAD_RADIUS × CHUNK_SIZE
 */
export const LOAD_DIST = 128;
export const UNLOAD_DIST = 144;
/**
 * 远处的块用简化版网格（省显存）：距离小于 LOD_NEAR_DIST 换成完整版，大于 LOD_FAR_DIST 换成简化版，
 * 两者之间保持原样（避免来回走时反复重建）；新加载的块按 LOD_BUILD_DIST 决定
 */
export const LOD_NEAR_DIST = 56;
export const LOD_BUILD_DIST = 72;
export const LOD_FAR_DIST = 88;
/** 寻路数据保留半径（块）。寻路数据很小，可以比画面保留得更远 */
export const NAV_KEEP_RADIUS = 8;

/** 格子类型 */
export const Cell = {
    Grass: 0,
    Sand: 1,
    Road: 2,
    Bridge: 3,
    Water: 4,
    Rock: 5,
    Tree: 6,
    /** 生成后与道路不连通的空地会被填成灌木，保证剩下的可走区域全部连通 */
    Bush: 7,
    /** 树被砍掉后留下的树桩，可以通行 */
    Stump: 8,
    /** 山体（地形本身隆起，不可通行） */
    Mountain: 9,
    /**
     * 临时冰面：冰箭把水面冻成的冰（设计 05 §4.1、§7），可以通行。
     * 临时改动，不写进存档，读档、刷新后消失（game/world/CellActions 的 temps 按帧计时，到期融化回水）。
     * 画面：ChunkRenderer 不在本任务范围，暂时按 Grass 画（地面网格的缺省分支）；建议见 docs/进度/3.2.md 集成说明。
     */
    Ice: 10,
    /**
     * 碎石：带裂纹的岩石被击碎后的地面（设计 05 §4.5），可以通行。
     * 永久改动，写进世界改动存档（data/World 的 EDIT_EXPIRE_SECONDS 里没有这一行 = 永久）。
     * 画面：暂时按 Rock 画（地面网格把它当草地贴图，和 Rock 一样）。
     */
    Rubble: 11,
    /**
     * 可破岩石：标了裂纹的岩石（设计 05 §4.5"只对标有裂纹的岩石有效"），不可通行。
     * 世界生成目前不产生这种格子，由 3.3 的锁点印章（LockStamp）生成；破岩后变成 Rubble。
     * 画面：暂时按 Rock 画（地面网格把它当草地贴图，和 Rock 一样）。
     */
    CrackedRock: 12,
    /**
     * 藤蔓墙：火箭烧掉后变成草地（设计 05 §4.8），不可通行。
     * 现在就加：格子改动的动作表（data/World 的 CELL_ACTIONS）要引用它，而格子编号一旦定下不能改
     * （data/World 的 EDIT_EXPIRE_SECONDS、存档里的格子类型都按编号存）。世界生成目前不产生这种格子，
     * 由 3.3 的锁点印章生成。烧掉的藤蔓墙不会长回来（设计 05 §4.8；3.3 用 WorldEdits 的永久标记实现，见 CellActions）。
     * 画面：暂时按 Bush 画（地面网格把它当草地贴图）。
     */
    VineWall: 13,
    /**
     * 密灌木（任务 3.3）：锁点印章"灌木圈"用的灌木，不可通行。和 Bush 的区别是**不能砍、只能用火箭烧**：
     * 普通灌木砍掉就能过（ChopController，不要能力），印章要是用普通灌木，没有火箭也能砍出一条路，锁点就锁不住。
     * 烧掉后变成草地，和烧灌木一样 30 分钟长回（长回的是生成时的类型，即密灌木）。
     * 画面：ChunkRenderer 不在 3.3 的范围，暂时走缺省分支，建议按 Bush 画得更密，见 docs/进度/3.3.md。
     */
    Thicket: 14,
    /**
     * 灵桥（5.0 接口先行）：跨水、跨深谷的桥，只有开着灵视时能走（设计 05 §4.4）。白天残桥、夜晚完整由 5.2 决定哪些格子算数。
     * 编号先定下（格子编号一旦定下不能改）；世界生成不产生，由 5.10 的印章生成，画法也在 5.10。
     * 可走性：WALKABLE 里为 false，开灵视时的放行由 5.2 接到 isWalkableFor（运行时掩码位）
     */
    SpiritBridge: 15,
    /** 灵门（5.0 接口先行）：只有开着灵视时能穿过（设计 05 §4.4）。其余同 SpiritBridge */
    SpiritGate: 16,
    /**
     * 深谷（5.18，滑翔锁）：任何能力都不可走，不能攀爬、不能游泳，只能从高处滑翔跨过去（设计 05 §4.3）。
     * 由锁点印章 chasm、chasmMoat 生成，印章同时用高度钩子把深谷和内圈压低（world/LockStamps 的 lockHeightAt）。
     * 灵桥判定（TerrainStamps 的 isGap）把它算作要跨越的格子。
     */
    Chasm: 17,
    /** 农舍、磨坊和木栅栏的实体占地，不能当成资源采集。 */
    Structure: 18,
    Fence: 19,
} as const;

/**
 * 没有能力时能不能走：下标 = Cell 编号。
 * Ice、Rubble 可以走（冰面可以行走、碎石地可以通行）；CrackedRock、VineWall、Thicket 不可以。
 * 新增格子类型时这里要加一项，否则 isWalkableKind 对它返回 false（当成不可走）。
 */
const WALKABLE = [
    true, true, true, true, false, false, false, false, true, false,
    true, true, false, false, false,
    // 15 SpiritBridge、16 SpiritGate（5.0）：没有灵视时不可走
    false, false,
    // 17 Chasm（5.18）：深谷，任何能力都不可走
    false,
    // 18 Structure、19 Fence：实体建筑与栅栏
    false, false,
];

export function isWalkableKind(kind: number): boolean {
    return WALKABLE[kind] === true;
}

/**
 * 有能力时能不能走（设计 05 §7：isWalkableKind 改为 isWalkableFor）。
 * abilities 是能力位掩码（data/Abilities 的 ABILITY_BITS），不传或传 0 时和 isWalkableKind 完全一样：
 * - 游泳（swim）：Water 可以走（设计 05 §4.1"走进 Water 格子就开始游泳"）
 * - 攀爬（climb）：Mountain 可以走（设计 05 §4.2）
 * 其余能力不改变可走性：破岩是把 CrackedRock 击碎成 Rubble（格子改动，见 data/World 的 CELL_ACTIONS），
 * 不是"带着能力就能穿过"；元素箭、滑翔、环境抗性、渡海都不改格子的可走性（设计 05 §4、§7）。
 * 灵视（任务 5.2）：SpiritBridge、SpiritGate 在掩码带 spiritSight 位时可走（设计 05 §4.4）。
 * 渡海是坐骑（小船），3.2 不处理；小船能不能进水由以后的坐骑系统决定，不在这里放行。
 * 深谷（Chasm，5.18）带什么能力都不可走（滑翔是跨越，不是走，见 tools/lockAudit 的 glideLandings）。
 */
export function isWalkableFor(kind: number, abilities = 0): boolean {
    if (WALKABLE[kind] === true) return true;
    if (kind === Cell.Water) return (abilities & ABILITY_BITS.swim) !== 0;
    if (kind === Cell.Mountain) return (abilities & ABILITY_BITS.climb) !== 0;
    // 灵桥、灵门：开着灵视（能力掩码带 spiritSight 位）时可以走（设计 05 §4.4，任务 5.2）。
    // 白天残桥、夜晚完整是画面表现，由 5.10 地形印章决定哪些格子画成残桥/完整桥，可走判断只看灵视位。
    if (kind === Cell.SpiritBridge || kind === Cell.SpiritGate) return (abilities & ABILITY_BITS.spiritSight) !== 0;
    return false;
}

/** 可以被砍掉的格子，以及砍掉后变成什么 */
export function chopResult(kind: number): number | null {
    if (kind === Cell.Tree) return Cell.Stump;
    if (kind === Cell.Bush) return Cell.Grass;
    return null;
}

export function chunkKey(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
}
