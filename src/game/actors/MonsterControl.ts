/**
 * 怪物每帧决策的接线层（1.10a 第 1 次复核后从 Monster、MonsterManager 里抽出来）：
 * - ReachTracker：追击 / 回家寻路的结果和"有没有走到最近处"，决定徘徊计时什么时候走（复核必须修改 1）、
 *   出生点到不了时直接算到家（复核建议 5）
 * - returnStep：回家途中回血、到家判定、到家回满
 * - ChaseDirector：每只怪每帧的追击名额申请和释放、主角倒地、即将命中时间（onWindup），并调用怪物自己的 update
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），tools/test/monster.test.ts 用假怪物 + 真 MonsterBrain 测试。
 * Monster 和 MonsterManager 只是调用这里，不再自己写这些判断。
 */
import { quality } from "../../core/Quality";
import { RETURN_ARRIVE } from "../../data/Monsters";
import { capsFor } from "../../data/Quality";
import type { Vec2 } from "../../world/PathFinder";
import { rockFlightTime } from "../../world/Projectiles";
import { ChaseSlots, MonsterBrain, returnRegen } from "./MonsterBrain";

/**
 * Monster.update 的结果，由 MonsterManager 处理（算伤害、扔石头）：
 * - none：没事
 * - biteHit：扑咬前摇结束，咬中了主角
 * - throw：投石前摇结束，该扔石头了（落点预警圈用 takeTelegraph() 取走）
 * - chargeHit：冲刺途中撞中主角（3.15，一次冲刺最多一次）
 * - explode：自爆前摇结束（3.15）：MonsterManager 判定范围伤害，然后让它死掉
 */
export type MonsterAction = "none" | "biteHit" | "throw" | "chargeHit" | "explode";

/** 主角的状态（结构接口，game/actors/Player 满足；计划修订 #28）：倒地时追击它的怪物放弃 */
export interface MonsterPlayerState {
    readonly dead: boolean;
}

// ---------------- 寻路结果和"走到了最近处" ----------------

/** 寻路请求的用途 */
export type PathPurpose = "chase" | "home" | "wander";

/**
 * 记录一只怪当前路径的来历（每只怪一个，Monster 持有）。
 * Monster 在发出寻路（requested）、收到结果（resolved）、路径被丢掉（lost：击退、换状态、cancelPath）、
 * 拿到追击名额（startChase）时通知它，再用它回答：
 * - reachable：够不够得着主角 = 主角所在格子可走 且 最近一次追击寻路到达了主角处。
 *   主角从不可走的格子踩回可走的格子时，先按够得着处理（徘徊计时立即清零），旧的追击寻路结果作废，等下一次追击寻路的结果再更新
 * - loitering：这一帧要不要累加徘徊时间。规则（复核必须修改 1）：
 *   这次追击里第一次"停在最近处"（一次追击寻路已经返回、之后没丢路径也没发新寻路、路径走完、不在等结果）之前不计时：
 *   拿到名额的第一帧（还没寻过路）、路上被击退、路上重新寻路都不算到达。第一次到达之后一直计时，
 *   之后在岸边被击退、重新寻路、等寻路结果都继续计（这就是"在岸边徘徊"，主角在水里连射也是满 5 秒放弃）。
 *   主角变得够得着（reachable）或重新开始追击（startChase）时清掉"已到达"，下次要重新走到最近处才开始计
 * - homePathDone：回家寻路已返回（不是分段路径）、之后没丢路径、路径已走完。这时已经站在离出生点最近的能到的地方
 *   （出生点不可走时寻路会换成附近的可走格子，或只走到最近处），再找一次结果也一样，直接算到家（复核建议 5）
 */
export class ReachTracker {
    /** 最近一次追击寻路到达了主角所在处（没寻过路时按到达） */
    chaseReached = true;
    private purpose: PathPurpose | null = null;
    /** 当前路径来自一次已经返回的追击寻路 */
    private chaseSettled = false;
    /** 这次追击已经走到过够得着的最近处（徘徊计时开始） */
    private arrived = false;
    /** 上一次 reachable 调用时主角站的格子可走 */
    private lastOnWalkable = true;
    /** 当前路径来自一次已经返回的、完整的（不是分段的）回家寻路 */
    private homeSettled = false;

