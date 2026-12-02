/**
 * 任务管理器（任务 3.8，设计 11 §3.1）：只监听 GameEvents 推进任务进度，不被其他系统直接调用。
 * 纯逻辑，不依赖 Laya，tools/test 直接测。
 *
 * 目标类型（data/Quests 的 QuestGoal）和监听的事件：
 *   kill    monsterKilled（种类 kind 和 / 或刷怪点 spawnId）
 *   reach   reachSpot（锁点 id）；小地名、坐标 + 半径由 update(dt, pos) 每 REACH_CHECK_INTERVAL 秒判断
 *   collect itemGained（来源为 QUEST_ITEM_SOURCE 的不算，避免任务奖励推进别的任务）
 *   talk    talk（NPC id）
 *   use     terrainChanged（cause，可再限定 from / to）
 *   boss    bossKilled（首领 id）
 *   condition（天气、时段）阶段 3 不做：还没有 weatherChanged、timeOfDay 事件
 *
 * 任务状态：未接（表里有、存档里没有）→ 进行中（当前步骤下标 + 本步计数）→ 完成。
 * - 接取：dialogAction 的 id 在任务的 acceptActions 里；或 autoAccept 的任务在新存档（deserialize(undefined)）时自动接取。
 * - 每次接取、计数变化、进入下一步、完成都发 questUpdated { questId, step, done }；完成时 step = 步数（越过最后一步）。
 * - 完成时发奖励：经验交给注入的 rewards.xp，物品交给 rewards.item（组装根接到 Progression、背包和钱包）。
 * - 已经发生过的"一次性事实"（击杀过的首领、到过的锁点）记下来并存档：进入 boss / 锁点步骤时如果已经满足，立即完成。
 *   这两种事件对同一个目标只会发一次（锁点只在第一次进入时发、首领死了就不在了），不记的话先打首领后接任务会卡死。
 * - 追踪：最多 MAX_TRACKED 个；接取时自动追踪（满了就不追踪），完成时移出。tracked() 给 HUD 用。
 * - 对话覆盖：dialogFor(npcId) 返回某个进行中的 talk 步骤指定的对话 id，组装根打开对话前读它（没有时用 NPC 的默认对话）。
 *
 * 存档：Persistent，saveKey "quests"。坏数据逐项跳过。读档不发事件（实现计划 §3.1 第 12 条），HUD 读档后自己刷新。
 *
 * 跨子目录只用结构接口：奖励是回调，小地名查询可以注入（默认用 world/Areas 的 placeAt）。
 * 时间：update 用真实 dt（只是检查频率，不影响结果）。
 */
import type { Persistent } from "../../core/Save";
import { events as globalEvents, EventMap, TypedEmitter } from "../../core/GameEvents";
import { registerReadout } from "../../core/Debug";
import type { Vec2 } from "../../core/Types";
import { MAX_TRACKED, QUESTS, QUEST_ITEM_SOURCE, REACH_CHECK_INTERVAL, QuestDef, QuestGoal, QuestTable } from "../../data/Quests";
import { newPlaceInfo, placeAt } from "../../world/Areas";

/** 完成奖励的接收方（组装根注入） */
export interface QuestRewards {
    /** 加经验（已经算好的值） */
    xp(amount: number): void;
    /** 加物品：素材 id 或 "gold" */
    item(id: string, count: number): void;
    /** 5.15：完成授予世界能力（QuestDef.ability，如游泳、滑翔）。不设时不授予 */
    ability?(id: string): void;
    /** 5.15：完成给出配方（QuestDef.recipe，如御寒裘）。不设时不给 */
    recipe?(id: string): void;
}

export interface QuestManagerOptions {
    rewards: QuestRewards;
    /** 事件总线，默认全局 events（测试注入新的） */
    events?: TypedEmitter<EventMap>;
    /** 任务表，默认 QUESTS（测试注入） */
    table?: QuestTable;
    /** 世界坐标 → 小地名，默认 world/Areas 的 placeAt（测试注入） */
    placeName?: (x: number, z: number) => string;
}

/** 任务状态 */
export type QuestStatus = "none" | "active" | "done";

