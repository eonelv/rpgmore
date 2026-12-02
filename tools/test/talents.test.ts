/**
 * 天赋测试（任务 5.5）：被测对象是 src/data/Talents.ts、src/game/combat/Talents.ts、src/game/combat/Stats.ts。
 * 期望值写字面量（计划修订 #51）。设计依据 04 §4.1、§4.2。
 *
 * 覆盖：点数计算（9 级 0 点、10 级 1 点、28 级 19 点、境界）、层门槛（第 3 层需要本系 10 点）、
 * 未开放的系加不了点、重置清零、存档往返一致、talentChanged 事件参数、天赋进 Stats 的属性加成、
 * 第 2/4/5 层门槛、45 条天赋表快照、居高阈值（5.5 复核补）。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { HIGH_GROUND_MIN_HEIGHT, TALENT_TREES, maxPerTalent, talentPoints } from "../../src/data/Talents.ts";
import { Talents, highGroundMul, talentStatBonus } from "../../src/game/combat/Talents.ts";
import { applyTalentBonus, playerStats } from "../../src/game/combat/Stats.ts";

/** 可改的等级、境界来源 */
class Lv {
    constructor(public level = 60, public realm = 0) { }
}

/** 记录 talentChanged 事件 */
function spy() {
    const owner = {};
    const log: { tree: string; tier: number; slot: number; points: number }[] = [];
    events.on("talentChanged", owner, e => log.push({ tree: e.tree, tier: e.tier, slot: e.slot, points: e.points }));
    return { log, done() { events.offAll(owner); } };
}

/** 所有系都开放 */
const allOpen = () => true;
/** 只有箭术开放（元素、游侠的首领没打） */
const noneDefeated = () => false;

test("点数计算：9 级 0 点、10 级 1 点、28 级 19 点", () => {
    assert.equal(talentPoints(9, 0), 0);
    assert.equal(talentPoints(10, 0), 1);
    assert.equal(talentPoints(28, 0), 19);
    assert.equal(talentPoints(60, 0), 51);
});

test("点数计算：境界每 10 级 +1 点，境界 200 时共 71 点", () => {
    assert.equal(talentPoints(60, 10), 52);
    assert.equal(talentPoints(60, 200), 71);
    assert.equal(talentPoints(60, 9), 51, "不满 10 境界不给点");
    assert.equal(talentPoints(60, 25), 53, "floor(25/10)=2");
});

test("层门槛：第 3 层需要本系 10 点才能点", () => {
    const t = new Talents(new Lv(60, 0), allOpen);
    // 本系 0 点，第 3 层点不了（gate）
    assert.equal(t.canSpend("archery", 3, 0), "gate");
    // 第 1 层每天赋 3 点，三个点满 = 9 点
    for (let s = 0; s < 3; s++) for (let i = 0; i < 3; i++) assert.equal(t.spend("archery", 1, s).ok, true);
    assert.equal(t.treeSpent("archery"), 9);
    // 还差 1 点到 10，第 3 层仍点不了
    assert.equal(t.canSpend("archery", 3, 0), "gate");
    // 第 2 层点 1 点凑到 10
    assert.equal(t.spend("archery", 2, 0).ok, true);
    assert.equal(t.treeSpent("archery"), 10);
    assert.equal(t.canSpend("archery", 3, 0), null, "本系 10 点后第 3 层可点");
    assert.equal(t.spend("archery", 3, 0).ok, true);
});

