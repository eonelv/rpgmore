import { Pool } from "../core/Pool";
import { quality } from "../core/Quality";
import { NO_ELEMENT, elementDef } from "../data/Elements";
import { ARROW_FALLBACK_DAMAGE, ARROW_POOL_MAX, arrowFlightTime, hitRadiusOf } from "../data/Projectile";
import { VelocityTracker, leadAim } from "./Aim";
import { actorMaterial, arrowMesh } from "./Archer";
import { MeshBuilder, RGB } from "./MeshBuilder";
import { NavGrid } from "./NavGrid";
import { Vec2 } from "./PathFinder";
import { capsFor } from "../data/Quality";
import { ArrowTarget, DamageResolver, HitInfo, ShotInfo, TargetSource } from "./Targets";
import type { Telegraph } from "./Telegraph";
import { CELL, Cell } from "./WorldConfig";
import { groundY } from "./WorldGen";

/** 箭和石头共用的重力加速度（米/秒²），调小了一些，弧线更好看 */
const GRAVITY = 18;

// 箭的飞行时间（ARROW_T0、ARROW_T_PER）、命中半径、兜底伤害移到 data/Projectile.ts（任务 1.5，计划修订 #18）
/** 一支箭最多飞多久（没射中东西时） */
const ARROW_MAX_AGE = 4;
/** 飞行中的箭比手里的放大一些，远处也看得清 */
const ARROW_SCALE = 1.5;
/** 射中地面/树后插在上面停留的时间 */
const STUCK_TIME = 1.5;
/** 拖尾：每飞这么远撒一颗粒子 */
const TRAIL_SPACING = 0.16;

/** 石头：飞行时间 = ROCK_T0 + 水平距离 / ROCK_T_PER，比箭慢、抛得更高，玩家走开就能躲掉 */
const ROCK_T0 = 0.55;
const ROCK_T_PER = 15;
/**
 * 石头飞 dist 米（水平距离）要多久（秒）。RockManager.throw 用它定弹道；
 * 怪物开始投石前摇时也用它估算"即将命中"的时间（计划修订 #62，1.10a 导出）
 */
export function rockFlightTime(dist: number): number {
    return ROCK_T0 + dist / ROCK_T_PER;
}
const ROCK_RADIUS = 0.22;
/** 石头离玩家身体中心这么近算砸中 */
const ROCK_HIT_RADIUS = 0.6;
const ROCK_DUST_SPACING = 0.7;

// 战斗粒子上限按画质档位取（data/Quality 的 particles：高 420 / 中 300 / 低 160，设计 23 §3；1.10a）

// ---------------- 粒子 ----------------

/** 粒子种类：glow = 柔和光团，spark = 四角星火花（这两种加色混合），dust = 尘土（半透明混合） */
export type ParticleKind = "glow" | "spark" | "dust";

interface ParticleStyle {
    /** 随寿命依次切换的材质（颜色从亮到暗 / 透明度从高到低） */
    stages: Laya.Material[];
    /** true = 越来越大（尘土散开），false = 越来越小 */
    grow: boolean;
}

interface Particle {
    node: Laya.MeshSprite3D;
    style: ParticleStyle;
    stage: number;
    pos: Laya.Vector3;
    scale: Laya.Vector3;
    vx: number; vy: number; vz: number;
    grav: number;
    life: number; maxLife: number; size: number;
}

const TEX_SIZE = 64;

