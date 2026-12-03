/**
 * 技能栏和主动技能（任务 3.5，设计 04 §3.1、§3.2；计划修订 #95）。任务 5.6a 补齐 12 个主动技能、换技能、技能栏存档。
 *
 * 分两层：
 * - 纯逻辑（不依赖 Laya，tools/test/skills.test.ts、skills5.test.ts 直接测）：
 *   cooldownFor（冷却缩减，上限 40%）、fanHeadings（扇形里每支箭的朝向）、
 *   SkillBar（三个槽的开放等级、装的技能、冷却计时、装备/卸下、存档 "skills"）。
 * - SkillSystem：把技能落到主角和箭上。主角、箭、怪物、当前元素都按结构接口注入（计划修订 #28：
 *   game/ 内跨子目录不 import 具体类；Player、ArrowManager、MonsterManager、PlayerCombat 结构上满足这些接口）。
 *   范围伤害、定身、元素状态这些要经过伤害公式和 Status 的效果，走组装根注入的 SkillHost（和 5.7 的 UltimateHost 同一种写法）。
 *
 * 规则：
 * - 三个槽按 1、5、15 级开放；槽 1 默认散射，槽 2 默认后跃射击，槽 3 留空（data/Skills）。
 *   技能自己的解锁等级也要满足。等级每次释放时现读（实现计划 §3.1 第 12 条），升级后不用刷新。
 * - 冷却按帧 dt 累计（update(gdt)，计划修订 #83），暂停时 gdt = 0，冷却不走。冷却时长在释放的那一刻按冷却缩减算好。
 *   5.6a：冷却跟着技能走（按技能记，不按槽记）：换槽、卸下再装上都不会清掉冷却。
 * - 不能释放：槽没开放、空槽、技能没解锁、在冷却、正在翻滚 / 后跃、已经倒地；
 *   5.6a 加：元素爆发射程内没有目标（noTarget，不进冷却）；需要 SkillHost 的技能（陷阱、箭雨、震地箭、元素爆发）在没接 host 时 unavailable。
 * - 换技能（5.6a，设计 04 §3.1"脱战 5 秒后"）：equip / unequip。战斗中（注入的 inCombat，游戏里是 !PlayerLife.outOfCombat）不能换；
 *   槽要开放、技能要学会（等级 ≥ 解锁等级）；同一个技能只能装在一个槽，装到别的槽时两个槽互换。
 *
 * 各技能（数值在 data/Skills.ts）：
 * - 散射、后跃射击（volley）：和 3.5 一样。散射先转向自动瞄准的目标（没有就朝面向），在 60° 扇形里均匀射 5 支箭，
 *   中间一支追踪目标；后跃射击射一箭 200% 后朝目标反方向后跃 8 米、全程无敌。
 * - 穿云箭（pierce）：朝目标（没有就朝面向）直线射出一支 500% 的箭，飞 40 米，穿透全部敌人（pierce = Infinity）。
 *   直线飞走 ArrowManager.fireStraight（5.6a 的入口）；箭不支持时退回普通的抛物线箭。
 * - 绊索陷阱（trap）：在脚下放一个陷阱，最多 2 个，再放时替换最早的那个；怪物走进触发距离就触发：
 *   陷阱周围的怪各受一次 150%（带当前元素，叠 1 层）并定身 2 秒（写 mods.rooted，免控的不定身），陷阱消失。没触发的 60 秒后消失。
 * - 追魂箭（homing）：3 支追踪箭，每支 150%，依次分给射程内最近的几个目标（不够 3 个时轮流）；没有目标时朝面向 30° 扇形射出。
 * - 箭雨（rain）：落在目标处（没有目标时面前 10 米），6 米半径，3 秒内 12 波，每 0.25 秒一波，每波对范围内每个怪 60%（叠 1 层）。
 *   每波从空中落下几支表现用的箭（fireVisual，不命中），落点用注入的 rng。
 * - 震地箭（quake）：朝目标（没有就面前 20 米）射一支表现用的箭，按箭的飞行时间落地后，落点 5 米内每个怪 300%（叠 1 层），
 *   并击飞：向外击退 3 米、定身 0.8 秒（免控的不吃，Monster.knockback 自己也会挡）。
 * - 影分身（decoy）：在原地留下分身 6 秒。主角每放一支普攻/蓄力箭（PlayerCombat 调 mimic），分身也朝它最近的怪射一支，伤害 50%。
 *   吸引仇恨要改怪物的追击目标（MonsterManager），本任务只给出 decoyPos，由组装根接（见 docs/进度/5.6a.md 集成说明）。
 * - 元素爆发（burst）：对射程内最近的目标造成 400% + 每层元素状态 100%（叠满状态按 3 层算）；伤害元素取目标身上的状态元素
 *   （没有状态时取当前元素），不再叠层（stacks = 0）。引爆后调 host.consumeElement 清掉状态（Status 目前没有这个入口，见集成说明）。
 * - 连珠箭（barrage）：1 秒内 6 连射（第 i 支在 i × 0.2 秒），每支 120%，每支都重新瞄最近的目标。倒地、翻滚时中断。
 * - 风行、鹰眼（buff）：持续期间 moveSpeedMul、dodgeFree、critBonus、rangeMul 给出加成，由组装根接到移动、翻滚、暴击；
 *   射程加成（rangeMul）这里和 PlayerCombat 的自动瞄准直接用。
 * - 每支箭、每次范围命中都带当前元素（释放那一刻的元素），各自叠 1 层；技能箭不暴击（crit 总是 false）。
 *
 * 时间：update 用玩法 dt（gdt），和主角动作同一种时间（实现计划 §3.1 第 11 条）。
 * 帧循环里不 new：射击参数、炮口位置、陷阱槽、目标快照都在构造时分配。随机数只用注入的 rng（不用 Math.random）。
 */
import { registerReadout } from "../../core/Debug";
import { SeededRng } from "../../core/Rng";
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import { MAX_COOLDOWN_REDUCTION } from "../../data/Balance";
import { ELEMENT_STACK_MAX, NO_ELEMENT } from "../../data/Elements";
import { ATTACK_RANGE } from "../../data/Player";
import { arrowFlightTime } from "../../data/Projectile";
import {
    DECOY_MUZZLE_HEIGHT, DEFAULT_SLOT_SKILLS, PIERCE_SPEED, QUAKE_AIRBORNE, QUAKE_KNOCK_DIST, RAIN_FALLBACK_DIST, RAIN_FX_ARROWS,
    RAIN_FX_HEIGHT, SKILLS, SKILL_FALLBACK_RANGE, SKILL_SAVE_KEY, SKILL_SLOT_LEVELS, SkillDef, SkillId, TRAP_EFFECT_RADIUS,
    TRAP_LIFETIME, TRAP_TRIGGER_RADIUS, skillDef,
} from "../../data/Skills";
import {
    RUNE_AFTERSHOCK_DELAY, RUNE_AFTERSHOCK_MUL, RUNE_BARRAGE_MOVE_MUL, RUNE_BARRAGE_SPREAD, RUNE_BLAST_MUL, RUNE_BLAST_RADIUS,
    RUNE_BOOMERANG_MUL, RUNE_CHAIN_COUNT, RUNE_CHAIN_RADIUS, RUNE_CHARGE_PER_PIERCE, RUNE_CLOUD_STACKS, RUNE_DOUBLE_JUMP_WINDOW,
    RUNE_DRAIN_STAMINA, RUNE_ECHO_DELAY, RUNE_ECHO_MAX, RUNE_ECHO_MUL, RUNE_FINALE_MUL, RUNE_FISSURE_HALF_WIDTH, RUNE_FISSURE_LENGTH,
    RUNE_FOCUS_MUL, RUNE_FOCUS_SPREAD, RUNE_GALE_ATTACK_SPEED, RUNE_GRAVITY_RADIUS, RUNE_HUNT_EXTEND, RUNE_ICE_CAGE_ELEMENT,
    RUNE_ICE_CAGE_STACKS, RUNE_INSIGHT_RADIUS, RUNE_KEEP_STACKS, RUNE_LURE_RADIUS, RUNE_MINE_LIFETIME, RUNE_MINE_MAX, RUNE_MINE_MUL,
    RUNE_MINE_RADIUS, RUNE_MINE_TRIGGER, RUNE_PACK_ARROWS, RUNE_PACK_MUL, RUNE_PIN_TIME, RUNE_RAIN_FOCUS_MUL, RUNE_RAIN_FOCUS_RADIUS,
    RUNE_SCATTER_ELEMENTS, RUNE_SKY_DELAY, RUNE_SKY_HEIGHT, RUNE_SKY_RADIUS, RUNE_SMOKE_DURATION, RUNE_SMOKE_RADIUS, RUNE_SWAP_TIME,
    RUNE_TWIN_COUNT, RUNE_TWIN_MIMIC, RUNE_TWIN_OFFSET, RUNE_WALL_HALF_THICK, RUNE_WALL_KNOCK, RUNE_WALL_LENGTH, RUNE_WALL_MAX_HITS,
    RUNE_WIDE_SCALE,
} from "../../data/Runes";
import type { ArrowTarget, ShotInfo } from "../../world/Targets";
import { SEED } from "../../world/WorldConfig";
import { groundY } from "../../world/WorldGen";
import type { PlayerShot } from "../actors/Charge";
import { shotElement } from "../actors/Charge";

// ───────── 纯逻辑 ─────────

/** 冷却剩余不到这么多秒就当作结束（浮点误差容差，不是玩法数值） */
const COOLDOWN_EPS = 1e-9;

/** 技能系统 rng 的种子偏移（SEED + 5606；只影响箭雨表现箭的落点） */
const SKILL_RNG_SALT = 5606;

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

/** 元素爆发的倍率：基础 + 每层 × perStack（设计 04 §3.2：400%，每层 +100%） */
export function burstMul(def: SkillDef, stacks: number): number {
    return def.mul + (def.perStack ?? 0) * Math.max(0, stacks);
}

/**
 * 为什么不能释放："ok" = 可以。
 * 5.6a 加：noTarget（元素爆发射程内没有目标）、unavailable（需要 SkillHost 的技能，组装根还没接 host）
 */
export type CastBlock = "ok" | "slotLocked" | "empty" | "skillLocked" | "cooldown" | "busy" | "dead" | "noTarget" | "unavailable";

/** 换技能的结果（5.6a）："ok" = 换好了（或者本来就装着） */
export type EquipResult = "ok" | "combat" | "slotLocked" | "skillLocked" | "badSkill" | "badSlot";

/** 主角的状态里，释放条件要看的部分 */
export interface CastState {
    readonly level: number;
    /** 正在翻滚或后跃 */
    readonly dodging: boolean;
    readonly dead: boolean;
}

/** 技能栏的存档（saveKey "skills"）：各槽装的技能 id，null = 空槽 */
export interface SkillBarSave {
    slots: (string | null)[];
}

