/**
 * 任务 4.3：资源点和采集（game/world/Resources、data/World、data/Drops 的 rollChest、MonsterManager.addArrowTarget）。
 * 设计数值用字面量写（10 分钟 = 600 秒、射 3 次、1 分钟 = 60 秒、清晨 +20%、雨天草药 +50%）。
 */
import { test, assert, near } from "./run.ts";
import { clearDebug } from "../../src/core/Debug.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { DropResult, LOOT_SALT, newDropResult, rollChest } from "../../src/data/Drops.ts";
import { MATERIALS, materialDef } from "../../src/data/Materials.ts";
import { DROP_TABLES } from "../../src/data/Drops.ts";
import { RESOURCE_AREAS, RESOURCE_RENDER_CAPS, RarePointInfo } from "../../src/data/World.ts";
import {
    OreTarget, Resources, ResourcesSave, gatherMul, gatherYield, generateResources, interactPriority, rareConditionMet, resourceKey,
} from "../../src/game/world/Resources.ts";
import { interactTarget } from "../../src/game/explore/Waystones.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { ElementStatus } from "../../src/game/combat/Status.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { areaAt } from "../../src/world/Areas.ts";
import { CELL, CHUNK_CELLS, Cell, SEED } from "../../src/world/WorldConfig.ts";
import { ChunkData, generateChunk } from "../../src/world/WorldGen.ts";
import { runAll } from "../configCheck.ts";

// ───────────────────────── 工具 ─────────────────────────

/** 出生点附近、长风原里的几块（真实世界生成） */
const HOME_CHUNKS: [number, number][] = [];
for (let cz = -2; cz <= 6; cz++) for (let cx = -2; cx <= 6; cx++) HOME_CHUNKS.push([cx, cz]);

/** 一块全是草地的块，中间一圈树（林地边缘），右边一排岩石（岩石旁）：只给测试用的小地图 */
function fakeChunk(cx: number, cz: number): ChunkData {
    const d = new ChunkData(cx, cz);
    d.kinds.fill(Cell.Grass);
    for (let lz = 0; lz < CHUNK_CELLS; lz++) {
        d.kinds[lz * CHUNK_CELLS + 20] = Cell.Rock;
        if (lz % 2 === 0) d.kinds[lz * CHUNK_CELLS + 8] = Cell.Tree;
    }
    return d;
}

/** 树点阵（每 3 格一棵）：所有草地格都是林地边缘，草药最密（画面上限测试用） */
function denseChunk(cx: number, cz: number): ChunkData {
    const d = new ChunkData(cx, cz);
    d.kinds.fill(Cell.Grass);
    for (let lz = 0; lz < CHUNK_CELLS; lz += 3) for (let lx = 0; lx < CHUNK_CELLS; lx += 3) d.kinds[lz * CHUNK_CELLS + lx] = Cell.Tree;
    return d;
}

class FakeBag {
    mats: Record<string, number> = {};
    cap = 999;
    addMaterial(id: string, n: number): number {
        const have = this.mats[id] ?? 0;
        const add = Math.min(n, this.cap - have);
        this.mats[id] = have + add;
        return n - add;
    }
}

interface Rig {
    res: Resources;
    clock: { seconds: number; phase: string };
    bag: FakeBag;
    weather: { id: string };
    host: { list: OreTarget[]; addArrowTarget(t: OreTarget): void; removeArrowTarget(t: OreTarget): void };
    drops: DropResult[];
}
function rig(rare: RarePointInfo[] = [], baseChunk?: (cx: number, cz: number) => ChunkData): Rig {
    const clock = { seconds: 1000, phase: "day" };
    const bag = new FakeBag();
    const weather = { id: "clear" };
    const host = {
        list: [] as OreTarget[],
        addArrowTarget(t: OreTarget) { if (this.list.indexOf(t) < 0) this.list.push(t); },
        removeArrowTarget(t: OreTarget) { const i = this.list.indexOf(t); if (i >= 0) this.list.splice(i, 1); },
    };
    const drops: DropResult[] = [];
    const res = new Resources({
        clock, materials: bag, weatherAt: () => weather.id, arrows: host, rarePoints: rare, baseChunk, debug: false,
        drop: r => drops.push(JSON.parse(JSON.stringify(r))),
    });
    return { res, clock, bag, weather, host, drops };
}
/** 资源点所在的世界坐标（格子中心） */
const at = (n: { gx: number; gz: number }) => ({ x: (n.gx + 0.5) * CELL, z: (n.gz + 0.5) * CELL });

/** 在出生点附近找第一个 kind 种类的资源点 */
function firstOf(r: Rig, kind: string) {
    for (const [cx, cz] of HOME_CHUNKS) r.res.loadChunkNow(cx, cz);
    const n = r.res.nodes().find(n => n.kind === kind);
    assert.ok(n, `出生点附近应有 ${kind}`);
    return n!;
}

