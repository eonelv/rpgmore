/**
 * 制作（任务 4.6；设计 10 §4.1、§4.2，设计 13 §3 工坊等级，设计 03 §3 品质）。
 *
 * - check(id) 只检查不扣；craft(id) 检查通过后一次性扣金币和素材并产出。检查顺序：配方存在 → 制作台等级 → 素材 → 金币 →
 *   产出放得下（装备要背包有空格，消耗品不能超过 999）。任何一条不满足都返回结果码，什么都不扣。
 * - 制作台等级由组装根注入 stationLevel(station)：工坊、营火用 home.level(id)，药炉阶段 4 没有（返回 0）。
 *   要求"站在制作台旁边"也由这个回调决定（不在旁边就返回 0），Crafting 不管位置。
 * - 素材只从背包的素材袋扣（设计 10 没写可以用家园仓库）。"任意鱼"按素材表顺序从非稀有的鱼里扣。
 * - 装备：generateItem(new SeededRng(seed, 第几次制作装备), { uid, level, quality, templateId })。
 *   seed 默认 SEED + CRAFT_SALT；序号 equipCrafts 随存档保存，所以读档后同样的操作得到同样的装备，同一个存档里每次制作结果不同。
 *   等级 = min(主角等级, 配方的 maxLevel)，至少 1。装备先生成（uid 由背包分配），再扣东西、放进背包。
 * - 消耗品（料理、药水）：存在这里自己的袋子里（每种上限 999），不进素材袋：素材袋的界面只列 data/Materials 的素材。
 *   效果（回血、增益）阶段 4 还没有，见 docs/进度/4.6.md。
 * - 存档（Persistent，saveKey "crafting"）：消耗品数量、装备制作序号。读档不调回调。
 *
 * 纯逻辑，不依赖 Laya；不发事件（onCrafted 由组装根转成事件）。只 import core、data、world/WorldConfig（种子）和同目录的 Item、ItemGen。
 */
import type { Persistent } from "../../core/Save";
import { SeededRng } from "../../core/Rng";
import { ITEM_LEVEL_MIN, MATERIAL_STACK_MAX } from "../../data/Items";
import {
    CRAFT_SALT, CraftResult, CraftStation, RecipeDef, RecipeMat, anyMatIds, consumableDef, recipe,
} from "../../data/Recipes";
import { SEED } from "../../world/WorldConfig";
import { ItemInstance } from "./Item";
import { generateItem } from "./ItemGen";

// ───────────────────────── 结构接口 ─────────────────────────

/** 背包（game/items/Inventory 满足） */
export interface CraftBag {
    readonly full: boolean;
    materialCount(id: string): number;
    spendMaterial(id: string, n: number): boolean;
    addItem(item: ItemInstance): boolean;
    allocUid(): number;
}

/** 钱包（game/items/Wallet 满足） */
export interface CraftWallet {
    readonly gold: number;
    spendGold(n: number): boolean;
}

export interface CraftingOptions {
    bag: CraftBag;
    wallet: CraftWallet;
    /** 制作台等级（游戏里 s => s === "furnace" ? 0 : home.level(s)）；0 = 没有或不在旁边 */
    stationLevel: (station: CraftStation) => number;
    /** 主角等级（装备的等级上限之一） */
    playerLevel: () => number;
    /** 装备随机的种子；不给时 SEED + CRAFT_SALT（测试可以换） */
    seed?: number;
}

export interface CraftingSave {
    v: number;
    /** 消耗品 id → 数量（只存 > 0 的） */
    items: Record<string, number>;
    /** 已经制作过的装备件数（下一次装备的随机流编号） */
    equipCrafts: number;
}

const FORMAT = 1;
/** 装备制作序号的上限（读档截断；随机流编号用整数） */
const EQUIP_CRAFTS_MAX = 2147483647;

