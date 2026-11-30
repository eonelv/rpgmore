/**
 * 家园（任务 4.5；设计 13 §2、§3、§7，设计 12 §5 回家传送，设计 07 §3 休息）。
 *
 * - 开放：主线第 1 章（data/Home 的 HOME_OPEN_QUEST = main1）完成时。做法是监听 questUpdated { questId: "main1", done: true }，
 *   没有改 data/Quests.ts 的奖励（任务奖励只有经验和物品两种回调，加"动作"要改 QuestManager）。
 *   读档后组装根调一次 syncOpen()：4.5 之前就打完第 1 章的存档也会开放（只开一次，调 onOpened）。
 * - 建筑等级：level(id)。家园没开放时全部为 0；开放时营火是 1 级（"开放即有"）。
 *   check(id) 只检查不扣，build(id) 检查后扣素材和金币、等级 +1，调 onBuilt(id, level)。
 * - 营火：rest(target) 跳到下一个清晨、正午、黄昏或午夜（GameClock.skipToNext），补满药瓶。
 *   另外主角走进营火 HOME_INTERACT_RANGE 内也补一次药（和风铃石一样，每次走进补一次）。
 * - 仓库：装备（容量按仓库等级 200/300/500）和素材（每种上限 999，不占格子）。装备按下标取出，按背包里的 uid 存入。
 * - 药瓶架：potionBonus（0/1/2），组装根注入 PlayerLife 的 potionBonus。
 * - 回家传送：requestTeleport()，读条 TELEPORT_CAST_SECONDS（2 秒，和风铃石相同）；读条中移动、受伤、进入战斗取消；
 *   完成后冷却 HOME_TELEPORT_COOLDOWN（180 秒，现实时间，用 update 的 realDt 计时），调 onTeleport(x, z)。
 *   casting / castProgress 和 ui/CastBar 的 CastSource 同形，可以直接给一个 CastBar 显示读条。
 * - 复活点：respawnAt(x, z, other) 在 other（最近的已激活风铃石落点）和家园落点里选离死亡位置近的那个。
 * - 交互：nearestBuilding(x, z) 给组装根排交互优先级（withHome：NPC 之后、风铃石之前）。
 * - 存档（Persistent，saveKey "home"）：开放、等级、仓库、回家冷却。读档不调任何回调、不发事件。
 *
 * 不依赖 Laya；跨 game 子目录只认结构接口（背包、钱包、时钟、装备的解析函数都由组装根注入）。
 */
import { registerReadout, registerToggle } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import type { RestTarget } from "../../core/GameClock";
import type { Vec2 } from "../../core/Types";
import {
    ANY_WOOD, HOME_BUILDINGS, HOME_INTERACT_RANGE, HOME_LANDING, HOME_OPEN_QUEST, HOME_POTION_BONUS, HOME_REST_OPTIONS,
    HOME_STORAGE_CAPACITY, HOME_TELEPORT_COOLDOWN, HOME_X, HOME_Z, HomeBuildResult, HomeBuildingDef, HomeBuildingId,
    HomeCost, HomeRestResult, HomeStoreResult, HomeTeleportBlock, homeBuilding, homeCostOf, inHomeArea,
} from "../../data/Home";
import { MATERIALS } from "../../data/Materials";
import { MATERIAL_STACK_MAX } from "../../data/Items";
import { TELEPORT_CAST_SECONDS, TELEPORT_MOVE_CANCEL } from "../../data/Explore";

// ───────────────────────── 结构接口 ─────────────────────────

/** 仓库里的一件装备：只要有 uid（实际是 game/items/Item 的 ItemInstance） */
export interface HomeItem {
    readonly uid: number;
}

/** 背包（game/items/Inventory 满足） */
export interface HomeBag<T extends HomeItem> {
    readonly items: readonly T[];
    readonly full: boolean;
    addItem(item: T): boolean;
    remove(uid: number): T | null;
    materialCount(id: string): number;
    spendMaterial(id: string, n: number): boolean;
    addMaterial(id: string, n: number): number;
}

