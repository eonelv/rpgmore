/**
 * 任务表（任务 3.8）。来源：设计/11-任务与剧情.md §3（任务类型、§3.1 目标类型）、§4（主线第 1、2 章）、§5（区域故事）；
 * 设计/08-区域设计.md §4、§5（长风原、赤枫丘的小地名、首领、锁点）；设计/21-新手引导.md §3（第 1 章流程）；
 * 设计/02-角色成长与数值.md §6.2（任务经验）。
 *
 * 一个任务 = 若干步，每步一个目标（goal），按顺序完成；最后一步完成时整个任务完成，发经验和物品。
 * 进度全部由 GameEvents 推动，game/quest/QuestManager 只监听事件（设计 11 §3.1）。
 *
 * 引用的外部 id：
 * - NPC、对话：data/Npcs、data/Dialogs 里已有的（configCheck 检查）。
 * - 首领、锁点：另外两个并行任务（3.6 首领、3.3 锁点）还没定稿，这里先用下面的字符串常量，
 *   接线时由规划者和 data/Bosses、场景里 LockSpotPoint 的 id 核对（configCheck 暂不检查，见进度/3.8.md）。
 * - 小地名：world/Areas 的 HOME_PLACES（"十里亭"、"风车岗"……），按 placeAt 的结果比对。
 *
 * 纯数据 + 纯函数，不依赖 Laya。
 */
import { xpToNext } from "./Balance";

// ───────────────────────── 数值 ─────────────────────────

/** 同时追踪的任务上限（个，派工单 3.8）。超过时新接的任务不自动追踪 */
export const MAX_TRACKED = 3;
/** "到达小地名 / 坐标"目标的检查间隔（秒）。每帧算小地名没必要，0.5 秒的延迟玩家察觉不到 */
export const REACH_CHECK_INTERVAL = 0.5;
/** 任务奖励发物品时的来源（itemGained.source）。collect 目标忽略这个来源，避免任务奖励推进别的收集任务 */
export const QUEST_ITEM_SOURCE = "quest";

/**
 * 任务经验 = 升级所需(L) × 倍数，四舍五入（设计 02 §6.2：主线 0.8~1.5，支线 0.2~0.5）。
 * L 是任务所在章节或区域的推荐等级。
 */
export function questXp(level: number, mul: number): number {
    return Math.round(xpToNext(level) * mul);
}

// ───────────────────────── 外部 id 常量（待核对） ─────────────────────────

/** 首领 id（3.6 的 data/Bosses 定稿后核对）：风车岗"裂风狼王"、晚枫亭"焚枫者"（和 3.12 的头像 boss_galeWolfKing、boss_mapleBurner 同名） */
export const BOSS_GALE_WOLF_KING = "galeWolfKing";
export const BOSS_MAPLE_BURNER = "mapleBurner";

/** 锁点 id（3.3 的 LockSpotPoint 定稿后核对）：牧歌坪古井底（灵门，设计 08 §4）、晚枫亭的灵视画卷（设计 08 §5） */
export const SPOT_MUGE_WELL = "changfeng_mugeWell";
export const SPOT_WANFENG_SCROLL = "chifeng_wanfengScroll";

/** 格子编号（world/WorldConfig 的 Cell；data/ 不能 import world/，写字面量，同 data/World 的 CELL_ACTIONS） */
const CELL_BUSH = 7;

// ───────────────────────── 类型 ─────────────────────────

/** 任务类型（设计 11 §3）。阶段 3 只有主线和区域故事 */
export type QuestKind = "main" | "area";

