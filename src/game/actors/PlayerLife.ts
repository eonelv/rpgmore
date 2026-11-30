/**
 * 主角的生存循环（任务 1.7；设计 02 §8 死亡、设计 01 §8 恢复、§10 死亡）：生命上限随等级、脱战回血、药瓶、死亡与复活、遗落标记。
 *
 * - 生命上限：注入的 stats().maxHp（2.2 起由组装根给 recalc(等级, 装备)）。refresh() 设上限，当前生命按比例变化（不补满）。
 *   升级时监听 levelUp 自动调用；装备变化和读档不发 levelUp，由组装根调用 refresh()（实现计划 §3.1 第 12 条、计划修订 #63）。
 * - 脱战回血：OUT_OF_COMBAT_DELAY（5 秒）内没有受到伤害（playerHurt）、也没有造成伤害（monsterHit / monsterKilled）后，
 *   每秒回 REGEN_PCT_PER_SEC（3%）生命上限。跨过 5 秒的那一帧只算 5 秒之后的部分。
 * - 药瓶：POTION_SLOTS（3）格，每格回 POTION_HEAL_PCT（40%）生命上限；空了、满血、死亡中不能喝。复活时补满；
 *   3.9b 起走到已激活的风铃石旁边也补满（refillPotions，由 game/explore/Waystones 调，计划修订 #66）。
 *   4.5：上限可以由注入的 potionBonus（家园药瓶架）加 1~2 格，不注入时固定 3 格。
 * - 死亡：Player.hurt 把生命扣到 0 时 Player 自己进入死亡状态（动作全部锁定），并照常 emit playerHurt；这里收到后：
 *   扣身上金币的 DEATH_GOLD_LOSS（10%）→ 在死亡位置记遗落标记 → 倒地 DEATH_DOWN_TIME 秒 → 在复活点复活（生命、灵息回满，药瓶补满）。
 *   复活点（3.9b）：respawnAt(死亡位置) 给的位置（离死亡位置最近的已激活风铃石旁边）；没有已激活的风铃石或没给 respawnAt 时出生点。
 * - 遗落标记：同时只有一个，再死一次时旧标记作废（理由见 docs/进度/1.7.md）；DEATH_MARKER_SECONDS（10 分钟）后消失；
 *   活着的主角走进 DEATH_MARKER_PICKUP_RADIUS（3 米，水平距离）内拾回金币，并通过 onItemGained 通知（source "deathMark"）。
 * - 存档（Persistent，saveKey "life"）：药瓶数、当前生命占上限的比例、遗落标记。倒地中保存时按"已复活"保存（生命满、药瓶满）：
 *   读档总是从出生点开始，这正是复活的位置；金币已经扣过、标记已经记下，不会重复惩罚。
 *
 * 时间：update 传玩法 dt（gdt = timeScale.scaled(dt)，实现计划 §3.1 第 11 条），回血、倒地、标记倒计时都用它。
 * 分层：纯逻辑，不依赖 Laya；主角、钱包、标记显示都只认结构接口，不 import Player、Wallet（计划修订 #28）。
 * 死亡、复活、拾回用回调字段通知，由组装根转成事件（playerDeath、itemGained，批次 C 接线）。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { Persistent } from "../../core/Save";
import { Vec2 } from "../../core/Types";
import { DEATH_GOLD_LOSS, DEATH_MARKER_PICKUP_RADIUS, DEATH_MARKER_SECONDS } from "../../data/Balance";
import { GOLD_ID } from "../../data/Drops";
import { DEATH_DOWN_TIME, OUT_OF_COMBAT_DELAY, POTION_HEAL_PCT, POTION_SLOTS, REGEN_PCT_PER_SEC } from "../../data/Player";
import type { StatsSource } from "../combat/Stats";

/** 拾回遗落金币时 itemGained 的 source */
export const DEATH_MARK_SOURCE = "deathMark";

// ───────────────────────── 接口 ─────────────────────────

/** 主角上这一层要用到的部分（game/actors/Player 满足它） */
export interface LifePlayer {
    /** 当前生命（点）。回血、喝药直接写它 */
    hp: number;
    /** 生命上限（点）。refresh 写它 */
    maxHp: number;
    /** 已死亡（Player.hurt 扣到 0 时变为 true，revive 后变回 false） */
    readonly dead: boolean;
    readonly pos: Vec2;
    /** 在 (x, z) 复活：生命、灵息回满，解除死亡状态 */
    revive(x: number, z: number): void;
}

/** 钱包上这一层要用到的部分（game/items/Wallet 满足它） */
export interface LifeWallet {
    addGold(n: number): number;
    /** 按比例扣金币，返回实际扣掉的数量 */
    loseGoldPercent(p: number): number;
}