test("层内上限：第 1~4 层每天赋 3 点，第 5 层 1 点", () => {
    const t = new Talents(new Lv(60, 200), allOpen);
    // 第 1 层一个天赋点满 3 点后 capped
    assert.equal(t.spend("archery", 1, 0).points, 1);
    assert.equal(t.spend("archery", 1, 0).points, 2);
    assert.equal(t.spend("archery", 1, 0).points, 3);
    assert.equal(t.canSpend("archery", 1, 0), "capped");
    // 凑够 20 点开第 5 层：第 1 层剩两个 +6，第 2~4 层 = 11 点
    assert.equal(t.spend("archery", 1, 1).ok, true);
    for (let i = 0; i < 2; i++) assert.equal(t.spend("archery", 1, 1).ok, true);
    for (let i = 0; i < 3; i++) assert.equal(t.spend("archery", 1, 2).ok, true);
    // 现在第 1 层满 9 点；第 2 层点 3+3+3=9（到 18），第 3 层点 2（到 20）
    for (let s = 0; s < 3; s++) for (let i = 0; i < 3; i++) assert.equal(t.spend("archery", 2, s).ok, true);
    assert.equal(t.spend("archery", 3, 0).ok, true);
    assert.equal(t.spend("archery", 3, 1).ok, true);
    assert.equal(t.treeSpent("archery"), 20);
    // 第 5 层每天赋上限 1
    assert.equal(t.spend("archery", 5, 0).points, 1);
    assert.equal(t.canSpend("archery", 5, 0), "capped");
});

test("没有可用点时加不了点（noPoint）", () => {
    const t = new Talents(new Lv(10, 0), allOpen); // 只有 1 点
    assert.equal(t.available(), 1);
    assert.equal(t.spend("archery", 1, 0).ok, true);
    assert.equal(t.available(), 0);
    assert.equal(t.canSpend("archery", 1, 1), "noPoint");
    assert.equal(t.spend("archery", 1, 1).ok, false);
});

test("未开放的系加不了点；首杀后开放", () => {
    let defeated = false;
    const t = new Talents(new Lv(60, 0), id => defeated && (id === "mirrorGuest" || id === "vineMother"));
    // 箭术开局开放
    assert.equal(t.unlocked("archery"), true);
    assert.equal(t.unlocked("element"), false);
    assert.equal(t.unlocked("ranger"), false);
    assert.equal(t.canSpend("element", 1, 0), "locked");
    assert.equal(t.spend("element", 1, 0).ok, false);
    // 首领被打后开放
    defeated = true;
    assert.equal(t.unlocked("element"), true);
    assert.equal(t.unlocked("ranger"), true);
    assert.equal(t.spend("element", 1, 0).ok, true);
});

test("加点发 talentChanged，参数正确（points 为加点后的值）", () => {
    const t = new Talents(new Lv(60, 0), allOpen);
    const s = spy();
    try {
        t.spend("archery", 1, 0);
        t.spend("archery", 1, 0);
        t.spend("archery", 1, 2);
        assert.deepEqual(s.log, [
            { tree: "archery", tier: 1, slot: 0, points: 1 },
            { tree: "archery", tier: 1, slot: 0, points: 2 },
            { tree: "archery", tier: 1, slot: 2, points: 1 },
        ]);
    } finally { s.done(); }
});

test("重置清零；每个被清掉的天赋各发一次 talentChanged（points 0）；只在营火旁执行", () => {
    const t = new Talents(new Lv(60, 0), allOpen);
    t.spend("archery", 1, 0);
    t.spend("archery", 1, 0);
    t.spend("archery", 1, 2);
    assert.equal(t.spent(), 3);
    // 不在营火旁：不执行
    const sNo = spy();
    try {
        assert.equal(t.reset(false), false);
        assert.equal(t.spent(), 3);
        assert.deepEqual(sNo.log, []);
    } finally { sNo.done(); }
    // 营火旁：清零，两个有点的天赋各发一次（1,0 和 1,2）
    const s = spy();
    try {
        assert.equal(t.reset(true), true);
        assert.equal(t.spent(), 0);
        assert.deepEqual(s.log, [
            { tree: "archery", tier: 1, slot: 0, points: 0 },
            { tree: "archery", tier: 1, slot: 2, points: 0 },
        ]);
    } finally { s.done(); }
});

test("存档往返一致", () => {
    const t = new Talents(new Lv(60, 200), allOpen);
    t.spend("archery", 1, 0);
    t.spend("archery", 1, 0);
    t.spend("element", 1, 0);
    t.spend("ranger", 1, 2);
    const saved = JSON.parse(JSON.stringify(t.serialize()));
    const t2 = new Talents(new Lv(60, 200), allOpen);
    t2.deserialize(saved);
    assert.equal(t2.pointsAt("archery", 1, 0), 2);
    assert.equal(t2.pointsAt("element", 1, 0), 1);
    assert.equal(t2.pointsAt("ranger", 1, 2), 1);
    assert.equal(t2.spent(), 4);
    assert.deepEqual(t2.serialize(), t.serialize());
});

