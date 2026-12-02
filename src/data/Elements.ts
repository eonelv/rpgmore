/**
 * 元素表、元素反应表、怪物元素抗性（任务 3.4）。
 * 来源：设计/04-技能天赋与元素.md §2.1（元素箭）、§2.2（元素反应）、§2.3（怪物抗性）；设计/02-角色成长与数值.md §4（元素系数）；
 * 设计/09-怪物与首领.md §3（各怪物的亲和、弱点，填在 data/Units.ts）。
 *
 * 阶段 3 只有风和火，反应只有"火 + 风 = 火旋"一种；阶段 5（任务 5.3）补上冰、雷和全部 6 种反应。
 *
 * 规则（逻辑在 game/combat/Status.ts）：
 * - 每次命中叠 1 层，满蓄命中叠 3 层，最多 3 层；4 秒没有被同元素命中刷新，层数清零
 * - 叠满 3 层进入叠满状态（风蚀 / 焚身），叠满状态有自己的计时，和层数的 4 秒互不影响
 * - 目标身上已有一种元素的层数（≥ 1 层）时，被另一种元素命中触发反应，两种元素的状态（层数、叠满状态、燃烧）都被消耗，
 *   这一箭的元素不再叠层
 * - 元素系数 = (1 + 元素精通加成) × 抗性倍数（亲和 0.5、弱点 1.3、其他 1）。设计 04 §2.1 写成"1 + 精通 + 天气 − 抗性"的加法，
 *   派工单（3.4）定为乘法，和 game/combat/Damage.ts 已有的 elementMul 一致；天气加成在阶段 4（设计 07）再加
 * - 风蚀的"受到伤害 +15%"算作增伤（设计 02 §4 的"增伤合计"，相加），对这只怪受到的所有伤害生效（箭、燃烧、火旋）
 *
 * 阶段 5（任务 5.3，设计 04 §2.1–§2.2）：
 * - 冰：命中减速 20%、3 秒；叠满 3 层进入冻结（定身 1.5 秒）；首领不冻结，改为减速 60%、同样 1.5 秒；同一目标 8 秒内只能冻一次
 * - 雷：15% 概率弹射到 2 个目标、各 60% 伤害（随机数由调用方注入，本文件不掷）；叠满进入感电，每 1 秒对 6 米内敌人放电 50% 攻击，4 秒
 * - 反应 6 种：融化（本次伤害 ×2）、火旋（移动的火焰旋风，4 秒、每秒 80% 攻击、带燃烧）、爆燃（4 米爆炸 250% 攻击）、
 *   碎冰（本次伤害 ×1.8；被冻结的目标立刻解冻，再受 150% 额外伤害）、霜风（6 米内减速 40%、3 秒并叠 1 层冰）、
 *   雷云（5 秒内每秒落雷 60% 攻击；雷暴天 10 秒，是否雷暴由调用方传入）
 * - 环境元素：水里的目标带"湿"（雷伤 +30%、火伤 −50%）、雪地的目标带"冰"（按冰的层数算，能触发反应）。
 *   环境来源由调用方判断后调 game/combat/Status 的入口，本文件只放数值
 * - 环境反应：雷箭射中水面，5 米内导电（data 只放半径和倍率，结算在 game/combat/Status）
 *
 * 纯数据和纯函数，不依赖 Laya（实现计划 §2.1）。
 */
import { RGB } from "../core/Types";

/** 元素 id。5.3 起四种元素都有数据 */
export type ElementId = "none" | "wind" | "fire" | "ice" | "thunder";

/** 无元素 */
export const NO_ELEMENT: ElementId = "none";

// ───────────────────────── 叠层（设计 04 §2.1） ─────────────────────────

/** 层数上限（层），叠到这么多进入叠满状态 */
export const ELEMENT_STACK_MAX = 3;
/** 层数多久不刷新就消失（秒） */
export const ELEMENT_STACK_DECAY = 4;
/** 普通命中叠几层（普攻、0.3–1.0 秒的蓄力、技能） */
export const ELEMENT_STACKS_PER_HIT = 1;
/** 满蓄命中（含完美射击）叠几层 */
export const ELEMENT_STACKS_FULL_CHARGE = 3;

