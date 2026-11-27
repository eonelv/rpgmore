/**
 * 存档完善测试（任务 2.4）：被测对象是 src/core/Save.ts、src/core/MiniGameBackend.ts、src/game/AutoSave.ts。
 *
 * 覆盖：备份去重和每槽 3 份上限（计划修订 #29）、apply 有 warnings 时先备份、备份失败停止自动保存、
 * 小游戏平台存储（假的 wx / tt，含 10 MB 上限写满）、AutoSave 的状态和回调、saveRequested 的 1 秒节流、
 * 页面隐藏立即保存、存档字节数和 200 KB 警告、迁移按版本号依次执行，以及给 2.2 的 v1 → v2 迁移测试模板。
 *
 * 设计文档规定的数值（3 份、1 秒、200 KB、60 秒）用字面量断言（计划修订 #51）。
 * AutoSave 用假时钟按帧调用 tick；window、document、wx/tt 用注入的假对象（第 3 次复核起，见"页面和平台监听"一节）。
 */
import { test, assert } from "./run.ts";
import {
    BackupResult, CURRENT_VERSION, KVStore, SaveData, LocalBackend, MAX_BACKUPS_PER_SLOT, Migration, Persistent,
    SaveFile, SaveManager, SaveResult, checksumOf, fnv1a, migrations, utf8Bytes,
} from "../../src/core/Save.ts";
import { MiniGameStore, MiniGameStorageApi, createSaveBackend, detectMiniGame } from "../../src/core/MiniGameBackend.ts";
import { AutoSave, AutoSaveOptions, AutoSaveStatus, BackupBackend, URGENT_SAVE_REASONS } from "../../src/game/AutoSave.ts";
import { events } from "../../src/core/GameEvents.ts";
import { clearDebug, readouts } from "../../src/core/Debug.ts";
import { AUTOSAVE_MS, SAVE_SIZE_WARN_BYTES, SAVE_THROTTLE_MS } from "../../src/data/Balance.ts";

const SEED = 12345;
const KEY0 = "rpgmore.save.0";

// ───────── 工具 ─────────

/** 记录写入的内存存储；fullAfter 之后的写入抛 QuotaExceeded（模拟存满）；failKeys 里的键写入时抛异常 */
class RecStore implements KVStore {
    m = new Map<string, string>();
    writes: string[] = [];
    failWrite: (key: string) => boolean = () => false;
    getItem(k: string) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k: string, v: string) {
        if (this.failWrite(k)) throw new Error("QuotaExceededError");
        this.writes.push(k);
        this.m.set(k, v);
    }
    removeItem(k: string) { this.m.delete(k); }
    keys(prefix: string) { return [...this.m.keys()].filter(k => k.indexOf(prefix) === 0).sort(); }
}

/** 一个简单的持久系统 */
class Box implements Persistent<{ v: number }> {
    v = 0;
    fail = false;
    constructor(readonly saveKey: string) { }
    serialize() { return { v: this.v }; }
    deserialize(d: { v: number } | undefined) {
        if (this.fail) throw new Error("坏数据");
        this.v = d ? d.v : 0;
    }
}

/**
 * 假时钟：t 是系统时间（毫秒，AutoSave 的 now 读它），advance 按帧推进：每帧 t 前进、同时调用 auto.tick(dt)。
 * jump 只改系统时间、不跑帧（模拟手动改时间、自动校时）。帧长 50 毫秒和 Game.ts 的 MAX_DT 一致
 */
class FakeClock {
    t = 0;
    auto: AutoSave = null;
    constructor(readonly frameMs = 50) { }
    advance(ms: number) {
        while (ms > 0) {
            const d = Math.min(this.frameMs, ms);
            this.t += d;
            ms -= d;
            if (this.auto) this.auto.tick(d / 1000);
        }
    }
    jump(ms: number) { this.t += ms; }
}

/** 等所有已排队的 Promise 回调执行完 */
const flush = () => new Promise<void>(r => setTimeout(r, 0));

/** 静音 console.warn / console.error，返回收到的警告文本 */
async function quiet<T>(fn: (warns: string[]) => Promise<T> | T): Promise<T> {
    const w = console.warn, e = console.error, l = console.log;
    const warns: string[] = [];
    console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); };
    console.error = () => { };
    console.log = () => { };
    try {
        return await fn(warns);
    } finally {
        console.warn = w; console.error = e; console.log = l;
    }
}

/** 造一个合法存档的 JSON 字符串 */
function makeSave(v: number, seed = SEED): string {
    const m = new SaveManager(seed, { now: () => 1 });
    const b = new Box("box");
    b.v = v;
    m.register(b);
    return JSON.stringify(m.collect());
}

interface Rig {
    store: RecStore;
    backend: LocalBackend;
    saves: SaveManager;
    box: Box;
    clock: FakeClock;
    auto: AutoSave;
    statuses: AutoSaveStatus[];
    saveCount: () => number;
}

/** 组装一套 AutoSave（时间由假定时器提供），调用 start 后返回 */
async function rig(init?: (s: RecStore, box: Box) => void, opts: AutoSaveOptions = {}): Promise<Rig> {
    const store = new RecStore();
    const box = new Box("box");
    if (init) init(store, box);
    const backend = new LocalBackend(store);
    const saves = new SaveManager(SEED);
    saves.register(box);
    const clock = new FakeClock();
    const auto = new AutoSave(saves, backend, { now: () => clock.t, defer: () => () => { }, ...opts });
    clock.auto = auto;
    const statuses: AutoSaveStatus[] = [];
    auto.onChange(s => statuses.push(s));
    await auto.start();
    return { store, backend, saves, box, clock, auto, statuses, saveCount: () => store.writes.filter(k => k === KEY0).length };
}

// ───────── 备份：去重和上限 ─────────

test("备份按内容去重：同一份内容第二次备份不写新键，返回已有的键", async () => {
    const s = new RecStore();
    s.m.set(KEY0, "{broken");
    const b = new LocalBackend(s);
    const r1 = await b.backup(0, 100);
    const r2 = await b.backup(0, 200);
    assert.equal(r1.ok, true);
    assert.equal(r1.key, "rpgmore.save.0.bak.100");
    assert.equal(r2.ok, true);
    assert.equal(r2.deduped, true);
    assert.equal(r2.key, "rpgmore.save.0.bak.100");
    assert.equal(s.getItem("rpgmore.save.0.bak.200"), null);
    assert.deepEqual(s.keys("rpgmore.save.0.bak.").filter(k => !k.endsWith("index")), ["rpgmore.save.0.bak.100"]);
});

