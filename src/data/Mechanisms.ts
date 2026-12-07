/**
 * 雾区和机关的数值、摆放数据格式（任务 5.11）。
 * 来源：设计/05-世界能力.md §4.3（上升气流）、§4.8（元素箭对地形的作用）；设计/08-区域设计.md §6–§9（各区的机关锁点）、
 * §7（迷雾林雾区）；设计/07-天气与昼夜.md §3.2（正午热气流）、§4.1（雷暴、雾天）。
 *
 * 设计没写的数字标"5.11 定"。场景里的位置由 5.18 按下面的 FogZoneDef / MechanismDef 摆，本文件不放坐标。
 * 不依赖 Laya，不 import world/（格子编号写字面量，理由同 data/World 的 CELL_ACTIONS）。
 */
import { LockGateGeom, lockGateCells, lockGateFront, lockGateRect } from "./World";
import { THUNDER_PASS_LAYOUT, thunderPassCells, thunderPassFront } from "./Terrain";

// ───────────────────────── 雾区（设计 08 §7） ─────────────────────────

/** 雾区里的起雾距离（米）。设计 08 §7"林子深处雾的起雾距离降到 15 米" */
export const FOG_ZONE_START = 15;
/**
 * 雾区里雾的过渡长度（米）：起雾以后再过这么远全白。5.11 定 25（全白在 40 米），
 * 密林地貌原来是起雾 35、过渡 90（world/Biome），只降起雾距离的话 105 米外才全白，起不到"迷路"的效果
 */
export const FOG_ZONE_RANGE = 25;
/** 雾区边缘的过渡带宽度（米）：离边界这么远以内雾的浓度从 0 线性升到 1。5.11 定 */
export const FOG_ZONE_EDGE = 20;
/** 风箭吹散雾的半径（米）。设计 05 §4.8"吹散 30 米内的浓雾 15 秒" */
export const FOG_BLOW_RADIUS = 30;
/** 风箭吹散雾的持续时间（秒，玩法 dt 累计）。设计 05 §4.8 */
export const FOG_BLOW_SECONDS = 15;
/**
 * 雾天（天气 "fog"）风箭吹雾效果的倍数。设计 07 §4.1"雾：风箭吹雾效果 ×2"。
 * "效果"没说是半径还是时间，5.11 定乘在持续时间上（30 秒），半径不变：半径翻倍到 60 米会超过雾区全白距离太多，看不出边界
 */
export const FOG_WEATHER_BLOW_MUL = 2;
/** 雾天的天气 id（data/Weather 的 WeatherId） */
export const FOG_WEATHER = "fog";
/** 同时存在的吹散点上限：满了以后新的一箭顶掉剩余时间最短的。5.11 定（预分配，不在帧循环里 new） */
export const FOG_BLOW_MAX = 8;
/**
 * 首领打败后雾区浓度的倍数。设计 08 §7"古藤之母后林心的雾散去一半"：5.11 定为浓度减半
 * （起雾距离、过渡长度从地貌值往 15 / 25 只走一半），雾区范围不变
 */
export const FOG_BOSS_CLEAR_MUL = 0.5;
/** 浓度不低于这个值算"在雾里"（给雾狼隐身之类的判断用，FogZones.inFog）。5.11 定 */
export const FOG_DENSE_THRESHOLD = 0.5;

/** 一个雾区（5.18 摆放）：圆形 */
export interface FogZoneDef {
    /** 唯一 id，例如 "milin_heart" */
    readonly id: string;
    /** 圆心（世界坐标，米） */
    readonly x: number;
    readonly z: number;
    /** 半径（米），要大于 FOG_ZONE_EDGE */
    readonly radius: number;
    /** 这个首领打败后浓度 × FOG_BOSS_CLEAR_MUL（迷雾林林心填 "vineMother"）；不填 = 不受首领影响 */
    readonly clearedBy?: string;
}

// ───────────────────────── 上升气流（设计 05 §4.3） ─────────────────────────

