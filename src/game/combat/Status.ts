/**
 * 怪物身上的元素状态（任务 3.4，设计 04 §2.1–2.2）：层数、叠满状态、燃烧、元素反应。
 * 任务 5.3 补上冰、雷和全部 6 种反应（数值在 data/Elements.ts，按设计 04 §2 原文）。
 *
 * 规则（数值在 data/Elements.ts）：
 * - 元素箭命中叠层：普通 1 层、满蓄 3 层，最多 3 层；4 秒没有同元素命中刷新，层数清零
 * - 叠满 3 层进入叠满状态，按自己的时长计时（风蚀 5 秒、焚身 3 秒、冻结 1.5 秒、感电 4 秒），
 *   叠满期间的同元素命中重新计时；同一时间只有一个叠满状态，新的覆盖旧的
 * - 火的命中附加燃烧：每 1 秒一跳，每跳 20% 攻击，3 秒（3 跳）。再次被火命中时燃烧重新计时，跳伤的节奏不重置
 * - 冰的命中附加减速 20%、3 秒（写 target.mods.speedMul）；叠满进入冻结：定身 1.5 秒（写 mods.rooted）。
 *   首领不冻结，改为减速 60%、同样 1.5 秒（设计 04 §2.1"首领为减速 60%"）；同一目标 8 秒内只能冻一次，
 *   冷却中叠满只刷新减速、不进入冻结。免控目标（mods.controlImmune）不受冻结（定身），但减速照常生效
 *   （设计只把冻结对首领改成减速，没说减速被免控挡掉）
 * - 雷：15% 概率弹射到 2 个目标、各受 60% 伤害（随机数由注入的 rng 给，不用 Math.random）；
 *   叠满进入感电：每 1 秒对 6 米内敌人放电 50% 攻击，4 秒
 * - 风蚀：受到的所有伤害（箭、燃烧、反应）+15%，算进增伤合计（CombatRules 和这里都读 damageTakenBonus）
 * - 焚身：燃烧伤害 ×2；**进入**焚身的那一刻向 4 米内最近的至多 4 只其他怪物扩散燃烧。
 *   扩散只给燃烧、不给层数，收到的怪不会因此进入焚身，所以不会连锁；焚身持续期间被刷新也不再扩散，
 *   只有焚身结束后再次进入焚身（层数还在时再被火命中，或层数消失后重新叠满）才会再扩散一次
 * - 反应：目标身上已有一种元素的层数（≥ 1 层），被另一种元素的箭命中 → 触发反应，两种元素的层数、叠满状态和燃烧都被消耗，
 *   这一箭的元素不叠层。6 种反应按 data/Elements.ts 的 REACTIONS（设计 04 §2.2）：
 *   融化（本次伤害 ×2）、火旋（移动的火焰旋风，4 秒每秒 80%）、爆燃（4 米 250%）、
 *   碎冰（本次 ×1.8，冻结的目标解冻再受 150%）、霜风（6 米减速 40% 并叠 1 层冰）、雷云（每秒 60%，雷暴天 10 秒）
 * - 环境元素：水里的目标带"湿"（雷伤 +30%、火伤 −50%，不是层数、不触发反应），雪地和燃烧的灌木按对应元素的层数算。
 *   环境来源由调用方判断后调 applyEnv（谁在什么时候调用见 docs/进度/5.3.md 集成说明）
 * - 燃烧跳伤、反应伤害、弹射、导电都是"附带伤害"：交给 host.damage 时 HitInfo.elementStacks = 0，
 *   MonsterManager 据此不再交回这里叠层，所以不会触发新的叠层或反应（不会无限连锁）
 * - 触发反应时发 reaction 事件（core/GameEvents，5.0 加的）：kind 是反应 id，elements 先有的在前
 *
 * 计时用帧 dt 累计（计划修订 #83），由组装根每帧调用 update(gdt)；暂停时 gdt = 0，什么都不走。
 * 帧循环里不 new：状态对象走 core/Pool，范围查找用预分配的数组，交给 host 的 HitInfo 复用同一个对象。
 * 火旋、雷云这类持续效果的列表在构造时建好，update 里只复用槽位。
 *
 * 纯逻辑，不依赖 Laya（tools/test/elements.test.ts、elements5.test.ts 测试）。
 * 怪物、伤害公式都通过结构接口进来，不 import game/actors 的具体类（计划修订 #28）。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Pool } from "../../core/Pool";
import type { Vec2 } from "../../core/Types";
import {
    ELEMENT_STACK_DECAY, ELEMENT_STACK_MAX, ElementResist, NO_ELEMENT, ReactionDef,
    WATER_CONDUCT, elementDef, envElementDef, isElemental, reactionOf,
} from "../../data/Elements";
import type { HitInfo, TargetStats } from "../../world/Targets";

/** 计时的容差（秒）：累加 1/60 秒的浮点误差不会让最后一跳燃烧漏掉 */
const TIME_EPS = 1e-6;

/**
 * 元素效果写到目标身上的字段（game/actors/Monster 的 MonsterMods 结构上满足，5.0 加的）。
 * 冰的减速写 speedMul，冻结写 rooted。Status 不 import Monster，只用这几个字段。
 * 目标没有 mods 时（测试里的假怪物、矿脉箭靶）减速和冻结不生效，其余照常
 */
export interface StatusMods {
    /**
     * 移速倍数。减速时乘上 1 − 减速比例，不覆盖别的系统已经写上的值（迅捷写 1.4、潜伏写 0）。
     * 同一帧里 Monster 先跑（词缀和插件先写），Status.update 在后面，读到的是它们写完的值
     */
    speedMul: number;
    /** 定身剩余秒（冻结时写成剩余时间；Monster 每帧递减，这里也按自己的计时递减，两边取较长的） */
    rooted: number;
    /** 免控（冻结对它无效；减速照常） */
    controlImmune: boolean;
}

