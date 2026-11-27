/**
 * HUD 的只读数据接口和纯逻辑（任务 1.8，计划修订 #64）。
 *
 * 只读接口：ui/ 不 import game/ 的具体类，Game.ts 把满足这些结构的对象传进来
 * （Player、Progression、Wallet、PlayerCombat.energy，以及 1.7 的 PlayerLife）。
 * 纯逻辑：生命条残影、灵息条淡出、受击方向角度、方向指示的淡出。不依赖 Laya，tools/test/hud.test.ts 直接测。
 *
 * 时间都用真实 dt（实现计划 §3.1 第 11 条：UI 用真实时间，顿帧和子弹时间里 HUD 照常动）。
 *
 * 本文件的常量是界面表现参数（像素和秒），暂时放在 ui/：data/ 在批次 C 归 1.7 写，1.8 不能动。
 * 以后可以挪到 data/Hud.ts（见 1.8 日志"对计划的建议"）。
 */
import { Vec2 } from "../core/Types";

// ---------- 只读接口（计划修订 #64） ----------

/** 主角：生命、灵息、死亡（dead 由 1.7 加，没有时当作活着） */
export interface HudPlayerView {
    readonly hp: number;
    readonly maxHp: number;
    readonly stamina: { readonly value: number; readonly max: number };
    readonly dead?: boolean;
}

/** 等级、经验、境界（game/combat/Progression 满足） */
export interface HudProgressView {
    readonly level: number;
    readonly xp: number;
    readonly xpNeeded: number;
    readonly realm: number;
    readonly maxed: boolean;
}

/** 钱包（game/items/Wallet 满足） */
export interface HudWalletView {
    readonly gold: number;
}

/** 药瓶（1.7 的 PlayerLife 实现；1.7 合并之前传 null，HUD 不显示药瓶） */
export interface HudLifeView {
    readonly potions: number;
    readonly maxPotions: number;
}

/** 大招能量（game/combat/UltimateEnergy 满足） */
export interface HudEnergyView {
    readonly value: number;
    readonly max: number;
}

/** 有水平位置的东西（受击方向用主角位置；Player 满足） */
export interface HudPosView {
    readonly pos: Vec2;
}

/** 镜头水平角（world/CameraRig 满足：0 = 镜头在角色 +Z 方向、朝 -Z 看） */
export interface HudYawView {
    readonly yaw: number;
}

/**
 * playerHurt 事件带上伤害来源时的样子。
 * 现在的事件只有 dmg、hpAfter；from 是 1.8 提出、由规划者加的可选字段（伤害来源的水平位置，米）。
 * 按"字段可能不存在"读：没有 from 时只泛红（HurtFlash），不显示方向。
 */
export interface HurtWithSource {
    dmg: number;
    hpAfter: number;
    from?: Vec2;
}

// ---------- 常量 ----------

/** 生命条残影：扣血后残影停留多久再开始消退（秒） */
export const GHOST_HOLD = 0.4;
/** 生命条残影消退的速度（每秒消退的比例，1 = 每秒退满一整条） */
export const GHOST_DECAY = 0.8;
/** 灵息回满后再显示多久才开始淡出（秒，设计 19 §3"灵息满时隐藏"，派工单定 1.5 秒） */
export const STAMINA_HOLD = 1.5;
/** 灵息条淡出用时（秒） */
export const STAMINA_FADE = 0.3;
/** 受击方向指示从出现到完全淡出的时间（秒，设计 01 §6） */
export const HIT_DIR_LIFE = 0.6;
/** 伤害来源离主角小于这个距离（米）时不显示方向（贴脸，方向没有意义） */
export const HIT_DIR_MIN_DIST = 0.05;

// ---------- 纯逻辑 ----------

/**
 * 生命条的"白色残影"：扣血时实际值立刻减少，残影停在扣血前的位置 GHOST_HOLD 秒，然后按 GHOST_DECAY 退到实际值。
 * 连续受击时残影保持在最早的高位，停留时间从最后一次受击重新计时。回血时残影直接跟上（不显示残影）。
 * 值都是 0~1 的比例。
 */
export class GhostBar {
    /** 实际值（比例） */
    value = 1;
    /** 残影（比例，≥ value） */
    ghost = 1;
    /** 残影还要停留多久（秒） */
    private hold = 0;

    constructor(private holdSec = GHOST_HOLD, private decayPerSec = GHOST_DECAY) { }

