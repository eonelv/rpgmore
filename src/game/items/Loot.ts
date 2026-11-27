/**
 * 掉落物（任务 1.6；设计 16 §3.4、§7）：怪物死亡时按 data/Drops 生成金币和素材，掉在地上，
 * 主角走近后自动吸附并拾取，记入 Wallet。
 *
 * 流程：monsterKilled → rollDrop（纯函数，core/Rng）→ 每种物品一个掉落物实体 → 弹出（抛物线落地）
 *   → 地上待拾取（光柱）→ 主角进入 PICKUP_RADIUS 后飞向主角 → 拾取：Wallet 记账 + onPickup 回调
 *   → 超过 LOOT_LIFETIME 秒没拾取则消失。
 *
 * - 确定性（实现计划 §3.1 第 1 条）：掉什么、掉多少只由 rollDrop(种类, 等级, 精英, keyA, keyB, SEED + LOOT_SALT) 决定。
 *   keyA = 怪物唯一编号 monsterKilled.id（1.4 才加）；没有 id 时用死亡位置（按 POS_KEY_SCALE 量化后哈希）代替。
 *   keyB = 本次运行的击杀序号（每次击杀 +1）。弹出方向、落点散开只是表现，用 Math.random。
 * - 时间：弹出、吸附、存在时长都是玩法逻辑，update 传玩法 dt（gdt = timeScale.scaled(dt)，实现计划 §3.1 第 11 条）。
 * - 对象池（§3.1 第 8 条）：实体和显示节点来自 core/Pool，帧循环里不 new；rollDrop 的结果对象预分配复用。
 * - 同屏上限按画质档位取（data/Quality 的 lootBeams：高 30 / 中 20 / 低 12，设计 23 §3；1.10a）：
 *   超出时最老的掉落物直接记入钱包（等于自动拾取），不丢东西。测试用 opts.cap 注入。
 * - itemGained 事件还没有加进 core/GameEvents（规划者接线时加），这里用回调字段 onPickup 通知。
 * - 分层：只 import core、data、world；主角只认结构接口 { pos: Vec2 }，不 import game/actors。
 *   显示部分（LootBeams）依赖 Laya，逻辑部分通过 LootView 接口调用它，所以 Loot 能在 Node 里用假的 view 测试。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Pool } from "../../core/Pool";
import { quality } from "../../core/Quality";
import { hash as rngHash } from "../../core/Rng";
import { RGB, Vec2 } from "../../core/Types";
import {
    DropResult, GOLD_ID, LOOT_BLINK_TIME, LOOT_LIFETIME, LOOT_SALT, MAGNET_ACCEL, MAGNET_SPEED0,
    PICKUP_DONE_RADIUS, PICKUP_RADIUS, POP_HEIGHT, POP_SPREAD, POP_TIME, newDropResult, rollDrop,
} from "../../data/Drops";
import { capsFor } from "../../data/Quality";
import { STAGE1_MONSTER_LEVEL } from "../../data/Units";
import { groundY } from "../../world/WorldGen";
import { SEED } from "../../world/WorldConfig";
import { Wallet } from "./Wallet";

// ───────────────────────── 表现参数（不是玩法数值，留在这里，计划修订 #31） ─────────────────────────

/** 掉落物从怪物身上这个高度（米，相对地面）弹出 */
const POP_START_Y = 1;
/** 吸附时飞向主角身体的这个高度（米，相对地面） */
const PLAYER_CENTER_Y = 0.8;
/** 没有怪物 id 时，位置量化的比例：每米 16 份（1/16 米以内的两个死亡位置算同一个键） */
const POS_KEY_SCALE = 16;
/** 位置哈希成整数键时的 salt 偏移（和 rollDrop 用的 salt 区分开） */
const POS_KEY_SALT_OFFSET = 2;
/** 位置键的范围 */
const POS_KEY_RANGE = 0x7fffffff;
/** 闪烁频率（每秒切换次数） */
const BLINK_RATE = 8;
/** 掉落物本体的自转速度（度/秒） */
const SPIN_SPEED = 120;
/** 拾取来源（itemGained.source） */
export const LOOT_SOURCE = "loot";

