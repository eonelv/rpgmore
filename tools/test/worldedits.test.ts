/**
 * 世界改动持久化测试（任务 2.5）：被测对象是 src/game/world/WorldEdits.ts 和 src/world/NavGrid.ts 新加的方法。
 *
 * 覆盖：往返（含存档格式的字面量）、按块应用（没缓存的块以后生成时叠加）、读档后已缓存的块被更新并通知重建、
 * 过期（树 3 天、灌木 1 天）、过期时格子上有主角 / 怪物、坏数据、改回原样、5000 棵树的存档大小。
 *
 * 用的是真实的世界生成（SEED 不变，设计 17 §3），格子位置由下面的常量给出：
 * - 块 (0,0) 的格子索引 194、199 是树（索引 = lz * 32 + lx，194 → 全局格子 (2, 6)，199 → (7, 6)）
 * - 块 (-6,-6) 的格子索引 100 是灌木（全局格子 (-188, -189)）
 * 设计规定和本任务定的数值（3 天 = 4320 秒、1 天 = 1440 秒、检查间隔 10 秒、20 KB）用字面量断言（计划修订 #51）。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { clearDebug, readouts } from "../../src/core/Debug.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { generateChunk } from "../../src/world/WorldGen.ts";
import { ClockReader, Occupants, WorldEdits, WorldEditsSave, nearCell } from "../../src/game/world/WorldEdits.ts";
import { Vec2 } from "../../src/core/Types.ts";
import { EDIT_EXPIRE_SECONDS, EDIT_TIME_STEP } from "../../src/data/World.ts";

const TREE = 6, STUMP = 8, BUSH = 7, GRASS = 0;
/** 块 (0,0) 里的两棵树 */
const T1 = { gx: 2, gz: 6 }, T2 = { gx: 7, gz: 6 };
/** 块 (-6,-6) 里的灌木 */
const B1 = { gx: -188, gz: -189 };

interface Rig {
    nav: NavGrid;
    clock: { seconds: number };
    occ: { player: { pos: Vec2 }; monsters: { pos: Vec2 }[] };
    we: WorldEdits;
    /** NavGrid.onCellChanged 收到的 (cx, cz, gx, gz) */
    changes: number[][];
}

/** 和 CellEdits 一样把 NavGrid 的回调转成 cellChanged 事件；主角默认站在远处 */
function rig(seconds = 0): Rig {
    const nav = new NavGrid();
    const changes: number[][] = [];
    nav.onCellChanged = (cx, cz, gx, gz) => { changes.push([cx, cz, gx, gz]); events.emit("cellChanged", { cx, cz, gx, gz }); };
    const clock = { seconds };
    const occ = { player: { pos: { x: 1000, z: 1000 } }, monsters: [] as { pos: Vec2 }[] };
    const we = new WorldEdits(nav, clock as ClockReader, occ as Occupants);
    return { nav, clock, occ, we, changes };
}

/** 运行 fn，结束后注销全部 WorldEdits 的监听（events 是全局的） */
function withRigs(fn: (make: (s?: number) => Rig) => void) {
    const all: Rig[] = [];
    try {
        fn(s => { const r = rig(s); all.push(r); return r; });
    } finally {
        for (const r of all) r.we.destroy();
        clearDebug();
    }
}

/** 推进游戏时间并让检查跑一次（10 秒间隔） */
function advance(r: Rig, seconds: number) {
    r.clock.seconds += seconds;
    r.we.update(10);
}

test("砍树后存档格式紧凑：块坐标、类型、每格 3 个字符", () => withRigs(make => {
    const a = make(100);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    assert.equal(a.we.timeOf(T1.gx, T1.gz), 100);
    // 索引 194、距保存 0 小时：194 × 256 = 49664 = 12·4096 + 8·64 + 0 → "MIA"；h = floor(100 / 60) = 1
    assert.deepEqual(a.we.serialize(), { v: 1, h: 1, c: [[0, 0, 8, "MIA"]] });
}));

test("往返：新的 NavGrid 读档后格子和时间都恢复（时间精确到 60 秒）", () => withRigs(make => {
    const a = make(100);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.clock.seconds = 700;
    a.nav.setCell(T2.gx, T2.gz, STUMP);
    a.clock.seconds = 1000;
    const save = JSON.parse(JSON.stringify(a.we.serialize())) as WorldEditsSave;
    a.we.destroy();

    const b = make(1000);
    b.we.deserialize(save);
    assert.equal(b.nav.kind(T1.gx, T1.gz), STUMP);
    assert.equal(b.nav.kind(T2.gx, T2.gz), STUMP);
    assert.equal(b.nav.editCount, 2);
    assert.equal(b.we.count, 2);
    // 保存时 16 小时（1000 / 60），树 1 在 1 小时、树 2 在 11 小时
    assert.equal(b.we.timeOf(T1.gx, T1.gz), 60);
    assert.equal(b.we.timeOf(T2.gx, T2.gz), 660);
    // 再存一次，内容不变
    assert.deepEqual(b.we.serialize(), save);
}));

