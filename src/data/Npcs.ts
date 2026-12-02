/**
 * NPC 表（来源：设计/11-任务与剧情.md §8、§5；设计/08-区域设计.md §4、§5；设计/16-经济与掉落.md §5；
 * docs/素材需求/S3-第一章.md §3 的 NPC 名单）。
 *
 * 阶段 3 每个聚落 4~6 个 NPC（设计 11 §8）：功能型（商人、铁匠、药师）和故事型。
 * 商店本身不做（阶段 3 只做对话，设计 16 §5 的商店由后续阶段接）：这里只留 shop 字段，内容空着。
 * 夜晚回屋（设计 11 §8）阶段 3 不做，见 docs/进度/3.7.md 已知问题。
 *
 * 纯数据，不依赖 Laya（tools/configCheck 和 tools/test 直接 import）。
 */
import { RGB } from "../core/Types";

// ───────────────────────── 数值 ─────────────────────────

/** 主角离 NPC 不超过这么多米时可以交谈（显示"按 E 交谈"，按 E 打开对话；派工单 3.7） */
export const TALK_RANGE = 3;
/** 主角离 NPC 不超过这么多米时 NPC 转身看主角；走远了转回原来的朝向（米） */
export const NPC_FACE_RANGE = 8;
/** NPC 转身的角速度（弧度/秒） */
export const NPC_TURN_SPEED = 5;

// ───────────────────────── 聚落 ─────────────────────────

/**
 * 聚落表（设计 08 §2"每个中间区域 1 个聚落"，§4 十里亭驿、§5 枫林村）。
 * 位置、半径、地面风格、房子由场景里的 editor/TownArea 节点决定（3.11 摆放），这里只放名字和配色，
 * TownArea 的"聚落 id"下拉框读这张表，NPC 的 town 字段也引用它。
 */
export interface TownDef {
    readonly id: string;
    /** 聚落名 */
    readonly name: string;
    /** 所在区域名（world/Areas 的 HOME_NAMES） */
    readonly area: string;
    /** 房子的墙、屋顶颜色（程序化占位房子用） */
    readonly wall: RGB;
    readonly roof: RGB;
}

export const TOWNS: Readonly<Record<string, TownDef>> = {
    shili: { id: "shili", name: "十里亭驿", area: "长风原", wall: [0.86, 0.80, 0.66], roof: [0.30, 0.42, 0.50] },
    fenglin: { id: "fenglin", name: "枫林村", area: "赤枫丘", wall: [0.72, 0.56, 0.40], roof: [0.62, 0.22, 0.16] },
    // 5.15 追加（设计 08 §6–§9）：明月湖、迷雾林、栖霞谷、苍龙岭各一个聚落。
    // 位置和半径由场景里的 TownArea 节点决定（5.18 摆放），这里只放名字和配色
    yuge: { id: "yuge", name: "渔歌渡", area: "明月湖", wall: [0.80, 0.74, 0.60], roof: [0.20, 0.38, 0.50] },
    shoulin: { id: "shoulin", name: "守林人小屋", area: "迷雾林", wall: [0.46, 0.36, 0.24], roof: [0.28, 0.38, 0.24] },
    xiayin: { id: "xiayin", name: "霞隐观", area: "栖霞谷", wall: [0.82, 0.70, 0.62], roof: [0.55, 0.30, 0.36] },
    longji: { id: "longji", name: "龙脊驿", area: "苍龙岭", wall: [0.62, 0.58, 0.54], roof: [0.36, 0.40, 0.46] },
};

/** TownArea 的下拉选项 */
export const TOWN_ENUM = Object.keys(TOWNS).map(k => ({ name: TOWNS[k].name, value: k }));

/** 每个聚落的 NPC 数量范围（设计 11 §8：4~6 个），configCheck 用 */
export const TOWN_NPC_MIN = 4;
export const TOWN_NPC_MAX = 6;

// ───────────────────────── NPC ─────────────────────────

/** NPC 的功能（设计 11 §8）：功能型三种 + 故事型。阶段 3 只决定对话和外观，不实现功能本身 */
export type NpcRole = "merchant" | "smith" | "herbalist" | "story";

/** 商店预留（设计 16 §5）：阶段 3 不实现，留空给以后的商店系统填 */
export interface NpcShop {
    /** 卖什么，阶段 3 为空数组 */
    readonly goods: readonly string[];
}

