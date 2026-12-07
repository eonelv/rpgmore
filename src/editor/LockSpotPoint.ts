import { ABILITIES } from "../data/Abilities";
import { LOCK_INNER_MAX, LOCK_INNER_MIN, LOCK_SPOT_KINDS, LOCK_STAMP_KINDS, LOCK_THICKNESS_MAX } from "../data/World";
import { LOCK_SPOT_DEFAULTS, LockSpotInfo, lockSpotFromProps, outerRadius } from "../world/LockStamps";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/** 下拉选项（编辑器用） */
const ABILITY_ENUM = ABILITIES.map(a => ({ name: a.name, value: a.id }));
const KIND_ENUM = LOCK_SPOT_KINDS.map(k => ({ name: k.name, value: k.id }));
const STAMP_ENUM = LOCK_STAMP_KINDS.map(k => ({ name: k.name, value: k.id }));

/** 印章范围圈的颜色（按印章类型）：水蓝、灌木绿、裂岩灰、藤蔓深绿、天然的锁白 */
const STAMP_COLORS: Readonly<Record<string, [number, number, number]>> = {
    none: [1, 1, 1],
    moat: [0.3, 0.6, 1],
    bush: [0.4, 0.8, 0.3],
    crackedRock: [0.7, 0.7, 0.7],
    vineWall: [0.2, 0.55, 0.25],
    // 5.18
    spiritGate: [0.62, 0.55, 0.9],
    vineGate: [0.45, 0.4, 0.7],
    chasm: [0.35, 0.2, 0.15],
    chasmMoat: [0.3, 0.35, 0.6],
    moatGate: [0.45, 0.6, 0.95],
    gorge: [0.5, 0.3, 0.2],
    thunderGate: [0.95, 0.85, 0.3],
    rapidsGate: [0.6, 0.85, 1],
};

/**
 * 锁点（任务 3.3，设计 05 §5，照 editor/SpawnPoint.ts 和 editor/TownArea.ts 的写法）。
 * 在 IDE 里新建一个 Sprite3D 节点挂上这个组件，拖到锁点中心（宝箱、神龛的位置）。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：编号（不填用节点名）、需要的能力（可以多选，全部都要有）、灵息门槛、种类、奖励表编号、
 *   印章类型、内圈半径（米）、环厚度（格子数，小于设计最小尺寸时按最小尺寸）
 * - 编辑器里显示：内圈（锁点所在的空地）和外圈（印章环的外沿），颜色按印章类型；中心竖柱，金色 = 组合锁（需要 2 项以上）
 * - 运行时由组装根收集（editor/LockSpotCollector），注入 generateChunk 的印章钩子（在聚落之后）；
 *   预览由 editor/WorldPreview 注入；连通检查用 tools/lockAudit（直接读 Scene.ls，不经过本组件）
 *
 * 字段初值必须和 world/LockStamps 的 LOCK_SPOT_DEFAULTS 一致：Laya 不把等于初值的属性写进 Scene.ls，
 * tools/lockAudit 读不到的属性按 LOCK_SPOT_DEFAULTS 补。
 */
@regClass()
@runInEditor
export class LockSpotPoint extends Laya.Script {
    @property({ type: String, caption: "编号", tips: "唯一编号，例如 cfy_island_01；不填则用节点名" })
    spotId = "";

    @property({ type: ["string"], caption: "需要的能力", tips: "全部都要有才能到达；组合锁填 2 项",
        elementProps: { enumSource: ABILITY_ENUM } })
    needs: string[] = [];

    @property({ type: Number, caption: "灵息门槛", min: 0, max: 1000, step: 10, tips: "额外的灵息要求（游泳距离），0 = 没有" })
    stamina = 0;

    @property({ type: String, caption: "种类", enumSource: KIND_ENUM })
    kind = "chest";

    @property({ type: String, caption: "奖励表编号", tips: "设计 16 的奖励表；阶段 3 只登记" })
    reward = "";

    @property({ type: String, caption: "印章", enumSource: STAMP_ENUM, tips: "让地形真的锁住；无 = 天然的锁（湖心岛等）" })
    stamp = "none";

    @property({ type: Number, caption: "内圈半径（米）", min: LOCK_INNER_MIN, max: LOCK_INNER_MAX, step: 1,
        tips: "锁点所在的空地；圈内的树、灌木、岩石清成草地" })
    inner = LOCK_SPOT_DEFAULTS.inner;

    @property({ type: Number, caption: "环厚度（格）", min: 0, max: LOCK_THICKNESS_MAX, step: 1,
        tips: "1 格 = 2 米。小于最小尺寸时按最小尺寸：水 5、灌木 3、裂岩 2、藤蔓 2、灵门 2、藤门 2+2、深谷 5、深谷水 5+5、水门 5+2、峡谷 10、雷门 2、急流 3（多出的厚度给最内层）" })
    thickness = 0;

    @property({ type: Number, caption: "门口方向（度）", min: 0, max: 359, step: 90,
        tips: "5.18：雷门圈、急流圈的门口朝哪边（0 = 正东 +X，90 = 正南 +Z）。门口格子由 data/World 的 lockGateCells 算，机关表要和它一致" })
    gateAngle = 0;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据（不认识的值按缺省，问题打到控制台） */
    toInfo(): LockSpotInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const warnings: string[] = [];
        const info = lockSpotFromProps({
            spotId: this.spotId, needs: this.needs, stamina: this.stamina, kind: this.kind, reward: this.reward,
            stamp: this.stamp, inner: this.inner, thickness: this.thickness, gateAngle: this.gateAngle,
        }, p.x, p.z, this.owner.name, warnings);
        for (const w of warnings) console.warn("[LockSpotPoint] " + w);
        return info;
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)},${this.stamp},${this.inner},${this.thickness},${this.gateAngle},${(this.needs || []).join("+")}`;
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
        const c = STAMP_COLORS[info.stamp] ?? STAMP_COLORS.none;
        const col = new Laya.Color(c[0], c[1], c[2], 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        const ring = (r: number) => {
            const N = 48;
            for (let i = 0; i < N; i++) {
                const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
                const x0 = info.x + Math.cos(t0) * r, z0 = info.z + Math.sin(t0) * r;
                const x1 = info.x + Math.cos(t1) * r, z1 = info.z + Math.sin(t1) * r;
                a.setValue(x0, groundY(x0, z0) + 0.3, z0);
                b.setValue(x1, groundY(x1, z1) + 0.3, z1);
                g.addLine(a, b, col, col);
            }
        };
        ring(info.inner);
        if (info.thickness > 0) ring(outerRadius(info));
        // 中心竖柱：组合锁（2 项以上）用金色
        const top = info.needs.length >= 2 ? new Laya.Color(1, 0.85, 0.2, 1) : col;
        const cy = groundY(info.x, info.z);
        a.setValue(info.x, cy, info.z); b.setValue(info.x, cy + 12, info.z);
        g.addLine(a, b, col, top);
    }
}
