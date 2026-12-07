/**
 * 机关（任务 5.11，设计 05 §4.3、§4.8，08 §6–§9，07 §3.2、§4.1）：上升气流、雷石、雷暴引雷、冰封急流，以及风箭吹雾的转发。
 *
 * 机关的位置由 5.18 摆（data/Mechanisms 的 MechanismDef），本类只管注册表和逻辑：
 * - 上升气流（windmill / updraft / thermal）：气流柱是一个竖直圆柱（半径 radius，缺省 UPDRAFT_RADIUS）。
 *   风车被风箭射中后有 UPDRAFT_SECONDS 秒；常年气流一直有；热气流只在晴天正午（NOON_FROM_HOUR–NOON_TO_HOUR），
 *   每 UPDRAFT_SECONDS + THERMAL_GAP 秒冒一次、每次 UPDRAFT_SECONDS 秒。
 *   滑翔中进柱子：updraftLift 每帧返回这一帧要升高的米数（UPDRAFT_RISE_SPEED 米/秒），每根柱子每次最多 UPDRAFT_LIFT 米；
 *   柱子重新出现（风车再被射中前已经停了、热气流下一次）或主角落地以后才能再升。升高由组装根交给 Locomotion（见集成说明）。
 * - 雷石（thunderStone）：注册成"只给箭的目标"（MonsterManager.addArrowTarget，和长风原风车同一套）。雷箭射中激活（存档），
 *   gate 列的格子用 cells.setCell 改成 GATE_OPEN_CELL（碎石，永久，走 NavGrid → WorldEdits 存档）；别的箭射中只提示。
 *   needsBoss 填了的雷石在首领打败前不挂箭靶。
 * - 风车（windmill）同样是箭靶：风箭射中出气流柱，正在出的时候再射中重新计时；别的箭只提示。
 * - 雷暴引雷（lightningRod）：arrowImpact 收到雷箭落点、且天气是雷暴时，ROD_RANGE 米内最近的一根可用避雷针引下一道落雷
 *   （onRodStruck）。不带 repeat 的引过一次记进存档；带 repeat 的（首领场地避雷石）每 ROD_REPEAT_COOLDOWN 秒可以再引。
 *   雷箭命中时 20% 引落雷、额外 300% 伤害（设计 07 §4.1）是战斗结算，这里只给判定函数 stormBoltRoll，伤害由组装根接。
 * - 冰封急流（rapids）：rect 里的 Water 格子是急流，currentAt 返回在水里被冲的速度（RAPIDS_PUSH_SPEED，沿 flow），
 *   冰格不冲。冰箭落点在 rect（外扩 RAPIDS_HIT_MARGIN 米）里时，用 freezer.apply("freeze") 把整段水冻成临时冰面
 *   （game/world/CellActions：20 秒、雪天 40 秒，到时融化），冻着时能走过去，化了又冲人。
 * - 风箭落点转发给 fog.blow（FogZones）。
 *
 * 计时用玩法 dt（timeScale.scaled，和箭、风车一致）。存档（Persistent，saveKey "mechanisms"）只记已激活的雷石和引过雷的避雷针。
 * 跨 game 子目录只用结构接口（箭靶宿主、格子、冻结、雾、外部状态都是注入的形状）。不依赖 Laya，可在 Node 里测试。
 */
import { registerReadout } from "../../core/Debug";
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    GATE_OPEN_CELL, MECHANISM_KINDS, MECHANISM_TARGET_ID_BASE, MECH_HINT_INTERVAL, MECH_WINDMILL_HIT_RADIUS, MECH_WINDMILL_HIT_Y,
    MechanismDef, MechanismKind, NOON_FROM_HOUR, NOON_TO_HOUR, RAPIDS_HIT_MARGIN, RAPIDS_MAX_CELLS, RAPIDS_PUSH_SPEED,
    ROD_RANGE, ROD_REPEAT_COOLDOWN, STORM_BOLT_CHANCE, STORM_WEATHER, THERMAL_GAP, THERMAL_WEATHER, THUNDER_STONE_HIT_RADIUS,
    THUNDER_STONE_HIT_Y, UPDRAFT_LIFT, UPDRAFT_RADIUS, UPDRAFT_RISE_SPEED, UPDRAFT_SECONDS,
} from "../../data/Mechanisms";
import type { HitInfo } from "../../world/Targets";
import { CELL, Cell } from "../../world/WorldConfig";
import { groundY } from "../../world/WorldGen";