/** 让 Resources 刷新画面和箭靶（REFRESH_SECONDS = 0.2 秒） */
function tick(r: Rig, x: number, z: number, sec = 0.25, dt = 0.05) {
    for (let t = 0; t < sec - 1e-9; t += dt) r.res.update(dt, x, z);
}

// ───────────────────────── 素材表、掉落表 ─────────────────────────

test("素材表（4.3）：补齐 7 个 id，风铃草、枫心木是稀有素材，其余不是", () => {
    const want: [string, string, string, string, boolean][] = [
        ["crucian", "鲫鱼", "长风原", "fish", false], ["maple", "枫木", "赤枫丘", "wood", false], ["daisy", "野菊", "赤枫丘", "herb", false],
        ["boarBristle", "猪鬃", "赤枫丘", "hide", false], ["creekFish", "溪鱼", "赤枫丘", "fish", false],
        ["windbell", "风铃草", "长风原", "herb", true], ["mapleHeart", "枫心木", "赤枫丘", "wood", true],
    ];
    for (const [id, name, area, cat, rare] of want) {
        const m = materialDef(id)!;
        assert.ok(m, id);
        assert.equal(m.name, name); assert.equal(m.area, area); assert.equal(m.category, cat); assert.equal(!!m.rare, rare, id);
    }
    for (const id of ["oak", "plantain", "copper", "wolfHide"]) assert.ok(!MATERIALS[id].rare, id);
});

test("掉落表（4.3）：野猪 → 猪鬃、林猴 → 枫木、枫叶精 → 野菊（设计 10 §3.1），长风原的怪不变", () => {
    assert.equal(DROP_TABLES.boar.mats[0].id, "boarBristle");
    assert.equal(DROP_TABLES.monkey.mats[0].id, "maple");
    assert.equal(DROP_TABLES.mapleSprite.mats[0].id, "daisy");
    assert.equal(DROP_TABLES.wolf.mats[0].id, "wolfHide");
    assert.equal(DROP_TABLES.imp.mats[0].id, "copper");
});

test("configCheck（4.3）：全部检查 0 错误；宝箱素材换成稀有素材时报错", async () => {
    const log = console.log, lines: string[] = [];
    console.log = (...a: unknown[]) => { lines.push(a.join(" ")); };
    const chifeng = RESOURCE_AREAS["赤枫丘"] as { chestMats: readonly string[] };
    const old = chifeng.chestMats;
    try {
        assert.equal(await runAll(), 0);
        chifeng.chestMats = ["mapleHeart"];
        lines.length = 0;
        assert.equal(await runAll(), 1);
        assert.ok(lines.some(l => l.includes("赤枫丘.chestMats：mapleHeart 是稀有素材，宝箱不该掉")), lines.join(" | "));
    } finally { chifeng.chestMats = old; console.log = log; }
});

test("宝箱掉落 rollChest：确定性；金币、1 件绿或蓝装、1 种本区域素材 2~3 个", () => {
    const out = newDropResult();
    const mats = RESOURCE_AREAS["长风原"].chestMats;
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
        rollChest(10, i, -i * 7, SEED + LOOT_SALT, mats, out);
        assert.ok(out.gold > 0);
        assert.equal(out.itemCount, 1);
        assert.ok(out.items[0].quality === "green" || out.items[0].quality === "blue", out.items[0].quality);
        assert.equal(out.items[0].level, 10);
        assert.equal(out.matCount, 1);
        assert.ok(mats.indexOf(out.mats[0].id) >= 0);
        assert.ok(out.mats[0].count >= 2 && out.mats[0].count <= 3);
        seen.add(out.items[0].quality);
    }
    assert.deepEqual([...seen].sort(), ["blue", "green"]);
    const a = JSON.stringify(rollChest(5, 11, 22, SEED + LOOT_SALT, mats, newDropResult()));
    assert.equal(JSON.stringify(rollChest(5, 11, 22, SEED + LOOT_SALT, mats, newDropResult())), a);
    // 没有候选素材时不掉素材
    assert.equal(rollChest(5, 11, 22, SEED + LOOT_SALT, [], out).matCount, 0);
});

// ───────────────────────── 位置生成 ─────────────────────────

test("位置生成：确定性（同一块两次结果相同），不同块不同", () => {
    for (const [cx, cz] of [[0, 0], [3, 2], [-1, 5]]) {
        const a = JSON.stringify(generateResources(generateChunk(cx, cz), []));
        const b = JSON.stringify(generateResources(generateChunk(cx, cz), []));
        assert.equal(a, b);
    }
    assert.notEqual(JSON.stringify(generateResources(generateChunk(0, 0), [])), JSON.stringify(generateResources(generateChunk(1, 0), [])));
});

