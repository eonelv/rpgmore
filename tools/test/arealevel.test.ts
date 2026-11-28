/**
 * 任务 3.1 的单元测试：区域等级（data/Areas.ts、game/world/AreaLevel.ts）。
 * 设计数值用字面量断言（计划修订 #51）：等级段来自设计 02 §5，外圈公式 60 + 6 × (t − 1) 来自设计 15 §2，
 * 四域"靠近中间一侧 38，最外侧 52"来自设计 02 §5 / 设计 08 §13。
 */
import { test, assert } from "./run.ts";
import {
    areaLevelAt, areaLevelInfo, clearBossLairs, describeAreaLevel, newAreaLevelInfo, roadDistance, setBossLair, unitTier,
} from "../../src/game/world/AreaLevel.ts";
import { HOME_AREA_BANDS, HOME_DOMAIN_BAND, HOME_SEAM_BAND, areaDepth, bossProximity, levelInBand, outerBaseLevel } from "../../src/data/Areas.ts";
import { AREA, SEAM_HALF, Slot, UNIT, newAreaRef, unwarp, warped } from "../../src/world/Biome.ts";
import { areaName } from "../../src/world/Areas.ts";
import { onRegularRoad, spawnWorldPoint } from "../../src/world/WorldGen.ts";

/** 设计 02 §5 的等级段（字面量） */
const BANDS: Record<string, [number, number]> = {
    长风原: [1, 6], 赤枫丘: [6, 12], 明月湖: [10, 16], 迷雾林: [14, 20], 栖霞谷: [18, 24],
    苍龙岭: [20, 28], 落日原: [24, 30], 乱石林: [28, 34], 落星泽: [32, 38],
};

/** 扭曲坐标 (x,z) 对应的世界坐标 */
function world(x: number, z: number): { x: number; z: number } {
    unwarp(x, z);
    return { x: warped.x, z: warped.z };
}

/** 扭曲坐标里矩形 [x0,x1)×[z0,z1) 的 n×n 网格（世界坐标处取样），返回每个点的明细 */
function sample(x0: number, z0: number, x1: number, z1: number, n: number,
    visit: (wx: number, wz: number, info: ReturnType<typeof newAreaLevelInfo>) => void): void {
    const info = newAreaLevelInfo();
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            // 世界坐标网格：区域边界扭曲最多 ±220 米，直接在世界坐标里撒点，按 areaOf 的结果归类
            const wx = x0 + (x1 - x0) * (i + 0.5) / n, wz = z0 + (z1 - z0) * (j + 0.5) / n;
            visit(wx, wz, areaLevelInfo(wx, wz, info));
        }
    }
}

test("等级段表和设计 02 §5 一致，名字和 world/Areas 的区域名一致", () => {
    assert.equal(HOME_AREA_BANDS.length, 9);
    const ref = newAreaRef();
    for (let s = 0; s < 9; s++) {
        ref.slot = s; ref.ux = 0; ref.uz = 0;
        const b = HOME_AREA_BANDS[s];
        assert.equal(b.name, areaName(ref), `slot ${s}`);
        assert.deepEqual([b.lo, b.hi], BANDS[b.name], b.name);
    }
    assert.deepEqual([HOME_DOMAIN_BAND.lo, HOME_DOMAIN_BAND.hi], [38, 52]);
    assert.deepEqual([HOME_SEAM_BAND.lo, HOME_SEAM_BAND.hi], [52, 60]);
});

test("外圈单元公式 60 + 6 × (t − 1)、层级 |ux| + |uz|", () => {
    assert.equal(outerBaseLevel(1), 60);
    assert.equal(outerBaseLevel(2), 66);
    assert.equal(outerBaseLevel(3), 72);
    assert.equal(outerBaseLevel(10), 114);
    assert.equal(unitTier(0, 0), 0);
    assert.equal(unitTier(1, 0), 1);
    assert.equal(unitTier(-1, 1), 2);
    assert.equal(unitTier(0, -3), 3);
});