test("按块应用：读档时没缓存的块不生成，之后第一次用到时叠加改动", () => withRigs(make => {
    const a = make();
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.nav.setCell(B1.gx, B1.gz, GRASS);
    const save = a.we.serialize();
    a.we.destroy();

    const b = make();
    b.we.deserialize(save);
    assert.equal(b.nav.cachedCount, 0);
    assert.equal(b.changes.length, 0);   // 没有缓存的块，不需要重建画面
    assert.equal(b.nav.kind(B1.gx, B1.gz), GRASS);
    assert.equal(b.nav.walkable(B1.gx, B1.gz), true);
    assert.equal(b.nav.kind(T1.gx, T1.gz), STUMP);
    // 块回收后重新生成，改动仍在
    b.nav.trim(100, 100);
    assert.equal(b.nav.cachedCount, 0);
    assert.equal(b.nav.kind(T1.gx, T1.gz), STUMP);
}));

test("读档后已缓存的块被更新，逐格通知重建，version 增加", () => withRigs(make => {
    const a = make();
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    const save = a.we.serialize();
    a.we.destroy();

    const b = make(500);
    assert.equal(b.nav.kind(T1.gx, T1.gz), TREE);   // 先缓存（相当于 warmUp 之后）
    const v0 = b.nav.version;
    b.we.deserialize(save);
    assert.equal(b.nav.kind(T1.gx, T1.gz), STUMP);
    assert.equal(b.nav.walkable(T1.gx, T1.gz), true);
    assert.deepEqual(b.changes, [[0, 0, 2, 6]]);
    assert.equal(b.nav.version, v0 + 1);
    // 读档不算玩家的新改动：时间来自存档（0），不是现在（500）
    assert.equal(b.we.timeOf(T1.gx, T1.gz), 0);
}));

test("读另一个存档（或新游戏）时，缓存块里不在新存档的改动恢复原样", () => withRigs(make => {
    const a = make();
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    a.changes.length = 0;
    a.we.deserialize(undefined);   // 新游戏
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
    assert.equal(a.nav.editCount, 0);
    assert.equal(a.we.count, 0);
    assert.deepEqual(a.changes, [[0, 0, 2, 6]]);
}));

test("过期：树桩 3 个游戏日（4320 秒）后长回树，通知重建", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.changes.length = 0;
    advance(a, 4319);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    advance(a, 1);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
    assert.equal(a.nav.walkable(T1.gx, T1.gz), false);
    assert.equal(a.nav.editCount, 0);
    assert.equal(a.we.count, 0);
    assert.equal(a.we.regrown, 1);
    assert.deepEqual(a.changes, [[0, 0, 2, 6]]);
}));

test("过期：灌木 1 个游戏日（1440 秒）后长回；块不在缓存里时只删改动", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(B1.gx, B1.gz, GRASS);
    a.nav.trim(100, 100);   // 块 (-6,-6) 离 (100,100) 超过 8 块，被回收
    assert.equal(a.nav.isCached(-6, -6), false);
    advance(a, 1439);
    assert.equal(a.nav.editOf(B1.gx, B1.gz), GRASS);
    advance(a, 1);
    assert.equal(a.nav.editOf(B1.gx, B1.gz), -1);
    assert.equal(a.nav.isCached(-6, -6), false);   // 不为了过期去生成块
    assert.equal(a.nav.kind(B1.gx, B1.gz), BUSH);
}));

test("导出顺序稳定：按格子索引升序，和砍的先后无关（2.4 的备份按内容去重）", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T2.gx, T2.gz, STUMP);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    // 194 → "MIA"，199 × 256 = 50944 = 12·4096 + 28·64 + 0 → "McA"
    assert.deepEqual(a.we.serialize().c, [[0, 0, 8, "MIAMcA"]]);
}));

test("没有会过期的改动时检查过一次，之后新砍的树照样过期", () => withRigs(make => {
    const a = make(0);
    advance(a, 0);   // 没有改动：最早过期时间 = 无穷大
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    advance(a, 4320);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
}));

