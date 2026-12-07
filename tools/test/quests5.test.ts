/**
 * 5.15 的数据表填充测试：阶段 5 四个区域（明月湖、迷雾林、栖霞谷、苍龙岭）的聚落、NPC、
 * 主线第 3–6 章、区域故事、跨区域委托。只测 data/ 三张表的字面量，不碰场景。
 *
 * 期望值都是字面量（计划修订 #51）。场景摆放（聚落、NPC、巢穴落位）是 5.18 的事，
 * 首领定义是 5.9 的事，这里只验证填表本身自洽：引用的对话存在、章节链前后衔接、奖励字段对。
 */
import { test, assert } from "./run.ts";
import { QUESTS } from "../../src/data/Quests.ts";
import { NPCS, TOWNS } from "../../src/data/Npcs.ts";
import { DIALOGS } from "../../src/data/Dialogs.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { fishDef } from "../../src/data/Fish.ts";
import { TypedEmitter } from "../../src/core/GameEvents.ts";
import type { EventMap } from "../../src/core/GameEvents.ts";
import { QuestManager } from "../../src/game/quest/QuestManager.ts";

/** 改动前就有的主线任务 id（3.8 填的第 1、2 章和两条区域故事），5.15 只追加、不改它们 */
const OLD_QUEST_IDS = ["main1", "main2", "town1", "town2"];

/** 5.15 追加的聚落：id → 名字、区域 */
const NEW_TOWNS: ReadonlyArray<readonly [string, string, string]> = [
    ["yuge", "渔歌渡", "明月湖"],
    ["shoulin", "守林人小屋", "迷雾林"],
    ["xiayin", "霞隐观", "栖霞谷"],
    ["longji", "龙脊驿", "苍龙岭"],
];

/** 5.15 追加的 16 个 NPC：id → 名字、聚落 */
const NEW_NPCS: ReadonlyArray<readonly [string, string, string]> = [
    ["fisherman", "渔夫", "yuge"],
    ["boatman", "船工", "yuge"],
    ["grocerYuge", "渔铺掌柜", "yuge"],
    ["netmender", "补网的", "yuge"],
    ["warden", "守林人", "shoulin"],
    ["herbalistMist", "林中药师", "shoulin"],
    ["tracker", "寻鹿人", "shoulin"],
    ["woodcutter", "樵夫", "shoulin"],
    ["taoist", "观里道士", "xiayin"],
    ["postmasterDaughter", "驿丞之女", "xiayin"],
    ["grocerXiayin", "观里执事", "xiayin"],
    ["gardener", "种花的", "xiayin"],
    ["peakElder", "摘星峰老人", "longji"],
    ["tailor", "老裁缝", "longji"],
    ["cookLongji", "驿站厨子", "longji"],
    ["smithLongji", "驿站铁匠", "longji"],
];

test("四个聚落都在 TOWNS 里，名字和区域是设计 08 §6–§9 的原文", () => {
    for (const [id, name, area] of NEW_TOWNS) {
        assert.ok(TOWNS[id], id);
        assert.equal(TOWNS[id].name, name);
        assert.equal(TOWNS[id].area, area);
    }
    // 原有两个聚落没被改掉
    assert.equal(TOWNS.shili.name, "十里亭驿");
    assert.equal(TOWNS.fenglin.name, "枫林村");
});

test("16 个新 NPC 都在 NPCS 里，各有默认对话，每个新聚落 4 个", () => {
    for (const [id, name, town] of NEW_NPCS) {
        const n = NPCS[id];
        assert.ok(n, id);
        assert.equal(n.name, name);
        assert.equal(n.town, town);
        assert.ok(DIALOGS[n.dialog], `${id} 的默认对话 ${n.dialog} 不在对话表里`);
    }
    assert.equal(NEW_NPCS.length, 16);
    for (const [id] of NEW_TOWNS) {
        const n = NEW_NPCS.filter(x => x[2] === id).length;
        assert.equal(n, 4, `${id} 应有 4 个 NPC`);
    }
});

