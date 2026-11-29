/**
 * 钓鱼（任务 4.4；设计 10 §2.1、§3.4、§8）。纯逻辑，不依赖 Laya，tools/test/fishing.test.ts 直接测。
 *
 * 状态机：idle → cast（抛竿 0.6 秒）→ wait（2~8 秒）→ bite（0.5 秒窗口）→ reel（拉力条）→ caught / escaped → idle。
 * - 只能在水边开始（canStart）：主角站在可走格上，FISH_WATER_RANGE（2 米）内有水格，而且这里能钓到鱼
 *   （data/Fish 的 fishAvailable：阶段 4 只有长风原、赤枫丘有鱼，别处的水边不能钓，交互键照常砍树）。
 * - 输入只有一个键（设计 10 §8"手机上可以单键完成"）：press() = 按下的那一下（组装根在 bind("interact") 里调），
 *   update(dt, held) 的 held = 这个键现在按着（InputMap.held("interact")）。
 *   - idle / 结果显示中：press 开始抛竿；
 *   - cast：press 不算；
 *   - wait：press 把鱼吓跑（escaped，原因 "early"）；
 *   - bite：press 进入拉线；0.5 秒内没按，鱼跑了（"late"）；
 *   - reel：按住收线（指针往上），松开放线（指针往下），鱼的挣扎力推着指针乱动。指针在绿区里累计 3 秒钓到；
 *     在绿区外时进度按 FISH_PROGRESS_DECAY 倒退，连续 FISH_ESCAPE_SECONDS（2 秒）在绿区外断线（"snap"）；
 *     拉线超过 FISH_REEL_MAX_SECONDS 算鱼跑了（"timeout"）。
 * - 中断（直接回 idle，onEnded 报原因）：移动（离开抛竿位置 FISH_MOVE_EPS 米）、受伤（playerHurt 事件，或组装根调 interrupt）、
 *   进入战斗（inCombat）、打开面板或对话（blocked）。
 * - 抽鱼在上钩时做（拉力条要用鱼的挣扎强度）：环境 = 抛竿位置的地貌和小地名、当时的时段、天气、满月（data/Fish 的 drawFish）。
 * - 随机：core/Rng 的 SeededRng（种子由组装根给），等待时间、抽鱼、挣扎都从它取，同一个种子、同样的输入结果相同。
 * - 钓到：鱼（素材）进背包（materials.addMaterial），回调 onCaught(id, 得到, 丢弃, x, z)，组装根出拾取提示、转事件。
 *
 * 交互优先级：见 game/world/Resources 的 interactPriority（nearWater、fishing 两个可选输入）。钓鱼进行中（active）交互键只给钓鱼用。
 *
 * 计时都用 update 的 dt（玩法 dt）；帧循环里不 new（环境对象、位置对象构造时建好）。
 * 依赖：core（Rng、GameEvents、Debug、Types）、data/Fish、world（WorldConfig、Biome、Areas）。不 import 别的 game 子目录。
 */
import { registerReadout, registerToggle } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { SeededRng } from "../../core/Rng";
import type { Vec2 } from "../../core/Types";
import {
    FISH_BITE_WINDOW, FISH_CAST_SECONDS, FISH_ESCAPE_SECONDS, FISH_FORCE_LERP, FISH_HOLD_SECONDS, FISH_MOVE_EPS, FISH_PROGRESS_DECAY,
    FISH_REEL_MAX_SECONDS, FISH_REEL_RATE, FISH_RESULT_SECONDS, FISH_SLACK_RATE, FISH_WAIT_MAX, FISH_WAIT_MIN, FISH_WATER_RANGE,
    FISH_YIELD, FISH_ZONE_CENTER, FishDef, FishEnv, drawFish, fishAvailable,
} from "../../data/Fish";
import { newPlaceInfo, placeAt } from "../../world/Areas";
import { CELL, Cell, isWalkableKind } from "../../world/WorldConfig";

/** 状态 */
export type FishState = "idle" | "cast" | "wait" | "bite" | "reel" | "caught" | "escaped";

