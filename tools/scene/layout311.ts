/**
 * 任务 3.11 的关卡摆放表：长风原、赤枫丘的聚落、NPC、首领巢穴、锁点、刷怪点（设计 08 §4、§5，11 §4–§5，21 §3）。
 *
 * 用法：cd tools && npx tsx scene/layout311.ts            只打印将要写入的节点，不改文件
 *       npx tsx scene/layout311.ts --write                    把表写进 assets/Scene.ls（Towns、Npcs、Bosses、LockSpots、Waystones 整组替换，
 *                                                            Waystones（3.9b）要等 IDE 生成 WaystonePoint.ts.meta 才写，
 *                                                            WeatherStones（4.2）要等 IDE 生成 WeatherStonePoint.ts.meta 才写，
 *                                                            ResourcePoints（4.3）要等 IDE 生成 ResourcePoint.ts.meta 才写，
 *                                                            Spawns 组按节点名更新或追加，组里不在表中的节点保留不动）
 *
 * 坐标的来历、每个点为什么放在这里见 docs/进度/3.11.md。位置都经过 tools/levelCheck.ts 和 tools/lockAudit.ts 检查。
 * 每一项的 place 是这个点应该落在的小地名（world/Areas 的 placeAt），levelCheck 按它核对。
 *
 * _$id 由节点名哈希得到（10 位十六进制），同名节点每次生成的 id 一样；和场景里已有的 id 冲突时顺延。
 * 写文件时保持 Scene.ls 原来的格式：2 空格缩进、CRLF 换行、末尾没有换行。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HOME_RADIUS, HOME_TOWN_ID, HOME_X, HOME_Z, HOME_PLACE } from "../../src/data/Home.ts";

/** 组件 _$type（脚本 .meta 里的 uuid）和 scriptPath */
export const COMP = {
    spawn: { uuid: "cbe41eb3-2e76-4b98-9959-1944b4f401a4", path: "../src/editor/SpawnPoint.ts" },
    npc: { uuid: "cbc66b89-1859-496f-84b3-5226fc24c4a6", path: "../src/editor/NpcPoint.ts" },
    town: { uuid: "e0d55a5c-97a8-44de-b8bb-11afc530d3ff", path: "../src/editor/TownArea.ts" },
    lair: { uuid: "f4341128-b242-4204-b129-8a617e076481", path: "../src/editor/BossLair.ts" },
    lock: { uuid: "23820524-e152-4fe7-bbf5-eda18eecd4b6", path: "../src/editor/LockSpotPoint.ts" },
} as const;

/** 风铃石组件的 scriptPath（3.9b）。uuid 不写死：从 IDE 生成的 src/editor/WaystonePoint.ts.meta 读（不要手建 .meta） */
export const WAYSTONE_SCRIPT = "../src/editor/WaystonePoint.ts";
export const WAYSTONE_META = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "editor", "WaystonePoint.ts.meta");

/** 风铃石组件的 _$type 和 scriptPath；IDE 还没生成 .meta 时返回 null（applyLayout 跳过 Waystones 组） */
export function waystoneComp(): { uuid: string; path: string } | null {
    if (!existsSync(WAYSTONE_META)) return null;
    const uuid = (JSON.parse(readFileSync(WAYSTONE_META, "utf8")) as { uuid?: unknown }).uuid;
    return typeof uuid === "string" && uuid ? { uuid, path: WAYSTONE_SCRIPT } : null;
}

/** 观天石组件的 scriptPath（4.2）。uuid 同样从 IDE 生成的 src/editor/WeatherStonePoint.ts.meta 读 */
export const WEATHER_STONE_SCRIPT = "../src/editor/WeatherStonePoint.ts";
export const WEATHER_STONE_META = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "editor", "WeatherStonePoint.ts.meta");

/** 观天石组件的 _$type 和 scriptPath；IDE 还没生成 .meta 时返回 null（applyLayout 跳过 WeatherStones 组） */
export function weatherStoneComp(): { uuid: string; path: string } | null {
    if (!existsSync(WEATHER_STONE_META)) return null;
    const uuid = (JSON.parse(readFileSync(WEATHER_STONE_META, "utf8")) as { uuid?: unknown }).uuid;
    return typeof uuid === "string" && uuid ? { uuid, path: WEATHER_STONE_SCRIPT } : null;
}