test("位置生成：只在合适的格子（草药 = 草地挨着树或灌木为主；矿脉 = 可走格挨着岩石；宝箱 = 四面可走），产出按区域", () => {
    let herb = 0, herbEdge = 0, ore = 0, chest = 0;
    for (let cz = -4; cz <= 8; cz++) for (let cx = -4; cx <= 8; cx++) {
        const d = generateChunk(cx, cz), k = d.kinds, N = CHUNK_CELLS;
        for (const s of generateResources(d, [])) {
            const lx = s.gx - cx * N, lz = s.gz - cz * N, i = lz * N + lx;
            assert.ok(lx > 0 && lz > 0 && lx < N - 1 && lz < N - 1, "不在块边上");
            assert.ok(k[i] === Cell.Grass || k[i] === Cell.Sand, `格子类型 ${k[i]}`);
            const n4 = [k[i - 1], k[i + 1], k[i - N], k[i + N]];
            const x = (s.gx + 0.5) * CELL, z = (s.gz + 0.5) * CELL;
            const area = areaAt(x, z);
            assert.equal(s.area, area);
            assert.ok(RESOURCE_AREAS[area], area);
            if (s.kind === "herb") {
                herb++;
                assert.equal(k[i], Cell.Grass);
                assert.equal(s.materialId, RESOURCE_AREAS[area].herb);
                assert.ok(!n4.some(v => v === Cell.Rock || v === Cell.Mountain));
                let edge = false;
                for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const v = k[i + dz * N + dx]; if (v === Cell.Tree || v === Cell.Bush) edge = true; }
                if (edge) herbEdge++;
            } else if (s.kind === "ore") {
                ore++;
                assert.equal(s.materialId, RESOURCE_AREAS[area].ore);
                assert.ok(n4.some(v => v === Cell.Rock || v === Cell.Mountain), "矿脉挨着岩石");
            } else {
                chest++;
                assert.ok(n4.every(v => v === Cell.Grass || v === Cell.Sand), "宝箱四面可走");
            }
        }
    }
    assert.ok(herb > 50 && ore > 5, `草药 ${herb}、矿脉 ${ore}`);
    // 林地边缘的概率是空旷草地的 10 倍：边缘的应占多数
    assert.ok(herbEdge / herb > 0.5, `林地边缘的草药 ${herbEdge}/${herb}`);
    assert.ok(chest >= 1 && chest <= 9, `13×13 块里宝箱 ${chest} 个（每 6×6 块最多 1 个）`);
});

test("位置生成：小地图上树旁出草药、岩石旁出矿脉，空旷草地很少；不在表里的区域不生成", () => {
    // fakeChunk 的 (0,0) 块在长风原
    assert.equal(areaAt(32, 32), "长风原");
    const list = generateResources(fakeChunk(0, 0), []);
    const herbs = list.filter(s => s.kind === "herb"), ores = list.filter(s => s.kind === "ore");
    for (const o of ores) assert.ok(Math.abs(o.gx - 20) === 1, `矿脉在岩石列两边：${o.gx}`);
    const edge = herbs.filter(h => Math.abs(h.gx - 8) <= 1).length;
    assert.ok(edge >= herbs.length - 3, `草药 ${herbs.length} 个，林边 ${edge} 个`);
    // 很远的地方（外圈单元）不在 RESOURCE_AREAS 里
    assert.deepEqual(generateResources(fakeChunk(200, 200), []), []);
});

// ───────────────────────── 采集、恢复、存档 ─────────────────────────

const WINDBELL_SAVE: RarePointInfo = { id: "changfeng_windbell", materialId: "windbell", weather: "wind", period: "", radius: 3, x: 500, z: 420 };

test("草药：靠近按交互键采到 2 个车前草，10 分钟（600 秒）后恢复；599 秒时还没恢复", () => {
    const r = rig();
    const h = firstOf(r, "herb");
    const p = at(h);
    const got: [string, number, string][] = [];
    r.res.onGathered = (id, n, _lost, kind) => got.push([id, n, kind]);
    assert.ok(r.res.canInteract(p.x + 1, p.z));
    assert.equal(r.res.interact(p.x + 1, p.z), true);
    assert.deepEqual(got, [[h.materialId, 2, "herb"]]);
    assert.equal(r.bag.mats[h.materialId], 2);
    assert.equal(r.res.available(h), false);
    assert.ok(r.res.holding, "采完后占住交互键一小段");
    tick(r, p.x, p.z, 0.5);
    assert.equal(r.res.holding, false);
    assert.equal(r.res.nearestInteractable(p.x, p.z)?.node === h, false);
    r.clock.seconds += 599;
    assert.equal(r.res.available(h), false);
    r.clock.seconds += 1;
    assert.equal(r.res.available(h), true);
    assert.equal(r.res.interact(p.x, p.z), true);
    assert.equal(r.bag.mats[h.materialId], 4);
});

