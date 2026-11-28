import { TownInfo, TOWN_GROUND_GRASS, TOWN_GROUND_PATH } from "../world/Towns";
import { Cell } from "../world/WorldConfig";
import { TOWNS, TOWN_ENUM } from "../data/Npcs";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/**
 * 聚落印章（任务 3.7，照 editor/SpawnPoint.ts 的写法）。在 IDE 里新建一个 Sprite3D 节点挂上这个组件，
 * 拖到地形上聚落中心的位置。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：聚落 id（下拉，data/Npcs 的 TOWNS）、半径、地面风格（草地 / 石板路）
 * - 世界生成时（world/Towns 的印章钩子）把半径内的树、灌木、岩石清掉，地面换成所选风格
 * - 编辑器里显示：黄色圆圈 = 印章范围，中心竖柱
 * - 运行时由组装根收集（editor/TownCollector），注入 generateChunk 的印章钩子；预览由 editor/WorldPreview 注入
 *
 * 名字（聚落名）由"聚落 id"决定，TownInfo.name 从 TOWNS 取；节点名不作为 id（和 SpawnPoint 不同，聚落 id 是显式选的）。
 */
@regClass()
@runInEditor
export class TownArea extends Laya.Script {
    @property({ type: String, caption: "聚落", enumSource: TOWN_ENUM, tips: "data/Npcs 的 TOWNS" })
    townId = "shili";

    @property({ type: Number, caption: "半径（米）", min: 4, max: 120, step: 1, tips: "印章作用范围：圈内清掉树和石头、换成聚落地面" })
    radius = 28;

    @property({ type: Boolean, caption: "地面用石板路", tips: "勾选 = 石板路，不勾 = 草地（默认草地）" })
    paved = false;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据 */
    toInfo(): TownInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const def = TOWNS[this.townId];
        return {
            id: this.townId,
            name: def ? def.name : this.townId,
            x: p.x, z: p.z,
            radius: Math.max(4, this.radius),
            ground: this.paved ? TOWN_GROUND_PATH : TOWN_GROUND_GRASS,
        };
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)},${this.townId},${this.radius},${this.paved}`;
        if (key !== this.drawnKey) {
            this.drawnKey = key;
            this.draw();
        }
    }

    onDisable() { this.clearGizmo(); }
    onDestroy() { this.clearGizmo(); }

    private clearGizmo() {
        if (this.gizmo) { this.gizmo.destroy(); this.gizmo = null; }
        this.drawnKey = "";
    }

    private draw() {
        const scene = (this.owner as Laya.Sprite3D).scene;
        if (!scene) return;
        if (!this.gizmo) {
            this.gizmo = new Laya.PixelLineSprite3D(256);
            this.gizmo.hideFlags = Laya.HideFlags.HideAndDontSave;
            scene.addChild(this.gizmo);
        }
        const g = this.gizmo;
        g.clear();
        const info = this.toInfo();
        // 石板路用灰褐色，草地用绿色，和地面风格对应
        const ground = info.ground === Cell.Road;
        const col = ground ? new Laya.Color(0.8, 0.7, 0.45, 1) : new Laya.Color(0.6, 0.9, 0.4, 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        // 范围圈（贴地）
        const N = 64;
        for (let i = 0; i < N; i++) {
            const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
            const x0 = info.x + Math.cos(t0) * info.radius, z0 = info.z + Math.sin(t0) * info.radius;
            const x1 = info.x + Math.cos(t1) * info.radius, z1 = info.z + Math.sin(t1) * info.radius;
            a.setValue(x0, groundY(x0, z0) + 0.3, z0);
            b.setValue(x1, groundY(x1, z1) + 0.3, z1);
            g.addLine(a, b, col, col);
        }
        // 中心竖柱
        const cy = groundY(info.x, info.z);
        a.setValue(info.x, cy, info.z); b.setValue(info.x, cy + 10, info.z);
        g.addLine(a, b, col, col);
    }
}
