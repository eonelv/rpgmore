/**
 * 迷雾林雾区（任务 5.11，设计 08 §7、05 §4.8、07 §4.1）。
 *
 * - 雾区是摆放的圆（data/Mechanisms 的 FogZoneDef）。主角所在位置的浓度 0~1：圆内 1，边缘 FOG_ZONE_EDGE 米内线性降到 0，
 *   多个雾区取最大值。浓度交给 world/Weather 的局部雾入口（localFog），起雾距离往 FOG_ZONE_START（15 米）、
 *   过渡长度往 FOG_ZONE_RANGE 拉，Weather 自己按 SMOOTH_T 平滑，进出雾区不突变。
 * - 风箭吹雾：blow(x, z) 记一个吹散点，FOG_BLOW_RADIUS（30 米）内浓度为 0，持续 FOG_BLOW_SECONDS（15 秒）；
 *   雾天（天气 "fog"）持续时间 × FOG_WEATHER_BLOW_MUL。吹散点预分配 FOG_BLOW_MAX 个，满了顶掉剩余时间最短的。
 *   离所有雾区都远（超过雾区半径 + 吹散半径）的落点不记。
 * - 首领后雾散一半：FogZoneDef.clearedBy 的首领打败后（注入的 bossDefeated 查询，每次现读），这个雾区浓度 × FOG_BOSS_CLEAR_MUL。
 * - inFog(x, z)：浓度 ≥ FOG_DENSE_THRESHOLD，给雾狼"雾中隐身"之类的判断用（接不接由组装根决定）。
 *
 * 计时用玩法 dt（timeScale.scaled，和箭一致；实现计划 §3.1 第 11 条）。临时状态，不存档（读档后雾照常，吹散点清空）。
 * 不依赖 Laya，可在 Node 里测试。
 */
import {
    FOG_BLOW_MAX, FOG_BLOW_RADIUS, FOG_BLOW_SECONDS, FOG_BOSS_CLEAR_MUL, FOG_DENSE_THRESHOLD, FOG_WEATHER, FOG_WEATHER_BLOW_MUL,
    FOG_ZONE_EDGE, FOG_ZONE_RANGE, FOG_ZONE_START, FogZoneDef,
} from "../../data/Mechanisms";

/** 雾区要读的外部状态（组装根注入；每次现读） */
export interface FogEnv {
    /** 当前天气 id（WeatherState.id） */
    weather(): string;
    /** 首领打过没有（BossRecords.defeated） */
    bossDefeated(id: string): boolean;
}

/** 局部雾的写入方（world/Weather 满足） */
export interface LocalFogTarget {
    localFog: number;
    localFogStart: number;
    localFogRange: number;
}

/** 一个吹散点（预分配，left ≤ 0 = 空位） */
interface Blow {
    x: number;
    z: number;
    left: number;
}

const NO_ENV: FogEnv = { weather: () => "clear", bossDefeated: () => false };

export class FogZones {
    private readonly zones: readonly FogZoneDef[];
    private readonly blows: Blow[] = [];
    /** 累计吹散次数（DEBUG、测试） */
    blowCount = 0;

    /**
     * @param zones 雾区（5.18 摆放）。半径不大于 FOG_ZONE_EDGE、id 重复的会被 check 报出来，这里不拦
     * @param env 天气、首领查询；不给时按晴天、首领都没打过
     */
    constructor(zones: readonly FogZoneDef[], private env: FogEnv = NO_ENV) {
        this.zones = zones.slice();
        for (let i = 0; i < FOG_BLOW_MAX; i++) this.blows.push({ x: 0, z: 0, left: 0 });
    }

    /** 雾区数量 */
    get count(): number { return this.zones.length; }

    /** 正在生效的吹散点数量 */
    get activeBlows(): number {
        let n = 0;
        for (const b of this.blows) if (b.left > 0) n++;
        return n;
    }