/** 一个摆放项：节点名、位置、应在的小地名、组件属性 */
export interface LayoutEntry {
    name: string;
    x: number;
    z: number;
    /** 应在的小地名（placeAt 的 placeName） */
    place: string;
    props: Record<string, unknown>;
}

// ───────────────────────── 聚落 ─────────────────────────

/** 聚落中心和半径（NPC 站位按它算） */
export const TOWN_LAYOUT: readonly LayoutEntry[] = [
    // 十里亭西南角，主干道从聚落北半边斜穿过去（驿站在路边）；离出生点 504 米
    { name: "town_shili", x: 180, z: -430, place: "十里亭", props: { townId: "shili", radius: 30, paved: false } },
    // 红叶坡北部，南半边压着一段道路；圈内没有水和山
    { name: "town_fenglin", x: -437, z: 1052, place: "红叶坡", props: { townId: "fenglin", radius: 30, paved: false } },
];

/**
 * 家园（4.5，设计 13 §2"长风原望乡坡下约 120 × 120 米空地，TownArea 印章改成平地"）：复用 TownArea 组件，聚落 id "home"，
 * 位置和半径取 data/Home（levelCheck 核对两边一致）。和聚落放在同一个 Towns 组里。坐标的来历见 docs/进度/4.5.md
 */
export const HOME_LAYOUT: readonly LayoutEntry[] = [
    { name: "town_home", x: HOME_X, z: HOME_Z, place: HOME_PLACE, props: { townId: HOME_TOWN_ID, radius: HOME_RADIUS, paved: false } },
];

// ───────────────────────── NPC ─────────────────────────

/** NPC 站位：聚落中心外 10 米的圆上，按角度（度，0 = 正东 +x，90 = 正南 +z）排开，相邻两人最近约 6.2 米（相差 36°） */
const NPC_RING = 10;
const NPC_ANGLES: Readonly<Record<string, readonly [string, number][]>> = {
    // 牧场主站在南边（朝牧歌坪），驿丞站在北边路口
    town_shili: [["postmaster", 270], ["smith", 342], ["rancher", 90], ["herbalist", 162], ["grocerShili", 198]],
    // 猎户站在北边进村的方向，巡山人站在南边（报山火的人，离斜阳岭近）
    town_fenglin: [["hunter", 270], ["bowyer", 342], ["ranger", 90], ["mapleElder", 162], ["grocerFenglin", 198]],
};

function ringPoint(cx: number, cz: number, deg: number, r: number): { x: number; z: number } {
    const t = deg * Math.PI / 180;
    return { x: Math.round(cx + Math.cos(t) * r), z: Math.round(cz + Math.sin(t) * r) };
}

export const NPC_LAYOUT: readonly LayoutEntry[] = TOWN_LAYOUT.flatMap(t =>
    (NPC_ANGLES[t.name] ?? []).map(([npcId, deg]) => {
        const p = ringPoint(t.x, t.z, deg, NPC_RING);
        return { name: "npc_" + npcId, x: p.x, z: p.z, place: t.place, props: { npcId } };
    }));

// ───────────────────────── 首领巢穴 ─────────────────────────

export const LAIR_LAYOUT: readonly LayoutEntry[] = [
    // 风车岗中部偏东南，半径 30 米内 94% 可走、没有水和路
    { name: "lair_galeWolfKing", x: 390, z: 455, place: "风车岗", props: { bossId: "galeWolfKing", radius: 30 } },
    // 晚枫亭中部偏西北，半径 30 米内 98.7% 可走
    { name: "lair_mapleBurner", x: 264, z: 1742, place: "晚枫亭", props: { bossId: "mapleBurner", radius: 30 } },
];

// ───────────────────────── 锁点 ─────────────────────────

/**
 * 锁点（设计 08 §4、§5 的锁点表）。reward 是奖励表编号：阶段 3 只登记不发，data/Drops 里只有 lockChest 这一张锁点表，
 * 其余编号按设计表的奖励起名，留给以后的奖励系统（见 docs/进度/3.11.md）。
 */
