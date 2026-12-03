/**
 * 古藤之母的机制（任务 5.9，设计 09 §5.2"不动；藤蔓抓人（翻滚挣脱）；召唤藤蔓墙切割场地，用火箭烧开；雾中有雾狼"，
 * 08 §7 迷雾林千年树）。数值在 data/Bosses 的 VINE_MOTHER。
 *
 * - 不动：本体种类速度是 0（data），这里不用管
 * - 藤蔓缠身（grab）：主角位置画圈，结算时圈里受伤并被定身 rootTime 秒（BossEnv.rootPlayer → Player.root，翻滚成功挣脱）。
 *   被抓着期间每 squeezeTick 秒绞一下（squeezeMul）；BossEnv.playerRooted 变 false（挣脱了）就不再绞
 * - 藤蔓墙（vineWall）：从巢穴中心往外 count 道墙（第 1 道垂直于中心到主角的方向，其余均匀转开），每道画一串圈；
 *   结算时圈里受伤，墙经过的格子经 BossEnv.raiseVineWall 变成藤蔓墙（火箭能烧开，3.2 的 CellActions），wallTime 秒后收回。
 *   主角身边 clearRadius 米的格子不长墙
 * - 召唤雾狼用 3.6 的 summon（data 里的 vm_wolves），这里不管
 */
import { BOSS_LAIR_RADIUS_MAX, BossDef, BossSkillDef } from "../../../data/Bosses";
import type { Vec2 } from "../../../core/Types";
import { CELL } from "../../../world/WorldConfig";
import {
    BossMechanic, CellRef, MECH_EPS, MechHost, MechanicBase, inAnyCircle, lineCircles, maxCount, vecs, wallCells,
} from "./BossMechanic";

/** 一道已经长出来的墙 */
interface Wall {
    cells: CellRef[];
    /** 还剩多久收回（秒） */
    left: number;
}

export class VineMother extends MechanicBase implements BossMechanic {
    /** 被抓着还剩多久（秒）；0 = 没被抓 */
    squeezeLeft = 0;
    /** 绞杀次数（测试、DEBUG） */
    squeezes = 0;
    /** 场上的墙 */
    readonly walls: Wall[] = [];
    /** 藤蔓墙的预警圈心（预分配：最多 count 道 × 每道最多 perWall 个） */
    readonly wallTele: Vec2[];
    wallTeleCount = 0;
    /** 抓人圈心 */
    readonly grabAt: Vec2 = { x: 0, z: 0 };

    private squeezeT = 0;
    private grabSkill: BossSkillDef | null = null;
    /** 每道墙的起点和终点（预分配，结算时读） */
    private readonly ends: Vec2[];
    private wallCount = 0;

    constructor(readonly def: BossDef) {
        super();
        let perWall = 0, walls = 0;
        for (const id of Object.keys(def.skills)) {
            const s = def.skills[id];
            if (s.kind !== "vineWall" || !(s.spacing! > 0)) continue;
            perWall = Math.max(perWall, Math.floor((BOSS_LAIR_RADIUS_MAX - (s.wallInner ?? 0)) / s.spacing!) + 1);
        }
        walls = maxCount(def.skills, "vineWall");
        this.wallTele = vecs(perWall * walls);
        this.ends = vecs(walls * 2);
    }

    /** 正被藤蔓抓着 */
    get grabbing(): boolean { return this.squeezeLeft > 0; }

    update(dt: number, h: MechHost): void {
        if (this.squeezeLeft > 0) {
            const held = h.env.playerRooted ? h.env.playerRooted() : true;
            this.squeezeLeft = held ? this.squeezeLeft - dt : 0;
            if (this.squeezeLeft > MECH_EPS && this.grabSkill) {
                this.squeezeT -= dt;
                if (this.squeezeT <= MECH_EPS) {
                    this.squeezeT += this.grabSkill.squeezeTick ?? 1;
                    this.squeezes++;
                    h.hitPlayer(this.grabSkill.squeezeMul ?? 0, h.body ? h.body.pos : h.lair);
                }
            } else {
                this.squeezeLeft = 0;
            }
        }
        for (let i = this.walls.length - 1; i >= 0; i--) {
            const w = this.walls[i];
            w.left -= dt;
            if (w.left > MECH_EPS) continue;
            if (h.env.lowerVineWall) h.env.lowerVineWall(w.cells);
            this.walls.splice(i, 1);
        }
    }

