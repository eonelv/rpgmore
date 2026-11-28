/**
 * 命中反馈（设计 01 §6，任务 1.3）：监听 GameEvents 的 monsterHit、monsterKilled、playerHurt，
 * 按命中档位触发顿帧（core/TimeScale）、镜头震动（world/CameraRig.shake）、怪物受击闪白和击退（HitReactor），
 * 并把"该显示一个伤害数字"通知给监听者（ui/DamageText 订阅 onDamage）。
 *
 * 档位（data/Feedback 的 HitTier）：
 * - heavy：满蓄（事件的 heavy 字段）或击杀
 * - crit：暴击（事件的 crit 字段）
 * - normal：其余
 * 现在的 monsterHit / monsterKilled 还没有 crit、heavy 等字段（由规划者按 docs/进度/1.3.md 的集成说明加到 core/GameEvents），
 * 这里按"字段可能不存在"读取：不存在时按普通命中处理，所以现在就能编译、行为也正确（普攻无顿帧、无震动）。
 *
 * 为什么伤害数字走回调而不是 ui 自己监听事件：档位判断和合并依据只在这里算一次，ui 只负责画；
 * game/ 不能 import ui/（实现计划 §2.1），所以用一个函数字段，由 ui/DamageText 在构造时挂上。
 *
 * 受击闪白和击退要改 Monster（任务 1.4）。这里只定义 HitReactor 接口和查找回调 findReactor：
 * 没有设置 findReactor（或找不到目标）时不闪白、不击退，其余反馈照常。
 *
 * 只依赖 core/、data/、world/ 的结构接口（CameraRig 满足 ShakeSink），不 import 其他 game/ 子目录的具体类（计划修订 #28）。
 */
import { registerReadout } from "../../core/Debug";
import { knockbackBonus } from "../../data/Elements";
import { EventMap, events } from "../../core/GameEvents";
import { TimeScale } from "../../core/TimeScale";
import { Vec2 } from "../../core/Types";
import {
    HIT_FEEDBACK, HIT_STOP_SCALE, HitTier, PLAYER_HURT_SHAKE, PLAYER_HURT_SHAKE_TIME,
} from "../../data/Feedback";

/** 镜头震动的接收方（world/CameraRig 满足这个接口） */
export interface ShakeSink {
    shake(strength: number, duration: number): void;
}

/**
 * 能被命中反馈驱动的目标（任务 1.4 由 Monster 实现）。
 * - flash(sec)：受击闪白 sec 秒
 * - knockback(dx, dz, dist)：沿水平方向 (dx, dz)（已归一化）击退 dist 米；怎么移动（瞬移/滑动、撞墙）由实现方决定
 */
export interface HitReactor {
    flash(sec: number): void;
    knockback(dx: number, dz: number, dist: number): void;
}

/**
 * 命中事件里 1.3 需要、但 GameEvents 还没有的可选字段（集成说明里请规划者加到 monsterHit 和 monsterKilled）。
 * 全部可选：缺少时按普通命中、无方向处理。
 */
export interface HitExtra {
    /** 这一击是暴击 */
    crit?: boolean;
    /** 这一击是满蓄射击 */
    heavy?: boolean;
    /** 怪物的唯一编号：伤害数字按它合并、findReactor 按它找目标；没有时按种类 + 位置合并 */
    id?: number;
    /** 命中方向（水平，箭的飞行方向，不必归一化）：击退沿这个方向；没有时用"主角 → 怪物"的方向 */
    dir?: Vec2;
    /** 这一击的元素（3.4）：风箭的击退 +1 米，伤害数字按元素取色；没有或 "none" 按无元素 */
    element?: string;
    /** 这一击叠几层元素（3.4，HitInfo.elementStacks 原样转过来）：0 = 燃烧跳伤、反应伤害这类附带伤害，不击退 */
    elementStacks?: number;
}

/** 命中事件（带可选字段） */
export type MonsterHitEvent = EventMap["monsterHit"] & HitExtra;
/** 击杀事件（带可选字段；dmg 是最后一击的伤害，没有时不显示伤害数字） */
export type MonsterKilledEvent = EventMap["monsterKilled"] & HitExtra & { dmg?: number };