/** 击杀：kind（怪物种类）和 spawn（刷怪点 id）至少给一个，都给时两者都要对上（monsterKilled） */
export interface KillGoal {
    readonly type: "kill";
    readonly kind?: string;
    readonly spawn?: string;
    readonly count: number;
    /**
     * 只给任务指引用：kind 目标优先指向这些刷怪点（还有活怪的里面最近的）；都清空了再按种类找最近的。
     * 不影响计数（任何地方杀的同种怪都算）。例如 main1"赶走骚扰牧场的狼群"指向牧歌坪的两群狼，不指望乡坡下落单的 2 只
     */
    readonly guide?: readonly string[];
}
/** 到达：锁点 id（reachSpot）、小地名（每 REACH_CHECK_INTERVAL 秒按主角位置判断）、坐标 + 半径（米），三选一 */
export interface ReachGoal {
    readonly type: "reach";
    readonly spot?: string;
    readonly place?: string;
    readonly x?: number;
    readonly z?: number;
    readonly r?: number;
}
/** 收集：素材 id（或 "gold"）累计获得 count 个（itemGained，只算这一步开始之后获得的） */
export interface CollectGoal {
    readonly type: "collect";
    readonly item: string;
    readonly count: number;
}
/** 交谈：和某个 NPC 交谈（talk）。dialog：这一步进行中时和该 NPC 说话改用这段对话（组装根读 QuestManager.dialogFor） */
export interface TalkGoal {
    readonly type: "talk";
    readonly npc: string;
    readonly dialog?: string;
}
/** 使用：用某种方式改动格子 count 次（terrainChanged 的 cause，可再限定改动前 from、改动后 to 的格子编号） */
export interface UseGoal {
    readonly type: "use";
    readonly cause: string;
    readonly from?: number;
    readonly to?: number;
    readonly count: number;
}
/** 首领：击杀某个首领（bossKilled，不要求首杀；接任务之前已经杀过的也算，见 QuestManager） */
export interface BossGoal {
    readonly type: "boss";
    readonly boss: string;
}

/**
 * 一步的目标。设计 11 §3.1 的 condition（天气、时段 + 到达）阶段 3 不做：还没有 weatherChanged、timeOfDay 事件。
 */
export type QuestGoal = KillGoal | ReachGoal | CollectGoal | TalkGoal | UseGoal | BossGoal;

/** 一步 */
export interface QuestStep {
    /** 追踪栏显示的说明（只说去哪、找谁，不说路，设计 11 §4） */
    readonly text: string;
    readonly goal: QuestGoal;
}

/** 奖励物品：素材 id 或 "gold"（金币） */
export interface QuestItem {
    readonly id: string;
    readonly count: number;
}

/** 一个任务 */
export interface QuestDef {
    readonly id: string;
    readonly name: string;
    readonly kind: QuestKind;
    /** 所在区域名（world/Areas 的区域名，显示和检查用） */
    readonly area: string;
    /** 主线章节（区域故事没有） */
    readonly chapter?: number;
    readonly steps: readonly QuestStep[];
    /** 新存档自动接取（主线第 1 章，设计 21 §3"0:00 主角醒来"） */
    readonly autoAccept?: boolean;
    /** 能接取这个任务的对话动作 id（data/Dialogs 选项的 action，dialogAction 事件） */
    readonly acceptActions: readonly string[];
    /** 完成时的经验 */
    readonly xp: number;
    /** 完成时的物品 */
    readonly items: readonly QuestItem[];
}

export type QuestTable = Readonly<Record<string, QuestDef>>;

// ───────────────────────── 任务表 ─────────────────────────

