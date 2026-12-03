/**
 * 首领控制器（任务 3.6，设计 09 §5.1、§5.2）：每个巢穴一场首领战。首领本体和召唤物都是 game/actors/Monster（移动、受击、
 * 闪白、死亡动画都复用），由这里创建和驱动；阶段、技能、预警、狂暴、失败、首杀、复活的规则在 BossBrain.ts（纯逻辑）。
 *
 * 流程：
 * - 主角走到巢穴边缘 BOSS_SPAWN_PAD 米内、首领活着（没打过或复活时间到了）→ 在巢穴中心附近的可走格子生成本体（在中心闲逛）
 * - 主角进入巢穴半径 → 开战（onLair(bossId, true)，组装根在这里关闭出口）
 * - 战斗中：本体用 Monster 自己的追击和普通扑咬；BossBrain 按阶段轮流放技能，技能前摇 1 秒画预警圈（红色伤害区，
 *   全场火焰另画蓝色安全区），前摇期间本体停下；结算时判定主角在不在伤害区
 * - 失败：主角倒地，或离开巢穴边缘 BOSS_LEAVE_PAD 米（出口没关好时的兜底）→ 首领回满血、召唤物和火焰区域清掉、onLair(bossId, false)
 * - 击杀：发 bossKilled{bossId, first, pos}（能力由 3.3 收到事件后授予，这里不发 abilityGained）、saveRequested；
 *   掉落按 bossFirst / bossRepeat 来源算好交给 onDrop；记入 BossRecords（存档 "bosses"），1 小时后复活
 *
 * 箭、元素状态、命中反馈、自动瞄准通过 MonsterManager.registerTarget 打到首领和召唤物（只加了这一个入口，计划修订 #97 ②）。
 * 首领本体被打不发 monsterKilled（否则会按普通怪给经验、按种类掉落）；命中照常发 monsterHit（伤害数字、音效、大招能量）。
 * 召唤物被箭打死时发 monsterKilled（它们是普通的狼和小怪，经验、掉落照常）；自爆的不发。
 *
 * dt：update(dt) 用敌人 dt（edt，和 MonsterManager 一致，子弹时间里首领也变慢）；复活计时 records.tick(dt) 用真实 dt。
 * 帧循环里不 new：命中结果、预警圈（自己的 TelegraphPool）、安全区标记、召唤物槽位都预分配；
 * 生成本体和召唤物时新建 Monster 对象（和 MonsterManager 一样，只在生成时，模型走对象池）。
 *
 * 5.9（只加入口，3.6 的两个首领没有机制，所有新分支都不进，行为不变）：阶段 5 的四个首领各有一个机制
 * （game/actors/bosses/，纯逻辑），这里为它建一个 MechHost（包一层本体、预警圈池、蓝色标记、镜像），并在这些地方调用：
 * 开战后每帧 update、5.9 新技能种类的开始和结算、技能能不能放（usable）、本体被打（onBodyHit）、镜像被打和咬中（onDecoyHit / onDecoyBite）、
 * 生成本体（onSpawn）、战斗结束（reset）。打主角的攻击倍数改读 BossBrain.attackMul（= 狂暴 × 机制倍数，3.6 的首领等于 enrage）。
 * 世界改动、定身、灵视、天气经 bossEnv（组装根注入）交给机制。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Pool } from "../../core/Pool";
import { SeededRng } from "../../core/Rng";
import {
    BOSS_DESPAWN_PAD, BOSS_DROP_SALT, BOSS_EXPLODE_WINDUP, BOSS_HOLD, BOSS_ID_BASE, BOSS_LEAVE_PAD, BOSS_MINION_MAX, BOSS_SAFE_NEAR,
    BOSS_SAFE_RING, BOSS_SPAWN_PAD, BOSS_TELEGRAPH_MAX, BOSS_WANDER_RADIUS, BOSS_DASH_STOP,
    BossDef, BossLairInfo, BossSkillDef, bossDef,
    BOSS_DECOY_MAX, BOSS_MARKER_BASE, BOSS_MECH_SALT, bossKey,
} from "../../data/Bosses";
import { DropResult, LOOT_SALT, newDropResult } from "../../data/Drops";
import { MONSTER_POOL_FREE_MAX } from "../../data/Monsters";
import { UnitDef, unitDef } from "../../data/Units";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { HitInfo } from "../../world/Targets";
import { Telegraph, TelegraphPool } from "../../world/Telegraph";
import { CELL, SEED } from "../../world/WorldConfig";
import { groundY } from "../../world/WorldGen";
import { calc } from "../combat/Damage";
import type { HitReactor } from "../combat/HitFeedback";
import { Stats, monsterStats } from "../combat/Stats";
import { BossBrain, BossRecords, FireZones, FireZone, bossStats, inCircle, infernoHits, rollBossDrop, safeZones } from "./BossBrain";
import { MonsterModel, createMonsterModel, makeMat } from "../../world/MonsterModels";
import { Monster } from "./Monster";
import type { BossEnv, BossMechanic, MechBody, MechHost } from "./bosses/BossMechanic";
import { createMechanic } from "./bosses/Mechanics";

/** 外部目标的注册方（MonsterManager 满足） */
export interface BossTargetHost {
    registerTarget(target: Monster, onDamage: (amount: number, hit?: HitInfo) => void, reactor?: HitReactor): () => void;
}

