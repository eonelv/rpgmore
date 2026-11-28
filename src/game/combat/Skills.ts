/**
 * 技能栏和主动技能（任务 3.5，设计 04 §3.1、§3.2；计划修订 #95）。
 *
 * 分两层：
 * - 纯逻辑（不依赖 Laya，tools/test/skills.test.ts 直接测）：
 *   cooldownFor（冷却缩减，上限 40%）、fanHeadings（扇形里每支箭的朝向）、SkillBar（三个槽的开放等级、装的技能、冷却计时）。
 * - SkillSystem：把技能落到主角和箭上。主角、箭、怪物、当前元素都按结构接口注入（计划修订 #28：
 *   game/ 内跨子目录不 import 具体类；Player、ArrowManager、MonsterManager、PlayerCombat 结构上满足这些接口）。
 *
 * 规则：
 * - 三个槽按 1、5、15 级开放；槽 1 默认散射，槽 2 默认后跃射击，槽 3 留空（data/Skills）。
 *   技能自己的解锁等级也要满足（散射 1 级、后跃射击 5 级）。等级每次释放时现读（实现计划 §3.1 第 12 条），升级后不用刷新。
 * - 冷却按帧 dt 累计（update(gdt)，计划修订 #83），暂停时 gdt = 0，冷却不走。冷却时长在释放的那一刻按冷却缩减算好。
 * - 不能释放：槽没开放、空槽、技能没解锁、在冷却、正在翻滚 / 后跃、已经倒地。拉弓和蓄力不挡技能（技能是瞬发的）。
 * - 散射：先转向自动瞄准的目标（ATTACK_RANGE 内最近的怪物；没有就朝面向），以它为中线在 60° 扇形里均匀射 5 支箭，每支 80%。
 *   中间那支追踪目标，两边的朝各自方向飞（落点距离 = 目标距离，至少 SKILL_FALLBACK_RANGE）。
 * - 后跃射击：转向目标，射一箭 200%（追踪目标），然后朝目标的反方向后跃 8 米。后跃复用翻滚的位移和无敌（Player.requestLeap），
 *   整个后跃过程无敌，撞墙停下，不消耗灵息（设计没写，按不消耗处理）。
 * - 每支箭都调 shotElement 带上当前元素；技能箭不是重击，每支叠 1 层（3.4 日志的接口说明）。
 * - 技能箭不取"极限闪避后下一箭必暴击"（那一下留给普攻和蓄力），crit 总是 false。
 *
 * 时间：update 用玩法 dt（gdt），和主角动作同一种时间（实现计划 §3.1 第 11 条）。
 * 帧循环里不 new：射击参数、炮口位置、槽位数组都在构造时分配。
 */
import { registerReadout } from "../../core/Debug";
import type { Vec2 } from "../../core/Types";
import { MAX_COOLDOWN_REDUCTION } from "../../data/Balance";
import { NO_ELEMENT } from "../../data/Elements";
import { ATTACK_RANGE } from "../../data/Player";
import { DEFAULT_SLOT_SKILLS, SKILL_FALLBACK_RANGE, SKILL_SLOT_LEVELS, SkillDef, SkillId, skillDef } from "../../data/Skills";
import type { ArrowTarget, ShotInfo } from "../../world/Targets";
import { groundY } from "../../world/WorldGen";
import type { PlayerShot } from "../actors/Charge";
import { shotElement } from "../actors/Charge";

// ───────── 纯逻辑 ─────────

/** 冷却剩余不到这么多秒就当作结束（浮点误差容差，不是玩法数值） */
const COOLDOWN_EPS = 1e-9;

/** 冷却缩减后的冷却时长（秒）：base × (1 − cdr)，cdr 截断到 [0, 40%]（设计 02 §2）；NaN 按 0 */
export function cooldownFor(base: number, cdr: number): number {
    const r = cdr > 0 ? Math.min(cdr, MAX_COOLDOWN_REDUCTION) : 0;
    return base * (1 - r);
}

/**
 * 扇形里 count 支箭的朝向（弧度，和 Mover.heading 同一约定：方向 = (sin h, cos h)），写进 out 并返回。
 * 以 center 为中线，在 spreadDeg 度的总角度里均匀分布，两端正好在 ±spreadDeg/2；count = 1 时就是 center。不 new
 */
export function fanHeadings(center: number, count: number, spreadDeg: number, out: number[]): number[] {
    out.length = 0;
    if (count <= 0) return out;
    if (count === 1) { out.push(center); return out; }
    const spread = spreadDeg * Math.PI / 180;
    for (let i = 0; i < count; i++) out.push(center - spread / 2 + spread * i / (count - 1));
    return out;
}

/** 为什么不能释放："ok" = 可以 */
export type CastBlock = "ok" | "slotLocked" | "empty" | "skillLocked" | "cooldown" | "busy" | "dead";

/** 主角的状态里，释放条件要看的部分 */
export interface CastState {
    readonly level: number;
    /** 正在翻滚或后跃 */
    readonly dodging: boolean;
    readonly dead: boolean;
}

