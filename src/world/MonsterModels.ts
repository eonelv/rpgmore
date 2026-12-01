/**
 * 怪物模型（任务 5.0 从 game/actors/Monster.ts 抽出，代码不变）：共享网格和材质、模型节点的创建和复位、元素眼睛材质。
 * MonsterManager、BossController 用对象池管理模型；5.8 的新怪物种类在这里加外观，不再改 Monster.ts（热点文件）。
 * 只依赖 data/（元素颜色），不依赖 game/（实现计划 §2.1）。
 */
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

/** 新建一个模型（对象池的 create）：身体 + 眼睛，按体型 size 缩放，挂在场景下，先隐藏 */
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
    root.active = false;
    scene.addChild(root);
    return { root, body, eye };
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
