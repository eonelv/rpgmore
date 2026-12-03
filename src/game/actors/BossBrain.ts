/**
 * 首领战的纯逻辑（任务 3.6）：首领状态机 BossBrain、首杀和复活记录 BossRecords（存档）、火焰区域 FireZones、
 * 全场火焰的安全区位置 safeZones、首领属性 bossStats。规则来自设计 09 §5.1，数值在 data/Bosses.ts。
 *
 * BossBrain 的状态：
 * - idle：没在战斗（满血，在巢穴中心闲逛）。受到的伤害一律忽略
 * - fight：战斗中。按阶段轮流放技能；生命降到下一阶段的阈值（60%、25%）时切换阶段
 * - transition：阶段切换，无敌 2 秒（伤害忽略、不放技能），结束后回到 fight
 * - dead：被打死
 * 规则：
 * - 一次伤害最多把生命打到下一阶段的阈值（不会一箭跳过整个阶段），这一下之后进入 transition；正在前摇的技能取消
 * - 狂暴：战斗满 5 分钟起，攻击每 30 秒 +20%（data/Bosses 的 enrageMul），阶段切换期间也计时
 * - 失败（主角死亡）或脱战：reset()，回满血、回到第 1 阶段、idle
 * - 首领机制（5.9，game/actors/bosses/）可以设 immune（潜在水里、在空中盘旋：伤害一律忽略）和 atkMulExt（雷暴 ×1.5），
 *   以及给 HUD 血条看的 mirrors、airborne、diving；reset() 时都恢复默认
 *
 * 计时都用帧 dt 累计（计划修订 #83）：战斗内（技能、无敌、狂暴、火焰区域）用敌人 dt（edt），复活计时用真实 dt。
 * 帧循环里不 new：命中结果、火焰区域都复用预分配的对象。
 * 不依赖 Laya（tools/test/boss.test.ts 直接测试）；只 import data/、core/ 和 game/combat/Stats 的函数与类型（计划修订 #28、#86）。
 */
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    BOSS_ENRAGE_START, BOSS_FIRE_ZONE_MAX, BOSS_PHASE_INVULN, BOSS_PHASE_THRESHOLDS, BOSS_SAVE_KEY, BOSS_SAVE_PRECISION,
    BossDef, BossSkillDef, bossDef, bossKey, enrageMul,
} from "../../data/Bosses";
import { DropContext, DropResult, rollSourceDrop } from "../../data/Drops";
import { Stats, monsterStats } from "../combat/Stats";

/** 计时的容差（秒）：累加 1/60 秒的浮点误差不会让最后一跳漏掉（同 game/combat/Status） */
const TIME_EPS = 1e-6;

/** 首领属性：生命 = 普通怪标准生命 × 40，攻击 = 普通怪标准攻击 × 2（设计 02 §3.1 的 areaBoss 档，body 的倍数为 1） */
export function bossStats(def: BossDef): Stats {
    return monsterStats(def.body, def.level, "areaBoss");
}

// ───────────────────────── 状态机 ─────────────────────────

export type BossState = "idle" | "fight" | "transition" | "dead";

/**
 * tick() 的结果：
 * - skillStart：这一帧开始一个技能的前摇（skill 是它），画预警
 * - skillHit：技能前摇结束（resolved 是它），结算伤害和效果
 * - phaseStart：阶段切换的无敌结束，开始新阶段
 */
export type BossTickEvent = "none" | "skillStart" | "skillHit" | "phaseStart";

/** damage() 的结果（复用同一个对象，读完就丢） */
export interface BossHitResult {
    /** 实际扣掉的生命（无敌、没在战斗时为 0；跨阈值时只扣到阈值） */
    dealt: number;
    /** 这一下进入了新阶段（开始 2 秒无敌） */
    phaseChanged: boolean;
    /** 这一下打死了 */
    killed: boolean;
    /** 这一下取消了正在前摇的技能（阶段切换时）：调用方收起预警 */
    cancelled: BossSkillDef | null;
}

