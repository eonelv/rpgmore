import { WAYSTONE_DEFAULTS, WAYSTONE_INTERACT_RANGE, WAYSTONE_REFILL_RANGE, WaystoneInfo } from "../data/Explore";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/**
 * 风铃石（传送点，任务 3.9b，设计 12 §5；照 editor/BossLair.ts、SpawnPoint.ts 的写法）。
 * 在 IDE 里新建一个 Sprite3D 节点挂上这个组件，拖到想放风铃石的地方（每个区域 3 个：聚落里 1 个、野外 2 个，设计 08 §2）。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：编号（不填用节点名，存档引用它）、名字（地图和提示里显示）
 * - 编辑器里显示：青色竖柱 = 风铃石，内圈 = 交互（激活）范围，外圈 = 补满药瓶的范围
 * - 运行时由组装根收集（editor/WaystoneCollector），交给 game/explore/Waystones
 *
 * 场景里的风铃石由 tools/scene/layout311.ts 的 WAYSTONE_LAYOUT 用脚本写进 Scene.ls（不要手改），
 * tools/levelCheck.ts 检查小地名、可走、从出生点不带能力走得到。
 * 字段初值必须和 data/Explore 的 WAYSTONE_DEFAULTS 一致。
 */
@regClass()
@runInEditor
export class WaystonePoint extends Laya.Script {
    @property({ type: String, caption: "编号", tips: "唯一编号，例如 changfeng_shili；不填则用节点名（存档引用它，摆好后不要改）" })
    waystoneId: string = WAYSTONE_DEFAULTS.waystoneId;

    @property({ type: String, caption: "名字", tips: "地图上、激活提示里显示的名字，例如 十里亭驿" })
    waystoneName: string = WAYSTONE_DEFAULTS.waystoneName;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据（编号为空时用节点名，名字为空时用编号） */
    toInfo(): WaystoneInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const id = this.waystoneId || this.owner.name;
        return { id, name: this.waystoneName || id, x: p.x, z: p.z };
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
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
            this.gizmo = new Laya.PixelLineSprite3D(128);
            this.gizmo.hideFlags = Laya.HideFlags.HideAndDontSave;
            scene.addChild(this.gizmo);
        }
        const g = this.gizmo;
        g.clear();
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const cyan = new Laya.Color(0.3, 0.95, 1, 1), white = new Laya.Color(1, 1, 1, 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        for (const [r, col] of [[WAYSTONE_INTERACT_RANGE, cyan], [WAYSTONE_REFILL_RANGE, white]] as const) {
            const N = 32;
            for (let i = 0; i < N; i++) {
                const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
                const x0 = p.x + Math.cos(t0) * r, z0 = p.z + Math.sin(t0) * r;
                const x1 = p.x + Math.cos(t1) * r, z1 = p.z + Math.sin(t1) * r;
                a.setValue(x0, groundY(x0, z0) + 0.3, z0);
                b.setValue(x1, groundY(x1, z1) + 0.3, z1);
                g.addLine(a, b, col, col);
            }
        }
        const y = groundY(p.x, p.z);
        a.setValue(p.x, y, p.z); b.setValue(p.x, y + 12, p.z);
        g.addLine(a, b, cyan, white);
    }
}