/** 追踪栏的一条（HUD 用） */
export interface TrackedQuest {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    /** 当前步骤下标 */
    readonly step: number;
    readonly stepCount: number;
    /** 当前步骤的说明 */
    readonly text: string;
    /** 本步已完成的计数和需要的计数（没有计数的目标是 0 / 1） */
    readonly progress: number;
    readonly need: number;
}

/** 存档里一个进行中的任务：步骤下标、本步计数 */
export interface ActiveQuestSave {
    s: number;
    n: number;
}

export interface QuestsSave {
    /** 进行中的任务 */
    active: Record<string, ActiveQuestSave>;
    /** 完成的任务 id（排序） */
    done: string[];
    /** 追踪的任务 id（按追踪先后） */
    tracked: string[];
    /** 击杀过的首领 id（排序） */
    bosses: string[];
    /** 到过的锁点 id（排序） */
    spots: string[];
}

/** 进行中的任务 */
interface Active {
    step: number;
    count: number;
}

/** 一个目标需要的计数 */
function needOf(g: QuestGoal): number {
    if (g.type === "kill" || g.type === "collect" || g.type === "use") return Math.max(1, Math.floor(g.count));
    return 1;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === "object" && !Array.isArray(v);
}

function strList(v: unknown): string[] {
    if (!Array.isArray(v)) return [];
    const out: string[] = [];
    for (const s of v) if (typeof s === "string" && s && out.indexOf(s) < 0) out.push(s);
    return out;
}

export class QuestManager implements Persistent<QuestsSave> {
    readonly saveKey = "quests";
    private readonly ev: TypedEmitter<EventMap>;
    private readonly table: QuestTable;
    private readonly ids: string[];
    private readonly rewards: QuestRewards;
    private readonly placeName: (x: number, z: number) => string;
    private active = new Map<string, Active>();
    private done = new Set<string>();
    private trackedIds: string[] = [];
    private bosses = new Set<string>();
    private spots = new Set<string>();
    /** 到达检查的累计时间；初始为间隔，第一帧就检查 */
    private reachAcc = REACH_CHECK_INTERVAL;
    private unregister: () => void;

    constructor(opts: QuestManagerOptions) {
        this.ev = opts.events || globalEvents;
        this.table = opts.table || QUESTS;
        this.ids = Object.keys(this.table);
        this.rewards = opts.rewards;
        const info = newPlaceInfo();
        this.placeName = opts.placeName || ((x, z) => placeAt(x, z, info).placeName);

        const ev = this.ev;
        ev.on("monsterKilled", this, e => this.advance(g =>
            g.type === "kill" && (g.kind === undefined || g.kind === e.kind) && (g.spawn === undefined || g.spawn === e.spawnId)
            && (g.kind !== undefined || g.spawn !== undefined) ? 1 : 0));
        ev.on("itemGained", this, e => {
            if (e.source === QUEST_ITEM_SOURCE || !(e.count > 0)) return;
            this.advance(g => g.type === "collect" && g.item === e.id ? Math.floor(e.count) : 0);
        });
        ev.on("talk", this, e => this.advance(g => g.type === "talk" && g.npc === e.npcId ? 1 : 0));
        ev.on("terrainChanged", this, e => this.advance(g =>
            g.type === "use" && g.cause === e.cause && (g.from === undefined || g.from === e.from) && (g.to === undefined || g.to === e.to) ? 1 : 0));
        ev.on("reachSpot", this, e => {
            if (!e.spotId) return;
            this.spots.add(e.spotId);
            this.advance(g => g.type === "reach" && g.spot === e.spotId ? 1 : 0);
        });
        ev.on("bossKilled", this, e => {
            if (!e.bossId) return;
            this.bosses.add(e.bossId);
            this.advance(g => g.type === "boss" && g.boss === e.bossId ? 1 : 0);
        });
        ev.on("dialogAction", this, e => {
            for (const id of this.ids) if (this.table[id].acceptActions.indexOf(e.id) >= 0) this.accept(id);
        });

        this.unregister = registerReadout("任务", () =>
            `进行中 ${this.active.size} 完成 ${this.done.size} 追踪 ${this.trackedIds.join(",") || "-"}`);
    }

    // ── 查询 ──

    status(id: string): QuestStatus {
        if (this.done.has(id)) return "done";
        return this.active.has(id) ? "active" : "none";
    }