test("不在缓存里的块过期时不生成原始块，一次检查全部做完", () => withRigs(make => {
    const a = make(0);
    const trees: number[][] = [];
    for (let cx = 0; trees.length < 6; cx++) {
        const i = generateChunk(cx, 30).kinds.indexOf(TREE);
        if (i >= 0) trees.push([cx * 32 + (i % 32), 30 * 32 + Math.floor(i / 32)]);
    }
    for (const [gx, gz] of trees) a.nav.setCell(gx, gz, STUMP);
    a.nav.trim(1000, 1000);
    advance(a, 4320);
    assert.equal(a.we.count, 0);
}));

test("缓存块过期需要原始数据：每次检查最多新生成 1 块，剩下的下一帧接着做", () => withRigs(make => {
    const a = make(0);
    const trees: number[][] = [];
    for (let cx = 0; trees.length < 6; cx++) {
        const i = generateChunk(cx, 40).kinds.indexOf(TREE);
        if (i >= 0) trees.push([cx * 32 + (i % 32), 40 * 32 + Math.floor(i / 32)]);
    }
    // 原始块缓存 4 块：砍完后缓存里是后 4 块，前 2 块要重新生成。
    // 第 1 次：生成第 1 块（挤掉第 3 块），恢复第 1、4、5、6 块，剩第 2、3 块
    for (const [gx, gz] of trees) a.nav.setCell(gx, gz, STUMP);
    advance(a, 4320);
    assert.equal(a.we.count, 2);
    a.we.update(0.016);
    assert.equal(a.we.count, 1);
    a.we.update(0.016);
    assert.equal(a.we.count, 0);
    for (const [gx, gz] of trees) assert.equal(a.nav.kind(gx, gz), TREE);
}));

test("检查间隔：累计 10 秒真实时间才检查一次", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.clock.seconds = 5000;
    a.we.update(9.9);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    a.we.update(0.1);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
}));

test("读档后按存档里的时间过期", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.clock.seconds = 4000;
    const save = a.we.serialize();
    a.we.destroy();
    const b = make(4000);
    b.we.deserialize(save);
    advance(b, 300);   // 4300 < 4320
    assert.equal(b.nav.kind(T1.gx, T1.gz), STUMP);
    advance(b, 20);
    assert.equal(b.nav.kind(T1.gx, T1.gz), TREE);
}));

test("过期时主角站在格子上：这次不长，离开后下次检查再长", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.occ.player.pos = { x: 5, z: 13 };   // 格子 (2,6) 的中心
    advance(a, 5000);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    a.occ.player.pos = { x: 6.3, z: 13 };   // 在右边的格子里，但离格子边 0.3 米（碰撞半径 0.45）
    advance(a, 10);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    a.occ.player.pos = { x: 6.6, z: 13 };   // 离格子边 0.6 米
    advance(a, 10);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
}));

test("过期时怪物站在格子上：这次不长", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.occ.monsters.push({ pos: { x: 3.8, z: 11.8 } });   // 斜对角贴着格子 (2,6) 的左上角（各 0.2 米）
    advance(a, 5000);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
    a.occ.monsters.length = 0;
    advance(a, 10);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
}));

test("nearCell：按方形距离判断，0.5 米以内算站在格子上", () => {
    assert.equal(nearCell({ x: 5, z: 13 }, 2, 6, 0.5), true);
    assert.equal(nearCell({ x: 6.49, z: 13 }, 2, 6, 0.5), true);
    assert.equal(nearCell({ x: 6.5, z: 13 }, 2, 6, 0.5), false);
    assert.equal(nearCell({ x: 3.6, z: 11.6 }, 2, 6, 0.5), true);
    assert.equal(nearCell({ x: 3.4, z: 11.6 }, 2, 6, 0.5), false);
});

test("改回原样：从 edits 里删掉", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.nav.setCell(T1.gx, T1.gz, TREE);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
    assert.equal(a.nav.editCount, 0);
    assert.equal(a.we.count, 0);
    assert.deepEqual(a.we.serialize(), { v: 1, h: 0, c: [] });
}));

test("再次砍同一格：时间更新为最新的一次", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    a.nav.setCell(T1.gx, T1.gz, TREE);
    a.clock.seconds = 2000;
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    assert.equal(a.we.timeOf(T1.gx, T1.gz), 2000);
    advance(a, 4319);
    assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP);
}));

