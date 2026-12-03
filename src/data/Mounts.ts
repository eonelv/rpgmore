/**
 * 坐骑表和骑乘、驯服的数值（任务 4.7、5.13）。来源：设计/06-坐骑.md（§2 驯服、§3 种类和地形系数、§4 骑乘规则、§5 马厩）。
 *
 * - 4.7：草原马（长风原牧歌坪，前置：长风原首领裂风狼王）。
 * - 5.13：灵鹿（迷雾林藏鹿径，古藤之母后）、雪狼（苍龙岭雪松坳，雷翼苍鹏后）、灵鹤（栖霞谷回风谷，镜中客后 + 灵息上限 ≥ 200）。
 *   骆驼和小船不在 5.13 范围（实现计划没有对应任务）：地形系数全表照抄了骆驼一列，MOUNTS 里没有骆驼。
 *   设计没写、由 5.13 定的数值在注释里标"5.13 定"，见 docs/进度/5.13.md。
 * - 5.13 的水：浅水 = 离岸 1 格以内（和 5.1 的涉水同一个判定），更远是深水。灵鹿、雪狼能进浅水，灵鹤能进深水；
 *   草原马仍然不能下水（4.7 的行为，见 HORSE.water）。
 * - 地形系数（§3）按格子类型分类（mountTerrainOf）：道路、桥 = road；沙 = sand；冰面 = snow（世界里还没有雪地格子）；
 *   周围 8 格里有树 = forest（"林地（树下）"）；其他可走格 = grass。水（世界里只有一种水，按深水算）、山体不能骑，进去就下马。
 * - 驯服（§2）：设计只给了"约 8 秒"、"失衡 3 次"、"冷却 30 秒"、"持续消耗灵息"，其余数值 4.7 定，见 docs/进度/4.7.md。
 * - 结果码和提示文字也放在这里，ui 不 import game 也能显示。
 *
 * 纯数据 + 纯函数，不依赖 Laya；只 import world/WorldConfig（格子编号）和 data/Weather 的类型。
 */
import { CELL, Cell } from "../world/WorldConfig";
import type { WeatherId } from "./Weather";

// ───────────────────────── 坐骑种类 ─────────────────────────

/** 地形分类（设计 06 §3 地形速度系数表的行，陆地部分） */
export type MountTerrain = "road" | "grass" | "sand" | "forest" | "snow";
/** 水的两行（设计 06 §3）：浅水 = 离岸 1 格以内（和 5.1 的涉水同一个判定），深水 = 更远 */
export type MountWater = "shallow" | "deep";
/** 地形速度系数表的全部七行 */
export type MountGround = MountTerrain | MountWater;
/** 特殊动作：草原马冲刺（冲刺键）、灵鹿跳跃、雪狼嗅迹、灵鹤起飞（坐骑动作键） */
export type MountSpecial = "sprint" | "leap" | "scent" | "takeoff";

/**
 * 地形速度系数全表（设计 06 §3，照抄；null = 不可）。列：马、鹿、雪狼、骆驼、灵鹤。
 * 各坐骑的 terrain / water 字段从这里取；骆驼不在 MOUNTS 里，只留表（以后做骆驼直接用）。
 * 例外：草原马的浅水是 0.5，但 4.7 定了"马不能下水"（进水就下马），5.13 派工单要求不改变马的已有行为，
 * 所以 HORSE.water 的浅水仍是 null（见 HORSE 的注释）
 */
export const MOUNT_TERRAIN_TABLE: Readonly<Record<"horse" | "deer" | "wolf" | "camel" | "crane", Readonly<Record<MountGround, number | null>>>> = {
    //        道路、桥       草地         沙地         林地（树下）    雪地         浅水            深水
    horse: { road: 1.15, grass: 1.0, sand: 0.7, forest: 0.7, snow: 0.6, shallow: 0.5, deep: null },
    deer: { road: 1.0, grass: 1.0, sand: 0.8, forest: 1.0, snow: 0.7, shallow: 0.6, deep: null },
    wolf: { road: 1.0, grass: 0.9, sand: 0.8, forest: 0.8, snow: 1.1, shallow: 0.6, deep: null },
    camel: { road: 1.0, grass: 0.9, sand: 1.1, forest: 0.7, snow: 0.6, shallow: 0.5, deep: null },
    crane: { road: 1.0, grass: 1.0, sand: 1.0, forest: 0.8, snow: 1.0, shallow: 1.0, deep: 0.9 },
};

