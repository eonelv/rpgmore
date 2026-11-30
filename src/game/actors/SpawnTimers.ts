/**
 * 刷怪点复活计时（设计 09 §6，任务 2.6）。纯逻辑，不依赖 Laya（实现计划 §3.4），tools/test/spawns.test.ts 直接测试。
 *
 * 规则：
 * - 每个刷怪点记"哪几只（序号 i，和 world/Spawns 的 spawnPosition 同一个序号）被杀了"和"离复活还有多少秒"。
 *   每杀一只就把剩余时间重新设为 SPAWN_RESPAWN_SECONDS（5 分钟）。清空时最后一只被杀的那一刻就是"清空"，
 *   所以"清空后 5 分钟复活"成立；只杀一部分时，被杀的那几只也要等计时（理由见 docs/进度/2.6.md 决定 3）。
 * - 剩余时间归零时整条记录删除：这个刷怪点被杀的怪全部复活。复活只在块加载（含推迟后补刷）时发生，
 *   主角一直待在旁边时不会当面刷出来（和 1.10a 之前"打死的怪在块重新加载时再刷"一致）。
 * - 野外随机怪（spawnId 为 null）不经过这里，沿用原来的逻辑（设计 09 §6 最后一行）。
 *
 * 时间来源（计划修订 #83）：组装根每帧调用 tick(dt)，dt 是真实帧时间（不受顿帧和子弹时间影响），
 * 和 SaveManager.addPlayTime 同一个 dt。不用 Date.now 差值，系统时间回拨、往前调都不影响；离线期间不计时（设计 09 §6 已注明）。
 *
 * 存档（saveKey "spawns"）：只存还在计时的刷怪点 `{ 刷怪点 id: { t: 剩余时间（0.1 秒，整数）, k: [被杀的序号] } }`。
 * 存剩余时间而不是绝对时刻，读档时不依赖 playTime 的恢复顺序。
 *
 * 刷怪点 id 是编辑器节点名（editor/SpawnPoint.toInfo）。重名或空名的刷怪点无法区分，不计时（按旧逻辑每次加载都刷），
 * 构造时在控制台警告一次。
 *
 * 3.15：精英营地（SpawnInfo.elite）的复活时间是 ELITE_CAMP_RESPAWN_SECONDS（30 分钟，设计 09 §6），其余仍是 5 分钟。
 * 普通刷怪点里按 5% 替换出来的精英不算精英营地，按普通刷怪点 5 分钟复活（设计 09 §6 的"精英营地"一行只说营地）。
 * 存档格式不变；读档时剩余时间按这个刷怪点自己的复活时间截断。
 */
import type { Persistent } from "../../core/Save";
import { ELITE_CAMP_RESPAWN_SECONDS, SPAWN_RESPAWN_SECONDS, SPAWN_SAVE_MAX, SPAWN_SAVE_PRECISION } from "../../data/Monsters";

/** 计时器要知道的刷怪点（world/Spawns 的 SpawnInfo 满足） */
export interface TimedSpawn {
    readonly id: string;
    readonly count: number;
    /** 精英营地：复活 30 分钟（3.15）；不填按普通刷怪点 */
    readonly elite?: boolean;
}

/** 这个刷怪点被杀后多久复活（秒）：精英营地 30 分钟，其余 5 分钟（设计 09 §6） */
export function respawnSeconds(s: Pick<TimedSpawn, "elite">): number {
    return s.elite ? ELITE_CAMP_RESPAWN_SECONDS : SPAWN_RESPAWN_SECONDS;
}

/** 一个刷怪点的存档记录 */
export interface SpawnTimerSave {
    /** 离复活的剩余时间，单位 1 / SPAWN_SAVE_PRECISION 秒（整数，向上取整） */
    t: number;
    /** 被杀的序号（升序、不重复） */
    k: number[];
}

/** 存档：刷怪点 id → 记录 */
export type SpawnTimersSave = Record<string, SpawnTimerSave>;

interface Entry {
    /** 剩余秒数 */
    left: number;
    /** 被杀的序号 */
    killed: Set<number>;
}

const finite = (v: unknown): v is number => typeof v === "number" && isFinite(v);

export class SpawnTimers implements Persistent<SpawnTimersSave> {
    readonly saveKey = "spawns";
    /** 计时中的刷怪点（按最近一次击杀的先后，最新的在最后） */
    private entries = new Map<string, Entry>();
    /** 可以计时的刷怪点：id → 怪物数量（重名、空名的不在里面） */
    private known = new Map<string, number>();
    /** 可以计时的刷怪点：id → 复活时间（秒，3.15） */
    private respawn = new Map<string, number>();
    /** 重名或空名、不计时的刷怪点 id（DEBUG、测试） */
    readonly untracked: string[] = [];
    /** 每次读档 +1：MonsterManager 据此把读档前已经刷出来、但其实还在计时的怪收回 */
    private _loads = 0;

