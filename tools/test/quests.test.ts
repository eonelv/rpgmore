/**
 * 任务 3.8 的任务系统测试：每种目标类型推进、计数、进入下一步、完成发奖励和 questUpdated、对话动作接任务、
 * 追踪上限、存档往返、坏存档、完成后不再推进、同一事件推进多个任务，以及真实任务表的几条规则。
 * QuestManager 是纯逻辑，每个用例注入新的事件总线和小任务表。期望值都是字面量（计划修订 #51）。
 */
import { test, assert } from "./run.ts";
import { TypedEmitter } from "../../src/core/GameEvents.ts";
import type { EventMap } from "../../src/core/GameEvents.ts";
import { QuestManager } from "../../src/game/quest/QuestManager.ts";
import { QUESTS, MAX_TRACKED, questXp } from "../../src/data/Quests.ts";
import type { QuestTable, QuestDef, QuestStep } from "../../src/data/Quests.ts";
import { DIALOGS } from "../../src/data/Dialogs.ts";
import { SaveManager } from "../../src/core/Save.ts";
import { SEED } from "../../src/world/WorldConfig.ts";

const P = { x: 0, z: 0 };

function q(id: string, steps: QuestStep[], extra: Partial<QuestDef> = {}): QuestDef {
    return { id, name: id, kind: "area", area: "长风原", steps, acceptActions: [`act.${id}`], xp: 100, items: [], ...extra };
}

/** 新建一套：事件总线、任务管理器、奖励和 questUpdated 记录 */
function setup(table: QuestTable, placeName: (x: number, z: number) => string = () => "") {
    const ev = new TypedEmitter<EventMap>();
    const xp: number[] = [];
    const items: string[] = [];
    const ups: string[] = [];
    ev.on("questUpdated", null, e => ups.push(`${e.questId}:${e.step}:${e.done}`));
    const qm = new QuestManager({
        events: ev, table, placeName,
        rewards: { xp: n => xp.push(n), item: (id, n) => items.push(`${id}x${n}`) },
    });
    return { ev, qm, xp, items, ups };
}

test("kill：按种类计数，满了进入下一步；刷怪点限定时种类对上、刷怪点不对不算", () => {
    const t = setup({
        a: q("a", [
            { text: "杀狼", goal: { type: "kill", kind: "wolf", count: 3 } },
            { text: "清狼窝", goal: { type: "kill", spawn: "wolf_den", count: 2 } },
        ]),
    });
    t.qm.accept("a");
    t.ev.emit("monsterKilled", { kind: "imp", spawnId: null, pos: P });
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: "wolf_den", pos: P });
    assert.equal(t.qm.countOf("a"), 2);
    assert.equal(t.qm.stepOf("a"), 0);
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    assert.equal(t.qm.stepOf("a"), 1);
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: "other", pos: P });
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("monsterKilled", { kind: "slime", spawnId: "wolf_den", pos: P });
    assert.equal(t.qm.countOf("a"), 1);
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: "wolf_den", pos: P });
    assert.equal(t.qm.status("a"), "done");
    assert.deepEqual(t.ups, ["a:0:false", "a:0:false", "a:0:false", "a:1:false", "a:1:false", "a:2:true"]);
});

test("reach：锁点（reachSpot）、小地名、坐标 + 半径（update 每 0.5 秒检查）", () => {
    let place = "望乡坡";
    const t = setup({
        a: q("a", [
            { text: "锁点", goal: { type: "reach", spot: "well" } },
            { text: "小地名", goal: { type: "reach", place: "十里亭" } },
            { text: "坐标", goal: { type: "reach", x: 100, z: 50, r: 10 } },
        ]),
    }, () => place);
    t.qm.accept("a");
    t.ev.emit("reachSpot", { spotId: "other" });
    assert.equal(t.qm.stepOf("a"), 0);
    t.ev.emit("reachSpot", { spotId: "well" });
    assert.equal(t.qm.stepOf("a"), 1);
    t.qm.update(0.5, P);
    assert.equal(t.qm.stepOf("a"), 1);
    place = "十里亭";
    t.qm.update(0.2, P);
    assert.equal(t.qm.stepOf("a"), 1, "不到 0.5 秒不检查");
    t.qm.update(0.3, P);
    assert.equal(t.qm.stepOf("a"), 2);
    t.qm.update(0.5, { x: 100, z: 60.5 });
    assert.equal(t.qm.stepOf("a"), 2, "10.5 米在半径外");
    t.qm.update(0.5, { x: 100, z: 60 });
    assert.equal(t.qm.status("a"), "done", "正好 10 米算到达");
});