/** 全表里某一列的陆地部分（五行，陆地没有 null） */
function landOf(col: keyof typeof MOUNT_TERRAIN_TABLE): Record<MountTerrain, number> {
    const t = MOUNT_TERRAIN_TABLE[col];
    return { road: t.road!, grass: t.grass!, sand: t.sand!, forest: t.forest!, snow: t.snow! };
}

export interface MountDef {
    readonly id: string;
    readonly name: string;
    /** 速度（米/秒） */
    readonly speed: number;
    /** 地形速度系数（陆地五行） */
    readonly terrain: Readonly<Record<MountTerrain, number>>;
    /** 水上的速度系数：null = 不能进（进去就下马） */
    readonly water: Readonly<Record<MountWater, number | null>>;
    /** 在深水上每秒消耗的灵息（灵鹤掠水 10；其他坐骑进不了深水，为 0） */
    readonly deepRate: number;
    /** 冲刺：速度倍数、每秒灵息（设计只给草原马冲刺；其他坐骑 ×1、0 灵息，按冲刺键不加速也不耗灵息，5.13 定） */
    readonly sprintMul: number;
    readonly sprintRate: number;
    /** 特殊动作 */
    readonly special: MountSpecial;
    /** 这些天气下不减速（设计 06 §6"暴风雪中只有雪狼不减速"） */
    readonly weatherImmune: readonly WeatherId[];
    /** 驯服前置：打败哪个首领（data/Bosses 的 id；还没进首领表的用 data/Quests 的 BOSS_* 同名 id） */
    readonly boss: string;
    /** 前置首领的名字、所在区域（提示文字、面板用） */
    readonly bossName: string;
    readonly area: string;
    /** 驯服还要灵息上限不低于这个值（设计 06 §2"灵鹤需要 200 以上灵息"；其他为 0） */
    readonly minSpiritMax: number;
    /** 野生群所在的小地名 */
    readonly place: string;
    /** 野生群中心（世界坐标，米）；null = 还没摆（交给关卡摆放，见 docs/进度/5.13.md 集成说明） */
    readonly herd: { readonly x: number; readonly z: number } | null;
    /** 地貌特长和特殊动作的一句话说明（坐骑面板用，设计 06 §3） */
    readonly desc: string;
    /** 没打败前置首领时，靠近野生群按交互键的提示 */
    readonly lockedText: string;
    /** 毛色（第 0、1 种普通，最后一种稀有） */
    readonly coats: readonly MountCoat[];
}

export interface MountCoat {
    readonly id: string;
    readonly name: string;
    /** 身体、鬃毛的颜色（0~1） */
    readonly body: readonly [number, number, number];
    readonly mane: readonly [number, number, number];
}

export const HORSE: MountDef = {
    id: "horse",
    name: "草原马",
    speed: 22,
    terrain: landOf("horse"),
    // 设计的浅水系数是 0.5；4.7 定了马不能下水（进水就下马），5.13 不改变马的已有行为，所以仍是 null。要启用改成 0.5
    water: { shallow: null, deep: null },
    deepRate: 0,
    sprintMul: 1.4,
    sprintRate: 8,
    special: "sprint",
    weatherImmune: [],
    boss: "galeWolfKing",
    bossName: "裂风狼王",
    area: "长风原",
    minSpiritMax: 0,
    place: "牧歌坪",
    // 和下面的 HORSE_HERD_X / HORSE_HERD_Z 相同（常量在后面定义，这里不能引用）
    herd: { x: -420, z: 270 },
    desc: "道路上速度 +15%；冲刺：每秒 8 灵息，速度 ×1.4",
    lockedText: "先打败长风原的首领裂风狼王，牧场主才肯让你驯马",
    coats: [
        { id: "bay", name: "枣红", body: [0.55, 0.32, 0.18], mane: [0.18, 0.11, 0.07] },
        { id: "grey", name: "青灰", body: [0.62, 0.62, 0.6], mane: [0.3, 0.3, 0.3] },
        { id: "white", name: "雪白（稀有）", body: [0.94, 0.93, 0.9], mane: [0.8, 0.78, 0.72] },
    ],
};

