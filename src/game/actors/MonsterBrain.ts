/**
 * 怪物的战斗决策（任务 1.4）：仇恨（要不要追）、攻击（扑咬 / 投石的前摇和冷却）、受击僵直、死亡。
 * 另有同时追击名额 ChaseSlots（设计 01 §7"同时追击玩家的怪物上限 8 只，其余排队"）、扑咬的判定函数、
 * 活跃怪物上限 ChunkSpawnGate（设计 23 §3）。
 *
 * 1.10a（设计 01 §7）：
 * - 放弃追击按怪物离自己出生点的距离判断（超过 leash 放弃），不再按离主角的距离
 * - 够不着主角（主角站在怪物走不到的格子上，或寻路到不了）：走到最近处后在附近徘徊，满 LOITER_GIVE_UP（5）秒放弃
 * - 主角倒地：正在追或被打过的怪全部放弃
 * - 放弃后回出生点（returning）：途中不想追、挨打也不还手，按 RETURN_REGEN_RATE 回血，到家回满（Monster 负责移动和回血）
 * - 投石的"即将命中"时间 = 前摇 + 石头飞行时间（hitDelay，计划修订 #62）
 * - 第 1 次复核后：徘徊从第一次走到最近处开始计（tick 的 loitering，由 MonsterControl 的 ReachTracker 算）；
 *   因够不着放弃后进入"冷静期"（calm），期间不因仇恨距离重新追，见 wantsChase、provoke
 * - ChaseSlots、ChunkSpawnGate 的上限可以是函数，每次现读（按画质档位，data/Quality）
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），tools/test/monster.test.ts 直接测试。
 * 寻路、移动、模型、预警圈由 game/actors/Monster.ts 按这里的结果去做。
 *
 * 随机数（攻击冷却的抖动，实现计划 §3.1 第 1 条允许 Math.random）由构造参数传入，测试可以固定。
 *
 * 3.15（设计 09 §2）：
 * - 冲锋 charge：主角进入 CHARGE_START_RANGE 开始前摇 0.6 秒（chargeStart）→ 前摇结束（chargeRelease）进入冲刺（dashing），
 *   冲刺由 Monster 移动和判定，冲完或撞墙时调用 endCharge(撞墙)；撞墙眩晕 CHARGE_WALL_STUN（2 秒）。冲刺中失去名额也冲完
 * - 自爆 explode：主角进入 EXPLODE_TRIGGER 开始前摇 1 秒（explodeStart）→ 结束（explodeEnd）时 Monster 报告 "explode"，
 *   由 MonsterManager 判定范围伤害并让它死掉。前摇中被打死（kill）就不会有 explodeEnd：远处击杀不爆
 */
import {
    ATTACK_CD_JITTER, BITE_CD, BITE_HIT_PAD, BITE_REACH, BITE_START_RANGE, BITE_WINDUP, CHARGE_CD, CHARGE_SPEED, CHARGE_START_RANGE,
    CHARGE_WALL_STUN, CHARGE_WINDUP, EXPLODE_TRIGGER, EXPLODE_WINDUP, INITIAL_CD_MIN, LOITER_GIVE_UP,
    RETURN_REGEN_RATE, RETURN_TIMEOUT, UNREACHABLE_REAGGRO_CD, UNREACHABLE_REPROVOKE_MAX,
} from "../../data/Monsters";
import { AttackKind, THROW_WINDUP, UnitDef } from "../../data/Units";

/** 决策用到的种类配置（UnitDef 满足） */
export type BrainConfig = Pick<UnitDef, "attacks" | "aggro" | "leash" | "throwRange" | "throwCd">;

/**
 * tick() 的结果：
 * - biteStart / throwStart：这一帧开始前摇（画预警圈）
 * - biteEnd：扑咬前摇结束，这一帧判定是否咬中
 * - throwRelease：投石前摇结束，这一帧扔出石头
 * - cancel：前摇被打断（失去追击名额），收起预警圈
 * - chargeStart / chargeRelease：冲锋前摇开始 / 结束（开始冲刺，3.15）
 * - explodeStart / explodeEnd：自爆前摇开始 / 结束（这一帧爆炸，3.15）
 */
export type BrainEvent = "none" | "biteStart" | "biteEnd" | "throwStart" | "throwRelease" | "cancel"
    | "chargeStart" | "chargeRelease" | "explodeStart" | "explodeEnd";

