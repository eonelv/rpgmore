/**
 * 5.18 验收第 2 项：湖心岛按灵息分段的连通检查（levelCheck 的 swimBudgetUnreachable、minSwimSegment）。
 * 用合成网格：一条 z 方向 5 格宽的水道，两边是山，西岸是起点，东岸是目标，中间两座 3 格宽的小岛。
 */
import { test, assert } from "./run.ts";
import { Cell, CELL } from "../../src/world/WorldConfig.ts";
import { BASE_STAMINA } from "../../src/data/Balance.ts";
import { SWIM_SPEED, SWIM_STAMINA_RATE } from "../../src/data/Locomotion.ts";
import type { NavGrid } from "../../src/world/NavGrid.ts";
import { minSwimSegment, SWIM_FULL_METERS, SWIM_REST_BUDGET, SWIM_SEGMENT_MAX_CELLS, swimBudgetUnreachable } from "../levelCheck.ts";

/** 水道 gx 1..99，gz 0..4；gx ≤ 0 是西岸，gx ≥ 100 是东岸；islets 是小岛的 gx 区间 */
function lake(islets: [number, number][]): NavGrid {
    const kind = (gx: number, gz: number) => {
        if (gz < 0 || gz > 4) return Cell.Mountain;
        if (gx <= 0 || gx >= 100) return Cell.Grass;
        for (const [a, b] of islets) if (gx >= a && gx <= b) return Cell.Sand;
        return Cell.Water;
    };
    return { kind } as unknown as NavGrid;
}
const START = { x: -10 * CELL, z: 2.5 * CELL };
const LAIR = { label: "巢穴", x: 110 * CELL, z: 2.5 * CELL };
const TWO: [number, number][] = [[30, 32], [63, 65]];

test("灵息常量：100 ÷ 8 × 9 = 112.5 米，每段上限 80% → 45 格（90 米）", () => {
    assert.equal(BASE_STAMINA, 100);
    assert.equal(SWIM_STAMINA_RATE, 8);
    assert.equal(SWIM_SPEED, 9);
    assert.equal(SWIM_FULL_METERS, 112.5);
    assert.equal(SWIM_REST_BUDGET, 0.8);
    assert.equal(SWIM_SEGMENT_MAX_CELLS, 45);
});

test("两座小岛：水段 29 + 30 + 34 格，每段 ≤ 45 格，带游泳到得了；不带游泳到不了", () => {
    const nav = lake(TWO);
    assert.deepEqual(swimBudgetUnreachable(nav, START, [LAIR], SWIM_SEGMENT_MAX_CELLS), []);
    assert.equal(minSwimSegment(nav, START, LAIR), 34, "最长一段 66..99");
    assert.deepEqual(swimBudgetUnreachable(nav, START, [LAIR], 0), ["巢穴"], "不带游泳");
    assert.deepEqual(swimBudgetUnreachable(nav, START, [LAIR], 33), ["巢穴"], "上限比最长一段少 1 格就到不了");
});

test("反例：去掉任一座小岛，最长一段超过 45 格，按灵息游不过去（普通四邻接仍然连通）", () => {
    for (const [kept, need] of [[[TWO[1]], 62], [[TWO[0]], 67]] as [[number, number][], number][]) {
        const nav = lake(kept);
        assert.deepEqual(swimBudgetUnreachable(nav, START, [LAIR], SWIM_SEGMENT_MAX_CELLS), ["巢穴"], JSON.stringify(kept));
        assert.equal(minSwimSegment(nav, START, LAIR), need, JSON.stringify(kept));
        assert.deepEqual(swimBudgetUnreachable(nav, START, [LAIR], 300), [], "不限灵息时连通");
    }
    assert.equal(minSwimSegment(lake([]), START, LAIR), 99, "没有小岛：整条 99 格");
});

test("上岸清零：同样的总水量，切成两段就过得去、连成一段就过不去", () => {
    const split = lake([[45, 45]]);   // 44 + 54
    assert.equal(minSwimSegment(split, START, LAIR), 54);
    const even = lake([[40, 40], [80, 80]]);   // 39 + 39 + 19
    assert.equal(minSwimSegment(even, START, LAIR), 39);
});