/** 遗落标记的显示（游戏里是 DeathMarkerView，测试里可以给假的或不给） */
export interface MarkerView {
    /** 在 (x, z) 显示标记 */
    show(x: number, z: number): void;
    hide(): void;
    /** 每帧调用（只做表现：转动、闪烁）。left 是剩余秒数 */
    update(dt: number, left: number): void;
}

/** 遗落标记的状态（只读） */
export interface DeathMarkState {
    readonly x: number;
    readonly z: number;
    /** 能拾回的金币 */
    readonly gold: number;
    /** 剩余时间（玩法秒） */
    readonly left: number;
}

/** 存档数据 */
export interface LifeSave {
    /** 药瓶剩余格数 */
    potions: number;
    /** 当前生命占上限的比例（0~1]。存比例而不是点数：上限随等级变，读档后 refresh 按比例换算 */
    hp: number;
    /** 遗落标记；没有为 null */
    marker: { x: number; z: number; gold: number; left: number } | null;
}

export interface PlayerLifeOptions {
    player: LifePlayer;
    wallet: LifeWallet;
    /** 出生点（spawnWorldPoint()）：没有已激活的风铃石（respawnAt 返回 null 或没给）时在这里复活 */
    spawn: Vec2;
    /**
     * 复活点（3.9b，计划修订 #66）：按死亡位置 (x, z) 给复活位置，游戏里是 Waystones.respawnAt（最近的已激活风铃石旁边）；
     * 返回 null 或不给时用 spawn
     */
    respawnAt?: ((x: number, z: number) => Vec2 | null) | null;
    /** 主角当前属性（生命上限取它的 maxHp；组装根给 () => recalc(等级, 身上装备)，任务 2.2） */
    stats: StatsSource;
    /** 遗落标记的显示；不给时只有逻辑 */
    view?: MarkerView | null;
    /** 不监听 GameEvents、不注册 DEBUG 读数（测试时直接调用 onHurt / onDealtDamage / refresh） */
    noEvents?: boolean;
    /**
     * 药瓶上限的加成（4.5，家园药瓶架：game/home/Home 的 potionBonus，0/1/2）。上限 = POTION_SLOTS + 加成（负数、非法值按 0）。
     * 不给时上限固定 POTION_SLOTS（和 4.5 之前完全一样）
     */
    potionBonus?: (() => number) | null;
}

/** 有药瓶架加成注入时，读档先最多保留 POTION_SLOTS + 这么多格（家园药瓶架最多 +2），见 deserialize */
const POTION_BONUS_READ_MAX = 2;

/** 合法的有限数 */
function finite(v: unknown): v is number {
    return typeof v === "number" && isFinite(v);
}

// ───────────────────────── 逻辑 ─────────────────────────

export class PlayerLife implements Persistent<LifeSave> {
    readonly saveKey = "life";
    /** 药瓶上限（格）：POTION_SLOTS + 注入的药瓶架加成（4.5；不注入时就是 POTION_SLOTS） */
    get maxPotions(): number {
        const b = this.potionBonus ? this.potionBonus() : 0;
        return POTION_SLOTS + (finite(b) && b > 0 ? Math.floor(b) : 0);
    }

    /** 拾回遗落金币时调用：组装根在这里 emit itemGained { id, count, source } */
    onItemGained: ((id: string, count: number, source: string) => void) | null = null;
    /** 死亡的一瞬间调用（金币已扣、标记已记下）。x, z 是死亡位置；组装根可以在这里 emit playerDeath、停掉寻路和砍树 */
    onDeath: ((x: number, z: number, goldLost: number) => void) | null = null;
    /** 复活之后调用（已经在复活点、生命灵息回满）。组装根在这里取消寻路标记、预热复活点的块等 */
    onRevive: (() => void) | null = null;
    /** 喝药成功时调用（音效、提示） */
    onPotion: (() => void) | null = null;

    private player: LifePlayer;
    private wallet: LifeWallet;
    private spawn: Vec2;
    private respawnAt: ((x: number, z: number) => Vec2 | null) | null;
    /** 死亡位置（复活点按它选最近的风铃石） */
    private diedX = 0;
    private diedZ = 0;
    private stats: StatsSource;
    private view: MarkerView | null;
    private _potions = POTION_SLOTS;
    private potionBonus: (() => number) | null;
    /** 距离上一次受到或造成伤害过了多久（玩法秒）。开局视为已脱战 */
    private sinceCombat = OUT_OF_COMBAT_DELAY;
    /** 倒地剩余时间（秒）；< 0 = 没在倒地 */
    private downLeft = -1;
    /** 遗落标记（只有一个，预分配，用 active 表示有没有） */
    private mark = { active: false, x: 0, z: 0, gold: 0, left: 0 };
    private unregister: () => void = () => { };

