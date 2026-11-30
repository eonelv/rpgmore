/**
 * 任务指引（任务 3.16，计划修订 #105；设计 12 §3 任务目标感叹号、11 §3 主线金色 / 区域故事银色）。
 * 纯逻辑，不依赖 Laya，tools/test/questguide.test.ts 直接测。
 *
 * 做三件事：
 * 1. 把"每条追踪任务的当前步骤"换算成世界位置（GuideTarget），给小地图、大地图画感叹号，给任务栏算距离：
 *    talk → NPC 站位；boss → 巢穴中心；reach.spot → 锁点中心；reach.place → 小地名格子中心（world/Areas 的 placeCenter）；
 *    reach 坐标 → 那个坐标；kill.spawn → 该刷怪点；kill.kind → 离主角最近的该种类刷怪点（先看 guide 列的；杀光、等复活的跳过）；
 *    use、collect → 没有固定位置（has = false，地图不画、任务栏不显示距离）。
 *    引用的 NPC、巢穴、锁点、刷怪点在场景里找不到时也是 has = false。
 * 2. NPC 头顶感叹号：npcMark(npcId) 返回 "main"（金色）、"area"（银色）或 null。规则见 npcMark 的注释。
 * 3. 每帧 update(px, pz) 只算距离（不 new）；目标位置和 NPC 标记只在 refresh 时重算
 *    （组装根在 questUpdated 和读档之后调用 refresh，和任务栏的 refresh 一起）。
 *    kill.kind 的"最近刷怪点"也只在 refresh 时按当时的主角位置挑：每杀一只发一次 questUpdated，所以会跟着更新。
 *
 * 不做一键前往、自动寻路（计划修订 #105，用户决定）。
 *
 * 跨子目录只用结构接口（计划修订 #28）：任务来源（QuestManager 满足）、NPC 站位（NpcSpawn 满足）、
 * 巢穴（BossLairInfo 满足）、锁点查询（LockStampRegistry.byId 满足）、刷怪点（SpawnInfo 满足）都由构造参数注入。
 */
import { MAX_TRACKED, QUESTS, QuestGoal, QuestTable } from "../../data/Quests";
import { DIALOGS, DialogTable } from "../../data/Dialogs";
import { NPCS, NpcDef } from "../../data/Npcs";
import { placeCenter } from "../../world/Areas";

/** 世界里的一个点（米） */
export interface GuidePoint { readonly x: number; readonly z: number }

/** 任务来源（game/quest/QuestManager 满足） */
export interface GuideQuestSource {
    tracked(): readonly { readonly id: string; readonly step: number }[];
    status(id: string): string;
    stepOf(id: string): number;
}

export interface QuestGuideOptions {
    quests: GuideQuestSource;
    /** NPC 站位（editor/TownCollector.collectNpcs 的结果，NpcSpawn 满足） */
    npcs: readonly { readonly npcId: string; readonly x: number; readonly z: number }[];
    /** 首领巢穴（editor/BossCollector.collect 的结果，BossLairInfo 满足） */
    lairs: readonly { readonly bossId: string; readonly x: number; readonly z: number }[];
    /** 锁点 id → 中心（LockStampRegistry.byId 满足）；没有返回 null */
    spot: (id: string) => GuidePoint | null;
    /** 刷怪点（SpawnRegistry.all，SpawnInfo 满足） */
    spawns: readonly { readonly id: string; readonly kind: string; readonly x: number; readonly z: number }[];
    /**
     * 刷怪点的怪已经全部被杀、还在等复活（SpawnTimers.cleared 满足）。kill.kind 挑最近的刷怪点时跳过这些；
     * 同种类的刷怪点全部清空时仍然指向最近的那个（等它复活）。不传 = 不跳过
     */
    spawnCleared?: (id: string) => boolean;
    /** 小地名 → 格子中心，默认 world/Areas 的 placeCenter（测试注入） */
    place?: (name: string) => GuidePoint | null;
    /** 任务表、对话表、NPC 表，默认 data/ 里的（测试注入） */
    table?: QuestTable;
    dialogs?: DialogTable;
    npcDefs?: Readonly<Record<string, NpcDef>>;
}