/** 运行时画一张 64×64 的粒子贴图；f(dx, dy) 返回该像素的亮度/不透明度（0~1），dx、dy ∈ [-1, 1] */
function particleTexture(f: (dx: number, dy: number) => number, premultiply: boolean): Laya.Texture2D {
    const px = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
    for (let y = 0; y < TEX_SIZE; y++)
        for (let x = 0; x < TEX_SIZE; x++) {
            const dx = (x + 0.5) / TEX_SIZE * 2 - 1, dy = (y + 0.5) / TEX_SIZE * 2 - 1;
            const a = Math.max(0, Math.min(1, f(dx, dy)));
            const c = Math.round((premultiply ? a : 1) * 255), i = (y * TEX_SIZE + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = c;
            px[i + 3] = Math.round(a * 255);
        }
    const tex = new Laya.Texture2D(TEX_SIZE, TEX_SIZE, Laya.TextureFormat.R8G8B8A8, true, false, false);
    tex.setPixelsData(px, false, false);
    tex.wrapModeU = Laya.WrapMode.Clamp;
    tex.wrapModeV = Laya.WrapMode.Clamp;
    tex.lock = true;
    return tex;
}

/** 中心亮、边缘平滑衰减到 0 的光团 */
function softFalloff(dx: number, dy: number): number {
    const r = Math.sqrt(dx * dx + dy * dy);
    if (r >= 1) return 0;
    const k = 1 - r;
    return k * k * (0.35 + 0.65 * k) + Math.max(0, 1 - r * 4) * 0.6;   // 柔和外圈 + 很亮的小核心
}

/** 四角星：横竖两道细光芒 + 中心光点 */
function starFalloff(dx: number, dy: number): number {
    const r = Math.sqrt(dx * dx + dy * dy);
    if (r >= 1) return 0;
    const ray = (a: number, b: number) => Math.max(0, 1 - Math.abs(a) * 14) * (1 - Math.abs(b));
    const core = Math.max(0, 1 - r * 3);
    return Math.max(ray(dx, dy), ray(dy, dx)) * (1 - r) + core * core;
}

/** 边缘不规则一点的尘土团 */
function dustFalloff(dx: number, dy: number): number {
    const r = Math.sqrt(dx * dx + dy * dy);
    const a = Math.atan2(dy, dx);
    const edge = 0.8 + 0.12 * Math.sin(a * 5) + 0.08 * Math.sin(a * 9 + 1);
    if (r >= edge) return 0;
    const k = 1 - r / edge;
    return Math.min(1, k * 1.6) * 0.85;
}

function particleMaterial(tex: Laya.Texture2D, mode: Laya.MaterialRenderMode, r: number, g: number, b: number, a: number): Laya.Material {
    const m = new Laya.UnlitMaterial();
    m.albedoTexture = tex;
    m.albedoColor = new Laya.Color(r, g, b, a);
    m.materialRenderMode = mode;
    m.cull = Laya.RenderState.CULL_NONE;
    m.lock = true;
    return m;
}

/**
 * 粒子池：始终朝向镜头的面片（广告牌）。光团和火花用加色混合，叠在一起越叠越亮；尘土用半透明混合。
 * 颜色/透明度随寿命变化：每种粒子有几档材质，按剩余寿命切换（所有粒子共用这几个材质，可以合批），节点循环使用
 */
export class ParticlePool {
    private live: Particle[] = [];
    private free: Particle[] = [];
    private mesh: Laya.Mesh;
    private styles: Record<ParticleKind, ParticleStyle>;

    constructor(private scene: Laya.Scene3D, private camera: Laya.Camera) {
        this.mesh = Laya.PrimitiveMesh.createQuad(1, 1);
        this.mesh.lock = true;
        const add = Laya.MaterialRenderMode.RENDERMODE_ADDTIVE, blend = Laya.MaterialRenderMode.RENDERMODE_TRANSPARENT;
        const glowTex = particleTexture(softFalloff, true);
        const starTex = particleTexture(starFalloff, true);
        const dustTex = particleTexture(dustFalloff, false);
        // 金色魔法光：白热 → 金 → 橙 → 暗红，最后几乎不可见
        const warm: RGB[] = [[1, 0.97, 0.82], [1, 0.8, 0.38], [0.95, 0.48, 0.16], [0.45, 0.16, 0.06]];
        this.styles = {
            glow: { stages: warm.map(c => particleMaterial(glowTex, add, c[0], c[1], c[2], 1)), grow: false },
            spark: { stages: warm.map(c => particleMaterial(starTex, add, c[0], c[1], c[2], 1)), grow: false },
            dust: { stages: [0.55, 0.4, 0.25, 0.1].map(a => particleMaterial(dustTex, blend, 0.62, 0.54, 0.44, a)), grow: true },
        };
    }

    emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number,
        life: number, size: number, grav = 0) {
        // 同屏上限按当前档位现读：复用空闲粒子时也检查（从高档切到低档后不会超过低档上限，1.10a 复核建议 2）
        if (this.live.length >= capsFor(quality.tier).particles) return;
        let p = this.free.pop();
        if (!p) {
            const node = new Laya.MeshSprite3D(this.mesh);
            node.meshRenderer.castShadow = false;
            node.meshRenderer.receiveShadow = false;
            this.scene.addChild(node);
            p = { node, style: null!, stage: -1, pos: new Laya.Vector3(), scale: new Laya.Vector3(), vx: 0, vy: 0, vz: 0, grav: 0, life: 0, maxLife: 1, size: 0 };
        }
        p.style = this.styles[kind];
        p.stage = -1;
        p.pos.setValue(x, y, z);
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.grav = grav;
        p.life = p.maxLife = life;
        p.size = size;
        p.node.active = true;
        this.live.push(p);
        this.place(p, this.camera.transform.rotation);
    }

    update(dt: number) {
        const drag = Math.exp(-dt * 3);
        const rot = this.camera.transform.rotation;
        for (let i = this.live.length - 1; i >= 0; i--) {
            const p = this.live[i];
            p.life -= dt;
            if (p.life <= 0) {
                p.node.active = false;
                this.live[i] = this.live[this.live.length - 1];
                this.live.pop();
                this.free.push(p);
                continue;
            }
            p.vx *= drag; p.vy = p.vy * drag - p.grav * dt; p.vz *= drag;
            p.pos.setValue(p.pos.x + p.vx * dt, p.pos.y + p.vy * dt, p.pos.z + p.vz * dt);
            this.place(p, rot);
        }
    }

    /** 按剩余寿命更新材质档位、大小，并转向镜头 */
    private place(p: Particle, rot: Laya.Quaternion) {
        const age = 1 - p.life / p.maxLife;
        const stages = p.style.stages;
        const st = Math.min(stages.length - 1, Math.floor(age * stages.length));
        if (st !== p.stage) { p.stage = st; p.node.meshRenderer.sharedMaterial = stages[st]; }
        // 先很快长到原大小（不会凭空“蹦”出来），之后缩小 / 尘土继续散开
        const s = p.size * Math.min(1, age * 8) * (p.style.grow ? 1 + 1.6 * age : 1 - age * 0.85);
        p.scale.setValue(s, s, s);
        p.node.transform.position = p.pos;
        p.node.transform.rotation = rot;
        p.node.transform.localScale = p.scale;
    }

    /** 往随机方向迸出一颗粒子（速度 0.4~1 倍 speed，寿命、大小也随机浮动） */
    burst(kind: ParticleKind, x: number, y: number, z: number, speed: number, life: number, size: number, up = 0, grav = 0) {
        const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, h = Math.sqrt(1 - u * u);
        const v = speed * (0.4 + Math.random() * 0.6);
        this.emit(kind, x, y, z, Math.cos(a) * h * v, u * v + up, Math.sin(a) * h * v,
            life * (0.6 + Math.random() * 0.4), size * (0.7 + Math.random() * 0.6), grav);
    }

    get count() { return this.live.length; }
}

