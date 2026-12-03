/**
 * 野生马群和驯服小游戏（任务 4.7；设计 06 §2）。纯逻辑，不依赖 Laya，tools/test/mount.test.ts 直接测。
 *
 * 野生马群（Herd）：
 * - 牧歌坪中心附近 HERD_SIZE 匹马，不主动攻击、不能被打（不注册成箭靶）。主角离中心 HERD_ACTIVE_DIST 米内才更新。
 * - 平时在中心 HERD_RADIUS 米内慢慢走；主角进到 HERD_FLEE_DIST 米内就往反方向逃（HERD_FLEE_SPEED，比主角冲刺慢一点），
 *   一次最多逃 HERD_FLEE_MAX 秒，然后停下喘气 HERD_REST 秒（这时不逃，主角走过去就能跳上）。离中心超过 HERD_LEASH 米往回走。
 * - 已经有草原马（或正在驯服）时马群照样在，只是不能再驯。
 *
 * 驯服（Taming）：
 * - start()（交互键，靠近野马 TAME_RANGE 米内）：检查前置（打败裂风狼王、家园有马厩）、冷却、战斗、灵息（≥ TAME_MIN_STAMINA）。
 *   通过后主角"骑"在这匹马上，马乱跑（主角跟着马走），屏幕上提示一个方向（上下左右，TAME_PROMPT_SECONDS 换一次）。
 * - update(dt, 移动输入)：输入方向和提示方向夹角在 ±45° 内算对，驯服条涨（TAME_SECONDS 满）；不对时倒退，
 *   换方向后 TAME_GRACE 秒是反应时间（条照常涨、不算错）；不对累计 TAME_SLIP_SECONDS 秒算失衡一次（重新计）。每秒扣 TAME_STAMINA_RATE 灵息。
 *   没按对持续 TAME_MISS_SHOW 秒以上时通过 miss 报原因给界面（只是提示，不影响判定）。
 * - 结束：条满 → 成功（onTamed，组装根给 Mount.tame 并直接骑上）；失衡 TAME_MAX_SLIPS 次、灵息耗尽、受伤、打开面板 → 被甩下，
 *   TAME_COOLDOWN 秒内不能再试。成功的那匹马从马群里消失（一段时间后补回，阶段 4 只有一匹能驯，补不补不影响）。
 * - 输入：移动输入的屏幕方向（InputMap.readMove 的 x、z，不转镜头），手机上就是摇杆。驯服中组装根不调 PlayerMovement。
 * - 随机：SeededRng（种子由组装根给），马的走向、提示方向、毛色都从它取。
 *
 * 5.13：同一个类管所有坐骑的野生群（灵鹿、雪狼、灵鹤各建一个实例，def 和 center 不同，数值共用）。
 * - 灵鹤还要灵息上限 ≥ def.minSpiritMax（200）：不够时 check 返回 lowSpirit（stamina.max 现读）。
 * - 马厩满了（full 注入，设计 06 §5 马厩等级决定数量）返回 full。草原马是第一只，马厩 1 级就能养，不受影响。
 *
 * 不 import 别的 game 子目录；灵息、战斗、前置、可走格都由组装根注入。计时用玩法 dt。
 */
import { registerReadout } from "../../core/Debug";
import { SeededRng } from "../../core/Rng";
import type { Vec2 } from "../../core/Types";
import {
    HERD_ACTIVE_DIST, HERD_FLEE_DIST, HERD_FLEE_MAX, HERD_FLEE_SPEED, HERD_LEASH, HERD_RADIUS, HERD_REST, HERD_SIZE, HERD_WALK_SPEED,
    HORSE, MountDef, TAME_COOLDOWN, TAME_DECAY, TAME_DIRS, TAME_GRACE, TAME_MATCH_COS, TAME_MAX_SLIPS, TAME_MIN_STAMINA, TAME_MISS_SHOW, TAME_MIXED_COS,
    TAME_PROMPT_SECONDS, TAME_RANGE, TAME_SECONDS, TAME_SLIP_SECONDS, TAME_STAMINA_RATE, TameDir, TameEnd, TameMiss, TameStart, pickCoat,
    tameDirVec,
} from "../../data/Mounts";

/** 一匹野马 */
export interface WildHorse {
    x: number;
    z: number;
    heading: number;
    /** 毛色下标 */
    coat: number;
    /** 不在（被驯走了）时为 false */
    present: boolean;
    /** 走 / 逃 / 喘气 */
    mode: "walk" | "flee" | "rest";
    /** 当前模式还剩多久（秒） */
    t: number;
    /** 漫步的目标点 */
    tx: number;
    tz: number;
}

