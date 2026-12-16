/**
 * 风车顶宝箱的画面（game/explore/Windmill 的表现，模型全部由 MeshBuilder 程序生成）：
 * - 白墙磨坊：往上收的四棱台 + 塔顶的屋顶，正南面（-z）挂 4 片扇叶，风箭射中后一直转
 * - 吊臂：从塔顶向东伸出，末端垂一根绳子，吊着篮子和篮子里的宝箱
 * - 吊篮的高度跟着 lowered01（0 = 挂在高处，1 = 落地）；宝箱打开后换成掀开盖子的模型
 *
 * world 层，不 import game/：src 结构上满足 WindmillViewLike 即可。
 */
import type { RGB } from "../core/Types";
import { WINDMILL_ARM, WINDMILL_BASKET_HIGH } from "../data/Explore";
import { drawSail, tiledRoof } from "./FarmRender";
import { MeshBuilder } from "./MeshBuilder";
import { groundY } from "./WorldGen";

/** 要画的风车（game/explore/Windmill 满足） */
export interface WindmillViewLike {
    readonly x: number;
    readonly z: number;
    readonly chestX: number;
    readonly chestZ: number;
    readonly spinning: boolean;
    readonly lowered01: number;
    readonly state: string;
}

/** 塔高、扇叶中心高度、吊臂高度（米） */
const TOWER_H = 7, HUB_Y = 6.6, ARM_Y = 7.2;
/** 扇叶长度、转速（度/秒） */
const BLADE_LEN = 3.4, SPIN_SPEED = 90;
/** 吊篮的高度（米）：绳子接在篮子上沿 */
const BASKET_H = 0.5;

const WOOD: RGB = [0.5, 0.34, 0.2], WOOD_DARK: RGB = [0.38, 0.25, 0.15], WOOD_TOP: RGB = [0.6, 0.42, 0.26];
const ROPE: RGB = [0.75, 0.66, 0.45];
const CHEST: RGB = [0.3, 0.45, 0.85], CHEST_LID: RGB = [0.36, 0.52, 0.92], GOLD: RGB = [0.95, 0.78, 0.3];

function towerMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    mb.prism(0, 0, 0, 1.5, 0, TOWER_H, 0, 0.9, [1, 0.9, 0.74], 4, Math.PI / 4);
    tiledRoof(mb, 0, TOWER_H + 1.12, 0, 1.04, 1.16, 0.99, false);
    for (const d of [-1, 1]) {
        const z = d * 0.64;
        mb.tri(-0.98, TOWER_H, z, 0.98, TOWER_H, z, 0, TOWER_H + 1.12, z, WOOD, 0, 6, 0);
        mb.box(0, TOWER_H - 0.25, z, 1.75, 0.22, 0.36, WOOD, WOOD_TOP);
        mb.box(0, 4, d * 0.81, 0.45, 0.86, 0.15, WOOD);
        mb.box(0, 4.1, d * 0.84, 0.3, 0.66, 0.16, [0.15, 0.22, 0.25]);
    }
    mb.box(0, 0, -1.03, 0.88, 2.1, 0.2, WOOD);
    mb.box(0, HUB_Y - 0.3, -0.9, 0.5, 0.6, 0.5, WOOD_DARK, WOOD_TOP);   // 扇叶的轴座
    // 吊臂：从塔中心伸到东边吊篮的正上方（多伸出 0.2 米）
    mb.box((WINDMILL_ARM + 0.2) / 2, ARM_Y - 0.15, 0, WINDMILL_ARM + 0.2, 0.25, 0.25, WOOD_DARK, WOOD_TOP);
    return mb.build()[0];
}

/** 一片扇叶：从轴心往上，原点在轴心（转动时绕 z 轴） */
function bladeMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    drawSail(mb, 0, 0, 0, Math.PI / 2, BLADE_LEN, false);
    return mb.build()[0];
}

/** 绳子：单位长度，往下长（原点在上端），按长度缩放 y */
function ropeMesh(): Laya.Mesh {
    const mb = new MeshBuilder();
    mb.box(0, -1, 0, 0.06, 1, 0.06, ROPE);
    return mb.build()[0];
}

