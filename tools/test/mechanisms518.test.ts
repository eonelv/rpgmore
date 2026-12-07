/**
 * 任务 5.18 机关和雾区的测试：
 * - 新印章雷门圈 thunderGate、急流圈 rapidsGate 的表和几何（门口 lockGateCells、门外 lockGateFront、急流 lockGateRect）
 * - 门口坐标和印章一致（stampLock 铺出来的门口格子）
 * - 机关表 MECHANISMS、雾区表 FOG_ZONES 能过 check，和锁点几何一致
 * - 避雷针第一次引雷开门
 * - lockAudit 的雷、冰模型（mechanismNav）：缺能力到不了、有能力到得了；气流柱的滑翔加高
 * 期望值写字面量（计划修订 #51）。测试锁点中心 (160, 160)。
 */
import { test, assert } from "./run.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import {
    LOCK_GATE_CELL, LOCK_STAMP_CELL, LOCK_STAMP_GATED, LOCK_STAMP_MIN_CELLS, LOCK_STAMP_OPENS,
    lockGateCells, lockGateFront, lockGateRect,
} from "../../src/data/World.ts";
import {
    FOG_ZONES, FOG_ZONE_EDGE, MECHANISMS, MECH_LOCK_GEOMS, RAPIDS_MAX_CELLS, UPDRAFT_LIFT, UPDRAFT_RISE_SPEED,
} from "../../src/data/Mechanisms.ts";
import { bossDef } from "../../src/data/Bosses.ts";
import { CELL, Cell } from "../../src/world/WorldConfig.ts";
import { setChunkStamp } from "../../src/world/WorldGen.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { LockSpotInfo, LockStampRegistry, lockCellKind, lockSpotFromProps } from "../../src/world/LockStamps.ts";
import { Mechanisms } from "../../src/game/world/Mechanisms.ts";
import { FogZones } from "../../src/game/world/FogZones.ts";
import { UPDRAFT_NET_LIFT, canReach, glideLandings, mechanismNav, updraftModel } from "../lockAudit.ts";
import { GLIDE_DESCENT } from "../../src/data/Locomotion.ts";
import { groundY } from "../../src/world/WorldGen.ts";

const X = 160, Z = 160;
function spot(stamp: string, needs: string[], gateAngle = 0, inner = 3): LockSpotInfo {
    return lockSpotFromProps({ spotId: "t_" + stamp, stamp, needs, inner, gateAngle }, X, Z, "t");
}

/** 平地（全是草）盖上锁点 s 的假格子：和 stampLock 同一套几何 */
function fakeNav(s: LockSpotInfo): NavGrid {
    const kind = (gx: number, gz: number) => {
        const x0 = gx * CELL, x1 = x0 + CELL, z0 = gz * CELL, z1 = z0 + CELL;
        const nx = Math.max(x0 - s.x, 0, s.x - x1), fx = Math.max(Math.abs(x0 - s.x), Math.abs(x1 - s.x));
        const nz = Math.max(z0 - s.z, 0, s.z - z1), fz = Math.max(Math.abs(z0 - s.z), Math.abs(z1 - s.z));
        return lockCellKind(s, Math.hypot(nx, nz), Math.hypot(fx, fz), Cell.Grass, undefined, x0 + CELL / 2, z0 + CELL / 2);
    };
    return { kind } as unknown as NavGrid;
}

test("机关锁印章的表：岩石圈、最小厚度、打开它的能力、留门口（字面量）", () => {
    assert.equal(LOCK_GATE_CELL, CELL);
    assert.equal(LOCK_STAMP_CELL.thunderGate, 5);
    assert.equal(LOCK_STAMP_CELL.rapidsGate, 5);
    assert.equal(LOCK_STAMP_MIN_CELLS.thunderGate, 2);
    assert.equal(LOCK_STAMP_MIN_CELLS.rapidsGate, 3);
    assert.deepEqual(LOCK_STAMP_OPENS.thunderGate, ["thunder"]);
    assert.deepEqual(LOCK_STAMP_OPENS.rapidsGate, ["ice"]);
    assert.deepEqual([...LOCK_STAMP_GATED].sort(), ["rapidsGate", "thunderGate"]);
});