    constructor(opts: PlayerLifeOptions) {
        this.player = opts.player;
        this.wallet = opts.wallet;
        this.spawn = { x: opts.spawn.x, z: opts.spawn.z };
        this.respawnAt = opts.respawnAt || null;
        this.stats = opts.stats;
        this.view = opts.view || null;
        this.potionBonus = opts.potionBonus || null;
        if (!opts.noEvents) {
            events.on("playerHurt", this, () => this.onHurt());
            events.on("monsterHit", this, () => this.onDealtDamage());
            events.on("monsterKilled", this, () => this.onDealtDamage());
            events.on("levelUp", this, e => this.refresh(e.level));
            this.unregister = registerReadout("生存", () => {
                const p = this.player, m = this.mark;
                return `生命 ${Math.ceil(p.hp)}/${p.maxHp} 药 ${this._potions}/${this.maxPotions}`
                    + ` 脱战 ${Math.min(this.sinceCombat, OUT_OF_COMBAT_DELAY).toFixed(1)}s`
                    + (this.downLeft >= 0 ? ` 倒地 ${this.downLeft.toFixed(1)}s` : "")
                    + (m.active ? ` 遗落 ${m.gold} 金 剩 ${Math.ceil(m.left)}s` : "");
            });
        }
    }

    /** 药瓶剩余格数（HUD 读，计划修订 #64 的 HudLifeView） */
    get potions(): number { return this.normPotions(); }
    /** 正在倒地（死亡后、复活前） */
    get downed(): boolean { return this.downLeft >= 0; }
    /** 脱战中（正在或可以自然回血） */
    get outOfCombat(): boolean { return this.sinceCombat >= OUT_OF_COMBAT_DELAY; }
    /** 遗落标记；没有时为 null */
    get marker(): DeathMarkState | null { return this.mark.active ? this.mark : null; }

    /**
     * 重设生命上限：上限 = stats().maxHp，当前生命按比例变化（例如 50% 血升级后还是 50%）。
     * 升级时自动调用；读档后、装备变化后由组装根调用。死亡中（生命 0）调用时仍是 0。
     * level 参数 2.2 起不再使用（等级由 stats 来源决定），保留只为不改调用方，接线时可以去掉
     */
    refresh(level?: number) {
        const p = this.player;
        const max = this.stats().maxHp;
        const ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
        p.maxHp = max;
        p.hp = Math.min(max, Math.max(0, ratio * max));
    }

    /** 主角受到伤害（playerHurt 的处理）：重置脱战计时；生命归零时开始死亡流程 */
    onHurt() {
        this.sinceCombat = 0;
        if (this.player.dead && this.downLeft < 0) this.die();
    }

    /** 主角造成了伤害（monsterHit / monsterKilled 的处理）：重置脱战计时 */
    onDealtDamage() {
        this.sinceCombat = 0;
    }

