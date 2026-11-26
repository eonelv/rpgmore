/**
 * 跟随镜头：绕角色转（yaw / pitch）、缩放、视线被山挡住时抬高；屏幕点到地面的拾取。
 * 由 0.3 从 Main.ts 拆出（zoom、updateCamera、camDist/camYaw/camPitch、pickGround），逻辑和数值不变。
 * 只依赖相机和地面高度，属于 world 层；跟随的目标由调用方每帧传入。
 *
 * 镜头震动（1.3 新增，设计 01 §6）：shake(strength, duration) 请求一次震动，update 在跟随结果上叠加一个
 * 沿镜头右方和上方的平移偏移（整个镜头平移，朝向不变）。跟随的插值以去掉偏移后的位置为准，所以震动不会累积进跟随；
 * pickGround 把射线起点减去当前偏移，拾取结果和不震动时一样。update 的 dt 应传真实时间（顿帧时也要震）。
 */
import { SHAKE_FREQ, SHAKE_MAX } from "../data/Feedback";
import { Vec2 } from "./PathFinder";
import { groundY } from "./WorldGen";

export class CameraRig {
    private camDist = 26;
    /** 镜头绕角色的水平角（弧度）：0 = 镜头在角色的 +Z 方向，朝 -Z 看 */
    private camYaw = 0;
    /** 镜头俯仰角（弧度），默认约 48.6°，和原来固定镜头的角度一样 */
    private camPitch = Math.atan2(0.85, 0.75);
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

    /** 当前是否在震动（DEBUG 用） */
    get shaking() { return this.shakeLeft > 0; }

    /** 每帧跟随 p（角色的水平位置） */
    update(dt: number, p: Vec2) {
        const py = groundY(p.x, p.z);
        const k = 1 - Math.exp(-dt * 8);
        // 镜头到角色的距离和原来固定镜头一样（水平 0.75、竖直 0.85 倍 camDist），按 yaw / pitch 绕角色转
        const r = this.camDist * Math.hypot(0.75, 0.85);
        const horiz = r * Math.cos(this.camPitch);
        const tx = p.x + Math.sin(this.camYaw) * horiz, tz = p.z + Math.cos(this.camYaw) * horiz;
        // 视线被山挡住时抬高相机：沿 角色->相机 采样，保证视线高出地面至少 1.5 米
        const eye = py + 1;
        let ty = py + r * Math.sin(this.camPitch);
        for (let i = 1; i <= 12; i++) {
            const t = i / 12;
            const h = groundY(p.x + (tx - p.x) * t, p.z + (tz - p.z) * t) + 1.5;
            ty = Math.max(ty, eye + (h - eye) / t);
        }
        // 跟随从去掉上一帧震动偏移的位置开始插值（没有震动时偏移为 0，和原来完全一样）。
        // 不直接改 transform.position 返回的向量（可能是引擎内部的那一份），用局部变量
        const c = this.camera.transform.position, so = this.shakeOff;
        const cx = c.x - so.x, cy = c.y - so.y, cz = c.z - so.z;
        if (this.camPos.x === 0 && this.camPos.z === 0) this.camPos.setValue(tx, ty, tz);
        else this.camPos.setValue(cx + (tx - cx) * k, cy + (ty - cy) * k, cz + (tz - cz) * k);
        this.camera.transform.position = this.camPos;
        this.camTarget.setValue(p.x, py + 1, p.z);
        this.camera.transform.lookAt(this.camTarget, this.up, false, true);
        this.applyShake(dt);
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