test("collect：按数量累加，超过需要的截断；任务奖励来源的 itemGained 不算", () => {
    const t = setup({
        a: q("a", [
            { text: "橡木", goal: { type: "collect", item: "oak", count: 5 } },
            { text: "狼皮", goal: { type: "collect", item: "wolfHide", count: 2 } },
        ]),
    });
    t.qm.accept("a");
    t.ev.emit("itemGained", { id: "oak", count: 3, source: "loot" });
    t.ev.emit("itemGained", { id: "copper", count: 3, source: "loot" });
    assert.equal(t.qm.countOf("a"), 3);
    t.ev.emit("itemGained", { id: "oak", count: 4, source: "gather" });
    assert.equal(t.qm.stepOf("a"), 1);
    assert.equal(t.qm.countOf("a"), 0, "多出来的 2 个不带到下一步");
    t.ev.emit("itemGained", { id: "wolfHide", count: 5, source: "quest" });
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("itemGained", { id: "wolfHide", count: 0, source: "loot" });
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("itemGained", { id: "wolfHide", count: 1, source: "loot" });
    assert.equal(t.qm.countOf("a"), 1);
});

test("collect：进入这一步之前获得的不算（接任务前、前一步进行中都不算），之后获得的才计入", () => {
    const t = setup({
        a: q("a", [
            { text: "交谈", goal: { type: "talk", npc: "smith" } },
            { text: "橡木", goal: { type: "collect", item: "oak", count: 5 } },
        ]),
        b: q("b", [{ text: "橡木", goal: { type: "collect", item: "oak", count: 3 } }]),
    });
    t.ev.emit("itemGained", { id: "oak", count: 2, source: "loot" });   // 两个任务都没接
    t.qm.accept("a");
    t.ev.emit("itemGained", { id: "oak", count: 4, source: "loot" });   // a 还在交谈那一步
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("talk", { npcId: "smith" });
    assert.equal(t.qm.stepOf("a"), 1);
    assert.equal(t.qm.countOf("a"), 0, "进入收集这一步时计数从 0 开始");
    t.qm.accept("b");
    assert.equal(t.qm.stepOf("b"), 0);
    assert.equal(t.qm.countOf("b"), 0, "接任务之前获得的 6 个不算");
    t.ev.emit("itemGained", { id: "oak", count: 1, source: "loot" });
    assert.equal(t.qm.countOf("a"), 1);
    assert.equal(t.qm.countOf("b"), 1);
});

test("talk、use、boss：各自的事件推进", () => {
    const t = setup({
        a: q("a", [
            { text: "交谈", goal: { type: "talk", npc: "postmaster" } },
            { text: "烧灌木", goal: { type: "use", cause: "burn", from: 7, count: 2 } },
            { text: "首领", goal: { type: "boss", boss: "galeWolfKing" } },
        ]),
    });
    t.qm.accept("a");
    t.ev.emit("talk", { npcId: "smith" });
    assert.equal(t.qm.stepOf("a"), 0);
    t.ev.emit("talk", { npcId: "postmaster" });
    assert.equal(t.qm.stepOf("a"), 1);
    t.ev.emit("terrainChanged", { gx: 1, gz: 1, from: 7, to: 0, cause: "chop" });
    t.ev.emit("terrainChanged", { gx: 1, gz: 1, from: 13, to: 0, cause: "burn" });
    assert.equal(t.qm.countOf("a"), 0);
    t.ev.emit("terrainChanged", { gx: 1, gz: 1, from: 7, to: 0, cause: "burn" });
    t.ev.emit("terrainChanged", { gx: 2, gz: 1, from: 7, to: 0, cause: "burn" });
    assert.equal(t.qm.stepOf("a"), 2);
    t.ev.emit("bossKilled", { bossId: "mapleBurner", first: true, pos: P });
    assert.equal(t.qm.stepOf("a"), 2);
    t.ev.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: P });
    assert.equal(t.qm.status("a"), "done");
});

