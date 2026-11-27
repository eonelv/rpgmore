/**
 * 怪物的战斗决策（任务 1.4）：仇恨（要不要追）、攻击（扑咬 / 投石的前摇和冷却）、受击僵直、死亡。
 * 另有同时追击名额 ChaseSlots（设计 01 §7"同时追击玩家的怪物上限 8 只，其余排队"）和扑咬的判定函数。
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），tools/test/monster.test.ts 直接测试。
 * 寻路、移动、模型、预警圈由 game/actors/Monster.ts 按这里的结果去做。
 *
 * 随机数（攻击冷却的抖动，实现计划 §3.1 第 1 条允许 Math.random）由构造参数传入，测试可以固定。
 */
import {
    ATTACK_CD_JITTER, BITE_CD, BITE_HIT_PAD, BITE_REACH, BITE_START_RANGE, BITE_WINDUP, INITIAL_CD_MIN,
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
 */
export type BrainEvent = "none" | "biteStart" | "biteEnd" | "throwStart" | "throwRelease" | "cancel";

export class MonsterBrain {
    /** 这一帧有追击名额、正在追击 */
    chasing = false;
    /** 被打过：离主角不超过放弃距离时一直想追（即使主角在仇恨距离外） */
    provoked = false;
    /** 正在前摇的攻击；null = 没在攻击 */
    attack: AttackKind | null = null;
    /** 当前前摇已经进行了多久（秒） */
    windup = 0;
    /** 受击僵直剩余（秒）：不能移动、不能开始新的攻击 */
    stun = 0;
    /** 已死（死亡动画中或已回收）：不再追击、攻击、移动 */
    dead = false;

    private biteCd = 0;
    private throwCd: number;
    private readonly canBite: boolean;
    private readonly canThrow: boolean;

    constructor(private readonly cfg: BrainConfig, private readonly rand: () => number = Math.random) {
        this.canBite = cfg.attacks.indexOf("bite") >= 0;
        this.canThrow = cfg.attacks.indexOf("throw") >= 0;
        // 刚生成时冷却取 冷却 × (0.5 ~ 1)，同一块刷出的怪不会同时扔（沿用原代码）
        this.throwCd = cfg.throwCd * (INITIAL_CD_MIN + rand() * (1 - INITIAL_CD_MIN));
    }

    /** 当前前摇的总时长（秒）；没在攻击时为 0 */
    get windupTime(): number {
        if (this.attack === "bite") return BITE_WINDUP;
        if (this.attack === "throw") return THROW_WINDUP;
        return 0;
    }

    /** 前摇进度（0~1）；没在攻击时为 0 */
    get progress(): number {
        const t = this.windupTime;
        return t > 0 ? Math.min(1, this.windup / t) : 0;
    }

    /** 能不能自己移动（寻路、闲逛）：没死、没在僵直、没在前摇 */
    get canMove(): boolean {
        return !this.dead && this.stun <= 0 && this.attack === null;
    }

    /** 被打了：开始想追主角 */
    provoke() {
        if (!this.dead) this.provoked = true;
    }

    /** 受击僵直 sec 秒（和剩余的取较长者，不累加） */
    stagger(sec: number) {
        if (!this.dead) this.stun = Math.max(this.stun, sec);
    }

    /** 死亡：清掉追击和攻击。返回死时是否正在前摇（调用方要收起预警圈） */
    kill(): boolean {
        const wasAttacking = this.attack !== null;
        this.dead = true;
        this.chasing = false;
        this.provoked = false;
        this.attack = null;
        this.windup = 0;
        this.stun = 0;
        return wasAttacking;
    }

    /**
     * 想不想追主角（dist 是到主角的水平距离，米）：超过放弃距离一律不想（同时忘掉被打过）；
     * 否则正在追、被打过、或进入仇恨距离就想追。想追不等于能追，名额由 ChaseSlots 分配。
     */
    wantsChase(dist: number): boolean {
        if (this.dead) return false;
        if (dist > this.cfg.leash) {
            this.provoked = false;
            return false;
        }
        return this.chasing || this.provoked || dist < this.cfg.aggro;
    }

    /**
     * 推进 dt 秒（敌人 dt）。dist 是到主角的距离（米），granted = 这一帧有没有追击名额。
     * 前摇一旦开始，僵直不会打断它（否则主角每一箭的小击退都能打断扑咬）；只有失去名额或死亡才打断。
     */
    tick(dt: number, dist: number, granted: boolean): BrainEvent {
        if (this.dead) return "none";
        if (this.stun > 0) this.stun = Math.max(0, this.stun - dt);
        this.biteCd -= dt;
        this.throwCd -= dt;
        this.chasing = granted;

        if (this.attack !== null) {
            if (!granted) {
                this.attack = null;
                this.windup = 0;
                return "cancel";
            }
            this.windup += dt;
            if (this.windup < this.windupTime) return "none";
            const k = this.attack;
            this.attack = null;
            this.windup = 0;
            if (k === "bite") {
                this.biteCd = this.jitter(BITE_CD);
                return "biteEnd";
            }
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
        return "none";
    }

    /** 冷却 × (1 − 浮动 ~ 1 + 浮动) */
    private jitter(cd: number): number {
        return cd * (1 - ATTACK_CD_JITTER + this.rand() * 2 * ATTACK_CD_JITTER);
    }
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
 * 同时追击主角的名额（设计 01 §7、设计 23 §3）。按编号记录：
 * - want(id)：想追。已经有名额 → true；有空名额且排队为空或自己排在最前 → 拿到名额；否则排到队尾（已在队里不重复排）
 * - release(id)：不想追了（离开仇恨、死亡、回收）：交还名额或离开队伍
 * 先到先得：空出名额时只给排在最前的那只，后来的不能插队。
 * 不在帧循环里分配：两个数组只在名额变化时增删元素。
 */
export class ChaseSlots {
    private holders: number[] = [];
    private queue: number[] = [];

    constructor(readonly max: number) { }

    want(id: number): boolean {
        if (this.holders.indexOf(id) >= 0) return true;
        const qi = this.queue.indexOf(id);
        if (this.holders.length < this.max && (this.queue.length === 0 || qi === 0)) {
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
}