/** 灵鹿（设计 06 §3）：林中不减速，能跳过 1 格灌木和 4 米宽的溪流、沟。毛色 5.13 定 */
export const DEER: MountDef = {
    id: "deer",
    name: "灵鹿",
    speed: 20,
    terrain: landOf("deer"),
    water: { shallow: MOUNT_TERRAIN_TABLE.deer.shallow, deep: null },
    deepRate: 0,
    sprintMul: 1,
    sprintRate: 0,
    special: "leap",
    weatherImmune: [],
    boss: "vineMother",
    bossName: "古藤之母",
    area: "迷雾林",
    minSpiritMax: 0,
    place: "藏鹿径",
    // 5.13 探针定（10 米网格）：30 米内 100% 是灵鹿能站的陆地，四个方向 70 米仍在藏鹿径，离最近的关卡物件 931 米。5.18 摆放时可挪
    herd: { x: 1200, z: -910 },
    desc: "林中不减速；跳跃：跳过 1 格灌木或 4 米宽的溪流和沟",
    lockedText: "先打败迷雾林的首领古藤之母，灵鹿才肯近人",
    coats: [
        { id: "chestnut", name: "栗斑", body: [0.6, 0.4, 0.24], mane: [0.92, 0.88, 0.8] },
        { id: "fawn", name: "灰褐", body: [0.5, 0.44, 0.36], mane: [0.82, 0.78, 0.7] },
        { id: "silver", name: "银白（稀有）", body: [0.88, 0.9, 0.94], mane: [0.6, 0.8, 0.95] },
    ],
};

/** 雪狼（设计 06 §3）：雪地冰面不打滑、暴风雪不减速；嗅迹标出 100 米内的雪下宝物。毛色 5.13 定 */
export const WOLF: MountDef = {
    id: "wolf",
    name: "雪狼",
    speed: 21,
    terrain: landOf("wolf"),
    water: { shallow: MOUNT_TERRAIN_TABLE.wolf.shallow, deep: null },
    deepRate: 0,
    sprintMul: 1,
    sprintRate: 0,
    special: "scent",
    weatherImmune: ["blizzard"],
    boss: "thunderRoc",
    bossName: "雷翼苍鹏",
    area: "苍龙岭",
    minSpiritMax: 0,
    place: "雪松坳",
    // 5.13 探针定：30 米内 96% 能站，四向 70 米仍在雪松坳，离最近的关卡物件 511 米。雪松坳能走的格子都在雪线（18 米）以下，没有雪地格
    herd: { x: 530, z: -850 },
    desc: "雪地、冰面不打滑，暴风雪中不减速；嗅迹：标出 100 米内的雪下宝物",
    lockedText: "先打败苍龙岭的首领雷翼苍鹏，雪狼才会认你",
    coats: [
        { id: "snow", name: "雪白", body: [0.9, 0.92, 0.95], mane: [0.75, 0.8, 0.86] },
        { id: "ash", name: "银灰", body: [0.58, 0.6, 0.64], mane: [0.85, 0.86, 0.88] },
        { id: "ink", name: "墨黑（稀有）", body: [0.14, 0.15, 0.18], mane: [0.4, 0.5, 0.7] },
    ],
};

/**
 * 灵鹤（设计 06 §3；用户决定完整做，计划修订 #113）：能在水面上低空掠过（深水每秒 10 灵息，耗尽落水），
 * 不能越过山体、不能升高；进入东域外海被海风吹回岸边；起飞：从 6 米以上高处起飞（距离 ≈ 高度 × 14）。毛色 5.13 定
 */
export const CRANE: MountDef = {
    id: "crane",
    name: "灵鹤",
    speed: 24,
    terrain: landOf("crane"),
    water: { shallow: MOUNT_TERRAIN_TABLE.crane.shallow, deep: MOUNT_TERRAIN_TABLE.crane.deep },
    deepRate: 10,
    sprintMul: 1,
    sprintRate: 0,
    special: "takeoff",
    weatherImmune: [],
    boss: "mirrorGuest",
    bossName: "镜中客",
    area: "栖霞谷",
    minSpiritMax: 200,
    place: "回风谷",
    // 5.13 探针定：30 米内 100% 能站，四向 70 米仍在回风谷，离最近的关卡物件 1839 米
    herd: { x: -1810, z: -1670 },
    desc: "能在水面上低空掠过（深水每秒 10 灵息）；起飞：从 6 米以上高处起飞，滑翔距离约为高度 × 14",
    lockedText: "先打败栖霞谷的首领镜中客，灵鹤才肯落下",
    coats: [
        { id: "crown", name: "丹顶", body: [0.95, 0.95, 0.93], mane: [0.85, 0.12, 0.12] },
        { id: "grey", name: "灰鹤", body: [0.62, 0.64, 0.66], mane: [0.2, 0.2, 0.22] },
        { id: "gold", name: "金冠（稀有）", body: [0.98, 0.9, 0.7], mane: [0.95, 0.7, 0.15] },
    ],
};

