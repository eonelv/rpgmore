/**
 * 当前建议（data/Advice 的表 + game/quest/Advice 的计算）：每条建议的条件、优先级、和追踪任务去重、金色问号计数、兜底、
 * 更好的装备（简单判断）、每秒重算一次。表里写死的锁点 id、首领、马和游戏数据核对。
 */
import { test, assert } from "./run.ts";
import {
    ADVICE, ADVICE_HORSE_BOSS, ADVICE_HORSE_ID, ADVICE_SPOT_BUSH_HOLLOW, ADVICE_SPOT_BUSH_MAZE, ADVICE_SPOT_WINDMILL_TOP,
} from "../../src/data/Advice.ts";
import {
    ADVICE_INTERVAL, AdviceQueries, AdviceState, adviceApplies, adviceText, currentAdvice, gearBetter, goalTarget, hasBetterGear, trackedTargets,
} from "../../src/game/quest/Advice.ts";
import { HORSE } from "../../src/data/Mounts.ts";
import { BOSSES } from "../../src/data/Bosses.ts";
import { QUESTS } from "../../src/data/Quests.ts";
import { HOME_BUILDINGS, HOME_PLACE } from "../../src/data/Home.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { NPCS } from "../../src/data/Npcs.ts";

/** 可改的假状态：默认是新存档（什么都没有） */
function world() {
    const s = {
        abilities: new Set<string>(), reached: new Set<string>(), homeOpen: false, buildings: {} as Record<string, number>,
        bosses: new Set<string>(), mounts: new Set<string>(), quests: {} as Record<string, string>, betterGear: false,
        openSpots: [] as string[], tracked: [] as string[],
    };
    const q: AdviceQueries = {
        hasAbility: id => s.abilities.has(id), reached: id => s.reached.has(id), homeOpen: () => s.homeOpen,
        buildingLevel: id => s.buildings[id] ?? (id === "campfire" ? 1 : 0), bossDefeated: id => s.bosses.has(id),
        hasMount: id => s.mounts.has(id), questStatus: id => s.quests[id] ?? "none", betterGear: () => s.betterGear,
        openSpots: () => s.openSpots, trackedTargets: () => s.tracked,
    };
    return { s, q, ids: (touch = false) => currentAdvice(ADVICE, q, touch).map(a => a.id), texts: (touch = false) => currentAdvice(ADVICE, q, touch).map(a => a.text) };
}

test("表里写死的 id 都存在：锁点（场景）、首领、马、任务、NPC、建筑、家园地名、能力", async () => {
    const { readFileSync } = await import("node:fs");
    const scene = readFileSync(new URL("../../assets/Scene.ls", import.meta.url), "utf8");
    for (const id of [ADVICE_SPOT_WINDMILL_TOP, ADVICE_SPOT_BUSH_MAZE, ADVICE_SPOT_BUSH_HOLLOW]) assert.ok(scene.includes(`"${id}"`), `场景里有锁点 ${id}`);
    assert.equal(ADVICE_HORSE_BOSS, HORSE.boss);
    assert.equal(ADVICE_HORSE_ID, HORSE.id);
    assert.ok(BOSSES[ADVICE_HORSE_BOSS]);
    const buildingIds = HOME_BUILDINGS.map(b => b.id as string);
    for (const d of ADVICE) {
        for (const c of d.when) {
            if (c.type === "ability") assert.ok(c.id in ABILITY_BITS, `${d.id}：能力 ${c.id}`);
            if (c.type === "quest") assert.ok(QUESTS[c.id], `${d.id}：任务 ${c.id}`);
            if (c.type === "boss") assert.ok(BOSSES[c.id], `${d.id}：首领 ${c.id}`);
            if (c.type === "built") for (const b of c.ids) assert.ok(buildingIds.indexOf(b) >= 0, `${d.id}：建筑 ${b}`);
        }
        for (const t of d.targets ?? []) {
            const [kind, id] = t.split(":");
            assert.ok(["spot", "place", "npc"].indexOf(kind) >= 0, `${d.id}：目标 ${t}`);
            if (kind === "npc") assert.ok((NPCS as Record<string, unknown>)[id], `${d.id}：NPC ${id}`);
        }
    }
    assert.ok(ADVICE.some(d => d.targets?.indexOf(`place:${HOME_PLACE}`) !== undefined && d.targets.indexOf(`place:${HOME_PLACE}`) >= 0), "家园建议指向望乡坡");
    assert.equal(new Set(ADVICE.map(d => d.id)).size, ADVICE.length, "id 不重复");
    assert.equal(ADVICE.filter(d => d.fallback).length, 1, "只有一条兜底");
    assert.equal(ADVICE[ADVICE.length - 1].fallback, true, "兜底在最后");
});