export class BossBrain {
    state: BossState = "idle";
    /** 当前阶段 0、1、2 */
    phase = 0;
    /** 当前生命 */
    hp: number;
    /** 这场战斗进行了多久（秒，含阶段切换） */
    fightTime = 0;
    /** 无敌剩余（秒） */
    invulnLeft = 0;
    /** 正在前摇的技能；null = 没在放技能 */
    skill: BossSkillDef | null = null;
    /** 当前技能前摇进行了多久（秒） */
    windup = 0;
    /** 最近一次 skillHit 结算的技能 */
    resolved: BossSkillDef | null = null;
    /** 距离下一个技能的间隔还剩多久（秒） */
    gapLeft = 0;
    /**
     * 机制无敌（5.9）：首领机制设置（寒潭蛟潜在水里、雷翼苍鹏在空中盘旋）。为 true 时 damage() 什么都不扣。
     * 和阶段切换的无敌（transition）是两回事：不影响状态、技能、计时。默认 false，3.6 的两个首领从来不设
     */
    immune = false;
    /** 机制给的攻击倍数（5.9，雷翼苍鹏雷暴天 1.5），和狂暴相乘。默认 1 */
    atkMulExt = 1;
    /** 场上的镜像数（5.9 镜中客，机制设置；HUD 血条读，ui/BossBar 的 BossBarTarget.mirrors） */
    mirrors = 0;
    /** 在空中盘旋（5.9 雷翼苍鹏，打不着；BossBarTarget.airborne） */
    airborne = false;
    /** 正在俯冲（5.9 雷翼苍鹏，可以反击；BossBarTarget.diving） */
    diving = false;

    /** 每个技能的冷却剩余（秒） */
    private cds: Record<string, number> = {};
    /** 这个阶段下一个要试的技能下标 */
    private cursor = 0;
    private readonly hit: BossHitResult = { dealt: 0, phaseChanged: false, killed: false, cancelled: null };

    constructor(readonly def: BossDef, readonly maxHp: number) {
        this.hp = maxHp;
        for (const id of Object.keys(def.skills)) this.cds[id] = 0;
    }

    /** 战斗中（含阶段切换） */
    get fighting(): boolean { return this.state === "fight" || this.state === "transition"; }
    /** 无敌（阶段切换中） */
    get invulnerable(): boolean { return this.state === "transition"; }
    /** 攻击倍数（狂暴）：没在战斗时为 1 */
    get enrage(): number { return this.fighting ? enrageMul(this.fightTime) : 1; }
    /** 打主角时的攻击倍数 = 狂暴 × 机制倍数（5.9）。3.6 的首领机制倍数恒为 1，和 enrage 相同 */
    get attackMul(): number { return this.enrage * this.atkMulExt; }
    /** 已经狂暴 */
    get enraged(): boolean { return this.fighting && this.fightTime >= BOSS_ENRAGE_START; }
    /** 当前技能前摇的进度 0~1；没在放技能时为 0 */
    get skillProgress(): number {
        const s = this.skill;
        return s && s.windup > 0 ? Math.min(1, this.windup / s.windup) : 0;
    }
    /** 某个技能的冷却剩余（秒，测试和 DEBUG） */
    cooldown(id: string): number { return this.cds[id] ?? 0; }

    /** 主角进入巢穴：开始战斗（只在 idle 时有效） */
    engage(): boolean {
        if (this.state !== "idle") return false;
        this.state = "fight";
        this.fightTime = 0;
        this.startPhase(0);
        return true;
    }

    /**
     * 受到伤害。只在 fight 时有效（idle、transition、dead 一律忽略）；机制无敌（immune，5.9）时也忽略。
     * 跨过下一阶段的阈值时生命停在阈值上，进入 transition（无敌 2 秒），正在前摇的技能取消；
     * 最后一个阶段生命归零时 dead
     */
    damage(amount: number): BossHitResult {
        const r = this.hit;
        r.dealt = 0; r.phaseChanged = false; r.killed = false; r.cancelled = null;
        if (this.state !== "fight" || this.immune || !(amount > 0)) return r;
        const before = this.hp;
        let hp = before - amount;
        const last = BOSS_PHASE_THRESHOLDS.length - 1;
        if (this.phase < last) {
            const next = BOSS_PHASE_THRESHOLDS[this.phase + 1] * this.maxHp;
            if (hp <= next) {
                hp = next;
                this.phase++;
                this.state = "transition";
                this.invulnLeft = BOSS_PHASE_INVULN;
                r.cancelled = this.skill;
                this.skill = null;
                this.windup = 0;
                r.phaseChanged = true;
            }
        } else if (hp <= 0) {
            hp = 0;
            this.state = "dead";
            r.cancelled = this.skill;
            this.skill = null;
            this.windup = 0;
            r.killed = true;
        }
        this.hp = hp;
        r.dealt = before - hp;
        return r;
    }