/** 坐骑表（顺序 = 面板顺序；没选过当前坐骑时召唤第一只已有的） */
export const MOUNTS: Readonly<Record<string, MountDef>> = { horse: HORSE, deer: DEER, wolf: WOLF, crane: CRANE };

export function mountDef(id: string): MountDef | null {
    return Object.prototype.hasOwnProperty.call(MOUNTS, id) ? MOUNTS[id] : null;
}

/** 稀有毛色的概率（设计 06 §5） */
export const RARE_COAT_CHANCE = 0.05;

/** 按 0~1 的随机数选毛色下标：< 5% 稀有（最后一种），否则在普通毛色里均分 */
export function pickCoat(def: MountDef, r: number): number {
    const n = def.coats.length;
    if (n <= 1) return 0;
    if (r < RARE_COAT_CHANCE) return n - 1;
    const k = (r - RARE_COAT_CHANCE) / (1 - RARE_COAT_CHANCE);
    return Math.min(n - 2, Math.floor(k * (n - 1)));
}

// ───────────────────────── 地形 ─────────────────────────

/**
 * 格子的地形分类（纯函数）。kindAt 按格子坐标给类型。骑不了的格子（水、山体和其他不可走格）返回 null。
 * 林地 = 自己可走、周围 8 格里有树。雪地（5.13）= 冰面，或 snowAt 说是雪地的草地、沙地（雪地优先于林地）。不传 snowAt 时和 4.7 一样
 */
export function mountTerrainOf(
    kindAt: (gx: number, gz: number) => number, gx: number, gz: number, snowAt?: ((gx: number, gz: number) => boolean) | null,
): MountTerrain | null {
    const k = kindAt(gx, gz);
    switch (k) {
        case Cell.Road: case Cell.Bridge: return "road";
        case Cell.Sand: return snowAt && snowAt(gx, gz) ? "snow" : "sand";
        case Cell.Ice: return "snow";
        case Cell.Grass: case Cell.Stump: case Cell.Rubble: break;
        default: return null;
    }
    // 5.13：雪地（雪线以上、北域）优先于林地：苍龙岭雪松坳的松林按雪地算（雪狼 1.1）
    if (snowAt && snowAt(gx, gz)) return "snow";
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && kindAt(gx + dx, gz + dz) === Cell.Tree) return "forest";
    }
    return "grass";
}

/**
 * 格子的地形（含水，任务 5.13）：陆地同 mountTerrainOf；水格子八邻域里有不是水的格子 = 浅水（离岸 1 格内，
 * 和 5.1 的涉水判定相同），否则深水。山体、树、岩石、灌木等返回 null（哪种坐骑都不能站）。
 * snowAt 判断格子是不是雪地（雪线以上、北域；游戏里由 game/actors/Mount 的 snowAtCell 给），不传 = 世界里没有雪地，只有冰面算雪地
 */
export function mountGroundOf(
    kindAt: (gx: number, gz: number) => number, gx: number, gz: number, snowAt?: ((gx: number, gz: number) => boolean) | null,
): MountGround | null {
    if (kindAt(gx, gz) !== Cell.Water) return mountTerrainOf(kindAt, gx, gz, snowAt);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && kindAt(gx + dx, gz + dz) !== Cell.Water) return "shallow";
    }
    return "deep";
}

/** 坐骑在这种地形上的速度系数；null = 这种坐骑不能进（下马） */
export function groundCoef(def: MountDef, g: MountGround | null): number | null {
    if (g === null) return null;
    if (g === "shallow" || g === "deep") return def.water[g];
    return def.terrain[g];
}

/**
 * 寻路代价（设计 06 §7"地形系数的倒数作为代价"）：1 / 系数；不能进的地形返回 Infinity。
 * 5.13 只提供函数，PathFinder 现在只按可走性和距离算代价，按格子代价寻路要改 world/PathFinder（见 5.13 集成说明）
 */
export function mountPathCost(def: MountDef, g: MountGround | null): number {
    const c = groundCoef(def, g);
    return c && c > 0 ? 1 / c : Infinity;
}

// ───────────────────────── 马厩（设计 06 §5） ─────────────────────────

/** 马厩等级 → 能拥有几只坐骑：0 级 0 只（没有马厩不能驯），1 级 1 只，2 级 3 只，3 级全部 */
export function stableCapacity(level: number): number {
    if (!(level >= 1)) return 0;
    if (level === 1) return 1;
    if (level === 2) return 3;
    return Object.keys(MOUNTS).length;
}