// ---------------- 弹道 ----------------

/** 这个位置是不是地面、树或石头（箭会插在上面，石头会碎掉） */
function blocked(nav: NavGrid, x: number, y: number, z: number): boolean {
    const g = groundY(x, z);
    if (y <= g + 0.05) return true;
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const kind = nav.kind(gx, gz);
    if (kind === Cell.Rock) return y < g + 1.5;
    // 藤蔓墙、密灌木、裂岩（3.3 印章）：箭要插在上面，火箭、满蓄才能作用到它们（批次 C 接线；之前箭直接穿过去落在墙后）
    // 高度按模型分开（5.C 复核 S1）：藤蔓墙 2.5 米、裂岩 1.5 米、密灌木 1.2 米，从上方飞过去的箭不挡
    if (kind === Cell.VineWall) return y < g + 2.5;
    if (kind === Cell.CrackedRock) return y < g + 1.5;
    if (kind === Cell.Thicket) return y < g + 1.2;
    if (kind === Cell.Tree) {
        // 只算树干附近，树冠之间的空隙可以穿过去
        const ox = x - (gx + 0.5) * CELL, oz = z - (gz + 0.5) * CELL;
        return y < g + 4 && ox * ox + oz * oz < 0.5 * 0.5;
    }
    return false;
}

/** 抛体：位置、速度，以及要在 tLeft 秒后落到的目标点 */
interface Ballistic {
    pos: Laya.Vector3;
    vx: number; vy: number; vz: number;
    /** 离预定落点还剩多少秒（<= 0 后只按重力自由飞） */
    tLeft: number;
}

/** 算出从当前位置出发、正好 t 秒后落到 (tx,ty,tz) 的初速度（受重力的抛物线） */
function aimAt(b: Ballistic, tx: number, ty: number, tz: number, t: number) {
    b.vx = (tx - b.pos.x) / t;
    b.vz = (tz - b.pos.z) / t;
    b.vy = (ty - b.pos.y) / t + 0.5 * GRAVITY * t;
    b.tLeft = t;
}

/** 按重力飞 dt 秒，返回这一帧飞过的位移（调用方用它做线段碰撞） */
function integrate(b: Ballistic, dt: number, out: number[]) {
    out[0] = b.vx * dt;
    out[1] = b.vy * dt - 0.5 * GRAVITY * dt * dt;
    out[2] = b.vz * dt;
    b.vy -= GRAVITY * dt;
    b.tLeft -= dt;
}

/** 线段 p0 + d·s（s ∈ [0, len]，d 是单位向量）上离点 (px,py,pz) 最近的位置 s 和距离平方 */
function closestOnSegment(x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, len: number,
    px: number, py: number, pz: number): [number, number] {
    const mx = px - x0, my = py - y0, mz = pz - z0;
    let s = mx * dx + my * dy + mz * dz;
    s = s < 0 ? 0 : s > len ? len : s;
    const cx = mx - dx * s, cy = my - dy * s, cz = mz - dz * s;
    return [s, cx * cx + cy * cy + cz * cz];
}

// ---------------- 箭 ----------------

interface Arrow extends Ballistic {
    node: Laya.MeshSprite3D;
    /** 追踪的目标（射出时锁定的怪物）：每帧按它当前位置和速度重新瞄准落点，弧线保持平滑。穿透一次后清空 */
    target: ArrowTarget | null;
    age: number;
    /** 离上一颗拖尾粒子飞了多远 */
    sinceTrail: number;
    /** > 0：已经插在地上/树上，倒计时结束后消失 */
    stuck: number;
    /** fire 时有没有传 ShotInfo（没有时按 ARROW_FALLBACK_DAMAGE 算伤害、不穿透） */
    hasShot: boolean;
    /** 射击参数的副本（对象随箭复用；pierce 保持射出时的原值，交给 DamageResolver） */
    shot: ShotInfo;
    /** 还能穿透几个目标（每穿透一个减 1；Infinity = 全部） */
    pierce: number;
    /** 这支箭已经命中过的目标：穿透时不重复命中（数组随箭复用；一支箭命中的目标很少，线性查找即可） */
    hits: ArrowTarget[];
    /** 直线飞（5.6a 穿云箭，fireStraight）：不受重力、不追踪，飞完 tLeft 秒消失。fire 射出的箭为 false */
    straight: boolean;
    /** 只做表现、不命中任何目标（5.6a 箭雨、震地箭，fireVisual）。fire 射出的箭为 false */
    noHit: boolean;
    /** 符文标记（5.6b，tagLast）：不为 0 时每次命中先调 onTaggedHit。fire 射出的箭为 0 */
    tag: number;
    /** 命中判定半径的乘数（5.6b 贯日，tagLast）。fire 射出的箭为 1 */
    hitScale: number;
}

/** 管理所有飞行中的箭：向上抛射的弧线、追踪和预判、命中判定、穿透、伤害、粒子拖尾。箭走对象池，帧循环里不 new。
 * 5.6a 加了两个入口，不改 fire 的行为：fireStraight（直线箭，穿云箭）、fireVisual（只做表现、不命中，箭雨和震地箭）。
 * 5.6b 加了 tagLast / onTaggedHit（符文：贯日的命中宽度、蓄能/钉魂/回响的命中回调），没打标记的箭行为不变 */
