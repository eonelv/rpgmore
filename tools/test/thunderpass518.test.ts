/**
 * 5.18 断云崖雷门通道（方案一：东口脊路顶端 (89, −1959)，西口 (−73, −1903)）：
 * - 门格子、雷石位置和数据一致（thunderPassCells / thunderPassFront），configCheck 也查这一条
 * - 印章后门是岩石、通道地面是道路；高度钩子把通道压成两端高度的直线
 * - 门关时不带攀爬的能力在通道附近走不过门；门开（碎石）后能走
 * - 首领 thunderRoc 打败前雷石不挂箭靶、射不开
 * 只挂通道自己的印章和钩子（不读场景），搜索窗口限制在门附近：攀爬翻脊绕门是原有地形允许的，不在这里断言。
 */
import { test, assert } from "./run.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { THUNDER_PASS_LAYOUT, thunderPassCells, thunderPassFront } from "../../src/data/Terrain.ts";
import { MECHANISMS } from "../../src/data/Mechanisms.ts";
import { CELL, Cell } from "../../src/world/WorldConfig.ts";
import { groundY, setChunkStamp, setHeightHook } from "../../src/world/WorldGen.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { ThunderPassRegistry } from "../../src/world/TerrainStamps.ts";
import { Mechanisms } from "../../src/game/world/Mechanisms.ts";
import { passableFor } from "../lockAudit.ts";

const P = THUNDER_PASS_LAYOUT.find(t => t.id === "canglong_duanyunPass")!;
const STONE = MECHANISMS.find(m => m.id === "canglong_duanyunStone")!;

function withPass<T>(fn: (nav: NavGrid) => T): T {
    const reg = new ThunderPassRegistry();
    reg.add(P);
    setHeightHook([reg.hook]);
    setChunkStamp([reg.stamp]);
    try { return fn(new NavGrid()); } finally { setChunkStamp(null); setHeightHook(null); }
}

/** 格子中心在通道轴线上的位置（米，0 = 东口） */
function axial(gx: number, gz: number): number {
    const len = Math.hypot(P.wx - P.ex, P.wz - P.ez);
    return (((gx + 0.5) * CELL - P.ex) * (P.wx - P.ex) + ((gz + 0.5) * CELL - P.ez) * (P.wz - P.ez)) / len;
}

/** 四邻接 BFS：从雷石旁的通道地面走到门西侧 4 格以外的通道地面；窗口 = 门附近 half 格 */
function crosses(nav: NavGrid, mask: number, open: boolean, half = 30): boolean {
    const { floor, gate } = thunderPassCells(P);
    const gateSet = new Set(gate.map(([x, z]) => x + "," + z));
    const westEnd = P.gateFrom + P.gateLen + 4 * CELL;
    const goal = new Set(floor.filter(([x, z]) => axial(x, z) > westEnd).map(([x, z]) => x + "," + z));
    const [cx, cz] = gate[0];
    const ok = (gx: number, gz: number) => Math.abs(gx - cx) <= half && Math.abs(gz - cz) <= half &&
        ((open && gateSet.has(gx + "," + gz)) || passableFor(nav.kind(gx, gz), mask));
    const d = (c: [number, number]) => Math.hypot((c[0] + 0.5) * CELL - STONE.x!, (c[1] + 0.5) * CELL - STONE.z!);
    const start = floor.filter(([x, z]) => axial(x, z) < P.gateFrom - CELL).sort((a, b) => d(a) - d(b))[0];
    const seen = new Set([start.join(",")]);
    const q: [number, number][] = [start];
    while (q.length) {
        const [x, z] = q.shift()!;
        if (goal.has(x + "," + z)) return true;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const k = (x + dx) + "," + (z + dz);
            if (seen.has(k) || !ok(x + dx, z + dz)) continue;
            seen.add(k);
            q.push([x + dx, z + dz]);
        }
    }
    return false;
}

