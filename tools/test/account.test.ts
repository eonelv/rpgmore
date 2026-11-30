/**
 * 按账号存档（data/Account 的 ACCOUNT）：不同账号的存档和备份互不影响；不带账号时键和以前一样；
 * default 账号第一次启动继承旧存档（不覆盖已有的、不删旧键）；账号名不合法时抛异常。
 */
import { test, assert } from "./run.ts";
import { KVStore, LocalBackend, MemoryStore, SaveFile, validAccount } from "../../src/core/Save.ts";
import { createSaveBackend } from "../../src/core/MiniGameBackend.ts";
import { ACCOUNT, LEGACY_ACCOUNT } from "../../src/data/Account.ts";

class Store extends MemoryStore {
    keys: string[] = [];
    setItem(k: string, v: string) { super.setItem(k, v); if (this.keys.indexOf(k) < 0) this.keys.push(k); }
}

function file(tag: string): SaveFile {
    return { version: 1, savedAt: 1, revision: 1, playTime: 1, checksum: "", data: { tag } } as unknown as SaveFile;
}
const tagOf = (f: SaveFile | null) => f ? (f as any).data.tag : null;
const quiet = <T>(fn: () => T): T => { const l = console.log, w = console.warn; console.log = console.warn = () => { }; try { return fn(); } finally { console.log = l; console.warn = w; } };

test("账号：键带上账号，不同账号的存档互不影响；不带账号时还是旧格式的键", async () => {
    const s = new Store();
    const a = new LocalBackend(s, "alice"), b = new LocalBackend(s, "bob"), legacy = new LocalBackend(s);
    await a.save(0, file("A"));
    await b.save(0, file("B"));
    await legacy.save(0, file("L"));
    assert.equal(tagOf(await a.load(0)), "A");
    assert.equal(tagOf(await b.load(0)), "B");
    assert.equal(tagOf(await legacy.load(0)), "L");
    assert.ok(s.keys.includes("rpgmore.save.alice.0"));
    assert.ok(s.keys.includes("rpgmore.save.bob.0"));
    assert.ok(s.keys.includes("rpgmore.save.0"));
    assert.equal((await new LocalBackend(s, "carol").load(0)), null, "新账号是空的");
    assert.deepEqual((await a.list()).map(m => m.slot), [0]);
});

test("账号：备份也按账号分开", async () => {
    const s = new Store();
    const a = new LocalBackend(s, "alice"), b = new LocalBackend(s, "bob");
    await a.save(0, file("A"));
    await b.save(0, file("B"));
    const r = await a.backup(0, 5);
    assert.equal(r.key, "rpgmore.save.alice.0.bak.5");
    assert.equal(s.getItem("rpgmore.save.bob.0.bak.5"), null);
});

test("账号：migrateLegacySaves 把旧键复制到没有存档的槽，不覆盖已有的，不删旧键；没有账号时不做", async () => {
    const s = new Store();
    const legacy = new LocalBackend(s);
    await legacy.save(0, file("old0"));
    await legacy.save(1, file("old1"));
    const d = new LocalBackend(s, "default");
    await d.save(1, file("mine1"));
    assert.equal(quiet(() => d.migrateLegacySaves()), 1);
    assert.equal(tagOf(await d.load(0)), "old0");
    assert.equal(tagOf(await d.load(1)), "mine1", "已有的不覆盖");
    assert.equal(tagOf(await legacy.load(0)), "old0", "旧键还在");
    assert.equal(quiet(() => d.migrateLegacySaves()), 0, "再跑一次不重复");
    assert.equal(legacy.migrateLegacySaves(), 0);
});

test("账号：名字只能是字母、数字、_、-，1~32 个；不合法时构造抛异常", () => {
    for (const ok of ["", "default", "test_2", "a-b", "x".repeat(32)]) assert.ok(validAccount(ok), ok);
    for (const bad of ["a.b", "张三", "a b", "x".repeat(33), "a/b"]) {
        assert.ok(!validAccount(bad), bad);
        assert.throws(() => new LocalBackend(new MemoryStore(), bad));
    }
});

test("账号：data/Account 的 ACCOUNT 合法；createSaveBackend 把账号传给后端（小游戏平台也是）", () => {
    assert.ok(validAccount(ACCOUNT) && ACCOUNT !== "", ACCOUNT);
    assert.ok(validAccount(LEGACY_ACCOUNT) && LEGACY_ACCOUNT !== "");
    const m = new Map<string, string>();
    const api = { getStorageSync: (k: string) => m.get(k) ?? "", setStorageSync: (k: string, v: string) => { m.set(k, v); }, removeStorageSync: (k: string) => { m.delete(k); } };
    const b = quiet(() => createSaveBackend("bob", { wx: api }));
    assert.equal(b.account, "bob");
});