    /** 拿到追击名额（开始一次新的追击）：之前的追击结果作废 */
    startChase() {
        this.chaseReached = true;
        this.chaseSettled = false;
        this.arrived = false;
    }

    /** 发出了一次寻路（之前的路径和等待中的请求作废） */
    requested(purpose: PathPurpose) {
        this.purpose = purpose;
        this.chaseSettled = false;
        this.homeSettled = false;
    }

    /**
     * 寻路返回。ok = 有路径；reached = 路径通到目标（false = 只到最近处）；
     * partial = 只是去远处目标的一段（PathResult.partial，回家时走完这一段还要继续找）
     */
    resolved(ok: boolean, reached: boolean, partial = false) {
        if (this.purpose === "chase") {
            this.chaseReached = ok && reached;
            this.chaseSettled = true;
        } else if (this.purpose === "home") {
            this.homeSettled = !partial;
        }
        this.purpose = null;
    }

    /** 路径被丢掉（击退、失去名额、开始回家、到家）：要重新寻路后才算数 */
    lost() {
        this.purpose = null;
        this.chaseSettled = false;
        this.homeSettled = false;
    }

    /** 每帧调用一次（会记录主角是否刚上岸） */
    reachable(playerOnWalkable: boolean): boolean {
        if (playerOnWalkable && !this.lastOnWalkable) { this.chaseReached = true; this.chaseSettled = false; }
        this.lastOnWalkable = playerOnWalkable;
        return this.chaseReached && playerOnWalkable;
    }

    /** 这一帧停在了够得着的最近处（pathEmpty = 路径走完，pending = 正在等寻路结果） */
    atNearest(pathEmpty: boolean, pending: boolean): boolean {
        return this.chaseSettled && pathEmpty && !pending;
    }

    /**
     * 这一帧要不要累加徘徊时间（每帧调用一次，会更新"已到达"）。reachable = 这一帧够得着主角（见 reachable）。
     * 第一次停在最近处之后一直为 true，直到主角够得着或重新开始追击
     */
    loitering(reachable: boolean, pathEmpty: boolean, pending: boolean): boolean {
        if (reachable) { this.arrived = false; return false; }
        if (!this.arrived && this.atNearest(pathEmpty, pending)) this.arrived = true;
        return this.arrived;
    }

    /** 这次追击已经走到过最近处（DEBUG、测试） */
    get hasArrived(): boolean { return this.arrived; }

    /**
     * 追击中要不要重新寻路（频率限制由调用方管）：主角移动超过 2 米（playerMoved），或路径走完了。
     * 例外：已经停在最近处、主角站在不可走的格子上（水里、山上）、也没怎么动，就不再反复寻路
     * （结果不会变，只会白白占用寻路预算）。主角一踩上可走的格子就照常重新寻路，判断是否够得着
     */
    needsChaseRepath(pathEmpty: boolean, playerMoved: boolean, playerOnWalkable: boolean): boolean {
        if (playerMoved) return true;
        return pathEmpty && !(this.chaseSettled && !playerOnWalkable);
    }

    /** 回家寻路已经返回、路径也走完了（已经在能走到的离出生点最近处） */
    homePathDone(pathEmpty: boolean, pending: boolean): boolean {
        return this.homeSettled && pathEmpty && !pending;
    }
}

// ---------------- 回家 ----------------

/**
 * 回家途中推进一帧（每帧，含僵直和滑动中）：按 MonsterBrain.returnRegen 的速度回血；
 * 离出生点 RETURN_ARRIVE 米以内、回家超时、或回家路径已经走完（pathDone，出生点本身不可走时停在最近处）就算到家：
 * brain.endReturn()，回满血。返回新的生命值；到家后 brain.returning 变为 false（调用方据此停下、恢复闲逛）。
 * 不在回家时原样返回
 */
export function returnStep(brain: MonsterBrain, hp: number, maxHp: number, dt: number, homeDist: number, pathDone: boolean): number {
    if (!brain.returning) return hp;
    if (homeDist <= RETURN_ARRIVE || brain.returnTimedOut || pathDone) {
        brain.endReturn();
        return maxHp;
    }
    return returnRegen(hp, maxHp, dt);
}

// ---------------- 每只怪每帧的追击名额、即将命中时间 ----------------