    /**
     * 推进 dt 秒（敌人 dt）。canCast = 本体现在能开始放技能（没在普通扑咬前摇、没在冲锋）；
     * usable 可以否决某个技能（例如召唤物已满时跳过召唤），轮到它时跳过、试下一个
     */
    tick(dt: number, canCast = true, usable?: (s: BossSkillDef) => boolean): BossTickEvent {
        if (!this.fighting || !(dt > 0)) return "none";
        this.fightTime += dt;
        for (const id in this.cds) if (this.cds[id] > 0) this.cds[id] = Math.max(0, this.cds[id] - dt);
        if (this.state === "transition") {
            this.invulnLeft -= dt;
            if (this.invulnLeft > TIME_EPS) return "none";
            this.invulnLeft = 0;
            this.state = "fight";
            this.startPhase(this.phase);
            return "phaseStart";
        }
        if (this.skill) {
            this.windup += dt;
            if (this.windup < this.skill.windup - TIME_EPS) return "none";
            const s = this.skill;
            this.skill = null;
            this.windup = 0;
            this.cds[s.id] = s.cd;
            this.gapLeft = this.def.phases[this.phase].gap;
            this.resolved = s;
            return "skillHit";
        }
        this.gapLeft -= dt;
        if (this.gapLeft > TIME_EPS || !canCast) return "none";
        const list = this.def.phases[this.phase].skills;
        for (let k = 0; k < list.length; k++) {
            const i = (this.cursor + k) % list.length;
            const s = this.def.skills[list[i]];
            if (!s || this.cds[s.id] > 0 || (usable && !usable(s))) continue;
            this.cursor = (i + 1) % list.length;
            this.skill = s;
            this.windup = 0;
            return "skillStart";
        }
        return "none";
    }

    /**
     * 回到满血、第 1 阶段、idle。两种用法：失败（主角死亡）或脱战时调用（巢穴打开）；
     * 被打死后复活时间到了、重新生成本体时也调用（dead → idle）
     */
    reset() {
        this.state = "idle";
        this.hp = this.maxHp;
        this.phase = 0;
        this.fightTime = 0;
        this.invulnLeft = 0;
        this.skill = null;
        this.windup = 0;
        this.resolved = null;
        this.gapLeft = 0;
        this.cursor = 0;
        this.immune = false;
        this.atkMulExt = 1;
        this.mirrors = 0;
        this.airborne = false;
        this.diving = false;
        for (const id in this.cds) this.cds[id] = 0;
    }

    /** 开始一个阶段：从这个阶段的第一个技能起，先等一个间隔 */
    private startPhase(p: number) {
        this.phase = p;
        this.cursor = 0;
        this.gapLeft = this.def.phases[p].gap;
    }
}

// ───────────────────────── 首杀和复活记录（存档） ─────────────────────────

/** 一个首领的存档记录 */
export interface BossRecordSave {
    /** 累计击杀次数（≥ 1；首杀之后才有记录） */
    n: number;
    /** 离复活的剩余时间，单位 1 / BOSS_SAVE_PRECISION 秒（整数，向上取整）；0 = 已复活 */
    t: number;
}

/** 存档：首领 id → 记录 */
export type BossRecordsSave = Record<string, BossRecordSave>;

interface Record_ {
    kills: number;
    left: number;
}

const finite = (v: unknown): v is number => typeof v === "number" && isFinite(v);

/**
 * 每个首领的击杀次数和复活计时（saveKey "bosses"）。
 * - killed(id)：记一次击杀，返回是不是首杀；复活计时设为这个首领的 respawn（1 小时）
 * - tick(dt)：真实帧 dt（和 playTime、刷怪点复活同一个 dt，计划修订 #83），dt ≤ 0 或不是有限数时不走；离线不计时（设计 09 §6）
 * - 存剩余时间而不是时刻（和 SpawnTimers 一样，系统时间回拨不影响）
 */
export class BossRecords implements Persistent<BossRecordsSave> {
    readonly saveKey = BOSS_SAVE_KEY;
    private map = new Map<string, Record_>();

    /** 打过这个首领（首杀已经发生） */
    defeated(id: string): boolean { return this.map.has(id); }
    /** 累计击杀次数 */
    kills(id: string): number { const r = this.map.get(id); return r ? r.kills : 0; }
    /** 离复活还有多少秒；活着（没打过或已复活）为 0 */
    remaining(id: string): number { const r = this.map.get(id); return r ? r.left : 0; }
    /** 首领现在在巢穴里（没打过，或复活时间到了） */
    alive(id: string): boolean { return this.remaining(id) <= 0; }