/** 灵息（game/actors/Stamina 满足） */
export interface TameStamina {
    readonly value: number;
    /** 灵息上限（5.13，灵鹤要 ≥ 200）；不给按 0 算 */
    readonly max?: number;
    drain(amount: number): number;
}

export interface TamingOptions {
    /** 主角位置（驯服中由本类改写） */
    pos: Vec2;
    /** 马群中心（牧歌坪）；null = 没有马群 */
    center: Vec2 | null;
    def?: MountDef;
    /** 能不能站在 (x, z)（游戏里 NavGrid.walkableWorld） */
    walkable: (x: number, z: number) => boolean;
    stamina: TameStamina;
    inCombat: () => boolean;
    /** 前置首领打败了 */
    unlocked: () => boolean;
    /** 家园有马厩（马厩 ≥ 1 级） */
    hasStable: () => boolean;
    /** 已经有这种坐骑 */
    owned: () => boolean;
    /** 马厩满了（5.13：Mount.canOwnMore(马厩等级) 取反）。不给 = 不限 */
    full?: () => boolean;
    /** 不能开始的状态：骑着马、召唤中、倒地、钓鱼中、面板开着 */
    busy: () => boolean;
    seed: number;
    /** 注册 DEBUG 读数（默认 true） */
    debug?: boolean;
}

export class Taming {
    readonly horses: WildHorse[] = [];
    /** 驯服成功（马已从马群移走）。coat = 毛色下标 */
    onTamed: ((id: string, coat: number) => void) | null = null;
    /** 驯服结束（成功也调，在 onTamed 之后） */
    onEnded: ((r: TameEnd) => void) | null = null;
    /** 失衡一次 */
    onSlip: ((slips: number) => void) | null = null;

    private readonly def: MountDef;
    private readonly rng: SeededRng;
    /** 正在驯的马（下标）；−1 = 没在驯 */
    private cur = -1;
    private _progress = 0;
    private _slips = 0;
    private slipT = 0;
    private _prompt: TameDir = "up";
    private promptT = 0;
    private graceT = 0;
    /** 这一帧没按对的原因；按对或在反应时间里为 null */
    private _miss: TameMiss | null = null;
    /** 同一种没按对已经持续多久（秒） */
    private missT = 0;
    private _cooldown = 0;
    /** 驯服中马乱跑的方向和换向计时 */
    private runDir = 0;
    private runT = 0;
    private readonly unregister: (() => void)[] = [];

    constructor(private readonly opts: TamingOptions) {
        this.def = opts.def ?? HORSE;
        this.rng = new SeededRng(opts.seed, 0);
        const c = opts.center;
        if (c) {
            for (let i = 0; i < HERD_SIZE; i++) {
                // 出生点：随机取，站不住（树、水）时重取，最多 8 次，都不行就放在中心
                let x = c.x, z = c.z;
                for (let k = 0; k < 8; k++) {
                    const a = this.rng.range(0, Math.PI * 2), r = Math.sqrt(this.rng.next()) * HERD_RADIUS;
                    const tx = c.x + Math.cos(a) * r, tz = c.z + Math.sin(a) * r;
                    if (opts.walkable(tx, tz)) { x = tx; z = tz; break; }
                }
                const h: WildHorse = {
                    x, z, heading: this.rng.range(0, Math.PI * 2),
                    coat: pickCoat(this.def, this.rng.next()), present: true, mode: "walk", t: 0, tx: 0, tz: 0,
                };
                h.tx = h.x; h.tz = h.z;
                this.horses.push(h);
            }
        }
        if (opts.debug !== false) this.unregister.push(registerReadout("驯马", () => this.describe()));
    }

    // ── 查询 ──

    get active(): boolean { return this.cur >= 0; }
    /** 驯服条 0~1 */
    get progress(): number { return Math.min(1, this._progress / TAME_SECONDS); }
    get slips(): number { return this._slips; }
    get prompt(): TameDir { return this._prompt; }
    /** 没按对的原因（驯服界面提示用）：持续 TAME_MISS_SHOW 秒以上才报；按对、没在驯为 null */
    get miss(): TameMiss | null { return this.cur >= 0 && this.missT >= TAME_MISS_SHOW ? this._miss : null; }
    get cooldown(): number { return this._cooldown; }
    /** 正在驯的马；没在驯为 null */
    get horse(): WildHorse | null { return this.cur >= 0 ? this.horses[this.cur] : null; }
    get mountDef(): MountDef { return this.def; }

    /** 离 (x, z) 最近的、TAME_RANGE 米内的野马下标；没有返回 −1 */
    nearest(x: number, z: number, range = TAME_RANGE): number {
        let best = -1, bd = range * range;
        for (let i = 0; i < this.horses.length; i++) {
            const h = this.horses[i];
            if (!h.present) continue;
            const d = (h.x - x) ** 2 + (h.z - z) ** 2;
            if (d <= bd) { bd = d; best = i; }
        }
        return best;
    }

