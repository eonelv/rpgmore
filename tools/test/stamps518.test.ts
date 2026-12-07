/**
 * 任务 5.18 的测试：让灵视、滑翔锁点真的锁住。
 * - 深谷格子 Cell.Chasm（17）：任何能力都不可走，灵桥判定算作要跨越的格子
 * - 新印章 spiritGate、vineGate、chasm、chasmMoat、moatGate：分层（ringLayers）、格子（lockCellKind、stampLock）、
 *   盖掉山体、深谷压低地面（lockHeightAt、LockStampRegistry.heightHook）
 * - WorldGen.setHeightHook 传数组时按顺序叠加
 * - lockAudit：多项能力的印章和 needs 的一致性；缺省不查的能力按"已经有了"
 * - SealHint：一种印章要几项能力时只提还缺的
 * 期望值写字面量（计划修订 #51）。锁点中心用块 (2,2) 正中（世界 160,160），平坦草地（同 lockspots.test）。
 */
import { test, assert } from "./run.ts";
import { ABILITIES, ABILITY_BITS } from "../../src/data/Abilities.ts";
import {
    LOCK_CHASM_DEPTH, LOCK_STAMP_CELL, LOCK_STAMP_LAYERS, LOCK_STAMP_MIN_CELLS, LOCK_STAMP_OPENS, LOCK_STAMP_OVER_MOUNTAIN, LOCK_STAMP_SINKS,
} from "../../src/data/World.ts";
import { CHUNK_CELLS, CELL, Cell, isWalkableFor, isWalkableKind } from "../../src/world/WorldConfig.ts";
import { WATER_Y, baseTerrainHeight, generateChunk, groundY, setChunkStamp, setHeightHook, terrainHeight } from "../../src/world/WorldGen.ts";
import { LockSpotInfo, LockStampRegistry, lockCellKind, lockHeightAt, lockSpotFromProps, outerRadius, ringLayers, stampLock } from "../../src/world/LockStamps.ts";
import { ISLET_ABOVE_WATER, ISLET_RAMP, isGap, isletHeightAt } from "../../src/world/TerrainStamps.ts";
import { BRIDGE_LAYOUT, ISLET_LAYOUT, MOON_SEGMENT_MAX_CELLS, SPIRIT_WALK_BUDGET } from "../../src/data/Terrain.ts";
import { SPIRIT_SIGHT_STAMINA_RATE } from "../../src/data/Locomotion.ts";
import { BASE_STAMINA } from "../../src/data/Balance.ts";
import { PLAYER_SPEED } from "../../src/data/Player.ts";
import { COLORS } from "../../src/world/ChunkRenderer.ts";
import { SEAL_ACTION_PENDING, sealHintText } from "../../src/game/explore/SealHint.ts";
import { auditSpots } from "../lockAudit.ts";

const X = 160, Z = 160;
const ALL = Object.values(ABILITY_BITS).reduce((m, b) => m | b, 0);

function spot(id: string, stamp: string, needs: string[], extra: { inner?: number; thickness?: number } = {}): LockSpotInfo {
    return lockSpotFromProps({ spotId: id, stamp, needs, inner: extra.inner, thickness: extra.thickness }, X, Z, id);
}
const near = (a: number, b: number, msg = "") => assert.ok(Math.abs(a - b) < 1e-9, `${msg} ${a} ≠ ${b}`);

// ───────────────────────── 深谷格子 ─────────────────────────

test("深谷 Chasm = 17：带什么能力都不可走；灵桥判定算间隙；小地图有颜色", () => {
    assert.equal(Cell.Chasm, 17);
    assert.equal(isWalkableKind(Cell.Chasm), false);
    assert.equal(isWalkableFor(Cell.Chasm, 0), false);
    assert.equal(isWalkableFor(Cell.Chasm, ALL), false);
    assert.equal(isGap(Cell.Chasm), true);
    assert.equal(isGap(Cell.Water), true);
    assert.equal(isGap(Cell.Mountain), true);
    assert.equal(isGap(Cell.Grass), false);
    assert.ok(COLORS[Cell.Chasm], "ChunkRenderer 的 COLORS 里要有深谷");
});

// ───────────────────────── 印章表 ─────────────────────────

