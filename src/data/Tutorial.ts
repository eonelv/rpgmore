/**
 * 新手引导的提示表（任务 3.10，设计 21 §3、§4；范围见计划修订 #110 ②）。
 *
 * 一条提示 = id + 触发条件 + 文字 + 级别。级别对应设计 19 §5 的提示规范：
 * - "intro"：开场镜头（没有文字，0:00）
 * - "op"：操作提示（屏幕下方居中；电脑显示按键文字 pc，手机显示 touch 并高亮 button 对应的按钮；做了 action 对应的操作后消失）
 * - "major"：重大（中上横幅，5 秒，点击关闭，排队）
 * - "event"：事件（右上卡片，10 秒，ui/kit/Toast）
 * 触发规则和"只出一次"在 game/quest/Tutorial（TutorialManager）；这里只放数据，不依赖 Laya（实现计划 §2.1）。
 *
 * 3.10 只放 #110 ② 列的项；阶段 4 补上天气（4.2）、钓鱼（4.4）、宝箱、草药、家园、驯马、召唤坐骑（4.11）。
 * 铁匠送弓、风车吊篮、小溪地形、§4 的大多数机制仍然不放。
 * 文字按设计 21 §3 的意思写，尽量一行说完。
 */
import type { TouchButtonId } from "./Input";
import { SKILL_SLOT_LEVELS } from "./Skills";

// ───────────────────────── 数值（设计 21 §3） ─────────────────────────

/** 开场镜头时长（秒，设计 21 §3 0:00"3 秒，可以跳过"） */
export const TUTORIAL_INTRO_SECONDS = 3;
/**
 * 开场镜头看的地方：苍龙岭最高处（雪松坳一带，tools/scene 的地形最高点，出生点北边约 1345 米）。
 * 镜头开始时在主角背向苍龙岭一侧 TUTORIAL_INTRO_BACK 米、离地 TUTORIAL_INTRO_HEIGHT 米，朝雪顶看；
 * 3 秒内位置降到平时的跟随位置、视线从雪顶转回主角（world/CameraRig 的 introPose / startIntro）。
 * 镜头不飞到远处：远处的区块可能还没加载，从主角附近转视线就能看到远山
 */
export const TUTORIAL_INTRO_PEAK = { x: 240, z: -1276 } as const;
export const TUTORIAL_INTRO_BACK = 40;
export const TUTORIAL_INTRO_HEIGHT = 50;
/** 开局多久没移动出"移动"提示（秒，设计 21 §3 0:05"3 秒内没有移动"） */
export const TUTORIAL_IDLE_SECONDS = 3;
/** 移动超过这个距离（米）算"动过了" */
export const TUTORIAL_MOVE_EPS = 0.5;
/** 狼、野猪、精英进入这个距离（米）算"遇到"（设计 21 §3 0:30"狼进入 20 米"；野猪、精英沿用同一个距离） */
export const TUTORIAL_NEAR_RANGE = 20;
/** 生命低于这个比例出"喝药"提示（设计 21 §3 25:00"生命低于 40%"） */
export const TUTORIAL_LOW_HP = 0.4;
/** 离还没激活的风铃石这么近（米）算"靠近"（交互范围是 4 米，提示早一点出，走过去正好按 E） */
export const TUTORIAL_WAYSTONE_RANGE = 8;
/** 条件检查的间隔（秒，帧 dt 累计）。不必每帧查 */
export const TUTORIAL_CHECK_INTERVAL = 0.25;
/** 首杀哪个首领后指向"现在能去的锁点"（设计 21 §3 35:00） */
export const TUTORIAL_REVISIT_BOSS = "galeWolfKing";
/** 首杀后统计的是这项能力带来的锁点（裂风狼王授予风箭，data/Bosses 的 reward） */
export const TUTORIAL_REVISIT_ABILITY = "wind";

// ───────────────────────── 表 ─────────────────────────

