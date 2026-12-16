/**
 * 跟随镜头：绕角色转（yaw / pitch）、缩放、视线被山挡住时抬高；屏幕点到地面的拾取。
 * 由 0.3 从 Main.ts 拆出（zoom、updateCamera、camDist/camYaw/camPitch、pickGround），逻辑和数值不变。
 * 只依赖相机和地面高度，属于 world 层；跟随的目标由调用方每帧传入。
 *
 * 镜头震动（1.3 新增，设计 01 §6）：shake(strength, duration) 请求一次震动，update 在跟随结果上叠加一个
 * 沿镜头右方和上方的平移偏移（整个镜头平移，朝向不变）。跟随的插值以去掉偏移后的位置为准，所以震动不会累积进跟随；
 * pickGround 把射线起点减去当前偏移，拾取结果和不震动时一样。update 的 dt 应传真实时间（顿帧时也要震）。
 *
 * 立即对准（1.10b 新增，计划修订 #68）：snap(p) 把镜头直接放到跟随 p 的位置，跳过插值（复活传送到出生点时用，
 * 免得镜头从死亡地点扫过一大段没加载的地面）。始终保持"镜头位置 = 跟随位置 + 这一帧的震动偏移"：
 * snap 把当前偏移加回去，所以下一帧 update 减掉偏移后正好从跟随位置开始插值，不会插值回旧位置；
 * 震动的剩余时间和相位不变，正在进行的震动接着震完（snap 本身不推进震动时间）。
 * 跟随位置的计算拆成纯函数 followPoint / followK，不依赖 Laya，可以在 Node 里测。
 *
 * 开场镜头（3.10 新增，设计 21 §3 0:00）：startIntro(seconds, from, look) 之后，updateIntro(dt, p) 代替 update：
 * 镜头从 from 朝 look 看，seconds 秒内位置平滑地移到跟随 p 的位置、视线从 look 转回角色（introPose，纯函数）。
 * 跟随位置每帧按当前的 p 算，角色在镜头放的时候照常能走；放完（或 skipIntro）后 updateIntro 返回 false，
 * 组装根改调 update，镜头正好在跟随位置上，不跳。放镜头期间没有震动（不叠加偏移）。只加了方法，原有方法的行为不变。
 */
import { SHAKE_FREQ, SHAKE_MAX } from "../data/Feedback";
import { Vec2 } from "./PathFinder";
import { groundY } from "./WorldGen";

/** followPoint 的输出（世界坐标，米） */
export interface CamPoint { x: number; y: number; z: number; }

/**
 * 跟随位置（纯函数）：镜头绕角色 (px, pz) 按 dist / yaw / pitch 应该在的位置，不含震动。
 * 镜头到角色的距离和原来固定镜头一样（水平 0.75、竖直 0.85 倍 dist）；视线被山挡住时抬高，
 * 沿角色到镜头采样 12 次。净空从角色视点过渡到 1.5 米，近距离缩放时避免被第一采样点强制俯视。
 */
export function followPoint(px: number, pz: number, dist: number, yaw: number, pitch: number,
    ground: (x: number, z: number) => number, out: CamPoint): CamPoint {
    const py = ground(px, pz);
    const r = dist * Math.hypot(0.75, 0.85);
    const horiz = r * Math.cos(pitch);
    const tx = px + Math.sin(yaw) * horiz, tz = pz + Math.cos(yaw) * horiz;
    const eye = py + 1;
    let ty = py + r * Math.sin(pitch);
    for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const h = ground(px + (tx - px) * t, pz + (tz - pz) * t) + 1 + Math.min(0.5, t * 1.5);
        ty = Math.max(ty, eye + (h - eye) / t);
    }
    out.x = tx; out.y = ty; out.z = tz;
    return out;
}

/** 跟随插值系数（纯函数）：每帧从当前位置向跟随位置走 k，k = 1 − e^(−8·dt)，和帧率无关 */
export function followK(dt: number): number {
    return 1 - Math.exp(-dt * 8);
}

/** 开场镜头的插值：smoothstep，t 限制在 0~1 */
export function introEase(t: number): number {
    const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
    return u * u * (3 - 2 * u);
}