/**
 * 结束原因：caught 钓到；early 没上钩就收线（吓跑）；late 上钩后没在窗口内收线；snap 指针出界太久断线；timeout 拉太久；
 * moved / hurt / combat / blocked 中断（移动、受伤、进入战斗、打开面板或对话）
 */
export type FishEndReason = "caught" | "early" | "late" | "snap" | "timeout" | "moved" | "hurt" | "combat" | "blocked";

/** 时钟（core/GameClock 满足） */
export interface FishClock {
    readonly phase: string;
    readonly fullMoon: boolean;
}

/** 收鱼的背包（game/items/Inventory 满足） */
export interface FishMaterialSink {
    addMaterial(id: string, n: number): number;
}

/** 位置的地貌和小地名（写到 out）；默认用 world/Areas 的 placeAt */
export type FishPlaceFn = (x: number, z: number, out: { biome: number; place: string }) => void;

export interface FishingOptions {
    /** 主角位置（每帧现读） */
    pos: Vec2;
    /** 格子类型（游戏里是 NavGrid.kind，含砍树、冰面这些改动） */
    kindAt: (gx: number, gz: number) => number;
    clock: FishClock;
    materials: FishMaterialSink;
    /** 随机种子（组装根给，例如 SEED + 用途常量） */
    seed: number;
    /** (x, z) 处的天气 id（WeatherState.current）；不给按晴 */
    weatherAt?: (x: number, z: number) => string;
    /** 在战斗中（!PlayerLife.outOfCombat）：不能开始，进行中中断 */
    inCombat?: () => boolean;
    /** 面板、对话开着（或暂停）：不能开始，进行中中断 */
    blocked?: () => boolean;
    /** 地貌和小地名（测试注入）；不给用 world/Areas 的 placeAt */
    placeOf?: FishPlaceFn;
    /** 不听 playerHurt 事件（测试用；受伤改由 interrupt("hurt")） */
    noEvents?: boolean;
    /** 注册 DEBUG 读数和开关（默认 true） */
    debug?: boolean;
}

/** HUD 读的东西（ui/FishingHud 的 FishingView 结构上满足） */
export interface FishingReadout {
    readonly state: FishState;
    /** 拉力条指针 0~1 */
    readonly pointer: number;
    /** 绿区 [zoneLo, zoneHi]（0~1） */
    readonly zoneLo: number;
    readonly zoneHi: number;
    /** 进度 0~1（累计时间 / 3 秒） */
    readonly progress: number;
    /** 当前的鱼（上钩后才有）；名字给 HUD */
    readonly fishName: string;
    /** 结束原因（caught / escaped 显示时） */
    readonly endReason: FishEndReason | null;
}

const tmpPlace = newPlaceInfo();
function defaultPlace(x: number, z: number, out: { biome: number; place: string }) {
    placeAt(x, z, tmpPlace);
    out.biome = tmpPlace.area.biome;
    out.place = tmpPlace.placeName;
}

export class Fishing implements FishingReadout {
    private _state: FishState = "idle";
    private t = 0;
    private waitFor = 0;
    private _pointer = FISH_ZONE_CENTER;
    private _progress = 0;
    private outT = 0;
    private reelT = 0;
    private force = 0;
    private forceTarget = 0;
    private turnLeft = 0;
    private fish: FishDef | null = null;
    private _endReason: FishEndReason | null = null;
    private readonly rng: SeededRng;
    private readonly placeOf: FishPlaceFn;
    private readonly opts: FishingOptions;
    /** 抛竿位置（移动判断） */
    private readonly startPos: Vec2 = { x: 0, z: 0 };
    /** 浮漂位置：离主角最近的水格中心（以后画 3D 浮漂用） */
    readonly bobber: Vec2 = { x: 0, z: 0 };
    /** 抽鱼的环境（构造时建好，反复写） */
    private readonly env: FishEnv = { biome: 0, phase: "day", weather: "clear", fullMoon: false, place: "" };
    /** 水边判断的缓存：主角所在格子没变就不重算 */
    private cacheGx = NaN;
    private cacheGz = NaN;
    private cacheShore = false;
    private cacheBx = 0;
    private cacheBz = 0;
    private placeGx = NaN;
    private placeGz = NaN;
    private wasNear = false;
    private unregister: (() => void)[] = [];
    /** DEBUG"钓鱼：全部鱼可钓"（月华鳞这类阶段开关关着的鱼也能钓） */
    allFish = false;