/** 三个技能槽：装的技能、开放等级、冷却计时（纯逻辑） */
export class SkillBar {
    /** 槽数 */
    readonly count = SKILL_SLOT_LEVELS.length;
    private skills: (SkillId | null)[] = [];
    /** 冷却还剩多少秒（0 = 可用） */
    private left: number[] = [];
    /** 这一次冷却的总时长（秒，HUD 算扇形比例用；没冷却过为 0） */
    private total: number[] = [];

    constructor() {
        for (let i = 0; i < this.count; i++) {
            this.skills.push(DEFAULT_SLOT_SKILLS[i] ?? null);
            this.left.push(0);
            this.total.push(0);
        }
    }

    /** 槽 i 装的技能（null = 空槽；越界也是 null） */
    skill(i: number): SkillId | null { return this.skills[i] ?? null; }
    /** 槽 i 的开放等级 */
    unlockLevel(i: number): number { return SKILL_SLOT_LEVELS[i] ?? Infinity; }
    /** 槽 i 在这个等级是否开放 */
    slotOpen(i: number, level: number): boolean { return level >= this.unlockLevel(i); }
    /** 冷却还剩多少秒 */
    cooldownLeft(i: number): number { return this.left[i] ?? 0; }
    /** 这一次冷却的总时长（秒） */
    cooldownTotal(i: number): number { return this.total[i] ?? 0; }

    /** 能不能释放槽 i（按顺序检查：槽开放 → 有技能 → 技能解锁 → 倒地 → 翻滚 → 冷却） */
    check(i: number, s: CastState): CastBlock {
        if (!this.slotOpen(i, s.level)) return "slotLocked";
        const def = skillDef(this.skill(i));
        if (!def) return "empty";
        if (s.level < def.unlockLevel) return "skillLocked";
        if (s.dead) return "dead";
        if (s.dodging) return "busy";
        if (this.left[i] > 0) return "cooldown";
        return "ok";
    }

    /** 槽 i 开始冷却 sec 秒 */
    startCooldown(i: number, sec: number) {
        if (i < 0 || i >= this.count) return;
        const t = sec > 0 ? sec : 0;
        this.left[i] = t;
        this.total[i] = t;
    }

    /** 推进冷却（玩法 dt；dt ≤ 0 或 NaN 时不动，暂停时冷却不走） */
    update(dt: number) {
        if (!(dt > 0)) return;
        for (let i = 0; i < this.count; i++) {
            if (!(this.left[i] > 0)) continue;
            const t = this.left[i] - dt;
            // 浮点累加的误差（例如 600 次 0.01 后还剩 1e-15）不应该让冷却多等一帧
            this.left[i] = t > COOLDOWN_EPS ? t : 0;
        }
    }

    /** 清掉全部冷却（以后读档、复活时可能用） */
    resetCooldowns() {
        for (let i = 0; i < this.count; i++) { this.left[i] = 0; this.total[i] = 0; }
    }
}

// ───────── 注入的结构接口 ─────────

/** 能写入的三维位置（Laya.Vector3 满足；测试里用普通对象） */
export interface Vec3Like {
    x: number;
    y: number;
    z: number;
    setValue(x: number, y: number, z: number): void;
}

/** 主角（game/actors/Player 满足） */
export interface SkillActor {
    readonly pos: Vec2;
    heading: number;
    readonly dead: boolean;
    /** 正在翻滚或后跃 */
    readonly dodging: boolean;
    /** 箭离弦的位置写进 out */
    muzzle(out: Vec3Like): void;
    /** 面向改了以后同步模型 */
    syncNode(): void;
    /** 后跃：复用翻滚的位移和无敌（Player.requestLeap）。返回是否开始了 */
    requestLeap(dx: number, dz: number, dist: number, time: number, invuln: number): boolean;
}

/** 射箭（world/Projectiles 的 ArrowManager 满足） */
export interface SkillArrows {
    fire(from: Vec3Like, tx: number, ty: number, tz: number, target: ArrowTarget | null, shot: ShotInfo): void;
}

/** 自动瞄准（game/actors/MonsterManager 满足） */
export interface SkillTargets {
    nearest(pos: Vec2, range: number): ArrowTarget | null;
}

/** 当前元素（game/combat/PlayerCombat 满足） */
export interface SkillElement {
    readonly element: string;
}

export interface SkillSystemOptions {
    actor: SkillActor;
    arrows: SkillArrows;
    targets: SkillTargets;
    element: SkillElement;
    /** 主角等级（现读：Progression.level） */
    level: () => number;
    /** 冷却缩减（比例，现读：Stats.cdr；不传按 0） */
    cdr?: () => number;
    /** 不注册 DEBUG 读数（测试用） */
    noReadout?: boolean;
}

// ───────── 技能系统 ─────────

export class SkillSystem {
    /** 释放成功时调用（音效、取消砍树等由组装根接）。slot 从 0 开始 */
    onCast: (id: SkillId, slot: number) => void = () => { };
    /**
     * 每射出一支技能箭调用一次（shot 是复用的对象，回调里不要保存）。
     * 组装根要不要接到 arrowFired 事件自己决定：散射一次 5 支，接上会响 5 次放箭音效
     */
    onArrowFired: (shot: Readonly<PlayerShot>) => void = () => { };