/**
 * 行为插件（5.0 接口先行）：每种怪的特殊行为（潜伏、飞行、隐身、定身、毒孢子等），由 5.8 按 UnitDef.behavior 实现。
 * 插件改的是 Monster.mods（结构接口 BehaviorHost，不 import Monster），决策仍在 MonsterBrain。
 * 纯逻辑，不依赖 Laya；Monster.update 在 brain.tick 之前调用 update，hurt 时调用 onHit，die 时调用 onDeath。
 */
export interface BehaviorHost {
    readonly brain: MonsterBrain;
    /** Monster.mods（只用到其中一部分字段时也传整个对象） */
    readonly mods: {
        speedMul: number; atkSpeedMul: number; atkMul: number; rooted: number;
        hidden: boolean; revealedBy: number; shield: number; elementImmune: string;
        controlImmune: boolean; abilities: number;
    };
    readonly pos: { x: number; z: number };
}

export interface BehaviorPlugin {
    /** 每帧调用（敌人 dt），在 brain.tick 之前；dist 是到主角的距离（米） */
    update?(host: BehaviorHost, dt: number, dist: number): void;
    /** 挨打时调用（扣血之前）；返回 true = 这一下被插件吃掉（例如潜伏中第一下只是惊醒），不扣血 */
    onHit?(host: BehaviorHost, damage: number): boolean;
    /** 死亡开始时调用（毒孢子区、分裂之类） */
    onDeath?(host: BehaviorHost): void;
}

export class MonsterBrain {
    /** 这一帧有追击名额、正在追击 */
    chasing = false;
    /** 被打过：离出生点不超过放弃距离时一直想追（即使主角在仇恨距离外） */
    provoked = false;
    /** 放弃了追击、正在回出生点（1.10a）：不想追，挨打不还手。到家时由 Monster 调用 endReturn */
    returning = false;
    /**
     * 能不能走到主角身边（Monster 每帧按"主角所在格子可走 且 最近一次追击寻路到达了目标"设置）。
     * false = 主角在水里、山上等怪物走不到的地方，怪物走到最近处后开始计徘徊时间
     */
    reachable = true;
    /**
     * 已经徘徊了多久（秒）：追击中、够不着主角、并且 tick 的 loitering 为 true（已经走到过最近处）时累加，否则不变。
     * 主角回到能走到的地方（reachable）或失去名额时清零
     */
    loiter = 0;
    /**
     * 冷静期：因够不着主角放弃后，不因仇恨距离重新追（被打仍可能追，见 provoke）。
     * calmUntilLand = 放弃时主角在不可走的格子上（水里、山上），一直持续到主角站回可走的格子；
     * calmLeft = 放弃时主角在可走的格子上（岛上、寻路范围外），按 UNREACHABLE_REAGGRO_CD 倒计时（秒，敌人 dt）
     */
    calmUntilLand = false;
    calmLeft = 0;
    /** 这次冷静期里被打后重新追了几次（上限 UNREACHABLE_REPROVOKE_MAX，冷静期结束时清零） */
    calmProvokes = 0;
    /** 这次回家已经走了多久（秒） */
    returnTime = 0;
    /** 正在前摇的攻击；null = 没在攻击 */
    attack: AttackKind | null = null;
    /** 当前前摇已经进行了多久（秒） */
    windup = 0;
    /** 受击僵直剩余（秒）：不能移动、不能开始新的攻击 */
    stun = 0;
    /** 已死（死亡动画中或已回收）：不再追击、攻击、移动 */
    dead = false;
    /** 冲锋的冲刺阶段（前摇结束之后、endCharge 之前，3.15）：attack 仍是 "charge"，不能自己移动 */
    dashing = false;

    private biteCd = 0;
    private throwCd: number;
    private chargeCd = 0;
    private readonly canBite: boolean;
    private readonly canThrow: boolean;
    private readonly canCharge: boolean;
    private readonly canExplode: boolean;
    /**
     * 最近一次 tick 的攻速倍数（5.4 复核退回 17）：hitDelay、progress 按它缩放，和前摇实际消耗的时间一致。
     * 默认 1，没 tick 过时和原来完全一样；迅捷词缀（mods.atkSpeedMul）由 Monster.update 传进来
     */
    private timeMul = 1;

