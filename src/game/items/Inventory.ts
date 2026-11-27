/**
 * 背包、装备栏、素材袋（任务 2.2；设计 03 §2、设计 10 §5；计划修订 #74、#84）。
 *
 * - 装备格 BAG_CAPACITY（60）个，按获得先后排列，没有固定格位。素材袋独立，不占装备格，每种上限 MATERIAL_STACK_MAX（999），
 *   超出的部分丢弃，addMaterial 返回丢弃的数量（提示由调用方做）。
 * - 装备栏 4 格：弓、衣服、饰品 1、饰品 2（data/Items 的 SLOTS[*].equipSlots）。
 *   equip 是"交换"：从背包取出要装的那件，原来装着的那件放回它空出来的位置，所以背包满时也能换装；
 *   unequip 要占一个格子，背包满时拒绝。饰品必须指定槽（trinket1 / trinket2）；已装在另一个饰品槽的可以换槽（两槽互换）。
 * - 装上、卸下、换槽成功后调用 onEquipChanged(槽)；组装根把它转成事件，让 CombatRules、PlayerLife 重算属性。读档不调用（§3.1 第 12 条）。
 * - 唯一 id：nextUid 从 1 开始，allocUid() 取一个。addItem 收到 uid 不合法或和已有的重复的装备，重新分配 uid。
 *   读档时 nextUid = max(存档值, 现有最大 uid + 1)；uid 重复的装备给后面那件重新分配（2.1 的约定）。
 * - 结构接口 ItemSink、MaterialSink（计划修订 #84）：2.3 的 Loot 拾取装备、素材时只认这两个接口，不 import 本类。
 * - 存档：Persistent，saveKey "inventory"。新开局（存档里没有 inventory，或者是 v1 迁移来的、没有 starterGiven 标记）时
 *   送 1 级白装猎弓和布衣并直接装上（#74 ②）。坏数据修正或丢弃，说明放在 loadWarnings 里（控制台也会打出）。
 *
 * 纯逻辑，不依赖 Laya；不发事件。只 import core、data、world/WorldConfig（种子）和同目录的 Item、ItemGen。
 */
import { Persistent } from "../../core/Save";
import { SeededRng } from "../../core/Rng";
import { ITEM_LEVEL_MIN, ItemSlot, STARTER_TEMPLATES } from "../../data/Items";
import { SEED } from "../../world/WorldConfig";
import { ItemInstance, ItemSave, parseItem, serializeItem } from "./Item";
import { ITEM_GEN_SALT, generateItem } from "./ItemGen";

// ───────────────────────── 常量 ─────────────────────────
// 放在这里而不是 data/：本任务的写入范围不含 data/Items.ts，见进度/2.2.md 已知问题（建议规划者移到 data/Items.ts）

/** 装备格数量（格），设计 10 §5（家园扩到 120 在阶段 4） */
import { BAG_CAPACITY, MATERIAL_STACK_MAX } from "../../data/Items";
/** 每种素材的上限（个），设计 10 §5 */
export { BAG_CAPACITY, MATERIAL_STACK_MAX };
/** 开局白装的随机流编号（白装没有词条，不消耗随机数；给定流编号只为结果确定） */
const STARTER_STREAM = 0;

// ───────────────────────── 接口 ─────────────────────────

/** 接收装备（2.3 的 Loot 拾取装备时调用）。返回 false = 背包满，装备留在地上 */
export interface ItemSink {
    addItem(item: ItemInstance): boolean;
}

/** 接收素材（Loot 拾取、采集）。返回因超过每种上限而丢弃的数量（0 = 全部收下） */
export interface MaterialSink {
    addMaterial(id: string, n: number): number;
}

/** 装备栏的槽位 */
export type EquipSlot = "bow" | "armor" | "trinket1" | "trinket2";
/** 全部装备槽，按显示顺序 */
export const EQUIP_SLOTS: readonly EquipSlot[] = ["bow", "armor", "trinket1", "trinket2"];

/** 每个槽能装的部位 */
const SLOT_PART: Readonly<Record<EquipSlot, ItemSlot>> = { bow: "bow", armor: "armor", trinket1: "trinket", trinket2: "trinket" };

/** 存档数据 */
export interface InventorySave {
    /** 下一个要分配的 uid */
    nextUid: number;
    /** 背包里的装备（不含装备栏） */
    items: ItemSave[];
    /** 装备栏；空槽为 null */
    equipped: Record<EquipSlot, ItemSave | null>;
    /** 素材 id → 数量 */
    mats: Record<string, number>;
    /** 已经送过开局白装。v1 存档迁移来的数据没有这个字段，读档时补送 */
    starterGiven: boolean;
}