/** 机关要读的外部状态（组装根注入；每次现读） */
export interface MechanismEnv {
    /** 当前天气 id（WeatherState.id） */
    weather(): string;
    /** 游戏时钟的小时 0~24（GameClock.hour） */
    hour(): number;
    /** 首领打过没有（BossRecords.defeated） */
    bossDefeated(id: string): boolean;
}

/** 收箭靶的一方（game/actors/MonsterManager 满足） */
export interface MechanismArrowHost {
    addArrowTarget(t: MechanismTarget): void;
    removeArrowTarget(t: MechanismTarget): void;
}

/** 读写格子（world/NavGrid 满足）：雷门开门用 setCell（永久，进世界改动存档），急流判断水格用 kind */
export interface MechanismCells {
    kind(gx: number, gz: number): number;
    setCell(gx: number, gz: number, kind: number): void;
}

/** 冻水（game/world/CellActions 满足）：成功改了格子返回 true */
export interface MechanismFreezer {
    apply(action: "freeze", gx: number, gz: number): boolean;
}

/** 吹雾（game/world/FogZones 满足） */
export interface FogBlower {
    blow(x: number, z: number): boolean;
}

export interface MechanismOptions {
    /** 机关（5.18 摆放）。有问题的先用 Mechanisms.check 报出来；这里遇到缺字段的按"不起作用"处理，不抛异常 */
    defs: readonly MechanismDef[];
    env?: MechanismEnv | null;
    /** 箭靶宿主；不给时风车、雷石射不中（测试直接调 arrowHit） */
    arrows?: MechanismArrowHost | null;
    cells?: MechanismCells | null;
    freezer?: MechanismFreezer | null;
    fog?: FogBlower | null;
    /** 地面高度（箭靶高度用，默认 WorldGen.groundY，测试可以换） */
    ground?: (x: number, z: number) => number;
    /** 往 DEBUG 面板注册读数（默认 true；测试传 false） */
    debug?: boolean;
}

export interface MechanismSave {
    v: number;
    /** 已激活的雷石、引过雷的避雷针（不带 repeat 的）的 id */
    on: string[];
}

/** 机关的箭靶（结构上满足 MonsterManager 的 ArrowOnlyTarget） */
export class MechanismTarget {
    readonly kind = "mechanism";
    readonly pos: Vec2;
    readonly hitRadius: number;
    readonly def = { size: 1 };
    dead = false;
    constructor(readonly id: number, x: number, z: number, readonly centerY: number, hitRadius: number,
        readonly mechId: string, private owner: Mechanisms) {
        this.pos = { x, z };
        this.hitRadius = hitRadius;
    }
    /** 燃烧跳伤、反应伤害（elementStacks = 0）不算 */
    onArrowHit(_amount: number, hit?: HitInfo) {
        if (this.dead || (hit && hit.elementStacks === 0)) return;
        this.owner.arrowHit(this.mechId, hit ? hit.element : undefined);
    }
}

/** 每个机关的运行状态 */
interface MechState {
    readonly def: MechanismDef;
    readonly target: MechanismTarget | null;
    registered: boolean;
    /** 风车气流柱还剩多少秒 */
    left: number;
    /** 这根气流柱这次已经让主角升了多少米 */
    used: number;
    /** 上一帧气流柱有没有（出现的那一帧把 used 清零） */
    wasOn: boolean;
    /** 雷石已激活 / 避雷针已引过雷（不带 repeat 的） */
    on: boolean;
    /** 可重复的避雷针的冷却（秒） */
    cd: number;
    /** 距上次"用错元素"提示多少秒 */
    sinceHint: number;
}

const FORMAT = 1;
const NO_ENV: MechanismEnv = { weather: () => "clear", hour: () => 0, bossDefeated: () => false };
const UPDRAFT_KINDS: readonly MechanismKind[] = ["windmill", "updraft", "thermal"];

/**
 * 雷暴天雷箭命中时引不引落雷（设计 07 §4.1"雷箭命中时 20% 概率引落雷（额外 300% 雷伤）"）。
 * u 是 [0, 1) 的确定性随机数（组装根用 core/Rng 的 SeededRng），落雷伤害倍率是 data/Mechanisms 的 STORM_BOLT_MUL
 */