/** 技能在 SKILLS 里的下标（冷却按技能记）；没有返回 −1 */
function skillIndex(id: SkillId | null): number {
    if (!id) return -1;
    for (let i = 0; i < SKILLS.length; i++) if (SKILLS[i].id === id) return i;
    return -1;
}

/**
 * 三个技能槽：装的技能、开放等级、冷却计时、装备/卸下（纯逻辑）。
 * 实现 core/Save 的 Persistent（saveKey "skills"，5.6a）：只存各槽装的技能，冷却不存。旧存档里没有这个键时按默认（散射、后跃射击、空）
 */
export class SkillBar implements Persistent<SkillBarSave> {
    readonly saveKey = SKILL_SAVE_KEY;
    /** 槽数 */
    readonly count = SKILL_SLOT_LEVELS.length;
    private skills: (SkillId | null)[] = [];
    /** 冷却还剩多少秒（按技能，下标同 SKILLS；0 = 可用） */
    private left: number[] = [];
    /** 这一次冷却的总时长（秒，HUD 算扇形比例用；没冷却过为 0） */
    private total: number[] = [];

    constructor() {
        for (let i = 0; i < this.count; i++) this.skills.push(DEFAULT_SLOT_SKILLS[i] ?? null);
        for (let i = 0; i < SKILLS.length; i++) { this.left.push(0); this.total.push(0); }
    }

    /** 槽 i 装的技能（null = 空槽；越界也是 null） */
    skill(i: number): SkillId | null { return this.skills[i] ?? null; }
    /** 槽 i 的开放等级 */
    unlockLevel(i: number): number { return SKILL_SLOT_LEVELS[i] ?? Infinity; }
    /** 槽 i 在这个等级是否开放 */
    slotOpen(i: number, level: number): boolean { return level >= this.unlockLevel(i); }
    /** 槽 i 的技能冷却还剩多少秒（空槽 0） */
    cooldownLeft(i: number): number { return this.left[skillIndex(this.skill(i))] ?? 0; }
    /** 槽 i 的技能这一次冷却的总时长（秒） */
    cooldownTotal(i: number): number { return this.total[skillIndex(this.skill(i))] ?? 0; }
    /** 这个技能装在哪个槽；没装返回 −1 */
    slotOf(id: SkillId): number { return this.skills.indexOf(id); }

    /** 能不能释放槽 i（按顺序检查：槽开放 → 有技能 → 技能解锁 → 倒地 → 翻滚 → 冷却） */
    check(i: number, s: CastState): CastBlock {
        if (!this.slotOpen(i, s.level)) return "slotLocked";
        const def = skillDef(this.skill(i));
        if (!def) return "empty";
        if (s.level < def.unlockLevel) return "skillLocked";
        if (s.dead) return "dead";
        if (s.dodging) return "busy";
        if (this.cooldownLeft(i) > 0) return "cooldown";
        return "ok";
    }

    /** 槽 i 的技能开始冷却 sec 秒（空槽什么都不做） */
    startCooldown(i: number, sec: number) {
        const k = skillIndex(this.skill(i));
        if (k < 0) return;
        const t = sec > 0 ? sec : 0;
        this.left[k] = t;
        this.total[k] = t;
    }

    /** 推进冷却（玩法 dt；dt ≤ 0 或 NaN 时不动，暂停时冷却不走）。装没装在槽里的技能都走 */
    update(dt: number) {
        if (!(dt > 0)) return;
        for (let k = 0; k < this.left.length; k++) {
            if (!(this.left[k] > 0)) continue;
            const t = this.left[k] - dt;
            // 浮点累加的误差（例如 600 次 0.01 后还剩 1e-15）不应该让冷却多等一帧
            this.left[k] = t > COOLDOWN_EPS ? t : 0;
        }
    }

    /** 清掉全部冷却（读档、复活时可能用） */
    resetCooldowns() {
        for (let k = 0; k < this.left.length; k++) { this.left[k] = 0; this.total[k] = 0; }
    }

    /**
     * 把技能 id 装到槽 slot（5.6a）。槽要在这个等级开放、技能要学会；
     * 这个技能已经装在别的槽时两个槽互换（原来这个槽的技能去那个槽，可能是空）。战斗判定在 SkillSystem.equip
     */
    equip(slot: number, id: string, level: number): EquipResult {
        if (!(slot >= 0 && slot < this.count)) return "badSlot";
        if (!this.slotOpen(slot, level)) return "slotLocked";
        const def = skillDef(id);
        if (!def) return "badSkill";
        if (level < def.unlockLevel) return "skillLocked";
        const cur = this.skills[slot];
        if (cur === def.id) return "ok";
        const other = this.skills.indexOf(def.id);
        if (other >= 0) this.skills[other] = cur;
        this.skills[slot] = def.id;
        return "ok";
    }

    /** 卸下槽 slot 的技能（5.6a）。返回是否卸下了（越界、本来就空返回 false） */
    unequip(slot: number): boolean {
        if (!(slot >= 0 && slot < this.count) || !this.skills[slot]) return false;
        this.skills[slot] = null;
        return true;
    }

    serialize(): SkillBarSave {
        return { slots: this.skills.slice() };
    }

    /**
     * 读档：undefined（新存档或 5.6a 之前的旧存档）按默认装；不认识的 id 和重复的 id 当空槽；
     * 存档里比现在少的槽按默认补（默认技能已经装在别的槽时留空）。冷却清零。不检查等级（等级可能后读，释放时会查）
     */
    deserialize(data: SkillBarSave | undefined): void {
        this.resetCooldowns();
        const saved = data && Array.isArray(data.slots) ? data.slots : null;
        for (let i = 0; i < this.count; i++) this.skills[i] = null;
        if (!saved) {
            for (let i = 0; i < this.count; i++) this.skills[i] = DEFAULT_SLOT_SKILLS[i] ?? null;
            return;
        }
        for (let i = 0; i < this.count && i < saved.length; i++) {
            const def = typeof saved[i] === "string" ? skillDef(saved[i]) : undefined;
            if (def && this.skills.indexOf(def.id) < 0) this.skills[i] = def.id;
        }
        for (let i = saved.length; i < this.count; i++) {
            const d = DEFAULT_SLOT_SKILLS[i] ?? null;
            if (d && this.skills.indexOf(d) < 0) this.skills[i] = d;
        }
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
    requestLeap(dx: number, dz: number, dist: number, time: number, invuln: number, backward?: boolean): boolean;
}

/** 射箭（world/Projectiles 的 ArrowManager 满足） */
export interface SkillArrows {
    fire(from: Vec3Like, tx: number, ty: number, tz: number, target: ArrowTarget | null, shot: ShotInfo): void;
    /** 直线箭（5.6a 穿云箭）。没有时穿云箭退回 fire */
    fireStraight?(from: Vec3Like, tx: number, ty: number, tz: number, dist: number, speed: number, shot: ShotInfo): void;
    /** 只做表现、不命中的箭（5.6a 箭雨、震地箭）。没有时不画箭，伤害照常 */
    fireVisual?(from: Vec3Like, tx: number, ty: number, tz: number, element: string): void;
    /** 给刚射出的箭打符文标记和命中宽度（5.6b）。没有时贯日不加宽、蓄能/钉魂/回响没有命中效果 */
    tagLast?(tag: number, hitScale: number): void;
    /** 带标记的箭命中时的回调（5.6b；SkillSystem 构造时接上） */
    onTaggedHit?: ((tag: number, target: ArrowTarget, index: number, shot: ShotInfo) => void) | null;
}

/** 符文（5.6b）：game/combat/Runes 的 Runes 满足。active(id) = 这个符文正装着 */
export interface SkillRuneView {
    active(runeId: string): boolean;
}

/** 符文箭的标记（ArrowManager.tagLast 的 tag；只是编号） */
const TAG_CHARGE = 1;
const TAG_PIN = 2;
const TAG_ECHO = 3;

/** 自动瞄准（game/actors/MonsterManager 满足） */
export interface SkillTargets {
    nearest(pos: Vec2, range: number): ArrowTarget | null;
}

/** 当前元素（game/combat/PlayerCombat 满足） */
export interface SkillElement {
    readonly element: string;
}

/** 技能能打、能定身的目标（MonsterManager.targets 里的 Monster 满足） */
export interface SkillTarget {
    readonly pos: Vec2;
    readonly dead: boolean;
    readonly hitRadius?: number;
    /** 状态修正（5.0）：定身写 rooted；免控（controlImmune）的不定身 */
    readonly mods?: { rooted: number; readonly controlImmune: boolean; readonly hidden?: boolean };
    /** 击退（Monster.knockback；免控、冲刺中它自己会挡） */
    knockback?(dx: number, dz: number, dist: number): void;
}

/** 目标身上的元素状态（Status.stateOf 返回的 ElementStateView 满足） */
export interface SkillElementState {
    readonly element: string;
    readonly stacks: number;
    readonly fullElement: string;
    readonly fullLeft: number;
}

/** 技能表现的种类（SkillHost.fx） */
export type SkillFxKind =
    | "trapPlaced" | "trapTriggered" | "trapExpired" | "rainWave" | "quake" | "decoyStart" | "decoyEnd" | "burst" | "buffStart"
    // 5.6b 符文
    | "minePlaced" | "mineExploded" | "smoke" | "skyStrike" | "decoyBlast" | "decoySwap" | "windWall" | "echo";

/**
 * 组装根注入的入口（5.6a；和 5.7 的 UltimateHost 同一种写法）。范围伤害、定身、元素爆发要用。
 * 没有接 host 时，陷阱、箭雨、震地箭、元素爆发放不了（unavailable），其余技能照常
 */
export interface SkillHost {
    /** 当前所有能打的目标（MonsterManager.targets） */
    readonly targets: readonly SkillTarget[];
    /** 对目标结算一次 skillMul 倍率、element 元素的伤害（叠 stacks 层元素；方向用于击退和伤害数字） */
    hit(target: SkillTarget, skillMul: number, element: string, stacks: number, dirX: number, dirZ: number): void;
    /** 目标身上的元素状态（Status.stateOf）；没有为 null。不给时元素爆发按 0 层算 */
    elementState?(target: SkillTarget): SkillElementState | null;
    /** 清掉目标身上的元素状态（元素爆发引爆后）。不给时不清 */
    consumeElement?(target: SkillTarget): void;
    /** 表现（陷阱、箭雨、震地、分身、爆发、增益）；x、z 是位置。可以不给 */
    fx?(kind: SkillFxKind, x: number, z: number): void;
    /** 给目标叠元素层数、不造成伤害（5.6b 元素爆发"链爆""保留"；Status.onElementHit）。不给时这两个符文没有效果 */
    applyElement?(target: SkillTarget, element: string, stacks: number): void;
    /** 回灵息（5.6b 元素爆发"汲取"）。不给时没有效果 */
    restoreStamina?(amount: number): void;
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
    /** 随机数 [0,1)（箭雨表现箭的落点）。不传时用 SeededRng(SEED + 5606) */
    rng?: () => number;
    /** 不注册 DEBUG 读数（测试用） */
    noReadout?: boolean;
}

/** 一个陷阱槽 */
interface Trap { active: boolean; x: number; z: number; life: number; seq: number; element: string }

// ───────── 技能系统 ─────────

export class SkillSystem {
    /** 释放成功时调用（音效、取消砍树等由组装根接）。slot 从 0 开始 */
    onCast: (id: SkillId, slot: number) => void = () => { };
    /**
     * 每射出一支技能箭调用一次（shot 是复用的对象，回调里不要保存）。
     * 组装根要不要接到 arrowFired 事件自己决定：散射一次 5 支，接上会响 5 次放箭音效
     */
    onArrowFired: (shot: Readonly<PlayerShot>) => void = () => { };
    /** 换了技能（equip / unequip 成功）时调用：组装根接到保存请求、HUD 刷新（5.6a） */
    onLoadoutChanged: () => void = () => { };
    /** 战斗中（5.6a：换技能要脱战 5 秒）。组装根设成 () => !life.outOfCombat；默认不在战斗 */
    inCombat: () => boolean = () => false;
    /** 范围伤害、定身、元素状态的入口（5.6a）。组装根设；为 null 时陷阱、箭雨、震地箭、元素爆发放不了 */
    host: SkillHost | null = null;
    /** 装着的符文（5.6b；组装根设成 game/combat/Runes 的 Runes）。为 null 时所有技能和 5.6a 一样 */
    runes: SkillRuneView | null = null;
    /**
     * 已获得的元素（5.6b 散射"元素散射"只轮流用这些；组装根按能力接）。为 null 时用 data/Runes 的四种元素全部
     */
    elementsOwned: (() => readonly string[]) | null = null;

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
    private rng: () => number;
    private unregisterReadout: () => void = () => { };

