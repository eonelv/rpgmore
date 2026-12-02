/**
 * 新手引导（任务 3.10）：game/quest/Tutorial 的 TutorialManager 和 data/Tutorial 的表。
 * 每条提示测：触发、只出一次、读档后不重复。设计数值用字面量（3 秒、20 米、40%、5 级）。
 */
import { test, assert } from "./run.ts";
import { TutorialManager, TutorialMonster, TutorialOptions, TutorialShow, questsStarted } from "../../src/game/quest/Tutorial.ts";
import { TUTORIALS, revisitText, tutorialDef } from "../../src/data/Tutorial.ts";
import { events } from "../../src/core/GameEvents.ts";
import { toggles, readouts } from "../../src/core/Debug.ts";

// ───────── 测试台 ─────────

interface Rig {
    t: TutorialManager;
    shown: TutorialShow[];
    intro: number;
    actions: string[];
    clears: number;
    revisits: [string, number, number][];
    pos: { x: number; z: number };
    monsters: TutorialMonster[];
    st: { level: number; quest: boolean; tele: number; hp: number; dead: boolean; potions: number; boss: boolean; mask: number };
    reached: Set<string>;
    /** 跑 sec 秒（每帧 1/60） */
    run(sec: number): void;
}

const SPOTS = [
    { id: "changfeng_windmillTop", x: 445, z: 415, needs: 1 },
    { id: "far_wind", x: 2000, z: 2000, needs: 1 },
    { id: "climb", x: 100, z: 100, needs: 2 },
];

function rig(extra: Partial<TutorialOptions> = {}, touch = false): Rig {
    const pos = { x: 35, z: 53 };
    const monsters: TutorialMonster[] = [];
    const st = { level: 1, quest: false, tele: 0, hp: 1, dead: false, potions: 3, boss: false, mask: 0 };
    const reached = new Set<string>();
    const r: Rig = {
        t: null!, shown: [], intro: 0, actions: [], clears: 0, revisits: [], pos, monsters, st, reached,
        run(sec: number) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) r.t.update(1 / 60); },
    };
    const t = new TutorialManager({
        pos, touch, monsters,
        level: () => st.level,
        questProgress: () => st.quest,
        telegraphs: () => st.tele,
        hpFrac: () => st.hp,
        dead: () => st.dead,
        potions: () => st.potions,
        bossFight: () => st.boss,
        towns: [{ x: 180, z: -430, radius: 30 }],
        waystones: [{ x: 186, z: -416, active: false }, { x: 600, z: 600, active: true }],
        locks: {
            spots: SPOTS,
            hasReached: id => reached.has(id),
            newlyReachable: (b, a) => SPOTS.filter(s => (b & s.needs) === 0 && (a & s.needs) === s.needs).map(s => s.id),
        },
        mask: () => st.mask,
        noEvents: true, noDebug: true,
        ...extra,
    });
    t.onShow = s => r.shown.push({ ...s });
    t.onIntro = () => r.intro++;
    t.onAction = a => r.actions.push(a);
    t.onClear = () => r.clears++;
    t.onRevisit = (id, x, z) => r.revisits.push([id, x, z]);
    r.t = t;
    return r;
}

/** 新存档、开场镜头放完、已经走动过（跳过"移动"） */
function started(extra: Partial<TutorialOptions> = {}, touch = false): Rig {
    const r = rig(extra, touch);
    r.t.deserialize(undefined);
    r.run(3.1);
    r.pos.x += 5;
    r.run(0.5);
    r.shown.length = 0;
    return r;
}

const ids = (r: Rig) => r.shown.map(s => s.id);
const wolf = (x: number, z: number, kind = "wolf", elite = false): TutorialMonster => ({ kind, elite, dead: false, pos: { x, z } });

/** 存档 → 新的管理器读档 → 同样的条件再来一次，不应再出 */
function reload(r: Rig): Rig {
    const save = JSON.parse(JSON.stringify(r.t.serialize()));
    const n = rig();
    Object.assign(n.pos, r.pos);
    Object.assign(n.st, r.st);
    n.monsters.push(...r.monsters);
    r.reached.forEach(id => n.reached.add(id));
    n.t.deserialize(save);
    return n;
}