test("主线第 3–6 章的任务链前后衔接：每章的前置任务存在，接取动作在对话表里", () => {
    // 第 3 章前半接在第 2 章之后，后半接在前半之后；第 4、5、6 章同理
    const chain: ReadonlyArray<readonly [string, string]> = [
        ["main3", "main2"],
        ["main3b", "main3"],
        ["main4", "main3b"],
        ["main5", "main4"],
        ["main6", "main5"],
        ["main6b", "main6"],
    ];
    const actions = new Set<string>();
    for (const d of Object.values(DIALOGS)) for (const c of d.choices ?? []) if (c.action) actions.add(c.action);
    for (const [id, prev] of chain) {
        assert.ok(QUESTS[prev], `${id} 的前置任务 ${prev} 不存在`);
        assert.equal(QUESTS[id].kind, "main");
        for (const a of QUESTS[id].acceptActions) assert.ok(actions.has(a), `${id} 的接取动作 ${a} 没有对话选项触发`);
    }
    assert.equal(QUESTS.main3.chapter, 3);
    assert.equal(QUESTS.main3b.chapter, 3);
    assert.equal(QUESTS.main4.chapter, 4);
    assert.equal(QUESTS.main5.chapter, 5);
    assert.equal(QUESTS.main6.chapter, 6);
    assert.equal(QUESTS.main6b.chapter, 6);
});

test("湖底的网的奖励是游泳，摘星峰老人的奖励是滑翔", () => {
    assert.equal(QUESTS.main3.name, "湖底的网");
    assert.equal(QUESTS.main3.ability, "swim");
    // 滑翔由摘星峰老人给（设计 08 §9），不是打首领给的
    assert.equal(QUESTS.main6.ability, "glide");
    const giver = QUESTS.main6.steps.filter(s => s.goal.type === "talk").map(s => s.goal.type === "talk" ? s.goal.npc : "");
    assert.deepEqual(giver, ["peakElder"]);
    // 冰箭、攀爬、灵视、雷箭是首领首杀的奖励，不走任务的 ability 字段
    assert.equal(QUESTS.main3b.ability, undefined);
    assert.equal(QUESTS.main4.ability, undefined);
    assert.equal(QUESTS.main5.ability, undefined);
    assert.equal(QUESTS.main6b.ability, undefined);
});

test("四个区域故事都在，老裁缝的委托给出御寒裘配方", () => {
    assert.equal(QUESTS.town3.name, "沉船的主人");
    assert.equal(QUESTS.town4.name, "守林人的誓言");
    assert.equal(QUESTS.town5.name, "霞隐观主");
    assert.equal(QUESTS.town6.name, "苍鹏与守山人");
    for (const id of ["town3", "town4", "town5", "town6"]) assert.equal(QUESTS[id].kind, "area");
    assert.equal(QUESTS.cross6.recipe, "coldCoat");
    assert.equal(QUESTS.cross6.name, "御寒的方子");
});

test("cross6b 明月湖的银鱼（5.18 改回设计 11 §6）：到渔歌渡 → 收集银鱼 ×2 → 回龙脊驿交厨子；钓到的鱼推进，金币不推进", () => {
    const q = QUESTS.cross6b;
    assert.deepEqual(q.steps.map(s => s.goal), [
        { type: "reach", place: "渔歌渡" },
        { type: "collect", item: "silverfish", count: 2 },
        { type: "talk", npc: "cookLongji", dialog: "cookLongji_cross6b_done" },
    ]);
    assert.deepEqual(q.items, [{ id: "gold", count: 100 }]);
    assert.ok(MATERIALS.silverfish, "银鱼在素材表");
    assert.deepEqual(fishDef("silverfish")!.phases, ["dawn"], "银鱼只在清晨");
    assert.ok(DIALOGS.cookLongji_cross6b_done.lines.every(l => !l.text.includes("盘缠")), "交付对白不再说凑盘缠");

    const ev = new TypedEmitter<EventMap>();
    const items: string[] = [];
    let place = "";
    const qm = new QuestManager({ events: ev, table: { cross6b: q }, placeName: () => place, rewards: { xp: () => {}, item: (id, n) => { items.push(`${id}x${n}`); } } });
    const P = { x: 0, z: 0 };
    assert.equal(qm.accept("cross6b"), true);
    place = "渔歌渡";
    qm.update(0.5, P);
    assert.equal(qm.stepOf("cross6b"), 1);
    ev.emit("itemGained", { id: "gold", count: 50, source: "loot" });
    assert.equal(qm.countOf("cross6b"), 0, "金币不算");
    ev.emit("itemGained", { id: "lakeCarp", count: 1, source: "fish" });
    assert.equal(qm.countOf("cross6b"), 0, "湖鲤不算");
    ev.emit("itemGained", { id: "silverfish", count: 1, source: "fish" });
    assert.equal(qm.countOf("cross6b"), 1);
    ev.emit("itemGained", { id: "silverfish", count: 1, source: "fish" });
    assert.equal(qm.stepOf("cross6b"), 2, "两条银鱼够了");
    ev.emit("talk", { npcId: "cookLongji" });
    assert.equal(qm.status("cross6b"), "done");
    assert.deepEqual(items, ["goldx100"]);
    qm.destroy();
});