test("新印章的表：层、最小厚度、最外层格子、打开它的能力、盖山体、下沉（字面量）", () => {
    assert.deepEqual(LOCK_STAMP_LAYERS.vineGate, [{ cell: 13, min: 2 }, { cell: 16, min: 2 }]);
    assert.deepEqual(LOCK_STAMP_LAYERS.chasmMoat, [{ cell: 17, min: 5 }, { cell: 4, min: 5 }]);
    assert.deepEqual(LOCK_STAMP_LAYERS.moatGate, [{ cell: 4, min: 5 }, { cell: 16, min: 2 }]);
    assert.deepEqual(
        { spiritGate: LOCK_STAMP_MIN_CELLS.spiritGate, vineGate: LOCK_STAMP_MIN_CELLS.vineGate, chasm: LOCK_STAMP_MIN_CELLS.chasm,
          chasmMoat: LOCK_STAMP_MIN_CELLS.chasmMoat, moatGate: LOCK_STAMP_MIN_CELLS.moatGate, moat: LOCK_STAMP_MIN_CELLS.moat },
        { spiritGate: 2, vineGate: 4, chasm: 5, chasmMoat: 10, moatGate: 7, moat: 5 });
    assert.equal(LOCK_STAMP_CELL.spiritGate, 16);
    assert.equal(LOCK_STAMP_CELL.chasm, 17);
    assert.equal(LOCK_STAMP_CELL.moat, 4);
    assert.deepEqual(LOCK_STAMP_OPENS.moat, ["swim"]);
    assert.deepEqual(LOCK_STAMP_OPENS.vineGate, ["fire", "spiritSight"]);
    assert.deepEqual(LOCK_STAMP_OPENS.chasmMoat, ["glide", "swim"]);
    assert.deepEqual(LOCK_STAMP_OPENS.moatGate, ["swim", "spiritSight"]);
    assert.deepEqual([...LOCK_STAMP_OVER_MOUNTAIN].sort(), ["chasm", "chasmMoat", "gorge", "moatGate", "rapidsGate", "spiritGate", "thunderGate", "vineGate"]);
    assert.deepEqual(LOCK_STAMP_LAYERS.gorge, [{ cell: 17, min: 10 }]);
    assert.deepEqual(LOCK_STAMP_OPENS.gorge, ["spiritSight"]);
    assert.equal(LOCK_STAMP_SINKS.has("gorge"), false, "峡谷圈不下沉：没有落差，滑翔进不去");
    assert.deepEqual([...LOCK_STAMP_SINKS].sort(), ["chasm", "chasmMoat"]);
    assert.equal(LOCK_CHASM_DEPTH, 8);
});

test("ringLayers：从外到内分层，多出的厚度给最内层（字面量）", () => {
    // 深谷水圈 内圈 4 米、厚 40 格：外半径 84；深谷 5 格 84→74，水 35 格 74→4
    const isle = spot("isle", "chasmMoat", ["glide", "swim"], { inner: 4, thickness: 40 });
    assert.equal(outerRadius(isle), 84);
    assert.deepEqual(ringLayers(isle), [{ cell: 17, outer: 84, inner: 74 }, { cell: 4, outer: 74, inner: 4 }]);
    // 藤门圈 缺省内圈 6 米、最小 2+2 格：外半径 14；藤蔓墙 14→10，灵门 10→6
    const gate = spot("gate", "vineGate", ["fire", "spiritSight"]);
    assert.equal(gate.thickness, 4);
    assert.deepEqual(ringLayers(gate), [{ cell: 13, outer: 14, inner: 10 }, { cell: 16, outer: 10, inner: 6 }]);
    assert.deepEqual(ringLayers(spot("n", "none", [])), []);
    assert.deepEqual(ringLayers(spot("m", "moat", ["swim"])), [{ cell: 4, outer: 16, inner: 6 }]);
});