/** 主角上这里要用到的部分（Player 满足） */
export interface BossPlayer {
    readonly pos: Vec2;
    readonly dead: boolean;
}

export interface BossControllerOptions {
    scene: Laya.Scene3D;
    nav: NavGrid;
    paths: PathService;
    /** 外部目标的注册方（MonsterManager） */
    host: BossTargetHost;
    player: BossPlayer;
    /** 场景里收集到的巢穴（editor/BossCollector）。未知首领 id 的巢穴跳过（控制台警告） */
    lairs: readonly BossLairInfo[];
    /** 首杀和复活记录；不给时新建。组装根要把它注册进 SaveManager、每帧调用 tick(真实 dt) */
    records?: BossRecords;
    /** 主角的属性（首领打主角时的防御方），每次结算时现读；组装根传 () => monsters.defender */
    defender: () => Readonly<Stats>;
}

/** 掉落回调：r 是 rollSourceDrop 的结果（复用的对象，回调里读完），(x, z) 是首领死亡位置 */
export type BossDropHandler = (bossId: string, r: Readonly<DropResult>, x: number, z: number) => void;

/** 蓝色安全区标记（预警圈只有红色，安全区用自己的面片，设计 09 §5.1"蓝色 = 安全区"） */
class SafeMarkers {
    private nodes: Laya.MeshSprite3D[] = [];
    private mesh: Laya.Mesh | null = null;
    private mat: Laya.UnlitMaterial | null = null;
    private v = new Laya.Vector3();

    constructor(private scene: Laya.Scene3D) { }

    /** 在 (x, z) 显示第 i 个安全区（半径 r 米）；不够时补建（只在第一次放全场火焰时） */
    show(i: number, x: number, z: number, r: number) {
        if (!this.mesh) {
            this.mesh = Laya.PrimitiveMesh.createCylinder(1, 0.05, 32);
            this.mesh.lock = true;
            const m = new Laya.UnlitMaterial();
            m.albedoColor = new Laya.Color(0.2, 0.55, 1, 0.45);
            m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_TRANSPARENT;
            m.depthWrite = false;
            m.lock = true;
            this.mat = m;
        }
        while (this.nodes.length <= i) {
            const n = new Laya.MeshSprite3D(this.mesh);
            n.meshRenderer.sharedMaterial = this.mat;
            n.meshRenderer.castShadow = false;
            n.meshRenderer.receiveShadow = false;
            n.active = false;
            this.scene.addChild(n);
            this.nodes.push(n);
        }
        const n = this.nodes[i];
        this.v.setValue(x, groundY(x, z) + 0.12, z);
        n.transform.position = this.v;
        this.v.setValue(r, 1, r);
        n.transform.localScale = this.v;
        n.active = true;
    }

    hideAll() { for (const n of this.nodes) n.active = false; }

    /** 收起第 i 个（5.9，首领机制的标记）；没建过时什么都不做 */
    hide(i: number) { const n = this.nodes[i]; if (n) n.active = false; }

    destroy() {
        for (const n of this.nodes) n.destroy(true);
        this.nodes.length = 0;
        if (this.mat) { this.mat.lock = false; this.mat.destroy(); this.mat = null; }
        if (this.mesh) { this.mesh.lock = false; this.mesh.destroy(); this.mesh = null; }
    }
}

/** 一只召唤物 */
interface Minion {
    m: Monster | null;
    /** 召唤它的技能（行为、自爆参数） */
    skill: BossSkillDef | null;
    stats: Stats | null;
    unregister: (() => void) | null;
    /** 自爆：引爆计时（秒）；< 0 = 还没开始引爆 */
    fuse: number;
    tele: Telegraph | null;
}

/** 一个镜像（5.9 镜中客） */
interface Decoy {
    m: Monster | null;
    /** 注销箭的目标；隐藏（灵视下）时为 null，箭穿过去、自动瞄准不选它 */
    unregister: (() => void) | null;
    /** 被打中时的回调和命中反馈（放镜像时建一次，隐藏后重新注册时复用） */
    onHit: (() => void) | null;
    reactor: HitReactor | null;
}

/** 一个巢穴的首领战 */
class Encounter {
    readonly brain: BossBrain;
    readonly stats: Stats;
    /** 狂暴后的攻击（结算时按 brain.enrage 改 atk，不 new） */
    readonly atkStats: Stats;
    body: Monster | null = null;
    unregister: (() => void) | null = null;
    /** 本体的命中反馈：闪白，不被箭击退（首领体型大，3.6 定） */
    reactor: HitReactor | null = null;
    /** 开战中（出口关着） */
    closed = false;
    /** 技能的预警圈：[0] 主圈，[1] 旋风冲锋的落点圈 */
    teles: (Telegraph | null)[] = [null, null];
    /** 技能锁定的位置：[0] 主圈圆心，[1] 落点圈圆心 */
    readonly at: Vec2[] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
    /** 全场火焰的安全区（最多 4 个，预分配） */
    readonly safe: Vec2[] = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
    safeCount = 0;
    readonly minions: Minion[] = [];
    readonly zones = new FireZones<Telegraph>();
    /** 首领机制（5.9）；3.6 的首领为 null */
    mech: BossMechanic | null = null;
    /** 给机制的操作（有机制时才建） */
    host: MechHost | null = null;
    /** 镜像槽位（5.9，预分配） */
    readonly decoys: Decoy[] = [];
    /** 本体离地高度（米，5.9 雷翼苍鹏；本体的 airY 读它） */
    air = 0;