test("levelInBand：两端取到下限和上限，段内每个等级都能取到，越界夹住", () => {
    assert.equal(levelInBand(1, 6, 0), 1);
    assert.equal(levelInBand(1, 6, 1), 6);
    assert.equal(levelInBand(1, 6, -3), 1);
    assert.equal(levelInBand(1, 6, 7), 6);
    assert.equal(levelInBand(1, 6, NaN), 1);
    // 6 个等级各占 1/6 宽：0.15 还是 1 级，0.85 已经是 6 级（四舍五入的话两端只有半格宽，分别是 2 级、5 级）
    assert.equal(levelInBand(1, 6, 0.15), 1);
    assert.equal(levelInBand(1, 6, 0.17), 2);
    assert.equal(levelInBand(1, 6, 0.85), 6);
    const seen = new Set<number>();
    for (let k = 0; k <= 600; k++) seen.add(levelInBand(6, 12, k / 600));
    assert.deepEqual([...seen].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12]);
});

test("插值公式（设计 02 §5）：深度 = √(中心项 × 道路项)；有巢穴时 max(0.75 × 它, 首领项)", () => {
    assert.equal(areaDepth(0, 1, null), 0);
    assert.equal(areaDepth(1, 0, null), 0);
    assert.equal(areaDepth(1, 1, null), 1);
    assert.equal(areaDepth(0.25, 1, null), 0.5);
    assert.equal(areaDepth(0.5, 0.5, null), 0.5);
    assert.equal(areaDepth(1, 1, 0), 0.75);
    assert.equal(areaDepth(0, 0, 0.9), 0.9);
    assert.equal(bossProximity(0), 1);
    assert.equal(bossProximity(80), 1);
    assert.equal(bossProximity(390), 0.5);
    assert.equal(bossProximity(700), 0);
});

test("出生单元中间 9 个区域：每个采样点都在本区域的等级段内，而且段的两端都取得到", () => {
    const seen = new Map<number, Set<number>>();
    // 出生单元中间 3×3 区域在扭曲坐标里是 [-1.5A, 1.5A]²，世界坐标多撒 300 米
    const H = 1.5 * AREA + 300;
    sample(-H, -H, H, H, 160, (wx, wz, r) => {
        const a = r.area;
        if (a.ux !== 0 || a.uz !== 0 || a.slot >= Slot.North) return;
        const band = BANDS[areaName(a)];
        assert.ok(Number.isInteger(r.level), `${wx},${wz} 不是整数`);
        assert.ok(r.level >= band[0] && r.level <= band[1], `${areaName(a)} (${wx},${wz}) 等级 ${r.level}`);
        let s = seen.get(a.slot);
        if (!s) seen.set(a.slot, s = new Set());
        s.add(r.level);
    });
    assert.equal(seen.size, 9);
    for (const [slot, s] of seen) {
        const band = BANDS[HOME_AREA_BANDS[slot].name];
        assert.ok(s.has(band[0]) && s.has(band[1]), `${HOME_AREA_BANDS[slot].name} 取到 ${[...s].sort((a, b) => a - b)}`);
    }
});

test("长风原出生点是 1 级，赤枫丘中心是 6 级", () => {
    const sp = spawnWorldPoint();
    assert.equal(areaLevelAt(sp.x, sp.z), 1);
    const c = world(0, AREA);
    assert.equal(areaLevelAt(c.x, c.z), 6);
    assert.equal(describeAreaLevel(sp.x, sp.z), "长风原 · 等级 1（段 1–6）");
});