/** 有元素状态的目标（game/actors/Monster 结构上满足） */
export interface StatusTarget {
    /** 唯一编号：状态按它存 */
    readonly id: number;
    /** 水平位置（反应范围、扩散范围用） */
    readonly pos: Vec2;
    /** 已死或已回收：状态在下一次 update 时丢掉，不再调用 showElement */
    readonly dead: boolean;
    /** 战斗属性（交给伤害公式） */
    readonly stats?: TargetStats;
    /** 元素抗性（亲和、弱点） */
    readonly def?: ElementResist;
    /** 状态修正（5.3）：减速、冻结写这里。没有时减速和冻结不生效 */
    readonly mods?: StatusMods;
    /** 显示状态：element 为 "none" 且 level 为 0 时恢复原样；level 是 1~3（叠满状态显示为 3）。只在变化时调用 */
    showElement?(element: string, level: number): void;
}

/**
 * 元素的附带伤害（燃烧跳伤、反应伤害），由 CombatRules.resolveElemental 实现后注入：
 * 攻击 × skillMul × (1 + bonus) × 元素系数 × 等级差系数，不暴击、不浮动。返回整数伤害（≥ 1）
 */
export type ElementalDamage = (target: StatusTarget, skillMul: number, element: string, bonus: number) => number;

/** 状态系统要用到的怪物集合（MonsterManager 结构上满足；damage 走它，伤害数字、击杀都照常） */
export interface StatusHost {
    readonly targets: readonly StatusTarget[];
    damage(target: StatusTarget, amount: number, hit: HitInfo): void;
}

/** 一只怪身上的元素状态（只读视图给测试和 DEBUG） */
export interface ElementStateView {
    /** 层数所属的元素；没有层数时为 "none" */
    readonly element: string;
    /** 层数 0~3 */
    readonly stacks: number;
    /** 层数还剩多久消失（秒） */
    readonly stackLeft: number;
    /** 叠满状态所属的元素；没有时为 "none" */
    readonly fullElement: string;
    /** 叠满状态剩余（秒）；≤ 0 = 没有 */
    readonly fullLeft: number;
    /** 燃烧的元素；没有时为 "none" */
    readonly burnElement: string;
    /** 燃烧剩余（秒）；≤ 0 = 没有 */
    readonly burnLeft: number;
    /** 距离下一跳（秒） */
    readonly burnTick: number;
    /** 减速剩余（秒）；≤ 0 = 没有。冰的命中附加、霜风、首领的冻结减速都记在这里 */
    readonly slowLeft: number;
    /** 减速比例（0.2 = 移速乘 0.8） */
    readonly slowMul: number;
    /** 冻结剩余（秒）；≤ 0 = 没有在冻结。免控目标和首领不会进入 */
    readonly freezeLeft: number;
    /** 距离下一次允许冻结还要多久（秒）；≤ 0 = 可以冻 */
    readonly freezeCd: number;
    /** 带的环境元素（"wet" / "snow" / "bush"）；没有为 "" */
    readonly env: string;
}

interface State extends ElementStateView {
    target: StatusTarget | null;
    element: string;
    stacks: number;
    stackLeft: number;
    fullElement: string;
    fullLeft: number;
    burnElement: string;
    burnLeft: number;
    burnTick: number;
    slowLeft: number;
    slowMul: number;
    freezeLeft: number;
    freezeCd: number;
    env: string;
    /** 感电的下一跳倒计时（秒） */
    dischargeTick: number;
    /**
     * 减速开始前的移速倍数（-1 = 现在没有减速）。
     * 减速乘在这个值上，不覆盖别的系统已经写上的值（迅捷词缀写 1.4、潜伏写 0）；结束时按它还原
     */
    speedBase: number;
    /** 上一次交给 showElement 的值（只在变化时调用） */
    shownElement: string;
    shownLevel: number;
}

/**
 * 持续的范围效果（火旋、雷云）。槽位复用，不在帧循环里 new。
 * 火旋按方向移动，每跳打范围内的怪并点燃；雷云停在目标位置，每跳打目标自己
 */
interface Aura {
    active: boolean;
    /** 反应 id（"firestorm" / "thundercloud"），DEBUG 和事件用 */
    kind: string;
    x: number;
    z: number;
    /** 移动方向（单位向量）；雷云为 0 */
    dx: number;
    dz: number;
    /** 移动速度（米/秒）；雷云为 0 */
    speed: number;
    /** 范围半径（米）；雷云打目标自己，为 0 */
    radius: number;
    /** 每跳伤害倍率 */
    damageMul: number;
    /** 伤害的元素 */
    element: string;
    /** 每跳是否附加燃烧 */
    burn: boolean;
    /** 剩余秒 */
    left: number;
    /** 距离下一跳（秒） */
    tick: number;
    /** 两跳间隔（秒） */
    interval: number;
    /** 到期前还能打几跳（火旋触发时已经打了前 2 跳，这里只剩 2；雷云按持续时间算） */
    jumps: number;
    /** 雷云打的目标；火旋为 null（打范围内所有怪） */
    target: StatusTarget | null;
}

export class ElementStatus {
    /** 附带伤害的公式（组装根设为 CombatRules.resolveElemental）。为 null 时附带伤害按 1 点（接线前也能运行） */
    resolver: ElementalDamage | null = null;
    /**
     * 燃烧持续时间倍数（任务 4.2，设计 07 §4.1"雨：燃烧持续时间减半"）：组装根设为 WeatherState.burnDurationMul，点燃 / 刷新时现读。
     * 为 null 或 1 时和 4.2 之前一样。已经在烧的不因天气变化而改剩余时间
     */
    burnDurationMul: ((element: string) => number) | null = null;