    /** 抛竿（state 进入 cast） */
    onStarted: (() => void) | null = null;
    /** 上钩（state 进入 bite）：HUD 出"上钩了！"、震动，音效 */
    onBite: ((fishId: string) => void) | null = null;
    /** 钓到：got = 进背包的条数，lost = 背包满丢掉的条数；(x, z) = 浮漂位置 */
    onCaught: ((fishId: string, got: number, lost: number, x: number, z: number) => void) | null = null;
    /** 结束（钓到、跑掉、中断都报） */
    onEnded: ((reason: FishEndReason, fishId: string | null) => void) | null = null;
    /** 主角第一次走到能钓鱼的水边（从不能钓变成能钓时报一次；引导"第一次站在水边"用） */
    onNearWater: (() => void) | null = null;

    constructor(opts: FishingOptions) {
        this.opts = opts;
        this.rng = new SeededRng(opts.seed);
        this.placeOf = opts.placeOf || defaultPlace;
        if (!opts.noEvents) events.on("playerHurt", this, () => this.interrupt("hurt"));
        if (opts.debug !== false) {
            this.unregister.push(registerReadout("钓鱼", () => this.describe()));
            this.unregister.push(registerToggle("钓鱼：全部鱼可钓", () => this.allFish, v => { this.allFish = v; }));
        }
    }

    // ───────── 读数 ─────────

    get state(): FishState { return this._state; }
    get pointer(): number { return this._pointer; }
    get zoneLo(): number { return FISH_ZONE_CENTER - this.zoneHalf; }
    get zoneHi(): number { return FISH_ZONE_CENTER + this.zoneHalf; }
    get progress(): number { return Math.min(1, this._progress / FISH_HOLD_SECONDS); }
    get fishName(): string { return this.fish ? this.fish.name : ""; }
    get fishId(): string | null { return this.fish ? this.fish.id : null; }
    get endReason(): FishEndReason | null { return this._endReason; }
    /** 钓鱼进行中（cast / wait / bite / reel）：交互键只给钓鱼用 */
    get active(): boolean {
        const s = this._state;
        return s === "cast" || s === "wait" || s === "bite" || s === "reel";
    }
    /** 这次的等待时间（秒，测试用） */
    get waitSeconds(): number { return this.waitFor; }

    private get zoneHalf(): number { return this.fish ? this.fish.zone / 2 : 0.15; }

    // ───────── 水边 ─────────

    /**
     * (px, pz) 能不能开始钓鱼：站在可走格上、2 米内有水格、这里能钓到鱼、不在战斗中、面板没开。
     * 交互优先级的 nearWater 用它（每帧调也不贵：格子没变时只重算鱼的条件）
     */
    canStart(px: number, pz: number): boolean {
        if (this.isBlocked()) return false;
        if (!this.shore(px, pz)) return false;
        this.fillEnv(px, pz);
        return fishAvailable(this.env, this.allFish);
    }

