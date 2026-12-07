/**
 * 山体台地、灵桥的摆放表（任务 5.18；设计 05 §4.4、§5.2，08 §6~§9）。
 *
 * 台地、灵桥没有编辑器组件，不进场景：组装根（Game.ts）在生成任何块之前读这两张表登记
 * （TerraceRegistry.add、SpiritBridgeRegistry.add），tools/lockAudit、levelCheck、探针脚本读同一份表，和游戏一致。
 * 以前写在 tools/scene/layout5.ts，游戏读不到，锁在游戏里不生效；5.18 挪到这里（layout5 原样转出，旧引用不用改）。
 *
 * 坐标由 tools/scene/probe518terrain.ts 找出，经 lockAudit、levelCheck 复核。
 *
 * 只依赖 data/（实现计划 §2.1）：类型在这里按字段另写一份，和 world/TerrainStamps 的 TerraceInfo、SpiritBridgeInfo 字段一致，
 * 按结构类型直接传给注册表。
 */

/** 一块山体台地（同 world/TerrainStamps 的 TerraceInfo）：圆心 (x,z)、平顶半径、抬高、坡宽（米） */
export interface TerraceDef {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
    readonly rise: number;
    readonly slope: number;
}

/** 一座灵桥（同 world/TerrainStamps 的 SpiritBridgeInfo）：从格子 (gx,gz) 沿 x 或 z 铺 length 格，宽 width 格（缺省 1） */
export interface SpiritBridgeDef {
    readonly id: string;
    readonly gx: number;
    readonly gz: number;
    readonly alongX: boolean;
    readonly length: number;
    readonly width?: number;
}

/** 山体台地。望月台台地：高出周围 9.7 米，瀑布锁点 mingyue_waterfall 在台顶，滑翔锁点 mingyue_glideToIsland 在台地西侧脚下 */
export const TERRACE_LAYOUT: readonly TerraceDef[] = [
    { id: "mingyue_wangyueTerrace", x: 1457, z: 230, radius: 6, rise: 10, slope: 8 },
];

/** 一座小岛（同 world/TerrainStamps 的 IsletInfo）：圆心 (x,z)、半径（米），圆里的水改成草地、抬到水面以上 */
export interface IsletDef {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
}

/**
 * 灵视一口气能走多远（5.18 任务 3，偏差 3）：开着灵视每秒耗 SPIRIT_SIGHT_STAMINA_RATE = 5 灵息，扣着就不恢复；
 * 初始上限 BASE_STAMINA = 100，走路 PLAYER_SPEED = 14 米/秒 → 满灵息最多 20 秒、280 米（140 格）。
 * 每段灵桥最多用 70% 灵息（留 30% 给冲刺、停顿、回头）：14 秒、196 米 = MOON_SEGMENT_MAX_CELLS 格。
 * 段与段之间是小岛（ISLET_LAYOUT），关掉灵视站 1 秒后按 35/秒恢复，约 3 秒回满。
 */
export const SPIRIT_WALK_BUDGET = 0.7;
export const MOON_SEGMENT_MAX_CELLS = 98;

/**
 * 小岛：月光灵桥原来连续 246 格（492 米），一口气走不完，在第 2 段中间和拐角加两座小岛，分成 77、74、81 格三段
 * （最长 162 米、11.6 秒、58 灵息）。小岛四面是水，不连别的陆地，不影响其它锁点（lockAudit 复核）
 */
export const ISLET_LAYOUT: readonly IsletDef[] = [
    // 第 2 段中间：格子 (748, 12)，格子中心离圆心 ≤ 8 米的是 gx 744..752
    { id: "mingyue_moonIslet1", x: 1497, z: 25, radius: 8 },
    // 拐角：格子 (829, 12)，gx 825..833、gz 8..16
    { id: "mingyue_moonIslet2", x: 1659, z: 25, radius: 8 },
];

/** 灵桥（开着灵视才能走） */
export const BRIDGE_LAYOUT: readonly SpiritBridgeDef[] = [
    // 月光灵桥：望月台 → 湖心岛，三段 81 + 74 + 77 格，段间是 ISLET_LAYOUT 的小岛（5.18 任务 3）
    // 1：拐角小岛 (829, 16) → 望月台东岸沙滩 (829, 97)（小地名「望月台」那片陆地，不是台地 mingyue_wangyueTerrace，离它约 205 米）
    { id: "mingyue_moonBridge1", gx: 829, gz: 16, alongX: false, length: 81 },
    // 2：湖心岛岸 (668, 12) → 中间小岛 (744, 12)
    { id: "mingyue_moonBridge2", gx: 668, gz: 12, alongX: true, length: 77 },
    // 3：中间小岛 (752, 12) → 拐角小岛 (825, 12)
    { id: "mingyue_moonBridge3", gx: 752, gz: 12, alongX: true, length: 74 },
    // 栖霞谷灵桥：2–6 跨山（回风谷）。原来的 1 号（霞光坡，跨水，通灵桥崖的旧口袋）5.18 任务 2 删掉
    { id: "qixia_spiritBridge2", gx: -877, gz: -1033, alongX: false, length: 27 },
    { id: "qixia_spiritBridge3", gx: -975, gz: -952, alongX: false, length: 12 },
    { id: "qixia_spiritBridge4", gx: -987, gz: -961, alongX: false, length: 19 },
    { id: "qixia_spiritBridge5", gx: -813, gz: -995, alongX: true, length: 12 },
    { id: "qixia_spiritBridge6", gx: -1076, gz: -998, alongX: true, length: 48 },
    // 灵桥崖（5.18 任务 2，偏差 1、2）：回风谷，跨锁点 qixia_bridgeCliff 的峡谷圈（12 格深谷，不是水），
    // 由 tools/scene/probe518gorge.ts 找出
    { id: "qixia_gorgeBridge", gx: -943, gz: -1017, alongX: false, length: 14 },
    // 苍龙岭云梯：龙脊道，跨山，通口袋（锁点 canglong_cloudLadder）
    { id: "canglong_cloudLadder", gx: -114, gz: -525, alongX: true, length: 14 },
];

