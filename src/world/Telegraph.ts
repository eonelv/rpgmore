/**
 * 地面预警圈（设计 01 §7"所有范围攻击都先在地面画预警"，设计 09 §7"预警圈用地面贴花面片"）。任务 1.4 新建。
 *
 * 一个预警圈 = 两块平放在地面上的面片：外圈（红色圆环）和内部填充（红色圆盘）。
 * - 填充随前摇进度从圆心长到整个圆（setProgress(0~1)）
 * - 最后 TELEGRAPH_BLINK_PART 的进度里外圈亮暗交替闪烁
 * 所有预警圈共用一个网格和三个材质（亮环、暗环、填充），可以合批；节点用对象池（core/Pool）循环使用，
 * 帧循环里不 new。同屏上限按画质档位取（data/Quality 的 telegraphs，高 16 / 中 12 / 低 8，1.10a）：
 * 满了以后 show() 返回 null，调用方照常攻击、只是不画圈。
 *
 * 面片是水平的，坡上会有一部分埋进地里（贴花投影要自定义 shader，阶段 1 不做）。
 * 属于 world 层：只 import core/、data/ 和同层的 WorldGen，不 import game/。
 * 1.10a：贴图参数移到 data/Monsters.ts（1.4 复核建议 2）；destroy() 销毁节点、网格、贴图和材质（建议 3）。
 * 用真实时间还是敌人时间：闪烁按调用方传入的 dt（MonsterManager 传敌人 dt，和前摇同步）。
 */
import { Pool } from "../core/Pool";
import { quality } from "../core/Quality";
import {
    TELEGRAPH_BLINK_FREQ, TELEGRAPH_BLINK_PART, TELEGRAPH_COLOR, TELEGRAPH_DISC_SOFT, TELEGRAPH_FILL_ALPHA, TELEGRAPH_FILL_MIN,
    TELEGRAPH_LIFT, TELEGRAPH_RING_ALPHA, TELEGRAPH_RING_ALPHA_DIM, TELEGRAPH_RING_SOFT, TELEGRAPH_RING_WIDTH, TELEGRAPH_TEX_SIZE,
} from "../data/Monsters";
import { capsFor } from "../data/Quality";
import { groundY } from "./WorldGen";

