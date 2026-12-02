/**
 * 怪物模型（任务 5.0 从 game/actors/Monster.ts 抽出，代码不变）：共享网格和材质、模型节点的创建和复位、元素眼睛材质。
 * MonsterManager、BossController 用对象池管理模型；5.8 的新怪物种类在这里加外观，不再改 Monster.ts（热点文件）。
 * 只依赖 data/（元素颜色），不依赖 game/（实现计划 §2.1）。
 */
import type { RGB } from "../core/Types";
import { ELEMENT_STACK_MAX, EYE_BRIGHT_BASE, EYE_BRIGHT_PER_STACK, NO_ELEMENT, elementDef } from "../data/Elements";

/** 纯色材质。怪物身体和眼睛用，MonsterManager 给每种怪物建闲逛/追击两种颜色时也用，所以导出 */
export function makeMat(r: number, g: number, b: number): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.albedoColor = new Laya.Color(r, g, b, 1);
    m.lock = true;
    return m;
}

/** 所有怪物共用的网格和材质，避免每只怪物各建一份 */
let shared: { body: Laya.Mesh; eye: Laya.Mesh; eyeMat: Laya.Material; flashMat: Laya.Material } | null = null;
export function monsterAssets() {
    if (!shared) {
        // 受击闪白：不受光照的纯白，所有怪物共用一个（不在受击时 new 材质）
        const flash = new Laya.UnlitMaterial();
        flash.albedoColor = new Laya.Color(1, 1, 1, 1);
        flash.lock = true;
        shared = {
            body: Laya.PrimitiveMesh.createBox(1, 1, 1),
            eye: Laya.PrimitiveMesh.createBox(0.6, 0.15, 0.1),
            eyeMat: makeMat(1, 1, 1),
            flashMat: flash,
        };
        shared.body.lock = true;
        shared.eye.lock = true;
    }
    return shared;
}

/** 一只怪物的模型（节点）。由 MonsterManager 按种类放进对象池，块卸载时回收、块加载时复用 */
export interface MonsterModel {
    readonly root: Laya.Sprite3D;
    readonly body: Laya.MeshSprite3D;
    /** 眼睛：元素状态用它变色（3.4），不增加绘制调用 */
    readonly eye: Laya.MeshSprite3D;
}

/**
 * 5.8 新种类的额外部件（设计 09 §3）。只加新种类，现有 7 种仍是方块 + 眼睛，不进这张表。
 * 颜色按种类固定（不随闲逛/追击变色，身体才变色），网格全部共用。
 * - ball：球（水蛙的鼓腮、蘑菇人的菌盖、花妖的花冠）
 * - stalk：细圆柱（芦苇妖的芦苇、藤蔓怪的藤）
 * - wing：扁方块（岩鹰、雷鸟的翅膀）
 * - horn：小方块（山魈的角）
 */
