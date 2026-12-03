/**
 * 怪物随块生成/回收、伤害和击杀、攻击主角、同时追击上限（由 0.2 从 world/Actors.ts 拆出，1.4 战斗化）。
 * 实现 world/Targets.ts 的 TargetSource，world/Projectiles.ts 的 ArrowManager 只通过这个接口找目标和造成伤害。
 *
 * 任务 1.4：
 * - 生命按 monsterStats(def, STAGE1_MONSTER_LEVEL) 计算；每只怪有自增编号 id
 * - 怪物打主角的伤害走 Damage.calc（monsterHitsPlayer），扑咬由 hurtPlayer 回调扣血，投石把伤害交给石头
 * - 打死后先播 0.6 秒死亡动画（dying 列表），再回收；死亡中的怪不在 targets 里
 * - 同时追击主角有上限（ChaseSlots，按画质档位：高 8 / 中 8 / 低 6），其余在出生点附近闲逛排队
 * - reactorFor(e)：给 1.3 的 HitFeedback.findReactor 用
 *
 * 任务 1.10a：
 * - 放弃追击按离出生点的距离、够不着主角徘徊 5 秒、主角倒地（读 playerState.dead，结构接口），规则在 MonsterBrain
 * - 怪物模型走对象池（每种怪物一个 core/Pool）：块卸载、死亡动画播完时回收，块加载时复用；刷怪位置和数量不变
 * - 同时追击上限、活跃怪物上限按画质档位现读（data/Quality）。活跃怪物超出上限时远处的块先不刷怪（ChunkSpawnGate），
 *   有空位后从离主角最近的推迟块开始补刷（每帧最多一块）
 * - 投石的"即将命中"时间加上石头飞行时间（world/Projectiles 的 rockFlightTime，计划修订 #62）
 * - destroy() 回收全部怪物、销毁模型池、预警圈池和材质（1.4 复核建议 3）
 * 1.10a 第 1 次复核后：每只怪每帧的名额申请和释放、主角倒地、即将命中时间交给 MonsterControl 的 ChaseDirector（纯逻辑，有测试）；
 * playerState、onWindup 仍然是这里的属性（转给 ChaseDirector），组装根的接线不变。
 * 用敌人 dt（实现计划 §3.1 第 11 条），由 Game.ts 传入。
 *
 * 任务 2.6（刷怪点复活，设计 09 §6）：
 * - 刷出的怪记下来源刷怪点 spawnId 和序号，monsterKilled 事件带真实的 spawnId（野外随机怪为 null，计划修订 #22）
 * - 刷怪点的怪被杀后记入 SpawnTimers（timers）；块加载和推迟补刷时跳过还没到复活时间的序号（plan），野外随机怪不受影响
 * - 推迟补刷时重新 plan：复活时间到了会多出几只，放不下就继续推迟；全部还在计时就取消
 * - 读档（timers.loads 变化）后的第一次 update：把读档前已经刷出、但存档里还在计时的怪直接收回（读档在块预热之后，实现计划 §3.1 第 12 条）
 * - 复活计时用真实 dt，由组装根调用 timers.tick(dt)，不在这里的 update（敌人 dt）里推进
 *
 * 任务 3.6（计划修订 #97 ②，只加这一个入口，刷怪逻辑不变）：registerTarget 注册外部目标（首领本体和召唤物）。
 * 外部目标出现在 targets（箭、元素状态）、nearest（自动瞄准）、reactorFor（命中反馈）里；damage 打到它时转给注册方。
 * 没有外部目标时以上行为和 3.6 之前完全一样。
 *
 * 任务 4.3（只加，刷怪逻辑不变）：addArrowTarget 注册"只给箭的目标"（矿脉，game/world/Resources 的 OreTarget）。
 * 它出现在 targets 里（箭能追踪和射中，元素状态能叠层），**不进 nearest（自动瞄准不选它）**、不进 reactorFor（没有命中反馈）；
 * damage 打到它时只转给它的 onArrowHit，不扣血、不发 monsterHit。没有这类目标时行为和以前完全一样。
 *
 * 任务 3.15（设计 09 §2、§4、§6）：
 * - 精英：精英营地（SpawnInfo.elite）全是精英；普通刷怪点每只按 world/Spawns 的 spawnIsElite（5%，按刷怪点 id、序号、刷出次数
 *   确定性随机）替换成精英。精英生命 ×4、攻击 ×1.5（monsterStats 的 tier "elite"，data/Balance 的 MONSTER_TIERS），
 *   模型放大 1.3 倍；monsterKilled 的 elite 是真实值（经验 ×5、掉落按精英来源，由 XpRewards、Loot 按 elite 处理）。
 *   刷出次数（generation）每个序号一个，被杀时 +1（不存档），块卸载再加载不变，所以同一只怪不会因为重新加载变成精英或变回普通
 * - 冲锋撞中主角（chargeHit）和扑咬一样走 hurtPlayer（组装根接 CombatRules.takeHit，翻滚无敌时不扣血）
 * - 自爆（explode）：前摇结束时主角在 EXPLODE_RADIUS 内就受伤，然后怪物死亡。自爆死亡**不发 monsterKilled**
 *   （没有经验、掉落、任务计数），但照常进复活计时，见 selfDestruct 的注释和 docs/进度/3.15.md 决定 3
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Pool } from "../../core/Pool";
import { quality } from "../../core/Quality";
import { EXPLODE_RADIUS, MONSTER_POOL_FREE_MAX, ROCK_AIM_HEIGHT } from "../../data/Monsters";
import { capsFor } from "../../data/Quality";
import { RANDOM_KIND, STAGE1_MONSTER_LEVEL, spawnAllowed, unitDef } from "../../data/Units";
import { hash2 } from "../../world/Noise";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { SpawnRegistry, spawnIsElite, spawnPosition } from "../../world/Spawns";
import { HitInfo, TargetSource } from "../../world/Targets";
import { Telegraph, TelegraphPool } from "../../world/Telegraph";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, SEED, chunkKey } from "../../world/WorldConfig";
import { groundY } from "../../world/WorldGen";
import { calc } from "../combat/Damage";
import type { HitReactor } from "../combat/HitFeedback";
import { Stats, monsterStats, playerStats } from "../combat/Stats";
import type { MonsterTier } from "../../data/Balance";
import { MonsterModel, createMonsterModel, makeMat } from "../../world/MonsterModels";
import { Monster } from "./Monster";
import {
    EliteController, absorbShield, applyStatic, blinkTarget, elementPassesImmunity, pickAffixes,
} from "./EliteAffixes";
import {
    MIRROR_COUNT, MIRROR_HP, MIRROR_SPAWN_RADIUS, POISON_DURATION, POISON_RADIUS,
    POISON_TICK_DMG_MUL, POISON_TICK_INTERVAL, SUMMON_MAX_ALIVE, SUMMON_SPAWN_RADIUS,
} from "../../data/EliteAffixes";
import { ChunkSpawnGate } from "./MonsterBrain";
import { ChaseDirector, MonsterPlayerState } from "./MonsterControl";
import { SpawnTimers } from "./SpawnTimers";
import { BehaviorEnv, CompositeBehavior, SporeBehavior, canBeHit, createBehavior, flyHeight } from "./behaviors/Behaviors";

export type { MonsterPlayerState };

/**
 * 扔石头的接收方（world/Projectiles 的 RockManager 结构上满足）。
 * dmg 是砸中主角的伤害，tele 是落点预警圈（交给对方，石头碎掉时由对方归还）
 */
export interface RockThrower {
    throw(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, dmg: number, tele: Telegraph | null): void;
}