    /** 进行中任务的当前步骤下标；完成的返回步数；未接的返回 -1 */
    stepOf(id: string): number {
        const a = this.active.get(id);
        if (a) return a.step;
        return this.done.has(id) && this.table[id] ? this.table[id].steps.length : -1;
    }

    /** 进行中任务当前步骤的计数；其他情况 0 */
    countOf(id: string): number {
        const a = this.active.get(id);
        return a ? a.count : 0;
    }

    /** 当前追踪的任务（最多 MAX_TRACKED 个，按追踪先后），HUD 用 */
    tracked(): TrackedQuest[] {
        const out: TrackedQuest[] = [];
        for (const id of this.trackedIds) {
            const a = this.active.get(id), def = this.table[id];
            if (!a || !def) continue;
            const goal = def.steps[a.step].goal;
            out.push({
                id, name: def.name, kind: def.kind, step: a.step, stepCount: def.steps.length,
                text: def.steps[a.step].text, progress: a.count, need: needOf(goal),
            });
        }
        return out;
    }

    /** 和某个 NPC 交谈时应该用的对话 id：进行中的 talk 步骤指定了对话就返回它（按任务表顺序取第一个），否则 null */
    dialogFor(npcId: string): string | null {
        for (const id of this.ids) {
            const a = this.active.get(id);
            if (!a) continue;
            const g = this.table[id].steps[a.step].goal;
            if (g.type === "talk" && g.npc === npcId && g.dialog) return g.dialog;
        }
        return null;
    }

    // ── 操作 ──

    /** 接取任务。未知、已接、已完成时返回 false。接取后自动追踪（没满时） */
    accept(id: string): boolean {
        const def = this.table[id];
        if (!def || !def.steps.length || this.active.has(id) || this.done.has(id)) return false;
        this.active.set(id, { step: 0, count: 0 });
        if (this.trackedIds.length < MAX_TRACKED) this.trackedIds.push(id);
        this.ev.emit("questUpdated", { questId: id, step: 0, done: false });
        this.settle(id);
        return true;
    }

    /** 追踪一个进行中的任务。已经追踪、不是进行中、或已满 MAX_TRACKED 个时返回 false */
    track(id: string): boolean {
        if (!this.active.has(id) || this.trackedIds.indexOf(id) >= 0 || this.trackedIds.length >= MAX_TRACKED) return false;
        this.trackedIds.push(id);
        return true;
    }

    /** 取消追踪 */
    untrack(id: string): void {
        const i = this.trackedIds.indexOf(id);
        if (i >= 0) this.trackedIds.splice(i, 1);
    }

    /**
     * 每帧调用（组装根，真实 dt）：每 REACH_CHECK_INTERVAL 秒按主角位置检查小地名和坐标目标。
     * 没有进行中的 reach 目标时不查小地名。
     */
    update(dt: number, pos: Vec2): void {
        if (dt > 0 && isFinite(dt)) this.reachAcc += dt;
        if (this.reachAcc < REACH_CHECK_INTERVAL || !pos) return;
        this.reachAcc = 0;
        let place: string | null = null;
        this.advance(g => {
            if (g.type !== "reach" || g.spot !== undefined) return 0;
            if (g.place !== undefined) {
                if (place === null) place = this.placeName(pos.x, pos.z);
                return place === g.place ? 1 : 0;
            }
            if (g.x !== undefined && g.z !== undefined && g.r !== undefined) {
                const dx = pos.x - g.x, dz = pos.z - g.z;
                return dx * dx + dz * dz <= g.r * g.r ? 1 : 0;
            }
            return 0;
        });
    }

    destroy(): void {
        this.ev.offAll(this);
        this.unregister();
    }

    // ── 推进 ──

    /** 对每个进行中任务的当前步骤算增量（match 返回 0 = 不相关），推进计数、步骤和完成 */
    private advance(match: (g: QuestGoal) => number): void {
        // 先收集再推进：推进过程中发的事件（奖励的 itemGained 等）可能重入，不在遍历 Map 时改它
        const hits: [string, number][] = [];
        this.active.forEach((a, id) => {
            const d = match(this.table[id].steps[a.step].goal);
            if (d > 0) hits.push([id, d]);
        });
        for (const [id, d] of hits) {
            const a = this.active.get(id);
            if (!a) continue;
            const goal = this.table[id].steps[a.step].goal;
            a.count = Math.min(needOf(goal), a.count + d);
            if (a.count < needOf(goal)) this.ev.emit("questUpdated", { questId: id, step: a.step, done: false });
            else this.settle(id);
        }
    }

