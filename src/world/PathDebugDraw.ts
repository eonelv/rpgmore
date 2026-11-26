/**
 * 寻路线调试绘制：主角的路径画黄线，追击中的怪物的路径画红线。
 * 由 0.3 从 Main.ts 拆出（drawPaths、drawPath、lines），逻辑不变。
 * world 层不认识怪物类，只认 PathUnit 结构（pos、path、state）。
 */
import { Vec2 } from "./PathFinder";
import { groundY } from "./WorldGen";

/** 是否绘制寻路线（排查手机帧率时临时关闭） */
export const DRAW_PATHS = false;
/** 线段缓冲的最大条数 */
const MAX_LINES = 4000;

/** 有路径的单位（主角：总是画） */
export interface PathOwner {
    readonly pos: Vec2;
    readonly path: Vec2[];
}

/** 有路径和状态的单位（怪物：只画 state === "chase" 的） */
export interface PathUnit extends PathOwner {
    readonly state: string;
}

export class PathDebugDraw {
    private lines: Laya.PixelLineSprite3D;
    private lineColorP = new Laya.Color(1, 0.9, 0.1, 1);
    private lineColorM = new Laya.Color(1, 0.2, 0.2, 1);
    private la = new Laya.Vector3();
    private lb = new Laya.Vector3();

    /** 和原来一样：线段精灵总是创建并加到场景里，只是 DRAW_PATHS = false 时不画 */
    constructor(scene: Laya.Scene3D) {
        this.lines = new Laya.PixelLineSprite3D(MAX_LINES);
        scene.addChild(this.lines);
    }

    /** 每帧调用；DRAW_PATHS = false 时什么都不做 */
    update(player: PathOwner, units: readonly PathUnit[]) {
        // 性能测试：屏蔽寻路线绘制（DRAW_PATHS 改回 true 恢复）
        if (DRAW_PATHS) this.drawPaths(player, units);
    }

    private drawPaths(player: PathOwner, units: readonly PathUnit[]) {
        this.lines.clear();
        this.drawPath(player.pos, player.path, this.lineColorP);
        for (const m of units) if (m.state === "chase") this.drawPath(m.pos, m.path, this.lineColorM);
    }

    private drawPath(from: Vec2, path: Vec2[], col: Laya.Color) {
        let prev = from;
        for (const pt of path) {
            if (this.lines.lineCount >= this.lines.maxLineCount) return;
            this.la.setValue(prev.x, groundY(prev.x, prev.z) + 0.3, prev.z);
            this.lb.setValue(pt.x, groundY(pt.x, pt.z) + 0.3, pt.z);
            this.lines.addLine(this.la, this.lb, col, col);
            prev = pt;
        }
    }
}