/** 一条追踪任务的目标（对象在构造时建好，refresh 只改字段） */
export interface GuideTarget {
    questId: string;
    /** 主线（金色感叹号）；否则银色 */
    main: boolean;
    /** 当前步骤下标 */
    step: number;
    /** 有没有位置 */
    has: boolean;
    x: number;
    z: number;
    /** 离主角的水平距离（米），update 时算；没有位置时为 -1 */
    dist: number;
}

/** NPC 头顶感叹号：main = 金色，area = 银色，null = 不显示 */
export type NpcMark = "main" | "area" | null;

/**
 * 一个目标在不需要主角位置时的固定位置；kill.kind 要按主角位置挑，这里返回 null（由 QuestGuide 处理）。
 * 导出给测试和 unlocatedSteps 用。
 */
export function goalPoint(g: QuestGoal, o: Pick<QuestGuideOptions, "npcs" | "lairs" | "spot" | "spawns" | "place">): GuidePoint | null {
    switch (g.type) {
        case "talk": {
            for (const n of o.npcs) if (n.npcId === g.npc) return n;
            return null;
        }
        case "boss": {
            for (const l of o.lairs) if (l.bossId === g.boss) return l;
            return null;
        }
        case "reach": {
            if (g.spot !== undefined) return o.spot(g.spot);
            if (g.place !== undefined) return (o.place || placeCenter)(g.place);
            if (g.x !== undefined && g.z !== undefined) return { x: g.x, z: g.z };
            return null;
        }
        case "kill": {
            if (g.spawn === undefined) return null;
            for (const s of o.spawns) if (s.id === g.spawn) return s;
            return null;
        }
        default:
            // use、collect：没有固定地点（砍灌木、收集橡木在哪里都行）
            return null;
    }
}

/** 这个目标类型有没有可能有位置（use、collect 永远没有） */
export function goalLocatable(g: QuestGoal): boolean {
    return g.type !== "use" && g.type !== "collect";
}

/** 任务表里没有位置的步骤："任务id#步骤下标 类型"（日志、测试用） */
export function unlocatedSteps(table: QuestTable): string[] {
    const out: string[] = [];
    for (const id of Object.keys(table)) {
        table[id].steps.forEach((s, i) => { if (!goalLocatable(s.goal)) out.push(`${id}#${i} ${s.goal.type}`); });
    }
    return out;
}

/** 从一段对话出发（沿 goto）能触发的全部动作 id */
function reachableActions(start: string, dialogs: DialogTable): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        const d = dialogs[id];
        if (!d || !d.choices) continue;
        for (const c of d.choices) {
            if (c.action && out.indexOf(c.action) < 0) out.push(c.action);
            if (c.goto) stack.push(c.goto);
        }
    }
    return out;
}

export class QuestGuide {
    /** 追踪任务的目标（前 count 个有效，顺序和 tracked() 相同） */
    readonly targets: GuideTarget[] = [];
    count = 0;
    /** 有位置的目标（地图画感叹号用）。只在 refresh 时重建 */
    markers: GuideTarget[] = [];

    private readonly o: QuestGuideOptions;
    private readonly table: QuestTable;
    /** NPC id → 从它的默认对话能接的任务 id（构造时算一次） */
    private readonly offers = new Map<string, string[]>();
    private marks = new Map<string, NpcMark>();

    constructor(opts: QuestGuideOptions) {
        this.o = opts;
        this.table = opts.table || QUESTS;
        const dialogs = opts.dialogs || DIALOGS, defs = opts.npcDefs || NPCS;
        const ids = Object.keys(this.table);
        for (const npcId of Object.keys(defs)) {
            const acts = reachableActions(defs[npcId].dialog, dialogs);
            const qs = ids.filter(q => this.table[q].acceptActions.some(a => acts.indexOf(a) >= 0));
            if (qs.length) this.offers.set(npcId, qs);
        }
        for (let i = 0; i < MAX_TRACKED; i++) this.targets.push({ questId: "", main: false, step: 0, has: false, x: 0, z: 0, dist: -1 });
    }

