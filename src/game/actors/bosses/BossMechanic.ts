/**
 * 首领机制的接口（任务 5.9）：阶段 5 的四个首领（寒潭蛟、古藤之母、镜中客、雷翼苍鹏）各有一套 3.6 的通用技能
 * （扑咬、旋风、召唤、点燃、全场火焰）表达不了的机制：潜水无敌、藤蔓抓人和藤蔓墙、镜像反伤和灵符、空中盘旋和避雷石。
 *
 * 分工：
 * - 机制（本目录的 ColdPoolDragon、VineMother、MirrorGuest、ThunderRoc）是纯逻辑，不依赖 Laya，tools/test/boss5.test.ts 直接测试。
 *   它只通过 MechHost 读写：画预警、打主角、改首领本体（停下、瞬移、离地高度、显隐）、放镜像，以及组装根注入的 BossEnv。
 * - BossController 为每个有机制的首领建一个 MechHost（包一层 Monster、TelegraphPool、安全区标记），
 *   在开战后的每一帧、技能开始和结算（5.9 新加的技能种类）、本体和镜像被打时调用机制（只加了这些入口，见 docs/进度/5.9.md）。
 * - 世界改动（冻湖、藤蔓墙格子）、主角定身、灵视、天气都不在这里做，经 BossEnv 由组装根实现；没注入时对应效果不发生，
 *   首领战照常能打（例如没注入 freezeLake 时冰面不出现，打碎时 playerOnIce 没注入按"不在冰上"）。
 *
 * 计时：update(dt) 的 dt 是敌人 dt（和 BossController.update 相同）。帧循环里不 new：位置都写进预分配的对象。
 * 随机：镜像站位、落雷散布这种影响结果的随机用构造时注入的 rng（BossController 用 core/Rng 的 SeededRng），不用 Math.random。
 */
import type { Vec2 } from "../../../core/Types";
import type { BossLairInfo, BossSkillDef } from "../../../data/Bosses";
import type { BossBrain } from "../BossBrain";

/** 计时的容差（秒），同 BossBrain */
export const MECH_EPS = 1e-6;

/** 预警圈（world/Telegraph 满足这个形状） */
export interface TeleHandle {
    moveTo(x: number, z: number): void;
    setProgress(p: number, dt?: number): void;
    release(): void;
}

/** 首领本体上机制要用的部分（BossController 包一层 Monster） */
export interface MechBody {
    readonly pos: Readonly<Vec2>;
    /** 这一帧停下：不走、不开新的普通攻击（MonsterBrain.stagger(BOSS_HOLD)） */
    hold(): void;
    /** 瞬间移到 (x, z)。snap = true 时落到附近最近的可走格子（落地、换位）；false 时不看可走（空中盘旋） */
    place(x: number, z: number, snap: boolean): void;
    /** 离地高度（米）；0 = 贴地 */
    setAir(h: number): void;
    /** 显示或隐藏模型（潜在水里时隐藏） */
    setVisible(v: boolean): void;
    /** 加移动能力位（寒潭蛟能游泳，data/Abilities 的 ABILITY_BITS） */
    addAbilities(mask: number): void;
}

/** 一个格子（全局格子坐标） */
export interface CellRef {
    gx: number;
    gz: number;
}

/**
 * 组装根注入的外部能力（BossController.bossEnv，见 docs/进度/5.9.md 集成说明）。全部可选。
 */
export interface BossEnv {
    /** 定身主角 t 秒（Player.root；翻滚成功时挣脱） */
    rootPlayer?(t: number): void;
    /** 主角现在是否被定身（Player.rooted）。不注入时按定身时长算满 */
    playerRooted?(): boolean;
    /** 现在是不是雷暴（weatherState.id === "storm"） */
    isStorm?(): boolean;
    /** 灵视现在是否开着（SpiritSight.active） */
    spiritSightActive?(): boolean;
    /** 灵符：给主角 sec 秒灵视（不需要已获得灵视、不耗灵息；SpiritSight 要加入口） */
    grantSpiritSight?(sec: number): void;
    /** 冻湖：把圆里的水格子冻成冰（CellActions "freeze"） */
    freezeLake?(x: number, z: number, r: number): void;
    /** 打碎冰面：把圆里的冰格子恢复成水（CellActions "melt"）。失败、击杀时也会调，用来清掉冰面 */
    shatterLake?(x: number, z: number, r: number): void;
    /** 主角现在是否站在冰面上（主角所在格子是 Cell.Ice）。不注入时按不在冰上 */
    playerOnIce?(): boolean;
    /** 长出一道藤蔓墙：这些格子临时改成藤蔓墙（Cell.VineWall，火箭能烧开） */
    raiseVineWall?(cells: readonly CellRef[]): void;
    /** 收回藤蔓墙：这些格子里还是藤蔓墙的恢复原样（已经被烧掉的不用管） */
    lowerVineWall?(cells: readonly CellRef[]): void;
}