export const LOCK_LAYOUT: readonly LayoutEntry[] = [
    // ── 长风原（7 个）──
    { name: "changfeng_windmillTop", x: 445, z: 415, place: "风车岗",
        props: { spotId: "changfeng_windmillTop", needs: ["wind"], kind: "chest", reward: "tutorialBlueTrinket", stamp: "none", inner: 3 } },
    { name: "changfeng_bushHollow", x: -154, z: -274, place: "望乡坡",
        props: { spotId: "changfeng_bushHollow", needs: ["fire"], kind: "shrine", reward: "shrine", stamp: "bush", inner: 4 } },
    { name: "changfeng_riverIsle", x: 171, z: -144, place: "十里亭",
        props: { spotId: "changfeng_riverIsle", needs: ["swim"], kind: "chest", reward: "lockChest", stamp: "moat", inner: 5 } },
    { name: "changfeng_mugeWell", x: -250, z: 380, place: "牧歌坪",
        props: { spotId: "changfeng_mugeWell", needs: ["spiritSight"], kind: "lore", reward: "lore_stationTale1", stamp: "spiritGate", inner: 3 } },
    { name: "changfeng_floatStone", x: 236, z: 846, place: "风车岗",
        props: { spotId: "changfeng_floatStone", needs: ["glide"], kind: "shrine", reward: "shrine", stamp: "chasm", inner: 3 } },
    { name: "changfeng_crackedRock", x: -304, z: -604, place: "望乡坡",
        props: { spotId: "changfeng_crackedRock", needs: ["breakRock"], kind: "chest", reward: "legendaryAffixRecipe", stamp: "crackedRock", inner: 4 } },
    { name: "changfeng_cellar", x: 234, z: -434, place: "十里亭",
        props: { spotId: "changfeng_cellar", needs: ["fire", "spiritSight"], kind: "chest", reward: "purpleGear", stamp: "vineGate", inner: 3 } },
    // ── 赤枫丘（6 个）──
    { name: "chifeng_bushMaze", x: 416, z: 1380, place: "金叶岗",
        props: { spotId: "chifeng_bushMaze", needs: ["fire"], kind: "shrine", reward: "shrine", stamp: "bush", inner: 5, thickness: 5 } },
    { name: "chifeng_waterCave", x: -488, z: 1176, place: "红叶坡",
        props: { spotId: "chifeng_waterCave", needs: ["swim"], kind: "chest", reward: "lockChest", stamp: "moat", inner: 4 } },
    { name: "chifeng_cliffCave", x: -654, z: 1756, place: "斜阳岭",
        props: { spotId: "chifeng_cliffCave", needs: ["climb"], kind: "chest", reward: "skillRune", stamp: "none", inner: 3 } },
    { name: "chifeng_wanfengScroll", x: 119, z: 1674, place: "晚枫亭",
        props: { spotId: "chifeng_wanfengScroll", needs: ["spiritSight"], kind: "lore", reward: "lore_mapleBurnerOrigin", stamp: "spiritGate", inner: 3 } },
    { name: "chifeng_glideLanding", x: 100, z: 1500, place: "金叶岗",
        props: { spotId: "chifeng_glideLanding", needs: ["glide"], kind: "shrine", reward: "shrine", stamp: "chasm", inner: 3 } },
    { name: "chifeng_rootRock", x: 556, z: 1240, place: "金叶岗",
        props: { spotId: "chifeng_rootRock", needs: ["breakRock"], kind: "chest", reward: "purpleGear", stamp: "crackedRock", inner: 4 } },
];

// ───────────────────────── 刷怪点 ─────────────────────────

/**
 * 刷怪点。3.11 摆了长风原的 7 个；3.15 补了野猪（boar）、林猴（monkey）、枫叶精（mapleSprite）和精英营地（elite: true）后，
 * 加长风原的野猪、赤枫丘的 9 个刷怪点、风车岗外围和斜阳岭的精英营地（设计 08 §4–§5、09 §4、21 §3，坐标来历见 docs/进度/3.15.md）。
 * elite 不写 = false（和编辑器组件缺省值一样，Laya 不把缺省值写进场景）。
 * wolf_den、slime_pond 是场景里原有的节点：wolf_den 保留名字和 id（复活计时按节点名存档），按设计 21 §3 "望乡坡下 2 只落单的狼"
 * 改成 2 只；slime_pond 改成 imp_trail（设计 21 §3 "小路上小恶魔扔石头"，长风原没有史莱姆）。
 */