export class ArrowManager {
    private arrows: Arrow[] = [];
    private q = new Laya.Quaternion();
    private scale = new Laya.Vector3(ARROW_SCALE, ARROW_SCALE, ARROW_SCALE);
    private step = [0, 0, 0];
    /** segHit / firstHit 的结果：[线段上的位置 s（米）, 距离平方] */
    private seg = [0, 0];
    /** 交给 TargetSource.damage 的命中信息（复用同一个对象，接收方要保存时需自己复制） */
    private hitInfo: HitInfo = { amount: 0, crit: false, heavy: false, charged: false, dir: { x: 0, z: 0 } };
    /** 目标速度估算（一阶预判用），每帧在 update 开头更新 */
    private vel = new VelocityTracker<ArrowTarget>();
    private tmpVel: Vec2 = { x: 0, z: 0 };
    private tmpLead: Vec2 = { x: 0, z: 0 };
    private pool: Pool<Arrow>;
    /**
     * 有元素的箭用的材质（3.4）：每种元素一份，和 actorMaterial 相同（顶点色 + 角色贴图），albedoColor 乘上元素的 arrowTint。
     * 第一次射出这种元素的箭时建，之后一直复用（最多 4 份）
     */
    private elementMats = new Map<string, Laya.Material>();
    /**
     * 雷箭射中水面的回调（5.3，设计 04 §2.2"雷箭射中水面，在 5 米内导电"）。
     * 箭插在 Water 格子上、且这支箭是雷元素时调用一次，参数是落点的水平坐标。
     * 导电的范围伤害在 game/combat/Status（world 层不 import game），由组装根把这个回调接到 Status.conduct。
     * 为 null 时什么都不做（和 5.3 之前一样）
     */
    onWaterConduct: ((x: number, z: number) => void) | null = null;
    /**
     * 箭落地（插地、插墙、水面）或停在目标身上时调一次（5.11 机关、批次 C 元素箭改地形）。穿透中途的命中不调。
     * element 是箭的元素（无元素也调）；heavy = 满蓄或完美射击（破岩用）。只做表现的箭（noHit）不调
     */
    onImpact: ((x: number, z: number, element: string, heavy: boolean) => void) | null = null;

    /**
     * resolver：伤害公式（计划修订 #53），由 Game.ts 用 game/combat/Damage 实现后注入（构造参数或直接给字段赋值）；
     * 为 null 时每箭 ARROW_FALLBACK_DAMAGE 点，保证注入之前游戏照常运行
     */
    constructor(private scene: Laya.Scene3D, private nav: NavGrid, private monsters: TargetSource,
        private particles: ParticlePool, public resolver: DamageResolver | null = null) {
        this.pool = new Pool<Arrow>({
            create: () => {
                const node = new Laya.MeshSprite3D(arrowMesh());
                node.meshRenderer.sharedMaterial = actorMaterial();
                node.meshRenderer.castShadow = false;
                node.transform.localScale = this.scale;
                this.scene.addChild(node);
                return {
                    node, pos: new Laya.Vector3(), vx: 0, vy: 0, vz: 0, tLeft: 0,
                    target: null, age: 0, sinceTrail: 0, stuck: 0,
                    hasShot: false, shot: { charge: 0, perfect: false, pierce: 0, skillMul: 1, heavy: false, charged: false, crit: false, element: NO_ELEMENT, elementStacks: 1 }, pierce: 0, hits: [],
                    straight: false, noHit: false, tag: 0, hitScale: 1,
                };
            },
            reset: a => {
                a.node.active = false;
                a.target = null;
                a.hits.length = 0;
            },
            dispose: a => a.node.destroy(true),
            max: ARROW_POOL_MAX,
        });
    }

    /**
     * 从 from 抛射一支箭，落到 (tx,ty,tz)；target 不为空时落点会跟着它移动，并按它的估算速度做一阶预判（设计 01 §3），
     * 这时水平落点 tx、tz 改用预判点（ty 仍用传入的高度）。
     * shot 是射击参数（蓄力、完美射击、穿透、倍率；计划修订 #53）。不传时按普通的一箭：伤害 ARROW_FALLBACK_DAMAGE、不穿透
     */
    fire(from: Laya.Vector3, tx: number, ty: number, tz: number, target: ArrowTarget | null, shot?: ShotInfo) {
        const a = this.pool.get();
        a.node.active = true;
        a.pos.setValue(from.x, from.y, from.z);
        a.vx = a.vy = a.vz = 0;
        a.target = target;
        a.age = 0;
        a.sinceTrail = 0;
        a.stuck = 0;
        a.hits.length = 0;
        a.straight = false;
        a.noHit = false;
        a.tag = 0;
        a.hitScale = 1;
        a.hasShot = !!shot;
        if (shot) {
            a.shot.charge = shot.charge;
            a.shot.perfect = shot.perfect;
            a.shot.pierce = shot.pierce;
            a.shot.skillMul = shot.skillMul;
            a.shot.heavy = !!shot.heavy;
            a.shot.charged = !!shot.charged;
            a.shot.crit = !!shot.crit;
            // 元素（3.4）：world 层只原样带到 HitInfo，含义在 game/combat
            a.shot.element = shot.element || NO_ELEMENT;
            a.shot.elementStacks = shot.elementStacks ?? 1;
            a.pierce = shot.pierce;
        } else {
            a.pierce = 0;
            a.shot.element = NO_ELEMENT;
            a.shot.elementStacks = 1;
        }
        a.node.meshRenderer.sharedMaterial = this.arrowMaterial(a.shot.element);
        if (target && !target.dead) {
            const lead = leadAim(from, target.pos, this.vel.velocityOf(target, this.tmpVel), arrowFlightTime, this.tmpLead);
            tx = lead.x;
            tz = lead.z;
        }
        aimAt(a, tx, ty, tz, arrowFlightTime(Math.hypot(tx - from.x, tz - from.z)));
        this.arrows.push(a);
        this.orient(a);
        // 离弦的闪光和一小团火花
        const P = this.particles;
        P.emit("glow", from.x, from.y, from.z, 0, 0, 0, 0.16, 0.9);
        for (let i = 0; i < 8; i++) P.burst("spark", from.x, from.y, from.z, 3, 0.35, 0.28, 0.5, 3);
    }

