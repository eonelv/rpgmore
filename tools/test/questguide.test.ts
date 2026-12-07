/**
 * 任务指引（任务 3.16）：目标换算（每种目标类型）、kill.kind 取最近的刷怪点、距离、NPC 感叹号规则、
 * 小地名中心、小地图贴边方向、NPC 头顶标签的显隐和投影，以及真实任务表 + 场景里每一步能不能找到位置。
 * 期望值用字面量（计划修订 #51）。
 */
import { readFileSync } from "node:fs";
import { test, assert, near } from "./run.ts";
import { QuestGuide, GuideQuestSource, goalPoint, unlocatedSteps } from "../../src/game/quest/QuestGuide.ts";
import { QuestManager } from "../../src/game/quest/QuestManager.ts";
import { TypedEmitter } from "../../src/core/GameEvents.ts";
import type { EventMap } from "../../src/core/GameEvents.ts";
import { QUESTS } from "../../src/data/Quests.ts";
import type { QuestDef, QuestStep, QuestTable } from "../../src/data/Quests.ts";
import type { DialogTable } from "../../src/data/Dialogs.ts";
import { NPCS } from "../../src/data/Npcs.ts";
import type { NpcDef } from "../../src/data/Npcs.ts";
import { newPlaceInfo, placeAt, placeCenter } from "../../src/world/Areas.ts";
import { MAP_MARK_COLOR, MarkerPlace, markerPlace } from "../../src/ui/Minimap.ts";
import { NPC_MARK_COLOR, NPC_NAME_RANGE, npcLabelVisibility, npcMarkColor } from "../../src/game/actors/Npc.ts";
import { parseLevel, SCENE_FILE } from "../levelCheck.ts";

// ───────── 小表和假任务来源 ─────────

function q(id: string, kind: "main" | "area", steps: QuestStep[], acceptActions: string[] = []): QuestDef {
    return { id, name: id, kind, area: "长风原", steps, acceptActions, xp: 0, items: [] };
}

/** 可改的假任务来源：tracked 按 trackedIds，状态和步骤直接写 */
function fakeSource(table: QuestTable) {
    const st: Record<string, { status: string; step: number }> = {};
    const trackedIds: string[] = [];
    const src: GuideQuestSource = {
        tracked: () => trackedIds.filter(id => st[id]?.status === "active").map(id => ({ id, step: st[id].step })),
        status: id => st[id]?.status ?? "none",
        stepOf: id => st[id]?.step ?? -1,
    };
    const set = (id: string, status: string, step = 0, track = true) => {
        st[id] = { status, step };
        if (track && status === "active" && trackedIds.indexOf(id) < 0) trackedIds.push(id);
    };
    return { src, set, trackedIds };
}

const NPC_SPAWNS = [{ npcId: "postmaster", x: 180, z: -440 }, { npcId: "rancher", x: 180, z: -420 }];
const LAIRS = [{ bossId: "galeWolfKing", x: 390, z: 455 }];
const SPOTS: Record<string, { x: number; z: number }> = { well: { x: -250, z: 380 } };
const SPAWNS = [
    { id: "den", kind: "wolf", x: 90, z: 40 },
    { id: "muge", kind: "wolf", x: -170, z: 270 },
    { id: "imps", kind: "imp", x: 30, z: -120 },
];
const PLACES: Record<string, { x: number; z: number }> = { 十里亭: { x: 400, z: -357 } };
const WORLD = {
    npcs: NPC_SPAWNS, lairs: LAIRS, spawns: SPAWNS,
    spot: (id: string) => SPOTS[id] ?? null,
    place: (n: string) => PLACES[n] ?? null,
};

// ───────── 目标换算 ─────────