test("完成：发经验和物品，questUpdated 最后一条 done:true、step = 步数；追踪移出", () => {
    const t = setup({
        a: q("a", [
            { text: "交谈", goal: { type: "talk", npc: "smith" } },
            { text: "交谈", goal: { type: "talk", npc: "rancher" } },
        ], { xp: 231, items: [{ id: "gold", count: 100 }, { id: "oak", count: 2 }, { id: "copper", count: 0 }] }),
    });
    t.qm.accept("a");
    assert.equal(t.qm.tracked().length, 1);
    t.ev.emit("talk", { npcId: "smith" });
    assert.deepEqual(t.xp, []);
    t.ev.emit("talk", { npcId: "rancher" });
    assert.deepEqual(t.xp, [231]);
    assert.deepEqual(t.items, ["goldx100", "oakx2"]);
    assert.deepEqual(t.ups, ["a:0:false", "a:1:false", "a:2:true"]);
    assert.equal(t.qm.stepOf("a"), 2);
    assert.equal(t.qm.tracked().length, 0);
});

test("对话动作接任务：dialogAction 的 id 对上 acceptActions；重复接取无效", () => {
    const t = setup({
        a: q("a", [{ text: "交谈", goal: { type: "talk", npc: "smith" } }], { acceptActions: ["quest.x", "quest.y"] }),
        b: q("b", [{ text: "交谈", goal: { type: "talk", npc: "smith" } }]),
    });
    t.ev.emit("talk", { npcId: "smith" });
    assert.equal(t.qm.status("a"), "none", "未接的任务不被推进");
    t.ev.emit("dialogAction", { id: "quest.nothing", npcId: "smith" });
    assert.equal(t.qm.status("a"), "none");
    t.ev.emit("dialogAction", { id: "quest.y", npcId: "smith" });
    assert.equal(t.qm.status("a"), "active");
    assert.equal(t.qm.status("b"), "none");
    t.ev.emit("dialogAction", { id: "quest.x", npcId: "smith" });
    assert.deepEqual(t.ups, ["a:0:false"]);
    assert.equal(t.qm.accept("zzz"), false);
});

test("追踪上限 3：第 4 个接取时不追踪；完成一个后可以手动追踪", () => {
    const tb: Record<string, QuestDef> = {};
    for (const id of ["a", "b", "c", "d"]) tb[id] = q(id, [{ text: id, goal: { type: "talk", npc: id === "a" ? "smith" : "rancher" } }]);
    const t = setup(tb);
    assert.equal(MAX_TRACKED, 3);
    for (const id of ["a", "b", "c", "d"]) t.qm.accept(id);
    assert.deepEqual(t.qm.tracked().map(x => x.id), ["a", "b", "c"]);
    assert.equal(t.qm.track("d"), false);
    t.ev.emit("talk", { npcId: "smith" });
    assert.deepEqual(t.qm.tracked().map(x => x.id), ["b", "c"]);
    assert.equal(t.qm.track("d"), true);
    assert.equal(t.qm.track("d"), false, "已经追踪");
    assert.equal(t.qm.track("a"), false, "已完成");
    t.qm.untrack("b");
    assert.deepEqual(t.qm.tracked().map(x => x.id), ["c", "d"]);
    const tr = t.qm.tracked()[0];
    assert.deepEqual(tr, { id: "c", name: "c", kind: "area", step: 0, stepCount: 1, text: "c", progress: 0, need: 1 });
});

test("已完成的任务不会再被事件推进，也不能再接", () => {
    const t = setup({ a: q("a", [{ text: "杀", goal: { type: "kill", kind: "wolf", count: 1 } }]) });
    t.qm.accept("a");
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    const n = t.ups.length;
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    t.ev.emit("dialogAction", { id: "act.a", npcId: "smith" });
    assert.equal(t.ups.length, n);
    assert.deepEqual(t.xp, [100]);
    assert.equal(t.qm.status("a"), "done");
});

test("同一事件推进多个任务", () => {
    const t = setup({
        a: q("a", [{ text: "杀", goal: { type: "kill", kind: "wolf", count: 2 } }]),
        b: q("b", [{ text: "杀", goal: { type: "kill", kind: "wolf", count: 1 } }, { text: "谈", goal: { type: "talk", npc: "smith" } }]),
        c: q("c", [{ text: "杀", goal: { type: "kill", kind: "imp", count: 1 } }]),
    });
    t.qm.accept("a"); t.qm.accept("b"); t.qm.accept("c");
    t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    assert.equal(t.qm.countOf("a"), 1);
    assert.equal(t.qm.stepOf("b"), 1);
    assert.equal(t.qm.countOf("c"), 0);
});

