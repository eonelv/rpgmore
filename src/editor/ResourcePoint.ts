import { MATERIALS } from "../data/Materials";
import { RESOURCE_POINT_DEFAULTS, RarePointInfo } from "../data/World";
import { WEATHERS, WEATHER_IDS } from "../data/Weather";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/** 素材下拉：只列稀有素材 */
const RARE_ENUM = [{ name: "（未选）", value: "" },
    ...Object.keys(MATERIALS).filter(k => MATERIALS[k].rare).map(k => ({ name: MATERIALS[k].name, value: k }))];
/** 天气下拉：不限 + 全部天气 */
const WEATHER_ENUM = [{ name: "不限", value: "" }, ...WEATHER_IDS.map(id => ({ name: WEATHERS[id].name, value: id as string }))];
/** 时段下拉：不限 + 四个时段（core/GameClock 的 DayPhase） */
const PERIOD_ENUM = [
    { name: "不限", value: "" }, { name: "清晨", value: "dawn" }, { name: "白天", value: "day" },
    { name: "黄昏", value: "dusk" }, { name: "夜晚", value: "night" },
];

/**
 * 稀有素材点（任务 4.3，设计 10 §3.2、§8；照 editor/WeatherStonePoint.ts 的写法）。
 * 在 IDE 里新建一个 Sprite3D 节点挂上这个组件，拖到指定地点（风铃草：长风原风车岗；枫心木：赤枫丘斜阳岭）。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：编号（不填用节点名）、素材（只能选稀有素材）、天气、时段（都可以不限，两项都要满足）、半径（交互范围）
 * - 条件满足时出现（带光柱），条件结束 1 分钟后消失（主角正站在圈里采的，等他离开或采完）；采过 10 分钟后恢复
 * - 编辑器里显示：金色竖柱 = 素材点，圈 = 交互半径
 * - 运行时由组装根收集（editor/ResourceCollector），交给 game/world/Resources
 *
 * 场景里的素材点由 tools/scene/layout311.ts 的 RESOURCE_POINT_LAYOUT 用脚本写进 Scene.ls（不要手改），
 * 要等 IDE 生成本文件的 .meta 才写（没有 .meta 时脚本跳过）。字段初值必须和 data/World 的 RESOURCE_POINT_DEFAULTS 一致。
 */
@regClass()
@runInEditor
export class ResourcePoint extends Laya.Script {
    @property({ type: String, caption: "编号", tips: "唯一编号，例如 changfeng_windbell；不填则用节点名" })
    pointId: string = RESOURCE_POINT_DEFAULTS.pointId;

    @property({ type: String, caption: "素材", enumSource: RARE_ENUM })
    materialId: string = RESOURCE_POINT_DEFAULTS.materialId;

    @property({ type: String, caption: "天气", enumSource: WEATHER_ENUM, tips: "出现要求的天气；不限则只看时段" })
    weather: string = RESOURCE_POINT_DEFAULTS.weather;

    @property({ type: String, caption: "时段", enumSource: PERIOD_ENUM, tips: "出现要求的时段；不限则只看天气" })
    period: string = RESOURCE_POINT_DEFAULTS.period;

    @property({ type: Number, caption: "半径（米）", min: 1, max: 10, step: 0.5, tips: "站进这个圈按交互键采集" })
    radius: number = RESOURCE_POINT_DEFAULTS.radius;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据（编号为空时用节点名） */
    toInfo(): RarePointInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        return {
            id: this.pointId || this.owner.name, materialId: this.materialId, weather: this.weather, period: this.period,
            radius: Math.max(1, this.radius), x: p.x, z: p.z,
        };
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)},${this.radius}`;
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
        const gold = new Laya.Color(1, 0.85, 0.35, 1), white = new Laya.Color(1, 1, 1, 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        const r = Math.max(1, this.radius), N = 32;
        for (let i = 0; i < N; i++) {
            const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
            const x0 = p.x + Math.cos(t0) * r, z0 = p.z + Math.sin(t0) * r;
            const x1 = p.x + Math.cos(t1) * r, z1 = p.z + Math.sin(t1) * r;
            a.setValue(x0, groundY(x0, z0) + 0.3, z0);
            b.setValue(x1, groundY(x1, z1) + 0.3, z1);
            g.addLine(a, b, gold, gold);
        }
        const y = groundY(p.x, p.z);
        a.setValue(p.x, y, p.z); b.setValue(p.x, y + 8, p.z);
        g.addLine(a, b, gold, white);
    }
}