test("goalPoint：talk → NPC 站位，boss → 巢穴中心，reach.spot → 锁点，reach.place → 小地名中心，reach 坐标，kill.spawn → 刷怪点", () => {
    assert.deepEqual(goalPoint({ type: "talk", npc: "rancher" }, WORLD), { npcId: "rancher", x: 180, z: -420 });
    assert.deepEqual(goalPoint({ type: "boss", boss: "galeWolfKing" }, WORLD), { bossId: "galeWolfKing", x: 390, z: 455 });
    assert.deepEqual(goalPoint({ type: "reach", spot: "well" }, WORLD), { x: -250, z: 380 });
    assert.deepEqual(goalPoint({ type: "reach", place: "十里亭" }, WORLD), { x: 400, z: -357 });
    assert.deepEqual(goalPoint({ type: "reach", x: 12, z: -7, r: 5 }, WORLD), { x: 12, z: -7 });
    assert.deepEqual(goalPoint({ type: "kill", spawn: "muge", count: 3 }, WORLD), { id: "muge", kind: "wolf", x: -170, z: 270 });
    assert.deepEqual(goalPoint({ type: "kill", kind: "wolf", spawn: "imps", count: 1 }, WORLD), { id: "imps", kind: "imp", x: 30, z: -120 },
        "种类和刷怪点都给时按刷怪点");
});

test("goalPoint：use、collect 没有位置；引用的 NPC、首领、锁点、刷怪点、小地名找不到时也没有", () => {
    assert.equal(goalPoint({ type: "use", cause: "chop", count: 5 }, WORLD), null);
    assert.equal(goalPoint({ type: "collect", item: "oak", count: 5 }, WORLD), null);
    assert.equal(goalPoint({ type: "talk", npc: "nobody" }, WORLD), null);
    assert.equal(goalPoint({ type: "boss", boss: "mapleBurner" }, WORLD), null);
    assert.equal(goalPoint({ type: "reach", spot: "nope" }, WORLD), null);
    assert.equal(goalPoint({ type: "reach", place: "不存在" }, WORLD), null);
    assert.equal(goalPoint({ type: "kill", spawn: "nope", count: 1 }, WORLD), null);
    assert.equal(goalPoint({ type: "reach" }, WORLD), null, "什么都没给");
});

test("QuestGuide：每条追踪任务的目标、主线标记、距离；kill.kind 取离主角最近的该种类刷怪点；没有位置的不进 markers", () => {
    const table: QuestTable = {
        m: q("m", "main", [{ text: "", goal: { type: "kill", kind: "wolf", count: 6 } }, { text: "", goal: { type: "boss", boss: "galeWolfKing" } }]),
        a: q("a", "area", [{ text: "", goal: { type: "collect", item: "oak", count: 5 } }]),
        b: q("b", "area", [{ text: "", goal: { type: "talk", npc: "postmaster" } }]),
    };
    const f = fakeSource(table);
    f.set("m", "active", 0); f.set("a", "active", 0); f.set("b", "active", 0);
    const g = new QuestGuide({ ...WORLD, quests: f.src, table, dialogs: {}, npcDefs: {} });
    g.refresh(0, 0);
    assert.equal(g.count, 3);
    const t = g.targets;
    assert.deepEqual([t[0].questId, t[0].main, t[0].has, t[0].x, t[0].z], ["m", true, true, 90, 40], "原点附近最近的狼刷怪点是 den");
    near(t[0].dist, Math.hypot(90, 40), 1e-9);
    assert.deepEqual([t[1].questId, t[1].main, t[1].has, t[1].dist], ["a", false, false, -1], "collect 没有位置");
    assert.deepEqual([t[2].x, t[2].z, t[2].main], [180, -440, false]);
    assert.deepEqual(g.markers.map(m => m.questId), ["m", "b"]);
    assert.equal(g.distanceOf("a"), -1);
    assert.equal(g.distanceOf("没追踪"), -1);
    // 主角挪到牧歌坪：refresh 之后最近的狼群换成 muge
    g.refresh(-200, 300);
    assert.deepEqual([t[0].x, t[0].z], [-170, 270]);
    // 进入下一步：目标换成巢穴
    f.set("m", "active", 1);
    g.refresh(390, 405);
    assert.deepEqual([t[0].x, t[0].z, t[0].dist], [390, 455, 50]);
});