export const SPAWN_LAYOUT: readonly LayoutEntry[] = [
    { name: "wolf_den", x: 90, z: 40, place: "风车岗", props: { kind: "wolf", count: 2, radius: 10, clearRandom: true } },
    { name: "imp_trail", x: 30, z: -120, place: "望乡坡", props: { kind: "imp", count: 2, radius: 8, clearRandom: true } },
    // 主线 main1 第 4 步"赶走骚扰牧场的狼群"：两群共 7 只（要 6 只）
    { name: "muge_wolves_a", x: -170, z: 270, place: "牧歌坪", props: { kind: "wolf", count: 4, radius: 10, clearRandom: true } },
    { name: "muge_wolves_b", x: -230, z: 330, place: "牧歌坪", props: { kind: "wolf", count: 3, radius: 10, clearRandom: true } },
    // 去风车岗路上的狼（离巢穴中心 111 米，在巢穴圈外）
    { name: "windmill_wolves", x: 300, z: 520, place: "风车岗", props: { kind: "wolf", count: 4, radius: 12, clearRandom: true } },
    // 小恶魔：十里亭南边、望乡坡西边
    { name: "shili_imps", x: 300, z: -250, place: "十里亭", props: { kind: "imp", count: 3, radius: 10, clearRandom: true } },
    { name: "wangxiang_imps", x: -300, z: -400, place: "望乡坡", props: { kind: "imp", count: 3, radius: 10, clearRandom: true } },
    // ── 3.15：长风原的野猪 ──
    // 设计 21 §3"去牧歌坪的路上 3 只狼 + 1 只野猪"：牧场狼群 muge_wolves_a 东边 72 米
    { name: "muge_boar", x: -104, z: 300, place: "牧歌坪", props: { kind: "boar", count: 1, radius: 8, clearRandom: true } },
    { name: "shili_boars", x: 504, z: -292, place: "十里亭", props: { kind: "boar", count: 2, radius: 10, clearRandom: true } },
    // ── 3.15：风车岗外围的精英营地（设计 21 §3"1 只精英狼 + 3 只狼"）：精英狼一个点、普通狼一个点，相距 16 米；离巢穴中心 283 米 ──
    { name: "windmill_camp_elite", x: 392, z: 172, place: "风车岗", props: { kind: "wolf", count: 1, radius: 6, clearRandom: true, elite: true } },
    { name: "windmill_camp_wolves", x: 408, z: 172, place: "风车岗", props: { kind: "wolf", count: 3, radius: 8, clearRandom: true } },
    // ── 3.15：赤枫丘（设计 08 §5：林猴、野猪、枫叶精） ──
    // 红叶坡：枫林村西边 200 米的野猪、东边 270 米的林猴
    { name: "hongye_boars", x: -632, z: 1260, place: "红叶坡", props: { kind: "boar", count: 3, radius: 10, clearRandom: true } },
    { name: "hongye_monkeys", x: -168, z: 1020, place: "红叶坡", props: { kind: "monkey", count: 3, radius: 10, clearRandom: true } },
    // 金叶岗：林猴、枫叶精、野猪各一群
    { name: "jinye_monkeys", x: 424, z: 956, place: "金叶岗", props: { kind: "monkey", count: 3, radius: 10, clearRandom: true } },
    { name: "jinye_sprites", x: 72, z: 1260, place: "金叶岗", props: { kind: "mapleSprite", count: 3, radius: 10, clearRandom: true } },
    { name: "jinye_boars", x: 712, z: 1020, place: "金叶岗", props: { kind: "boar", count: 2, radius: 10, clearRandom: true } },
    // 斜阳岭：精英营地（2 只精英野猪），西北 136 米一群林猴
    { name: "xieyang_camp_elite", x: -472, z: 1932, place: "斜阳岭", props: { kind: "boar", count: 2, radius: 8, clearRandom: true, elite: true } },
    { name: "xieyang_monkeys", x: -568, z: 2028, place: "斜阳岭", props: { kind: "monkey", count: 3, radius: 10, clearRandom: true } },
    // 晚枫亭外围（巢穴圈外）：东边的枫叶精、西边的林猴，离巢穴中心约 160 米
    { name: "wanfeng_sprites", x: 408, z: 1820, place: "晚枫亭", props: { kind: "mapleSprite", count: 3, radius: 10, clearRandom: true } },
    { name: "wanfeng_monkeys", x: 152, z: 1852, place: "晚枫亭", props: { kind: "monkey", count: 3, radius: 10, clearRandom: true } },
];

// ───────────────────────── 风铃石（任务 3.9b） ─────────────────────────