test("内容不同才备份新的一份；每槽最多保留 3 份，超过时删最旧的", async () => {
    const s = new RecStore();
    const b = new LocalBackend(s);
    assert.equal(MAX_BACKUPS_PER_SLOT, 3);
    const removed: string[] = [];
    for (let i = 1; i <= 5; i++) {
        s.m.set(KEY0, "bad" + i);
        const r = await b.backup(0, i);
        assert.equal(r.ok, true);
        assert.equal(r.key, "rpgmore.save.0.bak." + i);
        removed.push(...r.removed);
    }
    const left = s.keys("rpgmore.save.0.bak.").filter(k => !k.endsWith("index"));
    assert.deepEqual(left, ["rpgmore.save.0.bak.3", "rpgmore.save.0.bak.4", "rpgmore.save.0.bak.5"]);
    assert.deepEqual(removed, ["rpgmore.save.0.bak.1", "rpgmore.save.0.bak.2"]);
    assert.equal(s.getItem("rpgmore.save.0.bak.5"), "bad5");
    // 原存档本身不受影响
    assert.equal(s.getItem(KEY0), "bad5");
});

test("去重只比对仍在上限内的备份；被删掉的旧内容再出现会重新备份", async () => {
    const s = new RecStore();
    const b = new LocalBackend(s);
    for (let i = 1; i <= 4; i++) { s.m.set(KEY0, "bad" + i); await b.backup(0, i); }
    s.m.set(KEY0, "bad1");
    const r = await b.backup(0, 9);
    assert.equal(r.deduped, undefined);
    assert.equal(r.key, "rpgmore.save.0.bak.9");
    s.m.set(KEY0, "bad4");
    assert.equal((await b.backup(0, 10)).deduped, true);
});

test("各槽的备份互不影响", async () => {
    const s = new RecStore();
    const b = new LocalBackend(s);
    s.m.set(KEY0, "same");
    s.m.set("rpgmore.save.1", "same");
    assert.equal((await b.backup(0, 1)).key, "rpgmore.save.0.bak.1");
    const r = await b.backup(1, 2);
    assert.equal(r.key, "rpgmore.save.1.bak.2");
    assert.equal(r.deduped, undefined);
});

test("同一个 stamp 已被占用（0.3 留下的同名备份）时加序号，不覆盖", async () => {
    const s = new RecStore();
    s.m.set("rpgmore.save.0.bak.7", "old");
    s.m.set(KEY0, "new");
    const r = await new LocalBackend(s).backup(0, 7);
    assert.equal(r.key, "rpgmore.save.0.bak.7-1");
    assert.equal(s.getItem("rpgmore.save.0.bak.7"), "old");
    assert.equal(s.getItem("rpgmore.save.0.bak.7-1"), "new");
});

test("索引损坏或指向别的键时当作空，不会删掉存档本身", async () => {
    const s = new RecStore();
    s.m.set(KEY0, "x");
    s.m.set("rpgmore.save.1", "keep");
    s.m.set("rpgmore.save.0.bak.index", JSON.stringify([
        { key: KEY0, hash: "0", stamp: 0 }, { key: "rpgmore.save.1", hash: "0", stamp: 0 },
        { key: "rpgmore.save.0.bak.index", hash: "0", stamp: 0 }, null, 5,
    ]));
    const b = new LocalBackend(s);
    for (let i = 1; i <= 5; i++) {
        s.m.set(KEY0, "v" + i);
        assert.equal((await b.backup(0, i)).ok, true);
        assert.notEqual(s.getItem("rpgmore.save.0.bak.index"), null, `第 ${i} 次备份后索引键还在（指向索引自身的条目不能把索引删掉）`);
    }
    assert.equal(s.getItem(KEY0), "v5");
    assert.equal(s.getItem("rpgmore.save.1"), "keep");
    s.m.set("rpgmore.save.0.bak.index", "{not json");
    s.m.set(KEY0, "v6");
    assert.equal((await b.backup(0, 6)).ok, true);
    assert.notEqual(s.getItem("rpgmore.save.0.bak.index"), null);
});

test("哈希相同、全文不同时不算重复：写新备份（第 1 次复核）", async () => {
    const s = new RecStore();
    s.m.set("rpgmore.save.0.bak.1", "old");
    // 伪造索引：已有备份记的哈希等于新内容的哈希，但内容不同（模拟哈希碰撞）
    s.m.set("rpgmore.save.0.bak.index", JSON.stringify([{ key: "rpgmore.save.0.bak.1", hash: fnv1a("new"), stamp: 1 }]));
    s.m.set(KEY0, "new");
    const r = await new LocalBackend(s).backup(0, 2);
    assert.equal(r.ok, true);
    assert.notEqual(r.deduped, true);
    assert.equal(r.key, "rpgmore.save.0.bak.2");
    assert.equal(s.getItem("rpgmore.save.0.bak.2"), "new");
    assert.equal(s.getItem("rpgmore.save.0.bak.1"), "old");
});

/** 对符合条件的键静默丢弃写入（不抛异常、不写） */
class DropStore extends RecStore {
    drop: (key: string) => boolean = () => false;
    setItem(k: string, v: string) {
        if (this.drop(k)) return;
        super.setItem(k, v);
    }
}

test("写备份被静默丢弃（不报错但读回为空）：备份返回失败（第 1 次复核）", async () => {
    const s = new DropStore();
    s.m.set(KEY0, "bad");
    s.drop = k => k.indexOf(".bak.") >= 0;
    const r = await new LocalBackend(s).backup(0, 1);
    assert.equal(r.ok, false);
    assert.equal(r.key, null);
});

test("写索引被静默丢弃（读回不一致）：新备份有效，但不删任何旧备份（第 1 次复核）", async () => {
    const s = new DropStore();
    const b = new LocalBackend(s);
    for (let i = 1; i <= 3; i++) { s.m.set(KEY0, "bad" + i); await b.backup(0, i); }
    s.drop = k => k === "rpgmore.save.0.bak.index";
    s.m.set(KEY0, "bad4");
    const r = await quiet(() => b.backup(0, 4));
    assert.equal(r.ok, true);
    assert.equal(r.key, "rpgmore.save.0.bak.4");
    assert.deepEqual(r.removed, []);
    for (let i = 1; i <= 4; i++) assert.equal(s.getItem("rpgmore.save.0.bak." + i), "bad" + i);
});

