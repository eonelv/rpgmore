/**
 * 掉落物（任务 1.6 新建，2.3 加装备；设计 16 §3、§7）：怪物死亡时按 data/Drops 生成金币、素材和装备，掉在地上；
 * 金币和素材在主角走近 3 米后自动吸附拾取，装备要走到 1.5 米内才拾取（不吸附）。
 *
 * 流程：monsterKilled → rollDrop（纯函数，core/Rng）→ 每种物品一个掉落物实体 → 弹出（抛物线落地）→ 地上待拾取（光柱）
 *   → 金币、素材：进入 PICKUP_RADIUS 后飞向主角 → 记账（GoldSink / MaterialSink）+ onPickup
 *   → 装备：进入 EQUIP_PICKUP_RADIUS 后 ItemSink.addItem；返回 false（背包满）时留在地上并调用 onInventoryFull
 *   → 超过 LOOT_LIFETIME 秒没拾取则消失（紫装及以上不消失，见 data/Drops 的 LOOT_KEEP_QUALITY）。
 *
 * - 确定性（实现计划 §3.1 第 1 条）：掉什么只由 rollDrop(种类, 等级, 精英, keyA, keyB, SEED + LOOT_SALT, ctx) 决定；
 *   装备内容由 generateItem(new SeededRng(SEED + ITEM_GEN_SALT, 掉落给的 seed), { level, quality }) 决定（2.1 的约定）。
 *   keyA = 怪物唯一编号 monsterKilled.id；没有 id 时用死亡位置（量化后哈希）代替。keyB = 累计击杀序号（存档，2.3 复核后改；读档后不会重复上次运行的种子）。
 *   弹出方向、落点散开只是表现，用 Math.random。
 * - 唯一 id：装备在掉落时就生成（光柱颜色、拾取回调要用），uid 取 opts.allocUid()（接背包的 allocUid）；
 *   不给时用占位 PENDING_UID，背包 addItem 遇到重复 uid 会重新分配（2.2 Inventory 的规则），所以不会重复。
 * - 防脸黑计数器（设计 16 §3.2）：实现 Persistent，saveKey "loot"，存档是 { pity, kills }（防脸黑计数器、击杀序号）。
 * - 等级差（设计 16 §3.3）：drop 时现读 opts.playerLevel()（实现计划 §3.1 第 12 条：读档后不需要刷新）。
 * - 时间：弹出、吸附、存在时长、背包满提示的间隔都是玩法逻辑，update 传玩法 dt（gdt = timeScale.scaled(dt)，§3.1 第 11 条）。
 * - 对象池（§3.1 第 8 条）：实体和显示节点来自 core/Pool，帧循环里不 new；rollDrop 的结果对象预分配复用。
 *   generateItem 每件装备会新建一个 ItemInstance，只在击杀时发生（不在每帧），可以接受。
 * - 同屏上限按画质档位取（data/Quality 的 lootBeams：高 30 / 中 20 / 低 12）：超出时最老的掉落物直接入账（#55）。
 *   装备入账时背包满：这件跳过（留在地上），改为让下一件最老的入账；剩下的全是入不了背包的装备时，最老的紫装以下装备
 *   提前消失（它们本来 60 秒后也会消失），紫装及以上保留。场上数量 ≤ 同屏上限 + 紫装及以上的件数（2.3 复核后规划者定）。
 * - 依赖只认结构接口（计划修订 #28、#84）：GoldSink、MaterialSink、ItemSink，主角 { pos }；不 import Wallet、Inventory 的类
 *   （MaterialSink、ItemSink 两个接口只从 Inventory.ts import type）。
 *   显示部分（LootBeams）依赖 Laya，逻辑部分通过 LootView 接口调用它，所以 Loot 能在 Node 里用假的 view 测试。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Pool } from "../../core/Pool";
import { quality } from "../../core/Quality";
import { SeededRng, hash as rngHash } from "../../core/Rng";
import { Persistent } from "../../core/Save";
import { RGB, Vec2 } from "../../core/Types";
import {
    DropResult, EQUIP_PICKUP_RADIUS, FULL_HINT_INTERVAL, GOLD_ID, LOOT_BLINK_TIME, LOOT_KEEP_QUALITY, LOOT_LIFETIME, LOOT_SALT,
    MAGNET_ACCEL, MAGNET_SPEED0, PICKUP_DONE_RADIUS, PICKUP_RADIUS, POP_HEIGHT, POP_SPREAD, POP_TIME,
    newDropResult, qualityRank, rollDrop, validPity,
} from "../../data/Drops";
import { QUALITIES, QUALITY_ORDER, Quality } from "../../data/Items";
import { capsFor } from "../../data/Quality";
import type { ItemSink, MaterialSink } from "./Inventory";
import { STAGE1_MONSTER_LEVEL } from "../../data/Units";
import { groundY } from "../../world/WorldGen";
import { SEED } from "../../world/WorldConfig";
import { ItemInstance } from "./Item";
import { ITEM_GEN_SALT, generateItem } from "./ItemGen";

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
/** 没有 allocUid 时装备的占位 uid（背包 addItem 遇到重复会重新分配） */
const PENDING_UID = 1;
/** 拾取来源（itemGained.source） */
export const LOOT_SOURCE = "loot";