export function stormBoltRoll(weather: string, element: string | undefined, u: number): boolean {
    return weather === STORM_WEATHER && element === "thunder" && u < STORM_BOLT_CHANCE;
}

export class Mechanisms implements Persistent<MechanismSave> {
    readonly saveKey = "mechanisms";
    /** 风车出了气流柱 */
    onUpdraft: ((def: MechanismDef) => void) | null = null;
    /** 雷石激活（不含读档）：组装根出提示、请求保存、按 def.spot 发锁点奖励 */
    onActivated: ((def: MechanismDef) => void) | null = null;
    /** 避雷针引下落雷：落雷画在 (def.x, def.z)；first = 不带 repeat 的那一次（按 def.spot 发奖励），repeat 的每次都是 false */
    onRodStruck: ((def: MechanismDef, first: boolean) => void) | null = null;
    /** 急流被冻住，cells 是这次冻上的格子数 */
    onRapidsFrozen: ((def: MechanismDef, cells: number) => void) | null = null;
    /** 用错元素的箭射中风车、雷石：need 是要的元素（"wind" / "thunder"），MECH_HINT_INTERVAL 秒节流 */
    onHint: ((def: MechanismDef, need: string) => void) | null = null;

    private readonly states: MechState[] = [];
    private readonly byId = new Map<string, MechState>();
    private readonly env: MechanismEnv;
    /** 热气流的计时（秒，一直累计） */
    private thermalT = 0;
    private unregister: (() => void) | null = null;
    /** 累计次数（DEBUG、测试） */
    counts = { updrafts: 0, lifted: 0, activations: 0, strikes: 0, freezes: 0 };

    constructor(private opts: MechanismOptions) {
        this.env = opts.env ?? NO_ENV;
        const ground = opts.ground ?? groundY;
        let i = 0;
        for (const def of opts.defs) {
            if (this.byId.has(def.id)) continue;
            let target: MechanismTarget | null = null;
            if ((def.kind === "windmill" || def.kind === "thunderStone") && isNum(def.x) && isNum(def.z)) {
                const wm = def.kind === "windmill";
                const y = ground(def.x, def.z) + (wm ? MECH_WINDMILL_HIT_Y : THUNDER_STONE_HIT_Y);
                target = new MechanismTarget(MECHANISM_TARGET_ID_BASE + i, def.x, def.z, y,
                    wm ? MECH_WINDMILL_HIT_RADIUS : THUNDER_STONE_HIT_RADIUS, def.id, this);
            }
            const s: MechState = { def, target, registered: false, left: 0, used: 0, wasOn: false, on: false, cd: 0, sinceHint: Infinity };
            this.states.push(s);
            this.byId.set(def.id, s);
            i++;
        }
        this.syncTargets();
        if (opts.debug !== false) this.unregister = registerReadout("机关", () => this.describe());
    }