/** 气流柱持续时间（秒）。设计 05 §4.3"一根持续 10 秒的气流柱" */
export const UPDRAFT_SECONDS = 10;
/** 滑翔进气流柱一次最多上升的高度（米）。设计 05 §4.3"滑翔进去可以上升 20 米" */
export const UPDRAFT_LIFT = 20;
/** 气流柱里每秒上升多少米：20 米分 2.5 秒升完，不是一下跳上去。5.11 定 */
export const UPDRAFT_RISE_SPEED = 8;
/** 气流柱的半径（米，水平距离）。风车、常年气流的缺省值，摆放时可以用 MechanismDef.radius 改。5.11 定 */
export const UPDRAFT_RADIUS = 4;
/**
 * 正午（热气流出现的时段）：游戏时钟 [from, to) 小时。设计 07 §3.2 只写"正午"，
 * 时段表（清晨 5–8、白天 8–17）里没有正午，5.11 定 11:00–13:00
 */
export const NOON_FROM_HOUR = 11;
export const NOON_TO_HOUR = 13;
/** 热气流的天气：只有晴天（设计 05 §4.3"晴天正午的荒原热气流区"） */
export const THERMAL_WEATHER = "clear";
/**
 * 热气流两次之间的间隔（秒）：晴天正午里每 UPDRAFT_SECONDS + THERMAL_GAP 秒冒一次、每次 10 秒。
 * 设计只写"持续 10 秒"，5.11 定间隔 20 秒（等一下就有，不是一直有）
 */
export const THERMAL_GAP = 20;

// ───────────────────────── 箭靶（风车、雷石） ─────────────────────────

/**
 * 机关箭靶 id 的起点：怪物从 1 自增，风车宝箱 2^28（data/Explore 的 WINDMILL_TARGET_ID），矿脉 2^29 起，首领 2^30 起。
 * 机关用 2^28 + 2^20 起，按摆放顺序加下标。5.11 定
 */
export const MECHANISM_TARGET_ID_BASE = (1 << 28) + (1 << 20);
/** 风车箭靶：中心比地面高多少（米）、命中半径（米）。和长风原风车（data/Explore 的 WINDMILL_HIT_Y / RADIUS）一样，5.11 沿用 */
export const MECH_WINDMILL_HIT_Y = 3;
export const MECH_WINDMILL_HIT_RADIUS = 3;
/** 雷石箭靶：中心高度、命中半径（米）。5.11 定（一块一人高的石头） */
export const THUNDER_STONE_HIT_Y = 1.2;
export const THUNDER_STONE_HIT_RADIUS = 1.5;
/** 用错元素的箭射中机关时提示的最短间隔（秒）。和长风原风车 WINDMILL_HINT_INTERVAL 一样，5.11 沿用 */
export const MECH_HINT_INTERVAL = 4;
/** 雷门打开后格子变成什么：11 = Rubble 碎石（永久改动，不在 data/World 的 EDIT_EXPIRE_SECONDS 里，不会长回）。5.11 定 */
export const GATE_OPEN_CELL = 11;

// ───────────────────────── 雷暴引雷（设计 05 §4.8、07 §4.1） ─────────────────────────

/** 引雷的天气 */
export const STORM_WEATHER = "storm";
/** 雷暴天雷箭落点这么近（米，水平）以内的避雷针被引下一道落雷。设计 05 §4.8"雷暴天气在 20 米内引下一道落雷" */
export const ROD_RANGE = 20;
/** 可重复引雷的避雷针（首领场地的避雷石之类，repeat = true）两次落雷的最短间隔（秒）。5.11 定 */
export const ROD_REPEAT_COOLDOWN = 5;
/** 雷暴天雷箭命中时引落雷的概率。设计 07 §4.1"雷箭命中时 20% 概率引落雷（额外 300% 雷伤）" */
export const STORM_BOLT_CHANCE = 0.2;
/** 引下的落雷的额外伤害倍率（比例，3 = 300%）。设计 07 §4.1 */
export const STORM_BOLT_MUL = 3;

// ───────────────────────── 冰封急流（设计 08 §6"湖心岛背面的冰洞：冰（冻住急流）"） ─────────────────────────

/**
 * 急流冲人的速度（米/秒，沿 flow 方向）。比游泳速度 9（data/Locomotion 的 SWIM_SPEED）快，逆流游不上去。5.11 定
 */