test("写备份失败时不更新索引、不删旧备份", async () => {
    const s = new RecStore();
    const b = new LocalBackend(s);
    for (let i = 1; i <= 3; i++) { s.m.set(KEY0, "bad" + i); await b.backup(0, i); }
    const indexBefore = s.getItem("rpgmore.save.0.bak.index");
    s.failWrite = k => k === "rpgmore.save.0.bak.4";
    s.m.set(KEY0, "bad4");
    const r = await b.backup(0, 4);
    assert.equal(r.ok, false);
    assert.equal(s.getItem("rpgmore.save.0.bak.index"), indexBefore);
    assert.equal(s.getItem("rpgmore.save.0.bak.1"), "bad1");
});

test("空槽、无效槽号的 backup 行为不变", async () => {
    const b = new LocalBackend(new RecStore());
    assert.deepEqual(await b.backup(0, 1), { ok: true, key: null });
    for (const slot of [-1, 3, 0.5, NaN]) assert.equal((await b.backup(slot, 1)).ok, false);
});

// ───────── AutoSave：读档、备份、状态 ─────────

test("正常读档：不备份，状态里没有警告和错误", async () => {
    const r = await quiet(() => rig(s => s.m.set(KEY0, makeSave(42))));
    assert.equal(r.box.v, 42);
    const st = r.auto.status;
    assert.deepEqual(st.loadWarnings, []);
    assert.equal(st.loadError, null);
    assert.equal(st.backedUp, false);
    assert.equal(st.savingDisabled, false);
    assert.equal(st.lastResult, "none");
    assert.equal(r.statuses.length, 1);
    assert.deepEqual(r.store.keys("rpgmore.save.0.bak."), []);
    r.auto.destroy();
});

test("apply 成功但有 warnings：先备份原存档，状态里有 warnings 和备份键（计划修订 #29）", async () => {
    const original = makeSave(42);
    const r = await quiet(() => rig((s, box) => { s.m.set(KEY0, original); box.fail = true; }));
    const st = r.auto.status;
    assert.equal(st.loadWarnings.length, 1);
    assert.ok(st.loadWarnings[0].indexOf("box") >= 0);
    assert.equal(st.loadError, null);
    assert.equal(st.backedUp, true);
    assert.ok(st.backupKey.indexOf("rpgmore.save.0.bak.") === 0);
    assert.equal(r.store.getItem(st.backupKey), original);
    // 备份在任何覆盖之前：启动期间原键没被写过
    assert.equal(r.saveCount(), 0);
    r.auto.destroy();
});

test("apply 有 warnings 且备份失败：停止自动保存，原存档不被覆盖", async () => {
    const original = makeSave(42);
    const r = await quiet(() => rig((s, box) => {
        s.m.set(KEY0, original);
        box.fail = true;
        s.failWrite = k => k.indexOf(".bak.") >= 0;
    }));
    assert.equal(r.auto.status.savingDisabled, true);
    await quiet(async () => {
        events.emit("saveRequested", { reason: "pagehide" });
        r.clock.advance(60 * 1000);
        await flush();
    });
    assert.equal(r.saveCount(), 0);
    assert.equal(r.store.getItem(KEY0), original);
    assert.equal(r.auto.status.lastResult, "notWritable");
    r.auto.destroy();
});

test("坏存档每次启动只备份一份（去重）", async () => {
    const s = new RecStore();
    s.m.set(KEY0, "{broken");
    s.failWrite = k => k === KEY0;  // 存档写不进去，坏存档一直留着
    for (let i = 0; i < 3; i++) {
        const saves = new SaveManager(SEED);
        saves.register(new Box("box"));
        const auto = new AutoSave(saves, new LocalBackend(s), { now: () => i });
        await quiet(() => auto.start());
        assert.equal(auto.status.backedUp, true);
        assert.equal(auto.status.loadError !== null, true);
        auto.destroy();
    }
    assert.deepEqual(s.keys("rpgmore.save.0.bak.").filter(k => !k.endsWith("index")).length, 1);
});

test("空槽：开新档，不备份，没有错误", async () => {
    const r = await quiet(() => rig());
    assert.equal(r.auto.status.loadError, null);
    assert.equal(r.auto.status.backedUp, false);
    r.auto.destroy();
});

// ───────── AutoSave：保存时机和节流 ─────────

test("saveRequested 立即保存；1 秒内的多次请求合并成一次，在满 1 秒时补存", async () => {
    assert.equal(SAVE_THROTTLE_MS, 1000);
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "bossKilled" });
    await flush();
    assert.equal(r.saveCount(), 1);
    r.clock.advance(300);
    events.emit("saveRequested", { reason: "a" });
    events.emit("saveRequested", { reason: "b" });
    r.clock.advance(300);
    events.emit("saveRequested", { reason: "c" });
    await flush();
    assert.equal(r.saveCount(), 1, "1 秒内不再写");
    r.clock.advance(399);
    await flush();
    assert.equal(r.saveCount(), 1);
    r.clock.advance(1);
    await flush();
    assert.equal(r.saveCount(), 2, "满 1 秒时补存一次");
    r.clock.advance(5000);
    await flush();
    assert.equal(r.saveCount(), 2, "补存之后没有多余的保存");
    r.auto.destroy();
});

/** 用 rig 的时钟推进 ms 毫秒，返回期间写主存档的次数 */
async function savesDuring(r: Rig, ms: number): Promise<number> {
    const before = r.saveCount();
    for (let left = ms; left > 0; left -= 1000) { r.clock.advance(Math.min(1000, left)); await flush(); }
    return r.saveCount() - before;
}

