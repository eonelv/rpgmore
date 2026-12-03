/**
 * 坐骑：召唤、骑乘、下马（任务 4.7；设计 06 §4）；5.13 加灵鹿、雪狼、灵鹤、当前坐骑选择、马厩容量。纯逻辑，不依赖 Laya，
 * tools/test/mount.test.ts、mounts5.test.ts 直接测。
 *
 * - 拥有的坐骑：tame(id, coat) 由驯服（game/actors/Taming）成功时调用。召唤的是当前坐骑（select 选，5.13；
 *   没选过或选的没有了 = 坐骑表顺序第一只已有的）。新驯服的坐骑自动成为当前坐骑。
 * - toggle()（X 键 / 坐骑按钮）：骑着 → 下马（空中不能下马）；召唤中 → 取消；走路 → 检查后开始召唤（MOUNT_SUMMON_SECONDS = 1 秒），满了上马。
 *   不能召唤：没有坐骑、战斗中（inCombat）、倒地 / 驯服中 / 钓鱼中（busy）、站在当前坐骑不能站的地方（水、山）、冷却中（下马后 3 秒）、
 *   被撞下后 10 秒内。
 * - 速度：moveSpeed(步行速度) = 骑着时 坐骑速度 × 地形系数（data/Mounts 的 mountGroundOf + groundCoef，含浅水、深水），否则原样返回。
 *   组装根每帧把它写进 Player.speed（直接移动和沿路径走都用它）。冲刺参数 sprint()：骑着时用坐骑的（草原马 ×1.4、每秒 8 灵息）。
 *   天气：weatherSpeedMul(天气) = 暴风雪 0.85，骑雪狼时 1（设计 06 §6）。
 * - 下马：toggle、受到超过生命上限 10% 的一次伤害（onHurt，被撞下，10 秒不能召唤；空中不会被撞下）、走进当前坐骑不能站的格子
 *   （草原马：水、山体；灵鹿、雪狼：深水、山体；灵鹤：山体）、倒地；灵鹤掠深水灵息耗尽（落水）。召唤中受到任何伤害打断召唤。
 * - 坐骑动作 special()（5.13，坐骑动作键）：灵鹿跳跃（跳过 1 格灌木或 4 米溪沟，LEAP_SECONDS 内从起点直线移到落点）、
 *   雪狼嗅迹（标出 100 米内的雪下宝物，scentMarks）、灵鹤起飞（MountFlight）。跳、飞、被风吹时 takeover 为 true：
 *   组装根这时不调 PlayerMovement，本类直接改主角位置；画面抬高用 extraLift。
 * - 灵鹤：深水上每秒 10 灵息（stamina 注入，扣不够就下马落水）；在东域外海水面上被吹回最后站过的岸边。
 * - 存档（Persistent，saveKey "mounts"）：格式 2 = 拥有的坐骑和毛色 + 当前坐骑；兼容 4.7 的格式 1（没有当前坐骑）。
 *   骑乘状态不存（读档后总是步行）。读档不调回调。
 *
 * 不 import 别的 game 子目录；主角位置、格子、战斗、倒地、地面高度、灵息、宝物位置都由组装根注入。计时用玩法 dt。
 */
import { registerReadout, registerToggle } from "../../core/Debug";
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    DismountReason, LEAP_HEIGHT, LEAP_SECONDS, MOUNTS, MOUNT_COOLDOWN, MOUNT_KNOCK_LOCK, MOUNT_KNOCK_PCT, MOUNT_SUMMON_SECONDS, MountDef,
    MountGround, MountSelect, MountSpecialResult, MountToggle, SCENT_COOLDOWN, SCENT_RADIUS, SCENT_SECONDS, deerLeapTarget, groundCoef,
    mountDef, mountGroundOf, stableCapacity,
} from "../../data/Mounts";
import { moveSpeedMulOf, WeatherId } from "../../data/Weather";
import { ABILITY_BITS } from "../../data/Abilities";
import { LP, biomeLook } from "../../world/Biome";
import { groundY } from "../../world/WorldGen";
import { CELL, Cell } from "../../world/WorldConfig";
import { MountFlight } from "./MountFlight";

/** 掠水扣的灵息（game/actors/Stamina 满足） */
export interface MountStamina {
    readonly value: number;
    drain(amount: number): number;
}