    /** 记一次击杀，返回是否首杀。未知首领 id 也照记（只是复活时间按 0） */
    killed(id: string): boolean {
        const def = bossDef(id);
        let r = this.map.get(id);
        const first = !r;
        if (!r) { r = { kills: 0, left: 0 }; this.map.set(id, r); }
        r.kills++;
        r.left = def ? def.respawn : 0;
        return first;
    }

    /** 每帧调用（真实 dt，秒） */
    tick(dt: number) {
        if (!(dt > 0) || !isFinite(dt)) return;
        this.map.forEach(r => { if (r.left > 0) r.left = Math.max(0, r.left - dt); });
    }

    serialize(): BossRecordsSave {
        const out: BossRecordsSave = {};
        const ids: string[] = [];
        this.map.forEach((_r, id) => ids.push(id));
        ids.sort();
        for (const id of ids) {
            const r = this.map.get(id)!;
            out[id] = { n: r.kills, t: Math.ceil(r.left * BOSS_SAVE_PRECISION) };
        }
        return out;
    }

    /**
     * 恢复。坏数据逐条丢弃，不抛异常：不是对象 → 清空；n 不是正整数 → 丢弃这条；
     * t 不是非负有限数 → 按 0（已复活）；t 超过这个首领的复活时间（改过存档或常量调小）→ 截到复活时间。
     * 不认识的首领 id 保留（以后的版本可能加回来；它们不会被生成，只占几个字节）
     */
    deserialize(data: BossRecordsSave | undefined): void {
        this.map.clear();
        if (!data || typeof data !== "object" || Array.isArray(data)) return;
        for (const id of Object.keys(data)) {
            const r = data[id];
            if (!r || typeof r !== "object" || !finite(r.n) || r.n < 1 || Math.floor(r.n) !== r.n) continue;
            const def = bossDef(id);
            let left = finite(r.t) && r.t > 0 ? r.t / BOSS_SAVE_PRECISION : 0;
            if (def) left = Math.min(def.respawn, left);
            this.map.set(id, { kills: r.n, left });
        }
    }

    /** DEBUG 读数 */
    describe(): string {
        const parts: string[] = [];
        this.map.forEach((r, id) => parts.push(`${id}×${r.kills}${r.left > 0 ? ` 复活 ${Math.ceil(r.left)}s` : ""}`));
        return parts.length ? parts.join(" ") : "未击杀";
    }
}

// ───────────────────────── 火焰区域 ─────────────────────────

/** 一块火焰区域（FireZones 的池里的对象，visual 留给调用方挂预警圈） */
export interface FireZone<V> {
    x: number;
    z: number;
    radius: number;
    /** 剩余时间（秒） */
    left: number;
    /** 两跳之间的间隔（秒） */
    interval: number;
    /** 距离下一跳（秒） */
    tick: number;
    /** 每跳伤害倍率（× 首领攻击） */
    mul: number;
    /** 调用方的显示对象（预警圈） */
    visual: V | null;
}

/**
 * 地上的火焰区域（焚枫者"点燃地面留下火焰区域"）：主角站在里面时每 interval 秒掉一次血。
 * 最多 max 块（预分配），满了以后最早的熄灭。熄灭时调用 onRemove（调用方收起预警圈）。
 * 跳伤从区域出现后 interval 秒开始（刚点燃时那一下由技能本身结算，不重复算）
 */
export class FireZones<V> {
    private zones: FireZone<V>[] = [];
    /** 区域熄灭时调用（到时间、被顶掉、clear） */
    onRemove: ((z: FireZone<V>) => void) | null = null;

    constructor(readonly max: number = BOSS_FIRE_ZONE_MAX) {
        for (let i = 0; i < max; i++) this.zones.push({ x: 0, z: 0, radius: 0, left: 0, interval: 1, tick: 0, mul: 0, visual: null });
    }

    /** 还在烧的块数 */
    get count(): number { let n = 0; for (const z of this.zones) if (z.left > 0) n++; return n; }

    /** 第 i 块（测试、DEBUG）；不在烧时 left ≤ 0 */
    at(i: number): Readonly<FireZone<V>> { return this.zones[i]; }

    /** 点一块火：用空位，没有空位时顶掉剩余时间最短的。返回这块（调用方设 visual） */
    add(x: number, z: number, radius: number, time: number, interval: number, mul: number): FireZone<V> {
        let slot: FireZone<V> | null = null;
        for (const s of this.zones) if (!(s.left > 0)) { slot = s; break; }
        if (!slot) {
            slot = this.zones[0];
            for (const s of this.zones) if (s.left < slot.left) slot = s;
            this.remove(slot);
        }
        slot.x = x; slot.z = z; slot.radius = radius;
        slot.left = time; slot.interval = interval; slot.tick = interval; slot.mul = mul;
        return slot;
    }