test("草药：交互距离 2.5 米；远了采不到，矿脉不能按键采", () => {
    const r = rig();
    const h = firstOf(r, "herb");
    const p = at(h);
    const n = r.res.nearestInteractable(p.x + 2.4, p.z);
    assert.ok(n && n.node!.kind !== "ore");
    const o = firstOf(r, "ore");
    const q = at(o);
    const m = r.res.nearestInteractable(q.x, q.z);
    assert.ok(!m || m.node!.kind !== "ore", "矿脉不在交互列表里");
});

test("存档往返：采过的草药、矿脉、开过的宝箱、稀有素材点读档后状态一样；坏数据跳过", () => {
    const r = rig([WINDBELL_SAVE]);
    const h = firstOf(r, "herb");
    r.res.interact(at(h).x, at(h).z);
    const c = firstOf(r, "chest");
    r.res.interact(at(c).x, at(c).z);
    const o = firstOf(r, "ore");
    tick(r, at(o).x, at(o).z);
    const t = r.host.list.find(t => t.pos.x === at(o).x && t.pos.z === at(o).z)!;
    r.clock.seconds = 1100;
    for (let i = 0; i < 3; i++) t.onArrowHit(1);
    r.weather.id = "wind";
    tick(r, WINDBELL_SAVE.x, WINDBELL_SAVE.z, 0.1);
    r.clock.seconds = 1200;
    r.res.interact(WINDBELL_SAVE.x, WINDBELL_SAVE.z);
    assert.equal(r.bag.mats.windbell, 1);
    const save = JSON.parse(JSON.stringify(r.res.serialize())) as ResourcesSave;
    assert.equal(save.v, 1);
    const recs: number[][] = [];
    for (let i = 0; i < save.n.length; i += 3) recs.push(save.n.slice(i, i + 3));
    assert.deepEqual(recs.sort((a, b) => a[2] - b[2]), [[h.gx, h.gz, 1000], [o.gx, o.gz, 1100]]);
    assert.deepEqual(save.c, [c.gx, c.gz]);
    assert.deepEqual(save.r, [[WINDBELL_SAVE.id, 1200]]);
    const r2 = rig([WINDBELL_SAVE]);
    r2.clock.seconds = 1200;   // 游戏里时钟先读档（注册在前），资源点读档时时钟已是存档时刻
    r2.res.deserialize(save);
    const h2 = firstOf(r2, "herb"), c2 = firstOf(r2, "chest"), o2 = firstOf(r2, "ore");
    assert.equal(r2.res.available(h2), false);
    assert.equal(r2.res.available(c2), false);
    assert.equal(r2.res.available(o2), false);
    assert.equal(o2.ore!.dead, true, "读档后采过的矿脉不能射");
    r2.weather.id = "wind";
    tick(r2, 0, 0, 0.1);
    assert.equal(r2.res.rareVisible(WINDBELL_SAVE.id), false, "读档后风铃草还在恢复中");
    r2.clock.seconds = 1600;
    assert.equal(r2.res.available(h2), true, "读档后照样 10 分钟恢复");
    assert.equal(r2.res.available(o2), false);
    r2.clock.seconds = 1700;
    assert.equal(r2.res.available(o2), true);
    assert.equal(r2.res.available(c2), false, "宝箱不恢复");
    r2.clock.seconds = 1800;
    tick(r2, 0, 0, 0.1);
    assert.equal(r2.res.rareVisible(WINDBELL_SAVE.id), true);
    // 坏数据
    r2.res.deserialize({ v: 1, n: [1.5, 2, 3, "x" as any, 1, 2], c: [NaN as any, 1], r: [[1 as any, 2], ["ok", 5]] });
    assert.deepEqual(r2.res.serialize().n, []);
    assert.deepEqual(r2.res.serialize().c, []);
    r2.res.deserialize(undefined);
    assert.deepEqual(r2.res.serialize(), { v: 1, n: [], c: [], r: [] });
});

test("宝箱：靠近按交互键打开，掉落交给 drop（金币、绿蓝装、本区域素材），开一次就没了", () => {
    const r = rig();
    const c = firstOf(r, "chest");
    let opened = 0;
    r.res.onChestOpened = () => opened++;
    assert.equal(r.res.interact(at(c).x, at(c).z), true);
    assert.equal(opened, 1);
    assert.equal(r.drops.length, 1);
    const d = r.drops[0];
    assert.ok(d.gold > 0 && d.itemCount === 1 && d.matCount === 1);
    assert.ok(RESOURCE_AREAS[c.area].chestMats.indexOf(d.mats[0].id) >= 0);
    r.clock.seconds += 100000;
    assert.equal(r.res.available(c), false);
    assert.equal(r.res.interact(at(c).x, at(c).z), r.res.holding);
    assert.equal(r.drops.length, 1);
});