/** BossController 给机制的操作 */
export interface MechHost {
    readonly lair: BossLairInfo;
    /** 主角位置（活引用） */
    readonly player: Readonly<Vec2>;
    readonly brain: BossBrain;
    /** 首领本体；没生成或已死时为 null */
    readonly body: MechBody | null;
    readonly env: BossEnv;
    /** 当前技能的预警圈：跟着前摇进度长满，结算或取消时 BossController 收起。池满时不画（照常结算） */
    skillTele(x: number, z: number, r: number): void;
    /** 机制自己管的预警圈（打碎冰面等），用完要 release。池满时返回 null */
    tele(x: number, z: number, r: number): TeleHandle | null;
    /** 显示第 i 个蓝色标记（灵符、避雷石）。阶段切换时会被收起，所以要一直显示的每帧调一次 */
    marker(i: number, x: number, z: number, r: number): void;
    hideMarker(i: number): void;
    /** 打主角：首领攻击 × attackMul（狂暴 × 雷暴）× mul，from 是伤害来源位置 */
    hitPlayer(mul: number, from: Readonly<Vec2>): void;
    /** 直接伤害首领本体（引雷）：走 BossBrain.damage（阶段阈值、无敌照常）和命中事件 */
    hurtBody(amount: number): void;
    /** 在 (x, z) 附近的可走格子放第 i 个镜像（已有的先收起）。放不下（周围不可走）返回 false */
    spawnDecoy(i: number, x: number, z: number): boolean;
    /** 收起第 i 个镜像；shatter = 播碎掉的动画 */
    removeDecoy(i: number, shatter: boolean): void;
    /** 第 i 个镜像的位置；没有返回 null */
    decoyPos(i: number): Readonly<Vec2> | null;
    /** 显示或隐藏第 i 个镜像的模型（灵视下看不见镜像） */
    setDecoyVisible(i: number, v: boolean): void;
}

/** 一个首领的机制。BossController 只在战斗中（fighting）调用 update、技能和受击回调 */
export interface BossMechanic {
    /** 本体刚生成（还没开战） */
    onSpawn(h: MechHost): void;
    /** 战斗中每帧（敌人 dt），在技能推进之后调用 */
    update(dt: number, h: MechHost): void;
    /** 这个技能现在能不能放（例如冰面还在时不再冻湖）；轮到它时不能放就跳过 */
    usable(s: BossSkillDef, h: MechHost): boolean;
    /** 5.9 新技能种类的前摇开始 */
    startSkill(s: BossSkillDef, h: MechHost): void;
    /** 5.9 新技能种类的结算 */
    resolveSkill(s: BossSkillDef, h: MechHost): void;
    /** 本体被打中，实际扣了 dealt 点生命（dealt > 0 才调） */
    onBodyHit(dealt: number, h: MechHost): void;
    /** 第 i 个镜像被打中（箭、燃烧、反应） */
    onDecoyHit(i: number, h: MechHost): void;
    /** 第 i 个镜像的普通扑咬咬中主角 */
    onDecoyBite(i: number, h: MechHost): void;
    /** 战斗结束（失败、脱战、击杀、收起本体）：撤掉世界改动、预警、镜像、标记，回到开战前 */
    reset(h: MechHost): void;
    /** DEBUG 读数 */
    describe(): string;
}

/** 默认什么都不做的机制，四个首领在它上面覆盖用到的回调 */
export abstract class MechanicBase implements BossMechanic {
    onSpawn(_h: MechHost): void { }
    update(_dt: number, _h: MechHost): void { }
    usable(_s: BossSkillDef, _h: MechHost): boolean { return true; }
    startSkill(_s: BossSkillDef, _h: MechHost): void { }
    resolveSkill(_s: BossSkillDef, _h: MechHost): void { }
    onBodyHit(_dealt: number, _h: MechHost): void { }
    onDecoyHit(_i: number, _h: MechHost): void { }
    onDecoyBite(_i: number, _h: MechHost): void { }
    reset(_h: MechHost): void { }
    describe(): string { return ""; }
}