/**
 * 怪物眼睛表示元素层数的亮度（表现数值，game/actors/Monster 用）：
 * 亮度 = EYE_BRIGHT_BASE + EYE_BRIGHT_PER_STACK × min(ELEMENT_STACK_MAX, level)，乘到元素色上再截到 1。
 * 当前：1 层 0.7、2 层 1.0、3 层 1.3（截到 1）
 */
export const EYE_BRIGHT_BASE = 0.4;
export const EYE_BRIGHT_PER_STACK = 0.3;

// ───────────────────────── 抗性（设计 04 §2.3） ─────────────────────────

/** 亲和元素的伤害倍数：抗性 50% */
export const AFFINITY_MUL = 0.5;
/** 弱点元素的伤害倍数：抗性 −30%，即多受 30% */
export const WEAKNESS_MUL = 1.3;

/** 怪物的元素抗性（data/Units.ts 的 UnitDef 结构上满足） */
export interface ElementResist {
    /** 亲和元素（抗性 50%）；没有为 undefined */
    readonly affinity?: ElementId;
    /** 弱点元素（多受 30%）；没有为 undefined */
    readonly weakness?: ElementId;
}

// ───────────────────────── 元素表 ─────────────────────────

/** 燃烧（火的命中附加，设计 04 §2.1"每秒 20% 攻击，3 秒"） */
export interface BurnDef {
    /** 每跳伤害 = 攻击 × 这个倍率（按元素伤害算元素系数，不暴击、不浮动） */
    tickMul: number;
    /** 两跳之间的间隔（秒） */
    interval: number;
    /** 持续时间（秒）；再次被火命中时重新计时，跳伤的节奏不重置 */
    duration: number;
}

/**
 * 叠满状态（叠满 3 层时进入）。
 * 各元素的效果不同，用 kind 区分（5.3）：
 * - erode：受到的伤害增加（风蚀）
 * - burnBoost：燃烧伤害翻倍并扩散（焚身）
 * - freeze：定身（冻结）；首领改为减速（设计 04 §2.1"首领为减速 60%"）
 * - discharge：周期对周围敌人放电（感电）
 */
export interface FullStateDef {
    /** 状态 id（DEBUG 读数和日志用） */
    id: "windErode" | "inferno" | "frozen" | "charged";
    /** 显示名 */
    name: string;
    /** 效果种类 */
    kind: "erode" | "burnBoost" | "freeze" | "discharge";
    /** 持续时间（秒）。叠满后每次同元素命中重新计时 */
    duration: number;
    /** erode：受到的伤害增加（比例，算进增伤合计）；其他种类为 0 */
    damageTakenBonus: number;
    /** burnBoost：燃烧伤害倍数；其他种类为 1 */
    burnMul: number;
    /** burnBoost：进入叠满状态的那一刻，把燃烧扩散给多远内的其他怪物（米）；0 = 不扩散 */
    spreadRadius: number;
    /** burnBoost：一次扩散最多给几只（离得近的优先）；防止怪堆里一次点燃太多 */
    spreadMax: number;
    /** freeze：定身时长（秒，和 duration 相同）；discharge：两跳之间的间隔（秒） */
    interval: number;
    /** freeze：首领减速比例（0.6 = 减速 60%，移速乘 0.4）；discharge：每跳伤害 = 攻击 × 这个倍率 */
    effectMul: number;
    /** freeze：同一目标两次冻结之间的最短间隔（秒）；discharge：放电半径（米） */
    effectRange: number;
}

/** 命中附加的减速（冰，设计 04 §2.1"减速 20%，3 秒"） */
export interface SlowDef {
    /** 减速比例（0.2 = 移速乘 0.8） */
    mul: number;
    /** 持续时间（秒）；再次被同元素命中时重新计时 */
    duration: number;
}

/** 一种元素 */
export interface ElementDef {
    id: ElementId;
    /** 显示名 */
    name: string;
    /** 箭的颜色（乘到箭的贴图和顶点色上，1 = 原色）。设计 04 §7：风青白、火橙红、冰淡蓝、雷紫白 */
    arrowTint: RGB;
    /** 怪物身上状态的提示色（眼睛变色，叠层越多越接近这个颜色） */
    lookColor: RGB;
    /** 这种元素造成的普通档伤害数字的颜色（"#rrggbb"）；null = 用档位的默认颜色 */
    textColor: string | null;
    /** 命中附加：额外击退（米），加在命中反馈的击退距离上 */
    knockbackBonus: number;
    /** 命中附加：燃烧；null = 无 */
    burn: BurnDef | null;
    /** 命中附加：减速；null = 无 */
    slow: SlowDef | null;
    /** 叠满状态；null = 无 */
    full: FullStateDef | null;
    /** 命中附加：弹射概率（0 = 不弹射）。雷 15%（设计 04 §2.1） */
    chainChance: number;
    /** 弹射到几个目标 */
    chainTargets: number;
    /** 每个弹射目标受到的伤害 = 这一箭伤害 × 这个倍率 */
    chainMul: number;
    /** 弹射的搜索半径（米）。设计没写，5.3 定为 8 米（比感电的 6 米稍远，弹射是"找附近的目标"） */
    chainRadius: number;
}

