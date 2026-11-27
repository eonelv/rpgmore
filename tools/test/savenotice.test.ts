/**
 * game/SaveNotices（阶段 2 批次 A 接线）：存档状态 → 玩家提示的规则。
 */
import { test, assert } from "./run.ts";
import { SaveNotices } from "../../src/game/SaveNotices.ts";
import type { AutoSaveStatus } from "../../src/game/AutoSave.ts";

const BASE: AutoSaveStatus = {
    lastSavedAt: 0, lastAttemptAt: 0, lastResult: "none", lastError: null, lastBytes: 0, oversize: false,
    loadWarnings: [], loadError: null, backedUp: false, backupKey: null, savingDisabled: false, volatile: false,
};

function setup() {
    let fn: (s: AutoSaveStatus) => void = () => { };
    let offCalls = 0;
    const src = { status: BASE, onChange(f: (s: AutoSaveStatus) => void) { fn = f; return () => { offCalls++; }; } };
    const shown: string[] = [];
    const n = new SaveNotices(src, t => shown.push(t));
    return { emit: (p: Partial<AutoSaveStatus>) => fn({ ...BASE, ...p }), shown, n, offCalls: () => offCalls };
}

test("正常读档、正常保存：不提示", () => {
    const s = setup();
    s.emit({});
    s.emit({ lastResult: "ok" });
    s.emit({ lastResult: "ok" });
    assert.deepStrictEqual(s.shown, []);
});

test("读档时的提示只出一次，按优先级选一条", () => {
    const a = setup();
    a.emit({ savingDisabled: true, loadError: "x", backedUp: false });
    a.emit({ savingDisabled: true, loadError: "x" });
    assert.deepStrictEqual(a.shown, ["存档读取失败，且无法备份。本次不会自动保存，原存档已保留"]);
    const b = setup();
    b.emit({ loadError: "坏档", backedUp: true });
    assert.deepStrictEqual(b.shown, ["存档无法读取，已开始新游戏。原存档已备份"]);
    const c = setup();
    c.emit({ loadWarnings: ["wallet 恢复失败"], backedUp: true });
    assert.deepStrictEqual(c.shown, ["部分存档数据读取失败，原存档已备份"]);
    const d = setup();
    d.emit({ volatile: true });
    assert.deepStrictEqual(d.shown, ["无法使用本地存储，进度在关闭页面后会丢失"]);
});

test("保存失败、写不进去：变化时提示一次；恢复后提示已保存", () => {
    const s = setup();
    s.emit({});
    s.emit({ lastResult: "failed", lastError: "e" });
    s.emit({ lastResult: "failed", lastError: "e" });
    s.emit({ lastResult: "ok" });
    s.emit({ lastResult: "notWritable", lastError: "满" });
    s.emit({ lastResult: "notWritable", lastError: "满" });
    s.emit({ lastResult: "ok" });
    assert.deepStrictEqual(s.shown, ["保存失败，稍后会自动重试", "已保存", "存储空间已满，无法保存", "已保存"]);
});

test("savingDisabled 时跳过保存（notWritable）不重复提示'空间已满'；destroy 注销监听", () => {
    const s = setup();
    s.emit({ savingDisabled: true });
    s.emit({ savingDisabled: true, lastResult: "notWritable" });
    assert.deepStrictEqual(s.shown, ["存档读取失败，且无法备份。本次不会自动保存，原存档已保留"]);
    s.n.destroy();
    assert.strictEqual(s.offCalls(), 1);
});

test("优先级：savingDisabled 高于 loadError；loadError 要求已备份；warnings 也要求已备份", () => {
    const a = setup();
    a.emit({ savingDisabled: true, loadError: "坏档", backedUp: true });
    assert.deepStrictEqual(a.shown, ["存档读取失败，且无法备份。本次不会自动保存，原存档已保留"]);
    const b = setup();
    b.emit({ loadError: "坏档", backedUp: false });
    assert.deepStrictEqual(b.shown, []);
    const c = setup();
    c.emit({ loadWarnings: ["新存档初始化失败"], backedUp: false });
    assert.deepStrictEqual(c.shown, [], "空槽开新档没有原存档，不说'原存档已备份'");
});

test("错误详情（lastError、backupKey）不显示给玩家", () => {
    const s = setup();
    s.emit({ loadError: "JSON 解析失败 at 3", backedUp: true, backupKey: "rpgmore.save.0.bak.1", lastError: "JSON 解析失败 at 3" });
    s.emit({ lastResult: "failed", lastError: "QuotaExceededError" });
    for (const t of s.shown) {
        assert.ok(!t.includes("JSON") && !t.includes("Quota") && !t.includes("bak"), t);
    }
});