for (const [name, jump] of [["往回调 1 小时", -3600 * 1000], ["往前跳 1 天", 24 * 3600 * 1000]] as [string, number][]) {
    test(`系统时间${name}：60 秒定时保存和 1 秒补存都照常（第 2 次复核）`, async () => {
        const r = await quiet(() => rig());
        r.clock.t = 10 * 3600 * 1000;
        // ① 没有待补存时跳时间：之后 5 分钟内每 60 秒定时保存一次
        r.clock.advance(30 * 1000);
        await flush();
        r.clock.jump(jump);
        assert.equal(await savesDuring(r, 30 * 1000), 1, "跳之前排好的那次定时保存按时执行");
        assert.equal(await savesDuring(r, 5 * 60 * 1000), 5, "之后每 60 秒一次");
        // ② 有待补存时跳时间：补存仍在 1 秒内完成
        events.emit("saveRequested", { reason: "a" });
        await flush();
        const n = r.saveCount();
        r.clock.advance(200);
        events.emit("saveRequested", { reason: "b" });  // 排队补存
        r.clock.jump(jump);
        assert.equal(await savesDuring(r, 1000), 1, "补存在 1 秒内完成");
        assert.equal(r.saveCount(), n + 1);
        // ③ 之后的请求不会被全部合并：隔 1 秒以上的请求立即保存
        r.clock.advance(1000);
        events.emit("saveRequested", { reason: "c" });
        await flush();
        assert.equal(r.saveCount(), n + 2);
        // lastSavedAt 仍记录系统时间（显示用）
        assert.equal(r.auto.status.lastSavedAt, r.clock.t);
        r.auto.destroy();
    });
}

test("tick：dt 为 0、负数、NaN、无穷时忽略；start 之前调用无效（第 2 次复核）", async () => {
    const store = new RecStore();
    const auto = new AutoSave(new SaveManager(SEED), new LocalBackend(store), { now: () => 0 });
    auto.tick(120);  // start 之前
    await quiet(() => auto.start());
    for (const dt of [0, -3600, NaN, Infinity, -Infinity]) auto.tick(dt);
    await flush();
    assert.equal(store.writes.filter(k => k === KEY0).length, 0);
    for (let i = 0; i < 1200; i++) auto.tick(0.05);  // 60 秒
    await flush();
    assert.equal(store.writes.filter(k => k === KEY0).length, 1);
    auto.destroy();
});

test("一帧的 dt 很大（120 秒）：定时保存只触发一次，不补落下的次数", async () => {
    const r = await quiet(() => rig());
    r.auto.tick(120);
    await flush();
    assert.equal(r.saveCount(), 1);
    // 之后按正常帧走 30 秒：不会因为"欠了一次"马上再存
    assert.equal(await savesDuring(r, 30 * 1000), 0);
    assert.equal(await savesDuring(r, 30 * 1000), 1, "从大 dt 那一帧起算 60 秒后再存");
    r.auto.destroy();
});

// ───────── 页面和平台监听（第 3 次复核） ─────────

/** 假的 window / document：记录 addEventListener / removeEventListener，dispatch 手动派发 */
class FakeTarget {
    visibilityState = "visible";
    added: string[] = [];
    removed: string[] = [];
    private fns = new Map<string, (() => void)[]>();
    addEventListener(type: string, fn: () => void) {
        this.added.push(type);
        this.fns.set(type, [...(this.fns.get(type) || []), fn]);
    }
    removeEventListener(type: string, fn: () => void) {
        this.removed.push(type);
        this.fns.set(type, (this.fns.get(type) || []).filter(f => f !== fn));
    }
    dispatch(type: string) { for (const f of (this.fns.get(type) || []).slice()) f(); }
    count(type: string) { return (this.fns.get(type) || []).length; }
}

/** 假的 wx / tt：onHide / offHide 记录回调，hide() 模拟切后台 */
class FakeHide {
    cbs: (() => void)[] = [];
    onHide(cb: () => void) { this.cbs.push(cb); }
    offHide(cb: () => void) { this.cbs = this.cbs.filter(c => c !== cb); }
    hide() { for (const c of this.cbs.slice()) c(); }
}

for (const name of ["wx", "tt"]) {
    test(`小游戏 ${name}.onHide：触发后立即保存（不节流）；destroy 后再触发不保存`, async () => {
        const api = new FakeHide();
        const r = await quiet(() => rig(undefined, { miniGame: api, window: null, document: null }));
        assert.equal(api.cbs.length, 1, "start 时注册了 onHide");
        events.emit("saveRequested", { reason: "x" });
        await flush();
        assert.equal(r.saveCount(), 1);
        r.clock.advance(100);
        api.hide();  // 刚保存过 0.1 秒，普通请求会被节流；onHide 不节流
        await flush();
        assert.equal(r.saveCount(), 2);
        r.auto.destroy();
        assert.equal(api.cbs.length, 0, "destroy 时 offHide 移除了监听");
        api.hide();
        r.clock.advance(5000);
        await flush();
        assert.equal(r.saveCount(), 2);
    });
}

test("小游戏平台没有 offHide（旧基础库）：destroy 不报错，之后触发 onHide 也不保存", async () => {
    const cbs: (() => void)[] = [];
    const r = await quiet(() => rig(undefined, { miniGame: { onHide: cb => cbs.push(cb) }, window: null, document: null }));
    r.auto.destroy();
    for (const c of cbs) c();
    await flush();
    assert.equal(r.saveCount(), 0);
});

test("minigameHide 属于紧急保存，pagehide、visibilitychange 也是", () => {
    assert.deepEqual([...URGENT_SAVE_REASONS].sort(), ["minigameHide", "pagehide", "visibilitychange"]);
});

test("监听的注册和移除：window 的 pagehide、document 的 visibilitychange、wx 的 onHide", async () => {
    const win = new FakeTarget(), doc = new FakeTarget(), wx = new FakeHide();
    const r = await quiet(() => rig(undefined, { window: win, document: doc, miniGame: wx }));
    assert.equal(win.count("pagehide"), 1);
    assert.equal(doc.count("visibilitychange"), 1);
    assert.equal(wx.cbs.length, 1);
    // pagehide 立即保存
    win.dispatch("pagehide");
    await flush();
    assert.equal(r.saveCount(), 1);
    // visibilitychange：visible 不保存，hidden 立即保存（不节流）
    r.clock.advance(100);
    doc.visibilityState = "visible";
    doc.dispatch("visibilitychange");
    await flush();
    assert.equal(r.saveCount(), 1);
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    await flush();
    assert.equal(r.saveCount(), 2);
    r.clock.advance(100);
    wx.hide();
    await flush();
    assert.equal(r.saveCount(), 3);
    r.auto.destroy();
    assert.equal(win.count("pagehide"), 0);
    assert.equal(doc.count("visibilitychange"), 0);
    assert.equal(wx.cbs.length, 0);
    win.dispatch("pagehide");
    doc.dispatch("visibilitychange");
    await flush();
    assert.equal(r.saveCount(), 3);
});