/** 一个 NPC */
export interface NpcDef {
    readonly id: string;
    /** 显示名 */
    readonly name: string;
    /** 所属聚落 id（TOWNS 的键，也是 editor/TownArea 的"聚落 id"） */
    readonly town: string;
    /** 头像 id：3.12 的文件是 gen/portraits/<portrait>.png（S3 需求单 §6 第 5 条：路径记在表里，对话代码不拼字符串） */
    readonly portrait: string;
    /** 靠近时没接任务时说的对话（data/Dialogs.ts 的 id） */
    readonly dialog: string;
    readonly role: NpcRole;
    /** 外观配色（0~1，程序化占位模型的衣服颜色，game/actors/Npc） */
    readonly color: RGB;
    /** 模型缩放（主角是 1） */
    readonly size: number;
    readonly shop: NpcShop;
}

/**
 * NPC 表。id 和键相同。
 * 十里亭驿 5 个（设计 08 §4、21 §3 的驿丞、铁匠；16 §5 的杂货；11 §8 的药师；08 §4 牧场的牧场主），
 * 枫林村 5 个（08 §5 的猎户、制弓匠；11 §5"焚枫者的来历"的守枫老人；16 §5.1 料理的杂货婶；11 §4 山火报信的巡山人）。
 * 驿丞之女在栖霞谷，不在本批（S3 需求单 §3）。
 */