    // ---- 进行中的效果（构造时分配，update 里只改字段） ----
    private traps: Trap[] = [];
    private trapSeq = 0;
    private rain = {
        active: false, x: 0, z: 0, t: 0, next: 0, element: NO_ELEMENT as string, def: null as SkillDef | null,
        // 5.6b 符文：半径、每波倍率、第一波叠几层、跟随主角
        radius: 0, mul: 0, firstStacks: 1, follow: false,
    };
    private quake = {
        active: false, x: 0, z: 0, t: 0, element: NO_ELEMENT as string, def: null as SkillDef | null,
        // 5.6b 符文：形状（circle 原样 / fissure 地裂 / gravity 引力）、地裂方向、倍率乘数、余震还要不要来
        mode: "circle" as "circle" | "fissure" | "gravity", dx: 0, dz: 0, mulScale: 1, after: false,
    };
    private barrage = { active: false, t: 0, next: 0, element: NO_ELEMENT as string, def: null as SkillDef | null };
    private decoy = {
        active: false, pos: { x: 0, z: 0 } as Vec2, heading: 0, left: 0, def: null as SkillDef | null,
        // 5.6b 符文：模仿倍率（没有符文 = def.mimicMul）、消失时爆炸、换位用过没有
        mimic: 0, blast: false, swapped: false,
    };
    /** 增益剩余秒（下标同 SKILLS；只有 buff 类技能会大于 0） */
    private buffLeft: number[] = [];
    /** 追魂箭选目标用的预分配数组 */
    private picks: SkillTarget[] = [];
    private pickDist: number[] = [];
    /** host.targets 的快照：hit 打死目标时 MonsterManager 会 splice 数组，边遍历边打会跳过下一只 */
    private snap: SkillTarget[] = [];
    /** 分身射箭用 */
    private mimicShot: PlayerShot = {
        charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false, element: NO_ELEMENT, elementStacks: 1,
    };
    private decoyMuzzle: Vec3Like = {
        x: 0, y: 0, z: 0,
        setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; },
    };

    // ---- 符文的进行中效果（5.6b；构造时分配） ----
    /** 回旋：等着飞回的箭 */
    private returns: { active: boolean; x: number; y: number; z: number; t: number; element: string; mul: number }[] = [];
    /** 地雷 */
    private mines: Trap[] = [];
    private mineSeq = 0;
    /** 迷雾：烟雾 */
    private smoke = { active: false, x: 0, z: 0, left: 0 };
    /** 二段跳：第二次的窗口还剩多少秒（0 = 没有窗口），窗口属于哪个槽 */
    private doubleJump = { left: 0, slot: -1 };
    /** 天穹：等着落下的巨箭 */
    private sky = { active: false, x: 0, z: 0, t: 0, element: NO_ELEMENT as string, mul: 0, target: null as ArrowTarget | null };
    /** 回响：等着结算的延迟伤害 */
    private echoes: { active: boolean; target: SkillTarget | null; t: number; mul: number; element: string }[] = [];
    /** 双影：第二个分身 */
    private decoy2 = { active: false, pos: { x: 0, z: 0 } as Vec2, heading: 0 };
    /** 风墙：中心、沿墙方向（单位向量）、剩余秒、已经推过的怪 */
    private wall = { active: false, x: 0, z: 0, tx: 0, tz: 0, left: 0, hits: [] as SkillTarget[] };
    /** 锁喉：这次鹰眼的首次命中用掉了没有 */
    private throatUsed = false;
    /** 链爆选目标用 */
    private near: SkillTarget[] = [];
    private nearDist: number[] = [];
    /** 元素散射：可用的元素（复用） */
    private elems: string[] = [];

    constructor(private o: SkillSystemOptions) {
        if (o.rng) this.rng = o.rng;
        else {
            const r = new SeededRng(SEED + SKILL_RNG_SALT);
            this.rng = () => r.next();
        }
        let maxTraps = 0;
        for (const s of SKILLS) {
            this.buffLeft.push(0);
            if (s.kind === "trap") maxTraps = Math.max(maxTraps, s.maxCount ?? 1);
        }
        for (let i = 0; i < maxTraps; i++) this.traps.push({ active: false, x: 0, z: 0, life: 0, seq: 0, element: NO_ELEMENT });
        // 5.6b 符文的预分配
        let maxVolley = 0;
        for (const s of SKILLS) if (s.kind === "volley") maxVolley = Math.max(maxVolley, s.arrows);
        for (let i = 0; i < maxVolley; i++) this.returns.push({ active: false, x: 0, y: 0, z: 0, t: 0, element: NO_ELEMENT, mul: 0 });
        for (let i = 0; i < RUNE_MINE_MAX; i++) this.mines.push({ active: false, x: 0, z: 0, life: 0, seq: 0, element: NO_ELEMENT });
        for (let i = 0; i < RUNE_ECHO_MAX; i++) this.echoes.push({ active: false, target: null, t: 0, mul: 0, element: NO_ELEMENT });
        // 带符文标记的箭命中时回到这里（ArrowManager 有 tagLast 才接；假的 arrows 不动）
        if (o.arrows.tagLast) o.arrows.onTaggedHit = (tag, t, i, shot) => this.onArrowHit(tag, t, i, shot);
        if (!o.noReadout) {
            this.unregisterReadout = registerReadout("技能", () => {
                const parts: string[] = [];
                for (let i = 0; i < this.bar.count; i++) {
                    const name = this.slotName(i) ?? "空";
                    const left = this.bar.cooldownLeft(i);
                    parts.push(`${i + 1}:${name}${!this.slotUnlocked(i) ? "(锁)" : left > 0 ? ` ${left.toFixed(1)}s` : ""}`);
                }
                return parts.join(" ") + ` 陷阱 ${this.trapCount}${this.decoy.active ? " 分身" : ""}`;
            });
        }
    }

    // ---- HUD 读的状态（ui/HudData 的 SkillBarView） ----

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

    // ---- 给组装根读的增益和分身（5.6a） ----

    /** 移速倍数（风行 1.5；没有增益 1）。组装根乘进 PlayerMovement.speedMul。5.6b："移动连射"连射期间再 × 0.7 */
    get moveSpeedMul(): number {
        const m = 1 + this.buffSum("moveSpeed");
        return this.barrage.active && this.rune("barrage_move") ? m * RUNE_BARRAGE_MOVE_MUL : m;
    }
    /** 翻滚不耗灵息（风行）。组装根接到翻滚的灵息消耗 */
    get dodgeFree(): boolean {
        for (let k = 0; k < SKILLS.length; k++) if (this.buffLeft[k] > 0 && SKILLS[k].dodgeFree) return true;
        return false;
    }
    /** 暴击率加成（比例，鹰眼 0.3）。组装根加进 CombatRules.critBonus */
    get critBonus(): number { return this.buffSum("critRate"); }
    /** 射程倍数（鹰眼 1.5；没有增益 1）。自动瞄准距离乘它（这里和 PlayerCombat 用） */
    get rangeMul(): number { return 1 + this.buffSum("rangeBonus"); }
    /** 技能增益还剩多少秒（没有为 0） */
    buffRemaining(id: SkillId): number { return this.buffLeft[skillIndex(id)] ?? 0; }
    /** 分身的位置（没有分身时 null）。组装根交给怪物当作仇恨目标 */
    get decoyPos(): Vec2 | null { return this.decoy.active ? this.decoy.pos : null; }
    /** 现有陷阱数 */
    get trapCount(): number {
        let n = 0;
        for (const t of this.traps) if (t.active) n++;
        return n;
    }
    /** 第 i 个陷阱的位置（没有为 null；表现和测试用） */
    trapAt(i: number): Vec2 | null {
        const t = this.traps[i];
        return t && t.active ? t : null;
    }
    /** 陷阱槽位数（trapAt(i) 的 i 取 0 到 trapSlots - 1；组装根遍历诱饵陷阱用） */
    get trapSlots(): number { return this.traps.length; }
    /** 箭雨、震地箭、连珠箭、分身有没有在进行（测试和 DEBUG 用） */
    get busy(): boolean { return this.rain.active || this.quake.active || this.barrage.active || this.decoy.active; }

    // ---- 符文给组装根读的状态（5.6b；没装对应符文时都是"没有效果"的值） ----