/** ChaseDirector 驱动的怪物（Monster 满足） */
export interface DirectedMonster<P> {
    readonly id: number;
    readonly brain: MonsterBrain;
    readonly pos: Readonly<Vec2>;
    /** 离出生点的水平距离（米） */
    readonly homeDist: number;
    /** 这一帧刚开始攻击前摇（update 之后读） */
    readonly windupStarted: boolean;
    update(dt: number, player: Vec2, dist: number, paths: P, granted: boolean, playerOnWalkable: boolean): MonsterAction;
}

/**
 * 每只怪每帧的决策（MonsterManager.update 对每只活怪调用 step）：
 * 1. 想追（brain.wantsChase：放弃距离、徘徊、主角倒地、冷静期）就向 ChaseSlots 申请名额，不想追就当帧释放
 * 2. 调用怪物自己的 update（寻路、移动、攻击）
 * 3. 这一帧开始前摇：通知 onWindup，扑咬、自爆 = 前摇，投石 = 前摇 + 石头飞行时间（计划修订 #62），冲锋 = 前摇 + 冲过当前距离的时间（3.15）
 * 主角状态（playerState）、即将命中回调（onWindup）由组装根通过 MonsterManager 的同名属性设置。
 */
export class ChaseDirector {
    /** 主角状态；null = 按一直活着处理 */
    playerState: MonsterPlayerState | null = null;
    /** 怪物开始攻击前摇时调用，timeToHit 是离命中的秒数（极限闪避） */
    onWindup: ((timeToHit: number) => void) | null = null;
    /** 仇恨距离倍数（任务 4.2 雾天 0.6，MonsterManager.aggroMul 转进来）；null = 1 */
    aggroMul: (() => number) | null = null;
    readonly slots: ChaseSlots;

    /**
     * @param walkable 世界坐标是否可走（NavGrid.walkableWorld）：主角站的格子不可走 = 怪物够不着
     * @param slots 追击名额，默认上限按画质档位现读（data/Quality 的 chasers：8/8/6）
     * @param rockFlight 石头飞 dist 米的时间，默认 world/Projectiles 的 rockFlightTime（和石头实际飞行同一个公式）
     */
    constructor(private readonly walkable: (x: number, z: number) => boolean,
        slots?: ChaseSlots,
        private readonly rockFlight: (dist: number) => number = rockFlightTime) {
        this.slots = slots ?? new ChaseSlots(() => capsFor(quality.tier).chasers);
    }

    /**
     * 推进一只怪一帧，返回它这一帧的动作（交给 MonsterManager 算伤害、扔石头）。
     * notifyWindup = false：这一帧开始前摇也不通知 onWindup（5.6a 影分身吸引仇恨：打的是分身，主角翻滚不该算完美闪避，5.C 复核必须修 M1）
     * targetHidden = true：看不见目标（5.6b 后跃「迷雾」：主角站在烟雾里）。没在追、没被打过的怪不因仇恨距离开始追；已经在追的照常追
     */
    step<P>(m: DirectedMonster<P>, dt: number, player: Vec2, paths: P, notifyWindup = true, targetHidden = false): MonsterAction {
        const dx = player.x - m.pos.x, dz = player.z - m.pos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const playerDead = this.playerState ? this.playerState.dead : false;
        const onWalkable = this.walkable(player.x, player.z);
        let granted = false;
        // 雾天（4.2）：仇恨距离 × 倍数，等价于把"到主角的距离"除以倍数（只影响 wantsChase 的仇恨判断：没在追、没被打过的怪才看它）
        const am = this.aggroMul ? this.aggroMul() : 1;
        const seen = targetHidden ? Infinity : am === 1 || !(am > 0) ? dist : dist / am;
        if (m.brain.wantsChase(seen, m.homeDist, playerDead, onWalkable)) granted = this.slots.want(m.id);
        else this.slots.release(m.id);
        const act = m.update(dt, player, dist, paths, granted, onWalkable);
        if (notifyWindup && m.windupStarted && this.onWindup) this.onWindup(m.brain.hitDelay(dist, this.rockFlight));
        return act;
    }

    /** 怪物死亡或被回收：交还名额、离开队伍 */
    remove(id: number) {
        this.slots.release(id);
    }

    clear() {
        this.slots.clear();
    }
}