test("lockCellKind：按层归格子；新印章盖掉山体，旧印章不盖；内圈清障；范围外不动", () => {
    const gate = spot("gate", "vineGate", ["fire", "spiritSight"]);   // 藤蔓墙 (10,14]，灵门 (6,10]
    assert.equal(lockCellKind(gate, 12, 13, Cell.Grass), Cell.VineWall);
    assert.equal(lockCellKind(gate, 11, 12.5, Cell.Grass), Cell.VineWall, "伸出灵门层外边界的格子归藤蔓墙");
    assert.equal(lockCellKind(gate, 7, 9, Cell.Grass), Cell.SpiritGate);
    assert.equal(lockCellKind(gate, 5, 7, Cell.Grass), Cell.SpiritGate);
    assert.equal(lockCellKind(gate, 1, 3, Cell.Tree), Cell.Grass, "内圈的树清成草地");
    assert.equal(lockCellKind(gate, 1, 3, Cell.Water), Cell.Water);
    assert.equal(lockCellKind(gate, 15, 17, Cell.Grass), Cell.Grass, "外半径外不动");
    assert.equal(lockCellKind(gate, 7, 9, Cell.Mountain), Cell.SpiritGate, "新印章盖掉山体");
    const moat = spot("m", "moat", ["swim"]);
    assert.equal(lockCellKind(moat, 7, 9, Cell.Mountain), Cell.Mountain, "旧印章保留山体（3.3）");
    assert.equal(lockCellKind(moat, 7, 9, Cell.Grass), Cell.Water);
});

test("stampLock：藤门圈在块里外层是藤蔓墙、内层是灵门；藤蔓墙都在灵门外面", () => {
    const gate = spot("gate", "vineGate", ["fire", "spiritSight"]);
    const d = generateChunk(2, 2);
    const changed = stampLock(d, gate);
    assert.ok(changed > 0);
    const N = CHUNK_CELLS;
    let vine = 0, sg = 0, minVine = Infinity, maxGate = -Infinity;
    for (let lz = 0; lz < N; lz++)
        for (let lx = 0; lx < N; lx++) {
            const k = d.kinds[lz * N + lx];
            const dist = Math.hypot((2 * N + lx + 0.5) * CELL - X, (2 * N + lz + 0.5) * CELL - Z);
            if (k === Cell.VineWall) { vine++; minVine = Math.min(minVine, dist); }
            if (k === Cell.SpiritGate) { sg++; maxGate = Math.max(maxGate, dist); }
        }
    assert.ok(vine > 0 && sg > 0, `藤蔓墙 ${vine}、灵门 ${sg}`);
    assert.ok(minVine > 8, `最近的藤蔓墙格子中心 ${minVine} 米，应在灵门层外`);
    assert.ok(maxGate < 11, `最远的灵门格子中心 ${maxGate} 米，应在藤蔓墙层里`);
});

// ───────────────────────── 深谷下沉、高度钩子 ─────────────────────────

test("lockHeightAt：深谷圈内圈和深谷压低 8 米，外沿 2 米斜坡，范围外原样；不下沉的印章原样（字面量）", () => {
    const c = spot("c", "chasm", ["glide"], { inner: 3 });   // 外半径 13
    assert.equal(outerRadius(c), 13);
    near(lockHeightAt(c, X, Z, 20), 12, "内圈");
    near(lockHeightAt(c, X + 8, Z, 20), 12, "深谷");
    near(lockHeightAt(c, X + 12, Z, 20), 16, "斜坡中点");
    near(lockHeightAt(c, X + 13, Z, 20), 20, "外半径上");
    near(lockHeightAt(c, X + 30, Z, 20), 20, "范围外");
    near(lockHeightAt(c, X, Z, 0), WATER_Y + 0.6, "内圈不沉到水面下");
    const isle = spot("isle", "chasmMoat", ["glide", "swim"], { inner: 4, thickness: 40 });
    near(lockHeightAt(isle, X + 40, Z, 10), WATER_Y - 0.5, "水层最高到水面下 0.5 米（10 − 8 = 2 米截到 -2.5）");
    near(lockHeightAt(isle, X + 40, Z, 5), -3, "本来就够低时不抬高（5 − 8 = -3）");
    near(lockHeightAt(isle, X + 79, Z, 20), 12, "深谷层");
    near(lockHeightAt(spot("g", "spiritGate", ["spiritSight"]), X, Z, 20), 20, "灵门圈不下沉");
});