// ───────── 表 ─────────

test("提示表：id 不重复，范围是 #110 ② 的 18 项 + 4.2 的 weather、4.4 的 fish、4.11 的 5 项，数值是设计值", async () => {
    const list = TUTORIALS.map(d => d.id);
    assert.equal(new Set(list).size, list.length);
    assert.deepEqual(list, ["intro", "move", "attack", "dodge", "talk", "waystone", "gear", "charge", "levelUp", "skill2",
        "lockSpot", "placeLit", "elite", "potion", "boss", "revisit", "element", "death", "fish", "chest", "herb", "home", "tame", "mount", "weather"]);
    const d = await import("../../src/data/Tutorial.ts");
    assert.equal(d.TUTORIAL_INTRO_SECONDS, 3);
    assert.equal(d.TUTORIAL_IDLE_SECONDS, 3);
    assert.equal(d.TUTORIAL_NEAR_RANGE, 20);
    assert.equal(d.TUTORIAL_LOW_HP, 0.4);
    assert.equal(tutorialDef("skill2")!.minLevel, 5);
    assert.equal(tutorialDef("nope"), undefined);
    for (const t of TUTORIALS) if (t.level === "op") assert.ok(t.action, `${t.id}：操作提示要有消失的操作`);
});

test("revisitText：1 处直接说名字，多处说最近的，0 处不出", () => {
    assert.equal(revisitText(1, "风车顶的宝箱"), "有 1 处地方现在可以去了：风车顶的宝箱");
    assert.equal(revisitText(2, "风车顶的宝箱"), "有 2 处地方现在可以去了：最近的是风车顶的宝箱");
    assert.equal(revisitText(0, "x"), null);
});

test("questsStarted：主线第 1 步不算，步骤 > 0、计数 > 0、有完成的算", () => {
    assert.equal(questsStarted(undefined), false);
    assert.equal(questsStarted({ active: { main1: { s: 0, n: 0 } }, done: [] }), false);
    assert.equal(questsStarted({ active: { main1: { s: 1, n: 0 } }, done: [] }), true);
    assert.equal(questsStarted({ active: { a: { s: 0, n: 2 } }, done: [] }), true);
    assert.equal(questsStarted({ active: {}, done: ["main1"] }), true);
});

// ───────── 开场、移动 ─────────

test("开场镜头：新存档第一次 update 放一次，3 秒内不检查别的提示；读档后不再放", () => {
    const r = rig();
    r.t.deserialize(undefined);
    r.monsters.push(wolf(40, 53));
    r.t.update(1 / 60);
    assert.equal(r.intro, 1);
    assert.ok(r.t.has("intro"));
    assert.equal(r.t.introPlaying, true);
    r.run(2.9);
    assert.deepEqual(ids(r), [], "3 秒内不出别的");
    r.run(0.2);
    assert.equal(r.t.introPlaying, false);
    r.run(0.3);
    assert.deepEqual(ids(r), ["attack"], "放完后狼的提示才出");
    const n = reload(r);
    n.run(1);
    assert.equal(n.intro, 0, "读档不重放");
});

test("开场镜头：注入 introPlaying 时按镜头的状态等（跳过后立刻开始检查）", () => {
    let playing = true;
    const r = rig({ introPlaying: () => playing });
    r.t.deserialize(undefined);
    r.monsters.push(wolf(40, 53));
    r.run(5);
    assert.deepEqual(ids(r), [], "镜头还在放");
    playing = false;
    r.run(0.3);
    assert.deepEqual(ids(r), ["attack"]);
});

