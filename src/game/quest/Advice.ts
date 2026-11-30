/**
 * 当前建议（"除任务外该去哪、干什么"）的计算：按 data/Advice 的表和注入的查询，算出现在适用的建议。
 *
 * - adviceApplies(def, q)：一条建议的条件是不是全部满足；
 * - currentAdvice(defs, q, touch)：全部适用的建议（表的顺序 = 优先级），去掉和追踪任务重复的；兜底（fallback）只在别的都不适用时出。
 *   "N 处金色问号"的 N 不算已经被前面的具体建议（风车顶宝箱、灌木迷宫……）或追踪任务指着的锁点，一个都不剩时这条不出；
 * - AdviceState：每 ADVICE_INTERVAL 秒（真实时间）重算一次，结果变了 revision +1。组装根每帧调 update(dt)，
 *   任务栏下面的建议行读 top，说明面板"当前建议"页读 list。
 *
 * 跨 game 子目录只用注入的查询（计划修订 #28）：能力、锁点、家园、首领、坐骑、任务、装备、地图问号都由组装根接。
 * 不依赖 Laya，tools/test/advice.test.ts 测。
 */
import { ADVICE, AdviceCond, AdviceDef } from "../../data/Advice";
import { QUALITY_ORDER } from "../../data/Items";
import type { QuestGoal } from "../../data/Quests";

/** 多久重算一次（秒） */
export const ADVICE_INTERVAL = 1;

/** 建议的条件要读的状态（组装根注入） */
export interface AdviceQueries {
    hasAbility(id: string): boolean;
    /** 到过这个锁点（LockSpots.hasReached） */
    reached(spotId: string): boolean;
    homeOpen(): boolean;
    /** 家园建筑等级（Home.level） */
    buildingLevel(id: string): number;
    bossDefeated(id: string): boolean;
    hasMount(id: string): boolean;
    /** "none" | "active" | "done"（QuestManager.status） */
    questStatus(id: string): string;
    /** 背包里有比身上好的装备（hasBetterGear） */
    betterGear(): boolean;
    /** 地图上的金色问号：看见了、现在能去、还没到过的锁点 id */
    openSpots(): readonly string[];
    /** 追踪中任务的当前目标（trackedTargets 的结果）："spot:id"、"place:名字"、"npc:id" */
    trackedTargets(): readonly string[];
}

/** 一条当前建议 */
export interface AdviceItem {
    readonly id: string;
    readonly text: string;
}

function condHolds(c: AdviceCond, q: AdviceQueries): boolean {
    switch (c.type) {
        case "ability": return q.hasAbility(c.id);
        case "reached": return q.reached(c.id);
        case "homeOpen": return q.homeOpen();
        case "built": return c.ids.some(id => q.buildingLevel(id) > 0);
        case "boss": return q.bossDefeated(c.id);
        case "mount": return q.hasMount(c.id);
        case "quest": return q.questStatus(c.id) === c.status;
        case "betterGear": return q.betterGear();
        case "openSpots": return q.openSpots().length >= c.min;
    }
}

/** 这条建议的条件是不是全部满足（not 取反） */
export function adviceApplies(def: Pick<AdviceDef, "when">, q: AdviceQueries): boolean {
    for (const c of def.when) if (condHolds(c, q) === !!c.not) return false;
    return true;
}

/**
 * 现在适用的全部建议（顺序 = 表的顺序）。
 * 和追踪任务重复（targets 里有一个是追踪任务的当前目标）的不出；openSpots 的个数去掉前面已经出了的具体锁点和追踪任务指着的锁点；
 * 兜底只在没有别的建议时出
 */
export function currentAdvice(defs: readonly AdviceDef[], q: AdviceQueries, touch: boolean): AdviceItem[] {
    const tracked = q.trackedTargets();
    const covered = new Set<string>(tracked);
    const out: AdviceItem[] = [];
    let fallback: AdviceDef | null = null;
    for (const d of defs) {
        if (d.fallback) { if (!fallback && adviceApplies(d, q)) fallback = d; continue; }
        if (!adviceApplies(d, q)) continue;
        if (d.targets && d.targets.some(t => tracked.indexOf(t) >= 0)) continue;
        let n = 0;
        if (d.when.some(c => c.type === "openSpots")) {
            n = q.openSpots().filter(id => !covered.has(`spot:${id}`)).length;
            if (n === 0) continue;
        }
        if (d.targets) for (const t of d.targets) covered.add(t);
        out.push({ id: d.id, text: adviceText(d, touch, n) });
    }
    if (out.length === 0 && fallback) out.push({ id: fallback.id, text: adviceText(fallback, touch, 0) });
    return out;
}

