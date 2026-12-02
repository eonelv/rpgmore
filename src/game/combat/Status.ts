/**
 * 怪物身上的元素状态（任务 3.4，设计 04 §2.1–2.2）：层数、叠满状态（风蚀 / 焚身）、燃烧、元素反应（火旋）。
 *
 * 规则（数值在 data/Elements.ts）：
 * - 元素箭命中叠层：普通 1 层、满蓄 3 层，最多 3 层；4 秒没有同元素命中刷新，层数清零
 * - 叠满 3 层进入叠满状态，按自己的时长计时（风蚀 5 秒、焚身 3 秒），叠满期间的同元素命中重新计时；
 *   同一时间只有一个叠满状态，新的覆盖旧的
 * - 火的命中附加燃烧：每 1 秒一跳，每跳 20% 攻击，3 秒（3 跳）。再次被火命中时燃烧重新计时，跳伤的节奏不重置
 * - 风蚀：受到的所有伤害（箭、燃烧、反应）+15%，算进增伤合计（CombatRules 和这里都读 damageTakenBonus）
 * - 焚身：燃烧伤害 ×2；**进入**焚身的那一刻向 4 米内最近的至多 4 只其他怪物扩散燃烧。
 *   扩散只给燃烧、不给层数，收到的怪不会因此进入焚身，所以不会连锁；焚身持续期间被刷新也不再扩散，
 *   只有焚身结束后再次进入焚身（层数还在时再被火命中，或层数消失后重新叠满）才会再扩散一次
 * - 反应：目标身上已有一种元素的层数（≥ 1 层），被另一种元素的箭命中 → 触发反应，两种元素的层数、叠满状态和燃烧都被消耗，
 *   这一箭的元素不叠层。阶段 3 只有火旋（data/Elements.ts 的 REACTIONS，简化为在目标位置一次范围伤害 + 燃烧）
 * - 燃烧跳伤和反应伤害是"附带伤害"：交给 host.damage 时 HitInfo.elementStacks = 0，MonsterManager 据此不再交回这里叠层，
 *   所以燃烧和反应不会触发新的叠层或反应（不会无限连锁）
 *
 * 计时用帧 dt 累计（计划修订 #83），由组装根每帧调用 update(gdt)；暂停时 gdt = 0，什么都不走。
 * 帧循环里不 new：状态对象走 core/Pool，范围查找用预分配的数组，交给 host 的 HitInfo 复用同一个对象。
 *
 * 纯逻辑，不依赖 Laya（tools/test/elements.test.ts 测试）。怪物、伤害公式都通过结构接口进来，不 import game/actors 的具体类（计划修订 #28）。
 */
import { registerReadout } from "../../core/Debug";
import { Pool } from "../../core/Pool";
import type { Vec2 } from "../../core/Types";
import {
    ELEMENT_STACK_DECAY, ELEMENT_STACK_MAX, ElementResist, NO_ELEMENT, ReactionDef, elementDef, isElemental, reactionOf,
} from "../../data/Elements";
import type { HitInfo, TargetStats } from "../../world/Targets";