test("新存档：只有兜底\"去没去过的地方看看\"", () => {
    const w = world();
    assert.deepEqual(w.texts(), ["去没去过的地方看看，小地图上灰色的是迷雾"]);
});

test("风箭：有风箭、风车顶宝箱没到过 → 去风车岗；到过就不出", () => {
    const w = world();
    w.s.abilities.add("wind");
    assert.deepEqual(w.texts(), ["有风箭了：去风车岗射风车，放下风车顶的宝箱"]);
    w.s.reached.add(ADVICE_SPOT_WINDMILL_TOP);
    assert.deepEqual(w.ids(), ["explore"]);
});

test("火箭：灌木迷宫、灌木洞各一条，到过的不出", () => {
    const w = world();
    w.s.abilities.add("fire");
    assert.deepEqual(w.ids(), ["bushMaze", "bushHollow"]);
    w.s.reached.add(ADVICE_SPOT_BUSH_MAZE);
    assert.deepEqual(w.ids(), ["bushHollow"]);
    assert.deepEqual(w.texts(), ["有火箭了：去望乡坡烧开灌木洞"]);
});

test("家园：开放后营火以外都没建 → 去建；建了任何一座就不出", () => {
    const w = world();
    w.s.homeOpen = true;
    assert.deepEqual(w.texts(), ["家园开放了：去望乡坡（家园）建仓库、工坊、马厩"]);
    w.s.buildings.potionRack = 1;
    assert.deepEqual(w.ids(), ["explore"]);
});

test("马：打败狼王 + 马厩建好 + 没有马 → 驯马；马厩没建 → 先建马厩；有马了都不出", () => {
    const w = world();
    w.s.bosses.add(ADVICE_HORSE_BOSS);
    w.s.homeOpen = true;
    w.s.buildings.storage = 1;
    assert.deepEqual(w.texts(), ["想骑马：先在家园建马厩"]);
    w.s.buildings.stable = 1;
    assert.deepEqual(w.texts(), ["马厩建好了：去牧歌坪驯野马"]);
    w.s.mounts.add(ADVICE_HORSE_ID);
    assert.deepEqual(w.ids(), ["explore"]);
});

test("没打败狼王时不提马；家园没开放时也不提建马厩", () => {
    const w = world();
    w.s.buildings.stable = 1;
    assert.deepEqual(w.ids(), ["explore"]);
    w.s.bosses.add(ADVICE_HORSE_BOSS);
    w.s.buildings.stable = 0;
    assert.deepEqual(w.ids(), ["explore"], "打败了狼王但家园没开放：建马厩的建议不出（没地方建）");
});

test("主线接续：main1 完成、main2 没接 → 去枫林村；接了就不出", () => {
    const w = world();
    w.s.quests.main1 = "done";
    assert.deepEqual(w.texts(), ["去赤枫丘的枫林村，找猎户或巡山人"]);
    w.s.quests.main2 = "active";
    assert.deepEqual(w.ids(), ["explore"]);
});

test("更好的装备：电脑写按 I，手机写点背包；优先级最高", () => {
    const w = world();
    w.s.betterGear = true;
    w.s.abilities.add("wind");
    w.s.quests.main1 = "done";
    assert.deepEqual(w.ids(), ["betterGear", "main2", "windmill"]);
    assert.equal(w.texts()[0], "背包里有更好的装备：按 I 打开背包换上");
    assert.equal(w.texts(true)[0], "背包里有更好的装备：点背包换上");
});

test("金色问号：N 不算已经被具体建议指着的锁点；只剩那些时这条不出", () => {
    const w = world();
    w.s.abilities.add("wind");
    w.s.openSpots = [ADVICE_SPOT_WINDMILL_TOP];
    assert.deepEqual(w.ids(), ["windmill"], "唯一的金色问号就是风车顶：不再说\"有 1 处\"");
    w.s.openSpots = [ADVICE_SPOT_WINDMILL_TOP, "changfeng_riverIsle", "changfeng_cellar"];
    assert.deepEqual(w.texts(), ["有风箭了：去风车岗射风车，放下风车顶的宝箱", "有 2 处金色问号可以去了，打开大地图（M）看看"]);
    assert.equal(w.texts(true)[1], "有 2 处金色问号可以去了，留意小地图上的金色问号");
});