// ───────────────────────── 接口 ─────────────────────────

/** 主角：只需要位置（结构接口，不 import Player） */
export interface LootPlayer {
    readonly pos: Vec2;
}

/** 一个掉落物的显示（由 LootView 创建，随实体一起放进对象池） */
export interface LootVisual {
    /** 设置外观：是否金币（金色光柱）还是素材（白色光柱） */
    setKind(gold: boolean): void;
    /** 摆到 (x, y, z)，本体绕竖直轴转到 spin 度 */
    place(x: number, y: number, z: number, spin: number): void;
    /** 显示 / 隐藏 */
    setVisible(on: boolean): void;
    /** 销毁节点（Loot.destroy 时调用） */
    dispose(): void;
}

/** 显示工厂：游戏里是 LootBeams（Laya），测试里可以给假的 */
export interface LootView {
    create(): LootVisual;
}

/** 拾取回调：规划者接线时在这里 emit itemGained { id, count, source } */
export type PickupHandler = (id: string, count: number, source: string) => void;

/** 掉落物的阶段 */
const enum Phase { Pop, Ground, Magnet }

/** 掉落物实体 */
interface LootEntity {
    visual: LootVisual;
    /** 物品 id：GOLD_ID 或素材 id */
    id: string;
    count: number;
    phase: Phase;
    /** 已存在的时间（玩法秒） */
    age: number;
    /** 弹出：起点和落点 */
    x0: number; y0: number; z0: number;
    x1: number; y1: number; z1: number;
    /** 当前位置 */
    x: number; y: number; z: number;
    /** 吸附速度（米/秒） */
    speed: number;
    /** 自转角（度） */
    spin: number;
}

export interface LootOptions {
    player: LootPlayer;
    wallet: Wallet;
    view: LootView;
    /** 地面高度（米）；默认 world/WorldGen 的 groundY，测试时可以换成常数 */
    ground?: (x: number, z: number) => number;
    /** 不监听 monsterKilled（测试时直接调用 drop） */
    noEvents?: boolean;
    /** 同屏上限（个），每次生成时现读；默认按画质档位（data/Quality 的 lootBeams），测试可以注入 */
    cap?: () => number;
}

// ───────────────────────── 逻辑 ─────────────────────────

export class Loot {
    /** 拾取回调（itemGained 接线用） */
    onPickup: PickupHandler | null = null;

    private player: LootPlayer;
    private wallet: Wallet;
    private ground: (x: number, z: number) => number;
    private cap: () => number;
    private pool: Pool<LootEntity>;
    /** 场上的掉落物，按生成顺序（最老的在前） */
    private live: LootEntity[] = [];
    /** 预分配的掉落结果 */
    private roll: DropResult = newDropResult();
    /** 本次运行的击杀序号（随机种子的一部分） */
    private killCount = 0;
    /** 是否已经提示过"monsterKilled 没有 id" */
    private warnedNoId = false;
    /** 累计拾取次数（DEBUG） */
    private pickups = 0;
    private unregister: () => void = () => { };

    constructor(opts: LootOptions) {
        this.player = opts.player;
        this.wallet = opts.wallet;
        this.ground = opts.ground || groundY;
        this.cap = opts.cap || (() => capsFor(quality.tier).lootBeams);
        const view = opts.view;
        this.pool = new Pool<LootEntity>({
            create: () => ({
                visual: view.create(), id: "", count: 0, phase: Phase.Pop, age: 0,
                x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, x: 0, y: 0, z: 0, speed: 0, spin: 0,
            }),
            reset: e => e.visual.setVisible(false),
        });
        if (!opts.noEvents) {
            events.on("monsterKilled", this, e => {
                let keyA: number;
                if (e.id !== undefined) keyA = e.id;
                else {
                    if (!this.warnedNoId) {
                        this.warnedNoId = true;
                        console.log("[Loot] monsterKilled 没有 id 字段（1.4 才加），掉落种子改用死亡位置 + 击杀序号");
                    }
                    keyA = this.posKey(e.pos);
                }
                this.drop(e.kind, e.level !== undefined ? e.level : STAGE1_MONSTER_LEVEL, e.elite === true,
                    e.pos.x, e.pos.z, keyA);
            });
            this.unregister = registerReadout("掉落物", () =>
                `${this.live.length}/${this.cap()} 池 ${this.pool.stats()} 拾取 ${this.pickups} 金币 ${this.wallet.gold}`);
        }
    }