/** 建议的文字：手机用 touchText（没写时同电脑），{n} 换成数量 */
export function adviceText(d: Pick<AdviceDef, "text" | "touchText">, touch: boolean, n: number): string {
    const s = touch && d.touchText ? d.touchText : d.text;
    return s.replace("{n}", String(n));
}

/** 任务目标 → 建议 targets 的写法（talk → npc、reach.spot → spot、reach.place → place；其他目标没有可比的东西） */
export function goalTarget(g: QuestGoal): string | null {
    if (g.type === "talk") return `npc:${g.npc}`;
    if (g.type === "reach") return g.spot !== undefined ? `spot:${g.spot}` : g.place !== undefined ? `place:${g.place}` : null;
    return null;
}

/** 追踪中任务的当前目标（tracked 是 QuestManager.tracked() 的 id 和 step，goalOf 查任务表） */
export function trackedTargets(tracked: readonly { id: string; step: number }[],
    goalOf: (questId: string, step: number) => QuestGoal | null): string[] {
    const out: string[] = [];
    for (const t of tracked) {
        const g = goalOf(t.id, t.step);
        const k = g ? goalTarget(g) : null;
        if (k) out.push(k);
    }
    return out;
}

// ───────────────────────── 更好的装备（简单判断） ─────────────────────────

/** 判断要用的装备字段（ItemInstance 的子集） */
export interface GearLike {
    readonly slot: string;
    readonly quality: string;
    readonly level: number;
}

function qualityRank(q: string): number {
    return (QUALITY_ORDER as readonly string[]).indexOf(q);
}

/** a 比 b 好：品质更高；品质相同时等级更高 */
export function gearBetter(a: GearLike, b: GearLike): boolean {
    const ra = qualityRank(a.quality), rb = qualityRank(b.quality);
    return ra > rb || (ra === rb && a.level > b.level);
}

/**
 * 背包里有没有比身上好的装备（简单判断，不看词条；不用 ui/panels/Compare 的整体属性对比）：
 * - 弓、衣服：对应的槽空着，或者背包里这件比身上那件好（gearBetter）；
 * - 饰品：两个槽有一个空着，或者比身上较差的那件好。
 * @param equipped 部位 → 身上这个部位的装备（饰品两件；空槽不放）
 */
export function hasBetterGear(bag: readonly GearLike[], equipped: (slot: string) => readonly GearLike[]): boolean {
    for (const it of bag) {
        const on = equipped(it.slot);
        const slots = it.slot === "trinket" ? 2 : 1;
        if (on.length < slots) return true;
        let worst = on[0];
        for (const e of on) if (gearBetter(worst, e)) worst = e;
        if (gearBetter(it, worst)) return true;
    }
    return false;
}

// ───────────────────────── 定时重算 ─────────────────────────

export class AdviceState {
    /** 全部适用的建议（新数组，变了才换） */
    list: readonly AdviceItem[] = [];
    /** 结果每变一次 +1 */
    revision = 0;
    private acc = ADVICE_INTERVAL;   // 第一次 update 就算

    constructor(private q: AdviceQueries, private touch: boolean, private defs: readonly AdviceDef[] = ADVICE) { }

    /** 优先级最高的一条；没有时 null */
    get top(): AdviceItem | null { return this.list.length > 0 ? this.list[0] : null; }

    /** 每帧调用（真实 dt）：累计到 ADVICE_INTERVAL 才重算。返回这次结果有没有变 */
    update(dt: number): boolean {
        if (dt > 0 && isFinite(dt)) this.acc += dt;
        if (this.acc < ADVICE_INTERVAL) return false;
        this.acc = 0;
        return this.refresh();
    }

    /** 马上重算（读档后、测试）。返回结果有没有变 */
    refresh(): boolean {
        const next = currentAdvice(this.defs, this.q, this.touch);
        const same = next.length === this.list.length && next.every((a, i) => a.id === this.list[i].id && a.text === this.list[i].text);
        if (same) return false;
        this.list = next;
        this.revision++;
        return true;
    }
}