    /** 摆放数据的检查：返回错误列表（空 = 没问题）。5.18 摆完调一次，configCheck 也可以用 */
    static check(zones: readonly FogZoneDef[]): string[] {
        const errors: string[] = [];
        const seen = new Set<string>();
        for (const z of zones) {
            if (seen.has(z.id)) errors.push(`雾区 ${z.id}：id 重复`);
            seen.add(z.id);
            if (!(z.radius > FOG_ZONE_EDGE)) errors.push(`雾区 ${z.id}：半径 ${z.radius} 不大于边缘过渡带 ${FOG_ZONE_EDGE}`);
            if (!isFinite(z.x) || !isFinite(z.z)) errors.push(`雾区 ${z.id}：坐标不是有限数`);
        }
        return errors;
    }

    /**
     * 风箭落点（命中怪物或插在地上）：记一个吹散点。
     * 返回 true = 记下了；离所有雾区都太远返回 false
     */
    blow(x: number, z: number): boolean {
        if (!this.nearAnyZone(x, z)) return false;
        let slot = this.blows[0];
        for (const b of this.blows) {
            if (b.left <= 0) { slot = b; break; }
            if (b.left < slot.left) slot = b;
        }
        slot.x = x;
        slot.z = z;
        slot.left = this.env.weather() === FOG_WEATHER ? FOG_BLOW_SECONDS * FOG_WEATHER_BLOW_MUL : FOG_BLOW_SECONDS;
        this.blowCount++;
        return true;
    }

    /** 每帧调用，dt = 玩法 dt。吹散点倒计时 */
    update(dt: number) {
        if (!(dt > 0) || !isFinite(dt)) return;
        for (const b of this.blows) if (b.left > 0) b.left -= dt;
    }

    /** (x, z) 处没吹散时的雾浓度 0~1（含首领后减半） */
    zoneDensity(x: number, z: number): number {
        let best = 0;
        for (const zd of this.zones) {
            const d = Math.hypot(x - zd.x, z - zd.z);
            if (d >= zd.radius) continue;
            const inner = zd.radius - FOG_ZONE_EDGE;
            let k = d <= inner ? 1 : (zd.radius - d) / FOG_ZONE_EDGE;
            if (zd.clearedBy && this.env.bossDefeated(zd.clearedBy)) k *= FOG_BOSS_CLEAR_MUL;
            if (k > best) best = k;
        }
        return best;
    }

    /** (x, z) 在不在某个吹散点的范围里 */
    blown(x: number, z: number): boolean {
        const r2 = FOG_BLOW_RADIUS * FOG_BLOW_RADIUS;
        for (const b of this.blows) {
            if (b.left <= 0) continue;
            const dx = x - b.x, dz = z - b.z;
            if (dx * dx + dz * dz <= r2) return true;
        }
        return false;
    }

    /** (x, z) 处实际的雾浓度 0~1：吹散范围内为 0 */
    densityAt(x: number, z: number): number {
        const k = this.zoneDensity(x, z);
        return k > 0 && this.blown(x, z) ? 0 : k;
    }

    /** (x, z) 算不算"在雾里"（浓度 ≥ FOG_DENSE_THRESHOLD） */
    inFog(x: number, z: number): boolean {
        return this.densityAt(x, z) >= FOG_DENSE_THRESHOLD;
    }

    /** 把主角所在位置 (x, z) 的雾写给 Weather（每帧，在 weather.update 之前调用） */
    apply(target: LocalFogTarget, x: number, z: number) {
        target.localFog = this.densityAt(x, z);
        target.localFogStart = FOG_ZONE_START;
        target.localFogRange = FOG_ZONE_RANGE;
    }

    /** 清掉所有吹散点（读档、传送后由组装根调用；不调也只是多留十几秒） */
    clearBlows() {
        for (const b of this.blows) b.left = 0;
    }

    /** DEBUG 读数 */
    describe(x: number, z: number): string {
        return `雾区 ${this.zones.length} 个，吹散点 ${this.activeBlows} 个，此处浓度 ${this.densityAt(x, z).toFixed(2)}`;
    }

    private nearAnyZone(x: number, z: number): boolean {
        for (const zd of this.zones) {
            if (Math.hypot(x - zd.x, z - zd.z) < zd.radius + FOG_BLOW_RADIUS) return true;
        }
        return false;
    }
}