function posInt(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

// ───────────────────────── 逻辑 ─────────────────────────

export class Crafting implements Persistent<CraftingSave> {
    readonly saveKey = "crafting";

    /** 制作成功之后（东西已扣、已产出）。item = 做出的装备（消耗品为 null）。组装根出提示、请求保存 */
    onCrafted: ((recipeId: string, item: ItemInstance | null) => void) | null = null;

    private items: Record<string, number> = {};
    private _equipCrafts = 0;
    private readonly seed: number;

    constructor(private readonly opts: CraftingOptions) {
        this.seed = opts.seed !== undefined ? opts.seed : SEED + CRAFT_SALT;
    }

    /** 已经制作过的装备件数 */
    get equipCrafts(): number { return this._equipCrafts; }

    /** 某种消耗品的数量 */
    consumableCount(id: string): number {
        return Object.prototype.hasOwnProperty.call(this.items, id) ? this.items[id] : 0;
    }

    /** 某项素材消耗现在背包里有多少（"任意鱼"是全部非稀有鱼之和） */
    have(matId: string): number {
        const ids = anyMatIds(matId);
        if (!ids) return this.opts.bag.materialCount(matId);
        let n = 0;
        for (const id of ids) n += this.opts.bag.materialCount(id);
        return n;
    }

    /** 制作台现在的等级 */
    stationLevel(station: CraftStation): number {
        const n = this.opts.stationLevel(station);
        return typeof n === "number" && isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    /** 能不能做（不扣任何东西） */
    check(id: string): CraftResult {
        const def = recipe(id);
        if (!def) return "unknown";
        if (this.stationLevel(def.station) < def.stationLevel) return "station";
        for (const m of def.mats) if (this.have(m.id) < m.count) return "noMats";
        if (this.opts.wallet.gold < def.gold) return "noGold";
        const o = def.output;
        if (o.kind === "equip") { if (this.opts.bag.full) return "bagFull"; }
        else if (!consumableDef(o.id)) return "unknown";
        else if (this.consumableCount(o.id) + o.count > MATERIAL_STACK_MAX) return "stackFull";
        return "ok";
    }

    /** 产出的装备等级：min(主角等级, 配方上限)，至少 1 */
    equipLevel(def: RecipeDef): number {
        if (def.output.kind !== "equip") return 0;
        const pl = Math.floor(this.opts.playerLevel());
        return Math.max(ITEM_LEVEL_MIN, Math.min(def.output.maxLevel, isFinite(pl) ? pl : ITEM_LEVEL_MIN));
    }

    /** 制作一次：检查通过后扣金币、素材，产出，调 onCrafted。返回结果码 */
    craft(id: string): CraftResult {
        const r = this.check(id);
        if (r !== "ok") return r;
        const def = recipe(id) as RecipeDef;
        const o = def.output;
        const bag = this.opts.bag;
        // 先生成（参数错误会在这里抛出，这时还什么都没扣）
        let item: ItemInstance | null = null;
        if (o.kind === "equip") {
            const rng = new SeededRng(this.seed, this._equipCrafts);
            item = generateItem(rng, { uid: bag.allocUid(), level: this.equipLevel(def), quality: o.quality, templateId: o.templateId });
        }
        if (!this.opts.wallet.spendGold(def.gold)) return "noGold";
        for (const m of def.mats) this.spend(m);
        if (item) {
            bag.addItem(item);   // check 已确认不满
            this._equipCrafts++;
        } else if (o.kind === "consumable") {
            this.items[o.id] = this.consumableCount(o.id) + o.count;
        }
        if (this.onCrafted) this.onCrafted(def.id, item);
        return "ok";
    }

    /** 扣一项素材（check 已确认够）。组合素材按素材表顺序扣 */
    private spend(m: RecipeMat) {
        const bag = this.opts.bag;
        const ids = anyMatIds(m.id);
        if (!ids) { bag.spendMaterial(m.id, m.count); return; }
        let left = m.count;
        for (const id of ids) {
            if (left <= 0) break;
            const take = Math.min(left, bag.materialCount(id));
            if (take > 0 && bag.spendMaterial(id, take)) left -= take;
        }
    }

    /** 直接给 n 个消耗品（GM 面板用，game/GmGrants）。不是正整数时不给；超过 MATERIAL_STACK_MAX 的部分丢弃 */
    give(id: string, n: number) {
        const c = posInt(n);
        if (!id || c <= 0) return;
        this.items[id] = Math.min(MATERIAL_STACK_MAX, this.consumableCount(id) + c);
    }

    /** 用掉 n 个消耗品（以后的喝药 / 吃料理用）。不够或 n 不是正整数时不扣，返回 false */
    useConsumable(id: string, n = 1): boolean {
        const c = posInt(n);
        if (c <= 0 || c !== n) return false;
        const have = this.consumableCount(id);
        if (c > have) return false;
        if (have - c > 0) this.items[id] = have - c;
        else delete this.items[id];
        return true;
    }

    // ── 存档 ──

    serialize(): CraftingSave {
        const items: Record<string, number> = {};
        for (const k of Object.keys(this.items).sort()) items[k] = this.items[k];
        return { v: FORMAT, items, equipCrafts: this._equipCrafts };
    }

    /** 读档。undefined 或格式不对：空袋子、序号 0。数量截到 999，坏项丢弃（不认识的消耗品 id 保留，以后的表可能有） */
    deserialize(data: CraftingSave | undefined): void {
        this.items = {};
        this._equipCrafts = 0;
        if (!data || typeof data !== "object" || data.v !== FORMAT) return;
        const m = data.items;
        if (m && typeof m === "object" && !Array.isArray(m)) {
            for (const id of Object.keys(m)) {
                const n = Math.min(MATERIAL_STACK_MAX, posInt(m[id]));
                if (id && n > 0) this.items[id] = n;
            }
        }
        this._equipCrafts = Math.min(EQUIP_CRAFTS_MAX, posInt(data.equipCrafts));
    }

    /** DEBUG 读数 */
    describe(): string {
        const kinds = Object.keys(this.items).length;
        return `装备已制作 ${this._equipCrafts} 件 消耗品 ${kinds} 种`;
    }
}
