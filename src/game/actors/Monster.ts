/**
 * 怪物：闲逛、追击、攻击（扑咬 / 投石）、受击（闪白、击退、僵直、抖动）、死亡（倒地溶解）。由 0.2 从 world/Actors.ts 拆出，1.4 战斗化。
 * 实现 world/Targets.ts 的 ArrowTarget（箭的追踪和命中判定只通过这个接口读怪物）
 * 和 game/combat/HitFeedback.ts 的 HitReactor（命中反馈通过它闪白、击退）。
 *
 * 决策（追不追、什么时候起手、僵直、冷却）在 MonsterBrain（纯逻辑）里；这里负责寻路、移动、模型和预警圈。
 * 追击名额由 MonsterManager 分配（每帧传入 granted）。伤害由 MonsterManager 用 Damage.calc 算，这里只报告"咬中了 / 扔出了"。
 * dt 全部是敌人 dt（实现计划 §3.1 第 11 条），由 MonsterManager.update 传入。
 *
 * 1.10a：
 * - 模型（节点）走对象池：MonsterManager 按种类用 core/Pool 借出 MonsterModel，传进构造函数；回收时先 recycle()，再归还模型。
 *   Monster 对象本身每次生成都新建（只在块加载时，不在帧循环里）：箭、PlayerCombat、命中反馈都按对象引用持有怪物、
 *   靠 dead 判断失效，复用对象会让旧引用指到新刷出的怪上
 * - 放弃追击后回出生点（state = "return"）：途中回血，到家回满（设计 01 §7）
 * - 够不着主角：主角所在格子不可走，或最近一次追击寻路没有到达（MonsterBrain.reachable，徘徊计时在 MonsterBrain）
 * - 寻路不再每次 new：目标点对象复用、寻路回调预先绑定、清空路径用 length = 0（1.4 复核建议 6）
 * - updateScale、throwY 的字面量移到 data/Monsters.ts（1.4 复核建议 2）
 *
 * 1.10a 第 1 次复核后：
 * - 寻路结果、"有没有走到最近处"、回家路径走完，由 MonsterControl 的 ReachTracker 记录和判断（第一次走到最近处后才开始计徘徊）
 * - 回家的回血和到家判定改为调用 MonsterControl 的 returnStep；回家路径走完就算到家（出生点不可走时停在最近处），不再每 0.4 秒重试
 * - 名额、即将命中时间由 MonsterControl 的 ChaseDirector 驱动（MonsterManager 调用它）
 *
 * 2.6：记录来源刷怪点 spawnId 和序号 spawnSlot（monsterKilled 事件和复活计时，见 SpawnTimers）。
 *
 * 3.15：
 * - 冲锋（野猪）：前摇 0.6 秒里一直转向主角，目标点预警圈跟着主角走；前摇结束时锁定方向和目标点，按 CHARGE_SPEED 直线冲刺，
 *   冲过目标点 CHARGE_OVERSHOOT 米停下。冲刺途中身体碰到主角（CHARGE_HIT_RADIUS）报告一次 "chargeHit"（侧向翻滚躲开，
 *   翻滚无敌由 CombatRules.takeHit 判断）；碰到不可走的格子（树、岩石、山、水）停下并眩晕 2 秒。冲刺中不吃击退
 * - 自爆（枫叶精）：前摇 1 秒，预警圈画在自己脚下跟着走；结束时报告 "explode"，MonsterManager 判定范围伤害、让它死掉
 * - 精英：elite = true，模型和命中半径放大 ELITE_SIZE_MUL（1.3）倍（size 字段）
 */