    constructor(private readonly cfg: BrainConfig, private readonly rand: () => number = Math.random) {
        this.canBite = cfg.attacks.indexOf("bite") >= 0;
        this.canThrow = cfg.attacks.indexOf("throw") >= 0;
        this.canCharge = cfg.attacks.indexOf("charge") >= 0;
        this.canExplode = cfg.attacks.indexOf("explode") >= 0;
        // 刚生成时冷却取 冷却 × (0.5 ~ 1)，同一块刷出的怪不会同时扔（沿用原代码）
        this.throwCd = cfg.throwCd * (INITIAL_CD_MIN + rand() * (1 - INITIAL_CD_MIN));
    }

    /** 当前前摇的总时长（秒）；没在攻击时为 0 */
    get windupTime(): number {
        if (this.attack === "bite") return BITE_WINDUP;
        if (this.attack === "throw") return THROW_WINDUP;
        if (this.attack === "charge") return CHARGE_WINDUP;
        if (this.attack === "explode") return EXPLODE_WINDUP;
        return 0;
    }

    /**
     * 当前攻击离命中还有多久（秒），在前摇开始的那一帧给主角的极限闪避用（计划修订 #62）：
     * 扑咬 = 前摇；投石 = 前摇 + 石头飞 dist 米的时间（rockFlight 由调用方传入 world/Projectiles 的 rockFlightTime）。
     * 前摇部分按最近一次 tick 的攻速倍数缩短（5.4 复核退回 17，迅捷词缀）；倍数 1 时和原来完全一样。
     * 石头飞行时间和冲刺时间不受攻速影响。没在攻击时为 0
     */
    hitDelay(dist: number, rockFlight: (dist: number) => number): number {
        const mul = this.timeMul > 0 ? this.timeMul : 1;
        if (this.attack === "throw") return THROW_WINDUP / mul + rockFlight(dist);
        // 冲锋：前摇 + 按冲刺速度跑完当前距离（3.15）
        if (this.attack === "charge") return CHARGE_WINDUP / mul + dist / CHARGE_SPEED;
        return this.windupTime / mul;
    }

    /**
     * 前摇进度（0~1）；没在攻击时为 0。
     * windup 本身按 atkDt（已乘攻速倍数）累加，和 windupTime 同一个"攻击时间"单位，所以直接相除就对：
     * 迅捷 ×1.4 时 0.3 真实秒 → windup 0.42 → 进度 0.7。不能再除以 timeMul，否则加速被算两次（5.4 复核退回 17）
     */
    get progress(): number {
        const t = this.windupTime;
        return t > 0 ? Math.min(1, this.windup / t) : 0;
    }

    /** 能不能自己移动（寻路、闲逛）：没死、没在僵直、没在前摇 */
    get canMove(): boolean {
        return !this.dead && this.stun <= 0 && this.attack === null;
    }

    /** 在冷静期里（因够不着放弃之后） */
    get calm(): boolean {
        return this.calmUntilLand || this.calmLeft > 0;
    }

    /**
     * 被打了：开始想追主角。回家途中不理会；冷静期里最多理会 UNREACHABLE_REPROVOKE_MAX（1）次，
     * 之后挨打也不追，直到冷静期结束（主角在水里一直射也不会无限来回）
     */
    provoke() {
        if (this.dead || this.returning || this.provoked) return;
        if (this.calm) {
            if (this.calmProvokes >= UNREACHABLE_REPROVOKE_MAX) return;
            this.calmProvokes++;
        }
        this.provoked = true;
    }

    /** 受击僵直 sec 秒（和剩余的取较长者，不累加） */
    stagger(sec: number) {
        if (!this.dead) this.stun = Math.max(this.stun, sec);
    }

    /**
     * 放弃追击、开始回家：清掉仇恨和徘徊计时。正在前摇的攻击在下一次 tick 因为没有名额而取消。
     * 追击名额由 ChaseDirector 在 wantsChase 返回 false 的同一帧释放。
     * unreachable = 因够不着主角放弃：开始冷静期，playerOnWalkable 决定持续到主角上岸还是按时间倒数
     */
    giveUp(unreachable = false, playerOnWalkable = true) {
        if (this.dead) return;
        if (unreachable) {
            if (playerOnWalkable) this.calmLeft = Math.max(this.calmLeft, UNREACHABLE_REAGGRO_CD);
            else this.calmUntilLand = true;
        }
        this.returning = true;
        this.returnTime = 0;
        this.chasing = false;
        this.provoked = false;
        this.loiter = 0;
        this.reachable = true;
    }

    /** 回家超过 RETURN_TIMEOUT 秒（路被堵住等）：Monster 据此直接算到家 */
    get returnTimedOut(): boolean {
        return this.returning && this.returnTime >= RETURN_TIMEOUT;
    }