/** 计时的容差（秒）：累加 1/60 秒的浮点误差不会让最后一跳燃烧漏掉 */
const TIME_EPS = 1e-6;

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
    /** 上一次交给 showElement 的值（只在变化时调用） */
    shownElement: string;
    shownLevel: number;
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
            burnElement: NO_ELEMENT, burnLeft: 0, burnTick: 0, shownElement: NO_ELEMENT, shownLevel: 0,
        }),
        reset: s => {
            s.target = null;
            s.element = NO_ELEMENT; s.stacks = 0; s.stackLeft = 0;
            s.fullElement = NO_ELEMENT; s.fullLeft = 0;
            s.burnElement = NO_ELEMENT; s.burnLeft = 0; s.burnTick = 0;
            s.shownElement = NO_ELEMENT; s.shownLevel = 0;
        },
    });
    /** 交给 host.damage 的附带伤害命中信息（复用；elementStacks = 0 表示附带伤害，不再叠层） */
    private hit: HitInfo = { amount: 0, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 }, element: NO_ELEMENT, elementStacks: 0 };
    /** 范围查找的结果（预分配，反应和扩散共用；两者不会嵌套，见文件头） */
    private near: StatusTarget[] = [];
    private nearD: number[] = [];
    /** DEBUG 计数 */
    private counts = { burnTicks: 0, reactions: 0, spreads: 0 };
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
     * 元素箭命中（MonsterManager.damage 扣血之后调用；附带伤害不调用）。stacks = 这一箭叠几层（普通 1、满蓄 3）。
     * 目标已经被这一箭打死时只检查反应（反应伤害打周围的怪），不叠层
     */
    onElementHit(target: StatusTarget, element: string, stacks: number) {
        const def = elementDef(element);
        if (!def || !isElemental(element)) return;
        let s = this.byId.get(target.id) ?? null;
        if (s && s.stacks > 0 && s.element !== element) {
            const r = reactionOf(s.element, element);
            if (r) { this.react(s, target, r); return; }
            // 没有反应的组合（阶段 3 不会出现）：新元素顶掉旧层数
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
        if (def.full && s.stacks >= ELEMENT_STACK_MAX) {
            const entering = !(s.fullElement === element && s.fullLeft > 0);
            s.fullElement = element;
            s.fullLeft = def.full.duration;
            if (entering && def.full.spreadRadius > 0 && def.burn) this.spread(target, element, def.full.spreadRadius, def.full.spreadMax);
        }
        this.look(s);
    }

    /**
     * 按命中信息处理一次命中（扣血之后调用）：读 hit.element、hit.elementStacks（不填按 1 层）。
     * 无元素、elementStacks = 0（燃烧、反应这类附带伤害）时什么都不做
     */
    onHit(target: StatusTarget, hit: HitInfo | undefined) {
        if (!hit || !isElemental(hit.element) || hit.elementStacks === 0) return;
        this.onElementHit(target, hit.element as string, hit.elementStacks ?? 1);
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
                if (s.fullLeft <= TIME_EPS) { s.fullLeft = 0; s.fullElement = NO_ELEMENT; }
            }
            if (!t.dead) this.look(s);
        }
        this.compact();
    }

    /** 清空全部状态（读档、换场景时）；目标还活着的恢复显示 */
    clear() {
        for (const s of this.active) {
            const t = s.target;
            if (t && !t.dead && t.showElement && (s.shownLevel !== 0 || s.shownElement !== NO_ELEMENT)) t.showElement(NO_ELEMENT, 0);
            this.pool.release(s);
        }
        this.active.length = 0;
        this.byId.clear();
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

    /** 附带伤害：算伤害（加上目标的风蚀增伤），交给 host（elementStacks = 0） */
    private secondary(t: StatusTarget, skillMul: number, element: string) {
        const bonus = this.damageTakenBonus(t);
        const amount = this.resolver ? this.resolver(t, skillMul, element, bonus) : 1;
        const h = this.hit;
        h.amount = amount;
        h.element = element;
        h.elementStacks = 0;
        h.dir.x = 0; h.dir.z = 0;
        this.host.damage(t, amount, h);
    }

    /** 反应：消耗两种元素的状态，在目标位置造成范围伤害，并按表附加燃烧 */
    private react(s: State, target: StatusTarget, r: ReactionDef) {
        this.counts.reactions++;
        const [a, b] = r.elements;
        s.element = NO_ELEMENT; s.stacks = 0; s.stackLeft = 0;
        if (s.fullElement === a || s.fullElement === b) { s.fullElement = NO_ELEMENT; s.fullLeft = 0; }
        if (s.burnElement === a || s.burnElement === b) { s.burnElement = NO_ELEMENT; s.burnLeft = 0; s.burnTick = 0; }
        const x = target.pos.x, z = target.pos.z;
        const n = this.collect(x, z, r.radius, null, Infinity);
        for (let i = 0; i < n; i++) {
            const v = this.near[i];
            if (v.dead) continue;   // 前面的范围伤害不会打死后面的，但保险起见
            this.secondary(v, r.damageMul, r.damageElement);
            if (r.burn) this.applyBurn(v, r.damageElement);
        }
        this.near.length = 0;
        if (!target.dead) this.look(s);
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
            const empty = s.stacks <= 0 && !(s.fullLeft > 0) && !(s.burnLeft > 0);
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