/** 钱包（game/items/Wallet 满足） */
export interface HomeWallet {
    readonly gold: number;
    spendGold(n: number): boolean;
}

/** 游戏时钟（core/GameClock 满足） */
export interface HomeClock {
    skipToNext(target: RestTarget): number;
}

export interface HomeOptions<T extends HomeItem> {
    /** 主角位置（每帧读） */
    pos: Vec2;
    bag: HomeBag<T>;
    wallet: HomeWallet;
    clock: HomeClock;
    /** 补满药瓶（游戏里 () => life.refillPotions()） */
    refill?: (() => void) | null;
    /** 战斗中（游戏里 () => !life.outOfCombat） */
    inCombat: () => boolean;
    /** 倒地中（游戏里 () => player.dead || life.downed） */
    dead?: (() => boolean) | null;
    /** 打过这个首领（工坊 2 级、马厩 1 级的条件；游戏里 id => bosses.records.defeated(id)）。不给时按都没打过 */
    bossDefeated?: ((id: string) => boolean) | null;
    /** 读档用：把存档里的一件装备转回 T（游戏里 raw => parseItem(raw).item），坏数据返回 null */
    parseItem: (raw: unknown) => T | null;
    /** 存档用：装备 → 纯数据（游戏里 serializeItem） */
    saveItem: (item: T) => unknown;
    /** 不监听 GameEvents、不注册 DEBUG（测试直接调 onQuestUpdated / onHurt） */
    noEvents?: boolean;
}

export interface HomeSave {
    v: number;
    open: boolean;
    /** 建筑 id → 等级（只存 > 0 的；营火的"开放即有"不存也是 1） */
    levels: Record<string, number>;
    items: unknown[];
    mats: Record<string, number>;
    /** 回家冷却剩余（秒） */
    cooldown: number;
}

const FORMAT = 1;