type PartKind = "ball" | "stalk" | "wing" | "horn";
interface ModelPart { mesh: PartKind; color: RGB; pos: [number, number, number]; scale: [number, number, number]; }
const STAGE5_PARTS: Record<string, readonly ModelPart[]> = {
    // 水蛙：扁身体上加两个鼓腮
    frog: [
        { mesh: "ball", color: [0.45, 0.8, 0.35], pos: [-0.45, 0.35, 0.3], scale: [0.35, 0.25, 0.3] },
        { mesh: "ball", color: [0.45, 0.8, 0.35], pos: [0.45, 0.35, 0.3], scale: [0.35, 0.25, 0.3] },
    ],
    // 芦苇妖：头顶三根芦苇
    reedWraith: [
        { mesh: "stalk", color: [0.55, 0.72, 0.32], pos: [-0.25, 1.3, 0], scale: [0.08, 1.1, 0.08] },
        { mesh: "stalk", color: [0.62, 0.78, 0.36], pos: [0, 1.5, 0], scale: [0.08, 1.4, 0.08] },
        { mesh: "stalk", color: [0.5, 0.68, 0.3], pos: [0.25, 1.2, 0], scale: [0.08, 1, 0.08] },
    ],
    // 水鬼：身体压扁拉高，没有额外部件（形状和方块怪区分开）
    drowned: [],
    // 雾狼：比狼多一条尾巴
    mistWolf: [
        { mesh: "stalk", color: [0.75, 0.78, 0.82], pos: [0, 0.55, -0.7], scale: [0.12, 0.12, 0.7] },
    ],
    // 蘑菇人：头顶一朵菌盖
    mushroom: [
        { mesh: "ball", color: [0.85, 0.35, 0.4], pos: [0, 1.15, 0], scale: [1.1, 0.45, 1.1] },
    ],
    // 藤蔓怪：两侧垂下的藤
    vine: [
        { mesh: "stalk", color: [0.22, 0.42, 0.16], pos: [-0.55, 0.3, 0], scale: [0.12, 0.9, 0.12] },
        { mesh: "stalk", color: [0.22, 0.42, 0.16], pos: [0.55, 0.3, 0], scale: [0.12, 0.9, 0.12] },
    ],
    // 花妖：头顶一朵花冠
    flowerSprite: [
        { mesh: "ball", color: [0.95, 0.7, 0.8], pos: [0, 1.15, 0], scale: [0.7, 0.35, 0.7] },
    ],
    // 山魈：头顶两只角
    mandrill: [
        { mesh: "horn", color: [0.35, 0.22, 0.15], pos: [-0.25, 1.15, 0], scale: [0.12, 0.4, 0.12] },
        { mesh: "horn", color: [0.35, 0.22, 0.15], pos: [0.25, 1.15, 0], scale: [0.12, 0.4, 0.12] },
    ],
    // 雪狼：白尾巴（颜色和雾狼的灰尾巴区分开）
    snowWolf: [
        { mesh: "stalk", color: [0.95, 0.97, 1], pos: [0, 0.6, -0.7], scale: [0.14, 0.14, 0.75] },
    ],
    // 岩鹰：两侧翅膀
    eagle: [
        { mesh: "wing", color: [0.4, 0.32, 0.24], pos: [-0.85, 0.6, 0], scale: [1.2, 0.08, 0.45] },
        { mesh: "wing", color: [0.4, 0.32, 0.24], pos: [0.85, 0.6, 0], scale: [1.2, 0.08, 0.45] },
    ],
    // 雷鸟：翅膀，颜色偏雷电的蓝紫，和岩鹰区分开
    thunderBird: [
        { mesh: "wing", color: [0.55, 0.6, 0.95], pos: [-0.9, 0.65, 0], scale: [1.3, 0.08, 0.5] },
        { mesh: "wing", color: [0.55, 0.6, 0.95], pos: [0.9, 0.65, 0], scale: [1.3, 0.08, 0.5] },
    ],
};

/** 新种类的额外网格，全部共用（不在创建时 new） */
let partMeshes: Record<PartKind, Laya.Mesh> | null = null;
function meshesForParts(): Record<PartKind, Laya.Mesh> {
    if (!partMeshes) {
        partMeshes = {
            ball: Laya.PrimitiveMesh.createSphere(0.5, 8, 8),
            stalk: Laya.PrimitiveMesh.createCylinder(0.5, 1, 6),
            wing: Laya.PrimitiveMesh.createBox(1, 1, 1),
            horn: Laya.PrimitiveMesh.createBox(1, 1, 1),
        };
        partMeshes.ball.lock = true;
        partMeshes.stalk.lock = true;
        partMeshes.wing.lock = true;
        partMeshes.horn.lock = true;
    }
    return partMeshes;
}

/** 额外部件的材质按颜色共用（颜色是固定的，不随状态变） */
let partMats: Map<string, Laya.Material> | null = null;
function partMat(c: RGB): Laya.Material {
    if (!partMats) {
        partMats = new Map();
    }
    const key = c[0] + "," + c[1] + "," + c[2];
    let m = partMats.get(key);
    if (!m) {
        m = makeMat(c[0], c[1], c[2]);
        partMats.set(key, m);
    }
    return m;
}