// ───────────────────────── 灵鹿跳跃（设计 06 §3） ─────────────────────────

/** 能跳过的灌木厚度（格；1 格 = 2 米） */
export const LEAP_BUSH_CELLS = 1;
/** 能跳过的溪流、沟的宽度（米） */
export const LEAP_GAP = 4;
/** 跳之前离障碍最远多远（米）：前方这么远内没有障碍就不跳（5.13 定） */
export const LEAP_APPROACH = 3;
/** 沿跳跃方向检查格子的采样步长（米；表现/实现参数，5.13 定）。量出的障碍宽度最多多算一个步长，判定时放宽一个步长 */
export const LEAP_SAMPLE = 0.25;
/** 落地点离障碍对岸边缘多远（米，保证落地站得稳；5.13 定） */
export const LEAP_LAND_MARGIN = 1;
/** 一次跳跃用时（秒）和最高离地（米），5.13 定 */
export const LEAP_SECONDS = 0.5;
export const LEAP_HEIGHT = 1.5;

/** 灵鹿能跳过的障碍格：灌木（能砍的 Bush，不含锁点用的密灌木 Thicket）和水 */
function leapable(kind: number): boolean {
    return kind === Cell.Bush || kind === Cell.Water;
}

/**
 * 灵鹿跳跃的落点（纯函数）。从 (x, z) 沿 (dx, dz) 方向：前方 LEAP_APPROACH 米内找到第一段障碍（不是坐骑能站的陆地的地方），
 * 障碍只能是灌木或水，灌木最多 LEAP_BUSH_CELLS 格，整段宽度不超过 LEAP_GAP 米；对岸落地点（障碍后 LEAP_LAND_MARGIN 米）要能站。
 * 跳不了返回 false；能跳时把落点写进 out 返回 true。
 * "沟"：世界里没有单独的沟格子（地面凹陷不挡路），能挡路的窄沟就是水，按水处理
 */
export function deerLeapTarget(
    def: MountDef, kindAt: (gx: number, gz: number) => number, x: number, z: number, dx: number, dz: number,
    out: { x: number; z: number }, snowAt?: ((gx: number, gz: number) => boolean) | null,
): boolean {
    const len = Math.sqrt(dx * dx + dz * dz);
    if (!(len > 0)) return false;
    dx /= len; dz /= len;
    const cell = (t: number) => ({ gx: Math.floor((x + dx * t) / CELL), gz: Math.floor((z + dz * t) / CELL) });
    // 起跳和落地都要在陆地上（水按障碍算：2 格宽的溪流全是浅水，灵鹿虽然能涉水，跳跃也要能跳过去）
    const standAt = (t: number) => {
        const c = cell(t), g = mountGroundOf(kindAt, c.gx, c.gz, snowAt);
        return g !== "shallow" && g !== "deep" && groundCoef(def, g) !== null;
    };
    // 找障碍起点
    let t0 = -1;
    for (let t = LEAP_SAMPLE; t <= LEAP_APPROACH + 1e-9; t += LEAP_SAMPLE) {
        if (!standAt(t)) { t0 = t; break; }
    }
    if (t0 < 0) return false;
    // 量障碍：只能是灌木和水，灌木格数有限
    let bushes = 0, lastKey = "", t1 = -1;
    const maxT = t0 + LEAP_GAP + LEAP_SAMPLE + 1e-9;
    for (let t = t0; t <= maxT; t += LEAP_SAMPLE) {
        if (standAt(t)) { t1 = t; break; }
        const c = cell(t), k = kindAt(c.gx, c.gz);
        if (!leapable(k)) return false;
        const key = c.gx + "," + c.gz;
        if (k === Cell.Bush && key !== lastKey) bushes++;
        lastKey = key;
        if (bushes > LEAP_BUSH_CELLS) return false;
    }
    if (t1 < 0 || t1 - t0 > LEAP_GAP + LEAP_SAMPLE) return false;
    // 落地点和障碍对岸之间都要能站
    const tl = t1 + LEAP_LAND_MARGIN;
    for (let t = t1; t <= tl + 1e-9; t += LEAP_SAMPLE) if (!standAt(t)) return false;
    out.x = x + dx * tl;
    out.z = z + dz * tl;
    return true;
}

// ───────────────────────── 雪狼嗅迹（设计 06 §3） ─────────────────────────

