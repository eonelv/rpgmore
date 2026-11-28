/**
 * 砍树：点树走过去砍（右键 / 手机轻点）、按住 E / 砍树按钮砍面前的树、冷却、砍树计数。
 * 由 0.3 从 Main.ts 拆出（walkToChop、chopNearby、chop、updateChop、chopTarget、chopCooldown、chopCount），逻辑和数值不变。
 * 格子改动之后的画面重建、重新寻路在 CellEdits（监听 cellChanged）。
 */
import { Player } from "../actors/Player";
import { PlayerNavigator } from "../actors/PlayerNavigator";
import { NavGrid } from "../../world/NavGrid";
import { Vec2 } from "../../world/PathFinder";
import { CELL } from "../../world/WorldConfig";
import { CellActions } from "./CellActions";

export class ChopController {
    /** 已砍的数量（HUD 用） */
    count = 0;
    /** 走到要砍的树旁边后再砍 */
    private chopTarget: { gx: number; gz: number } | null = null;
    private chopCooldown = 0;

    /** 砍用通用格子动作（任务 3.2）；砍不需要 WorldEdits（改动由 cellChanged 记录） */
    private actions: CellActions;

    constructor(private nav: NavGrid, private player: Player, private navigator: PlayerNavigator) {
        this.actions = new CellActions(nav);
    }

    /** 这一格能不能砍（点击时判断点到的是不是树） */
    canChop(gx: number, gz: number): boolean {
        return this.actions.canApply("chop", gx, gz);
    }

    /** 放弃"走过去砍"的目标（WASD 移动、攻击、另外寻路时） */
    cancel() {
        this.chopTarget = null;
    }

    /** 点击了一棵树：寻路到它旁边的可走格子，到达后砍掉 */
    walkToChop(gx: number, gz: number) {
        if (this.player.dead) return;   // 倒地中不能砍树（批次 C，计划修订 #66）
        const p = this.player.pos;
        let best: Vec2 | null = null, bestD = Infinity;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (!this.nav.walkable(gx + dx, gz + dz)) continue;
            const c = { x: (gx + dx + 0.5) * CELL, z: (gz + dz + 0.5) * CELL };
            const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2;
            if (d < bestD) { bestD = d; best = c; }
        }
        if (!best) { console.log("这棵树四周都被挡住了，先砍它旁边的树"); return; }
        this.navigator.walkTo(best);   // walkTo 会先清空 chopTarget，所以下一行要在它之后
        this.chopTarget = { gx, gz };
    }

    /** F 键：砍掉面前（或身边最近）的一棵树/灌木 */
    chopNearby() {
        const p = this.player;
        if (p.dead) return;
        const pgx = Math.floor(p.pos.x / CELL), pgz = Math.floor(p.pos.z / CELL);
        // 先看面朝方向的格子
        const fx = Math.floor((p.pos.x + Math.sin(p.heading) * CELL) / CELL);
        const fz = Math.floor((p.pos.z + Math.cos(p.heading) * CELL) / CELL);
        if (this.actions.canApply("chop", fx, fz)) { this.chop(fx, fz); return; }
        // 再找周围 8 格
        for (let dz = -1; dz <= 1; dz++)
            for (let dx = -1; dx <= 1; dx++)
                if (this.actions.canApply("chop", pgx + dx, pgz + dz)) { this.chop(pgx + dx, pgz + dz); return; }
    }

    /** 每帧：冷却倒计时；走到了目标树旁边就转身砍掉 */
    update(dt: number) {
        this.chopCooldown = Math.max(0, this.chopCooldown - dt);
        const t = this.chopTarget;
        if (!t) return;
        const p = this.player;
        if (p.dead) { this.chopTarget = null; return; }
        if (p.path.length || p.pending) return;   // 还在路上
        const d = Math.hypot((t.gx + 0.5) * CELL - p.pos.x, (t.gz + 0.5) * CELL - p.pos.z);
        if (d <= CELL * 1.6) {
            p.heading = Math.atan2((t.gx + 0.5) * CELL - p.pos.x, (t.gz + 0.5) * CELL - p.pos.z);
            p.syncNode();
            this.chop(t.gx, t.gz);
        }
        this.chopTarget = null;
    }

    private chop(gx: number, gz: number) {
        if (this.chopCooldown > 0) return;
        if (!this.actions.canApply("chop", gx, gz)) return;
        this.chopCooldown = 0.35;
        this.actions.apply("chop", gx, gz);   // 寻路数据立即更新，并触发 cellChanged（CellEdits 重建画面）
        this.count++;
    }
}
