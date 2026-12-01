/**
 * 经验与升级（设计 02 §6、§7）：获得经验、经验递减、溢出经验、连续升级、60 级封顶后转境界。
 *
 * - xp 是"当前等级里已经攻到的经验"（满级后是当前境界里的经验），升级时扣掉所需经验，剩下的是溢出。
 * - 经验全部是整数：击杀经验按递减算完后四舍五入（最少 1 点），gain() 和读档也会四舍五入，防止外部传进小数。
 * - 满 60 级后经验继续累积，每 REALM_XP 升 1 级境界，境界上限 MAX_REALM；到上限后经验不再增加。
 *   阶段 1 只累计境界，境界的攻击/生命加成（data/Balance 的 realmMul）由以后接入 Stats 的任务生效。
 * - 实现 core/Save 的 Persistent，saveKey "progression"，存 { level, xp, realm }。
 *
 * 不发事件（game/combat 不依赖 GameEvents 的具体事件）：gain() 返回升了几级，调用方（Game.ts 的接线）发 levelUp。
 * 纯逻辑，不依赖 Laya（实现计划 §3.4）。
 */
import { Persistent } from "../../core/Save";
import { ELITE_XP_MUL, MAX_LEVEL, MAX_REALM, REALM_XP, monsterXp, xpDecay, xpToNext } from "../../data/Balance";

/** 存档里的数据 */
export interface ProgressionSave {
    /** 等级 1~60 */
    level: number;
    /** 当前等级（或境界）里已有的经验 */
    xp: number;
    /** 境界 0~200（60 级以后才增长） */
    realm: number;
}

/** 一次获得经验的结果 */
export interface XpGainResult {
    /** 实际加上的经验（到境界上限时会少于传入值） */
    gained: number;
    /** 这次升了几级（连续升级时 > 1） */
    levelsGained: number;
    /** 这次升了几级境界 */
    realmsGained: number;
    /** 获得后的等级 */
    level: number;
    /** 获得后的境界 */
    realm: number;
}

/**
 * 击杀一只怪物给的经验（设计 02 §6.2）：普通怪 4 × 1.09^(L−1)，精英 ×5，再乘种类的 xpMul 和经验递减。
 * 经验递减按"玩家等级 − 怪物等级"算；满级后玩家等级就是 60，正好是设计 02 §7 的"按怪物等级和 60 比较"。
 * 区域首领、任务、探索经验的公式不同（升级所需 × 倍数），由各自的任务实现后调用 gain()。
 */
export function killXp(playerLevel: number, monsterLevel: number, xpMul: number = 1, elite: boolean = false): number {
    const tierMul = elite ? ELITE_XP_MUL : 1;
    const v = monsterXp(monsterLevel) * tierMul * xpMul * xpDecay(Math.min(playerLevel, MAX_LEVEL), monsterLevel);
    return v > 0 ? Math.max(1, Math.round(v)) : 0;
}

/** 当前这一级（或境界）需要的经验：60 级以前 xpToNext(L)，满级后固定 REALM_XP */
function needOf(level: number): number {
    return level < MAX_LEVEL ? xpToNext(level) : REALM_XP;
}

function isNum(v: unknown): v is number {
    return typeof v === "number" && isFinite(v);
}

/** 玩家的等级、经验和境界 */
export class Progression implements Persistent<ProgressionSave> {
    readonly saveKey = "progression";
    private _level = 1;
    private _xp = 0;
    private _realm = 0;

    get level(): number { return this._level; }
    /** 当前等级（或境界）里已有的经验 */
    get xp(): number { return this._xp; }
    get realm(): number { return this._realm; }
    /** 当前等级（或境界）升级所需经验；境界到上限时仍返回 REALM_XP，此时 xp 为 0，经验条按"已满级"另行显示（由 1.8 的 HUD 处理） */
    get xpNeeded(): number { return needOf(this._level); }
    /** 是否已经满级（60 级） */
    get maxed(): boolean { return this._level >= MAX_LEVEL; }

    /** 获得经验（已经算好递减的值，例如 killXp() 的结果），四舍五入成整数。负数和非数字当 0 */
    gain(amount: number): XpGainResult {
        const add = isNum(amount) && amount > 0 ? Math.round(amount) : 0;
        const before = { level: this._level, realm: this._realm, total: this._xp };
        let gained = add;
        if (this._level >= MAX_LEVEL && this._realm >= MAX_REALM) gained = 0;
        this._xp += gained;
        this.settle();
        // 境界到上限时 settle 会丢掉多余的经验，实际获得量按丢掉之后算
        if (this._realm >= MAX_REALM && before.realm < MAX_REALM) {
            gained = this.consumed(before.level, before.realm, before.total);
        }
        return {
            gained,
            levelsGained: this._level - before.level,
            realmsGained: this._realm - before.realm,
            level: this._level,
            realm: this._realm,
        };
    }

    /** 击杀怪物获得经验：killXp() + gain() */
    gainFromKill(monsterLevel: number, xpMul: number = 1, elite: boolean = false): XpGainResult {
        return this.gain(killXp(this._level, monsterLevel, xpMul, elite));
    }

    /** 直接设置等级（DEBUG 面板用，设计 02 §11），经验清零 */
    setLevel(level: number): void {
        this._level = Math.min(MAX_LEVEL, Math.max(1, Math.floor(isNum(level) ? level : 1)));
        this._xp = 0;
        if (this._level < MAX_LEVEL) this._realm = 0;
    }

    serialize(): ProgressionSave {
        return { level: this._level, xp: this._xp, realm: this._realm };
    }

    /** 读档。undefined 或字段异常时退回默认值；经验超过所需时按升级处理（不会丢经验） */
    deserialize(data: ProgressionSave | undefined): void {
        this._level = 1;
        this._xp = 0;
        this._realm = 0;
        if (!data) return;
        if (isNum(data.level)) this._level = Math.min(MAX_LEVEL, Math.max(1, Math.floor(data.level)));
        if (isNum(data.xp)) this._xp = Math.max(0, Math.round(data.xp));
        if (isNum(data.realm) && this._level >= MAX_LEVEL) this._realm = Math.min(MAX_REALM, Math.max(0, Math.floor(data.realm)));
        this.settle();
    }

    /** 把攒够的经验换成等级和境界，剩下的留作溢出；境界到上限时清掉多余经验 */
    private settle(): void {
        while (this._level < MAX_LEVEL && this._xp >= xpToNext(this._level)) {
            this._xp -= xpToNext(this._level);
            this._level++;
        }
        if (this._level < MAX_LEVEL) return;
        while (this._realm < MAX_REALM && this._xp >= REALM_XP) {
            this._xp -= REALM_XP;
            this._realm++;
        }
        if (this._realm >= MAX_REALM) this._xp = 0;
    }

    /** 从 (level, realm, xp) 到当前状态一共消耗了多少经验 */
    private consumed(level: number, realm: number, xp: number): number {
        let s = -xp;
        for (let l = level; l < this._level; l++) s += xpToNext(l);
        s += (this._realm - realm) * REALM_XP;
        return s + this._xp;
    }
}