/**
 * 开场镜头的一帧（纯函数）：k = introEase(进度)。
 * 位置从 from 插值到 follow，看的点从 look 插值到 target（角色头顶）。结果写进 pos、at
 */
export function introPose(k: number, from: CamPoint, look: CamPoint, follow: CamPoint, target: CamPoint,
    pos: CamPoint, at: CamPoint) {
    pos.x = from.x + (follow.x - from.x) * k;
    pos.y = from.y + (follow.y - from.y) * k;
    pos.z = from.z + (follow.z - from.z) * k;
    at.x = look.x + (target.x - look.x) * k;
    at.y = look.y + (target.y - look.y) * k;
    at.z = look.z + (target.z - look.z) * k;
}

/**
 * 开场镜头的起点（纯函数）：角色 (px, pz) 背向 look 方向退 back 米、离角色脚下地面 height 米。
 * look 和角色重合时朝 -Z 退
 */
export function introStart(px: number, pz: number, look: { x: number; z: number }, back: number, height: number,
    ground: (x: number, z: number) => number, out: CamPoint): CamPoint {
    let dx = look.x - px, dz = look.z - pz;
    const len = Math.hypot(dx, dz);
    if (len > 1e-6) { dx /= len; dz /= len; } else { dx = 0; dz = -1; }
    out.x = px - dx * back;
    out.z = pz - dz * back;
    out.y = ground(px, pz) + height;
    return out;
}

export class CameraRig {
    private camDist = 12;
    /** 镜头绕角色的水平角（弧度）：0 = 镜头在角色的 +Z 方向，朝 -Z 看 */
    private camYaw = 0;
    /** 镜头俯仰角（弧度），默认 22°，让前坡和远处的山脊同时入画 */
    private camPitch = 22 * Math.PI / 180;
    private ray = new Laya.Ray(new Laya.Vector3(), new Laya.Vector3());
    private v2 = new Laya.Vector2();
    private camPos = new Laya.Vector3();
    private camTarget = new Laya.Vector3();
    private up = new Laya.Vector3(0, 1, 0);
    /** 当前震动强度（米，开始时的最大偏移，随剩余时间线性衰减） */
    private shakeAmp = 0;
    /** 当前震动的总时长和剩余时长（秒） */
    private shakeDur = 0;
    private shakeLeft = 0;
    /** 震动的相位时间（秒），一直累加，用来算抖动 */
    private shakeT = 0;
    /** 这一帧叠加到镜头位置上的偏移（世界坐标，米）；跟随和拾取时减掉 */
    private shakeOff = new Laya.Vector3();
    private camRight = new Laya.Vector3();
    private camUp = new Laya.Vector3();
    /** followPoint 的输出，复用，不在帧循环里 new */
    private follow: CamPoint = { x: 0, y: 0, z: 0 };
    /** 开场镜头（3.10）：总时长、已放时长（introT < introDur 时在放）、起点、开始看的点；复用对象 */
    private introDur = 0;
    private introT = 0;
    private introFrom: CamPoint = { x: 0, y: 0, z: 0 };
    private introLook: CamPoint = { x: 0, y: 0, z: 0 };
    private introPos: CamPoint = { x: 0, y: 0, z: 0 };
    private introAt: CamPoint = { x: 0, y: 0, z: 0 };
    private introTarget: CamPoint = { x: 0, y: 0, z: 0 };

    constructor(private camera: Laya.Camera) { }

    /** 镜头绕角色的水平角（弧度）。移动方向相对镜头时用 */
    get yaw() { return this.camYaw; }

    /** 镜头距离乘 k（< 1 拉近）。最近可以拉到 3.5 米，角色占大半个屏幕，能看清脸和服装细节 */
    zoom(k: number) {
        this.camDist = Math.min(60, Math.max(3.5, this.camDist * k));
    }

    /** 鼠标滚轮：delta 是 Laya 事件的 delta */
    wheel(delta: number) {
        this.zoom(1 - delta * 0.02);
    }