export const NPCS: Readonly<Record<string, NpcDef>> = {
    // ── 长风原 · 十里亭驿 ──
    postmaster: {
        id: "postmaster", name: "驿丞", town: "shili", portrait: "npc_postmaster", dialog: "postmaster_greet",
        role: "story", color: [0.44, 0.66, 0.32], size: 1, shop: { goods: [] },
    },
    smith: {
        id: "smith", name: "铁匠", town: "shili", portrait: "npc_smith", dialog: "smith_greet",
        role: "smith", color: [0.50, 0.34, 0.24], size: 1.05, shop: { goods: [] },
    },
    grocerShili: {
        id: "grocerShili", name: "杂货掌柜", town: "shili", portrait: "npc_grocerShili", dialog: "grocerShili_greet",
        role: "merchant", color: [0.44, 0.66, 0.32], size: 0.95, shop: { goods: [] },
    },
    herbalist: {
        id: "herbalist", name: "药师", town: "shili", portrait: "npc_herbalist", dialog: "herbalist_greet",
        role: "herbalist", color: [0.93, 0.93, 0.88], size: 0.95, shop: { goods: [] },
    },
    rancher: {
        id: "rancher", name: "牧场主", town: "shili", portrait: "npc_rancher", dialog: "rancher_greet",
        role: "story", color: [0.49, 0.75, 0.89], size: 1, shop: { goods: [] },
    },
    // ── 赤枫丘 · 枫林村 ──
    hunter: {
        id: "hunter", name: "猎户", town: "fenglin", portrait: "npc_hunter", dialog: "hunter_greet",
        role: "story", color: [0.75, 0.27, 0.19], size: 1, shop: { goods: [] },
    },
    bowyer: {
        id: "bowyer", name: "制弓匠", town: "fenglin", portrait: "npc_bowyer", dialog: "bowyer_greet",
        role: "smith", color: [0.36, 0.26, 0.18], size: 0.95, shop: { goods: [] },
    },
    mapleElder: {
        id: "mapleElder", name: "守枫老人", town: "fenglin", portrait: "npc_mapleElder", dialog: "mapleElder_greet",
        role: "story", color: [0.89, 0.66, 0.24], size: 0.9, shop: { goods: [] },
    },
    grocerFenglin: {
        id: "grocerFenglin", name: "杂货婶", town: "fenglin", portrait: "npc_grocerFenglin", dialog: "grocerFenglin_greet",
        role: "merchant", color: [0.75, 0.27, 0.19], size: 0.95, shop: { goods: [] },
    },
    ranger: {
        id: "ranger", name: "巡山人", town: "fenglin", portrait: "npc_ranger", dialog: "ranger_greet",
        role: "story", color: [0.89, 0.66, 0.24], size: 0.95, shop: { goods: [] },
    },
    // ── 5.15 追加：明月湖 · 渔歌渡（设计 08 §6、11 §5、16 §6 的渡海委托） ──
    // 坐标由 5.18 在场景里摆放，这里不放坐标
    fisherman: {
        id: "fisherman", name: "渔夫", town: "yuge", portrait: "npc_fisherman", dialog: "fisherman_greet",
        role: "story", color: [0.30, 0.50, 0.62], size: 1, shop: { goods: [] },
    },
    boatman: {
        id: "boatman", name: "船工", town: "yuge", portrait: "npc_boatman", dialog: "boatman_greet",
        role: "story", color: [0.34, 0.42, 0.50], size: 1, shop: { goods: [] },
    },
    grocerYuge: {
        id: "grocerYuge", name: "渔铺掌柜", town: "yuge", portrait: "npc_grocerYuge", dialog: "grocerYuge_greet",
        role: "merchant", color: [0.52, 0.66, 0.72], size: 0.95, shop: { goods: [] },
    },
    netmender: {
        id: "netmender", name: "补网的", town: "yuge", portrait: "npc_netmender", dialog: "netmender_greet",
        role: "story", color: [0.62, 0.66, 0.58], size: 0.95, shop: { goods: [] },
    },
    // ── 5.15 追加：迷雾林 · 守林人小屋（设计 08 §7、11 §5；药炉入住家园的药师，设计 10 的阶段 5 配方） ──
    warden: {
        id: "warden", name: "守林人", town: "shoulin", portrait: "npc_warden", dialog: "warden_greet",
        role: "story", color: [0.34, 0.46, 0.30], size: 1, shop: { goods: [] },
    },
    herbalistMist: {
        id: "herbalistMist", name: "林中药师", town: "shoulin", portrait: "npc_herbalistMist", dialog: "herbalistMist_greet",
        role: "herbalist", color: [0.60, 0.72, 0.46], size: 0.95, shop: { goods: [] },
    },
    tracker: {
        id: "tracker", name: "寻鹿人", town: "shoulin", portrait: "npc_tracker", dialog: "tracker_greet",
        role: "story", color: [0.50, 0.42, 0.28], size: 0.95, shop: { goods: [] },
    },
    woodcutter: {
        id: "woodcutter", name: "樵夫", town: "shoulin", portrait: "npc_woodcutter", dialog: "woodcutter_greet",
        role: "story", color: [0.42, 0.30, 0.20], size: 1.05, shop: { goods: [] },
    },
    // ── 5.15 追加：栖霞谷 · 霞隐观（设计 08 §8、11 §5；驿丞之女，3.8 日志"她在栖霞谷，不在本批"） ──
    taoist: {
        id: "taoist", name: "观里道士", town: "xiayin", portrait: "npc_taoist", dialog: "taoist_greet",
        role: "story", color: [0.78, 0.78, 0.74], size: 1, shop: { goods: [] },
    },
    postmasterDaughter: {
        id: "postmasterDaughter", name: "驿丞之女", town: "xiayin", portrait: "npc_postmasterDaughter", dialog: "postmasterDaughter_greet",
        role: "story", color: [0.86, 0.66, 0.62], size: 0.9, shop: { goods: [] },
    },
    grocerXiayin: {
        id: "grocerXiayin", name: "观里执事", town: "xiayin", portrait: "npc_grocerXiayin", dialog: "grocerXiayin_greet",
        role: "merchant", color: [0.66, 0.58, 0.52], size: 0.95, shop: { goods: [] },
    },
    gardener: {
        id: "gardener", name: "种花的", town: "xiayin", portrait: "npc_gardener", dialog: "gardener_greet",
        role: "story", color: [0.72, 0.52, 0.56], size: 0.95, shop: { goods: [] },
    },
    // ── 5.15 追加：苍龙岭 · 龙脊驿（设计 08 §9、11 §5、11 §6 的银鱼委托） ──
    peakElder: {
        id: "peakElder", name: "摘星峰老人", town: "longji", portrait: "npc_peakElder", dialog: "peakElder_greet",
        role: "story", color: [0.74, 0.74, 0.78], size: 0.9, shop: { goods: [] },
    },
    tailor: {
        id: "tailor", name: "老裁缝", town: "longji", portrait: "npc_tailor", dialog: "tailor_greet",
        role: "story", color: [0.56, 0.50, 0.60], size: 0.95, shop: { goods: [] },
    },
    cookLongji: {
        id: "cookLongji", name: "驿站厨子", town: "longji", portrait: "npc_cookLongji", dialog: "cookLongji_greet",
        role: "story", color: [0.66, 0.46, 0.30], size: 1, shop: { goods: [] },
    },
    smithLongji: {
        id: "smithLongji", name: "驿站铁匠", town: "longji", portrait: "npc_smithLongji", dialog: "smithLongji_greet",
        role: "smith", color: [0.44, 0.44, 0.48], size: 1.05, shop: { goods: [] },
    },
};

/** 合法的功能（configCheck 用） */
export const NPC_ROLES: readonly NpcRole[] = ["merchant", "smith", "herbalist", "story"];

/** 头像 URL（相对 IDE 资源根，S3 需求单 §6 第 1 条）。没有图片时对话框画占位色块 */
export function portraitUrl(def: NpcDef): string {
    return `gen/portraits/${def.portrait}.png`;
}

/** 给编辑器属性面板用的下拉选项（editor/NpcPoint） */
export const NPC_ENUM = Object.keys(NPCS).map(k => ({ name: NPCS[k].name, value: k }));
