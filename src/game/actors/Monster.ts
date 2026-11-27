/**
 * 怪物：闲逛、追击、攻击（扑咬 / 投石）、受击（闪白、击退、僵直、抖动）、死亡（倒地溶解）。由 0.2 从 world/Actors.ts 拆出，1.4 战斗化。
 * 实现 world/Targets.ts 的 ArrowTarget（箭的追踪和命中判定只通过这个接口读怪物）
 * 和 game/combat/HitFeedback.ts 的 HitReactor（命中反馈通过它闪白、击退）。
 *
 * 决策（追不追、什么时候起手、僵直、冷却）在 MonsterBrain（纯逻辑）里；这里负责寻路、移动、模型和预警圈。
 * 追击名额由 MonsterManager 分配（每帧传入 granted）。伤害由 MonsterManager 用 Damage.calc 算，这里只报告"咬中了 / 扔出了"。
 * dt 全部是敌人 dt（实现计划 §3.1 第 11 条），由 MonsterManager.update 传入。
 */
import {
    BITE_LUNGE, BITE_LUNGE_TIME, CHASE_MOVED2, CHASE_REPATH, CHASE_STOP, DEATH_END_SCALE, DEATH_SINK, DEATH_TILT_DEG, DEATH_TILT_PART, DEATH_TIME,
    HIT_RADIUS_PAD, HIT_RADIUS_PER_SIZE, HIT_STUN, KNOCKBACK_TIME, SLIDE_PROBE_RADIUS, SPAWN_THINK_RAND, THROW_TELEGRAPH_RADIUS,
    WANDER_THINK_MIN, WANDER_THINK_RAND,
} from "../../data/Monsters";
import { HIT_SHAKE, UnitDef } from "../../data/Units";
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { PathService, Vec2 } from "../../world/PathFinder";
import { ArrowTarget } from "../../world/Targets";
import { Telegraph, TelegraphPool } from "../../world/Telegraph";
import { groundY } from "../../world/WorldGen";
import type { HitReactor } from "../combat/HitFeedback";
import type { Stats } from "../combat/Stats";
import { BITE_RADIUS, MonsterBrain, biteCenter, biteHits } from "./MonsterBrain";

/** 纯色材质。怪物身体和眼睛用，MonsterManager 给每种怪物建闲逛/追击两种颜色时也用，所以导出 */
export function makeMat(r: number, g: number, b: number): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.albedoColor = new Laya.Color(r, g, b, 1);
    m.lock = true;
    return m;
}

type MonsterState = "idle" | "wander" | "chase";

/**
 * Monster.update 的结果，由 MonsterManager 处理（算伤害、扔石头）：
 * - none：没事
 * - biteHit：扑咬前摇结束，咬中了主角
 * - throw：投石前摇结束，该扔石头了（落点预警圈用 takeTelegraph() 取走）
 */
export type MonsterAction = "none" | "biteHit" | "throw";

/** 所有怪物共用的网格和材质，避免每只怪物各建一份 */
let shared: { body: Laya.Mesh; eye: Laya.Mesh; eyeMat: Laya.Material; flashMat: Laya.Material } | null = null;
function monsterAssets() {
    if (!shared) {
        // 受击闪白：不受光照的纯白，所有怪物共用一个（不在受击时 new 材质）
        const flash = new Laya.UnlitMaterial();
        flash.albedoColor = new Laya.Color(1, 1, 1, 1);
        flash.lock = true;
        shared = {
            body: Laya.PrimitiveMesh.createBox(1, 1, 1),
            eye: Laya.PrimitiveMesh.createBox(0.6, 0.15, 0.1),
            eyeMat: makeMat(1, 1, 1),
            flashMat: flash,
        };
        shared.body.lock = true;
        shared.eye.lock = true;
    }
    return shared;
}

export class Monster extends Mover implements ArrowTarget, HitReactor {
    state: MonsterState = "idle";
    /** 当前生命（点） */
    hp: number;
    /** 已经被打死（死亡动画中）或被回收：箭不再追踪，不再攻击和移动 */
    dead = false;
    /** 命中半径（米），world/Targets.ts 的 ArrowTarget.hitRadius */
    readonly hitRadius: number;
    readonly brain: MonsterBrain;
    /** 这一帧刚开始攻击前摇（扑咬或投石）：MonsterManager 据此提醒主角"即将命中"（极限闪避，批次 B 接线） */
    windupStarted = false;