    /** 这个符文正装着（runes 为 null 时都是 false） */
    private rune(id: string): boolean { return !!this.runes && this.runes.active(id); }
    /** 连珠箭进行中、且没装"移动连射"：设计里连射时站定（5.6a 没有定住主角；要不要定住由组装根决定，见 5.6b 集成说明） */
    get barrageRooted(): boolean { return this.barrage.active && !this.rune("barrage_move"); }
    /** 普攻攻速加成（比例；风行"疾风"持续期间 0.4，否则 0）。组装根加进普攻的攻速 */
    get attackSpeedBonus(): number {
        return this.buffRemaining("windwalk") > 0 && this.rune("windwalk_gale") ? RUNE_GALE_ATTACK_SPEED : 0;
    }
    /** 滑翔不耗灵息（风行"乘风"持续期间）。组装根接到滑翔的灵息消耗 */
    get glideFree(): boolean { return this.buffRemaining("windwalk") > 0 && this.rune("windwalk_ride"); }
    /** 洞察半径（米；鹰眼"洞察"持续期间 30，否则 0）：这个范围内的隐身怪和隐藏宝箱显示出来 */
    get insightRadius(): number { return this.buffRemaining("eagleEye") > 0 && this.rune("eagleEye_insight") ? RUNE_INSIGHT_RADIUS : 0; }
    /** 诱饵半径（米；装了绊索陷阱"诱饵"时 10，否则 0）：这个范围内的怪被 trapAt(i) 的陷阱吸引 */
    get lureRadius(): number { return this.rune("trap_lure") && this.trapCount > 0 ? RUNE_LURE_RADIUS : 0; }
    /** 迷雾：(x, z) 在烟雾里（怪物看不见烟雾里的主角，组装根接到仇恨判定） */
    inSmoke(x: number, z: number): boolean {
        const s = this.smoke;
        if (!s.active) return false;
        const dx = x - s.x, dz = z - s.z;
        return dx * dx + dz * dz <= RUNE_SMOKE_RADIUS * RUNE_SMOKE_RADIUS;
    }
    /** 烟雾的位置（没有为 null；表现用） */
    get smokePos(): Vec2 | null { return this.smoke.active ? this.smoke : null; }
    /** 分身个数（0、1；双影 2） */
    get decoyCount(): number { return (this.decoy.active ? 1 : 0) + (this.decoy2.active ? 1 : 0); }
    /** 第 i 个分身的位置（0 = decoyPos，1 = 双影的第二个；没有为 null） */
    decoyPosAt(i: number): Vec2 | null {
        if (i === 0) return this.decoyPos;
        return i === 1 && this.decoy2.active ? this.decoy2.pos : null;
    }
    /** 现有地雷数和第 i 颗的位置（表现和测试用） */
    get mineCount(): number {
        let n = 0;
        for (const m of this.mines) if (m.active) n++;
        return n;
    }
    mineAt(i: number): Vec2 | null {
        const m = this.mines[i];
        return m && m.active ? m : null;
    }
    /** 二段跳的第二次还能放多少秒（0 = 没有） */
    get doubleJumpLeft(): number { return this.doubleJump.left; }
    /** 风墙在不在（表现和测试用） */
    get windWallActive(): boolean { return this.wall.active; }
    /**
     * 鹰眼"锁喉"：这次命中要不要按叠满处理（每次鹰眼只有第一次命中返回 true，之后 false）。
     * 组装根在主角的命中结算里调用：返回 true 时这一下的元素层数按 3 层（叠满 = 冻结/焚身/感电/风蚀）
     */
    takeFirstHitFull(): boolean {
        if (this.throatUsed || !(this.buffRemaining("eagleEye") > 0) || !this.rune("eagleEye_throat")) return false;
        this.throatUsed = true;
        return true;
    }
    /** 主角击杀了一只怪（组装根在击杀事件里调用）：鹰眼"猎杀"持续期间加 2 秒（不超过鹰眼的总时长） */
    notifyKill() {
        const k = skillIndex("eagleEye");
        if (k < 0 || !(this.buffLeft[k] > 0) || !this.rune("eagleEye_hunt")) return;
        this.buffLeft[k] = Math.min(SKILLS[k].duration ?? 0, this.buffLeft[k] + RUNE_HUNT_EXTEND);
    }

    // ---- 换技能（5.6a） ----

    /** 当前等级已学会的技能 */
    learned(id: string): boolean {
        const d = skillDef(id);
        return !!d && this.o.level() >= d.unlockLevel;
    }

    /** 换技能：战斗中不能换，其余规则见 SkillBar.equip。成功时调 onLoadoutChanged */
    equip(slot: number, id: string): EquipResult {
        if (this.inCombat()) return "combat";
        const before = this.bar.skill(slot);
        const r = this.bar.equip(slot, id, this.o.level());
        if (r === "ok" && before !== this.bar.skill(slot)) this.onLoadoutChanged();
        return r;
    }

    /** 卸下槽 slot 的技能：战斗中不能卸。返回结果（空槽、越界也返回 "badSlot"） */
    unequip(slot: number): EquipResult {
        if (this.inCombat()) return "combat";
        if (!this.bar.unequip(slot)) return "badSlot";
        this.onLoadoutChanged();
        return "ok";
    }

    // ---- 释放 ----

    /** 现在能不能释放槽 i（"ok" = 能） */
    check(slot: number): CastBlock {
        const a = this.o.actor, s = this.state;
        s.level = this.o.level();
        s.dodging = a.dodging;
        s.dead = a.dead;
        const r = this.bar.check(slot, s);
        if (r !== "ok") return r;
        const def = skillDef(this.bar.skill(slot)) as SkillDef;
        if ((needsHost(def) || (def.kind === "pierce" && this.rune("pierce_sky"))) && !this.host) return "unavailable";
        if (def.kind === "burst" && !this.aimTarget()) return "noTarget";
        return "ok";
    }

    /** 技能键（slot 从 0 开始：1 键 = 0）。能放就放并开始冷却，返回 "ok"；否则返回原因，什么都不做 */
    cast(slot: number): CastBlock {
        // 5.6b 影分身"换位"：分身在场时再按一次技能键，和分身换位（每个分身一次，不进冷却）
        if (this.bar.skill(slot) === "decoy" && this.decoy.active && !this.decoy.swapped && this.rune("decoy_swap")) {
            return this.swapWithDecoy(slot);
        }
        const r = this.check(slot);
        if (r !== "ok") return r;
        const def = skillDef(this.bar.skill(slot)) as SkillDef;
        if (!this.perform(def)) return "busy";
        const cdr = this.o.cdr ? this.o.cdr() : 0;
        // 5.6b 后跃射击"二段跳"：第一次放完开一个窗口、先不进冷却；窗口里放第二次（或窗口过了）才开始冷却
        if (def.id === "backleap" && this.rune("backleap_doubleJump")) {
            const w = this.doubleJump;
            if (w.left > 0 && w.slot === slot) { w.left = 0; w.slot = -1; }
            else {
                w.left = RUNE_DOUBLE_JUMP_WINDOW;
                w.slot = slot;
                this.onCast(def.id, slot);
                return "ok";
            }
        }
        this.bar.startCooldown(slot, cooldownFor(def.cooldown, cdr));
        this.onCast(def.id, slot);
        return "ok";
    }

    /**
     * 主角放了一支普攻或蓄力箭（PlayerCombat.releaseArrow 调用）：有分身时，分身朝它最近的怪也射一支，伤害 × mimicMul（影分身 50%）。
     * 分身的箭不暴击、不算完美射击和蓄力（不额外回大招能量），元素和叠层跟主角这一箭一样
     */
    mimic(shot: Readonly<ShotInfo>) {
        const d = this.decoy;
        if (!d.active || !d.def) return;
        const m = this.mimicShot;
        m.charge = shot.charge;
        m.pierce = shot.pierce;
        // d.mimic：没有符文 = def.mimicMul（50%）；双影 30%
        m.skillMul = shot.skillMul * d.mimic;
        m.heavy = !!shot.heavy;
        m.perfect = false;
        m.crit = false;
        m.charged = false;
        m.element = shot.element || NO_ELEMENT;
        m.elementStacks = shot.elementStacks ?? 1;
        this.mimicFrom(d);
        if (this.decoy2.active) this.mimicFrom(this.decoy2);
    }

    /** 一个分身朝它最近的怪射一支 mimicShot */
    private mimicFrom(d: { pos: Vec2; heading: number }) {
        const m = this.mimicShot;
        const p = d.pos;
        this.decoyMuzzle.setValue(p.x, groundY(p.x, p.z) + DECOY_MUZZLE_HEIGHT, p.z);
        const t = this.o.targets.nearest(p, this.range());
        if (t && !t.dead) {
            d.heading = Math.atan2(t.pos.x - p.x, t.pos.z - p.z);
            this.o.arrows.fire(this.decoyMuzzle, t.pos.x, t.centerY, t.pos.z, t, m);
        } else {
            const tx = p.x + Math.sin(d.heading) * SKILL_FALLBACK_RANGE, tz = p.z + Math.cos(d.heading) * SKILL_FALLBACK_RANGE;
            this.o.arrows.fire(this.decoyMuzzle, tx, groundY(tx, tz) + 1, tz, null, m);
        }
    }

    /** 推进冷却和进行中的效果（玩法 dt = gdt） */
    update(dt: number) {
        this.bar.update(dt);
        if (!(dt > 0)) return;
        for (let k = 0; k < this.buffLeft.length; k++) {
            if (this.buffLeft[k] > 0) this.buffLeft[k] = Math.max(0, this.buffLeft[k] - dt);
        }
        this.updateTraps(dt);
        this.updateRain(dt);
        this.updateQuake(dt);
        this.updateBarrage(dt);
        const d = this.decoy;
        if (d.active) {
            d.left -= dt;
            if (d.left <= COOLDOWN_EPS) this.endDecoy();
        }
        // 5.6b 符文
        this.updateMines(dt);
        this.updateReturns(dt);
        this.updateEchoes(dt);
        this.updateSky(dt);
        this.updateSmoke(dt);
        this.updateWall(dt);
        this.updateDoubleJump(dt);
    }

    /** 读档、复活、换场景：清掉进行中的效果（陷阱、箭雨、震地、连射、分身、增益），冷却不动 */
    clearEffects() {
        for (const t of this.traps) t.active = false;
        this.rain.active = false;
        this.quake.active = false;
        this.barrage.active = false;
        this.decoy.blast = false;
        if (this.decoy.active) this.endDecoy();
        for (let k = 0; k < this.buffLeft.length; k++) this.buffLeft[k] = 0;
        // 5.6b 符文
        for (const m of this.mines) m.active = false;
        for (const r of this.returns) r.active = false;
        for (const e of this.echoes) { e.active = false; e.target = null; }
        this.smoke.active = false;
        this.sky.active = false;
        this.sky.target = null;
        this.wall.active = false;
        this.wall.hits.length = 0;
        this.doubleJump.left = 0;
        this.throatUsed = false;
    }

    destroy() {
        this.unregisterReadout();
        this.onCast = () => { };
        this.onArrowFired = () => { };
        this.onLoadoutChanged = () => { };
        this.host = null;
        this.runes = null;
        if (this.o.arrows.onTaggedHit !== undefined) this.o.arrows.onTaggedHit = null;
    }

    // ───────── 释放的各技能 ─────────

