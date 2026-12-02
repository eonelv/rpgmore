/**
 * 天赋表（设计 04 §4.1、§4.2）。三系 × 5 层 × 3 个天赋。
 *
 * - 第 1~4 层每个天赋最多 3 点，第 5 层每个天赋 1 点（TIER5 = 5）。
 * - 第 N 层需要本系已投入 5 × (N − 1) 点才能点（见 game/combat/Talents.ts）。
 * - 10 级起每级 1 点，境界每 10 级再给 1 点（见 talentPoints）。
 * - 数值（每点效果 perPoint）都放这里，不在逻辑里写死。单位见各天赋 unit 字段。
 * - 开放条件：箭术系开局开放；元素系在镜中客首杀后、游侠系在古藤之母首杀后开放（计划修订 #113）。
 *   首领 id 用字符串常量（Bosses.ts 暂未录入这两个首领，见 docs/进度/5.5.md）。
 *
 * 纯数据，不依赖 Laya（实现计划 §2.1）。不用 Math.random。
 */

/** 系 id */
export type TalentTreeId = "archery" | "element" | "ranger";

/** 层内上限：第 1~4 层每天赋 3 点，第 5 层 1 点 */
export const MAX_PER_TALENT_T14 = 3;
export const MAX_PER_TALENT_T5 = 1;
/** 共 5 层 */
export const TIER_COUNT = 5;
/** 每层天赋数 */
export const SLOT_COUNT = 3;
/** 第 N 层门槛 = PER_TIER_GATE × (N − 1) */
export const PER_TIER_GATE = 5;
/** 天赋点起算等级：到这个等级给第 1 点 */
export const TALENT_START_LEVEL = 10;
/** 境界每多少级给 1 点 */
export const REALM_PER_POINT = 10;
/** 游侠·居高：比目标高出超过这么多米才生效（设计 04 §4.2"比目标高 4 米以上"） */
export const HIGH_GROUND_MIN_HEIGHT = 4;

/** 开放条件：null = 开局开放；否则是"这个首领首杀后开放"的首领 id */
export const TREE_UNLOCK: Readonly<Record<TalentTreeId, string | null>> = {
    archery: null,
    element: "mirrorGuest",
    ranger: "vineMother",
};

/** 一个天赋的定义 */
export interface TalentDef {
    /** 系内唯一（配合 tree），用于存档和事件日志可读性；存档实际按 tree+tier+slot 定位 */
    readonly id: string;
    readonly name: string;
    /** 每点效果数值（含义由 unit 决定；纯展示/结算用） */
    readonly perPoint: number;
    /** perPoint 的单位，面板展示用 */
    readonly unit: "pct" | "flat" | "sec" | "meter" | "stack";
    /** 说明（面板文字，含"/点"口径） */
    readonly desc: string;
    /**
     * 效果是否已接线（false → 面板标"（未生效）"）。
     * 需要 5.1 移动状态机、5.3 元素战斗循环、坐骑、采集等后续任务提供数值的，先置 false。
     */
    readonly wired: boolean;
}

/** 一层：3 个天赋（slot 0~2） */
export type TalentTier = readonly [TalentDef, TalentDef, TalentDef];

/** 一个系：5 层 */
export interface TalentTreeDef {
    readonly id: TalentTreeId;
    readonly name: string;
    readonly tiers: readonly [TalentTier, TalentTier, TalentTier, TalentTier, TalentTier];
}