/** 叠满状态里各元素共用的缺省字段（不用的效果填 0 或 1，结算时只读 kind 对应的字段） */
const NO_SPREAD = { interval: 0, effectMul: 0, effectRange: 0 };

/**
 * 元素表（设计 04 §2.1）。
 * - 焚身的持续时间设计没写，定为和燃烧相同的 3 秒（叠满那一箭同时刷新燃烧，两者一起结束，"燃烧 ×2"不会只剩半截）
 * - 焚身扩散一次最多 4 只（设计没写上限，3.4 定）
 * - 雷弹射的搜索半径设计没写，5.3 定为 8 米
 * - 冰、雷的箭色按设计 04 §7：冰淡蓝、雷紫白
 */
export const ELEMENTS: Readonly<Partial<Record<ElementId, ElementDef>>> = {
    none: {
        id: "none", name: "无", arrowTint: [1, 1, 1], lookColor: [1, 1, 1], textColor: null,
        knockbackBonus: 0, burn: null, slow: null, full: null,
        chainChance: 0, chainTargets: 0, chainMul: 0, chainRadius: 0,
    },
    wind: {
        id: "wind", name: "风", arrowTint: [0.7, 1, 0.95], lookColor: [0.45, 1, 0.85], textColor: "#a8f5e8",
        // 击退 +1 米
        knockbackBonus: 1,
        burn: null, slow: null,
        // 风蚀：受到伤害 +15%，5 秒
        full: { id: "windErode", name: "风蚀", kind: "erode", duration: 5, damageTakenBonus: 0.15, burnMul: 1, spreadRadius: 0, spreadMax: 0, ...NO_SPREAD },
        chainChance: 0, chainTargets: 0, chainMul: 0, chainRadius: 0,
    },
    fire: {
        id: "fire", name: "火", arrowTint: [1, 0.5, 0.25], lookColor: [1, 0.4, 0.08], textColor: "#ff9b3d",
        knockbackBonus: 0,
        // 燃烧：每秒 20% 攻击，3 秒
        burn: { tickMul: 0.2, interval: 1, duration: 3 },
        slow: null,
        // 焚身：燃烧伤害 ×2，并向 4 米内扩散
        full: { id: "inferno", name: "焚身", kind: "burnBoost", duration: 3, damageTakenBonus: 0, burnMul: 2, spreadRadius: 4, spreadMax: 4, ...NO_SPREAD },
        chainChance: 0, chainTargets: 0, chainMul: 0, chainRadius: 0,
    },
    ice: {
        id: "ice", name: "冰", arrowTint: [0.65, 0.85, 1], lookColor: [0.55, 0.8, 1], textColor: "#9fd4ff",
        knockbackBonus: 0, burn: null,
        // 减速 20%，3 秒
        slow: { mul: 0.2, duration: 3 },
        // 冻结：定身 1.5 秒；首领改为减速 60%；同一目标 8 秒内只能冻一次
        full: { id: "frozen", name: "冻结", kind: "freeze", duration: 1.5, damageTakenBonus: 0, burnMul: 1, spreadRadius: 0, spreadMax: 0, interval: 1.5, effectMul: 0.6, effectRange: 8 },
        chainChance: 0, chainTargets: 0, chainMul: 0, chainRadius: 0,
    },
    thunder: {
        id: "thunder", name: "雷", arrowTint: [0.85, 0.7, 1], lookColor: [0.75, 0.45, 1], textColor: "#d9b3ff",
        knockbackBonus: 0, burn: null, slow: null,
        // 感电：每 1 秒对 6 米内敌人放电 50% 攻击，4 秒
        full: { id: "charged", name: "感电", kind: "discharge", duration: 4, damageTakenBonus: 0, burnMul: 1, spreadRadius: 0, spreadMax: 0, interval: 1, effectMul: 0.5, effectRange: 6 },
        // 15% 概率弹射 2 个目标，各 60% 伤害；搜索半径 8 米（5.3 定）
        chainChance: 0.15, chainTargets: 2, chainMul: 0.6, chainRadius: 8,
    },
};