test("读档期间 destroy：不注册任何页面和平台监听", async () => {
    const win = new FakeTarget(), doc = new FakeTarget(), wx = new FakeHide();
    const auto = new AutoSave(new SaveManager(SEED), new LocalBackend(new RecStore()),
        { window: win, document: doc, miniGame: wx, defer: () => () => { } });
    const p = auto.start();
    auto.destroy();
    await quiet(() => p);
    assert.deepEqual(win.added, []);
    assert.deepEqual(doc.added, []);
    assert.equal(wx.cbs.length, 0);
});

test("紧急保存后 60 秒定时重新计时：第 59.5 秒 pagehide 之后，60.5 秒不再保存，满 119.5 秒才定时保存", async () => {
    const win = new FakeTarget();
    const r = await quiet(() => rig(undefined, { window: win, document: null, miniGame: null }));
    r.clock.advance(59500);
    await flush();
    assert.equal(r.saveCount(), 0);
    win.dispatch("pagehide");
    await flush();
    assert.equal(r.saveCount(), 1);
    assert.equal(await savesDuring(r, 59950), 0, "60 秒内不再定时保存");
    assert.equal(await savesDuring(r, 100), 1, "从 pagehide 起满 60 秒定时保存");
    r.auto.destroy();
});

test("tick 漏接：start 之后 5 秒还没收到 tick，控制台警告一次；收到过 tick 不警告", async () => {
    for (const withTick of [false, true]) {
        let wall = 0;
        let deferred: () => void = null;
        let deferMs = 0;
        const auto = new AutoSave(new SaveManager(SEED), new LocalBackend(new RecStore()), {
            now: () => wall, window: null, document: null, miniGame: null,
            defer: (fn, ms) => { deferred = fn; deferMs = ms; return () => { deferred = null; }; },
        });
        const warns = await quiet(async w => {
            await auto.start();
            assert.ok(deferMs >= 5000 && deferMs <= 5100, String(deferMs));
            if (withTick) auto.tick(0.05);
            wall = 4999;
            events.emit("saveRequested", { reason: "a" });  // 不到 5 秒：不警告
            const early = w.filter(x => x.indexOf("tick 没有接线") >= 0).length;
            assert.equal(early, 0);
            wall = deferMs;
            deferred();
            events.emit("saveRequested", { reason: "b" });  // 再次检查，也只警告一次
            await flush();
            return w;
        });
        const n = warns.filter(x => x.indexOf("tick 没有接线") >= 0).length;
        assert.equal(n, withTick ? 0 : 1, withTick ? "收到过 tick" : "没有 tick");
        auto.destroy();
        assert.equal(deferred, null, "destroy 时取消了延时检查");
    }
});

test("DEBUG 读数显示计时秒数（没接 tick 时一直是 0）", async () => {
    clearDebug();
    const r = await quiet(() => rig());
    const read = () => readouts().find(x => x.name === "存档").read();
    assert.ok(read().indexOf("计时 0 秒") >= 0, read());
    r.clock.advance(3000);
    assert.ok(read().indexOf("计时 3 秒") >= 0, read());
    r.auto.destroy();
});

test("距上次保存超过 1 秒的请求立即保存", async () => {
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "x" });
    r.clock.advance(1000);
    events.emit("saveRequested", { reason: "y" });
    await flush();
    assert.equal(r.saveCount(), 2);
    r.auto.destroy();
});

test("页面隐藏不节流：立即保存，并取消待补的那一次", async () => {
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "x" });
    r.clock.advance(100);
    events.emit("saveRequested", { reason: "y" });  // 排队补存
    events.emit("saveRequested", { reason: "pagehide" });
    await flush();
    assert.equal(r.saveCount(), 2);
    events.emit("saveRequested", { reason: "visibilitychange" });
    await flush();
    assert.equal(r.saveCount(), 3);
    r.clock.advance(2000);
    await flush();
    assert.equal(r.saveCount(), 3, "被取消的补存不会再执行");
    r.auto.destroy();
});

test("每 60 秒自动保存", async () => {
    assert.equal(AUTOSAVE_MS, 60000);
    const r = await quiet(() => rig());
    r.clock.advance(59999);
    await flush();
    assert.equal(r.saveCount(), 0);
    r.clock.advance(1);
    await flush();
    assert.equal(r.saveCount(), 1);
    r.clock.advance(120000);
    await flush();
    assert.equal(r.saveCount(), 3);
    r.auto.destroy();
});

test("destroy 后不再保存：事件、定时器、待补存都失效，回调清空", async () => {
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "x" });
    events.emit("saveRequested", { reason: "y" });  // 排队
    await flush();
    const n = r.statuses.length;
    r.auto.destroy();
    events.emit("saveRequested", { reason: "z" });
    r.clock.advance(120000);
    await flush();
    assert.equal(r.saveCount(), 1);
    r.auto.tick(120);
    await flush();
    assert.equal(r.saveCount(), 1, "destroy 后 tick 无效");
    assert.equal(r.statuses.length, n);
});

test("读档期间 destroy：不注册监听、定时器和 DEBUG 读数", async () => {
    clearDebug();
    const saves = new SaveManager(SEED);
    const store = new RecStore();
    const auto = new AutoSave(saves, new LocalBackend(store), { now: () => 0 });
    const p = auto.start();
    auto.destroy();
    await quiet(() => p);
    auto.tick(120);
    events.emit("saveRequested", { reason: "x" });
    await flush();
    assert.equal(store.writes.filter(k => k === KEY0).length, 0, "没有注册监听和定时");
    assert.equal(readouts().length, 0);
});

// ───────── AutoSave：状态、大小、失败 ─────────

test("保存成功：状态记录时间、结果、字节数，并发回调", async () => {
    const r = await quiet(() => rig());
    r.clock.t = 5000;
    events.emit("saveRequested", { reason: "x" });
    await flush();
    const st = r.auto.status;
    assert.equal(st.lastResult, "ok");
    assert.equal(st.lastSavedAt, 5000);
    assert.equal(st.lastAttemptAt, 5000);
    assert.equal(st.lastError, null);
    assert.equal(st.lastBytes, utf8Bytes(r.store.getItem(KEY0)));
    assert.equal(st.oversize, false);
    assert.equal(r.statuses[r.statuses.length - 1], st);
    r.auto.destroy();
});