/**
 * 伤害数字通知。key 是合并依据：有怪物编号时为编号，否则为 null（按 kind + 位置合并）。
 * x、z 是怪物位置（米）。回调里不要保存 pos 引用（事件对象由发送方创建，可能复用）。
 */
export type DamageListener = (x: number, z: number, dmg: number, tier: HitTier, kind: string, key: number | null, element?: string) => void;

/** HitFeedback 的依赖 */
export interface HitFeedbackDeps {
    time: TimeScale;
    camera: ShakeSink;
    /** 主角位置（读取用，不保存副本）。没有命中方向时击退方向用"主角 → 怪物" */
    playerPos?: Vec2 | null;
}

export class HitFeedback {
    /** 查找命中目标（任务 1.4 设置）：返回 null = 不闪白不击退 */
    findReactor: ((e: MonsterHitEvent | MonsterKilledEvent) => HitReactor | null) | null = null;
    /** 伤害数字通知（ui/DamageText 设置） */
    onDamage: DamageListener | null = null;

    private time: TimeScale;
    private camera: ShakeSink;
    private playerPos: Vec2 | null;
    /** 各档位触发次数（DEBUG 读数） */
    private counts = { normal: 0, crit: 0, heavy: 0 };
    private unregister: () => void;

    constructor(deps: HitFeedbackDeps) {
        this.time = deps.time;
        this.camera = deps.camera;
        this.playerPos = deps.playerPos || null;
        events.on("monsterHit", this, e => this.onHit(e, false));
        events.on("monsterKilled", this, e => this.onHit(e, true));
        events.on("playerHurt", this, () => this.onPlayerHurt());
        this.unregister = registerReadout("命中反馈", () =>
            `普 ${this.counts.normal} 暴 ${this.counts.crit} 重 ${this.counts.heavy}，时间 ${this.time.describe()}`);
    }

    /** 命中档位：满蓄或击杀 > 暴击 > 普攻 */
    static tierOf(e: HitExtra, killed: boolean): HitTier {
        if (killed || e.heavy) return "heavy";
        if (e.crit) return "crit";
        return "normal";
    }

    destroy() {
        events.offAll(this);
        this.unregister();
        this.findReactor = null;
        this.onDamage = null;
    }

    private onHit(e: MonsterHitEvent | MonsterKilledEvent, killed: boolean) {
        const tier = HitFeedback.tierOf(e, killed);
        const fb = HIT_FEEDBACK[tier];
        this.counts[tier]++;
        if (fb.hitStop > 0) this.time.hitStop(fb.hitStop, HIT_STOP_SCALE);
        if (fb.shake > 0) this.camera.shake(fb.shake, fb.shakeTime);

        const reactor = this.findReactor ? this.findReactor(e) : null;
        if (reactor) {
            reactor.flash(fb.flash);
            this.knockback(reactor, e, fb.knockback);
        }

        if (this.onDamage && typeof e.dmg === "number" && e.dmg > 0) {
            this.onDamage(e.pos.x, e.pos.z, e.dmg, tier, e.kind, typeof e.id === "number" ? e.id : null, e.element);
        }
    }

    /** 击退方向：事件给的命中方向 > 主角指向怪物 > 不击退。风箭额外击退 +1 米（3.4，设计 04 §2.1） */
    private knockback(reactor: HitReactor, e: MonsterHitEvent | MonsterKilledEvent, dist: number) {
        // 附带伤害（燃烧每跳、火旋）不击退，否则燃烧每秒把怪往外推 0.3 米
        if (e.elementStacks === 0) return;
        const total = dist + knockbackBonus(e.element);
        if (!(total > 0)) return;
        let dx = 0, dz = 0;
        if (e.dir) { dx = e.dir.x; dz = e.dir.z; }
        else if (this.playerPos) { dx = e.pos.x - this.playerPos.x; dz = e.pos.z - this.playerPos.z; }
        const len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 0)) return;
        reactor.knockback(dx / len, dz / len, total);
    }

    /** 主角受击：轻微震屏（屏幕泛红由 ui/HurtFlash 负责，0.3 秒无敌归 1.7，方向指示归 1.8） */
    private onPlayerHurt() {
        this.camera.shake(PLAYER_HURT_SHAKE, PLAYER_HURT_SHAKE_TIME);
    }
}
