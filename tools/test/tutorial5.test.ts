/**
 * 任务 5.16 的单元测试：阶段 5 的新手引导补项。
 * 数值断言全部用字面量（设计 21 §4、05 §5.4、04 §2.2、04 §3.3、04 §4），不从被测模块取期望值。
 * 旧提示（3.10、4.2、4.4、4.11）由 tutorial.test.ts 覆盖，这里不重复，也不改它们的行为。
 */
import { test, assert } from "./run.ts";
import { TutorialManager, TutorialOptions, TutorialShow } from "../../src/game/quest/Tutorial.ts";
import { TUTORIALS, TUTORIALS_5, tutorialDef, reactionText, abilityDemoText } from "../../src/data/Tutorial.ts";
import { events } from "../../src/core/GameEvents.ts";

// ───────── 测试台 ─────────

interface Rig {
    t: TutorialManager;
    shown: TutorialShow[];
    pos: { x: number; z: number };
    st: { points: number; ult: boolean; runes: number };
    run(sec: number): void;
}

function rig(extra: Partial<TutorialOptions> = {}, touch = false): Rig {
    const pos = { x: 35, z: 53 };
    const st = { points: 0, ult: false, runes: 0 };
    const r: Rig = {
        t: null!, shown: [], pos, st,
        run(sec: number) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) r.t.update(1 / 60); },
    };
    const t = new TutorialManager({
        pos, touch, level: () => 1,
        talentPoints: () => st.points,
        ultimateFull: () => st.ult,
        runeCount: () => st.runes,
        noDebug: true,
        ...extra,
    });
    t.onShow = s => r.shown.push({ ...s });
    r.t = t;
    return r;
}

/** 新存档、开场镜头放完（3 秒内不检查） */
function started(extra: Partial<TutorialOptions> = {}, touch = false): Rig {
    const r = rig(extra, touch);
    r.t.deserialize(undefined);
    r.run(3.1);
    r.shown.length = 0;
    return r;
}

const ids = (r: Rig) => r.shown.map(s => s.id);

/** 存档 → 新的管理器读档 → 同样的条件再来一次，不应再出 */
function reload(r: Rig): Rig {
    const save = JSON.parse(JSON.stringify(r.t.serialize()));
    const n = rig();
    Object.assign(n.st, r.st);
    n.t.deserialize(save);
    return n;
}

// ───────── 表 ─────────

test("5.16 提示表：11 条，id 不和旧表重复，旧表最后一项仍是 weather", () => {
    const list = TUTORIALS_5.map(d => d.id);
    assert.equal(list.length, 11);
    assert.equal(new Set(list).size, list.length);
    assert.deepEqual(list, ["swim", "climb", "glide", "spirit", "iceArrow", "thunderArrow",
        "reaction", "talent", "ultimate", "rune", "runeEquip"]);
    for (const id of list) assert.equal(TUTORIALS.some(d => d.id === id), false, `${id} 和旧表重复`);
    assert.equal(TUTORIALS[TUTORIALS.length - 1].id, "weather");
    for (const d of TUTORIALS_5) if (d.level === "op") assert.ok(d.action, `${d.id}：操作提示要有消失的操作`);
});

test("5.16 文字：反应说明和能力演示横幅按设计原文，未知的不出", () => {
    assert.equal(reactionText("melt", "融化"), "融化：本次伤害翻倍");
    assert.equal(reactionText("firestorm", "火旋"), "火旋：火借风势卷成旋风，一路烧过去");
    assert.equal(reactionText("detonate", "爆燃"), "爆燃：炸开一大片");
    assert.equal(reactionText("shatter", "碎冰"), "碎冰：冰块碎开，再补一次伤害");
    assert.equal(reactionText("frostwind", "霜风"), "霜风：寒风刮过，周围的敌人都慢了下来");
    assert.equal(reactionText("thundercloud", "雷云"), "雷云：头顶聚起雷云，不停落雷");
    assert.equal(reactionText("nope", ""), null, "没有名字不出");
    assert.equal(abilityDemoText("climb"), "获得 · 攀爬：对着陡坡按住前进就能爬上去");
    assert.equal(abilityDemoText("swim"), "获得 · 游泳：游进深水会消耗灵息，见底就会溺水");
    assert.equal(abilityDemoText("wind"), null);
    assert.equal(abilityDemoText("fire"), null);
    assert.equal(abilityDemoText("nope"), null);
});

