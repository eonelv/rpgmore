/**
 * 资源点的画面（任务 4.3）：草药一丛、矿脉一块带纹路的石头、宝箱一个盒子、稀有素材一丛发光的花或一截发光的木头加光柱。
 *
 * - 每种一个共享网格（MeshBuilder 程序生成，三角形很少：草药 3 片叶 + 3 朵花 ≈ 18、矿脉 ≈ 30、宝箱 ≈ 24、稀有 ≈ 30），
 *   一个顶点色材质；稀有素材再加一根加色混合的光柱（设计 10 §2"有光效"）。
 * - 节点池：每帧按 game/world/Resources 选好的 views（最近的、没被采的，上限已按画质档位截好）摆节点，多余的隐藏。
 *   采过的资源点不在 views 里 → 隐藏；恢复后回到 views → 显示。节点只在池子不够时 new（池子大小 = 最高档上限）。
 * - 小地图不画资源点。
 *
 * world 层，不 import game/：views 的元素结构上满足 ResourceViewLike 即可。
 */
import type { RGB } from "../core/Types";
import { MeshBuilder } from "./MeshBuilder";

/** 一个要画的资源点（game/world/Resources 的 ResourceViewItem 结构上满足） */
export interface ResourceViewLike {
    readonly kind: string;
    readonly materialId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly rot: number;
}

/** 稀有素材的颜色（按素材 id；没有的用缺省） */
const RARE_COLORS: Readonly<Record<string, { body: RGB; glow: RGB }>> = {
    windbell: { body: [0.55, 0.85, 1.0], glow: [0.5, 0.85, 1.0] },
    mapleHeart: { body: [0.95, 0.45, 0.2], glow: [1.0, 0.6, 0.25] },
};
const RARE_DEFAULT = { body: [1, 0.9, 0.5] as RGB, glow: [1, 0.9, 0.5] as RGB };
/** 光柱的半径、高度（米）和不透明度 */
const BEAM_R = 0.35, BEAM_H = 6, BEAM_ALPHA = 0.35;
/** 稀有素材光柱的呼吸频率（每秒弧度）和幅度 */
const PULSE_SPEED = 2.4, PULSE_AMP = 0.25;

/** 固定的伪随机（网格形状每次一样） */
function rnd(seed: number): (i: number) => number {
    return i => {
        const h = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
        return h - Math.floor(h);
    };
}

function herbMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    const leaf: RGB = [0.32, 0.6, 0.28], flower: RGB = [0.95, 0.92, 0.55], flowerTop: RGB = [1, 1, 0.8];
    for (let i = 0; i < 3; i++) {
        const a = i / 3 * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a);
        mb.leaf(0, 0, 0, ca * 0.45, 0.55, sa * 0.45, 0.22, 0.1, leaf);
        mb.stud(ca * 0.3, 0.45, sa * 0.3, 0.09, flower, flowerTop);
    }
    return mb.build()[0];
}

function oreMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    // 灰色石块 + 几颗铜色的矿点（stud）当"纹理"
    mb.boulder(0, 0, 0, 0.7, [0.5, 0.48, 0.46], rnd(3));
    const copper: RGB = [0.85, 0.5, 0.25], copperTop: RGB = [1, 0.7, 0.4];
    const r = rnd(5);
    for (let i = 0; i < 3; i++) {
        const a = i / 3 * Math.PI * 2 + r(i) * 0.8;
        mb.stud(Math.cos(a) * 0.42, 0.25 + r(10 + i) * 0.25, Math.sin(a) * 0.42, 0.12, copper, copperTop);
    }
    return mb.build()[0];
}

function chestMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    const wood: RGB = [0.55, 0.34, 0.18], lid: RGB = [0.62, 0.4, 0.22], gold: RGB = [0.95, 0.78, 0.3];
    mb.box(0, 0, 0, 0.9, 0.5, 0.6, wood, wood);
    mb.box(0, 0.5, 0, 0.94, 0.18, 0.64, lid, lid);
    mb.box(0, 0.38, 0.31, 0.16, 0.2, 0.04, gold, gold);   // 锁扣
    return mb.build()[0];
}

function rareMesh(body: RGB): Laya.Mesh {
    const mb = new MeshBuilder();
    const top: RGB = [Math.min(1, body[0] * 1.2), Math.min(1, body[1] * 1.2), Math.min(1, body[2] * 1.2)];
    for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        mb.leaf(0, 0, 0, ca * 0.4, 0.7, sa * 0.4, 0.2, 0.08, [0.3, 0.55, 0.3]);
        mb.stud(ca * 0.28, 0.6, sa * 0.28, 0.12, body, top);
    }
    return mb.build()[0];
}

function vertexMat(): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.cull = Laya.RenderState.CULL_NONE;   // 叶片是单片，背面也要看得见
    m.lock = true;
    return m;
}

