/**
 * 自动瞄准（设计 01 §3）：选目标、视线检查、移动目标的一阶预判、目标速度估算。任务 1.5 新建。
 *
 * - pickTarget：优先级 锁定的目标 > 正前方 60° 扇形内最近的 > 360° 内最近的；都要在射程内、在视线内（不隔着山体）。
 * - hasLineOfSight：两点之间每 AIM_LOS_STEP 米采样一次地面高度，地面高过视线就算挡住（只看地形，不看树）。
 * - leadAim：按目标当前速度做一阶预判，算出箭应该落到哪里。
 * - VelocityTracker：ArrowTarget 没有速度字段，按"上一帧位置"估算每个目标的速度。
 *
 * 纯逻辑：不 import game/，不依赖 Laya 运行时（只用 WorldGen.groundY 作默认地面高度，测试可以注入假的）。
 * 帧循环里调用的函数不 new（结果写进调用方给的 out）。
 */
import { AIM_FRONT_HALF_ANGLE, AIM_LOS_STEP, LEAD_MAX_SPEED, LEAD_VEL_SMOOTH } from "../data/Projectile";
import type { Vec2 } from "../core/Types";
import { groundY } from "./WorldGen";

/** 地面高度函数 (x, z) → y（米） */
export type GroundFn = (x: number, z: number) => number;

/** 能被瞄准的目标（ArrowTarget 结构上满足它） */
export interface AimTarget {
    readonly pos: Vec2;
    /** 身体中心的高度（视线检查的终点） */
    readonly centerY: number;
    readonly dead: boolean;
}

/** 射手（主角）：水平位置和身体中心高度（视线检查的起点） */
export interface AimShooter {
    readonly pos: Vec2;
    readonly centerY: number;
}

/** pickTarget 的参数 */
export interface AimOptions<T extends AimTarget> {
    /** 射程（米），设计 01 §3 为 28（data/Player.ts 的 ATTACK_RANGE） */
    range: number;
    /** 锁定的目标（Tab / 点击怪物，设计 01 §2）；在射程内、在视线内时优先选它 */
    locked?: T | null;
    /** 前方扇形的半角（弧度），默认 AIM_FRONT_HALF_ANGLE（30°，即 60° 扇形） */
    halfAngle?: number;
    /** 地面高度函数，默认 WorldGen.groundY；传 null 表示不做视线检查 */
    ground?: GroundFn | null;
    /** 视线采样间隔（米），默认 AIM_LOS_STEP */
    losStep?: number;
}

/**
 * 从 a 到 b 的直线视线有没有被地形挡住。
 * 起点、终点之间每 step 米采样一次地面高度（不含两端），某个采样点的地面高于视线就算挡住。
 */
export function hasLineOfSight(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    ground: GroundFn, step: number = AIM_LOS_STEP): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    for (let s = step; s < dist; s += step) {
        const t = s / dist;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (ground(x, z) > ay + (by - ay) * t) return false;
    }
    return true;
}

/** 射手身体中心到目标身体中心的视线是否通畅；ground 为 null 时不检查 */
function visibleFrom(s: AimShooter, t: AimTarget, ground: GroundFn | null, step: number): boolean {
    return !ground || hasLineOfSight(s.pos.x, s.centerY, s.pos.z, t.pos.x, t.centerY, t.pos.z, ground, step);
}

/**
 * 选这一箭的目标。heading 是射手朝向（弧度，约定和 Player.heading 一致：正前方 = (sin h, cos h)）。
 * 优先级：locked（活着、在射程内、在视线内）> 前方扇形内最近的 > 360° 内最近的；没有合适的目标返回 null。
 * 射程边界算在内（距离 = range 也能选）；同距离时后面的优先（和 MonsterManager.nearest 一致）。
 * 锁定目标不满足条件时按后两级选，但不清除锁定（锁定的保持和切换由调用方管理）。
 */