test("和追踪任务重复的不出：任务正指着同一个锁点、地方或 NPC", () => {
    const w = world();
    w.s.abilities.add("wind");
    w.s.quests.main1 = "done";
    w.s.openSpots = [ADVICE_SPOT_WINDMILL_TOP, "changfeng_cellar"];
    w.s.tracked = [`spot:${ADVICE_SPOT_WINDMILL_TOP}`, "npc:hunter"];
    assert.deepEqual(w.ids(), ["openSpots"]);
    assert.deepEqual(w.texts(), ["有 1 处金色问号可以去了，打开大地图（M）看看"], "追踪任务指着的锁点也不算进 N");
    w.s.tracked = ["spot:changfeng_cellar"];
    w.s.openSpots = ["changfeng_cellar"];
    assert.deepEqual(w.ids(), ["main2", "windmill"]);
});

test("兜底只在没有别的建议时出", () => {
    const w = world();
    w.s.quests.main1 = "done";
    assert.equal(w.ids().indexOf("explore"), -1);
});

test("adviceApplies：not 取反、空条件总是满足；adviceText 换 {n}", () => {
    const w = world();
    assert.equal(adviceApplies({ when: [] }, w.q), true);
    assert.equal(adviceApplies({ when: [{ type: "homeOpen", not: true }] }, w.q), true);
    assert.equal(adviceApplies({ when: [{ type: "homeOpen" }] }, w.q), false);
    assert.equal(adviceText({ text: "有 {n} 处", touchText: "手机 {n}" }, true, 3), "手机 3");
    assert.equal(adviceText({ text: "有 {n} 处" }, true, 3), "有 3 处");
});

test("goalTarget / trackedTargets：talk → npc、reach.spot → spot、reach.place → place，其他没有", () => {
    assert.equal(goalTarget({ type: "talk", npc: "hunter" }), "npc:hunter");
    assert.equal(goalTarget({ type: "reach", spot: "x" }), "spot:x");
    assert.equal(goalTarget({ type: "reach", place: "风车岗" }), "place:风车岗");
    assert.equal(goalTarget({ type: "boss", boss: "galeWolfKing" }), null);
    const t = trackedTargets([{ id: "main1", step: 0 }, { id: "main1", step: 5 }, { id: "nope", step: 0 }],
        (id, step) => QUESTS[id]?.steps[step]?.goal ?? null);
    assert.deepEqual(t, ["place:十里亭"]);
});

test("更好的装备（简单判断）：品质高优先、同品质看等级；空槽算有更好的；饰品和较差的那件比", () => {
    const g = (slot: string, quality: string, level = 5) => ({ slot, quality, level });
    assert.equal(gearBetter(g("bow", "blue", 1), g("bow", "green", 50)), true);
    assert.equal(gearBetter(g("bow", "green", 6), g("bow", "green", 5)), true);
    assert.equal(gearBetter(g("bow", "green", 5), g("bow", "green", 5)), false);
    const eq: Record<string, ReturnType<typeof g>[]> = { bow: [g("bow", "blue")], armor: [], trinket: [g("trinket", "purple"), g("trinket", "green")] };
    const on = (s: string) => eq[s] ?? [];
    assert.equal(hasBetterGear([], on), false);
    assert.equal(hasBetterGear([g("bow", "green")], on), false, "弓比身上的差");
    assert.equal(hasBetterGear([g("bow", "purple")], on), true);
    assert.equal(hasBetterGear([g("armor", "white")], on), true, "衣服槽空着");
    assert.equal(hasBetterGear([g("trinket", "blue")], on), true, "比较差的那件饰品（绿）好");
    assert.equal(hasBetterGear([g("trinket", "white")], on), false);
    eq.trinket = [g("trinket", "purple")];
    assert.equal(hasBetterGear([g("trinket", "white")], on), true, "饰品还有一个空槽");
});

test("AdviceState：每秒重算一次（不是每帧），结果变了 revision +1、top 是第一条", () => {
    const w = world();
    let calls = 0;
    const q: AdviceQueries = { ...w.q, betterGear: () => { calls++; return w.s.betterGear; } };
    const st = new AdviceState(q, false);
    assert.equal(st.update(0.016), true, "第一次 update 马上算");
    assert.equal(st.top!.id, "explore");
    const rev = st.revision;
    calls = 0;
    for (let i = 0; i < 30; i++) st.update(1 / 60);
    assert.equal(calls, 0, "半秒内不重算");
    w.s.betterGear = true;
    let changed = false;
    for (let i = 0; i < 60; i++) changed = st.update(1 / 60) || changed;
    assert.equal(calls, 1, "累计到 1 秒算一次");
    assert.equal(changed, true);
    assert.equal(st.revision, rev + 1);
    assert.equal(st.top!.id, "betterGear");
    assert.equal(st.refresh(), false, "没变时 revision 不涨");
    assert.equal(ADVICE_INTERVAL, 1);
});