    /** 场上掉落物数量 */
    get count(): number { return this.live.length; }

    /**
     * 生成一只怪物的掉落（monsterKilled 的处理，测试也直接调用）。
     * keyA 是怪物唯一编号（或位置键）；击杀序号由内部递增。返回本次生成的掉落物数量
     */
    drop(kind: string, level: number, elite: boolean, x: number, z: number, keyA: number): number {
        const keyB = this.killCount++;
        const r = rollDrop(kind, level, elite, keyA, keyB, SEED + LOOT_SALT, this.roll);
        let n = 0;
        if (r.gold > 0) { this.spawn(GOLD_ID, r.gold, x, z); n++; }
        for (let i = 0; i < r.matCount; i++) { this.spawn(r.mats[i].id, r.mats[i].count, x, z); n++; }
        return n;
    }

    /** 每帧调用，dt 用玩法 dt（gdt） */
    update(dt: number) {
        const p = this.player.pos;
        for (let i = this.live.length - 1; i >= 0; i--) {
            const e = this.live[i];
            e.age += dt;
            e.spin = (e.spin + SPIN_SPEED * dt) % 360;
            if (e.phase === Phase.Pop) {
                const u = Math.min(1, e.age / POP_TIME);
                e.x = e.x0 + (e.x1 - e.x0) * u;
                e.z = e.z0 + (e.z1 - e.z0) * u;
                e.y = e.y0 + (e.y1 - e.y0) * u + POP_HEIGHT * 4 * u * (1 - u);
                if (u >= 1) e.phase = Phase.Ground;
            }
            if (e.phase === Phase.Ground) {
                const dx = p.x - e.x, dz = p.z - e.z;
                if (dx * dx + dz * dz <= PICKUP_RADIUS * PICKUP_RADIUS) {
                    e.phase = Phase.Magnet;
                    e.speed = MAGNET_SPEED0;
                } else if (e.age >= LOOT_LIFETIME) {
                    this.remove(i);
                    continue;
                }
            }
            if (e.phase === Phase.Magnet) {
                e.speed += MAGNET_ACCEL * dt;
                const ty = this.ground(p.x, p.z) + PLAYER_CENTER_Y;
                const dx = p.x - e.x, dy = ty - e.y, dz = p.z - e.z;
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
                const step = e.speed * dt;
                if (d <= PICKUP_DONE_RADIUS || step >= d) {
                    this.collect(e);
                    this.remove(i);
                    continue;
                }
                const k = step / d;
                e.x += dx * k; e.y += dy * k; e.z += dz * k;
            }
            // 消失前闪烁（只在地上待拾取时）
            const left = LOOT_LIFETIME - e.age;
            const visible = e.phase !== Phase.Ground || left > LOOT_BLINK_TIME || Math.floor(left * BLINK_RATE) % 2 === 0;
            e.visual.setVisible(visible);
            e.visual.place(e.x, e.y, e.z, e.spin);
        }
    }

    /** 立即拾取场上全部掉落物（例如切场景前；DEBUG） */
    collectAll() {
        for (let i = this.live.length - 1; i >= 0; i--) {
            this.collect(this.live[i]);
            this.remove(i);
        }
    }

    destroy() {
        events.offAll(this);
        this.unregister();
        for (let i = this.live.length - 1; i >= 0; i--) this.remove(i);
        // 池里的空闲实体：借出再归还会触发 reset，这里直接逐个借出销毁
        const all: LootEntity[] = [];
        while (this.pool.freeCount > 0) all.push(this.pool.get());
        for (const e of all) e.visual.dispose();
    }

