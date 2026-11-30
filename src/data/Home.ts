/**
 * 家园的数据（任务 4.5；设计 13 §2、§3、§7，设计 12 §5 回家传送，设计 07 §3 休息跳时间）。
 *
 * - 位置：长风原望乡坡下的一块空地，圆心 (HOME_X, HOME_Z)、半径 HOME_RADIUS（直径 120 米，设计 13 §2"约 120 × 120 米"）。
 *   场景里由一个 TownArea（聚落 id HOME_TOWN_ID）印章把圈内的树、灌木、石头清掉、换成草地（tools/scene/layout311.ts 写场景，
 *   tools/levelCheck.ts 核对场景里的位置和这里一致）。
 * - 建筑表 HOME_BUILDINGS：id 和素材 gen/icons/home/icon_home_<id>.png 一致（素材需求 S4）。阶段 4 只做营火、仓库、工坊、马厩、
 *   药瓶架、民居；药炉、船坞、观星台、试炼碑的解锁条件阶段 4 达不到，不在表里（见 docs/进度/4.5.md）。
 * - 建造消耗：每座建筑只写 1 级消耗，n 级 = 1 级 × HOME_LEVEL_COST_MUL[n]（1、2.5、6，设计 13 §3），向上取整。
 * - 槽位：每座建筑一个固定位置（相对家园中心，米），不做自由摆放（设计 13 §7）。
 * - 建造、休息、仓库、回家传送的结果码和提示文字也放在这里，ui 不 import game 也能显示。
 *
 * 纯数据 + 纯函数，不依赖 Laya。
 */
import type { RestTarget } from "../core/GameClock";
import { BOSS_GALE_WOLF_KING, BOSS_MAPLE_BURNER } from "./Quests";

// ───────────────────────── 位置 ─────────────────────────

/** 家园在 TownArea 里用的聚落 id（不在 data/Npcs 的 TOWNS 里：家园没有聚落 NPC） */
export const HOME_TOWN_ID = "home";
/** 家园的显示名 */
export const HOME_NAME = "家园";
/** 家园中心（世界坐标，米）：望乡坡东北部，离出生点约 260 米；圈内全是自然地貌（没有路、水、山），见 docs/进度/4.5.md */
export const HOME_X = -150;
export const HOME_Z = -140;
/** 家园半径（米） */
export const HOME_RADIUS = 60;
/** 家园所在的小地名（levelCheck 核对） */
export const HOME_PLACE = "望乡坡";

/** (x, z) 在家园圈里（含圆周）。音乐的 atHome、复活点都用它 */
export function inHomeArea(x: number, z: number): boolean {
    const dx = x - HOME_X, dz = z - HOME_Z;
    return dx * dx + dz * dz <= HOME_RADIUS * HOME_RADIUS;
}

/** 回家传送、复活的落点（相对家园中心，米）：营火南边 7 米，不站在营火上 */
export const HOME_LANDING = { x: 0, z: 7 } as const;

// ───────────────────────── 开放、交互、传送 ─────────────────────────

/** 这个任务完成时家园开放（设计 13 §2：主线第 1 章结束后驿丞交出荒地） */
export const HOME_OPEN_QUEST = "main1";
/** 走到建筑槽位这个距离（米，水平）内按交互键打开家园面板。槽位两两相距 12 米以上，不会同时够得着两座 */
export const HOME_INTERACT_RANGE = 5;
/** 回家传送的冷却（秒，现实时间，设计 12 §5"冷却：现实 3 分钟"） */
export const HOME_TELEPORT_COOLDOWN = 180;

/** 营火休息可选的时刻（设计 07 §3）：按钮顺序 */
export const HOME_REST_OPTIONS: readonly { readonly target: RestTarget; readonly label: string }[] = [
    { target: "dawn", label: "清晨" },
    { target: "noon", label: "正午" },
    { target: "dusk", label: "黄昏" },
    { target: "midnight", label: "午夜" },
];

// ───────────────────────── 建筑 ─────────────────────────

/** 建筑 id（和素材 icon_home_<id> 一致） */
export type HomeBuildingId = "campfire" | "storage" | "workshop" | "stable" | "potionRack" | "house";

/** "任意木材"（设计 13 §3 民居的消耗）：扣素材时按素材表顺序从非稀有的木材里扣 */
export const ANY_WOOD = "anyWood";
export const ANY_WOOD_NAME = "任意木材";

/** 一项素材消耗：素材 id 或 ANY_WOOD */
export interface HomeMatCost {
    readonly id: string;
    readonly count: number;
}

/** 一级的消耗 */
export interface HomeCost {
    readonly gold: number;
    readonly mats: readonly HomeMatCost[];
}

/** 升到某一级的前置条件：打过某个首领；或者阶段 4 达不到的条件（never，why 说明是什么） */
export type HomeUnlock =
    | { readonly type: "boss"; readonly boss: string; readonly why: string }
    | { readonly type: "never"; readonly why: string };

