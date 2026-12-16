/**
 * 昼夜（任务 4.1，设计 07 §3）：按 GameClock 的时刻给出时段光照，驱动平行光（太阳 / 月亮）和夜晚主角身边的柔光，时段切换时回调。
 *
 * - 光照系数：环境光倍数、雾色倍数、雾起始距离倍数（数值在 data/DayNight 的 PERIOD_LIGHT）。时段交界前后各 0.5 游戏小时
 *   （现实 30 秒）内按 smoothstep 过渡，不会在 8:00 一下跳变。系数写进 lighting（同一个对象原地改），组装根把它注入
 *   Weather.lighting；Weather 再照常按 SMOOTH_T 平滑。白天系数全是 1，画面和 4.1 之前一样。
 * - 平行光：清晨到黄昏（5:00–19:00）太阳从东（+X）经南（+Z）转到西（−X），高度角正午最高；夜晚换成月光（冷色、强度 0.25，方向固定）。
 *   日落、日出前后和光照一样过渡（颜色、强度、方向按夜晚权重插值）。颜色是乘在场景原有光色上的倍数（Scene.ls 里是 0.6 灰）。
 * - 柔光：夜晚在主角头顶放一个点光源（PointLightCom，range 12 米），按夜晚权重淡入淡出。高、中画质档开（每帧现读 quality.tier，手机默认中档也有）；
 *   低档不建点光源，夜晚环境光倍数改用 NIGHT_AMBIENT_NO_GLOW（0.45）代替 0.35，保证能看清操作。
 * - 时段回调 onPeriodChanged(period, prev)：每帧比较 clock.phase 和上一帧的时段，不同时回调一次。第一次 update 时 prev 为 null
 *   （读档之后第一帧，告诉监听方当前时段）。读档、跳过时间一下跨过几个时段也只回调一次（按最终时段）；跳过整整一天回到同一时段不回调。
 * - 玩法：monsterAtkMul（夜晚普通怪攻击 ×1.15）、critBonus（黄昏暴击率 +5%）按 clock.phase（不插值）现算，组装根注入
 *   MonsterManager.monsterAtkMul、CombatRules.critBonus。
 *
 * 计时只读 GameClock，不用 Laya.timer / Date.now；update 里不 new（向量、颜色都是成员）。
 * world 层：只 import core/、data/ 和 world/ 自己（不 import game/）。
 */
import { DayPhase, DAWN_START, DAY_START, DUSK_START, HOURS_PER_DAY, NIGHT_START, phaseOf } from "../core/GameClock";
import { quality } from "../core/Quality";
import type { MonsterTier } from "../data/Balance";
import {
    GLOW_COLOR, GLOW_HEIGHT, GLOW_INTENSITY, GLOW_RANGE, MOON_COLOR, MOON_FORWARD, MOON_INTENSITY, NIGHT_AMBIENT_NO_GLOW,
    PERIOD_BLEND_HOURS, PERIOD_LIGHT, PERIOD_SUN, SUN_ARC_TILT_DEG, SUN_MIN_ARC_DEG, SUN_RISE_HOUR, SUN_SET_HOUR,
    duskCritBonus, nightAtkMul,
} from "../data/DayNight";
import type { WeatherLighting } from "./Weather";

/** 时段交界（游戏小时），按一天里的顺序 */
const BOUNDARIES = [DAWN_START, DAY_START, DUSK_START, NIGHT_START];
const DEG = Math.PI / 180;

function smoothstep(t: number): number {
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
}

/** 时刻 hour 的时段混合：from 时段的权重 1 − t、to 时段的权重 t（不在交界附近时 from = to、t = 0） */
export interface PeriodBlend {
    from: DayPhase;
    to: DayPhase;
    t: number;
}

/** 按小时求时段混合（out 原地写入并返回）。hour 超出 [0, 24) 的按一天取模 */
export function periodBlend(hour: number, out: PeriodBlend = { from: "day", to: "day", t: 0 }): PeriodBlend {
    const h = ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
    const half = PERIOD_BLEND_HOURS / 2;
    for (let i = 0; i < BOUNDARIES.length; i++) {
        const b = BOUNDARIES[i];
        // 环形距离：0:00 前后不会出现时段交界，但仍按环形算，保证 hour 接近 24 时不出错
        let d = h - b;
        if (d > HOURS_PER_DAY / 2) d -= HOURS_PER_DAY; else if (d < -HOURS_PER_DAY / 2) d += HOURS_PER_DAY;
        if (d > -half && d < half) {
            out.from = phaseOf((b - half + HOURS_PER_DAY) % HOURS_PER_DAY);
            out.to = phaseOf(b);
            out.t = smoothstep((d + half) / PERIOD_BLEND_HOURS);
            return out;
        }
    }
    const p = phaseOf(h);
    out.from = p; out.to = p; out.t = 0;
    return out;
}

