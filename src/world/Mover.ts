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
    /**
     * 空中的绝对高度（米，5.1）：滑翔、下落时主角在空中，由上层（game/actors）提供，每次 syncNode 现读。
     * 节点 Y = max(地面高度, airY())，所以往下坡滑翔时主角不会跟着地形下降（复核退回第 6 条）。
     * 通用入口，world 层不关心它表示什么；null 或返回 -Infinity 时节点贴地（和原来一样）。怪物不用，保持 null。
     */
    airY: (() => number) | null = null;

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

    /**
     * 单位能不能站在 (x, z)：四个角都可走（带能力掩码）。moveFree 用；主角的空中撞墙、落点检查也用（5.1）。
     * extra：临时多加的能力位（5.1 滑翔时把水当作可飞过），默认 0
     */
    protected canStand(x: number, z: number, extra = 0): boolean {
        const n = this.nav, a = (this.abilities ? this.abilities() : 0) | extra;
        return n.walkableWorld(x - RADIUS, z - RADIUS, a) && n.walkableWorld(x + RADIUS, z - RADIUS, a) &&
            n.walkableWorld(x - RADIUS, z + RADIUS, a) && n.walkableWorld(x + RADIUS, z + RADIUS, a);
    }

    syncNode() {
        // 5.1：空中（滑翔、下落）用绝对高度，取它和地面高度的较大值；构造期本类字段还没初始化，用真值判断
        const g = groundY(this.pos.x, this.pos.z);
        const y = this.airY ? Math.max(g, this.airY()) : g;
        this.tmp.setValue(this.pos.x, y, this.pos.z);
        this.node.transform.position = this.tmp;
        this.node.transform.localRotationEulerY = this.heading * 180 / Math.PI;
    }

    cancelPath() {
        if (this.pending) { this.pending.cancelled = true; this.pending = null; }
        this.path = [];
        this.partial = false;
    }
}