// ───────────────────────── 接口 ─────────────────────────

/** 主角：只需要位置（结构接口，不 import Player） */
export interface LootPlayer {
    readonly pos: Vec2;
}

/** 接收金币（Wallet 满足）。返回值不用 */
export interface GoldSink {
    addGold(n: number): number;
}

// 接收素材、装备的接口定义在 Inventory.ts（同目录，只 import 类型；批次 B 接线时去掉了这里的重复定义）
export type { ItemSink, MaterialSink };

/** 掉落物的种类 */
export type LootKind = "gold" | "mat" | "item";

/** 一个掉落物的显示（由 LootView 创建，随实体一起放进对象池） */
export interface LootVisual {
    /** 设置外观：金币金色、素材白色、装备按品质色（设计 16 §7）。quality 只对装备有意义，其余为 null */
    setKind(kind: LootKind, quality: Quality | null): void;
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

/**
 * 拾取回调：规划者接线时在这里 emit itemGained { id, count, source }。
 * 金币 id 为 "gold"，素材 id 为素材 id；装备 id 为模板 id、count 为 1，并带上装备 item
 */
export type PickupHandler = (id: string, count: number, source: string, item?: ItemInstance) => void;

/** 背包满时的回调（规划者接到提示）。同一时间多件拾不起来时按 FULL_HINT_INTERVAL 节流 */
export type InventoryFullHandler = (item: ItemInstance) => void;

/** 存档数据 */
export interface LootSave {
    /** 防脸黑计数器：连续多少次精英掉落没出紫装 */
    pity: number;
    /**
     * 累计击杀序号（掉落种子 keyB；2.3 复核后加）。不存档时，怪物 id 每次运行都从 1 开始，读档后会重复掉出同样的装备。
     * 旧存档没有这个字段时按 0
     */
    kills?: number;
}

/** 掉落物的阶段 */
const enum Phase { Pop, Ground, Magnet }

/** 掉落物实体 */
interface LootEntity {
    visual: LootVisual;
    kind: LootKind;
    /** 物品 id：GOLD_ID、素材 id；装备为模板 id */
    id: string;
    count: number;
    /** 装备（kind 为 item 时） */
    item: ItemInstance | null;
    /** 不会因超时消失（紫装及以上） */
    keep: boolean;
    /** 装备：主角在拾取范围内但背包满，已经提示过（离开范围后清掉） */
    blocked: boolean;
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
    /** 金币（Wallet） */
    gold: GoldSink;
    /** 素材（Inventory） */
    mats: MaterialSink;
    /** 装备（Inventory）。null 时不掉装备（rollDrop 照常算，装备部分丢弃，防脸黑计数不变） */
    items: ItemSink | null;
    /** 分配装备 uid（接 Inventory.allocUid）；不给时用占位 uid，由背包重新分配 */
    allocUid?: () => number;
    /** 玩家等级（等级差规则），每次掉落时现读；不给时没有等级差 */
    playerLevel?: () => number;
    view: LootView;
    /** 地面高度（米）；默认 world/WorldGen 的 groundY，测试时可以换成常数 */
    ground?: (x: number, z: number) => number;
    /** 不监听 monsterKilled（测试时直接调用 drop） */
    noEvents?: boolean;
    /** 同屏上限（个），每次生成时现读；默认按画质档位（data/Quality 的 lootBeams），测试可以注入 */
    cap?: () => number;
}

// ───────────────────────── 逻辑 ─────────────────────────

export class Loot implements Persistent<LootSave> {
    readonly saveKey = "loot";
    /** 拾取回调（itemGained 接线用） */
    onPickup: PickupHandler | null = null;
    /** 背包满、装备拾不起来时的回调（提示接线用） */
    onInventoryFull: InventoryFullHandler | null = null;
    /**
     * 素材袋满了（设计 10 §5：超过上限的部分丢弃并提示）：id 是素材，dropped 是丢弃的数量。
     * 节流间隔和背包满相同，各自计时。全部被丢弃时不再调用 onPickup（拾取提示按实际入账的数量，批次 B 接线复核）
     */
    onMaterialFull: ((id: string, dropped: number) => void) | null = null;