    /** 能不能在 (x, z) 开始驯服（不改状态）。没有够近的马返回 "far"（交互优先级用：far 时交互键给别的） */
    check(x: number, z: number): TameStart {
        if (this.cur >= 0 || this.opts.busy()) return "busy";
        if (this.nearest(x, z) < 0) return "far";
        if (this.opts.owned()) return "owned";
        if (!this.opts.unlocked()) return "locked";
        if (this.def.minSpiritMax > 0 && (this.opts.stamina.max ?? 0) < this.def.minSpiritMax) return "lowSpirit";
        if (!this.opts.hasStable()) return "noStable";
        if (this.opts.full && this.opts.full()) return "full";
        if (this._cooldown > 0) return "cooldown";
        if (this.opts.inCombat()) return "combat";
        if (this.opts.stamina.value < TAME_MIN_STAMINA) return "noStamina";
        return "ok";
    }

    // ── 操作 ──

    /** 交互键：跳上最近的野马开始驯服 */
    start(): TameStart {
        const p = this.opts.pos;
        const r = this.check(p.x, p.z);
        if (r !== "ok") return r;
        this.cur = this.nearest(p.x, p.z);
        const h = this.horses[this.cur];
        this._progress = 0;
        this._slips = 0;
        this.slipT = 0;
        this._miss = null;
        this.missT = 0;
        this.nextPrompt();
        this.runDir = this.rng.range(0, Math.PI * 2);
        this.runT = 0.8;
        p.x = h.x; p.z = h.z;
        return "ok";
    }

    /** 立即结束驯服，不调回调、不进冷却（读档时组装根调） */
    reset() {
        this.cur = -1;
    }

    /** 被打断（受伤 hurt、打开面板 blocked）：没在驯时什么都不做 */
    interrupt(r: "hurt" | "blocked") {
        if (this.cur >= 0) this.end(r);
    }

    /**
     * 每帧推进（玩法 dt）。mx、mz = 移动输入的屏幕方向（InputMap.readMove，没输入为 0），驯服中用来保持平衡。
     * px、pz = 主角位置（马群逃跑用）
     */
    update(dt: number, mx: number, mz: number) {
        if (!(dt > 0)) return;
        if (this._cooldown > 0) this._cooldown = Math.max(0, this._cooldown - dt);
        const p = this.opts.pos, c = this.opts.center;
        if (this.cur >= 0) { this.updateTaming(dt, mx, mz); return; }
        if (!c || (p.x - c.x) ** 2 + (p.z - c.z) ** 2 > HERD_ACTIVE_DIST * HERD_ACTIVE_DIST) return;
        for (const h of this.horses) if (h.present) this.updateHorse(h, dt, p, c);
    }

    destroy() {
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }

    // ── 内部 ──

    private nextPrompt() {
        let d = TAME_DIRS[this.rng.int(TAME_DIRS.length)];
        if (d === this._prompt) d = TAME_DIRS[(TAME_DIRS.indexOf(d) + 1 + this.rng.int(TAME_DIRS.length - 1)) % TAME_DIRS.length];
        this._prompt = d;
        this.promptT = TAME_PROMPT_SECONDS;
        this.graceT = TAME_GRACE;
    }

    private updateTaming(dt: number, mx: number, mz: number) {
        // 灵息：扣不够就算耗尽
        const need = TAME_STAMINA_RATE * dt;
        if (this.opts.stamina.drain(need) < need - 1e-9) { this.end("stamina"); return; }
        // 方向
        const v = tameDirVec(this._prompt), len = Math.hypot(mx, mz);
        const cos = len > 0.3 ? (mx * v.x + mz * v.z) / len : -2;
        const ok = cos >= TAME_MATCH_COS;
        const grace = this.graceT > 0;
        if (grace) this.graceT -= dt;
        if (ok || grace) {
            // 方向对，或者刚换方向的反应时间里：条照常涨
            this._progress += dt;
            if (ok) this.slipT = 0;
            this.setMiss(null, dt);
        } else {
            this.setMiss(len <= 0.3 ? "idle" : cos >= TAME_MIXED_COS ? "mixed" : "wrong", dt);
            this._progress = Math.max(0, this._progress - TAME_DECAY * dt);
            this.slipT += dt;
            if (this.slipT >= TAME_SLIP_SECONDS) {
                this.slipT = 0;
                this._slips++;
                if (this.onSlip) this.onSlip(this._slips);
                if (this._slips >= TAME_MAX_SLIPS) { this.end("slips"); return; }
                this.nextPrompt();
            }
        }
        if (this._progress >= TAME_SECONDS) { this.end("ok"); return; }
        this.promptT -= dt;
        if (this.promptT <= 0) this.nextPrompt();
        // 马乱跑：每 0.8 秒换一个方向，撞到不能走的地方马上换；主角跟着马
        const h = this.horses[this.cur], p = this.opts.pos;
        this.runT -= dt;
        if (this.runT <= 0) { this.runDir = this.rng.range(0, Math.PI * 2); this.runT = 0.8; }
        const c = this.opts.center;
        if (c && (h.x - c.x) ** 2 + (h.z - c.z) ** 2 > HERD_LEASH * HERD_LEASH) this.runDir = Math.atan2(c.x - h.x, c.z - h.z);
        const sx = Math.sin(this.runDir) * HERD_WALK_SPEED * 2 * dt, sz = Math.cos(this.runDir) * HERD_WALK_SPEED * 2 * dt;
        if (this.opts.walkable(h.x + sx, h.z + sz)) { h.x += sx; h.z += sz; h.heading = this.runDir; }
        else this.runT = 0;
        p.x = h.x; p.z = h.z;
    }