function isPosInt(v: unknown): v is number {
    return typeof v === "number" && isFinite(v) && v >= 1 && Math.floor(v) === v;
}

/** 合法的正整数数量；否则 0（小数向下取整） */
function count(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function emptyEquipped(): Record<EquipSlot, ItemInstance | null> {
    return { bow: null, armor: null, trinket1: null, trinket2: null };
}

// ───────────────────────── 逻辑 ─────────────────────────

export class Inventory implements Persistent<InventorySave>, ItemSink, MaterialSink {
    readonly saveKey = "inventory";
    /** 装备格数量 */
    readonly capacity = BAG_CAPACITY;

    /** 装备栏变化（装上、卸下、换槽）后调用，参数是变化的槽（换槽时调用两次）。组装根转成事件 */
    onEquipChanged: ((slot: EquipSlot) => void) | null = null;

    private bag: ItemInstance[] = [];
    private eq: Record<EquipSlot, ItemInstance | null> = emptyEquipped();
    /** 素材 id → 数量（只存数量 > 0 的） */
    private mats: Record<string, number> = {};
    private _nextUid = 1;
    private starterGiven = false;
    private _loadWarnings: string[] = [];

    // ── 查询 ──

    /** 背包里的装备（只读，按获得先后） */
    get items(): readonly ItemInstance[] { return this.bag; }
    /** 背包里的装备数 */
    get count(): number { return this.bag.length; }
    /** 背包满了（读坏档时可能超过容量，也算满） */
    get full(): boolean { return this.bag.length >= this.capacity; }
    /** 下一个要分配的 uid */
    get nextUid(): number { return this._nextUid; }
    /** 上一次读档的修正说明（没有为空数组） */
    get loadWarnings(): readonly string[] { return this._loadWarnings; }

    /** 某个槽装着的装备；空槽为 null */
    equippedIn(slot: EquipSlot): ItemInstance | null {
        return Object.prototype.hasOwnProperty.call(this.eq, slot) ? this.eq[slot] : null;
    }

    /** 身上所有装备（给 Stats.recalc），按 EQUIP_SLOTS 的顺序，不含空槽。返回新数组 */
    equippedItems(): ItemInstance[] {
        const out: ItemInstance[] = [];
        for (const s of EQUIP_SLOTS) if (this.eq[s]) out.push(this.eq[s]);
        return out;
    }

    /** 按 uid 找装备（背包或装备栏）；没有返回 null */
    find(uid: number): ItemInstance | null {
        const i = this.indexOf(uid);
        if (i >= 0) return this.bag[i];
        const s = this.slotOf(uid);
        return s ? this.eq[s] : null;
    }

    /** 装着这件装备的槽；不在装备栏返回 null */
    slotOf(uid: number): EquipSlot | null {
        for (const s of EQUIP_SLOTS) if (this.eq[s] && this.eq[s].uid === uid) return s;
        return null;
    }

    private indexOf(uid: number): number {
        for (let i = 0; i < this.bag.length; i++) if (this.bag[i].uid === uid) return i;
        return -1;
    }

    // ── 装备 ──

    /** 分配一个新 uid（生成装备前调用） */
    allocUid(): number {
        return this._nextUid++;
    }

    /**
     * 放进背包（ItemSink）。背包满返回 false，不改任何状态。
     * 存的是深拷贝；uid 不合法或已被占用时换成新 uid（拷贝上改，不改传入的对象），并把 nextUid 推到 uid 之后。
     */
    addItem(item: ItemInstance): boolean {
        if (!item || this.full) return false;
        const it = serializeItem(item);
        if (!isPosInt(it.uid) || this.find(it.uid)) it.uid = this.allocUid();
        else if (it.uid >= this._nextUid) this._nextUid = it.uid + 1;
        this.bag.push(it);
        return true;
    }

    /** 从背包移除并返回这件装备；不在背包（包括在装备栏上）返回 null */
    remove(uid: number): ItemInstance | null {
        const i = this.indexOf(uid);
        if (i < 0) return null;
        return this.bag.splice(i, 1)[0];
    }

    /**
     * 装上。弓、衣服可以不给槽；饰品必须给 trinket1 或 trinket2。
     * - 背包里的：取出，原来装着的那件放回空出来的位置（交换，不需要空格）。
     * - 已装在另一个饰品槽的：两个饰品槽互换。已经装在这个槽：不变，返回 true。
     * 找不到、部位和槽不符、饰品没给槽时返回 false，不改任何状态。
     */
    equip(uid: number, slot?: EquipSlot): boolean {
        const item = this.find(uid);
        if (!item) return false;
        let target: EquipSlot;
        if (slot === undefined) {
            if (item.slot === "trinket") return false;
            target = item.slot === "bow" ? "bow" : "armor";
        } else {
            if (!Object.prototype.hasOwnProperty.call(SLOT_PART, slot) || SLOT_PART[slot] !== item.slot) return false;
            target = slot;
        }
        const from = this.slotOf(uid);
        if (from === target) return true;
        const old = this.eq[target];
        if (from) {
            // 饰品换槽：两槽互换
            this.eq[from] = old;
            this.eq[target] = item;
            this.notify(from);
            this.notify(target);
            return true;
        }
        const i = this.indexOf(uid);
        if (old) this.bag[i] = old;
        else this.bag.splice(i, 1);
        this.eq[target] = item;
        this.notify(target);
        return true;
    }

    /** 卸下到背包末尾。空槽、背包满时返回 false */
    unequip(slot: EquipSlot): boolean {
        const item = this.equippedIn(slot);
        if (!item || this.full) return false;
        this.eq[slot] = null;
        this.bag.push(item);
        this.notify(slot);
        return true;
    }

    private notify(slot: EquipSlot) {
        if (this.onEquipChanged) this.onEquipChanged(slot);
    }

    // ── 素材 ──

    /**
     * 加素材（MaterialSink）。数量非正、id 为空时忽略，返回 0；超过 999 的部分丢弃，返回丢弃的数量。
     * 小数向下取整（和 Wallet 一致）
     */
    addMaterial(id: string, n: number): number {
        const c = count(n);
        if (!id || c <= 0) return 0;
        const have = this.materialCount(id);
        const room = Math.max(0, MATERIAL_STACK_MAX - have);
        const take = Math.min(room, c);
        if (take > 0) this.mats[id] = have + take;
        return c - take;
    }

    /** 某种素材的数量 */
    materialCount(id: string): number {
        return Object.prototype.hasOwnProperty.call(this.mats, id) ? this.mats[id] : 0;
    }

    /** 花素材。不足或 n 不是正整数时不扣，返回 false。扣到 0 时删掉这一项 */
    spendMaterial(id: string, n: number): boolean {
        if (!isPosInt(n)) return false;
        const have = this.materialCount(id);
        if (n > have) return false;
        if (have - n > 0) this.mats[id] = have - n;
        else delete this.mats[id];
        return true;
    }

    /** 素材种类数（DEBUG 读数用） */
    get materialKinds(): number {
        return Object.keys(this.mats).length;
    }

    // ── 存档 ──

    serialize(): InventorySave {
        const equipped = {} as Record<EquipSlot, ItemSave | null>;
        for (const s of EQUIP_SLOTS) equipped[s] = this.eq[s] ? serializeItem(this.eq[s]) : null;
        const mats: Record<string, number> = {};
        for (const k of Object.keys(this.mats)) mats[k] = this.mats[k];
        return { nextUid: this._nextUid, items: this.bag.map(serializeItem), equipped, mats, starterGiven: this.starterGiven };
    }

    /**
     * 读档。undefined = 新存档。坏数据的处理：
     * - 装备：parseItem 校验（坏的丢弃或修正）；uid 重复的给后面那件重新分配（先装备栏、后背包的顺序）；
     *   装备栏里部位和槽不符的放回背包。背包超过容量时全部保留（不丢玩家的东西），只是 full 为 true。
     * - nextUid：max(存档值, 最大 uid + 1)，存档值不是正整数时按 1。
     * - 素材：不是对象时清空；单项数量非法丢掉这项，超过 999 截到 999。
     * - 没有 starterGiven（新存档、v1 迁移来的存档）：送开局白装。
     */
    deserialize(data: InventorySave | undefined): void {
        this.bag = [];
        this.eq = emptyEquipped();
        this.mats = {};
        this._nextUid = 1;
        this.starterGiven = false;
        const warn: string[] = [];
        this._loadWarnings = warn;

        const d = (data && typeof data === "object" && !Array.isArray(data) ? data : {}) as Partial<Record<keyof InventorySave, unknown>>;
        if (data !== undefined && d !== data) warn.push("背包数据不是对象，按新存档处理");

        // 先解析，后分配 uid：nextUid 要看完全部装备的最大 uid
        const parse = (raw: unknown): ItemInstance | null => {
            const r = parseItem(raw);
            for (const w of r.warnings) warn.push(w);
            return r.item;
        };
        const eqParsed: [EquipSlot, ItemInstance][] = [];
        const rawEq = d.equipped && typeof d.equipped === "object" && !Array.isArray(d.equipped) ? d.equipped as Record<string, unknown> : null;
        if (d.equipped !== undefined && !rawEq) warn.push("装备栏数据不是对象，清空");
        if (rawEq) for (const s of EQUIP_SLOTS) {
            if (rawEq[s] === null || rawEq[s] === undefined) continue;
            const it = parse(rawEq[s]);
            if (it) eqParsed.push([s, it]);
        }
        const bagParsed: ItemInstance[] = [];
        if (d.items !== undefined && !Array.isArray(d.items)) warn.push("背包装备列表不是数组，清空");
        if (Array.isArray(d.items)) for (const raw of d.items) {
            const it = parse(raw);
            if (it) bagParsed.push(it);
        }

        let maxUid = 0;
        for (const [, it] of eqParsed) maxUid = Math.max(maxUid, it.uid);
        for (const it of bagParsed) maxUid = Math.max(maxUid, it.uid);
        const saved = isPosInt(d.nextUid) ? d.nextUid : 1;
        if (data !== undefined && d.nextUid !== undefined && !isPosInt(d.nextUid)) warn.push(`nextUid ${String(d.nextUid)} 不是正整数`);
        this._nextUid = Math.max(saved, maxUid + 1);
        if (saved < maxUid + 1 && d.nextUid !== undefined) warn.push(`nextUid ${saved} 不大于已有的最大 uid ${maxUid}，改为 ${this._nextUid}`);

        const used: Record<number, true> = {};
        const unique = (it: ItemInstance) => {
            if (used[it.uid]) {
                const old = it.uid;
                it.uid = this.allocUid();
                warn.push(`装备 uid ${old} 重复，改为 ${it.uid}`);
            }
            used[it.uid] = true;
        };
        for (const [s, it] of eqParsed) {
            unique(it);
            if (SLOT_PART[s] !== it.slot) {
                warn.push(`装备 ${it.uid}（${it.slot}）不能装在 ${s}，放回背包`);
                this.bag.push(it);
            } else this.eq[s] = it;
        }
        for (const it of bagParsed) {
            unique(it);
            this.bag.push(it);
        }
        if (this.bag.length > this.capacity) warn.push(`背包有 ${this.bag.length} 件，超过 ${this.capacity} 格，全部保留`);

        const m = d.mats;
        if (m !== undefined && (!m || typeof m !== "object" || Array.isArray(m))) warn.push("素材数据不是对象，清空");
        else if (m) {
            const mm = m as Record<string, unknown>;
            for (const k of Object.keys(mm)) {
                const c = count(mm[k]);
                if (!k || c <= 0) { warn.push(`素材 ${k} 的数量 ${String(mm[k])} 不合法，丢弃`); continue; }
                if (c > MATERIAL_STACK_MAX) warn.push(`素材 ${k} 的数量 ${c} 超过上限 ${MATERIAL_STACK_MAX}，截断`);
                this.mats[k] = Math.min(c, MATERIAL_STACK_MAX);
            }
        }

        if (d.starterGiven === true) this.starterGiven = true;
        else this.giveStarter();

        for (const w of warn) console.warn("[Inventory]", w);
    }

    /**
     * 送开局白装（#74 ②）：STARTER_TEMPLATES 每个模板一件 1 级白装，对应的槽空着就装上，否则放进背包（背包满就不送）。
     * 不调用 onEquipChanged（读档期间，§3.1 第 12 条：组装根读档后统一刷新）
     */
    private giveStarter() {
        const rng = new SeededRng(SEED + ITEM_GEN_SALT, STARTER_STREAM);
        for (const templateId of STARTER_TEMPLATES) {
            const it = generateItem(rng, { uid: this.allocUid(), level: ITEM_LEVEL_MIN, quality: "white", templateId });
            const slot: EquipSlot = it.slot === "bow" ? "bow" : it.slot === "armor" ? "armor" : !this.eq.trinket1 ? "trinket1" : "trinket2";
            if (!this.eq[slot]) this.eq[slot] = it;
            else if (!this.full) this.bag.push(it);
        }
        this.starterGiven = true;
    }
}