/**
 * 风铃石（传送点，设计 08 §2"聚落 1 个 + 野外 2 个"、§4"十里亭驿有传送点"、12 §5）。每个区域 3 个：
 * 聚落里 1 个，野外 2 个（一个在首领巢穴附近、巢穴圈外，一个在主路边）。坐标的来历见 docs/进度/3.9.md。
 * 都离 NPC 7 米以上（交互范围 4 米、交谈 3 米，不会和 NPC 抢 E 键）；半径 6 米内（补药范围）全部或 98% 可走。
 */
export const WAYSTONE_LAYOUT: readonly LayoutEntry[] = [
    // ── 长风原 ──
    // 十里亭驿聚落里，中心东北 15 米（离牧场主 7.2 米）
    { name: "waystone_shili", x: 186, z: -416, place: "十里亭", props: { waystoneId: "changfeng_shili", waystoneName: "十里亭驿" } },
    // 风车岗：狼王巢穴南边 54 米（巢穴半径 30 米，在圈外），去巢穴的路（z ≈ 563）北边
    { name: "waystone_windmill", x: 396, z: 509, place: "风车岗", props: { waystoneId: "changfeng_windmill", waystoneName: "风车岗" } },
    // 望乡坡：西南主干道（-370, -504）旁边 15 米
    { name: "waystone_wangxiang", x: -376, z: -518, place: "望乡坡", props: { waystoneId: "changfeng_wangxiang", waystoneName: "望乡坡" } },
    // ── 赤枫丘 ──
    // 枫林村里，中心东南 15 米，压在村里的道路上
    { name: "waystone_fenglin", x: -428, z: 1064, place: "红叶坡", props: { waystoneId: "chifeng_fenglin", waystoneName: "枫林村" } },
    // 晚枫亭：焚枫者巢穴东北 57 米（巢穴圈外）
    { name: "waystone_wanfeng", x: 302, z: 1700, place: "晚枫亭", props: { waystoneId: "chifeng_wanfeng", waystoneName: "晚枫亭" } },
    // 金叶岗：东边主干道上
    { name: "waystone_jinye", x: 496, z: 1156, place: "金叶岗", props: { waystoneId: "chifeng_jinye", waystoneName: "金叶岗" } },
];

// ───────────────────────── 观天石（任务 4.2） ─────────────────────────

/**
 * 观天石（设计 07 §4.4"聚落里的观天石可以查看本区域接下来 3 段天气"）：十里亭驿、枫林村各 1 块。
 * 都在聚落圈里，离 NPC、风铃石 7 米以上（交互键不抢）。坐标的来历见 docs/进度/4.2.md
 */
export const WEATHER_STONE_LAYOUT: readonly LayoutEntry[] = [
    // 十里亭驿：中心西北 25 米（风铃石在东北），离牧场主 18 米、风铃石 22 米
    { name: "weatherstone_shili", x: 165, z: -410, place: "十里亭", props: { stoneId: "changfeng_shili_stone", stoneName: "十里亭驿观天石" } },
    // 枫林村：中心西北 22 米（风铃石在东南，相距 36 米），离杂货商 12 米、枫林长老 17 米
    { name: "weatherstone_fenglin", x: -455, z: 1040, place: "红叶坡", props: { stoneId: "chifeng_fenglin_stone", stoneName: "枫林村观天石" } },
];

/** 稀有素材点组件的 scriptPath（4.3）。uuid 同样从 IDE 生成的 src/editor/ResourcePoint.ts.meta 读 */
export const RESOURCE_POINT_SCRIPT = "../src/editor/ResourcePoint.ts";
export const RESOURCE_POINT_META = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "editor", "ResourcePoint.ts.meta");

/** 稀有素材点组件的 _$type 和 scriptPath；IDE 还没生成 .meta 时返回 null（applyLayout 跳过 ResourcePoints 组） */
export function resourcePointComp(): { uuid: string; path: string } | null {
    if (!existsSync(RESOURCE_POINT_META)) return null;
    const uuid = (JSON.parse(readFileSync(RESOURCE_POINT_META, "utf8")) as { uuid?: unknown }).uuid;
    return typeof uuid === "string" && uuid ? { uuid, path: RESOURCE_POINT_SCRIPT } : null;
}

// ───────────────────────── 稀有素材点（任务 4.3） ─────────────────────────