test("存档大小按 UTF-8 字节数算：中文每字 3 字节", async () => {
    const r = await quiet(() => rig());
    const zh = new Box("zh");
    (zh as any).serialize = () => ({ s: "长风原".repeat(100) });
    r.saves.register(zh);
    events.emit("saveRequested", { reason: "x" });
    await flush();
    const json = r.store.getItem(KEY0);
    assert.equal(r.auto.status.lastBytes, new TextEncoder().encode(json).length);
    assert.ok(r.auto.status.lastBytes >= json.length + 600);
    r.auto.destroy();
});

test("状态是只读快照：每次变化换新对象，旧快照不变", async () => {
    const r = await quiet(() => rig());
    const before = r.auto.status;
    events.emit("saveRequested", { reason: "x" });
    await flush();
    assert.notEqual(r.auto.status, before);
    assert.equal(before.lastResult, "none");
    r.auto.destroy();
});

test("状态快照冻结：外部改字段或 loadWarnings 影响不到内部（第 1 次复核）", async () => {
    // start 之前的初始快照（模块级共享对象）也冻结（第 2 次复核）
    const fresh = new AutoSave(new SaveManager(SEED), new LocalBackend(new RecStore()));
    assert.equal(Object.isFrozen(fresh.status), true);
    assert.equal(Object.isFrozen(fresh.status.loadWarnings), true);
    const r = await quiet(() => rig((s, box) => {
        s.m.set(KEY0, makeSave(42));
        box.fail = true;
        s.failWrite = k => k.indexOf(".bak.") >= 0;
    }));
    const st = r.auto.status as any;
    assert.equal(Object.isFrozen(st), true);
    assert.equal(Object.isFrozen(st.loadWarnings), true);
    try { st.savingDisabled = false; } catch (e) { /* 严格模式下抛 TypeError */ }
    try { st.loadWarnings.push("x"); } catch (e) { /* 同上 */ }
    assert.equal(r.auto.status.savingDisabled, true);
    assert.equal(r.auto.status.loadWarnings.length, 1);
    await quiet(async () => { events.emit("saveRequested", { reason: "x" }); await flush(); });
    assert.equal(r.saveCount(), 0, "改不掉 savingDisabled，原存档不被覆盖");
    assert.equal(Object.isFrozen(r.auto.status), true, "保存后的新快照也冻结");
    r.auto.destroy();
});

test("保存失败：存储可写时结果为 failed，保留上次成功时间", async () => {
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "x" });
    await flush();
    r.store.failWrite = k => k === KEY0;
    r.clock.advance(2000);
    await quiet(async () => { events.emit("saveRequested", { reason: "y" }); await flush(); });
    const st = r.auto.status;
    assert.equal(st.lastResult, "failed");
    assert.equal(st.lastSavedAt, 0);
    assert.equal(st.lastAttemptAt, 2000);
    assert.ok(st.lastError.indexOf("QuotaExceeded") >= 0);
    r.auto.destroy();
});

test("存储创建时就不可写：保存结果为 notWritable", async () => {
    const r = await quiet(() => rig(s => { s.failWrite = () => true; }));
    assert.equal(r.backend.writable, false);
    await quiet(async () => { events.emit("saveRequested", { reason: "x" }); await flush(); });
    assert.equal(r.auto.status.lastResult, "notWritable");
    r.auto.destroy();
});

test("后端 save 抛异常或 reject 时记为失败，不抛出", async () => {
    for (const mode of ["throw", "reject"]) {
        const backend: BackupBackend = {
            load: () => Promise.resolve(null),
            list: () => Promise.resolve([]),
            backup: () => Promise.resolve({ ok: true, key: null } as BackupResult),
            save: (): Promise<SaveResult> => {
                if (mode === "throw") throw new Error("炸了");
                return Promise.reject(new Error("炸了"));
            },
        };
        const auto = new AutoSave(new SaveManager(SEED), backend, { now: () => 0 });
        await quiet(async () => {
            await auto.start();
            events.emit("saveRequested", { reason: "x" });
            await flush();
        });
        assert.equal(auto.status.lastResult, "failed", mode);
        assert.ok(auto.status.lastError.indexOf("炸了") >= 0, mode);
        auto.destroy();
    }
});

test("存档超过 200 KB：控制台警告，状态 oversize，仍然保存", async () => {
    assert.equal(SAVE_SIZE_WARN_BYTES, 200 * 1024);
    const r = await quiet(() => rig());
    const big = new Box("big");
    (big as any).serialize = () => ({ s: "x".repeat(205 * 1024) });
    r.saves.register(big);
    const warns = await quiet(async w => { events.emit("saveRequested", { reason: "x" }); await flush(); return w; });
    assert.equal(r.auto.status.oversize, true);
    assert.ok(r.auto.status.lastBytes > 205 * 1024);
    assert.ok(warns.some(w => w.indexOf("200 KB") >= 0));
    assert.equal(r.saveCount(), 1);
    r.auto.destroy();
});

test("200 KB 边界：正好 204800 字节不警告，多 1 字节警告", async () => {
    const r = await quiet(() => rig());
    const big = new Box("big");
    let pad = 0;
    (big as any).serialize = () => ({ s: "x".repeat(pad) });
    r.saves.register(big);
    // 先存一次得到除填充以外的字节数
    events.emit("saveRequested", { reason: "x" });
    await flush();
    const base = r.auto.status.lastBytes;
    // revision 位数不变时，填充每多 1 个字符字节数 +1
    pad = 204800 - base;
    r.clock.advance(1000);
    events.emit("saveRequested", { reason: "y" });
    await flush();
    assert.equal(r.auto.status.lastBytes, 204800);
    assert.equal(r.auto.status.oversize, false);
    pad++;
    r.clock.advance(1000);
    await quiet(async () => { events.emit("saveRequested", { reason: "z" }); await flush(); });
    assert.equal(r.auto.status.lastBytes, 204801);
    assert.equal(r.auto.status.oversize, true);
    r.auto.destroy();
});

test("DEBUG 读数\"存档\"：显示结果和大小，destroy 后注销", async () => {
    clearDebug();
    const r = await quiet(() => rig());
    events.emit("saveRequested", { reason: "x" });
    await flush();
    const ro = readouts().find(x => x.name === "存档");
    assert.ok(ro);
    const text = ro.read();
    assert.ok(text.indexOf("成功") >= 0 && text.indexOf("KB") >= 0 && text.indexOf("rev 1") >= 0, text);
    r.auto.destroy();
    assert.equal(readouts().find(x => x.name === "存档"), undefined);
});

