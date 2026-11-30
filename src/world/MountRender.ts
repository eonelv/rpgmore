/**
 * 坐骑的画面（任务 4.7；设计 06 §7"坐骑模型用和怪物一样的程序化网格"）。
 *
 * - 每种毛色一个共享网格（MeshBuilder 拼的低多边形马：身体、脖子、头、四条腿、尾巴、鬃毛），一个顶点色材质。
 * - 野马：节点池，每帧按 views（马群里还在的马）摆节点，主角离马群远时组装根传空数组，节点全部隐藏。
 * - 骑着的马：一个节点，跟着主角的位置和朝向；没骑时隐藏。主角模型抬高由 Player.rideLift 处理。
 * - 动画只做一个简单的上下颠（按移动距离），不做腿的动作。
 *
 * world 层，不 import game/：views 的元素结构上满足 MountViewLike 即可；颜色从 data/Mounts 取。
 */
import type { RGB } from "../core/Types";
import { MountDef } from "../data/Mounts";
import { MeshBuilder } from "./MeshBuilder";
import { groundY } from "./WorldGen";

export interface MountViewLike {
    readonly x: number;
    readonly z: number;
    readonly heading: number;
    readonly coat: number;
    readonly present: boolean;
}

function horseMesh(body: RGB, mane: RGB): Laya.Mesh {
    const mb = new MeshBuilder();
    const dark: RGB = [body[0] * 0.75, body[1] * 0.75, body[2] * 0.75];
    const hoof: RGB = [0.15, 0.12, 0.1];
    // 腿（四条），蹄
    for (const [x, z] of [[-0.28, 0.65], [0.28, 0.65], [-0.28, -0.65], [0.28, -0.65]]) {
        mb.box(x, 0, z, 0.2, 0.15, 0.22, hoof, hoof);
        mb.box(x, 0.15, z, 0.18, 0.85, 0.2, dark, dark);
    }
    // 身体
    mb.box(0, 0.95, 0, 0.75, 0.6, 1.7, body, body);
    // 脖子、头
    mb.box(0, 1.35, 0.85, 0.4, 0.75, 0.42, body, body);
    mb.box(0, 1.85, 1.05, 0.36, 0.35, 0.7, body, body);
    mb.box(0, 2.2, 0.95, 0.08, 0.15, 0.08, dark, dark);
    // 鬃毛、尾巴
    mb.box(0, 1.5, 0.72, 0.12, 0.75, 0.2, mane, mane);
    mb.box(0, 0.6, -0.95, 0.14, 0.55, 0.18, mane, mane);
    return mb.build()[0];
}

function vertexMat(): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.lock = true;
    return m;
}

export class MountRender {
    private readonly meshes: Laya.Mesh[] = [];
    private readonly mat: Laya.BlinnPhongMaterial;
    private readonly root = new Laya.Sprite3D("Mounts");
    private readonly wild: Laya.MeshSprite3D[] = [];
    private readonly wildCoat: number[] = [];
    private readonly ride: Laya.MeshSprite3D;
    private rideCoat = -1;
    private readonly v = new Laya.Vector3();
    private bobT = 0;
    private lastX = 0;
    private lastZ = 0;

    constructor(scene: Laya.Scene3D, private readonly def: MountDef) {
        scene.addChild(this.root);
        this.mat = vertexMat();
        for (const c of def.coats) {
            const m = horseMesh(c.body as RGB, c.mane as RGB);
            m.lock = true;
            this.meshes.push(m);
        }
        this.ride = this.newNode("mount_ride");
        this.ride.active = false;
    }

    /** 每帧：野马按 views 摆（多余的隐藏）；riding 时画骑着的马（coat = 毛色下标），位置和朝向跟主角 */
    update(dt: number, views: readonly MountViewLike[], riding: boolean, coat: number, px: number, pz: number, heading: number) {
        let n = 0;
        for (const h of views) {
            if (!h.present) continue;
            if (n >= this.wild.length) { this.wild.push(this.newNode("mount_wild")); this.wildCoat.push(-1); }
            const sp = this.wild[n];
            if (this.wildCoat[n] !== h.coat) { this.wildCoat[n] = h.coat; sp.meshFilter.sharedMesh = this.meshOf(h.coat); }
            sp.active = true;
            this.place(sp, h.x, h.z, h.heading, 0);
            n++;
        }
        for (let i = n; i < this.wild.length; i++) this.wild[i].active = false;
        this.ride.active = riding;
        if (riding) {
            if (coat !== this.rideCoat) { this.rideCoat = coat; this.ride.meshFilter.sharedMesh = this.meshOf(coat); }
            const moved = Math.hypot(px - this.lastX, pz - this.lastZ);
            this.bobT += moved * 0.9;
            this.place(this.ride, px, pz, heading, Math.abs(Math.sin(this.bobT)) * 0.08);
        }
        this.lastX = px; this.lastZ = pz;
        void dt;
    }

    destroy() {
        this.root.destroy(true);
        for (const m of this.meshes) { m.lock = false; m.destroy(); }
        this.meshes.length = 0;
        this.mat.lock = false;
        this.mat.destroy();
    }

    private meshOf(coat: number): Laya.Mesh {
        return this.meshes[Math.max(0, Math.min(this.meshes.length - 1, coat | 0))];
    }

    private newNode(name: string): Laya.MeshSprite3D {
        const sp = new Laya.MeshSprite3D(this.meshes[0]);
        sp.name = name;
        sp.meshRenderer.sharedMaterial = this.mat;
        this.root.addChild(sp);
        return sp;
    }

    private place(sp: Laya.MeshSprite3D, x: number, z: number, heading: number, lift: number) {
        this.v.setValue(x, groundY(x, z) + lift, z);
        sp.transform.position = this.v;
        sp.transform.localRotationEulerY = heading * 180 / Math.PI;
    }
}