/**
 * 外部目标（任务 3.6，计划修订 #97 ②）：不由这里刷出和驱动、但要让箭打到、让元素状态叠层、让命中反馈找到的怪物
 * （首领本体和它的召唤物，由 game/actors/BossController 创建和驱动）。
 * - target：Monster 对象本身（移动、受击、死亡复用 Monster）
 * - onDamage：箭、燃烧、反应打中它时，这里不扣血，原样转给它（扣血、事件、死亡由注册方负责）
 * - reactor：命中反馈的闪白、击退找它（首领本体可以传一个不击退的版本）；不给时用 target 本身
 */
/**
 * 只给箭的目标（任务 4.3，矿脉）：结构上满足 world/Targets 的 ArrowTarget 和 game/combat/Status 的 StatusTarget。
 * 定义成结构接口，不 import game/world（跨 game 子目录只用结构接口）
 */
export interface ArrowOnlyTarget {
    readonly kind: string;
    readonly id: number;
    readonly pos: Vec2;
    readonly centerY: number;
    readonly hitRadius: number;
    readonly def: { readonly size: number };
    readonly dead: boolean;
    onArrowHit(amount: number, hit?: HitInfo): void;
}

interface ExternalTarget {
    target: Monster;
    onDamage: (amount: number, hit?: HitInfo) => void;
    reactor: HitReactor;
}

/** 块加载时算出的一只怪（先算出整块的，再决定刷不刷） */
interface PlannedSpawn {
    kind: string;
    pos: Vec2;
    home: Vec2;
    wander: number;
    /** 来源刷怪点，野外随机怪为 null（2.6） */
    spawnId: string | null;
    /** 刷怪点里的序号，野外随机怪为 -1 */
    slot: number;
    /** 精英（3.15）：精英营地全是，普通刷怪点 5%；野外随机怪不是 */
    elite: boolean;
}

/** 毒云（5.4）：毒云词缀的精英死后留下的区域，没有场景特效，只按区域结算伤害（见集成说明） */
interface PoisonCloud {
    x: number;
    z: number;
    /** 每跳伤害（点） */
    tickDmg: number;
    /** 离下一次跳伤还有多久（秒） */
    tickLeft: number;
    /** 还剩多久（秒） */
    left: number;
    /** 半径（米）和跳伤间隔（秒）：毒云词缀用 POISON_*，蘑菇人的毒孢子（5.8）用 SPORE_* */
    radius: number;
    tick: number;
}

/**
 * 怪物随块生成/回收：
 * - 场景里摆放的刷怪点（SpawnPoint 组件）：中心所在的块加载时生成
 * - 野外随机怪：每个块按种子确定生成 0~2 只（刷怪点可以关掉所在块的随机怪）
 */
/** 影分身吸引仇恨的半径（米）。设计 04 只说"吸引仇恨"，没给范围，接线定 */
const DECOY_LURE_RADIUS = 15;

export class MonsterManager implements TargetSource {
    /** 活着的怪物（箭的目标、小地图、寻路线都读它）。死亡动画中的怪物在 dying 里 */
    readonly monsters: Monster[] = [];
    /** 正在播死亡动画的怪物 */
    private dying: Monster[] = [];
    private mats = new Map<string, { idle: Laya.Material; chase: Laya.Material }>();
    private nextId = 1;
    /** 每帧的追击名额、主角倒地、即将命中时间（名额上限按画质档位现读） */
    private director: ChaseDirector;
    /** 活跃怪物上限（远处的块先不刷），上限按画质档位现读 */
    private gate = new ChunkSpawnGate(() => capsFor(quality.tier).activeMonsters);
    /** 每种怪物一个模型池 */
    private models = new Map<string, Pool<MonsterModel>>();
    private telegraphs: TelegraphPool;
    private unregister: () => void;
    /** 预分配：块加载时算出的待刷怪物列表（只在块加载时用） */
    private planned: PlannedSpawn[] = [];
    /** 推迟后补刷的块数（DEBUG） */
    private refilled = 0;
    /** 上一次检查时 timers 的读档次数：变化了就收回读档前刷出、但其实还在计时的怪（2.6） */
    private seenLoads: number;
    /** 读档后收回的怪物数（DEBUG） */
    private purged = 0;
    /** 外部目标（3.6，registerTarget）。没有外部目标时 targets 就是 monsters，和 3.6 之前完全一样 */
    private externals: ExternalTarget[] = [];
    /** 有外部目标时 targets 返回的合并数组（monsters 在前、外部目标在后；每次读 targets 时原地重建，不 new） */
    private combined: Monster[] = [];
    /** 只给箭的目标（4.3，addArrowTarget）：在 targets 里，不在 nearest、reactorFor 里 */
    private arrowOnly: ArrowOnlyTarget[] = [];

    /**
     * 主角的属性（怪物打主角时的防御方）。默认 1 级裸装，只是占位：CombatRules 构造和 refresh 时按等级和装备更新（2.2）。
     * 只在命中时读，不每帧算
     */
    defender: Readonly<Stats> = playerStats(1);
    /** 主角的状态（组装根设为 Player，1.10a 集成说明）。没设置时按主角一直活着处理 */
    get playerState(): MonsterPlayerState | null { return this.director.playerState; }
    set playerState(p: MonsterPlayerState | null) { this.director.playerState = p; }
    /** 扑咬咬中主角时调用，dmg 是 Damage.calc 算好的伤害（组装根接到 Player.hurt）。from 是怪物位置的活引用，接收方要保存时先复制 */
    hurtPlayer: ((dmg: number, from: Vec2) => void) | null = null;
    /**
     * 这只怪身上有没有燃烧（5.4，再生词缀被燃烧阻止，设计 09 §4）。组装根接到 game/combat/Status 的查询（见集成说明）。
     * 不设时按"没有燃烧"处理（再生照常回血）
     */
    burning: ((id: number) => boolean) | null = null;
    /**
     * 怪物开始攻击前摇时调用，timeToHit 是距离命中的秒数：扑咬 = 前摇；投石 = 前摇 + 按当前距离估算的石头飞行时间（计划修订 #62，1.10a）。
     * 组装根接到主角的 incomingHit（极限闪避，设计 01 §5；批次 B 接线）
     */
    get onWindup(): ((timeToHit: number) => void) | null { return this.director.onWindup; }
    set onWindup(f: ((timeToHit: number) => void) | null) { this.director.onWindup = f; }
    /**
     * 扔石头的接收方（组装根设为 RockManager）。设置后由这里直接扔：带上伤害和落点预警圈。
     * 没设置时退回旧的 onThrow 回调（石头伤害为 1，预警圈出手时收起），保证接线前也能运行
     */
    rocks: RockThrower | null = null;
    /**
     * 旧接口（0.3）：怪物扔出石头时调用，石头落向扔出时玩家的位置。设置了 rocks 后不再调用。
     * @deprecated 组装根改为设置 rocks（1.4 集成说明）
     */
    onThrow: ((m: Monster) => void) | null = null;