test("状态回调抛异常不影响其他回调", async () => {
    const r = await quiet(() => rig());
    let n = 0;
    r.auto.onChange(() => { throw new Error("x"); });
    const off = r.auto.onChange(() => n++);
    await quiet(async () => { events.emit("saveRequested", { reason: "x" }); await flush(); });
    assert.equal(n, 1);
    off();
    r.clock.advance(1000);
    await quiet(async () => { events.emit("saveRequested", { reason: "y" }); await flush(); });
    assert.equal(n, 1);
    r.auto.destroy();
});

test("utf8Bytes 和 TextEncoder 一致（含中文、表情、不成对代理项）", () => {
    for (const s of ["", "abc", "存档", "é", "😀", "a\ud800b", "\udc00", "\ud800"])
        assert.equal(utf8Bytes(s), new TextEncoder().encode(s).length, JSON.stringify(s));
});

// ───────── 小游戏平台存储 ─────────

/** 假的 wx/tt 存储：键不存在返回 ""；总量超过 limit 字节时 setStorageSync 抛异常（模拟 10 MB 上限） */
class FakeMiniStorage implements MiniGameStorageApi {
    m = new Map<string, unknown>();
    constructor(public limit = Infinity) { }
    private used() { let n = 0; this.m.forEach((v, k) => { n += k.length + String(v).length; }); return n; }
    getStorageSync(k: string) { return this.m.has(k) ? this.m.get(k) : ""; }
    setStorageSync(k: string, v: unknown) {
        const old = this.m.get(k);
        this.m.set(k, v);
        if (this.used() > this.limit) {
            if (old === undefined) this.m.delete(k); else this.m.set(k, old);
            throw new Error("setStorageSync:fail exceed storage max size 10MB");
        }
    }
    removeStorageSync(k: string) { this.m.delete(k); }
}

test("detectMiniGame：有 tt 优先 tt，其次 wx；都没有或接口不全返回 null", () => {
    const a = new FakeMiniStorage(), b = new FakeMiniStorage();
    assert.equal(detectMiniGame({ wx: a, tt: b }).name, "tt");
    assert.equal(detectMiniGame({ wx: a, tt: b }).api, b);
    assert.equal(detectMiniGame({ wx: a }).name, "wx");
    assert.equal(detectMiniGame({}), null);
    assert.equal(detectMiniGame({ wx: { getStorageSync() { } } }), null);
    assert.equal(detectMiniGame({ wx: { getStorageSync() { }, setStorageSync() { } } }), null, "缺 removeStorageSync");
    assert.equal(detectMiniGame({ wx: { getStorageSync() { }, removeStorageSync() { } } }), null, "缺 setStorageSync");
    assert.equal(detectMiniGame({ wx: null, tt: 1 }), null);
    // Node 里没有 wx、tt
    assert.equal(detectMiniGame(), null);
});

test("MiniGameStore：键不存在的 \"\" 和非字符串都转成 null", () => {
    const api = new FakeMiniStorage();
    const s = new MiniGameStore(api);
    assert.equal(s.getItem("k"), null);
    s.setItem("k", "v");
    assert.equal(s.getItem("k"), "v");
    api.m.set("o", { a: 1 });
    assert.equal(s.getItem("o"), null);
    s.removeItem("k");
    assert.equal(s.getItem("k"), null);
});

test("小游戏存储 + LocalBackend：保存、读回、列表、备份都正常", async () => {
    const api = new FakeMiniStorage();
    const b = await quiet(() => createSaveBackend({ wx: api }));
    assert.equal(b.volatile, false);
    assert.equal(b.writable, true);
    const file = JSON.parse(makeSave(7)) as SaveFile;
    assert.deepEqual(await b.save(0, file), { ok: true });
    assert.equal(typeof api.m.get(KEY0), "string");
    assert.deepEqual(await b.load(0), file);
    assert.equal(await b.load(1), null);
    assert.equal((await b.list()).length, 1);
    assert.equal((await b.backup(0, 1)).ok, true);
    assert.equal((await b.backup(0, 2)).deduped, true);
});

test("小游戏存储写满（超出 10 MB）：创建时探测得到 writable=false，save 返回 ok:false，已有存档仍能读", async () => {
    const api = new FakeMiniStorage(64 * 1024);
    const file = JSON.parse(makeSave(7)) as SaveFile;
    api.m.set(KEY0, JSON.stringify(file));
    api.m.set("filler", "x".repeat(64 * 1024 - JSON.stringify(file).length - KEY0.length - "filler".length));
    const b = await quiet(() => createSaveBackend({ tt: api }));
    assert.equal(b.writable, false);
    assert.equal(b.volatile, false);
    assert.deepEqual(await b.load(0), file);
    file.revision = 99;
    const r = await b.save(0, file);
    assert.equal(r.ok, false);
    assert.ok(r.error.indexOf("10MB") >= 0);
    assert.equal(((await b.load(0)) as SaveFile).revision, 1, "原存档没被破坏");
});

test("小游戏存储创建时可写、之后写满：save 返回 ok:false（以 save 的返回值为准）", async () => {
    const api = new FakeMiniStorage(4 * 1024);
    const b = new LocalBackend(new MiniGameStore(api));
    assert.equal(b.writable, true);
    const file = JSON.parse(makeSave(7)) as SaveFile;
    (file.data as any).pad = "x".repeat(8 * 1024);
    assert.equal((await b.save(0, file)).ok, false);
});

test("createSaveBackend：不在小游戏平台时用 LocalBackend 自动探测（Node 里降级为内存）", async () => {
    const b = await quiet(() => createSaveBackend({}));
    assert.ok(b instanceof LocalBackend);
    assert.equal(b.volatile, true);
});

// ───────── 迁移框架 ─────────

test("迁移按版本号依次执行：v0 → v1 → v2 → v3，每一步只执行一次", () => {
    const order: number[] = [];
    const migs: Record<number, Migration> = {
        0: d => { order.push(0); d.a = 1; return d; },
        1: d => { order.push(1); d.b = (d.a as number) + 1; return d; },
        2: d => { order.push(2); return { c: (d.b as number) * 10, a: d.a }; },
    };
    const m = new SaveManager(SEED, { migrations: migs, version: 3 });
    const data = {};
    const file: SaveFile = { version: 0, seed: SEED, savedAt: 0, revision: 1, playTime: 0, data, checksum: "" };
    file.checksum = fnvOf(data);
    const r = m.check(file);
    assert.equal(r.ok, true);
    assert.deepEqual(order, [0, 1, 2]);
    if (r.ok) assert.deepEqual(r.data, { c: 20, a: 1 });
    // 从中间版本开始只执行后面的迁移
    order.length = 0;
    m.check({ ...file, version: 2, data: { b: 3 }, checksum: fnvOf({ b: 3 }) });
    assert.deepEqual(order, [2]);
    // 当前版本不执行迁移
    order.length = 0;
    m.check({ ...file, version: 3, data: {}, checksum: fnvOf({}) });
    assert.deepEqual(order, []);
});