const tmpBlend: PeriodBlend = { from: "day", to: "day", t: 0 };

/** 夜晚的权重 0~1（交界处平滑过渡）：柔光、月光用 */
export function nightWeight(hour: number): number {
    const b = periodBlend(hour, tmpBlend);
    return (b.from === "night" ? 1 - b.t : 0) + (b.to === "night" ? b.t : 0);
}

/**
 * 时刻 hour 的光照系数（out 原地写入并返回）。glow：主角身边有没有柔光（没有时夜晚环境光倍数用 NIGHT_AMBIENT_NO_GLOW）
 */
/** 时段的环境光倍数：夜晚没有柔光时改用 NIGHT_AMBIENT_NO_GLOW（模块级函数，每帧不建闭包，4.1 复核建议 2） */
function ambientOf(p: DayPhase, v: number, glow: boolean): number {
    return p === "night" && !glow ? NIGHT_AMBIENT_NO_GLOW : v;
}

export function lightingAt(hour: number, glow = true,
    out: WeatherLighting = { ambientMul: 1, fogTint: [1, 1, 1], fogStartMul: 1 }): WeatherLighting {
    const b = periodBlend(hour, tmpBlend);
    const A = PERIOD_LIGHT[b.from], B = PERIOD_LIGHT[b.to], t = b.t, s = 1 - t;
    out.ambientMul = ambientOf(b.from, A.ambientMul, glow) * s + ambientOf(b.to, B.ambientMul, glow) * t;
    out.fogStartMul = A.fogStartMul * s + B.fogStartMul * t;
    for (let i = 0; i < 3; i++) out.fogTint[i] = A.fogTint[i] * s + B.fogTint[i] * t;
    return out;
}

/**
 * 太阳光的照射方向（光线前进方向，单位向量，out 原地写入）：5:00 从正东升起，经正南（正午高度角最高），19:00 落到正西。
 * 不在 5:00–19:00 时取最近的端点（夜里由月光接管）。x 分量随时间单调增加（东升西落）
 */
export function sunForward(hour: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const h = ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
    let s = (h - SUN_RISE_HOUR) / (SUN_SET_HOUR - SUN_RISE_HOUR);
    s = s < 0 ? 0 : s > 1 ? 1 : s;
    const az = Math.PI * s;   // 0 = 东，π/2 = 南，π = 西
    const el = (SUN_MIN_ARC_DEG + (SUN_ARC_TILT_DEG - SUN_MIN_ARC_DEG) * Math.sin(az)) * DEG;
    // 太阳所在方向 (cos az · cos el, sin el, sin az · cos el)，光线方向取反
    out.x = -Math.cos(az) * Math.cos(el);
    out.y = -Math.sin(el);
    out.z = -Math.sin(az) * Math.cos(el);
    return out;
}

/** 平行光一帧的状态（纯数据，测试用；DayNight 按它设灯） */
export interface SunState {
    /** 颜色倍数（乘场景原有光色）；夜晚权重高时趋向月光颜色（绝对值，内部已换算成倍数，见 sunStateAt） */
    r: number; g: number; b: number;
    intensity: number;
    /** 照射方向（单位向量） */
    x: number; y: number; z: number;
}

/**
 * 时刻 hour 的平行光（out 原地写入）。base：场景原有光色（月光是绝对颜色，按 base 换算，保证结果 = 月光颜色）。
 * 颜色、强度：太阳按清晨 / 白天 / 黄昏插值，再和月光按夜晚权重插值；方向：太阳方向和月光方向按夜晚权重插值后归一化
 */
/** sunStateAt 的累加缓冲：r、g、b、强度、权重（模块级复用，每帧不分配） */
const sunAcc = [0, 0, 0, 0, 0];
/** 把时段 p 的太阳颜色和强度按权重 k 累加进 acc（夜晚不算，由月光接管） */
function addSun(acc: number[], p: DayPhase, k: number) {
    if (p === "night" || k <= 0) return;
    const s = PERIOD_SUN[p];
    acc[0] += s.tint[0] * k; acc[1] += s.tint[1] * k; acc[2] += s.tint[2] * k; acc[3] += s.intensity * k; acc[4] += k;
}