    /** 已击杀的怪物数 */
    kills = 0;
    /** 怪物攻击命中主角的次数（扑咬，DEBUG 读数） */
    private bites = 0;
    /** 冲锋撞中主角的次数、自爆的次数（3.15，DEBUG 读数） */
    private charges = 0;
    private explosions = 0;
    /** 刷出过的精英数（3.15，DEBUG 读数） */
    private elites = 0;
    /**
     * 每个刷怪点序号的刷出次数（3.15）：键 "刷怪点 id#序号"，被杀（含自爆）时 +1，下次刷出时重新抽是不是精英。
     * 不存档：重开游戏从 0 算（和上次开局的结果一样，确定性）；块卸载、读档收回不加
     */
    private generations = new Map<string, number>();
    private tmpTarget: Vec2 = { x: 0, z: 0 };
    /** 精英词缀（5.4）：按怪物 id 记它的周期效果（狂暴、护盾、再生、闪现、召唤）。只有精英才有，普通怪不进这个表 */
    private elites_ = new Map<number, EliteController>();
    /** 召唤物（5.4）：召唤词缀召出来的普通怪和镜像。不进复活计时，所在块卸载时随块回收 */
    private summons = new Set<Monster>();
    /** 每只精英当前存活的召唤物（不含镜像；5.4 复核退回 13，上限 SUMMON_MAX_ALIVE）。精英回收时一起丢掉 */
    private summonByOwner = new Map<number, Monster[]>();
    /** 镜像的本体 id（5.4 复核退回建议：本体死亡时镜像一起消失）。镜像回收时一起丢掉 */
    private mirrorOwner = new Map<Monster, number>();
    /** 毒云（5.4）：毒云词缀的精英死后留下的区域。没有场景特效，只按区域结算伤害（见集成说明） */
    private clouds: PoisonCloud[] = [];
    /** 召唤物用的编号（负数，和怪物、首领、矿脉的正数编号错开） */
    private nextSummonId = -1;

    /**
     * @param timers 刷怪点复活计时（2.6）。组装根要把它注册进 SaveManager、每帧调用 tick(dt)（真实 dt）；
     *   默认按 spawns.all 新建（spawns 要在这之前收集完）
     * @param levelAt 怪物等级（3.1，批次 A 接线）：按刷怪点 home 取区域等级。不传时用 STAGE1_MONSTER_LEVEL，
     *   测试里的假世界不用管区域。精英不加等级：monsterKilled 带出的 level 就是区域等级，掉落按它算
     */
    constructor(private scene: Laya.Scene3D, private nav: NavGrid, private paths: PathService,
        private spawns: SpawnRegistry, readonly timers: SpawnTimers = new SpawnTimers(spawns.all),
        private levelAt: (x: number, z: number) => number = () => STAGE1_MONSTER_LEVEL) {
        this.seenLoads = timers.loads;
        this.director = new ChaseDirector((x, z) => nav.walkableWorld(x, z));
        this.telegraphs = new TelegraphPool(scene);
        this.unregister = registerReadout("怪物战斗", () =>
            `活跃 ${this.monsters.length}/${this.gate.max} 推迟块 ${this.gate.count} 补刷 ${this.refilled} ` +
            `追击 ${this.director.slots.count}/${this.director.slots.max} 排队 ${this.director.slots.waiting} 死亡中 ${this.dying.length} ` +
            `扑咬命中 ${this.bites} 冲锋命中 ${this.charges} 自爆 ${this.explosions} 精英 ${this.elites} ` +
            `模型池 ${this.describeModels()} 预警圈 ${this.telegraphs.describe()} ` +
            `${this.timers.describe()} 读档收回 ${this.purged}`);
    }

    private matsFor(kind: string) {
        let m = this.mats.get(kind);
        if (!m) {
            const d = unitDef(kind);
            m = { idle: makeMat(d.color[0], d.color[1], d.color[2]), chase: makeMat(d.chaseColor[0], d.chaseColor[1], d.chaseColor[2]) };
            this.mats.set(kind, m);
        }
        return m;
    }