test("首领先打过、锁点先到过：接任务或进入那一步时立即完成", () => {
    const t = setup({
        a: q("a", [{ text: "首领", goal: { type: "boss", boss: "mapleBurner" } }, { text: "谈", goal: { type: "talk", npc: "smith" } }]),
        b: q("b", [{ text: "谈", goal: { type: "talk", npc: "smith" } }, { text: "锁点", goal: { type: "reach", spot: "scroll" } }]),
    });
    t.ev.emit("bossKilled", { bossId: "mapleBurner", first: true, pos: P });
    t.ev.emit("reachSpot", { spotId: "scroll" });
    t.qm.accept("a");
    assert.equal(t.qm.stepOf("a"), 1);
    t.qm.accept("b");
    t.ev.emit("talk", { npcId: "smith" });
    assert.equal(t.qm.status("a"), "done");
    assert.equal(t.qm.status("b"), "done");
});

test("对话覆盖：进行中的 talk 步骤指定了对话就返回它", () => {
    const t = setup({
        a: q("a", [{ text: "谈", goal: { type: "talk", npc: "rancher", dialog: "rancher_main1" } }]),
    });
    assert.equal(t.qm.dialogFor("rancher"), null);
    t.qm.accept("a");
    assert.equal(t.qm.dialogFor("rancher"), "rancher_main1");
    assert.equal(t.qm.dialogFor("smith"), null);
    t.ev.emit("talk", { npcId: "rancher" });
    assert.equal(t.qm.dialogFor("rancher"), null);
});

test("新存档自动接取主线第 1 章；存档经 SaveManager 往返后进度不变", () => {
    const tb: QuestTable = {
        a: q("a", [{ text: "杀", goal: { type: "kill", kind: "wolf", count: 6 } }, { text: "谈", goal: { type: "talk", npc: "smith" } }], { autoAccept: true }),
        b: q("b", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]),
        c: q("c", [{ text: "谈", goal: { type: "talk", npc: "rancher" } }]),
    };
    const t = setup(tb);
    const sm = new SaveManager(SEED);
    sm.register(t.qm);
    sm.newGame();
    assert.equal(t.qm.status("a"), "active");
    assert.deepEqual(t.ups, [], "读档不发事件");
    for (let i = 0; i < 4; i++) t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    t.qm.accept("b"); t.qm.accept("c");
    t.ev.emit("talk", { npcId: "rancher" });
    t.ev.emit("bossKilled", { bossId: "x", first: true, pos: P });
    t.ev.emit("reachSpot", { spotId: "y" });
    const file = sm.collect();
    assert.deepEqual(file.data.quests, {
        active: { a: { s: 0, n: 4 }, b: { s: 0, n: 0 } }, done: ["c"], tracked: ["a", "b"], bosses: ["x"], spots: ["y"],
    });

    const t2 = setup(tb);
    const sm2 = new SaveManager(SEED);
    sm2.register(t2.qm);
    const r = sm2.apply(file);
    assert.equal(r.ok, true);
    assert.equal(t2.qm.countOf("a"), 4);
    assert.equal(t2.qm.status("b"), "active");
    assert.equal(t2.qm.status("c"), "done");
    assert.deepEqual(t2.qm.tracked().map(x => x.id), ["a", "b"]);
    assert.deepEqual(t2.qm.serialize(), file.data.quests);
    assert.deepEqual(t2.ups, []);
    t2.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    t2.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    assert.equal(t2.qm.stepOf("a"), 1);
});

