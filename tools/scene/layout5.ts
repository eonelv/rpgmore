/**
 * 任务 5.18 的关卡摆放表：明月湖、迷雾林、栖霞谷、苍龙岭（设计 08 §6–§9、§15）。
 *
 * 用法：cd tools && npx tsx scene/layout5.ts            只打印将要写入的节点，不改文件
 *       npx tsx scene/layout5.ts --write                    把表写进 assets/Scene.ls
 *
 * 写入方式：在 layout311 的 applyLayout 之后追加四区的内容（Towns、Npcs、Bosses、LockSpots、Waystones、
 * WeatherStones、ResourcePoints、Spawns 各组按节点名追加，已有节点不动），不改长风原、赤枫丘的摆放。
 * 坐标的来历见 docs/进度/5.18.md。同一脚本跑两次结果相同。
 *
 * 山体台地、灵桥没有编辑器组件，不进场景，写在本文件的 TERRACE_LAYOUT、BRIDGE_LAYOUT 里，由组装根读表登记
 * （见 docs/进度/5.18.md 集成说明）。雾区、机关写在 data/Mechanisms 的 FOG_ZONES、MECHANISMS 里。
 *
 * _$id 由节点名哈希得到（沿用 layout311 的 idFor，名字前加 "5.18:"），和场景里已有的 id 冲突时顺延。
 * 写文件时保持 Scene.ls 原来的格式：2 空格缩进、CRLF 换行、末尾没有换行。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyLayout, COMP, formatScene, idFor, LayoutEntry, resourcePointComp, waystoneComp, weatherStoneComp } from "./layout311.ts";
import type { TerraceInfo, SpiritBridgeInfo } from "../../src/world/TerrainStamps.ts";

export type { LayoutEntry };

// ───────────────────────── 聚落 ─────────────────────────

/**
 * 四区聚落（设计 08 §6–§9）。半径 30，草地（和长风原、赤枫丘一样）。
 * 坐标都在探针里按"圈内可走 ≥ 90%、没有水、山 ≤ 2%"筛过，离出生点、已有聚落都远（levelCheck 查巢穴距离，不查聚落距离）。
 */
export const TOWN_LAYOUT: readonly LayoutEntry[] = [
    // 渔歌渡：渔歌渡小地名西北角的岸边平地，主干道从聚落东半边穿过（驿站在路边）；离湖心岛约 620 米
    { name: "town_yuge", x: 1464, z: -431, place: "渔歌渡", props: { townId: "yuge", radius: 30, paved: false } },
    // 守林人小屋：古木林西边的林间平地，主干道从聚落中间穿过
    { name: "town_shoulin", x: 922, z: -1994, place: "古木林", props: { townId: "shoulin", radius: 30, paved: false } },
    // 霞隐观：枫林渡南边的平地（小地名大部分是山，这里是谷口的一块空地）
    { name: "town_xiayin", x: -924, z: -1836, place: "枫林渡", props: { townId: "xiayin", radius: 30, paved: false } },
    // 龙脊驿：龙脊道北边的平地，主干道从聚落东半边穿过
    { name: "town_longji", x: -628, z: -1444, place: "龙脊道", props: { townId: "longji", radius: 30, paved: false } },
];

// ───────────────────────── NPC ─────────────────────────