export interface MountOptions {
    /** 主角位置（每帧现读；跳跃、飞行中由本类改写） */
    pos: Vec2;
    /** 格子类型（游戏里是 NavGrid.kind） */
    kindAt: (gx: number, gz: number) => number;
    /** 在战斗中（!PlayerLife.outOfCombat） */
    inCombat: () => boolean;
    /** 不能召唤也不能骑的状态：倒地、驯服中、钓鱼中 */
    busy: () => boolean;
    /** 注册 DEBUG 读数和开关（默认 true） */
    debug?: boolean;
    /** 格子是不是雪地（5.13；游戏里用 snowAtCell）。不传 = 只有冰面算雪地（4.7 的行为） */
    snowAt?: (gx: number, gz: number) => boolean;
    /** 地面高度（5.13，灵鹤起飞用；游戏里 WorldGen.groundY）。不传 = 平地 0 */
    groundAt?: (x: number, z: number) => number;
    /** 灵息（5.13，灵鹤掠深水扣）。不传 = 不扣 */
    stamina?: MountStamina;
    /** 是不是东域外海（5.13；游戏里 (x, z) => isEastOuterSea(x, z, nav.kind(...))）。不传 = 没有外海 */
    outerSea?: (x: number, z: number) => boolean;
    /** 雪下宝物的位置（5.13，雪狼嗅迹；每次嗅时现读）。不传 = 没有 */
    treasures?: () => readonly Vec2[];
}

export interface MountSave {
    v: number;
    /** 坐骑 id → 毛色下标 */
    owned: Record<string, number>;
    /** 当前坐骑 id（格式 2，5.13）；null = 没选过 */
    cur?: string | null;
}

/** 4.7 的格式（只有 owned） */
const FORMAT_V1 = 1;
/** 5.13 的格式（加 cur） */
const FORMAT = 2;

/**
 * 格子是不是雪地（5.13，设计 06 §3"地表判定用格子类型和 Biome 的雪线"）：格子中心的地面高过所在地貌的雪线，
 * 或者地貌的雪线 < 0（北域，平地也是雪）
 */
export function snowAtCell(gx: number, gz: number): boolean {
    const x = (gx + 0.5) * CELL, z = (gz + 0.5) * CELL;
    const line = biomeLook(x, z)[LP.SnowLine];
    return line < 0 || groundY(x, z) > line;
}

/**
 * 骑乘时的能力掩码（5.13，设计 06 §4"寻路：按坐骑的地形能力计算路径（灵鹤可以走水面）"）。base = 主角的能力掩码。
 * - forPath = true（寻路用）：灵鹤加游泳位（水面可走）；其他坐骑去掉游泳位（不往水里规划）；都去掉攀爬位（坐骑上不了山）。
 * - forPath = false（移动用）：只给灵鹤加游泳位（没有游泳能力也能掠水）；其他坐骑原样返回（4.7 的行为：走进水、山再下马）。
 * 没骑（def = null）原样返回
 */
export function mountAbilityMask(def: MountDef | null, base: number, forPath: boolean): number {
    if (!def) return base;
    const water = def.water.deep !== null;
    if (!forPath) return water ? base | ABILITY_BITS.swim : base;
    let m = base & ~ABILITY_BITS.climb;
    m = water ? m | ABILITY_BITS.swim : m & ~ABILITY_BITS.swim;
    return m;
}

export class Mount implements Persistent<MountSave> {
    readonly saveKey = "mounts";

    /** 开始召唤 */
    onSummonStart: (() => void) | null = null;
    /** 上马（召唤完成） */
    onMounted: ((id: string) => void) | null = null;
    /** 下马（reason 说明原因；召唤被打断也算，reason = "summonHurt"）。def = 刚下来的坐骑（召唤被打断时是要召唤的那只；5.13 加，提示文字用） */
    onDismounted: ((reason: DismountReason, def: MountDef | null) => void) | null = null;
    /** 得到新坐骑（tame 成功，不含读档） */
    onTamed: ((id: string, coat: number) => void) | null = null;
    /** 灵鹤着地（起飞后落地、被风吹回岸边）；blown = 是被风吹回来的 */
    onLanded: ((blown: boolean) => void) | null = null;
    /** 灵鹤开始被海风吹回（提示用） */
    onBlown: (() => void) | null = null;