    /**
     * 推进 dt 秒（敌人 dt）。返回这一帧主角（px, pz）被烫到的伤害倍率之和（0 = 没烫到）。
     * 一块区域一帧最多跳一次以上只在 dt 很大时出现，按实际跳数算
     */
    update(dt: number, px: number, pz: number): number {
        if (!(dt > 0)) return 0;
        let sum = 0;
        for (const s of this.zones) {
            if (!(s.left > 0)) continue;
            s.left -= dt;
            s.tick -= dt;
            const inside = inCircle(px, pz, s.x, s.z, s.radius);
            // 跳的时刻（相对现在 tick 秒）不能晚于区域熄灭的时刻（相对现在 left 秒）；容差防止累加 1/60 秒的误差漏掉最后一跳
            while (s.tick <= TIME_EPS && s.tick <= s.left + TIME_EPS) {
                if (inside) sum += s.mul;
                s.tick += s.interval;
            }
            if (s.left <= TIME_EPS) this.remove(s);
        }
        return sum;
    }

    /** 全部熄灭（失败、首领死亡） */
    clear() {
        for (const s of this.zones) if (s.left > 0 || s.visual) this.remove(s);
    }

    private remove(s: FireZone<V>) {
        s.left = 0;
        if (this.onRemove) this.onRemove(s);
        s.visual = null;
    }
}

// ───────────────────────── 掉落 ─────────────────────────

/**
 * 首领的掉落（设计 16 §3.2）：首杀用来源 bossFirst（3 次抽取、保底 1 件紫），之后用 bossRepeat。
 * 种子：keyA = 首领 id 的哈希，keyB = 这是第几次击杀（从 1 起），salt 由调用方给（SEED + LOOT_SALT + BOSS_DROP_SALT）。
 * 同样的参数永远得到同样的结果（实现计划 §3.1 第 1 条）。结果写进 out（预分配，复用）
 */
export function rollBossDrop(id: string, level: number, killIndex: number, first: boolean, salt: number,
    out: DropResult, ctx?: DropContext): DropResult {
    return rollSourceDrop(first ? "bossFirst" : "bossRepeat", level, bossKey(id), killIndex, salt, out, ctx);
}

// ───────────────────────── 几何 ─────────────────────────

/** (x, z) 在圆心 (cx, cz)、半径 r 的圆里（含边界） */
export function inCircle(x: number, z: number, cx: number, cz: number, r: number): boolean {
    const dx = x - cx, dz = z - cz;
    return dx * dx + dz * dz <= r * r;
}

/**
 * 全场火焰的安全区位置（写进 out 的前 count 项，out 要预先放好 count 个对象）：
 * - 第 1 个：从主角朝巢穴中心走 near 米处（主角离中心不到 near 米时就是中心），1 秒预警内一定跑得到
 * - 其余：在离中心 lairR × ring 的圆上，从第 1 个的方向起均匀分布
 * 返回写入的个数
 */
export function safeZones(cx: number, cz: number, lairR: number, px: number, pz: number,
    count: number, near: number, ring: number, out: Vec2[]): number {
    const n = Math.min(count, out.length);
    if (n <= 0) return 0;
    const dx = cx - px, dz = cz - pz, d = Math.sqrt(dx * dx + dz * dz);
    const first = out[0];
    if (d <= near) { first.x = cx; first.z = cz; }
    else { first.x = px + dx / d * near; first.z = pz + dz / d * near; }
    // 其余安全区的起始方向：中心指向主角（主角在中心时取 +X）
    const a0 = d > 1e-6 ? Math.atan2(-dz, -dx) : 0;
    const rr = lairR * ring;
    for (let k = 1; k < n; k++) {
        const a = a0 + Math.PI * 2 * k / n;
        out[k].x = cx + Math.cos(a) * rr;
        out[k].z = cz + Math.sin(a) * rr;
    }
    return n;
}

/** 主角被全场火焰打中：在巢穴里（含边界），又不在任何一个安全区里 */
export function infernoHits(px: number, pz: number, cx: number, cz: number, lairR: number,
    safe: readonly Vec2[], safeCount: number, safeR: number): boolean {
    if (!inCircle(px, pz, cx, cz, lairR)) return false;
    for (let i = 0; i < safeCount; i++) if (inCircle(px, pz, safe[i].x, safe[i].z, safeR)) return false;
    return true;
}
