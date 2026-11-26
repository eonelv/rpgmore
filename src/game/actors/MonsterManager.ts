/**
 * 怪物随块生成/回收、伤害和击杀计数（由 0.2 从 world/Actors.ts 拆出）。
 * 实现 world/Targets.ts 的 TargetSource，world/Projectiles.ts 的 ArrowManager 只通过这个接口找目标和造成伤害。
 */
import { events } from "../../core/GameEvents";
import { hash2 } from "../../world/Noise";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { SpawnRegistry, spawnPosition } from "../../world/Spawns";
import { TargetSource } from "../../world/Targets";
import { RANDOM_KIND, unitDef } from "../../world/UnitDefs";
import { CELL, CHUNK_CELLS, SEED, chunkKey } from "../../world/WorldConfig";
import { Monster, makeMat } from "./Monster";

/**
 * 怪物随块生成/回收：
 * - 场景里摆放的刷怪点（SpawnPoint 组件）：中心所在的块加载时生成
 * - 野外随机怪：每个块按种子确定生成 0~2 只（刷怪点可以关掉所在块的随机怪）
 */
export class MonsterManager implements TargetSource {
    readonly monsters: Monster[] = [];
    private mats = new Map<string, { idle: Laya.Material; chase: Laya.Material }>();

    constructor(private scene: Laya.Scene3D, private nav: NavGrid, private paths: PathService,
        private spawns: SpawnRegistry) { }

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
        this.monsters.push(new Monster(this.scene, pos, this.nav, kind, unitDef(kind), m.idle, m.chase, home, wanderRadius, originKey));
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

    /** 回收这个块生成的怪物（按出生块，追击跑远的怪物也一起回收） */
    despawnForChunk(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (m.originKey === key) {
                m.destroy();
                this.monsters.splice(i, 1);
            }
        }
    }

    /** 怪物扔出石头时调用：from 是怪物，石头落向扔出时玩家的位置 */
    onThrow: ((m: Monster) => void) | null = null;

    update(dt: number, player: Vec2) {
        for (const m of this.monsters) if (m.update(dt, player, this.paths)) this.onThrow?.(m);
    }

    /** 已击杀的怪物数 */
    kills = 0;

    /** 对怪物造成伤害，打死则移除。（打死的怪物在它出生的块重新加载时会再刷出来） */
    damage(m: Monster, amount: number) {
        if (m.dead) return;
        if (!m.hurt(amount)) {
            events.emit("monsterHit", { kind: m.kind, pos: { x: m.pos.x, z: m.pos.z }, dmg: amount });
            return;
        }
        const i = this.monsters.indexOf(m);
        if (i >= 0) this.monsters.splice(i, 1);
        m.destroy();
        this.kills++;
        // spawnId：Monster 目前不记录来自哪个刷怪点，暂时一律为 null（见 docs/进度/0.3.md 已知问题）
        events.emit("monsterKilled", { kind: m.kind, spawnId: null, pos: { x: m.pos.x, z: m.pos.z } });
    }

    /** 离 pos 最近、且在 range 米以内的怪物 */
    nearest(pos: Vec2, range: number): Monster | null {
        let best: Monster | null = null, bestD = range * range;
        for (const m of this.monsters) {
            const d = (m.pos.x - pos.x) ** 2 + (m.pos.z - pos.z) ** 2;
            if (d <= bestD) { bestD = d; best = m; }
        }
        return best;
    }

    get chasingCount() { return this.monsters.filter(m => m.state === "chase").length; }

    /** TargetSource：箭的命中判定遍历的目标，就是当前所有怪物（同一个数组，顺序不变） */
    get targets(): readonly Monster[] { return this.monsters; }
}