/** 新建一个模型（对象池的 create）：身体 + 眼睛，按体型 size 缩放，挂在场景下，先隐藏。5.8 的新种类再加额外部件 */
export function createMonsterModel(scene: Laya.Scene3D, kind: string, size: number): MonsterModel {
    const a = monsterAssets();
    const s = size;
    const root = new Laya.Sprite3D("Monster_" + kind);
    const body = new Laya.MeshSprite3D(a.body);
    body.transform.localPosition = new Laya.Vector3(0, 0.5 * s, 0);
    body.transform.localScale = new Laya.Vector3(s, s, s);
    root.addChild(body);
    const eye = new Laya.MeshSprite3D(a.eye);
    eye.meshRenderer.sharedMaterial = a.eyeMat;
    eye.transform.localPosition = new Laya.Vector3(0, 0.75 * s, 0.52 * s);
    eye.transform.localScale = new Laya.Vector3(s, s, s);
    root.addChild(eye);
    addStage5Parts(root, kind, s);
    root.active = false;
    scene.addChild(root);
    return { root, body, eye };
}

/** 给 5.8 的新种类加额外部件。现有 7 种不在表里，什么都不加（外观不变） */
function addStage5Parts(root: Laya.Sprite3D, kind: string, s: number) {
    const parts = STAGE5_PARTS[kind];
    if (!parts || parts.length === 0) {
        return;
    }
    const meshes = meshesForParts();
    for (const p of parts) {
        const node = new Laya.MeshSprite3D(meshes[p.mesh]);
        node.meshRenderer.sharedMaterial = partMat(p.color);
        node.transform.localPosition = new Laya.Vector3(p.pos[0] * s, p.pos[1] * s, p.pos[2] * s);
        node.transform.localScale = new Laya.Vector3(p.scale[0] * s, p.scale[1] * s, p.scale[2] * s);
        root.addChild(node);
    }
}

/**
 * 元素状态的眼睛材质（3.4）：每种元素一份，所有怪物共用（不在变色时 new）。
 * 用元素的 lookColor 做不受光的纯色，叠层越多越亮（1 层偏暗、3 层满亮）。键是 "element:level"
 */
let elementEyeMats: Map<string, Laya.Material> | null = null;
export function elementEyeMat(element: string, level: number): Laya.Material | null {
    const d = elementDef(element);
    if (!d || element === NO_ELEMENT || level <= 0) return null;
    if (!elementEyeMats) elementEyeMats = new Map();
    const key = element + ":" + level;
    let m = elementEyeMats.get(key);
    if (!m) {
        const c = d.lookColor, k = EYE_BRIGHT_BASE + EYE_BRIGHT_PER_STACK * Math.min(ELEMENT_STACK_MAX, level);
        const mat = new Laya.UnlitMaterial();
        mat.albedoColor = new Laya.Color(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1);
        mat.lock = true;
        elementEyeMats.set(key, mat);
        m = mat;
    }
    return m;
}

/** 模型借出后恢复原样（死亡动画改过旋转和缩放）。共用一组向量，不 new（Laya 的 transform 赋值会复制数值） */
let unit: { one: Laya.Vector3; zero: Laya.Vector3 } | null = null;
export function prepareModel(m: MonsterModel, mat: Laya.Material) {
    // 第一次用时才建（模块加载时不碰 Laya，Node 里 import 这个文件的类型不会出错）
    if (!unit) unit = { one: new Laya.Vector3(1, 1, 1), zero: new Laya.Vector3(0, 0, 0) };
    m.root.transform.localScale = unit.one;
    m.root.transform.localRotationEuler = unit.zero;
    m.body.meshRenderer.sharedMaterial = mat;
    m.root.active = true;
}