/** 箭术系（设计 04 §4.2）：普攻、蓄力、暴击 */
const ARCHERY: TalentTreeDef = {
    id: "archery", name: "箭术",
    tiers: [
        [
            { id: "sharpEye", name: "锐目", perPoint: 0.02, unit: "pct", desc: "暴击率 +2%/点", wired: true },
            { id: "quickString", name: "快弦", perPoint: 0.03, unit: "pct", desc: "普攻攻速 +3%/点", wired: false },
            { id: "steadyHand", name: "稳手", perPoint: 0.1, unit: "sec", desc: "蓄力时间 −0.1 秒/点", wired: false },
        ],
        [
            { id: "heavyArrow", name: "重箭", perPoint: 0.1, unit: "pct", desc: "满蓄伤害 +10%/点", wired: false },
            { id: "pierce", name: "透甲", perPoint: 0.05, unit: "pct", desc: "穿透后伤害不衰减（1 点生效，2~3 点每点再 +5%）", wired: false },
            { id: "mentalCalc", name: "心算", perPoint: 0.08, unit: "pct", desc: "暴击伤害 +8%/点", wired: true },
        ],
        [
            { id: "recover", name: "回气", perPoint: 1, unit: "flat", desc: "暴击时回 1 灵息/点", wired: false },
            { id: "pursuit", name: "追击", perPoint: 0.06, unit: "pct", desc: "对生命低于 30% 的目标伤害 +6%/点", wired: false },
            { id: "longbow", name: "长弓", perPoint: 3, unit: "meter", desc: "射程 +3 米/点", wired: false },
        ],
        [
            { id: "focus", name: "专注", perPoint: 0.01, unit: "pct", desc: "连续命中同一目标每次 +1%/点（上限 10 层）", wired: false },
            { id: "weakpoint", name: "弱点", perPoint: 0.1, unit: "pct", desc: "命中背后时伤害 +10%/点", wired: false },
            { id: "quickDraw", name: "快放", perPoint: 0.1, unit: "pct", desc: "完美射击后 2 秒内攻速 +10%/点", wired: false },
        ],
        [
            { id: "oneThought", name: "一念", perPoint: 1.5, unit: "pct", desc: "完美射击窗口 0.15→0.3 秒，完美射击伤害 ×1.5", wired: false },
            { id: "chain", name: "连环", perPoint: 0.5, unit: "pct", desc: "完美射击后下一次蓄力时间减半", wired: false },
            { id: "sunder", name: "破甲", perPoint: 0.15, unit: "pct", desc: "满蓄命中使目标受伤 +15%，持续 5 秒", wired: false },
        ],
    ],
};

/** 元素系（设计 04 §4.2）：元素状态、反应、天气 */
const ELEMENT: TalentTreeDef = {
    id: "element", name: "元素",
    tiers: [
        [
            { id: "research", name: "精研", perPoint: 30, unit: "flat", desc: "元素精通 +30/点", wired: true },
            { id: "persist", name: "持久", perPoint: 0.1, unit: "pct", desc: "元素状态时长 +10%/点", wired: false },
            { id: "fastStack", name: "速叠", perPoint: 0.1, unit: "pct", desc: "每点 10% 概率命中时多叠 1 层", wired: false },
        ],
        [
            { id: "reaction", name: "反应", perPoint: 0.15, unit: "pct", desc: "反应伤害 +15%/点", wired: false },
            { id: "gust", name: "疾风", perPoint: 0.05, unit: "pct", desc: "风蚀增伤 +5%/点", wired: false },
            { id: "ember", name: "余烬", perPoint: 0.15, unit: "pct", desc: "燃烧伤害 +15%/点", wired: false },
        ],
        [
            { id: "sense", name: "感应", perPoint: 0.33, unit: "pct", desc: "环境元素（水、雪、燃烧）效果 +33%/点", wired: false },
            { id: "iceHeart", name: "冰心", perPoint: 0.2, unit: "sec", desc: "冻结时间 +0.2 秒/点", wired: false },
            { id: "thunderRoar", name: "雷鸣", perPoint: 0.05, unit: "pct", desc: "雷弹射概率 +5%/点", wired: false },
        ],
        [
            { id: "fireMastery", name: "火焰专精", perPoint: 0.08, unit: "pct", desc: "火伤 +8%/点", wired: false },
            { id: "iceMastery", name: "冰霜专精", perPoint: 0.08, unit: "pct", desc: "冰伤 +8%/点", wired: false },
            { id: "thunderMastery", name: "雷霆专精", perPoint: 0.08, unit: "pct", desc: "雷伤 +8%/点", wired: false },
        ],
        [
            { id: "oneness", name: "天人合一", perPoint: 2, unit: "pct", desc: "天气加成翻倍（雷暴雷伤 +100%）", wired: false },
            { id: "resonance", name: "元素共鸣", perPoint: 0.2, unit: "pct", desc: "每次反应后 3 秒内全部元素伤害 +20%", wired: false },
            { id: "windChild", name: "风之子", perPoint: 0.25, unit: "pct", desc: "风伤 +25%，风蚀可以对首领叠满", wired: false },
        ],
    ],
};