    private player: LootPlayer;
    private goldSink: GoldSink;
    private matSink: MaterialSink;
    private itemSink: ItemSink | null;
    private allocUid: (() => number) | null;
    private playerLevel: (() => number) | null;
    private ground: (x: number, z: number) => number;
    private cap: () => number;
    private pool: Pool<LootEntity>;
    /** 场上的掉落物，按生成顺序（最老的在前） */
    private live: LootEntity[] = [];
    /** 预分配的掉落结果 */
    private roll: DropResult = newDropResult();
    /** 预分配的掉落上下文 */
    private ctx = { playerLevel: 0, pity: 0 };
    /** 累计击杀序号（掉落种子 keyB，存档） */
    private killCount = 0;
    /** 防脸黑计数器（存档） */
    private _pity = 0;
    /** 距上次背包满提示的玩法秒数（帧 dt 累计） */
    private sinceFullHint = FULL_HINT_INTERVAL;
    /** 素材满提示的节流（和背包满分开计时，免得一种提示吞掉另一种，2.B 第 2 次复核建议 1） */
    private sinceMatHint = FULL_HINT_INTERVAL;
    /** 是否已经提示过"monsterKilled 没有 id" */
    private warnedNoId = false;
    /** 累计拾取次数（DEBUG） */
    private pickups = 0;
    private unregister: () => void = () => { };

    constructor(opts: LootOptions) {
        this.player = opts.player;
        const goldSink = opts.gold;
        const matSink = opts.mats;
        if (!goldSink || !matSink) throw new Error("Loot：需要 gold 和 mats");
        this.goldSink = goldSink;
        this.matSink = matSink;
        this.itemSink = opts.items || null;
        this.allocUid = opts.allocUid || null;
        this.playerLevel = opts.playerLevel || null;
        this.ground = opts.ground || groundY;
        this.cap = opts.cap || (() => capsFor(quality.tier).lootBeams);
        const view = opts.view;
        this.pool = new Pool<LootEntity>({
            create: () => ({
                visual: view.create(), kind: "gold", id: "", count: 0, item: null, keep: false, blocked: false,
                phase: Phase.Pop, age: 0, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, x: 0, y: 0, z: 0, speed: 0, spin: 0,
            }),
            reset: e => { e.visual.setVisible(false); e.item = null; },
        });
        if (!opts.noEvents) {
            events.on("monsterKilled", this, e => {
                let keyA: number;
                if (e.id !== undefined) keyA = e.id;
                else {
                    if (!this.warnedNoId) {
                        this.warnedNoId = true;
                        console.log("[Loot] monsterKilled 没有 id 字段，掉落种子改用死亡位置 + 击杀序号");
                    }
                    keyA = this.posKey(e.pos);
                }
                this.drop(e.kind, e.level !== undefined ? e.level : STAGE1_MONSTER_LEVEL, e.elite === true,
                    e.pos.x, e.pos.z, keyA);
            });
            this.unregister = registerReadout("掉落物", () =>
                `${this.live.length}/${this.cap()} 池 ${this.pool.stats()} 拾取 ${this.pickups} 防脸黑 ${this._pity}`);
        }
    }

    /** 场上掉落物数量 */
    get count(): number { return this.live.length; }

    /** 防脸黑计数器：连续多少次精英掉落没出紫装 */
    get pity(): number { return this._pity; }

    /**
     * 生成一只怪物的掉落（monsterKilled 的处理，测试也直接调用）。
     * keyA 是怪物唯一编号（或位置键）；击杀序号由内部递增。返回本次生成的掉落物数量
     */
    drop(kind: string, level: number, elite: boolean, x: number, z: number, keyA: number): number {
        const keyB = this.killCount++;
        const ctx = this.ctx;
        ctx.playerLevel = this.playerLevel ? this.playerLevel() : level;
        ctx.pity = this._pity;
        const r = rollDrop(kind, level, elite, keyA, keyB, SEED + LOOT_SALT, this.roll, ctx);
        // 没有装备接收方时计数器不变（装备部分在 dropResult 里丢弃）
        if (this.itemSink) this._pity = r.pity;
        return this.dropResult(r, x, z);
    }