export function sunStateAt(hour: number, base: { r: number; g: number; b: number }, out: SunState): SunState {
    const b = periodBlend(hour, tmpBlend);
    const w = (b.from === "night" ? 1 - b.t : 0) + (b.to === "night" ? b.t : 0);
    // 太阳部分：去掉夜晚那一侧，剩下的时段按原比例
    const acc = sunAcc;
    acc[0] = acc[1] = acc[2] = acc[3] = acc[4] = 0;
    addSun(acc, b.from, 1 - b.t);
    addSun(acc, b.to, b.t);
    let sr = acc[0], sg = acc[1], sb = acc[2], si = acc[3];
    const sw = acc[4];
    if (sw > 0) { sr /= sw; sg /= sw; sb /= sw; si /= sw; }
    const mr = base.r > 0 ? MOON_COLOR[0] / base.r : 1, mg = base.g > 0 ? MOON_COLOR[1] / base.g : 1, mb = base.b > 0 ? MOON_COLOR[2] / base.b : 1;
    const s = 1 - w;
    out.r = sr * s + mr * w; out.g = sg * s + mg * w; out.b = sb * s + mb * w;
    out.intensity = si * s + MOON_INTENSITY * w;
    sunForward(hour, out);
    const ml = Math.hypot(MOON_FORWARD[0], MOON_FORWARD[1], MOON_FORWARD[2]);
    let x = out.x * s + MOON_FORWARD[0] / ml * w, y = out.y * s + MOON_FORWARD[1] / ml * w, z = out.z * s + MOON_FORWARD[2] / ml * w;
    const l = Math.hypot(x, y, z) || 1;
    out.x = x / l; out.y = y / l; out.z = z / l;
    return out;
}

/**
 * 光线方向 → 节点的欧拉角（度，x = 俯仰、y = 偏航，z = 0）。和 Laya Transform3D 的约定一致：
 * 节点的 forward = 世界矩阵第 3 列取反，平行光沿 forward 照（Scene3D._prepareSceneToRender 用 worldMatrix.getForward）
 */
export function forwardToEuler(f: { x: number; y: number; z: number }, out: { x: number; y: number; z: number }) {
    const y = f.y < -1 ? -1 : f.y > 1 ? 1 : f.y;
    out.x = Math.asin(y) / DEG;
    out.y = Math.atan2(-f.x, -f.z) / DEG;
    out.z = 0;
    return out;
}

/** DayNight 读的时钟（core/GameClock 满足） */
export interface DayNightClock {
    readonly hour: number;
    readonly phase: DayPhase;
}

export class DayNight {
    /** 注入 Weather.lighting 的系数（原地更新，同一个对象） */
    readonly lighting: WeatherLighting = { ambientMul: 1, fogTint: [1, 1, 1], fogStartMul: 1 };
    /** 时段切换回调（组装根转成 timeOfDay 事件）。prev 为 null：第一次 update */
    onPeriodChanged: ((period: DayPhase, prev: DayPhase | null) => void) | null = null;
    /** 上一次 update 的时段（还没 update 过为 null） */
    private last: DayPhase | null = null;

    private sun: Laya.DirectionLightCom | null = null;
    private shadowTier = "";
    private sunNode: Laya.Sprite3D | null = null;
    /** 场景原有光色（attachSun 时记下） */
    private sunBase = { r: 1, g: 1, b: 1 };
    private sunState: SunState = { r: 1, g: 1, b: 1, intensity: 1, x: 0, y: -1, z: 0 };
    private euler: Laya.Vector3 | null = null;

    private scene: Laya.Scene3D | null = null;
    private glowNode: Laya.Sprite3D | null = null;
    private glow: Laya.PointLightCom | null = null;
    private glowPos: Laya.Vector3 | null = null;

    /** 夜晚普通怪攻击倍数（注入 MonsterManager.monsterAtkMul） */
    readonly monsterAtkMul = (tier: MonsterTier | undefined): number => nightAtkMul(this.clock.phase, tier);
    /** 主角暴击率加成（注入 CombatRules.critBonus） */
    readonly critBonus = (): number => duskCritBonus(this.clock.phase);