/** 运行时画一张圆形贴图：f(r) 返回半径 r（0~1）处的不透明度 */
function radialTexture(f: (r: number) => number): Laya.Texture2D {
    const px = new Uint8Array(TELEGRAPH_TEX_SIZE * TELEGRAPH_TEX_SIZE * 4);
    for (let y = 0; y < TELEGRAPH_TEX_SIZE; y++)
        for (let x = 0; x < TELEGRAPH_TEX_SIZE; x++) {
            const dx = (x + 0.5) / TELEGRAPH_TEX_SIZE * 2 - 1, dy = (y + 0.5) / TELEGRAPH_TEX_SIZE * 2 - 1;
            const a = Math.max(0, Math.min(1, f(Math.sqrt(dx * dx + dy * dy))));
            const i = (y * TELEGRAPH_TEX_SIZE + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = 255;
            px[i + 3] = Math.round(a * 255);
        }
    const tex = new Laya.Texture2D(TELEGRAPH_TEX_SIZE, TELEGRAPH_TEX_SIZE, Laya.TextureFormat.R8G8B8A8, true, false, false);
    tex.setPixelsData(px, false, false);
    tex.wrapModeU = Laya.WrapMode.Clamp;
    tex.wrapModeV = Laya.WrapMode.Clamp;
    tex.lock = true;
    return tex;
}

/** 外圈：靠近边缘的一道环，内外边缘各留一点柔化 */
function ringAlpha(r: number): number {
    if (r >= 1) return 0;
    const inner = 1 - TELEGRAPH_RING_WIDTH;
    if (r >= inner) return Math.min(1, (1 - r) / (TELEGRAPH_RING_WIDTH * TELEGRAPH_RING_SOFT));
    return Math.max(0, 1 - (inner - r) / (TELEGRAPH_RING_WIDTH * TELEGRAPH_RING_SOFT));
}

/** 填充：实心圆盘，边缘柔化 */
function discAlpha(r: number): number {
    if (r >= 1) return 0;
    return Math.min(1, (1 - r) / TELEGRAPH_DISC_SOFT);
}

function decalMaterial(tex: Laya.Texture2D, alpha: number): Laya.UnlitMaterial {
    const m = new Laya.UnlitMaterial();
    m.albedoTexture = tex;
    m.albedoColor = new Laya.Color(TELEGRAPH_COLOR[0], TELEGRAPH_COLOR[1], TELEGRAPH_COLOR[2], alpha);
    m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_TRANSPARENT;
    m.cull = Laya.RenderState.CULL_NONE;
    m.depthWrite = false;
    m.lock = true;
    return m;
}

/** 一个预警圈（由 TelegraphPool.show 借出）。用完调用 release()，之后不要再碰这个对象 */
export class Telegraph {
    /** 半径（米） */
    radius = 1;
    private progress = 0;
    private blinkT = 0;
    private bright = true;
    private pos = new Laya.Vector3();
    private ringScale = new Laya.Vector3(1, 1, 1);
    private fillScale = new Laya.Vector3(1, 1, 1);
    /** 已借出（release 之后为 false，重复 release 无效） */
    active = false;

    constructor(private owner: TelegraphPool, readonly ring: Laya.MeshSprite3D, readonly fill: Laya.MeshSprite3D) { }

    /** 放到 (x, z)（贴在那里的地面上） */
    moveTo(x: number, z: number) {
        this.pos.setValue(x, groundY(x, z) + TELEGRAPH_LIFT, z);
        this.ring.transform.position = this.pos;
        this.fill.transform.position = this.pos;
    }

    /** 前摇进度（0~1）：填充从圆心长到整个圆；dt 用来推进最后一段的闪烁（秒） */
    setProgress(p: number, dt = 0) {
        this.progress = p < 0 ? 0 : p > 1 ? 1 : p;
        const d = this.radius * 2;
        const f = d * (TELEGRAPH_FILL_MIN + (1 - TELEGRAPH_FILL_MIN) * this.progress);
        this.fillScale.setValue(f, 1, f);
        this.fill.transform.localScale = this.fillScale;
        let bright = true;
        if (this.progress >= 1 - TELEGRAPH_BLINK_PART) {
            this.blinkT += dt;
            bright = Math.floor(this.blinkT * TELEGRAPH_BLINK_FREQ * 2) % 2 === 0;
        }
        if (bright !== this.bright) {
            this.bright = bright;
            this.ring.meshRenderer.sharedMaterial = this.owner.ringMat(bright);
        }
    }

    /** 归还给池（隐藏） */
    release() {
        this.owner.release(this);
    }

    /** 池内部用：借出时重置 */
    reset(x: number, z: number, radius: number) {
        this.radius = radius;
        this.blinkT = 0;
        this.bright = true;
        this.ring.meshRenderer.sharedMaterial = this.owner.ringMat(true);
        const d = radius * 2;
        this.ringScale.setValue(d, 1, d);
        this.ring.transform.localScale = this.ringScale;
        this.moveTo(x, z);
        this.setProgress(0);
        this.ring.active = true;
        this.fill.active = true;
        this.active = true;
    }

    /** 池内部用：归还时隐藏 */
    hide() {
        this.ring.active = false;
        this.fill.active = false;
        this.active = false;
    }
}

/** 预警圈对象池 */
export class TelegraphPool {
    private pool: Pool<Telegraph>;
    private mesh: Laya.Mesh;
    private ringBright: Laya.Material;
    private ringDim: Laya.Material;
    private fillMat: Laya.Material;
    private textures: Laya.Texture2D[] = [];
    /** 建过的预警圈（destroy 时逐个销毁节点；池里的空闲和借出的都在这里） */
    private all: Telegraph[] = [];
    /** 因为满了没画出来的次数（DEBUG 读数） */
    dropped = 0;

    /**
     * @param cap 同屏上限（个），每次 show 时现读。默认按当前画质档位（data/Quality 的 telegraphs）；测试可以注入
     */
    constructor(scene: Laya.Scene3D, private cap: () => number = () => capsFor(quality.tier).telegraphs) {
        // 1×1 的水平面片（XZ 平面），按半径缩放
        this.mesh = Laya.PrimitiveMesh.createPlane(1, 1, 1, 1);
        this.mesh.lock = true;
        const ringTex = radialTexture(ringAlpha), discTex = radialTexture(discAlpha);
        this.textures.push(ringTex, discTex);
        this.ringBright = decalMaterial(ringTex, TELEGRAPH_RING_ALPHA);
        this.ringDim = decalMaterial(ringTex, TELEGRAPH_RING_ALPHA_DIM);
        this.fillMat = decalMaterial(discTex, TELEGRAPH_FILL_ALPHA);
        this.pool = new Pool<Telegraph>({
            create: () => {
                const ring = this.decal(scene, this.ringBright);
                const fill = this.decal(scene, this.fillMat);
                const t = new Telegraph(this, ring, fill);
                this.all.push(t);
                return t;
            },
            reset: t => t.hide(),
        });
    }

    private decal(scene: Laya.Scene3D, mat: Laya.Material): Laya.MeshSprite3D {
        const n = new Laya.MeshSprite3D(this.mesh);
        n.meshRenderer.sharedMaterial = mat;
        n.meshRenderer.castShadow = false;
        n.meshRenderer.receiveShadow = false;
        n.active = false;
        scene.addChild(n);
        return n;
    }

    /** 在 (x, z) 画一个半径 radius 米的预警圈；同屏已满时返回 null */
    show(x: number, z: number, radius: number): Telegraph | null {
        if (this.pool.active >= this.cap()) {
            this.dropped++;
            return null;
        }
        const t = this.pool.get();
        t.reset(x, z, radius);
        return t;
    }

    release(t: Telegraph) {
        this.pool.release(t);
    }

    /** Telegraph 切换闪烁档位时取材质 */
    ringMat(bright: boolean): Laya.Material {
        return bright ? this.ringBright : this.ringDim;
    }

    get count(): number { return this.pool.active; }

    /** DEBUG 读数 */
    describe(): string {
        return `${this.pool.stats()} 上限 ${this.cap()} 满额丢弃 ${this.dropped}`;
    }

    /**
     * 销毁全部预警圈节点、网格、贴图和材质（1.4 复核建议 3）。之后不能再用这个池；
     * 还拿着 Telegraph 的一方（飞行中的石头）调 release 不会出错（池已清空，release 被忽略）
     */
    destroy() {
        this.pool.releaseAll();
        for (const t of this.all) {
            t.ring.destroy(true);
            t.fill.destroy(true);
        }
        this.all.length = 0;
        for (const m of [this.ringBright, this.ringDim, this.fillMat]) { m.lock = false; m.destroy(); }
        for (const tex of this.textures) { tex.lock = false; tex.destroy(); }
        this.textures.length = 0;
        this.mesh.lock = false;
        this.mesh.destroy();
    }
}