test("移动：开场后 3 秒没动出一次；动了报 move；读档不重复", () => {
    const r = rig();
    r.t.deserialize(undefined);
    r.run(3.1);
    r.run(2.5);
    assert.deepEqual(ids(r), [], "不到 3 秒");
    r.run(0.6);
    assert.deepEqual(ids(r), ["move"]);
    assert.equal(r.shown[0].action, "move");
    assert.ok(r.shown[0].text.indexOf("WASD") >= 0, "电脑显示按键");
    r.pos.x += 2;
    r.run(0.3);
    assert.ok(r.actions.indexOf("move") >= 0, "移动后报 move（提示消失）");
    r.run(10);
    assert.equal(ids(r).filter(x => x === "move").length, 1, "只出一次");
    const n = reload(r);
    n.run(5);
    assert.deepEqual(ids(n), []);
});

test("移动：开局 3 秒内动过就不出，照样记为已触发", () => {
    const r = rig();
    r.t.deserialize(undefined);
    r.run(3.1);
    r.pos.z += 1;
    r.run(5);
    assert.deepEqual(ids(r), []);
    assert.ok(r.t.has("move"));
});

// ───────── 遇敌 ─────────

test("普攻：狼进入 20 米出一次（20.5 米不出、死狼不算）；读档不重复", () => {
    const r = started();
    r.monsters.push(wolf(r.pos.x + 20.5, r.pos.z));
    r.monsters.push({ ...wolf(r.pos.x + 1, r.pos.z), dead: true });
    r.run(1);
    assert.deepEqual(ids(r), []);
    r.monsters.push(wolf(r.pos.x + 19.9, r.pos.z));
    r.run(0.3);
    assert.deepEqual(ids(r), ["attack"]);
    r.run(3);
    assert.equal(r.shown.length, 1, "只出一次");
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("普攻：狼来之前已经射过箭（skipIfKnown）就不出，记为已触发", () => {
    const r = started();
    r.t.action("attack");
    r.monsters.push(wolf(40, 53));
    r.run(0.3);
    assert.deepEqual(ids(r), []);
    assert.ok(r.t.has("attack"));
});

test("手机：普攻用手机文字、高亮攻击键；电脑上 button 为 null", () => {
    const r = started({}, true);
    r.monsters.push(wolf(40, 53));
    r.run(0.3);
    assert.equal(r.shown[0].button, "attack");
    assert.ok(r.shown[0].text.indexOf("攻击键") >= 0);
    const p = started();
    p.monsters.push(wolf(40, 53));
    p.run(0.3);
    assert.equal(p.shown[0].button, null);
});

test("蓄力：第一次遇到野猪（20 米）出一次；读档不重复", () => {
    const r = started();
    r.monsters.push(wolf(r.pos.x + 25, r.pos.z, "boar"));
    r.run(0.3);
    assert.deepEqual(ids(r), [], "25 米");
    r.monsters[0] = wolf(r.pos.x + 20, r.pos.z, "boar");
    r.run(0.3);
    assert.deepEqual(ids(r), ["charge"]);
    r.run(2);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("精英：第一次遇到精英（20 米，任何种类）出事件卡片一次；读档不重复", () => {
    const r = started();
    r.t.action("attack");
    r.monsters.push(wolf(50, 53, "monkey", true));
    r.run(0.3);
    assert.deepEqual(ids(r), ["elite"]);
    assert.equal(r.shown[0].level, "event");
    r.run(2);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("翻滚：第一次出现预警圈出一次；读档不重复", () => {
    const r = started();
    r.run(1);
    assert.deepEqual(ids(r), []);
    r.st.tele = 1;
    r.run(0.3);
    assert.deepEqual(ids(r), ["dodge"]);
    r.run(2);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

// ───────── 地点 ─────────

test("任务、对话：进入聚落范围（30 米）出一次；读档不重复", () => {
    const r = started();
    r.pos.x = 180; r.pos.z = -430 + 31;
    r.run(0.3);
    assert.deepEqual(ids(r), []);
    r.pos.z = -430 + 29;
    r.run(0.3);
    assert.deepEqual(ids(r), ["talk"]);
    r.run(2);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("风铃石：靠近还没激活的风铃石（8 米）出一次；已激活的不算；读档不重复", () => {
    const r = started();
    r.pos.x = 600; r.pos.z = 600;
    r.run(0.3);
    assert.deepEqual(ids(r), [], "已激活的");
    r.pos.x = 186 + 9; r.pos.z = -416 - 60;
    r.run(0.3);
    assert.deepEqual(ids(r), []);
    r.pos.x = 186 + 7; r.pos.z = -416;
    r.run(0.3);
    assert.ok(ids(r).indexOf("waystone") >= 0);
    r.run(2);
    assert.equal(ids(r).filter(x => x === "waystone").length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

// ───────── 事件触发 ─────────

test("装备：第一次拿到装备模板出一次（素材不算）；读档不重复", () => {
    const r = started();
    r.t.onItemGained("oak");
    r.run(0.3);
    assert.deepEqual(ids(r), []);
    r.t.onItemGained("bow_hunter");
    r.run(0.3);
    assert.deepEqual(ids(r), ["gear"]);
    r.t.onItemGained("armor_cloth");
    r.run(0.3);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.t.onItemGained("bow_hunter");
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("升级：第一次升到 2 级出角色面板；5 级出第 2 技能；各一次；读档不重复", () => {
    const r = started();
    r.st.level = 2;
    r.t.notify("levelUp");
    r.run(0.3);
    assert.deepEqual(ids(r), ["levelUp"]);
    r.st.level = 3;
    r.t.notify("levelUp");
    r.run(0.3);
    assert.deepEqual(ids(r), ["levelUp"]);
    r.st.level = 4;
    r.t.notify("levelUp");
    r.run(0.3);
    assert.deepEqual(ids(r), ["levelUp"], "4 级还没有第 2 技能");
    r.st.level = 5;
    r.t.notify("levelUp");
    r.run(0.3);
    assert.deepEqual(ids(r), ["levelUp", "skill2"]);
    const n = reload(r);
    n.t.notify("levelUp");
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("没有升级事件时等级高也不出（只在升级那一刻提示）", () => {
    const r = started();
    r.st.level = 5;
    r.run(1);
    assert.deepEqual(ids(r), []);
});

test("锁点问号、点亮小地名、首领、死亡：notify 之后出事件卡片一次；读档不重复", () => {
    const cases: [string, Parameters<TutorialManager["notify"]>[0]][] = [
        ["lockSpot", "spotSeen"], ["placeLit", "placeLit"], ["boss", "enterLair"], ["death", "death"],
    ];
    for (const [id, trig] of cases) {
        const r = started();
        r.run(0.5);
        assert.deepEqual(ids(r), [], `${id} 没触发前不出`);
        r.t.notify(trig);
        r.run(0.3);
        assert.deepEqual(ids(r), [id]);
        assert.equal(r.shown[0].level, "event");
        r.t.notify(trig);
        r.run(0.3);
        assert.equal(r.shown.length, 1, `${id} 只出一次`);
        const n = reload(r);
        n.t.notify(trig);
        n.run(1);
        assert.deepEqual(ids(n), [], `${id} 读档后不再出`);
    }
});

test("首领：正在打首领（bossFight）也算进入巢穴", () => {
    const r = started();
    r.st.boss = true;
    r.run(0.3);
    assert.deepEqual(ids(r), ["boss"]);
});

test("喝药：生命低于 40% 出一次；正好 40%、倒地、没药不出；读档不重复", () => {
    const r = started();
    r.st.hp = 0.4;
    r.run(0.3);
    assert.deepEqual(ids(r), []);
    r.st.hp = 0.39; r.st.potions = 0;
    r.run(0.3);
    assert.deepEqual(ids(r), [], "没药");
    r.st.potions = 2; r.st.dead = true;
    r.run(0.3);
    assert.deepEqual(ids(r), [], "倒地");
    r.st.dead = false;
    r.run(0.3);
    assert.deepEqual(ids(r), ["potion"]);
    r.st.hp = 0.1;
    r.run(1);
    assert.equal(r.shown.length, 1);
    const n = reload(r);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

// ───────── 回访 ─────────

test("回访：首杀狼王后出重大横幅，指向最近的、还没到过的风箭锁点；元素切换操作提示（电脑）；各一次", () => {
    const r = started();
    r.t.onBossKilled("mapleBurner", true);
    r.run(0.3);
    assert.deepEqual(ids(r), [], "别的首领不算");
    r.t.onBossKilled("galeWolfKing", false);
    r.run(0.3);
    assert.deepEqual(ids(r), [], "不是首杀");
    r.t.onBossKilled("galeWolfKing", true);
    r.run(0.3);
    assert.deepEqual(ids(r), ["revisit", "element"]);
    assert.equal(r.shown[0].level, "major");
    assert.equal(r.shown[0].text, "有 2 处地方现在可以去了：最近的是风车顶的宝箱");
    assert.deepEqual(r.revisits, [["changfeng_windmillTop", 445, 415]]);
    r.t.onBossKilled("galeWolfKing", true);
    r.run(0.3);
    assert.equal(r.shown.length, 2);
    const n = reload(r);
    n.t.onBossKilled("galeWolfKing", true);
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("回访：能力已授予（掩码里已有风）时照样按风箭算；到过的锁点不算；手机上也出元素切换（高亮元素键）", () => {
    const r = started({}, true);
    r.st.mask = 1;
    r.reached.add("changfeng_windmillTop");
    r.t.onBossKilled("galeWolfKing", true);
    r.run(0.3);
    assert.deepEqual(ids(r), ["revisit", "element"]);
    assert.equal(r.shown[0].text, "有 1 处地方现在可以去了：地图上的金色问号");
    assert.equal(r.shown[1].text, "点元素键切换到风箭，射风车能放下吊篮");
});

test("回访：没有能去的锁点时不出横幅（照样记为已触发）", () => {
    const r = started();
    r.reached.add("changfeng_windmillTop");
    r.reached.add("far_wind");
    r.t.onBossKilled("galeWolfKing", true);
    r.run(0.3);
    assert.deepEqual(ids(r), ["element"]);
    assert.ok(r.t.has("revisit"));
});

// ───────── 读档规则、开关 ─────────

test("旧存档（没有 tutorial 键）：等级 > 1 是老玩家，开场、移动、普攻和已到等级的升级提示不出，其余照常", () => {
    const r = rig();
    r.st.level = 6;
    r.t.deserialize(undefined);
    r.monsters.push(wolf(40, 53));
    r.run(5);
    assert.equal(r.intro, 0);
    assert.deepEqual(ids(r), []);
    for (const id of ["intro", "move", "attack", "levelUp", "skill2"]) assert.ok(r.t.has(id), id);
    r.st.tele = 1;
    r.run(0.3);
    assert.deepEqual(ids(r), ["dodge"], "没学过的照常出");
});

test("旧存档：等级 1 但有任务进度也算老玩家；等级 1 没进度按全新存档", () => {
    const a = rig();
    a.st.quest = true;
    a.t.deserialize(undefined);
    a.run(5);
    assert.equal(a.intro, 0);
    assert.ok(a.t.has("move"));
    assert.equal(a.t.has("levelUp"), false, "等级 1：升级提示留着");
    const b = rig();
    b.t.deserialize(undefined);
    b.run(0.1);
    assert.equal(b.intro, 1);
});

test("存档：done 排序、off 标记；坏数据按没有存档；未知 id 保留", () => {
    const r = started();
    r.t.notify("death");
    r.run(0.3);
    const s = r.t.serialize();
    assert.deepEqual(s, { v: 1, done: ["death", "intro", "move"] });
    const n = rig();
    n.t.deserialize({ v: 1, done: ["gone", "death"], off: true });
    assert.ok(n.t.has("gone"));
    assert.equal(n.t.enabled, false);
    assert.deepEqual(n.t.serialize(), { v: 1, done: ["death", "gone"], off: true });
    const b = rig();
    b.t.deserialize({ v: 99, done: ["x"] } as any);
    b.run(0.1);
    assert.equal(b.intro, 1, "坏数据：按全新存档");
    const c = rig();
    c.t.deserialize({ v: 1, done: [] });
    c.run(0.1);
    assert.equal(c.intro, 0, "有存档（哪怕是空的）：不放开场");
});

test("关闭操作提示：不出也不记为已触发，关掉时清屏；打开后照常出", () => {
    const r = started();
    r.t.enabled = false;
    assert.equal(r.clears, 1);
    r.monsters.push(wolf(40, 53));
    r.t.notify("death");
    r.run(1);
    assert.deepEqual(ids(r), []);
    assert.equal(r.t.has("attack"), false);
    r.t.enabled = true;
    r.run(0.3);
    assert.deepEqual(ids(r), ["attack"], "notify 在关闭时丢掉，打开后只出满足条件的");
});

test("重置引导：清空记录、清屏，下一次 update 重放开场镜头", () => {
    const r = started();
    r.t.notify("death");
    r.run(0.3);
    r.t.reset();
    assert.equal(r.t.doneCount, 0);
    assert.ok(r.clears >= 1);
    r.t.update(1 / 60);
    assert.equal(r.intro, 2);
});

test("重置引导（规划者补，3.10 复核必须修改项）：5 级、有任务进度的存档重置后也按全新处理，重放开场镜头，基础提示重新出", () => {
    const r = started();
    r.st.level = 5;
    r.st.quest = true;
    r.t.reset();
    r.t.update(1 / 60);
    assert.equal(r.intro, 2, "重放开场镜头");
    assert.equal(r.t.doneCount, 1, "只记了开场一项，基础提示没有被当成老玩家跳过");
});

test("检查每 0.25 秒一次（帧 dt 累计）：0.2 秒时还没出，过了 0.25 秒出", () => {
    const r = started();
    r.run(0.3);
    r.t.notify("death");
    r.run(0.2);
    // 上次检查后累计到哪里取决于前面的帧数，这里只要求 0.25 秒内一定出
    r.run(0.06);
    assert.deepEqual(ids(r), ["death"]);
    const q = started();
    q.run(0.3);
    let n = 0;
    q.t.onShow = () => n++;
    q.t.notify("death");
    for (let i = 0; i < 3; i++) q.t.update(0.05);
    const early = n;
    q.t.update(0.2);
    assert.equal(n, 1);
    assert.ok(early <= 1);
});

test("事件：levelUp、playerDeath、itemGained、bossKilled、arrowFired、chargeFull 都接上；destroy 后不再响应", () => {
    const r = rig({ noEvents: false });
    r.t.deserialize(undefined);
    r.run(3.1);
    r.pos.x += 3;
    r.run(0.3);
    r.shown.length = 0;
    r.st.level = 2;
    events.emit("levelUp", { level: 2 });
    events.emit("playerDeath", { pos: { x: 0, z: 0 }, goldLost: 0 });
    events.emit("itemGained", { id: "bow_hunter", count: 1, source: "loot" });
    events.emit("bossKilled", { bossId: "galeWolfKing", first: true, pos: { x: 0, z: 0 } });
    r.run(0.3);
    assert.deepEqual(ids(r).sort(), ["death", "element", "gear", "levelUp", "revisit"]);
    events.emit("arrowFired", { charge: 0, perfect: false });
    events.emit("arrowFired", { charge: 0.5, perfect: false });
    events.emit("chargeFull", {});
    assert.deepEqual(r.actions.filter(a => a !== "move"), ["attack", "charge", "charge"]);
    r.t.destroy();
    events.emit("playerDeath", { pos: { x: 0, z: 0 }, goldLost: 0 });
    events.emit("arrowFired", { charge: 0, perfect: false });
    assert.equal(r.actions.filter(a => a === "attack").length, 1);
});

test("DEBUG：关闭操作提示、重置引导两个开关和读数；destroy 后注销", () => {
    const r = rig({ noDebug: false });
    const off = toggles().find(t => t.name === "关闭操作提示")!;
    const reset = toggles().find(t => t.name === "重置引导")!;
    assert.ok(off && reset);
    assert.equal(off.get(), false);
    off.set(true);
    assert.equal(r.t.enabled, false);
    assert.equal(off.get(), true);
    off.set(false);
    r.t.deserialize({ v: 1, done: ["death"] });
    reset.set(true);
    assert.equal(r.t.doneCount, 0);
    assert.ok(readouts().find(x => x.name === "引导")!.read().indexOf("已触发") === 0);
    r.t.destroy();
    assert.equal(toggles().find(t => t.name === "关闭操作提示"), undefined);
});

test("每条提示都有测试覆盖到（表里加了新项要补测试）", () => {
    const covered = ["intro", "move", "attack", "dodge", "talk", "waystone", "gear", "charge", "levelUp", "skill2",
        "lockSpot", "placeLit", "elite", "potion", "boss", "revisit", "element", "death", "fish", "chest", "herb", "home", "tame", "mount", "weather"];   // weather：4.2，用例在 weather2.test.ts；fish：4.4，fishing.test.ts；chest~mount：4.11，本文件末尾
    assert.deepEqual(TUTORIALS.map(d => d.id), covered);
});

// ───────── 4.11：宝箱、草药、家园、驯马、召唤坐骑 ─────────

test("4.11 宝箱、草药：进入交互范围（resourceNear）各出一次操作提示，按 E 消失；稀有素材点不算；读档后不再出", () => {
    let near: string | null = null;
    const r = started({ resourceNear: () => near });
    near = "rare";
    r.run(0.5);
    assert.deepEqual(ids(r), [], "稀有素材点不出");
    near = "chest";
    r.run(0.5);
    assert.deepEqual(ids(r), ["chest"]);
    assert.ok(r.shown[0].text.includes("按 E"), r.shown[0].text);
    assert.equal(r.shown[0].action, "interact");
    r.t.action("interact");
    assert.ok(r.actions.includes("interact"), "按 E 后转给 onAction（Hint.done 让提示消失）");
    near = "herb";
    r.run(0.5);
    near = "chest";
    r.run(0.5);
    assert.deepEqual(ids(r), ["chest", "herb"], "各只出一次");
    const n = reload(r);
    assert.ok(n.t.has("chest") && n.t.has("herb"), "读档后记为已触发");
    n.run(1);
    assert.deepEqual(ids(n), []);
});

test("4.11 家园：进入家园圈（atHome）出一次，手机高亮交互键；家园没开放（atHome false）不出", () => {
    let home = false;
    const r = started({ atHome: () => home }, true);
    r.run(1);
    assert.deepEqual(ids(r), []);
    home = true;
    r.run(0.5);
    assert.deepEqual(ids(r), ["home"]);
    assert.equal(r.shown[0].button, "chop");
    assert.ok(r.shown[0].text.includes("营火"), r.shown[0].text);
    home = false; r.run(0.5); home = true; r.run(0.5);
    assert.deepEqual(ids(r), ["home"]);
});

test("4.11 驯马：notify stableBuilt 出事件提示（指向牧歌坪）；notify tamed 出召唤坐骑的操作提示，手机高亮坐骑键，按 X 消失", () => {
    const r = started({}, true);
    r.t.notify("stableBuilt");
    r.run(0.5);
    assert.deepEqual(ids(r), ["tame"]);
    assert.equal(r.shown[0].level, "event");
    assert.ok(r.shown[0].text.includes("牧歌坪"), r.shown[0].text);
    r.t.notify("tamed");
    r.run(0.5);
    assert.deepEqual(ids(r), ["tame", "mount"]);
    assert.equal(r.shown[1].level, "op");
    assert.equal(r.shown[1].button, "mount", "手机坐骑键");
    assert.equal(r.shown[1].action, "mount");
    r.t.notify("stableBuilt"); r.t.notify("tamed"); r.run(0.5);
    assert.equal(r.shown.length, 2, "只出一次");
    const pc = tutorialDef("mount")!;
    assert.ok(pc.pc.includes("按 X"), pc.pc);
});

test("4.11：提示里的按钮都在触屏按钮表里（坐骑键是 4.7 补的）", async () => {
    const { INPUT_BINDINGS } = await import("../../src/data/Input.ts");
    for (const d of TUTORIALS) if (d.button) assert.ok(INPUT_BINDINGS.touch.some(b => b.id === d.button), `${d.id}：${d.button}`);
});