    /**
     * 当前步骤满足了就进入下一步（连续满足的步骤一起跳过：已经打过的首领、到过的锁点），最后一步完成时整个任务完成。
     * 每进入一步发一次 questUpdated。
     */
    private settle(id: string): void {
        const def = this.table[id];
        let a = this.active.get(id);
        while (a && (a.count >= needOf(def.steps[a.step].goal) || this.alreadyMet(def.steps[a.step].goal))) {
            if (a.step + 1 >= def.steps.length) {
                this.finish(def);
                return;
            }
            a.step++;
            a.count = 0;
            this.ev.emit("questUpdated", { questId: id, step: a.step, done: false });
            a = this.active.get(id);
        }
    }

    /** 一次性事实已经满足（首领打过、锁点到过） */
    private alreadyMet(g: QuestGoal): boolean {
        if (g.type === "boss") return this.bosses.has(g.boss);
        if (g.type === "reach" && g.spot !== undefined) return this.spots.has(g.spot);
        return false;
    }

    private finish(def: QuestDef): void {
        this.active.delete(def.id);
        this.done.add(def.id);
        this.untrack(def.id);
        this.ev.emit("questUpdated", { questId: def.id, step: def.steps.length, done: true });
        if (def.xp > 0) this.rewards.xp(def.xp);
        for (const it of def.items) if (it.count > 0) this.rewards.item(it.id, it.count);
        // 5.15：完成授予能力（游泳、滑翔）和配方（御寒裘）。谁来执行由组装根注入，测试可不接
        if (def.ability && this.rewards.ability) this.rewards.ability(def.ability);
        if (def.recipe && this.rewards.recipe) this.rewards.recipe(def.recipe);
    }

    // ── 存档 ──

    serialize(): QuestsSave {
        const active: Record<string, ActiveQuestSave> = {};
        for (const id of [...this.active.keys()].sort()) {
            const a = this.active.get(id);
            active[id] = { s: a.step, n: a.count };
        }
        return {
            active,
            done: [...this.done].sort(),
            tracked: this.trackedIds.slice(),
            bosses: [...this.bosses].sort(),
            spots: [...this.spots].sort(),
        };
    }

    /**
     * 读档。undefined = 新存档：清空后自动接取 autoAccept 的任务（不发事件）。
     * 坏数据逐项跳过：不认识的任务 id、步骤下标越界或不是整数、计数不是非负数（计数超过需要的按需要截断）、
     * 同一任务既进行中又完成（按完成算）、追踪的不是进行中的任务或超过上限。
     */
    deserialize(data: QuestsSave | undefined): void {
        this.active.clear();
        this.done.clear();
        this.trackedIds = [];
        this.bosses.clear();
        this.spots.clear();
        this.reachAcc = REACH_CHECK_INTERVAL;
        if (data === undefined) {
            for (const id of this.ids) {
                const def = this.table[id];
                if (!def.autoAccept || !def.steps.length) continue;
                this.active.set(id, { step: 0, count: 0 });
                if (this.trackedIds.length < MAX_TRACKED) this.trackedIds.push(id);
            }
            return;
        }
        if (!isPlainObject(data)) return;
        for (const id of strList(data.done)) if (this.table[id]) this.done.add(id);
        for (const id of strList(data.bosses)) this.bosses.add(id);
        for (const id of strList(data.spots)) this.spots.add(id);
        const act = isPlainObject(data.active) ? data.active : {};
        for (const id of Object.keys(act)) {
            const def = this.table[id], v = act[id];
            if (!def || this.done.has(id) || !isPlainObject(v)) continue;
            const s = v.s, n = v.n;
            if (typeof s !== "number" || s % 1 !== 0 || s < 0 || s >= def.steps.length) continue;
            if (typeof n !== "number" || !isFinite(n) || n < 0) continue;
            this.active.set(id, { step: s, count: Math.min(needOf(def.steps[s].goal) - 1, Math.floor(n)) });
        }
        for (const id of strList(data.tracked)) {
            if (this.active.has(id) && this.trackedIds.length < MAX_TRACKED) this.trackedIds.push(id);
        }
    }
}