    /**
     * 直线射出一支箭（5.6a 穿云箭的入口）：从 from 朝 (tx,ty,tz) 的方向直线飞 dist 米、速度 speed 米/秒，不受重力、不追踪，
     * 飞完就消失（撞到地面、岩石照常插住）。命中、穿透、伤害和 fire 一样按 shot 处理。不改 fire 的行为
     */
    fireStraight(from: Laya.Vector3, tx: number, ty: number, tz: number, dist: number, speed: number, shot: ShotInfo) {
        const dx = tx - from.x, dy = ty - from.y, dz = tz - from.z;
        const l = Math.hypot(dx, dy, dz);
        if (!(l > 0) || !(dist > 0) || !(speed > 0)) return;
        // 先按 fire 建好箭（复制 shot、材质、离弦特效），再改成直线
        this.fire(from, from.x + dx / l * dist, from.y + dy / l * dist, from.z + dz / l * dist, null, shot);
        const a = this.arrows[this.arrows.length - 1];
        a.straight = true;
        a.vx = dx / l * speed;
        a.vy = dy / l * speed;
        a.vz = dz / l * speed;
        a.tLeft = dist / speed;
        this.orient(a);
    }

    /**
     * 射出一支只做表现的箭（5.6a 箭雨、震地箭的入口）：和 fire 一样的抛物线和材质，但不命中任何目标、不导电，
     * 落地后照常插住一会儿。伤害由技能自己按范围结算
     */
    fireVisual(from: Laya.Vector3, tx: number, ty: number, tz: number, element: string) {
        const shot = this.visualShot;
        shot.element = element;
        this.fire(from, tx, ty, tz, null, shot);
        this.arrows[this.arrows.length - 1].noHit = true;
    }
    /**
     * 给刚射出的那一支箭（最后一次 fire / fireStraight 的箭）打符文标记（5.6b 的入口）：
     * tag 不为 0 时这支箭每次命中、算伤害之前调 onTaggedHit（回调可以改 shot.skillMul，例如穿云箭"蓄能"）；
     * hitScale 乘到命中判定半径上（穿云箭"贯日"宽度 ×3）。不调时箭和原来完全一样
     */
    tagLast(tag: number, hitScale = 1) {
        const a = this.arrows[this.arrows.length - 1];
        if (!a) return;
        a.tag = tag;
        a.hitScale = hitScale > 0 ? hitScale : 1;
    }
    /**
     * 带符文标记的箭命中时调用（5.6b）：tag、目标、这是这支箭命中的第几个目标（从 0 起）、这支箭的射击参数（可改，随后按它算伤害）。
     * 由 game/combat/Skills 的 SkillSystem 构造时接上；为 null 时什么都不做
     */
    onTaggedHit: ((tag: number, target: ArrowTarget, index: number, shot: ShotInfo) => void) | null = null;
    /** fireVisual 用的射击参数（fire 只复制字段） */
    private visualShot: ShotInfo = { charge: 0, perfect: false, pierce: 0, skillMul: 0, element: NO_ELEMENT, elementStacks: 0 };

    /** 每帧调用，dt 用玩法 dt（Game.ts 的 gdt，实现计划 §3.1 第 11 条） */
    update(dt: number) {
        this.vel.update(dt, this.monsters.targets);
        for (let i = this.arrows.length - 1; i >= 0; i--) {
            const a = this.arrows[i];
            if (a.stuck > 0) {
                a.stuck -= dt;
                if (a.stuck <= 0) this.remove(i);
                continue;
            }
            if (this.fly(a, dt)) this.remove(i);
        }
    }

    /** 目标的估算速度（米/秒，按上一帧位置估算）写进 out 并返回。PlayerCombat 等需要预判时可以读 */
    velocityOf(t: ArrowTarget, out: Vec2): Vec2 {
        return this.vel.velocityOf(t, out);
    }