test("道路路面上取等级段下限（长风原、赤枫丘、明月湖）", () => {
    let roads = 0;
    const H = 1.5 * AREA;
    sample(-H, -H, H, H, 200, (wx, wz, r) => {
        if (r.area.ux !== 0 || r.area.uz !== 0) return;
        const name = areaName(r.area);
        if (name !== "长风原" && name !== "赤枫丘" && name !== "明月湖") return;
        if (!onRegularRoad(wx, wz)) return;
        roads++;
        assert.equal(roadDistance(wx, wz), 0);
        assert.equal(r.level, BANDS[name][0], `${name} 路面 (${wx},${wz})`);
    });
    assert.ok(roads > 50, `路面采样点太少：${roads}`);
    // 离路有确定距离的点（长风原里一个不在路面、远离中心的点）：道路项不是 0，等级抬到段中段。
    // 固定世界坐标，期望值写字面量——这样改 ROAD_NEAR / ROAD_FAR / 开方公式都会被测出来
    // （只测路面上距离 0 的点抓不到 ROAD_NEAR 的变异，复核意见建议 4）。
    const info = newAreaLevelInfo();
    const off = areaLevelInfo(-620, -700, info);
    assert.equal(areaName(off.area), "长风原");
    assert.equal(onRegularRoad(-620, -700), false);
    assert.equal(roadDistance(-620, -700), 108);  // 到 512 米网格线 x = -512 的距离
    // 中心项 1（离中心 925 米 > CENTER_FAR 768）、道路项 ramp(108, 24, 200) = 0.4773，
    // 深度 = √(1 × 0.4773) = 0.6909，levelInBand(1, 6, 0.6909) = 1 + ⌊0.6909 × 6⌋ = 5
    assert.equal(off.level, 5);
});

test("四域：靠近中间一侧 38，最外侧 52，域内都在 38–52", () => {
    // 北域：扭曲坐标 z 从 -1.5A（挨着中间区域）到 -(UNIT/2 − SEAM_HALF)（挨着界山）
    const inner = world(0, -1.5 * AREA - 8), outer = world(0, -(UNIT / 2 - SEAM_HALF) + 8);
    assert.equal(areaLevelAt(inner.x, inner.z), 38);
    assert.equal(areaLevelAt(outer.x, outer.z), 52);
    const e = world(1.5 * AREA + 8, 0), w = world(-(UNIT / 2 - SEAM_HALF) + 8, 0);
    assert.equal(areaLevelAt(e.x, e.z), 38);
    assert.equal(areaLevelAt(w.x, w.z), 52);
    let n = 0;
    const H = UNIT / 2 - SEAM_HALF;
    sample(-H, -H, H, H, 120, (_x, _z, r) => {
        if (r.area.ux !== 0 || r.area.uz !== 0 || r.area.slot < Slot.North || r.area.slot > Slot.West) return;
        n++;
        assert.ok(r.level >= 38 && r.level <= 52, `四域等级 ${r.level}`);
    });
    assert.ok(n > 1000, `四域采样点太少：${n}`);
});

test("出生单元的界山 52–60，山脊 60；外圈界山按较低的一层", () => {
    const ridge = world(UNIT / 2, 0), foot = world(UNIT / 2 - SEAM_HALF + 4, 0);
    assert.equal(areaLevelAt(ridge.x, ridge.z), 60);
    assert.equal(areaLevelAt(foot.x, foot.z), 52);
    // 第 1 层和第 2 层之间的界山（单元 (1,0) 东边）：66 + [8, 10] → 68–70，山脊 70
    const r12 = world(1.5 * UNIT, 0);
    assert.equal(areaLevelAt(r12.x, r12.z), 70);
    const info = newAreaLevelInfo();
    for (let k = 0; k < 400; k++) {
        const p = world(UNIT / 2 + (k / 400 - 0.5) * 2 * SEAM_HALF, (k % 20 - 10) * 200);
        const r = areaLevelInfo(p.x, p.z, info);
        if (r.area.slot !== Slot.SeamX) continue;
        assert.ok(r.level >= 52 && r.level <= 60, `界山等级 ${r.level}`);
    }
});

