/**
 * 怪物随块生成/回收、伤害和击杀、攻击主角、同时追击上限（由 0.2 从 world/Actors.ts 拆出，1.4 战斗化）。
 * 实现 world/Targets.ts 的 TargetSource，world/Projectiles.ts 的 ArrowManager 只通过这个接口找目标和造成伤害。
 *
 * 任务 1.4：
 * - 生命按 monsterStats(def, STAGE1_MONSTER_LEVEL) 计算；每只怪有自增编号 id
 * - 怪物打主角的伤害走 Damage.calc（monsterHitsPlayer），扑咬由 hurtPlayer 回调扣血，投石把伤害交给石头
 * - 打死后先播 0.6 秒死亡动画（dying 列表），再回收；死亡中的怪不在 targets 里
 * - 同时追击主角最多 MAX_CHASERS 只（ChaseSlots），其余在出生点附近闲逛排队
 * - reactorFor(e)：给 1.3 的 HitFeedback.findReactor 用
 * 用敌人 dt（实现计划 §3.1 第 11 条），由 Game.ts 传入。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { MAX_CHASERS, ROCK_AIM_HEIGHT } from "../../data/Monsters";
import { RANDOM_KIND, STAGE1_MONSTER_LEVEL, unitDef } from "../../data/Units";
import { hash2 } from "../../world/Noise";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { SpawnRegistry, spawnPosition } from "../../world/Spawns";
import { HitInfo, TargetSource } from "../../world/Targets";
import { Telegraph, TelegraphPool } from "../../world/Telegraph";
import { CELL, CHUNK_CELLS, SEED, chunkKey } from "../../world/WorldConfig";
import { groundY } from "../../world/WorldGen";
import { calc } from "../combat/Damage";
import type { HitReactor } from "../combat/HitFeedback";
import { Stats, monsterStats, playerStats } from "../combat/Stats";
import { Monster, makeMat } from "./Monster";
import { ChaseSlots } from "./MonsterBrain";

/**
 * 扔石头的接收方（world/Projectiles 的 RockManager 结构上满足）。
 * dmg 是砸中主角的伤害，tele 是落点预警圈（交给对方，石头碎掉时由对方归还）
 */
export interface RockThrower {
    throw(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, dmg: number, tele: Telegraph | null): void;
}