/** 嗅迹的范围（米） */
export const SCENT_RADIUS = 100;
/** 嗅迹标记显示多久（秒，5.13 定） */
export const SCENT_SECONDS = 15;
/** 嗅迹冷却（秒，5.13 定；从使用时算） */
export const SCENT_COOLDOWN = 20;

// ───────────────────────── 灵鹤（设计 06 §3） ─────────────────────────

/** 起飞至少要离下方地面多高（米，设计"从 6 米以上高处起飞"，和 5.1 滑翔的 GLIDE_MIN_HEIGHT 相同） */
export const CRANE_TAKEOFF_HEIGHT = 6;
/** 起飞的滑翔比：水平距离 ≈ 高度 × 14（设计）。下降速度 = 坐骑速度 / 14 */
export const CRANE_GLIDE_RATIO = 14;
/** 起飞时往前看多远找落差（米）和采样步长（米），5.13 定：站在崖边、前方 10 米内有 6 米以上的落差就能起飞 */
export const CRANE_TAKEOFF_PROBE = 10;
export const CRANE_TAKEOFF_STEP = 1;
/**
 * 起飞后在高台上"助跑"（最多 CRANE_TAKEOFF_PROBE 米）时，前方地面比当前高度高出不超过这么多（米）也算平地，
 * 贴着地面走过去（高台上的小起伏不会让鹤一起飞就撞停；5.13 定）。真正离开高台后前方地面比高度高就是"不能升高"
 */
export const CRANE_TAXI_STEP_UP = 0.5;
/** 飞行中撞到山体、树等飞不过的地方：停住水平位移，以这个速度垂直落下（米/秒，骑在鹤上不摔伤；5.13 定） */
export const CRANE_DROP_SPEED = 8;
/** 被东域外海的海风吹回岸边的速度（米/秒，5.13 定） */
export const CRANE_BLOW_SPEED = 30;

// ───────────────────────── 坐骑动作结果 ─────────────────────────

/**
 * 坐骑动作键（special）的结果：leap 跳了；scent 嗅了；takeoff 起飞了；none 这只坐骑没有动作键的动作（草原马的冲刺用冲刺键）；
 * notRiding 没骑；busy 正在跳、飞、被风吹；noLeap 前面没有能跳过的障碍（或太宽）；low 前面不够高；cooldown 嗅迹冷却中
 */
export type MountSpecialResult = "leap" | "scent" | "takeoff" | "none" | "notRiding" | "busy" | "noLeap" | "low" | "cooldown";

export function mountSpecialText(r: MountSpecialResult, left = 0, found = 0): string {
    switch (r) {
        case "leap": return "";
        case "scent": return found > 0 ? `嗅到 ${found} 处雪下宝物` : "附近没有雪下宝物";
        case "takeoff": return "灵鹤起飞";
        case "none": return "";
        case "notRiding": return "";
        case "busy": return "";
        case "noLeap": return "前面没有能跳过去的灌木或溪沟";
        case "low": return "不够高：要站在 6 米以上的高处才能起飞";
        case "cooldown": return `嗅迹冷却中（${Math.max(1, Math.ceil(left))} 秒）`;
    }
}

/** 选当前坐骑的结果：ok；notOwned 没有这只；same 已经是它 */
export type MountSelect = "ok" | "notOwned" | "same";

// ───────────────────────── 骑乘规则（设计 06 §4） ─────────────────────────

/** 召唤动画（秒） */
export const MOUNT_SUMMON_SECONDS = 1;
/** 召唤冷却（秒，从下马算起） */
export const MOUNT_COOLDOWN = 3;
/** 一次受到超过生命上限这个比例的伤害时被撞下 */
export const MOUNT_KNOCK_PCT = 0.1;
/** 被撞下后多久不能召唤（秒） */
export const MOUNT_KNOCK_LOCK = 10;
/** 骑乘普攻的伤害倍数（不能蓄力、不能用技能） */
export const MOUNT_ATTACK_MUL = 0.7;
/** 骑乘时怪物仇恨距离倍数 */
export const MOUNT_AGGRO_MUL = 0.7;
/** 骑乘时主角模型抬高（米） */
export const MOUNT_RIDE_HEIGHT = 1.1;

// ───────────────────────── 驯服（设计 06 §2） ─────────────────────────

/**
 * 草原马马群的中心（牧歌坪西部草坡）。4.7 用探针搜牧歌坪 10 米网格选的：半径 30 米内 98% 是草地、沙地或道路，没有水和山；
 * 向四个方向 70 米都还在牧歌坪；离最近的狼刷怪点（muge_wolves_a）199 米，160 米内没有别的刷怪点、锁点、聚落、风铃石
 */
