/**
 * 风铃石的画面：一根灰石柱，顶上挂一块风铃形的晶石。
 *
 * - 没激活：晶石暗灰，没有光柱
 * - 激活后：晶石变青色，加一根加色混合的青色光柱，光柱会呼吸
 * - 风铃石只有几块（每区域 3 块），构造时全部建好，每帧只按 active 切换外观
 * - 高度贴地（groundY），和 editor/WaystonePoint 一样只用 X/Z
 *
 * world 层，不 import game/：stones 的元素结构上满足 WaystoneViewLike 即可（game/explore/Waystones 的 markers 满足）。
 */
import type { RGB } from "../core/Types";
import { MeshBuilder } from "./MeshBuilder";
import { groundY } from "./WorldGen";

/** 一块要画的风铃石 */
export interface WaystoneViewLike {
    readonly x: number;
    readonly z: number;
    readonly active: boolean;
}

/** 石柱高度（米）；晶石挂在柱顶下面 */
const PILLAR_H = 2.6;
/** 光柱的半径、高度（米）和不透明度 */
const BEAM_R = 0.45, BEAM_H = 10, BEAM_ALPHA = 0.3;
/** 光柱呼吸的频率（每秒弧度）和幅度 */
const PULSE_SPEED = 2, PULSE_AMP = 0.2;
const STONE: RGB = [0.56, 0.58, 0.6], STONE_TOP: RGB = [0.68, 0.7, 0.72];
const CRYSTAL_OFF: RGB = [0.4, 0.44, 0.48], CRYSTAL_OFF_TOP: RGB = [0.5, 0.54, 0.58];
const CRYSTAL_ON: RGB = [0.35, 0.9, 1.0], CRYSTAL_ON_TOP: RGB = [0.75, 1.0, 1.0];
const BEAM_COLOR: RGB = [0.3, 0.9, 1.0];

function rnd(seed: number): (i: number) => number {
    return i => {
        const h = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
        return h - Math.floor(h);
    };
}

/** 石柱：底座石块 + 往上收的方柱 + 柱顶的横梁（晶石挂在横梁下） */
function pillarMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    mb.boulder(0, 0, 0, 0.75, STONE, rnd(7));
    mb.prism(0, 0.3, 0, 0.42, 0, PILLAR_H, 0, 0.3, STONE, 4, Math.PI / 4);
    mb.box(0, PILLAR_H, 0, 1.3, 0.22, 0.4, STONE, STONE_TOP);
    return mb.build()[0];
}

/** 晶石：倒挂的风铃形状（上尖下宽的锥 + 底下一颗小坠子），原点在挂点 */
function crystalMesh(col: RGB, top: RGB): Laya.Mesh {
    const mb = new MeshBuilder();
    mb.prism(0, -0.75, 0, 0.32, 0, -0.1, 0, 0.12, col, 6);
    mb.cone(0, -0.1, 0, 0.12, 0.1, top, 6);
    mb.stud(0, -0.95, 0, 0.16, top, col);
    return mb.build()[0];
}

function vertexMat(): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.cull = Laya.RenderState.CULL_NONE;   // prism、cone 不画底面，从下往上看也要看得见
    m.lock = true;
    return m;
}

interface Slot {
    crystal: Laya.MeshSprite3D;
    beam: Laya.MeshSprite3D;
    active: boolean;
}

export class WaystoneRender {
    private pillar: Laya.Mesh;
    private crystalOff: Laya.Mesh;
    private crystalOn: Laya.Mesh;
    private beamMesh: Laya.Mesh;
    private mat: Laya.BlinnPhongMaterial;
    private glow: Laya.UnlitMaterial;
    private roots: Laya.Sprite3D[] = [];
    private slots: Slot[] = [];
    private scale = new Laya.Vector3(1, 1, 1);
    private time = 0;

    constructor(scene: Laya.Scene3D, private stones: readonly WaystoneViewLike[]) {
        this.pillar = pillarMesh();
        this.crystalOff = crystalMesh(CRYSTAL_OFF, CRYSTAL_OFF_TOP);
        this.crystalOn = crystalMesh(CRYSTAL_ON, CRYSTAL_ON_TOP);
        this.beamMesh = Laya.PrimitiveMesh.createCylinder(BEAM_R, BEAM_H, 8);
        for (const m of [this.pillar, this.crystalOff, this.crystalOn, this.beamMesh]) m.lock = true;
        this.mat = vertexMat();
        this.glow = new Laya.UnlitMaterial();
        this.glow.albedoColor = new Laya.Color(BEAM_COLOR[0], BEAM_COLOR[1], BEAM_COLOR[2], BEAM_ALPHA);
        this.glow.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_ADDTIVE;
        this.glow.lock = true;

        for (const s of stones) {
            const root = new Laya.Sprite3D("Waystone");
            const pillar = new Laya.MeshSprite3D(this.pillar);
            pillar.meshRenderer.sharedMaterial = this.mat;
            const crystal = new Laya.MeshSprite3D(this.crystalOff);
            crystal.meshRenderer.sharedMaterial = this.mat;
            crystal.meshRenderer.castShadow = false;
            crystal.transform.localPositionY = PILLAR_H;
            const beam = new Laya.MeshSprite3D(this.beamMesh);
            beam.meshRenderer.sharedMaterial = this.glow;
            beam.meshRenderer.castShadow = false;
            beam.meshRenderer.receiveShadow = false;
            beam.transform.localPositionY = BEAM_H / 2;
            beam.active = false;
            root.addChild(pillar);
            root.addChild(crystal);
            root.addChild(beam);
            root.transform.position = new Laya.Vector3(s.x, groundY(s.x, s.z), s.z);
            scene.addChild(root);
            this.roots.push(root);
            this.slots.push({ crystal, beam, active: false });
        }
    }

    /** 每帧调用：按 active 切换晶石颜色和光柱；dt 是真实 dt（光柱呼吸） */
    update(dt: number) {
        this.time += dt;
        const pulse = 1 + Math.sin(this.time * PULSE_SPEED) * PULSE_AMP;
        this.scale.setValue(pulse, 1, pulse);
        for (let i = 0; i < this.slots.length; i++) {
            const s = this.slots[i], on = this.stones[i].active;
            if (s.active !== on) {
                s.active = on;
                s.crystal.meshFilter.sharedMesh = on ? this.crystalOn : this.crystalOff;
                s.beam.active = on;
            }
            if (on) s.beam.transform.localScale = this.scale;
        }
    }

    destroy() {
        for (const r of this.roots) r.destroy(true);
        this.roots.length = 0;
        this.slots.length = 0;
        for (const m of [this.pillar, this.crystalOff, this.crystalOn, this.beamMesh]) { m.lock = false; m.destroy(); }
        for (const m of [this.mat, this.glow] as Laya.Material[]) { m.lock = false; m.destroy(); }
    }
}
