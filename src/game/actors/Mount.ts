/**
 * 坐骑：召唤、骑乘、下马（任务 4.7；设计 06 §4）。纯逻辑，不依赖 Laya，tools/test/mount.test.ts 直接测。
 *
 * - 拥有的坐骑：tame(id, coat) 由驯服（game/actors/Taming）成功时调用；阶段 4 只有草原马，召唤的总是第一只。
 * - toggle()（X 键 / 坐骑按钮）：骑着 → 下马；召唤中 → 取消；走路 → 检查后开始召唤（MOUNT_SUMMON_SECONDS = 1 秒），满了上马。
 *   不能召唤：没有坐骑、战斗中（inCombat）、倒地 / 驯服中 / 钓鱼中（busy）、站在水里或山上（地形不能骑）、冷却中（下马后 3 秒）、
 *   被撞下后 10 秒内。
 * - 速度：moveSpeed(步行速度) = 骑着时 坐骑速度 × 地形系数（data/Mounts 的 mountTerrainOf），否则原样返回。
 *   组装根每帧把它写进 Player.speed（直接移动和沿路径走都用它）。冲刺参数 sprint()：骑着时 ×1.4、每秒 8 灵息。
 * - 下马：toggle、受到超过生命上限 10% 的一次伤害（onHurt，被撞下，10 秒不能召唤）、走进骑不了的格子（水、山体）、倒地。
 *   召唤中受到任何伤害打断召唤。
 * - 存档（Persistent，saveKey "mounts"）：拥有的坐骑和毛色。骑乘状态不存（读档后总是步行）。读档不调回调。
 *
 * 不 import 别的 game 子目录；主角位置、格子、战斗、倒地都由组装根注入。计时用玩法 dt。
 */
import { registerReadout, registerToggle } from "../../core/Debug";
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    DismountReason, MOUNTS, MOUNT_COOLDOWN, MOUNT_KNOCK_LOCK, MOUNT_KNOCK_PCT, MOUNT_SUMMON_SECONDS, MountDef, MountTerrain, MountToggle,
    mountDef, mountTerrainOf,
} from "../../data/Mounts";
import { CELL, Cell } from "../../world/WorldConfig";

export interface MountOptions {
    /** 主角位置（每帧现读） */
    pos: Vec2;
    /** 格子类型（游戏里是 NavGrid.kind） */
    kindAt: (gx: number, gz: number) => number;
    /** 在战斗中（!PlayerLife.outOfCombat） */
    inCombat: () => boolean;
    /** 不能召唤也不能骑的状态：倒地、驯服中、钓鱼中 */
    busy: () => boolean;
    /** 注册 DEBUG 读数和开关（默认 true） */
    debug?: boolean;
}

export interface MountSave {
    v: number;
    /** 坐骑 id → 毛色下标 */
    owned: Record<string, number>;
}

const FORMAT = 1;

export class Mount implements Persistent<MountSave> {
    readonly saveKey = "mounts";

    /** 开始召唤 */
    onSummonStart: (() => void) | null = null;
    /** 上马（召唤完成） */
    onMounted: ((id: string) => void) | null = null;
    /** 下马（reason 说明原因；召唤被打断也算，reason = "summonHurt"） */
    onDismounted: ((reason: DismountReason) => void) | null = null;
    /** 得到新坐骑（tame 成功，不含读档） */
    onTamed: ((id: string, coat: number) => void) | null = null;

    private owned = new Map<string, number>();
    private _riding: MountDef | null = null;
    /** 召唤进度（秒）；< 0 = 没在召唤 */
    private summonT = -1;
    private _cooldown = 0;
    private _knockLock = 0;
    private terrainNow: MountTerrain | null = "grass";
    private readonly unregister: (() => void)[] = [];

    constructor(private readonly opts: MountOptions) {
        if (opts.debug !== false) {
            this.unregister.push(registerReadout("坐骑", () => this.describe()));
            this.unregister.push(registerToggle("坐骑：直接给草原马", () => this.owned.has("horse"), v => { if (v) this.tame("horse", 0); }));
        }
    }

    // ── 查询 ──