    /** 双指缩放：ratio 是两指距离的比值（> 1 = 张开 = 拉近） */
    pinch(ratio: number) {
        this.zoom(1 / ratio);
    }

    /** 触屏拖动转镜头 */
    rotate(dx: number, dy: number) {
        // 拖动一个屏幕短边约转半圈；往右拖 = 景物跟着手指往右转
        this.camYaw -= dx * Math.PI;
        this.camPitch = Math.min(1.35, Math.max(0.25, this.camPitch + dy * Math.PI * 0.6));
    }

    /** 屏幕射线与高度场求交：步进后二分细化 */
    pickGround(sx: number, sy: number): Vec2 | null {
        this.v2.setValue(sx, sy);
        this.camera.viewportPointToRay(this.v2, this.ray);
        // 去掉震动偏移：震动是整个镜头平移，射线方向不变，只要把起点移回去
        const o = this.ray.origin, d = this.ray.direction, so = this.shakeOff;
        o.setValue(o.x - so.x, o.y - so.y, o.z - so.z);
        const above = (t: number) => o.y + d.y * t > groundY(o.x + d.x * t, o.z + d.z * t);
        let prev = 0;
        for (let t = 0.5; t < 250; t += 0.5) {
            if (!above(t)) {
                let lo = prev, hi = t;
                for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (above(m)) lo = m; else hi = m; }
                return { x: o.x + d.x * hi, z: o.z + d.z * hi };
            }
            prev = t;
        }
        return null;
    }

    /**
     * 镜头震动（1.3 新增）。strength 是最大偏移（米），duration 是时长（秒），强度随时间线性衰减到 0。
     * 正在震动时再请求：强度取两者当前值的较大者（上限 SHAKE_MAX），剩余时长取较长者，不累加。
     */
    shake(strength: number, duration: number) {
        if (!(strength > 0) || !(duration > 0)) return;
        const cur = this.shakeLeft > 0 ? this.shakeAmp * this.shakeLeft / this.shakeDur : 0;
        const left = Math.max(this.shakeLeft, duration);
        this.shakeAmp = Math.min(SHAKE_MAX, Math.max(cur, strength));
        this.shakeDur = left;
        this.shakeLeft = left;
    }

    /**
     * 开场镜头（3.10）：从 from 朝 look 看，seconds 秒内拉回跟随位置。之后每帧调 updateIntro 代替 update。
     * seconds ≤ 0 时不放
     */
    startIntro(seconds: number, from: CamPoint, look: CamPoint) {
        if (!(seconds > 0)) { this.introDur = 0; this.introT = 0; return; }
        this.introDur = seconds;
        this.introT = 0;
        this.introFrom.x = from.x; this.introFrom.y = from.y; this.introFrom.z = from.z;
        this.introLook.x = look.x; this.introLook.y = look.y; this.introLook.z = look.z;
    }

    /** 跳过开场镜头（任意键、点击）：下一次 updateIntro 返回 false，镜头从当前位置照常插值到跟随位置 */
    skipIntro() { this.introT = this.introDur; }

    /** 开场镜头还在放 */
    get introActive(): boolean { return this.introT < this.introDur; }

    /** 开场镜头已放的比例 0~1（没在放时 1，测试、DEBUG 用） */
    get introProgress(): number { return this.introDur > 0 ? Math.min(1, this.introT / this.introDur) : 1; }

    /**
     * 开场镜头的一帧（dt 用真实时间）：在放就摆镜头、返回 true；没在放返回 false（组装根这一帧改调 update）。
     * 最后一帧正好摆在跟随位置上
     */
    updateIntro(dt: number, p: Vec2): boolean {
        if (!this.introActive) return false;
        this.introT = Math.min(this.introDur, this.introT + (dt > 0 ? dt : 0));
        const py = groundY(p.x, p.z);
        const f = followPoint(p.x, p.z, this.camDist, this.camYaw, this.camPitch, groundY, this.follow);
        const tg = this.introTarget;
        tg.x = p.x; tg.y = py + this.focusHeight(); tg.z = p.z;
        const pos = this.introPos, at = this.introAt;
        introPose(introEase(this.introT / this.introDur), this.introFrom, this.introLook, f, tg, pos, at);
        this.shakeOff.setValue(0, 0, 0);
        this.camPos.setValue(pos.x, pos.y, pos.z);
        this.camera.transform.position = this.camPos;
        this.camTarget.setValue(at.x, at.y, at.z);
        this.camera.transform.lookAt(this.camTarget, this.up, false, true);
        return true;
    }

    /** 当前是否在震动（DEBUG 用） */
    get shaking() { return this.shakeLeft > 0; }

    // 低角度探索时给山脊和风车留出天空。俯视和贴身缩放时逐渐回到角色中心。
    private focusHeight(): number {
        const tilt = Math.max(0, Math.min(1, (0.78 - this.camPitch) / 0.39));
        return 1 + Math.min(2.45, (this.camDist - 3.5) * 0.29) * tilt;
    }

    /** 每帧跟随 p（角色的水平位置） */
    update(dt: number, p: Vec2) {
        this.place(p, followK(dt));
        this.applyShake(dt);
    }

    /**
     * 立即对准 p（1.10b，计划修订 #68）：镜头直接放到跟随位置，跳过插值。用在复活、传送这类瞬移之后。
     * 当前的震动偏移原样加回去（不推进震动），下一帧 update 照常从跟随位置插值、震动接着衰减。
     */
    snap(p: Vec2) {
        this.place(p, 1);
        const c = this.camPos, so = this.shakeOff;
        c.setValue(c.x + so.x, c.y + so.y, c.z + so.z);
        this.camera.transform.position = c;
    }

    /** 从去掉震动偏移的当前位置向跟随 p 的位置插值 k（k = 1 直接到位），并朝向角色。结果不含震动偏移 */
    private place(p: Vec2, k: number) {
        const py = groundY(p.x, p.z);
        const f = followPoint(p.x, p.z, this.camDist, this.camYaw, this.camPitch, groundY, this.follow);
        const tx = f.x, ty = f.y, tz = f.z;
        // 跟随从去掉上一帧震动偏移的位置开始插值（没有震动时偏移为 0，和原来完全一样）。
        // 不直接改 transform.position 返回的向量（可能是引擎内部的那一份），用局部变量
        const c = this.camera.transform.position, so = this.shakeOff;
        const cx = c.x - so.x, cy = c.y - so.y, cz = c.z - so.z;
        if (this.camPos.x === 0 && this.camPos.z === 0) this.camPos.setValue(tx, ty, tz);
        else this.camPos.setValue(cx + (tx - cx) * k, cy + (ty - cy) * k, cz + (tz - cz) * k);
        this.camera.transform.position = this.camPos;
        this.camTarget.setValue(p.x, py + this.focusHeight(), p.z);
        this.camera.transform.lookAt(this.camTarget, this.up, false, true);
    }

    /** 在跟随结果上叠加震动偏移（沿镜头右方和上方平移，朝向不变） */
    private applyShake(dt: number) {
        const so = this.shakeOff;
        if (this.shakeLeft <= 0) {
            so.setValue(0, 0, 0);
            return;
        }
        this.shakeLeft = Math.max(0, this.shakeLeft - dt);
        this.shakeT += dt;
        const a = this.shakeAmp * this.shakeLeft / this.shakeDur;
        // 两个不成整数比的正弦叠加，看起来像无规律的抖动；横向和竖向用不同的频率
        const w = this.shakeT * SHAKE_FREQ * Math.PI * 2;
        const ox = a * (0.6 * Math.sin(w) + 0.4 * Math.sin(w * 1.73 + 1.1));
        const oy = a * (0.6 * Math.sin(w * 1.21 + 2.3) + 0.4 * Math.sin(w * 2.11 + 0.4));
        const tr = this.camera.transform;
        tr.getRight(this.camRight);
        tr.getUp(this.camUp);
        const r = this.camRight, u = this.camUp;
        so.setValue(r.x * ox + u.x * oy, r.y * ox + u.y * oy, r.z * ox + u.z * oy);
        const p = this.camPos;
        p.setValue(p.x + so.x, p.y + so.y, p.z + so.z);
        tr.position = p;
    }
}