test("雷门通道数据：两端坐标、门的位置、雷石在门外（字面量）", () => {
    assert.deepEqual({ ex: P.ex, ez: P.ez, wx: P.wx, wz: P.wz, halfWidth: P.halfWidth, gateFrom: P.gateFrom, gateLen: P.gateLen },
        { ex: 89, ez: -1959, wx: -73, wz: -1903, halfWidth: 3, gateFrom: 8, gateLen: 6 });
    const { floor, gate } = thunderPassCells(P);
    assert.deepEqual(gate, [[37, -979], [38, -979], [39, -979], [40, -979], [38, -978], [39, -978], [40, -978], [38, -977], [39, -977]]);
    assert.equal(floor.length, 249);
    for (const [x, z] of gate) assert.ok(!floor.some(([a, b]) => a === x && b === z), "门和地面不重叠");
    assert.deepEqual(thunderPassFront(P), { x: 84.3, z: -1957.4 });
    assert.equal(STONE.kind, "thunderStone");
    assert.deepEqual({ x: STONE.x, z: STONE.z }, thunderPassFront(P));
    assert.deepEqual(STONE.gate, gate);
    assert.equal(STONE.needsBoss, "thunderRoc");
    assert.deepEqual(Mechanisms.check(MECHANISMS), []);
});

test("雷门通道印章：门是岩石、地面是道路；通道里相邻格高差 < 0.1 米", () => {
    withPass(nav => {
        const { floor, gate } = thunderPassCells(P);
        for (const [x, z] of gate) assert.equal(nav.kind(x, z), Cell.Rock, `门 (${x},${z})`);
        for (const [x, z] of floor) assert.equal(nav.kind(x, z), Cell.Road, `地面 (${x},${z})`);
        const keys = new Set(floor.map(c => c.join(",")));
        let maxStep = 0;
        for (const [x, z] of floor) for (const [dx, dz] of [[1, 0], [0, 1]]) {
            if (!keys.has((x + dx) + "," + (z + dz))) continue;
            maxStep = Math.max(maxStep, Math.abs(groundY((x + 0.5) * CELL, (z + 0.5) * CELL) - groundY((x + dx + 0.5) * CELL, (z + dz + 0.5) * CELL)));
        }
        assert.ok(maxStep < 0.1, `通道里相邻格高差 ${maxStep}`);
    });
});

test("门关着：不带攀爬的能力（游泳、破岩、火冰、滑翔、雷）在门附近过不了门；门开后都能过", () => {
    withPass(nav => {
        const B = ABILITY_BITS;
        const masks = [0, B.swim, B.breakRock, B.fire | B.ice, B.glide, B.swim | B.fire | B.ice | B.breakRock | B.glide | B.thunder];
        for (const m of masks) {
            assert.equal(crosses(nav, m, false), false, `门关 mask=${m}`);
            assert.equal(crosses(nav, m, true), true, `门开 mask=${m}`);
        }
    });
});

test("首领 thunderRoc 打败前雷石不挂箭靶、射不开；打败后挂上，雷箭射开门", () => {
    let boss = false;
    const targets = new Set<unknown>();
    const set: string[] = [];
    const m = new Mechanisms({
        defs: [STONE],
        env: { weather: () => "clear", hour: () => 12, bossDefeated: (id: string) => boss && id === "thunderRoc" },
        arrows: { addArrowTarget: (t: unknown) => { targets.add(t); }, removeArrowTarget: (t: unknown) => { targets.delete(t); } } as never,
        cells: { kind: () => Cell.Rock, setCell: (gx: number, gz: number, k: number) => { set.push(`${gx},${gz}=${k}`); } },
        ground: () => 0, debug: false,
    });
    assert.equal(m.available(STONE.id), false);
    assert.equal(targets.size, 0, "首领没打败：不挂靶");
    m.arrowHit(STONE.id, "thunder");
    assert.equal(m.isOn(STONE.id), false);
    assert.equal(set.length, 0);
    boss = true;
    m.update(0.1);
    assert.equal(targets.size, 1, "打败后挂靶");
    m.arrowHit(STONE.id, "fire");
    assert.equal(set.length, 0, "别的元素打不开");
    m.arrowHit(STONE.id, "thunder");
    assert.equal(m.isOn(STONE.id), true);
    assert.deepEqual(set, STONE.gate!.map(([x, z]) => `${x},${z}=11`));
    assert.equal(targets.size, 0, "打开后不再挂靶");
});