    /** 执行技能。返回 false = 没能开始（后跃没开始），这时不进冷却 */
    private perform(def: SkillDef): boolean {
        switch (def.kind) {
            case "volley": return this.performVolley(def);
            case "pierce": this.performPierce(def); return true;
            case "trap": this.performTrap(def); return true;
            case "homing": this.performHoming(def); return true;
            case "rain": this.performRain(def); return true;
            case "quake": this.performQuake(def); return true;
            case "decoy": this.performDecoy(def); return true;
            case "burst": return this.performBurst(def);
            case "barrage": this.performBarrage(def); return true;
            case "buff": this.performBuff(def); return true;
            default: return false;
        }
    }

    /** 自动瞄准距离（米）：ATTACK_RANGE × 鹰眼的射程倍数 */
    private range(): number { return ATTACK_RANGE * this.rangeMul; }

    /** 射程内最近的活目标；没有为 null */
    private aimTarget(): ArrowTarget | null {
        const t = this.o.targets.nearest(this.o.actor.pos, this.range());
        return t && !t.dead ? t : null;
    }

    /** 转向目标（没有就保持面向）并同步模型，返回目标 */
    private face(): ArrowTarget | null {
        const a = this.o.actor;
        const t = this.aimTarget();
        if (t) {
            const dx = t.pos.x - a.pos.x, dz = t.pos.z - a.pos.z;
            if (dx || dz) a.heading = Math.atan2(dx, dz);
        }
        a.syncNode();
        return t;
    }

    /** 准备一支技能箭的参数：倍率、不穿透、带当前元素各叠 1 层 */
    private prepShot(mul: number, element: string): PlayerShot {
        const shot = this.shot;
        shot.skillMul = mul;
        shot.pierce = 0;
        shotElement(element, shot);
        return shot;
    }

    /**
     * 散射、后跃射击（3.5 原样）：转向目标 →（有后跃时）后跃 → 按扇形射箭。返回 false = 后跃没开始（这时不射箭、不进冷却）。
     * 后跃在射箭之前判断，是为了失败时什么都不发生；位移从下一帧的 dodgeStep 才开始，所以箭仍然从起跳点射出
     */
    private performVolley(def: SkillDef): boolean {
        const a = this.o.actor;
        const target = this.face();
        let dist = SKILL_FALLBACK_RANGE;
        if (target) dist = Math.hypot(target.pos.x - a.pos.x, target.pos.z - a.pos.z);
        const h = a.heading;
        if (def.leapDist > 0) {
            // 朝目标的反方向跳；整个后跃过程无敌（设计"跃起期间无敌"）
            if (!a.requestLeap(-Math.sin(h), -Math.cos(h), def.leapDist, def.leapTime, def.leapTime)) return false;
        }
        a.muzzle(this.muzzle);
        // 5.6b 符文（没装时 spread、mul、元素都和原来一样）
        const isScatter = def.id === "scatter";
        const focus = isScatter && this.rune("scatter_focus");
        const boomerang = isScatter && this.rune("scatter_boomerang");
        const elems = isScatter && this.rune("scatter_elements") ? this.scatterElements() : null;
        if (def.id === "backleap") {
            // 地雷：起跳处（位移下一帧才开始，现在还在起跳点）；迷雾：按后跃方向预计的落地处
            if (this.rune("backleap_mine")) this.placeMine(a.pos.x, a.pos.z);
            if (this.rune("backleap_smoke")) this.placeSmoke(a.pos.x - Math.sin(h) * def.leapDist, a.pos.z - Math.cos(h) * def.leapDist);
        }
        const shot = this.shot;
        shot.skillMul = focus ? def.mul * RUNE_FOCUS_MUL : def.mul;
        shot.pierce = 0;
        const heads = fanHeadings(h, def.arrows, focus ? RUNE_FOCUS_SPREAD : def.spreadDeg, this.headings);
        const mid = (heads.length - 1) / 2;
        const sideDist = Math.max(dist, SKILL_FALLBACK_RANGE);
        for (let i = 0; i < heads.length; i++) {
            // 每支箭单独带元素、单独叠 1 层（不是重击）。元素散射：依次换元素
            const element = elems ? elems[i % elems.length] : this.o.element.element;
            shotElement(element, shot);
            let tx: number, ty: number, tz: number;
            if (i === mid && target) {
                tx = target.pos.x; ty = target.centerY; tz = target.pos.z;
                this.o.arrows.fire(this.muzzle, tx, ty, tz, target, shot);
            } else {
                tx = a.pos.x + Math.sin(heads[i]) * sideDist; tz = a.pos.z + Math.cos(heads[i]) * sideDist; ty = groundY(tx, tz) + 1;
                this.o.arrows.fire(this.muzzle, tx, ty, tz, null, shot);
            }
            this.onArrowFired(shot);
            if (boomerang) this.queueReturn(i, tx, ty, tz, element, shot.skillMul * RUNE_BOOMERANG_MUL);
        }
        return true;
    }

    /** 元素散射用的元素（已获得的元素，按 data/Runes 的顺序，从当前元素开始轮流；没有已获得的元素时用当前元素） */
    private scatterElements(): readonly string[] {
        const out = this.elems;
        out.length = 0;
        const owned = this.elementsOwned ? this.elementsOwned() : RUNE_SCATTER_ELEMENTS;
        for (const e of RUNE_SCATTER_ELEMENTS) if (owned.indexOf(e) >= 0) out.push(e);
        if (out.length === 0) { out.push(this.o.element.element); return out; }
        // 从当前元素开始
        const k = out.indexOf(this.o.element.element);
        for (let i = 0; i < k; i++) out.push(out.shift() as string);
        return out;
    }

    /** 穿云箭：直线 range 米，穿透全部 */
    private performPierce(def: SkillDef) {
        const a = this.o.actor;
        const t = this.face();
        a.muzzle(this.muzzle);
        const m = this.muzzle;
        const shot = this.prepShot(def.mul, this.o.element.element);
        shot.pierce = Infinity;
        const range = def.range ?? SKILL_FALLBACK_RANGE;
        // 朝目标的身体中心；没有目标时水平朝面向
        let tx: number, ty: number, tz: number;
        if (t) { tx = t.pos.x; ty = t.centerY; tz = t.pos.z; }
        else { tx = m.x + Math.sin(a.heading); ty = m.y; tz = m.z + Math.cos(a.heading); }
        const arrows = this.o.arrows;
        // 5.6b 天穹：改为向上射（表现箭），2 秒后在目标处（没有目标：面前 range 米内的落点）落下一道巨箭
        if (this.rune("pierce_sky")) {
            const s = this.sky;
            const h = a.heading;
            if (t) { s.x = t.pos.x; s.z = t.pos.z; }
            else { s.x = a.pos.x + Math.sin(h) * SKILL_FALLBACK_RANGE; s.z = a.pos.z + Math.cos(h) * SKILL_FALLBACK_RANGE; }
            s.active = true;
            s.t = RUNE_SKY_DELAY;
            s.element = shot.element || NO_ELEMENT;
            s.mul = def.mul;
            s.target = t;
            if (arrows.fireVisual) arrows.fireVisual(m, m.x, m.y + RUNE_SKY_HEIGHT, m.z, s.element);
            this.onArrowFired(shot);
            shot.pierce = 0;
            return;
        }
        if (arrows.fireStraight) arrows.fireStraight(m, tx, ty, tz, range, PIERCE_SPEED, shot);
        else {
            const h = a.heading, fx = a.pos.x + Math.sin(h) * range, fz = a.pos.z + Math.cos(h) * range;
            arrows.fire(m, fx, groundY(fx, fz) + 1, fz, null, shot);
        }
        // 5.6b 贯日（命中宽度 ×3）、蓄能（每穿透 1 个 +20%，命中回调里改倍率）
        const wide = this.rune("pierce_wide"), charge = this.rune("pierce_charge");
        if ((wide || charge) && arrows.tagLast) arrows.tagLast(charge ? TAG_CHARGE : 0, wide ? RUNE_WIDE_SCALE : 1);
        this.onArrowFired(shot);
        shot.pierce = 0;
    }

    /** 绊索陷阱：脚下放一个，满了替换最早的 */
    private performTrap(def: SkillDef) {
        const a = this.o.actor;
        const max = Math.min(def.maxCount ?? 1, this.traps.length);
        let slot = -1, oldest = -1;
        for (let i = 0; i < max; i++) {
            const t = this.traps[i];
            if (!t.active) { slot = i; break; }
            if (oldest < 0 || t.seq < this.traps[oldest].seq) oldest = i;
        }
        if (slot < 0) slot = oldest;
        const t = this.traps[slot];
        t.active = true;
        t.x = a.pos.x;
        t.z = a.pos.z;
        t.life = TRAP_LIFETIME;
        t.seq = ++this.trapSeq;
        t.element = this.o.element.element;
        if (this.host && this.host.fx) this.host.fx("trapPlaced", t.x, t.z);
    }

    /** 追魂箭：arrows 支追踪箭，依次分给最近的几个目标。5.6b 群狼：6 支 90%；钉魂/回响：给箭打标记 */
    private performHoming(def: SkillDef) {
        const a = this.o.actor;
        const first = this.face();
        a.muzzle(this.muzzle);
        const pack = this.rune("homing_pack");
        const n = pack ? RUNE_PACK_ARROWS : def.arrows;
        const mul = pack ? RUNE_PACK_MUL : def.mul;
        const picks = this.pickTargets(first, n);
        const element = this.o.element.element;
        const pin = this.rune("homing_pin"), echo = this.rune("homing_echo");
        if (picks > 0) {
            for (let i = 0; i < n; i++) {
                const t = this.picks[i % picks] as unknown as ArrowTarget;
                const shot = this.prepShot(mul, element);
                this.o.arrows.fire(this.muzzle, t.pos.x, t.centerY, t.pos.z, t, shot);
                if ((pin || echo) && this.o.arrows.tagLast) this.o.arrows.tagLast(pin ? TAG_PIN : TAG_ECHO, 1);
                this.onArrowFired(shot);
            }
            return;
        }
        // 没有目标：朝面向扇形射出，不追踪
        const heads = fanHeadings(a.heading, n, def.spreadDeg, this.headings);
        for (let i = 0; i < heads.length; i++) {
            const shot = this.prepShot(mul, element);
            const tx = a.pos.x + Math.sin(heads[i]) * SKILL_FALLBACK_RANGE, tz = a.pos.z + Math.cos(heads[i]) * SKILL_FALLBACK_RANGE;
            this.o.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
            this.onArrowFired(shot);
        }
    }

