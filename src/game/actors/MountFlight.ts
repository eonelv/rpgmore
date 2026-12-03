/**
 * 灵鹤起飞和海风（任务 5.13；设计 06 §3 灵鹤）。纯逻辑，不依赖 Laya，tools/test/mounts5.test.ts 直接测。
 *
 * 起飞 = 加强版滑翔（复用 5.1 滑翔的做法：记绝对高度 y，离地高度 = y − 地面高度，每帧按下降速度降 y，降到地面就着地）：
 * - 条件：骑着灵鹤，前方 CRANE_TAKEOFF_PROBE（10）米内有比脚下低 CRANE_TAKEOFF_HEIGHT（6）米以上的地方（站在崖边、高台边）。
 * - 水平速度 = 灵鹤速度（24 米/秒），下降速度 = 24 / CRANE_GLIDE_RATIO（14），所以滑翔距离 ≈ 高度 × 14。
 * - 起飞后先在高台上"助跑"：前方地面不比 y 高时贴着地面走，最多 CRANE_TAKEOFF_PROBE 米（否则在崖顶平地上一起飞就落地了）。
 * - 不能升高、不能越过山体：前方地面比 y 高、或者前方飞不过去（山体、树、岩石、建筑、灌木）时停住水平位移，
 *   以 CRANE_DROP_SPEED 垂直落下（骑在鹤上不摔伤）。
 * - 着地在水面上就接着掠水（Mount 按深水扣灵息）。
 * - 东域外海：飞进去（或在外海水面上，由 Mount 调 blowBack）时被海风吹回岸边：不受控制地以 CRANE_BLOW_SPEED 直线飞回给定的岸边点。
 *
 * 本类只决定位置和高度；坐骑状态（骑着谁、下马）在 Mount。地形由 env 注入（游戏里 groundAt = WorldGen.groundY，
 * canFly = 灵鹤能站的格子，outerSea = isEastOuterSea）。计时用玩法 dt。
 */
import type { Vec2 } from "../../core/Types";
import {
    CRANE_BLOW_SPEED, CRANE_DROP_SPEED, CRANE_GLIDE_RATIO, CRANE_TAKEOFF_HEIGHT, CRANE_TAKEOFF_PROBE, CRANE_TAKEOFF_STEP, CRANE_TAXI_STEP_UP,
} from "../../data/Mounts";
import { Slot, areaOf, newAreaRef } from "../../world/Biome";
import { Cell } from "../../world/WorldConfig";

/** 地形查询（游戏里由 Mount 拼好） */
export interface FlightEnv {
    /** 地面高度（米，绝对值；水面上是水面高度） */
    groundAt(x: number, z: number): number;
    /** 灵鹤能不能飞过 / 落在 (x, z)：可走格和水可以；山体、树、岩石、建筑、灌木不行 */
    canFly(x: number, z: number): boolean;
    /** (x, z) 是不是东域外海 */
    outerSea(x: number, z: number): boolean;
}

/** 飞行阶段：none 不在空中；glide 滑翔；drop 撞到东西后垂直落下；blown 被海风吹回岸边 */
export type FlightPhase = "none" | "glide" | "drop" | "blown";

/** step 的结果：none 不在空中；flying 还在飞；landed 这一帧着地；blown 正被风吹（含这一帧开始被吹） */
export type FlightStep = "none" | "flying" | "landed" | "blown";

const AREA_TMP = newAreaRef();

/**
 * 东域外海（设计 06 §3"进入东域外海会被海风吹回岸边"）：东域（Biome 的 Slot.East，任何世界单元）里的水。
 * 东域的岛是陆地，不算；要过海得用小船（渡海，设计 05 §4.7）
 */
export function isEastOuterSea(x: number, z: number, kind: number): boolean {
    if (kind !== Cell.Water) return false;
    return areaOf(x, z, AREA_TMP).slot === Slot.East;
}

export class MountFlight {
    private _phase: FlightPhase = "none";
    /** 绝对高度（米） */
    private y = 0;
    private air = 0;
    /** 飞行方向（单位向量） */
    private hx = 0;
    private hz = 1;
    /** 高台上还能"助跑"多远（米） */
    private taxi = 0;
    /** 起飞点（飞进外海时吹回这里） */
    private homeX = 0;
    private homeZ = 0;
    /** 被风吹回的目标 */
    private bx = 0;
    private bz = 0;

    constructor(private readonly env: FlightEnv) { }