test("setHeightHook 传数组：按顺序叠加；空数组、null 取消；单个函数的旧写法不变", () => {
    const base = baseTerrainHeight(X, Z);
    try {
        setHeightHook([(_x, _z, h) => h + 1, (_x, _z, h) => h * 2]);
        near(terrainHeight(X, Z), (base + 1) * 2, "先加 1 再乘 2");
        setHeightHook([(_x, _z, h) => h * 2, null, undefined, (_x, _z, h) => h + 1]);
        near(terrainHeight(X, Z), base * 2 + 1, "不是函数的项忽略");
        setHeightHook((_x, _z, h) => h + 3);
        near(terrainHeight(X, Z), base + 3);
        setHeightHook([]);
        near(terrainHeight(X, Z), base, "空数组等于取消");
    } finally {
        setHeightHook(null);
    }
    near(terrainHeight(X, Z), base);
});

test("LockStampRegistry.heightHook：只压低下沉印章，挂在台地之后叠加；没有下沉印章时 sinks 为 false", () => {
    const reg = new LockStampRegistry();
    reg.add(spot("c", "chasm", ["glide"], { inner: 3 }));
    assert.equal(reg.sinks, true);
    const plain = new LockStampRegistry();
    plain.add(spot("g", "spiritGate", ["spiritSight"]));
    assert.equal(plain.sinks, false);
    const far = baseTerrainHeight(X + 200, Z);
    try {
        setHeightHook([(_x, _z, h) => h + 20, reg.heightHook]);   // 先抬 20 米（代替台地），再压低 8 米
        near(terrainHeight(X, Z), baseTerrainHeight(X, Z) + 12, "叠加");
        near(terrainHeight(X + 200, Z), far + 20, "深谷范围外只有第一个钩子");
        setHeightHook(reg.heightHook);
        near(groundY(X, Z), WATER_Y + 0.6, "平地上的深谷内圈压到水面 + 0.6 米");
    } finally {
        setHeightHook(null);
    }
});

// ───────────────────────── 审计 ─────────────────────────

test("lockAudit：灵门圈、藤门圈、水门圈在 --spirit 下通过；缺省时灵视按已有，只查地形能力", () => {
    const sight = { spiritSight: true, glide: true };
    for (const [id, stamp, needs] of [
        ["g", "spiritGate", ["spiritSight"]],
        ["v", "vineGate", ["fire", "spiritSight"]],
        ["w", "moatGate", ["swim", "spiritSight"]],
    ] as [string, string, string[]][]) {
        const r = auditSpots([spot(id, stamp, needs)], [], undefined, sight);
        assert.equal(r[0].status, "pass", `${stamp}（--spirit）：${r[0].errors.join("；")}`);
    }
    // 缺省：灵门圈只要灵视，跳过；藤门圈只查火、水门圈只查游泳（灵视按已有）
    assert.equal(auditSpots([spot("g", "spiritGate", ["spiritSight"])])[0].status, "skip");
    for (const [stamp, needs] of [["vineGate", ["fire", "spiritSight"]], ["moatGate", ["swim", "spiritSight"]]] as [string, string[]][]) {
        const r = auditSpots([spot("d", stamp, needs)]);
        assert.equal(r[0].status, "pass", `${stamp}（缺省）：${r[0].errors.join("；")}`);
    }
});

test("lockAudit：灵门圈挡住不带灵视；深谷圈挡住不带滑翔；印章要的能力 needs 里缺一项报错", () => {
    const opts = { spiritSight: true, glide: true };
    // 灵门圈写成只要火箭：灵视不在 needs 里，报印章不一致，带火箭也进不去
    const wrong = auditSpots([spot("wrong", "vineGate", ["fire"])], [], undefined, opts);
    assert.ok(wrong[0].errors.some(e => e === "印章 vineGate 要 [fire, spiritSight] 才能打开，但需要的能力里没有 [spiritSight]（needs = [fire]）"),
        wrong[0].errors.join("；"));
    // 平地上的深谷圈：不带滑翔一定走不到（平地落差不够，带滑翔也不一定到，这里只查锁住）
    const c = auditSpots([spot("c", "chasm", ["glide"], { inner: 3 })], [], undefined, opts);
    assert.ok(!c[0].errors.some(e => e.startsWith("不带能力时")), c[0].errors.join("；"));
});

// ───────────────────────── 封印提示 ─────────────────────────