test("QuestGuide.update：每帧只算距离，不改位置、不换数组、不分配目标对象", () => {
    const table: QuestTable = { m: q("m", "main", [{ text: "", goal: { type: "talk", npc: "rancher" } }]) };
    const f = fakeSource(table);
    f.set("m", "active");
    const g = new QuestGuide({ ...WORLD, quests: f.src, table, dialogs: {}, npcDefs: {} });
    g.refresh(0, 0);
    const markers = g.markers, t0 = g.targets[0];
    g.update(180, -400);
    assert.equal(g.distanceOf("m"), 20);
    g.update(180, -420);
    assert.equal(g.distanceOf("m"), 0);
    assert.equal(g.markers, markers, "update 不换 markers 数组");
    assert.equal(g.targets[0], t0, "目标对象复用");
    // 任务完成：refresh 后没有目标
    f.set("m", "done");
    g.refresh(0, 0);
    assert.equal(g.count, 0);
    assert.deepEqual(g.markers, []);
    assert.equal(g.targets[0], t0, "refresh 也复用目标对象");
});

// ───────── NPC 感叹号 ─────────

test("npcMark：要找他（进行中的 talk 步骤，追不追踪都算）、能接（未接任务的 acceptActions 在他的默认对话里，沿 goto 找）；主线优先金色", () => {
    const dialogs: DialogTable = {
        pm: { id: "pm", lines: [{ who: "pm", text: "" }], choices: [{ text: "", goto: "pm2" }, { text: "", action: "noise" }] },
        pm2: { id: "pm2", lines: [{ who: "pm", text: "" }], choices: [{ text: "", action: "take.side" }, { text: "", goto: "pm" }] },
        smith: { id: "smith", lines: [{ who: "smith", text: "" }], choices: [{ text: "", action: "take.main" }] },
        idle: { id: "idle", lines: [{ who: "idle", text: "" }] },
    };
    const def = (id: string, dialog: string) => ({ ...NPCS.postmaster, id, dialog }) as NpcDef;
    const npcDefs = { pm: def("pm", "pm"), smith: def("smith", "smith"), idle: def("idle", "idle") };
    const table: QuestTable = {
        main: q("main", "main", [{ text: "", goal: { type: "kill", kind: "wolf", count: 1 } }, { text: "", goal: { type: "talk", npc: "pm" } }], ["take.main"]),
        side: q("side", "area", [{ text: "", goal: { type: "talk", npc: "idle" } }], ["take.side"]),
    };
    const f = fakeSource(table);
    const g = new QuestGuide({ ...WORLD, quests: f.src, table, dialogs, npcDefs });
    g.refresh(0, 0);
    assert.equal(g.npcMark("pm"), "area", "pm 的默认对话 goto 到 pm2 能接 side（银色）");
    assert.equal(g.npcMark("smith"), "main", "smith 能接主线（金色）");
    assert.equal(g.npcMark("idle"), null, "没有任务给、也没人要找他");
    assert.equal(g.npcMark("没有这个人"), null);
    // 接了两个任务：能接的感叹号消失；side 第一步找 idle（不追踪也算）
    f.set("main", "active", 0); f.set("side", "active", 0, false);
    g.refresh(0, 0);
    assert.deepEqual([g.npcMark("pm"), g.npcMark("smith"), g.npcMark("idle")], [null, null, "area"]);
    // 主线进入"回去找 pm"：pm 金色
    f.set("main", "active", 1);
    g.refresh(0, 0);
    assert.equal(g.npcMark("pm"), "main");
    // 都完成：全部没有
    f.set("main", "done"); f.set("side", "done");
    g.refresh(0, 0);
    assert.deepEqual([g.npcMark("pm"), g.npcMark("smith"), g.npcMark("idle")], [null, null, null]);
    // 同一个 NPC 既有区域故事可接、又是主线要找的人：金色
    const t2: QuestTable = { ...table, main: q("main", "main", [{ text: "", goal: { type: "talk", npc: "pm" } }], ["take.main"]) };
    const f2 = fakeSource(t2);
    f2.set("main", "active", 0);
    const g2 = new QuestGuide({ ...WORLD, quests: f2.src, table: t2, dialogs, npcDefs });
    g2.refresh(0, 0);
    assert.equal(g2.npcMark("pm"), "main");
    // 反过来：区域故事要找他（先算到银色），他又能接主线（后算到）：仍是金色
    const t3: QuestTable = {
        main: q("main", "main", [{ text: "", goal: { type: "kill", kind: "wolf", count: 1 } }], ["take.main"]),
        side: q("side", "area", [{ text: "", goal: { type: "talk", npc: "smith" } }], ["take.side"]),
    };
    const f3 = fakeSource(t3);
    f3.set("side", "active", 0);
    const g3 = new QuestGuide({ ...WORLD, quests: f3.src, table: t3, dialogs, npcDefs });
    g3.refresh(0, 0);
    assert.equal(g3.npcMark("smith"), "main");
});

