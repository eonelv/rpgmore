/**
 * 家园建筑的画面（任务 4.5，设计 13 §7"程序化网格，按等级换模型"）。
 *
 * - 每座建筑一个节点，放在 data/Home 的槽位上（家园中心 + slot），贴地（槽位中心的 groundY）。
 * - 模型按等级：0 级（没建）是地基轮廓（四条矮木框 + 四个角桩）；1/2/3 级按 homeModelScale 逐步变大，并加部件
 *   （仓库 2 级门口堆木箱、3 级加偏房；工坊 2 级加烟囱、3 级加铁砧；马厩 2/3 级加长、加草垛；药瓶架 2 级多一层）。
 * - 网格用 MeshBuilder 程序生成、顶点色，按 (建筑, 等级) 缓存，等级变了才换网格；一个共享的顶点色材质。
 * - 节点只在家园开放、主角离家园中心不超过 HOME_RENDER_NEAR 米时创建；离开超过 HOME_RENDER_FAR 米时连同网格一起销毁
 *   （两档距离防止在边界来回创建）。帧循环里只比较距离和等级，不 new。
 *
 * world 层，不 import game/：家园状态只认结构接口 HomeRenderSource（game/home/Home 满足）。
 */
import type { RGB } from "../core/Types";
import { HOME_BUILDINGS, HOME_RADIUS, HOME_X, HOME_Z, HomeBuildingDef, HomeBuildingId } from "../data/Home";
import { tiledRoof } from "./FarmRender";
import { MeshBuilder } from "./MeshBuilder";
import { groundY } from "./WorldGen";

/** 家园状态（game/home/Home 满足） */
export interface HomeRenderSource {
    readonly isOpen: boolean;
    level(id: string): number;
}

/** 主角离家园中心多近时创建节点、多远时销毁（米）：镜头远平面 200 米，家园半径 60 米 */
export const HOME_RENDER_NEAR = HOME_RADIUS + 160;
export const HOME_RENDER_FAR = HOME_RADIUS + 200;

/**
 * 节点该不该在（纯函数）：没开放 → 不在；近于 NEAR → 在；远于 FAR → 不在；中间保持现状
 */
export function homeRenderWanted(open: boolean, px: number, pz: number, shown: boolean): boolean {
    if (!open) return false;
    const d = Math.hypot(px - HOME_X, pz - HOME_Z);
    if (d <= HOME_RENDER_NEAR) return true;
    if (d > HOME_RENDER_FAR) return false;
    return shown;
}

/** 某一级的模型边长倍数（相对 footprint，纯函数）：0 级地基 1.0（轮廓）；1、2、3 级 0.7、0.85、1.0 */
export function homeModelScale(level: number): number {
    if (level <= 0) return 1;
    return Math.min(1, 0.55 + 0.15 * level);
}

// ───────────────────────── 网格 ─────────────────────────

const WOOD: RGB = [0.55, 0.38, 0.22], WOOD_TOP: RGB = [0.62, 0.45, 0.27];
const STONE: RGB = [0.55, 0.53, 0.5], STONE_TOP: RGB = [0.64, 0.62, 0.58];
const WALL: RGB = [0.94, 0.92, 0.86], ROOF_DARK: RGB = [0.55, 0.2, 0.15];
const FLAME: RGB = [1.0, 0.6, 0.2], FLAME_TOP: RGB = [1.0, 0.85, 0.4];
const HAY: RGB = [0.86, 0.76, 0.4];
const RED_POT: RGB = [0.85, 0.25, 0.25], TEAL_POT: RGB = [0.3, 0.75, 0.7];
const IRON: RGB = [0.3, 0.32, 0.35];

/** 地基轮廓：边长 s 的方框（四条矮木条）+ 四个角桩 */
function foundation(mb: MeshBuilder, s: number) {
    const h = s / 2, t = 0.25;
    mb.box(0, -0.1, -h, s, 0.3, t, WOOD, WOOD_TOP);
    mb.box(0, -0.1, h, s, 0.3, t, WOOD, WOOD_TOP);
    mb.box(-h, -0.1, 0, t, 0.3, s, WOOD, WOOD_TOP);
    mb.box(h, -0.1, 0, t, 0.3, s, WOOD, WOOD_TOP);
    for (const [x, z] of [[-h, -h], [h, -h], [-h, h], [h, h]]) mb.box(x, -0.1, z, 0.35, 0.9, 0.35, WOOD, WOOD_TOP);
}

