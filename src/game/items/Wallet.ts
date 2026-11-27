/**
 * 钱包：金币（任务 1.6；2.2 起素材在 Inventory 的素材袋，计划修订 #74 ③、#84）。
 *
 * - 实现 core/Save 的 Persistent，saveKey "wallet"，存 { gold }。v1 存档的 wallet.mats 由 core/Save 的 migrations[1] 搬到 inventory.mats。
 * - 批次 B 接线时删掉了过渡期的素材方法（addMaterial、materialCount、materialKinds）：Loot 的素材直接交给 Inventory。
 * - 金币是非负整数。读档时负数、NaN、非数字、缺字段都退回 0；小数向下取整。v2 之前的存档里多出的 mats 字段忽略。
 * - loseGoldPercent 给 1.7（死亡掉 10% 金币，设计 02 §8）用：比例由调用方从 data/ 传入，返回实际扣掉的数量，
 *   遗落标记里存这个数，拾回时 addGold。
 *
 * 不发事件、不依赖 Laya（纯逻辑，tools/test 能直接测）。
 */
import { Persistent } from "../../core/Save";

/** 存档数据 */
export interface WalletSave {
    gold: number;
}

/** 合法的非负整数；否则返回 0 */
function count(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export class Wallet implements Persistent<WalletSave> {
    readonly saveKey = "wallet";
    private _gold = 0;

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

    serialize(): WalletSave {
        return { gold: this._gold };
    }

    /** 读档。undefined 或字段异常时金币退回 0 */
    deserialize(data: WalletSave | undefined): void {
        this._gold = 0;
        if (!data || typeof data !== "object") return;
        this._gold = count(data.gold);
    }
}
