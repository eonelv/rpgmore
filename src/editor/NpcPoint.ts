import { NPCS, NPC_ENUM } from "../data/Npcs";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/**
 * NPC 放置点（任务 3.7，照 editor/SpawnPoint.ts 的写法）。在 IDE 里新建一个 Sprite3D 节点挂上这个组件，
 * 拖到聚落里想让 NPC 站的位置。
 * - 属性只有 npcId（下拉，data/Npcs 的 NPCS）
 * - 只用节点的 X/Z 坐标，高度运行时自动贴地；节点的 Y 朝向（旋转）作为 NPC 的初始朝向
 * - 运行时由组装根收集（editor/TownCollector），交给 game/actors/NpcManager 建实体
 * - 编辑器里显示：竖线（按 NPC 配色），方便在预览地形上看到站位
 */
@regClass()
@runInEditor
export class NpcPoint extends Laya.Script {
    @property({ type: String, caption: "NPC", enumSource: NPC_ENUM, tips: "data/Npcs 的 NPCS" })
    npcId = "postmaster";

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)},${this.npcId}`;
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
            this.gizmo = new Laya.PixelLineSprite3D(16);
            this.gizmo.hideFlags = Laya.HideFlags.HideAndDontSave;
            scene.addChild(this.gizmo);
        }
        const g = this.gizmo;
        g.clear();
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const def = NPCS[this.npcId];
        const c = def ? def.color : [0.8, 0.8, 0.8];
        const col = new Laya.Color(c[0], c[1], c[2], 1);
        const white = new Laya.Color(1, 1, 1, 1);
        const y = groundY(p.x, p.z);
        // 站位竖柱（NPC 配色），头顶一小段白色
        g.addLine(new Laya.Vector3(p.x, y, p.z), new Laya.Vector3(p.x, y + 1.7, p.z), col, col);
        g.addLine(new Laya.Vector3(p.x, y + 1.7, p.z), new Laya.Vector3(p.x, y + 2.1, p.z), white, white);
    }
}