// ───────────────────────── 矿脉 ─────────────────────────

test("矿脉：射中 3 次出铜矿（第 1、2 次不出），燃烧跳伤（elementStacks = 0）不算次数；10 分钟后恢复成新的 3 次", () => {
    const r = rig();
    const o = firstOf(r, "ore");
    const p = at(o);
    tick(r, p.x, p.z);
    const t = r.host.list.find(t => t.pos.x === p.x && t.pos.z === p.z)!;
    assert.ok(t, "主角附近的矿脉注册成箭靶");
    assert.ok(t.id >= 1 << 29, "矿脉 id 不和怪物、首领重复");
    const hits: number[] = [];
    r.res.onOreHit = (_x, _z, n) => hits.push(n);
    const hit = { amount: 1, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "fire", elementStacks: 1 };
    t.onArrowHit(1, hit);
    t.onArrowHit(1, { ...hit, elementStacks: 0 });   // 燃烧跳伤
    t.onArrowHit(1, hit);
    assert.deepEqual(hits, [1, 2]);
    assert.equal(r.bag.mats.copper ?? 0, 0);
    t.onArrowHit(1, hit);
    assert.equal(r.bag.mats.copper, 2);
    assert.equal(t.dead, true);
    t.onArrowHit(1, hit);
    assert.equal(r.bag.mats.copper, 2, "出过矿后再射不出");
    tick(r, p.x, p.z);
    assert.ok(r.host.list.indexOf(t) < 0, "出过矿的矿脉不再是箭靶");
    r.clock.seconds += 600;
    tick(r, p.x, p.z);
    assert.ok(r.host.list.indexOf(t) >= 0);
    assert.equal(t.dead, false);
    t.onArrowHit(1, hit); t.onArrowHit(1, hit);
    assert.equal(r.bag.mats.copper, 2);
    t.onArrowHit(1, hit);
    assert.equal(r.bag.mats.copper, 4);
});

test("矿脉接进 MonsterManager：箭能射中（在 targets 里、damage 转给矿脉），自动瞄准不选（nearest 为 null），元素状态的燃烧不算次数", () => {
    const LAYA_STUB: any = new Proxy(function () { }, {
        get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
        apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
    });
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    try {
        const nav = new NavGrid();
        const mm = new MonsterManager(LAYA_STUB, nav, new PathService(nav, 1000), new SpawnRegistry());
        const r = rig();
        const res = new Resources({ clock: r.clock, materials: r.bag, arrows: mm, debug: false });
        for (const [cx, cz] of HOME_CHUNKS) res.loadChunkNow(cx, cz);
        const o = res.nodes().find(n => n.kind === "ore")!;
        const p = at(o);
        for (let i = 0; i < 5; i++) res.update(0.05, p.x, p.z);
        assert.ok(mm.arrowTargetCount > 0);
        const t = mm.targets.find(t => t.pos.x === p.x && t.pos.z === p.z) as any;
        assert.ok(t, "矿脉在 targets 里（箭能射中）");
        assert.equal(mm.nearest({ x: p.x, z: p.z }, 28), null, "自动瞄准不选矿脉");
        assert.equal(mm.reactorFor({ id: t.id }), null, "没有命中反馈");
        const st = new ElementStatus(mm);
        const wrapped = st.wrap(mm);
        const hit = { amount: 1, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "fire", elementStacks: 1 };
        wrapped.damage(t, 1, hit);
        for (let i = 0; i < 300; i++) st.update(1 / 60);   // 燃烧跳几次伤害，不算矿脉次数
        assert.equal(t.hits, 1);
        wrapped.damage(t, 1, hit);
        wrapped.damage(t, 1, hit);
        assert.equal(r.bag.mats.copper, 2);
        res.destroy();
        assert.equal(mm.arrowTargetCount, 0, "destroy 注销全部箭靶");
        mm.destroy();
    } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
        events.offAll({});
        clearDebug();
    }
});

// ───────────────────────── 稀有素材点 ─────────────────────────

const WINDBELL: RarePointInfo = { id: "changfeng_windbell", materialId: "windbell", weather: "wind", period: "", radius: 3, x: 500, z: 420 };
const MAPLE_HEART: RarePointInfo = { id: "chifeng_mapleHeart", materialId: "mapleHeart", weather: "", period: "dusk", radius: 3, x: -500, z: 2000 };

