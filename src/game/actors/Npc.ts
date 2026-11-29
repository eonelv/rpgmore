/**
 * NPC 实体（任务 3.7）：程序化占位模型，站在原地，主角靠近时转身面向主角。
 *
 * 模型：低多边形的人影（圆柱身体 + 球头 + 三角裙摆），衣服颜色和大小来自 data/Npcs 的 NPC 表。
 * 阶段 3 不复用 world/Archer 的弓手模型（那是主角专属造型，且构造时会建大量节点），用简单占位即可；
 * 正式模型到位后只换 NpcModel，Npc 的逻辑不用改。
 *
 * 纯表现（转身朝向不影响玩法结果），所以转身的角度计算可以在这里做；"谁靠近"由 NpcManager 每帧传入主角位置。
 * 时间：用真实 dt（实现计划 §3.1 第 11 条：镜头、UI、天气、游戏时钟用真实 dt；NPC 转身是表现，归这一类）。
 *
 * 头顶名字和感叹号（任务 3.16）：舞台上的 2D Laya.Text，每帧把头顶上方的点用 Camera.worldToViewportPoint 投影到舞台坐标
 * （做法同 ui/DamageText）。选 2D 投影而不是 3D 发光块的理由：
 * - 名字必须是文字，3D 里写字要做贴图；感叹号和名字用同一套投影，两者对齐、一起显隐，代码一份。
 * - 2D 字号固定，远处的感叹号也看得清（手机上 3D 小方块离远了只有几个像素）；颜色就是设计给的金色、银色，不受光照和雾影响。
 * - 每帧只改位置和显隐（投影用成员 Vector3/Vector4 复用，不 new）；文字只在标记变化时改一次。
 * 名字只在 NPC_NAME_RANGE 内显示，感叹号在 NPC_MARK_RANGE 内显示（npcLabelVisibility）。
 * 节点挂在组装根给的 2D 容器下（NpcManager.attachLabels），game/ 不 import ui/。
 */
import { NPC_FACE_RANGE, NPC_TURN_SPEED, NpcDef } from "../../data/Npcs";
import { RGB } from "../../core/Types";
import { groundY } from "../../world/WorldGen";

// ───────── 头顶名字、感叹号（3.16） ─────────

/** NPC 头顶的感叹号：main = 主线（金色）、area = 区域故事（银色）、null = 不显示（game/quest/QuestGuide 的 NpcMark 同形） */
export type NpcMarkKind = "main" | "area" | null;
/** 名字只在这个距离内显示（米，派工单 3.16） */
export const NPC_NAME_RANGE = 20;
/** 感叹号在这个距离内显示（米）：比镜头远平面 200 近一些，远处的村子里也能看到谁有任务 */
export const NPC_MARK_RANGE = 120;
/** 名字、感叹号的投影点在脚底上方多少米（模型头顶约 1.75 × size，再往上留一点） */
export const NPC_LABEL_HEIGHT = 2.3;
/** 感叹号颜色：主线金色、区域故事银色（设计 11 §3）。和 ui/Minimap 的 MAP_MARK_COLOR 同值 */
export const NPC_MARK_COLOR = { main: "#ffc83a", area: "#d9dee8" } as const;

/** 感叹号的颜色；不显示时 null */
export function npcMarkColor(mark: NpcMarkKind): string | null {
    return mark === "main" ? NPC_MARK_COLOR.main : mark === "area" ? NPC_MARK_COLOR.area : null;
}

/** 名字、感叹号显不显示（纯函数）：dist 是离主角的水平距离（米），正好在范围上算显示 */
export function npcLabelVisibility(dist: number, mark: NpcMarkKind,
    out: { name: boolean; mark: boolean } = { name: false, mark: false }): { name: boolean; mark: boolean } {
    // out：每帧调用时传复用对象，不分配（计划修订 #106 ②）
    out.name = dist <= NPC_NAME_RANGE;
    out.mark = mark !== null && dist <= NPC_MARK_RANGE;
    return out;
}

