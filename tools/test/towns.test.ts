/**
 * 任务 3.7 的聚落和交谈测试。
 * - 聚落印章：半径内没有树、岩石、灌木，半径外的格子和没有钩子时逐格相同，结果确定。
 * - 交谈距离（TALK_RANGE = 3 米）和 E 键（interact）的优先级。
 * 期望值都是字面量（计划修订 #51）。世界生成用固定种子，同一块每次结果相同。
 */
import { test, assert } from "./run.ts";
import { generateChunk, setChunkStamp } from "../../src/world/WorldGen.ts";
import { CELL, CHUNK_CELLS, Cell } from "../../src/world/WorldConfig.ts";
import { TownRegistry } from "../../src/world/Towns.ts";
import { TALK_RANGE } from "../../src/data/Npcs.ts";
import { interactAction, nearestInRange } from "../../src/game/actors/NpcManager.ts";

const N = CHUNK_CELLS;

/** 聚落中心在块 (2,2) 正中（世界坐标 160,160），半径 26 米：圈内有树、岩石和灌木，没有水和路 */
const CX = 2, CZ = 2, TX = 160, TZ = 160, RADIUS = 26;

/** 格子中心是否在聚落半径内 */
function inside(lx: number, lz: number): boolean {
    const wx = (CX * N + lx + 0.5) * CELL, wz = (CZ * N + lz + 0.5) * CELL;
    return (wx - TX) ** 2 + (wz - TZ) ** 2 <= RADIUS * RADIUS;
}

/** 数满足条件的格子 */
function count(kinds: Uint8Array, pred: (k: number, lx: number, lz: number) => boolean): number {
    let n = 0;
    for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) if (pred(kinds[lz * N + lx], lx, lz)) n++;
    return n;
}

/** 注入聚落后生成一块，用完一定撤掉钩子（钩子是全局的，漏撤会影响别的测试） */
function stamped(reg: TownRegistry, cx: number, cz: number) {
    setChunkStamp(reg.stamp);
    try { return generateChunk(cx, cz); }
    finally { setChunkStamp(null); }
}

test("聚落内没有树、岩石和灌木，地面换成草地（字面量）", () => {
    const reg = new TownRegistry();
    reg.add({ id: "shili", name: "十里亭驿", x: TX, z: TZ, radius: RADIUS, ground: Cell.Grass });
    const base = generateChunk(CX, CZ);
    const s = stamped(reg, CX, CZ);

    // 没盖章前圈内的内容（固定种子下的字面量）：157 棵树、1 块岩石、10 丛灌木、372 格草地
    assert.equal(count(base.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Tree), 157);
    assert.equal(count(base.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Rock), 1);
    assert.equal(count(base.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Bush), 10);
    assert.equal(count(base.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Grass), 372);

    // 盖章后圈内清干净，全部变成草地
    assert.equal(count(s.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Tree), 0, "圈内没有树");
    assert.equal(count(s.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Rock), 0, "圈内没有岩石");
    assert.equal(count(s.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Bush), 0, "圈内没有灌木");
    assert.equal(count(s.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Grass), 540, "圈内 540 格全是草地");

    // 那块岩石（格子中心正好在世界坐标 143,177，离中心 24 米，在半径内）从岩石变成草地
    const rock = base.kinds.indexOf(Cell.Rock);
    assert.equal(base.kinds[rock], 5, "盖章前是岩石");
    assert.equal(s.kinds[rock], 0, "盖章后变成草地");
});

test("聚落外的格子和没有钩子时逐格相同，不相交的块也逐格相同", () => {
    const reg = new TownRegistry();
    reg.add({ id: "shili", name: "十里亭驿", x: TX, z: TZ, radius: RADIUS, ground: Cell.Grass });

    // 聚落所在块：半径外的格子一个不改
    const base = generateChunk(CX, CZ);
    const s = stamped(reg, CX, CZ);
    for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) {
        if (inside(lx, lz)) continue;
        const i = lz * N + lx;
        assert.equal(s.kinds[i], base.kinds[i], `半径外的格子 (${lx},${lz}) 被改了`);
    }
    // 圈内改了 168 格，圈外 0 格
    assert.equal(count(s.kinds, (k, lx, lz) => inside(lx, lz) && k !== base.kinds[lz * N + lx]), 168);
    assert.equal(count(s.kinds, (k, lx, lz) => !inside(lx, lz) && k !== base.kinds[lz * N + lx]), 0);

    // 旁边的块和远处的块：钩子在不在，逐格都一样
    for (const [cx, cz] of [[2, 3], [3, 2], [9, 9]] as const) {
        const plain = generateChunk(cx, cz);
        const hooked = stamped(reg, cx, cz);
        for (let i = 0; i < N * N; i++) assert.equal(hooked.kinds[i], plain.kinds[i], `块 (${cx},${cz}) 第 ${i} 格被改了`);
    }
});

