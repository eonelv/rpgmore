/**
 * 基础移动单位：沿路径点走、WASD 自由移动、把位置同步到节点。主角和怪物共用。
 * 只依赖导航网格和地面高度，属于 world 层（由 0.2 从 world/Actors.ts 拆出）。
 */
import { NavGrid } from "./NavGrid";
import { PathRequest, Vec2 } from "./PathFinder";
import { groundY } from "./WorldGen";

const RADIUS = 0.45;

/** 沿路径点移动的单位（主角和怪物共用） */
export class Mover {
    readonly node: Laya.Sprite3D;
    pos: Vec2;
    path: Vec2[] = [];
    speed: number;
    /** 当前路径只是去往远处目标的一段 */
    partial = false;
    finalTarget: Vec2 | null = null;
    pending: PathRequest | null = null;
    private tmp = new Laya.Vector3();
    /** 朝向（弧度），0 = +Z 方向 */
    heading = 0;
    /**
     * 自由移动时带的能力位掩码（批次 B 接线，计划修订 #98 ③）：主角由组装根注入 Abilities.mask，用的时候现读。
     * 怪物由 Monster 构造时设成 () => mods.abilities（5.0）；null = 不带能力（设计 05 §7）
     */
    abilities: (() => number) | null = null;

    constructor(node: Laya.Sprite3D, pos: Vec2, speed: number, protected nav: NavGrid) {
        this.node = node;
        this.pos = { x: pos.x, z: pos.z };
        this.speed = speed;
        this.syncNode();
    }

    /** 沿路径走 dt 秒，返回是否到达路径终点 */
    advance(dt: number): boolean {
        let budget = this.speed * dt;
        while (budget > 0 && this.path.length > 0) {
            const t = this.path[0];
            const dx = t.x - this.pos.x, dz = t.z - this.pos.z;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d <= budget) {
                this.pos.x = t.x; this.pos.z = t.z;
                budget -= d;
                this.path.shift();
            } else {
                this.pos.x += dx / d * budget;
                this.pos.z += dz / d * budget;
                budget = 0;
            }
            if (d > 1e-4) this.heading = Math.atan2(dx, dz);
        }
        this.syncNode();
        return this.path.length === 0;
    }

    /** 自由移动（WASD），按轴分别检测阻挡，可以贴着墙滑动 */
    moveFree(dx: number, dz: number) {
        if (dx === 0 && dz === 0) return;
        this.heading = Math.atan2(dx, dz);
        const nx = this.pos.x + dx;
        if (this.canStand(nx, this.pos.z)) this.pos.x = nx;
        const nz = this.pos.z + dz;
        if (this.canStand(this.pos.x, nz)) this.pos.z = nz;
        this.syncNode();
    }

    private canStand(x: number, z: number): boolean {
        const n = this.nav, a = this.abilities ? this.abilities() : 0;
        return n.walkableWorld(x - RADIUS, z - RADIUS, a) && n.walkableWorld(x + RADIUS, z - RADIUS, a) &&
            n.walkableWorld(x - RADIUS, z + RADIUS, a) && n.walkableWorld(x + RADIUS, z + RADIUS, a);
    }

    syncNode() {
        this.tmp.setValue(this.pos.x, groundY(this.pos.x, this.pos.z), this.pos.z);
        this.node.transform.position = this.tmp;
        this.node.transform.localRotationEulerY = this.heading * 180 / Math.PI;
    }

    cancelPath() {
        if (this.pending) { this.pending.cancelled = true; this.pending = null; }
        this.path = [];
        this.partial = false;
    }
}