/** 头顶的 2D 名字和感叹号（Npc 用） */
class NpcLabel {
    readonly root = new Laya.Sprite();
    private name = new Laya.Text();
    private markText = new Laya.Text();
    private wp = new Laya.Vector3();
    private sp = new Laya.Vector4();
    /** npcLabelVisibility 的复用输出 */
    private vis = { name: false, mark: false };
    mark: NpcMarkKind = null;

    constructor(parent: Laya.Sprite, name: string) {
        const r = this.root;
        r.mouseEnabled = false;
        r.visible = false;
        const n = this.name;
        n.fontSize = 14;
        n.color = "#fff6d8";
        n.stroke = 3;
        n.strokeColor = "#1a1006";
        n.mouseEnabled = false;
        n.text = name;
        n.pivot(n.textWidth / 2, n.textHeight);
        r.addChild(n);
        const m = this.markText;
        m.fontSize = 30;
        m.bold = true;
        m.stroke = 4;
        m.strokeColor = "#1a1006";
        m.mouseEnabled = false;
        m.text = "!";
        m.pivot(m.textWidth / 2, m.textHeight);
        m.visible = false;
        r.addChild(m);
        parent.addChild(r);
    }

    setMark(mark: NpcMarkKind) {
        if (mark === this.mark) return;
        this.mark = mark;
        const c = npcMarkColor(mark);
        if (c) this.markText.color = c;
    }

    /** 每帧：按距离显隐，投影到舞台坐标（镜头背后时隐藏） */
    place(camera: Laya.Camera, x: number, y: number, z: number, dist: number) {
        const v = npcLabelVisibility(dist, this.mark, this.vis);
        if (!v.name && !v.mark) { this.root.visible = false; return; }
        this.wp.setValue(x, y, z);
        camera.worldToViewportPoint(this.wp, this.sp);
        if (this.sp.w <= 0) { this.root.visible = false; return; }
        this.root.visible = true;
        this.root.pos(this.sp.x, this.sp.y);
        this.name.visible = v.name;
        this.markText.visible = v.mark;
        // 有名字时感叹号在名字上面，没有名字时贴着头顶
        this.markText.y = v.name ? -this.name.textHeight - 2 : 0;
    }

    destroy() {
        this.root.destroy(true);
    }
}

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
    /** 头顶名字和感叹号（3.16）；attachLabel 之前为 null */
    private label: NpcLabel | null = null;
    private labelY = 0;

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

    /** 建头顶名字和感叹号（3.16，NpcManager.attachLabels 调）。已经建过时不重复建 */
    attachLabel(parent: Laya.Sprite) {
        if (this.label) return;
        this.label = new NpcLabel(parent, this.def.name);
        this.labelY = groundY(this.x, this.z) + NPC_LABEL_HEIGHT * this.def.size;
    }

    /** 头顶感叹号（3.16）；没有 attachLabel 时只记不画 */
    setMark(mark: NpcMarkKind) {
        if (this.label) this.label.setMark(mark);
    }

    /** 当前感叹号（测试、调试用） */
    get mark(): NpcMarkKind {
        return this.label ? this.label.mark : null;
    }

    /** 每帧：头顶标签的投影（3.16）。dist 是离主角的水平距离（米） */
    placeLabel(camera: Laya.Camera, dist: number) {
        if (this.label) this.label.place(camera, this.x, this.labelY, this.z, dist);
    }

    destroy() {
        this.model.root.destroy(true);
        if (this.label) { this.label.destroy(); this.label = null; }
    }

    private syncNode() {
        const n = this.model.root;
        n.transform.position = new Laya.Vector3(this.x, groundY(this.x, this.z), this.z);
        n.transform.localRotationEulerY = this.heading * 180 / Math.PI;
    }
}