export const RAPIDS_PUSH_SPEED = 12;
/** 冰箭落点离急流矩形这么近（米）以内也算射中急流（落点常在岸边一点点）。5.11 定 */
export const RAPIDS_HIT_MARGIN = 2;
/** 一段急流最多多少格：一箭冻住整段，太大的话一帧改太多格子。5.11 定 */
export const RAPIDS_MAX_CELLS = 120;
/** 急流里的水格冻成冰面时用 game/world/CellActions 的 "freeze"（冰面 20 秒、雪天 40 秒，data/World 的 ICE_SECONDS） */

// ───────────────────────── 摆放数据格式（5.18 用） ─────────────────────────

/**
 * 机关种类：
 * - windmill：风车。风箭射中产生一根 UPDRAFT_SECONDS 秒的气流柱（中心在风车处）
 * - updraft：常年气流（栖霞谷回风谷，设计 08 §8"风在谷里打转，常年有上升气流"），一直有
 * - thermal：热气流区（荒原），晴天正午每 UPDRAFT_SECONDS + THERMAL_GAP 秒冒一根 UPDRAFT_SECONDS 秒的气流柱
 * - thunderStone：雷石。雷箭射中后激活（存档），打开 gate 列出的格子
 * - lightningRod：避雷针、铜鼎、避雷石。雷暴天雷箭落在 ROD_RANGE 米内时引下一道落雷
 * - rapids：急流。水格里游泳的人被沿 flow 冲走；冰箭射中把整段冻成冰面
 */
export type MechanismKind = "windmill" | "updraft" | "thermal" | "thunderStone" | "lightningRod" | "rapids";
export const MECHANISM_KINDS: readonly MechanismKind[] = ["windmill", "updraft", "thermal", "thunderStone", "lightningRod", "rapids"];

/**
 * 一个机关（5.18 摆放）。各种类要填的字段：
 * | 种类 | 必填 | 可选 |
 * |---|---|---|
 * | windmill、updraft、thermal | x、z | radius（气流柱半径，缺省 UPDRAFT_RADIUS） |
 * | thunderStone | x、z | gate（打开的格子）、spot、needsBoss |
 * | lightningRod | x、z | spot、needsBoss、repeat |
 * | rapids | rect、flow | spot |
 */
export interface MechanismDef {
    /** 唯一 id（存档按它记），例如 "canglong_thunderGate" */
    readonly id: string;
    readonly kind: MechanismKind;
    /** 位置（世界坐标，米）。rapids 不用（按 rect） */
    readonly x?: number;
    readonly z?: number;
    /** 气流柱半径（米），只给 windmill / updraft / thermal */
    readonly radius?: number;
    /** 雷石打开的格子（全局格子坐标 [gx, gz]），激活时改成 GATE_OPEN_CELL。场景里这些格子原来是什么由 5.18 的印章决定 */
    readonly gate?: readonly (readonly [number, number])[];
    /** 急流范围（全局格子坐标，含两端）[gx0, gz0, gx1, gz1]。只有其中的 Water 格子算急流 */
    readonly rect?: readonly [number, number, number, number];
    /** 急流方向（不必归一化），例如 [1, 0] = 往 +x 冲 */
    readonly flow?: readonly [number, number];
    /** 关联的锁点 id（激活、引雷成功时由组装根转给 5.12 的锁点奖励）；不填 = 不发奖励 */
    readonly spot?: string;
    /** 这个首领打败后才出现（断云崖顶的常驻雷石：设计 08 §9 雷翼苍鹏后出现）；不填 = 一直有 */
    readonly needsBoss?: string;
    /** 避雷针可以反复引雷（首领场地的避雷石）；不填 = 引过一次就记进存档、不再引 */
    readonly repeat?: boolean;
}

// ───────────────────────── 摆放表（5.18 填） ─────────────────────────

/**
 * 雾区摆放表。5.11 只给格式，坐标由 5.18 填（或 5.18 从场景节点读出后由组装根传给 FogZones，二选一，见 docs/进度/5.11.md）。
 * 迷雾林林心的雾区填 clearedBy: "vineMother"（设计 08 §7）
 */
export const FOG_ZONES: readonly FogZoneDef[] = [
    // 迷雾林林心：古藤之母巢穴 (2069, -1312) 一带，首领后浓度减半（设计 08 §7）
    { id: "miwu_heart", x: 2069, z: -1312, radius: 140, clearedBy: "vineMother" },
    // 雾心祭坛（锁点 miwu_fogAltar）周围：首领后照旧要吹雾。和林心相距约 340 米，不重叠
    { id: "miwu_fogAltar", x: 1829, z: -1072, radius: 60 },
];