    private thinkTimer = 0;
    private lastChaseTarget: Vec2 = { x: 0, z: 0 };
    private body: Laya.MeshSprite3D;
    private flashMat: Laya.Material;
    /** 受击闪白剩余（秒） */
    private flashLeft = 0;
    /** 挨打后的抖动倒计时 */
    private hitTimer = 0;
    private hitScale = new Laya.Vector3(1, 1, 1);
    /** 正在画的预警圈（前摇中）；投石出手后交给石头，见 takeTelegraph */
    private tele: Telegraph | null = null;
    /** 扑咬判定圆的圆心（前摇开始时锁定） */
    private biteAt: Vec2 = { x: 0, z: 0 };
    /** 滑动（击退或扑咬前扑）：方向（单位向量）、速度（米/秒）、剩余时间（秒） */
    private slideDx = 0;
    private slideDz = 0;
    private slideSpeed = 0;
    private slideLeft = 0;
    /** 死亡动画进行了多久（秒）；< 0 = 没死 */
    private deathT = -1;
    private deathPos = new Laya.Vector3();
    private deathRot = new Laya.Vector3();

    constructor(scene: Laya.Scene3D, pos: Vec2, nav: NavGrid, readonly kind: string, readonly def: UnitDef,
        private matIdle: Laya.Material, private matChase: Laya.Material,
        private home: Vec2, private wanderRadius: number,
        /** 生成这只怪物的块。回收以它为准，块重新加载时不会重复生成 */
        readonly originKey: number,
        /** 唯一编号（MonsterManager 自增分配）：伤害数字合并、命中反馈找目标、追击名额用 */
        readonly id: number,
        /** 战斗属性（game/combat/Stats 的 monsterStats） */
        readonly stats: Readonly<Stats>,
        private telegraphs: TelegraphPool) {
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
        this.flashMat = a.flashMat;
        this.hp = stats.maxHp;
        this.hitRadius = s * HIT_RADIUS_PER_SIZE + HIT_RADIUS_PAD;
        this.brain = new MonsterBrain(def);
        this.thinkTimer = Math.random() * SPAWN_THINK_RAND;
    }

    /** 扔出石头的位置（头顶上方） */
    get throwY() { return groundY(this.pos.x, this.pos.z) + 1.15 * this.def.size + 0.2; }

    /** 身体中心的高度（箭瞄准和命中判定用） */
    get centerY() { return groundY(this.pos.x, this.pos.z) + 0.5 * this.def.size; }

    /** 挨了一下：扣血、抖一下、想追玩家；返回是否被打死（死亡动画由 die 开始） */
    hurt(damage: number): boolean {
        this.hp -= damage;
        this.hitTimer = HIT_SHAKE;
        this.brain.provoke();
        return this.hp <= 0;
    }

    // ---------------- HitReactor（1.3 的命中反馈调用） ----------------

    /** 受击闪白 sec 秒：身体换成共享的白色材质，到期换回当前状态的材质 */
    flash(sec: number) {
        if (this.dead || !(sec > 0)) return;
        this.flashLeft = Math.max(this.flashLeft, sec);
        this.body.meshRenderer.sharedMaterial = this.flashMat;
    }

    /** 沿 (dx, dz)（已归一化）击退 dist 米：KNOCKBACK_TIME 秒内滑过去，撞墙停下；同时受击僵直 */
    knockback(dx: number, dz: number, dist: number) {
        if (this.dead || !(dist > 0)) return;
        this.startSlide(dx, dz, dist, KNOCKBACK_TIME);
        this.brain.stagger(HIT_STUN);
        // 被推开后原来的路径可能穿墙，丢掉，下次思考时重新寻路
        this.cancelPath();
    }

    // ---------------- 每帧 ----------------