    private modelPool(kind: string): Pool<MonsterModel> {
        let pool = this.models.get(kind);
        if (!pool) {
            const size = unitDef(kind).size;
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

    private spawn(p: PlannedSpawn, originKey: number) {
        const kind = p.kind;
        const m = this.matsFor(kind);
        const def = unitDef(kind);
        // 精英：生命 ×4、攻击 ×1.5（设计 02 §3.1）；等级仍是区域等级
        const stats = monsterStats(def, this.levelAt(p.home.x, p.home.z), p.elite ? "elite" : "normal");
        const model = this.modelPool(kind).get();
        const monster = new Monster(model, p.pos, this.nav, kind, def, m.idle, m.chase, p.home, p.wander, originKey,
            this.nextId++, stats, this.telegraphs, p.spawnId, p.slot, p.elite);
        // 行为插件（5.8）：按 def.behavior 建，多种行为用 + 合成。null = 普通怪，和 5.0 之前一样
        monster.behavior = createBehavior(def, this.behaviorEnv);
        // 普通飞行怪（5.8 / 5.9 接线）：模型抬到飞行高度（Mover.syncNode 读 airY）。俯冲时插件自己改 height
        if (flyHeight(monster.behavior) > 0) {
            const b = monster.behavior;
            monster.airY = () => groundY(monster.pos.x, monster.pos.z) + flyHeight(b);
        }
        this.monsters.push(monster);
        if (p.elite) {
            this.elites++;
            // 词缀（5.4，设计 09 §4）：按刷怪点 id + 序号 + 刷出次数确定性抽 1~2 个。
            // 野外随机怪不会是精英，所以 spawnId 一定有值；generation 和精英替换用的是同一个，块卸载再加载词缀不变
            const affixes = pickAffixes(p.spawnId ?? "", p.slot, this.generation(p.spawnId ?? "", p.slot));
            applyStatic(affixes, monster.mods);
            const ctrl = new EliteController(affixes);
            this.elites_.set(monster.id, ctrl);
            if (ctrl.hasMirror) this.spawnMirrors(monster);
        }
    }

    /**
     * 镜像词缀（5.4，设计 09 §4）：生成 MIRROR_COUNT 个 1 血的同种镜像。
     * 镜像本体区分留给 5.2：镜像设 mods.hidden = false，并在实例上标 mirror = true
     * （5.2 灵视要读这个字段判断"看穿镜像"，见集成说明；不改 Monster.ts，标记是这里动态加的属性）。
     * 镜像是召唤物：不进复活计时，所在块卸载时随块回收；被杀不发 monsterKilled（summons 里的怪跳过，见 damage）。
     * 本体死亡时镜像一起消失（5.4 复核退回建议，见 dismissMirrors）
     */
    private spawnMirrors(owner: Monster) {
        for (let i = 0; i < MIRROR_COUNT; i++) {
            const ang = (i / MIRROR_COUNT) * Math.PI * 2;
            const mirror = this.spawnSummon(owner, MIRROR_SPAWN_RADIUS, ang, MIRROR_HP);
            if (!mirror) continue;
            mirror.mods.hidden = false;
            (mirror as Monster & { mirror?: boolean }).mirror = true;
            this.mirrorOwner.set(mirror, owner.id);
        }
    }

    /**
     * 召唤一只同种普通怪（5.4，召唤词缀和镜像共用）。落点不可走就落到最近的可走格子；
     * 周围都不可走就不召（返回 null）。召唤物记进 summons：块卸载随块回收，被杀不进复活计时。
     * 计入活跃怪物上限（5.4 复核退回 13，设计 23 §3）：已经到上限就不再召，不能绕过 ChunkSpawnGate。
     * angle 是相对本体的方位（弧度）。
     */
    private spawnSummon(owner: Monster, radius: number, angle: number, maxHp?: number): Monster | null {
        // 活跃上限：和 ChunkSpawnGate.admit 同一口径（场上已有怪时，加上这只超过上限就不召）
        if (!this.gate.admit(this.monsters.length, 1)) return null;
        let x = owner.pos.x + Math.sin(angle) * radius;
        let z = owner.pos.z + Math.cos(angle) * radius;
        if (!this.nav.walkableWorld(x, z)) {
            const near = this.nav.nearestWalkable(Math.floor(x / CELL), Math.floor(z / CELL), 3);
            if (!near) return null;
            x = (near.gx + 0.5) * CELL; z = (near.gz + 0.5) * CELL;
        }
        const kind = owner.kind;
        const def = unitDef(kind);
        const mats = this.matsFor(kind);
        // 召唤物是普通怪（设计 09 §4"召唤 2 只普通怪"）：tier normal，不带词缀。
        // maxHp 给了就覆盖（镜像 1 血，设计 09 §4）：Monster.stats 是只读引用，这里先造一份改过的再传进去
        const base = monsterStats(def, owner.stats.level, "normal");
        const stats = maxHp === undefined ? base : { ...base, maxHp };
        const model = this.modelPool(kind).get();
        const pos: Vec2 = { x, z };
        const home: Vec2 = { x, z };
        const summon = new Monster(model, pos, this.nav, kind, def, mats.idle, mats.chase, home, 0, owner.originKey,
            this.nextSummonId--, stats, this.telegraphs, null, -1, false);
        this.monsters.push(summon);
        this.summons.add(summon);
        return summon;
    }

    /** 词缀周期效果（5.4）：狂暴、护盾、再生、闪现、召唤。普通怪不进 elites_，调用前已判断 elite */
    private tickAffixes(m: Monster, dt: number, player: Vec2) {
        const ctrl = this.elites_.get(m.id);
        if (!ctrl) return;
        // 闪现和召唤只在战斗中累计和触发（5.4 复核退回 12、13）：追击中、主角没倒地。
        // 其余词缀（狂暴、护盾、再生）照常。不在战斗中时这一帧不推进闪现和召唤的计时（传 0）
        const fighting = m.state === "chase" && !(this.playerState && this.playerState.dead);
        const burning = this.burning ? this.burning(m.id) : false;
        const eff = ctrl.update(m, dt, burning, fighting ? dt : 0);
        if (eff.blink) this.blink(m, player);
        if (eff.summon > 0) this.summonWave(m, eff.summon);
    }

    /**
     * 召唤一波（5.4 复核退回 13）：每只精英的召唤物同时存活不超过 SUMMON_MAX_ALIVE，
     * 满了这一波就不召（被杀后空出名额才继续）。还要过活跃怪物上限，见 spawnSummon
     */
    private summonWave(m: Monster, count: number) {
        const alive = this.summonByOwner.get(m.id);
        const have = alive ? alive.length : 0;
        const room = SUMMON_MAX_ALIVE - have;
        if (room <= 0) return;
        const n = Math.min(count, room);
        const list = alive ?? [];
        for (let i = 0; i < n; i++) {
            // 召唤物均匀分布在本体周围一圈
            const s = this.spawnSummon(m, SUMMON_SPAWN_RADIUS, (i / n) * Math.PI * 2);
            if (s) list.push(s);
        }
        if (!alive && list.length > 0) this.summonByOwner.set(m.id, list);
    }

    /**
     * 闪现（5.4，设计 09 §4"闪到玩家身后 2 米，身后不可走就闪到身前"）。
     * 落点判断用 blinkTarget（纯逻辑）；两个方向都不可走这一帧就不闪。闪现是瞬移，不走寻路。
     * 瞬移后丢掉旧路径（5.4 复核退回 12）：否则会沿着闪现前的路径走回去
     */
    private blink(m: Monster, player: Vec2) {
        const to = blinkTarget(m.pos, player, (x, z) => this.nav.walkableWorld(x, z));
        if (!to) return;
        m.pos.x = to.x;
        m.pos.z = to.z;
        m.dropPath();
    }

    /**
     * 毒云（5.4）：主角站在还没散的毒云里就每跳受伤（伤害按留下它的精英的一次攻击 × POISON_TICK_DMG_MUL）。
     * 没有场景特效（见集成说明），只结算伤害
     */
    private tickClouds(dt: number, player: Vec2) {
        for (let i = this.clouds.length - 1; i >= 0; i--) {
            const c = this.clouds[i];
            c.left -= dt;
            if (c.left <= 0) { this.clouds.splice(i, 1); continue; }
            c.tickLeft -= dt;
            if (c.tickLeft > 0) continue;
            c.tickLeft += c.tick;
            const dx = player.x - c.x, dz = player.z - c.z;
            if (dx * dx + dz * dz <= c.radius * c.radius && this.hurtPlayer) this.hurtPlayer(c.tickDmg, { x: c.x, z: c.z });
        }
    }

    /**
     * 毒云词缀（5.4）：这只精英死后留下一个毒云。只有带毒云词缀的精英才留（elites_ 里查得到且 hasPoison）。
     * 每跳伤害按它一次攻击 × POISON_TICK_DMG_MUL（attackDamage 含狂暴等词缀倍数）
     */
    private leaveCloud(m: Monster) {
        const ctrl = this.elites_.get(m.id);
        if (!ctrl || !ctrl.hasPoison) return;
        this.clouds.push({
            x: m.pos.x, z: m.pos.z, tickDmg: this.attackDamage(m) * POISON_TICK_DMG_MUL,
            tickLeft: POISON_TICK_INTERVAL, left: POISON_DURATION, radius: POISON_RADIUS, tick: POISON_TICK_INTERVAL,
        });
    }

    /**
     * 蘑菇人死后的毒孢子（5.8 接线）：SporeBehavior.onDeath 记下的区域，按毒云结算（主角在区域里每跳受伤）。
     * 每跳伤害 = 这只怪一次攻击 × zone.dmgMul。没有毒孢子行为的怪什么都不做
     */
    private leaveSpore(m: Monster) {
        const b = m.behavior;
        const parts = b instanceof CompositeBehavior ? b.parts : b ? [b] : [];
        for (const p of parts) {
            if (!(p instanceof SporeBehavior) || !p.lastSpore) continue;
            const z = p.lastSpore;
            this.clouds.push({ x: z.x, z: z.z, tickDmg: this.attackDamage(m) * z.dmgMul, tickLeft: z.tick, left: z.duration, radius: z.radius, tick: z.tick });
            p.lastSpore = null;
        }
    }


    /** 刷怪点序号的刷出次数键 */
    private genKey(spawnId: string, slot: number): string { return spawnId + "#" + slot; }

    /** 这个刷怪点序号已经被杀过几次（= 下一次刷出是第几次，3.15） */
    generation(spawnId: string, slot: number): number {
        return this.generations.get(this.genKey(spawnId, slot)) ?? 0;
    }

    /** 被杀（含自爆）：复活计时 + 刷出次数 +1（下次复活重新抽精英） */
    private markKilled(m: Monster) {
        this.timers.killed(m.spawnId, m.spawnSlot);
        if (m.spawnId === null) return;
        const k = this.genKey(m.spawnId, m.spawnSlot);
        this.generations.set(k, (this.generations.get(k) ?? 0) + 1);
    }

    /** 回收一只怪：停下、隐藏，模型还回它那种怪物的池 */
    private recycle(m: Monster) {
        m.recycle();
        this.modelPool(m.kind).release(m.model);
        // 词缀（5.4）：精英回收时丢掉它的周期效果和召唤物名册；召唤物、镜像离开各自的集合
        this.elites_.delete(m.id);
        this.summonByOwner.delete(m.id);
        this.summons.delete(m);
        this.mirrorOwner.delete(m);
        this.luredWindup.delete(m);
    }

    /**
     * 精英本体死亡：它的镜像一起消失（5.4 复核退回建议）。直接回收，不进死亡动画、不发事件、不算击杀
     * （镜像被杀本来就不发 monsterKilled，见 damage）。调用时本体已经不在 monsters 里
     */
    private dismissMirrors(ownerId: number) {
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (this.mirrorOwner.get(m) !== ownerId) continue;
            this.director.remove(m.id);
            this.recycle(m);
            this.monsters.splice(i, 1);
        }
    }

    /**
     * 算出这个块要刷的怪（写进 this.planned，返回数量）。位置完全由种子和导航网格决定（和 1.4 之前相同的公式）；
     * 刷怪点里还没到复活时间的序号跳过（2.6），其余序号的位置不变。野外随机怪不看复活计时
     */
    /**
     * 野外随机怪不刷的地方（4.5：家园圈，设计 13 §9"家园不被怪物攻击"）。组装根注入；不设时和原来一样。
     * 只在块加载时查，不进帧循环。刷怪点（摆放的）不受影响
     */
    randomExclude: ((x: number, z: number) => boolean) | null = null;

    /**
     * 行为插件的环境（5.8）：灵视开关、白天判断、定身和拖拽主角的回调。组装根注入；
     * 不注入时插件只改怪物自己的 mods，不产生外部效果。每只怪各建一份插件（有冷却状态，不能共用）
     */
    behaviorEnv: BehaviorEnv = {};

    /**
     * 诱饵位置（5.6a 影分身，接线加）：不为 null 时，离它 DECOY_LURE_RADIUS 米内的怪把追击、攻击目标换成它。
     * 被引走的怪扑咬、冲锋、投石打的是分身，不伤主角；自爆照常按主角位置判断。为 null（默认）时和以前完全一样
     */
    lure: (() => Vec2 | null) | null = null;
    /** 影分身吸引仇恨的半径（米；组装根给 lures 报第二个分身时用） */
    readonly decoyLureRadius = DECOY_LURE_RADIUS;
    /**
     * 其他诱饵（5.6b 符文，接线加）：每帧调一次，用 add(x, z, r) 报出诱饵位置和吸引半径（双影的第二个分身、绊索陷阱「诱饵」）。
     * 离它 r 米内的怪和 lure 一样换目标、打不着主角；几个都够得着时 lure 优先，其次最近的。为 null（默认）时没有
     */
    lures: ((add: (x: number, z: number, r: number) => void) => void) | null = null;
    /** 主角现在看不见（5.6b 后跃「迷雾」：站在烟雾里）：没在追的怪不因仇恨距离开始追。为 null（默认）时看得见 */
    playerHidden: (() => boolean) | null = null;
    /** 显示隐身怪的半径（米，以主角为中心；5.6b 鹰眼「洞察」）。0 或 null = 没有 */
    revealRadius: (() => number) | null = null;
    /** lures 这一帧报的诱饵（复用，不每帧 new） */
    private readonly lureBuf: { x: number; z: number; r: number }[] = [];
    private lureN = 0;
    private readonly addLure = (x: number, z: number, r: number) => {
        let p = this.lureBuf[this.lureN];
        if (!p) { p = { x: 0, z: 0, r: 0 }; this.lureBuf.push(p); }
        p.x = x; p.z = z; p.r = r;
        this.lureN++;
    };

    /**
     * 前摇开始时被分身引走的怪（5.C 第二次复核建议 1、2）：出手时按这个记录判断打的是不是分身，
     * 分身中途消失也不会打到主角。攻击结束（brain.attack 变回 null）或回收时移出
     */
    private readonly luredWindup = new Set<Monster>();

    /** 现在是不是夜晚、是不是雷暴（5.8：水鬼只在夜晚刷、雷鸟只在雷暴刷）。不注入时按"不是"，这两种怪不刷 */
    nightNow: (() => boolean) | null = null;
    stormNow: (() => boolean) | null = null;

    private plan(cx: number, cz: number): number {
        const out = this.planned;
        out.length = 0;
        const points = this.spawns.inChunk(cx, cz);
        for (const s of points) {
            for (let i = 0; i < s.count; i++) {
                if (this.timers.blocked(s.id, i)) continue;
                // 出现条件（5.8）：水鬼只在夜晚、雷鸟只在雷暴。条件不满足时这个序号这次不刷，
                // 也不进复活计时（不是被杀，下次块加载时条件满足了照常刷）
                if (!spawnAllowed(unitDef(s.kind).spawnCondition, this.nightNow?.() === true, this.stormNow?.() === true)) continue;
                const pos = spawnPosition(s, i, this.nav);
                if (pos) out.push({ kind: s.kind, pos, home: { x: s.x, z: s.z }, wander: Math.max(2, s.radius), spawnId: s.id, slot: i,
                    elite: spawnIsElite(s, i, this.generation(s.id, i)) });
            }
        }
        if (points.some(s => s.clearRandom)) return out.length;

        const count = Math.floor(hash2(cx, cz, SEED + 777) * 3);
        for (let i = 0; i < count; i++) {
            const gx = cx * CHUNK_CELLS + Math.floor(hash2(cx * 7 + i, cz, SEED + 31) * CHUNK_CELLS);
            const gz = cz * CHUNK_CELLS + Math.floor(hash2(cx, cz * 7 + i, SEED + 37) * CHUNK_CELLS);
            const p = this.nav.nearestWalkable(gx, gz, 6);
            if (!p) continue;
            const pos = { x: (p.gx + 0.5) * CELL, z: (p.gz + 0.5) * CELL };
            if (this.randomExclude && this.randomExclude(pos.x, pos.z)) continue;
            out.push({ kind: RANDOM_KIND, pos, home: pos, wander: 14, spawnId: null, slot: -1, elite: false });
        }
        return out.length;
    }

    /**
     * 块加载时刷怪。活跃怪物已经接近上限、放不下整块时先不刷，记为推迟（设计 23 §3"远处的块先不生成"；
     * 块按近的先加载，所以推迟的是远处的块），之后有空位时在 update 里补刷。
     * 刷怪点的怪全部还在复活计时（且没有野外怪）时 n = 0，这个块什么都不刷，也不推迟（2.6）
     */
    spawnForChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        const n = this.plan(cx, cz);
        if (n === 0) return;
        if (!this.gate.admit(this.monsters.length, n)) {
            this.gate.defer(cx, cz, key, n);
            return;
        }
        for (const s of this.planned) this.spawn(s, key);
    }