test("npcMark 用真实的任务表和对话表：新存档时驿丞银色（main1 已自动接取，只剩 town1 可接），猎户、巡山人金色（main2），守枫老人银色，铁匠没有；到第 2 步驿丞变金色", () => {
    const ev = new TypedEmitter<EventMap>();
    const qm = new QuestManager({ events: ev, rewards: { xp() { }, item() { } } });   // 小地名用真实的 placeAt
    qm.deserialize(undefined);
    const g = new QuestGuide({ ...WORLD, quests: qm });
    g.refresh(0, 0);
    assert.equal(g.npcMark("postmaster"), "area", "main1 已经自动接取；驿丞默认对话 → 问女儿 → 能接 town1");
    assert.equal(g.npcMark("rancher"), null, "牧场主只能接 main1，已经接了；main1 还没到找他的那一步");
    assert.equal(g.npcMark("hunter"), "main", "猎户能接 main2");
    assert.equal(g.npcMark("ranger"), "main", "巡山人能接 main2");
    assert.equal(g.npcMark("mapleElder"), "area", "守枫老人能接 town2");
    assert.equal(g.npcMark("smith"), null, "quest.main1.bow 不是任何任务的接取动作");
    assert.equal(g.npcMark("herbalist"), null);
    // main1 已经自动接取（新存档）：第 1 步去十里亭（reach.place）
    assert.equal(qm.status("main1"), "active");
    assert.deepEqual([g.targets[0].questId, g.targets[0].main, g.targets[0].x, g.targets[0].z], ["main1", true, 400, -357]);
    // 走到十里亭：第 2 步和驿丞说话（没有 dialog 字段，dialogFor 返回 null，但驿丞照样有感叹号）
    ev.emit("dialogAction", { id: "quest.town1.note", npcId: "postmaster" });
    ev.emit("dialogAction", { id: "quest.main2.accept", npcId: "hunter" });
    g.refresh(0, 0);
    assert.equal(g.npcMark("hunter"), null, "main2 接了以后猎户没有可接的了（main2 最后一步才回来找他）");
    assert.equal(qm.dialogFor("postmaster"), null);
    qm.update(1, { x: 400, z: -357 });
    g.refresh(400, -357);
    assert.equal(qm.stepOf("main1"), 1);
    assert.equal(g.npcMark("postmaster"), "main");
    qm.destroy();
});

// ───────── 小地名中心 ─────────

test("placeCenter：出生单元小地名格子中心（字面量，四舍五入到米），placeAt 回去就是这个名字；未知名字 null；缓存", () => {
    const r = (n: string) => { const p = placeCenter(n)!; return [Math.round(p.x), Math.round(p.z)]; };
    assert.deepEqual(r("十里亭"), [400, -357]);
    assert.deepEqual(r("风车岗"), [368, 418]);
    assert.deepEqual(r("斜阳岭"), [-432, 1932]);
    assert.deepEqual(r("晚枫亭"), [335, 1938]);
    assert.deepEqual(r("枫林渡"), [-1108, -1988]);
    const info = newPlaceInfo();
    for (const n of ["十里亭", "风车岗", "牧歌坪", "望乡坡", "斜阳岭", "晚枫亭", "枫林渡", "红叶坡", "蛙鸣洼"]) {
        const p = placeCenter(n)!;
        assert.equal(placeAt(p.x, p.z, info).placeName, n, `${n} 的中心不在 ${n}`);
    }
    assert.equal(placeCenter("青石渡"), null, "不在出生单元的手写名单里");
    assert.equal(placeCenter(""), null);
    assert.equal(placeCenter("十里亭"), placeCenter("十里亭"), "缓存：同一个对象");
});