/**
 * 触发条件：
 * - newGame：新存档开局（只给开场镜头）
 * - idle：开局 TUTORIAL_IDLE_SECONDS 秒没移动（开局就动过的直接算学会，不出提示）
 * - wolfNear / boarNear / eliteNear：TUTORIAL_NEAR_RANGE 米内有活着的狼 / 野猪 / 精英
 * - telegraph：场上出现了预警圈
 * - enterTown：进入聚落范围
 * - nearWaystone：靠近还没激活的风铃石
 * - gearGained：第一次拿到装备（itemGained 的 id 是装备模板）
 * - levelUp：升级（minLevel：升到这一级或更高时才出）
 * - spotSeen：第一次看见锁点（SpotSight.onSeen，组装根转 notify）
 * - placeLit：第一次点亮小地名（PlaceDiscovery.onLit；出生点开局点亮不调 onLit，所以不算）
 * - lowHp：生命低于 TUTORIAL_LOW_HP
 * - enterLair：进入首领巢穴（开战）
 * - revisit：首杀 TUTORIAL_REVISIT_BOSS
 * - death：第一次死亡
 * - weatherChanged：第一次天气变化（任务 4.2；组装根在 WeatherState.onWeatherChanged 的 prev 不为 null 时转 notify）
 * - nearWater：第一次站在能钓鱼的水边（任务 4.4；组装根把 game/world/Fishing 的 onNearWater 转 notify。
 *   onNearWater 只在"不能钓 → 能钓"时报：站在可走格、2 米内有水格、这里有鱼（阶段 4 是长风原、赤枫丘）、不在战斗中、面板没开）
 * - nearChest / nearHerb：交互范围内有能打开的普通宝箱 / 能采的草药（任务 4.11；查询 TutorialOptions.resourceNear，
 *   组装根接 game/world/Resources.nearestInteractable 的 kind；稀有素材点不算）
 * - enterHome：进入家园圈（家园开放后；查询 TutorialOptions.atHome）
 * - stableBuilt：马厩建成（4.11；组装根在 Home.onBuilt 的 id 为 stable 时转 notify）
 * - tamed：驯服成功（4.11；组装根在 Taming.onTamed 时转 notify）
 */
export type TutorialTrigger =
    | "newGame" | "idle" | "wolfNear" | "boarNear" | "eliteNear" | "telegraph" | "enterTown" | "nearWaystone"
    | "gearGained" | "levelUp" | "spotSeen" | "placeLit" | "lowHp" | "enterLair" | "revisit" | "death" | "weatherChanged"
    | "nearWater" | "nearChest" | "nearHerb" | "enterHome" | "stableBuilt" | "tamed";

/** 提示级别（见文件头） */
export type TutorialLevel = "intro" | "op" | "major" | "event";

export interface TutorialDef {
    /** 存档里记的 id，不要改名 */
    readonly id: string;
    readonly trigger: TutorialTrigger;
    readonly level: TutorialLevel;
    /** 电脑上的文字（带按键） */
    readonly pc: string;
    /** 手机上的文字；null = 手机上没有对应的操作，不出（照样记为已触发） */
    readonly touch: string | null;
    /** 手机上高亮的按钮；null = 不高亮（摇杆、没有按钮的操作） */
    readonly button: TouchButtonId | null;
    /** 做了这个操作后操作提示消失（TutorialManager.action 收到的名字，和 core/InputMap 的动作名一致；"move" = 移动） */
    readonly action: string | null;
    /** 基础提示：旧存档没有 "tutorial" 键、但等级 > 1 或已有任务进度时直接记为已触发（见 game/quest/Tutorial） */
    readonly basic?: boolean;
    /** levelUp：升到这一级或更高时才出 */
    readonly minLevel?: number;
    /** 触发前玩家已经做过 action 对应的操作（例如狼来之前已经射过箭）：不出，照样记为已触发 */
    readonly skipIfKnown?: boolean;
}