    /** 直接设成 frac，不显示残影（初始化、读档后、复活后） */
    reset(frac: number) {
        this.value = this.ghost = clamp01(frac);
        this.hold = 0;
    }

    /** 推进 dt 秒（真实时间），frac 是这一帧的实际比例 */
    update(dt: number, frac: number) {
        const v = clamp01(frac);
        if (v < this.value) this.hold = this.holdSec;   // 又扣血了：残影重新停留
        this.value = v;
        if (this.ghost <= v) { this.ghost = v; this.hold = 0; return; }
        const t = dt > 0 ? dt : 0;
        if (this.hold > 0) {
            this.hold -= t;
            if (this.hold >= 0) return;
            // 停留时间在这一帧中途结束：剩下的部分开始消退
            this.ghost = Math.max(v, this.ghost - this.decayPerSec * -this.hold);
            this.hold = 0;
            return;
        }
        this.ghost = Math.max(v, this.ghost - this.decayPerSec * t);
    }
}

/**
 * 灵息条的显隐（设计 19 §3）：未满时完全显示；回满后再显示 holdSec 秒，然后用 fadeSec 秒淡出到 0。
 * 淡出途中又消耗了：立刻回到完全显示。初始是满的、不显示。
 */
export class FullFade {
    /** 当前透明度 0~1 */
    alpha = 0;
    /** 回满之后过了多久（秒）；初始当作早已回满 */
    private sinceFull: number;

    constructor(private holdSec = STAMINA_HOLD, private fadeSec = STAMINA_FADE) {
        this.sinceFull = holdSec + fadeSec;
    }

    update(dt: number, value: number, max: number) {
        if (value < max) {
            this.sinceFull = 0;
            this.alpha = 1;
            return;
        }
        this.sinceFull += dt > 0 ? dt : 0;
        const t = this.sinceFull - this.holdSec;
        this.alpha = t <= 0 ? 1 : this.fadeSec > 0 ? clamp01(1 - t / this.fadeSec) : 0;
    }
}

/**
 * 伤害来源在屏幕上的方向角（弧度）。0 = 屏幕右，π/2 = 屏幕下（Laya 的 y 向下，和 Sprite.rotation 的正方向一致），-π/2 = 屏幕上。
 * 镜头约定同 CameraRig：镜头在角色的 (sin yaw, cos yaw) 方向，朝 (-sin yaw, -cos yaw) 看；屏幕右 = (cos yaw, -sin yaw)。
 * 只按水平方向算，不考虑俯仰和透视（指示只要指个大方向）。来源离主角太近时返回 null。
 */
export function hitScreenAngle(fromX: number, fromZ: number, px: number, pz: number, yaw: number): number | null {
    const dx = fromX - px, dz = fromZ - pz;
    if (dx * dx + dz * dz < HIT_DIR_MIN_DIST * HIT_DIR_MIN_DIST) return null;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const right = dx * c - dz * s;      // 屏幕右方的分量
    const up = -dx * s - dz * c;        // 屏幕上方（镜头朝向）的分量
    return Math.atan2(-up, right);
}

/** 方向指示的透明度：出现时 1，life 秒线性淡到 0 */
export function hitDirAlpha(age: number, life = HIT_DIR_LIFE): number {
    if (!(life > 0)) return 0;
    return clamp01(1 - age / life);
}

/** 经验条的比例：满级且境界到上限时 xp 为 0，按满条显示（Progression.xpNeeded 的注释） */
export function xpFraction(p: HudProgressView, maxRealm: number): number {
    if (p.maxed && p.realm >= maxRealm) return 1;
    return p.xpNeeded > 0 ? clamp01(p.xp / p.xpNeeded) : 0;
}

/**
 * 等级文字："等级 5  12/40"；满级后"境界 3  120/500"，境界到上限时只写"境界 200"。
 * 经验和所需经验都向下取整：Progression.xpNeeded 是浮点数（如 109.00000000000001），不取整会显示小数并把文字撑长（1.8 第 2 次复核）
 */
export function levelLabel(p: HudProgressView, maxRealm: number): string {
    const xp = Math.floor(p.xp);
    const need = Math.floor(p.xpNeeded);
    if (!p.maxed) return `等级 ${p.level}  ${xp}/${need}`;
    if (p.realm >= maxRealm) return `境界 ${p.realm}`;
    return `境界 ${p.realm}  ${xp}/${need}`;
}

function clamp01(v: number): number {
    return v > 1 ? 1 : v > 0 ? v : 0;
}