// ───────── 真实任务表 + 场景 ─────────

test("真实任务表 + 场景（3.11 的 Scene.ls）：除了 use、collect，每一步都能找到位置；没有位置的步骤是 main2#1 use、town2#3 collect", () => {
    assert.deepEqual(unlocatedSteps(QUESTS), ["main2#1 use", "town2#3 collect", "main4#1 use", "cross6b#1 collect"]);
    const lv = parseLevel(readFileSync(SCENE_FILE, "utf8"));
    const world = {
        npcs: lv.npcs, lairs: lv.lairs, spawns: lv.spawns,
        spot: (id: string) => lv.spots.find(s => s.id === id) ?? null,
    };
    for (const id of Object.keys(QUESTS)) {
        QUESTS[id].steps.forEach((s, i) => {
            const g = s.goal;
            if (g.type === "use" || g.type === "collect") return;
            if (g.type === "kill" && g.spawn === undefined) {
                assert.ok(lv.spawns.some(sp => sp.kind === g.kind), `${id}#${i}：场景里没有 ${g.kind} 刷怪点`);
                return;
            }
            assert.ok(goalPoint(g, world), `${id}#${i}（${g.type}）找不到位置`);
        });
    }
    // 字面量抽查：main1 第 3 步牧场主 (180, -420)，第 6 步狼王巢穴 (390, 455)，town1 第 1 步古井 (-250, 380)
    const pt = (id: string, i: number) => { const p = goalPoint(QUESTS[id].steps[i].goal, world)!; return [p.x, p.z]; };
    assert.deepEqual(pt("main1", 2), [180, -420]);
    assert.deepEqual(pt("main1", 5), [390, 455]);
    assert.deepEqual(pt("town1", 0), [-250, 380]);
    // 5.18：晚枫亭画卷挪到 (119, 1674)（原来压在晚枫亭风铃石上，加灵门圈后风铃石被围住）
    assert.deepEqual(pt("town2", 1), [119, 1674]);
});

// ───────── 小地图贴边 ─────────

test("markerPlace：在框里原样；在框外沿中心 → 目标的方向贴到框边（方向不变）", () => {
    const m: MarkerPlace = { x: 0, y: 0, edge: false };
    const S = 200, M = 10;   // 框是 [10, 190]，半宽 90
    assert.deepEqual({ ...markerPlace(30, -40, S, M, m) }, { x: 130, y: 60, edge: false });
    assert.deepEqual({ ...markerPlace(90, 90, S, M, m) }, { x: 190, y: 190, edge: false }, "正好在框角上不算贴边");
    assert.deepEqual({ ...markerPlace(0, 0, S, M, m) }, { x: 100, y: 100, edge: false });
    // 正东 1000 像素：贴右边，y 不变
    assert.deepEqual({ ...markerPlace(1000, 0, S, M, m) }, { x: 190, y: 100, edge: true });
    // 正北：贴上边
    assert.deepEqual({ ...markerPlace(0, -500, S, M, m) }, { x: 100, y: 10, edge: true });
    // 西南 (−300, 150)：x 先到边（−90），y 按比例 45
    assert.deepEqual({ ...markerPlace(-300, 150, S, M, m) }, { x: 10, y: 145, edge: true });
    // 东北 45°：贴到右上角
    assert.deepEqual({ ...markerPlace(400, -400, S, M, m) }, { x: 190, y: 10, edge: true });
    // 方向不变：贴边点和原点的连线与目标方向平行
    markerPlace(123, 456, S, M, m);
    near((m.x - 100) * 456 - (m.y - 100) * 123, 0, 1e-6);
    assert.equal(markerPlace(1, 1, S, M, m), m, "写进传入的对象，不 new");
});

