/**
 * 坐骑表和骑乘、驯服的数值（任务 4.7）。来源：设计/06-坐骑.md（§2 驯服、§3 种类和地形系数、§4 骑乘规则）。
 *
 * - 阶段 4 只有草原马（长风原牧歌坪，前置：长风原首领裂风狼王）。其他坐骑等对应区域开放后再加到 MOUNTS。
 * - 地形系数（§3）按格子类型分类（mountTerrainOf）：道路、桥 = road；沙 = sand；冰面 = snow（世界里还没有雪地格子）；
 *   周围 8 格里有树 = forest（"林地（树下）"）；其他可走格 = grass。水（世界里只有一种水，按深水算）、山体不能骑，进去就下马。
 * - 驯服（§2）：设计只给了"约 8 秒"、"失衡 3 次"、"冷却 30 秒"、"持续消耗灵息"，其余数值 4.7 定，见 docs/进度/4.7.md。
 * - 结果码和提示文字也放在这里，ui 不 import game 也能显示。
 *
 * 纯数据 + 纯函数，不依赖 Laya；只 import world/WorldConfig（格子编号）。
 */
import { Cell } from "../world/WorldConfig";

// ───────────────────────── 坐骑种类 ─────────────────────────

/** 地形分类（设计 06 §3 地形速度系数表的行） */
export type MountTerrain = "road" | "grass" | "sand" | "forest" | "snow";

export interface MountDef {
    readonly id: string;
    readonly name: string;
    /** 速度（米/秒） */
    readonly speed: number;
    /** 地形速度系数 */
    readonly terrain: Readonly<Record<MountTerrain, number>>;
    /** 冲刺：速度倍数、每秒灵息 */
    readonly sprintMul: number;
    readonly sprintRate: number;
    /** 驯服前置：打败哪个首领（data/Bosses 的 id） */
    readonly boss: string;
    /** 野生群所在的小地名 */
    readonly place: string;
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
    terrain: { road: 1.15, grass: 1.0, sand: 0.7, forest: 0.7, snow: 0.6 },
    sprintMul: 1.4,
    sprintRate: 8,
    boss: "galeWolfKing",
    place: "牧歌坪",
    coats: [
        { id: "bay", name: "枣红", body: [0.55, 0.32, 0.18], mane: [0.18, 0.11, 0.07] },
        { id: "grey", name: "青灰", body: [0.62, 0.62, 0.6], mane: [0.3, 0.3, 0.3] },
        { id: "white", name: "雪白（稀有）", body: [0.94, 0.93, 0.9], mane: [0.8, 0.78, 0.72] },
    ],
};

/** 坐骑表 */
export const MOUNTS: Readonly<Record<string, MountDef>> = { horse: HORSE };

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
 * 林地 = 自己可走、周围 8 格里有树
 */
export function mountTerrainOf(kindAt: (gx: number, gz: number) => number, gx: number, gz: number): MountTerrain | null {
    const k = kindAt(gx, gz);
    switch (k) {
        case Cell.Road: case Cell.Bridge: return "road";
        case Cell.Sand: return "sand";
        case Cell.Ice: return "snow";
        case Cell.Grass: case Cell.Stump: case Cell.Rubble: break;
        default: return null;
    }
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && kindAt(gx + dx, gz + dz) === Cell.Tree) return "forest";
    }
    return "grass";
}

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
 * busy 倒地、驯服中、钓鱼中；cooldown 冷却中；knocked 被撞下后 10 秒内
 */
export type MountToggle = "summon" | "dismount" | "cancel" | "none" | "combat" | "water" | "mountain" | "busy" | "cooldown" | "knocked";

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
    }
}

/** 下马的原因：key 按键；knock 被撞下；water 进水；mountain 撞到山体；busy 倒地、开始钓鱼等；summonHurt 召唤被打断 */
export type DismountReason = "key" | "knock" | "water" | "mountain" | "busy" | "summonHurt";

export function dismountText(r: DismountReason): string {
    switch (r) {
        case "key": return "下马";
        case "knock": return "被撞下马了";
        case "water": return "马不能下水";
        case "mountain": return "马过不去";
        case "busy": return "";
        case "summonHurt": return "召唤被打断";
    }
}

/**
 * 驯服开始的结果：ok；owned 已经有了；locked 没打败前置首领；noStable 家园还没有马厩（实现计划 4.7"马厩前置"、设计 21 §3）；
 * cooldown 冷却中；combat 战斗中；noStamina 灵息不够（< TAME_MIN_STAMINA）；busy 骑着马、倒地等；far 没有够近的马
 */
export type TameStart = "ok" | "owned" | "locked" | "noStable" | "cooldown" | "combat" | "noStamina" | "busy" | "far";
/** 开始驯服至少要有多少灵息 */
export const TAME_MIN_STAMINA = 60;
/** 驯服结束：ok 成功；slips 失衡 3 次；stamina 灵息耗尽；hurt 受伤；blocked 打开面板、对话 */
export type TameEnd = "ok" | "slips" | "stamina" | "hurt" | "blocked";

export function tameStartText(r: TameStart, def: MountDef = HORSE, left = 0): string {
    switch (r) {
        case "ok": return `抓住了${def.name}！跟着方向提示保持平衡`;
        case "owned": return `已经有${def.name}了（按 X 召唤）`;
        case "locked": return "先打败长风原的首领裂风狼王，牧场主才肯让你驯马";
        case "noStable": return "家园还没有马厩，驯了马也没处养（在家园建马厩）";
        case "busy": return "";
        case "cooldown": return `马还惊着，${Math.max(1, Math.ceil(left))} 秒后再试`;
        case "combat": return "战斗中不能驯马";
        case "noStamina": return "灵息不够，歇一会儿再试";
        case "far": return "";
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