    readonly bar = new SkillBar();
    /** 释放条件要看的状态（复用的对象） */
    private state = { level: 1, dodging: false, dead: false };
    private muzzle: Vec3Like = {
        x: 0, y: 0, z: 0,
        setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; },
    };
    private shot: PlayerShot = {
        charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false, element: NO_ELEMENT, elementStacks: 1,
    };
    private headings: number[] = [];
    private unregisterReadout: () => void = () => { };

    constructor(private o: SkillSystemOptions) {
        if (!o.noReadout) {
            this.unregisterReadout = registerReadout("技能", () => {
                const parts: string[] = [];
                for (let i = 0; i < this.bar.count; i++) {
                    const name = this.slotName(i) ?? "空";
                    const left = this.bar.cooldownLeft(i);
                    parts.push(`${i + 1}:${name}${!this.slotUnlocked(i) ? "(锁)" : left > 0 ? ` ${left.toFixed(1)}s` : ""}`);
                }
                return parts.join(" ");
            });
        }
    }

    // ---- HUD 读的状态（ui/SkillBarHud 的 SkillBarView） ----

    /** 槽数 */
    get slotCount(): number { return this.bar.count; }
    /** 槽 i 的技能名；空槽 null */
    slotName(i: number): string | null { return skillDef(this.bar.skill(i))?.name ?? null; }
    /** 槽 i 是否开放（按当前等级现算，升级后自动变） */
    slotUnlocked(i: number): boolean { return this.bar.slotOpen(i, this.o.level()); }
    /** 槽 i 的开放等级 */
    slotUnlockLevel(i: number): number { return this.bar.unlockLevel(i); }
    /** 冷却还剩多少秒 */
    cooldownLeft(i: number): number { return this.bar.cooldownLeft(i); }
    /** 这一次冷却的总时长（秒） */
    cooldownTotal(i: number): number { return this.bar.cooldownTotal(i); }

    /** 现在能不能释放槽 i（"ok" = 能） */
    check(slot: number): CastBlock {
        const a = this.o.actor, s = this.state;
        s.level = this.o.level();
        s.dodging = a.dodging;
        s.dead = a.dead;
        return this.bar.check(slot, s);
    }

    /** 技能键（slot 从 0 开始：1 键 = 0）。能放就放并开始冷却，返回 "ok"；否则返回原因，什么都不做 */
    cast(slot: number): CastBlock {
        const r = this.check(slot);
        if (r !== "ok") return r;
        const def = skillDef(this.bar.skill(slot)) as SkillDef;
        if (!this.perform(def)) return "busy";
        const cdr = this.o.cdr ? this.o.cdr() : 0;
        this.bar.startCooldown(slot, cooldownFor(def.cooldown, cdr));
        this.onCast(def.id, slot);
        return "ok";
    }

    /** 推进冷却（玩法 dt = gdt） */
    update(dt: number) {
        this.bar.update(dt);
    }

    destroy() {
        this.unregisterReadout();
        this.onCast = () => { };
        this.onArrowFired = () => { };
    }

    /**
     * 执行技能：转向目标 →（有后跃时）后跃 → 按扇形射箭。返回 false = 后跃没开始（这时不射箭、不进冷却）。
     * 后跃在射箭之前判断，是为了失败时什么都不发生；位移从下一帧的 dodgeStep 才开始，所以箭仍然从起跳点射出
     */
    private perform(def: SkillDef): boolean {
        const a = this.o.actor;
        const t = this.o.targets.nearest(a.pos, ATTACK_RANGE);
        const target = t && !t.dead ? t : null;
        let dist = SKILL_FALLBACK_RANGE;
        if (target) {
            const dx = target.pos.x - a.pos.x, dz = target.pos.z - a.pos.z;
            if (dx || dz) a.heading = Math.atan2(dx, dz);
            dist = Math.hypot(dx, dz);
        }
        a.syncNode();
        const h = a.heading;
        if (def.leapDist > 0) {
            // 朝目标的反方向跳；整个后跃过程无敌（设计"跃起期间无敌"）
            if (!a.requestLeap(-Math.sin(h), -Math.cos(h), def.leapDist, def.leapTime, def.leapTime)) return false;
        }
        a.muzzle(this.muzzle);
        const shot = this.shot;
        shot.skillMul = def.mul;
        const heads = fanHeadings(h, def.arrows, def.spreadDeg, this.headings);
        const mid = (heads.length - 1) / 2;
        const sideDist = Math.max(dist, SKILL_FALLBACK_RANGE);
        for (let i = 0; i < heads.length; i++) {
            // 每支箭单独带元素、单独叠 1 层（不是重击）
            shotElement(this.o.element.element, shot);
            if (i === mid && target) {
                this.o.arrows.fire(this.muzzle, target.pos.x, target.centerY, target.pos.z, target, shot);
            } else {
                const tx = a.pos.x + Math.sin(heads[i]) * sideDist, tz = a.pos.z + Math.cos(heads[i]) * sideDist;
                this.o.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
            }
            this.onArrowFired(shot);
        }
        return true;
    }
}