/** 一间屋：墙 + 屋顶 + 门 */
function hut(mb: MeshBuilder, x: number, z: number, s: number, wall: RGB) {
    const wh = s * 0.55;
    mb.box(x, 0, z, s, wh, s, wall, wall);
    tiledRoof(mb, x, wh + s * 0.4, z, s * 0.59, s * 0.42, s * 0.58, false);
    for (const d of [-1, 1]) {
        const face = z + d * s * 0.5;
        mb.tri(x - s / 2, wh, face, x + s / 2, wh, face, x, wh + s * 0.4, face, wall, x, wh, z);
        mb.box(x, wh - s * 0.05, face, s, s * 0.06, s * 0.05, WOOD);
        mb.box(x, wh, face, s * 0.05, s * 0.38, s * 0.05, WOOD);
        for (const side of [-1, 1]) mb.box(x + side * s * 0.48, 0, face, s * 0.05, wh, s * 0.05, WOOD);
    }
    mb.box(x, 0, z + s / 2 + 0.01, s * 0.22, wh * 0.65, 0.06, WOOD, WOOD);
}

function campfireMesh(mb: MeshBuilder, s: number) {
    const r = s * 0.42;
    for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        mb.stud(Math.cos(a) * r, 0, Math.sin(a) * r, 0.35, STONE, STONE_TOP);
    }
    mb.prism(-0.7, 0.1, -0.3, 0.12, 0.7, 0.25, 0.3, 0.12, WOOD, 5);
    mb.prism(-0.3, 0.1, 0.7, 0.12, 0.3, 0.25, -0.7, 0.12, WOOD, 5);
    mb.cone(0, 0.15, 0, 0.45, 1.1, FLAME, 5);
    mb.cone(0.1, 0.15, -0.05, 0.25, 1.5, FLAME_TOP, 5, 0.6);
}

function storageMesh(mb: MeshBuilder, s: number, lv: number) {
    hut(mb, 0, 0, s, WOOD_TOP);
    if (lv >= 2) for (let i = 0; i < 3; i++) mb.box(s / 2 + 0.6, i === 2 ? 0.7 : 0, -0.5 + i * 0.7 - (i === 2 ? 0.35 : 0), 0.7, 0.7, 0.7, WOOD, WOOD_TOP);
    if (lv >= 3) hut(mb, -s * 0.55, -s * 0.15, s * 0.5, WOOD_TOP);
}

function workshopMesh(mb: MeshBuilder, s: number, lv: number) {
    hut(mb, 0, 0, s, WALL);
    if (lv >= 2) mb.box(s * 0.25, s * 0.55, -s * 0.2, 0.5, s * 0.6, 0.5, STONE, STONE_TOP);
    if (lv >= 3) {
        mb.box(s / 2 + 1, 0, s * 0.2, 0.5, 0.6, 0.5, STONE, STONE_TOP);
        mb.box(s / 2 + 1, 0.6, s * 0.2, 0.9, 0.3, 0.4, IRON, IRON);
    }
}

function stableMesh(mb: MeshBuilder, s: number, lv: number) {
    const len = s * (lv >= 3 ? 1.3 : lv >= 2 ? 1.15 : 1), dep = s * 0.6, h = s * 0.45;
    for (const x of [-len / 2, 0, len / 2]) for (const z of [-dep / 2, dep / 2]) mb.box(x, 0, z, 0.25, h, 0.25, WOOD, WOOD_TOP);
    mb.box(0, h, 0, len + 0.6, 0.2, dep + 0.8, ROOF_DARK, WOOD_TOP);
    mb.box(0, 0, -dep / 2, len, h * 0.9, 0.12, WOOD, WOOD);
    // 栅栏
    mb.box(0, 0.4, dep / 2 + 1.5, len, 0.12, 0.12, WOOD, WOOD_TOP);
    mb.box(0, 0.8, dep / 2 + 1.5, len, 0.12, 0.12, WOOD, WOOD_TOP);
    if (lv >= 3) mb.box(-len / 2 - 0.9, 0, 0, 1.2, 0.9, 1.2, HAY, HAY);
}

function potionRackMesh(mb: MeshBuilder, s: number, lv: number) {
    const w = s, d = s * 0.35, tiers = lv >= 2 ? 3 : 2, th = 0.55;
    mb.box(-w / 2, 0, 0, 0.12, tiers * th + 0.2, d, WOOD, WOOD_TOP);
    mb.box(w / 2, 0, 0, 0.12, tiers * th + 0.2, d, WOOD, WOOD_TOP);
    for (let t = 0; t < tiers; t++) {
        const y = t * th + 0.1;
        mb.box(0, y, 0, w, 0.08, d, WOOD, WOOD_TOP);
        for (let i = 0; i < 3; i++) mb.stud(-w / 3 + i * w / 3, y + 0.08, 0, 0.22, (i + t) % 2 ? RED_POT : TEAL_POT, (i + t) % 2 ? RED_POT : TEAL_POT);
    }
}

