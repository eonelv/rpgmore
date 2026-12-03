import { BOSS_ENUM, BOSS_LAIR_RADIUS_MAX, BOSS_LAIR_RADIUS_MIN, BOSSES, BossLairInfo } from "../data/Bosses";
import { groundY } from "../world/WorldGen";

const { regClass, property, runInEditor } = Laya;

/**
 * 首领巢穴（任务 3.6，照 editor/SpawnPoint.ts、TownArea.ts 的写法）。在 IDE 里新建一个 Sprite3D 节点挂上这个组件，
 * 拖到巢穴中心（风车岗、晚枫亭）。
 * - 只用节点的 X/Z 坐标，高度自动贴地
 * - 属性：首领 id（下拉，data/Bosses 的 BOSSES）、巢穴半径（25~40 米，设计 09 §5.1）、避雷石起始角度（5.9，只有雷翼苍鹏用）
 * - 编辑器里显示：首领配色的圆圈 = 巢穴范围（主角进圈开战），中心竖柱，从中心到东南西北的四条线（摆出口时参考）
 * - 运行时由组装根收集（editor/BossCollector），交给 game/actors/BossController；组装根还要对每个巢穴调用
 *   game/world/AreaLevel 的 setBossLair(x, z)，让巢穴附近的怪物等级取区域上限
 *
 * 首领 id 是组件属性里显式选的，节点名不作为 id（和 TownArea 一样）。同一个首领只能有一个巢穴，多的会被忽略（控制台警告）。
 */
@regClass()
@runInEditor
export class BossLair extends Laya.Script {
    @property({ type: String, caption: "首领", enumSource: BOSS_ENUM, tips: "data/Bosses 的 BOSSES" })
    bossId = "galeWolfKing";

    @property({ type: Number, caption: "巢穴半径（米）", min: BOSS_LAIR_RADIUS_MIN, max: BOSS_LAIR_RADIUS_MAX, step: 1,
        tips: "主角进入这个圈开战、出口关闭（设计 09 §5.1：25~40 米）" })
    radius = 30;

    @property({ type: Number, caption: "避雷石起始角度（度）", min: 0, max: 360, step: 5,
        tips: "5.9：只有雷翼苍鹏用。避雷石按 data/Bosses 的 stones 均匀摆在巢穴里，第 1 块在这个角度（0 = 正东 +X，逆时针转向 +Z）" })
    stoneAngle = 0;

    private gizmo: Laya.PixelLineSprite3D | null = null;
    private drawnKey = "";

    /** 转成运行时数据（半径截到 25~40 米） */
    toInfo(): BossLairInfo {
        const p = (this.owner as Laya.Sprite3D).transform.position;
        return {
            bossId: this.bossId,
            x: p.x, z: p.z,
            radius: Math.min(BOSS_LAIR_RADIUS_MAX, Math.max(BOSS_LAIR_RADIUS_MIN, this.radius)),
            stoneAngle: this.stoneAngle,
        };
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const p = (this.owner as Laya.Sprite3D).transform.position;
        const key = `${p.x.toFixed(2)},${p.z.toFixed(2)},${this.bossId},${this.radius}`;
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
        const def = Object.prototype.hasOwnProperty.call(BOSSES, info.bossId) ? BOSSES[info.bossId] : null;
        // 首领的追击色；id 不对时画成紫红色提醒
        const c = def ? def.body.chaseColor : [1, 0, 1];
        const col = new Laya.Color(c[0], c[1], c[2], 1);
        const a = new Laya.Vector3(), b = new Laya.Vector3();
        // 巢穴范围圈（贴地）
        const N = 96;
        for (let i = 0; i < N; i++) {
            const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2;
            const x0 = info.x + Math.cos(t0) * info.radius, z0 = info.z + Math.sin(t0) * info.radius;
            const x1 = info.x + Math.cos(t1) * info.radius, z1 = info.z + Math.sin(t1) * info.radius;
            a.setValue(x0, groundY(x0, z0) + 0.3, z0);
            b.setValue(x1, groundY(x1, z1) + 0.3, z1);
            g.addLine(a, b, col, col);
        }
        // 中心竖柱（比刷怪点、聚落高，远处也能看出是首领）
        const cy = groundY(info.x, info.z);
        a.setValue(info.x, cy, info.z); b.setValue(info.x, cy + 16, info.z);
        g.addLine(a, b, col, col);
        // 十字：标出巢穴的东西、南北方向，摆出口时参考
        for (let k = 0; k < 4; k++) {
            const t = k * Math.PI / 2;
            const x = info.x + Math.cos(t) * info.radius, z = info.z + Math.sin(t) * info.radius;
            a.setValue(info.x, cy + 0.3, info.z); b.setValue(x, groundY(x, z) + 0.3, z);
            g.addLine(a, b, col, col);
        }
    }
}