    private setMiss(m: TameMiss | null, dt: number) {
        this.missT = m === null ? 0 : m === this._miss ? this.missT + dt : dt;
        this._miss = m;
    }

    private end(r: TameEnd) {
        const h = this.horses[this.cur];
        this.cur = -1;
        this._miss = null;
        this.missT = 0;
        if (r === "ok") {
            h.present = false;
            if (this.onTamed) this.onTamed(this.def.id, h.coat);
        } else {
            this._cooldown = TAME_COOLDOWN;
            // 被甩到马旁边 1.5 米（找得到能站的地方时）
            const p = this.opts.pos;
            for (let k = 0; k < 8; k++) {
                const a = h.heading + Math.PI / 2 + k * Math.PI / 4, x = h.x + Math.sin(a) * 1.5, z = h.z + Math.cos(a) * 1.5;
                if (this.opts.walkable(x, z)) { p.x = x; p.z = z; break; }
            }
            h.mode = "flee"; h.t = HERD_FLEE_MAX;
        }
        if (this.onEnded) this.onEnded(r);
    }

    private updateHorse(h: WildHorse, dt: number, p: Vec2, c: Vec2) {
        const dx = h.x - p.x, dz = h.z - p.z, d2 = dx * dx + dz * dz;
        if (h.mode === "rest") {
            h.t -= dt;
            if (h.t <= 0) { h.mode = "walk"; h.t = 0; }
            return;
        }
        if (h.mode === "walk" && d2 < HERD_FLEE_DIST * HERD_FLEE_DIST) { h.mode = "flee"; h.t = HERD_FLEE_MAX; }
        let speed: number, dir: number;
        if (h.mode === "flee") {
            h.t -= dt;
            if (h.t <= 0) { h.mode = "rest"; h.t = HERD_REST; return; }
            dir = Math.atan2(dx, dz);
            // 跑出拴绳范围时往中心方向偏
            if ((h.x - c.x) ** 2 + (h.z - c.z) ** 2 > HERD_LEASH * HERD_LEASH) dir = Math.atan2(c.x - h.x, c.z - h.z);
            speed = HERD_FLEE_SPEED;
        } else {
            if ((h.tx - h.x) ** 2 + (h.tz - h.z) ** 2 < 1) {
                const a = this.rng.range(0, Math.PI * 2), r = Math.sqrt(this.rng.next()) * HERD_RADIUS;
                h.tx = c.x + Math.cos(a) * r; h.tz = c.z + Math.sin(a) * r;
            }
            dir = Math.atan2(h.tx - h.x, h.tz - h.z);
            speed = HERD_WALK_SPEED;
        }
        const sx = Math.sin(dir) * speed * dt, sz = Math.cos(dir) * speed * dt;
        if (this.opts.walkable(h.x + sx, h.z + sz)) { h.x += sx; h.z += sz; h.heading = dir; }
        else if (this.opts.walkable(h.x + sx, h.z)) { h.x += sx; h.heading = dir; }
        else if (this.opts.walkable(h.x, h.z + sz)) { h.z += sz; h.heading = dir; }
        else if (h.mode === "walk") { h.tx = h.x; h.tz = h.z; }   // 换一个漫步目标
    }

    describe(): string {
        const n = this.horses.filter(h => h.present).length;
        if (this.cur >= 0) return `驯服中 ${(this.progress * 100).toFixed(0)}% 失衡 ${this._slips} 提示 ${this._prompt}`;
        return `野马 ${n} 匹 冷却 ${this._cooldown.toFixed(1)}`;
    }
}
