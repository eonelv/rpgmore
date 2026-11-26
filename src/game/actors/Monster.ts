/**
 * 怪物：闲逛、追击、扔石头、挨打抖动（由 0.2 从 world/Actors.ts 拆出）。
 * 实现 world/Targets.ts 的 ArrowTarget，箭的追踪和命中判定只通过这个接口读怪物。
 */
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { ArrowTarget } from "../../world/Targets";
import { UnitDef } from "../../world/UnitDefs";
import { groundY } from "../../world/WorldGen";

/** 纯色材质。怪物身体和眼睛用，MonsterManager 给每种怪物建闲逛/追击两种颜色时也用，所以导出 */
export function makeMat(r: number, g: number, b: number): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.albedoColor = new Laya.Color(r, g, b, 1);
    m.lock = true;
    return m;
}

type MonsterState = "idle" | "wander" | "chase";

/** 挨打后抖动的时长（秒） */
const HIT_SHAKE = 0.18;
/** 扔石头前的蓄力时长（秒）：身体往下压再弹起，提示玩家该躲了 */
const THROW_WINDUP = 0.4;

/** 所有怪物共用的网格，避免每只怪物各建一份 */
let shared: { body: Laya.Mesh; eye: Laya.Mesh; eyeMat: Laya.Material } | null = null;
function monsterAssets() {
    if (!shared) {
        shared = {
            body: Laya.PrimitiveMesh.createBox(1, 1, 1),
            eye: Laya.PrimitiveMesh.createBox(0.6, 0.15, 0.1),
            eyeMat: makeMat(1, 1, 1),
        };
        shared.body.lock = true;
        shared.eye.lock = true;
    }
    return shared;
}

export class Monster extends Mover implements ArrowTarget {
    state: MonsterState = "idle";
    private thinkTimer = 0;
    private lastChaseTarget: Vec2 = { x: 0, z: 0 };
    private body: Laya.MeshSprite3D;
    hp: number;
    /** 已经被打死或回收（箭的追踪目标要判断） */
    dead = false;
    /** 挨打后的抖动倒计时 */
    private hitTimer = 0;
    private hitScale = new Laya.Vector3(1, 1, 1);
    /** 扔石头的冷却倒计时 */
    private throwCd: number;
    /** 扔石头的蓄力进度（秒）；< 0 = 没在蓄力 */
    private windup = -1;

    constructor(scene: Laya.Scene3D, pos: Vec2, nav: NavGrid, readonly kind: string, readonly def: UnitDef,
        private matIdle: Laya.Material, private matChase: Laya.Material,
        private home: Vec2, private wanderRadius: number,
        /** 生成这只怪物的块。回收以它为准，块重新加载时不会重复生成 */
        readonly originKey: number) {
        const a = monsterAssets();
        const s = def.size;
        const root = new Laya.Sprite3D("Monster_" + kind);
        const body = new Laya.MeshSprite3D(a.body);
        body.meshRenderer.sharedMaterial = matIdle;
        body.transform.localPosition = new Laya.Vector3(0, 0.5 * s, 0);
        body.transform.localScale = new Laya.Vector3(s, s, s);
        root.addChild(body);
        const eye = new Laya.MeshSprite3D(a.eye);
        eye.meshRenderer.sharedMaterial = a.eyeMat;
        eye.transform.localPosition = new Laya.Vector3(0, 0.75 * s, 0.52 * s);
        eye.transform.localScale = new Laya.Vector3(s, s, s);
        root.addChild(eye);
        scene.addChild(root);
        super(root, pos, def.speed, nav);
        this.body = body;
        this.hp = def.hp;
        this.thinkTimer = Math.random() * 2;
        this.throwCd = def.throwCd * (0.5 + Math.random() * 0.5);
    }

    /** 扔出石头的位置（头顶上方） */
    get throwY() { return groundY(this.pos.x, this.pos.z) + 1.15 * this.def.size + 0.2; }

    /** 身体中心的高度（箭瞄准和命中判定用） */
    get centerY() { return groundY(this.pos.x, this.pos.z) + 0.5 * this.def.size; }

    /** 挨了一下：扣血、抖一下、开始追玩家；返回是否被打死 */
    hurt(damage: number): boolean {
        this.hp -= damage;
        this.hitTimer = HIT_SHAKE;
        if (this.state !== "chase") this.setState("chase");
        return this.hp <= 0;
    }