    /** 雪狼嗅到的宝物（嗅迹有效时；引用 treasures 给的对象，不复制） */
    readonly scentMarks: Vec2[] = [];

    private owned = new Map<string, number>();
    private _current: string | null = null;
    private _riding: MountDef | null = null;
    /** 召唤进度（秒）；< 0 = 没在召唤 */
    private summonT = -1;
    private _cooldown = 0;
    private _knockLock = 0;
    private terrainNow: MountGround | null = "grass";
    /** 跳跃进度（秒）；< 0 = 没在跳 */
    private leapT = -1;
    private leapFromX = 0;
    private leapFromZ = 0;
    private readonly leapTo = { x: 0, z: 0 };
    private _scentT = 0;
    private _scentCd = 0;
    /** 骑着时最后站过的陆地（灵鹤被海风吹回这里） */
    private landX = 0;
    private landZ = 0;
    readonly flight: MountFlight;
    private readonly unregister: (() => void)[] = [];

    constructor(private readonly opts: MountOptions) {
        this.landX = opts.pos.x; this.landZ = opts.pos.z;
        const groundAt = opts.groundAt ?? (() => 0);
        this.flight = new MountFlight({
            groundAt,
            canFly: (x, z) => {
                const d = this._riding;
                return !!d && groundCoef(d, this.groundAtWorld(x, z)) !== null;
            },
            outerSea: (x, z) => !!opts.outerSea && opts.outerSea(x, z),
        });
        if (opts.debug !== false) {
            this.unregister.push(registerReadout("坐骑", () => this.describe()));
            this.unregister.push(registerToggle("坐骑：直接给草原马", () => this.owned.has("horse"), v => { if (v) this.tame("horse", 0); }));
            this.unregister.push(registerToggle("坐骑：直接给全部坐骑（5.13）", () => this.owned.size === Object.keys(MOUNTS).length, v => {
                if (v) for (const id of Object.keys(MOUNTS)) this.tame(id, 0);
            }));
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
    /** 现在脚下的地形（骑着时每帧更新；没骑时为上次的值）。5.13 起可能是 "shallow" / "deep" */
    get terrain(): MountGround | null { return this.terrainNow; }
    /** 正在跳（灵鹿） */
    get leaping(): boolean { return this.leapT >= 0; }
    /** 跳、飞、被风吹：移动由本类接管，组装根这一帧不调 PlayerMovement（5.13） */
    get takeover(): boolean { return this.leapT >= 0 || this.flight.active; }
    /** 在空中（跳、飞、被风吹）：不能下马、不会被撞下 */
    get airborne(): boolean { return this.takeover; }
    /** 画面额外抬高（米，加在 MOUNT_RIDE_HEIGHT 上）：跳跃的弧线、飞行的离地高度 */
    get extraLift(): number {
        if (this.leapT >= 0) {
            const t = Math.min(1, this.leapT / LEAP_SECONDS);
            return 4 * LEAP_HEIGHT * t * (1 - t);
        }
        return this.flight.airHeight;
    }
    /** 嗅迹标记还剩几秒；冷却还剩几秒 */
    get scentLeft(): number { return this._scentT; }
    get scentCooldown(): number { return this._scentCd; }

    has(id: string): boolean { return this.owned.has(id); }
    /** 毛色下标；没有返回 −1 */
    coatOf(id: string): number { return this.owned.has(id) ? this.owned.get(id)! : -1; }
    /** 已有的坐骑 id（按坐骑表顺序） */
    get ownedIds(): string[] { return Object.keys(MOUNTS).filter(id => this.owned.has(id)); }
    /** 当前坐骑 id（召唤的那只）；没有坐骑为 null */
    get current(): string | null { const d = this.pick(); return d ? d.id : null; }
    /** 马厩这个等级下还能不能再养一只（设计 06 §5：1 级 1 只，2 级 3 只，3 级全部） */
    canOwnMore(stableLevel: number): boolean { return this.owned.size < stableCapacity(stableLevel); }

    /** 召唤时用哪一只：选过且还有 → 它；否则坐骑表顺序第一只已有的 */
    private pick(): MountDef | null {
        if (this._current && this.owned.has(this._current)) return MOUNTS[this._current];
        for (const id of Object.keys(MOUNTS)) if (this.owned.has(id)) return MOUNTS[id];
        return null;
    }

    /** 格子的地形（含水、雪地） */
    private groundAtCell(gx: number, gz: number): MountGround | null {
        return mountGroundOf(this.opts.kindAt, gx, gz, this.opts.snowAt);
    }
    private groundAtWorld(x: number, z: number): MountGround | null {
        return this.groundAtCell(Math.floor(x / CELL), Math.floor(z / CELL));
    }

    /** def 能不能站在主角所在格子；能站返回地形，不能返回 null */
    private standHere(def: MountDef | null): MountGround | null {
        if (!def) return null;
        const p = this.opts.pos, g = this.groundAtWorld(p.x, p.z);
        return groundCoef(def, g) !== null ? g : null;
    }

    /** 骑不了时是水还是山 */
    private blockedKind(): "water" | "mountain" {
        const p = this.opts.pos;
        return this.opts.kindAt(Math.floor(p.x / CELL), Math.floor(p.z / CELL)) === Cell.Water ? "water" : "mountain";
    }

    /** 能不能开始召唤（不改状态）。返回 "summon" 表示可以 */
    check(): MountToggle {
        const def = this.pick();
        if (!def) return "none";
        if (this.opts.busy()) return "busy";
        if (this._knockLock > 0) return "knocked";
        if (this._cooldown > 0) return "cooldown";
        if (this.opts.inCombat()) return "combat";
        if (!this.standHere(def)) return this.blockedKind();
        return "summon";
    }

    // ── 操作 ──

    /** X 键 / 坐骑按钮 */
    toggle(): MountToggle {
        if (this._riding) {
            if (this.airborne) return "air";
            this.dismount("key");
            return "dismount";
        }
        if (this.summonT >= 0) { this.summonT = -1; return "cancel"; }
        const r = this.check();
        if (r !== "summon") return r;
        this.summonT = 0;
        if (this.onSummonStart) this.onSummonStart();
        return "summon";
    }

    /** 得到坐骑（驯服成功）。已有的不重复给，返回 false。新坐骑成为当前坐骑 */
    tame(id: string, coat: number): boolean {
        const def = mountDef(id);
        if (!def || this.owned.has(id)) return false;
        const c = Math.max(0, Math.min(def.coats.length - 1, Math.floor(coat) || 0));
        this.owned.set(id, c);
        this._current = id;
        if (this.onTamed) this.onTamed(id, c);
        return true;
    }

    /** 选当前坐骑（坐骑面板）。骑着别的坐骑时也能选，下次召唤生效 */
    select(id: string): MountSelect {
        if (!this.owned.has(id)) return "notOwned";
        if (this.current === id) return "same";
        this._current = id;
        return "ok";
    }

    /** 主角受到伤害（组装根在 playerHurt 里调）：召唤中打断；骑着时一次超过上限 10% 撞下（空中不撞下，5.13 定） */
    onHurt(dmg: number, maxHp: number) {
        if (!(dmg > 0)) return;
        if (this.summonT >= 0) {
            this.summonT = -1;
            if (this.onDismounted) this.onDismounted("summonHurt", this.pick());
            return;
        }
        if (this._riding && !this.airborne && maxHp > 0 && dmg > maxHp * MOUNT_KNOCK_PCT) this.dismount("knock");
    }

    /** 下马（各种原因）。没骑时什么都不做 */
    dismount(reason: DismountReason) {
        const d = this._riding;
        if (!d) return;
        this._riding = null;
        this.leapT = -1;
        this.flight.reset();
        this._cooldown = MOUNT_COOLDOWN;
        if (reason === "knock") this._knockLock = MOUNT_KNOCK_LOCK;
        if (this.onDismounted) this.onDismounted(reason, d);
    }

    /** 移动速度：骑着时 坐骑速度 × 地形系数；否则 walk 原样返回 */
    moveSpeed(walk: number): number {
        const d = this._riding;
        if (!d) return walk;
        const c = groundCoef(d, this.terrainNow);
        return c !== null ? d.speed * c : walk;
    }

    /** 天气的移速倍数（暴风雪 0.85）：骑着不受这种天气影响的坐骑（雪狼 / 暴风雪）时为 1（设计 06 §6） */
    weatherSpeedMul(id: WeatherId): number {
        const d = this._riding;
        if (d && d.weatherImmune.indexOf(id) >= 0) return 1;
        return moveSpeedMulOf(id);
    }

    /** 冲刺参数：骑着时用坐骑的；否则 null（用步行的） */
    sprint(): { mul: number; rate: number } | null {
        const d = this._riding;
        return d ? this.sprintOut(d) : null;
    }
    private readonly sprintObj = { mul: 1, rate: 0 };
    private sprintOut(d: MountDef) { this.sprintObj.mul = d.sprintMul; this.sprintObj.rate = d.sprintRate; return this.sprintObj; }

    /**
     * 坐骑动作键（5.13）。(dx, dz) = 方向（世界坐标；组装根传移动输入，没输入时传主角朝向）。
     * 灵鹿跳跃、雪狼嗅迹、灵鹤起飞；草原马没有（冲刺用冲刺键）
     */
    special(dx: number, dz: number): MountSpecialResult {
        const d = this._riding;
        if (!d) return "notRiding";
        if (this.airborne) return "busy";
        const p = this.opts.pos;
        switch (d.special) {
            case "leap": {
                if (!deerLeapTarget(d, this.opts.kindAt, p.x, p.z, dx, dz, this.leapTo, this.opts.snowAt)) return "noLeap";
                this.leapFromX = p.x; this.leapFromZ = p.z;
                this.leapT = 0;
                return "leap";
            }
            case "scent": {
                if (this._scentCd > 0) return "cooldown";
                this.scentMarks.length = 0;
                const list = this.opts.treasures ? this.opts.treasures() : null;
                if (list) for (const t of list) {
                    if ((t.x - p.x) ** 2 + (t.z - p.z) ** 2 <= SCENT_RADIUS * SCENT_RADIUS) this.scentMarks.push(t);
                }
                this._scentT = SCENT_SECONDS;
                this._scentCd = SCENT_COOLDOWN;
                return "scent";
            }
            case "takeoff":
                return this.flight.takeoff(p.x, p.z, dx, dz) ? "takeoff" : "low";
            default:
                return "none";
        }
    }

    /**
     * 每帧推进（玩法 dt）：冷却、召唤进度；骑着时检查脚下地形，骑不了就下马；倒地、驯服中下马。
     * 5.13：(dx, dz) = 移动输入的世界方向（灵鹤飞行中转向用；没输入为 0）；跳、飞、被风吹时改主角位置
     */
    update(dt: number, dx = 0, dz = 0) {
        if (!(dt > 0)) dt = 0;
        if (this._cooldown > 0) this._cooldown = Math.max(0, this._cooldown - dt);
        if (this._knockLock > 0) this._knockLock = Math.max(0, this._knockLock - dt);
        if (this._scentCd > 0) this._scentCd = Math.max(0, this._scentCd - dt);
        if (this._scentT > 0) {
            this._scentT = Math.max(0, this._scentT - dt);
            if (this._scentT <= 0) this.scentMarks.length = 0;
        }
        if (this.summonT >= 0) {
            if (this.opts.busy() || this.opts.inCombat() || !this.standHere(this.pick())) {
                this.summonT = -1;
                if (this.onDismounted) this.onDismounted("summonHurt", this.pick());
                return;
            }
            this.summonT += dt;
            if (this.summonT >= MOUNT_SUMMON_SECONDS) {
                this.summonT = -1;
                this._riding = this.pick();
                this.terrainNow = this.standHere(this._riding);
                this.markLand();
                if (this._riding && this.onMounted) this.onMounted(this._riding.id);
            }
            return;
        }
        const d = this._riding;
        if (!d) return;
        if (this.opts.busy()) { this.dismount("busy"); return; }
        const p = this.opts.pos;
        // 灵鹿跳跃：从起点直线移到落点（落点已检查过）
        if (this.leapT >= 0) {
            this.leapT += dt;
            const t = Math.min(1, this.leapT / LEAP_SECONDS);
            p.x = this.leapFromX + (this.leapTo.x - this.leapFromX) * t;
            p.z = this.leapFromZ + (this.leapTo.z - this.leapFromZ) * t;
            if (t < 1) return;
            this.leapT = -1;
        }
        // 灵鹤飞行、被风吹
        if (this.flight.active) {
            const before = this.flight.phase;
            const r = this.flight.step(p, dt, d.speed, dx, dz);
            if (r === "blown" && before !== "blown" && this.onBlown) this.onBlown();   // 飞进外海
            if (r !== "landed") return;
            if (this.onLanded) this.onLanded(before === "blown");
        }
        const g = this.standHere(d);
        if (!g) { this.dismount(this.blockedKind()); return; }
        this.terrainNow = g;
        if (g === "deep") {
            // 东域外海：被海风吹回最后站过的陆地
            if (this.opts.outerSea && this.opts.outerSea(p.x, p.z)) { this.startBlow(); return; }
            // 掠深水：每秒 deepRate 灵息，扣不够就落水
            const st = this.opts.stamina;
            if (st && d.deepRate > 0) {
                const need = d.deepRate * dt;
                if (st.drain(need) < need - 1e-9) { this.dismount("spent"); return; }
            }
        } else if (g !== "shallow") this.markLand();
    }

    /** 在外海水面上：被海风吹回最后站过的陆地 */
    private startBlow() {
        this.flight.blowBack(this.landX, this.landZ);
        if (this.onBlown) this.onBlown();
    }

    private markLand() {
        const p = this.opts.pos;
        this.landX = p.x; this.landZ = p.z;
    }

    /** 驯服成功后直接骑上（不走召唤）。没有这只坐骑或脚下骑不了时返回 false */
    ride(id: string): boolean {
        const def = mountDef(id);
        if (!def || !this.owned.has(id) || this._riding) return false;
        const t = this.standHere(def);
        if (!t) return false;
        this.summonT = -1;
        this._riding = def;
        this.terrainNow = t;
        this.markLand();
        if (this.onMounted) this.onMounted(id);
        return true;
    }

    /** 立即下马、取消召唤，不调回调、不进冷却（读档、传送失败等组装根重置用） */
    reset() {
        this._riding = null;
        this.summonT = -1;
        this.leapT = -1;
        this.flight.reset();
    }

    // ── 存档 ──

    serialize(): MountSave {
        const owned: Record<string, number> = {};
        for (const id of this.ownedIds) owned[id] = this.owned.get(id)!;
        return { v: FORMAT, owned, cur: this.current };
    }

    /** 读档：没有或格式不对时什么都没有。认格式 1（4.7）和 2；不认识的坐骑 id 丢掉，毛色截到表的范围，当前坐骑不是已有的就不选 */
    deserialize(data: MountSave | undefined): void {
        this.owned.clear();
        this._current = null;
        this.reset();
        this._cooldown = 0;
        this._knockLock = 0;
        this._scentT = 0;
        this._scentCd = 0;
        this.scentMarks.length = 0;
        if (!data || typeof data !== "object" || (data.v !== FORMAT && data.v !== FORMAT_V1)) return;
        const o = data.owned;
        if (!o || typeof o !== "object" || Array.isArray(o)) return;
        for (const id of Object.keys(o)) {
            const def = mountDef(id);
            const c = o[id];
            if (!def || typeof c !== "number" || !isFinite(c)) continue;
            this.owned.set(id, Math.max(0, Math.min(def.coats.length - 1, Math.floor(c))));
        }
        if (data.v === FORMAT && typeof data.cur === "string" && this.owned.has(data.cur)) this._current = data.cur;
    }

    describe(): string {
        const own = this.ownedIds.map(id => `${MOUNTS[id].name}/${MOUNTS[id].coats[this.owned.get(id)!].name}`).join(",") || "无";
        const st = this._riding
            ? `骑着 ${this._riding.name} 地形 ${this.terrainNow}${this.flight.active ? " 飞行 " + this.flight.phase + " " + this.flight.airHeight.toFixed(1) + "m" : ""}${this.leapT >= 0 ? " 跳跃" : ""}`
            : this.summonT >= 0 ? `召唤 ${this.summonT.toFixed(1)}s` : "步行";
        return `${st} 当前 ${this.current ?? "无"} 拥有 ${own} 冷却 ${this._cooldown.toFixed(1)} 撞下 ${this._knockLock.toFixed(1)}`;
    }

    destroy() {
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }
}