test("坏数据：跳过坏的部分，其余照常恢复", () => withRigs(make => {
    const warn = console.warn;
    console.warn = () => { };
    try {
        const a = make(0);
        // 好的一条：块 (0,0) 索引 194 树桩
        const good = [0, 0, 8, "MIA"];
        const cases: unknown[] = [
            { v: 1, h: 1, c: [good, [99999, 0, 8, "MIA"]] },          // 块坐标越界
            { v: 1, h: 1, c: [good, [NaN, 0, 8, "MIA"]] },            // NaN
            { v: 1, h: 1, c: [good, [0.5, 0, 8, "MIA"]] },            // 非整数
            { v: 1, h: 1, c: [good, [1, 0, 99, "MIA"]] },             // 类型非法
            { v: 1, h: 1, c: [good, [1, 0, -1, "MIA"]] },
            { v: 1, h: 1, c: [good, [1, 0, 8, "MI"]] },               // 长度不对
            { v: 1, h: 1, c: [good, [1, 0, 8, "M!A"]] },              // 非法字符
            { v: 1, h: 1, c: [good, [1, 0, 8, "MIA "]] },             // 多出的字符
            { v: 1, h: 1, c: [good, [1, 0, 8, 123]] },                // 不是字符串
            { v: 1, h: 1, c: [good, "坏", null, [1, 0, 8]] },         // 行不是数组、缺格子串
        ];
        for (const save of cases) {
            a.we.deserialize(save as WorldEditsSave);
            assert.equal(a.nav.kind(T1.gx, T1.gz), STUMP, JSON.stringify(save));
            assert.equal(a.nav.editCount, 1, JSON.stringify(save));
            assert.equal(a.we.count, 1, JSON.stringify(save));
        }
        // 格子串用 18 位编码，索引最大 1023（"__A"），不会越界：解出来是块 (1,0) 的最后一格
        a.we.deserialize({ v: 1, h: 1, c: [good, [1, 0, 8, "__A"]] });
        assert.equal(a.nav.editOf(63, 31), STUMP);
        assert.equal(a.nav.editCount, 2);
        // 整体坏掉：当作没有改动
        for (const save of [null, "坏", 5, { v: 2, h: 1, c: [good] }, { v: 1, h: NaN, c: [good] }, { v: 1, h: 1, c: "x" }, {}]) {
            a.we.deserialize(save as unknown as WorldEditsSave);
            assert.equal(a.nav.kind(T1.gx, T1.gz), TREE, JSON.stringify(save));
            assert.equal(a.nav.editCount, 0);
            assert.equal(a.we.count, 0);
        }
    } finally {
        console.warn = warn;
    }
}));

test("时间在未来（游戏时钟没恢复）：按现在算，之后照常过期", () => withRigs(make => {
    const a = make(0);
    a.we.deserialize({ v: 1, h: 1000, c: [[0, 0, 8, "MIA"]] });   // 存档时间 60000 秒，时钟是 0
    assert.equal(a.we.timeOf(T1.gx, T1.gz), 60000);
    advance(a, 0);
    assert.equal(a.we.timeOf(T1.gx, T1.gz), 0);
    advance(a, 4320);
    assert.equal(a.nav.kind(T1.gx, T1.gz), TREE);
}));

test("5000 棵树的存档小于 20 KB；读回后逐条一致", () => withRigs(make => {
    const a = make(0);
    let n = 0;
    for (let cx = 0; n < 5000; cx++) {
        for (let cz = 0; cz < 10 && n < 5000; cz++) {
            const c = generateChunk(cx, cz);
            for (let i = 0; i < c.kinds.length && n < 5000; i++) {
                if (c.kinds[i] !== TREE) continue;
                a.clock.seconds = n * 3;   // 时间各不相同，跨 4 个多小时
                a.nav.setCell(cx * 32 + (i % 32), cz * 32 + Math.floor(i / 32), STUMP);
                n++;
            }
        }
    }
    assert.equal(a.nav.editCount, 5000);
    assert.equal(a.we.count, 5000);
    const json = JSON.stringify(a.we.serialize());
    assert.ok(json.length < 20480, `存档 ${json.length} 字节`);
    console.log(`    5000 棵树：${json.length} 字节`);
    const exported = a.nav.exportEdits();
    a.we.destroy();
    const b = make(a.clock.seconds);
    b.we.deserialize(JSON.parse(json));
    assert.deepEqual(b.nav.exportEdits(), exported);
    assert.equal(b.we.count, 5000);
}));