/**
 * Q 键切换的顺序（无 → 风 → 火 → 无）。
 * 冰、雷已经有数据，但还没放进这个顺序：阶段 3 的测试断言"冰即使在解锁集合里也跳过"
 * （当时冰没有数据）。首杀解锁由 5.9 接线，接线时把冰、雷加到火的后面，并改那条断言。
 * 测试和 DEBUG 要直接用冰、雷时，给 PlayerCombat.unlocked 放进对应 id，再把顺序补上
 */
export const ELEMENT_CYCLE: readonly ElementId[] = ["none", "wind", "fire"];

/**
 * 默认已解锁的元素：阶段 3 先全部解锁（风、火），方便测试和验收。
 * 正式规则是首领首杀解锁（风 = 长风原首领、火 = 赤枫丘首领，任务 3.6；冰 = 明月湖首领、雷 = 苍龙岭首领，任务 5.9），
 * 由规划者在接线时改成按存档注入。5.3 不改这里：冰、雷默认不解锁，测试需要时自己注入
 */
export const DEFAULT_UNLOCKED_ELEMENTS: ReadonlySet<string> = new Set<string>(["wind", "fire"]);

// ───────────────────────── 反应（设计 04 §2.2） ─────────────────────────

/**
 * 反应的效果种类（5.3，设计 04 §2.2 六种各不相同）：
 * - amplify：放大本次命中的伤害（融化 ×2、碎冰 ×1.8），没有范围伤害
 * - area：在目标位置造成一次范围伤害（爆燃）
 * - vortex：生成移动的范围伤害体，持续若干秒、每秒一跳（火旋）
 * - cloud：目标头顶的周期落雷，持续若干秒（雷云；雷暴天持续时间更长）
 * - slow：范围内所有敌人减速并叠层（霜风）
 * - shatter：放大本次伤害，且被冻结的目标立刻解冻并再受一次额外伤害（碎冰）
 */
export type ReactionKind = "amplify" | "area" | "vortex" | "cloud" | "slow" | "shatter";

/** 一种元素反应 */
export interface ReactionDef {
    id: "melt" | "firestorm" | "detonate" | "shatter" | "frostwind" | "thundercloud";
    /** 显示名 */
    name: string;
    /** 参与反应的两种元素（不分先后） */
    elements: readonly [ElementId, ElementId];
    /** 效果种类 */
    kind: ReactionKind;
    /** 范围半径（米）：area、vortex、slow 用；0 = 没有范围 */
    radius: number;
    /** 伤害倍率（比例）：area 是一次范围伤害，vortex、cloud 是每跳，shatter 是解冻的额外伤害；amplify 不用 */
    damageMul: number;
    /** 伤害的元素（抗性、伤害数字颜色） */
    damageElement: ElementId;
    /** 被范围伤害打中的怪物附加燃烧（燃烧数值取 damageElement 的 burn） */
    burn: boolean;
    /** amplify、shatter：本次命中伤害的倍数（融化 2、碎冰 1.8）；其他种类为 1 */
    hitMul: number;
    /** vortex、cloud：持续秒数；slow：减速持续秒数 */
    duration: number;
    /** vortex、cloud：两跳之间的间隔（秒） */
    interval: number;
    /** cloud：雷暴天的持续秒数（设计 04 §2.2"雷暴天变为 10 秒"）；其他种类为 0 */
    stormDuration: number;
    /** vortex：向前移动的速度（米/秒）。设计没写，5.3 定为 4 米/秒（4 秒走 16 米，和箭的飞行速度同量级） */
    moveSpeed: number;
    /** slow：减速比例（0.4 = 移速乘 0.6） */
    slowMul: number;
    /** slow：给范围内每个目标叠几层（霜风叠 1 层冰） */
    stacks: number;
    /** slow：叠的元素 */
    stackElement: ElementId;
}