    /**
     * 每帧更新（敌人 dt）。player 是主角位置，dist 是到主角的距离（MonsterManager 已经算过），
     * granted = 这一帧有没有追击名额。返回这一帧要 MonsterManager 处理的动作。
     */
    update(dt: number, player: Vec2, dist: number, paths: PathService, granted: boolean): MonsterAction {
        if (this.dead) return "none";
        const b = this.brain;
        const ev = b.tick(dt, dist, granted);

        // 追击名额变化 → 换颜色；失去名额时停下（之后回到出生点附近闲逛）
        if (granted && this.state !== "chase") this.setState("chase");
        else if (!granted && this.state === "chase") { this.setState("idle"); this.cancelPath(); }

        let action: MonsterAction = "none";
        this.windupStarted = ev === "biteStart" || ev === "throwStart";
        switch (ev) {
            case "biteStart":
                this.face(player);
                biteCenter(this.pos.x, this.pos.z, this.heading, this.biteAt);
                this.showTelegraph(this.biteAt.x, this.biteAt.z, BITE_RADIUS);
                this.path = [];
                break;
            case "throwStart":
                this.face(player);
                this.showTelegraph(player.x, player.z, THROW_TELEGRAPH_RADIUS);
                break;
            case "biteEnd":
                if (biteHits(this.biteAt.x, this.biteAt.z, player.x, player.z)) action = "biteHit";
                this.releaseTelegraph();
                // 向前扑一下（纯表现，撞墙停下）
                this.startSlide(Math.sin(this.heading), Math.cos(this.heading), BITE_LUNGE, BITE_LUNGE_TIME);
                break;
            case "throwRelease":
                action = "throw";   // 预警圈留给石头（takeTelegraph）
                break;
            case "cancel":
                this.releaseTelegraph();
                break;
        }

        // 前摇中：扑咬锁定朝向和判定圆（身体对着预警圈，侧向翻滚能躲开）；
        // 投石一直转向主角，落点预警圈跟着主角走，出手时停在落点
        if (b.attack !== null) {
            if (b.attack === "throw") this.face(player);
            if (this.tele) {
                if (b.attack === "throw") this.tele.moveTo(player.x, player.z);
                this.tele.setProgress(b.progress, dt);
            }
        }

        this.updateFlash(dt);
        this.updateScale(dt);
        const slid = this.updateSlide(dt);

        if (!b.canMove || slid) {
            this.syncNode();
            return action;
        }
        this.think(dt, player, dist, paths);
        if (this.advance(dt) && this.state === "wander") this.state = "idle";
        return action;
    }

    /** 投石出手时取走落点预警圈（之后由石头负责归还） */
    takeTelegraph(): Telegraph | null {
        const t = this.tele;
        this.tele = null;
        return t;
    }

    /** 寻路：追击时追主角，否则在出生点附近闲逛（原代码的逻辑） */
    private think(dt: number, player: Vec2, dist: number, paths: PathService) {
        this.thinkTimer -= dt;
        if (this.state === "chase") {
            // 玩家移动超过 2 米，或者路径走完，就重新寻路（限制频率）
            const mdx = player.x - this.lastChaseTarget.x, mdz = player.z - this.lastChaseTarget.z;
            if (dist > CHASE_STOP && !this.pending && this.thinkTimer <= 0 &&
                (this.path.length === 0 || mdx * mdx + mdz * mdz > CHASE_MOVED2)) {
                this.thinkTimer = CHASE_REPATH;
                this.lastChaseTarget = { x: player.x, z: player.z };
                this.goTo(player, paths);
            }
            if (dist <= CHASE_STOP) this.path = [];
        } else if (this.path.length === 0 && !this.pending && this.thinkTimer <= 0) {
            // 在出生点附近闲逛（排队等追击名额的怪也在这里闲逛）
            this.thinkTimer = WANDER_THINK_MIN + Math.random() * WANDER_THINK_RAND;
            const a = Math.random() * Math.PI * 2, r = Math.random() * this.wanderRadius;
            this.state = "wander";
            this.goTo({ x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r }, paths);
        }
    }

    private face(p: Vec2) {
        const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
        if (dx * dx + dz * dz > 1e-8) this.heading = Math.atan2(dx, dz);
    }

    private showTelegraph(x: number, z: number, r: number) {
        this.releaseTelegraph();
        this.tele = this.telegraphs.show(x, z, r);
    }

    private releaseTelegraph() {
        if (this.tele) { this.tele.release(); this.tele = null; }
    }

    // ---------------- 滑动（击退、前扑） ----------------