export const HORSE_HERD_X = -420;
export const HORSE_HERD_Z = 270;
/** 野生马群的马数 */
export const HERD_SIZE = 5;
/** 马群散布半径、拴绳半径（离中心超过这个距离就往回跑）（米） */
export const HERD_RADIUS = 30;
export const HERD_LEASH = 70;
/** 主角离马群中心多近时马群活动（更新、显示）（米） */
export const HERD_ACTIVE_DIST = 160;
/** 漫步速度、逃跑速度（米/秒）。逃跑略低于主角冲刺（14 × 1.5 = 21）但跑一阵会停下喘气 */
export const HERD_WALK_SPEED = 3;
export const HERD_FLEE_SPEED = 18;
/** 主角多近时开始逃（米） */
export const HERD_FLEE_DIST = 12;
/** 一次最多逃几秒，然后停下喘气几秒（这段时间不逃，主角可以靠近） */
export const HERD_FLEE_MAX = 3;
export const HERD_REST = 3;
/** 多近能按交互键跳上去（米） */
export const TAME_RANGE = 3.5;
/** 驯服条满需要的时间（方向全对时，秒） */
export const TAME_SECONDS = 8;
/** 驯服中每秒消耗的灵息（4.7 复核后从 10 降到 6：反应 0.7 秒的玩家约 10 秒驯完，耗 60） */
export const TAME_STAMINA_RATE = 6;
/** 方向提示多久换一次（秒） */
export const TAME_PROMPT_SECONDS = 1.5;
/**
 * 换方向后有这么久的反应时间（秒）：这段时间驯服条照常涨（不论方向对不对），方向不对也不倒退、不算失衡。
 * 复核发现原来 0.35 秒内条不涨、灵息照扣，反应 0.25 秒以上的玩家必定灵息耗尽
 */
export const TAME_GRACE = 0.5;
/** 方向不对累计这么久算失衡一次（秒） */
export const TAME_SLIP_SECONDS = 0.8;
/** 失衡几次被甩下 */
export const TAME_MAX_SLIPS = 3;
/** 方向不对时驯服条每秒倒退（秒数，按 TAME_SECONDS 计） */
export const TAME_DECAY = 0.5;
/** 被甩下后多久能再试（秒） */
export const TAME_COOLDOWN = 30;
/**
 * 输入方向和提示方向的夹角余弦超过这个值算对（0.75 ≈ ±41°）。不能 ≤ cos45°（0.7071）：否则斜向输入同时算对相邻两个方向，
 * 键盘按住 W+D 或斜向来回推就能不看提示驯服成功（第 2 次复核）
 */
export const TAME_MATCH_COS = 0.75;
/** 夹角余弦不低于这个值（斜 45°，通常是新键按下了旧键没松）时提示原因报 mixed；判定上仍然算不对 */
export const TAME_MIXED_COS = 0.7;
/** 没按对持续这么久才在界面上标红（秒）：松开旧键、按下新键之间那几帧空档不闪红 */
export const TAME_MISS_SHOW = 0.2;

/** 驯服提示方向（屏幕方向：上、下、左、右）。x 向右为正，z 向下为正（和 InputMap.readMove 一致） */
export type TameDir = "up" | "down" | "left" | "right";
/** 驯服中没按对的原因（只用于界面提示，判定照旧）：没按方向 idle、方向不对 wrong、斜向（对的键加了别的键）mixed */
export type TameMiss = "idle" | "wrong" | "mixed";
export const TAME_DIRS: readonly TameDir[] = ["up", "right", "down", "left"];
export function tameDirVec(d: TameDir): { x: number; z: number } {
    switch (d) {
        case "up": return { x: 0, z: -1 };
        case "down": return { x: 0, z: 1 };
        case "left": return { x: -1, z: 0 };
        case "right": return { x: 1, z: 0 };
    }
}
export const TAME_DIR_TEXT: Readonly<Record<TameDir, string>> = { up: "↑ 上", down: "↓ 下", left: "← 左", right: "→ 右" };

// ───────────────────────── 结果码和提示 ─────────────────────────

/**
 * 召唤 / 收起的结果：summon 开始召唤；dismount 下马；none 没有坐骑；combat 战斗中；water 水里；mountain 山上（攀爬中）；
 * busy 倒地、驯服中、钓鱼中；cooldown 冷却中；knocked 被撞下后 10 秒内；air 正在跳、飞、被风吹（5.13：空中不能下马）
 */