    constructor(spawns: readonly TimedSpawn[]) {
        const seen = new Map<string, number>();
        for (const s of spawns) seen.set(s.id, (seen.get(s.id) ?? 0) + 1);
        seen.forEach((n, id) => {
            if (id === "" || n > 1) this.untracked.push(id);
        });
        for (const s of spawns) {
            if (this.untracked.indexOf(s.id) >= 0) continue;
            this.known.set(s.id, s.count);
            this.respawn.set(s.id, respawnSeconds(s));
        }
        if (this.untracked.length > 0) {
            console.warn(`[Spawns] 刷怪点重名或没有名字，不计复活时间（每次块加载都刷）：${this.untracked.map(id => `"${id}"`).join("、")}`);
        }
    }

    /** 读档次数（MonsterManager 比较它决定要不要收回已刷出的怪） */
    get loads(): number { return this._loads; }

    /** 计时中的刷怪点数（DEBUG） */
    get count(): number { return this.entries.size; }

    /** 这个刷怪点的第 slot 只现在不能刷（被杀了、还没到复活时间）。spawnId 为 null（野外怪）总是 false */
    blocked(spawnId: string | null, slot: number): boolean {
        if (spawnId === null) return false;
        const e = this.entries.get(spawnId);
        return e !== undefined && e.killed.has(slot);
    }

    /** 这个刷怪点的怪全部被杀、还没复活（任务指引跳过它，game/quest/QuestGuide）。不计时的刷怪点总是 false */
    cleared(spawnId: string): boolean {
        const e = this.entries.get(spawnId), n = this.known.get(spawnId);
        return e !== undefined && n !== undefined && e.killed.size >= n;
    }

    /** 离这个刷怪点复活还有多少秒；没在计时返回 0（DEBUG、测试） */
    remaining(spawnId: string): number {
        const e = this.entries.get(spawnId);
        return e ? e.left : 0;
    }

    /** 刷怪点的第 slot 只被杀：记下序号，剩余时间重设为复活时间（普通 5 分钟、精英营地 30 分钟）。野外怪、不计时的刷怪点、越界序号忽略 */
    killed(spawnId: string | null, slot: number) {
        if (spawnId === null) return;
        const count = this.known.get(spawnId);
        if (count === undefined || !(slot >= 0 && slot < count && Math.floor(slot) === slot)) return;
        let e = this.entries.get(spawnId);
        if (e) this.entries.delete(spawnId);        // 重新插到最后（存档超过上限时丢最早的）
        else e = { left: 0, killed: new Set<number>() };
        e.killed.add(slot);
        e.left = this.respawn.get(spawnId) ?? SPAWN_RESPAWN_SECONDS;
        this.entries.set(spawnId, e);
    }

    /** 每帧调用，dt 是真实帧时间（秒）。到时间的刷怪点删掉记录（下次块加载时全部复活） */
    tick(dt: number) {
        if (!(dt > 0) || !isFinite(dt)) return;
        this.entries.forEach((e, id) => {
            e.left -= dt;
            if (e.left <= 0) this.entries.delete(id);
        });
    }

    serialize(): SpawnTimersSave {
        const out: SpawnTimersSave = {};
        const ids: string[] = [];
        this.entries.forEach((_e, id) => ids.push(id));
        // 超过上限时只存最近击杀的（早的那些读档后提前复活，不会出错）
        for (let i = Math.max(0, ids.length - SPAWN_SAVE_MAX); i < ids.length; i++) {
            const e = this.entries.get(ids[i])!;
            const k: number[] = [];
            e.killed.forEach(s => k.push(s));
            k.sort((a, b) => a - b);
            out[ids[i]] = { t: Math.ceil(e.left * SPAWN_SAVE_PRECISION), k };
        }
        return out;
    }

    /**
     * 恢复。坏数据逐条丢弃，不抛异常：
     * - 不是对象 → 全部清空；
     * - 刷怪点 id 不在当前场景里（被删、改名）或不计时（重名）→ 丢弃这条，下次保存时就从存档里消失；
     * - t 不是正的有限数 → 丢弃；t 超过这个刷怪点的复活时间（改过存档、常量调小、精英营地改回普通）→ 截到复活时间；
     * - k 不是数组 → 丢弃；序号不是整数、越界（刷怪点数量改小）、重复的去掉；去掉后为空 → 丢弃
     */
    deserialize(data: SpawnTimersSave | undefined): void {
        this.entries.clear();
        this._loads++;
        if (!data || typeof data !== "object" || Array.isArray(data)) return;
        for (const id of Object.keys(data)) {
            const count = this.known.get(id);
            const r = data[id];
            if (count === undefined || !r || typeof r !== "object") continue;
            if (!finite(r.t) || r.t <= 0 || !Array.isArray(r.k)) continue;
            const killed = new Set<number>();
            for (const s of r.k) if (finite(s) && Math.floor(s) === s && s >= 0 && s < count) killed.add(s);
            if (killed.size === 0) continue;
            const max = this.respawn.get(id) ?? SPAWN_RESPAWN_SECONDS;
            this.entries.set(id, { left: Math.min(max, r.t / SPAWN_SAVE_PRECISION), killed });
        }
    }

    /** DEBUG 读数 */
    describe(): string {
        return `复活计时 ${this.entries.size}`;
    }
}