/** 反应表。6 种反应全部按设计 04 §2.2 的原文，数值不折算 */
export const REACTIONS: readonly ReactionDef[] = [
    // 火 + 冰：融化，本次伤害 ×2
    {
        id: "melt", name: "融化", elements: ["fire", "ice"], kind: "amplify",
        radius: 0, damageMul: 0, damageElement: "fire", burn: false, hitMul: 2,
        duration: 0, interval: 0, stormDuration: 0, moveSpeed: 0, slowMul: 0, stacks: 0, stackElement: "none",
    },
    // 火 + 风：火旋。5.3 起按设计原文做成移动的火焰旋风：4 秒、每秒 80% 攻击、带燃烧、向前移动。
    // 阶段 3 简化成一次 160% 的范围伤害（见文件头旧注释），5.3 替换为真正的旋风
    {
        id: "firestorm", name: "火旋", elements: ["fire", "wind"], kind: "vortex",
        radius: 3, damageMul: 0.8, damageElement: "fire", burn: true, hitMul: 1,
        duration: 4, interval: 1, stormDuration: 0, moveSpeed: 4, slowMul: 0, stacks: 0, stackElement: "none",
    },
    // 火 + 雷：爆燃，4 米爆炸，250% 攻击
    {
        id: "detonate", name: "爆燃", elements: ["fire", "thunder"], kind: "area",
        radius: 4, damageMul: 2.5, damageElement: "fire", burn: false, hitMul: 1,
        duration: 0, interval: 0, stormDuration: 0, moveSpeed: 0, slowMul: 0, stacks: 0, stackElement: "none",
    },
    // 冰 + 雷：碎冰，本次伤害 ×1.8；被冻结的目标立刻解冻，再受 150% 额外伤害
    {
        id: "shatter", name: "碎冰", elements: ["ice", "thunder"], kind: "shatter",
        radius: 0, damageMul: 1.5, damageElement: "ice", burn: false, hitMul: 1.8,
        duration: 0, interval: 0, stormDuration: 0, moveSpeed: 0, slowMul: 0, stacks: 0, stackElement: "none",
    },
    // 冰 + 风：霜风，6 米内所有敌人减速 40%、3 秒，并叠 1 层冰
    {
        id: "frostwind", name: "霜风", elements: ["ice", "wind"], kind: "slow",
        radius: 6, damageMul: 0, damageElement: "ice", burn: false, hitMul: 1,
        duration: 3, interval: 0, stormDuration: 0, moveSpeed: 0, slowMul: 0.4, stacks: 1, stackElement: "ice",
    },
    // 雷 + 风：雷云，5 秒内每秒落雷 60% 攻击；雷暴天持续 10 秒
    {
        id: "thundercloud", name: "雷云", elements: ["thunder", "wind"], kind: "cloud",
        radius: 0, damageMul: 0.6, damageElement: "thunder", burn: false, hitMul: 1,
        duration: 5, interval: 1, stormDuration: 10, moveSpeed: 0, slowMul: 0, stacks: 0, stackElement: "none",
    },
];

// ───────────────────────── 环境元素（设计 04 §2.2） ─────────────────────────

/**
 * 环境提供的元素状态（设计 04 §2.2"环境也提供元素"）。
 * 环境来源（站在水里、雪地上、燃烧的灌木里）由调用方判断，调 game/combat/Status 的入口时带上这里的 id。
 * - wet：水里的目标带"湿"。不是元素层数（不触发反应、不占层数），只改伤害系数：雷伤 +30%、火伤 −50%
 * - snow：雪地里的目标带"冰"，按冰的层数算（能触发反应），层数和刷新规则同元素箭
 * - bush：燃烧的灌木里的目标带"火"，同 snow
 */
export type EnvElementId = "wet" | "snow" | "bush";

/** 一种环境元素 */
export interface EnvElementDef {
    id: EnvElementId;
    /** 显示名 */
    name: string;
    /** 对应的元素；"none" 表示不叠层（湿） */
    element: ElementId;
    /** 进入环境时叠几层（雪地、燃烧的灌木叠 1 层） */
    stacks: number;
    /** 离开环境后状态还保留多久（秒）。设计没写，5.3 定为 0：离开立刻失去（湿是系数不是层数，离开即失效） */
    linger: number;
    /** 伤害系数修正：键是受到伤害的元素，值是加成比例（0.3 = +30%，−0.5 = −50%），加进增伤合计 */
    damageMod: Readonly<Partial<Record<ElementId, number>>>;
}

