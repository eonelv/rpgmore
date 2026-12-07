/**
 * 任务表（任务 3.8）。来源：设计/11-任务与剧情.md §3（任务类型、§3.1 目标类型）、§4（主线第 1、2 章）、§5（区域故事）；
 * 设计/08-区域设计.md §4、§5（长风原、赤枫丘的小地名、首领、锁点）；设计/21-新手引导.md §3（第 1 章流程）；
 * 设计/02-角色成长与数值.md §6.2（任务经验）。
 *
 * 5.15 追加：主线第 3–6 章、明月湖/迷雾林/栖霞谷/苍龙岭的区域故事、三个跨区域委托
 * （设计 11 §4、§5、§6；设计 08 §6–§9）。"授予能力"用 QuestDef.ability 表达，见该字段的注释。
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

/**
 * 阶段 5 的四个首领 id（5.15 定，5.9 的 data/Bosses 追加时按这个名字核对，不要改名）：
 * 湖心岛"寒潭蛟"、千年树"古藤之母"、听泉潭"镜中客"、断云崖"雷翼苍鹏"（设计 08 §6–§9、09 §5.2）。
 */
export const BOSS_COLD_POOL_DRAGON = "coldPoolDragon";
export const BOSS_VINE_MOTHER = "vineMother";
export const BOSS_MIRROR_GUEST = "mirrorGuest";
export const BOSS_THUNDER_ROC = "thunderRoc";

/** 锁点 id（3.3 的 LockSpotPoint 定稿后核对）：牧歌坪古井底（灵门，设计 08 §4）、晚枫亭的灵视画卷（设计 08 §5） */
export const SPOT_MUGE_WELL = "changfeng_mugeWell";
export const SPOT_WANFENG_SCROLL = "chifeng_wanfengScroll";

/**
 * 阶段 5 的锁点 id（5.15 定，5.18 摆放 LockSpotPoint 时按这个名字核对，不要改名）：
 * 湖底沉船（灵视 + 游泳，设计 08 §6）、萤火洞深处的灵门（灵视，设计 08 §7）、
 * 道观藏经阁密室（灵视 + 火箭点灯，设计 08 §8）、半山腰的灵视云梯（灵视，设计 08 §9）。
 */
export const SPOT_LAKE_WRECK = "mingyue_lakeWreck";
export const SPOT_FIREFLY_GATE = "miwu_fireflyGate";
export const SPOT_SCRIPTURE_ROOM = "qixia_scriptureRoom";
export const SPOT_CLOUD_LADDER = "canglong_cloudLadder";