test("坏存档逐项跳过", () => {
    const tb: QuestTable = {
        a: q("a", [{ text: "杀", goal: { type: "kill", kind: "wolf", count: 6 } }, { text: "谈", goal: { type: "talk", npc: "smith" } }], { autoAccept: true }),
        b: q("b", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]),
        c: q("c", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]),
        d: q("d", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]),
        e: q("e", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]),
    };
    const t = setup(tb);
    t.qm.deserialize({
        active: {
            a: { s: 0, n: 99 },          // 计数超过需要的：截到 5（不越过这一步）
            b: { s: 1, n: 0 },           // 步骤越界
            c: { s: 0.5, n: 0 },         // 步骤不是整数
            d: { s: 0, n: 0 },           // 同时在 done 里
            e: { s: 0, n: -1 },          // 计数为负
            zz: { s: 0, n: 0 },          // 不认识的任务
            f: null,
        } as any,
        done: ["d", "zz", 7, ""] as any,
        tracked: ["a", "b", "nope", "a"],
        bosses: "bad" as any,
        spots: ["s1", 3] as any,
    });
    assert.equal(t.qm.status("a"), "active");
    assert.equal(t.qm.countOf("a"), 5);
    assert.equal(t.qm.status("b"), "none");
    assert.equal(t.qm.status("c"), "none");
    assert.equal(t.qm.status("d"), "done", "既在 active 又在 done 时按完成算");
    assert.equal(t.qm.status("e"), "none");
    assert.deepEqual(t.qm.serialize(), { active: { a: { s: 0, n: 5 } }, done: ["d"], tracked: ["a"], bosses: [], spots: ["s1"] });
    t.qm.deserialize("garbage" as any);
    assert.deepEqual(t.qm.serialize(), { active: {}, done: [], tracked: [], bosses: [], spots: [] });
    t.qm.deserialize(null as any);
    assert.equal(t.qm.status("a"), "none", "null 不是新存档，不自动接取");
});

test("真实任务表：第 1 章自动接取，第 1–2 章和两条区域故事存在，接取动作都在对话表里", () => {
    // 5.15 追加主线 3–6 章、四个区域故事、三个委托（快照更新，复核第 22 条）
    assert.deepEqual(Object.keys(QUESTS), [
        "main1", "main2", "town1", "town2",
        "main3", "main3b", "main4", "main5", "main6", "main6b",
        "town3", "town4", "town5", "town6", "cross3", "cross6", "cross6b",
    ]);
    assert.equal(QUESTS.main1.autoAccept, true);
    assert.equal(QUESTS.main2.autoAccept, undefined);
    assert.equal(QUESTS.main1.steps.length, 7);
    assert.deepEqual(QUESTS.main1.steps[5].goal, { type: "boss", boss: "galeWolfKing" });
    assert.deepEqual(QUESTS.main2.steps[3].goal, { type: "boss", boss: "mapleBurner" });
    assert.equal(QUESTS.town1.steps.length, 4);
    assert.equal(QUESTS.town2.steps.length, 5);
    // 设计 02 §6.2：主线 = 升级所需(L) × 1.5，支线 × 0.5；升级所需(L) = 100 × 1.09^(L−1) 取整（18 级 433 × 0.5 = 216.5 → 217）
    assert.equal(questXp(6, 1.5), 231);
    assert.equal(QUESTS.main1.xp, 231);
    assert.equal(QUESTS.main2.xp, 387);
    assert.equal(QUESTS.town1.xp, 217);
    const actions = new Set<string>();
    for (const d of Object.values(DIALOGS)) for (const c of d.choices ?? []) if (c.action) actions.add(c.action);
    for (const def of Object.values(QUESTS)) for (const a of def.acceptActions) assert.ok(actions.has(a), a);
});

test("真实任务表：主线第 1 章从新存档走到完成", () => {
    let place = "望乡坡";
    const t = setup(QUESTS, () => place);
    t.qm.deserialize(undefined);
    place = "十里亭";
    t.qm.update(0.5, P);
    t.ev.emit("talk", { npcId: "postmaster" });
    t.ev.emit("dialogAction", { id: "quest.main1.accept", npcId: "postmaster" });   // 已经接了，不重复
    assert.equal(t.qm.dialogFor("rancher"), "rancher_main1");
    t.ev.emit("talk", { npcId: "rancher" });
    for (let i = 0; i < 6; i++) t.ev.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: P });
    place = "风车岗";
    t.qm.update(0.5, P);
    assert.equal(t.qm.stepOf("main1"), 5);
    t.ev.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: P });
    assert.equal(t.qm.dialogFor("postmaster"), "postmaster_main1_done");
    t.ev.emit("talk", { npcId: "postmaster" });
    assert.equal(t.qm.status("main1"), "done");
    assert.deepEqual(t.xp, [231]);
    assert.deepEqual(t.items, ["goldx100"]);
    assert.equal(t.ups[t.ups.length - 1], "main1:7:true");
});

test("destroy 后不再监听", () => {
    const t = setup({ a: q("a", [{ text: "谈", goal: { type: "talk", npc: "smith" } }]) });
    t.qm.accept("a");
    t.qm.destroy();
    t.ev.emit("talk", { npcId: "smith" });
    assert.equal(t.qm.status("a"), "active");
    assert.equal(t.ev.count("talk"), 0);
});