/** 提示表（顺序 = 同一次检查里多条同时满足时的先后） */
export const TUTORIALS: readonly TutorialDef[] = [
    // 0:00 开场镜头：从远处的苍龙岭方向拉回主角（world/CameraRig 的 startIntro）
    { id: "intro", trigger: "newGame", level: "intro", pc: "", touch: "", button: null, action: null, basic: true },
    // 0:05 移动
    { id: "move", trigger: "idle", level: "op", pc: "WASD 移动，右键点地面自动走过去", touch: "按住屏幕左侧拖动摇杆移动",
        button: null, action: "move", basic: true },
    // 0:30 普攻（自动瞄准）
    { id: "attack", trigger: "wolfNear", level: "op", pc: "按 J 或鼠标左键射箭，会自动瞄准最近的敌人", touch: "点攻击键射箭，会自动瞄准最近的敌人",
        button: "attack", action: "attack", basic: true, skipIfKnown: true },
    // 2:00 预警圈 → 翻滚
    { id: "dodge", trigger: "telegraph", level: "op", pc: "地上出现红圈：按空格翻滚躲开", touch: "地上出现红圈：点翻滚躲开",
        button: "dodge", action: "dodge", skipIfKnown: true },
    // 3:00 进入聚落：任务、对话、任务追踪
    { id: "talk", trigger: "enterTown", level: "op", pc: "靠近头顶有感叹号的人按 E 交谈，右边的任务栏写着当前目标",
        touch: "靠近头顶有感叹号的人点交谈，右边的任务栏写着当前目标", button: "chop", action: "interact" },
    // 3:30 风铃石
    { id: "waystone", trigger: "nearWaystone", level: "op", pc: "按 E 激活风铃石：以后在大地图（M）上点它就能传送回来",
        touch: "点交谈键激活风铃石：以后在大地图上点它就能传送回来", button: "chop", action: "interact" },
    // 4:00 装备、背包（铁匠送弓阶段 3 没有，改成第一次拿到装备）
    { id: "gear", trigger: "gearGained", level: "op", pc: "拿到了装备：按 I 打开背包换上", touch: "拿到了装备：点背包换上",
        button: "bag", action: "bag" },
    // 5:00 野猪 → 蓄力
    { id: "charge", trigger: "boarNear", level: "op", pc: "野猪皮厚：按住 K 蓄力，满蓄松开伤害更高", touch: "野猪皮厚：按住攻击键蓄力，满蓄松开伤害更高",
        button: "attack", action: "charge", skipIfKnown: true },
    // 8:00 第一次升级 → 属性面板
    { id: "levelUp", trigger: "levelUp", level: "op", pc: "升级了：按 C 打开角色面板看属性", touch: "升级了：点角色看属性",
        button: "character", action: "character", minLevel: 2 },
    // §4 技能：5 级开放第 2 个技能槽
    { id: "skill2", trigger: "levelUp", level: "op", pc: "第 2 个技能开放了：按 2 释放", touch: "第 2 个技能开放了：点技2 释放",
        button: "skill2", action: "skill2", minLevel: SKILL_SLOT_LEVELS[1] },
    // 12:00 看见锁点 → 灰色问号
    { id: "lockSpot", trigger: "spotSeen", level: "event", pc: "远处有一处现在去不了的地方，地图上记成灰色问号；拿到对应能力后会变金色",
        touch: "远处有一处现在去不了的地方，地图上记成灰色问号；拿到对应能力后会变金色", button: null, action: null },
    // 15:00 第一次点亮小地名
    { id: "placeLit", trigger: "placeLit", level: "event", pc: "到了新的地方：小地名点亮，获得探索经验，大地图上这一块不再是迷雾",
        touch: "到了新的地方：小地名点亮，获得探索经验，大地图上这一块不再是迷雾", button: null, action: null },
    // 20:00 精英
    { id: "elite", trigger: "eliteNear", level: "event", pc: "精英怪：个头大、带词缀，更强，掉落也更好",
        touch: "精英怪：个头大、带词缀，更强，掉落也更好", button: null, action: null },
    // 25:00 喝药
    { id: "potion", trigger: "lowHp", level: "op", pc: "生命不多了：按 F 喝药", touch: "生命不多了：点药", button: "potion", action: "potion" },
    // 30:00 首领
    { id: "boss", trigger: "enterLair", level: "event", pc: "首领战：血条上的刻度是换阶段的地方，看到红圈就翻滚",
        touch: "首领战：血条上的刻度是换阶段的地方，看到红圈就翻滚", button: null, action: null },
    // 35:00 风箭 → 回访（文字由 revisitText 按锁点数量和名字生成，pc / touch 是没有可去的锁点时的兜底）
    { id: "revisit", trigger: "revisit", level: "major", pc: "有新的地方可以去了", touch: "有新的地方可以去了", button: null, action: null },
    // 35:00 元素切换（手机高亮右下角的元素键）
    { id: "element", trigger: "revisit", level: "op", pc: "按 Q 切换到风箭，射风车能放下吊篮", touch: "点元素键切换到风箭，射风车能放下吊篮",
        button: "element", action: "element", skipIfKnown: true },
    // §4 死亡
    { id: "death", trigger: "death", level: "event", pc: "掉落的金币留在倒下的地方，10 分钟内回去就能拾回",
        touch: "掉落的金币留在倒下的地方，10 分钟内回去就能拾回", button: null, action: null },
    // 第一次站在能钓鱼的水边（任务 4.4，设计 10 §2.1、§8：手机单键完成，高亮交互按钮）。排在 weather 前面（weather2.test 要求 weather 在最后）
    { id: "fish", trigger: "nearWater", level: "op", pc: "水边可以钓鱼：按 E 抛竿，上钩时再按 E，之后按住收线、松开放线，让指针留在绿区",
        touch: "水边可以钓鱼：点交互键抛竿，上钩时再点，之后按住收线、松开放线，让指针留在绿区", button: "chop", action: "interact" },
    // 10:00 第一个普通宝箱、草药（任务 4.11，设计 21 §3"交互、采集"；靠近 = 进入交互范围，正好按 E）
    { id: "chest", trigger: "nearChest", level: "op", pc: "宝箱：按 E 打开", touch: "宝箱：点交互键打开", button: "chop", action: "interact" },
    { id: "herb", trigger: "nearHerb", level: "op", pc: "草药：按 E 采集，清晨和雨天采得更多；车前草能在家园营火做草药汤",
        touch: "草药：点交互键采集，清晨和雨天采得更多；车前草能在家园营火做草药汤", button: "chop", action: "interact" },
    // 45:00 进入家园：营火休息跳时间、建筑（任务 4.11，设计 21 §3、13 §3）
    { id: "home", trigger: "enterHome", level: "op",
        pc: "这是你的家园：靠近营火按 E，在面板里选休息（跳过时间、补满药瓶），素材够了可以盖仓库、工坊、马厩",
        touch: "这是你的家园：靠近营火点交互键，在面板里选休息（跳过时间、补满药瓶），素材够了可以盖仓库、工坊、马厩", button: "chop", action: "interact" },
    // 50:00 马厩 1 级后 → 驯马（任务 4.11，设计 21 §3、06 §2）
    { id: "tame", trigger: "stableBuilt", level: "event", pc: "马厩建好了：去牧歌坪找野马，靠近按 E 跳上去，长按提示的方向键（W/A/S/D 或方向键，一直按住）保持平衡就能驯服",
        touch: "马厩建好了：去牧歌坪找野马，靠近点交互键跳上去，摇杆一直推向提示的方向保持平衡就能驯服", button: null, action: null },
    // 驯服后：召唤 / 下马（设计 06 §3：X 键，手机坐骑键）
    { id: "mount", trigger: "tamed", level: "op", pc: "有马了：按 X 下马，之后再按 X 召唤；骑着按住 Shift 冲刺",
        touch: "有马了：点坐骑下马，之后再点坐骑召唤", button: "mount", action: "mount" },
    // 60:00 第一次天气变化（任务 4.2，设计 21 §3；每次换天气的具体影响由组装根另出 Toast，data/Weather 的 weatherChangeText）
    { id: "weather", trigger: "weatherChanged", level: "event",
        pc: "天气变了：天气会改变元素伤害，例如下雨时火伤降低、雷伤提高；聚落里的观天石能看接下来的天气",
        touch: "天气变了：天气会改变元素伤害，例如下雨时火伤降低、雷伤提高；聚落里的观天石能看接下来的天气", button: null, action: null },
];

/** 按 id 查提示；没有返回 undefined */
export function tutorialDef(id: string): TutorialDef | undefined {
    for (const d of TUTORIALS) if (d.id === id) return d;
    return undefined;
}

/** 回访提示里锁点的叫法（锁点 id → 名字，tools/scene/layout311 的 LOCK_LAYOUT）。不在表里的叫"地图上的金色问号" */
export const REVISIT_SPOT_NAMES: Readonly<Record<string, string>> = {
    changfeng_windmillTop: "风车顶的宝箱",
};

/** 不在 REVISIT_SPOT_NAMES 里的锁点的叫法 */
export const REVISIT_SPOT_FALLBACK = "地图上的金色问号";

/**
 * 首杀后的重大横幅文字（设计 21 §3 35:00："有 1 处地方现在可以去了"：风车顶的宝箱）。
 * count = 这项能力让多少个还没到过的锁点变成能去；name = 最近那个的叫法。count ≤ 0 时 null（不出）
 */
export function revisitText(count: number, name: string): string | null {
    if (!(count > 0)) return null;
    return `有 ${count} 处地方现在可以去了：${count > 1 ? "最近的是" : ""}${name}`;
}