test("水、路、桥不被聚落盖掉（字面量）", () => {
    // 块 (0,0) 里有水和路。聚落中心 (32,32)、半径 30 米，圈内有 4 格水、260 格路
    const reg = new TownRegistry();
    reg.add({ id: "shili", name: "十里亭驿", x: 32, z: 32, radius: 30, ground: Cell.Grass });
    const base = generateChunk(0, 0);
    const s = stamped(reg, 0, 0);
    const inR = (lx: number, lz: number) => {
        const wx = (lx + 0.5) * CELL, wz = (lz + 0.5) * CELL;
        return (wx - 32) ** 2 + (wz - 32) ** 2 <= 30 * 30;
    };
    assert.equal(count(base.kinds, (k, lx, lz) => inR(lx, lz) && k === Cell.Water), 4);
    assert.equal(count(base.kinds, (k, lx, lz) => inR(lx, lz) && k === Cell.Road), 260);
    // 水和路一格不动
    for (let i = 0; i < N * N; i++) {
        if (base.kinds[i] === Cell.Water || base.kinds[i] === Cell.Road || base.kinds[i] === Cell.Bridge) {
            assert.equal(s.kinds[i], base.kinds[i], `第 ${i} 格的水或路被盖掉了`);
        }
    }
});

test("聚落印章是确定的：同一块生成两次，逐格相同", () => {
    const reg = new TownRegistry();
    reg.add({ id: "shili", name: "十里亭驿", x: TX, z: TZ, radius: RADIUS, ground: Cell.Road });
    const a = stamped(reg, CX, CZ);
    const b = stamped(reg, CX, CZ);
    for (let i = 0; i < N * N; i++) assert.equal(a.kinds[i], b.kinds[i]);
    // 石板路风格：圈内变成路，而不是草地
    assert.equal(count(a.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Road), 540);
    assert.equal(count(a.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Grass), 0);
});

test("没注入钩子时，聚落所在块和原来逐格相同", () => {
    setChunkStamp(null);
    const a = generateChunk(CX, CZ);
    const b = generateChunk(CX, CZ);
    for (let i = 0; i < N * N; i++) assert.equal(a.kinds[i], b.kinds[i]);
    // 没钩子时树还在（157 棵），证明上面的清树是钩子干的
    assert.equal(count(a.kinds, (k, lx, lz) => inside(lx, lz) && k === Cell.Tree), 157);
});

test("交谈距离：3 米内最近的 NPC 可以交谈，正好 3 米算在内，超过不行", () => {
    assert.equal(TALK_RANGE, 3);
    // 三个 NPC 相距很远，互不干扰：站在某个旁边只可能选到它
    const npcs = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 0, z: 100 }];
    // 离第一个正好 3 米：在范围内
    assert.equal(nearestInRange(npcs, 3, 0, TALK_RANGE), 0);
    // 3.1 米：超出，没有可交谈的
    assert.equal(nearestInRange(npcs, 3.1, 0, TALK_RANGE), -1);
    // 离第二个 2 米、离第一个 98 米：选第二个
    assert.equal(nearestInRange(npcs, 98, 0, TALK_RANGE), 1);
    // 都在 3 米外
    assert.equal(nearestInRange(npcs, 50, 50, TALK_RANGE), -1);
    // 没有 NPC
    assert.equal(nearestInRange([], 0, 0, TALK_RANGE), -1);
    // 两个一样近：取后出现的那个
    assert.equal(nearestInRange([{ x: 0, z: 0 }, { x: 4, z: 0 }], 2, 0, TALK_RANGE), 1);
});

test("E 键优先级：靠近 NPC 时交谈，否则砍树；对话开着时两个都不做", () => {
    // 靠近 NPC、对话没开 → 交谈
    assert.equal(interactAction(true, false), "talk");
    // 没靠近 → 砍树
    assert.equal(interactAction(false, false), "chop");
    // 对话开着：靠近不靠近都不响应（面板已暂停并挡住输入）
    assert.equal(interactAction(true, true), "none");
    assert.equal(interactAction(false, true), "none");
});