    constructor(private clock: DayNightClock) { }

    /** 当前时段（玩法用，不插值） */
    get phase(): DayPhase { return this.clock.phase; }

    /**
     * 接上平行光：组装根在 Scene3D 里找名为 "Direction Light" 的节点，取它的 DirectionLightCom。
     * 记下原有颜色作为基准。找不到时不调用即可（只是没有太阳旋转和月光）
     */
    attachSun(node: Laya.Sprite3D, light: Laya.DirectionLightCom) {
        this.sunNode = node;
        this.sun = light;
        this.shadowTier = "";
        const c = light.color;
        this.sunBase = { r: c.r, g: c.g, b: c.b };
        this.euler = new Laya.Vector3();
    }

    /** 允许建夜晚柔光（点光源挂在 scene 下，第一次需要时才建）。不调用就没有柔光 */
    attachGlow(scene: Laya.Scene3D) {
        this.scene = scene;
    }

    /** 高、中画质档开柔光，低档不开（每帧现读档位） */
    private glowAllowed(): boolean {
        return this.scene !== null && quality.tier !== "low";
    }

    /**
     * 每帧调用（在 GameClock.advance 之后、Weather.update 之前）。(px, py, pz)：主角身体中心（柔光跟随用）
     */
    update(px: number, py: number, pz: number) {
        const hour = this.clock.hour;
        const glowOn = this.glowAllowed();
        lightingAt(hour, glowOn, this.lighting);

        // 平行光
        if (this.sun && this.sunNode && this.euler) {
            // 只在换档时调整阴影贴图，避免每帧重建。
            const tier = quality.tier;
            if (this.shadowTier !== tier && Laya.ShadowMode) {
                this.shadowTier = tier;
                this.sun.shadowDistance = tier === "high" ? 66 : 42;
                this.sun.shadowResolution = tier === "high" ? 2048 : 1024;
                this.sun.shadowStrength = 0.72;
                this.sun.shadowMode = tier === "low" ? Laya.ShadowMode.None : Laya.ShadowMode.SoftLow;
            }
            const st = sunStateAt(hour, this.sunBase, this.sunState), base = this.sunBase;
            const r = base.r * st.r, g = base.g * st.g, b = base.b * st.b;
            this.sun.color.setValue(r > 1 ? 1 : r, g > 1 ? 1 : g, b > 1 ? 1 : b, 1);
            this.sun.intensity = st.intensity;
            forwardToEuler(st, this.euler);
            this.sunNode.transform.localRotationEuler = this.euler;
        }

        // 柔光
        const w = glowOn ? nightWeight(hour) : 0;
        if (w > 0.01) {
            if (!this.glow) this.createGlow();
            const n = this.glowNode;
            if (!n.active) n.active = true;
            this.glow.intensity = GLOW_INTENSITY * w;
            this.glowPos.setValue(px, py + GLOW_HEIGHT, pz);
            n.transform.position = this.glowPos;
        } else if (this.glowNode && this.glowNode.active) {
            this.glowNode.active = false;
        }

        // 时段回调
        const p = this.clock.phase;
        if (p !== this.last) {
            const prev = this.last;
            this.last = p;
            if (this.onPeriodChanged) this.onPeriodChanged(p, prev);
        }
    }

    private createGlow() {
        const n = new Laya.Sprite3D("NightGlow");
        const pl = n.addComponent(Laya.PointLightCom);
        pl.range = GLOW_RANGE;
        pl.color.setValue(GLOW_COLOR[0], GLOW_COLOR[1], GLOW_COLOR[2], 1);
        pl.intensity = 0;
        this.scene.addChild(n);
        this.glowNode = n;
        this.glow = pl;
        this.glowPos = new Laya.Vector3();
    }

    /** DEBUG 读数，例如 "夜晚 环境光 ×0.35 柔光 开" */
    describe(): string {
        const name: Record<DayPhase, string> = { dawn: "清晨", day: "白天", dusk: "黄昏", night: "夜晚" };
        const on = this.glowNode && this.glowNode.active;
        return `${name[this.clock.phase]} 环境光 ×${this.lighting.ambientMul.toFixed(2)} 柔光 ${on ? "开" : "关"}`;
    }

    destroy() {
        if (this.glowNode) { this.glowNode.destroy(); this.glowNode = null; this.glow = null; }
        this.onPeriodChanged = null;
    }
}