test("过期检查限量：一次最多恢复 128 格，剩下的下一帧接着做", () => withRigs(make => {
    const a = make(0);
    let n = 0;
    for (let cx = 0; n < 200; cx++) {
        const c = generateChunk(cx, 20);
        for (let i = 0; i < c.kinds.length && n < 200; i++) {
            if (c.kinds[i] !== TREE) continue;
            a.nav.setCell(cx * 32 + (i % 32), 20 * 32 + Math.floor(i / 32), STUMP);
            n++;
        }
    }
    a.nav.trim(1000, 1000);   // 块都不在缓存里，不受生成预算限制
    a.clock.seconds = 5000;
    a.we.update(10);
    assert.equal(a.we.count, 72);
    a.we.update(0.016);   // 没做完：下一帧接着做，不等 10 秒
    assert.equal(a.we.count, 0);
}));

test("过期表：树桩 4320 秒、草地 1440 秒；都短于存档能表示的 255 小时", () => {
    assert.deepEqual({ ...EDIT_EXPIRE_SECONDS }, { 8: 4320, 0: 1440 });
    assert.equal(EDIT_TIME_STEP, 60);
    for (const k in EDIT_EXPIRE_SECONDS) assert.ok(EDIT_EXPIRE_SECONDS[k] < 255 * 60, `类型 ${k}`);
});

test("DEBUG 读数", () => withRigs(make => {
    const a = make(0);
    a.nav.setCell(T1.gx, T1.gz, STUMP);
    const r = readouts().find(x => x.name === "世界改动");
    assert.equal(r.read(), "1 格 · 已长回 0");
}));

// ── 批次 B 接线：CellEdits 把同一帧的阻挡通知合并成一次（计划修订 #88 ①） ──
import { CellEdits } from "../../src/game/world/CellEdits.ts";

test("CellEdits：同一帧多个格子变成阻挡，flush 时只通知一次", () => {
    const nav = new NavGrid();
    const rebuilt: string[] = [];
    let blocked = 0, cancelled = 0;
    const chunks = { rebuild: (cx: number, cz: number) => { rebuilt.push(`${cx},${cz}`); } };
    const map = { invalidate() { } };
    const player = { onCellBlocked: () => { blocked++; } };
    const units = { monsters: [{ cancelPath: () => { cancelled++; } }, { cancelPath: () => { cancelled++; } }] };
    const ce = new CellEdits(nav, chunks as any, map, player, units);
    try {
        // 找 3 个可走的格子，改成树（阻挡）
        const cells: [number, number][] = [];
        for (let gx = 0; cells.length < 3 && gx < 2000; gx++) if (nav.walkable(gx, 5)) cells.push([gx, 5]);
        const TREE = findBlocking(nav);
        for (const [gx, gz] of cells) nav.setCell(gx, gz, TREE);
        assert.equal(blocked, 0, "setCell 时不立即通知");
        assert.ok(rebuilt.length >= 3, "画面照常立即重建");
        ce.flush();
        assert.equal(blocked, 1);
        assert.equal(cancelled, 2);
        ce.flush();
        assert.equal(blocked, 1, "没有新的阻挡，flush 不再通知");
        // 改回可走（例如砍掉）：只是多了一条路，不通知
        for (const [gx, gz] of cells) nav.setCell(gx, gz, walkableKind(nav));
        ce.flush();
        assert.equal(blocked, 1, "格子变成可走时不通知");
    } finally { ce.destroy(); }
});

/** 找一个不可走的格子类型（树或岩石），用来把格子改成阻挡 */
function findBlocking(nav: NavGrid): number {
    for (let gx = 0; gx < 4000; gx++) if (!nav.walkable(gx, 7)) return nav.kind(gx, 7);
    throw new Error("找不到阻挡格子");
}

/** 找一个可走的格子类型 */
function walkableKind(nav: NavGrid): number {
    for (let gx = 0; gx < 4000; gx++) if (nav.walkable(gx, 9)) return nav.kind(gx, 9);
    throw new Error("找不到可走格子");
}

// ───────── 任务 3.2 追加：烧掉的灌木的额外存活时间（extendLife） ─────────

test("extendLife：烧掉的灌木 1800 秒后才长回（表里的草地是 1440 秒）；没有记录的格子什么都不做", () => withRigs(make => {
    const r = make(0);
    r.nav.setCell(B1.gx, B1.gz, GRASS);
    r.we.extendLife(B1.gx, B1.gz, 360);
    advance(r, 1500);
    assert.equal(r.nav.kind(B1.gx, B1.gz), GRASS, "1500 秒时还没长回");
    advance(r, 310);
    assert.equal(r.nav.kind(B1.gx, B1.gz), BUSH, "1810 秒时长回");
    assert.equal(r.we.count, 0);
    r.we.extendLife(T1.gx, T1.gz, 100);
    assert.equal(r.we.count, 0);
}));