    /**
     * 重算目标位置和 NPC 标记（questUpdated、读档之后调用，不要每帧调）。
     * px, pz 是主角位置：kill.kind 挑最近的刷怪点用，顺便算一次距离
     */
    refresh(px: number, pz: number): void {
        const list = this.o.quests.tracked();
        this.count = Math.min(list.length, this.targets.length);
        this.markers = [];
        for (let i = 0; i < this.count; i++) {
            const t = this.targets[i], q = list[i], def = this.table[q.id];
            t.questId = q.id;
            t.step = q.step;
            t.main = !!def && def.kind === "main";
            const goal = def && def.steps[q.step] ? def.steps[q.step].goal : null;
            const p = goal ? this.pointFor(goal, px, pz) : null;
            t.has = !!p;
            t.x = p ? p.x : 0;
            t.z = p ? p.z : 0;
            if (t.has) this.markers.push(t);
        }
        this.update(px, pz);
        this.refreshMarks();
    }

    /** 每帧：算每个目标离主角的距离（不分配内存） */
    update(px: number, pz: number): void {
        for (let i = 0; i < this.count; i++) {
            const t = this.targets[i];
            t.dist = t.has ? Math.hypot(t.x - px, t.z - pz) : -1;
        }
    }

    /** 某个追踪任务的目标距离（米）；没追踪或没有位置返回 -1。任务栏用（ui/QuestTracker 的 QuestDistanceSource） */
    distanceOf(questId: string): number {
        for (let i = 0; i < this.count; i++) if (this.targets[i].questId === questId) return this.targets[i].dist;
        return -1;
    }

    /**
     * NPC 头顶的感叹号（refresh 时算好）。规则：
     * - 要找他：某个进行中的任务（不管追没追踪）当前步骤是和他交谈（talk.npc = 他）——包括"回来交任务"的最后一步。
     *   这里直接看任务表的 talk 目标，不用 QuestManager.dialogFor：dialogFor 只返回指定了 dialog 的步骤，
     *   main1 第 2 步"和驿丞说说话"没有 dialog 字段，用 dialogFor 会漏掉。
     * - 可接：某个未接（status = "none"）的任务，它的 acceptActions 出现在这个 NPC 默认对话（沿 goto 能走到的全部对话）的选项里。
     *   例如驿丞默认对话 → "问问失踪的女儿" → "记下这件事"（quest.town1.note），所以没接 town1 时驿丞头顶有感叹号。
     *   铁匠的 quest.main1.bow 不是任何任务的 acceptActions，不算。
     * 颜色：涉及的任务里有主线就是金色（main），否则银色（area）。
     */
    npcMark(npcId: string): NpcMark {
        return this.marks.get(npcId) || null;
    }

    private refreshMarks(): void {
        const marks = new Map<string, NpcMark>();
        const put = (npcId: string, main: boolean) => {
            if (main || !marks.has(npcId)) marks.set(npcId, main ? "main" : "area");
        };
        const qs = this.o.quests;
        for (const id of Object.keys(this.table)) {
            const def = this.table[id];
            if (qs.status(id) !== "active") continue;
            const s = qs.stepOf(id), step = def.steps[s];
            if (step && step.goal.type === "talk") put(step.goal.npc, def.kind === "main");
        }
        this.offers.forEach((list, npcId) => {
            for (const id of list) if (qs.status(id) === "none") put(npcId, this.table[id].kind === "main");
        });
        this.marks = marks;
    }

    private pointFor(g: QuestGoal, px: number, pz: number): GuidePoint | null {
        if (g.type === "kill" && g.spawn === undefined && g.kind !== undefined) {
            // 顺序：guide 列的刷怪点里还有活怪的最近一个 → 同种类还有活怪的最近一个 → 同种类最近的一个（全清空了，等复活）
            const cleared = this.o.spawnCleared;
            const pick = (ok: (s: { id: string; kind: string }) => boolean): GuidePoint | null => {
                let best: GuidePoint | null = null, bestD = Infinity;
                for (const s of this.o.spawns) {
                    if (s.kind !== g.kind || !ok(s)) continue;
                    const d = (s.x - px) * (s.x - px) + (s.z - pz) * (s.z - pz);
                    if (d < bestD) { bestD = d; best = s; }
                }
                return best;
            };
            const alive = (s: { id: string }) => !cleared || !cleared(s.id);
            const pref = g.guide;
            return (pref && pref.length ? pick(s => pref.indexOf(s.id) >= 0 && alive(s)) : null) || pick(alive) || pick(() => true);
        }
        return goalPoint(g, this.o);
    }
}