export type MountToggle = "summon" | "dismount" | "cancel" | "none" | "combat" | "water" | "mountain" | "busy" | "cooldown" | "knocked" | "air";

export function mountToggleText(r: MountToggle, left = 0): string {
    const s = Math.max(1, Math.ceil(left));
    switch (r) {
        case "summon": return "召唤坐骑…";
        case "dismount": return "下马";
        case "cancel": return "取消召唤";
        case "none": return "还没有坐骑（去牧歌坪驯服野马）";
        case "combat": return "战斗中不能召唤坐骑";
        case "water": return "水里不能召唤坐骑";
        case "mountain": return "这里不能召唤坐骑";
        case "busy": return "现在不能召唤坐骑";
        case "cooldown": return `坐骑召唤冷却中（${s} 秒）`;
        case "knocked": return `刚被撞下马，${s} 秒后才能召唤`;
        case "air": return "空中不能下马";
    }
}

/**
 * 下马的原因：key 按键；knock 被撞下；water 进水；mountain 撞到山体；busy 倒地、开始钓鱼等；summonHurt 召唤被打断；
 * spent 灵鹤掠水时灵息耗尽、落水（5.13）
 */
export type DismountReason = "key" | "knock" | "water" | "mountain" | "busy" | "summonHurt" | "spent";

/** 下马提示。def 是骑着的坐骑（草原马的文字和 4.7 相同） */
export function dismountText(r: DismountReason, def: MountDef = HORSE): string {
    const horse = def.id === HORSE.id;
    switch (r) {
        case "key": return "下马";
        case "knock": return "被撞下马了";
        case "water": return horse ? "马不能下水" : `${def.name}不能进深水`;
        case "mountain": return horse ? "马过不去" : `${def.name}过不去`;
        case "busy": return "";
        case "summonHurt": return "召唤被打断";
        case "spent": return "灵息耗尽，从鹤背上落水了";
    }
}

/**
 * 驯服开始的结果：ok；owned 已经有了；locked 没打败前置首领；noStable 家园还没有马厩（实现计划 4.7"马厩前置"、设计 21 §3）；
 * cooldown 冷却中；combat 战斗中；noStamina 灵息不够（< TAME_MIN_STAMINA）；busy 骑着马、倒地等；far 没有够近的马；
 * lowSpirit 灵息上限不够（灵鹤要 ≥ 200，5.13）；full 马厩满了（设计 06 §5 马厩等级决定数量，5.13）
 */
export type TameStart = "ok" | "owned" | "locked" | "noStable" | "cooldown" | "combat" | "noStamina" | "busy" | "far" | "lowSpirit" | "full";
/** 开始驯服至少要有多少灵息 */
export const TAME_MIN_STAMINA = 60;
/** 驯服结束：ok 成功；slips 失衡 3 次；stamina 灵息耗尽；hurt 受伤；blocked 打开面板、对话 */
export type TameEnd = "ok" | "slips" | "stamina" | "hurt" | "blocked";

export function tameStartText(r: TameStart, def: MountDef = HORSE, left = 0): string {
    const horse = def.id === HORSE.id;
    switch (r) {
        case "ok": return `抓住了${def.name}！跟着方向提示保持平衡`;
        case "owned": return `已经有${def.name}了（按 X 召唤）`;
        case "locked": return def.lockedText;
        case "noStable": return horse ? "家园还没有马厩，驯了马也没处养（在家园建马厩）" : `家园还没有马厩，驯了${def.name}也没处养（在家园建马厩）`;
        case "busy": return "";
        case "cooldown": return `${horse ? "马" : def.name}还惊着，${Math.max(1, Math.ceil(left))} 秒后再试`;
        case "combat": return horse ? "战斗中不能驯马" : `战斗中不能驯服${def.name}`;
        case "noStamina": return "灵息不够，歇一会儿再试";
        case "far": return "";
        case "lowSpirit": return `灵息上限不到 ${def.minSpiritMax}，${def.name}不肯驮你（去神龛提升灵息上限）`;
        case "full": return "马厩住满了，升级马厩才能再养一只";
    }
}

export function tameEndText(r: TameEnd, def: MountDef = HORSE, coat = ""): string {
    switch (r) {
        case "ok": return `驯服了${def.name}${coat ? "（" + coat + "）" : ""}！按 X 召唤`;
        case "slips": return "失衡太多次，被甩下来了";
        case "stamina": return "灵息耗尽，被甩下来了";
        case "hurt": return "受到攻击，被甩下来了";
        case "blocked": return "驯服中断了";
    }
}
