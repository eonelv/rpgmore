/**
 * 钱包：金币和素材计数（任务 1.6）。阶段 1 素材只计数，不进背包（背包在 2.2，届时素材计数迁到 Inventory）。
 *
 * - 实现 core/Save 的 Persistent，saveKey "wallet"，存 { gold, mats: { 素材 id: 数量 } }。
 * - 金币和素材数量都是非负整数。读档时负数、NaN、非数字、缺字段都退回 0 / 空；小数向下取整。
 * - loseGoldPercent 给 1.7（死亡掉 10% 金币，设计 02 §8）用：比例由调用方从 data/ 传入，返回实际扣掉的数量，
 *   遗落标记里存这个数，拾回时 addGold。
 *
 * 不发事件、不依赖 Laya（纯逻辑，tools/test 能直接测）。
 */
import { Persistent } from "../../core/Save";

/** 存档数据 */
export interface WalletSave {
    gold: number;
    /** 素材 id → 数量 */
    mats: Record<string, number>;
}

/** 合法的非负整数；否则返回 0 */
function count(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export class Wallet implements Persistent<WalletSave> {
    readonly saveKey = "wallet";
    private _gold = 0;
    /** 素材 id → 数量（只存数量 > 0 的） */
    private mats: Record<string, number> = {};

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

    /** 加素材。数量非正或 id 为空时忽略；返回加后的数量 */
    addMaterial(id: string, n: number): number {
        const c = count(n);
        if (!id) return 0;
        if (c > 0) this.mats[id] = (this.mats[id] || 0) + c;
        return this.mats[id] || 0;
    }

    /** 某种素材的数量 */
    materialCount(id: string): number {
        return Object.prototype.hasOwnProperty.call(this.mats, id) ? this.mats[id] : 0;
    }

    /** 素材种类数（DEBUG 读数用） */
    get materialKinds(): number {
        return Object.keys(this.mats).length;
    }

    serialize(): WalletSave {
        const mats: Record<string, number> = {};
        for (const k of Object.keys(this.mats)) mats[k] = this.mats[k];
        return { gold: this._gold, mats };
    }

    /** 读档。undefined 或字段异常时退回合法值（金币 0、没有素材），单个素材数量异常只丢掉那一项 */
    deserialize(data: WalletSave | undefined): void {
        this._gold = 0;
        this.mats = {};
        if (!data || typeof data !== "object") return;
        this._gold = count(data.gold);
        const m = data.mats;
        if (!m || typeof m !== "object" || Array.isArray(m)) return;
        for (const k of Object.keys(m)) {
            const c = count(m[k]);
            if (k && c > 0) this.mats[k] = c;
        }
    }
}