    /** 摆放数据的检查：返回错误列表（空 = 没问题）。5.18 摆完调一次，configCheck 也可以用 */
    static check(defs: readonly MechanismDef[]): string[] {
        const errors: string[] = [];
        const seen = new Set<string>();
        for (const d of defs) {
            const tag = `机关 ${d.id}`;
            if (seen.has(d.id)) errors.push(`${tag}：id 重复`);
            seen.add(d.id);
            if (MECHANISM_KINDS.indexOf(d.kind) < 0) { errors.push(`${tag}：不认识的种类 ${d.kind}`); continue; }
            if (d.kind === "rapids") {
                const r = d.rect, f = d.flow;
                if (!r || r.length !== 4 || !r.every(Number.isInteger)) errors.push(`${tag}：急流要填 rect（4 个整数格子坐标）`);
                else {
                    const n = (Math.abs(r[2] - r[0]) + 1) * (Math.abs(r[3] - r[1]) + 1);
                    if (n > RAPIDS_MAX_CELLS) errors.push(`${tag}：急流 ${n} 格，超过上限 ${RAPIDS_MAX_CELLS}`);
                }
                if (!f || f.length !== 2 || !(f[0] !== 0 || f[1] !== 0)) errors.push(`${tag}：急流要填非零的 flow`);
                continue;
            }
            if (!isNum(d.x) || !isNum(d.z)) errors.push(`${tag}：要填 x、z`);
            if (d.radius !== undefined && !(d.radius > 0)) errors.push(`${tag}：radius 要大于 0`);
            // 5.18：不重复的避雷针也能开门（湖心避雷针、观顶铜鼎第一次引雷打开雷门圈）
            if (d.gate && d.kind !== "thunderStone" && !(d.kind === "lightningRod" && !d.repeat)) errors.push(`${tag}：只有雷石和不重复的避雷针能填 gate`);
            if (d.gate && !d.gate.every(c => c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]))) {
                errors.push(`${tag}：gate 要是整数格子坐标`);
            }
            if (d.repeat && d.kind !== "lightningRod") errors.push(`${tag}：只有避雷针能填 repeat`);
        }
        return errors;
    }

    /** 机关数量 */
    get count(): number { return this.states.length; }

    /** 雷石已激活 / 避雷针已引过雷 */
    isOn(id: string): boolean {
        const s = this.byId.get(id);
        return !!s && s.on;
    }

    /** 这个机关现在在不在（needsBoss 的首领打败前不在） */
    available(id: string): boolean {
        const s = this.byId.get(id);
        return !!s && this.avail(s);
    }

    /** 这个气流柱现在有没有（画面、提示用） */
    columnOn(id: string): boolean {
        const s = this.byId.get(id);
        return !!s && this.columnActive(s);
    }

    /** 风车气流柱还剩多少秒（不是风车或没在出时为 0） */
    columnLeft(id: string): number {
        const s = this.byId.get(id);
        return s && s.def.kind === "windmill" && s.left > 0 ? s.left : 0;
    }

    /** 每帧调用，dt = 玩法 dt */
    update(dt: number) {
        if (dt > 0 && isFinite(dt)) {
            this.thermalT += dt;
            for (const s of this.states) {
                s.sinceHint += dt;
                if (s.cd > 0) s.cd -= dt;
                if (s.left > 0) s.left -= dt;
            }
        }
        for (const s of this.states) {
            if (UPDRAFT_KINDS.indexOf(s.def.kind) < 0) continue;
            const on = this.columnActive(s);
            if (on && !s.wasOn) s.used = 0;
            s.wasOn = on;
        }
        this.syncTargets();
    }

    /**
     * 上升气流：主角在 (x, z)，这一帧要升高多少米（0 = 不升）。每帧调用一次，在 Locomotion.step 之前或之后都可以。
     * gliding：正在滑翔（Locomotion.state === "glide"）；onGround：站在地上（airHeight ≤ 0，含涉水、游泳、攀爬）。
     * 落地时把所有柱子的"已升高度"清零，下一次滑翔进去又能升 UPDRAFT_LIFT 米
     */
    updraftLift(dt: number, x: number, z: number, gliding: boolean, onGround: boolean): number {
        if (onGround) {
            for (const s of this.states) s.used = 0;
            return 0;
        }
        if (!gliding || !(dt > 0) || !isFinite(dt)) return 0;
        for (const s of this.states) {
            if (UPDRAFT_KINDS.indexOf(s.def.kind) < 0 || !this.columnActive(s)) continue;
            const r = s.def.radius ?? UPDRAFT_RADIUS;
            const dx = x - (s.def.x as number), dz = z - (s.def.z as number);
            if (dx * dx + dz * dz > r * r) continue;
            const rest = UPDRAFT_LIFT - s.used;
            if (rest <= 0) continue;
            const m = Math.min(rest, UPDRAFT_RISE_SPEED * dt);
            s.used += m;
            this.counts.lifted += m;
            return m;
        }
        return 0;
    }

    /**
     * 急流：主角在 (x, z) 的水格上时被冲的速度（米/秒）写进 out，返回 true；不在急流里（或那格已经冻成冰）返回 false、out 置 0。
     * 只对游泳中的主角用（组装根判断 Locomotion.state === "swim"），按 pull(out.x × dt, out.z × dt) 位移
     */
    currentAt(x: number, z: number, out: Vec2): boolean {
        out.x = 0; out.z = 0;
        const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
        for (const s of this.states) {
            const d = s.def;
            if (d.kind !== "rapids" || !d.rect || !d.flow || !inRect(d.rect, gx, gz)) continue;
            const cells = this.opts.cells;
            if (cells && cells.kind(gx, gz) !== Cell.Water) continue;
            const len = Math.hypot(d.flow[0], d.flow[1]);
            if (!(len > 0)) continue;
            out.x = d.flow[0] / len * RAPIDS_PUSH_SPEED;
            out.z = d.flow[1] / len * RAPIDS_PUSH_SPEED;
            return true;
        }
        return false;
    }

    /**
     * 箭的落点（插在地上、水面，或者命中目标的位置；见集成说明里的 ArrowManager 回调）：
     * 风箭吹雾，雷箭在雷暴天引雷，冰箭冻急流。同一支箭只调一次
     */
    arrowImpact(x: number, z: number, element: string | undefined) {
        if (element === "wind") {
            if (this.opts.fog) this.opts.fog.blow(x, z);
        } else if (element === "thunder") {
            if (this.env.weather() === STORM_WEATHER) this.strikeNear(x, z);
        } else if (element === "ice") {
            this.freezeRapids(x, z);
        }
    }

    /** 箭射中了机关的箭靶（MechanismTarget 调；测试可以直接调） */
    arrowHit(id: string, element: string | undefined) {
        const s = this.byId.get(id);
        if (!s || !this.avail(s)) return;
        const d = s.def;
        if (d.kind === "windmill") {
            if (element !== "wind") { this.hint(s, "wind"); return; }
            if (s.left <= 0) s.used = 0;   // 新的一根柱子（正在出的时候再射中只重新计时，已升的高度照算）
            s.left = UPDRAFT_SECONDS;
            s.wasOn = true;
            this.counts.updrafts++;
            if (this.onUpdraft) this.onUpdraft(d);
        } else if (d.kind === "thunderStone") {
            if (s.on) return;
            if (element !== "thunder") { this.hint(s, "thunder"); return; }
            s.on = true;
            this.counts.activations++;
            const cells = this.opts.cells;
            if (d.gate && cells) for (const c of d.gate) cells.setCell(c[0], c[1], GATE_OPEN_CELL);
            this.syncTargets();
            if (this.onActivated) this.onActivated(d);
        }
    }

    destroy() {
        for (const s of this.states) if (s.target) s.target.dead = true;
        this.syncTargets();
        if (this.unregister) { this.unregister(); this.unregister = null; }
    }

    serialize(): MechanismSave {
        const on: string[] = [];
        for (const s of this.states) if (s.on) on.push(s.def.id);
        return { v: FORMAT, on };
    }

    /**
     * 读档：坏数据按新存档。不调回调，也不重新改雷门格子（开门的格子已经在世界改动存档里，WorldEdits 读档时恢复）。
     * 存档里有、但现在摆放里没有的 id 丢掉
     */
    deserialize(data: MechanismSave | undefined): void {
        for (const s of this.states) s.on = false;
        if (data && typeof data === "object" && data.v === FORMAT && Array.isArray(data.on)) {
            for (const id of data.on) {
                const s = typeof id === "string" ? this.byId.get(id) : undefined;
                if (s && (s.def.kind === "thunderStone" || (s.def.kind === "lightningRod" && !s.def.repeat))) s.on = true;
            }
        }
        this.syncTargets();
    }

    /** DEBUG 读数 */
    describe(): string {
        let cols = 0, on = 0;
        for (const s of this.states) {
            if (UPDRAFT_KINDS.indexOf(s.def.kind) >= 0 && this.columnActive(s)) cols++;
            if (s.on) on++;
        }
        const c = this.counts;
        return `机关 ${this.states.length} 个，气流柱 ${cols} 根，已激活 ${on}；升高 ${c.lifted.toFixed(0)} 米，引雷 ${c.strikes}，冻急流 ${c.freezes}`;
    }

    // ───────── 内部 ─────────

    private avail(s: MechState): boolean {
        const b = s.def.needsBoss;
        return !b || this.env.bossDefeated(b);
    }

    private columnActive(s: MechState): boolean {
        const d = s.def;
        if (!isNum(d.x) || !isNum(d.z) || !this.avail(s)) return false;
        if (d.kind === "windmill") return s.left > 0;
        if (d.kind === "updraft") return true;
        if (d.kind !== "thermal" || this.env.weather() !== THERMAL_WEATHER) return false;
        const h = this.env.hour();
        if (!(h >= NOON_FROM_HOUR && h < NOON_TO_HOUR)) return false;
        return this.thermalT % (UPDRAFT_SECONDS + THERMAL_GAP) < UPDRAFT_SECONDS;
    }

    /** 雷暴天雷箭落在 (x, z)：ROD_RANGE 米内最近的一根可用避雷针引雷 */
    private strikeNear(x: number, z: number) {
        let best: MechState | null = null, bestD = ROD_RANGE * ROD_RANGE;
        for (const s of this.states) {
            const d = s.def;
            if (d.kind !== "lightningRod" || !isNum(d.x) || !isNum(d.z) || !this.avail(s)) continue;
            if (d.repeat ? s.cd > 0 : s.on) continue;
            const dx = x - d.x, dz = z - d.z, dd = dx * dx + dz * dz;
            if (dd <= bestD) { bestD = dd; best = s; }
        }
        if (!best) return;
        const first = !best.def.repeat;
        if (best.def.repeat) best.cd = ROD_REPEAT_COOLDOWN;
        else best.on = true;
        // 5.18：第一次引雷打开 gate（和雷石一样改成碎石，永久，走世界改动存档；读档不重写）
        const cells = this.opts.cells;
        if (first && best.def.gate && cells) for (const c of best.def.gate) cells.setCell(c[0], c[1], GATE_OPEN_CELL);
        this.counts.strikes++;
        if (this.onRodStruck) this.onRodStruck(best.def, first);
    }

    /** 冰箭落在 (x, z)：落点在哪段急流（外扩 RAPIDS_HIT_MARGIN 米）里，就把那段的水格全部冻上 */
    private freezeRapids(x: number, z: number) {
        const fz = this.opts.freezer;
        if (!fz) return;
        for (const s of this.states) {
            const d = s.def, r = d.rect;
            if (d.kind !== "rapids" || !r || r.length !== 4) continue;
            const x0 = Math.min(r[0], r[2]) * CELL - RAPIDS_HIT_MARGIN, x1 = (Math.max(r[0], r[2]) + 1) * CELL + RAPIDS_HIT_MARGIN;
            const z0 = Math.min(r[1], r[3]) * CELL - RAPIDS_HIT_MARGIN, z1 = (Math.max(r[1], r[3]) + 1) * CELL + RAPIDS_HIT_MARGIN;
            if (x < x0 || x > x1 || z < z0 || z > z1) continue;
            const n = (Math.abs(r[2] - r[0]) + 1) * (Math.abs(r[3] - r[1]) + 1);
            if (n > RAPIDS_MAX_CELLS) continue;
            let frozen = 0;
            for (let gz = Math.min(r[1], r[3]); gz <= Math.max(r[1], r[3]); gz++) {
                for (let gx = Math.min(r[0], r[2]); gx <= Math.max(r[0], r[2]); gx++) {
                    if (fz.apply("freeze", gx, gz)) frozen++;
                }
            }
            if (frozen > 0) {
                this.counts.freezes++;
                if (this.onRapidsFrozen) this.onRapidsFrozen(d, frozen);
            }
            return;
        }
    }

    private hint(s: MechState, need: string) {
        if (s.sinceHint < MECH_HINT_INTERVAL) return;
        s.sinceHint = 0;
        if (this.onHint) this.onHint(s.def, need);
    }

    /** 箭靶：风车在就挂；雷石在、且没激活才挂 */
    private syncTargets() {
        const host = this.opts.arrows;
        for (const s of this.states) {
            const t = s.target;
            if (!t) continue;
            const want = !t.dead && this.avail(s) && !(s.def.kind === "thunderStone" && s.on);
            if (!host || want === s.registered) continue;
            s.registered = want;
            if (want) host.addArrowTarget(t);
            else host.removeArrowTarget(t);
        }
    }
}

function isNum(v: number | undefined): v is number {
    return typeof v === "number" && isFinite(v);
}

function inRect(r: readonly [number, number, number, number], gx: number, gz: number): boolean {
    return gx >= Math.min(r[0], r[2]) && gx <= Math.max(r[0], r[2]) && gz >= Math.min(r[1], r[3]) && gz <= Math.max(r[1], r[3]);
}