    /** 站的格子可走、2 米内有水格（不看鱼）。结果按格子缓存，浮漂位置写进 cacheBx/Bz */
    private shore(px: number, pz: number): boolean {
        const gx = Math.floor(px / CELL), gz = Math.floor(pz / CELL);
        if (gx === this.cacheGx && gz === this.cacheGz) return this.cacheShore;
        this.cacheGx = gx; this.cacheGz = gz;
        this.cacheShore = false;
        const kindAt = this.opts.kindAt;
        if (!isWalkableKind(kindAt(gx, gz))) return false;
        // 用格子中心算距离，同一格里结果一样（缓存才成立）
        const cx = (gx + 0.5) * CELL, cz = (gz + 0.5) * CELL;
        const reach = Math.ceil(FISH_WATER_RANGE / CELL) + 1;
        let best = Infinity;
        for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
            const wx = gx + dx, wz = gz + dz;
            if (kindAt(wx, wz) !== Cell.Water) continue;
            // 格子中心到水格方块的最近距离
            const x0 = wx * CELL, z0 = wz * CELL;
            const ex = Math.max(x0 - cx, 0, cx - (x0 + CELL)), ez = Math.max(z0 - cz, 0, cz - (z0 + CELL));
            const d = Math.hypot(ex, ez);
            if (d > FISH_WATER_RANGE) continue;
            const c = Math.hypot((wx + 0.5) * CELL - cx, (wz + 0.5) * CELL - cz);
            if (c < best) { best = c; this.cacheBx = (wx + 0.5) * CELL; this.cacheBz = (wz + 0.5) * CELL; }
        }
        this.cacheShore = best < Infinity;
        return this.cacheShore;
    }

    /** 格子变了以后让缓存失效（组装根在 cellChanged 时可以调；冰面融化、砍树改变了岸边） */
    invalidate() { this.cacheGx = NaN; this.placeGx = NaN; }

    private fillEnv(x: number, z: number) {
        const e = this.env, c = this.opts.clock;
        // 地貌和小地名按格子缓存（placeAt 要算扭曲坐标，不必每帧算）
        const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
        if (gx !== this.placeGx || gz !== this.placeGz) {
            this.placeGx = gx; this.placeGz = gz;
            this.placeOf(x, z, e);
        }
        e.phase = c.phase;
        e.fullMoon = c.fullMoon;
        e.weather = this.opts.weatherAt ? this.opts.weatherAt(x, z) : "clear";
    }

    private isBlocked(): boolean {
        const o = this.opts;
        return (!!o.blocked && o.blocked()) || (!!o.inCombat && o.inCombat());
    }

    // ───────── 输入 ─────────

    /**
     * 交互键按下的那一下（组装根在 interactPriority 返回 "fish" 时调）。返回 true = 这一下给钓鱼用了
     */
    press(px: number, pz: number): boolean {
        switch (this._state) {
            case "idle": case "caught": case "escaped":
                return this.start(px, pz);
            case "cast": return true;
            case "wait": this.end("escaped", "early"); return true;
            case "bite": this.beginReel(); return true;
            case "reel": return true;
        }
        return false;
    }

    /** 中断（移动、受伤、进入战斗、打开面板）。没在钓鱼时什么都不做 */
    interrupt(reason: "moved" | "hurt" | "combat" | "blocked") {
        if (!this.active) return;
        const id = this.fishId;
        this.reset();
        if (this.onEnded) this.onEnded(reason, id);
    }

    private start(px: number, pz: number): boolean {
        if (!this.canStart(px, pz)) return false;
        this.reset();
        this._state = "cast";
        this.startPos.x = px; this.startPos.z = pz;
        this.bobber.x = this.cacheBx; this.bobber.z = this.cacheBz;
        // 环境按抛竿位置记下（canStart 刚填过）；时段、天气在上钩时再读一次
        this.waitFor = this.rng.range(FISH_WAIT_MIN, FISH_WAIT_MAX);
        if (this.onStarted) this.onStarted();
        return true;
    }

    private beginReel() {
        this._state = "reel";
        this.t = 0;
        this._pointer = FISH_ZONE_CENTER;
        this._progress = 0;
        this.outT = 0;
        this.reelT = 0;
        this.force = 0;
        this.newTurn();
    }

    /** 挣扎换向：方向随机，大小 0.5~1 倍强度 */
    private newTurn() {
        const f = this.fish!;
        const dir = this.rng.next() < 0.5 ? -1 : 1;
        this.forceTarget = dir * f.strength * this.rng.range(0.5, 1);
        this.turnLeft = this.rng.range(f.turnMin, f.turnMax);
    }

    // ───────── 每帧 ─────────

    /** 每帧：dt = 玩法 dt；held = 交互键按着 */
    update(dt: number, held: boolean) {
        const p = this.opts.pos;
        // 第一次走到能钓的水边（引导）
        const near = !this.active && this.canStart(p.x, p.z);
        if (near && !this.wasNear && this.onNearWater) this.onNearWater();
        if (!this.active) this.wasNear = near;
        if (this.active) {
            const dx = p.x - this.startPos.x, dz = p.z - this.startPos.z;
            if (dx * dx + dz * dz > FISH_MOVE_EPS * FISH_MOVE_EPS) { this.interrupt("moved"); return; }
            const o = this.opts;
            if (o.blocked && o.blocked()) { this.interrupt("blocked"); return; }
            if (o.inCombat && o.inCombat()) { this.interrupt("combat"); return; }
        }
        if (!(dt > 0)) return;
        this.t += dt;
        switch (this._state) {
            case "cast":
                if (this.t >= FISH_CAST_SECONDS) { this._state = "wait"; this.t = 0; }
                break;
            case "wait":
                if (this.t >= this.waitFor) this.bite();
                break;
            case "bite":
                if (this.t >= FISH_BITE_WINDOW) this.end("escaped", "late");
                break;
            case "reel":
                this.reel(dt, held);
                break;
            case "caught": case "escaped":
                if (this.t >= FISH_RESULT_SECONDS) { this._state = "idle"; this.t = 0; }
                break;
        }
    }

    private bite() {
        this.fillEnv(this.startPos.x, this.startPos.z);
        const f = drawFish(this.env, this.rng.next(), this.allFish);
        if (!f) { this.end("escaped", "late"); return; }   // 等的时候条件变了、这里钓不到了（只在 DEBUG 开关切换时可能）
        this.fish = f;
        this._state = "bite";
        this.t = 0;
        if (this.onBite) this.onBite(f.id);
    }

    private reel(dt: number, held: boolean) {
        this.reelT += dt;
        this.turnLeft -= dt;
        if (this.turnLeft <= 0) this.newTurn();
        this.force += (this.forceTarget - this.force) * Math.min(1, FISH_FORCE_LERP * dt);
        const v = (held ? FISH_REEL_RATE : -FISH_SLACK_RATE) + this.force;
        this._pointer = Math.max(0, Math.min(1, this._pointer + v * dt));
        if (this._pointer >= this.zoneLo && this._pointer <= this.zoneHi) {
            this.outT = 0;
            this._progress += dt;
            if (this._progress >= FISH_HOLD_SECONDS) { this.catchIt(); return; }
        } else {
            this.outT += dt;
            this._progress = Math.max(0, this._progress - FISH_PROGRESS_DECAY * dt);
            if (this.outT >= FISH_ESCAPE_SECONDS) { this.end("escaped", "snap"); return; }
        }
        if (this.reelT >= FISH_REEL_MAX_SECONDS) this.end("escaped", "timeout");
    }

    private catchIt() {
        const f = this.fish!;
        this._progress = FISH_HOLD_SECONDS;
        const lost = this.opts.materials.addMaterial(f.id, FISH_YIELD);
        if (this.onCaught) this.onCaught(f.id, FISH_YIELD - lost, lost, this.bobber.x, this.bobber.z);
        this.end("caught", "caught");
    }

    private end(state: "caught" | "escaped", reason: FishEndReason) {
        this._state = state;
        this._endReason = reason;
        this.t = 0;
        if (this.onEnded) this.onEnded(reason, this.fishId);
    }

    private reset() {
        this._state = "idle";
        this.t = 0;
        this.fish = null;
        this._pointer = FISH_ZONE_CENTER;
        this._progress = 0;
        this.outT = 0;
        this.reelT = 0;
        this.force = 0;
        this._endReason = null;
    }

    private describe(): string {
        const s = this._state;
        if (s === "reel") return `拉线 ${this.fishName} 指针 ${this._pointer.toFixed(2)} 进度 ${this._progress.toFixed(1)}/3`;
        return `${s}${this.fish ? " " + this.fishName : ""}${this.allFish ? "（全部鱼可钓）" : ""}`;
    }

    destroy() {
        events.offAll(this);
        for (const u of this.unregister) u();
        this.unregister.length = 0;
        this.reset();
    }
}