    /** 飞一帧；返回 true = 这支箭该消失了（射中怪物且不再穿透，或飞太久） */
    private fly(a: Arrow, dt: number): boolean {
        a.age += dt;
        // 追踪：按目标当前位置 + 速度 × 剩余时间重新算初速度（一阶预判）；目标死了就按原来的抛物线飞
        const t = a.target;
        if (t && t.dead) a.target = null;
        else if (t && a.tLeft > dt) {
            const v = this.vel.velocityOf(t, this.tmpVel);
            aimAt(a, t.pos.x + v.x * a.tLeft, t.centerY, t.pos.z + v.z * a.tLeft, a.tLeft);
        }

        const x0 = a.pos.x, y0 = a.pos.y, z0 = a.pos.z;
        const st = this.step;
        if (a.straight) {
            // 直线箭（fireStraight）：匀速，飞完 tLeft 就消失（最后一帧只飞剩下的那段）
            const t = Math.min(dt, a.tLeft);
            st[0] = a.vx * t; st[1] = a.vy * t; st[2] = a.vz * t;
            a.tLeft -= dt;
        } else integrate(a, dt, st);
        const len = Math.hypot(st[0], st[1], st[2]);
        if (len < 1e-6) return a.age >= ARROW_MAX_AGE;
        const dx = st[0] / len, dy = st[1] / len, dz = st[2] / len;

        // 这一帧飞过的线段上按先后处理命中：还能穿透就继续往后找，用完就停在最后命中的位置
        let from = 0, move = len, stopped = false;
        for (; !a.noHit;) {
            const hit = this.firstHit(a, x0, y0, z0, dx, dy, dz, len, from);
            if (!hit) break;
            const hs = this.seg[0];
            this.hitBurst(x0 + dx * hs, y0 + dy * hs, z0 + dz * hs);
            a.hits.push(hit);
            if (a.tag && this.onTaggedHit) this.onTaggedHit(a.tag, hit, a.hits.length - 1, a.shot);
            this.applyHit(a, hit);
            if (a.pierce > 0) {
                // 穿透：沿原轨迹继续飞，不再追踪（Infinity - 1 仍是 Infinity）
                a.pierce--;
                a.target = null;
                from = hs;
                continue;
            }
            stopped = true;
            move = hs;
            break;
        }
        const x1 = x0 + dx * move, y1 = y0 + dy * move, z1 = z0 + dz * move;
        this.trail(a, x0, y0, z0, dx, dy, dz, move);
        a.pos.setValue(x1, y1, z1);
        this.orient(a);
        if (stopped) {
            if (this.onImpact) this.onImpact(x1, z1, a.shot.element, a.hasShot && (!!a.shot.heavy || a.shot.perfect));
            return true;
        }
        if (a.straight && a.tLeft <= 0) return true;

        if (blocked(this.nav, x1, y1, z1)) {
            const P = this.particles;
            P.emit("glow", x1, y1, z1, 0, 0, 0, 0.15, 0.7);
            for (let i = 0; i < 6; i++) P.burst("spark", x1, y1, z1, 3.5, 0.3, 0.22, 1.5, 8);
            for (let i = 0; i < 3; i++) P.burst("dust", x1, y1 + 0.1, z1, 0.8, 0.6, 0.45, 0.6);
            a.stuck = STUCK_TIME;
            // 雷箭射中水面：导电（5.3，设计 04 §2.2）。只在插进 Water 格子时触发，每支箭一次
            if (!a.noHit && a.shot.element === "thunder" && this.onWaterConduct && this.nav.kind(Math.floor(x1 / CELL), Math.floor(z1 / CELL)) === Cell.Water) {
                this.onWaterConduct(x1, z1);
            }
            if (!a.noHit && this.onImpact) this.onImpact(x1, z1, a.shot.element, a.hasShot && (!!a.shot.heavy || a.shot.perfect));
            return false;
        }
        return a.age >= ARROW_MAX_AGE;
    }