// ───────────────────────── 几何（纯函数） ─────────────────────────

/** (x, z) 到 (px, pz) 的单位方向写进 out；两点重合时取 +X。返回距离 */
export function dirTo(x: number, z: number, px: number, pz: number, out: Vec2): number {
    const dx = px - x, dz = pz - z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1e-6) { out.x = dx / d; out.z = dz / d; } else { out.x = 1; out.z = 0; }
    return d;
}

/**
 * 一条线上的 n 个圈心（冰息、藤蔓墙）：从 (x, z) 沿方向 (dx, dz) 走 start、start + step、… 处，写进 out[offset] 起的 n 项。
 * 返回写入的个数（不超过 out 剩下的长度）
 */
export function lineCircles(x: number, z: number, dx: number, dz: number, start: number, step: number, n: number,
    out: Vec2[], offset = 0): number {
    const m = Math.max(0, Math.min(n, out.length - offset));
    for (let k = 0; k < m; k++) {
        const d = start + step * k;
        out[offset + k].x = x + dx * d;
        out[offset + k].z = z + dz * d;
    }
    return m;
}

/** (px, pz) 在第 from 到第 n − 1 个圈（圆心 c[i]、半径 r）里的任意一个里（含边界） */
export function inAnyCircle(px: number, pz: number, c: readonly Vec2[], n: number, r: number, from = 0): boolean {
    for (let i = from; i < n; i++) {
        const dx = px - c[i].x, dz = pz - c[i].z;
        if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
}

/** 圆心 (cx, cz)、半径 r 的圆上从角度 a0（弧度）起均匀分布的 n 个点，写进 out 的前 n 项。返回个数 */
export function ringPoints(cx: number, cz: number, r: number, n: number, a0: number, out: Vec2[]): number {
    const m = Math.min(n, out.length);
    for (let k = 0; k < m; k++) {
        const a = a0 + Math.PI * 2 * k / n;
        out[k].x = cx + Math.cos(a) * r;
        out[k].z = cz + Math.sin(a) * r;
    }
    return m;
}

/**
 * 线段 (x0, z0)→(x1, z1) 经过的格子（藤蔓墙）。cell 是格子边长（米），按半格的步长采样，去重，顺序从起点到终点。
 * 格子中心离 (avoidX, avoidZ) 不到 avoidR 米的不要（不把主角关在墙里）。只在技能结算时调用（会 new 数组）
 */
export function wallCells(x0: number, z0: number, x1: number, z1: number, cell: number,
    avoidX: number, avoidZ: number, avoidR: number): CellRef[] {
    const out: CellRef[] = [];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(len / (cell / 2)));
    let lastX = NaN, lastZ = NaN;
    for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const gx = Math.floor((x0 + (x1 - x0) * t) / cell), gz = Math.floor((z0 + (z1 - z0) * t) / cell);
        if (gx === lastX && gz === lastZ) continue;
        lastX = gx; lastZ = gz;
        if (out.some(c => c.gx === gx && c.gz === gz)) continue;
        const cx = (gx + 0.5) * cell, cz = (gz + 0.5) * cell;
        if (Math.hypot(cx - avoidX, cz - avoidZ) < avoidR) continue;
        out.push({ gx, gz });
    }
    return out;
}

/** 新建 n 个 {x: 0, z: 0}（构造时预分配用） */
export function vecs(n: number): Vec2[] {
    const out: Vec2[] = [];
    for (let i = 0; i < n; i++) out.push({ x: 0, z: 0 });
    return out;
}

/** 首领表里某种技能的 count 最大值（预分配圈心数组用）；没有这种技能为 0 */
export function maxCount(skills: Readonly<Record<string, BossSkillDef>>, kind: BossSkillDef["kind"], field: "count" | "stormCount" = "count"): number {
    let n = 0;
    for (const id of Object.keys(skills)) {
        const s = skills[id];
        if (s.kind === kind) n = Math.max(n, s[field] ?? 0);
    }
    return n;
}
