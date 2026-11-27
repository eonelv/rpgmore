/**
 * 钱包：金币（任务 1.6；2.2 起素材计数迁到 Inventory 的素材袋，计划修订 #74 ③、#84）。
 *
 * - 实现 core/Save 的 Persistent，saveKey "wallet"，存 { gold }。v1 存档的 wallet.mats 由 core/Save 的 migrations[1] 搬到 inventory.mats。
 * - 过渡期（2.2 → 规划者接线）：addMaterial、materialCount 保留但已废弃。构造时注入 MaterialSink（Inventory）后转发给它，
 *   存档只有 { gold }；没有注入时行为和 1.6 完全一样（钱包自己计数，存档带 mats）。规划者把 Loot 接到 Inventory 后删掉这两个方法和 materialKinds。
 * - 金币是非负整数。读档时负数、NaN、非数字、缺字段都退回 0；小数向下取整。
 * - loseGoldPercent 给 1.7（死亡掉 10% 金币，设计 02 §8）用：比例由调用方从 data/ 传入，返回实际扣掉的数量，
 *   遗落标记里存这个数，拾回时 addGold。
 *
 * 不发事件、不依赖 Laya（纯逻辑，tools/test 能直接测）。
 */
import { Persistent } from "../../core/Save";

/** 存档数据 */
export interface WalletSave {
    gold: number;
    /** 素材 id → 数量。只有没注入 sink 的旧用法（过渡期）才写；v2 正式存档没有这个字段 */
    mats?: Record<string, number>;
}

/** 过渡期的素材转发目标（Inventory 满足它；只 import 结构，不依赖 Inventory 的类） */
export interface WalletMaterialSink {
    /** 返回丢弃的数量 */
    addMaterial(id: string, n: number): number;
    materialCount(id: string): number;
    readonly materialKinds: number;
}

/** 合法的非负整数；否则返回 0 */
function count(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export class Wallet implements Persistent<WalletSave> {
    readonly saveKey = "wallet";
    private _gold = 0;
    /** 没有注入 sink 时的素材计数（过渡期，和 1.6 一样存档） */
    private mats: Record<string, number> = {};

    /** @param sink 素材转发目标（Inventory）。不给时素材记在钱包里（1.6 的行为） */
    constructor(private readonly sink: WalletMaterialSink | null = null) { }

    /** 当前金币 */
    get gold(): number { return this._gold; }

    /** 加金币。非正数和非数字忽略，小数向下取整；返回加后的金币 */
    addGold(n: number): number {
        this._gold += count(n);
        return this._gold;
    }

    /** 花金币。不足（或 n 非法）时不扣，返回 false */
    spendGold(n: number): boolean {
        if (!(typeof n === "number" && isFinite(n) && n >= 0)) return false;
        const c = Math.ceil(n);
        if (c > this._gold) return false;
        this._gold -= c;
        return true;
    }

    /**
     * 按比例扣金币（1.7 死亡惩罚用，例如 0.1）。扣掉 floor(金币 × p)，p 截到 0~1；返回实际扣掉的数量
     */
    loseGoldPercent(p: number): number {
        const r = typeof p === "number" && isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
        const lost = Math.floor(this._gold * r);
        this._gold -= lost;
        return lost;
    }

    /**
     * 加素材。数量非正或 id 为空时忽略；返回加后的数量。
     * @deprecated 2.2 起素材在 Inventory（MaterialSink.addMaterial，返回值是丢弃数）。接线后删除
     */
    addMaterial(id: string, n: number): number {
        if (this.sink) {
            if (!id) return 0;
            this.sink.addMaterial(id, n);
            return this.sink.materialCount(id);
        }
        const c = count(n);
        if (!id) return 0;
        if (c > 0) this.mats[id] = (this.mats[id] || 0) + c;
        return this.mats[id] || 0;
    }

    /**
     * 某种素材的数量。
     * @deprecated 改用 Inventory.materialCount。接线后删除
     */
    materialCount(id: string): number {
        if (this.sink) return this.sink.materialCount(id);
        return Object.prototype.hasOwnProperty.call(this.mats, id) ? this.mats[id] : 0;
    }

    /**
     * 素材种类数（DEBUG 读数用）。
     * @deprecated 改用 Inventory.materialKinds。接线后删除
     */
    get materialKinds(): number {
        if (this.sink) return this.sink.materialKinds;
        return Object.keys(this.mats).length;
    }

    serialize(): WalletSave {
        if (this.sink) return { gold: this._gold };
        const mats: Record<string, number> = {};
        for (const k of Object.keys(this.mats)) mats[k] = this.mats[k];
        return { gold: this._gold, mats };
    }

    /**
     * 读档。undefined 或字段异常时金币退回 0。
     * 注入了 sink 时忽略存档里的 mats（v2 存档没有，素材由 Inventory 读）；没注入时按 1.6 读 mats，单个数量异常只丢掉那一项
     */
    deserialize(data: WalletSave | undefined): void {
        this._gold = 0;
        this.mats = {};
        if (!data || typeof data !== "object") return;
        this._gold = count(data.gold);
        if (this.sink) return;
        const m = data.mats;
        if (!m || typeof m !== "object" || Array.isArray(m)) return;
        for (const k of Object.keys(m)) {
            const c = count(m[k]);
            if (k && c > 0) this.mats[k] = c;
        }
    }
}