import {
    BITE_LUNGE, BITE_LUNGE_TIME, CHARGE_HIT_RADIUS, CHARGE_MAX_DIST, CHARGE_OVERSHOOT, CHARGE_SPEED, CHARGE_TELE_RADIUS,
    CHASE_MOVED2, ELITE_SIZE_MUL, EXPLODE_RADIUS, CHASE_REPATH, CHASE_STOP, DEATH_END_SCALE, DEATH_SINK, DEATH_TILT_DEG, DEATH_TILT_PART, DEATH_TIME,
    HIT_RADIUS_PAD, HIT_RADIUS_PER_SIZE, HIT_SQUASH, HIT_STUN, KNOCKBACK_TIME, SLIDE_PROBE_RADIUS, SPAWN_THINK_RAND,
    THROW_HEIGHT_PAD, THROW_HEIGHT_PER_SIZE, THROW_TELEGRAPH_RADIUS, WANDER_THINK_MIN, WANDER_THINK_RAND, WINDUP_SQUASH,
    WINDUP_SQUASH_PART, WINDUP_STRETCH, WINDUP_WIDTH_K,
} from "../../data/Monsters";
import { ELEMENT_STACK_MAX, EYE_BRIGHT_BASE, EYE_BRIGHT_PER_STACK, NO_ELEMENT, elementDef } from "../../data/Elements";
import { HIT_SHAKE, UnitDef } from "../../data/Units";
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { PathResult, PathService, Vec2 } from "../../world/PathFinder";
import { ArrowTarget } from "../../world/Targets";
import { Telegraph, TelegraphPool } from "../../world/Telegraph";
import { groundY } from "../../world/WorldGen";
import type { HitReactor } from "../combat/HitFeedback";
import type { Stats } from "../combat/Stats";
import { BITE_RADIUS, MonsterBrain, biteCenter, biteHits } from "./MonsterBrain";
import { MonsterAction, PathPurpose, ReachTracker, returnStep } from "./MonsterControl";

export type { MonsterAction };

/** 纯色材质。怪物身体和眼睛用，MonsterManager 给每种怪物建闲逛/追击两种颜色时也用，所以导出 */
export function makeMat(r: number, g: number, b: number): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.albedoColor = new Laya.Color(r, g, b, 1);
    m.lock = true;
    return m;
}

/** idle / wander：在出生点附近；chase：拿到追击名额；return：放弃追击、正在回出生点（1.10a） */
type MonsterState = "idle" | "wander" | "chase" | "return";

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

/** 一只怪物的模型（节点）。由 MonsterManager 按种类放进对象池，块卸载时回收、块加载时复用 */
export interface MonsterModel {
    readonly root: Laya.Sprite3D;
    readonly body: Laya.MeshSprite3D;
    /** 眼睛：元素状态用它变色（3.4），不增加绘制调用 */
    readonly eye: Laya.MeshSprite3D;
}

/** 新建一个模型（对象池的 create）：身体 + 眼睛，按体型 size 缩放，挂在场景下，先隐藏 */
export function createMonsterModel(scene: Laya.Scene3D, kind: string, size: number): MonsterModel {
    const a = monsterAssets();
    const s = size;
    const root = new Laya.Sprite3D("Monster_" + kind);
    const body = new Laya.MeshSprite3D(a.body);
    body.transform.localPosition = new Laya.Vector3(0, 0.5 * s, 0);
    body.transform.localScale = new Laya.Vector3(s, s, s);
    root.addChild(body);
    const eye = new Laya.MeshSprite3D(a.eye);
    eye.meshRenderer.sharedMaterial = a.eyeMat;
    eye.transform.localPosition = new Laya.Vector3(0, 0.75 * s, 0.52 * s);
    eye.transform.localScale = new Laya.Vector3(s, s, s);
    root.addChild(eye);
    root.active = false;
    scene.addChild(root);
    return { root, body, eye };
}

/**
 * 元素状态的眼睛材质（3.4）：每种元素一份，所有怪物共用（不在变色时 new）。
 * 用元素的 lookColor 做不受光的纯色，叠层越多越亮（1 层偏暗、3 层满亮）。键是 "element:level"
 */