export interface HomeBuildingDef {
    readonly id: HomeBuildingId;
    readonly name: string;
    /** 功能说明（面板里显示） */
    readonly desc: string;
    /** 最高等级 */
    readonly maxLevel: number;
    /** 家园开放时就有的等级（营火"开放即有"为 1，其余 0） */
    readonly startLevel: number;
    /** 1 级的消耗（startLevel ≥ 1 的建筑没有用） */
    readonly cost: HomeCost;
    /** 每一级的效果说明，下标 0 = 1 级 */
    readonly effects: readonly string[];
    /** 升到每一级的前置条件，下标 0 = 1 级；null = 没有条件 */
    readonly unlocks: readonly (HomeUnlock | null)[];
    /** 槽位（相对家园中心，米） */
    readonly slot: { readonly x: number; readonly z: number };
    /** 占地边长（米，画面用：地基轮廓和 1 级建筑的大小） */
    readonly footprint: number;
}

/** n 级的消耗倍数（下标 = 等级；设计 13 §3：2 级 = 1 级 × 2.5，3 级 = 1 级 × 6） */
export const HOME_LEVEL_COST_MUL: readonly number[] = [0, 1, 2.5, 6];

const NO_COST: HomeCost = { gold: 0, mats: [] };

/**
 * 建筑表，按面板里的显示顺序。
 * 仓库、工坊、马厩、民居的 1 级消耗照设计 13 §3；药瓶架设计没给消耗，4.5 定：车前草 ×20、铜矿 ×10、金币 1500（2 级 × 2.5 也是整数）。
 * 工坊 3 级（进入任一域后）阶段 4 达不到；民居、营火只有 1 级。
 */
export const HOME_BUILDINGS: readonly HomeBuildingDef[] = [
    {
        id: "campfire", name: "营火", desc: "休息跳时间、补满药瓶", maxLevel: 1, startLevel: 1, cost: NO_COST,
        effects: ["休息：跳到清晨、正午、黄昏或午夜，补满药瓶"], unlocks: [null],
        slot: { x: 0, z: 0 }, footprint: 3,
    },
    {
        id: "storage", name: "仓库", desc: "存装备和素材", maxLevel: 3, startLevel: 0,
        cost: { gold: 2000, mats: [{ id: "oak", count: 30 }, { id: "copper", count: 10 }] },
        effects: ["装备 200 格", "装备 300 格", "装备 500 格"], unlocks: [null, null, null],
        slot: { x: -20, z: -16 }, footprint: 7,
    },
    {
        id: "workshop", name: "工坊", desc: "制作装备、鞍具、御寒裘", maxLevel: 3, startLevel: 0,
        cost: { gold: 3000, mats: [{ id: "oak", count: 40 }, { id: "copper", count: 20 }] },
        effects: ["制作白~蓝装", "制作紫装", "制作抗性 2 级装备"],
        unlocks: [null, { type: "boss", boss: BOSS_MAPLE_BURNER, why: "打败赤枫丘的首领焚枫者后" }, { type: "never", why: "进入任一域后（阶段 5）" }],
        slot: { x: 20, z: -16 }, footprint: 7,
    },
    {
        id: "stable", name: "马厩", desc: "养坐骑", maxLevel: 3, startLevel: 0,
        cost: { gold: 2000, mats: [{ id: "oak", count: 30 }, { id: "wolfHide", count: 10 }] },
        effects: ["坐骑 1 只", "坐骑 3 只", "坐骑全部"],
        unlocks: [{ type: "boss", boss: BOSS_GALE_WOLF_KING, why: "打败长风原的首领裂风狼王后" }, null, null],
        slot: { x: 24, z: 18 }, footprint: 8,
    },
    {
        id: "potionRack", name: "药瓶架", desc: "多带药瓶", maxLevel: 2, startLevel: 0,
        cost: { gold: 1500, mats: [{ id: "plantain", count: 20 }, { id: "copper", count: 10 }] },
        effects: ["药瓶 4 格", "药瓶 5 格"], unlocks: [null, null],
        slot: { x: -14, z: 12 }, footprint: 3,
    },
    {
        id: "house", name: "民居", desc: "NPC 入住（每栋 2 人，阶段 5）", maxLevel: 1, startLevel: 0,
        cost: { gold: 1500, mats: [{ id: ANY_WOOD, count: 30 }] },
        effects: ["可入住 2 人（阶段 5）"], unlocks: [null],
        slot: { x: -30, z: 24 }, footprint: 6,
    },
];

/** 全部建筑 id，按表的顺序 */
export const HOME_BUILDING_IDS: readonly HomeBuildingId[] = HOME_BUILDINGS.map(b => b.id);