    constructor(readonly lair: BossLairInfo, readonly def: BossDef) {
        this.stats = bossStats(def);
        this.atkStats = { ...this.stats };
        this.brain = new BossBrain(def, this.stats.maxHp);
        for (let i = 0; i < BOSS_MINION_MAX; i++) this.minions.push({ m: null, skill: null, stats: null, unregister: null, fuse: -1, tele: null });
        for (let i = 0; i < BOSS_DECOY_MAX; i++) this.decoys.push({ m: null, unregister: null, onHit: null, reactor: null });
    }

    /** 活着的召唤物数 */
    get minionCount(): number { let n = 0; for (const s of this.minions) if (s.m && !s.m.dead) n++; return n; }
}

export class BossController {
    /** 首领和召唤物打中主角时调用（组装根接到 CombatRules.takeHit，翻滚无敌时不扣血）。from 是活引用，保存时先复制 */
    hurtPlayer: ((dmg: number, from: Vec2) => void) | null = null;
    /** 首领攻击开始前摇时调用，timeToHit 是离命中的秒数（组装根接到 CombatRules.warnIncoming，极限闪避） */
    onWindup: ((timeToHit: number) => void) | null = null;
    /** 开战 closed = true（关闭出口）、失败或击杀时 false（打开出口）。组装根在这里关闭和打开巢穴出口 */
    onLair: ((bossId: string, closed: boolean, lair: BossLairInfo) => void) | null = null;
    /** 击杀时的掉落（组装根交给 Loot 生成掉落物） */
    onDrop: BossDropHandler | null = null;
    /** 阶段切换（无敌开始）时调用：phase 是新阶段 0~2。组装根可以接演出（镜头、提示） */
    onPhase: ((bossId: string, phase: number) => void) | null = null;
    /** 首领机制用的外部能力（5.9，组装根注入：定身、灵视、天气、冻湖、藤蔓墙，见 docs/进度/5.9.md）。不注入时对应效果不发生 */
    bossEnv: BossEnv = {};

    readonly records: BossRecords;
    private encounters: Encounter[] = [];
    private telegraphs: TelegraphPool;
    private safeMarkers: SafeMarkers;
    private models = new Map<string, Pool<MonsterModel>>();
    private mats = new Map<string, { idle: Laya.Material; chase: Laya.Material }>();
    /** 召唤物的种类配置（自爆的去掉普通攻击），按技能 id 预先建好 */
    private minionDefs = new Map<string, UnitDef>();
    /** 正在播死亡动画的本体和召唤物；播完后回收模型 */
    private dying: { m: Monster; unregister: (() => void) | null }[] = [];
    private nextId = BOSS_ID_BASE;
    private drop: DropResult = newDropResult();
    private hitTmp: Vec2 = { x: 0, z: 0 };
    private unregisterReadout: () => void;
    private readonly scene: Laya.Scene3D;
    private readonly nav: NavGrid;
    private readonly paths: PathService;
    private readonly host: BossTargetHost;
    private readonly player: BossPlayer;
    private readonly defender: () => Readonly<Stats>;
    /** 当前正在 tick 的战斗（usable 回调读它，预先绑定，不在帧循环里建闭包） */
    private ticking: Encounter | null = null;
    private readonly usable = (s: BossSkillDef): boolean => {
        const e = this.ticking;
        if (e && e.mech && !e.mech.usable(s, e.host!)) return false;
        if (!e || s.kind !== "summon") return true;
        return e.minionCount + (s.count ?? 0) <= BOSS_MINION_MAX;
    };

    constructor(o: BossControllerOptions) {
        this.scene = o.scene;
        this.nav = o.nav;
        this.paths = o.paths;
        this.host = o.host;
        this.player = o.player;
        this.defender = o.defender;
        this.records = o.records ?? new BossRecords();
        this.telegraphs = new TelegraphPool(o.scene, () => BOSS_TELEGRAPH_MAX);
        this.safeMarkers = new SafeMarkers(o.scene);
        for (const lair of o.lairs) {
            const def = bossDef(lair.bossId);
            if (!def) { console.warn(`[Boss] 巢穴的首领 id "${lair.bossId}" 不在 data/Bosses 里，跳过`); continue; }
            if (this.encounters.some(e => e.def.id === def.id)) { console.warn(`[Boss] 首领 "${def.id}" 有多个巢穴，只用第一个`); continue; }
            const e = new Encounter(lair, def);
            e.zones.onRemove = z => { if (z.visual) z.visual.release(); };
            // 首领机制（5.9）：随机序列每个首领一条（SEED + BOSS_MECH_SALT，stream = 首领 id 的哈希）
            const rng = new SeededRng(SEED + BOSS_MECH_SALT, bossKey(def.id));
            e.mech = createMechanic(def, () => rng.next());
            if (e.mech) e.host = this.makeHost(e);
            this.encounters.push(e);
            for (const id of Object.keys(def.skills)) {
                const s = def.skills[id];
                if (s.kind !== "summon" || !s.minion) continue;
                const base = unitDef(s.minion);
                this.minionDefs.set(s.id, s.mode === "explode" ? { ...base, attacks: [] } : base);
            }
        }
        this.unregisterReadout = registerReadout("首领", () => this.describe());
    }