export const ENV_ELEMENTS: Readonly<Record<EnvElementId, EnvElementDef>> = {
    // 湿：雷伤 +30%、火伤 −50%（设计 04 §2.2）
    wet: { id: "wet", name: "湿", element: "none", stacks: 0, linger: 0, damageMod: { thunder: 0.3, fire: -0.5 } },
    // 雪地：视为带冰
    snow: { id: "snow", name: "雪地", element: "ice", stacks: 1, linger: 0, damageMod: {} },
    // 燃烧的灌木：视为带火
    bush: { id: "bush", name: "燃烧灌木", element: "fire", stacks: 1, linger: 0, damageMod: {} },
};

// ───────────────────────── 环境反应（设计 04 §2.2） ─────────────────────────

/**
 * 雷箭射中水面的导电（设计 04 §2.2"雷箭射中水面，在 5 米内导电"）。
 * 设计没写伤害，5.3 定为和雷弹射相同的 60% 攻击（导电和弹射都是"雷扩散到旁边的目标"，取同一档）。
 * 火箭射中干枯灌木的燃烧是地形效果（格子改动 + 持续伤害），走 05 §4.8 的格子接口，不在元素系统里
 */
export const WATER_CONDUCT = {
    /** 导电半径（米） */
    radius: 5,
    /** 范围内每个目标受到的伤害 = 攻击 × 这个倍率（按雷算元素系数，不暴击、不浮动） */
    damageMul: 0.6,
    /** 伤害的元素 */
    element: "thunder" as ElementId,
};

// ───────────────────────── 函数 ─────────────────────────

/** 按 id 取元素定义；没有数据的元素（未知字符串）返回 null */
export function elementDef(id: string | undefined): ElementDef | null {
    if (!id) return null;
    return (ELEMENTS as Readonly<Record<string, ElementDef | undefined>>)[id] ?? null;
}

/** 是不是元素伤害（不是 none、不为空） */
export function isElemental(id: string | undefined): boolean {
    return !!id && id !== NO_ELEMENT;
}

/** 环境元素定义；不认识的 id 返回 null */
export function envElementDef(id: string): EnvElementDef | null {
    return (ENV_ELEMENTS as Readonly<Record<string, EnvElementDef | undefined>>)[id] ?? null;
}

/** 两种元素的反应（不分先后）；没有反应或相同元素返回 null */
export function reactionOf(a: string, b: string): ReactionDef | null {
    if (a === b) return null;
    for (const r of REACTIONS) {
        const [x, y] = r.elements;
        if ((x === a && y === b) || (x === b && y === a)) return r;
    }
    return null;
}

/** 抗性倍数：亲和 0.5、弱点 1.3、其他（含无元素、没有抗性数据）1 */
export function resistMul(res: ElementResist | null | undefined, element: string | undefined): number {
    if (!res || !isElemental(element)) return 1;
    if (res.affinity === element) return AFFINITY_MUL;
    if (res.weakness === element) return WEAKNESS_MUL;
    return 1;
}

/** 命中附加的额外击退（米）：风 1，其他 0 */
export function knockbackBonus(element: string | undefined): number {
    const d = elementDef(element);
    return d ? d.knockbackBonus : 0;
}

/** 这一箭叠几层：满蓄（含完美射击，ShotInfo.heavy）3 层，其余 1 层 */
export function stacksForShot(heavy: boolean): number {
    return heavy ? ELEMENT_STACKS_FULL_CHARGE : ELEMENT_STACKS_PER_HIT;
}

/** 元素能不能用：无元素一直能用，其余要在 unlocked 里，且有数据 */
export function elementUsable(id: string, unlocked: ReadonlySet<string>): boolean {
    if (id === NO_ELEMENT) return true;
    return unlocked.has(id) && elementDef(id) !== null;
}

/**
 * Q 键切换：按 ELEMENT_CYCLE 的顺序找下一个能用的元素（跳过未解锁的），转一圈回到无元素。
 * current 不在顺序里（或已经不能用）时从头找
 */
export function nextElement(current: string, unlocked: ReadonlySet<string>): ElementId {
    const order = ELEMENT_CYCLE;
    // 不在顺序里时 i = -1，从第 0 个开始找
    const i = order.indexOf(current as ElementId);
    for (let k = 1; k <= order.length; k++) {
        const id = order[(i + k) % order.length];
        if (elementUsable(id, unlocked)) return id;
    }
    return NO_ELEMENT;
}