    // ── 内部 ──

    /** 在 (x, z) 生成一个掉落物，弹向附近随机一点 */
    private spawn(id: string, count: number, x: number, z: number) {
        // 同屏上限：最老的直接记入钱包（等于自动拾取），不丢东西
        while (this.live.length >= this.cap() && this.live.length > 0) {
            this.collect(this.live[0]);
            this.remove(0);
        }
        const e = this.pool.get();
        e.id = id;
        e.count = count;
        e.phase = Phase.Pop;
        e.age = 0;
        e.speed = 0;
        // 落点散开：纯表现，用 Math.random（实现计划 §3.1 第 1 条）
        const a = Math.random() * Math.PI * 2;
        const r = POP_SPREAD[0] + (POP_SPREAD[1] - POP_SPREAD[0]) * Math.random();
        e.spin = Math.random() * 360;
        e.x0 = e.x = x;
        e.z0 = e.z = z;
        e.y0 = e.y = this.ground(x, z) + POP_START_Y;
        e.x1 = x + Math.cos(a) * r;
        e.z1 = z + Math.sin(a) * r;
        e.y1 = this.ground(e.x1, e.z1);
        e.visual.setKind(id === GOLD_ID);
        e.visual.setVisible(true);
        e.visual.place(e.x, e.y, e.z, e.spin);
        this.live.push(e);
    }

    /** 记账并通知 */
    private collect(e: LootEntity) {
        if (e.id === GOLD_ID) this.wallet.addGold(e.count);
        else this.wallet.addMaterial(e.id, e.count);
        this.pickups++;
        if (this.onPickup) this.onPickup(e.id, e.count, LOOT_SOURCE);
    }

    /** 从场上移除第 i 个（保持先后顺序；最多同屏上限个，splice 的开销可以忽略且不分配） */
    private remove(i: number) {
        const e = this.live[i];
        this.live.splice(i, 1);
        this.pool.release(e);
    }

    /** 没有怪物 id 时的种子键：死亡位置量化后哈希成整数 */
    private posKey(pos: Vec2): number {
        return Math.floor(posHash(Math.round(pos.x * POS_KEY_SCALE), Math.round(pos.z * POS_KEY_SCALE)) * POS_KEY_RANGE);
    }
}

/** 位置哈希（core/Rng.hash，salt 和掉落用的区分开） */
function posHash(a: number, b: number): number {
    return rngHash(a, b, SEED + LOOT_SALT + POS_KEY_SALT_OFFSET);
}
// ───────────────────────── 显示（Laya） ─────────────────────────

/** 光柱半径（米） */
const BEAM_RADIUS = 0.12;
/** 光柱高度（米） */
const BEAM_HEIGHT = 2.6;
/** 光柱的透明度（加色混合，越小越淡） */
const BEAM_ALPHA = 0.45;
/** 掉落物本体：金币是扁圆柱，素材是小方块（米） */
const COIN_RADIUS = 0.22;
const COIN_THICK = 0.06;
const MAT_SIZE = 0.3;
/** 本体离地高度（米） */
const ITEM_Y = 0.25;
/** 圆柱的分段数 */
const CYL_SLICES = 10;
/** 光柱颜色（按品质；阶段 1 只有金币 = 金色，素材 = 白色，设计 16 §7） */
const GOLD_BEAM: RGB = [1, 0.78, 0.25];
const MAT_BEAM: RGB = [1, 1, 1];
/** 本体颜色 */
const GOLD_ITEM: RGB = [1, 0.8, 0.2];
const MAT_ITEM: RGB = [0.85, 0.82, 0.75];