let elementEyeMats: Map<string, Laya.Material> | null = null;
function elementEyeMat(element: string, level: number): Laya.Material | null {
    const d = elementDef(element);
    if (!d || element === NO_ELEMENT || level <= 0) return null;
    if (!elementEyeMats) elementEyeMats = new Map();
    const key = element + ":" + level;
    let m = elementEyeMats.get(key);
    if (!m) {
        const c = d.lookColor, k = EYE_BRIGHT_BASE + EYE_BRIGHT_PER_STACK * Math.min(ELEMENT_STACK_MAX, level);
        const mat = new Laya.UnlitMaterial();
        mat.albedoColor = new Laya.Color(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1);
        mat.lock = true;
        elementEyeMats.set(key, mat);
        m = mat;
    }
    return m;
}

/** 模型借出后恢复原样（死亡动画改过旋转和缩放）。共用一组向量，不 new（Laya 的 transform 赋值会复制数值） */
let unit: { one: Laya.Vector3; zero: Laya.Vector3 } | null = null;
function prepareModel(m: MonsterModel, mat: Laya.Material) {
    // 第一次用时才建（模块加载时不碰 Laya，Node 里 import 这个文件的类型不会出错）
    if (!unit) unit = { one: new Laya.Vector3(1, 1, 1), zero: new Laya.Vector3(0, 0, 0) };
    m.root.transform.localScale = unit.one;
    m.root.transform.localRotationEuler = unit.zero;
    m.body.meshRenderer.sharedMaterial = mat;
    m.root.active = true;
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
    /** 这一帧刚开始攻击前摇（扑咬、投石、冲锋、自爆）：MonsterManager 据此提醒主角"即将命中"（极限闪避，批次 B 接线） */
    windupStarted = false;
    /** 体型（3.15）：种类的 size，精英再 × ELITE_SIZE_MUL。命中半径、出手高度、死亡下沉都按它 */
    readonly size: number;
    /** 模型整体缩放（精英 1.3，其余 1；模型本身按种类 size 建，在对象池里和普通怪共用） */
    private readonly scaleMul: number;
    /** 冲刺（3.15）：方向（单位向量）、已冲的距离、要冲的距离、这次冲刺已经撞中过主角 */
    private dashDx = 0;
    private dashDz = 0;
    private dashDone = 0;
    private dashLen = 0;
    private dashHit = false;

    private thinkTimer = 0;
    /** 上一次追击寻路时主角的位置（复用，不 new） */
    private readonly lastChaseTarget: Vec2 = { x: 0, z: 0 };
    /** 闲逛的目标点（复用；PathRequest 构造时读完坐标，不保留引用） */
    private readonly wanderTarget: Vec2 = { x: 0, z: 0 };
    /** 寻路结果和"走到了最近处"（徘徊计时、出生点到不了，见 MonsterControl） */
    private readonly reach = new ReachTracker();
    /** 预先绑定的寻路回调（1.4 复核建议 6：goTo 不再每次 new 闭包） */
    private readonly onPath = (r: PathResult) => {
        this.pending = null;
        if (r.ok) this.path = r.points;
        else this.path.length = 0;
        this.reach.resolved(r.ok, r.reached, r.partial);
    };
    private body: Laya.MeshSprite3D;
    private eye: Laya.MeshSprite3D;
    /** 眼睛原来的材质（恢复元素状态时用） */
    private eyeMat: Laya.Material;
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

    /**
     * @param model 从对象池借出的模型（MonsterManager 按种类管理）；回收时先 recycle()，再把 model 还回池
     */
    constructor(readonly model: MonsterModel, pos: Vec2, nav: NavGrid, readonly kind: string, readonly def: UnitDef,
        private matIdle: Laya.Material, private matChase: Laya.Material,
        /** 出生点：闲逛的中心，放弃追击时回到这里，离它超过 leash 放弃追击（设计 01 §7） */
        readonly home: Readonly<Vec2>, private wanderRadius: number,
        /** 生成这只怪物的块。回收以它为准，块重新加载时不会重复生成 */
        readonly originKey: number,
        /** 唯一编号（MonsterManager 自增分配）：伤害数字合并、命中反馈找目标、追击名额用 */
        readonly id: number,
        /** 战斗属性（game/combat/Stats 的 monsterStats） */
        readonly stats: Readonly<Stats>,
        private telegraphs: TelegraphPool,
        /** 来自哪个刷怪点（SpawnInfo.id，计划修订 #22）；野外随机怪为 null。monsterKilled 事件和复活计时用（2.6） */
        readonly spawnId: string | null = null,
        /** 是这个刷怪点的第几只（spawnPosition 的序号 i）；野外随机怪为 -1（2.6） */
        readonly spawnSlot = -1,
        /** 精英（3.15）：stats 已按精英倍数算好（MonsterManager），这里只放大模型；MonsterManager 填进 monsterKilled */
        readonly elite = false) {
        prepareModel(model, matIdle);
        super(model.root, pos, def.speed, nav);
        this.body = model.body;
        this.eye = model.eye;
        this.eyeMat = monsterAssets().eyeMat;
        this.flashMat = monsterAssets().flashMat;
        this.hp = stats.maxHp;
        this.scaleMul = elite ? ELITE_SIZE_MUL : 1;
        this.size = def.size * this.scaleMul;
        this.hitRadius = this.size * HIT_RADIUS_PER_SIZE + HIT_RADIUS_PAD;
        if (this.scaleMul !== 1) {
            this.hitScale.setValue(this.scaleMul, this.scaleMul, this.scaleMul);
            this.node.transform.localScale = this.hitScale;
        }
        this.brain = new MonsterBrain(def);
        this.thinkTimer = Math.random() * SPAWN_THINK_RAND;
    }

    /** 扔出石头的位置（头顶上方） */
    get throwY() { return groundY(this.pos.x, this.pos.z) + THROW_HEIGHT_PER_SIZE * this.size + THROW_HEIGHT_PAD; }

    /** 离出生点的水平距离（米） */
    get homeDist(): number {
        const dx = this.pos.x - this.home.x, dz = this.pos.z - this.home.z;
        return Math.sqrt(dx * dx + dz * dz);
    }

    /** 身体中心的高度（箭瞄准和命中判定用） */
    get centerY() { return groundY(this.pos.x, this.pos.z) + 0.5 * this.size; }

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
        // 冲刺中不吃击退（3.15）：冲锋一旦冲出去就冲到底，只能靠翻滚躲
        if (this.brain.dashing) return;
        this.startSlide(dx, dz, dist, KNOCKBACK_TIME);
        this.brain.stagger(HIT_STUN);
        // 被推开后原来的路径可能穿墙，丢掉，下次思考时重新寻路（路上被推不算到达最近处；已经在岸边徘徊的照常计时）
        this.dropPath();
    }

    /**
     * 显示元素状态（3.4，ElementStatus 的 StatusTarget.showElement 调用）：眼睛换成元素色，叠层越多越亮；
     * 叠满状态（风蚀 / 焚身）按 3 层显示。element 为 "none" 或 level 为 0 时换回原来的眼睛材质。
     * 只在状态变化时调用，不在帧循环里 new（材质模块级共用）
     */
    showElement(element: string, level: number) {
        if (this.dead) return;
        const mat = elementEyeMat(element, level);
        this.eye.meshRenderer.sharedMaterial = mat ?? this.eyeMat;
    }

    // ---------------- 每帧 ----------------

    /**
     * 每帧更新（敌人 dt）。player 是主角位置，dist 是到主角的距离，granted = 这一帧有没有追击名额，
     * playerOnWalkable = 主角站的格子可走（这三项由 MonsterControl 的 ChaseDirector 算好传入）。
     * 返回这一帧要 MonsterManager 处理的动作。
     */
    update(dt: number, player: Vec2, dist: number, paths: PathService, granted: boolean, playerOnWalkable: boolean): MonsterAction {
        if (this.dead) return "none";
        const b = this.brain;
        // 追击名额变化 → 换颜色；失去名额时停下（之后回到出生点附近闲逛）。
        // 放在 tick 之前：拿到名额的第一帧还没寻过路，不能算"走到了最近处"
        if (granted && this.state !== "chase") { this.setState("chase"); this.reach.startChase(); }
        else if (!granted && this.state === "chase") { this.setState("idle"); this.dropPath(); }
        // 够不着主角：主角站在怪物走不到的格子上（水里、山上），或最近一次追击寻路没有到达（徘徊计时在 brain.tick 里）
        b.reachable = this.reach.reachable(playerOnWalkable);
        const ev = b.tick(dt, dist, granted, this.reach.loitering(b.reachable, this.path.length === 0, this.pending !== null));
        // 放弃追击（ChaseDirector 调 wantsChase 时决定）：回出生点
        if (b.returning && this.state !== "return") {
            this.setState("return");
            this.dropPath();
            this.thinkTimer = 0;
        }

        let action: MonsterAction = "none";
        this.windupStarted = ev === "biteStart" || ev === "throwStart" || ev === "chargeStart" || ev === "explodeStart";
        switch (ev) {
            case "biteStart":
                this.face(player);
                biteCenter(this.pos.x, this.pos.z, this.heading, this.biteAt);
                this.showTelegraph(this.biteAt.x, this.biteAt.z, BITE_RADIUS);
                this.path.length = 0;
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
            case "chargeStart":
                this.face(player);
                this.showTelegraph(player.x, player.z, CHARGE_TELE_RADIUS);
                this.path.length = 0;
                break;
            case "chargeRelease":
                this.startDash(player);
                break;
            case "explodeStart":
                this.showTelegraph(this.pos.x, this.pos.z, EXPLODE_RADIUS);
                this.path.length = 0;
                break;
            case "explodeEnd":
                action = "explode";     // 预警圈在 die() 里收起
                break;
        }
        // 冲刺（3.15）：沿锁定方向直线冲，碰到主角报告一次命中
        if (b.dashing && this.updateDash(dt, player)) action = "chargeHit";

        // 前摇中：扑咬锁定朝向和判定圆（身体对着预警圈，侧向翻滚能躲开）；
        // 投石一直转向主角，落点预警圈跟着主角走，出手时停在落点
        if (b.attack !== null && !b.dashing) {
            // 投石、冲锋前摇中一直转向主角，预警圈跟着主角走（冲锋在前摇结束时锁定）；自爆的预警圈跟着自己
            const track = b.attack === "throw" || b.attack === "charge";
            if (track) this.face(player);
            if (this.tele) {
                if (track) this.tele.moveTo(player.x, player.z);
                else if (b.attack === "explode") this.tele.moveTo(this.pos.x, this.pos.z);
                this.tele.setProgress(b.progress, dt);
            }
        }

        this.updateFlash(dt);
        this.updateScale(dt);
        const slid = this.updateSlide(dt);
        if (this.state === "return") this.updateReturn(dt);

        if (!b.canMove || slid) {
            this.syncNode();
            return action;
        }
        this.think(dt, player, dist, paths, playerOnWalkable);
        if (this.advance(dt) && this.state === "wander") this.state = "idle";
        return action;
    }

    /** 投石出手时取走落点预警圈（之后由石头负责归还） */
    takeTelegraph(): Telegraph | null {
        const t = this.tele;
        this.tele = null;
        return t;
    }

    /**
     * 回家途中（每帧，含僵直和滑动中）：回血；离出生点 RETURN_ARRIVE 米以内、回家超时、或回家路径已经走完（出生点不可走时的最近处），
     * 算到家：回满血，恢复闲逛（规则在 MonsterControl 的 returnStep）
     */
    private updateReturn(dt: number) {
        const done = this.reach.homePathDone(this.path.length === 0, this.pending !== null);
        this.hp = returnStep(this.brain, this.hp, this.stats.maxHp, dt, this.homeDist, done);
        if (!this.brain.returning) {
            this.dropPath();
            this.setState("idle");
        }
    }

    /** 寻路：追击时追主角，回家时回出生点，否则在出生点附近闲逛（原代码的逻辑） */
    private think(dt: number, player: Vec2, dist: number, paths: PathService, playerOnWalkable: boolean) {
        this.thinkTimer -= dt;
        if (this.state === "chase") {
            // 玩家移动超过 2 米，或者路径走完，就重新寻路（限制频率）；已经停在最近处、主角还在水里不动时不再重找
            const mdx = player.x - this.lastChaseTarget.x, mdz = player.z - this.lastChaseTarget.z;
            if (dist > CHASE_STOP && !this.pending && this.thinkTimer <= 0 &&
                this.reach.needsChaseRepath(this.path.length === 0, mdx * mdx + mdz * mdz > CHASE_MOVED2, playerOnWalkable)) {
                this.thinkTimer = CHASE_REPATH;
                this.lastChaseTarget.x = player.x;
                this.lastChaseTarget.z = player.z;
                this.goTo(player, paths, "chase");
            }
            if (dist <= CHASE_STOP) this.path.length = 0;
        } else if (this.state === "return") {
            // 回出生点：还没寻过路、或路径被丢掉（击退）时隔一会儿找一次；
            // 路径走完时 updateReturn 已经算到家（homePathDone），不会走到这里反复重试
            if (this.path.length === 0 && !this.pending && this.thinkTimer <= 0) {
                this.thinkTimer = CHASE_REPATH;
                this.goTo(this.home, paths, "home");
            }
        } else if (this.path.length === 0 && !this.pending && this.thinkTimer <= 0) {
            // 在出生点附近闲逛（排队等追击名额的怪也在这里闲逛）
            this.thinkTimer = WANDER_THINK_MIN + Math.random() * WANDER_THINK_RAND;
            const a = Math.random() * Math.PI * 2, r = Math.random() * this.wanderRadius;
            this.state = "wander";
            const t = this.wanderTarget;
            t.x = this.home.x + Math.cos(a) * r;
            t.z = this.home.z + Math.sin(a) * r;
            this.goTo(t, paths, "wander");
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

    // ---------------- 冲刺（冲锋，3.15） ----------------

    /** 前摇结束：锁定方向（朝主角）和距离（到主角 + 冲过头的一段，不超过 CHARGE_MAX_DIST） */
    private startDash(player: Vec2) {
        this.face(player);
        const dx = player.x - this.pos.x, dz = player.z - this.pos.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        this.dashDx = Math.sin(this.heading);
        this.dashDz = Math.cos(this.heading);
        this.dashDone = 0;
        this.dashLen = Math.min(CHARGE_MAX_DIST, d + CHARGE_OVERSHOOT);
        this.dashHit = false;
        this.path.length = 0;
    }

    /**
     * 冲一帧：分成不超过 SLIDE_PROBE_RADIUS 的小步，每步检查可走，撞到不可走的格子就停下并眩晕（brain.endCharge(true)）；
     * 冲满距离 endCharge(false)。每一小步都检查主角在不在 CHARGE_HIT_RADIUS 内（快速冲过时不会穿过去）。
     * 返回这一帧第一次撞中主角（一次冲刺只命中一次）
     */
    private updateDash(dt: number, player: Vec2): boolean {
        let hit = false, wall = false;
        const move = Math.min(CHARGE_SPEED * dt, this.dashLen - this.dashDone);
        const n = Math.max(1, Math.ceil(move / SLIDE_PROBE_RADIUS));
        const step = move / n;
        const r2 = CHARGE_HIT_RADIUS * CHARGE_HIT_RADIUS;
        for (let i = 0; i < n; i++) {
            const nx = this.pos.x + this.dashDx * step, nz = this.pos.z + this.dashDz * step;
            if (!this.canStandAt(nx, nz)) { wall = true; break; }
            this.pos.x = nx;
            this.pos.z = nz;
            this.dashDone += step;
            if (!this.dashHit) {
                const px = player.x - nx, pz = player.z - nz;
                if (px * px + pz * pz <= r2) { this.dashHit = true; hit = true; }
            }
        }
        if (wall) { this.brain.endCharge(true); this.releaseTelegraph(); }
        else if (this.dashDone >= this.dashLen - 1e-6) { this.brain.endCharge(false); this.releaseTelegraph(); }
        return hit;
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
        const m = this.scaleMul;
        if (this.hitTimer <= 0 && (b.attack === null || b.dashing)) {
            if (this.hitScale.x !== m || this.hitScale.y !== m) {
                this.hitScale.setValue(m, m, m);
                this.node.transform.localScale = this.hitScale;
            }
            return;
        }
        let sx = 1, sy = 1;
        if (this.hitTimer > 0) {
            this.hitTimer = Math.max(0, this.hitTimer - dt);
            const k = HIT_SQUASH * this.hitTimer / HIT_SHAKE;
            sx += k; sy -= k;
        }
        if (b.attack !== null && !b.dashing) {
            const t = b.progress;
            // 前 WINDUP_SQUASH_PART（75%）慢慢压扁，最后一段猛地拉长
            const P = WINDUP_SQUASH_PART;
            const k = t < P ? -WINDUP_SQUASH * (t / P) : -WINDUP_SQUASH + (WINDUP_SQUASH + WINDUP_STRETCH) * ((t - P) / (1 - P));
            sx -= k * WINDUP_WIDTH_K; sy += k;
        }
        this.hitScale.setValue(sx * m, sy * m, sx * m);
        this.node.transform.localScale = this.hitScale;
    }

    /** 寻路到 target（只在构造请求时读坐标）；purpose 决定结果怎么记（追击：够不够得着；回家：出生点到不到得了） */
    private goTo(target: Readonly<Vec2>, paths: PathService, purpose: PathPurpose) {
        if (this.pending) this.pending.cancelled = true;
        this.pending = null;
        this.reach.requested(purpose);
        // 结果可能在 request 里同步返回（起点附近没有可走格子），这时回调已经执行过，不能再把请求记成等待中
        const req = paths.request(this.pos, target, this.onPath);
        if (!req.done) this.pending = req;
    }

    /** 丢掉当前路径和等待中的寻路（之后要重新寻路） */
    private dropPath() {
        this.cancelPath();
        this.reach.lost();
    }

    /** 追击用追击色，其他（含回家）用平时的颜色 */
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
        this.dropPath();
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
        const s = (1 - (1 - DEATH_END_SCALE) * t) * this.scaleMul;
        this.deathPos.setValue(this.pos.x, groundY(this.pos.x, this.pos.z) - DEATH_SINK * this.size * t, this.pos.z);
        this.deathRot.setValue(DEATH_TILT_DEG * tilt * (2 - tilt), this.heading * 180 / Math.PI, 0);
        this.hitScale.setValue(s, s, s);
        this.node.transform.position = this.deathPos;
        this.node.transform.localRotationEuler = this.deathRot;
        this.node.transform.localScale = this.hitScale;
        return this.deathT >= DEATH_TIME;
    }

    /**
     * 回收（死亡动画播完，或所在块被卸载）：停止一切、收起预警圈、隐藏模型。之后由 MonsterManager 把 model 还回对象池；
     * 这个 Monster 对象不再使用（dead = true，还持有它的箭和瞄准会放手）
     */
    recycle() {
        this.dead = true;
        this.brain.kill();
        this.releaseTelegraph();
        this.dropPath();
        this.slideLeft = 0;
        this.flashLeft = 0;
        this.hitTimer = 0;
        // 元素眼睛复位，模型还回池后下次复用时不带上一只怪的颜色（3.4）
        this.eye.meshRenderer.sharedMaterial = this.eyeMat;
        this.node.active = false;
    }
}