    /**
     * 追魂箭的目标：first（自动瞄准的那只）排第一，再按距离补上 host.targets 里射程内的其他活目标（隐身的不选），最多 n 个，
     * 写进 this.picks，返回个数。没有 host 时只有 first
     */
    private pickTargets(first: ArrowTarget | null, n: number): number {
        const picks = this.picks, dist = this.pickDist;
        picks.length = 0;
        dist.length = 0;
        if (!first) return 0;
        picks.push(first as unknown as SkillTarget);
        dist.push(-1);
        const h = this.host;
        if (!h) return 1;
        const p = this.o.actor.pos, r = this.range(), list = h.targets;
        for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (t.dead || (t as unknown) === first || (t.mods && t.mods.hidden)) continue;
            const d = Math.hypot(t.pos.x - p.x, t.pos.z - p.z);
            if (d > r) continue;
            // 按距离插入（个数很少，插入排序即可），只留前 n 个
            let k = picks.length;
            while (k > 1 && dist[k - 1] > d) k--;
            if (k >= n) continue;
            picks.splice(k, 0, t);
            dist.splice(k, 0, d);
            if (picks.length > n) { picks.length = n; dist.length = n; }
        }
        return picks.length;
    }

    /** 箭雨：落在目标处（没有目标时面前 RAIN_FALLBACK_DIST 米） */
    private performRain(def: SkillDef) {
        const a = this.o.actor;
        const t = this.face();
        const r = this.rain;
        if (t) { r.x = t.pos.x; r.z = t.pos.z; }
        else { r.x = a.pos.x + Math.sin(a.heading) * RAIN_FALLBACK_DIST; r.z = a.pos.z + Math.cos(a.heading) * RAIN_FALLBACK_DIST; }
        r.active = true;
        r.t = 0;
        r.next = 0;
        r.element = this.o.element.element;
        r.def = def;
        // 5.6b 符文：移动箭雨（跟着主角，落点每波取主角位置）、集中（半径 3 米、伤害 ×2）、元素云（第一波按叠满给元素）
        const focus = this.rune("rain_focus");
        r.radius = focus ? RUNE_RAIN_FOCUS_RADIUS : def.radius ?? 0;
        r.mul = focus ? def.mul * RUNE_RAIN_FOCUS_MUL : def.mul;
        r.firstStacks = this.rune("rain_cloud") ? RUNE_CLOUD_STACKS : 1;
        r.follow = this.rune("rain_follow");
        if (r.follow) { r.x = a.pos.x; r.z = a.pos.z; }
    }

    /** 震地箭：射一支表现用的箭，飞到落点后结算 */
    private performQuake(def: SkillDef) {
        const a = this.o.actor;
        const t = this.face();
        const q = this.quake;
        if (t) { q.x = t.pos.x; q.z = t.pos.z; }
        else { q.x = a.pos.x + Math.sin(a.heading) * SKILL_FALLBACK_RANGE; q.z = a.pos.z + Math.cos(a.heading) * SKILL_FALLBACK_RANGE; }
        a.muzzle(this.muzzle);
        const m = this.muzzle;
        q.element = this.o.element.element;
        q.def = def;
        q.active = true;
        q.t = arrowFlightTime(Math.hypot(q.x - m.x, q.z - m.z));
        // 5.6b 符文：地裂（从落点沿主角 → 落点方向 12 米）、引力（把 8 米内拉向落点）、余震（1 秒后再震一次 60%）
        q.mode = this.rune("quake_fissure") ? "fissure" : this.rune("quake_gravity") ? "gravity" : "circle";
        q.mulScale = 1;
        q.after = this.rune("quake_aftershock");
        const dx = q.x - a.pos.x, dz = q.z - a.pos.z, l = Math.hypot(dx, dz);
        if (l > 0) { q.dx = dx / l; q.dz = dz / l; } else { q.dx = Math.sin(a.heading); q.dz = Math.cos(a.heading); }
        if (this.o.arrows.fireVisual) this.o.arrows.fireVisual(m, q.x, groundY(q.x, q.z), q.z, q.element);
    }

    /** 影分身：原地留下分身（已有分身时替换） */
    private performDecoy(def: SkillDef) {
        const a = this.o.actor;
        if (this.decoy.active) this.endDecoy();
        const d = this.decoy;
        d.active = true;
        d.pos.x = a.pos.x;
        d.pos.z = a.pos.z;
        d.heading = a.heading;
        d.left = def.duration ?? 0;
        d.def = def;
        // 5.6b 符文：双影（2 个分身，各 30%）、爆影（消失时爆炸）、换位（重新可用）
        const twin = this.rune("decoy_twin");
        d.mimic = twin ? RUNE_TWIN_MIMIC : def.mimicMul ?? 0;
        d.blast = this.rune("decoy_blast");
        d.swapped = false;
        if (this.host && this.host.fx) this.host.fx("decoyStart", d.pos.x, d.pos.z);
        if (twin && RUNE_TWIN_COUNT > 1) {
            // 第二个分身在主角右侧 RUNE_TWIN_OFFSET 米（右 = 面向顺时针 90°）
            const d2 = this.decoy2;
            d2.active = true;
            d2.pos.x = a.pos.x + Math.cos(a.heading) * RUNE_TWIN_OFFSET;
            d2.pos.z = a.pos.z - Math.sin(a.heading) * RUNE_TWIN_OFFSET;
            d2.heading = a.heading;
            if (this.host && this.host.fx) this.host.fx("decoyStart", d2.pos.x, d2.pos.z);
        }
    }

    /** 影分身"换位"：冲到分身的位置（无敌），分身到主角原来的位置。返回 "ok"；冲不了（翻滚中、倒地）返回 busy/dead */
    private swapWithDecoy(slot: number): CastBlock {
        const a = this.o.actor, d = this.decoy;
        if (a.dead) return "dead";
        if (a.dodging) return "busy";
        const dx = d.pos.x - a.pos.x, dz = d.pos.z - a.pos.z, l = Math.hypot(dx, dz);
        if (l > 0 && !a.requestLeap(dx / l, dz / l, l, RUNE_SWAP_TIME, RUNE_SWAP_TIME, false)) return "busy";
        const ox = a.pos.x, oz = a.pos.z;
        d.pos.x = ox;
        d.pos.z = oz;
        d.swapped = true;
        if (this.host && this.host.fx) this.host.fx("decoySwap", ox, oz);
        this.onCast("decoy", slot);
        return "ok";
    }

    /** 元素爆发：对最近的目标 400% + 每层 100%，引爆后清状态。返回 false = 没有目标 */
    private performBurst(def: SkillDef): boolean {
        const h = this.host;
        const t = this.face();
        if (!t || !h) return false;
        const st = h.elementState ? h.elementState(t as unknown as SkillTarget) : null;
        let stacks = 0, element = this.o.element.element;
        if (st) {
            if (st.fullLeft > 0 && st.fullElement !== NO_ELEMENT) { stacks = ELEMENT_STACK_MAX; element = st.fullElement; }
            else if (st.stacks > 0 && st.element !== NO_ELEMENT) { stacks = st.stacks; element = st.element; }
        }
        const p = this.o.actor.pos;
        const st0 = t as unknown as SkillTarget;
        h.hit(st0, burstMul(def, stacks), element, 0, t.pos.x - p.x, t.pos.z - p.z);
        if (stacks > 0 && h.consumeElement && !t.dead) h.consumeElement(st0);
        // 5.6b 符文（只在真的引爆了层数时生效）
        if (stacks > 0) {
            // 保留：清掉后再叠回 1 层
            if (this.rune("burst_keep") && h.applyElement && !t.dead) h.applyElement(st0, element, RUNE_KEEP_STACKS);
            // 链爆：把状态（同样的层数）传给 6 米内最近的 2 个目标
            if (this.rune("burst_chain") && h.applyElement) {
                const n = this.nearTargets(t.pos.x, t.pos.z, RUNE_CHAIN_RADIUS, RUNE_CHAIN_COUNT, st0);
                for (let i = 0; i < n; i++) h.applyElement(this.near[i], element, stacks);
            }
            // 汲取：每层回 5 灵息
            if (this.rune("burst_drain") && h.restoreStamina) h.restoreStamina(stacks * RUNE_DRAIN_STAMINA);
        }
        if (h.fx) h.fx("burst", t.pos.x, t.pos.z);
        return true;
    }

    /** (x, z) 周围 radius 米内（加命中半径）最近的 n 个活目标（不含 except、隐身的），写进 this.near，返回个数 */
    private nearTargets(x: number, z: number, radius: number, n: number, except: SkillTarget | null): number {
        const out = this.near, dist = this.nearDist;
        out.length = 0;
        dist.length = 0;
        for (const m of this.snapshot()) {
            if (m.dead || m === except || (m.mods && m.mods.hidden)) continue;
            const d = Math.hypot(m.pos.x - x, m.pos.z - z);
            if (d > radius + (m.hitRadius ?? 0)) continue;
            let k = out.length;
            while (k > 0 && dist[k - 1] > d) k--;
            if (k >= n) continue;
            out.splice(k, 0, m);
            dist.splice(k, 0, d);
            if (out.length > n) { out.length = n; dist.length = n; }
        }
        return out.length;
    }

    /** 连珠箭：第一支马上射，其余在 update 里按间隔射 */
    private performBarrage(def: SkillDef) {
        const b = this.barrage;
        b.active = true;
        b.t = 0;
        b.next = 0;
        b.element = this.o.element.element;
        b.def = def;
        this.updateBarrage(0);
    }

    /** 风行、鹰眼：开始计时（再放一次重新计时） */
    private performBuff(def: SkillDef) {
        this.buffLeft[skillIndex(def.id)] = def.duration ?? 0;
        const p = this.o.actor.pos;
        if (this.host && this.host.fx) this.host.fx("buffStart", p.x, p.z);
        // 5.6b 锁喉：每次鹰眼重新给一次"首次命中"
        if (def.id === "eagleEye") this.throatUsed = false;
        // 5.6b 风墙：起步处，和面向垂直的一道 6 米的墙，持续到风行结束
        if (def.id === "windwalk" && this.rune("windwalk_wall")) {
            const w = this.wall, h = this.o.actor.heading;
            w.active = true;
            w.x = p.x;
            w.z = p.z;
            w.tx = Math.cos(h);
            w.tz = -Math.sin(h);
            w.left = def.duration ?? 0;
            w.hits.length = 0;
            if (this.host && this.host.fx) this.host.fx("windWall", p.x, p.z);
        }
    }

    // ───────── 进行中的效果 ─────────

    private updateTraps(dt: number) {
        const h = this.host;
        for (const t of this.traps) {
            if (!t.active) continue;
            t.life -= dt;
            if (t.life <= COOLDOWN_EPS) {
                t.active = false;
                if (h && h.fx) h.fx("trapExpired", t.x, t.z);
                continue;
            }
            if (!h) continue;
            // 有怪走进触发距离就触发
            const list = h.targets;
            let hit = false;
            for (let i = 0; i < list.length && !hit; i++) {
                const m = list[i];
                if (m.dead) continue;
                const r = TRAP_TRIGGER_RADIUS + (m.hitRadius ?? 0);
                const dx = m.pos.x - t.x, dz = m.pos.z - t.z;
                hit = dx * dx + dz * dz <= r * r;
            }
            if (hit) { this.triggerTrap(t); continue; }
            // 5.6b 连锁：和另一个陷阱之间连线，怪碰到连线也触发（两个陷阱都触发）
            if (this.rune("trap_chain")) {
                const o = this.chainPartner(t);
                if (o && this.lineTouched(t.x, t.z, o.x, o.z, TRAP_TRIGGER_RADIUS)) {
                    this.triggerTrap(t);
                    if (o.active) this.triggerTrap(o);
                }
            }
        }
    }

    /** 连锁：t 连线的另一个陷阱（另一个还在的陷阱；最多 2 个陷阱，所以就是另一个） */
    private chainPartner(t: Trap): Trap | null {
        for (const o of this.traps) if (o !== t && o.active) return o;
        return null;
    }

    /** 线段 (x0,z0)-(x1,z1) 两侧 half 米（加命中半径）内有没有活着的怪 */
    private lineTouched(x0: number, z0: number, x1: number, z1: number, half: number): boolean {
        const h = this.host;
        if (!h) return false;
        const list = h.targets;
        const lx = x1 - x0, lz = z1 - z0, l2 = lx * lx + lz * lz;
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (m.dead) continue;
            if (segDist2(m.pos.x, m.pos.z, x0, z0, lx, lz, l2) <= sq(half + (m.hitRadius ?? 0))) return true;
        }
        return false;
    }

    /** 陷阱触发：周围的怪各受一次伤害并定身，陷阱消失 */
    private triggerTrap(t: Trap) {
        const h = this.host as SkillHost;
        const def = skillDef("trap") as SkillDef;
        t.active = false;
        if (h.fx) h.fx("trapTriggered", t.x, t.z);
        // 5.6b 冰牢：触发区域内按冰元素叠满（冻结；首领按冻结规则减速，Status 处理），伤害照常
        const cage = this.rune("trap_iceCage");
        for (const m of this.snapshot()) {
            if (m.dead) continue;
            const r = TRAP_EFFECT_RADIUS + (m.hitRadius ?? 0);
            const dx = m.pos.x - t.x, dz = m.pos.z - t.z;
            if (dx * dx + dz * dz > r * r) continue;
            if (cage) h.hit(m, def.mul, RUNE_ICE_CAGE_ELEMENT, RUNE_ICE_CAGE_STACKS, dx, dz);
            else h.hit(m, def.mul, t.element, 1, dx, dz);
            if (!m.dead) root(m, def.rootTime ?? 0);
        }
    }

    private updateRain(dt: number) {
        const r = this.rain, def = r.def;
        if (!r.active || !def) return;
        r.t += dt;
        const waves = def.arrows, interval = (def.duration ?? 0) / Math.max(1, waves);
        // 第 i 波在 (i + 1) × interval 秒（12 波 3 秒：0.25、0.5 …… 3.0）
        while (r.next < waves && (r.next + 1) * interval <= r.t + COOLDOWN_EPS) {
            r.next++;
            this.rainWave(def);
        }
        if (r.next >= waves) r.active = false;
    }

    /** 箭雨的一波：范围内每个怪一次伤害（叠 1 层），再从空中落几支表现用的箭 */
    private rainWave(_def: SkillDef) {
        const r = this.rain, rad = r.radius;
        const h = this.host;
        // 5.6b 移动箭雨：每波落在主角现在的位置
        if (r.follow) { r.x = this.o.actor.pos.x; r.z = this.o.actor.pos.z; }
        // 5.6b 元素云：第一波按叠满给元素（触发反应），之后每波 1 层
        const stacks = r.next === 1 ? r.firstStacks : 1;
        if (h) {
            if (h.fx) h.fx("rainWave", r.x, r.z);
            for (const m of this.snapshot()) {
                if (m.dead) continue;
                const rr = rad + (m.hitRadius ?? 0);
                const dx = m.pos.x - r.x, dz = m.pos.z - r.z;
                if (dx * dx + dz * dz > rr * rr) continue;
                h.hit(m, r.mul, r.element, stacks, dx, dz);
            }
        }
        const fv = this.o.arrows.fireVisual;
        if (!fv) return;
        for (let i = 0; i < RAIN_FX_ARROWS; i++) {
            // 圆里均匀取点：半径取 sqrt
            const ang = this.rng() * Math.PI * 2, d = Math.sqrt(this.rng()) * rad;
            const x = r.x + Math.sin(ang) * d, z = r.z + Math.cos(ang) * d;
            const g = groundY(x, z);
            this.muzzle.setValue(x, g + RAIN_FX_HEIGHT, z);
            fv.call(this.o.arrows, this.muzzle, x, g, z, r.element);
        }
    }

    private updateQuake(dt: number) {
        const q = this.quake, def = q.def;
        if (!q.active || !def) return;
        q.t -= dt;
        if (q.t > COOLDOWN_EPS) return;
        q.active = false;
        const h = this.host;
        if (!h) return;
        if (h.fx) h.fx("quake", q.x, q.z);
        const rad = def.radius ?? 0, mul = def.mul * q.mulScale;
        if (q.mode === "fissure") this.quakeFissure(h, mul);
        else if (q.mode === "gravity") this.quakeGravity(h, mul);
        else {
            for (const m of this.snapshot()) {
                if (m.dead) continue;
                const rr = rad + (m.hitRadius ?? 0);
                let dx = m.pos.x - q.x, dz = m.pos.z - q.z;
                if (dx * dx + dz * dz > rr * rr) continue;
                h.hit(m, mul, q.element, 1, dx, dz);
                if (m.dead) continue;
                // 击飞：向外推开（正好在落点上的朝主角反方向推），滞空期间不能移动
                if (!dx && !dz) { const p = this.o.actor.pos; dx = q.x - p.x; dz = q.z - p.z; }
                const l = Math.hypot(dx, dz);
                if (l > 0 && m.knockback) m.knockback(dx / l, dz / l, QUAKE_KNOCK_DIST);
                root(m, QUAKE_AIRBORNE);
            }
        }
        // 5.6b 余震：1 秒后在同一处再震一次，伤害 60%（余震不再有余震）
        if (q.after) {
            q.after = false;
            q.mulScale = RUNE_AFTERSHOCK_MUL;
            q.t = RUNE_AFTERSHOCK_DELAY;
            q.active = true;
        }
    }

    /** 地裂：从落点沿 (dx, dz) 12 米、两侧各 1.5 米内的怪受伤并击飞（定身；向两侧推开） */
    private quakeFissure(h: SkillHost, mul: number) {
        const q = this.quake, lx = q.dx * RUNE_FISSURE_LENGTH, lz = q.dz * RUNE_FISSURE_LENGTH, l2 = lx * lx + lz * lz;
        for (const m of this.snapshot()) {
            if (m.dead) continue;
            if (segDist2(m.pos.x, m.pos.z, q.x, q.z, lx, lz, l2) > sq(RUNE_FISSURE_HALF_WIDTH + (m.hitRadius ?? 0))) continue;
            h.hit(m, mul, q.element, 1, m.pos.x - q.x, m.pos.z - q.z);
            if (m.dead) continue;
            // 推向地裂的一侧（垂直方向，按怪在哪一侧）
            const side = (m.pos.x - q.x) * q.dz - (m.pos.z - q.z) * q.dx >= 0 ? 1 : -1;
            if (m.knockback) m.knockback(q.dz * side, -q.dx * side, QUAKE_KNOCK_DIST);
            root(m, QUAKE_AIRBORNE);
        }
    }

    /** 引力：落点 8 米内的怪受伤并被拉到落点（击退方向朝内，距离 = 离落点的距离），不击飞 */
    private quakeGravity(h: SkillHost, mul: number) {
        const q = this.quake;
        for (const m of this.snapshot()) {
            if (m.dead) continue;
            const dx = m.pos.x - q.x, dz = m.pos.z - q.z, d = Math.hypot(dx, dz);
            if (d > RUNE_GRAVITY_RADIUS + (m.hitRadius ?? 0)) continue;
            h.hit(m, mul, q.element, 1, -dx, -dz);
            if (m.dead || !(d > 0) || !m.knockback) continue;
            m.knockback(-dx / d, -dz / d, d);
        }
    }

    private updateBarrage(dt: number) {
        const b = this.barrage, def = b.def;
        if (!b.active || !def) return;
        const a = this.o.actor;
        if (a.dead || a.dodging) { b.active = false; return; }
        b.t += dt;
        const n = def.arrows, interval = n > 1 ? (def.duration ?? 0) / (n - 1) : 0;
        // 第 i 支在 i × interval 秒（6 连射 1 秒：0、0.2 …… 1.0）
        const spread = this.rune("barrage_spread"), finale = this.rune("barrage_finale");
        while (b.next < n && b.next * interval <= b.t + COOLDOWN_EPS) {
            b.next++;
            const t = this.face();
            a.muzzle(this.muzzle);
            // 5.6b 收束：最后一箭 ×3
            const shot = this.prepShot(finale && b.next === n ? def.mul * RUNE_FINALE_MUL : def.mul, b.element);
            if (spread) {
                // 5.6b 散连：在面向 30° 扇形内随机方向（注入的 rng），不追踪
                const hd = a.heading + (this.rng() - 0.5) * RUNE_BARRAGE_SPREAD * Math.PI / 180;
                const d = t ? Math.max(Math.hypot(t.pos.x - a.pos.x, t.pos.z - a.pos.z), SKILL_FALLBACK_RANGE) : SKILL_FALLBACK_RANGE;
                const tx = a.pos.x + Math.sin(hd) * d, tz = a.pos.z + Math.cos(hd) * d;
                this.o.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
            } else if (t) this.o.arrows.fire(this.muzzle, t.pos.x, t.centerY, t.pos.z, t, shot);
            else {
                const tx = a.pos.x + Math.sin(a.heading) * SKILL_FALLBACK_RANGE, tz = a.pos.z + Math.cos(a.heading) * SKILL_FALLBACK_RANGE;
                this.o.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
            }
            this.onArrowFired(shot);
        }
        if (b.next >= n) b.active = false;
    }

    private endDecoy() {
        const d = this.decoy, h = this.host;
        d.active = false;
        d.left = 0;
        if (h && h.fx) h.fx("decoyEnd", d.pos.x, d.pos.z);
        const d2 = this.decoy2, twin = d2.active;
        if (twin) {
            d2.active = false;
            if (h && h.fx) h.fx("decoyEnd", d2.pos.x, d2.pos.z);
        }
        // 5.6b 爆影：每个分身消失的地方爆炸 300%（到时间、被新分身替换都算；clearEffects 先关掉 blast，不炸）
        if (d.blast) {
            d.blast = false;
            this.explode(d.pos.x, d.pos.z, RUNE_BLAST_RADIUS, RUNE_BLAST_MUL, this.o.element.element, "decoyBlast");
            if (twin) this.explode(d2.pos.x, d2.pos.z, RUNE_BLAST_RADIUS, RUNE_BLAST_MUL, this.o.element.element, "decoyBlast");
        }
    }

    /** 以 (x, z) 为中心 radius 米内（加命中半径）每个怪一次 mul 倍率的伤害（叠 1 层） */
    private explode(x: number, z: number, radius: number, mul: number, element: string, fx: SkillFxKind | null) {
        const h = this.host;
        if (!h) return;
        if (fx && h.fx) h.fx(fx, x, z);
        for (const m of this.snapshot()) {
            if (m.dead) continue;
            const dx = m.pos.x - x, dz = m.pos.z - z;
            if (dx * dx + dz * dz > sq(radius + (m.hitRadius ?? 0))) continue;
            h.hit(m, mul, element, 1, dx, dz);
        }
    }

    // ───────── 符文的进行中效果（5.6b） ─────────

    /** 箭命中回调（ArrowManager.onTaggedHit）：蓄能改倍率，钉魂定身，回响排一次延迟伤害 */
    private onArrowHit(tag: number, target: ArrowTarget, index: number, shot: ShotInfo) {
        if (tag === TAG_CHARGE) {
            // 第 index 个目标（从 0 起）：基础 × (1 + 20% × index)
            const def = skillDef("pierce");
            if (def) shot.skillMul = def.mul * (1 + RUNE_CHARGE_PER_PIERCE * index);
            return;
        }
        const st = target as unknown as SkillTarget;
        if (tag === TAG_PIN) { root(st, RUNE_PIN_TIME); return; }
        if (tag === TAG_ECHO) {
            for (const e of this.echoes) {
                if (e.active) continue;
                e.active = true;
                e.target = st;
                e.t = RUNE_ECHO_DELAY;
                e.mul = shot.skillMul * RUNE_ECHO_MUL;
                e.element = shot.element || NO_ELEMENT;
                return;
            }
        }
    }

    private updateEchoes(dt: number) {
        const h = this.host;
        for (const e of this.echoes) {
            if (!e.active) continue;
            e.t -= dt;
            if (e.t > COOLDOWN_EPS) continue;
            const t = e.target;
            e.active = false;
            e.target = null;
            if (!h || !t || t.dead) continue;
            const p = this.o.actor.pos;
            if (h.fx) h.fx("echo", t.pos.x, t.pos.z);
            h.hit(t, e.mul, e.element, 1, t.pos.x - p.x, t.pos.z - p.z);
        }
    }

    /** 回旋：第 i 支箭到尽头后飞回主角（按去程的飞行时间，到点从落点朝主角射一支同倍率的箭） */
    private queueReturn(i: number, x: number, y: number, z: number, element: string, mul: number) {
        const r = this.returns[i];
        if (!r) return;
        const m = this.muzzle;
        r.active = true;
        r.x = x; r.y = y; r.z = z;
        r.t = arrowFlightTime(Math.hypot(x - m.x, z - m.z));
        r.element = element;
        r.mul = mul;
    }

    private updateReturns(dt: number) {
        for (const r of this.returns) {
            if (!r.active) continue;
            r.t -= dt;
            if (r.t > COOLDOWN_EPS) continue;
            r.active = false;
            const a = this.o.actor;
            if (a.dead) continue;
            const shot = this.prepShot(r.mul, r.element);
            this.decoyMuzzle.setValue(r.x, r.y, r.z);
            const arrows = this.o.arrows;
            const dist = Math.hypot(a.pos.x - r.x, a.pos.z - r.z);
            if (arrows.fireStraight && dist > 0) {
                arrows.fireStraight(this.decoyMuzzle, a.pos.x, r.y, a.pos.z, dist, PIERCE_SPEED, shot);
            } else arrows.fire(this.decoyMuzzle, a.pos.x, groundY(a.pos.x, a.pos.z) + 1, a.pos.z, null, shot);
            this.onArrowFired(shot);
        }
    }

    /** 地雷：起跳处放一颗，满了替换最早的 */
    private placeMine(x: number, z: number) {
        let slot = -1, oldest = -1;
        for (let i = 0; i < this.mines.length; i++) {
            const t = this.mines[i];
            if (!t.active) { slot = i; break; }
            if (oldest < 0 || t.seq < this.mines[oldest].seq) oldest = i;
        }
        if (slot < 0) slot = oldest;
        if (slot < 0) return;
        const t = this.mines[slot];
        t.active = true;
        t.x = x;
        t.z = z;
        t.life = RUNE_MINE_LIFETIME;
        t.seq = ++this.mineSeq;
        t.element = this.o.element.element;
        if (this.host && this.host.fx) this.host.fx("minePlaced", x, z);
    }

    private updateMines(dt: number) {
        const h = this.host;
        for (const t of this.mines) {
            if (!t.active) continue;
            t.life -= dt;
            if (t.life <= COOLDOWN_EPS) { t.active = false; continue; }
            if (!h) continue;
            const list = h.targets;
            let hit = false;
            for (let i = 0; i < list.length && !hit; i++) {
                const m = list[i];
                if (m.dead) continue;
                const dx = m.pos.x - t.x, dz = m.pos.z - t.z;
                hit = dx * dx + dz * dz <= sq(RUNE_MINE_TRIGGER + (m.hitRadius ?? 0));
            }
            if (!hit) continue;
            t.active = false;
            this.explode(t.x, t.z, RUNE_MINE_RADIUS, RUNE_MINE_MUL, t.element, "mineExploded");
        }
    }

    /** 迷雾：放一团烟雾（替换原来的） */
    private placeSmoke(x: number, z: number) {
        const s = this.smoke;
        s.active = true;
        s.x = x;
        s.z = z;
        s.left = RUNE_SMOKE_DURATION;
        if (this.host && this.host.fx) this.host.fx("smoke", x, z);
    }

    private updateSmoke(dt: number) {
        const s = this.smoke;
        if (!s.active) return;
        s.left -= dt;
        if (s.left <= COOLDOWN_EPS) s.active = false;
    }

    /** 天穹：到点在落点落下巨箭，半径 3 米内 500%（带元素叠 1 层） */
    private updateSky(dt: number) {
        const s = this.sky;
        if (!s.active) return;
        // 目标还活着就跟着它（2 秒内目标会走开）
        if (s.target && !s.target.dead) { s.x = s.target.pos.x; s.z = s.target.pos.z; }
        s.t -= dt;
        if (s.t > COOLDOWN_EPS) return;
        s.active = false;
        s.target = null;
        const fv = this.o.arrows.fireVisual;
        if (fv) {
            const g = groundY(s.x, s.z);
            this.muzzle.setValue(s.x, g + RUNE_SKY_HEIGHT, s.z);
            fv.call(this.o.arrows, this.muzzle, s.x, g, s.z, s.element);
        }
        this.explode(s.x, s.z, RUNE_SKY_RADIUS, s.mul, s.element, "skyStrike");
    }

    /** 风墙：怪碰到墙（6 米长、两侧各 1 米）就被推开 4 米（推离墙，按怪在墙的哪一侧），每只怪一道墙只推一次 */
    private updateWall(dt: number) {
        const w = this.wall;
        if (!w.active) return;
        w.left -= dt;
        if (w.left <= COOLDOWN_EPS) { w.active = false; w.hits.length = 0; return; }
        const h = this.host;
        if (!h) return;
        const half = RUNE_WALL_LENGTH / 2;
        const x0 = w.x - w.tx * half, z0 = w.z - w.tz * half, lx = w.tx * RUNE_WALL_LENGTH, lz = w.tz * RUNE_WALL_LENGTH;
        const l2 = lx * lx + lz * lz;
        const list = h.targets;
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (m.dead || w.hits.indexOf(m) >= 0) continue;
            if (segDist2(m.pos.x, m.pos.z, x0, z0, lx, lz, l2) > sq(RUNE_WALL_HALF_THICK + (m.hitRadius ?? 0))) continue;
            if (w.hits.length < RUNE_WALL_MAX_HITS) w.hits.push(m);
            // 墙的法线 = (tz, −tx)；推向怪所在的一侧
            const side = (m.pos.x - w.x) * w.tz - (m.pos.z - w.z) * w.tx >= 0 ? 1 : -1;
            if (m.knockback) m.knockback(w.tz * side, -w.tx * side, RUNE_WALL_KNOCK);
        }
    }

    /** 二段跳：窗口过了还没放第二次，就开始冷却 */
    private updateDoubleJump(dt: number) {
        const w = this.doubleJump;
        if (!(w.left > 0)) return;
        w.left -= dt;
        if (w.left > COOLDOWN_EPS) return;
        w.left = 0;
        const def = skillDef("backleap");
        if (def && w.slot >= 0 && this.bar.skill(w.slot) === "backleap") {
            this.bar.startCooldown(w.slot, cooldownFor(def.cooldown, this.o.cdr ? this.o.cdr() : 0));
        }
        w.slot = -1;
    }

    /** 同一种增益字段在所有生效中的增益技能上的和 */
    private buffSum(field: "moveSpeed" | "critRate" | "rangeBonus"): number {
        let s = 0;
        for (let k = 0; k < SKILLS.length; k++) if (this.buffLeft[k] > 0) s += SKILLS[k][field] ?? 0;
        return s;
    }

    private snapshot(): readonly SkillTarget[] {
        const s = this.snap;
        s.length = 0;
        const h = this.host;
        if (!h) return s;
        const src = h.targets;
        for (let i = 0; i < src.length; i++) s.push(src[i]);
        return s;
    }
}

/** 需要 SkillHost（范围伤害、元素状态）才能放的技能 */
function needsHost(def: SkillDef): boolean {
    return def.kind === "trap" || def.kind === "rain" || def.kind === "quake" || def.kind === "burst";
}

function sq(x: number): number { return x * x; }

/** 点 (px, pz) 到线段 (x0, z0) + s·(lx, lz)（s ∈ [0, 1]，l2 = 长度平方）的距离平方 */
function segDist2(px: number, pz: number, x0: number, z0: number, lx: number, lz: number, l2: number): number {
    const mx = px - x0, mz = pz - z0;
    let s = l2 > 0 ? (mx * lx + mz * lz) / l2 : 0;
    s = s < 0 ? 0 : s > 1 ? 1 : s;
    const cx = mx - lx * s, cz = mz - lz * s;
    return cx * cx + cz * cz;
}

/** 定身 sec 秒（写 mods.rooted，取较长的；免控的不定身；没有 mods 的目标不受影响） */
function root(t: SkillTarget, sec: number) {
    const m = t.mods;
    if (!m || m.controlImmune || !(sec > 0)) return;
    m.rooted = Math.max(m.rooted, sec);
}
