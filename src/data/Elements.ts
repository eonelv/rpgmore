/**
 * 元素表、元素反应表、怪物元素抗性（任务 3.4）。
 * 来源：设计/04-技能天赋与元素.md §2.1（元素箭）、§2.2（元素反应）、§2.3（怪物抗性）；设计/02-角色成长与数值.md §4（元素系数）；
 * 设计/09-怪物与首领.md §3（各怪物的亲和、弱点，填在 data/Units.ts）。
 *
 * 阶段 3 只有风和火（冰、雷在类型里预留，数据留到阶段 5），所以反应只有"火 + 风 = 火旋"一种。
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
 * 纯数据和纯函数，不依赖 Laya（实现计划 §2.1）。
 */
import { RGB } from "../core/Types";

/** 元素 id。ice、thunder 只在类型里预留（阶段 5），ELEMENTS 里还没有它们的数据 */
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

/** 叠满状态（叠满 3 层时进入） */
export interface FullStateDef {
    /** 状态 id（DEBUG 读数和日志用） */
    id: "windErode" | "inferno";
    /** 显示名 */
    name: string;
    /** 持续时间（秒）。叠满后每次同元素命中重新计时 */
    duration: number;
    /** 受到的伤害增加（比例，算进增伤合计）；0 = 无 */
    damageTakenBonus: number;
    /** 燃烧伤害倍数；1 = 不变 */
    burnMul: number;
    /** 进入叠满状态的那一刻，把燃烧扩散给多远内的其他怪物（米）；0 = 不扩散 */
    spreadRadius: number;
    /** 一次扩散最多给几只（离得近的优先）；防止怪堆里一次点燃太多 */
    spreadMax: number;
}

/** 一种元素 */
export interface ElementDef {
    id: ElementId;
    /** 显示名 */
    name: string;
    /** 箭的颜色（乘到箭的贴图和顶点色上，1 = 原色）。设计 04 §7：风青白、火橙红 */
    arrowTint: RGB;
    /** 怪物身上状态的提示色（眼睛变色，叠层越多越接近这个颜色） */
    lookColor: RGB;
    /** 这种元素造成的普通档伤害数字的颜色（"#rrggbb"）；null = 用档位的默认颜色 */
    textColor: string | null;
    /** 命中附加：额外击退（米），加在命中反馈的击退距离上 */
    knockbackBonus: number;
    /** 命中附加：燃烧；null = 无 */
    burn: BurnDef | null;
    /** 叠满状态；null = 无 */
    full: FullStateDef | null;
}

/**
 * 元素表（设计 04 §2.1）。
 * - 焚身的持续时间设计没写，定为和燃烧相同的 3 秒（叠满那一箭同时刷新燃烧，两者一起结束，"燃烧 ×2"不会只剩半截）
 * - 焚身扩散一次最多 4 只（设计没写上限，3.4 定）
 */
export const ELEMENTS: Readonly<Partial<Record<ElementId, ElementDef>>> = {
    none: {
        id: "none", name: "无", arrowTint: [1, 1, 1], lookColor: [1, 1, 1], textColor: null,
        knockbackBonus: 0, burn: null, full: null,
    },
    wind: {
        id: "wind", name: "风", arrowTint: [0.7, 1, 0.95], lookColor: [0.45, 1, 0.85], textColor: "#a8f5e8",
        // 击退 +1 米
        knockbackBonus: 1,
        burn: null,
        // 风蚀：受到伤害 +15%，5 秒
        full: { id: "windErode", name: "风蚀", duration: 5, damageTakenBonus: 0.15, burnMul: 1, spreadRadius: 0, spreadMax: 0 },
    },
    fire: {
        id: "fire", name: "火", arrowTint: [1, 0.5, 0.25], lookColor: [1, 0.4, 0.08], textColor: "#ff9b3d",
        knockbackBonus: 0,
        // 燃烧：每秒 20% 攻击，3 秒
        burn: { tickMul: 0.2, interval: 1, duration: 3 },
        // 焚身：燃烧伤害 ×2，并向 4 米内扩散
        full: { id: "inferno", name: "焚身", duration: 3, damageTakenBonus: 0, burnMul: 2, spreadRadius: 4, spreadMax: 4 },
    },
};

/** Q 键切换的顺序（无 → 风 → 火 → 无）。冰、雷在阶段 5 加在后面 */
export const ELEMENT_CYCLE: readonly ElementId[] = ["none", "wind", "fire"];

/**
 * 默认已解锁的元素：阶段 3 先全部解锁（风、火），方便测试和验收。
 * 正式规则是首领首杀解锁（风 = 长风原首领、火 = 赤枫丘首领，任务 3.6），由规划者在接线时改成按存档注入
 */
export const DEFAULT_UNLOCKED_ELEMENTS: ReadonlySet<string> = new Set<string>(["wind", "fire"]);

// ───────────────────────── 反应（设计 04 §2.2） ─────────────────────────

/** 一种元素反应 */
export interface ReactionDef {
    id: "firestorm";
    /** 显示名 */
    name: string;
    /** 参与反应的两种元素（不分先后） */
    elements: readonly [ElementId, ElementId];
    /** 在目标位置造成一次范围伤害的半径（米） */
    radius: number;
    /** 范围伤害 = 攻击 × 这个倍率（按 damageElement 算元素系数，不暴击、不浮动） */
    damageMul: number;
    /** 范围伤害的元素（抗性、伤害数字颜色） */
    damageElement: ElementId;
    /** 被范围伤害打中的怪物附加燃烧（燃烧数值取 damageElement 的 burn） */
    burn: boolean;
}

/**
 * 火旋的简化（3.4 决定）：设计是"4 秒的火焰旋风，向前移动，每秒 80% 攻击，并带燃烧"。
 * 阶段 3 没有"会移动的范围伤害体"（要新的实体、移动、表现），所以简化成在目标位置立刻造成一次 3 米范围伤害并附加燃烧。
 * 伤害取 2 跳（80% × 2 = 160%）：旋风向前移动，目标通常只会被扫到 1~2 跳，取 2 跳接近设计的实际收益；
 * 不取 4 跳（320%），否则一次瞬发的范围伤害比设计强太多。以后做出移动的旋风时替换这里
 */
const FIRESTORM_TICK_MUL = 0.8;
const FIRESTORM_TICKS = 2;

/** 反应表。阶段 3 只有火 + 风 */
export const REACTIONS: readonly ReactionDef[] = [
    {
        id: "firestorm", name: "火旋", elements: ["fire", "wind"],
        radius: 3, damageMul: FIRESTORM_TICK_MUL * FIRESTORM_TICKS, damageElement: "fire", burn: true,
    },
];

// ───────────────────────── 函数 ─────────────────────────

/** 按 id 取元素定义；没有数据的元素（ice、thunder、未知字符串）返回 null */
export function elementDef(id: string | undefined): ElementDef | null {
    if (!id) return null;
    return (ELEMENTS as Readonly<Record<string, ElementDef | undefined>>)[id] ?? null;
}

/** 是不是元素伤害（不是 none、不为空） */
export function isElemental(id: string | undefined): boolean {
    return !!id && id !== NO_ELEMENT;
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