/** 怪物阶段 1 都不是精英（精英在任务 3.x） */
const STAGE1_ELITE = false;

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
    private slots = new ChaseSlots(MAX_CHASERS);
    private telegraphs: TelegraphPool;
    private unregister: () => void;

    /**
     * 主角的属性（怪物打主角时的防御方）。默认 1 级标准装；主角升级时由组装根更新（集成说明）。
     * 只在命中时读，不每帧算
     */
    defender: Readonly<Stats> = playerStats(1);
    /** 扑咬咬中主角时调用，dmg 是 Damage.calc 算好的伤害（组装根接到 Player.hurt）。from 是怪物位置的活引用，接收方要保存时先复制 */
    hurtPlayer: ((dmg: number, from: Vec2) => void) | null = null;
    /**
     * 怪物开始攻击前摇时调用，timeToHit 是距离命中的秒数：扑咬和投石现在都只算前摇时长，投石的飞行时间还没加（计划修订 #62，任务 1.10）。
     * 组装根接到主角的 incomingHit（极限闪避，设计 01 §5；批次 B 接线）
     */
    onWindup: ((timeToHit: number) => void) | null = null;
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
    private tmpTarget: Vec2 = { x: 0, z: 0 };

    constructor(private scene: Laya.Scene3D, private nav: NavGrid, private paths: PathService,
        private spawns: SpawnRegistry) {
        this.telegraphs = new TelegraphPool(scene);
        this.unregister = registerReadout("怪物战斗", () =>
            `追击 ${this.slots.count}/${MAX_CHASERS} 排队 ${this.slots.waiting} 死亡中 ${this.dying.length} ` +
            `扑咬命中 ${this.bites} 预警圈 ${this.telegraphs.describe()}`);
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

    private spawn(kind: string, pos: Vec2, home: Vec2, wanderRadius: number, originKey: number) {
        const m = this.matsFor(kind);
        const def = unitDef(kind);
        const stats = monsterStats(def, STAGE1_MONSTER_LEVEL);
        this.monsters.push(new Monster(this.scene, pos, this.nav, kind, def, m.idle, m.chase, home, wanderRadius, originKey,
            this.nextId++, stats, this.telegraphs));
    }

    spawnForChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        const points = this.spawns.inChunk(cx, cz);
        for (const s of points) {
            for (let i = 0; i < s.count; i++) {
                const pos = spawnPosition(s, i, this.nav);
                if (pos) this.spawn(s.kind, pos, { x: s.x, z: s.z }, Math.max(2, s.radius), key);
            }
        }
        if (points.some(s => s.clearRandom)) return;

        const count = Math.floor(hash2(cx, cz, SEED + 777) * 3);
        for (let i = 0; i < count; i++) {
            const gx = cx * CHUNK_CELLS + Math.floor(hash2(cx * 7 + i, cz, SEED + 31) * CHUNK_CELLS);
            const gz = cz * CHUNK_CELLS + Math.floor(hash2(cx, cz * 7 + i, SEED + 37) * CHUNK_CELLS);
            const p = this.nav.nearestWalkable(gx, gz, 6);
            if (!p) continue;
            const pos = { x: (p.gx + 0.5) * CELL, z: (p.gz + 0.5) * CELL };
            this.spawn(RANDOM_KIND, pos, pos, 14, key);
        }
    }

    /** 回收这个块生成的怪物（按出生块，追击跑远的怪物、死亡动画中的怪物也一起回收） */
    despawnForChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (m.originKey === key) {
                this.slots.release(m.id);
                m.destroy();
                this.monsters.splice(i, 1);
            }
        }
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const m = this.dying[i];
            if (m.originKey === key) {
                m.destroy();
                this.dying.splice(i, 1);
            }
        }
    }

    /** 每帧更新（敌人 dt）：分配追击名额、推进怪物、处理攻击、播死亡动画 */
    update(dt: number, player: Vec2) {
        for (const m of this.monsters) {
            const dx = player.x - m.pos.x, dz = player.z - m.pos.z;
            const dist = Math.sqrt(dx * dx + dz * dz);
            let granted = false;
            if (m.brain.wantsChase(dist)) granted = this.slots.want(m.id);
            else this.slots.release(m.id);
            const act = m.update(dt, player, dist, this.paths, granted);
            if (m.windupStarted && this.onWindup) this.onWindup(m.brain.windupTime);
            if (act === "biteHit") this.bite(m);
            else if (act === "throw") this.throwRock(m, player);
        }
        for (let i = this.dying.length - 1; i >= 0; i--) {
            const m = this.dying[i];
            if (m.updateDeath(dt)) {
                m.destroy();
                this.dying.splice(i, 1);
            }
        }
    }

    /** 怪物打主角的伤害（设计 02 §4，怪打玩家）。随机数用于暴击和 ±5% 浮动（实现计划 §3.1 第 1 条允许） */
    attackDamage(m: Monster): number {
        return calc({ attacker: m.stats, defender: this.defender, side: "monsterHitsPlayer", rand: Math.random }).amount;
    }

    private bite(m: Monster) {
        this.bites++;
        if (this.hurtPlayer) this.hurtPlayer(this.attackDamage(m), m.pos);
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
     * 打死则开始死亡动画、从 monsters 移到 dying（打死的怪物在它出生的块重新加载时会再刷出来）
     */
    damage(m: Monster, amount: number, hit?: HitInfo) {
        if (m.dead) return;
        const crit = hit ? hit.crit : false, heavy = hit ? hit.heavy : false, charged = hit ? hit.charged : false;
        const dir = hit && hit.dir ? { x: hit.dir.x, z: hit.dir.z } : undefined;
        if (!m.hurt(amount)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: amount, crit, heavy, charged, id: m.id, dir });
            return;
        }
        const i = this.monsters.indexOf(m);
        if (i >= 0) this.monsters.splice(i, 1);
        this.slots.release(m.id);
        m.die(dir);
        this.dying.push(m);
        this.kills++;
        // spawnId：Monster 目前不记录来自哪个刷怪点，暂时一律为 null（见 docs/进度/0.3.md 已知问题）
        events.emit("monsterKilled", {
            kind: m.kind, spawnId: null, pos: { x: m.pos.x, z: m.pos.z },
            level: m.stats.level, elite: STAGE1_ELITE, dmg: amount, crit, heavy, charged, id: m.id, dir,
        });
    }

    /** 1.3 的 HitFeedback.findReactor：按事件的 id 找活着的怪物；没有 id、找不到或已死时返回 null */
    reactorFor(e: { id?: number }): HitReactor | null {
        if (typeof e.id !== "number") return null;
        for (const m of this.monsters) if (m.id === e.id) return m.dead ? null : m;
        return null;
    }

    /** 离 pos 最近、且在 range 米以内的怪物（只算活着的） */
    nearest(pos: Vec2, range: number): Monster | null {
        let best: Monster | null = null, bestD = range * range;
        for (const m of this.monsters) {
            const d = (m.pos.x - pos.x) ** 2 + (m.pos.z - pos.z) ** 2;
            if (d <= bestD) { bestD = d; best = m; }
        }
        return best;
    }

    /** 正在追击主角的怪物数（拿到追击名额的） */
    get chasingCount() { return this.slots.count; }

    /** 地面预警圈的数量（DEBUG） */
    get telegraphCount() { return this.telegraphs.count; }

    /** TargetSource：箭的命中判定遍历的目标，就是当前活着的怪物（同一个数组，顺序不变） */
    get targets(): readonly Monster[] { return this.monsters; }

    /** 注销 DEBUG 读数（组装根销毁时调用） */
    destroy() {
        this.unregister();
    }
}