test("sealHint：组合印章只提还缺的能力；缺一项时和旧句式一样；都有时按印章处理", () => {
    const def = (id: string) => ABILITIES.find(a => a.id === id)!;
    const fire = def("fire"), sight = def("spiritSight"), glide = def("glide"), swim = def("swim");
    assert.equal(sealHintText("vineGate", 0),
        `藤蔓墙后面还有一道看不见的门，要用火箭烧开藤蔓，再开着灵视穿过去。你还没有${fire.name}（在${fire.where}获得）、${sight.name}（在${sight.where}获得）`);
    assert.equal(sealHintText("vineGate", ABILITY_BITS.fire),
        `藤蔓墙后面还有一道看不见的门，要用火箭烧开藤蔓，再开着灵视穿过去。你还没有${sight.name}，${sight.name}在${sight.where}获得`);
    assert.equal(sealHintText("vineGate", ABILITY_BITS.fire | ABILITY_BITS.spiritSight), null, "火箭、灵视都有：能进，不提示");
    assert.equal(SEAL_ACTION_PENDING.size, 0, "火箭烧格子、破岩碎石都已接上");
    assert.equal(sealHintText("chasmMoat", ABILITY_BITS.swim),
        `深谷那边是一片深水，要从高处滑翔过去，再游到岛上。你还没有${glide.name}，${glide.name}在${glide.where}获得`);
    assert.equal(sealHintText("chasmMoat", ABILITY_BITS.swim | ABILITY_BITS.glide), null);
    assert.equal(sealHintText("spiritGate", ABILITY_BITS.spiritSight), null);
    assert.equal(sealHintText("chasm", 0), `这道深谷跳不过去，也爬不下去，要从高处滑翔过去。你还没有${glide.name}，${glide.name}在${glide.where}获得`);
    assert.ok(sealHintText("moatGate", 0)!.includes(`${swim.name}（在${swim.where}获得）`));
    // 旧的单项印章文字不变
    assert.equal(sealHintText("moat", 0), "这圈水太深，学会游泳才能游过去。你还没有游泳，游泳在明月湖获得");
});

// ───────────────────────── 小岛、月光灵桥分段（任务 3） ─────────────────────────

test("小岛：圆里的水改成草地，地面抬到水面上 0.6 米，外沿 4 米斜坡；只抬不压", () => {
    const t = { id: "i", x: 0, z: 0, radius: 8 };
    near(isletHeightAt(t, 0, 0, -4), WATER_Y + ISLET_ABOVE_WATER, "圆里");
    near(isletHeightAt(t, 10, 0, -4), -4 + (WATER_Y + ISLET_ABOVE_WATER + 4) * 0.5, "斜坡中点");
    near(isletHeightAt(t, 12, 0, -4), -4, "斜坡外");
    near(isletHeightAt(t, 0, 0, 5), 5, "本来就高的不压低");
    assert.equal(ISLET_RAMP, 4);
});

test("月光灵桥分段：每段 ≤ MOON_SEGMENT_MAX_CELLS 格，上限按灵息 100、每秒 5、步行 14 米/秒、留 30% 算（字面量）", () => {
    assert.equal(SPIRIT_SIGHT_STAMINA_RATE, 5);
    assert.equal(BASE_STAMINA, 100);
    assert.equal(PLAYER_SPEED, 14);
    const cells = Math.floor(BASE_STAMINA / SPIRIT_SIGHT_STAMINA_RATE * SPIRIT_WALK_BUDGET * PLAYER_SPEED / CELL);
    assert.equal(cells, 98);
    assert.equal(MOON_SEGMENT_MAX_CELLS, cells);
    const moon = BRIDGE_LAYOUT.filter(b => b.id.startsWith("mingyue_moonBridge"));
    assert.deepEqual(moon.map(b => b.length), [81, 77, 74]);
    for (const b of moon) assert.ok(b.length <= MOON_SEGMENT_MAX_CELLS, b.id);
    assert.equal(ISLET_LAYOUT.length, 2);
    assert.equal(BRIDGE_LAYOUT.some(b => b.id === "qixia_spiritBridge1"), false, "霞光坡跨水的旧灵桥已删");
    assert.ok(BRIDGE_LAYOUT.some(b => b.id === "qixia_gorgeBridge"));
});

// 钩子是全局的：防止上面某个用例失败时漏撤
test("stamps518：用例结束后钩子都已撤掉", () => {
    setChunkStamp(null);
    setHeightHook(null);
    near(terrainHeight(X, Z), baseTerrainHeight(X, Z));
});