    /** 回收这个块生成的怪物（按出生块，追击跑远的怪物、死亡动画中的怪物也一起回收）；推迟中的块直接取消 */
    despawnForChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        this.gate.drop(key);
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (m.originKey === key) {
                this.director.remove(m.id);
                this.forgetSummon(m);
                this.recycle(m);
                this.monsters.splice(i, 1);
            }
        }
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const m = this.dying[i];
            if (m.originKey === key) {
                this.forgetSummon(m);
                this.recycle(m);
                this.dying.splice(i, 1);
            }
        }
    }

    /**
     * 有空位时补刷一个推迟的块（离主角最近、放得下的）。推迟期间复活计时可能到了（多出几只），所以重新 plan（2.6）：
     * 一只都没有了就取消；重新算的数量放不下就更新推迟数量、这一帧不刷
     */
    private refill(player: Vec2) {
        if (this.gate.count === 0) return;
        const d = this.gate.nearest(this.monsters.length, player.x / CHUNK_SIZE, player.z / CHUNK_SIZE);
        if (!d) return;
        const n = this.plan(d.cx, d.cz);
        if (n === 0) { this.gate.drop(d.key); return; }
        if (!this.gate.admit(this.monsters.length, n)) { this.gate.defer(d.cx, d.cz, d.key, n); return; }
        this.gate.drop(d.key);
        for (const s of this.planned) this.spawn(s, d.key);
        this.refilled++;
    }

    /**
     * 读档之后（timers.loads 变了）：收回读档前已经刷出来、但存档里还在复活计时的怪（2.6）。
     * 组装根的块预热在读档之前，那时还不知道哪些刷怪点在计时。收回不发事件、不算击杀。
     * 组装根在读档后立即调用一次（不等下一帧，免得计时中的怪显示几帧，2.6 复核建议 3）；update 开头也会检查，重复调用无害
     */
    purgeAfterLoad() {
        if (this.timers.loads === this.seenLoads) return;
        this.seenLoads = this.timers.loads;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (!this.timers.blocked(m.spawnId, m.spawnSlot)) continue;
            this.director.remove(m.id);
            this.forgetSummon(m);
            this.recycle(m);
            this.monsters.splice(i, 1);
            this.purged++;
        }
    }

    /** 这只怪被哪个诱饵引走：lure 优先，其次 lures 里最近的；都够不着为 null */
    private lureFor(pos: Vec2, decoy: Vec2 | null): Vec2 | null {
        if (decoy) {
            const dx = pos.x - decoy.x, dz = pos.z - decoy.z;
            if (dx * dx + dz * dz <= DECOY_LURE_RADIUS * DECOY_LURE_RADIUS) return decoy;
        }
        let best: Vec2 | null = null, bestD = Infinity;
        for (let j = 0; j < this.lureN; j++) {
            const p = this.lureBuf[j];
            const dx = pos.x - p.x, dz = pos.z - p.z, d = dx * dx + dz * dz;
            if (d <= p.r * p.r && d < bestD) { bestD = d; best = p; }
        }
        return best;
    }

    /** 每帧更新（敌人 dt）：分配追击名额、推进怪物（ChaseDirector）、处理攻击、播死亡动画 */
    update(dt: number, player: Vec2) {
        this.purgeAfterLoad();
        this.refill(player);
        const decoy = this.lure ? this.lure() : null;
        this.lureN = 0;
        if (this.lures) this.lures(this.addLure);
        const playerHid = this.playerHidden ? this.playerHidden() : false;
        const rr = this.revealRadius ? this.revealRadius() : 0;
        for (let i = 0; i < this.monsters.length; i++) {
            const m = this.monsters[i];
            const lureAt = this.lureFor(m.pos, decoy);
            const lured = lureAt !== null;
            // 被分身引走：前摇不提醒主角（否则主角翻滚白拿完美闪避，5.C 复核 M1）
            const act = this.director.step(m, dt, lured ? lureAt! : player, this.paths, !lured, !lured && playerHid);
            // 自爆按主角真实位置算伤害（selfDestruct），被引走也照常提醒（5.C 第二次复核建议 1）。自爆的即将命中时间只看前摇，和距离、石头飞行无关
            if (lured && m.windupStarted && m.brain.attack === "explode" && this.director.onWindup) this.director.onWindup(m.brain.hitDelay(0, () => 0));
            // 前摇开始时记下打的是不是分身（5.C 第二次复核建议 1、2）：出手时分身已经消失，也按开始时算，
            // 不会出现"没提醒过、却打主角"的扑咬、投石、冲锋。前摇中途才被引走的，出手时打分身
            if (m.windupStarted) { if (lured) this.luredWindup.add(m); else this.luredWindup.delete(m); }
            const onDecoy = lured || this.luredWindup.has(m);
            if (m.brain.attack === null) this.luredWindup.delete(m);   // 攻击结束（冲锋要等冲刺完）
            if (onDecoy && (act === "biteHit" || act === "chargeHit")) { /* 打在分身上 */ }
            else if (onDecoy && act === "throw") { const t = m.takeTelegraph(); if (t) t.release(); }   // 不扔石头，预警圈收起
            else if (act === "biteHit") this.bite(m);
            else if (act === "throw") this.throwRock(m, player);
            else if (act === "chargeHit") this.chargeHit(m);
            else if (act === "explode") { this.selfDestruct(m, player); i--; continue; }   // 从 monsters 里移走了
            // 词缀周期效果（5.4）：单独判断，不挂在攻击的 else 上，否则精英出手那一帧少计一帧（5.A 第二次复核建议）。
            // 普通怪不在 elites_ 里，直接跳过，行为和以前完全一样。被打死的怪 damage 已经移出 monsters，这里不会碰到
            if (m.elite && !m.dead) this.tickAffixes(m, dt, player);
            // 鹰眼「洞察」（5.6b）：主角 rr 米内的隐身怪显示出来（画出来、能自动瞄准、小地图画）。只改 hidden，潜伏怪不因此惊醒；插件每帧重写 hidden，洞察结束后照常隐身
            if (rr > 0 && !m.dead && m.mods.hidden) { const hx = m.pos.x - player.x, hz = m.pos.z - player.z; if (hx * hx + hz * hz <= rr * rr) m.mods.hidden = false; }
            // 隐身（5.8 潜伏、白天幽灵；批次 B 复核退回 4）：藏着时不画。只在变化时改 active
            if (!m.dead) { const vis = !m.mods.hidden; if (m.node.active !== vis) m.node.active = vis; }
        }
        this.tickClouds(dt, player);
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const m = this.dying[i];
            if (m.updateDeath(dt)) {
                this.recycle(m);
                this.dying.splice(i, 1);
            }
        }
    }

    /**
     * 怪物攻击倍数（任务 4.1，设计 07 §3.2"夜晚普通怪攻击 +15%"）：组装根设为 DayNight.monsterAtkMul，按怪物档次现读。
     * 为 null 时倍数 1（和 4.1 之前一样）。乘在技能倍率上（等价于攻击 × 倍数），扑咬、冲锋、自爆、投石都经过 attackDamage
     */
    monsterAtkMul: ((tier: MonsterTier | undefined) => number) | null = null;

    /**
     * 怪物仇恨距离倍数（任务 4.2，设计 07 §4.1"雾：怪物仇恨距离 ×0.6"）：组装根设为 WeatherState.aggroMul，每帧现读。
     * 为 null 或 1 时和 4.2 之前完全一样。只缩"主角进入多远开始追"，已经在追、被打过的怪照常（放弃距离 leash 不变）
     */
    get aggroMul(): (() => number) | null { return this.director.aggroMul; }
    set aggroMul(f: (() => number) | null) { this.director.aggroMul = f; }

    /** 怪物打主角的伤害（设计 02 §4，怪打玩家）。随机数用于暴击和 ±5% 浮动（实现计划 §3.1 第 1 条允许） */
    attackDamage(m: Monster): number {
        // 词缀攻击倍数（5.4，狂暴）：普通怪 mods.atkMul 是默认 1，行为和以前完全一样。
        // mods 缺省时按 1（兼容只传 stats 的调用方）
        const affixMul = m.mods ? m.mods.atkMul : 1;
        const mul = (this.monsterAtkMul ? this.monsterAtkMul(m.stats.tier) : 1) * affixMul;
        if (mul === 1) return calc({ attacker: m.stats, defender: this.defender, side: "monsterHitsPlayer", rand: this.attackRand }).amount;
        return calc({ attacker: m.stats, defender: this.defender, side: "monsterHitsPlayer", rand: this.attackRand, skillMul: mul }).amount;
    }
    /**
     * 怪物打主角时暴击和 ±5% 浮动用的随机数源（实现计划 §3.1 第 1 条允许伤害浮动用 Math.random）。
     * 测试可以换成固定值，断言具体伤害
     */
    attackRand: () => number = Math.random;

    /**
     * 这只怪攻击携带的元素（5.4，设计 09 §4"元素护体：攻击带该元素"）：有元素护体词缀时是 mods.elementImmune，否则 undefined。
     * 扑咬、冲锋、自爆、投石都经过这里。只报告元素，不改伤害数值：
     * 元素系数（元素精通、抗性）在 Damage.calc 里，要生效得改主角受击路径（CombatRules.takeHit 只收数值，写入范围外），
     * 见 docs/进度/5.4.md 的已知问题
     */
    attackElement(m: Monster): string | undefined {
        const el = m.mods ? m.mods.elementImmune : "";
        return el !== "" ? el : undefined;
    }

    private bite(m: Monster) {
        this.bites++;
        if (this.hurtPlayer) this.hurtPlayer(this.attackDamage(m), m.pos);
    }

    /** 冲锋撞中主角（3.15）：和扑咬一样按怪物攻击算伤害，走 hurtPlayer（翻滚无敌由接收方判断） */
    private chargeHit(m: Monster) {
        this.charges++;
        if (this.hurtPlayer) this.hurtPlayer(this.attackDamage(m), m.pos);
    }

    /**
     * 自爆（3.15）：前摇结束时主角中心在 EXPLODE_RADIUS 内就受伤（伤害按怪物攻击，枫叶精攻击倍数 2.0），然后怪物死亡（播死亡动画）。
     * 不发 monsterKilled（没有经验、掉落、任务计数，不算 kills）：不是主角打死的，设计 09 §2 的应对是"远处击杀"，
     * 让它炸到自己身上还给奖励会鼓励贴脸；首领召唤的枫叶精自爆也不发（3.6，BossController）。
     * 刷怪点的照常进复活计时（否则块重新加载马上又刷出来），刷出次数 +1
     */
    private selfDestruct(m: Monster, player: Vec2) {
        this.explosions++;
        const dx = player.x - m.pos.x, dz = player.z - m.pos.z;
        if (dx * dx + dz * dz <= EXPLODE_RADIUS * EXPLODE_RADIUS && this.hurtPlayer) this.hurtPlayer(this.attackDamage(m), m.pos);
        const i = this.monsters.indexOf(m);
        if (i >= 0) this.monsters.splice(i, 1);
        this.director.remove(m.id);
        m.die(null);
        this.dying.push(m);
        // 和被打死的路径一致（5.A 第二次复核新问题 2）：召唤物自爆释放召唤名额，不进复活计时；
        // 本体自爆时它的镜像一起消失。自爆不留毒云：毒云是"被击杀后"的词缀（设计 09 §4 应对"击杀后后退"），
        // 自爆是怪物主动攻击，伤害已在爆炸里结算
        if (this.summons.has(m)) { this.forgetSummon(m); return; }
        this.markKilled(m);
        this.dismissMirrors(m.id);
    }

    private throwRock(m: Monster, player: Vec2) {
        const tele = m.takeTelegraph();
        if (this.rocks) {
            const t = this.tmpTarget;
            t.x = player.x; t.z = player.z;
            this.rocks.throw(m.pos.x, m.throwY, m.pos.z, t.x, groundY(t.x, t.z) + ROCK_AIM_HEIGHT, t.z, this.attackDamage(m), tele);
            return;
        }
        // 接线前的兼容：旧回调不认识预警圈，出手时收起
        if (tele) tele.release();
        if (this.onThrow) this.onThrow(m);
    }

    /**
     * 对怪物造成伤害（TargetSource.damage）。hit 是 1.5 之后的命中详情（暴击、满蓄、方向），填进事件给 1.3 的命中反馈。
     * 打死则开始死亡动画、从 monsters 移到 dying。刷怪点的怪记入复活计时（2.6，5 分钟内块重新加载也不刷）；
     * 野外随机怪在它出生的块重新加载时会再刷出来
     */
    damage(m: Monster, amount: number, hit?: HitInfo) {
        if (m.dead) return;
        // 只给箭的目标（4.3，矿脉）：转给它自己，不扣血、不发事件
        if (this.arrowOnly.length > 0) {
            const a = this.arrowOnly.indexOf(m as unknown as ArrowOnlyTarget);
            if (a >= 0) { this.arrowOnly[a].onArrowHit(amount, hit); return; }
        }
        // 外部目标（3.6）：原样转给注册方，这里不扣血、不发事件
        const ext = this.externalOf(m);
        if (ext) { ext.onDamage(amount, hit); return; }
        const crit = hit ? hit.crit : false, heavy = hit ? hit.heavy : false, charged = hit ? hit.charged : false;
        const dir = hit && hit.dir ? { x: hit.dir.x, z: hit.dir.z } : undefined;
        // 元素字段（3.4，批次 A 接线）：HitInfo 原样转进事件，给命中反馈的风击退和伤害数字颜色
        const element = hit ? hit.element : undefined, elementStacks = hit ? hit.elementStacks : undefined;
        // 元素护体（5.4，设计 09 §4"免疫该元素"）：这一下的元素被免疫就整下打空，不扣血、不发事件。
        // 普通怪 elementImmune 是空串，elementPassesImmunity 恒为 true，行为和以前完全一样。
        // 被免疫的命中也不叠元素层：Status.wrap 在调 onHit 前读 elementImmune（5.4 复核退回 16，见下面的方法）
        if (!elementPassesImmunity(m.mods, element)) return;
        // 护盾（5.4，设计 09 §4）：先扣护盾，雷伤对护盾 ×2。普通怪 shield 是 0，absorbShield 原样返回
        const dealt = absorbShield(m.mods, amount, element);
        // 0 伤害的命中不算"被护盾全挡"（5.4 复核退回建议）：只有本来有伤害、被护盾减到 0 才发 dmg 记 0 的 monsterHit
        if (amount > 0 && dealt <= 0) {
            // 全被护盾挡住：算命中（发 monsterHit，dmg 记 0），不扣生命
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: 0, crit, heavy, charged, id: m.id, dir, element, elementStacks, elite: m.elite });
            return;
        }
        if (!m.hurt(dealt)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: dealt, crit, heavy, charged, id: m.id, dir, element, elementStacks, elite: m.elite });
            return;
        }
        const i = this.monsters.indexOf(m);
        if (i >= 0) this.monsters.splice(i, 1);
        this.director.remove(m.id);
        if (!m.node.active) m.node.active = true;   // 隐身中被打死：死亡动画要看得见
        m.die(dir);
        this.dying.push(m);
        // 毒孢子（5.8）：die 调了插件的 onDeath，区域在 lastSpore 里
        this.leaveSpore(m);
        // 召唤物和镜像（5.4 复核退回 14）：死亡照常进死亡动画并回收，但不发 monsterKilled
        // （没有经验、掉落、任务计数），也不进复活计时、不算 kills；死了就从本体的名册里去掉，腾出名额（退回 13）。
        // 普通怪的致命一击只发 monsterKilled（命中反馈、伤害数字也听它），召唤物不发，
        // 所以这里补发一次 monsterHit，让致命一击照样有闪白、击退和伤害数字
        if (this.summons.has(m)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: dealt, crit, heavy, charged, id: m.id, dir, element, elementStacks, elite: m.elite });
            this.forgetSummon(m);
            return;
        }
        this.kills++;
        this.markKilled(m);
        // 毒云（5.4，设计 09 §4"死后留下 8 秒毒云"）：按这只精英一次攻击的伤害留一个区域，没有场景特效（见集成说明）
        this.leaveCloud(m);
        // 本体死亡时它的镜像一起消失（5.4 复核退回建议）：直接回收，不发事件
        this.dismissMirrors(m.id);
        events.emit("monsterKilled", {
            kind: m.kind, spawnId: m.spawnId, pos: { x: m.pos.x, z: m.pos.z },
            level: m.stats.level, elite: m.elite, dmg: amount, crit, heavy, charged, id: m.id, dir, element, elementStacks,
        });
    }

    /** 召唤物离开场上（被杀、块卸载）：从本体的存活名册里去掉，腾出 SUMMON_MAX_ALIVE 的名额 */
    private forgetSummon(m: Monster) {
        this.summonByOwner.forEach(list => {
            const i = list.indexOf(m);
            if (i >= 0) list.splice(i, 1);
        });
    }
    /**
     * 这只怪免疫的元素 id（5.4 复核退回 16）：给 Status.wrap 用，被免疫的命中不叠元素层、不点燃。
     * 没有免疫时返回空串。Game.ts 把 monsters 交给 status.wrap 时读这个方法（见 docs/进度/5.4.md 集成说明）
     */
    elementImmune(m: Monster): string {
        return m.mods ? m.mods.elementImmune : "";
    }

    /** 1.3 的 HitFeedback.findReactor：按事件的 id 找活着的怪物；没有 id、找不到或已死时返回 null */
    reactorFor(e: { id?: number }): HitReactor | null {
        if (typeof e.id !== "number") return null;
        for (const m of this.monsters) if (m.id === e.id) return m.dead ? null : m;
        for (const x of this.externals) if (x.target.id === e.id) return x.target.dead ? null : x.reactor;
        return null;
    }

    /** 离 pos 最近、且在 range 米以内的怪物（只算活着的；含外部目标，3.6） */
    nearest(pos: Vec2, range: number): Monster | null {
        let best: Monster | null = null, bestD = range * range;
        for (const m of this.monsters) {
            if (m.behavior && !canBeHit(m.behavior, m)) continue;   // 飞行怪平时不进自动瞄准（5.8）
            if (m.mods.hidden) continue;   // 隐身的不自动瞄准（批次 B 复核退回 4）；箭照样能打中，潜伏怪挨打会现身
            const d = (m.pos.x - pos.x) ** 2 + (m.pos.z - pos.z) ** 2;
            if (d <= bestD) { bestD = d; best = m; }
        }
        for (const x of this.externals) {
            const m = x.target;
            if (m.dead) continue;
            const d = (m.pos.x - pos.x) ** 2 + (m.pos.z - pos.z) ** 2;
            if (d <= bestD) { bestD = d; best = m; }
        }
        return best;
    }

    /**
     * 注册一个外部目标（任务 3.6，计划修订 #97 ②）：箭能追踪和射中它、元素状态能给它叠层（两者都读 targets、调 damage），
     * 命中反馈能按 id 找到它（reactorFor），自动瞄准能选中它（nearest）。它不参与刷怪、追击名额、复活计时，
     * 也不由这里的 update 驱动；被打中时这里只把伤害转给 onDamage。
     * target.id 不能和这里分配的编号重复（这里从 1 开始自增，注册方用很大的编号，见 data/Bosses 的 BOSS_ID_BASE）。
     * 返回注销函数（目标死亡动画播完、回收时调用）。同一个 target 重复注册时只更新回调
     */
    registerTarget(target: Monster, onDamage: (amount: number, hit?: HitInfo) => void, reactor?: HitReactor): () => void {
        let x = this.externalOf(target);
        if (x) { x.onDamage = onDamage; x.reactor = reactor ?? target; }
        else { x = { target, onDamage, reactor: reactor ?? target }; this.externals.push(x); }
        const entry = x;
        return () => {
            const i = this.externals.indexOf(entry);
            if (i >= 0) this.externals.splice(i, 1);
        };
    }

    /**
     * 注册一个只给箭的目标（任务 4.3，矿脉）：箭能追踪和射中它（targets），**自动瞄准不选它**（nearest 不看），
     * 没有命中反馈（reactorFor 不看）。被打中时（箭、燃烧、反应）只调 t.onArrowHit。重复注册忽略。
     * t.id 不能和怪物、首领的编号重复（矿脉从 2^29 开始，见 game/world/Resources 的 ORE_ID_BASE）
     */
    addArrowTarget(t: ArrowOnlyTarget) {
        if (this.arrowOnly.indexOf(t) < 0) this.arrowOnly.push(t);
    }

    /** 注销只给箭的目标；没注册过时什么都不做 */
    removeArrowTarget(t: ArrowOnlyTarget) {
        const i = this.arrowOnly.indexOf(t);
        if (i >= 0) this.arrowOnly.splice(i, 1);
    }

    /** 只给箭的目标的数量（DEBUG、测试） */
    get arrowTargetCount(): number { return this.arrowOnly.length; }

    /** 外部目标的数量（DEBUG、测试） */
    get externalCount(): number { return this.externals.length; }

    private externalOf(m: Monster): ExternalTarget | null {
        for (const x of this.externals) if (x.target === m) return x;
        return null;
    }

    /** 正在追击主角的怪物数（拿到追击名额的） */
    get chasingCount() { return this.director.slots.count; }

    /** 地面预警圈的数量（DEBUG） */
    get telegraphCount() { return this.telegraphs.count; }

    /**
     * TargetSource：箭的命中判定遍历的目标。没有外部目标时就是当前活着的怪物（同一个数组，顺序不变）；
     * 有外部目标时（3.6，首领战期间）是 monsters 加上外部目标的合并数组：每次读时原地重建（几十项的复制，不 new），
     * 所以读到的数组只在这一次遍历里有效，遍历中不要再读 targets
     */
    get targets(): readonly Monster[] {
        const out = this.combined;
        out.length = 0;
        for (const m of this.monsters) {
            // 飞行怪平时打不着、俯冲时能打（5.8）。隐身不在这里挡：潜伏怪挨打要现身，挡掉就永远打不醒
            if (m.behavior && !canBeHit(m.behavior, m)) continue;
            out.push(m);
        }
        if (this.externals.length === 0 && this.arrowOnly.length === 0 && out.length === this.monsters.length) return this.monsters;
        for (const x of this.externals) out.push(x.target);
        // 4.3：只给箭的目标排在最后。读 targets 的地方（箭、元素状态、瞄准的速度估算）只用 ArrowTarget / StatusTarget 的字段
        for (const a of this.arrowOnly) out.push(a as unknown as Monster);
        return out;
    }

    /** 推迟刷怪的块数（DEBUG） */
    get deferredChunks() { return this.gate.count; }

    private describeModels(): string {
        let active = 0, free = 0;
        this.models.forEach(p => { active += p.active; free += p.freeCount; });
        return `${active}/${active + free}`;
    }

    /**
     * 组装根销毁时调用：注销 DEBUG 读数；回收全部怪物（活的和死亡动画中的），销毁模型池里的全部节点、
     * 预警圈池、每种怪物的材质（1.4 复核建议 3）。所有怪物共用的网格和闪白材质（Monster.ts 的模块级 shared）不销毁，
     * 重建 MonsterManager 时继续用
     */
    destroy() {
        this.unregister();
        for (const m of this.monsters) this.recycle(m);
        for (const m of this.dying) this.recycle(m);
        this.monsters.length = 0;
        this.dying.length = 0;
        this.elites_.clear();
        this.summons.clear();
        this.summonByOwner.clear();
        this.mirrorOwner.clear();
        this.clouds.length = 0;
        this.director.clear();
        this.gate.clear();
        this.models.forEach(pool => {
            const free: MonsterModel[] = [];
            while (pool.freeCount > 0) free.push(pool.get());
            for (const m of free) m.root.destroy(true);
        });
        this.models.clear();
        this.telegraphs.destroy();
        this.mats.forEach(m => {
            m.idle.lock = false; m.idle.destroy();
            m.chase.lock = false; m.chase.destroy();
        });
        this.mats.clear();
    }
}
