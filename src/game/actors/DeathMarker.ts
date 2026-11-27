/**
 * 遗落标记的显示（任务 1.7，设计 02 §8）：死亡地点地上的一块小墓碑，上面一道红色光柱，远处也能看到。
 * 思路同 game/items/Loot 的 LootBeams：共享网格和材质，光柱用加色半透明圆柱。
 * 只有一个标记，构造时建好节点，show / hide 只切换 active，帧循环里不 new。
 * 逻辑（位置、金额、倒计时、拾取）在 PlayerLife，这里只实现 MarkerView 接口，测试时用假的。
 */
import { RGB } from "../../core/Types";
import { groundY } from "../../world/WorldGen";
import type { MarkerView } from "./PlayerLife";

// ───────────────────────── 表现参数（不是玩法数值，留在这里，计划修订 #31） ─────────────────────────

/** 墓碑尺寸（米）：宽、高、厚 */
const STONE_W = 0.5;
const STONE_H = 0.7;
const STONE_D = 0.15;
/** 光柱半径、高度（米） */
const BEAM_RADIUS = 0.15;
const BEAM_HEIGHT = 4;
/** 光柱的透明度（加色混合） */
const BEAM_ALPHA = 0.5;
/** 圆柱的分段数 */
const CYL_SLICES = 10;
/** 墓碑、光柱颜色 */
const STONE_COLOR: RGB = [0.55, 0.55, 0.6];
const BEAM_COLOR: RGB = [1, 0.3, 0.25];
/** 光柱上下浮动的周期（秒）和幅度（米） */
const PULSE_PERIOD = 1.6;
const PULSE_AMP = 0.3;
/** 剩余时间少于这么久时闪烁（秒），频率（每秒切换次数） */
const BLINK_TIME = 30;
const BLINK_RATE = 4;

export class DeathMarkerView implements MarkerView {
    private root = new Laya.Sprite3D("DeathMarker");
    private beam: Laya.MeshSprite3D;
    private stoneMesh: Laya.Mesh;
    private beamMesh: Laya.Mesh;
    private stoneMat: Laya.Material;
    private beamMat: Laya.Material;
    private pos = new Laya.Vector3();
    /** 显示以来的时间（秒，只用于浮动） */
    private t = 0;

    constructor(scene: Laya.Scene3D) {
        this.stoneMesh = Laya.PrimitiveMesh.createBox(STONE_W, STONE_H, STONE_D);
        this.beamMesh = Laya.PrimitiveMesh.createCylinder(BEAM_RADIUS, BEAM_HEIGHT, CYL_SLICES);
        this.stoneMesh.lock = true;
        this.beamMesh.lock = true;
        this.stoneMat = unlit(STONE_COLOR, 1, Laya.MaterialRenderMode.RENDERMODE_OPAQUE);
        this.beamMat = unlit(BEAM_COLOR, BEAM_ALPHA, Laya.MaterialRenderMode.RENDERMODE_ADDTIVE);
        const stone = new Laya.MeshSprite3D(this.stoneMesh);
        stone.meshRenderer.sharedMaterial = this.stoneMat;
        stone.transform.localPositionY = STONE_H / 2;
        this.beam = new Laya.MeshSprite3D(this.beamMesh);
        this.beam.meshRenderer.sharedMaterial = this.beamMat;
        this.beam.transform.localPositionY = BEAM_HEIGHT / 2;
        for (const n of [stone, this.beam]) { n.meshRenderer.castShadow = false; n.meshRenderer.receiveShadow = false; }
        this.root.addChild(stone);
        this.root.addChild(this.beam);
        this.root.active = false;
        scene.addChild(this.root);
    }

    show(x: number, z: number) {
        this.pos.setValue(x, groundY(x, z), z);
        this.root.transform.position = this.pos;
        this.t = 0;
        this.beam.active = true;
        this.root.active = true;
    }

    hide() {
        this.root.active = false;
    }

    update(dt: number, left: number) {
        if (!this.root.active) return;
        this.t += dt;
        this.beam.transform.localPositionY = BEAM_HEIGHT / 2 + Math.sin(this.t * Math.PI * 2 / PULSE_PERIOD) * PULSE_AMP;
        const on = left > BLINK_TIME || Math.floor(left * BLINK_RATE) % 2 === 0;
        if (this.beam.active !== on) this.beam.active = on;
    }

    /** 销毁节点和共享资源（在 PlayerLife.destroy 之后调用） */
    destroy() {
        this.root.destroy(true);
        for (const m of [this.stoneMesh, this.beamMesh]) { m.lock = false; m.destroy(); }
        for (const m of [this.stoneMat, this.beamMat]) { m.lock = false; m.destroy(); }
    }
}

function unlit(c: RGB, a: number, mode: Laya.MaterialRenderMode): Laya.Material {
    const m = new Laya.UnlitMaterial();
    m.albedoColor = new Laya.Color(c[0], c[1], c[2], a);
    m.materialRenderMode = mode;
    m.lock = true;
    return m;
}