    /** 到家了：之后重新按仇恨距离判断 */
    endReturn() {
        this.returning = false;
        this.returnTime = 0;
    }

    /**
     * 冲刺结束（Monster 冲完距离或撞到不可走的格子时调用，3.15）：清掉攻击、开始冲锋冷却；
     * hitWall = 撞墙，眩晕 CHARGE_WALL_STUN 秒（设计 09 §3 野猪"冲锋撞树会眩晕 2 秒"）。不在冲刺时无效
     */
    endCharge(hitWall: boolean) {
        if (!this.dashing) return;
        this.dashing = false;
        this.attack = null;
        this.windup = 0;
        this.chargeCd = this.jitter(CHARGE_CD);
        if (hitWall) this.stagger(CHARGE_WALL_STUN);
    }

    /** 死亡：清掉追击和攻击。返回死时是否正在前摇（调用方要收起预警圈） */
    kill(): boolean {
        const wasAttacking = this.attack !== null;
        this.dead = true;
        this.dashing = false;
        this.chasing = false;
        this.provoked = false;
        this.returning = false;
        this.loiter = 0;
        this.clearCalm();
        this.attack = null;
        this.windup = 0;
        this.stun = 0;
        return wasAttacking;
    }

    /**
     * 想不想追主角（设计 01 §7）。dist 是到主角的水平距离，homeDist 是离自己出生点的水平距离（米），
     * playerDead = 主角倒地，playerOnWalkable = 主角站在可走的格子上（结束"等主角上岸"的冷静期）。
     * 下面几种情况放弃追击（giveUp，开始回家）并返回 false：
     * - 离出生点超过放弃距离 leash
     * - 够不着主角，已经徘徊满 LOITER_GIVE_UP 秒
     * - 主角倒地
     * 这三条都只对正在追或被打过的怪生效（没在追的照常闲逛）。回家途中、主角倒地时一律不想追。否则正在追、被打过、或主角进入仇恨距离就想追。
     * 想追不等于能追，名额由 ChaseSlots 分配。
     * 冷静期里（因够不着放弃之后）不因仇恨距离开始追，只有被打（provoke）才追。
     */
    wantsChase(dist: number, homeDist: number, playerDead = false, playerOnWalkable = true): boolean {
        if (this.calmUntilLand && playerOnWalkable) this.clearCalm();
        if (this.dead || this.returning) return false;
        const engaged = this.chasing || this.provoked;
        // 只有正在追或被打过的才会"放弃"；没在追的怪闲逛到放弃距离外（刷怪点半径比 leash 大时）不算
        if (engaged) {
            const unreachable = this.loiter >= LOITER_GIVE_UP;
            if (homeDist > this.cfg.leash || unreachable || playerDead) {
                this.giveUp(unreachable && !playerDead, playerOnWalkable);
                return false;
            }
        }
        // 已经在放弃距离外的怪不开始追（否则下一帧就会放弃，来回切换）
        if (playerDead || homeDist > this.cfg.leash) return false;
        return engaged || (dist < this.cfg.aggro && !this.calm);
    }