/** 游侠系（设计 04 §4.2）：灵息、移动、生存、地形。多数效果依赖 5.1 移动状态机，先置 wired=false */
const RANGER: TalentTreeDef = {
    id: "ranger", name: "游侠",
    tiers: [
        [
            { id: "longBreath", name: "长息", perPoint: 10, unit: "flat", desc: "灵息上限 +10/点", wired: false },
            { id: "nimble", name: "灵动", perPoint: 1, unit: "meter", desc: "翻滚距离 +1 米/点", wired: false },
            { id: "stride", name: "健步", perPoint: 0.03, unit: "pct", desc: "移速 +3%/点", wired: false },
        ],
        [
            { id: "foresee", name: "预判", perPoint: 0.05, unit: "sec", desc: "极限闪避窗口 +0.05 秒/点", wired: false },
            { id: "swimmer", name: "水性", perPoint: 0.1, unit: "pct", desc: "游泳灵息 −10%/点", wired: false },
            { id: "rockGrip", name: "岩手", perPoint: 0.1, unit: "pct", desc: "攀爬灵息 −10%/点", wired: false },
        ],
        [
            { id: "dash", name: "疾行", perPoint: 0.07, unit: "pct", desc: "游泳和攀爬速度 +7%/点", wired: false },
            { id: "mountedShot", name: "骑射", perPoint: 0.1, unit: "pct", desc: "骑乘攻击惩罚 −10%/点（3 点完全取消）", wired: false },
            { id: "gatherer", name: "采集者", perPoint: 0.1, unit: "pct", desc: "采集量 +10%/点", wired: false },
        ],
        [
            { id: "highGround", name: "居高", perPoint: 0.07, unit: "pct", desc: "比目标高 4 米以上时伤害 +7%/点", wired: false },
            { id: "wild", name: "野性", perPoint: 0.05, unit: "pct", desc: "在林中、雪地、沙地、水中时伤害 +5%/点", wired: false },
            { id: "deftHand", name: "快手", perPoint: 5, unit: "flat", desc: "翻滚灵息 −5/点", wired: false },
        ],
        [
            { id: "rideWind", name: "御风", perPoint: 3, unit: "pct", desc: "滑翔中可以射击，滑翔落地对 6 米内造成 300% 伤害", wired: false },
            { id: "hawk", name: "鹰隼", perPoint: 0.5, unit: "pct", desc: "滑翔距离 +50%", wired: false },
            { id: "tireless", name: "不倦", perPoint: 3, unit: "sec", desc: "灵息耗尽后 3 秒内不受溺水和滑落影响（冷却 30 秒）", wired: false },
        ],
    ],
};

/** 三系，顺序 = 面板页签顺序、开放顺序 */
export const TALENT_TREES: readonly TalentTreeDef[] = [ARCHERY, ELEMENT, RANGER];

/** 按 id 取系（找不到返回 null） */
export function talentTree(tree: TalentTreeId | string): TalentTreeDef | null {
    for (const t of TALENT_TREES) if (t.id === tree) return t;
    return null;
}

/** 取一个天赋定义（越界返回 null）。tier 1~5，slot 0~2 */
export function talentDef(tree: TalentTreeId | string, tier: number, slot: number): TalentDef | null {
    const t = talentTree(tree);
    if (!t) return null;
    if (!(tier >= 1 && tier <= TIER_COUNT) || !(slot >= 0 && slot < SLOT_COUNT)) return null;
    return t.tiers[tier - 1][slot];
}

/** 这一层每个天赋的点数上限（第 5 层 1 点，其余 3 点） */
export function maxPerTalent(tier: number): number {
    return tier >= TIER_COUNT ? MAX_PER_TALENT_T5 : MAX_PER_TALENT_T14;
}

/**
 * 当前等级 + 境界给的总天赋点（设计 04 §4.1）。
 * 10 级起每级 1 点：max(0, level−9)；境界每 10 级再 1 点：floor(realm/10)。
 * 60 级 = 51 点，境界 200 = +20，总计 71 点。
 */
export function talentPoints(level: number, realm: number = 0): number {
    const lv = Math.floor(isFinite(level) ? level : 0);
    const rm = Math.floor(isFinite(realm) ? realm : 0);
    const fromLevel = Math.max(0, lv - (TALENT_START_LEVEL - 1));
    const fromRealm = Math.max(0, Math.floor(rm / REALM_PER_POINT));
    return fromLevel + fromRealm;
}