function houseMesh(mb: MeshBuilder, s: number) {
    hut(mb, 0, 0, s, WALL);
    mb.box(s * 0.25, s * 0.25, s / 2 + 0.01, 0.6, 0.5, 0.06, [0.4, 0.55, 0.7], [0.4, 0.55, 0.7]);
    mb.box(-s * 0.25, s * 0.25, s / 2 + 0.01, 0.6, 0.5, 0.06, [0.4, 0.55, 0.7], [0.4, 0.55, 0.7]);
    mb.box(s * 0.12 + 0.5, 0, s / 2 + 0.6, 0.12, 1.4, 0.12, WOOD, WOOD);
    mb.stud(s * 0.12 + 0.5, 1.4, s / 2 + 0.6, 0.3, RED_POT, FLAME_TOP);
}

/** 建一座建筑某一级的网格（MeshBuilder 程序生成） */
function buildMesh(def: HomeBuildingDef, level: number): Laya.Mesh {
    const mb = new MeshBuilder();
    const s = def.footprint * homeModelScale(level);
    if (level <= 0) foundation(mb, s);
    else switch (def.id as HomeBuildingId) {
        case "campfire": campfireMesh(mb, s); break;
        case "storage": storageMesh(mb, s, level); break;
        case "workshop": workshopMesh(mb, s, level); break;
        case "stable": stableMesh(mb, s, level); break;
        case "potionRack": potionRackMesh(mb, s, level); break;
        case "house": houseMesh(mb, s); break;
    }
    return mb.build()[0];
}

function vertexMat(): Laya.BlinnPhongMaterial {
    const m = new Laya.BlinnPhongMaterial();
    m.enableVertexColor = true;
    m.albedoColor = new Laya.Color(1, 1, 1, 1);
    m.specularColor = new Laya.Color(0, 0, 0, 1);
    m.cull = Laya.RenderState.CULL_NONE;
    m.lock = true;
    return m;
}

interface BuildingNode {
    def: HomeBuildingDef;
    sprite: Laya.MeshSprite3D;
    /** 现在显示的等级（-1 = 还没设网格） */
    shown: number;
}

export class HomeRender {
    private root: Laya.Sprite3D | null = null;
    private nodes: BuildingNode[] = [];
    private meshes = new Map<string, Laya.Mesh>();
    private mat: Laya.BlinnPhongMaterial | null = null;
    private pos = new Laya.Vector3();

    constructor(private scene: Laya.Scene3D, private src: HomeRenderSource) { }

    /** 节点现在在不在 */
    get shown(): boolean { return this.root !== null; }

    /** 每帧调用（主角位置）：按距离创建 / 销毁节点，等级变了换网格 */
    update(px: number, pz: number) {
        const want = homeRenderWanted(this.src.isOpen, px, pz, this.root !== null);
        if (!want) { if (this.root) this.clear(); return; }
        if (!this.root) this.create();
        for (const n of this.nodes) {
            const lv = this.src.level(n.def.id);
            if (lv !== n.shown) {
                n.shown = lv;
                n.sprite.meshFilter.sharedMesh = this.meshOf(n.def, lv);
            }
        }
    }

    private meshOf(def: HomeBuildingDef, level: number): Laya.Mesh {
        const key = def.id + "/" + level;
        let m = this.meshes.get(key);
        if (!m) {
            m = buildMesh(def, level);
            m.lock = true;
            this.meshes.set(key, m);
        }
        return m;
    }

    private create() {
        const root = this.root = new Laya.Sprite3D("Home");
        this.scene.addChild(root);
        if (!this.mat) this.mat = vertexMat();
        for (const def of HOME_BUILDINGS) {
            const sp = new Laya.MeshSprite3D(this.meshOf(def, 0));
            sp.name = "home_" + def.id;
            sp.meshRenderer.sharedMaterial = this.mat;
            sp.meshRenderer.castShadow = true;
            sp.meshRenderer.receiveShadow = true;
            const x = HOME_X + def.slot.x, z = HOME_Z + def.slot.z;
            this.pos.setValue(x, groundY(x, z), z);
            sp.transform.position = this.pos;
            root.addChild(sp);
            this.nodes.push({ def, sprite: sp, shown: -1 });
        }
    }

    /** 销毁节点和网格（材质留着，下次回来再用） */
    private clear() {
        if (this.root) this.root.destroy(true);
        this.root = null;
        this.nodes.length = 0;
        this.meshes.forEach(m => { m.lock = false; m.destroy(); });
        this.meshes.clear();
    }

    destroy() {
        this.clear();
        if (this.mat) { this.mat.lock = false; this.mat.destroy(); this.mat = null; }
    }
}