    get riding(): boolean { return this._riding !== null; }
    /** 骑着的坐骑；没骑为 null */
    get ridingDef(): MountDef | null { return this._riding; }
    get summoning(): boolean { return this.summonT >= 0; }
    /** 和 ui/CastBar 的 CastSource 同形：召唤中为 0，否则 −1 */
    get casting(): number { return this.summonT >= 0 ? 0 : -1; }
    get castProgress(): number { return this.summonT >= 0 ? Math.min(1, this.summonT / MOUNT_SUMMON_SECONDS) : 0; }
    get cooldown(): number { return this._cooldown; }
    get knockLock(): number { return this._knockLock; }
    /** 现在脚下的地形（骑着时每帧更新；没骑时为上次的值） */
    get terrain(): MountTerrain | null { return this.terrainNow; }

    has(id: string): boolean { return this.owned.has(id); }
    /** 毛色下标；没有返回 −1 */
    coatOf(id: string): number { return this.owned.has(id) ? this.owned.get(id)! : -1; }
    /** 已有的坐骑 id（按坐骑表顺序） */
    get ownedIds(): string[] { return Object.keys(MOUNTS).filter(id => this.owned.has(id)); }

    /** 召唤时用哪一只（阶段 4：按坐骑表顺序第一只已有的） */
    private pick(): MountDef | null {
        for (const id of Object.keys(MOUNTS)) if (this.owned.has(id)) return MOUNTS[id];
        return null;
    }