test("外圈单元第 1 层（60–64）、第 2 层（66–70）", () => {
    // 单元 (1,0) 中间的长风原位置：中心 60
    const c1 = world(UNIT, 0);
    assert.equal(areaLevelAt(c1.x, c1.z), 60);
    // 单元 (2,0)、(1,1)：第 2 层，中心 66
    const c2 = world(2 * UNIT, 0), c2b = world(UNIT, UNIT);
    assert.equal(areaLevelAt(c2.x, c2.z), 66);
    assert.equal(areaLevelAt(c2b.x, c2b.z), 66);
    // 第 1 层四域 64–68，第 2 层四域 70–74
    const d1 = world(UNIT, -(UNIT / 2 - SEAM_HALF) + 8), d2 = world(2 * UNIT, -1.5 * AREA - 8);
    assert.equal(areaLevelAt(d1.x, d1.z), 68);
    assert.equal(areaLevelAt(d2.x, d2.z), 70);
    // 整个单元的中间区域都在段内
    for (const [ux, lo, hi] of [[1, 60, 64], [2, 66, 70]]) {
        const H = 1.5 * AREA;
        const seen = new Set<number>();
        sample(ux * UNIT - H, -H, ux * UNIT + H, H, 80, (_x, _z, r) => {
            if (r.area.ux !== ux || r.area.uz !== 0 || r.area.slot >= Slot.North) return;
            assert.ok(r.level >= lo && r.level <= hi, `第 ${ux} 层 等级 ${r.level}`);
            seen.add(r.level);
        });
        assert.ok(seen.has(lo) && seen.has(hi), `第 ${ux} 层取到 ${[...seen]}`);
    }
});

test("确定性：同一个点多次查询、中间穿插远处查询（缓存被挤掉），结果相同", () => {
    const pts: number[] = [];
    for (let i = 0; i < 2000; i++) pts.push(((i * 7919) % 4000) - 2000, ((i * 104729) % 4000) - 2000);
    const a = pts.map((_, i) => i % 2 === 0 ? areaLevelAt(pts[i], pts[i + 1]) : 0);
    for (let i = 0; i < 3000; i++) areaLevelAt(50000 + i * 97, -40000 + i * 61);
    const b = pts.map((_, i) => i % 2 === 0 ? areaLevelAt(pts[i], pts[i + 1]) : 0);
    assert.deepEqual(a, b);
    // 固定点的字面量：出生点 1
    const sp = spawnWorldPoint();
    assert.equal(areaLevelAt(sp.x, sp.z), 1);
});

test("首领巢穴注入：巢穴处取上限，注销后恢复；只影响巢穴所在的区域", () => {
    clearBossLairs();
    const c = world(0, AREA);                     // 赤枫丘中心
    const home = spawnWorldPoint();
    assert.equal(areaLevelAt(c.x, c.z), 6);
    const off = setBossLair(c.x, c.z);
    assert.equal(areaLevelAt(c.x, c.z), 12);
    assert.equal(areaLevelAt(c.x + 60, c.z), 12);  // 巢穴核心 80 米内
    assert.equal(areaLevelAt(home.x, home.z), 1);  // 长风原不受影响
    off();
    assert.equal(areaLevelAt(c.x, c.z), 6);
    // 巢穴放在赤枫丘北边界内 30 米，边界另一侧 30 米（长风原）不受影响
    const lair = world(0, 0.5 * AREA + 30), across = world(0, 0.5 * AREA - 30);
    const info = newAreaLevelInfo();
    assert.equal(areaName(areaLevelInfo(lair.x, lair.z, info).area), "赤枫丘");
    assert.equal(areaName(areaLevelInfo(across.x, across.z, info).area), "长风原");
    const before = areaLevelAt(across.x, across.z);
    const off2 = setBossLair(lair.x, lair.z);
    assert.equal(areaLevelAt(lair.x, lair.z), 12);
    assert.equal(areaLevelAt(across.x, across.z), before);
    off2();
    clearBossLairs();
});