/** 任务表，id 和键相同。顺序就是追踪栏、对话覆盖的优先顺序 */
export const QUESTS: QuestTable = {
    // 主线第 1 章（设计 11 §4、21 §3）：长风原醒来 → 十里亭驿 → 狼群骚扰牧场 → 裂风狼王。
    // 风箭和星核由首领首杀发（3.3、3.6），不在任务奖励里。
    main1: {
        id: "main1", name: "风起长原", kind: "main", area: "长风原", chapter: 1,
        autoAccept: true,
        acceptActions: ["quest.main1.accept"],
        steps: [
            { text: "去山下的十里亭驿", goal: { type: "reach", place: "十里亭" } },
            { text: "和驿丞说说话", goal: { type: "talk", npc: "postmaster" } },
            { text: "找牧场主问问狼群的事", goal: { type: "talk", npc: "rancher", dialog: "rancher_main1" } },
            { text: "赶走骚扰牧场的狼群（狼）", goal: { type: "kill", kind: "wolf", count: 6, guide: ["muge_wolves_a", "muge_wolves_b"] } },
            { text: "去风车岗找狼群的头领", goal: { type: "reach", place: "风车岗" } },
            { text: "打败裂风狼王", goal: { type: "boss", boss: BOSS_GALE_WOLF_KING } },
            { text: "回十里亭驿告诉驿丞", goal: { type: "talk", npc: "postmaster", dialog: "postmaster_main1_done" } },
        ],
        xp: questXp(6, 1.5),
        items: [{ id: "gold", count: 100 }],
    },
    // 主线第 2 章（设计 11 §4）：赤枫丘山火 → 焚枫者。火箭由首领首杀发
    main2: {
        id: "main2", name: "赤枫山火", kind: "main", area: "赤枫丘", chapter: 2,
        acceptActions: ["quest.main2.accept"],
        steps: [
            { text: "去斜阳岭看看火情", goal: { type: "reach", place: "斜阳岭" } },
            { text: "砍掉灌木，清出一条防火带", goal: { type: "use", cause: "chop", from: CELL_BUSH, count: 5 } },
            { text: "去晚枫亭找火源", goal: { type: "reach", place: "晚枫亭" } },
            { text: "打败焚枫者", goal: { type: "boss", boss: BOSS_MAPLE_BURNER } },
            { text: "回枫林村告诉猎户", goal: { type: "talk", npc: "hunter", dialog: "hunter_main2_done" } },
        ],
        xp: questXp(12, 1.5),
        items: [{ id: "gold", count: 200 }],
    },
    // 长风原区域故事"驿站旧事"（设计 11 §5）：古井底要灵视（锁点），女儿在栖霞谷霞隐观（枫林渡），回十里亭报信。
    // 驿丞之女不在本批（S3 需求单 §3），第 3 步先用"到达枫林渡"代替和她交谈
    town1: {
        id: "town1", name: "驿站旧事", kind: "area", area: "长风原",
        acceptActions: ["quest.town1.note"],
        steps: [
            { text: "下到牧歌坪的古井底看看（需要灵视）", goal: { type: "reach", spot: SPOT_MUGE_WELL } },
            { text: "把井底找到的东西拿给驿丞", goal: { type: "talk", npc: "postmaster", dialog: "postmaster_town1_well" } },
            { text: "去栖霞谷的霞隐观打听", goal: { type: "reach", place: "枫林渡" } },
            { text: "回十里亭驿报信", goal: { type: "talk", npc: "postmaster", dialog: "postmaster_town1_end" } },
        ],
        xp: questXp(18, 0.5),
        items: [{ id: "gold", count: 150 }],
    },
    // 赤枫丘区域故事"焚枫者的来历"（设计 11 §5）：灵视看画卷，回村种新枫苗。
    // 树苗随游戏日长大、结枫心果不在本批（没有对应系统），最后一步以"种下"结束
    town2: {
        id: "town2", name: "焚枫者的来历", kind: "area", area: "赤枫丘",
        acceptActions: ["quest.town2.note"],
        steps: [
            { text: "让晚枫亭的焚枫者安息", goal: { type: "boss", boss: BOSS_MAPLE_BURNER } },
            { text: "用灵视看晚枫亭的画卷（需要灵视）", goal: { type: "reach", spot: SPOT_WANFENG_SCROLL } },
            { text: "把画卷里的事告诉守枫老人", goal: { type: "talk", npc: "mapleElder", dialog: "mapleElder_town2_scroll" } },
            { text: "收集橡木，给新枫苗搭护栏", goal: { type: "collect", item: "oak", count: 5 } },
            { text: "回枫林村种下新枫苗", goal: { type: "talk", npc: "mapleElder", dialog: "mapleElder_town2_plant" } },
        ],
        xp: questXp(18, 0.5),
        items: [{ id: "gold", count: 150 }],
    },
};

/** 区域故事每条的步数范围（设计 11 §5：3~5 步），configCheck 用 */
export const AREA_STORY_STEPS_MIN = 3;
export const AREA_STORY_STEPS_MAX = 5;
