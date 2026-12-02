/**
 * 新怪物的行为插件（任务 5.8，设计 09 §2、§3）。
 * 实现 game/actors/MonsterBrain.ts 的 BehaviorPlugin：插件只改宿主的 mods 和自己的状态，
 * 决策仍在 MonsterBrain。数值全部在 data/Units.ts（标"5.8 定"）。
 *
 * 由 MonsterManager 按 UnitDef.behavior 调 createBehavior、赋给 Monster.behavior（5.0 的入口，接线见 docs/进度/5.8.md）。
 * 本文件不改 Monster.ts、MonsterBrain.ts、MonsterManager.ts，也不 import game/world 的 SpiritSight
 * （避免循环）：灵视是否开着、对主角的定身和拖拽等外部效果，都通过 BehaviorEnv 由组装根注入。
 *
 * 纯逻辑，不依赖 Laya（tools/test/monsters5.test.ts 直接测试）。
 */
import { ABILITY_BITS } from "../../../data/Abilities";
import { CHARGE_START_RANGE } from "../../../data/Monsters";
import {
    AMBUSH_CHARGE_REVEAL_RANGE, AMBUSH_REVEAL_RANGE, AMBUSH_SPEED_MUL, AMBUSH_WAKE_TIME, CLIMB_ABILITIES,
    DIVE_HEIGHT, DRAG_COOLDOWN, DRAG_DISTANCE, FLY_HEIGHT, HIDDEN_REVEALED_BY, POLLEN_DURATION, POLLEN_FOV_MUL, POLLEN_RANGE,
    ROOT_COOLDOWN, ROOT_DURATION, ROOT_RANGE, SPORE_DMG_MUL, SPORE_DURATION, SPORE_RADIUS, SPORE_TICK, SWIM_ABILITIES,
    WET_DURATION, WET_MARK, behaviorIds,
} from "../../../data/Units";
import type { BehaviorId, UnitDef } from "../../../data/Units";
import type { BehaviorHost, BehaviorPlugin } from "../MonsterBrain";

/**
 * 插件需要的外部能力（组装根注入，见 docs/进度/5.8.md 集成说明）。
 * 全部可选：不注入时对应行为只记录结果、不产生外部效果，测试可以不提供。
 */
export interface BehaviorEnv {
    /** 灵视现在是否开着（5.2 的 SpiritSight.active）。不注入时按没开 */
    spiritSightOn?(): boolean;
    /** 现在是不是白天（白天隐身用；夜晚不隐身）。不注入时按白天 */
    isDay?(): boolean;
    /** 定身主角 t 秒（Player.root）。不注入时退而写宿主自己的 mods.rooted */
    rootPlayer?(t: number): void;
    /** 把主角朝 (dx, dz) 拖这么远（米，Player.pull） */
    pullPlayer?(dx: number, dz: number): void;
    /** 主角现在的水平位置（拖拽方向用）。不注入时拖拽不生效 */
    playerPos?(): { x: number; z: number };
    /** 给主角施加"湿"（设计 04 §2.1 环境元素；元素表里没有这个元素，由接线方处理） */
    markWet?(mark: string, seconds: number): void;
    /** 花粉命中：视野缩小到 fovMul 倍，持续 seconds 秒（相机在 world 层，插件不直接改） */
    narrowVision?(fovMul: number, seconds: number): void;
    /** 蘑菇人死亡：在 (x, z) 留下毒孢子区域 */
    spawnSpore?(zone: SporeZone): void;
}

/** 空环境：什么都不注入，插件只改宿主自己的 mods */
const NO_ENV: BehaviorEnv = {};

/** 冷却递减（秒），不低于 0 */
function tickCd(cd: number, dt: number): number {
    if (cd <= 0) {
        return 0;
    }
    return Math.max(0, cd - dt);
}

/** 插件基类：记住环境，子类按需覆盖三个回调 */
abstract class BehaviorBase implements BehaviorPlugin {
    constructor(protected readonly env: BehaviorEnv = NO_ENV) { }