    /** 正在打的首领（HUD 血条用）；没在战斗时为 null */
    get active(): BossBrain | null {
        for (const e of this.encounters) if (e.brain.fighting) return e.brain;
        return null;
    }

    /** 这个首领的状态机（测试、DEBUG）；没有这个巢穴时为 null */
    brainOf(bossId: string): BossBrain | null {
        for (const e of this.encounters) if (e.def.id === bossId) return e.brain;
        return null;
    }

    /** 每帧更新（敌人 dt）。复活计时不在这里，组装根另外调用 records.tick(真实 dt) */
    update(dt: number) {
        const p = this.player.pos;
        for (const e of this.encounters) this.updateEncounter(e, dt, p);
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const d = this.dying[i];
            if (!d.m.updateDeath(dt)) continue;
            this.recycle(d.m, d.unregister);
            this.dying.splice(i, 1);
        }
    }

    // ---------------- 每个巢穴 ----------------

    private updateEncounter(e: Encounter, dt: number, p: Vec2) {
        const L = e.lair, b = e.brain;
        const d = Math.hypot(p.x - L.x, p.z - L.z);
        // 读档后发现这个首领其实已经被打过、还在复活计时：收起本体
        if (e.body && b.state !== "dead" && !this.records.alive(e.def.id)) { this.fail(e); this.removeBody(e); return; }
        if (!e.body) {
            if (d <= L.radius + BOSS_SPAWN_PAD && this.records.alive(e.def.id)) this.spawnBody(e);
            if (!e.body) return;
        }
        if (b.state === "dead") return;
        if (!b.fighting) {
            if (d > L.radius + BOSS_DESPAWN_PAD) { this.removeBody(e); return; }
            if (d <= L.radius && !this.player.dead) {
                b.engage();
                e.closed = true;
                if (this.onLair) this.onLair(e.def.id, true, L);
            }
        } else if (this.player.dead || d > L.radius + BOSS_LEAVE_PAD) {
            this.fail(e);
        }
        this.driveBody(e, dt, p);
        if (b.fighting) {
            this.driveSkills(e, dt, p);
            if (e.mech) { e.mech.update(dt, e.host!); this.driveDecoys(e, dt, p); }
            this.driveMinions(e, dt, p);
            const mul = e.zones.update(dt, p.x, p.z);
            if (mul > 0) this.hit(e, mul, e.body ? e.body.pos : p);
        } else {
            this.driveMinions(e, dt, p);
        }
    }

    /** 本体：战斗中有追击（Monster 自己的寻路和普通扑咬），放技能和阶段切换时停下 */
    private driveBody(e: Encounter, dt: number, p: Vec2) {
        const m = e.body!, b = e.brain;
        const holding = b.skill !== null || b.invulnerable;
        if (holding) m.brain.stagger(BOSS_HOLD);
        const dist = Math.hypot(p.x - m.pos.x, p.z - m.pos.z);
        const act = m.update(dt, p, dist, this.paths, b.fighting, this.nav.walkableWorld(p.x, p.z));
        if (m.windupStarted && this.onWindup) this.onWindup(m.brain.windupTime);
        if (act === "biteHit") this.hit(e, 1, m.pos);
    }

    private driveSkills(e: Encounter, dt: number, p: Vec2) {
        const b = e.brain, m = e.body!;
        this.ticking = e;
        const ev = b.tick(dt, m.brain.attack === null, this.usable);
        this.ticking = null;
        if (ev === "skillStart") this.startSkill(e, b.skill!, p);
        else if (ev === "skillHit") this.resolveSkill(e, b.resolved!, p);
        if (b.skill) {
            const k = b.skillProgress;
            for (const t of e.teles) if (t) t.setProgress(k, dt);
        }
    }

    // ---------------- 技能 ----------------

    private startSkill(e: Encounter, s: BossSkillDef, p: Vec2) {
        const m = e.body!, L = e.lair;
        this.clearTeles(e);
        switch (s.kind) {
            case "pounce":
            case "ignite":
                e.at[0].x = p.x; e.at[0].z = p.z;
                e.teles[0] = this.telegraphs.show(p.x, p.z, s.radius);
                break;
            case "cyclone":
                e.at[0].x = m.pos.x; e.at[0].z = m.pos.z;
                e.at[1].x = p.x; e.at[1].z = p.z;
                e.teles[0] = this.telegraphs.show(m.pos.x, m.pos.z, s.radius);
                e.teles[1] = this.telegraphs.show(p.x, p.z, s.dashRadius ?? s.radius);
                break;
            case "inferno":
                e.at[0].x = L.x; e.at[0].z = L.z;
                e.teles[0] = this.telegraphs.show(L.x, L.z, L.radius);
                e.safeCount = safeZones(L.x, L.z, L.radius, p.x, p.z, s.safeCount ?? 0, BOSS_SAFE_NEAR, BOSS_SAFE_RING, e.safe);
                for (let i = 0; i < e.safeCount; i++) this.safeMarkers.show(i, e.safe[i].x, e.safe[i].z, s.safeRadius ?? 0);
                break;
            case "summon":
                break;   // 嚎叫（前摇里本体停下），没有伤害区
            default:
                if (e.mech) e.mech.startSkill(s, e.host!);   // 5.9 的新技能种类
                break;
        }
        if (s.skillMul > 0 && this.onWindup) this.onWindup(s.windup);
    }

    private resolveSkill(e: Encounter, s: BossSkillDef, p: Vec2) {
        const m = e.body!, L = e.lair;
        switch (s.kind) {
            case "pounce":
                if (inCircle(p.x, p.z, e.at[0].x, e.at[0].z, s.radius)) this.hit(e, s.skillMul, m.pos);
                this.dash(m, e.at[0]);
                break;
            case "cyclone":
                if (inCircle(p.x, p.z, e.at[0].x, e.at[0].z, s.radius) ||
                    inCircle(p.x, p.z, e.at[1].x, e.at[1].z, s.dashRadius ?? s.radius)) this.hit(e, s.skillMul, m.pos);
                this.dash(m, e.at[1]);
                break;
            case "ignite": {
                if (inCircle(p.x, p.z, e.at[0].x, e.at[0].z, s.radius)) this.hit(e, s.skillMul, m.pos);
                const z: FireZone<Telegraph> = e.zones.add(e.at[0].x, e.at[0].z, s.radius, s.zoneTime ?? 0, s.zoneTick ?? 1, s.zoneTickMul ?? 0);
                // 火焰区域：主圈不收起，转给火焰区域（满填充，熄灭时由 FireZones.onRemove 归还）
                const t = e.teles[0];
                e.teles[0] = null;
                if (t) t.setProgress(1);
                z.visual = t;
                break;
            }
            case "inferno":
                if (infernoHits(p.x, p.z, L.x, L.z, L.radius, e.safe, e.safeCount, s.safeRadius ?? 0)) this.hit(e, s.skillMul, m.pos);
                this.safeMarkers.hideAll();
                e.safeCount = 0;
                break;
            case "summon":
                this.summon(e, s);
                break;
            default:
                if (e.mech) e.mech.resolveSkill(s, e.host!);   // 5.9 的新技能种类
                break;
        }
        this.clearTeles(e);
    }

    /** 冲向 to（停在前面 BOSS_DASH_STOP 米处），用 Monster 的滑动（撞墙停下） */
    private dash(m: Monster, to: Vec2) {
        const dx = to.x - m.pos.x, dz = to.z - m.pos.z, d = Math.hypot(dx, dz);
        if (d > BOSS_DASH_STOP) m.knockback(dx / d, dz / d, d - BOSS_DASH_STOP);
    }

    /** 首领（或它的召唤物）打主角：攻击 × 狂暴 × skillMul，走 Damage.calc（怪打玩家，暴击和浮动用 Math.random，§3.1 第 1 条允许） */
    private hit(e: Encounter, skillMul: number, from: Vec2, stats: Readonly<Stats> = e.stats) {
        if (!this.hurtPlayer || this.player.dead) return;
        const a = e.atkStats;
        a.level = stats.level;
        a.atk = stats.atk * e.brain.attackMul;   // 狂暴 × 机制倍数（5.9；3.6 的首领机制倍数为 1，等于 enrage）
        const dmg = calc({ attacker: a, defender: this.defender(), side: "monsterHitsPlayer", rand: Math.random, skillMul }).amount;
        this.hurtPlayer(dmg, from);
    }

    private clearTeles(e: Encounter) {
        for (let i = 0; i < e.teles.length; i++) {
            const t = e.teles[i];
            if (t) { t.release(); e.teles[i] = null; }
        }
    }

    // ---------------- 召唤物 ----------------

    private summon(e: Encounter, s: BossSkillDef) {
        const def = this.minionDefs.get(s.id);
        const kind = s.minion;
        if (!def || !kind) return;
        const n = s.count ?? 0, c = e.body!.pos;
        const stats = monsterStats({ hpMul: s.minionHpMul ?? def.hpMul, atkMul: s.minionAtkMul ?? def.atkMul }, e.def.level);
        for (let k = 0; k < n; k++) {
            const slot = e.minions.find(x => !x.m);
            if (!slot) break;
            const a = Math.PI * 2 * k / n + e.brain.fightTime;
            const pos = this.walkableNear(c.x + Math.cos(a) * 4, c.z + Math.sin(a) * 4);
            if (!pos) continue;
            const m = this.newMonster(kind, def, pos, e.lair, stats, BOSS_WANDER_RADIUS);
            slot.m = m;
            slot.skill = s;
            slot.stats = stats;
            slot.fuse = -1;
            slot.tele = null;
            slot.unregister = this.host.registerTarget(m, (amount, hit) => this.minionHurt(e, slot, amount, hit));
        }
    }

    private driveMinions(e: Encounter, dt: number, p: Vec2) {
        const fighting = e.brain.fighting;
        for (const s of e.minions) {
            const m = s.m;
            if (!m) continue;
            const dist = Math.hypot(p.x - m.pos.x, p.z - m.pos.z);
            if (s.skill && s.skill.mode === "explode") {
                if (s.fuse < 0 && fighting && dist <= (s.skill.explodeTrigger ?? 0)) {
                    s.fuse = 0;
                    s.tele = this.telegraphs.show(m.pos.x, m.pos.z, s.skill.explodeRadius ?? 0);
                    if (this.onWindup) this.onWindup(BOSS_EXPLODE_WINDUP);
                }
                if (s.fuse >= 0) {
                    m.brain.stagger(BOSS_HOLD);
                    s.fuse += dt;
                    if (s.tele) { s.tele.moveTo(m.pos.x, m.pos.z); s.tele.setProgress(s.fuse / BOSS_EXPLODE_WINDUP, dt); }
                    if (s.fuse >= BOSS_EXPLODE_WINDUP) { this.explode(e, s, p); continue; }
                }
            }
            const act = m.update(dt, p, dist, this.paths, fighting, this.nav.walkableWorld(p.x, p.z));
            if (m.windupStarted && this.onWindup) this.onWindup(m.brain.windupTime);
            if (act === "biteHit" && s.stats) this.hit(e, 1, m.pos, s.stats);
        }
    }

    private explode(e: Encounter, s: Minion, p: Vec2) {
        const m = s.m!, sk = s.skill!;
        if (inCircle(p.x, p.z, m.pos.x, m.pos.z, sk.explodeRadius ?? 0) && s.stats) {
            this.hitTmp.x = m.pos.x; this.hitTmp.z = m.pos.z;
            this.hit(e, 1, this.hitTmp, s.stats);
        }
        m.die(null);
        this.releaseMinion(s, true);
    }

    /** 召唤物被箭、燃烧、反应打中（MonsterManager 转过来）：扣血、发 monsterHit / monsterKilled（和普通怪一样） */
    private minionHurt(e: Encounter, s: Minion, amount: number, hit?: HitInfo) {
        const m = s.m;
        if (!m || m.dead) return;
        const crit = hit ? hit.crit : false, heavy = hit ? hit.heavy : false, charged = hit ? hit.charged : false;
        const dir = hit && hit.dir ? { x: hit.dir.x, z: hit.dir.z } : undefined;
        const element = hit ? hit.element : undefined, elementStacks = hit ? hit.elementStacks : undefined;
        if (!m.hurt(amount)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: amount, crit, heavy, charged, id: m.id, dir, element, elementStacks });
            return;
        }
        m.die(dir);
        events.emit("monsterKilled", {
            kind: m.kind, spawnId: null, pos: { x: m.pos.x, z: m.pos.z }, level: e.def.level, elite: false,
            dmg: amount, crit, heavy, charged, id: m.id, dir, element, elementStacks,
        });
        this.releaseMinion(s, true);
    }

    /** 召唤物离开槽位：dying = 播死亡动画后回收，否则立即回收 */
    private releaseMinion(s: Minion, dying: boolean) {
        const m = s.m;
        if (!m) return;
        if (s.tele) { s.tele.release(); s.tele = null; }
        if (dying) this.dying.push({ m, unregister: s.unregister });
        else this.recycle(m, s.unregister);
        s.m = null; s.skill = null; s.stats = null; s.unregister = null; s.fuse = -1;
    }

    // ---------------- 本体 ----------------

    private spawnBody(e: Encounter) {
        const L = e.lair;
        const pos = this.walkableNear(L.x, L.z);
        if (!pos) return;   // 巢穴中心附近都不可走（摆放错误）：下一帧再试，DEBUG 读数显示"未生成"
        e.brain.reset();
        const kind = "boss_" + e.def.id;
        const m = this.newMonster(kind, e.def.body, pos, L, e.stats, BOSS_WANDER_RADIUS);
        e.body = m;
        e.reactor = { flash: sec => m.flash(sec), knockback: () => { } };
        e.unregister = this.host.registerTarget(m, (amount, hit) => this.bodyHurt(e, amount, hit), e.reactor);
        if (e.mech) {
            e.air = 0;
            m.airY = () => e.air > 0 ? groundY(m.pos.x, m.pos.z) + e.air : -Infinity;   // 5.9 雷翼苍鹏离地
            e.mech.onSpawn(e.host!);
        }
    }

    /** 本体被打中：交给 BossBrain（阶段、无敌、死亡），同步 Monster 的生命，发 monsterHit；打死时结算击杀 */
    private bodyHurt(e: Encounter, amount: number, hit?: HitInfo) {
        const m = e.body;
        if (!m || m.dead) return;
        const r = e.brain.damage(amount);
        if (r.cancelled) { this.clearTeles(e); this.safeMarkers.hideAll(); e.safeCount = 0; }
        if (r.dealt <= 0) return;   // 没在战斗、阶段切换无敌
        m.hurt(r.dealt);
        m.hp = e.brain.hp;
        const crit = hit ? hit.crit : false, heavy = hit ? hit.heavy : false, charged = hit ? hit.charged : false;
        const dir = hit && hit.dir ? { x: hit.dir.x, z: hit.dir.z } : undefined;
        events.emit("monsterHit", {
            kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: Math.round(r.dealt), crit, heavy, charged, id: m.id, dir,
            element: hit ? hit.element : undefined, elementStacks: hit ? hit.elementStacks : undefined,
        });
        if (r.phaseChanged) {
            m.flash(e.brain.invulnLeft);
            if (this.onPhase) this.onPhase(e.def.id, e.brain.phase);
        }
        if (e.mech && !r.killed) e.mech.onBodyHit(r.dealt, e.host!);
        if (r.killed) this.kill(e, dir);
    }

    /** 击杀：首杀记录、bossKilled、掉落、保存；召唤物和火焰区域清掉，出口打开 */
    private kill(e: Encounter, dir: Vec2 | undefined) {
        const m = e.body!, id = e.def.id;
        const x = m.pos.x, z = m.pos.z;
        m.die(dir ?? null);
        this.dying.push({ m, unregister: e.unregister });
        e.body = null;
        e.unregister = null;
        e.reactor = null;
        this.clearFight(e);
        const first = this.records.killed(id);
        const r = rollBossDrop(id, e.def.level, this.records.kills(id), first, SEED + LOOT_SALT + BOSS_DROP_SALT, this.drop);
        events.emit("bossKilled", { bossId: id, first, pos: { x, z } });
        if (this.onDrop) this.onDrop(id, r, x, z);
        events.emit("saveRequested", { reason: "bossKilled" });
    }

    /** 失败或脱战：回满血，召唤物和火焰区域清掉，出口打开（本体留着，在巢穴里闲逛） */
    private fail(e: Encounter) {
        if (!e.brain.fighting) return;
        e.brain.reset();
        if (e.body) e.body.hp = e.brain.hp;
        this.clearFight(e);
    }

    private clearFight(e: Encounter) {
        this.clearTeles(e);
        this.safeMarkers.hideAll();
        e.safeCount = 0;
        e.zones.clear();
        for (const s of e.minions) this.releaseMinion(s, false);
        if (e.mech) e.mech.reset(e.host!);
        for (let i = 0; i < e.decoys.length; i++) this.removeDecoy(e, i, false);
        if (e.closed) {
            e.closed = false;
            if (this.onLair) this.onLair(e.def.id, false, e.lair);
        }
    }

    private removeBody(e: Encounter) {
        this.clearFight(e);
        if (e.body) this.recycle(e.body, e.unregister);
        e.body = null;
        e.unregister = null;
        e.reactor = null;
    }

    // ---------------- 首领机制（5.9） ----------------

    /** 给机制的操作（每个有机制的巢穴建一次，闭包只在这里建） */
    private makeHost(e: Encounter): MechHost {
        const self = this;
        const body: MechBody = {
            get pos() { return e.body ? e.body.pos : e.lair; },
            hold() { if (e.body) e.body.brain.stagger(BOSS_HOLD); },
            place(x: number, z: number, snap: boolean) {
                const m = e.body;
                if (!m) return;
                let tx = x, tz = z;
                if (snap) {
                    const w = self.walkableNear(x, z);
                    if (!w) return;
                    tx = w.x; tz = w.z;
                }
                m.cancelPath();
                m.pos.x = tx; m.pos.z = tz;
                m.syncNode();
            },
            setAir(h: number) { e.air = h > 0 ? h : 0; },
            setVisible(v: boolean) { if (e.body && e.body.node.active !== v) e.body.node.active = v; },
            addAbilities(mask: number) { if (e.body) e.body.mods.abilities |= mask; },
        };
        return {
            lair: e.lair,
            player: this.player.pos,
            brain: e.brain,
            get body() { return e.body ? body : null; },
            get env() { return self.bossEnv; },
            skillTele(x: number, z: number, r: number) {
                const t = self.telegraphs.show(x, z, r);
                if (!t) return;
                const i = e.teles.indexOf(null);
                if (i >= 0) e.teles[i] = t; else e.teles.push(t);
            },
            tele: (x, z, r) => this.telegraphs.show(x, z, r),
            marker: (i, x, z, r) => this.safeMarkers.show(BOSS_MARKER_BASE + i, x, z, r),
            hideMarker: i => this.safeMarkers.hide(BOSS_MARKER_BASE + i),
            hitPlayer: (mul, from) => this.hit(e, mul, from),
            hurtBody: amount => this.bodyHurt(e, amount),
            spawnDecoy: (i, x, z) => this.spawnDecoy(e, i, x, z),
            removeDecoy: (i, shatter) => this.removeDecoy(e, i, shatter),
            decoyPos: i => { const d = e.decoys[i]; return d && d.m ? d.m.pos : null; },
            setDecoyVisible: (i, v) => this.setDecoyVisible(e, i, v),
        };
    }

    /** 放第 i 个镜像：本体的外观和属性，注册成箭的目标，被打转给机制（不扣血、不发事件） */
    private spawnDecoy(e: Encounter, i: number, x: number, z: number): boolean {
        const d = e.decoys[i];
        if (!d || !e.body) return false;
        this.removeDecoy(e, i, false);
        const pos = this.walkableNear(x, z);
        if (!pos) return false;
        const m = this.newMonster("boss_" + e.def.id, e.def.body, pos, e.lair, e.stats, BOSS_WANDER_RADIUS);
        m.hp = e.brain.hp;
        d.m = m;
        d.reactor = { flash: sec => m.flash(sec), knockback: () => { } };
        d.onHit = () => { if (e.mech && d.m === m) e.mech.onDecoyHit(i, e.host!); };
        d.unregister = this.host.registerTarget(m, d.onHit, d.reactor);
        return true;
    }

    /**
     * 显示或隐藏第 i 个镜像（灵视下看不见镜像）。隐藏时同时注销箭的目标（箭穿过去、自动瞄准不选它，
     * 否则灵视下自动瞄准会锁到看不见的镜像上吃反伤），显示时重新注册。只在切换时注册、注销
     */
    private setDecoyVisible(e: Encounter, i: number, v: boolean) {
        const d = e.decoys[i];
        if (!d || !d.m || d.m.dead) return;
        if (d.m.node.active !== v) d.m.node.active = v;
        if (v && !d.unregister && d.onHit) d.unregister = this.host.registerTarget(d.m, d.onHit, d.reactor ?? undefined);
        else if (!v && d.unregister) { d.unregister(); d.unregister = null; }
    }

    /** 收起第 i 个镜像；shatter = 播死亡动画（碎掉）后回收 */
    private removeDecoy(e: Encounter, i: number, shatter: boolean) {
        const d = e.decoys[i];
        if (!d || !d.m) return;
        const m = d.m;
        if (shatter) {
            if (!m.node.active) m.node.active = true;
            m.die(null);
            this.dying.push({ m, unregister: d.unregister });
        } else {
            this.recycle(m, d.unregister);
        }
        d.m = null;
        d.unregister = null;
        d.onHit = null;
        d.reactor = null;
    }

    /** 镜像：和本体一样追击、普通扑咬（咬中时交给机制按 biteMul 结算） */
    private driveDecoys(e: Encounter, dt: number, p: Vec2) {
        for (let i = 0; i < e.decoys.length; i++) {
            const m = e.decoys[i].m;
            if (!m) continue;
            const dist = Math.hypot(p.x - m.pos.x, p.z - m.pos.z);
            const act = m.update(dt, p, dist, this.paths, true, this.nav.walkableWorld(p.x, p.z));
            if (m.windupStarted && this.onWindup) this.onWindup(m.brain.windupTime);
            if (act === "biteHit" && e.mech) e.mech.onDecoyBite(i, e.host!);
        }
    }

    // ---------------- 工具 ----------------

    private newMonster(kind: string, def: UnitDef, pos: Vec2, home: BossLairInfo, stats: Stats, wander: number): Monster {
        const mats = this.matsFor(kind, def);
        const model = this.modelPool(kind, def.size).get();
        return new Monster(model, pos, this.nav, kind, def, mats.idle, mats.chase, { x: home.x, z: home.z }, wander, -1,
            this.nextId++, stats, this.telegraphs);
    }

    private recycle(m: Monster, unregister: (() => void) | null) {
        m.recycle();
        if (unregister) unregister();
        const pool = this.models.get(m.kind);
        if (pool) pool.release(m.model);
    }

    /** (x, z) 附近 6 格内最近的可走格子中心；附近都不可走（巢穴摆在水里、山上）时为 null。NavGrid 会按需生成块，所以块没加载也能查 */
    private walkableNear(x: number, z: number): Vec2 | null {
        const c = this.nav.nearestWalkable(Math.floor(x / CELL), Math.floor(z / CELL), 6);
        return c ? { x: (c.gx + 0.5) * CELL, z: (c.gz + 0.5) * CELL } : null;
    }

    private matsFor(kind: string, d: UnitDef) {
        let m = this.mats.get(kind);
        if (!m) {
            m = { idle: makeMat(d.color[0], d.color[1], d.color[2]), chase: makeMat(d.chaseColor[0], d.chaseColor[1], d.chaseColor[2]) };
            this.mats.set(kind, m);
        }
        return m;
    }

    private modelPool(kind: string, size: number): Pool<MonsterModel> {
        let pool = this.models.get(kind);
        if (!pool) {
            pool = new Pool<MonsterModel>({
                create: () => createMonsterModel(this.scene, kind, size),
                reset: m => { m.root.active = false; },
                dispose: m => m.root.destroy(true),
                max: MONSTER_POOL_FREE_MAX,
            });
            this.models.set(kind, pool);
        }
        return pool;
    }

    private describe(): string {
        const parts: string[] = [];
        for (const e of this.encounters) {
            const b = e.brain;
            parts.push(`${e.def.name}：${e.body ? b.state : "未生成"}` +
                (b.fighting ? ` 阶段 ${b.phase + 1} 生命 ${Math.ceil(b.hp)}/${b.maxHp} 战斗 ${Math.floor(b.fightTime)}s 狂暴 ×${b.enrage.toFixed(1)}` +
                    ` 召唤 ${e.minionCount} 火区 ${e.zones.count}` + (e.mech ? ` ${e.mech.describe()}${b.immune ? " 无敌" : ""}` : "") : ""));
        }
        return `${parts.join("；")} 预警圈 ${this.telegraphs.describe()} 记录 ${this.records.describe()}`;
    }

    /** 组装根销毁时调用：回收全部本体、召唤物，销毁模型池、预警圈池、安全区标记和材质 */
    destroy() {
        this.unregisterReadout();
        for (const e of this.encounters) this.removeBody(e);
        for (const d of this.dying) this.recycle(d.m, d.unregister);
        this.dying.length = 0;
        this.models.forEach(pool => {
            const free: MonsterModel[] = [];
            while (pool.freeCount > 0) free.push(pool.get());
            for (const m of free) m.root.destroy(true);
        });
        this.models.clear();
        this.telegraphs.destroy();
        this.safeMarkers.destroy();
        this.mats.forEach(m => {
            m.idle.lock = false; m.idle.destroy();
            m.chase.lock = false; m.chase.destroy();
        });
        this.mats.clear();
        this.hurtPlayer = null; this.onWindup = null; this.onLair = null; this.onDrop = null; this.onPhase = null;
    }
}
