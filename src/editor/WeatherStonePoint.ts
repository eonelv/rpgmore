import { WEATHER_STONE_DEFAULTS, WEATHER_STONE_INTERACT_RANGE, WeatherStoneInfo } from "../data/Weather";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/**
 * 观天石（天气预报，任务 4.2，设计 07 §4.4；照 editor/WaystonePoint.ts 的写法）。
 * 在 IDE 里新建一个 Sprite3D 节点挂上这个组件，拖到聚落里（每个聚落 1 块）。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：编号（不填用节点名）、名字（提示里显示）
 * - 编辑器里显示：淡紫色竖柱 = 观天石，圈 = 交互范围（4 米）
 * - 运行时由组装根收集（editor/WeatherStoneCollector），靠近按交互键调 WeatherState.stoneForecast 显示接下来 3 段天气
 *
 * 场景里的观天石由 tools/scene/layout311.ts 的 WEATHER_STONE_LAYOUT 用脚本写进 Scene.ls（不要手改），
 * 要等 IDE 生成本文件的 .meta 才写（没有 .meta 时脚本跳过）。字段初值必须和 data/Weather 的 WEATHER_STONE_DEFAULTS 一致。
 */
@regClass()
@runInEditor
export class WeatherStonePoint extends Laya.Script {
    @property({ type: String, caption: "编号", tips: "唯一编号，例如 changfeng_shili_stone；不填则用节点名" })
    stoneId: string = WEATHER_STONE_DEFAULTS.stoneId;

    @property({ type: String, caption: "名字", tips: "提示里显示的名字，例如 十里亭驿观天石" })
    stoneName: string = WEATHER_STONE_DEFAULTS.stoneName;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据（编号为空时用节点名，名字为空时用编号） */
    toInfo(): WeatherStoneInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const id = this.stoneId || this.owner.name;
        return { id, name: this.stoneName || id, x: p.x, z: p.z };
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
            this.gizmo = new Laya.PixelLineSprite3D(64);
            this.gizmo.hideFlags = Laya.HideFlags.HideAndDontSave;
            scene.addChild(this.gizmo);
        }
        const g = this.gizmo;
        g.clear();
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const violet = new Laya.Color(0.8, 0.65, 1, 1), white = new Laya.Color(1, 1, 1, 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        const r = WEATHER_STONE_INTERACT_RANGE, N = 32;
        for (let i = 0; i < N; i++) {
            const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
            const x0 = p.x + Math.cos(t0) * r, z0 = p.z + Math.sin(t0) * r;
            const x1 = p.x + Math.cos(t1) * r, z1 = p.z + Math.sin(t1) * r;
            a.setValue(x0, groundY(x0, z0) + 0.3, z0);
            b.setValue(x1, groundY(x1, z1) + 0.3, z1);
            g.addLine(a, b, violet, violet);
        }
        const y = groundY(p.x, p.z);
        a.setValue(p.x, y, p.z); b.setValue(p.x, y + 8, p.z);
        g.addLine(a, b, violet, white);
    }
}