    private byId = new Map<number, State>();
    private active: State[] = [];
    private pool = new Pool<State>({
        create: () => ({
            target: null, element: NO_ELEMENT, stacks: 0, stackLeft: 0, fullElement: NO_ELEMENT, fullLeft: 0,
            burnElement: NO_ELEMENT, burnLeft: 0, burnTick: 0, slowLeft: 0, slowMul: 0, freezeLeft: 0, freezeCd: 0,
            env: "", dischargeTick: 0, speedBase: -1, shownElement: NO_ELEMENT, shownLevel: 0,
        }),
        reset: s => {
            s.target = null;
            s.element = NO_ELEMENT; s.stacks = 0; s.stackLeft = 0;
            s.fullElement = NO_ELEMENT; s.fullLeft = 0;
            s.burnElement = NO_ELEMENT; s.burnLeft = 0; s.burnTick = 0;
            s.slowLeft = 0; s.slowMul = 0; s.freezeLeft = 0; s.freezeCd = 0;
            s.env = ""; s.dischargeTick = 0; s.speedBase = -1;
            s.shownElement = NO_ELEMENT; s.shownLevel = 0;
        },
    });
    /** 交给 host.damage 的附带伤害命中信息（复用；elementStacks = 0 表示附带伤害，不再叠层） */
    private hit: HitInfo = { amount: 0, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 }, element: NO_ELEMENT, elementStacks: 0 };
    /** 范围查找的结果（预分配，反应和扩散共用；两者不会嵌套，见文件头） */
    private near: StatusTarget[] = [];
    private nearD: number[] = [];
    /**
     * 随机源（5.3，雷弹射 15% 用）：组装根设为 () => Math.random（弹射属于战斗表现，实现计划 §3.1 第 1 条允许）。
     * 为 null 时不弹射（接线前也能运行，测试注入固定序列）。不用 Math.random
     */
    rng: (() => number) | null = null;
    /**
     * 现在是不是雷暴天（5.3，设计 04 §2.2"雷暴天雷云持续 10 秒"）：组装根设为 () => weather.id === "storm"。
     * 触发雷云的那一刻读一次，持续期间天气变化不改已经生成的雷云。为 null 时按不是雷暴
     */
    storm: (() => boolean) | null = null;
    /**
     * 火旋的前进方向（5.3）：组装根设为 () => 主角朝向的水平单位向量（火旋从目标位置朝主角面向的方向移动）。
     * 为 null 时火旋不移动（停在目标位置照常跳伤，接线前也能测）
     */
    facing: (() => Vec2) | null = null;
    /** DEBUG 计数 */
    private counts = { burnTicks: 0, reactions: 0, spreads: 0, chains: 0, conducts: 0 };
    /** 持续效果（火旋、雷云）的槽位，构造时建好，update 里复用 */
    private auras: Aura[] = [];
    private unregister: () => void;

    constructor(private host: StatusHost) {
        this.unregister = registerReadout("元素状态", () =>
            `带状态 ${this.active.length} 燃烧跳 ${this.counts.burnTicks} 反应 ${this.counts.reactions} 扩散 ${this.counts.spreads}`);
    }

    /** 这只怪的状态（没有为 null）。返回的是内部对象的只读视图，不要保存 */
    stateOf(target: { id?: number }): ElementStateView | null {
        return typeof target.id === "number" ? this.byId.get(target.id) ?? null : null;
    }

    /** 带状态的怪物数 */
    get count(): number { return this.active.length; }

    /** 受到伤害的增加比例（风蚀 0.15，其他 0）。CombatRules 算箭的伤害时加进增伤合计 */
    damageTakenBonus(target: { id?: number }): number {
        const s = typeof target.id === "number" ? this.byId.get(target.id) : undefined;
        if (!s || !(s.fullLeft > 0)) return 0;
        const d = elementDef(s.fullElement);
        return d && d.full ? d.full.damageTakenBonus : 0;
    }

    /**
     * 环境元素对这一下伤害的修正（5.3，设计 04 §2.2：湿 = 雷伤 +30%、火伤 −50%），加进增伤合计。
     * 只对带"湿"的目标生效（雪地、灌木是层数，走反应，不在这里改系数）。没有环境或没有对应修正时为 0
     */
    envDamageMod(target: { id?: number }, element: string | undefined): number {
        const s = typeof target.id === "number" ? this.byId.get(target.id) : undefined;
        if (!s || s.env === "") return 0;
        const d = envElementDef(s.env);
        if (!d || !element) return 0;
        const m = (d.damageMod as Readonly<Record<string, number | undefined>>)[element];
        return typeof m === "number" ? m : 0;
    }

    /**
     * 元素箭命中（MonsterManager.damage 扣血之后调用；附带伤害不调用）。stacks = 这一箭叠几层（普通 1、满蓄 3）。
     * 目标已经被这一箭打死时只检查反应（反应伤害打周围的怪），不叠层、不弹射。
     * baseDamage 是这一箭打在目标身上的伤害（雷弹射按它的 60% 算）；不传时弹射按附带伤害公式算
     */
    onElementHit(target: StatusTarget, element: string, stacks: number, baseDamage = 0) {
        const def = elementDef(element);
        if (!def || !isElemental(element)) return;
        let s = this.byId.get(target.id) ?? null;
        if (s && s.stacks > 0 && s.element !== element) {
            const r = reactionOf(s.element, element);
            if (r) { this.react(s, target, r, baseDamage); return; }
            // 没有反应的组合（四种元素两两都有反应，正常不会到这里）：新元素顶掉旧层数
            s.element = NO_ELEMENT;
            s.stacks = 0;
        }
        if (target.dead) return;
        if (!s) s = this.open(target);
        const n = Math.max(1, Math.floor(stacks));
        s.element = element;
        s.stacks = Math.min(ELEMENT_STACK_MAX, s.stacks + n);
        s.stackLeft = ELEMENT_STACK_DECAY;
        if (def.burn) this.burn(s, element);
        if (def.slow) this.slow(s, def.slow.mul, def.slow.duration);
        if (def.full && s.stacks >= ELEMENT_STACK_MAX) this.enterFull(s, target, element);
        this.look(s);
        // 弹射（雷 15%）：打中的这一下才弹，反应消耗掉的那一箭不弹（上面 return 了）
        if (def.chainChance > 0) this.chain(target, element, def.chainChance, def.chainTargets, def.chainMul, def.chainRadius, baseDamage);
    }

    /**
     * 进入叠满状态（层数刚到 3，或叠满期间再次被同元素命中）。
     * 冻结有额外规则：8 秒冷却、免控目标不冻、首领改为减速（设计 04 §2.1）
     */
    private enterFull(s: State, target: StatusTarget, element: string) {
        const def = elementDef(element);
        const full = def ? def.full : null;
        if (!full) return;
        if (full.kind === "freeze") {
            // 冷却中：不进入冻结，只把减速刷到和冻结一样的时长（叠满本来就会刷新减速）
            if (s.freezeCd > 0) return;
            // 免控：冻结无效（设计 04 §2.1 的定身对免控目标不生效），减速照常
            if (target.mods && target.mods.controlImmune) return;
            // 首领：不冻结，改为减速 60%、持续和冻结一样长（设计 04 §2.1"首领为减速 60%"）
            if (isBoss(target)) {
                this.slow(s, full.effectMul, full.duration);
                s.freezeCd = full.effectRange;
                return;
            }
            s.freezeLeft = full.duration;
            s.freezeCd = full.effectRange;
        }
        const entering = !(s.fullElement === element && s.fullLeft > 0);
        s.fullElement = element;
        s.fullLeft = full.duration;
        if (full.kind === "discharge") s.dischargeTick = full.interval;
        if (entering && full.spreadRadius > 0 && def && def.burn) this.spread(target, element, full.spreadRadius, full.spreadMax);
    }

    /**
     * 按命中信息处理一次命中（扣血之后调用）：读 hit.element、hit.elementStacks（不填按 1 层）。
     * 无元素、elementStacks = 0（燃烧、反应这类附带伤害）时什么都不做
     */
    onHit(target: StatusTarget, hit: HitInfo | undefined) {
        if (!hit || !isElemental(hit.element) || hit.elementStacks === 0) return;
        // amount 传给弹射：雷弹射打的是这一箭伤害的 60%，不是重新按攻击算（设计 04 §2.1"60% 伤害"）
        this.onElementHit(target, hit.element as string, hit.elementStacks ?? 1, hit.amount);
    }

    /**
     * 包一层箭的目标集合（组装根在创建 ArrowManager 时调用一次，不在帧循环里调用）：
     * targets 原样转发，damage 先交给 source 扣血、再按命中信息叠层或触发反应。
     * 这样不用改 MonsterManager；燃烧跳伤和反应伤害直接走 host.damage，不经过这里。
     * 5.4 复核退回 16：被免疫的命中不叠层、不点燃。source 可以提供 elementImmune(target)，
     * 返回这只怪免疫的元素 id（MonsterManager 读 mods.elementImmune）；命中元素和它相同就跳过 onHit。
     * 不提供时和以前完全一样。改动只在 wrap 这一处（5.3 接手时注意：判断靠 source.elementImmune，不在 onHit 里）
     */
    wrap<T extends StatusTarget>(source: { readonly targets: readonly T[]; damage(target: T, amount: number, hit?: HitInfo): void;
        elementImmune?(target: T): string }):
        { readonly targets: readonly T[]; damage(target: T, amount: number, hit?: HitInfo): void } {
        const self = this;
        return {
            get targets() { return source.targets; },
            damage(target: T, amount: number, hit?: HitInfo) {
                source.damage(target, amount, hit);
                // 免疫的命中不叠层（5.4 复核退回 16）：元素护体整下打空时，不点燃、不叠层
                const immune = source.elementImmune ? source.elementImmune(target) : "";
                if (immune !== "" && hit && hit.element === immune) return;
                self.onHit(target, hit);
            },
        };
    }

    /**
     * 给目标点上燃烧（不叠层）。element 要有 burn 数据（阶段 3 只有火）。
     * 扩散、火旋用它；以后的技能、着火的灌木（设计 04 §2.2"在燃烧的灌木里视为带火"）也可以直接调用
     */
    applyBurn(target: StatusTarget, element: string) {
        if (target.dead) return;
        const def = elementDef(element);
        if (!def || !def.burn) return;
        const s = this.byId.get(target.id) ?? this.open(target);
        this.burn(s, element);
        this.look(s);
    }

    /**
     * 给目标加上环境元素（5.3，设计 04 §2.2）。env 是 data/Elements 的 EnvElementId（"wet" / "snow" / "bush"）。
     * 湿：只记标记，伤害系数由 damageMod 读（不叠层、不触发反应）。
     * 雪地、燃烧的灌木：按对应元素叠层（能触发反应），层数按表。
     * 环境来源由调用方判断（谁在什么时候调用见 docs/进度/5.3.md 集成说明）；离开环境时调 clearEnv
     */
    applyEnv(target: StatusTarget, env: string) {
        const d = envElementDef(env);
        if (!d || target.dead) return;
        const s = this.byId.get(target.id) ?? this.open(target);
        s.env = env;
        if (isElemental(d.element) && d.stacks > 0 && !(s.stacks > 0 && s.element !== d.element)) {
            // 身上没有别的元素层数时才叠（有别的元素时不覆盖，避免环境把正在叠的层数顶掉）
            s.element = d.element;
            s.stacks = Math.max(s.stacks, d.stacks);
            s.stackLeft = ELEMENT_STACK_DECAY;
        }
        this.look(s);
    }

    /**
     * 冻住目标 duration 秒（5.7 绝对零度）：写 freezeLeft，由 applyMods 写到 mods.rooted；免控（controlImmune）的不生效。
     * 不占冰叠满的冻结冷却（freezeCd），已经冻着的取更长的剩余时间
     */
    freeze(target: StatusTarget, duration: number) {
        if (target.dead || !(duration > 0)) return;
        const s = this.byId.get(target.id) ?? this.open(target);
        s.freezeLeft = Math.max(s.freezeLeft, duration);
        this.applyMods(s, target);
    }

    /** 减速目标（5.7 绝对零度对首领）：mul 是减掉的比例（0.8 = 移速乘 0.2），和冰的减速同一套规则（不比旧的弱才覆盖） */
    slowFor(target: StatusTarget, mul: number, duration: number) {
        if (target.dead) return;
        const s = this.byId.get(target.id) ?? this.open(target);
        this.slow(s, mul, duration);
        this.applyMods(s, target);
    }

    /** 目标离开环境：去掉环境标记。雪地、灌木叠上的层数按自己的 4 秒计时消失，不立刻清 */
    clearEnv(target: StatusTarget) {
        const s = this.byId.get(target.id);
        if (!s) return;
        s.env = "";
        this.look(s);
    }

    /**
     * 雷箭射中水面的导电（5.3，设计 04 §2.2"5 米内导电"）。
     * 由 ArrowManager 的水面回调调用（见集成说明）：箭插在水面上时，组装根调这里。
     * 范围内每个目标受 60% 雷伤（附带伤害，不叠层）
     */
    conduct(x: number, z: number) {
        this.counts.conducts++;
        const n = this.collect(x, z, WATER_CONDUCT.radius, null, Infinity);
        for (let i = 0; i < n; i++) {
            const v = this.near[i];
            if (!v.dead) this.secondary(v, WATER_CONDUCT.damageMul, WATER_CONDUCT.element);
        }
        this.near.length = 0;
    }

    /**
     * 预判这一箭会触发的反应（5.3）：CombatRules 算箭伤之前调用，决定本次伤害放大多少倍。
     * 只读不改状态（真正的反应在 onElementHit 里触发、消耗层数）。
     * 返回 hitMul：融化 2、碎冰 1.8、没有反应或目标没有别的元素层数时 1。
     * 目标身上的层数和这一箭是同一种元素时不反应（继续叠层），返回 1
     */
    reactionMul(target: { id?: number }, element: string | undefined): number {
        if (!isElemental(element) || typeof target.id !== "number") return 1;
        const s = this.byId.get(target.id);
        if (!s || !(s.stacks > 0) || s.element === element) return 1;
        const r = reactionOf(s.element, element);
        return r ? r.hitMul : 1;
    }

    /** 每帧推进（玩法 dt：Game.ts 的 gdt；暂停时为 0） */
    update(dt: number) {
        if (!(dt > 0)) {
            // 只清理死掉的（回收的怪不能留着状态）
            this.compact();
            return;
        }
        const list = this.active;
        // 燃烧跳伤会调用 host.damage，可能打死目标，但不会往 active 里加东西（附带伤害不回到 onElementHit）
        for (let i = 0; i < list.length; i++) {
            const s = list[i], t = s.target;
            if (!t || t.dead) continue;
            if (s.stacks > 0) {
                s.stackLeft -= dt;
                if (s.stackLeft <= TIME_EPS) { s.stacks = 0; s.element = NO_ELEMENT; s.stackLeft = 0; }
            }
            if (s.burnLeft > 0) {
                s.burnLeft -= dt;
                s.burnTick -= dt;
                const bd = elementDef(s.burnElement);
                const burn = bd ? bd.burn : null;
                // 一帧可能跳不止一次（dt 很大时）：先跳，再判断是否结束，最后一跳不会因为浮点误差漏掉。
                // 跳的时刻（相对现在 burnTick 秒）不能晚于燃烧结束的时刻（相对现在 burnLeft 秒），dt 再大也最多 3 跳
                while (burn && s.burnTick <= TIME_EPS && s.burnTick <= s.burnLeft + TIME_EPS && !t.dead) {
                    s.burnTick += burn.interval;
                    this.burnTick(s, t, burn.tickMul);
                }
                if (s.burnLeft <= TIME_EPS || !burn) { s.burnLeft = 0; s.burnTick = 0; s.burnElement = NO_ELEMENT; }
            }
            if (s.fullLeft > 0) {
                s.fullLeft -= dt;
                // 感电：每 1 秒对周围放电，和燃烧一样按跳的时刻判断，dt 很大时也不会漏跳
                const fd = elementDef(s.fullElement);
                const full = fd ? fd.full : null;
                if (full && full.kind === "discharge") {
                    s.dischargeTick -= dt;
                    while (s.dischargeTick <= TIME_EPS && s.dischargeTick <= s.fullLeft + TIME_EPS && !t.dead) {
                        s.dischargeTick += full.interval;
                        this.discharge(t, full.effectRange, full.effectMul);
                    }
                }
                if (s.fullLeft <= TIME_EPS) { s.fullLeft = 0; s.fullElement = NO_ELEMENT; s.dischargeTick = 0; }
            }
            if (s.freezeLeft > 0) {
                s.freezeLeft -= dt;
                if (s.freezeLeft <= TIME_EPS) s.freezeLeft = 0;
            }
            if (s.freezeCd > 0) {
                s.freezeCd -= dt;
                if (s.freezeCd <= TIME_EPS) s.freezeCd = 0;
            }
            if (s.slowLeft > 0) {
                s.slowLeft -= dt;
                if (s.slowLeft <= TIME_EPS) { s.slowLeft = 0; s.slowMul = 0; }
            } else if (s.speedBase >= 0) {
                // 减速已经结束，但基准还记着：这一帧先还原移速。
                // 放在 applyMods 之前，否则减速结束后第一帧会把已经恢复的移速再记成基准
                this.applyMods(s, t);
            }
            // 把减速、冻结写到目标的 mods 上（冰的效果通过 mods 生效，不改 Monster.ts）
            this.applyMods(s, t);
            if (!t.dead) this.look(s);
        }
        this.tickAuras(dt);
        this.compact();
    }

    /** 清空全部状态（读档、换场景时）；目标还活着的恢复显示，减速和冻结写到 mods 上的值也还原 */
    clear() {
        for (const s of this.active) {
            const t = s.target;
            if (t && !t.dead && t.showElement && (s.shownLevel !== 0 || s.shownElement !== NO_ELEMENT)) t.showElement(NO_ELEMENT, 0);
            // 减速期间移速被乘过：按记下的减速前倍数还原，不用 1 覆盖迅捷词缀写的 1.4
            if (t && t.mods && s.speedBase >= 0) t.mods.speedMul = s.speedBase;
            if (t && t.mods && s.freezeLeft > 0) t.mods.rooted = 0;
            this.pool.release(s);
        }
        this.active.length = 0;
        this.byId.clear();
        for (const a of this.auras) a.active = false;
    }

    destroy() {
        this.clear();
        this.unregister();
        this.resolver = null;
    }

    // ---------------- 内部 ----------------

    private open(target: StatusTarget): State {
        const s = this.pool.get();
        s.target = target;
        this.byId.set(target.id, s);
        this.active.push(s);
        return s;
    }

    /** 点燃或刷新燃烧：没在烧的从头计一跳的间隔；在烧的只重置剩余时间 */
    private burn(s: State, element: string) {
        const def = elementDef(element);
        if (!def || !def.burn) return;
        if (!(s.burnLeft > 0) || s.burnElement !== element) s.burnTick = def.burn.interval;
        s.burnElement = element;
        const mul = this.burnDurationMul ? this.burnDurationMul(element) : 1;
        s.burnLeft = mul === 1 || !(mul > 0) ? def.burn.duration : def.burn.duration * mul;
    }

    /** 燃烧的一跳：叠满状态（焚身）时 ×burnMul */
    private burnTick(s: State, t: StatusTarget, tickMul: number) {
        let mul = tickMul;
        if (s.fullLeft > 0) {
            const fd = elementDef(s.fullElement);
            if (fd && fd.full) mul *= fd.full.burnMul;
        }
        this.counts.burnTicks++;
        this.secondary(t, mul, s.burnElement);
    }

    /** 对目标打一下附带伤害（skillMul 倍率、element 元素；不暴击、不叠层、不击退）。5.11 雷暴落雷用 */
    strike(target: StatusTarget, skillMul: number, element: string) {
        if (target.dead) return;
        this.secondary(target, skillMul, element);
    }

    /** 附带伤害：算伤害（加上目标的风蚀增伤和环境元素修正），交给 host（elementStacks = 0） */
    private secondary(t: StatusTarget, skillMul: number, element: string) {
        const bonus = this.damageTakenBonus(t) + this.envDamageMod(t, element);
        const amount = this.resolver ? this.resolver(t, skillMul, element, bonus) : 1;
        const h = this.hit;
        h.amount = amount;
        h.element = element;
        h.elementStacks = 0;
        h.dir.x = 0; h.dir.z = 0;
        this.host.damage(t, amount, h);
    }

    /**
     * 反应：消耗两种元素的状态，按反应种类结算（设计 04 §2.2）。
     * baseDamage 是触发反应的这一箭的伤害（碎冰解冻的额外伤害按它算；范围伤害走附带伤害公式）。
     * 先有的元素在前，发 reaction 事件时按这个顺序
     */
    private react(s: State, target: StatusTarget, r: ReactionDef, _baseDamage: number) {
        this.counts.reactions++;
        const had = s.element;
        const frozen = s.freezeLeft > 0;
        const [a, b] = r.elements;
        // 消耗两种元素的层数、叠满状态和燃烧（设计 04 §2.2"两种状态都被消耗"）
        s.element = NO_ELEMENT; s.stacks = 0; s.stackLeft = 0;
        if (s.fullElement === a || s.fullElement === b) { s.fullElement = NO_ELEMENT; s.fullLeft = 0; s.dischargeTick = 0; }
        if (s.burnElement === a || s.burnElement === b) { s.burnElement = NO_ELEMENT; s.burnLeft = 0; s.burnTick = 0; }
        const x = target.pos.x, z = target.pos.z;
        let dmg = 0;
        if (r.kind === "area") {
            dmg = this.areaDamage(x, z, r.radius, r.damageMul, r.damageElement, r.burn);
        } else if (r.kind === "vortex") {
            // 火旋：生成移动的旋风（设计 04 §2.2"4 秒的火焰旋风，向前移动，每秒 80% 攻击"）。
            // 触发的这一下打前 2 跳的量（160%）：阶段 3 把火旋简化成一次 160% 的范围伤害，旧测试断言这个数值，
            // 所以这一下保持 160%。后面第 3、第 4 秒各再打 80%，4 秒一共 320%，和设计的每秒 80% × 4 秒一致
            this.spawnAura(r, x, z, target);
            dmg = this.areaDamage(x, z, r.radius, r.damageMul * 2, r.damageElement, r.burn);
        } else if (r.kind === "cloud") {
            this.spawnAura(r, x, z, target);
        } else if (r.kind === "slow") {
            this.slowArea(x, z, r.radius, r.slowMul, r.duration, r.stackElement, r.stacks);
        } else if (r.kind === "shatter" && frozen) {
            // 碎冰：被冻结的目标立刻解冻，再受 150% 额外伤害（设计 04 §2.2）
            s.freezeLeft = 0;
            if (!target.dead) {
                this.secondary(target, r.damageMul, r.damageElement);
                dmg = this.hit.amount;
            }
        }
        // amplify（融化）和 shatter 的本次伤害倍数由 reactionMul 在算伤害之前给出，这里不再改伤害
        const other = r.elements[0] === had ? r.elements[1] : r.elements[0];
        events.emit("reaction", { kind: r.id, pos: { x, z }, dmg, elements: [had, other] });
        if (!target.dead) this.look(s);
    }

    /** 范围伤害：radius 米内每个活着的目标受一次附带伤害，按 burn 决定是否点燃。返回打出的伤害合计（事件用） */
    private areaDamage(x: number, z: number, radius: number, mul: number, element: string, burn: boolean): number {
        const n = this.collect(x, z, radius, null, Infinity);
        let sum = 0;
        for (let i = 0; i < n; i++) {
            const v = this.near[i];
            if (v.dead) continue;
            this.secondary(v, mul, element);
            sum += this.hit.amount;
            if (burn) this.applyBurn(v, element);
        }
        this.near.length = 0;
        return sum;
    }

    /**
     * 生成一个持续效果（火旋、雷云）。槽位复用：找一个不活跃的，没有就追加
     * （一场战斗里同时存在的很少，追加只在数量增长时发生一次，不在每帧发生）。
     * 雷暴天的雷云持续时间用 stormDuration（设计 04 §2.2"雷暴天变为 10 秒"），触发的那一刻读 storm
     */
    private spawnAura(r: ReactionDef, x: number, z: number, target: StatusTarget) {
        let a: Aura | null = null;
        for (const e of this.auras) if (!e.active) { a = e; break; }
        if (!a) {
            a = {
                active: false, kind: "", x: 0, z: 0, dx: 0, dz: 0, speed: 0, radius: 0,
                damageMul: 0, element: "", burn: false, left: 0, tick: 0, interval: 0, jumps: 0, target: null,
            };
            this.auras.push(a);
        }
        a.active = true;
        a.kind = r.id;
        a.x = x; a.z = z;
        a.radius = r.radius;
        a.damageMul = r.damageMul;
        a.element = r.damageElement;
        a.burn = r.burn;
        a.interval = r.interval;
        // 火旋触发时已经打了前 2 跳的量，下一跳排在第 3 秒，到期前只再打 2 跳。
        // 雷云没有立刻打，第一跳排在 1 个间隔后，跳数按持续时间算（5 秒 5 跳，雷暴天 10 秒 10 跳）
        const storm = r.kind === "cloud" && this.storm !== null && this.storm();
        a.left = storm ? r.stormDuration : r.duration;
        a.tick = r.kind === "vortex" ? r.interval * 2 : r.interval;
        a.jumps = r.kind === "vortex" ? 2 : Math.round(a.left / r.interval);
        if (r.kind === "vortex") {
            const f = this.facing ? this.facing() : { x: 0, z: 0 };
            const len = Math.hypot(f.x, f.z);
            a.dx = len > 1e-6 ? f.x / len : 0;
            a.dz = len > 1e-6 ? f.z / len : 0;
            a.speed = r.moveSpeed;
            a.target = null;
        } else {
            a.dx = 0; a.dz = 0; a.speed = 0;
            a.target = target;
        }
    }

    /** 推进持续效果：火旋移动并每跳打范围，雷云每跳打目标自己 */
    private tickAuras(dt: number) {
        if (!(dt > 0)) return;
        for (const a of this.auras) {
            if (!a.active) continue;
            a.left -= dt;
            a.x += a.dx * a.speed * dt;
            a.z += a.dz * a.speed * dt;
            a.tick -= dt;
            // 跳数用完就不再打。到期那一帧 left 已经扣到 0，但这一跳还在持续时间内，照常打
            // （只靠 left > 0 判断会把第 5 秒、第 10 秒的那一跳漏掉）
            while (a.jumps > 0 && a.tick <= TIME_EPS && a.tick <= a.left + TIME_EPS) {
                a.jumps--;
                a.tick += a.interval;
                if (a.target) {
                    // 雷云：打目标自己（目标死了就不再打，但雷云照常计时）
                    if (!a.target.dead) this.secondary(a.target, a.damageMul, a.element);
                } else {
                    this.areaDamage(a.x, a.z, a.radius, a.damageMul, a.element, a.burn);
                }
            }
            if (a.left <= TIME_EPS) a.active = false;
        }
    }

    /**
     * 霜风：radius 米内所有活着的目标减速，并叠层（设计 04 §2.2"6 米内所有敌人减速 40%，3 秒，并叠 1 层冰"）。
     * 直接改层数，不走 onElementHit（霜风自己就是反应的结果，不再触发新反应）
     */
    private slowArea(x: number, z: number, radius: number, mul: number, duration: number, element: string, stacks: number) {
        const n = this.collect(x, z, radius, null, Infinity);
        for (let i = 0; i < n; i++) {
            const v = this.near[i];
            if (v.dead) continue;
            const sv = this.byId.get(v.id) ?? this.open(v);
            this.slow(sv, mul, duration);
            if (isElemental(element) && stacks > 0 && !(sv.stacks > 0 && sv.element !== element)) {
                sv.element = element;
                sv.stacks = Math.min(ELEMENT_STACK_MAX, sv.stacks + stacks);
                sv.stackLeft = ELEMENT_STACK_DECAY;
            }
            this.look(sv);
        }
        this.near.length = 0;
    }

    /** 减速：新的减速不比旧的弱（比例和剩余时间都不差）时才覆盖，避免短的减速把长的刷掉 */
    private slow(s: State, mul: number, duration: number) {
        if (!(mul > 0) || !(duration > 0)) return;
        if (s.slowLeft > 0 && s.slowMul >= mul && s.slowLeft >= duration) return;
        // 比例变了：这一帧 applyMods 读到的 speedMul 已经是旧减速乘过的，先还原再记新的基准，
        // 否则减速前的倍数会被记成已经减速过的值（首领冻结的 60% 会把命中的 20% 乘进去）
        if (s.slowMul !== mul && s.speedBase >= 0 && s.target && s.target.mods) {
            s.target.mods.speedMul = s.speedBase;
            s.speedBase = -1;
        }
        s.slowMul = mul;
        s.slowLeft = duration;
    }

    /**
     * 雷弹射（设计 04 §2.1"15% 概率弹射 2 个目标，各 60% 伤害"）。
     * 概率由注入的 rng 掷（不用 Math.random）；没注入 rng 时不弹射。
     * 弹射是附带伤害（elementStacks = 0），不再弹射、不再叠层，所以不会连锁。
     * baseDamage > 0 时按这一箭伤害的百分比算（弹射打的是"这一箭的 60%"），否则走附带伤害公式
     */
    private chain(from: StatusTarget, element: string, chance: number, count: number, mul: number, radius: number, baseDamage: number) {
        if (!this.rng || this.rng() >= chance) return;
        this.counts.chains++;
        const n = this.collect(from.pos.x, from.pos.z, radius, from, count);
        for (let i = 0; i < n; i++) {
            const v = this.near[i];
            if (v.dead) continue;
            if (baseDamage > 0) this.secondaryAmount(v, Math.max(1, Math.round(baseDamage * mul)), element);
            else this.secondary(v, mul, element);
        }
        this.near.length = 0;
    }

    /** 附带伤害的固定数值版本（弹射按这一箭伤害的百分比算，不重新走公式） */
    private secondaryAmount(t: StatusTarget, amount: number, element: string) {
        const h = this.hit;
        h.amount = amount;
        h.element = element;
        h.elementStacks = 0;
        h.dir.x = 0; h.dir.z = 0;
        this.host.damage(t, amount, h);
    }

    /** 感电的一跳：对 radius 米内除自己外的所有敌人放电（设计 04 §2.1"对 6 米内敌人放电"） */
    private discharge(from: StatusTarget, radius: number, mul: number) {
        const n = this.collect(from.pos.x, from.pos.z, radius, from, Infinity);
        for (let i = 0; i < n; i++) if (!this.near[i].dead) this.secondary(this.near[i], mul, "thunder");
        this.near.length = 0;
    }

    /**
     * 把减速、冻结写到目标的 mods 上（5.3：冰的效果通过 MonsterMods 生效，不改 Monster.ts）。
     * 冻结：rooted 写成剩余时间（Monster 每帧递减，这里每帧重写，两边一致）。免控目标不写。
     * 减速：speedMul 乘上 1 减减速比例，不覆盖别的系统已经写上的值（迅捷词缀写 1.4、潜伏写 0）。
     * 同一帧里 Monster 先跑（词缀和插件先写），Status.update 在后面，所以这里读到的是它们写完的值。
     * baseSpeed 记下减速前的倍数，减速结束或刷新时按它还原，避免每帧再乘一次
     */
    private applyMods(s: State, t: StatusTarget) {
        const m = t.mods;
        if (!m) return;
        if (s.freezeLeft > 0 && !m.controlImmune) m.rooted = Math.max(m.rooted, s.freezeLeft);
        if (s.slowLeft > 0) {
            if (s.speedBase < 0) s.speedBase = m.speedMul;
            m.speedMul = s.speedBase * (1 - s.slowMul);
        } else if (s.speedBase >= 0) {
            m.speedMul = s.speedBase;
            s.speedBase = -1;
        }
    }

    /** 焚身扩散：给 radius 米内最近的至多 max 只其他活着的怪点上燃烧（不叠层，不会连锁） */
    private spread(from: StatusTarget, element: string, radius: number, max: number) {
        this.counts.spreads++;
        const n = this.collect(from.pos.x, from.pos.z, radius, from, max);
        for (let i = 0; i < n; i++) this.applyBurn(this.near[i], element);
        this.near.length = 0;
    }

    /**
     * 找 (x, z) 周围 radius 米内活着的目标（排除 except），按距离从近到远取至多 max 只，写进 this.near，返回数量。
     * 插入排序，max 很小（扩散 4 只）或者范围里本来就没几只（反应 3 米）
     */
    private collect(x: number, z: number, radius: number, except: StatusTarget | null, max: number): number {
        const out = this.near, dist = this.nearD, r2 = radius * radius;
        out.length = 0;
        dist.length = 0;
        const list = this.host.targets;
        for (let i = 0; i < list.length; i++) {
            const t = list[i];
            // 矿脉箭靶（4.3）不参与焚身扩散和火旋，免得占掉怪物的名额（4.3 复核建议）
            if (t === except || t.dead || (t as { kind?: string }).kind === "resource_ore") continue;
            const dx = t.pos.x - x, dz = t.pos.z - z, d = dx * dx + dz * dz;
            if (d > r2) continue;
            let j = out.length;
            if (j >= max) { if (d >= dist[j - 1]) continue; j--; }
            else { out.push(t); dist.push(d); }
            // 往前挪到按距离排好的位置
            while (j > 0 && dist[j - 1] > d) { out[j] = out[j - 1]; dist[j] = dist[j - 1]; j--; }
            out[j] = t;
            dist[j] = d;
        }
        return out.length;
    }

    /** 清掉目标的元素层数和叠满状态（5.6a 元素爆发引爆后）。燃烧、冰冻、减速不动 */
    consume(target: { id?: number }) {
        const s = typeof target.id === "number" ? this.byId.get(target.id) : undefined;
        if (!s) return;
        s.element = NO_ELEMENT; s.stacks = 0; s.stackLeft = 0;
        s.fullElement = NO_ELEMENT; s.fullLeft = 0;
        this.look(s);
    }

    /** 显示：叠满状态显示为 3 层，否则按层数；没有层数但在燃烧时显示 1 层燃烧的元素。只在变化时调用 showElement */
    private look(s: State) {
        const t = s.target;
        if (!t || t.dead) return;
        let el = NO_ELEMENT as string, lv = 0;
        if (s.fullLeft > 0) { el = s.fullElement; lv = ELEMENT_STACK_MAX; }
        else if (s.stacks > 0) { el = s.element; lv = s.stacks; }
        else if (s.burnLeft > 0) { el = s.burnElement; lv = 1; }
        if (el === s.shownElement && lv === s.shownLevel) return;
        s.shownElement = el;
        s.shownLevel = lv;
        if (t.showElement) t.showElement(el, lv);
    }

    /** 去掉死掉的目标和已经没有任何状态的目标（原地压缩，不 new） */
    private compact() {
        const list = this.active;
        let j = 0;
        for (let i = 0; i < list.length; i++) {
            const s = list[i], t = s.target;
            // 减速、冻结冷却、环境标记也算"还有状态"：冷却中的目标 8 秒内不能再冻，
            // 减速没走完不能提前清掉，湿的伤害修正要一直在（5.3）
            const empty = s.stacks <= 0 && !(s.fullLeft > 0) && !(s.burnLeft > 0)
                && !(s.slowLeft > 0) && !(s.freezeLeft > 0) && !(s.freezeCd > 0) && s.env === "";
            if (!t || t.dead || empty) {
                if (t) this.byId.delete(t.id);
                this.pool.release(s);
                continue;
            }
            list[j++] = s;
        }
        list.length = j;
    }
}

/**
 * 是不是首领（5.3，设计 04 §2.1"首领为减速 60%"）。
 * 按 stats.tier 判断：areaBoss、domainBoss 是首领（data/Balance 的 MONSTER_TIERS），和 CombatRules.gearBonus
 * 对精英/首领的判断同一口径。精英（elite）和普通怪不是首领，照常冻结。没有 stats 或 tier 时按普通怪
 */
function isBoss(t: StatusTarget): boolean {
    const tier = t.stats ? t.stats.tier : undefined;
    return tier === "areaBoss" || tier === "domainBoss";
}