test("deserialize 修正坏数据：负数/小数/超上限/非数组", () => {
    const t = new Talents(new Lv(60, 200), allOpen);
    t.deserialize({ archery: [9, -1, 2.9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], element: "x" as unknown as number[] });
    assert.equal(t.pointsAt("archery", 1, 0), 3, "9 截到上限 3");
    assert.equal(t.pointsAt("archery", 1, 1), 0, "负数按 0");
    assert.equal(t.pointsAt("archery", 1, 2), 2, "2.9 向下取整为 2");
    assert.equal(t.treeSpent("element"), 0, "非数组清零");
    // undefined 全清零
    t.deserialize(undefined);
    assert.equal(t.spent(), 0);
});

test("天赋静态属性加成进 Stats：锐目暴击率、精研精通、长息灵息、健步移速", () => {
    const t = new Talents(new Lv(60, 0), allOpen);
    t.spend("archery", 1, 0); // 锐目 1 点 → 暴击率 +2%
    t.spend("archery", 1, 0); // 共 2 点 → +4%
    t.spend("element", 1, 0); // 精研 1 点 → 精通 +30
    t.spend("ranger", 1, 0);  // 长息 1 点 → 灵息 +10
    t.spend("ranger", 1, 2);  // 健步 1 点 → 移速 +3%
    const bonus = talentStatBonus(t);
    assert.equal(bonus.critRate, 0.04);
    assert.equal(bonus.mastery, 30);
    assert.equal(bonus.maxStamina, 10);
    assert.equal(bonus.moveSpeed, 0.03);
    // 60 级裸装基准：暴击率 0.05、精通 0、灵息 100、移速 0（设计 02 §2）
    const withT = applyTalentBonus(playerStats(60), bonus);
    assert.equal(withT.critRate, 0.09);
    assert.equal(withT.mastery, 30);
    assert.equal(withT.maxStamina, 110);
    assert.equal(withT.moveSpeed, 0.03);
});

test("层门槛：第 2 层要 5 点、第 4 层要 15 点、第 5 层要 20 点", () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(n => new Talents(new Lv(), allOpen).tierGate(n)), [0, 5, 10, 15, 20]);
    const t = new Talents(new Lv(60, 200), allOpen);
    // 第 1 层点 4 点：第 2 层还不行
    for (let i = 0; i < 3; i++) t.spend("archery", 1, 0);
    t.spend("archery", 1, 1);
    assert.equal(t.treeSpent("archery"), 4);
    assert.equal(t.canSpend("archery", 2, 0), "gate");
    t.spend("archery", 1, 1);
    assert.equal(t.treeSpent("archery"), 5);
    assert.equal(t.canSpend("archery", 2, 0), null, "5 点开第 2 层");
    // 补到 14：第 1 层点满（9 点），第 2 层 3+2（5 点），第 4 层还不行
    t.spend("archery", 1, 1);
    for (let i = 0; i < 3; i++) t.spend("archery", 1, 2);
    for (let i = 0; i < 3; i++) t.spend("archery", 2, 0);
    for (let i = 0; i < 2; i++) t.spend("archery", 2, 1);
    assert.equal(t.treeSpent("archery"), 14);
    assert.equal(t.canSpend("archery", 4, 0), "gate");
    t.spend("archery", 2, 2);
    assert.equal(t.treeSpent("archery"), 15);
    assert.equal(t.canSpend("archery", 4, 0), null, "15 点开第 4 层");
    // 补到 19：第 5 层还不行
    for (let i = 0; i < 3; i++) t.spend("archery", 3, 0);
    t.spend("archery", 3, 1);
    assert.equal(t.treeSpent("archery"), 19);
    assert.equal(t.canSpend("archery", 5, 0), "gate");
    t.spend("archery", 3, 1);
    assert.equal(t.treeSpent("archery"), 20);
    assert.equal(t.canSpend("archery", 5, 0), null, "20 点开第 5 层");
    // 门槛按本系算：箭术 20 点不开元素系第 2 层
    assert.equal(t.canSpend("element", 2, 0), "gate");
});