    /** F 键 / 手机药按钮：喝一格药，回 40% 生命上限。没有药、满血、死亡中返回 false（满血不喝，免得浪费） */
    drinkPotion(): boolean {
        const p = this.player;
        if (p.dead || this.downLeft >= 0 || this.normPotions() <= 0 || p.hp >= p.maxHp) return false;
        this._potions--;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * POTION_HEAL_PCT);
        if (this.onPotion) this.onPotion();
        return true;
    }

    /**
     * 补满药瓶（3.9b，计划修订 #66：在风铃石旁边补满；game/explore/Waystones 走进范围时调）。
     * 倒地中不补（复活时本来就补满）。返回补了几格
     */
    refillPotions(): number {
        if (this.player.dead || this.downLeft >= 0) return 0;
        const n = this.maxPotions - this._potions;
        this._potions = this.maxPotions;
        return n;
    }

    /** 每帧调用，dt = 玩法 dt（gdt） */
    update(dt: number) {
        if (!(dt > 0)) return;
        const p = this.player;
        // 遗落标记倒计时（倒地时也走）
        const m = this.mark;
        if (m.active) {
            m.left -= dt;
            if (m.left <= 0) this.clearMark();
            else if (this.view) this.view.update(dt, m.left);
        }
        // 倒地 → 复活
        if (this.downLeft >= 0) {
            this.downLeft -= dt;
            if (this.downLeft <= 0) this.revive();
            return;
        }
        if (p.dead) return;
        // 脱战回血
        this.sinceCombat += dt;
        const regenT = Math.min(dt, this.sinceCombat - OUT_OF_COMBAT_DELAY);
        if (regenT > 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * REGEN_PCT_PER_SEC * regenT);
        // 拾回遗落金币
        if (m.active) {
            const dx = p.pos.x - m.x, dz = p.pos.z - m.z;
            if (dx * dx + dz * dz <= DEATH_MARKER_PICKUP_RADIUS * DEATH_MARKER_PICKUP_RADIUS) {
                const gold = m.gold;
                this.clearMark();
                this.wallet.addGold(gold);
                if (this.onItemGained) this.onItemGained(GOLD_ID, gold, DEATH_MARK_SOURCE);
            }
        }
    }

    serialize(): LifeSave {
        const p = this.player, m = this.mark;
        const down = p.dead || this.downLeft >= 0;
        return {
            potions: down ? this.maxPotions : this.normPotions(),
            hp: down || !(p.maxHp > 0) ? 1 : Math.min(1, Math.max(0, p.hp / p.maxHp)),
            marker: m.active ? { x: m.x, z: m.z, gold: m.gold, left: m.left } : null,
        };
    }

    /**
     * 读档。undefined（新存档）或字段异常时退回默认：药瓶满、生命满、没有标记。
     * 生命按比例写回当前上限；之后组装根调用 refresh(等级) 换算到读档后的等级
     */
    deserialize(data: LifeSave | undefined): void {
        const p = this.player;
        this.downLeft = -1;
        this.sinceCombat = OUT_OF_COMBAT_DELAY;
        this._potions = this.maxPotions;
        this.clearMark();
        let ratio = 1;
        if (data && typeof data === "object") {
            const n = data.potions;
            // 注入了药瓶架加成时先按 POTION_SLOTS + POTION_BONUS_READ_MAX 截：存档系统按注册顺序恢复，家园可能在生存之后恢复，
            // 这时加成还是 0；多出的部分在下一次读 potions 时按当时的上限截掉（normPotions）。不注入时和 4.5 之前一样
            const cap = this.potionBonus ? POTION_SLOTS + POTION_BONUS_READ_MAX : this.maxPotions;
            if (finite(n) && n >= 0) this._potions = Math.min(cap, Math.floor(n));
            // 生命比例 0（或负数）不合法：活着的主角至少有一点血，读档总是从出生点活着开始
            if (finite(data.hp) && data.hp > 0) ratio = Math.min(1, data.hp);
            const m = data.marker;
            if (m && typeof m === "object" && finite(m.x) && finite(m.z) && finite(m.gold) && finite(m.left)
                && m.gold >= 1 && m.left > 0) {
                this.setMark(m.x, m.z, Math.floor(m.gold), Math.min(DEATH_MARKER_SECONDS, m.left));
            }
        }
        p.hp = p.maxHp * ratio;
    }

    destroy() {
        events.offAll(this);
        this.unregister();
        if (this.view) this.view.hide();
    }

    // ── 内部 ──

    /** 当前药瓶数截到上限（读档时加成可能还没恢复，见 deserialize） */
    private normPotions(): number {
        const max = this.maxPotions;
        if (this._potions > max) this._potions = max;
        return this._potions;
    }

    /** 死亡：扣金币、记标记（旧标记作废）、开始倒地 */
    private die() {
        const p = this.player;
        const x = p.pos.x, z = p.pos.z;
        const lost = this.wallet.loseGoldPercent(DEATH_GOLD_LOSS);
        this.clearMark();
        if (lost > 0) this.setMark(x, z, lost, DEATH_MARKER_SECONDS);
        this.downLeft = DEATH_DOWN_TIME;
        this.diedX = x;
        this.diedZ = z;
        if (this.onDeath) this.onDeath(x, z, lost);
    }

    /** 倒地结束：在复活点（离死亡位置最近的已激活风铃石，没有时出生点，3.9b）复活，药瓶补满 */
    private revive() {
        this.downLeft = -1;
        this.sinceCombat = OUT_OF_COMBAT_DELAY;
        this._potions = this.maxPotions;
        const at = this.respawnAt ? this.respawnAt(this.diedX, this.diedZ) : null;
        const p = at || this.spawn;
        this.player.revive(p.x, p.z);
        if (this.onRevive) this.onRevive();
    }

    private setMark(x: number, z: number, gold: number, left: number) {
        const m = this.mark;
        m.active = true; m.x = x; m.z = z; m.gold = gold; m.left = left;
        if (this.view) this.view.show(x, z);
    }

    private clearMark() {
        if (!this.mark.active) return;
        this.mark.active = false;
        if (this.view) this.view.hide();
    }
}