    startSkill(s: BossSkillDef, h: MechHost): void {
        const p = h.player, L = h.lair;
        if (s.kind === "grab") {
            this.grabAt.x = p.x; this.grabAt.z = p.z;
            h.skillTele(p.x, p.z, s.radius);
        } else if (s.kind === "vineWall") {
            const n = Math.min(s.count ?? 0, this.ends.length / 2);
            const inner = s.wallInner ?? 0, step = s.spacing ?? 0;
            const perWall = step > 0 ? Math.floor((L.radius - inner) / step) + 1 : 0;
            // 第 1 道墙垂直于"中心 → 主角"，主角在墙的一侧，不会被墙压住
            const a0 = Math.atan2(p.z - L.z, p.x - L.x) + Math.PI / 2;
            this.wallCount = n;
            this.wallTeleCount = 0;
            for (let k = 0; k < n; k++) {
                const a = a0 + Math.PI * 2 * k / n;
                const dx = Math.cos(a), dz = Math.sin(a);
                const e0 = this.ends[k * 2], e1 = this.ends[k * 2 + 1];
                e0.x = L.x + dx * inner; e0.z = L.z + dz * inner;
                e1.x = L.x + dx * L.radius; e1.z = L.z + dz * L.radius;
                this.wallTeleCount += lineCircles(L.x, L.z, dx, dz, inner, step, perWall, this.wallTele, this.wallTeleCount);
            }
            for (let i = 0; i < this.wallTeleCount; i++) h.skillTele(this.wallTele[i].x, this.wallTele[i].z, s.radius);
        }
    }

    resolveSkill(s: BossSkillDef, h: MechHost): void {
        const p = h.player;
        const from = h.body ? h.body.pos : h.lair;
        if (s.kind === "grab") {
            const dx = p.x - this.grabAt.x, dz = p.z - this.grabAt.z;
            if (dx * dx + dz * dz > s.radius * s.radius) return;
            h.hitPlayer(s.skillMul, from);
            const t = s.rootTime ?? 0;
            if (h.env.rootPlayer) h.env.rootPlayer(t);
            this.grabSkill = s;
            this.squeezeLeft = t;
            this.squeezeT = s.squeezeTick ?? 1;
        } else if (s.kind === "vineWall") {
            if (inAnyCircle(p.x, p.z, this.wallTele, this.wallTeleCount, s.radius)) h.hitPlayer(s.skillMul, from);
            for (let k = 0; k < this.wallCount; k++) {
                const e0 = this.ends[k * 2], e1 = this.ends[k * 2 + 1];
                const cells = wallCells(e0.x, e0.z, e1.x, e1.z, CELL, p.x, p.z, s.clearRadius ?? 0);
                if (cells.length === 0) continue;
                if (h.env.raiseVineWall) h.env.raiseVineWall(cells);
                this.walls.push({ cells, left: s.wallTime ?? 0 });
            }
            this.wallTeleCount = 0;
        }
    }

    reset(h: MechHost): void {
        for (const w of this.walls) if (h.env.lowerVineWall) h.env.lowerVineWall(w.cells);
        this.walls.length = 0;
        this.squeezeLeft = 0;
        this.squeezeT = 0;
        this.grabSkill = null;
        this.wallTeleCount = 0;
        this.wallCount = 0;
    }

    describe(): string {
        return `藤蔓墙 ${this.walls.length}` + (this.squeezeLeft > 0 ? ` 缠身 ${this.squeezeLeft.toFixed(1)}s` : "");
    }
}