/** 按 id 取建筑定义；不存在返回 null */
export function homeBuilding(id: string): HomeBuildingDef | null {
    for (const b of HOME_BUILDINGS) if (b.id === id) return b;
    return null;
}

/** 升到 level 级的消耗（1 级消耗 × 倍数，向上取整）；level 不在 1~maxLevel 或 startLevel 已经含这一级时为零消耗 */
export function homeCostOf(def: HomeBuildingDef, level: number): HomeCost {
    if (!(level >= 1 && level <= def.maxLevel) || level <= def.startLevel) return NO_COST;
    const mul = HOME_LEVEL_COST_MUL[level] ?? 0;
    return {
        gold: Math.ceil(def.cost.gold * mul),
        mats: def.cost.mats.map(m => ({ id: m.id, count: Math.ceil(m.count * mul) })),
    };
}

/** 仓库容量（装备格）：下标 = 仓库等级（0 = 没建） */
export const HOME_STORAGE_CAPACITY: readonly number[] = [0, 200, 300, 500];
/** 药瓶架给的药瓶加成：下标 = 药瓶架等级（3 → 4 → 5 格） */
export const HOME_POTION_BONUS: readonly number[] = [0, 1, 2];

/** 建筑图标 URL（gen/icons/home/，128×128） */
export function homeIcon(id: HomeBuildingId): string {
    return `gen/icons/home/icon_home_${id}.png`;
}

/** 家园面板的页签：0 建筑、1 营火、2 仓库；从某座建筑打开时选哪一页 */
export const HOME_TABS: readonly string[] = ["建筑", "营火", "仓库"];
export function homeTabFor(id: HomeBuildingId | null): number {
    return id === "campfire" ? 1 : id === "storage" ? 2 : 0;
}

// ───────────────────────── 结果码和提示 ─────────────────────────

/** 建造 / 升级的结果 */
export type HomeBuildResult = "ok" | "closed" | "unknown" | "max" | "locked" | "noMats" | "noGold";

export function homeBuildText(r: HomeBuildResult, def: HomeBuildingDef | null = null, level = 0): string {
    const name = def ? def.name : "建筑";
    switch (r) {
        case "ok": return level <= 1 ? `${name}建好了` : `${name}升到 ${level} 级`;
        case "closed": return "家园还没有开放";
        case "unknown": return "没有这座建筑";
        case "max": return `${name}已经是最高等级`;
        case "locked": {
            const u = def ? def.unlocks[Math.max(0, level - 1)] : null;
            return u ? `需要${u.why}` : "条件还不满足";
        }
        case "noMats": return "素材不够";
        case "noGold": return "金币不够";
    }
}

/** 营火休息的结果 */
export type HomeRestResult = "ok" | "closed" | "away" | "noCampfire" | "combat" | "unknown";

export function homeRestText(r: HomeRestResult, label = ""): string {
    switch (r) {
        case "ok": return `休息到${label}，药瓶补满了`;
        case "closed": return "家园还没有开放";
        case "away": return "要在家园里才能休息";
        case "noCampfire": return "还没有营火";
        case "combat": return "战斗中不能休息";
        case "unknown": return "不能跳到这个时刻";
    }
}

/** 仓库存取的结果 */
export type HomeStoreResult = "ok" | "closed" | "away" | "noStorage" | "storageFull" | "bagFull" | "none" | "matFull";

export function homeStoreText(r: HomeStoreResult): string {
    switch (r) {
        case "ok": return "";
        case "closed": return "家园还没有开放";
        case "away": return "要在家园里才能存取";
        case "noStorage": return "还没有建仓库";
        case "storageFull": return "仓库满了";
        case "bagFull": return "背包满了";
        case "none": return "没有这件东西";
        case "matFull": return "这种素材已经放满了（上限 999）";
    }
}

/** 回家传送被拒绝 / 取消的原因 */
export type HomeTeleportBlock = "closed" | "cooldown" | "combat" | "dead" | "casting" | "here" | "moved" | "hurt";

/** 拒绝、取消时的提示；cooldown 时 left 是剩余秒数 */
export function homeTeleportText(r: HomeTeleportBlock, left = 0): string {
    switch (r) {
        case "closed": return "家园还没有开放";
        case "cooldown": {
            const s = Math.max(1, Math.ceil(left));
            return `回家还要等 ${Math.floor(s / 60)} 分 ${s % 60} 秒`;
        }
        case "combat": return "战斗中不能传送";
        case "dead": return "倒地中不能传送";
        case "casting": return "正在传送";
        case "here": return "已经在家园了";
        case "moved": return "移动了，传送取消";
        case "hurt": return "受到攻击，传送取消";
    }
}

/** 家园开放时的提示 */
// 大地图回家按钮还没做（4.5 记为没做），做了之后再加回"大地图上可以回家"
export const HOME_OPENED_TEXT = "驿丞把望乡坡下的荒地交给了你：家园开放";