test("5.16 按键文字：电脑按键、手机按钮，和 data/Input 的键位一致", () => {
    assert.ok(tutorialDef("spirit")!.pc.includes("按 V"), tutorialDef("spirit")!.pc);
    assert.ok(tutorialDef("ultimate")!.pc.includes("按 R"), tutorialDef("ultimate")!.pc);
    assert.ok(tutorialDef("talent")!.pc.includes("按 T"), tutorialDef("talent")!.pc);
    assert.ok(tutorialDef("rune")!.pc.includes("按 U"), tutorialDef("rune")!.pc);
    assert.ok(tutorialDef("iceArrow")!.pc.includes("按 Q"), tutorialDef("iceArrow")!.pc);
    assert.ok(tutorialDef("glide")!.pc.includes("空格"), tutorialDef("glide")!.pc);
    assert.equal(tutorialDef("glide")!.button, "dodge");
    assert.equal(tutorialDef("iceArrow")!.button, "element");
    assert.equal(tutorialDef("thunderArrow")!.button, "element");
    // 灵视键、大招键还没进触屏按钮表（5.17 只加在 FGUI），所以不高亮
    // 5.17 把灵视键、大招键加进了触屏按钮表，手机上高亮对应按钮
    assert.equal(tutorialDef("spirit")!.button, "spirit");
    assert.equal(tutorialDef("ultimate")!.button, "ultimate");
});

// ───────── 获得能力 ─────────

test("游泳：获得游泳出一次操作提示和演示横幅；风箭不出；读档不重复", () => {
    const r = started();
    events.emit("abilityGained", { ability: "wind" });
    r.run(0.5);
    assert.deepEqual(ids(r), [], "风箭不在 5.16 的范围内");
    events.emit("abilityGained", { ability: "swim" });
    r.run(0.5);
    assert.deepEqual(ids(r), ["demo:swim", "swim"]);
    assert.equal(r.shown[0].level, "major", "演示横幅是重大横幅");
    assert.equal(r.shown[0].text, "获得 · 游泳：游进深水会消耗灵息，见底就会溺水");
    assert.equal(r.shown[1].level, "op");
    assert.ok(r.shown[1].text.includes("灵息"), r.shown[1].text);
    events.emit("abilityGained", { ability: "swim" });
    r.run(0.5);
    assert.equal(r.shown.length, 2, "只出一次");
    const n = reload(r);
    events.emit("abilityGained", { ability: "swim" });
    n.run(0.5);
    assert.deepEqual(ids(n), [], "读档后不再出");
});

test("攀爬、滑翔、灵视：各出一次，能力对得上才出", () => {
    const r = started();
    events.emit("abilityGained", { ability: "climb" });
    r.run(0.5);
    assert.deepEqual(ids(r), ["demo:climb", "climb"]);
    assert.ok(r.shown[1].text.includes("陡坡"), r.shown[1].text);
    events.emit("abilityGained", { ability: "glide" });
    r.run(0.5);
    assert.ok(ids(r).includes("glide"));
    assert.ok(r.shown[r.shown.length - 1].text.includes("6 米"), "滑翔提示带离地高度");
    events.emit("abilityGained", { ability: "spiritSight" });
    r.run(0.5);
    assert.ok(ids(r).includes("spirit"));
    const spirit = r.shown.find(s => s.id === "spirit")!;
    assert.equal(spirit.action, "spiritSight", "按 V 后消失");
});

test("冰箭、雷箭：获得时出操作提示，手机高亮元素键；读档不重复", () => {
    const r = started({}, true);
    events.emit("abilityGained", { ability: "ice" });
    r.run(0.5);
    const ice = r.shown.find(s => s.id === "iceArrow")!;
    assert.ok(ice, "出冰箭提示");
    assert.equal(ice.button, "element");
    assert.ok(ice.text.includes("元素键"), ice.text);
    events.emit("abilityGained", { ability: "thunder" });
    r.run(0.5);
    assert.ok(ids(r).includes("thunderArrow"));
    const n = reload(r);
    events.emit("abilityGained", { ability: "ice" });
    events.emit("abilityGained", { ability: "thunder" });
    n.run(0.5);
    assert.deepEqual(ids(n), []);
});