    update(_host: BehaviorHost, _dt: number, _dist: number): void {
        // 子类覆盖
    }

    onHit(_host: BehaviorHost, _damage: number): boolean {
        return false;
    }

    onDeath(_host: BehaviorHost): void {
        // 子类覆盖
    }
}

// ───────────────────────── 游泳、攀爬 ─────────────────────────

/** 游泳（设计 09 §2"能下水追击"）：可走掩码带 swim。每帧补上，避免被别的系统清掉 */
export class SwimBehavior extends BehaviorBase {
    update(host: BehaviorHost): void {
        host.mods.abilities |= SWIM_ABILITIES;
    }
}

/** 攀爬追击（设计 09 §3 山魈"会爬山追击"）：可走掩码带 climb */
export class ClimbBehavior extends BehaviorBase {
    update(host: BehaviorHost): void {
        host.mods.abilities |= CLIMB_ABILITIES;
    }
}

/** 潜伏中每帧续的定身时长（秒）：比一帧长一点，现身后至多这么久恢复移动 */
const AMBUSH_ROOT_HOLD = 0.1;

// ───────────────────────── 潜伏、白天隐身 ─────────────────────────

/**
 * 潜伏（设计 09 §2"伪装或隐身，靠近才现形"）：
 * 藏着时移速倍数为 AMBUSH_SPEED_MUL（0）、mods.hidden = true；主角进入现形距离或挨打时现身，
 * AMBUSH_WAKE_TIME 秒内不再重新潜伏。onHit 返回 false：这一下照常扣血，只是顺便惊醒。
 */
export class AmbushBehavior extends BehaviorBase {
    /** 现身之后还剩多久会重新潜伏（秒）；0 = 正在潜伏 */
    private wakeLeft = 0;

    /**
     * revealRange：主角进入这个距离才现身。会冲锋的种类用 AMBUSH_CHARGE_REVEAL_RANGE，
     * 否则冲锋起手距离（CHARGE_START_RANGE）比现形距离远，会在隐身时冲出来
     */
    constructor(env: BehaviorEnv = NO_ENV, readonly revealRange = AMBUSH_REVEAL_RANGE) {
        super(env);
    }

    /** 现在是不是藏着 */
    get hiding(): boolean {
        return this.wakeLeft <= 0;
    }

    update(host: BehaviorHost, dt: number, dist: number): void {
        if (this.wakeLeft > 0) {
            this.wakeLeft = Math.max(0, this.wakeLeft - dt);
        } else if (dist <= this.revealRange) {
            this.wakeLeft = AMBUSH_WAKE_TIME;
        }
        this.apply(host);
    }

    onHit(host: BehaviorHost): boolean {
        this.wakeLeft = AMBUSH_WAKE_TIME;
        this.apply(host);
        return false;
    }

    /**
     * 藏着时不动：用定身（mods.rooted）表达，不碰 speedMul（批次 B 第 2 次复核退回 1）。
     * speedMul 归迅捷词缀和 Status 的减速管：原来写死 1 会覆盖迅捷的 1.4；改成记原值再还原，又会和 Status 的
     * 减速基准互相记住对方的 0，现身后永远不动。藏着时每帧把 rooted 续到至少 AMBUSH_ROOT_HOLD 秒，
     * 现身后不再续，最多这么久后恢复移动。AMBUSH_SPEED_MUL（0）只表示"藏着不动"
     */
    private apply(host: BehaviorHost) {
        const hiding = this.hiding;
        host.mods.hidden = hiding;
        if (hiding && AMBUSH_SPEED_MUL === 0 && host.mods.rooted < AMBUSH_ROOT_HOLD) host.mods.rooted = AMBUSH_ROOT_HOLD;
    }
}

/**
 * 白天隐身（设计 09 §3 幽灵"白天隐身，需要灵视"；设计 05 §4.4）：
 * revealedBy 始终是灵视位；白天且灵视没开时 hidden = true，灵视开着或夜晚时 hidden = false。
 * 不直接 import SpiritSight：灵视开关和白天判断都从 BehaviorEnv 读。
 */