    /**
     * 推进 dt 秒（敌人 dt）。dist 是到主角的距离（米），granted = 这一帧有没有追击名额，
     * loitering = 这次追击已经走到过够得着的最近处（由 MonsterControl 的 ReachTracker.loitering 算）：
     * 够不着主角时只有这样的帧才累加徘徊时间，还在路上时不计。
     * 前摇一旦开始，僵直不会打断它（否则主角每一箭的小击退都能打断扑咬）；只有失去名额或死亡才打断。
     */
    tick(dt: number, dist: number, granted: boolean, loitering = true, timeMul = 1): BrainEvent {
        if (this.dead) return "none";
        // 5.4：迅捷词缀的攻速倍数。冷却和前摇按倍数加快，僵直、徘徊、冷静期不受影响。
        // 记住这次的倍数：hitDelay、progress 按它缩放，和前摇实际消耗的时间一致（5.4 复核退回 17）
        const mul = timeMul > 0 ? timeMul : 1;
        this.timeMul = mul;
        const atkDt = dt * mul;
        if (this.stun > 0) this.stun = Math.max(0, this.stun - dt);
        this.biteCd -= atkDt;
        this.throwCd -= atkDt;
        this.chargeCd -= atkDt;
        this.chasing = granted;
        if (this.returning) this.returnTime += dt;
        if (this.calmLeft > 0) {
            this.calmLeft = Math.max(0, this.calmLeft - dt);
            if (!this.calm) this.calmProvokes = 0;
        }
        if (!granted || this.reachable) this.loiter = 0;
        else if (loitering) this.loiter += dt;

        // 冲刺中（3.15）：一冲到底，失去名额也不停；结束由 Monster 调用 endCharge
        if (this.dashing) return "none";
        if (this.attack !== null) {
            if (!granted) {
                this.attack = null;
                this.windup = 0;
                return "cancel";
            }
            this.windup += atkDt;
            if (this.windup < this.windupTime) return "none";
            const k = this.attack;
            this.attack = null;
            this.windup = 0;
            if (k === "bite") {
                this.biteCd = this.jitter(BITE_CD);
                return "biteEnd";
            }
            if (k === "charge") {
                // 进入冲刺：attack 保持 "charge"、前摇进度停在 1，直到 endCharge
                this.attack = "charge";
                this.windup = CHARGE_WINDUP;
                this.dashing = true;
                return "chargeRelease";
            }
            if (k === "explode") return "explodeEnd";
            this.throwCd = this.jitter(this.cfg.throwCd);
            return "throwRelease";
        }

        if (!granted || this.stun > 0) return "none";
        const inBite = dist <= BITE_START_RANGE;
        if (this.canBite && inBite) {
            if (this.biteCd > 0) return "none";
            this.attack = "bite";
            this.windup = 0;
            return "biteStart";
        }
        if (this.canThrow && this.throwCd <= 0 && dist <= this.cfg.throwRange) {
            this.attack = "throw";
            this.windup = 0;
            return "throwStart";
        }
        if (this.canCharge && this.chargeCd <= 0 && dist <= CHARGE_START_RANGE) {
            this.attack = "charge";
            this.windup = 0;
            return "chargeStart";
        }
        if (this.canExplode && dist <= EXPLODE_TRIGGER) {
            this.attack = "explode";
            this.windup = 0;
            return "explodeStart";
        }
        return "none";
    }

    private clearCalm() {
        this.calmUntilLand = false;
        this.calmLeft = 0;
        this.calmProvokes = 0;
    }

    /** 冷却 × (1 − 浮动 ~ 1 + 浮动) */
    private jitter(cd: number): number {
        return cd * (1 - ATTACK_CD_JITTER + this.rand() * 2 * ATTACK_CD_JITTER);
    }
}

/**
 * 回家途中的回血（1.10a）：每秒回 maxHp × RETURN_REGEN_RATE，不超过 maxHp。返回新的生命值。
 * 到家时 Monster 直接回满
 */
export function returnRegen(hp: number, maxHp: number, dt: number): number {
    return Math.min(maxHp, hp + maxHp * RETURN_REGEN_RATE * dt);
}

// ---------------- 扑咬判定 ----------------

/** 扑咬判定圆的半径（米），也是预警圈的半径 */
export const BITE_RADIUS = BITE_REACH / 2;

/**
 * 扑咬判定圆的圆心：怪物 (mx, mz) 朝 heading（弧度，0 = +Z，和 world/Mover 一致）前方 BITE_RADIUS 米。
 * 前摇开始时算一次并锁定，地面预警圈画在这里。
 */
export function biteCenter(mx: number, mz: number, heading: number, out: { x: number; z: number }) {
    out.x = mx + Math.sin(heading) * BITE_RADIUS;
    out.z = mz + Math.cos(heading) * BITE_RADIUS;
}

/** 前摇结束时主角 (px, pz) 在不在判定圆 (cx, cz) 里（加上主角身体的余量 BITE_HIT_PAD） */
export function biteHits(cx: number, cz: number, px: number, pz: number): boolean {
    const r = BITE_RADIUS + BITE_HIT_PAD;
    const dx = px - cx, dz = pz - cz;
    return dx * dx + dz * dz <= r * r;
}

// ---------------- 同时追击名额 ----------------

/**
 * 同时追击主角的名额（设计 01 §7、设计 23 §3）。上限可以是固定数，也可以是函数（每次 want 时现读，按画质档位）。
 * 上限变小时已经拿到名额的不收回，只是新的拿不到，直到人数降到上限以下。按编号记录：
 * - want(id)：想追。已经有名额 → true；有空名额且排队为空或自己排在最前 → 拿到名额；否则排到队尾（已在队里不重复排）
 * - release(id)：不想追了（放弃追击、死亡、回收）：交还名额或离开队伍
 * 先到先得：空出名额时只给排在最前的那只，后来的不能插队。
 * 不在帧循环里分配：两个数组只在名额变化时增删元素。
 */