/** 吊篮 + 宝箱，原点在篮底。open = 盖子掀开立在后面 */
function basketMesh(open: boolean): Laya.Mesh {
    const mb = new MeshBuilder();
    mb.box(0, 0, 0, 1.3, 0.12, 1.0, WOOD_DARK, WOOD_TOP);              // 篮底
    for (const [x, z, sx, sz] of [[0, 0.47, 1.3, 0.06], [0, -0.47, 1.3, 0.06], [0.62, 0, 0.06, 1.0], [-0.62, 0, 0.06, 1.0]]) {
        mb.box(x, 0.12, z, sx, BASKET_H - 0.12, sz, WOOD, WOOD_TOP);   // 四面篮壁
    }
    if (open) {
        // 打开后：箱子是空的（只有四壁和箱底，看得见里面），盖子掀起来立在北边，比关着的时候高出一截
        mb.box(0, 0.12, 0, 0.8, 0.06, 0.55, WOOD_DARK, WOOD_DARK);
        for (const [x, z, sx, sz] of [[0, 0.26, 0.8, 0.04], [0, -0.26, 0.8, 0.04], [0.38, 0, 0.04, 0.55], [-0.38, 0, 0.04, 0.55]]) {
            mb.box(x, 0.12, z, sx, 0.45, sz, CHEST, CHEST);
        }
        mb.box(0, 0.57, 0.3, 0.84, 0.6, 0.08, CHEST_LID, CHEST_LID);
    } else {
        mb.box(0, 0.12, 0, 0.8, 0.45, 0.55, CHEST, CHEST);
        mb.box(0, 0.57, 0, 0.84, 0.15, 0.59, CHEST_LID, CHEST_LID);
        mb.box(0, 0.45, -0.29, 0.14, 0.18, 0.04, GOLD, GOLD);          // 锁扣（朝南）
    }
    // 吊绳的挂环
    mb.box(0, BASKET_H, 0, 0.1, 0.25, 0.1, ROPE);
    return mb.build()[0];
}

function vertexMat(): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.cull = Laya.RenderState.CULL_NONE;   // 棱台、圆锥不画底面，扇叶是薄片
    m.lock = true;
    return m;
}

export class WindmillRender {
    private meshes: Laya.Mesh[] = [];
    private mat: Laya.BlinnPhongMaterial;
    private root: Laya.Sprite3D;
    private blades: Laya.Sprite3D;
    private rope: Laya.MeshSprite3D;
    private basket: Laya.MeshSprite3D;
    private openMesh: Laya.Mesh;
    private opened = false;
    private angle = 0;
    private towerY: number;
    private groundAtChest: number;
    private ropeScale = new Laya.Vector3(1, 1, 1);

    constructor(scene: Laya.Scene3D, private src: WindmillViewLike) {
        this.mat = vertexMat();
        const tower = this.add(towerMesh()), blade = this.add(bladeMesh()), rope = this.add(ropeMesh());
        const closed = this.add(basketMesh(false));
        this.openMesh = this.add(basketMesh(true));

        this.towerY = groundY(src.x, src.z);
        this.groundAtChest = groundY(src.chestX, src.chestZ);
        this.root = new Laya.Sprite3D("Windmill");
        this.root.transform.position = new Laya.Vector3(src.x, this.towerY, src.z);
        this.root.addChild(this.sprite(tower, true));

        this.blades = new Laya.Sprite3D("Blades");
        this.blades.transform.localPosition = new Laya.Vector3(0, HUB_Y, -1.2);
        for (let i = 0; i < 4; i++) {
            const b = this.sprite(blade, true);
            b.transform.localRotationEulerZ = i * 90;
            this.blades.addChild(b);
        }
        this.root.addChild(this.blades);

        // 绳子、吊篮挂在根节点下，坐标相对塔脚（宝箱在吊臂末端的正下方）
        const ax = src.chestX - src.x, az = src.chestZ - src.z;
        this.rope = this.sprite(rope, false);
        this.rope.transform.localPosition = new Laya.Vector3(ax, ARM_Y - 0.15, az);
        this.basket = this.sprite(closed, true);
        this.basket.transform.localPositionX = ax;
        this.basket.transform.localPositionZ = az;
        this.root.addChild(this.rope);
        this.root.addChild(this.basket);
        scene.addChild(this.root);
        this.update(0);
    }

    private add(m: Laya.Mesh): Laya.Mesh {
        m.lock = true;
        this.meshes.push(m);
        return m;
    }

    private sprite(m: Laya.Mesh, shadow: boolean): Laya.MeshSprite3D {
        const s = new Laya.MeshSprite3D(m);
        s.meshRenderer.sharedMaterial = this.mat;
        s.meshRenderer.castShadow = shadow;
        s.meshRenderer.receiveShadow = true;
        return s;
    }

    /** 每帧调用：dt 是玩法 dt（暂停时扇叶不转） */
    update(dt: number) {
        const s = this.src;
        if (s.spinning) {
            this.angle = (this.angle + SPIN_SPEED * dt) % 360;
            this.blades.transform.localRotationEulerZ = this.angle;
        }
        // 篮底高度（相对塔脚）：挂着时离宝箱处地面 WINDMILL_BASKET_HIGH 米，落地时贴宝箱处的地面
        const groundRel = this.groundAtChest - this.towerY;
        const by = groundRel + WINDMILL_BASKET_HIGH * (1 - s.lowered01);
        this.basket.transform.localPositionY = by;
        const len = Math.max(0.05, (ARM_Y - 0.15) - (by + BASKET_H + 0.25));
        this.ropeScale.setValue(1, len, 1);
        this.rope.transform.localScale = this.ropeScale;
        const open = s.state === "opened";
        if (open !== this.opened) {
            this.opened = open;
            this.basket.meshFilter.sharedMesh = this.openMesh;
        }
    }

    destroy() {
        this.root.destroy(true);
        for (const m of this.meshes) { m.lock = false; m.destroy(); }
        this.meshes.length = 0;
        this.mat.lock = false;
        this.mat.destroy();
    }
}