    /** 每帧更新；返回 true = 这一帧扔出一块石头 */
    update(dt: number, player: Vec2, paths: PathService): boolean {
        const dx = player.x - this.pos.x, dz = player.z - this.pos.z;
        const distToPlayer = Math.sqrt(dx * dx + dz * dz);
        const threw = this.updateThrow(dt, distToPlayer);
        if (this.windup >= 0) this.heading = Math.atan2(dx, dz);   // 蓄力时转向玩家
        this.updateScale(dt);

        // 状态切换
        if (this.state !== "chase" && distToPlayer < this.def.aggro) this.setState("chase");
        else if (this.state === "chase" && distToPlayer > this.def.leash) { this.setState("idle"); this.cancelPath(); }

        this.thinkTimer -= dt;
        if (this.state === "chase") {
            // 玩家移动超过 2 米，或者路径走完，就重新寻路（限制频率）
            const mdx = player.x - this.lastChaseTarget.x, mdz = player.z - this.lastChaseTarget.z;
            if (distToPlayer > 1.6 && !this.pending && this.thinkTimer <= 0 &&
                (this.path.length === 0 || mdx * mdx + mdz * mdz > 4)) {
                this.thinkTimer = 0.4;
                this.lastChaseTarget = { x: player.x, z: player.z };
                this.goTo(player, paths);
            }
            if (distToPlayer <= 1.6) this.path = [];
        } else if (this.path.length === 0 && !this.pending && this.thinkTimer <= 0) {
            // 在出生点附近闲逛
            this.thinkTimer = 2 + Math.random() * 3;
            const a = Math.random() * Math.PI * 2, r = Math.random() * this.wanderRadius;
            this.state = "wander";
            this.goTo({ x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r }, paths);
        }
        // 蓄力扔石头时站住不动
        if (this.windup >= 0) this.syncNode();
        else if (this.advance(dt) && this.state === "wander") this.state = "idle";
        return threw;
    }

    /** 追击时冷却好了、玩家在射程内就开始蓄力，蓄力结束扔出去 */
    private updateThrow(dt: number, dist: number): boolean {
        if (this.windup >= 0) {
            this.windup += dt;
            if (this.windup < THROW_WINDUP) return false;
            this.windup = -1;
            this.throwCd = this.def.throwCd * (0.8 + Math.random() * 0.4);
            return this.state === "chase";
        }
        this.throwCd -= dt;
        if (this.throwCd <= 0 && this.state === "chase" && dist <= this.def.throwRange) this.windup = 0;
        return false;
    }

    /** 挨打的抖动 + 蓄力时往下压、扔出前弹起 */
    private updateScale(dt: number) {
        if (this.hitTimer <= 0 && this.windup < 0) {
            if (this.hitScale.x !== 1 || this.hitScale.y !== 1) {
                this.hitScale.setValue(1, 1, 1);
                this.node.transform.localScale = this.hitScale;
            }
            return;
        }
        let sx = 1, sy = 1;
        if (this.hitTimer > 0) {
            this.hitTimer = Math.max(0, this.hitTimer - dt);
            const k = 0.35 * this.hitTimer / HIT_SHAKE;
            sx += k; sy -= k;
        }
        if (this.windup >= 0) {
            const t = this.windup / THROW_WINDUP;
            // 前 75% 慢慢压扁，最后 25% 猛地拉长
            const k = t < 0.75 ? -0.25 * (t / 0.75) : -0.25 + 0.5 * ((t - 0.75) / 0.25);
            sx -= k * 0.6; sy += k;
        }
        this.hitScale.setValue(sx, sy, sx);
        this.node.transform.localScale = this.hitScale;
    }

    private goTo(target: Vec2, paths: PathService) {
        if (this.pending) this.pending.cancelled = true;
        this.pending = paths.request(this.pos, target, r => {
            this.pending = null;
            this.path = r.ok ? r.points : [];
        });
    }

    private setState(s: MonsterState) {
        this.state = s;
        this.body.meshRenderer.sharedMaterial = s === "chase" ? this.matChase : this.matIdle;
    }

    destroy() {
        this.dead = true;
        this.cancelPath();
        this.node.destroy(true);
    }
}