test("感叹号颜色：主线金色、区域故事银色，小地图和 NPC 头顶同值", () => {
    assert.deepEqual({ ...MAP_MARK_COLOR }, { main: "#ffc83a", area: "#d9dee8" });
    assert.deepEqual({ ...NPC_MARK_COLOR }, { ...MAP_MARK_COLOR });
    assert.equal(npcMarkColor("main"), "#ffc83a");
    assert.equal(npcMarkColor("area"), "#d9dee8");
    assert.equal(npcMarkColor(null), null);
});

// ───────── NPC 头顶标签 ─────────

test("NPC 头顶：名字只在 20 米内；感叹号在 120 米内且有标记时显示", () => {
    assert.equal(NPC_NAME_RANGE, 20);
    assert.deepEqual(npcLabelVisibility(20, null), { name: true, mark: false });
    assert.deepEqual(npcLabelVisibility(20.01, null), { name: false, mark: false });
    assert.deepEqual(npcLabelVisibility(5, "main"), { name: true, mark: true });
    assert.deepEqual(npcLabelVisibility(120, "area"), { name: false, mark: true });
    assert.deepEqual(npcLabelVisibility(120.5, "area"), { name: false, mark: false });
});

test("NpcManager：attachLabels 后每帧投影名字和感叹号，refreshMarks 按来源设颜色；镜头背后隐藏；每帧不新建节点；destroy 清掉", async () => {
    await withLaya3D(async (stage, made) => {
        const { NpcManager } = await import("../../src/game/actors/NpcManager.ts");
        const scene = new (globalThis as any).Laya.Sprite3D();
        const mgr = new NpcManager(scene, [
            { npcId: "postmaster", x: 0, z: 0, heading: 0 },
            { npcId: "smith", x: 50, z: 0, heading: 0 },
        ]);
        const layer = new (globalThis as any).Laya.Sprite();
        const cam = { behind: false, worldToViewportPoint(p: any, out: any) { out.x = p.x * 10; out.y = 300 - p.y * 10; out.w = cam.behind ? -1 : 5; } };
        mgr.attachLabels(cam as any, layer);
        assert.equal(layer.children.length, 2, "每个 NPC 一个标签");
        mgr.refreshMarks({ npcMark: id => (id === "postmaster" ? "main" : id === "smith" ? "area" : null) });
        const before = made();
        mgr.update(0.016, { x: 10, z: 0 });
        assert.equal(made(), before, "update 不新建节点");
        const [a, b] = layer.children;
        const vis = (s: any) => s.children.map((c: any) => c.visible);
        assert.equal(a.visible, true);
        assert.deepEqual(vis(a), [true, true], "驿丞 10 米：名字 + 感叹号");
        assert.deepEqual(a.children.map((c: any) => c.text), ["驿丞", "!"]);
        assert.equal(a.children[1].color, "#ffc83a", "主线金色");
        assert.equal(b.visible, true);
        assert.deepEqual(vis(b), [false, true], "铁匠 40 米：只有感叹号");
        assert.equal(b.children[1].color, "#d9dee8", "区域故事银色");
        assert.equal(a.x, 0, "投影的 x");
        assert.ok(a.y < 300, "投影点在地面以上（头顶）");
        assert.equal(mgr.npcs[0].mark, "main");
        // 没有标记、离得远：整个隐藏
        mgr.refreshMarks({ npcMark: () => null });
        mgr.update(0.016, { x: 10, z: 0 });
        assert.deepEqual(vis(a), [true, false]);
        assert.equal(b.visible, false);
        cam.behind = true;
        mgr.update(0.016, { x: 10, z: 0 });
        assert.equal(a.visible, false, "在镜头背后：隐藏");
        mgr.destroy();
        assert.equal(a.destroyed && b.destroyed, true);
    });
});