    private startSlide(dx: number, dz: number, dist: number, time: number) {
        this.slideDx = dx;
        this.slideDz = dz;
        this.slideSpeed = dist / time;
        this.slideLeft = time;
    }

    /** 滑一帧：分成不超过 SLIDE_PROBE_RADIUS 的小步，每步检查可走，撞墙就停。返回这一帧是否在滑动 */
    private updateSlide(dt: number): boolean {
        if (this.slideLeft <= 0) return false;
        const t = Math.min(dt, this.slideLeft);
        this.slideLeft -= t;
        const move = this.slideSpeed * t;
        const n = Math.max(1, Math.ceil(move / SLIDE_PROBE_RADIUS));
        const step = move / n;
        for (let i = 0; i < n; i++) {
            const nx = this.pos.x + this.slideDx * step, nz = this.pos.z + this.slideDz * step;
            if (!this.canStandAt(nx, nz)) { this.slideLeft = 0; break; }
            this.pos.x = nx;
            this.pos.z = nz;
        }
        return true;
    }

    private canStandAt(x: number, z: number): boolean {
        const n = this.nav, r = SLIDE_PROBE_RADIUS;
        return n.walkableWorld(x - r, z - r) && n.walkableWorld(x + r, z - r) &&
            n.walkableWorld(x - r, z + r) && n.walkableWorld(x + r, z + r);
    }

    // ---------------- 表现 ----------------

    private updateFlash(dt: number) {
        if (this.flashLeft <= 0) return;
        this.flashLeft -= dt;
        if (this.flashLeft <= 0) this.body.meshRenderer.sharedMaterial = this.stateMat();
    }

    /** 挨打的抖动 + 前摇时往下压、出手前弹起 */
    private updateScale(dt: number) {
        const b = this.brain;
        if (this.hitTimer <= 0 && b.attack === null) {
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
        if (b.attack !== null) {
            const t = b.progress;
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

    private stateMat(): Laya.Material {
        return this.state === "chase" ? this.matChase : this.matIdle;
    }

    private setState(s: MonsterState) {
        this.state = s;
        if (this.flashLeft <= 0) this.body.meshRenderer.sharedMaterial = this.stateMat();
    }

    // ---------------- 死亡 ----------------

    /**
     * 开始死亡动画（设计 01 §6"倒地 + 溶解 0.6 秒"）：沿 dir（命中方向，可以为空）倒下，同时下沉并缩小。
     * 之后 dead = true，箭不再追踪；MonsterManager 每帧调用 updateDeath，结束后 destroy。
     */
    die(dir?: Vec2 | null) {
        if (this.dead) return;
        this.dead = true;
        this.brain.kill();
        this.releaseTelegraph();
        this.cancelPath();
        this.slideLeft = 0;
        this.flashLeft = 0;
        this.body.meshRenderer.sharedMaterial = this.stateMat();
        // 朝命中方向倒下：先把身体转到命中方向，再绕自身 X 轴向前倒
        if (dir && (dir.x !== 0 || dir.z !== 0)) this.heading = Math.atan2(dir.x, dir.z);
        this.deathT = 0;
        this.updateDeath(0);
    }

    /** 推进死亡动画（敌人 dt）；返回 true = 播完了，可以回收 */
    updateDeath(dt: number): boolean {
        this.deathT += dt;
        const t = Math.min(1, this.deathT / DEATH_TIME);
        const tilt = Math.min(1, t / DEATH_TILT_PART);
        const s = 1 - (1 - DEATH_END_SCALE) * t;
        this.deathPos.setValue(this.pos.x, groundY(this.pos.x, this.pos.z) - DEATH_SINK * this.def.size * t, this.pos.z);
        this.deathRot.setValue(DEATH_TILT_DEG * tilt * (2 - tilt), this.heading * 180 / Math.PI, 0);
        this.hitScale.setValue(s, s, s);
        this.node.transform.position = this.deathPos;
        this.node.transform.localRotationEuler = this.deathRot;
        this.node.transform.localScale = this.hitScale;
        return this.deathT >= DEATH_TIME;
    }

    /** 回收：销毁节点（死亡动画播完，或所在块被卸载） */
    destroy() {
        this.dead = true;
        this.brain.kill();
        this.releaseTelegraph();
        this.cancelPath();
        this.node.destroy(true);
    }
}
