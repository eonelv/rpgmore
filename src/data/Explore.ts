/**
 * 探索和传送点的数值（任务 3.9，设计 12 §2–§5、§9；设计 02 §6.2 的经验倍数在 data/Balance.ts）。
 *
 * 不依赖 Laya；只放纯数据和类型（实现计划 §2.1）。
 */

// ───────────────────────── 锁点"看见" ─────────────────────────

/** 每隔多少秒检查一次可见距离内的锁点（设计 12 §3："每 0.5 秒"） */
export const SIGHT_CHECK_INTERVAL = 0.5;
/** 视线射线的采样间隔（米，设计 12 §3："每 4 米采样一次 groundY"） */
export const SIGHT_RAY_STEP = 4;
/** 可见距离 = 雾全白距离 × 0.9（设计 12 §3） */
export const SIGHT_FOG_MUL = 0.9;
/**
 * 读不到雾距离时用的雾全白距离（米）。取 world/Weather 的 FOG_MAX（145，雾全白距离的上限）：
 * 平原起雾 70 + 过渡 75 = 145，可见距离 = 145 × 0.9 ≈ 130 米，和设计 12 §3"晴天约 130 米"一致
 */
export const SIGHT_FOG_DEFAULT = 145;
/** 视线两端离地面的高度（米）：主角眼睛高约 1.6 米；锁点按提示物（宝箱发光、建筑轮廓）的高度约 1.5 米 */
export const SIGHT_EYE_HEIGHT = 1.6;
export const SIGHT_TARGET_HEIGHT = 1.5;

// ───────────────────────── 能力解锁提示 ─────────────────────────

/** 获得能力后小地图上闪烁的金色问号数（最近的几个）和闪烁时长（秒），设计 12 §4 */
export const UNLOCK_BLINK_COUNT = 3;
export const UNLOCK_BLINK_SECONDS = 10;

// ───────────────────────── 风铃石（传送点） ─────────────────────────

/** 一个风铃石的运行时数据（editor/WaystonePoint.toInfo、tools/levelCheck 读 Scene.ls 都给这个） */
export interface WaystoneInfo {
    /** 唯一编号，如 "changfeng_shili"（存档引用） */
    id: string;
    /** 显示名，如 "十里亭驿" */
    name: string;
    /** 位置（世界坐标，米） */
    x: number;
    z: number;
}

/** 组件属性缺省值：editor/WaystonePoint 的字段初值必须和这里一致（Laya 不把等于缺省值的属性写进 Scene.ls） */
export const WAYSTONE_DEFAULTS = { waystoneId: "", waystoneName: "" } as const;

/** 走到风铃石这个距离（米，水平）内按交互键激活（和 NPC 交谈的 TALK_RANGE 3 米同一个量级，石头大一些取 4 米） */
export const WAYSTONE_INTERACT_RANGE = 4;
/** 站在已激活的风铃石这个距离（米）内补满药瓶（计划修订 #66） */
export const WAYSTONE_REFILL_RANGE = 6;
/** 传送读条时长（秒，设计 12 §5） */
export const TELEPORT_CAST_SECONDS = 2;
/** 读条中主角移动超过这个距离（米）就取消 */
export const TELEPORT_MOVE_CANCEL = 0.3;
/** 传送落点：风铃石旁边多少米（站在石头上会和石头的模型重叠） */
export const TELEPORT_LAND_OFFSET = 2;
/** 每个区域摆几个风铃石（设计 08 §2：聚落 1 个 + 野外 2 个） */
export const WAYSTONES_PER_AREA = 3;

// ───────────────────────── 风车顶的宝箱（风车机关，设计 08 §4、21 §3 37:00） ─────────────────────────

/** 风车机关所在的锁点（tools/scene/layout311 的 LOCK_LAYOUT）：风车立在锁点中心，宝箱挂在吊臂下 */
export const WINDMILL_SPOT_ID = "changfeng_windmillTop";
/** 吊臂伸出的方向和长度（米，向 +x）：吊篮和宝箱落在风车中心东边这么远 */
export const WINDMILL_ARM = 2.4;
/** 风车的箭靶：中心离地高度、半径（米）。主角没目标时平射（离地约 1.4 米），靶子从地面罩到 6 米高，朝风车射就能中 */
export const WINDMILL_HIT_Y = 3, WINDMILL_HIT_RADIUS = 3;
/** 箭靶 id：怪物从 1 自增、矿脉从 2^29、首领从 2^30，风车用 2^28 */
export const WINDMILL_TARGET_ID = 1 << 28;
/** 吊篮放下要多久（秒） */
export const WINDMILL_LOWER_SECONDS = 3;
/** 吊篮挂着时离地多高（米）：够不着 */
export const WINDMILL_BASKET_HIGH = 6;
/** 吊篮落地后，走到宝箱这个距离（米，水平）内按交互键打开 */
export const WINDMILL_CHEST_RANGE = 2.5;
/** 用别的箭射风车时提示"要用风箭"，两次提示至少隔这么久（秒） */
export const WINDMILL_HINT_INTERVAL = 4;
/** 宝箱里的饰品：品质和部位（设计 08 §4"教学奖励：蓝色饰品"；饰品拆分后给护身符），等级取主角等级 */
export const WINDMILL_REWARD = { quality: "blue", slot: "amulet" } as const;
/** 饰品的随机种子偏移（SEED + 这个值） */
export const WINDMILL_REWARD_SALT = 0x77d1;