function posInt(v: unknown): number {
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * 交互键优先级里插入家园建筑（纯函数）：对话开着、钓鱼中、靠近 NPC 时保持原结果；否则靠近家园建筑时返回 "home"。
 * 用法：withHome(interactPriority({...}), { dialogOpen, fishing, nearNpc, nearHome })。
 * 结果顺序：NPC > 家园建筑 > 风铃石 > 观天石 > 资源点 > 钓鱼 > 砍树（家园里没有风铃石和观天石，这样排只为确定）
 */
export function withHome<A extends string>(base: A, n: { dialogOpen: boolean; fishing?: boolean; nearNpc: boolean; nearHome: boolean }): A | "home" {
    if (n.dialogOpen || n.fishing || n.nearNpc || !n.nearHome) return base;
    return "home";
}

// ───────────────────────── 逻辑 ─────────────────────────

export class Home<T extends HomeItem = HomeItem> implements Persistent<HomeSave> {
    readonly saveKey = "home";

    /** 家园开放时（不含读档） */
    onOpened: (() => void) | null = null;
    /** 建成或升级之后（素材金币已扣）。组装根转成 homeBuilt { id, level } 事件、请求保存、药瓶架升级时补药 */
    onBuilt: ((id: HomeBuildingId, level: number) => void) | null = null;
    /** 休息之后（时间已跳、药已补）。组装根可以出提示、同步天气 */
    onRested: ((target: RestTarget, skipped: number) => void) | null = null;
    /** 回家读条开始 / 取消 / 完成 */
    onCastStart: (() => void) | null = null;
    onCastCancel: ((reason: HomeTeleportBlock) => void) | null = null;
    onTeleport: ((x: number, z: number) => void) | null = null;
    /** DEBUG 的"回家传送"被拒绝时（组装根出提示） */
    onTeleportBlocked: ((reason: HomeTeleportBlock, cooldownLeft: number) => void) | null = null;

    private _open = false;
    private levels = new Map<string, number>();
    /** 存档里有、表里没有的建筑等级（原样写回） */
    private unknownLevels: Record<string, number> = {};
    private stored: T[] = [];
    private storedMats: Record<string, number> = {};
    private cooldownLeft = 0;
    private castT = -1;
    private castX = 0;
    private castZ = 0;
    private inCampfire = false;
    private landing: Vec2 = { x: 0, z: 0 };
    private unregister: (() => void)[] = [];

    constructor(private opts: HomeOptions<T>) {
        if (!opts.noEvents) {
            events.on("questUpdated", this, e => this.onQuestUpdated(e.questId, e.done));
            events.on("playerHurt", this, () => this.onHurt());
            this.unregister.push(registerReadout("家园", () => this.describe()));
            this.unregister.push(registerToggle("家园：直接开放", () => this._open, v => { if (v) this.open(); }));
            this.unregister.push(registerToggle("家园：回家传送", () => this.casting >= 0, () => {
                const r = this.requestTeleport();
                if (r && this.onTeleportBlocked) this.onTeleportBlocked(r, this.cooldownLeft);
            }));
            this.unregister.push(registerToggle("家园：回家冷却清零", () => false, () => { this.cooldownLeft = 0; }));
        }
    }

    destroy() {
        events.offAll(this);
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }

    // ── 开放 ──

    get isOpen(): boolean { return this._open; }

    /** 开放家园（重复调用什么都不做）。返回这次是不是新开放 */
    open(): boolean {
        if (this._open) return false;
        this._open = true;
        if (this.onOpened) this.onOpened();
        return true;
    }

    /** questUpdated 的处理：main1 完成时开放 */
    onQuestUpdated(questId: string, done: boolean) {
        if (done && questId === HOME_OPEN_QUEST) this.open();
    }

    /** 读档后调用：开放任务已经完成而家园没开（4.5 之前的存档）时开放。返回这次是不是新开放 */
    syncOpen(questDone: boolean): boolean {
        return questDone ? this.open() : false;
    }

    // ── 建筑 ──

    /** 建筑等级；家园没开放、不认识的 id 为 0 */
    level(id: string): number {
        if (!this._open) return 0;
        const def = homeBuilding(id);
        if (!def) return 0;
        return Math.min(def.maxLevel, Math.max(def.startLevel, this.levels.get(id) ?? 0));
    }

    /** 下一级的消耗；已满级时为 null */
    nextCost(id: string): HomeCost | null {
        const def = homeBuilding(id);
        if (!def) return null;
        const lv = this.level(id);
        return lv >= def.maxLevel ? null : homeCostOf(def, lv + 1);
    }

    /** 某项素材消耗现在有多少（ANY_WOOD 是全部非稀有木材之和） */
    have(matId: string): number {
        if (matId !== ANY_WOOD) return this.opts.bag.materialCount(matId);
        let n = 0;
        for (const id of Object.keys(MATERIALS)) {
            const m = MATERIALS[id];
            if (m.category === "wood" && !m.rare) n += this.opts.bag.materialCount(id);
        }
        return n;
    }

    /** 能不能建下一级（不扣任何东西） */
    check(id: string): HomeBuildResult {
        if (!this._open) return "closed";
        const def = homeBuilding(id);
        if (!def) return "unknown";
        const lv = this.level(id);
        if (lv >= def.maxLevel) return "max";
        const u = def.unlocks[lv];
        if (u && (u.type === "never" || !(this.opts.bossDefeated && this.opts.bossDefeated(u.boss)))) return "locked";
        const cost = homeCostOf(def, lv + 1);
        for (const m of cost.mats) if (this.have(m.id) < m.count) return "noMats";
        if (this.opts.wallet.gold < cost.gold) return "noGold";
        return "ok";
    }

    /** 建造或升级一级：检查通过后扣素材和金币、等级 +1、调 onBuilt。返回结果码 */
    build(id: string): HomeBuildResult {
        const r = this.check(id);
        if (r !== "ok") return r;
        const def = homeBuilding(id) as HomeBuildingDef;
        const lv = this.level(id) + 1;
        const cost = homeCostOf(def, lv);
        if (!this.opts.wallet.spendGold(cost.gold)) return "noGold";
        for (const m of cost.mats) this.spend(m.id, m.count);
        this.levels.set(id, lv);
        if (this.onBuilt) this.onBuilt(def.id, lv);
        return "ok";
    }

    /** 扣素材（check 已确认够）。ANY_WOOD 按素材表顺序从非稀有木材里扣 */
    private spend(matId: string, n: number) {
        const bag = this.opts.bag;
        if (matId !== ANY_WOOD) { bag.spendMaterial(matId, n); return; }
        let left = n;
        for (const id of Object.keys(MATERIALS)) {
            const m = MATERIALS[id];
            if (left <= 0) break;
            if (m.category !== "wood" || m.rare) continue;
            const take = Math.min(left, bag.materialCount(id));
            if (take > 0 && bag.spendMaterial(id, take)) left -= take;
        }
    }

    /** 仓库容量（装备格）；没建为 0 */
    get storageCapacity(): number { return HOME_STORAGE_CAPACITY[this.level("storage")] ?? 0; }
    /** 药瓶架给的药瓶上限加成（0、1、2） */
    get potionBonus(): number { return HOME_POTION_BONUS[this.level("potionRack")] ?? 0; }

    // ── 位置 ──

    /** 在家园圈里（家园开放时）。音乐的 atHome 用它 */
    atHome(x: number, z: number): boolean {
        return this._open && inHomeArea(x, z);
    }

    /** 交互范围内最近的建筑槽位（建没建都算，开放后才有）；没有返回 null */
    nearestBuilding(x: number, z: number): HomeBuildingId | null {
        if (!this._open) return null;
        let best: HomeBuildingId | null = null, bestD = HOME_INTERACT_RANGE * HOME_INTERACT_RANGE;
        for (const b of HOME_BUILDINGS) {
            const dx = HOME_X + b.slot.x - x, dz = HOME_Z + b.slot.z - z, d = dx * dx + dz * dz;
            if (d <= bestD) { bestD = d; best = b.id; }
        }
        return best;
    }

    /** 回家落点（世界坐标）。返回的对象复用 */
    get landingPoint(): Vec2 {
        this.landing.x = HOME_X + HOME_LANDING.x;
        this.landing.z = HOME_Z + HOME_LANDING.z;
        return this.landing;
    }

    /**
     * 复活点：other 是风铃石给的复活点（Waystones.respawnAt，没有时 null）。家园开放时在两者里选离死亡位置 (x, z) 近的；
     * 没开放时原样返回 other
     */
    respawnAt(x: number, z: number, other: Vec2 | null): Vec2 | null {
        if (!this._open) return other;
        const h = { x: HOME_X + HOME_LANDING.x, z: HOME_Z + HOME_LANDING.z };
        if (!other) return h;
        const dh = (h.x - x) ** 2 + (h.z - z) ** 2, dw = (other.x - x) ** 2 + (other.z - z) ** 2;
        return dh < dw ? h : other;
    }

    // ── 营火 ──

    /** 营火休息：跳到下一个 target 时刻、补满药瓶。要在家园圈里、不在战斗中 */
    rest(target: RestTarget): HomeRestResult {
        if (!this._open) return "closed";
        if (this.level("campfire") < 1) return "noCampfire";
        const p = this.opts.pos;
        if (!inHomeArea(p.x, p.z)) return "away";
        if (this.opts.inCombat()) return "combat";
        if (!HOME_REST_OPTIONS.some(o => o.target === target)) return "unknown";
        const skipped = this.opts.clock.skipToNext(target);
        if (this.opts.refill) this.opts.refill();
        if (this.onRested) this.onRested(target, skipped);
        return "ok";
    }

    // ── 仓库 ──

    /** 仓库里的装备（只读，按存入先后） */
    get storedItems(): readonly T[] { return this.stored; }
    storedMaterial(id: string): number {
        return Object.prototype.hasOwnProperty.call(this.storedMats, id) ? this.storedMats[id] : 0;
    }

    private storeBlock(): HomeStoreResult | null {
        if (!this._open) return "closed";
        if (this.level("storage") < 1) return "noStorage";
        const p = this.opts.pos;
        if (!inHomeArea(p.x, p.z)) return "away";
        return null;
    }

    /** 把背包里 uid 这件装备存进仓库 */
    depositItem(uid: number): HomeStoreResult {
        const b = this.storeBlock();
        if (b) return b;
        if (this.stored.length >= this.storageCapacity) return "storageFull";
        const it = this.opts.bag.remove(uid);
        if (!it) return "none";
        this.stored.push(it);
        return "ok";
    }

    /** 把仓库第 index 件装备取回背包 */
    withdrawItem(index: number): HomeStoreResult {
        const b = this.storeBlock();
        if (b) return b;
        const it = index >= 0 && index < this.stored.length ? this.stored[index] : null;
        if (!it) return "none";
        if (this.opts.bag.full || !this.opts.bag.addItem(it)) return "bagFull";
        this.stored.splice(index, 1);
        return "ok";
    }

    /** 存素材：最多 n 个（不超过背包里有的、仓库里这种的剩余空间 999） */
    depositMaterial(id: string, n: number): HomeStoreResult {
        const b = this.storeBlock();
        if (b) return b;
        const want = Math.min(posInt(n), this.opts.bag.materialCount(id));
        if (want <= 0) return "none";
        const take = Math.min(want, MATERIAL_STACK_MAX - this.storedMaterial(id));
        if (take <= 0) return "matFull";
        if (!this.opts.bag.spendMaterial(id, take)) return "none";
        this.storedMats[id] = this.storedMaterial(id) + take;
        return "ok";
    }

    /** 取素材：最多 n 个（不超过仓库里有的、背包里这种的剩余空间 999） */
    withdrawMaterial(id: string, n: number): HomeStoreResult {
        const b = this.storeBlock();
        if (b) return b;
        const want = Math.min(posInt(n), this.storedMaterial(id));
        if (want <= 0) return "none";
        const take = Math.min(want, MATERIAL_STACK_MAX - this.opts.bag.materialCount(id));
        if (take <= 0) return "matFull";
        const lost = this.opts.bag.addMaterial(id, take);
        const moved = take - lost;
        const left = this.storedMaterial(id) - moved;
        if (left > 0) this.storedMats[id] = left;
        else delete this.storedMats[id];
        return moved > 0 ? "ok" : "matFull";
    }

    // ── 回家传送 ──

    /** 正在读条：0；没有：-1（和 ui/CastBar 的 CastSource 同形） */
    get casting(): number { return this.castT >= 0 ? 0 : -1; }
    get castProgress(): number { return this.castT < 0 ? 0 : Math.min(1, this.castT / TELEPORT_CAST_SECONDS); }
    /** 回家冷却剩余（秒） */
    get cooldown(): number { return this.cooldownLeft; }

    /** 开始回家读条。返回 null = 开始了；否则是拒绝的原因 */
    requestTeleport(): HomeTeleportBlock | null {
        if (!this._open) return "closed";
        if (this.opts.dead && this.opts.dead()) return "dead";
        if (this.castT >= 0) return "casting";
        const p = this.opts.pos;
        if (inHomeArea(p.x, p.z)) return "here";
        if (this.cooldownLeft > 0) return "cooldown";
        if (this.opts.inCombat()) return "combat";
        this.castT = 0;
        this.castX = p.x;
        this.castZ = p.z;
        if (this.onCastStart) this.onCastStart();
        return null;
    }

    cancelCast(reason: HomeTeleportBlock = "moved") {
        if (this.castT < 0) return;
        this.castT = -1;
        if (this.onCastCancel) this.onCastCancel(reason);
    }

    /** 主角受伤（playerHurt）：读条中就取消 */
    onHurt() {
        if (this.castT >= 0) this.cancelCast("hurt");
    }

    /**
     * 每帧调用：dt = 玩法 dt（读条），realDt = 真实 dt（回家冷却，设计 12 §5"现实 3 分钟"；不给时等于 dt）。
     * 也检查走进营火范围补药
     */
    update(dt: number, realDt: number = dt) {
        if (realDt > 0 && isFinite(realDt) && this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - realDt);
        const p = this.opts.pos;
        // 营火补药：走进范围那一下补一次
        let near = false;
        const c = homeBuilding("campfire");
        if (c && this._open && this.level("campfire") >= 1) {
            const dx = HOME_X + c.slot.x - p.x, dz = HOME_Z + c.slot.z - p.z;
            near = dx * dx + dz * dz <= HOME_INTERACT_RANGE * HOME_INTERACT_RANGE;
        }
        if (near && !this.inCampfire && this.opts.refill && !(this.opts.dead && this.opts.dead())) this.opts.refill();
        this.inCampfire = near;
        if (this.castT < 0 || !(dt > 0)) return;
        const dx = p.x - this.castX, dz = p.z - this.castZ;
        if (dx * dx + dz * dz > TELEPORT_MOVE_CANCEL * TELEPORT_MOVE_CANCEL) { this.cancelCast("moved"); return; }
        if (this.opts.dead && this.opts.dead()) { this.cancelCast("dead"); return; }
        if (this.opts.inCombat()) { this.cancelCast("combat"); return; }
        this.castT += dt;
        if (this.castT < TELEPORT_CAST_SECONDS) return;
        this.castT = -1;
        this.cooldownLeft = HOME_TELEPORT_COOLDOWN;
        const l = this.landingPoint;
        if (this.onTeleport) this.onTeleport(l.x, l.z);
    }

    // ── 存档 ──

    serialize(): HomeSave {
        const levels: Record<string, number> = {};
        for (const k of Object.keys(this.unknownLevels)) levels[k] = this.unknownLevels[k];
        const ids: string[] = [];
        this.levels.forEach((lv, id) => { if (lv > 0) ids.push(id); });
        ids.sort();
        for (const id of ids) levels[id] = this.levels.get(id)!;
        const mats: Record<string, number> = {};
        for (const k of Object.keys(this.storedMats).sort()) mats[k] = this.storedMats[k];
        return {
            v: FORMAT, open: this._open, levels, items: this.stored.map(it => this.opts.saveItem(it)), mats,
            cooldown: Math.ceil(this.cooldownLeft),
        };
    }

    /**
     * 读档。undefined 或格式不对：没开放、没有建筑、仓库空。坏数据逐项丢弃：等级截到 0~maxLevel，坏装备丢掉，
     * 素材数量截到 999，冷却截到 0~180。不调任何回调
     */
    deserialize(data: HomeSave | undefined): void {
        this._open = false;
        this.levels.clear();
        this.unknownLevels = {};
        this.stored = [];
        this.storedMats = {};
        this.cooldownLeft = 0;
        this.castT = -1;
        this.inCampfire = false;
        if (!data || typeof data !== "object" || data.v !== FORMAT) return;
        this._open = data.open === true;
        const lv = data.levels;
        if (lv && typeof lv === "object" && !Array.isArray(lv)) {
            for (const id of Object.keys(lv)) {
                const n = posInt(lv[id]);
                if (n <= 0) continue;
                const def = homeBuilding(id);
                if (def) this.levels.set(id, Math.min(def.maxLevel, n));
                else this.unknownLevels[id] = n;
            }
        }
        if (Array.isArray(data.items)) {
            for (const raw of data.items) {
                const it = this.opts.parseItem(raw);
                if (it) this.stored.push(it);
            }
        }
        const m = data.mats;
        if (m && typeof m === "object" && !Array.isArray(m)) {
            for (const id of Object.keys(m)) {
                const n = Math.min(MATERIAL_STACK_MAX, posInt(m[id]));
                if (id && n > 0) this.storedMats[id] = n;
            }
        }
        const c = data.cooldown;
        if (typeof c === "number" && isFinite(c) && c > 0) this.cooldownLeft = Math.min(HOME_TELEPORT_COOLDOWN, c);
    }

    /** DEBUG 读数 */
    describe(): string {
        if (!this._open) return "未开放";
        const lv = HOME_BUILDINGS.map(b => `${b.name}${this.level(b.id)}`).join(" ");
        return `${lv} 仓库 ${this.stored.length}/${this.storageCapacity} 冷却 ${Math.ceil(this.cooldownLeft)}s`
            + (this.castT >= 0 ? ` 读条 ${this.castT.toFixed(1)}s` : "");
    }
}