test("稀有素材点的条件 rareConditionMet：风铃草要大风，枫心木要黄昏，空串不限", () => {
    assert.equal(rareConditionMet(WINDBELL, "wind", "night"), true);
    assert.equal(rareConditionMet(WINDBELL, "rain", "day"), false);
    assert.equal(rareConditionMet(MAPLE_HEART, "rain", "dusk"), true);
    assert.equal(rareConditionMet(MAPLE_HEART, "clear", "day"), false);
    assert.equal(rareConditionMet({ weather: "wind", period: "dusk" }, "wind", "day"), false);
});

test("稀有素材点：条件满足时出现；条件结束后 1 分钟（60 秒）才消失，59 秒时还在", () => {
    const r = rig([WINDBELL]);
    const changes: [string, boolean][] = [];
    r.res.onRareChanged = (id, _m, v) => changes.push([id, v]);
    tick(r, 0, 0, 1);
    assert.equal(r.res.rareVisible(WINDBELL.id), false);
    r.weather.id = "wind";
    tick(r, 0, 0, 0.1);
    assert.equal(r.res.rareVisible(WINDBELL.id), true);
    assert.ok(r.res.views.slice(0, r.res.viewCount).every(v => v.kind !== "rare"), "离得远不画");
    r.weather.id = "clear";
    tick(r, 0, 0, 59, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), true, "59 秒还在");
    tick(r, 0, 0, 1.5, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), false, "60 秒后消失");
    assert.deepEqual(changes, [[WINDBELL.id, true], [WINDBELL.id, false]]);
    // 倒计时中条件又满足：倒计时取消
    r.weather.id = "wind"; tick(r, 0, 0, 0.1);
    r.weather.id = "clear"; tick(r, 0, 0, 30, 0.5);
    r.weather.id = "wind"; tick(r, 0, 0, 0.1);
    r.weather.id = "clear"; tick(r, 0, 0, 40, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), true, "重新计时：40 秒还在");
});

test("稀有素材点：60 秒到时主角正站在圈里（在采），等他采完；采到 1 个风铃草，10 分钟内不再出现", () => {
    const r = rig([WINDBELL]);
    r.weather.id = "wind";
    tick(r, WINDBELL.x, WINDBELL.z, 0.3);
    assert.ok(r.res.views.slice(0, r.res.viewCount).some(v => v.kind === "rare" && v.materialId === "windbell"), "画出来（带光柱）");
    r.weather.id = "clear";
    tick(r, WINDBELL.x + 1, WINDBELL.z, 70, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), true, "主角在圈里：没消失");
    const n = r.res.nearestInteractable(WINDBELL.x + 1, WINDBELL.z);
    assert.equal(n?.kind, "rare");
    assert.equal(r.res.interact(WINDBELL.x + 1, WINDBELL.z), true);
    assert.equal(r.bag.mats.windbell, 1);
    assert.equal(r.res.rareVisible(WINDBELL.id), false);
    r.weather.id = "wind";
    r.clock.seconds += 599;
    tick(r, 0, 0, 0.1);
    assert.equal(r.res.rareVisible(WINDBELL.id), false, "10 分钟内不出现");
    r.clock.seconds += 1;
    tick(r, 0, 0, 0.1);
    assert.equal(r.res.rareVisible(WINDBELL.id), true);
    // 主角离开圈：60 秒到了就消失
    r.weather.id = "clear";
    tick(r, WINDBELL.x + 1, WINDBELL.z, 70, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), true);
    tick(r, 0, 0, 0.5);
    assert.equal(r.res.rareVisible(WINDBELL.id), false);
});

test("稀有素材点：枫心木黄昏出现；暂停（dt = 0）时 1 分钟不走", () => {
    const r = rig([MAPLE_HEART]);
    r.clock.phase = "dusk";
    tick(r, 0, 0, 0.1);
    assert.equal(r.res.rareVisible(MAPLE_HEART.id), true);
    r.clock.phase = "night";
    for (let i = 0; i < 1000; i++) r.res.update(0, 0, 0);
    assert.equal(r.res.rareVisible(MAPLE_HEART.id), true);
    tick(r, 0, 0, 61, 0.5);
    assert.equal(r.res.rareVisible(MAPLE_HEART.id), false);
});

// ───────────────────────── 采集量倍数 ─────────────────────────

test("采集量倍数 gatherMul：清晨 +20%、雨天草药 +50%（雷暴也算雨），两者相乘；矿石不吃雨天", () => {
    near(gatherMul("herb", "day", "clear"), 1, 1e-9);
    near(gatherMul("herb", "dawn", "clear"), 1.2, 1e-9);
    near(gatherMul("herb", "day", "rain"), 1.5, 1e-9);
    near(gatherMul("herb", "day", "storm"), 1.5, 1e-9);
    near(gatherMul("herb", "dawn", "rain"), 1.2 * 1.5, 1e-9);
    near(gatherMul("ore", "day", "rain"), 1, 1e-9);
    near(gatherMul("ore", "dawn", "rain"), 1.2, 1e-9);
    near(gatherMul("rare", "dawn", "wind"), 1.2, 1e-9);
    near(gatherMul("herb", "dusk", "wind"), 1, 1e-9);
});