/** 假的 Laya：2D Sprite/Text，加上 Npc 模型用到的 3D 类（只记属性） */
async function withLaya3D(fn: (stage: any, made: () => number) => Promise<void>) {
    const g = globalThis as any, old = g.Laya;
    let count = 0;
    class Node {
        children: any[] = []; visible = true; destroyed = false; x = 0; y = 0;
        constructor() { count++; }
        addChild(c: any) { this.children.push(c); return c; }
        pos(x: number, y: number) { this.x = x; this.y = y; }
        pivot() { }
        destroy() { this.destroyed = true; for (const c of this.children) c.destroy(); }
    }
    class Text extends Node {
        text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; mouseEnabled = true;
        get textWidth() { return this.text.length * this.fontSize; }
        get textHeight() { return this.fontSize; }
    }
    class Vec { x = 0; y = 0; z = 0; w = 0; constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } }
    class Sprite3D extends Node { transform = { position: null as any, localPosition: null as any, localScale: null as any, localRotationEulerY: 0 }; }
    class MeshSprite3D extends Sprite3D { meshRenderer = { sharedMaterial: null as any }; }
    g.Laya = {
        Sprite: class extends Node { mouseEnabled = true; }, Text, Vector3: Vec, Vector4: Vec, Color: Vec, Sprite3D, MeshSprite3D,
        BlinnPhongMaterial: class { albedoColor: any; specularColor: any; lock = false; },
        PrimitiveMesh: { createCylinder: () => ({}), createSphere: () => ({}) },
    };
    try { await fn(null, () => count); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

// ───────── 杀光的刷怪点不再指；guide 优先（main1"赶走狼群"打完一群后不知道去哪） ─────────

test("QuestGuide：kill.kind 跳过已经杀光的刷怪点，指向下一个还有怪的；全清空时退回最近的", () => {
    const table: QuestTable = { m: q("m", "main", [{ text: "", goal: { type: "kill", kind: "wolf", count: 6 } }]) };
    const f = fakeSource(table);
    f.set("m", "active", 0);
    const cleared = new Set<string>();
    const g = new QuestGuide({ ...WORLD, quests: f.src, table, dialogs: {}, npcDefs: {}, spawnCleared: id => cleared.has(id) });
    g.refresh(0, 0);
    assert.deepEqual([g.targets[0].x, g.targets[0].z], [90, 40], "最近的 den");
    cleared.add("den");
    g.refresh(0, 0);
    assert.deepEqual([g.targets[0].x, g.targets[0].z], [-170, 270], "den 杀光了，指向 muge");
    cleared.add("muge");
    g.refresh(0, 0);
    assert.deepEqual([g.targets[0].x, g.targets[0].z], [90, 40], "都杀光了：最近的（等复活）");
});

test("QuestGuide：kill.guide 列的刷怪点优先（即使别的同种刷怪点更近）；guide 里的都杀光后按种类找", () => {
    const table: QuestTable = { m: q("m", "main", [{ text: "", goal: { type: "kill", kind: "wolf", count: 6, guide: ["muge"] } }]) };
    const f = fakeSource(table);
    f.set("m", "active", 0);
    const cleared = new Set<string>();
    const g = new QuestGuide({ ...WORLD, quests: f.src, table, dialogs: {}, npcDefs: {}, spawnCleared: id => cleared.has(id) });
    g.refresh(0, 0);
    assert.deepEqual([g.targets[0].x, g.targets[0].z], [-170, 270], "den 更近，但 guide 指定 muge");
    cleared.add("muge");
    g.refresh(0, 0);
    assert.deepEqual([g.targets[0].x, g.targets[0].z], [90, 40]);
});

test("main1 赶走狼群：guide 指向牧歌坪两群狼，两群合计够 6 只，刷怪点在场景里", () => {
    const goal = QUESTS.main1.steps[3].goal as { type: string; kind: string; count: number; guide: string[] };
    assert.deepEqual(goal.guide, ["muge_wolves_a", "muge_wolves_b"]);
    const spawns = parseLevel(readFileSync(SCENE_FILE, "utf8")).spawns;
    let n = 0;
    for (const id of goal.guide) {
        const s = spawns.find(x => x.id === id);
        assert.ok(s && s.kind === goal.kind, id);
        n += s!.count;
    }
    assert.ok(n >= goal.count, `两群共 ${n} 只`);
});