test("门口格子、门外机关点、急流 rect 的几何（字面量）", () => {
    const s = spot("thunderGate", ["thunder"]);
    assert.equal(s.thickness, 2);
    assert.deepEqual(lockGateCells(s), [[81, 79], [82, 79], [83, 79], [81, 80], [82, 80], [83, 80]]);
    assert.deepEqual(lockGateFront(s), { x: 170, z: 160 });
    assert.deepEqual(lockGateRect(s), [81, 79, 83, 80]);
    // 门口朝南（90°）：在 +z 一侧
    const south = spot("thunderGate", ["thunder"], 90);
    assert.deepEqual(lockGateCells(south), [[79, 81], [80, 81], [79, 82], [80, 82], [79, 83], [80, 83]]);
    assert.deepEqual(lockGateFront(south), { x: 160, z: 170 });
});

test("门口坐标和印章一致：雷门圈门口是岩石、急流圈门口是水，别的环格子是岩石", () => {
    for (const [stamp, gateCell] of [["thunderGate", Cell.Rock], ["rapidsGate", Cell.Water]] as const) {
        const s = spot(stamp, [stamp === "thunderGate" ? "thunder" : "ice"], 90, 4);
        const reg = new LockStampRegistry();
        reg.add(s);
        setChunkStamp([reg.stamp]);
        try {
            const nav = new NavGrid();
            const gate = lockGateCells(s);
            assert.ok(gate.length > 0);
            for (const [gx, gz] of gate) assert.equal(nav.kind(gx, gz), gateCell, `${stamp} 门口 (${gx},${gz})`);
            const keys = new Set(gate.map(([gx, gz]) => gx + "," + gz));
            // 门口对面（-z 一侧）的环格子是岩石
            const gx = Math.floor(X / CELL), gz = Math.floor((Z - s.inner - CELL) / CELL);
            assert.ok(!keys.has(gx + "," + gz));
            assert.equal(nav.kind(gx, gz), Cell.Rock);
        } finally {
            setChunkStamp(null);
        }
    }
});

test("机关表、雾区表能过 check；门口、急流和锁点几何一致；首领 id 真实存在", () => {
    assert.deepEqual(Mechanisms.check(MECHANISMS), []);
    assert.deepEqual(FogZones.check(FOG_ZONES), []);
    const byId = new Map(MECHANISMS.map(m => [m.id, m]));
    assert.deepEqual(byId.get("canglong_thunderGate")!.gate, lockGateCells(MECH_LOCK_GEOMS.canglong_thunderGate));
    assert.equal(byId.get("canglong_thunderGate")!.kind, "thunderStone");
    assert.deepEqual(byId.get("mingyue_lightningRod")!.gate, lockGateCells(MECH_LOCK_GEOMS.mingyue_lightningRod));
    assert.deepEqual(byId.get("qixia_bronzeCauldron")!.gate, lockGateCells(MECH_LOCK_GEOMS.qixia_bronzeCauldron));
    const r = byId.get("mingyue_iceCave")!;
    assert.equal(r.kind, "rapids");
    assert.deepEqual(r.rect, lockGateRect(MECH_LOCK_GEOMS.mingyue_iceCave));
    assert.deepEqual(r.flow, [0, 1]);   // 门口朝南，往洞外冲
    const rc = r.rect!;
    assert.ok((rc[2] - rc[0] + 1) * (rc[3] - rc[1] + 1) <= RAPIDS_MAX_CELLS);
    assert.equal(byId.get("canglong_duanyunStone")!.needsBoss, "thunderRoc");
    for (const m of MECHANISMS) if (m.needsBoss) assert.ok(bossDef(m.needsBoss), m.id);
    const heart = FOG_ZONES.find(z => z.id === "miwu_heart")!;
    assert.equal(heart.clearedBy, "vineMother");
    assert.ok(bossDef("vineMother"));
    const altar = FOG_ZONES.find(z => z.id === "miwu_fogAltar")!;
    assert.equal(altar.clearedBy, undefined);
    for (const z of FOG_ZONES) assert.ok(z.radius > FOG_ZONE_EDGE, z.id);
    // 两个雾区不重叠：祭坛的雾不受古藤之母影响
    assert.ok(Math.hypot(heart.x - altar.x, heart.z - altar.z) > heart.radius + altar.radius);
});