    /**
     * 按已经掷好的结果生成掉落物（批次 B 接线，计划修订 #99：首领的掉落由 BossController 用自己的来源和种子掷骰）。
     * 不改防脸黑计数器、不改击杀序号。返回生成的掉落物数量
     */
    dropResult(r: Readonly<DropResult>, x: number, z: number): number {
        let gold = r.gold;
        // 没有装备接收方：装备部分丢弃（等级差换来的金币也去掉，和"不掉装备"一致）
        if (!this.itemSink) gold -= r.convertedGold;
        let n = 0;
        if (gold > 0) { this.spawn("gold", GOLD_ID, gold, null, x, z); n++; }
        for (let i = 0; i < r.matCount; i++) { this.spawn("mat", r.mats[i].id, r.mats[i].count, null, x, z); n++; }
        if (this.itemSink) {
            for (let i = 0; i < r.itemCount; i++) {
                const d = r.items[i];
                const uid = this.allocUid ? this.allocUid() : PENDING_UID;
                const item = generateItem(new SeededRng(SEED + ITEM_GEN_SALT, d.seed), { uid, level: d.level, quality: d.quality });
                this.spawn("item", item.templateId, 1, item, x, z);
                n++;
            }
        }
        return n;
    }

    /** 每帧调用，dt 用玩法 dt（gdt） */
    update(dt: number) {
        const p = this.player.pos;
        this.sinceFullHint += dt;
        this.sinceMatHint += dt;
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
                const d2 = dx * dx + dz * dz;
                if (e.kind === "item") {
                    // 装备：走到 1.5 米内才拾取，不吸附
                    if (d2 <= EQUIP_PICKUP_RADIUS * EQUIP_PICKUP_RADIUS) {
                        if (this.collect(e)) { this.remove(i); continue; }
                        this.notifyFull(e);
                    } else e.blocked = false;
                } else if (d2 <= PICKUP_RADIUS * PICKUP_RADIUS) {
                    e.phase = Phase.Magnet;
                    e.speed = MAGNET_SPEED0;
                }
                if (e.phase === Phase.Ground && !e.keep && e.age >= LOOT_LIFETIME) {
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
            // 消失前闪烁（只在地上待拾取、会消失的掉落物）
            const left = LOOT_LIFETIME - e.age;
            const visible = e.phase !== Phase.Ground || e.keep || left > LOOT_BLINK_TIME || Math.floor(left * BLINK_RATE) % 2 === 0;
            e.visual.setVisible(visible);
            e.visual.place(e.x, e.y, e.z, e.spin);
        }
    }

