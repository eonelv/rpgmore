/**
 * 当前建议表（"除任务外该去哪、干什么"）：任务栏下面常驻一行显示优先级最高的一条，说明面板"当前建议"页列出全部。
 *
 * 一条建议 = id + 文字 + 条件（全部满足才算适用）+ 目标（和追踪任务重复时不出）。
 * - 表的顺序就是优先级：排在前面的先显示。
 * - 条件是声明式的（AdviceCond），由 game/quest/Advice 的 adviceApplies 按注入的查询判断；这里只放数据，不依赖 Laya。
 * - 文字里的 {n} 换成数量（目前只有 openSpots 用：金色问号的个数）。
 * - targets：这条建议指向的东西（"spot:锁点 id"、"place:小地名"、"npc:NPC id"）。当前追踪的任务步骤指向同一个东西时不出，
 *   免得任务栏和建议行说同一件事（game/quest/Advice 的 trackedTargets）。
 * - fallback：兜底，只有别的建议都不适用时才出。
 *
 * 优先级的理由：
 * 1. 背包里有更好的装备：按一下就能做完，做完就消失；
 * 2. 主线接续：第 1 章做完、第 2 章没接时，玩家最容易不知道下一步；
 * 3. 家园、马厩、驯马：第 1 章之后的主要成长；
 * 4. 拿到元素箭以后能开的具体锁点；
 * 5. 金色问号总数（比上面的具体锁点笼统）；
 * 6. 兜底：探索迷雾。
 */
import type { AbilityId } from "./Abilities";
import type { HomeBuildingId } from "./Home";

/**
 * 条件（not = true 时取反）：
 * - ability：有这项能力（Abilities.has）
 * - reached：到过这个锁点（LockSpots.hasReached）
 * - homeOpen：家园已开放（Home.isOpen）
 * - built：这些建筑里至少一座等级 > 0（Home.level）
 * - boss：打败过这个首领（BossRecords.defeated）
 * - mount：有这匹坐骑（Mount.has）
 * - quest：任务状态是 status（QuestManager.status："none" 未接、"active" 进行中、"done" 完成）
 * - betterGear：背包里有比身上好的装备
 * - openSpots：地图上金色问号（看见了、能去、还没到过）至少 min 个
 */
export type AdviceCond =
    | { readonly type: "ability"; readonly id: AbilityId; readonly not?: boolean }
    | { readonly type: "reached"; readonly id: string; readonly not?: boolean }
    | { readonly type: "homeOpen"; readonly not?: boolean }
    | { readonly type: "built"; readonly ids: readonly HomeBuildingId[]; readonly not?: boolean }
    | { readonly type: "boss"; readonly id: string; readonly not?: boolean }
    | { readonly type: "mount"; readonly id: string; readonly not?: boolean }
    | { readonly type: "quest"; readonly id: string; readonly status: "none" | "active" | "done"; readonly not?: boolean }
    | { readonly type: "betterGear"; readonly not?: boolean }
    | { readonly type: "openSpots"; readonly min: number; readonly not?: boolean };

export interface AdviceDef {
    /** 唯一 id（测试、DEBUG 用；不存档） */
    readonly id: string;
    /** 电脑上的文字 */
    readonly text: string;
    /** 手机上的文字；不写时和电脑相同（只有提到按键的才要写） */
    readonly touchText?: string;
    readonly when: readonly AdviceCond[];
    readonly targets?: readonly string[];
    readonly fallback?: boolean;
}

/** 风车顶的宝箱（风箭射风车放下吊篮） */
export const ADVICE_SPOT_WINDMILL_TOP = "changfeng_windmillTop";
/** 金叶岗的灌木迷宫、望乡坡的灌木洞（火箭烧开灌木） */
export const ADVICE_SPOT_BUSH_MAZE = "chifeng_bushMaze";
export const ADVICE_SPOT_BUSH_HOLLOW = "changfeng_bushHollow";
/** 驯马要先打败的首领、马的 id（和 data/Mounts 的 HORSE 一致，tools/test/advice.test.ts 核对） */
export const ADVICE_HORSE_BOSS = "galeWolfKing";
export const ADVICE_HORSE_ID = "horse";
/** 营火以外、"建了没有"要看的建筑 */
const BUILDINGS_BESIDES_CAMPFIRE: readonly HomeBuildingId[] = ["storage", "workshop", "stable", "potionRack", "house"];

/** 建议表（顺序 = 优先级，见文件头） */
export const ADVICE: readonly AdviceDef[] = [
    {
        id: "betterGear", text: "背包里有更好的装备：按 I 打开背包换上", touchText: "背包里有更好的装备：点背包换上",
        when: [{ type: "betterGear" }],
    },
    {
        id: "main2", text: "去赤枫丘的枫林村，找猎户或巡山人",
        when: [{ type: "quest", id: "main1", status: "done" }, { type: "quest", id: "main2", status: "none" }],
        targets: ["npc:hunter", "npc:ranger"],
    },
    {
        id: "homeBuild", text: "家园开放了：去望乡坡（家园）建仓库、工坊、马厩",
        when: [{ type: "homeOpen" }, { type: "built", ids: BUILDINGS_BESIDES_CAMPFIRE, not: true }],
        targets: ["place:望乡坡"],
    },
    {
        id: "tameHorse", text: "马厩建好了：去牧歌坪驯野马",
        when: [
            { type: "boss", id: ADVICE_HORSE_BOSS }, { type: "built", ids: ["stable"] },
            { type: "mount", id: ADVICE_HORSE_ID, not: true },
        ],
        targets: ["place:牧歌坪"],
    },
    {
        id: "buildStable", text: "想骑马：先在家园建马厩",
        when: [
            { type: "boss", id: ADVICE_HORSE_BOSS }, { type: "homeOpen" }, { type: "built", ids: ["stable"], not: true },
            { type: "mount", id: ADVICE_HORSE_ID, not: true },
        ],
        targets: ["place:望乡坡"],
    },
    {
        id: "windmill", text: "有风箭了：去风车岗射风车，放下风车顶的宝箱",
        when: [{ type: "ability", id: "wind" }, { type: "reached", id: ADVICE_SPOT_WINDMILL_TOP, not: true }],
        targets: [`spot:${ADVICE_SPOT_WINDMILL_TOP}`],
    },
    {
        id: "bushMaze", text: "有火箭了：去金叶岗烧开灌木迷宫",
        when: [{ type: "ability", id: "fire" }, { type: "reached", id: ADVICE_SPOT_BUSH_MAZE, not: true }],
        targets: [`spot:${ADVICE_SPOT_BUSH_MAZE}`],
    },
    {
        id: "bushHollow", text: "有火箭了：去望乡坡烧开灌木洞",
        when: [{ type: "ability", id: "fire" }, { type: "reached", id: ADVICE_SPOT_BUSH_HOLLOW, not: true }],
        targets: [`spot:${ADVICE_SPOT_BUSH_HOLLOW}`],
    },
    {
        id: "openSpots", text: "有 {n} 处金色问号可以去了，打开大地图（M）看看", touchText: "有 {n} 处金色问号可以去了，留意小地图上的金色问号",
        when: [{ type: "openSpots", min: 1 }],
    },
    {
        id: "explore", text: "去没去过的地方看看，小地图上灰色的是迷雾",
        when: [], fallback: true,
    },
];