    /**
     * 线段上 [from, len] 米范围内最先碰到的、这支箭还没命中过的活目标；命中位置写在 this.seg[0]。
     * 同一位置的多个目标取后面的（和原来一致）
     */
    private firstHit(a: Arrow, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, len: number,
        from: number): ArrowTarget | null {
        let hit: ArrowTarget | null = null, hitS = len;
        const list = this.monsters.targets, seg = this.seg;
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (m.dead || a.hits.indexOf(m) >= 0) continue;
            this.segHit(x0, y0, z0, dx, dy, dz, len, m.pos.x, m.centerY, m.pos.z);
            const s = seg[0], r = (m.hitRadius ?? hitRadiusOf(m.def.size)) * a.hitScale;
            if (seg[1] <= r * r && s >= from && s <= hitS) { hit = m; hitS = s; }
        }
        seg[0] = hitS;
        return hit;
    }

    /** 算伤害并通知目标：有 resolver 和 ShotInfo 时走伤害公式，否则 ARROW_FALLBACK_DAMAGE */
    private applyHit(a: Arrow, m: ArrowTarget) {
        const h = this.hitInfo;
        if (this.resolver && a.hasShot) {
            const r = this.resolver(m, a.shot);
            h.amount = r.amount;
            h.crit = r.crit;
        } else {
            h.amount = ARROW_FALLBACK_DAMAGE;
            h.crit = false;
        }
        // 重击：满蓄或完美射击（设计 01 §4；伤害数字、顿帧、击退 3 米按设计 01 §6 的"满蓄"列）。由射手在 ShotInfo 里给出（计划修订 #59）
        h.heavy = a.hasShot && (!!a.shot.heavy || a.shot.perfect);
        h.charged = a.hasShot && !!a.shot.charged;
        // 箭当前的水平飞行方向（击退方向，不必归一化）
        h.dir.x = a.vx;
        h.dir.z = a.vz;
        // 元素（3.4）：从这支箭的 shot 带过来
        h.element = a.shot.element;
        h.elementStacks = a.shot.elementStacks;
        this.monsters.damage(m, h.amount, h);
    }

    /** 这种元素的箭用的材质（3.4）：无元素和没有数据的元素用原来的共享材质 */
    private arrowMaterial(element: string): Laya.Material {
        const d = element === NO_ELEMENT ? null : elementDef(element);
        if (!d) return actorMaterial();
        let m = this.elementMats.get(element);
        if (!m) {
            const base = actorMaterial(), c = d.arrowTint;
            const mat = new Laya.BlinnPhongMaterial();
            mat.enableVertexColor = true;
            mat.albedoColor = new Laya.Color(c[0], c[1], c[2], 1);
            mat.specularColor = new Laya.Color(0, 0, 0, 1);
            mat.albedoTexture = base.albedoTexture;
            mat.lock = true;
            this.elementMats.set(element, mat);
            m = mat;
        }
        return m;
    }

    /** 命中处的闪光、火花和一圈水平散开的光团（和原来一样） */
    private hitBurst(x: number, y: number, z: number) {
        const P = this.particles;
        P.emit("glow", x, y, z, 0, 0, 0, 0.22, 1.6);
        for (let i = 0; i < 14; i++) P.burst("spark", x, y, z, 7, 0.45, 0.35, 1, 6);
        for (let i = 0; i < 10; i++) {
            const ang = (i / 10) * Math.PI * 2;
            P.emit("glow", x, y, z, Math.cos(ang) * 5, 0.3, Math.sin(ang) * 5, 0.3, 0.45);
        }
    }

    /**
     * 线段 p0 + d·s（s ∈ [0, len]，d 是单位向量）上离点 (px,py,pz) 最近的位置 s 和距离平方，写进 this.seg。
     * 和 closestOnSegment 相同，但不新建数组（帧循环里每支箭、每个目标都要调用）
     */
    private segHit(x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, len: number,
        px: number, py: number, pz: number) {
        const mx = px - x0, my = py - y0, mz = pz - z0;
        let s = mx * dx + my * dy + mz * dz;
        s = s < 0 ? 0 : s > len ? len : s;
        const cx = mx - dx * s, cy = my - dy * s, cz = mz - dz * s;
        this.seg[0] = s;
        this.seg[1] = cx * cx + cy * cy + cz * cz;
    }

    /** 沿这一帧飞过的线段，每隔 TRAIL_SPACING 撒拖尾：一串紧贴箭尾的光团，偶尔飘出一颗火星 */
    private trail(a: Arrow, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, move: number) {
        const P = this.particles;
        let d = TRAIL_SPACING - a.sinceTrail;
        while (d <= move) {
            const back = d - 0.45;   // 从箭尾的位置出来
            const x = x0 + dx * back, y = y0 + dy * back, z = z0 + dz * back;
            P.emit("glow", x, y, z, -dx * 0.6, -dy * 0.6 + 0.15, -dz * 0.6, 0.28, 0.32);
            if (Math.random() < 0.35) {
                const j = () => (Math.random() - 0.5) * 1.6;
                P.emit("spark", x, y, z, -dx * 1.2 + j(), -dy * 1.2 + j() + 0.4, -dz * 1.2 + j(),
                    0.45 + Math.random() * 0.3, 0.16 + Math.random() * 0.1, 2);
            }
            d += TRAIL_SPACING;
        }
        a.sinceTrail = (a.sinceTrail + move) % TRAIL_SPACING;
    }

    /** 让箭头（模型的 +Z）指向飞行方向（当前速度）：把 (0,0,1) 转到 v 的最短旋转 */
    private orient(a: Arrow) {
        const l = Math.hypot(a.vx, a.vy, a.vz) || 1;
        const vx = a.vx / l, vy = a.vy / l, vz = a.vz / l;
        const w = 1 + vz;
        if (w < 1e-5) this.q.setValue(0, 1, 0, 0);   // 正后方：绕 Y 轴转 180°
        else {
            const n = Math.hypot(vy, vx, w);
            this.q.setValue(-vy / n, vx / n, 0, w / n);
        }
        a.node.transform.rotation = this.q;
        a.node.transform.position = a.pos;
    }

    /** 回收第 i 支箭：和最后一支交换后弹出（update 倒序遍历，交换过来的已经处理过），节点隐藏后放回池里 */
    private remove(i: number) {
        const a = this.arrows[i];
        this.arrows[i] = this.arrows[this.arrows.length - 1];
        this.arrows.pop();
        this.pool.release(a);
    }

    get count() { return this.arrows.length; }
}

// ---------------- 怪物扔的石头 ----------------

interface Rock extends Ballistic {
    node: Laya.MeshSprite3D;
    rot: Laya.Vector3;
    spinX: number; spinY: number;
    sinceDust: number;
    /** 砸中主角时的伤害（点）：扔出时由投掷的怪物按伤害公式算好（任务 1.4） */
    dmg: number;
    /** 落点的地面预警圈（1.4）：飞行中保持满格并闪烁，石头碎掉时归还；null = 没有 */
    tele: Telegraph | null;
    /** 扔出点的水平位置（批次 C：砸中主角时作为伤害来源，受击方向指示用） */
    ox: number; oz: number;
}

let rockAssets: { mesh: Laya.Mesh; mat: Laya.Material } | null = null;
function sharedRock() {
    if (!rockAssets) {
        const mb = new MeshBuilder();
        let seed = 7;
        mb.boulder(0, -ROCK_RADIUS * 0.8, 0, ROCK_RADIUS, [0.55, 0.5, 0.45], i => {
            seed = (seed * 16807 + i * 31) % 2147483647;
            return (seed % 1000) / 1000;
        });
        const mesh = mb.build()[0];
        mesh.lock = true;
        const mat = new Laya.BlinnPhongMaterial();
        mat.enableVertexColor = true;
        mat.albedoColor = new Laya.Color(1, 1, 1, 1);
        mat.specularColor = new Laya.Color(0, 0, 0, 1);
        // boulder 不画底面，石头在空中翻滚时底部会露出来：双面渲染，看到的是内壁而不是空洞
        mat.cull = Laya.RenderState.CULL_NONE;
        mat.lock = true;
        rockAssets = { mesh, mat };
    }
    return rockAssets;
}

