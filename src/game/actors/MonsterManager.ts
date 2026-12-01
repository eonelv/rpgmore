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
import { RANDOM_KIND, STAGE1_MONSTER_LEVEL, unitDef } from "../../data/Units";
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
import { ChunkSpawnGate } from "./MonsterBrain";
import { ChaseDirector, MonsterPlayerState } from "./MonsterControl";
import { SpawnTimers } from "./SpawnTimers";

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

/**
 * 怪物随块生成/回收：
 * - 场景里摆放的刷怪点（SpawnPoint 组件）：中心所在的块加载时生成
 * - 野外随机怪：每个块按种子确定生成 0~2 只（刷怪点可以关掉所在块的随机怪）
 */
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
        this.monsters.push(new Monster(model, p.pos, this.nav, kind, def, m.idle, m.chase, p.home, p.wander, originKey,
            this.nextId++, stats, this.telegraphs, p.spawnId, p.slot, p.elite));
        if (p.elite) this.elites++;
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

    private plan(cx: number, cz: number): number {
        const out = this.planned;
        out.length = 0;
        const points = this.spawns.inChunk(cx, cz);
        for (const s of points) {
            for (let i = 0; i < s.count; i++) {
                if (this.timers.blocked(s.id, i)) continue;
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
                this.recycle(m);
                this.monsters.splice(i, 1);
            }
        }
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const m = this.dying[i];
            if (m.originKey === key) {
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
            this.recycle(m);
            this.monsters.splice(i, 1);
            this.purged++;
        }
    }

    /** 每帧更新（敌人 dt）：分配追击名额、推进怪物（ChaseDirector）、处理攻击、播死亡动画 */
    update(dt: number, player: Vec2) {
        this.purgeAfterLoad();
        this.refill(player);
        for (let i = 0; i < this.monsters.length; i++) {
            const m = this.monsters[i];
            const act = this.director.step(m, dt, player, this.paths);
            if (act === "biteHit") this.bite(m);
            else if (act === "throw") this.throwRock(m, player);
            else if (act === "chargeHit") this.chargeHit(m);
            else if (act === "explode") { this.selfDestruct(m, player); i--; }   // 从 monsters 里移走了
        }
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
        const mul = this.monsterAtkMul ? this.monsterAtkMul(m.stats.tier) : 1;
        if (mul === 1) return calc({ attacker: m.stats, defender: this.defender, side: "monsterHitsPlayer", rand: Math.random }).amount;
        return calc({ attacker: m.stats, defender: this.defender, side: "monsterHitsPlayer", rand: Math.random, skillMul: mul }).amount;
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
        this.markKilled(m);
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
        if (!m.hurt(amount)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: amount, crit, heavy, charged, id: m.id, dir, element, elementStacks, elite: m.elite });
            return;
        }
        const i = this.monsters.indexOf(m);
        if (i >= 0) this.monsters.splice(i, 1);
        this.director.remove(m.id);
        m.die(dir);
        this.dying.push(m);
        this.kills++;
        this.markKilled(m);
        events.emit("monsterKilled", {
            kind: m.kind, spawnId: m.spawnId, pos: { x: m.pos.x, z: m.pos.z },
            level: m.stats.level, elite: m.elite, dmg: amount, crit, heavy, charged, id: m.id, dir, element, elementStacks,
        });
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
        if (this.externals.length === 0 && this.arrowOnly.length === 0) return this.monsters;
        const out = this.combined;
        out.length = 0;
        for (const m of this.monsters) out.push(m);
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