export class DayHiddenBehavior extends BehaviorBase {
    update(host: BehaviorHost): void {
        const day = this.env.isDay ? this.env.isDay() : true;
        const seen = this.env.spiritSightOn ? this.env.spiritSightOn() : false;
        host.mods.revealedBy = HIDDEN_REVEALED_BY;
        host.mods.hidden = day && !seen;
    }
}

// ───────────────────────── 飞行 ─────────────────────────

/**
 * 飞行（设计 09 §2"俯冲攻击；俯冲前摇时反击"）：
 * 平时盘旋在 FLY_HEIGHT 米，俯冲（冲锋前摇和冲刺）期间降到 DIVE_HEIGHT。
 * 命中判定（world/Projectiles 的 firstHit）只看 ArrowTarget 的 centerY 和 hitRadius，没有"打不着"的字段，
 * 所以"打不着"由 canBeHit 表达：平时 false，俯冲时 true。MonsterManager 过滤目标时读它（见集成说明）。
 */
export class FlyBehavior extends BehaviorBase {
    /** 现在离地多高（米）。画面把模型抬到这个高度 */
    height = FLY_HEIGHT;

    /** 现在能不能被箭射中：只有俯冲（冲锋前摇或冲刺）期间可以 */
    canBeHit(host: BehaviorHost): boolean {
        return host.brain.attack === "charge" || host.brain.dashing;
    }

    update(host: BehaviorHost): void {
        this.height = this.canBeHit(host) ? DIVE_HEIGHT : FLY_HEIGHT;
    }
}

// ───────────────────────── 定身、拖拽 ─────────────────────────

/**
 * 定身藤蔓（设计 09 §3 藤蔓怪）：扑咬前摇开始（brain.attack 为 "bite"）且主角在 ROOT_RANGE 内时，
 * 定身 ROOT_DURATION 秒，冷却 ROOT_COOLDOWN 秒。
 * 对主角的定身走 BehaviorEnv.rootPlayer（组装根注入 Player.root），不改 Player.ts。
 * 目标是怪物时（没注入 rootPlayer）写宿主的 mods.rooted。
 */
export class RootBehavior extends BehaviorBase {
    private cd = 0;

    update(host: BehaviorHost, dt: number, dist: number): void {
        this.cd = tickCd(this.cd, dt);
        if (this.cd > 0 || host.brain.attack !== "bite" || dist > ROOT_RANGE) {
            return;
        }
        this.cd = ROOT_COOLDOWN;
        if (this.env.rootPlayer) {
            this.env.rootPlayer(ROOT_DURATION);
            return;
        }
        host.mods.rooted = Math.max(host.mods.rooted, ROOT_DURATION);
    }
}

/**
 * 把玩家拖入水中（设计 09 §3 水鬼）：扑咬前摇开始时把主角朝自己拉 DRAG_DISTANCE 米（不超过两者距离）。
 * 实际位移走 BehaviorEnv.pullPlayer（组装根注入 Player.pull），插件只算方向和距离。
 */
export class DragBehavior extends BehaviorBase {
    private cd = 0;

    update(host: BehaviorHost, dt: number): void {
        this.cd = tickCd(this.cd, dt);
        if (this.cd > 0 || host.brain.attack !== "bite") {
            return;
        }
        if (!this.env.playerPos || !this.env.pullPlayer) {
            return;
        }
        const p = this.env.playerPos();
        const dx = host.pos.x - p.x;
        const dz = host.pos.z - p.z;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 1e-6)) {
            return;
        }
        const d = Math.min(DRAG_DISTANCE, len);
        this.cd = DRAG_COOLDOWN;
        this.env.pullPlayer(dx / len * d, dz / len * d);
    }
}

// ───────────────────────── 毒孢子、花粉、吐水弹 ─────────────────────────