test("获得能力演示：6 项能力各出一条横幅，文字是设计 05 §5.4 的格式；耐热不出", () => {
    const r = started();
    for (const a of ["swim", "climb", "glide", "spiritSight", "ice", "thunder"]) {
        events.emit("abilityGained", { ability: a });
        r.run(0.5);
    }
    const demos = r.shown.filter(s => s.id.indexOf("demo:") === 0);
    assert.equal(demos.length, 6);
    for (const s of demos) {
        assert.equal(s.level, "major");
        assert.ok(s.text.indexOf("获得 · ") === 0, s.text);
    }
    events.emit("abilityGained", { ability: "heatResist" });
    r.run(0.5);
    assert.equal(r.shown.filter(s => s.id.indexOf("demo:") === 0).length, 6, "阶段 6 的能力不出演示");
});

// ───────── 元素反应 ─────────

test("第一次元素反应：出事件卡片，文字是反应名加一句话；第二次不再出；读档不重复", () => {
    const r = started();
    events.emit("reaction", { kind: "melt", pos: { x: 0, z: 0 }, dmg: 10, elements: ["fire", "ice"] });
    r.run(0.5);
    assert.deepEqual(ids(r), ["reaction"]);
    assert.equal(r.shown[0].level, "event");
    assert.equal(r.shown[0].text, "融化：本次伤害翻倍");
    events.emit("reaction", { kind: "detonate", pos: { x: 0, z: 0 }, dmg: 10, elements: ["fire", "thunder"] });
    r.run(0.5);
    assert.equal(r.shown.length, 1, "只出第一次");
    const n = reload(r);
    events.emit("reaction", { kind: "melt", pos: { x: 0, z: 0 }, dmg: 10, elements: ["fire", "ice"] });
    n.run(0.5);
    assert.deepEqual(ids(n), []);
});

test("元素反应：6 种反应的文字都能取到名字", () => {
    const kinds = ["melt", "firestorm", "detonate", "shatter", "frostwind", "thundercloud"];
    for (const kind of kinds) {
        const r = started();
        events.emit("reaction", { kind, pos: { x: 0, z: 0 }, dmg: 1, elements: ["fire", "ice"] });
        r.run(0.5);
        assert.equal(ids(r).join(","), "reaction", kind);
        assert.ok(r.shown[0].text.indexOf("：") >= 0, `${kind} 的文字要带说明：${r.shown[0].text}`);
    }
});

// ───────── 天赋点、大招、符文 ─────────