    /** 立即拾取场上全部掉落物（例如切场景前；DEBUG）。背包满时装备留在地上，返回留下的件数 */
    collectAll(): number {
        for (let i = this.live.length - 1; i >= 0; i--) {
            if (this.collect(this.live[i])) this.remove(i);
        }
        return this.live.length;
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

    // ── 存档（Persistent） ──

    serialize(): LootSave {
        return { pity: this._pity, kills: this.killCount };
    }

    /**
     * 读档。undefined（新存档）或坏数据时计数器为 0。击杀序号同样处理：没有字段（旧存档）、负数、NaN、非数字按 0，
     * 小数向下取整（和 pity 一样用 validPity）。按 0 处理时最坏只是重复上次运行早期的种子，不会出错
     */
    deserialize(data: LootSave | undefined): void {
        const ok = !!data && typeof data === "object";
        this._pity = ok ? validPity(data!.pity) : 0;
        this.killCount = ok ? validPity(data!.kills) : 0;
    }

    // ── 内部 ──

    /** 在 (x, z) 生成一个掉落物，弹向附近随机一点 */
    private spawn(kind: LootKind, id: string, count: number, item: ItemInstance | null, x: number, z: number) {
        // 同屏上限：最老的直接入账（#55）；入不了背包的装备跳过，留在地上。
        // 剩下的全是入不了背包的装备时，最老的紫装以下装备提前消失（等于提前到 60 秒），紫装及以上保留。
        // 所以场上的掉落物数量 ≤ 同屏上限 + 紫装及以上的件数（2.3 复核后规划者定）
        let k = 0;
        while (this.live.length >= this.cap() && k < this.live.length) {
            if (this.collect(this.live[k])) this.remove(k);
            else k++;
        }
        for (let j = 0; this.live.length >= this.cap() && j < this.live.length;) {
            if (!this.live[j].keep) this.remove(j);
            else j++;
        }
        const e = this.pool.get();
        e.kind = kind;
        e.id = id;
        e.count = count;
        e.item = item;
        e.keep = item !== null && qualityRank(item.quality) >= qualityRank(LOOT_KEEP_QUALITY);
        e.blocked = false;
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
        e.visual.setKind(kind, item ? item.quality : null);
        e.visual.setVisible(true);
        e.visual.place(e.x, e.y, e.z, e.spin);
        this.live.push(e);
    }

    /** 记账并通知。装备进背包失败（背包满）返回 false，什么都不改 */
    private collect(e: LootEntity): boolean {
        if (e.kind === "item") {
            if (!e.item || !this.itemSink || !this.itemSink.addItem(e.item)) return false;
        } else if (e.kind === "gold") this.goldSink.addGold(e.count);
        else {
            // Inventory.addMaterial 返回丢弃的数量（素材袋每种上限 999）：提示按实际入账的数量
            const dropped = Math.max(0, Math.min(e.count, this.matSink.addMaterial(e.id, e.count) || 0));
            this.pickups++;
            // 节流间隔和背包满相同（FULL_HINT_INTERVAL），各自计时；素材满时一直捡不会刷屏
            if (dropped > 0 && this.onMaterialFull && this.sinceMatHint >= FULL_HINT_INTERVAL) {
                this.sinceMatHint = 0;
                this.onMaterialFull(e.id, dropped);
            }
            const got = e.count - dropped;
            if (got > 0 && this.onPickup) this.onPickup(e.id, got, LOOT_SOURCE);
            return true;
        }
        this.pickups++;
        if (this.onPickup) {
            if (e.item) this.onPickup(e.id, e.count, LOOT_SOURCE, e.item);
            else this.onPickup(e.id, e.count, LOOT_SOURCE);
        }
        return true;
    }

    /** 装备拾不起来（背包满）：每件进入范围时提示一次，全局按 FULL_HINT_INTERVAL 节流 */
    private notifyFull(e: LootEntity) {
        if (e.blocked) return;
        e.blocked = true;
        if (this.sinceFullHint < FULL_HINT_INTERVAL) return;
        this.sinceFullHint = 0;
        if (this.onInventoryFull && e.item) this.onInventoryFull(e.item);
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

/** "#RRGGBB" → [0,1] 的 RGB；格式不对时返回白色 */
export function hexRgb(hex: string): RGB {
    const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
    if (!m) return [1, 1, 1];
    const v = parseInt(m[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
// ───────────────────────── 显示（Laya） ─────────────────────────

/** 光柱半径（米） */
const BEAM_RADIUS = 0.12;
/** 光柱高度（米） */
const BEAM_HEIGHT = 2.6;
/** 装备光柱的高度倍数：装备比金币、素材醒目（2.3 定） */
const EQUIP_BEAM_SCALE = 1.5;
/** 光柱的透明度（加色混合，越小越淡） */
const BEAM_ALPHA = 0.45;
/** 掉落物本体：金币是扁圆柱，素材是小方块，装备是竖放的长方块（米） */
const COIN_RADIUS = 0.22;
const COIN_THICK = 0.06;
const MAT_SIZE = 0.3;
const EQUIP_SIZE: readonly [number, number, number] = [0.18, 0.5, 0.18];
/** 本体离地高度（米） */
const ITEM_Y = 0.25;
/** 圆柱的分段数 */
const CYL_SLICES = 10;
/** 光柱颜色：金币金色、素材白色（1.6），装备按品质色（data/Items 的 QUALITIES[*].color，设计 16 §7、设计 22 §2.4） */
const GOLD_BEAM: RGB = [1, 0.78, 0.25];
const MAT_BEAM: RGB = [1, 1, 1];
/** 本体颜色 */
const GOLD_ITEM: RGB = [1, 0.8, 0.2];
const MAT_ITEM: RGB = [0.85, 0.82, 0.75];

/**
 * 光柱显示：每个掉落物 = 竖直的加色半透明圆柱（光柱）+ 小本体（金币扁圆柱 / 素材方块 / 装备长方块）。
 * 网格和材质全部共享（金币、素材各 2 个材质，每个品质 2 个材质；4 个网格），同种掉落物可以合批。
 * 没有复用 world/Projectiles 的 ParticlePool：它的光团颜色固定是暖金色，素材的白色光柱做不出来，
 * 而且不能改那个文件；光柱用一个静态网格比持续发粒子省（设计 23 的粒子预算也留给战斗）。
 */
export class LootBeams implements LootView {
    private beamMesh: Laya.Mesh;
    private coinMesh: Laya.Mesh;
    private matMesh: Laya.Mesh;
    private equipMesh: Laya.Mesh;
    private beamMat: { gold: Laya.Material; mat: Laya.Material };
    private itemMat: { gold: Laya.Material; mat: Laya.Material };
    /** 每个品质的光柱和本体材质 */
    private qBeam = {} as Record<Quality, Laya.Material>;
    private qItem = {} as Record<Quality, Laya.Material>;

    constructor(private scene: Laya.Scene3D) {
        this.beamMesh = Laya.PrimitiveMesh.createCylinder(BEAM_RADIUS, BEAM_HEIGHT, CYL_SLICES);
        this.coinMesh = Laya.PrimitiveMesh.createCylinder(COIN_RADIUS, COIN_THICK, CYL_SLICES);
        this.matMesh = Laya.PrimitiveMesh.createBox(MAT_SIZE, MAT_SIZE, MAT_SIZE);
        this.equipMesh = Laya.PrimitiveMesh.createBox(EQUIP_SIZE[0], EQUIP_SIZE[1], EQUIP_SIZE[2]);
        for (const m of [this.beamMesh, this.coinMesh, this.matMesh, this.equipMesh]) m.lock = true;
        const add = Laya.MaterialRenderMode.RENDERMODE_ADDTIVE, opaque = Laya.MaterialRenderMode.RENDERMODE_OPAQUE;
        this.beamMat = { gold: unlit(GOLD_BEAM, BEAM_ALPHA, add), mat: unlit(MAT_BEAM, BEAM_ALPHA, add) };
        this.itemMat = { gold: unlit(GOLD_ITEM, 1, opaque), mat: unlit(MAT_ITEM, 1, opaque) };
        for (const q of QUALITY_ORDER) {
            const c = hexRgb(QUALITIES[q].color);
            this.qBeam[q] = unlit(c, BEAM_ALPHA, add);
            this.qItem[q] = unlit(c, 1, opaque);
        }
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
        const scale = new Laya.Vector3(1, 1, 1);
        const self = this;
        return {
            setKind(kind: LootKind, q: Quality | null) {
                const equip = kind === "item" && q !== null;
                beam.meshRenderer.sharedMaterial = equip ? self.qBeam[q] : kind === "gold" ? self.beamMat.gold : self.beamMat.mat;
                item.meshRenderer.sharedMaterial = equip ? self.qItem[q] : kind === "gold" ? self.itemMat.gold : self.itemMat.mat;
                item.meshFilter.sharedMesh = equip ? self.equipMesh : kind === "gold" ? self.coinMesh : self.matMesh;
                // 金币立起来转（像硬币），素材、装备平放转
                item.transform.localRotationEulerX = kind === "gold" ? 90 : 0;
                // 装备的光柱更高
                const s = equip ? EQUIP_BEAM_SCALE : 1;
                scale.setValue(1, s, 1);
                beam.transform.localScale = scale;
                beam.transform.localPositionY = BEAM_HEIGHT * s / 2;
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
        for (const m of [this.beamMesh, this.coinMesh, this.matMesh, this.equipMesh]) { m.lock = false; m.destroy(); }
        const mats: Laya.Material[] = [this.beamMat.gold, this.beamMat.mat, this.itemMat.gold, this.itemMat.mat];
        for (const q of QUALITY_ORDER) mats.push(this.qBeam[q], this.qItem[q]);
        for (const m of mats) { m.lock = false; m.destroy(); }
    }
}

function unlit(c: RGB, a: number, mode: Laya.MaterialRenderMode): Laya.Material {
    const m = new Laya.UnlitMaterial();
    m.albedoColor = new Laya.Color(c[0], c[1], c[2], a);
    m.materialRenderMode = mode;
    m.lock = true;
    return m;
}