function glowMat(c: RGB): Laya.UnlitMaterial {
    const m = new Laya.UnlitMaterial();
    m.albedoColor = new Laya.Color(c[0], c[1], c[2], BEAM_ALPHA);
    m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_ADDTIVE;
    m.lock = true;
    return m;
}

/** 池子里的一个节点 */
interface Slot {
    root: Laya.Sprite3D;
    body: Laya.MeshSprite3D;
    beam: Laya.MeshSprite3D;
    kind: string;
    mat: string;
}

export class ResourceRender {
    private meshes: Record<string, Laya.Mesh> = {};
    private rareMeshes = new Map<string, Laya.Mesh>();
    private beamMesh: Laya.Mesh;
    private mat: Laya.BlinnPhongMaterial;
    private glow = new Map<string, Laya.UnlitMaterial>();
    private slots: Slot[] = [];
    private pos = new Laya.Vector3();
    private scale = new Laya.Vector3(1, 1, 1);
    private time = 0;

    constructor(private scene: Laya.Scene3D) {
        this.meshes.herb = herbMesh();
        this.meshes.ore = oreMesh();
        this.meshes.chest = chestMesh();
        this.beamMesh = Laya.PrimitiveMesh.createCylinder(BEAM_R, BEAM_H, 8);
        for (const k in this.meshes) this.meshes[k].lock = true;
        this.beamMesh.lock = true;
        this.mat = vertexMat();
    }

    private rareMeshOf(id: string): Laya.Mesh {
        let m = this.rareMeshes.get(id);
        if (!m) {
            m = rareMesh((RARE_COLORS[id] ?? RARE_DEFAULT).body);
            m.lock = true;
            this.rareMeshes.set(id, m);
        }
        return m;
    }

    private glowOf(id: string): Laya.UnlitMaterial {
        let m = this.glow.get(id);
        if (!m) { m = glowMat((RARE_COLORS[id] ?? RARE_DEFAULT).glow); this.glow.set(id, m); }
        return m;
    }

    private slot(i: number): Slot {
        let s = this.slots[i];
        if (!s) {
            const root = new Laya.Sprite3D("Resource");
            const body = new Laya.MeshSprite3D(this.meshes.herb);
            body.meshRenderer.sharedMaterial = this.mat;
            body.meshRenderer.castShadow = false;
            const beam = new Laya.MeshSprite3D(this.beamMesh);
            beam.meshRenderer.castShadow = false;
            beam.meshRenderer.receiveShadow = false;
            beam.transform.localPositionY = BEAM_H / 2;
            beam.active = false;
            root.addChild(body);
            root.addChild(beam);
            root.active = false;
            this.scene.addChild(root);
            s = { root, body, beam, kind: "herb", mat: "" };
            this.slots[i] = s;
        }
        return s;
    }

    /** 每帧调用：views 的前 count 项摆出来，其余隐藏。dt 是真实 dt（光柱呼吸） */
    update(dt: number, views: readonly ResourceViewLike[], count: number) {
        this.time += dt;
        const pulse = 1 + Math.sin(this.time * PULSE_SPEED) * PULSE_AMP;
        for (let i = 0; i < count; i++) {
            const v = views[i], s = this.slot(i);
            if (s.kind !== v.kind || s.mat !== v.materialId) {
                s.kind = v.kind;
                s.mat = v.materialId;
                const rare = v.kind === "rare";
                s.body.meshFilter.sharedMesh = rare ? this.rareMeshOf(v.materialId) : (this.meshes[v.kind] ?? this.meshes.herb);
                s.beam.active = rare;
                if (rare) s.beam.meshRenderer.sharedMaterial = this.glowOf(v.materialId);
            }
            this.pos.setValue(v.x, v.y, v.z);
            s.root.transform.position = this.pos;
            s.root.transform.localRotationEulerY = v.rot;
            if (s.beam.active) {
                this.scale.setValue(pulse, 1, pulse);
                s.beam.transform.localScale = this.scale;
            }
            if (!s.root.active) s.root.active = true;
        }
        for (let i = count; i < this.slots.length; i++) if (this.slots[i].root.active) this.slots[i].root.active = false;
    }

    destroy() {
        for (const s of this.slots) s.root.destroy(true);
        this.slots.length = 0;
        const all: Laya.Mesh[] = [this.beamMesh];
        for (const k in this.meshes) all.push(this.meshes[k]);
        this.rareMeshes.forEach(m => all.push(m));
        for (const m of all) { m.lock = false; m.destroy(); }
        const mats: Laya.Material[] = [this.mat];
        this.glow.forEach(m => mats.push(m));
        for (const m of mats) { m.lock = false; m.destroy(); }
    }
}