test("采集量 gatherYield：整数部分必得，小数部分按概率进位，期望 = 基数 × 倍数", () => {
    assert.equal(gatherYield("herb", 2, "day", "clear", 0.99), 2);
    assert.equal(gatherYield("herb", 2, "day", "rain", 0.99), 3);   // 2 × 1.5 = 3 整
    assert.equal(gatherYield("herb", 2, "dawn", "clear", 0.39), 3);   // 2.4：r < 0.4 进位
    assert.equal(gatherYield("herb", 2, "dawn", "clear", 0.41), 2);
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += gatherYield("herb", 2, "dawn", "rain", (i + 0.5) / 1000);
    near(sum / 1000, 2 * 1.2 * 1.5, 0.01);
});

test("采集量接进 Resources：雨天的清晨采草药得 3 或 4 个（3.6）", () => {
    const r = rig();
    const h = firstOf(r, "herb");
    r.clock.phase = "dawn";
    r.weather.id = "rain";
    r.res.interact(at(h).x, at(h).z);
    const n = r.bag.mats[h.materialId];
    assert.ok(n === 3 || n === 4, `${n}`);
});

// ───────────────────────── 交互优先级 ─────────────────────────

test("交互优先级 interactPriority：NPC > 风铃石 > 观天石 > 资源点 > 砍树；对话开着时什么都不做", () => {
    const all = { dialogOpen: false, nearNpc: true, nearWaystone: true, nearWeatherStone: true, nearResource: true };
    assert.equal(interactPriority(all), "talk");
    assert.equal(interactPriority({ ...all, nearNpc: false }), "waystone");
    assert.equal(interactPriority({ ...all, nearNpc: false, nearWaystone: false }), "weatherStone");
    assert.equal(interactPriority({ ...all, nearNpc: false, nearWaystone: false, nearWeatherStone: false }), "resource");
    assert.equal(interactPriority({ dialogOpen: false, nearNpc: false, nearWaystone: false, nearWeatherStone: false, nearResource: false }), "chop");
    assert.equal(interactPriority({ ...all, dialogOpen: true }), "none");
});

test("interactTarget 扩了可选的 nearResource：不传时返回值和以前一样；传了排在风铃石之后、砍树之前", () => {
    assert.equal(interactTarget(false, false, false), "chop");
    assert.equal(interactTarget(true, false, true), "talk");
    assert.equal(interactTarget(false, false, true), "waystone");
    assert.equal(interactTarget(false, true, true), "none");
    assert.equal(interactTarget(false, false, false, true), "resource");
    assert.equal(interactTarget(false, false, true, true), "waystone");
    assert.equal(interactTarget(true, false, false, true), "talk");
});

// ───────────────────────── 画面 ─────────────────────────

test("画面：只画 72 米内没被采的、按画质上限截（高 48 / 中 32 / 低 16，最近的优先）；采过的隐藏、恢复后显示", () => {
    const r = rig([], denseChunk);
    for (let cz = 0; cz <= 4; cz++) for (let cx = 0; cx <= 4; cx++) r.res.loadChunkNow(cx, cz);
    const cx = 160, cz = 160;
    const inView = r.res.nodes().filter(n => Math.hypot(n.x - cx, n.z - cz) <= 72).length;
    assert.ok(inView > 32, `小地图 72 米内 ${inView} 个`);
    for (const tier of ["high", "mid", "low"] as const) {
        r.res.tier = tier;
        tick(r, cx, cz);
        assert.equal(r.res.viewCount, Math.min(inView, RESOURCE_RENDER_CAPS[tier]), tier);
        // 按距离从近到远
        const d = r.res.views.slice(0, r.res.viewCount).map(v => Math.hypot(v.x - cx, v.z - cz));
        for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1] - 1e-9);
    }
    assert.deepEqual([RESOURCE_RENDER_CAPS.high, RESOURCE_RENDER_CAPS.mid, RESOURCE_RENDER_CAPS.low], [48, 32, 16]);
    r.res.tier = "high";
    tick(r, cx, cz);
    const v0 = r.res.views[0];
    const key = v0.key;
    const n = r.res.nodes().find(n => n.key === key)!;
    if (n.kind !== "ore") r.res.interact(n.x, n.z);
    else { tick(r, n.x, n.z); const t = r.host.list.find(t => t.pos.x === n.x && t.pos.z === n.z)!; for (let i = 0; i < 3; i++) t.onArrowHit(1); }
    tick(r, cx, cz);
    assert.ok(!r.res.views.slice(0, r.res.viewCount).some(v => v.key === key), "采过的不画");
    r.clock.seconds += 600;
    tick(r, cx, cz);
    assert.ok(r.res.views.slice(0, r.res.viewCount).some(v => v.key === key), "恢复后画");
});