/** 一次毒孢子区域（蘑菇人死亡时留下；接线方按它在地上放伤害区） */
export interface SporeZone {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
    readonly duration: number;
    readonly tick: number;
    /** 每跳伤害占这只怪攻击的比例 */
    readonly dmgMul: number;
}

/**
 * 死后毒孢子（设计 09 §3 蘑菇人）：onDeath 时在死亡位置记一个毒孢子区域。
 * 每跳伤害要碰 MonsterManager 的伤害入口（写入范围外），区域通过 lastSpore 和 BehaviorEnv.spawnSpore 交给接线方。
 */
export class SporeBehavior extends BehaviorBase {
    /** 最近一次留下的毒孢子区域；没死过为 null */
    lastSpore: SporeZone | null = null;

    onDeath(host: BehaviorHost): void {
        const zone: SporeZone = {
            x: host.pos.x, z: host.pos.z, radius: SPORE_RADIUS, duration: SPORE_DURATION, tick: SPORE_TICK, dmgMul: SPORE_DMG_MUL,
        };
        this.lastSpore = zone;
        if (this.env.spawnSpore) {
            this.env.spawnSpore(zone);
        }
    }
}

/**
 * 花粉缩视野（设计 09 §3 花妖"花粉致盲（视野缩小）"）：投石前摇开始且主角在 POLLEN_RANGE 内时，
 * 通知接线方把视野缩到 POLLEN_FOV_MUL 倍，持续 POLLEN_DURATION 秒。冷却同持续时间，不叠加。
 */
export class PollenBehavior extends BehaviorBase {
    private cd = 0;
    /** 最近一次花粉的视野倍数和时长；没释放过为 null */
    lastPollen: { fovMul: number; duration: number } | null = null;

    update(host: BehaviorHost, dt: number, dist: number): void {
        this.cd = tickCd(this.cd, dt);
        if (this.cd > 0 || host.brain.attack !== "throw" || dist > POLLEN_RANGE) {
            return;
        }
        this.cd = POLLEN_DURATION;
        this.lastPollen = { fovMul: POLLEN_FOV_MUL, duration: POLLEN_DURATION };
        if (this.env.narrowVision) {
            this.env.narrowVision(POLLEN_FOV_MUL, POLLEN_DURATION);
        }
    }
}

/**
 * 吐水弹带"湿"（设计 09 §3 水蛙）：投石前摇开始时通知接线方给主角加"湿"，持续 WET_DURATION 秒。
 * 进入投石前摇本身已经要求在投石距离内（MonsterBrain.tick），插件不读 brain 的私有配置。
 * 严格来说应在水弹命中时施加；石头命中回调在 MonsterManager / Projectiles，写入范围外，见已知问题。
 */
export class WetSpitBehavior extends BehaviorBase {
    private cd = 0;
    /** 最近一次施加的湿标记；没吐过为 null */
    lastWet: { mark: string; duration: number } | null = null;

    update(host: BehaviorHost, dt: number): void {
        this.cd = tickCd(this.cd, dt);
        if (this.cd > 0 || host.brain.attack !== "throw") {
            return;
        }
        this.cd = WET_DURATION;
        this.lastWet = { mark: WET_MARK, duration: WET_DURATION };
        if (this.env.markWet) {
            this.env.markWet(WET_MARK, WET_DURATION);
        }
    }
}

// ───────────────────────── 组合与工厂 ─────────────────────────

/**
 * 把多种行为合成一个插件（水鬼 = 潜伏 + 游泳 + 拖拽）。
 * update 全调；onHit 只要有一个返回 true 就吃掉这一下（每个都会被调到）；onDeath 全调。
 */
export class CompositeBehavior implements BehaviorPlugin {
    constructor(readonly parts: readonly BehaviorPlugin[]) { }

    update(host: BehaviorHost, dt: number, dist: number): void {
        for (const p of this.parts) {
            if (p.update) {
                p.update(host, dt, dist);
            }
        }
    }