test("天赋点：第一次从 0 变大时出一次；读档后本来就有的不出", () => {
    const r = started();
    r.run(0.5);
    assert.deepEqual(ids(r), [], "0 点不出");
    r.st.points = 1;
    r.run(0.5);
    assert.deepEqual(ids(r), ["talent"]);
    assert.ok(r.shown[0].text.indexOf("按 T") >= 0, r.shown[0].text);
    assert.equal(r.shown[0].action, "talent");
    r.st.points = 3;
    r.run(0.5);
    assert.equal(r.shown.length, 1, "点数再增加不出");
    const n = reload(r);
    n.st.points = 3;
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("大招能量满：第一次满出一次；没满不出；用掉再满不再出；读档不重复", () => {
    const r = started();
    r.run(0.5);
    assert.deepEqual(ids(r), []);
    r.st.ult = true;
    r.run(0.5);
    assert.deepEqual(ids(r), ["ultimate"]);
    assert.ok(r.shown[0].text.indexOf("按 R") >= 0, r.shown[0].text);
    assert.equal(r.shown[0].action, "ultimate");
    r.st.ult = false;
    r.run(0.5);
    r.st.ult = true;
    r.run(0.5);
    assert.equal(r.shown.length, 1, "用掉再满也不再出");
    const n = reload(r);
    n.st.ult = true;
    n.run(0.5);
    assert.deepEqual(ids(n), []);
});

test("大招：槽没开时查询返回 false 就不出（10 级前能量满了也放不出）", () => {
    const r = started();
    r.st.ult = false;
    r.run(1);
    assert.deepEqual(ids(r), []);
    assert.equal(r.t.has("ultimate"), false, "没触发不记为已触发");
});

test("符文：第一次持有出一次，第一次装备出一次；卸下不算；读档不重复", () => {
    const r = started();
    r.run(0.5);
    assert.deepEqual(ids(r), []);
    r.st.runes = 1;
    r.run(0.5);
    assert.deepEqual(ids(r), ["rune"]);
    assert.ok(r.shown[0].text.indexOf("按 U") >= 0, r.shown[0].text);
    events.emit("runeEquipped", { skillId: "scatter", runeId: null });
    r.run(0.5);
    assert.equal(r.shown.length, 1, "卸下不出");
    events.emit("runeEquipped", { skillId: "scatter", runeId: "rune_a" });
    r.run(0.5);
    assert.deepEqual(ids(r), ["rune", "runeEquip"]);
    events.emit("runeEquipped", { skillId: "rain", runeId: "rune_b" });
    r.run(0.5);
    assert.equal(r.shown.length, 2, "只出第一次装备");
    const n = reload(r);
    n.st.runes = 5;
    events.emit("runeEquipped", { skillId: "scatter", runeId: "rune_a" });
    n.run(0.5);
    assert.deepEqual(ids(n), []);
});

// ───────── 存档、关闭、不改旧行为 ─────────

test("5.16 存档：演示横幅的 id 也进 done，排序；旧存档没有这些 id 时照常出", () => {
    const r = started();
    events.emit("abilityGained", { ability: "glide" });
    r.st.points = 2;
    r.run(0.5);
    const save = r.t.serialize();
    assert.ok(save.done.indexOf("glide") >= 0);
    assert.ok(save.done.indexOf("demo:glide") >= 0);
    assert.ok(save.done.indexOf("talent") >= 0);
    const sorted = save.done.slice().sort();
    assert.deepEqual(save.done, sorted);
    // 旧存档（3.10 的格式，没有 5.16 的 id）：新提示照常出
    const old = rig();
    old.t.deserialize({ v: 1, done: ["intro", "move", "attack"] });
    old.st.ult = true;
    events.emit("abilityGained", { ability: "swim" });
    old.run(0.5);
    assert.ok(ids(old).indexOf("swim") >= 0, "旧存档补出新提示");
    assert.ok(ids(old).indexOf("ultimate") >= 0);
});

test("关闭操作提示：5.16 的提示也不出、不记为已触发；打开后照常出", () => {
    const r = started();
    r.t.enabled = false;
    events.emit("abilityGained", { ability: "climb" });
    r.st.ult = true;
    r.run(0.5);
    assert.deepEqual(ids(r), []);
    assert.equal(r.t.has("climb"), false);
    r.t.enabled = true;
    events.emit("abilityGained", { ability: "climb" });
    r.run(0.5);
    assert.ok(ids(r).indexOf("climb") >= 0);
});

test("5.16 的提示不改变旧提示的行为：狼进入 20 米仍出普攻", () => {
    const monsters = [{ kind: "wolf", elite: false, dead: false, pos: { x: 40, z: 53 } }];
    const n = rig({ monsters });
    n.t.deserialize(undefined);
    n.run(3.1);
    n.shown.length = 0;
    n.run(0.5);
    assert.ok(ids(n).indexOf("attack") >= 0, "旧的普攻提示照常出");
});

test("5.16：每条新提示都有测试覆盖到", () => {
    const covered = ["swim", "climb", "glide", "spirit", "iceArrow", "thunderArrow",
        "reaction", "talent", "ultimate", "rune", "runeEquip"];
    for (const id of covered) assert.ok(TUTORIALS_5.some(d => d.id === id), id);
    // 演示横幅不在表里（和操作提示同一次获得，表里一条触发只能出一条），按能力 id 覆盖
    for (const a of ["swim", "climb", "glide", "spiritSight", "ice", "thunder"]) {
        assert.ok(abilityDemoText(a), a);
    }
});

test("5.16 事件：destroy 后不再响应事件", () => {
    const r = rig();
    r.t.deserialize(undefined);
    r.run(3.1);
    r.shown.length = 0;
    r.t.destroy();
    events.emit("abilityGained", { ability: "swim" });
    events.emit("reaction", { kind: "melt", pos: { x: 0, z: 0 }, dmg: 1, elements: ["fire", "ice"] });
    events.emit("runeEquipped", { skillId: "scatter", runeId: "rune_a" });
    r.run(1);
    assert.deepEqual(ids(r), [], "destroy 后事件不再触发提示");
});