/**
 * 稀有素材点（设计 10 §3.2）：风铃草在长风原风车岗（大风天），枫心木在赤枫丘斜阳岭（黄昏）。
 * 半径内全部可走；离巢穴、锁点、刷怪点都远（交互键不和别的抢，打怪时不会误采）。坐标的来历见 docs/进度/4.3.md
 */
export const RESOURCE_POINT_LAYOUT: readonly LayoutEntry[] = [
    // 风车岗东边：离狼王巢穴 115 米（圈外）、风车顶锁点 55 米、浮石锁点 67 米
    { name: "rare_windbell", x: 500, z: 420, place: "风车岗", props: { pointId: "changfeng_windbell", materialId: "windbell", weather: "wind", radius: 3 } },
    // 斜阳岭南边：离精英营地 74 米、林猴 74 米、崖洞锁点 289 米
    { name: "rare_mapleHeart", x: -500, z: 2000, place: "斜阳岭", props: { pointId: "chifeng_mapleHeart", materialId: "mapleHeart", period: "dusk", radius: 3 } },
];

/** 原来叫 slime_pond 的节点改名为 imp_trail（保留 _$id） */
export const RENAMES: Readonly<Record<string, string>> = { slime_pond: "imp_trail" };

// ───────────────────────── 写场景 ─────────────────────────

interface Node {
    _$id?: string;
    _$type?: string;
    name?: string;
    transform?: { localPosition?: { _$type?: string; x?: number; y?: number; z?: number } };
    _$comp?: Record<string, unknown>[];
    _$child?: Node[];
    [k: string]: unknown;
}

/** 节点名 → 10 位十六进制 id（FNV-1a 两轮），和 used 冲突时顺延 */
export function idFor(name: string, used: Set<string>): string {
    let salt = 0;
    for (;;) {
        let h1 = 0x811c9dc5, h2 = 0x01000193 ^ salt;
        const s = "3.11/" + name + "/" + salt;
        for (let i = 0; i < s.length; i++) {
            h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
            h2 = Math.imul(h2 ^ s.charCodeAt(i), 0x5bd1e995) >>> 0;
        }
        const id = (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 10);
        if (!used.has(id)) { used.add(id); return id; }
        salt++;
    }
}

function collectIds(n: Node, out: Set<string>) {
    if (typeof n._$id === "string") out.add(n._$id);
    for (const c of n._$child ?? []) collectIds(c, out);
}

function makeNode(e: LayoutEntry, comp: { uuid: string; path: string }, id: string): Node {
    return {
        _$id: id,
        _$type: "Sprite3D",
        name: e.name,
        transform: { localPosition: { _$type: "Vector3", x: e.x, y: 0, z: e.z } },
        _$comp: [{ _$type: comp.uuid, scriptPath: comp.path, ...e.props }],
    };
}

/**
 * 把摆放表写进场景 JSON（原地修改并返回）。找不到 Scene3D 时抛错。
 * waystone：风铃石组件（默认读 .meta，waystoneComp()）；为 null 时不动 Waystones 组（IDE 还没生成 .meta，3.9b）。
 * 测试可以传一个临时 uuid
 */