    onHit(host: BehaviorHost, damage: number): boolean {
        let eaten = false;
        for (const p of this.parts) {
            if (p.onHit && p.onHit(host, damage)) {
                eaten = true;
            }
        }
        return eaten;
    }

    onDeath(host: BehaviorHost): void {
        for (const p of this.parts) {
            if (p.onDeath) {
                p.onDeath(host);
            }
        }
    }

    /** 组合里的飞行插件（没有返回 null） */
    get fly(): FlyBehavior | null {
        for (const p of this.parts) {
            if (p instanceof FlyBehavior) {
                return p;
            }
        }
        return null;
    }
}

/** 一种行为 id 对应的插件。charges = 这种怪会冲锋：潜伏的现形距离要盖过冲锋起手距离 */
function pluginOf(id: BehaviorId, env: BehaviorEnv, charges: boolean): BehaviorPlugin {
    switch (id) {
        case "swim": return new SwimBehavior(env);
        case "climb": return new ClimbBehavior(env);
        case "ambush": return new AmbushBehavior(env, charges ? AMBUSH_CHARGE_REVEAL_RANGE : AMBUSH_REVEAL_RANGE);
        case "dayHidden": return new DayHiddenBehavior(env);
        case "fly": return new FlyBehavior(env);
        case "root": return new RootBehavior(env);
        case "drag": return new DragBehavior(env);
        case "spore": return new SporeBehavior(env);
        case "pollen": return new PollenBehavior(env);
        default: return new WetSpitBehavior(env);
    }
}

/**
 * 按种类配置创建行为插件（MonsterManager 刷怪时调用，赋给 Monster.behavior）。
 * behavior 没填、或拆出来一个都不认识时返回 null（普通怪，和 5.0 的默认一样）。
 * 多种行为用 CompositeBehavior 合成一个。每只怪各建一份（插件有冷却等状态，不能共用）。
 */
export function createBehavior(def: Pick<UnitDef, "behavior" | "attacks">, env: BehaviorEnv = NO_ENV): BehaviorPlugin | null {
    const ids = behaviorIds(def.behavior);
    if (ids.length === 0) {
        return null;
    }
    const charges = def.attacks.indexOf("charge") >= 0;
    const parts = ids.map(id => pluginOf(id, env, charges));
    return parts.length === 1 ? parts[0] : new CompositeBehavior(parts);
}

function flyOf(plugin: BehaviorPlugin | null): FlyBehavior | null {
    if (plugin instanceof FlyBehavior) {
        return plugin;
    }
    if (plugin instanceof CompositeBehavior) {
        return plugin.fly;
    }
    return null;
}

/**
 * 这只怪现在能不能被箭射中（MonsterManager 过滤箭的目标时读，见集成说明）。
 * 只管飞行：平时打不着、俯冲时能打；其余总能打中。
 * 隐身（mods.hidden）不在这里判断：潜伏怪挨打要现身（AmbushBehavior.onHit），挡掉命中就永远打不醒；
 * 隐身怪画面上要不要隐藏、自动瞄准要不要跳过，由接线方按 hidden 和 revealedBy 决定（见集成说明）。
 */
export function canBeHit(plugin: BehaviorPlugin | null, host: BehaviorHost): boolean {
    const fly = flyOf(plugin);
    return fly ? fly.canBeHit(host) : true;
}

/** 飞行高度（米）：没有飞行插件返回 0。画面把模型抬到这个高度 */
export function flyHeight(plugin: BehaviorPlugin | null): number {
    const fly = flyOf(plugin);
    return fly ? fly.height : 0;
}

/** 灵视位的值（和 ABILITY_BITS.spiritSight 相同） */
export const SPIRIT_SIGHT_BIT = ABILITY_BITS.spiritSight;

/** 冲锋起手距离（米）：会冲锋的潜伏怪的现形距离必须大于它 */
export const CHARGE_REVEAL_FLOOR = CHARGE_START_RANGE;