test("天赋表 45 条逐条快照：名字、每点数值、单位、是否生效（设计 04 §4.2）", () => {
    const rows = TALENT_TREES.map(tr => tr.tiers.map(tier => tier.map(d => `${d.name}|${d.perPoint}|${d.unit}|${d.wired ? 1 : 0}`)));
    assert.deepEqual(TALENT_TREES.map(tr => `${tr.id}|${tr.name}`), ["archery|箭术", "element|元素", "ranger|游侠"]);
    assert.deepEqual(rows, [
        [
            ["锐目|0.02|pct|1", "快弦|0.03|pct|0", "稳手|0.1|sec|0"],
            ["重箭|0.1|pct|0", "透甲|0.05|pct|0", "心算|0.08|pct|1"],
            ["回气|1|flat|0", "追击|0.06|pct|0", "长弓|3|meter|0"],
            ["专注|0.01|pct|0", "弱点|0.1|pct|0", "快放|0.1|pct|0"],
            ["一念|1.5|pct|0", "连环|0.5|pct|0", "破甲|0.15|pct|0"],
        ],
        [
            ["精研|30|flat|1", "持久|0.1|pct|0", "速叠|0.1|pct|0"],
            ["反应|0.15|pct|0", "疾风|0.05|pct|0", "余烬|0.15|pct|0"],
            ["感应|0.33|pct|0", "冰心|0.2|sec|0", "雷鸣|0.05|pct|0"],
            ["火焰专精|0.08|pct|0", "冰霜专精|0.08|pct|0", "雷霆专精|0.08|pct|0"],
            ["天人合一|2|pct|0", "元素共鸣|0.2|pct|0", "风之子|0.25|pct|0"],
        ],
        [
            ["长息|10|flat|0", "灵动|1|meter|0", "健步|0.03|pct|0"],
            ["预判|0.05|sec|0", "水性|0.1|pct|0", "岩手|0.1|pct|0"],
            ["疾行|0.07|pct|0", "骑射|0.1|pct|0", "采集者|0.1|pct|0"],
            ["居高|0.07|pct|0", "野性|0.05|pct|0", "快手|5|flat|0"],
            ["御风|3|pct|0", "鹰隼|0.5|pct|0", "不倦|3|sec|0"],
        ],
    ]);
    // 每层上限：1~4 层 3 点，第 5 层 1 点；每系最多 39 点
    assert.deepEqual([1, 2, 3, 4, 5].map(maxPerTalent), [3, 3, 3, 3, 1]);
});

test("居高：高出 4 米以上才生效（阈值在 data/Talents），每点 +7%", () => {
    assert.equal(HIGH_GROUND_MIN_HEIGHT, 4);
    assert.equal(highGroundMul(3, 4), 1, "正好 4 米不算");
    assert.equal(highGroundMul(3, 4.01), 1.21);
    assert.equal(highGroundMul(0, 10), 1);
    assert.equal(highGroundMul(2, -5), 1);
});

test("组装顺序（5.A 复核第 1 条）：Talents 不依赖首领对象就能建，talentStatBonus 在首领建好前调用不抛错", () => {
    // Game.ts 在字段里创建 Talents，首杀查询是闭包、用的时候才读 bosses；CombatRules 构造时就会调 playerStatsNow
    let bosses: { records: { defeated(id: string): boolean } } | undefined;
    const t = new Talents(new Lv(1, 0), id => bosses!.records.defeated(id));
    const bonus = talentStatBonus(t);   // 箭术开局开放，不会走到首杀查询
    assert.equal(bonus.critRate, 0);
    assert.equal(bonus.mastery, 0);
    const s = applyTalentBonus(playerStats(1), bonus);
    assert.equal(s.critRate, playerStats(1).critRate);
    // 首领建好后再查开放状态才读 bosses
    bosses = { records: { defeated: () => true } };
    assert.equal(t.unlocked("element"), true);
});