export function applyLayout(root: Node, waystone: { uuid: string; path: string } | null = waystoneComp(),
    weatherStone: { uuid: string; path: string } | null = weatherStoneComp(),
    resourcePoint: { uuid: string; path: string } | null = resourcePointComp()): Node {
    const s3d = (root._$child ?? []).find(c => c._$type === "Scene3D");
    if (!s3d) throw new Error("场景里没有 Scene3D 节点");
    s3d._$child ??= [];
    const used = new Set<string>();
    collectIds(root, used);

    const group = (name: string): Node => {
        let g = s3d._$child!.find(c => c.name === name && c._$type === "Sprite3D");
        if (!g) {
            g = { _$id: idFor("group/" + name, used), _$type: "Sprite3D", name, _$child: [] };
            s3d._$child!.push(g);
        }
        g._$child ??= [];
        return g;
    };
    // 整组替换：旧节点的 id 让出来（同名节点重新生成时拿回同一个 id）
    const replace = (name: string, list: readonly LayoutEntry[], comp: { uuid: string; path: string }) => {
        const g = group(name);
        const old = new Map<string, string>();
        for (const c of g._$child!) if (c.name && c._$id) { old.set(c.name, c._$id); used.delete(c._$id); }
        g._$child = list.map(e => {
            const prev = old.get(e.name);
            const id = prev && !used.has(prev) ? (used.add(prev), prev) : idFor(e.name, used);
            return makeNode(e, comp, id);
        });
    };
    replace("Towns", [...TOWN_LAYOUT, ...HOME_LAYOUT], COMP.town);   // 4.5：家园跟在聚落后面
    replace("Npcs", NPC_LAYOUT, COMP.npc);
    replace("Bosses", LAIR_LAYOUT, COMP.lair);
    replace("LockSpots", LOCK_LAYOUT, COMP.lock);
    if (waystone) replace("Waystones", WAYSTONE_LAYOUT, waystone);
    if (weatherStone) replace("WeatherStones", WEATHER_STONE_LAYOUT, weatherStone);   // 4.2：没有 .meta 时不动
    if (resourcePoint) replace("ResourcePoints", RESOURCE_POINT_LAYOUT, resourcePoint);   // 4.3：没有 .meta 时不动

    // 刷怪点：按名字更新（保留 id），没有的追加
    const sg = group("Spawns");
    for (const c of sg._$child!) if (c.name && RENAMES[c.name]) c.name = RENAMES[c.name];
    for (const e of SPAWN_LAYOUT) {
        const cur = sg._$child!.find(c => c.name === e.name);
        if (cur) {
            const n = makeNode(e, COMP.spawn, cur._$id ?? idFor(e.name, used));
            cur.transform = n.transform;
            cur._$comp = n._$comp;
        } else {
            sg._$child!.push(makeNode(e, COMP.spawn, idFor(e.name, used)));
        }
    }
    // 组的顺序：Towns、Npcs、Bosses、LockSpots、Spawns 放在 Scene3D 的末尾（相机、灯光、WorldPreview 在前）
    // 3.9b：Waystones 排在 LockSpots 后面（没有这个组时跳过）
    // 4.2：WeatherStones 排在 Waystones 后面（没有这个组时跳过）
    // 4.3：ResourcePoints 排在 WeatherStones 后面（没有这个组时跳过）
    const order = ["Towns", "Npcs", "Bosses", "LockSpots", "Waystones", "WeatherStones", "ResourcePoints", "Spawns"];
    const rest = s3d._$child!.filter(c => order.indexOf(c.name ?? "") < 0);
    s3d._$child = [...rest, ...order.map(n => s3d._$child!.find(c => c.name === n)).filter((c): c is Node => !!c)];
    return root;
}

/** 按 Scene.ls 的格式序列化：2 空格缩进、CRLF、末尾没有换行 */
export function formatScene(root: unknown): string {
    return JSON.stringify(root, null, 2).replace(/\n/g, "\r\n");
}

export const SCENE_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "Scene.ls");

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const root = JSON.parse(readFileSync(SCENE_PATH, "utf8")) as Node;
    const ws = waystoneComp(), wst = weatherStoneComp(), rp = resourcePointComp();
    applyLayout(root, ws, wst, rp);
    if (!ws) console.log("注意：src/editor/WaystonePoint.ts.meta 还没有（要在 IDE 里打开项目让它生成），这次不写风铃石（Waystones 组不动）\n");
    if (!wst) console.log("注意：src/editor/WeatherStonePoint.ts.meta 还没有（要在 IDE 里打开项目让它生成），这次不写观天石（WeatherStones 组不动）\n");
    if (!rp) console.log("注意：src/editor/ResourcePoint.ts.meta 还没有（要在 IDE 里打开项目让它生成），这次不写稀有素材点（ResourcePoints 组不动）\n");
    const all = [...TOWN_LAYOUT, ...HOME_LAYOUT, ...NPC_LAYOUT, ...LAIR_LAYOUT, ...LOCK_LAYOUT, ...(ws ? WAYSTONE_LAYOUT : []),
        ...(wst ? WEATHER_STONE_LAYOUT : []), ...(rp ? RESOURCE_POINT_LAYOUT : []), ...SPAWN_LAYOUT];
    for (const e of all) console.log(`${e.name.padEnd(24)} (${e.x}, ${e.z})  ${e.place}`);
    if (process.argv.indexOf("--write") >= 0) {
        writeFileSync(SCENE_PATH, formatScene(root), "utf8");
        console.log(`\n已写入 ${SCENE_PATH}（${all.length} 个摆放项）。IDE 开着时请在 IDE 里重新打开场景，不要用旧场景覆盖保存`);
    } else {
        console.log("\n只预览，没有写文件；加 --write 写入 assets/Scene.ls");
    }
}