test("避雷针第一次引雷打开 gate；可重复的避雷针不能填 gate", () => {
    const set: string[] = [];
    const cells = { kind: () => Cell.Rock, setCell: (gx: number, gz: number, k: number) => { set.push(`${gx},${gz}=${k}`); } };
    const m = new Mechanisms({
        defs: [{ id: "rod", kind: "lightningRod", x: 0, z: 0, gate: [[1, 2], [3, 4]], spot: "s" }],
        env: { weather: () => "storm", hour: () => 12, bossDefeated: () => false }, cells, debug: false,
    });
    m.arrowImpact(5, 0, "thunder");
    assert.deepEqual(set, ["1,2=11", "3,4=11"]);
    m.arrowImpact(5, 0, "thunder");          // 引过一次就不再引
    assert.equal(set.length, 2);
    assert.equal(Mechanisms.check([{ id: "r", kind: "lightningRod", x: 0, z: 0, repeat: true, gate: [[1, 1]] }]).length, 1);
    assert.deepEqual(Mechanisms.check([{ id: "r", kind: "lightningRod", x: 0, z: 0, gate: [[1, 1]] }]), []);
});

test("lockAudit 雷门圈：不带雷到不了，带雷（门口当碎石）到得了", () => {
    const s = spot("thunderGate", ["thunder"]);
    const nav = fakeNav(s);
    const start = { gx: 95, gz: 80 };   // 门外东边 30 米
    assert.equal(canReach(mechanismNav(nav, s, 0), s, start, 0, 30), false);
    assert.equal(canReach(mechanismNav(nav, s, ABILITY_BITS.swim | ABILITY_BITS.climb), s, start, ABILITY_BITS.swim | ABILITY_BITS.climb, 30), false);
    assert.equal(canReach(mechanismNav(nav, s, ABILITY_BITS.thunder), s, start, ABILITY_BITS.thunder, 30), true);
    // 门关着时走得到门外机关附近
    assert.equal(canReach(mechanismNav(nav, s, 0), lockGateFront(s), start, 0, 30, false, 10), true);
});

test("lockAudit 急流圈：带游泳不带冰（逆流游不上去）到不了，带冰到得了", () => {
    const s = spot("rapidsGate", ["ice"], 0, 4);
    const nav = fakeNav(s);
    const start = { gx: 95, gz: 80 };
    const swim = ABILITY_BITS.swim;
    assert.equal(canReach(nav, s, start, swim, 30), true, "不建模急流时游得进去");
    assert.equal(canReach(mechanismNav(nav, s, swim), s, start, swim, 30), false);
    assert.equal(canReach(mechanismNav(nav, s, ABILITY_BITS.ice), s, start, ABILITY_BITS.ice, 30), true);
    assert.equal(canReach(mechanismNav(nav, s, swim | ABILITY_BITS.ice), s, start, swim | ABILITY_BITS.ice, 30), true);
});

test("审计的气流柱：只认柱子里的格子；净升高 = 上限 × (1 − 下降速度 / 上升速度)，参数从数据读", () => {
    const m = updraftModel([{ x: 100, z: 100, radius: 6 }]);
    assert.equal(m.inColumn(50, 50), true);   // 格子中心 (101, 101)
    assert.equal(m.inColumn(55, 50), false);
    assert.equal(UPDRAFT_LIFT, 20);
    assert.equal(UPDRAFT_RISE_SPEED, 8);
    assert.equal(GLIDE_DESCENT, 2);
    assert.equal(m.netLift, UPDRAFT_NET_LIFT);
    assert.equal(UPDRAFT_NET_LIFT, 15);
});

test("审计的气流柱：在平地上起跳没展开，经过柱子也不升（不调 onColumn）", () => {
    const nav = { kind: () => Cell.Grass } as unknown as NavGrid;
    const m = updraftModel([{ x: 100, z: 100, radius: 6 }]);
    let hits = 0;
    glideLandings(nav, 48, 50, 1, 0, 0, 6, () => {}, { inColumn: m.inColumn, onColumn: () => { hits++; } });
    assert.equal(hits, 0);
});

test("审计的气流柱：展开着滑进柱子才触发抬升（进柱时已按滑翔比下沉一段）", () => {
    const nav = { kind: () => Cell.Grass } as unknown as NavGrid;
    const m = updraftModel([{ x: 100, z: 100, radius: 6 }]);
    const y0 = groundY(97, 101) + 30;
    const hits: number[] = [];
    glideLandings(nav, 48, 50, 1, 0, 0, 6, () => {}, { y0, deployed: true, inColumn: m.inColumn, onColumn: (_x, _z, y) => { hits.push(y); } });
    assert.ok(hits.length > 0, "滑进柱子调 onColumn");
    assert.ok(hits[0] < y0, "进柱时已经下沉了一段");
});