test("块卸载：资源点和矿脉箭靶都去掉；采集记录保留，重新加载后照样没恢复", () => {
    const r = rig([], fakeChunk);
    r.res.loadChunkNow(0, 0);
    const h = r.res.nodes().find(n => n.kind === "herb")!;
    r.res.interact(h.x, h.z);
    const o = r.res.nodes().find(n => n.kind === "ore")!;
    tick(r, o.x, o.z);
    assert.ok(r.host.list.length > 0);
    r.res.unloadChunk(0, 0);
    assert.equal(r.res.nodes().length, 0);
    assert.equal(r.host.list.length, 0);
    r.res.loadChunk(0, 0);
    assert.equal(r.res.nodes().length, 0, "loadChunk 排队，update 时才生成");
    tick(r, 0, 0, 0.05);
    const h2 = r.res.nodes().find(n => n.key === resourceKey(h.gx, h.gz))!;
    assert.equal(r.res.available(h2), false);
});

test("矿脉点燃后走远被注销，燃烧跳伤不抛异常（规划者补，4.3 复核必须修改 1）", () => {
    const LAYA_STUB: any = new Proxy(function () { }, {
        get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
        apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
    });
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    try {
        const nav = new NavGrid();
        const mm = new MonsterManager(LAYA_STUB, nav, new PathService(nav, 1000), new SpawnRegistry());
        const r = rig();
        const res = new Resources({ clock: r.clock, materials: r.bag, arrows: mm, debug: false });
        for (const [cx, cz] of HOME_CHUNKS) res.loadChunkNow(cx, cz);
        const o = res.nodes().find(n => n.kind === "ore")!;
        const p = at(o);
        for (let i = 0; i < 5; i++) res.update(0.05, p.x, p.z);
        const t = mm.targets.find(t => t.pos.x === p.x && t.pos.z === p.z) as any;
        const st = new ElementStatus(mm);
        st.wrap(mm).damage(t, 1, { amount: 1, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "fire", elementStacks: 1 });
        for (let i = 0; i < 5; i++) res.update(0.05, p.x + 500, p.z);   // 走远：矿脉被注销
        assert.equal(mm.targets.indexOf(t), -1);
        assert.equal(t.dead, true, "注销后算死亡");
        for (let i = 0; i < 300; i++) st.update(1 / 60);               // 燃烧继续跳：不能抛
        st.destroy();
        res.destroy();
        mm.destroy();
    } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
});

test("exclude：聚落圈里不生成资源点（规划者补，4.3 复核必须修改 2）；不给 exclude 时和原来一样", () => {
    const a = rig();
    for (const [cx, cz] of HOME_CHUNKS) a.res.loadChunkNow(cx, cz);
    const all = a.res.nodes();
    assert.ok(all.length > 0);
    const c = at(all[0]);
    const b = new Resources({ clock: a.clock, materials: a.bag, debug: false, exclude: (x, z) => (x - c.x) ** 2 + (z - c.z) ** 2 <= 30 * 30 });
    for (const [cx, cz] of HOME_CHUNKS) b.loadChunkNow(cx, cz);
    const kept = b.nodes();
    assert.ok(kept.every(n => { const q = at(n); return (q.x - c.x) ** 2 + (q.z - c.z) ** 2 > 30 * 30; }), "圈内没有资源点");
    assert.equal(kept.length, all.filter(n => { const q = at(n); return (q.x - c.x) ** 2 + (q.z - c.z) ** 2 > 30 * 30; }).length, "圈外的都在");
    b.destroy();
    a.res.destroy();
});

test("读档（规划者补，第 2 次复核建议 1、2）：采集时间比现在还晚的记录按现在算，600 秒后恢复；没注册的矿脉读档后仍是死亡", () => {
    const r = rig();
    const herb = firstOf(r, "herb");
    const ore = r.res.nodes().find(n => n.kind === "ore")!;
    r.res.deserialize({ v: 1, n: [herb.gx, herb.gz, r.clock.seconds + 5000], c: [], r: [] });
    assert.equal(r.res.available(herb), false);
    r.clock.seconds += 599;
    assert.equal(r.res.available(herb), false);
    r.clock.seconds += 1;
    assert.equal(r.res.available(herb), true, "未来时间按现在算：600 秒后恢复");
    assert.equal(ore.ore!.registered, false);
    assert.equal(ore.ore!.dead, true, "没注册的矿脉读档后仍是死亡（燃烧打不到）");
    r.res.destroy();
});