/** 格子编号（world/WorldConfig 的 Cell；data/ 不能 import world/，写字面量，同 data/World 的 CELL_ACTIONS） */
const CELL_BUSH = 7;
const CELL_VINE_WALL = 13;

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
    /**
     * 完成时授予的世界能力（data/Abilities 的 AbilityId，设计 05 §2）。
     * 5.15 追加：渔夫的任务"湖底的网"授予游泳、摘星峰老人的任务授予滑翔（设计 08 §6、§9，设计 11 §4 第 3、6 章）。
     * 冰箭、攀爬、灵视、雷箭是首领首杀的奖励（设计 08"首领奖励"，由 5.9 的首领表发），不走这个字段。
     * 本任务只填表：谁来消费见 docs/进度/5.15.md 集成说明，5.15 不改 Game.ts。
     */
    readonly ability?: string;
    /**
     * 完成时给出的配方 id（data/Recipes 的键）。5.15 追加：龙脊驿老裁缝在雷翼苍鹏之后给出御寒裘配方
     * （设计 08 §9"首领后变化"）。配方本身不在配方表里（见 docs/进度/4.6.md），这里先记约定好的 id，
     * 谁来消费见 docs/进度/5.15.md 集成说明。
     */
    readonly recipe?: string;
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
    // ── 5.15 追加：主线第 3–6 章（设计 11 §4）、四个区域故事（设计 11 §5）、三个跨区域委托（设计 11 §6） ──
    // 坐标设计文档没给，reach 用小地名（HOME_PLACES 的原文）；锁点、首领 id 见上面的常量，5.9、5.18 核对。
    // 冰箭、攀爬、灵视、雷箭是首领首杀的奖励（设计 08"首领奖励"），不放进任务奖励；游泳、滑翔走 ability 字段。

    // 主线第 3 章前半（设计 11 §4"明月湖渔村，学游泳"、设计 08 §6"渔歌渡渔夫的任务'湖底的网'（教游泳）"）：
    // 这一步完成就授予游泳，不打首领。后半见 main3b
    main3: {
        id: "main3", name: "湖底的网", kind: "main", area: "明月湖", chapter: 3,
        acceptActions: ["quest.main3.accept"],
        steps: [
            { text: "去芦花滩把渔夫的网捞上来", goal: { type: "reach", place: "芦花滩" } },
            { text: "把网交还给渔歌渡的渔夫", goal: { type: "talk", npc: "fisherman", dialog: "fisherman_main3_net" } },
        ],
        xp: questXp(10, 1.5),
        items: [{ id: "gold", count: 150 }],
        ability: "swim",
    },
    // 主线第 3 章后半（设计 11 §4"→ 寒潭蛟"，结束时得到冰箭）：冰箭由寒潭蛟首杀发（5.9），不在任务奖励里
    main3b: {
        id: "main3b", name: "湖心寒潭", kind: "main", area: "明月湖", chapter: 3,
        acceptActions: ["quest.main3b.accept"],
        steps: [
            { text: "游到湖心岛", goal: { type: "reach", place: "湖心岛" } },
            { text: "打败寒潭蛟", goal: { type: "boss", boss: BOSS_COLD_POOL_DRAGON } },
            { text: "回渔歌渡告诉渔夫", goal: { type: "talk", npc: "fisherman", dialog: "fisherman_main3_done" } },
        ],
        xp: questXp(16, 1.5),
        items: [{ id: "gold", count: 250 }],
    },
    // 主线第 4 章（设计 11 §4"迷雾林守林人 → 古藤之母"，结束时得到攀爬）：攀爬由古藤之母首杀发（5.9）
    main4: {
        id: "main4", name: "雾锁千年", kind: "main", area: "迷雾林", chapter: 4,
        acceptActions: ["quest.main4.accept"],
        steps: [
            { text: "去千年树看看", goal: { type: "reach", place: "千年树" } },
            // UseGoal 只能限定改动前后的格子，不能限定位置：限定 from = 藤蔓墙，烧灌木不算；在哪片林子烧都算（见进度/5.15.md）
            { text: "用火箭烧掉千年树前的藤蔓墙", goal: { type: "use", cause: "burn", from: CELL_VINE_WALL, count: 1 } },
            { text: "打败古藤之母", goal: { type: "boss", boss: BOSS_VINE_MOTHER } },
            { text: "回守林人小屋告诉守林人", goal: { type: "talk", npc: "warden", dialog: "warden_main4_done" } },
        ],
        xp: questXp(20, 1.5),
        items: [{ id: "gold", count: 300 }],
    },
    // 主线第 5 章（设计 11 §4"栖霞谷霞隐观 → 镜中客"，结束时得到灵视）：灵视由镜中客首杀发（5.9）。
    // 镜中客首杀后霞隐观开放元素系天赋（计划修订 #113，data/Talents 的 TREE_UNLOCK.element = "mirrorGuest"），
    // 道士在 warden 之后的对话里提供传授和重置，见 taoist_main5_done
    main5: {
        id: "main5", name: "镜中问道", kind: "main", area: "栖霞谷", chapter: 5,
        acceptActions: ["quest.main5.accept"],
        steps: [
            { text: "去听泉潭", goal: { type: "reach", place: "听泉潭" } },
            { text: "打败镜中客", goal: { type: "boss", boss: BOSS_MIRROR_GUEST } },
            { text: "回霞隐观告诉道士", goal: { type: "talk", npc: "taoist", dialog: "taoist_main5_done" } },
        ],
        xp: questXp(24, 1.5),
        items: [{ id: "gold", count: 350 }],
    },
    // 主线第 6 章前半（设计 11 §4"苍龙岭登顶"、设计 08 §9"登上摘星峰，峰顶的老人给'滑翔斗篷'"）：
    // 登顶就授予滑翔，不打首领。后半见 main6b
    main6: {
        id: "main6", name: "登摘星峰", kind: "main", area: "苍龙岭", chapter: 6,
        acceptActions: ["quest.main6.accept"],
        steps: [
            { text: "登上摘星峰", goal: { type: "reach", place: "摘星峰" } },
            { text: "找峰顶的老人", goal: { type: "talk", npc: "peakElder", dialog: "peakElder_main6_cloak" } },
        ],
        xp: questXp(20, 1.5),
        items: [{ id: "gold", count: 200 }],
        ability: "glide",
    },
    // 主线第 6 章后半（设计 11 §4"→ 雷翼苍鹏"，结束时得到雷箭）：雷箭由雷翼苍鹏首杀发（5.9）
    main6b: {
        id: "main6b", name: "断云雷翼", kind: "main", area: "苍龙岭", chapter: 6,
        acceptActions: ["quest.main6b.accept"],
        steps: [
            { text: "去断云崖", goal: { type: "reach", place: "断云崖" } },
            { text: "打败雷翼苍鹏", goal: { type: "boss", boss: BOSS_THUNDER_ROC } },
            { text: "回龙脊驿告诉摘星峰老人", goal: { type: "talk", npc: "peakElder", dialog: "peakElder_main6_done" } },
        ],
        xp: questXp(28, 1.5),
        items: [{ id: "gold", count: 400 }],
    },

    // 明月湖区域故事"沉船的主人"（设计 11 §5）：湖底沉船要灵视 + 游泳（设计 08 §6 锁点表），遗物是一张海图
    town3: {
        id: "town3", name: "沉船的主人", kind: "area", area: "明月湖",
        acceptActions: ["quest.town3.note"],
        steps: [
            { text: "下到湖底沉船（需要灵视和游泳）", goal: { type: "reach", spot: SPOT_LAKE_WRECK } },
            { text: "把沉船里的东西拿给渔歌渡的船工", goal: { type: "talk", npc: "boatman", dialog: "boatman_town3_wreck" } },
            { text: "再去望月台看看夜里的湖面", goal: { type: "reach", place: "望月台" } },
            { text: "回渔歌渡把看到的告诉船工", goal: { type: "talk", npc: "boatman" } },
        ],
        xp: questXp(16, 0.5),
        items: [{ id: "gold", count: 200 }],
    },
    // 迷雾林区域故事"守林人的誓言"（设计 11 §5）：萤火洞深处有林灵的心，灵门要灵视（设计 08 §7 锁点表）
    town4: {
        id: "town4", name: "守林人的誓言", kind: "area", area: "迷雾林",
        acceptActions: ["quest.town4.note"],
        steps: [
            { text: "进萤火洞深处的灵门（需要灵视）", goal: { type: "reach", spot: SPOT_FIREFLY_GATE } },
            { text: "把看到的告诉守林人", goal: { type: "talk", npc: "warden", dialog: "warden_town4_heart" } },
            { text: "回千年树下点一盏萤火", goal: { type: "reach", place: "千年树" } },
            { text: "回守林人小屋复命", goal: { type: "talk", npc: "warden" } },
        ],
        xp: questXp(20, 0.5),
        items: [{ id: "gold", count: 200 }],
    },
    // 栖霞谷区域故事"霞隐观主"（设计 11 §5）：观主是镜中客的本体，藏经阁手记要灵视 + 火箭点灯（设计 08 §8 锁点表）
    town5: {
        id: "town5", name: "霞隐观主", kind: "area", area: "栖霞谷",
        acceptActions: ["quest.town5.note"],
        steps: [
            { text: "点燃藏经阁的灯台，读观主的手记（需要灵视和火箭）", goal: { type: "reach", spot: SPOT_SCRIPTURE_ROOM } },
            { text: "把手记里的事告诉道士", goal: { type: "talk", npc: "taoist", dialog: "taoist_town5_note" } },
            { text: "再去听泉潭看看镜子", goal: { type: "reach", place: "听泉潭" } },
            { text: "回霞隐观告诉道士", goal: { type: "talk", npc: "taoist" } },
        ],
        xp: questXp(24, 0.5),
        items: [{ id: "gold", count: 250 }],
    },
    // 苍龙岭区域故事"苍鹏与守山人"（设计 11 §5）：守山老人就是摘星峰顶给滑翔斗篷的人，云梯要灵视（设计 08 §9 锁点表）
    town6: {
        id: "town6", name: "苍鹏与守山人", kind: "area", area: "苍龙岭",
        acceptActions: ["quest.town6.note"],
        steps: [
            { text: "走上半山腰的灵视云梯（需要灵视）", goal: { type: "reach", spot: SPOT_CLOUD_LADDER } },
            { text: "把云梯上看到的告诉摘星峰老人", goal: { type: "talk", npc: "peakElder", dialog: "peakElder_town6_end" } },
            { text: "去断云崖再看那只鹏一眼", goal: { type: "reach", place: "断云崖" } },
            { text: "回龙脊驿告诉摘星峰老人", goal: { type: "talk", npc: "peakElder" } },
        ],
        xp: questXp(28, 0.5),
        items: [{ id: "gold", count: 250 }],
    },

    // 跨区域委托（设计 11 §6"每个聚落有 2~3 个委托"）。阶段 5 只有设计点名的三条，其余等后续阶段。
    // 现有 QuestKind 没有"委托"（只有 main、area），这三条按区域故事的 kind 填，差异见 docs/进度/5.15.md。
    // 明月湖船工：海图先存在他那儿，等能出海再造船（设计 08 §6"开启渡海的剧情前半段"、设计 11 §5"引出渡海"）
    cross3: {
        id: "cross3", name: "渡海的船", kind: "area", area: "明月湖",
        acceptActions: ["quest.cross3.note"],
        steps: [
            { text: "等船工把船造好", goal: { type: "talk", npc: "boatman" } },
            { text: "去望月台看看夜里的湖面", goal: { type: "reach", place: "望月台" } },
            { text: "回渔歌渡告诉船工", goal: { type: "talk", npc: "boatman", dialog: "boatman_cross" } },
        ],
        xp: questXp(16, 0.5),
        items: [{ id: "gold", count: 100 }],
    },
    // 龙脊驿老裁缝：雷翼苍鹏之后给出御寒裘配方（设计 08 §9"首领后变化"）。配方 id 见 recipe 字段
    cross6: {
        id: "cross6", name: "御寒的方子", kind: "area", area: "苍龙岭",
        acceptActions: ["quest.cross6.note"],
        steps: [
            { text: "让断云崖的雷翼苍鹏歇下", goal: { type: "boss", boss: BOSS_THUNDER_ROC } },
            { text: "回龙脊驿找老裁缝要方子", goal: { type: "talk", npc: "tailor", dialog: "tailor_cross6_recipe" } },
            { text: "去雪松坳打雪狼，凑雪狼皮", goal: { type: "reach", place: "雪松坳" } },
        ],
        xp: questXp(28, 0.5),
        items: [{ id: "gold", count: 150 }],
        recipe: "coldCoat",
    },
    // 龙脊驿厨子想要明月湖的银鱼（设计 11 §6 的例子：新区域 → 旧区域采集 → 回新区域）。
    // 5.15 时银鱼只在 data/Fish 的 FISH_STAGE5，不进素材表，collect 目标用不了它；
    // 这一步用"凑盘缠"的金币代替，奖励是金币（对话文案同步为"盘缠"），差异见 docs/进度/5.15.md。
    // 5.18 银鱼已并进 FISH 和素材表，可以改回 collect silverfish ×2，但这里还没改，见 docs/进度/5.18.md"湖心岛改设计和鱼表"
    cross6b: {
        id: "cross6b", name: "明月湖的银鱼", kind: "area", area: "苍龙岭",
        acceptActions: ["quest.cross6b.note"],
        steps: [
            { text: "去明月湖钓两条银鱼", goal: { type: "reach", place: "渔歌渡" } },
            { text: "凑齐路上的花销", goal: { type: "collect", item: "gold", count: 50 } },
            { text: "把银鱼带回龙脊驿给厨子", goal: { type: "talk", npc: "cookLongji", dialog: "cookLongji_cross6b_done" } },
        ],
        xp: questXp(20, 0.5),
        items: [{ id: "gold", count: 100 }],
    },
};

/** 区域故事每条的步数范围（设计 11 §5：3~5 步），configCheck 用 */
export const AREA_STORY_STEPS_MIN = 3;
export const AREA_STORY_STEPS_MAX = 5;
