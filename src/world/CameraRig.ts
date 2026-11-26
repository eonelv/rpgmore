/**
 * 跟随镜头：绕角色转（yaw / pitch）、缩放、视线被山挡住时抬高；屏幕点到地面的拾取。
 * 由 0.3 从 Main.ts 拆出（zoom、updateCamera、camDist/camYaw/camPitch、pickGround），逻辑和数值不变。
 * 只依赖相机和地面高度，属于 world 层；跟随的目标由调用方每帧传入。
 */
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
        const o = this.ray.origin, d = this.ray.direction;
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
        const c = this.camera.transform.position;
        if (this.camPos.x === 0 && this.camPos.z === 0) this.camPos.setValue(tx, ty, tz);
        else this.camPos.setValue(c.x + (tx - c.x) * k, c.y + (ty - c.y) * k, c.z + (tz - c.z) * k);
        this.camera.transform.position = this.camPos;
        this.camTarget.setValue(p.x, py + 1, p.z);
        this.camera.transform.lookAt(this.camTarget, this.up, false, true);
    }
}