/** NPC 站位：聚落中心外 10 米的圆上，角度（度，0 = 正东 +x，90 = 正南 +z），相邻两人最近约 6.2 米 */
const NPC_RING = 10;
const NPC_ANGLES: Readonly<Record<string, readonly [string, number][]>> = {
    // 渔夫站在东边（朝湖），船工站在南边
    town_yuge: [["fisherman", 0], ["boatman", 90], ["grocerYuge", 180], ["netmender", 270]],
    // 守林人站在北边路口，寻鹿人站在南边（朝藏鹿径）
    town_shoulin: [["warden", 270], ["herbalistMist", 0], ["tracker", 90], ["woodcutter", 180]],
    // 道士站在北边，驿丞之女站在东边
    town_xiayin: [["taoist", 270], ["postmasterDaughter", 0], ["grocerXiayin", 90], ["gardener", 180]],
    // 摘星峰老人站在聚落里（见 5.15 日志：NPC 只有一个站位，归属龙脊驿；登顶的对白说明他会上峰顶）
    town_longji: [["peakElder", 270], ["tailor", 0], ["cookLongji", 90], ["smithLongji", 180]],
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

/**
 * 四区首领巢穴（5.9 的摆放说明）。
 * 寒潭蛟：中心在湖心岛的岛上（可走格子，本体能生成），半径 35 的圈大部分是水（本体在水里游，主角没游泳时在岛上等它探头）。
 * 雷翼苍鹏：stoneAngle 让 3 块避雷石落在可走格子上（见 5.18 日志）。
 */
export const LAIR_LAYOUT: readonly LayoutEntry[] = [
    // 湖心岛西南的岛（陆地约 150 × 250 米），中心在岛上；圈内水约 37%（levelCheck 的可走比例对它放宽，见日志）
    { name: "lair_coldPoolDragon", x: 972, z: -164, place: "湖心岛", props: { bossId: "coldPoolDragon", radius: 35 } },
    // 千年树东北的林间空地，半径 30 米内 94% 可走
    { name: "lair_vineMother", x: 2069, z: -1312, place: "千年树", props: { bossId: "vineMother", radius: 30 } },
    // 听泉潭北边的平地，半径 30 米内 95% 可走
    { name: "lair_mirrorGuest", x: -1265, z: -1484, place: "听泉潭", props: { bossId: "mirrorGuest", radius: 30 } },
    // 断云崖西边的平地，半径 35 米内 93% 可走；避雷石在半径 24.5 米的圆上，起始角 200 度
    { name: "lair_thunderRoc", x: 249, z: -1904, place: "断云崖", props: { bossId: "thunderRoc", radius: 35, stoneAngle: 200 } },
];

// ───────────────────────── 锁点 ─────────────────────────

/**
 * 四区锁点（设计 08 §6–§9 的锁点表，共 27 个）。reward 按设计表的奖励起名，data/Explore 的 SPOT_REWARDS 里登记。
 * 寒、毒、岩、热的锁点只摆不开（用户决定）：摆上印章，needs 照设计填，但 lockAudit 对这几项跳过（地形模型检查不了）。
 * 坐标 (0, 0) 的是占位，下一步按探针结果填；applyLayout5 不写占位项（PLACEHOLDER），免得堆在出生点。
 * 任务引用的 4 个剧情锁点（town3~town6）已按探针填好：中心在对应小地名、带能力可走、印章不压道路，auditSpots 无错误。
 */
export const LOCK_LAYOUT: readonly LayoutEntry[] = [
    // ── 明月湖（7 个）──
    // 芦花滩外的小岛：护城河，游泳
    { name: "mingyue_reedIsle", x: 1055, z: 547, place: "芦花滩",
        props: { spotId: "mingyue_reedIsle", needs: ["swim"], kind: "chest", reward: "lockChest", stamp: "moat", inner: 5 } },
    // 湖心岛背面的冰洞：冰（冻住急流），神龛。急流在 data/Mechanisms 的 MECHANISMS 里
    { name: "mingyue_iceCave", x: 1066, z: -366, place: "湖心岛",
        props: { spotId: "mingyue_iceCave", needs: ["ice"], kind: "shrine", reward: "shrine", stamp: "none", inner: 4 } },
    // 望月台下的瀑布后：攀爬，技能符文（5.6b 的 skillRune_lake）。
    // 仍是占位：望月台这个小地名几乎全是水和沙，没有山体，天然地形锁不住攀爬（探针 2057 个候选全不过），要等台地摆好
    { name: "mingyue_waterfall", x: 1457, z: 230, place: "望月台",
        props: { spotId: "mingyue_waterfall", needs: ["climb"], kind: "chest", reward: "skillRune_lake", stamp: "none", inner: 3 } },
    // 湖底沉船：灵视 + 游泳，剧情碎片。任务 town3 引用
    { name: "mingyue_lakeWreck", x: 1081, z: -305, place: "湖心岛",
        props: { spotId: "mingyue_lakeWreck", needs: ["spiritSight", "swim"], kind: "lore", reward: "lore_shipOwner", stamp: "none", inner: 4 } },
    // 望月台到湖心的滑翔：滑翔，神龛。台地在 TERRACE_LAYOUT
    { name: "mingyue_glideToIsland", x: 1857, z: 486, place: "望月台",
        props: { spotId: "mingyue_glideToIsland", needs: ["glide"], kind: "shrine", reward: "shrine", stamp: "none", inner: 4 } },
    // 渔歌渡后山的裂岩洞：破岩，传说词条图纸
    { name: "mingyue_crackedCave", x: 1552, z: -407, place: "渔歌渡",
        props: { spotId: "mingyue_crackedCave", needs: ["breakRock"], kind: "chest", reward: "legendaryAffixRecipe", stamp: "crackedRock", inner: 4 } },
    // 雷暴天的湖心避雷针：雷（引雷），紫装。避雷针在 MECHANISMS
    { name: "mingyue_lightningRod", x: 1066, z: -286, place: "湖心岛",
        props: { spotId: "mingyue_lightningRod", needs: ["thunder"], kind: "chest", reward: "purpleGear", stamp: "none", inner: 3 } },

    // ── 迷雾林 ──
    // 萤火洞深处的灵门：灵视，剧情碎片"守林人的誓言"。任务 town4 引用（灵门地形等 5.18 摆灵门格子，lockAudit 缺省跳过灵视）
    { name: "miwu_fireflyGate", x: 1875, z: -1844, place: "萤火洞",
        props: { spotId: "miwu_fireflyGate", needs: ["spiritSight"], kind: "lore", reward: "lore_wardenOath", stamp: "none", inner: 4 } },
    // 雾心祭坛：风（吹雾找路），神龛。雾区在 data/Mechanisms 的 FOG_ZONES（不填 clearedBy）
    { name: "miwu_fogAltar", x: 1829, z: -1072, place: "千年树",
        props: { spotId: "miwu_fogAltar", needs: ["wind"], kind: "shrine", reward: "shrine", stamp: "none", inner: 4 } },
    // 藤蔓墙后的古墓：火，紫装
    { name: "miwu_vineTomb", x: 730, z: -1578, place: "古木林",
        props: { spotId: "miwu_vineTomb", needs: ["fire"], kind: "chest", reward: "purpleGear", stamp: "vineWall", inner: 4 } },
    // 千年树树冠：攀爬，神龛
    { name: "miwu_treeCrown", x: 1629, z: -752, place: "千年树",
        props: { spotId: "miwu_treeCrown", needs: ["climb"], kind: "shrine", reward: "shrine", stamp: "none", inner: 3 } },
    // 林中断崖的对岸：滑翔，技能符文（5.6b 的 skillRune_fog）
    { name: "miwu_cliffFar", x: 1073, z: -1032, place: "藏鹿径",
        props: { spotId: "miwu_cliffFar", needs: ["glide"], kind: "chest", reward: "skillRune_fog", stamp: "none", inner: 3 } },
    // 古木林地下河：游泳 + 破岩，传说词条图纸
    { name: "miwu_undergroundRiver", x: 1122, z: -1826, place: "古木林",
        props: { spotId: "miwu_undergroundRiver", needs: ["swim", "breakRock"], kind: "chest", reward: "legendaryAffixRecipe", stamp: "crackedRock", inner: 4 } },

    // ── 栖霞谷 ──
    // 道观藏经阁密室：灵视 + 火（点燃灯台），剧情碎片"霞隐观主"。任务 town5 引用；藤蔓墙要火箭烧开
    { name: "qixia_scriptureRoom", x: -1112, z: -1963, place: "枫林渡",
        props: { spotId: "qixia_scriptureRoom", needs: ["spiritSight", "fire"], kind: "lore", reward: "lore_xiayinMaster", stamp: "vineWall", inner: 4 } },
    // 听泉潭瀑布后的洞府：游泳 + 攀爬，神龛。天然地形缺游泳也爬得进去，加护城河；外圈靠山体锁攀爬
    { name: "qixia_grotto", x: -1161, z: -1188, place: "听泉潭",
        props: { spotId: "qixia_grotto", needs: ["swim", "climb"], kind: "shrine", reward: "shrine", stamp: "moat", inner: 3 } },
    // 谷两侧的灵桥崖顶：灵视，宝箱（灵桥等 BRIDGE_LAYOUT）
    // 5.18：回风谷里没有只能走灵桥才到的口袋（窗口 200 格、桥长 40 格时口袋 0），放宽到本区域后落在霞光坡，见 docs/进度/5.18.md
    { name: "qixia_bridgeCliff", x: -1673, z: -1485, place: "霞光坡",
        props: { spotId: "qixia_bridgeCliff", needs: ["spiritSight"], kind: "chest", reward: "lockChest", stamp: "none", inner: 3 } },
    // 回风谷顶：滑翔（借气流上升），神龛。气流在 MECHANISMS（updraft）。离灵桥崖顶只有 16 米，等台地、灵桥摆好再拉开
    { name: "qixia_windTop", x: -1778, z: -1971, place: "回风谷",
        props: { spotId: "qixia_windTop", needs: ["glide"], kind: "shrine", reward: "shrine", stamp: "none", inner: 3 } },
    // 谷底被岩石堵住的旧路：破岩，紫装
    { name: "qixia_oldRoad", x: -1620, z: -1460, place: "霞光坡",
        props: { spotId: "qixia_oldRoad", needs: ["breakRock"], kind: "chest", reward: "purpleGear", stamp: "crackedRock", inner: 4 } },
    // 雷暴天的观顶铜鼎：雷，传说词条图纸。铜鼎在 MECHANISMS（lightningRod）
    { name: "qixia_bronzeCauldron", x: -1092, z: -1988, place: "枫林渡",
        props: { spotId: "qixia_bronzeCauldron", needs: ["thunder"], kind: "chest", reward: "legendaryAffixRecipe", stamp: "none", inner: 3 } },

    // ── 苍龙岭 ──
    // 半山腰的灵视云梯：灵视，剧情碎片"苍鹏与守山人"。任务 town6 引用（云梯地形等 5.18 摆灵桥，lockAudit 缺省跳过灵视）
    { name: "canglong_cloudLadder", x: -193, z: -1049, place: "龙脊道",
        props: { spotId: "canglong_cloudLadder", needs: ["spiritSight"], kind: "lore", reward: "lore_rocGuardian", stamp: "none", inner: 4 } },
    // 摘星峰顶：需要"无"（徒步登顶，设计 08 §9），lockAudit 对 needs 为空的锁点报"跳过"（用户定）。
    // 设计的奖励是滑翔，但 data/Explore 的 SPOT_REWARDS 没有"给能力"的类型：滑翔仍由摘星峰老人（任务 main6）给，
    // 这里给一个锁点宝箱（lockChest），见 docs/进度/5.18.md。坐标由 probe518terrain 的 peak 找
    { name: "canglong_peakTop", x: -175, z: -2131, place: "摘星峰",
        props: { spotId: "canglong_peakTop", needs: [], kind: "chest", reward: "lockChest", stamp: "none", inner: 3 } },
    // 断云崖下的鹰巢：攀爬，神龛
    { name: "canglong_eagleNest", x: 353, z: -2008, place: "断云崖",
        props: { spotId: "canglong_eagleNest", needs: ["climb"], kind: "shrine", reward: "shrine", stamp: "none", inner: 3 } },
    // 从摘星峰滑向明月湖的远岛：滑翔 + 游泳，神龛（护城河锁游泳）
    { name: "canglong_farIsle", x: 409, z: -1400, place: "雪松坳",
        props: { spotId: "canglong_farIsle", needs: ["glide", "swim"], kind: "shrine", reward: "shrine", stamp: "moat", inner: 4 } },
    // 雪松坳顶的冰封洞：御寒 + 火，宝箱（只摆不开；藤蔓墙代替冰墙，都要火箭烧）
    { name: "canglong_iceCave", x: 121, z: -1336, place: "雪松坳",
        props: { spotId: "canglong_iceCave", needs: ["coldResist", "fire"], kind: "chest", reward: "lockChest", stamp: "vineWall", inner: 4 } },
    // 山腹雷门：雷，紫装。雷石在 MECHANISMS（thunderStone）
    { name: "canglong_thunderGate", x: -454, z: -1924, place: "摘星峰",
        props: { spotId: "canglong_thunderGate", needs: ["thunder"], kind: "chest", reward: "purpleGear", stamp: "none", inner: 3 } },
    // 龙脊道下的裂岩隧道：破岩，传说词条图纸
    { name: "canglong_crackedTunnel", x: -244, z: -852, place: "龙脊道",
        props: { spotId: "canglong_crackedTunnel", needs: ["breakRock"], kind: "chest", reward: "legendaryAffixRecipe", stamp: "crackedRock", inner: 4 } },
    // 山腹的毒气旧矿：避毒，宝箱（只摆不开）
    { name: "canglong_poisonMine", x: 353, z: -1896, place: "断云崖",
        props: { spotId: "canglong_poisonMine", needs: ["poisonResist"], kind: "chest", reward: "lockChest", stamp: "none", inner: 3 } },
];

/** 坐标还没填的占位项（x、z 都是 0），applyLayout5 不写进场景 */
export function isPlaceholder(e: LayoutEntry): boolean {
    return e.x === 0 && e.z === 0;
}

// ───────────────────────── 刷怪点（明月湖先填，其他区后面加） ─────────────────────────

/**
 * 每区 8 个普通刷怪点 + 2 个精英营地（设计 08 §2：刷怪点 8~12、精英营地 2；怪物按设计 08 §6–§9）。
 * 坐标由 tools/scene/probe518pts.ts 按 levelCheck 的规则找的（离聚落圈 ≥ 30 米、离锁点外环 ≥ 6 米、不进巢穴圈、圈内可走 ≥ 90%）
 */
export const SPAWN_LAYOUT: readonly LayoutEntry[] = [
    // ── 明月湖：水蛙、芦苇妖、水鬼（夜晚） ──
    { name: "luhua_frogs", x: 747, z: 495, place: "芦花滩", props: { kind: "frog", count: 3, radius: 10, clearRandom: true } },
    { name: "luhua_reeds", x: 735, z: 375, place: "芦花滩", props: { kind: "reedWraith", count: 2, radius: 10, clearRandom: true } },
    { name: "luhua_frogs_b", x: 735, z: 555, place: "芦花滩", props: { kind: "frog", count: 3, radius: 10, clearRandom: true } },
    { name: "yuge_frogs", x: 1616, z: -303, place: "渔歌渡", props: { kind: "frog", count: 2, radius: 8, clearRandom: true } },
    { name: "wangyue_drowned", x: 1845, z: 518, place: "望月台", props: { kind: "drowned", count: 2, radius: 10, clearRandom: true } },
    { name: "wangyue_reeds", x: 1909, z: 506, place: "望月台", props: { kind: "reedWraith", count: 2, radius: 10, clearRandom: true } },
    { name: "huxin_drowned", x: 1078, z: -270, place: "湖心岛", props: { kind: "drowned", count: 2, radius: 8, clearRandom: true } },
    { name: "yuge_reeds", x: 2032, z: -355, place: "渔歌渡", props: { kind: "reedWraith", count: 2, radius: 8, clearRandom: true } },
    { name: "luhua_camp_elite", x: 743, z: 611, place: "芦花滩", props: { kind: "reedWraith", count: 1, radius: 6, clearRandom: true, elite: true } },
    { name: "wangyue_camp_elite", x: 1761, z: 506, place: "望月台", props: { kind: "frog", count: 2, radius: 8, clearRandom: true, elite: true } },
    // ── 迷雾林：雾狼、蘑菇人、藤蔓怪 ──
    { name: "gumu_wolves", x: 1090, z: -1858, place: "古木林", props: { kind: "mistWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "gumu_mushrooms", x: 1126, z: -1906, place: "古木林", props: { kind: "mushroom", count: 3, radius: 10, clearRandom: true } },
    { name: "yinghuo_mushrooms", x: 1908, z: -1814, place: "萤火洞", props: { kind: "mushroom", count: 3, radius: 10, clearRandom: true } },
    { name: "yinghuo_vines", x: 1836, z: -1810, place: "萤火洞", props: { kind: "vine", count: 2, radius: 8, clearRandom: true } },
    { name: "canglu_wolves", x: 1077, z: -992, place: "藏鹿径", props: { kind: "mistWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "canglu_wolves_b", x: 1029, z: -1060, place: "藏鹿径", props: { kind: "mistWolf", count: 2, radius: 10, clearRandom: true } },
    { name: "qiannian_vines", x: 1849, z: -1072, place: "千年树", props: { kind: "vine", count: 2, radius: 8, clearRandom: true } },
    { name: "qiannian_wolves", x: 1793, z: -1052, place: "千年树", props: { kind: "mistWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "yinghuo_camp_elite", x: 1880, z: -1866, place: "萤火洞", props: { kind: "mushroom", count: 2, radius: 8, clearRandom: true, elite: true } },
    { name: "qiannian_camp_elite", x: 1817, z: -1116, place: "千年树", props: { kind: "vine", count: 1, radius: 6, clearRandom: true, elite: true } },
    // ── 栖霞谷：花妖、山魈、幽灵 ──
    { name: "xiaguang_flowers", x: -1944, z: -1120, place: "霞光坡", props: { kind: "flowerSprite", count: 3, radius: 10, clearRandom: true } },
    { name: "xiaguang_flowers_b", x: -1888, z: -1044, place: "霞光坡", props: { kind: "flowerSprite", count: 2, radius: 10, clearRandom: true } },
    { name: "xiaguang_mandrills", x: -1816, z: -1044, place: "霞光坡", props: { kind: "mandrill", count: 2, radius: 10, clearRandom: true } },
    { name: "fenglindu_ghosts", x: -1096, z: -2104, place: "枫林渡", props: { kind: "ghost", count: 2, radius: 10, clearRandom: true } },
    { name: "huifeng_mandrills", x: -1750, z: -1963, place: "回风谷", props: { kind: "mandrill", count: 3, radius: 10, clearRandom: true } },
    { name: "huifeng_flowers", x: -1878, z: -1963, place: "回风谷", props: { kind: "flowerSprite", count: 2, radius: 10, clearRandom: true } },
    { name: "tingquan_ghosts", x: -1101, z: -1132, place: "听泉潭", props: { kind: "ghost", count: 2, radius: 10, clearRandom: true } },
    { name: "tingquan_flowers", x: -1065, z: -1180, place: "听泉潭", props: { kind: "flowerSprite", count: 2, radius: 10, clearRandom: true } },
    { name: "huifeng_camp_elite", x: -1782, z: -2011, place: "回风谷", props: { kind: "mandrill", count: 1, radius: 6, clearRandom: true, elite: true } },
    { name: "tingquan_camp_elite", x: -1137, z: -1224, place: "听泉潭", props: { kind: "ghost", count: 2, radius: 8, clearRandom: true, elite: true } },
    // ── 苍龙岭：雪狼、岩鹰、雷鸟（雷暴天） ──
    { name: "longji_wolves", x: -460, z: -1064, place: "龙脊道", props: { kind: "snowWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "longji_eagles", x: -400, z: -1044, place: "龙脊道", props: { kind: "eagle", count: 2, radius: 10, clearRandom: true } },
    { name: "xuesong_wolves", x: 321, z: -1032, place: "雪松坳", props: { kind: "snowWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "xuesong_wolves_b", x: 249, z: -1052, place: "雪松坳", props: { kind: "snowWolf", count: 3, radius: 10, clearRandom: true } },
    { name: "duanyun_eagles", x: 361, z: -1860, place: "断云崖", props: { kind: "eagle", count: 2, radius: 10, clearRandom: true } },
    { name: "duanyun_thunderbirds", x: 353, z: -1932, place: "断云崖", props: { kind: "thunderBird", count: 2, radius: 10, clearRandom: true } },
    { name: "zhaixing_eagles", x: -470, z: -1940, place: "摘星峰", props: { kind: "eagle", count: 2, radius: 10, clearRandom: true } },
    { name: "zhaixing_wolves", x: -378, z: -1944, place: "摘星峰", props: { kind: "snowWolf", count: 2, radius: 10, clearRandom: true } },
    { name: "duanyun_camp_elite", x: 309, z: -1896, place: "断云崖", props: { kind: "eagle", count: 1, radius: 6, clearRandom: true, elite: true } },
    { name: "xuesong_camp_elite", x: 377, z: -1012, place: "雪松坳", props: { kind: "snowWolf", count: 2, radius: 8, clearRandom: true, elite: true } },
];

// ───────────────────────── 风铃石、观天石、稀有素材点 ─────────────────────────

/** 每区 3 个风铃石：聚落里 1 个（中心旁约 15 米）+ 野外 2 个（设计 08 §2）。坐标见 probe518pts */
export const WAYSTONE_LAYOUT: readonly LayoutEntry[] = [
    // ── 聚落里 ──
    { name: "waystone_yuge", x: 1450, z: -445, place: "渔歌渡", props: { waystoneId: "mingyue_yuge", waystoneName: "渔歌渡" } },
    { name: "waystone_shoulin", x: 908, z: -2008, place: "古木林", props: { waystoneId: "miwu_shoulin", waystoneName: "守林人小屋" } },
    { name: "waystone_xiayin", x: -938, z: -1850, place: "枫林渡", props: { waystoneId: "qixia_xiayin", waystoneName: "霞隐观" } },
    { name: "waystone_longji", x: -642, z: -1458, place: "龙脊道", props: { waystoneId: "canglong_longji", waystoneName: "龙脊驿" } },
    // ── 野外 ──
    { name: "waystone_luhua", x: 763, z: 347, place: "芦花滩", props: { waystoneId: "mingyue_luhua", waystoneName: "芦花滩" } },
    { name: "waystone_wangyue", x: 1873, z: 494, place: "望月台", props: { waystoneId: "mingyue_wangyue", waystoneName: "望月台" } },
    { name: "waystone_yinghuo", x: 1872, z: -1814, place: "萤火洞", props: { waystoneId: "miwu_yinghuo", waystoneName: "萤火洞" } },
    { name: "waystone_canglu", x: 1057, z: -1024, place: "藏鹿径", props: { waystoneId: "miwu_canglu", waystoneName: "藏鹿径" } },
    { name: "waystone_xiaguang", x: -1852, z: -1044, place: "霞光坡", props: { waystoneId: "qixia_xiaguang", waystoneName: "霞光坡" } },
    { name: "waystone_tingquan", x: -1109, z: -1180, place: "听泉潭", props: { waystoneId: "qixia_tingquan", waystoneName: "听泉潭" } },
    { name: "waystone_xuesong", x: 285, z: -1044, place: "雪松坳", props: { waystoneId: "canglong_xuesong", waystoneName: "雪松坳" } },
    { name: "waystone_duanyun", x: 369, z: -1896, place: "断云崖", props: { waystoneId: "canglong_duanyun", waystoneName: "断云崖" } },
];

/** 每个聚落 1 块观天石（设计 07 §4.4），和风铃石隔开 ≥ WAYSTONE_NPC_GAP_MIN */
export const WEATHER_STONE_LAYOUT: readonly LayoutEntry[] = [
    { name: "weatherstone_yuge", x: 1474, z: -441, place: "渔歌渡", props: { stoneId: "mingyue_yuge_stone", stoneName: "渔歌渡观天石" } },
    { name: "weatherstone_shoulin", x: 932, z: -2004, place: "古木林", props: { stoneId: "miwu_shoulin_stone", stoneName: "守林人小屋观天石" } },
    { name: "weatherstone_xiayin", x: -914, z: -1846, place: "枫林渡", props: { stoneId: "qixia_xiayin_stone", stoneName: "霞隐观观天石" } },
    { name: "weatherstone_longji", x: -618, z: -1454, place: "龙脊道", props: { stoneId: "canglong_longji_stone", stoneName: "龙脊驿观天石" } },
];

/**
 * 稀有素材点（设计 08）：萤芝 夜晚萤火洞、霞露 晴天清晨霞光坡、雷晶 雷暴天断云崖。
 * 月华鳞是鱼（钓鱼得到，data/Fish），不占资源点
 */
export const RESOURCE_POINT_LAYOUT: readonly LayoutEntry[] = [
    { name: "rare_glowcap", x: 1860, z: -1830, place: "萤火洞", props: { pointId: "miwu_glowcap", materialId: "glowcap", period: "night", radius: 3 } },
    { name: "rare_glowDew", x: -1824, z: -1096, place: "霞光坡", props: { pointId: "qixia_glowDew", materialId: "glowDew", weather: "clear", period: "dawn", radius: 3 } },
    { name: "rare_thunderCrystal", x: 341, z: -1896, place: "断云崖", props: { pointId: "canglong_thunderCrystal", materialId: "thunderCrystal", weather: "storm", radius: 3 } },
];

// ───────────────────────── 山体台地、灵桥（不进场景，组装根读表登记） ─────────────────────────

// 5.18：以下由 tools/scene/probe518terrain.ts 找出
// 望月台台地：高出周围 9.7 米，瀑布锁点 mingyue_waterfall 在台顶
export const TERRACE_LAYOUT: readonly TerraceInfo[] = [
    { id: "mingyue_wangyueTerrace", x: 1457, z: 230, radius: 6, rise: 10, slope: 8 },
];
export const BRIDGE_LAYOUT: readonly SpiritBridgeInfo[] = [
    // 月光灵桥：望月台 → 湖心岛，两段共 246 格（492 米）
    { id: "mingyue_moonBridge1", gx: 829, gz: 12, alongX: false, length: 85 },
    { id: "mingyue_moonBridge2", gx: 668, gz: 12, alongX: true, length: 162 },
    // 栖霞谷灵桥：1 通口袋（霞光坡，跨水），2–6 跨山（回风谷）
    { id: "qixia_spiritBridge1", gx: -833, gz: -755, alongX: false, length: 13 },
    { id: "qixia_spiritBridge2", gx: -877, gz: -1033, alongX: false, length: 27 },
    { id: "qixia_spiritBridge3", gx: -975, gz: -952, alongX: false, length: 12 },
    { id: "qixia_spiritBridge4", gx: -987, gz: -961, alongX: false, length: 19 },
    { id: "qixia_spiritBridge5", gx: -813, gz: -995, alongX: true, length: 12 },
    { id: "qixia_spiritBridge6", gx: -1076, gz: -998, alongX: true, length: 48 },
    // 苍龙岭云梯：龙脊道，跨山，通口袋（锁点 canglong_cloudLadder）
    { id: "canglong_cloudLadder", gx: -114, gz: -525, alongX: true, length: 14 },
];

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

/** 名字前加 "5.18:" 再交给 layout311 的 idFor 哈希，避免和前两区节点撞 id；结果仍只取决于名字 */
function id518(name: string, used: Set<string>): string {
    return idFor("5.18:" + name, used);
}

/**
 * 把四区的摆放追加进场景（先跑 layout311 的 applyLayout 保证前两区一致，再追加）。
 * 各组里已有的同名节点不动（不改长风原、赤枫丘）。
 */
export function applyLayout5(root: Node, waystone: { uuid: string; path: string } | null = waystoneComp(),
    weatherStone: { uuid: string; path: string } | null = weatherStoneComp(),
    resourcePoint: { uuid: string; path: string } | null = resourcePointComp()): Node {
    applyLayout(root, waystone, weatherStone, resourcePoint);
    const s3d = (root._$child ?? []).find(c => c._$type === "Scene3D");
    if (!s3d) throw new Error("场景里没有 Scene3D 节点");
    const used = new Set<string>();
    collectIds(root, used);
    const group = (name: string): Node => {
        const g = s3d._$child!.find(c => c.name === name && c._$type === "Sprite3D");
        if (!g) throw new Error(`场景里没有 ${name} 组（先跑 layout311）`);
        g._$child ??= [];
        return g;
    };
    const append = (name: string, list: readonly LayoutEntry[], comp: { uuid: string; path: string } | null) => {
        if (!comp || list.length === 0) return;
        const g = group(name);
        for (const e of list) {
            if (isPlaceholder(e)) continue;
            // 已有同名节点：只可能是本表之前写进去的（前两区的节点名不和本表重复），按表更新位置和组件字段，_$id 不变
            const old = g._$child!.find(c => c.name === e.name);
            if (old) {
                const fresh = makeNode(e, comp, old._$id ?? id518(e.name, used));
                old.transform = fresh.transform;
                old._$comp = fresh._$comp;
                continue;
            }
            g._$child!.push(makeNode(e, comp, id518(e.name, used)));
        }
    };
    append("Towns", TOWN_LAYOUT, COMP.town);
    append("Npcs", NPC_LAYOUT, COMP.npc);
    append("Bosses", LAIR_LAYOUT, COMP.lair);
    append("LockSpots", LOCK_LAYOUT, COMP.lock);
    append("Waystones", WAYSTONE_LAYOUT, waystone);
    append("WeatherStones", WEATHER_STONE_LAYOUT, weatherStone);
    append("ResourcePoints", RESOURCE_POINT_LAYOUT, resourcePoint);
    append("Spawns", SPAWN_LAYOUT, COMP.spawn);
    return root;
}

export const SCENE_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "Scene.ls");

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const root = JSON.parse(readFileSync(SCENE_PATH, "utf8")) as Node;
    applyLayout5(root);
    const all = [...TOWN_LAYOUT, ...NPC_LAYOUT, ...LAIR_LAYOUT, ...LOCK_LAYOUT, ...WAYSTONE_LAYOUT,
        ...WEATHER_STONE_LAYOUT, ...RESOURCE_POINT_LAYOUT, ...SPAWN_LAYOUT];
    for (const e of all) console.log(`${e.name.padEnd(26)} (${String(e.x).padStart(5)}, ${String(e.z).padStart(5)})  ${e.place}`);
    console.log(`台地 ${TERRACE_LAYOUT.length}、灵桥 ${BRIDGE_LAYOUT.length}（不进场景）`);
    if (process.argv.indexOf("--write") >= 0) {
        writeFileSync(SCENE_PATH, formatScene(root), "utf8");
        console.log(`\n已写入 ${SCENE_PATH}（${all.length} 个摆放项）。IDE 开着时请在 IDE 里重新打开场景，不要用旧场景覆盖保存`);
    } else {
        console.log("\n只预览，没有写文件；加 --write 写入 assets/Scene.ls");
    }
}