    /** 主角所在格子的地形；骑不了返回 null */
    private terrainHere(): MountTerrain | null {
        const p = this.opts.pos;
        return mountTerrainOf(this.opts.kindAt, Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    }

    /** 骑不了时是水还是山 */
    private blockedKind(): "water" | "mountain" {
        const p = this.opts.pos;
        return this.opts.kindAt(Math.floor(p.x / CELL), Math.floor(p.z / CELL)) === Cell.Water ? "water" : "mountain";
    }

    /** 能不能开始召唤（不改状态）。返回 "summon" 表示可以 */
    check(): MountToggle {
        if (!this.pick()) return "none";
        if (this.opts.busy()) return "busy";
        if (this._knockLock > 0) return "knocked";
        if (this._cooldown > 0) return "cooldown";
        if (this.opts.inCombat()) return "combat";
        if (!this.terrainHere()) return this.blockedKind();
        return "summon";
    }

    // ── 操作 ──

    /** X 键 / 坐骑按钮 */
    toggle(): MountToggle {
        if (this._riding) { this.dismount("key"); return "dismount"; }
        if (this.summonT >= 0) { this.summonT = -1; return "cancel"; }
        const r = this.check();
        if (r !== "summon") return r;
        this.summonT = 0;
        if (this.onSummonStart) this.onSummonStart();
        return "summon";
    }

    /** 得到坐骑（驯服成功）。已有的不重复给，返回 false */
    tame(id: string, coat: number): boolean {
        const def = mountDef(id);
        if (!def || this.owned.has(id)) return false;
        const c = Math.max(0, Math.min(def.coats.length - 1, Math.floor(coat) || 0));
        this.owned.set(id, c);
        if (this.onTamed) this.onTamed(id, c);
        return true;
    }

    /** 主角受到伤害（组装根在 playerHurt 里调）：召唤中打断；骑着时一次超过上限 10% 撞下 */
    onHurt(dmg: number, maxHp: number) {
        if (!(dmg > 0)) return;
        if (this.summonT >= 0) {
            this.summonT = -1;
            if (this.onDismounted) this.onDismounted("summonHurt");
            return;
        }
        if (this._riding && maxHp > 0 && dmg > maxHp * MOUNT_KNOCK_PCT) this.dismount("knock");
    }

    /** 下马（各种原因）。没骑时什么都不做 */
    dismount(reason: DismountReason) {
        if (!this._riding) return;
        this._riding = null;
        this._cooldown = MOUNT_COOLDOWN;
        if (reason === "knock") this._knockLock = MOUNT_KNOCK_LOCK;
        if (this.onDismounted) this.onDismounted(reason);
    }

    /** 移动速度：骑着时 坐骑速度 × 地形系数；否则 walk 原样返回 */
    moveSpeed(walk: number): number {
        const d = this._riding;
        if (!d) return walk;
        const t = this.terrainNow;
        return t ? d.speed * d.terrain[t] : walk;
    }

    /** 冲刺参数：骑着时用坐骑的；否则 null（用步行的） */
    sprint(): { mul: number; rate: number } | null {
        const d = this._riding;
        return d ? this.sprintOut(d) : null;
    }
    private readonly sprintObj = { mul: 1, rate: 0 };
    private sprintOut(d: MountDef) { this.sprintObj.mul = d.sprintMul; this.sprintObj.rate = d.sprintRate; return this.sprintObj; }

    /** 每帧推进（玩法 dt）：冷却、召唤进度；骑着时检查脚下地形，骑不了就下马；倒地、驯服中下马 */
    update(dt: number) {
        if (!(dt > 0)) dt = 0;
        if (this._cooldown > 0) this._cooldown = Math.max(0, this._cooldown - dt);
        if (this._knockLock > 0) this._knockLock = Math.max(0, this._knockLock - dt);
        if (this.summonT >= 0) {
            if (this.opts.busy() || this.opts.inCombat() || !this.terrainHere()) {
                this.summonT = -1;
                if (this.onDismounted) this.onDismounted("summonHurt");
                return;
            }
            this.summonT += dt;
            if (this.summonT >= MOUNT_SUMMON_SECONDS) {
                this.summonT = -1;
                this._riding = this.pick();
                this.terrainNow = this.terrainHere();
                if (this._riding && this.onMounted) this.onMounted(this._riding.id);
            }
            return;
        }
        if (!this._riding) return;
        if (this.opts.busy()) { this.dismount("busy"); return; }
        const t = this.terrainHere();
        if (!t) { this.dismount(this.blockedKind()); return; }
        this.terrainNow = t;
    }

    /** 驯服成功后直接骑上（不走召唤）。没有这只坐骑或脚下骑不了时返回 false */
    ride(id: string): boolean {
        const def = mountDef(id);
        if (!def || !this.owned.has(id) || this._riding) return false;
        const t = this.terrainHere();
        if (!t) return false;
        this.summonT = -1;
        this._riding = def;
        this.terrainNow = t;
        if (this.onMounted) this.onMounted(id);
        return true;
    }

    /** 立即下马、取消召唤，不调回调、不进冷却（读档、传送失败等组装根重置用） */
    reset() {
        this._riding = null;
        this.summonT = -1;
    }

    // ── 存档 ──

    serialize(): MountSave {
        const owned: Record<string, number> = {};
        for (const id of this.ownedIds) owned[id] = this.owned.get(id)!;
        return { v: FORMAT, owned };
    }

    /** 读档：没有或格式不对时什么都没有。不认识的坐骑 id 丢掉，毛色截到表的范围 */
    deserialize(data: MountSave | undefined): void {
        this.owned.clear();
        this.reset();
        this._cooldown = 0;
        this._knockLock = 0;
        if (!data || typeof data !== "object" || data.v !== FORMAT) return;
        const o = data.owned;
        if (!o || typeof o !== "object" || Array.isArray(o)) return;
        for (const id of Object.keys(o)) {
            const def = mountDef(id);
            const c = o[id];
            if (!def || typeof c !== "number" || !isFinite(c)) continue;
            this.owned.set(id, Math.max(0, Math.min(def.coats.length - 1, Math.floor(c))));
        }
    }

    describe(): string {
        const own = this.ownedIds.map(id => `${MOUNTS[id].name}/${MOUNTS[id].coats[this.owned.get(id)!].name}`).join(",") || "无";
        const st = this._riding ? `骑着 ${this._riding.name} 地形 ${this.terrainNow}` : this.summonT >= 0 ? `召唤 ${this.summonT.toFixed(1)}s` : "步行";
        return `${st} 拥有 ${own} 冷却 ${this._cooldown.toFixed(1)} 撞下 ${this._knockLock.toFixed(1)}`;
    }

    destroy() {
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }
}
