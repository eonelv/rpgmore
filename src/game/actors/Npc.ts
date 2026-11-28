/**
 * NPC 实体（任务 3.7）：程序化占位模型，站在原地，主角靠近时转身面向主角。
 *
 * 模型：低多边形的人影（圆柱身体 + 球头 + 三角裙摆），衣服颜色和大小来自 data/Npcs 的 NPC 表。
 * 阶段 3 不复用 world/Archer 的弓手模型（那是主角专属造型，且构造时会建大量节点），用简单占位即可；
 * 正式模型到位后只换 NpcModel，Npc 的逻辑不用改。
 *
 * 纯表现（转身朝向不影响玩法结果），所以转身的角度计算可以在这里做；"谁靠近"由 NpcManager 每帧传入主角位置。
 * 时间：用真实 dt（实现计划 §3.1 第 11 条：镜头、UI、天气、游戏时钟用真实 dt；NPC 转身是表现，归这一类）。
 */
import { NPC_FACE_RANGE, NPC_TURN_SPEED, NpcDef } from "../../data/Npcs";
import { RGB } from "../../core/Types";
import { groundY } from "../../world/WorldGen";

/** 占位模型：身体（圆柱）、头（球）、裙摆（扁圆柱）。共用网格，每只 NPC 各用自己的材质 */
let shared: { body: Laya.Mesh; head: Laya.Mesh; skirt: Laya.Mesh } | null = null;
function npcMeshes() {
    if (!shared) {
        shared = {
            body: Laya.PrimitiveMesh.createCylinder(0.22, 0.9, 10),
            head: Laya.PrimitiveMesh.createSphere(0.18, 8, 8),
            skirt: Laya.PrimitiveMesh.createCylinder(0.34, 0.5, 10),
        };
    }
    return shared;
}

function colorMat(c: RGB, mul = 1): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.albedoColor = new Laya.Color(c[0] * mul, c[1] * mul, c[2] * mul, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.lock = true;
    return m;
}

/** NPC 的占位模型。root 是根节点，原点在脚底 */
class NpcModel {
    readonly root = new Laya.Sprite3D("Npc");

    constructor(color: RGB, size: number) {
        const m = npcMeshes();
        const body = new Laya.MeshSprite3D(m.body);
        body.meshRenderer.sharedMaterial = colorMat(color);
        body.transform.localPosition = new Laya.Vector3(0, 0.9, 0);
        this.root.addChild(body);
        const skirt = new Laya.MeshSprite3D(m.skirt);
        skirt.meshRenderer.sharedMaterial = colorMat(color, 0.75);
        skirt.transform.localPosition = new Laya.Vector3(0, 0.35, 0);
        this.root.addChild(skirt);
        const head = new Laya.MeshSprite3D(m.head);
        head.meshRenderer.sharedMaterial = colorMat([0.95, 0.84, 0.74]);
        head.transform.localPosition = new Laya.Vector3(0, 1.55, 0);
        this.root.addChild(head);
        this.root.transform.localScale = new Laya.Vector3(size, size, size);
    }
}

/** 把角度差归一到 (-π, π] */
function wrapAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a <= -Math.PI) a += Math.PI * 2;
    return a;
}

export class Npc {
    readonly def: NpcDef;
    /** 站位（米） */
    readonly x: number;
    readonly z: number;
    /** 当前朝向（弧度），0 = +Z */
    private heading: number;
    /** 初始朝向：主角走远后转回这个方向 */
    private readonly homeHeading: number;
    private readonly model: NpcModel;

    constructor(scene: Laya.Scene3D, def: NpcDef, x: number, z: number, heading: number) {
        this.def = def;
        this.x = x;
        this.z = z;
        this.heading = heading;
        this.homeHeading = heading;
        this.model = new NpcModel(def.color, def.size);
        scene.addChild(this.model.root);
        this.syncNode();
    }

    /** 离主角的水平距离（米） */
    distTo(px: number, pz: number): number {
        return Math.hypot(this.x - px, this.z - pz);
    }

    /**
     * 每帧：主角在 NPC_FACE_RANGE 内时转身面向主角，否则转回初始朝向。dt 是真实秒数。
     * 只转朝向，不移动。
     */
    update(dt: number, px: number, pz: number) {
        const dx = px - this.x, dz = pz - this.z;
        const near = dx * dx + dz * dz <= NPC_FACE_RANGE * NPC_FACE_RANGE;
        const target = near ? Math.atan2(dx, dz) : this.homeHeading;
        const diff = wrapAngle(target - this.heading);
        const step = NPC_TURN_SPEED * dt;
        this.heading += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
        this.syncNode();
    }

    destroy() {
        this.model.root.destroy(true);
    }

    private syncNode() {
        const n = this.model.root;
        n.transform.position = new Laya.Vector3(this.x, groundY(this.x, this.z), this.z);
        n.transform.localRotationEulerY = this.heading * 180 / Math.PI;
    }
}