/**
 * 光柱显示：每个掉落物 = 竖直的加色半透明圆柱（光柱）+ 小本体（金币扁圆柱 / 素材方块）。
 * 网格和材质全部共享（4 个材质、3 个网格），同种掉落物可以合批。
 * 没有复用 world/Projectiles 的 ParticlePool：它的光团颜色固定是暖金色，素材的白色光柱做不出来，
 * 而且不能改那个文件；光柱用一个静态网格比持续发粒子省（设计 23 的粒子预算也留给战斗）。
 */
export class LootBeams implements LootView {
    private beamMesh: Laya.Mesh;
    private coinMesh: Laya.Mesh;
    private matMesh: Laya.Mesh;
    private beamMat: { gold: Laya.Material; mat: Laya.Material };
    private itemMat: { gold: Laya.Material; mat: Laya.Material };

    constructor(private scene: Laya.Scene3D) {
        this.beamMesh = Laya.PrimitiveMesh.createCylinder(BEAM_RADIUS, BEAM_HEIGHT, CYL_SLICES);
        this.coinMesh = Laya.PrimitiveMesh.createCylinder(COIN_RADIUS, COIN_THICK, CYL_SLICES);
        this.matMesh = Laya.PrimitiveMesh.createBox(MAT_SIZE, MAT_SIZE, MAT_SIZE);
        for (const m of [this.beamMesh, this.coinMesh, this.matMesh]) m.lock = true;
        const add = Laya.MaterialRenderMode.RENDERMODE_ADDTIVE, opaque = Laya.MaterialRenderMode.RENDERMODE_OPAQUE;
        this.beamMat = { gold: unlit(GOLD_BEAM, BEAM_ALPHA, add), mat: unlit(MAT_BEAM, BEAM_ALPHA, add) };
        this.itemMat = { gold: unlit(GOLD_ITEM, 1, opaque), mat: unlit(MAT_ITEM, 1, opaque) };
    }

    create(): LootVisual {
        const root = new Laya.Sprite3D("Loot");
        const beam = new Laya.MeshSprite3D(this.beamMesh);
        const item = new Laya.MeshSprite3D(this.coinMesh);
        for (const n of [beam, item]) { n.meshRenderer.castShadow = false; n.meshRenderer.receiveShadow = false; }
        beam.transform.localPositionY = BEAM_HEIGHT / 2;
        item.transform.localPositionY = ITEM_Y;
        root.addChild(beam);
        root.addChild(item);
        root.active = false;
        this.scene.addChild(root);
        const pos = new Laya.Vector3();
        const self = this;
        return {
            setKind(gold: boolean) {
                beam.meshRenderer.sharedMaterial = gold ? self.beamMat.gold : self.beamMat.mat;
                item.meshRenderer.sharedMaterial = gold ? self.itemMat.gold : self.itemMat.mat;
                item.meshFilter.sharedMesh = gold ? self.coinMesh : self.matMesh;
                // 金币立起来转（像硬币），素材方块平放转
                item.transform.localRotationEulerX = gold ? 90 : 0;
            },
            place(x: number, y: number, z: number, spin: number) {
                pos.setValue(x, y, z);
                root.transform.position = pos;
                item.transform.localRotationEulerY = spin;
            },
            setVisible(on: boolean) {
                if (root.active !== on) root.active = on;
            },
            dispose() {
                root.destroy(true);
            },
        };
    }

    /**
     * 释放共享的网格和材质（复核建议 1）。在 Loot.destroy() 之后调用：此时所有掉落物节点都已销毁，
     * 不再有节点引用这些资源。共享资源设置了 lock，要先解锁再 destroy。
     */
    destroy() {
        for (const m of [this.beamMesh, this.coinMesh, this.matMesh]) { m.lock = false; m.destroy(); }
        for (const m of [this.beamMat.gold, this.beamMat.mat, this.itemMat.gold, this.itemMat.mat]) { m.lock = false; m.destroy(); }
    }
}

function unlit(c: RGB, a: number, mode: Laya.MaterialRenderMode): Laya.Material {
    const m = new Laya.UnlitMaterial();
    m.albedoColor = new Laya.Color(c[0], c[1], c[2], a);
    m.materialRenderMode = mode;
    m.lock = true;
    return m;
}