    get phase(): FlightPhase { return this._phase; }
    /** 在空中（滑翔、落下、被风吹）：这时移动由本类接管 */
    get active(): boolean { return this._phase !== "none"; }
    /** 离地高度（米） */
    get airHeight(): number { return this.air; }
    /** 飞行方向（画面朝向用） */
    get headingX(): number { return this.hx; }
    get headingZ(): number { return this.hz; }

    /** 能不能从 (x, z) 朝 (dx, dz) 起飞：前方 10 米内（飞得过去的部分）有低 6 米以上的地方 */
    canTakeoff(x: number, z: number, dx: number, dz: number): boolean {
        const len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 0)) return false;
        const ux = dx / len, uz = dz / len, g0 = this.env.groundAt(x, z);
        for (let d = CRANE_TAKEOFF_STEP; d <= CRANE_TAKEOFF_PROBE + 1e-9; d += CRANE_TAKEOFF_STEP) {
            const px = x + ux * d, pz = z + uz * d;
            if (!this.env.canFly(px, pz)) return false;
            if (g0 - this.env.groundAt(px, pz) >= CRANE_TAKEOFF_HEIGHT) return true;
        }
        return false;
    }

    /** 起飞（不检查骑着谁，Mount 检查）。不够高返回 false、什么都不改 */
    takeoff(x: number, z: number, dx: number, dz: number): boolean {
        if (this._phase !== "none" || !this.canTakeoff(x, z, dx, dz)) return false;
        const len = Math.sqrt(dx * dx + dz * dz);
        this.hx = dx / len; this.hz = dz / len;
        this.y = this.env.groundAt(x, z);
        this.air = 0;
        this.taxi = CRANE_TAKEOFF_PROBE;
        this.homeX = x; this.homeZ = z;
        this._phase = "glide";
        return true;
    }

    /** 被海风吹回 (x, z)（Mount 在外海水面上调；飞行中飞进外海时本类自己调，目标是起飞点） */
    blowBack(x: number, z: number) {
        this.bx = x; this.bz = z;
        this._phase = "blown";
    }

    /** 立即结束（下马、读档、传送） */
    reset() {
        this._phase = "none";
        this.air = 0;
    }

    /**
     * 推进一帧，直接改 pos。speed = 灵鹤速度（米/秒）；(dx, dz) = 移动输入的世界方向（没输入为 0，按原方向继续飞）
     */
    step(pos: Vec2, dt: number, speed: number, dx: number, dz: number): FlightStep {
        if (this._phase === "none") return "none";
        if (!(dt > 0)) return this._phase === "blown" ? "blown" : "flying";
        const env = this.env;
        if (this._phase === "blown") {
            const ex = this.bx - pos.x, ez = this.bz - pos.z, dist = Math.sqrt(ex * ex + ez * ez), mv = CRANE_BLOW_SPEED * dt;
            if (dist <= mv) {
                pos.x = this.bx; pos.z = this.bz;
                this.reset();
                return "landed";
            }
            this.hx = ex / dist; this.hz = ez / dist;
            pos.x += this.hx * mv; pos.z += this.hz * mv;
            this.air = 0;
            return "blown";
        }
        let nx = pos.x, nz = pos.z;
        if (this._phase === "glide") {
            const len = Math.sqrt(dx * dx + dz * dz);
            if (len > 0) { this.hx = dx / len; this.hz = dz / len; }
            const mv = speed * dt;
            const tx = pos.x + this.hx * mv, tz = pos.z + this.hz * mv;
            if (env.outerSea(tx, tz)) { this.blowBack(this.homeX, this.homeZ); return "blown"; }
            const gt = env.groundAt(tx, tz), up = this.taxi > 0 ? CRANE_TAXI_STEP_UP : 0;
            if (!env.canFly(tx, tz) || gt > this.y + up) this._phase = "drop";   // 不能升高、不能越过山体
            else {
                nx = tx; nz = tz;
                if (this.taxi > 0) { this.taxi -= mv; if (gt > this.y) this.y = gt; }
            }
        }
        this.y -= (this._phase === "glide" ? speed / CRANE_GLIDE_RATIO : CRANE_DROP_SPEED) * dt;
        const g = env.groundAt(nx, nz);
        if (this.y <= g) {
            if (this._phase === "glide" && this.taxi > 0) this.y = g;   // 还在高台上助跑：贴着地面走
            else {
                pos.x = nx; pos.z = nz;
                this.reset();
                return "landed";
            }
        }
        pos.x = nx; pos.z = nz;
        this.air = this.y - g;
        return "flying";
    }
}
