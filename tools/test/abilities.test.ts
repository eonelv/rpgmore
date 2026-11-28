/**
 * 任务 3.3 的能力系统测试：被测对象是 src/game/world/Abilities.ts。期望值写字面量（计划修订 #51）。
 * 能力位：wind = 1，fire = 2，swim = 4，ice = 8，climb = 16，breakRock = 512（data/Abilities，存档按位存，不能改）。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { SaveManager } from "../../src/core/Save.ts";
import { SEED } from "../../src/world/WorldConfig.ts";
import { Abilities } from "../../src/game/world/Abilities.ts";

/** 记录 abilityGained 和 saveRequested */
function spy() {
    const owner = {};
    const gained: string[] = [];
    const saves: string[] = [];
    events.on("abilityGained", owner, e => gained.push(e.ability));
    events.on("saveRequested", owner, e => saves.push(e.reason));
    return { gained, saves, done() { events.offAll(owner); } };
}

test("能力：初始为空，grant 后 has 和 mask 跟着变", () => {
    const a = new Abilities();
    try {
        assert.equal(a.mask(), 0);
        assert.equal(a.has("swim"), false);
        assert.equal(a.grant("swim"), true);
        assert.equal(a.has("swim"), true);
        assert.equal(a.mask(), 4);
        assert.equal(a.grant("fire"), true);
        assert.equal(a.mask(), 6);
        assert.equal(a.grant("breakRock"), true);
        assert.equal(a.mask(), 518);
        assert.deepEqual(a.list(), ["fire", "swim", "breakRock"], "顺序同能力表，不是授予顺序");
        assert.equal(a.has("climb"), false);
        assert.equal(a.has("不存在"), false);
    } finally { a.destroy(); }
});

test("grant 只发一次 abilityGained；重复授予、不认识的 id 不发", () => {
    const a = new Abilities();
    const s = spy();
    const warn = console.warn;
    let warned = 0;
    console.warn = () => { warned++; };
    try {
        assert.equal(a.grant("wind"), true);
        assert.equal(a.grant("wind"), false);
        assert.equal(a.grant("wind"), false);
        assert.equal(a.grant("飞天"), false);
        assert.deepEqual(s.gained, ["wind"]);
        assert.deepEqual(s.saves, ["abilityGained"], "第一次授予请求保存一次");
        assert.equal(warned, 1, "不认识的 id 打一次警告");
        assert.equal(a.mask(), 1);
    } finally { console.warn = warn; s.done(); a.destroy(); }
});

test("能力存档往返：经 SaveManager 存再读，读档不发事件", () => {
    const a = new Abilities();
    a.grant("swim");
    a.grant("climb");
    assert.deepEqual(a.serialize(), { v: 1, m: 20 });
    const mgr = new SaveManager(SEED);
    mgr.register(a);
    const file = JSON.parse(JSON.stringify(mgr.collect()));
    const b = new Abilities();
    b.grant("fire");   // 读档要先清空
    const s = spy();
    try {
        const mgr2 = new SaveManager(SEED);
        mgr2.register(b);
        assert.equal(mgr2.apply(file).ok, true);
        assert.equal(b.mask(), 20);
        assert.equal(b.has("swim"), true);
        assert.equal(b.has("climb"), true);
        assert.equal(b.has("fire"), false, "读档先清空");
        assert.deepEqual(s.gained, [], "读档不发 abilityGained");
    } finally { s.done(); a.destroy(); b.destroy(); }
});

test("能力存档：坏数据按没有能力，不认识的位丢掉，新存档为空", () => {
    const a = new Abilities();
    const warn = console.warn;
    console.warn = () => { };
    try {
        a.deserialize({ v: 1, m: 4 | (1 << 20) });
        assert.equal(a.mask(), 4, "第 20 位不是已知能力，丢掉");
        a.deserialize(undefined);
        assert.equal(a.mask(), 0);
        a.grant("swim");
        a.deserialize({ v: 2, m: 4 });
        assert.equal(a.mask(), 0, "版本不对");
        a.deserialize({ v: 1, m: -1 });
        assert.equal(a.mask(), 0, "负数");
        a.deserialize({ v: 1, m: 1.5 });
        assert.equal(a.mask(), 0, "不是整数");
        a.deserialize("坏" as unknown as { v: number; m: number });
        assert.equal(a.mask(), 0, "不是对象");
        a.deserialize({ v: 1, m: 8191 });
        assert.equal(a.mask(), 8191, "13 项能力全有");
        assert.equal(a.saveKey, "abilities");
    } finally { console.warn = warn; a.destroy(); }
});

test("bossKilled：首杀按奖励授予，重复击杀不授予，没有奖励的首领不授予", () => {
    const table: Record<string, string> = { galeWolfKing: "wind", mapleBurner: "fire" };
    const asked: string[] = [];
    const a = new Abilities(id => { asked.push(id); return table[id] ?? null; });
    const s = spy();
    try {
        events.emit("bossKilled", { bossId: "galeWolfKing", first: false, pos: { x: 0, z: 0 } });
        assert.equal(a.has("wind"), false, "不是首杀不授予");
        assert.deepEqual(asked, [], "不是首杀不查奖励表");
        events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
        assert.equal(a.has("wind"), true);
        assert.equal(a.mask(), 1);
        events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
        events.emit("bossKilled", { bossId: "unknownBoss", first: true, pos: { x: 0, z: 0 } });
        assert.equal(a.mask(), 1, "没有奖励的首领不授予");
        events.emit("bossKilled", { bossId: "mapleBurner", first: true, pos: { x: 0, z: 0 } });
        assert.equal(a.mask(), 3);
        assert.deepEqual(s.gained, ["wind", "fire"], "每项能力只发一次");
    } finally { s.done(); a.destroy(); }
});

test("bossKilled：没注入 rewardFor 时不授予；destroy 后不再监听", () => {
    const before = events.count("bossKilled");
    const a = new Abilities();
    events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
    assert.equal(a.mask(), 0);
    a.destroy();
    const b = new Abilities(() => "wind");
    b.destroy();
    events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
    assert.equal(b.mask(), 0, "destroy 后不再授予");
    assert.equal(events.count("bossKilled"), before, "监听都注销了");
});