test("现有任务的数量和 id 不变：改动前的主线任务 id 仍在，内容没被改", () => {
    for (const id of OLD_QUEST_IDS) assert.ok(QUESTS[id], id);
    assert.equal(QUESTS.main1.name, "风起长原");
    assert.equal(QUESTS.main1.steps.length, 7);
    assert.equal(QUESTS.main2.name, "赤枫山火");
    assert.equal(QUESTS.main2.steps.length, 5);
    assert.equal(QUESTS.town1.name, "驿站旧事");
    assert.equal(QUESTS.town2.name, "焚枫者的来历");
    // 追加之后的总数：原 4 条 + 主线 6 条 + 区域故事 4 条 + 委托 3 条
    assert.equal(Object.keys(QUESTS).length, 17);
});

/** 从一段对话出发沿 goto 能到的全部对话 id（含自己） */
function reachableDialogs(start: string): Set<string> {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
        const id = stack.pop()!;
        if (seen.has(id) || !DIALOGS[id]) continue;
        seen.add(id);
        for (const c of DIALOGS[id].choices ?? []) if (c.goto) stack.push(c.goto);
    }
    return seen;
}

/**
 * 某个动作能不能接到：它所在的对话要么能从某个 NPC 的默认对话经 goto 到达，
 * 要么是某个任务 talk 步骤的进行中对话（dialog 字段，QuestManager.dialogFor 会弹出它）——
 * 后一种只在前一个任务进行中可达，用于章节交接（例如 main3 交网时接 main3b）
 */
function actionEntryPoints(): Map<string, string[]> {
    const fromGreet = new Set<string>();
    for (const n of Object.values(NPCS)) for (const d of reachableDialogs(n.dialog)) fromGreet.add(d);
    const fromStep = new Set<string>();
    for (const q of Object.values(QUESTS)) for (const s of q.steps) {
        if (s.goal.type === "talk" && s.goal.dialog) for (const d of reachableDialogs(s.goal.dialog)) fromStep.add(d);
    }
    const out = new Map<string, string[]>();
    for (const [id, d] of Object.entries(DIALOGS)) for (const c of d.choices ?? []) {
        if (!c.action) continue;
        const how = fromGreet.has(id) ? "greet" : fromStep.has(id) ? "step" : "none";
        if (!out.has(c.action)) out.set(c.action, []);
        out.get(c.action)!.push(`${id}:${how}`);
    }
    return out;
}

test("每个任务的每个接取动作，都能从某个 NPC 的默认对话经 goto 到达（全部任务，含阶段 3）", () => {
    const entry = actionEntryPoints();
    const bad: string[] = [];
    for (const q of Object.values(QUESTS)) for (const a of q.acceptActions) {
        const where = entry.get(a) ?? [];
        if (!where.some(w => w.endsWith(":greet"))) bad.push(`${q.id}:${a} → ${where.join(",") || "没有对话"}`);
    }
    assert.deepEqual(bad, []);
    // 复核第 21 条：cross3 从船工默认对话可达（原来只在任务进行中的 boatman_cross 里）
    assert.deepEqual(entry.get("quest.cross3.note"), ["boatman_ship:greet"]);
    // 不允许只能在前一个任务步骤的对话里接：那段对话选了"结束"就再也弹不出来，任务永远接不到
    const stepOnly: string[] = [];
    for (const q of Object.values(QUESTS)) for (const a of q.acceptActions) {
        const w = entry.get(a) ?? [];
        if (!w.some(x => x.endsWith(":greet"))) stepOnly.push(q.id);
    }
    assert.deepEqual(stepOnly, []);
    assert.deepEqual(entry.get("quest.main3b.accept"), ["fisherman_lake:greet", "fisherman_main3_net:step"]);
    assert.deepEqual(entry.get("quest.main6b.accept"), ["peakElder_roc:greet", "peakElder_main6_cloak:step"]);
});