test("迁移链中间缺一步时拒绝加载，不调用任何 deserialize", () => {
    const m = new SaveManager(SEED, { migrations: { 0: d => d, 2: d => d }, version: 3 });
    const b = new Box("box");
    b.v = 5;
    m.register(b);
    const r = m.apply({ version: 0, seed: SEED, savedAt: 0, revision: 1, playTime: 0, data: {}, checksum: fnvOf({}) });
    assert.equal(r.ok, false);
    if (r.ok === false) assert.ok(r.error.indexOf("1 到 2") >= 0, r.error);
    assert.equal(b.v, 5);
});

test("迁移函数抛异常或返回 null：拒绝加载，不调用任何 deserialize（第 1 次复核）", () => {
    for (const bad of [(): SaveData => { throw new Error("迁移炸了"); }, (): SaveData => null]) {
        const m = new SaveManager(SEED, { migrations: { 1: bad }, version: 2 });
        const b = new Box("box");
        let called = 0;
        b.deserialize = () => { called++; };
        m.register(b);
        const data = { box: { v: 1 } };
        const r = m.apply({ version: 1, seed: SEED, savedAt: 0, revision: 3, playTime: 0, data, checksum: fnvOf(data) });
        assert.equal(r.ok, false);
        if (r.ok === false) assert.ok(r.error.indexOf("1 → 2") >= 0, r.error);
        assert.equal(called, 0);
        assert.deepEqual(data, { box: { v: 1 } });
    }
});

test("迁移抛异常时经过 AutoSave 启动：原存档逐字备份，启动期间不被覆盖（第 1 次复核）", async () => {
    const store = new RecStore();
    const data = { box: { v: 7 } };
    const original = JSON.stringify({ version: 1, seed: SEED, savedAt: 0, revision: 3, playTime: 0, data, checksum: fnvOf(data) });
    store.m.set(KEY0, original);
    const saves = new SaveManager(SEED, { migrations: { 1: () => { throw new Error("迁移炸了"); } }, version: 2 });
    const box = new Box("box");
    let called = 0;
    const real = box.deserialize.bind(box);
    box.deserialize = d => { if (d !== undefined) called++; real(d); };
    saves.register(box);
    const auto = new AutoSave(saves, new LocalBackend(store), { now: () => 0 });
    await quiet(() => auto.start());
    assert.equal(called, 0, "没有用存档数据调用 deserialize");
    assert.equal(auto.status.backedUp, true);
    assert.ok(auto.status.loadError.indexOf("迁移") >= 0, auto.status.loadError);
    assert.equal(store.getItem(auto.status.backupKey), original);
    assert.equal(store.getItem(KEY0), original);
    assert.equal(store.writes.filter(k => k === KEY0).length, 0);
    auto.destroy();
});

test("正式迁移表从 1 到 CURRENT_VERSION - 1 连续，没有多余的项", () => {
    for (let v = 1; v < CURRENT_VERSION; v++) assert.equal(typeof migrations[v], "function", `缺少 migrations[${v}]`);
    for (const k of Object.keys(migrations)) {
        const v = Number(k);
        assert.ok(v >= 1 && v < CURRENT_VERSION, `migrations[${k}] 超出范围（CURRENT_VERSION = ${CURRENT_VERSION}）`);
    }
});

/**
 * 给 2.2 的 v1 → v2 迁移测试模板。2.2 写好 migrations[1] 并把 CURRENT_VERSION 改成 2 之后：
 * 1. 把 V1_FIXTURE 换成一份真实的 v1 存档 data（可以从 IDE 运行后的 localStorage 复制）；
 * 2. 把 expectV2 里的断言换成迁移后的结构；
 * 3. 删掉 "if (CURRENT_VERSION < 2) return;" 这一行。
 */
const V1_FIXTURE = { wallet: { gold: 12, mats: { oak: 3, wolfHide: 2 } }, progression: { level: 3, xp: 10 } };
function expectV2(d: Record<string, unknown>) {
    // 例：素材从 wallet 迁到 inventory（计划修订 #74），金币留在 wallet
    const inv = d.inventory as { mats: Record<string, number> };
    assert.deepEqual(inv.mats, { oak: 3, wolfHide: 2 });
    assert.deepEqual(d.wallet, { gold: 12 });
    assert.deepEqual(d.progression, { level: 3, xp: 10 }, "无关系统原样保留");
}
test("模板：真实迁移表把 v1 存档升到当前版本（2.2 启用）", () => {
    if (CURRENT_VERSION < 2) return;
    const m = new SaveManager(SEED);
    const data = JSON.parse(JSON.stringify(V1_FIXTURE));
    const r = m.check({ version: 1, seed: SEED, savedAt: 0, revision: 1, playTime: 0, data, checksum: fnvOf(data) });
    assert.equal(r.ok, true);
    if (r.ok) expectV2(r.data);
    assert.deepEqual(data, V1_FIXTURE, "原始存档对象不被修改");
});

test("模板本身可用：用注入的示例迁移验证 expectV2", () => {
    // 这是 docs/进度/2.4.md 里给 2.2 的 migrations[1] 写法示例
    const example: Migration = d => {
        const w = (d.wallet || {}) as { gold?: number; mats?: Record<string, number> };
        d.inventory = { ...((d.inventory as object) || {}), mats: w.mats || {} };
        d.wallet = { gold: w.gold || 0 };
        return d;
    };
    const m = new SaveManager(SEED, { migrations: { 1: example }, version: 2 });
    const data = JSON.parse(JSON.stringify(V1_FIXTURE));
    const r = m.check({ version: 1, seed: SEED, savedAt: 0, revision: 1, playTime: 0, data, checksum: fnvOf(data) });
    assert.equal(r.ok, true);
    if (r.ok) expectV2(r.data);
});

/** data 的校验值 */
function fnvOf(d: object): string {
    return checksumOf(d as Record<string, unknown>);
}