export class ChaseSlots {
    private holders: number[] = [];
    private queue: number[] = [];
    private readonly cap: () => number;

    constructor(max: number | (() => number)) {
        this.cap = typeof max === "number" ? () => max : max;
    }

    /** 当前上限（只） */
    get max(): number { return this.cap(); }

    want(id: number): boolean {
        if (this.holders.indexOf(id) >= 0) return true;
        const qi = this.queue.indexOf(id);
        if (this.holders.length < this.cap() && (this.queue.length === 0 || qi === 0)) {
            if (qi === 0) this.queue.shift();
            this.holders.push(id);
            return true;
        }
        if (qi < 0) this.queue.push(id);
        return false;
    }

    release(id: number) {
        const hi = this.holders.indexOf(id);
        if (hi >= 0) this.holders.splice(hi, 1);
        const qi = this.queue.indexOf(id);
        if (qi >= 0) this.queue.splice(qi, 1);
    }

    /** 正在追击的数量 */
    get count(): number { return this.holders.length; }
    /** 排队的数量 */
    get waiting(): number { return this.queue.length; }

    has(id: number): boolean { return this.holders.indexOf(id) >= 0; }

    /** 全部清空（MonsterManager.destroy） */
    clear() {
        this.holders.length = 0;
        this.queue.length = 0;
    }
}

// ---------------- 活跃怪物上限（设计 23 §3"怪物 → 远处的块先不生成"） ----------------

/** 一个推迟刷怪的块 */
export interface DeferredChunk {
    readonly cx: number;
    readonly cz: number;
    readonly key: number;
    /** 推迟时算出的刷怪数（只） */
    readonly planned: number;
}

/**
 * 按活跃怪物上限决定块加载时刷不刷怪（1.10a）。块按"近的先加载"的顺序到来（world/ChunkManager 的加载队列按距离排序），
 * 所以超出上限时被推迟的是远处的块。推迟的块记下来，有空位时（怪被打死、别的块卸载）从离主角最近、放得下的开始补刷。
 * 一个块要么整块刷、要么整块推迟，不刷一半；刷怪位置仍完全由种子决定，补刷和直接刷的结果一样。
 * 上限是函数（画质档位），每次现读。纯逻辑，不依赖 Laya。
 */
export class ChunkSpawnGate {
    private deferred: DeferredChunk[] = [];

    constructor(private readonly cap: () => number) { }

    /** 当前上限（只） */
    get max(): number { return this.cap(); }

    /**
     * 现在能不能刷 planned 只（active 是当前活着的怪物数）。场上一只都没有时总是允许，
     * 否则刷怪数超过上限的块永远刷不出来
     */
    admit(active: number, planned: number): boolean {
        return active === 0 || active + planned <= this.cap();
    }

    /** 推迟这个块（已在列表里则只更新刷怪数） */
    defer(cx: number, cz: number, key: number, planned: number) {
        for (let i = 0; i < this.deferred.length; i++) {
            if (this.deferred[i].key === key) { this.deferred[i] = { cx, cz, key, planned }; return; }
        }
        this.deferred.push({ cx, cz, key, planned });
    }

    /** 块卸载或已经补刷：从推迟列表里去掉。返回它原来在不在列表里 */
    drop(key: number): boolean {
        for (let i = 0; i < this.deferred.length; i++) {
            if (this.deferred[i].key === key) { this.deferred.splice(i, 1); return true; }
        }
        return false;
    }

    /**
     * 现在放得下的推迟块里离 (pcx, pcz)（主角所在的块坐标，可以带小数）最近的一个；没有返回 null。
     * 不从列表里删（补刷成功后调用方 drop）
     */
    nearest(active: number, pcx: number, pcz: number): DeferredChunk | null {
        let best: DeferredChunk | null = null, bestD = Infinity;
        for (const d of this.deferred) {
            if (!this.admit(active, d.planned)) continue;
            const dx = d.cx + 0.5 - pcx, dz = d.cz + 0.5 - pcz, dd = dx * dx + dz * dz;
            if (dd < bestD) { bestD = dd; best = d; }
        }
        return best;
    }

    /** 推迟中的块数 */
    get count(): number { return this.deferred.length; }

    clear() { this.deferred.length = 0; }
}