/**
 * 管理怪物扔出的石头：高抛的弧线，砸中玩家、落地或撞到树/石头就碎成一团尘土。
 * 任务 1.4：每块石头带上扔出时算好的伤害 dmg（由 game/actors/MonsterManager 用 Damage.calc 按投掷者的属性算），
 * 和落点预警圈 tele（world/Telegraph，石头碎掉时归还）。update 返回这一帧砸中主角的伤害合计。
 * 伤害在扔出时就定下来，所以投掷者在石头飞行中死掉或被回收也没关系（石头不引用怪物）。
 */
export class RockManager {
    /** 最近一次 update 里砸中主角的石头的扔出点（同一帧几块时取最后一块）。update 返回 0 时内容无意义（批次 C） */
    readonly lastHitFrom: Vec2 = { x: 0, z: 0 };
    private rocks: Rock[] = [];
    private step = [0, 0, 0];

    constructor(private scene: Laya.Scene3D, private nav: NavGrid, private particles: ParticlePool) { }

    /**
     * 从 from 扔一块石头，落到 (tx,ty,tz)（扔出时玩家所在的位置，不预判，玩家移动就能躲开）。
     * dmg：砸中主角的伤害（点），不传时为 1（1.4 之前的行为）；tele：落点预警圈，石头碎掉时由这里归还
     */
    throw(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, dmg = 1, tele: Telegraph | null = null) {
        const a = sharedRock();
        const node = new Laya.MeshSprite3D(a.mesh);
        node.meshRenderer.sharedMaterial = a.mat;
        this.scene.addChild(node);
        const r: Rock = {
            node, pos: new Laya.Vector3(fx, fy, fz), vx: 0, vy: 0, vz: 0, tLeft: 0,
            rot: new Laya.Vector3(Math.random() * 360, Math.random() * 360, 0),
            spinX: 300 + Math.random() * 300, spinY: 200 + Math.random() * 200, sinceDust: 0,
            dmg, tele, ox: fx, oz: fz,
        };
        aimAt(r, tx, ty, tz, rockFlightTime(Math.hypot(tx - fx, tz - fz)));
        node.transform.position = r.pos;
        node.transform.localRotationEuler = r.rot;
        if (tele) tele.moveTo(tx, tz);
        this.rocks.push(r);
        for (let i = 0; i < 4; i++) this.particles.burst("dust", fx, fy, fz, 1, 0.45, 0.35, 0.5);
    }

    /**
     * 飞一帧（dt 用敌人 dt，实现计划 §3.1 第 11 条）；(px,py,pz) 是玩家身体中心。
     * 返回这一帧砸中玩家的伤害合计（点，0 = 没砸中；同一帧砸中几块时相加）
     */
    update(dt: number, px: number, py: number, pz: number): number {
        let dmg = 0;
        const st = this.step, P = this.particles;
        for (let i = this.rocks.length - 1; i >= 0; i--) {
            const r = this.rocks[i];
            const x0 = r.pos.x, y0 = r.pos.y, z0 = r.pos.z;
            integrate(r, dt, st);
            const len = Math.hypot(st[0], st[1], st[2]) || 1e-6;
            const [s, d2] = closestOnSegment(x0, y0, z0, st[0] / len, st[1] / len, st[2] / len, len, px, py, pz);
            const hitPlayer = d2 <= ROCK_HIT_RADIUS * ROCK_HIT_RADIUS;
            const move = hitPlayer ? s : len;
            const x1 = x0 + st[0] / len * move, y1 = y0 + st[1] / len * move, z1 = z0 + st[2] / len * move;
            r.pos.setValue(x1, y1, z1);
            if (r.tele) r.tele.setProgress(1, dt);

            // 飞行中偶尔掉一点碎屑
            r.sinceDust += move;
            if (r.sinceDust >= ROCK_DUST_SPACING) {
                r.sinceDust = 0;
                P.emit("dust", x1, y1, z1, 0, 0.2, 0, 0.4, 0.22);
            }

            if (hitPlayer || blocked(this.nav, x1, y1, z1)) {
                const gy = Math.max(y1, groundY(x1, z1) + 0.1);
                for (let k = 0; k < 9; k++) P.burst("dust", x1, gy, z1, 2.6, 0.7, 0.55, 1.2, 2);
                if (hitPlayer) {
                    dmg += r.dmg;
                    this.lastHitFrom.x = r.ox; this.lastHitFrom.z = r.oz;
                    for (let k = 0; k < 6; k++) P.burst("spark", x1, y1, z1, 4, 0.25, 0.22, 0.5, 5);
                }
                if (r.tele) { r.tele.release(); r.tele = null; }
                r.node.destroy(true);
                this.rocks.splice(i, 1);
                continue;
            }
            r.rot.setValue(r.rot.x + r.spinX * dt, r.rot.y + r.spinY * dt, 0);
            r.node.transform.position = r.pos;
            r.node.transform.localRotationEuler = r.rot;
        }
        return dmg;
    }

    get count() { return this.rocks.length; }
}