// ───────────────────────── 雷门通道（5.18 断云崖捷径） ─────────────────────────

/**
 * 一条雷门通道：在山脊里开一条直的通道，东口 (ex, ez) → 西口 (wx, wz)（世界坐标，米，都是本来就能走的格子中心）。
 * - 地面：格子中心离轴线 ≤ halfWidth 米、沿轴线在 [0, 长度] 内的格子铺成道路，地面压平成两端原高度的直线插值
 *   （外侧 THUNDER_PASS_RAMP 米斜坡接回原地形）；
 * - 门：沿轴线在 [gateFrom, gateFrom + gateLen) 米内的通道格子是岩石（5 = Rock，任何能力都过不去），
 *   由机关表里的雷石（data/Mechanisms 的 gate）打开成碎石。
 * 通道格子、门口格子只由 thunderPassCells 算出：印章（world/TerrainStamps 的 ThunderPassRegistry）、机关表、审计、测试都用这一份。
 */
export interface ThunderPassDef {
    readonly id: string;
    readonly ex: number;
    readonly ez: number;
    readonly wx: number;
    readonly wz: number;
    /** 通道半宽（米） */
    readonly halfWidth: number;
    /** 门从东口沿轴线多远开始（米） */
    readonly gateFrom: number;
    /** 门沿轴线的长度（米）；≥ 3 个格子边长：斜着的通道里门带也至少两格厚 */
    readonly gateLen: number;
}

/** 格子边长（米）。data/ 不能依赖 world/，写字面量（同 data/World 的 LOCK_GATE_CELL） */
const PASS_CELL = 2;
/** 通道两侧地面从压平的高度接回原地形的斜坡宽度（米）。5.18 定 */
export const THUNDER_PASS_RAMP = 4;
/** 雷石摆在门东侧、离门这么远（米），沿轴线站在通道里就射得到。5.18 定（同 data/World 的 LOCK_GATE_FRONT） */
export const THUNDER_PASS_FRONT = 3;

/** 点 (x, z) 在通道坐标里的位置：a = 沿轴线离东口多远，p = 离轴线多远（米），len = 通道长度 */
export function thunderPassCoord(t: ThunderPassDef, x: number, z: number): { a: number; p: number; len: number } {
    const len = Math.hypot(t.wx - t.ex, t.wz - t.ez), ux = (t.wx - t.ex) / len, uz = (t.wz - t.ez) / len;
    const dx = x - t.ex, dz = z - t.ez;
    return { a: dx * ux + dz * uz, p: Math.abs(-dx * uz + dz * ux), len };
}

/** 格子 (gx, gz) 是通道的哪部分：0 不是，1 地面，2 门 */
export function thunderPassPart(t: ThunderPassDef, gx: number, gz: number): 0 | 1 | 2 {
    const c = thunderPassCoord(t, (gx + 0.5) * PASS_CELL, (gz + 0.5) * PASS_CELL);
    if (c.a < 0 || c.a > c.len || c.p > t.halfWidth) return 0;
    return c.a >= t.gateFrom && c.a < t.gateFrom + t.gateLen ? 2 : 1;
}

/** 通道的全部格子（全局格子坐标 [gx, gz]，按 gz、gx 排序）：floor 是地面（不含门），gate 是门 */
export function thunderPassCells(t: ThunderPassDef): { floor: [number, number][]; gate: [number, number][] } {
    const C = PASS_CELL, m = t.halfWidth + C;
    const floor: [number, number][] = [], gate: [number, number][] = [];
    for (let gz = Math.floor((Math.min(t.ez, t.wz) - m) / C); gz <= Math.floor((Math.max(t.ez, t.wz) + m) / C); gz++)
        for (let gx = Math.floor((Math.min(t.ex, t.wx) - m) / C); gx <= Math.floor((Math.max(t.ex, t.wx) + m) / C); gx++) {
            const k = thunderPassPart(t, gx, gz);
            if (k === 1) floor.push([gx, gz]); else if (k === 2) gate.push([gx, gz]);
        }
    return { floor, gate };
}

/** 门东侧、沿轴线离门 THUNDER_PASS_FRONT 米的点（雷石的位置），取整到 0.1 米 */
export function thunderPassFront(t: ThunderPassDef, back = THUNDER_PASS_FRONT): { x: number; z: number } {
    const len = Math.hypot(t.wx - t.ex, t.wz - t.ez), a = t.gateFrom - back;
    return { x: Math.round((t.ex + (t.wx - t.ex) * a / len) * 10) / 10, z: Math.round((t.ez + (t.wz - t.ez) * a / len) * 10) / 10 };
}

/**
 * 雷门通道（5.18 断云崖捷径，用户选方案一）：东口在断云崖西边山脊上那条细路的顶端，西口在山脊西侧的南北主路。
 * 由 tools/scene/probe518duanyun.ts（corridor、dig、pass）找出：沿线原本没有能走的格子，挖开后不接通原来不通的地方。
 */
export const THUNDER_PASS_LAYOUT: readonly ThunderPassDef[] = [
    { id: "canglong_duanyunPass", ex: 89, ez: -1959, wx: -73, wz: -1903, halfWidth: 3, gateFrom: 8, gateLen: 6 },
];