/** 机关离它关联的锁点中心最远多少米（configCheck；急流按 rect 中心算）。门外机关在外沿外 3 米，约 10 米。5.18 定 */
export const MECH_SPOT_MAX_DIST = 20;

/**
 * 5.18：机关锁锁点的几何（和 tools/scene/layout5 里的锁点一致；thickness 是实际厚度：雷门圈 2、急流圈 3）。
 * data/ 读不到场景，门口格子由这里的几何经 data/World 的 lockGateCells 算出；configCheck 核对它和摆放表的锁点一致
 */
export const MECH_LOCK_GEOMS: Readonly<Record<string, LockGateGeom>> = {
    canglong_thunderGate: { x: -454, z: -1924, inner: 3, thickness: 2, gateAngle: 180 },
    mingyue_lightningRod: { x: 1066, z: -286, inner: 3, thickness: 2, gateAngle: 0 },
    qixia_bronzeCauldron: { x: -1092, z: -1988, inner: 3, thickness: 2, gateAngle: 90 },
    mingyue_iceCave: { x: 1066, z: -366, inner: 4, thickness: 3, gateAngle: 90 },
};
const G = MECH_LOCK_GEOMS;
/** 断云崖雷门通道（5.18 方案一） */
const DUANYUN_PASS = THUNDER_PASS_LAYOUT.find(t => t.id === "canglong_duanyunPass")!;
/** 门口朝向的单位向量（取整），急流朝洞外冲 */
function outward(g: LockGateGeom): [number, number] {
    const a = (g.gateAngle ?? 0) * Math.PI / 180;
    return [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
}

/** 机关摆放表（5.18）。各区要摆什么见 docs/进度/5.11.md 的"5.18 摆放"，摆法见 docs/进度/5.18.md"机关和雾区" */
export const MECHANISMS: readonly MechanismDef[] = [
    // 苍龙岭山腹雷门：门外雷石，雷箭射中打开雷门圈的门口
    { id: "canglong_thunderGate", kind: "thunderStone", ...lockGateFront(G.canglong_thunderGate), gate: lockGateCells(G.canglong_thunderGate), spot: "canglong_thunderGate" },
    // 断云崖的常驻雷石：雷翼苍鹏打败后出现，摆在雷门通道（data/Terrain 的 THUNDER_PASS_LAYOUT）门东侧，
    // 雷箭射中打开门，从脊上细路顶端穿山脊下到西边主路（5.18 方案一）
    { id: "canglong_duanyunStone", kind: "thunderStone", ...thunderPassFront(DUANYUN_PASS), gate: thunderPassCells(DUANYUN_PASS).gate, needsBoss: "thunderRoc" },
    // 湖心避雷针、观顶铜鼎：雷暴天第一次引雷打开雷门圈的门口
    { id: "mingyue_lightningRod", kind: "lightningRod", ...lockGateFront(G.mingyue_lightningRod), gate: lockGateCells(G.mingyue_lightningRod), spot: "mingyue_lightningRod" },
    { id: "qixia_bronzeCauldron", kind: "lightningRod", ...lockGateFront(G.qixia_bronzeCauldron), gate: lockGateCells(G.qixia_bronzeCauldron), spot: "qixia_bronzeCauldron" },
    // 湖心岛冰洞：急流圈的门口水道就是急流，朝洞外冲
    { id: "mingyue_iceCave", kind: "rapids", rect: lockGateRect(G.mingyue_iceCave) ?? [0, 0, 0, 0], flow: outward(G.mingyue_iceCave), spot: "mingyue_iceCave" },
    // 回风谷常年气流：回风谷顶深谷圈北侧外沿外（中心 28 米）。锁仍是深谷圈（理由见 docs/进度/5.18.md），气流给滑翔多 20 米
    { id: "qixia_windTopUpdraft", kind: "updraft", x: -2002, z: -1735, radius: 6 },
    // 首领场地的避雷石不摆：5.9 的雷翼苍鹏自己有 3 块（data/Bosses 的 stones、lairStones），落雷改打首领
];