export function pickTarget<T extends AimTarget>(shooter: AimShooter, heading: number, targets: readonly T[],
    opts: AimOptions<T>): T | null {
    const ground = opts.ground === undefined ? groundY : opts.ground;
    const step = opts.losStep ?? AIM_LOS_STEP;
    const cosHalf = Math.cos(opts.halfAngle ?? AIM_FRONT_HALF_ANGLE);
    const r2 = opts.range * opts.range;
    const px = shooter.pos.x, pz = shooter.pos.z;
    const fx = Math.sin(heading), fz = Math.cos(heading);

    const lk = opts.locked;
    if (lk && !lk.dead) {
        const dx = lk.pos.x - px, dz = lk.pos.z - pz;
        if (dx * dx + dz * dz <= r2 && visibleFrom(shooter, lk, ground, step)) return lk;
    }

    let front: T | null = null, frontD = r2;
    let any: T | null = null, anyD = r2;
    for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (t.dead) continue;
        const dx = t.pos.x - px, dz = t.pos.z - pz;
        const d2 = dx * dx + dz * dz;
        // 先按距离筛，只有可能成为更优候选时才做视线检查（采样地面比较贵）
        const d = Math.sqrt(d2);
        // 和射手重合的目标算在前方
        const inFront = d < 1e-6 || (dx * fx + dz * fz) / d >= cosHalf;
        const betterFront = inFront && d2 <= frontD;
        const betterAny = d2 <= anyD;
        if (!betterFront && !betterAny) continue;
        if (!visibleFrom(shooter, t, ground, step)) continue;
        if (betterFront) { front = t; frontD = d2; }
        if (betterAny) { any = t; anyD = d2; }
    }
    return front ?? any;
}

/**
 * 一阶预判：目标按当前速度 vel 匀速移动，箭的飞行时间由 flightTime(水平距离) 给出，算出箭应该落在哪里。
 * 迭代两次：先按目标当前位置的距离算飞行时间，再按预判点的距离重算一次（远处的快速目标更准）。
 * 结果写进 out 并返回 out；返回值的飞行时间可以从 flightTime(到 out 的距离) 再算。
 */
export function leadAim(shooter: Vec2, target: Vec2, vel: Vec2, flightTime: (dist: number) => number, out: Vec2): Vec2 {
    let t = flightTime(Math.hypot(target.x - shooter.x, target.z - shooter.z));
    let x = target.x + vel.x * t, z = target.z + vel.z * t;
    t = flightTime(Math.hypot(x - shooter.x, z - shooter.z));
    x = target.x + vel.x * t;
    z = target.z + vel.z * t;
    out.x = x;
    out.z = z;
    return out;
}

/** VelocityTracker 里一个目标的记录 */
interface VelEntry {
    x: number;
    z: number;
    vx: number;
    vz: number;
    /** 最近一次被 update 看到的帧号 */
    frame: number;
}

/**
 * 目标速度估算：每帧用"这一帧位置 − 上一帧位置"除以 dt 得到瞬时速度，再做指数平滑、限制最大速度。
 * 记录按目标对象本身区分；某一帧没在 targets 里出现的目标（死了、回收了）删掉记录，记录对象回收复用。
 *
 * dt 用玩法 dt（gdt）：箭按 gdt 飞，子弹时间里怪物按 edt 走得慢，按 gdt 量出的速度也慢，预判自然对得上。
 */
export class VelocityTracker<T extends AimTarget> {
    private map = new Map<T, VelEntry>();
    private free: VelEntry[] = [];
    private frame = 0;
    /** 预先绑定的清理回调，避免每帧新建闭包 */
    private sweepFn = (e: VelEntry, t: T) => {
        if (e.frame !== this.frame) {
            this.map.delete(t);
            this.free.push(e);
        }
    };

    /** 每帧调用一次：读所有目标的当前位置，更新速度估算 */
    update(dt: number, targets: readonly T[]) {
        this.frame++;
        const k = dt > 0 ? 1 - Math.exp(-LEAD_VEL_SMOOTH * dt) : 0;
        for (let i = 0; i < targets.length; i++) {
            const t = targets[i];
            let e = this.map.get(t);
            if (!e) {
                e = this.free.pop() || { x: 0, z: 0, vx: 0, vz: 0, frame: 0 };
                e.x = t.pos.x; e.z = t.pos.z; e.vx = 0; e.vz = 0;
                this.map.set(t, e);
            } else if (dt > 0) {
                const ix = (t.pos.x - e.x) / dt, iz = (t.pos.z - e.z) / dt;
                e.vx += (ix - e.vx) * k;
                e.vz += (iz - e.vz) * k;
                const sp = Math.hypot(e.vx, e.vz);
                if (sp > LEAD_MAX_SPEED) { e.vx *= LEAD_MAX_SPEED / sp; e.vz *= LEAD_MAX_SPEED / sp; }
                e.x = t.pos.x; e.z = t.pos.z;
            }
            e.frame = this.frame;
        }
        this.map.forEach(this.sweepFn);
    }

    /** 目标的估算速度（米/秒）写进 out；没有记录时为 0。返回 out */
    velocityOf(t: T, out: Vec2): Vec2 {
        const e = this.map.get(t);
        out.x = e ? e.vx : 0;
        out.z = e ? e.vz : 0;
        return out;
    }

    /** 正在跟踪的目标数（DEBUG 用） */
    get size() { return this.map.size; }
}
