/**
 * 任务 5.3 的单元测试：冰、雷元素和 6 种反应。
 * 数值断言全部用字面量，手算过程写在注释里，出处是设计 04 §2.1–§2.2。
 * 现有元素（风、火）和火旋的旧行为由 elements.test.ts 覆盖，这里不重复。
 */
import { test, assert, near } from "./run.ts";
import { DEFAULT_UNLOCKED_ELEMENTS, elementDef, nextElement } from "../../src/data/Elements.ts";
import { events } from "../../src/core/GameEvents.ts";
import { ElementStatus, StatusTarget } from "../../src/game/combat/Status.ts";
import { CombatRules } from "../../src/game/combat/CombatRules.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import type { HitInfo } from "../../src/world/Targets.ts";

const DT = 1 / 60;

interface Mods { speedMul: number; rooted: number; controlImmune: boolean; }
interface FakeMon extends StatusTarget {
    pos: { x: number; z: number };
    dead: boolean;
    stats?: { level: number; def: number; tier?: string; maxHp: number };
    mods?: Mods;
}
function mon(id: number, x: number, z = 0, tier?: string): FakeMon {
    const m: FakeMon = { id, pos: { x, z }, dead: false };
    if (tier) m.stats = { level: 1, def: 0, tier, maxHp: 100 };
    m.mods = { speedMul: 1, rooted: 0, controlImmune: false };
    return m;
}
interface Dmg { id: number; amount: number; element?: string; stacks?: number; }
function rig(...ms: FakeMon[]) {
    const log: Dmg[] = [];
    const host = {
        targets: ms,
        damage(t: StatusTarget, amount: number, hit: HitInfo) {
            log.push({ id: t.id, amount, element: hit.element, stacks: hit.elementStacks });
        },
    };
    const st = new ElementStatus(host);
    // resolver = skillMul × 100 × (1 + bonus)，方便手算
    st.resolver = (_t, skillMul, _el, bonus) => Math.round(skillMul * 100 * (1 + bonus));
    return { st, log, host };
}
function run(st: ElementStatus, sec: number) {
    const n = Math.round(sec / DT);
    for (let i = 0; i < n; i++) st.update(DT);
}

// ---------------- 冰：减速和冻结（设计 04 §2.1） ----------------

test("元素名（按 Q 切换时的提示读这张表，5 个都要有）：无、风、火、冰、雷", () => {
    assert.deepEqual(["none", "wind", "fire", "ice", "thunder"].map(id => elementDef(id as never)?.name), ["无", "风", "火", "冰", "雷"]);
});

test("冰：命中减速 20%，持续 3 秒", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    run(st, DT);   // 推进一帧，applyMods 才写到 mods 上
    // 减速 20%：移速乘 0.8（设计 04 §2.1"减速 20%"）
    assert.equal(a.mods!.speedMul, 0.8);
    const s = st.stateOf(a)!;
    assert.equal(s.slowMul, 0.2);
    assert.ok(s.slowLeft > 2.9 && s.slowLeft <= 3, "减速持续 3 秒");
    run(st, 3);
    assert.equal(a.mods!.speedMul, 1, "3 秒后减速结束，移速恢复");
    st.destroy();
});

test("冰：叠满 3 层冻结 1.5 秒（定身）", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 3);   // 满蓄一次叠满
    run(st, DT);
    const s = st.stateOf(a)!;
    assert.equal(s.fullElement, "ice", "进入冻结");
    assert.ok(s.freezeLeft > 1.4 && s.freezeLeft <= 1.5, "冻结 1.5 秒");
    // 定身：rooted 写成剩余时间（设计 04 §2.1"定身 1.5 秒"）
    assert.ok(a.mods!.rooted > 1.4, "rooted 被写成冻结剩余时间");
    run(st, 1.5);
    assert.equal(st.stateOf(a)!.freezeLeft, 0, "1.5 秒后解冻");
    st.destroy();
});

test("冰：首领不冻结，改为减速 60%、1.5 秒", () => {
    const boss = mon(1, 0, 0, "areaBoss");
    const { st } = rig(boss);
    st.onElementHit(boss, "ice", 3);
    run(st, DT);
    const s = st.stateOf(boss)!;
    assert.equal(s.freezeLeft, 0, "首领不被冻结");
    assert.equal(s.fullElement, "none", "首领不进入冻结状态");
    // 减速 60%：移速乘 0.4（设计 04 §2.1"首领为减速 60%"）
    assert.equal(boss.mods!.speedMul, 0.4);
    assert.equal(s.slowMul, 0.6);
    st.destroy();
});

test("冰：域首领同样减速 60% 而不是冻结", () => {
    const boss = mon(1, 0, 0, "domainBoss");
    const { st } = rig(boss);
    st.onElementHit(boss, "ice", 3);
    run(st, DT);
    assert.equal(st.stateOf(boss)!.freezeLeft, 0);
    assert.equal(boss.mods!.speedMul, 0.4);
    st.destroy();
});

test("冰：精英照常冻结（只有首领减速）", () => {
    const elite = mon(1, 0, 0, "elite");
    const { st } = rig(elite);
    st.onElementHit(elite, "ice", 3);
    run(st, DT);
    assert.ok(st.stateOf(elite)!.freezeLeft > 1.4, "精英被冻结");
    st.destroy();
});

test("冰：同一目标 8 秒内只能冻一次", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 3);
    run(st, 2);   // 冻结结束（1.5 秒），但冷却还在
    assert.equal(st.stateOf(a)!.freezeLeft, 0, "冻结已结束");
    assert.ok(st.stateOf(a)!.freezeCd > 5, "冷却还没到");
    st.onElementHit(a, "ice", 3);   // 冷却中再次叠满
    run(st, DT);
    assert.equal(st.stateOf(a)!.freezeLeft, 0, "8 秒内不能再冻");
    run(st, 6);   // 冷却走完。层数、减速、冷却都没了，状态会被清掉，这是正常的
    assert.equal(st.stateOf(a), null, "冷却走完且没有别的状态时清掉");
    st.onElementHit(a, "ice", 3);
    run(st, DT);
    assert.ok(st.stateOf(a)!.freezeLeft > 1.4, "冷却结束后可以再冻");
    st.destroy();
});

test("冰：减速乘在已有移速上，结束时还原（迅捷词缀不被覆盖）", () => {
    const a = mon(1, 0);
    a.mods!.speedMul = 1.4;   // 迅捷词缀写的移速倍数
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    run(st, DT);
    // 减速 20% 乘在 1.4 上：1.4 × 0.8 = 1.12，不写成 0.8
    near(a.mods!.speedMul, 1.12, 1e-9);
    run(st, 3);
    assert.equal(a.mods!.speedMul, 1.4, "减速结束还原成迅捷的 1.4，不还原成 1");
    st.destroy();
});

test("冰：减速期间移速被别的系统改掉，下一帧不再乘一次", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    run(st, DT);
    assert.equal(a.mods!.speedMul, 0.8);
    a.mods!.speedMul = 0;   // 潜伏插件在 Monster.update 里把移速写成 0（那一步在 Status.update 之前）
    run(st, DT);
    // 减速期间每帧按记下的减速前倍数重写：0.8 不变，不会把潜伏写的 0 再乘一次变成 0
    assert.equal(a.mods!.speedMul, 0.8, "减速期间按记下的倍数重写，不把别的系统写的值再乘一次");
    st.destroy();
});

test("冰：免控目标不受冻结，但减速照常", () => {
    const a = mon(1, 0);
    a.mods!.controlImmune = true;
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    run(st, DT);
    assert.equal(a.mods!.speedMul, 0.8, "免控目标照常减速");
    st.onElementHit(a, "ice", 3);
    run(st, DT);
    assert.equal(st.stateOf(a)!.freezeLeft, 0, "免控目标不被冻结");
    assert.equal(a.mods!.rooted, 0, "不写 rooted");
    st.destroy();
});

// ---------------- 雷：弹射和感电（设计 04 §2.1） ----------------

test("雷：15% 概率弹射，rng 低于 0.15 时弹射 2 个目标各 60%", () => {
    const a = mon(1, 0), b = mon(2, 3), c = mon(3, 5), far = mon(4, 20);
    const { st, log } = rig(a, b, c, far);
    // rng 返回 0.1 < 0.15，弹射触发
    st.rng = () => 0.1;
    st.onElementHit(a, "thunder", 1, 100);   // 这一箭打了 100 点
    // 弹射到最近的 2 个（b 在 3 米、c 在 5 米），各 60% = 60 点；20 米外的不在 8 米半径内
    const chains = log.filter(d => d.id !== 1);
    assert.equal(chains.length, 2, "弹射 2 个目标");
    assert.deepEqual(chains.map(d => d.amount).sort(), [60, 60]);
    assert.equal(chains[0].element, "thunder");
    assert.equal(chains[0].stacks, 0, "弹射是附带伤害，不叠层");
    assert.equal(log.filter(d => d.id === 4).length, 0, "8 米外不受弹射");
    st.destroy();
});

test("雷：rng 不低于 0.15 时不弹射", () => {
    const a = mon(1, 0), b = mon(2, 3);
    const { st, log } = rig(a, b);
    st.rng = () => 0.15;   // 0.15 不小于 0.15，不触发
    st.onElementHit(a, "thunder", 1, 100);
    assert.equal(log.length, 0, "概率不中时不弹射");
    st.destroy();
});

test("雷：没注入 rng 时不弹射", () => {
    const a = mon(1, 0), b = mon(2, 3);
    const { st, log } = rig(a, b);
    st.onElementHit(a, "thunder", 1, 100);
    assert.equal(log.length, 0);
    st.destroy();
});

test("雷：弹射不连锁（弹射的伤害不再弹射）", () => {
    const a = mon(1, 0), b = mon(2, 3), c = mon(3, 6);
    const { st, log } = rig(a, b, c);
    let calls = 0;
    st.rng = () => { calls++; return 0; };   // 每次都返回 0，如果连锁会多次调用
    st.onElementHit(a, "thunder", 1, 100);
    assert.equal(calls, 1, "只掷一次概率");
    assert.equal(log.length, 2, "只弹射一次，不连锁");
    st.destroy();
});

test("雷：叠满感电，每 1 秒对 6 米内敌人放电 50%，持续 4 秒", () => {
    const a = mon(1, 0), b = mon(2, 4), far = mon(3, 10);
    const { st, log } = rig(a, b, far);
    st.onElementHit(a, "thunder", 3);
    const s = st.stateOf(a)!;
    assert.equal(s.fullElement, "thunder", "进入感电");
    assert.ok(s.fullLeft > 3.9 && s.fullLeft <= 4, "感电持续 4 秒");
    // 第 1 秒：对 6 米内的 b 放电 50% = 50 点（resolver = skillMul × 100）；10 米外的 far 不受影响
    run(st, 1.01);
    const first = log.filter(d => d.element === "thunder");
    assert.equal(first.length, 1, "第 1 秒放一次电");
    assert.equal(first[0].id, 2);
    assert.equal(first[0].amount, 50, "放电 50% 攻击");
    // 4 秒内共 4 跳
    run(st, 3);
    assert.equal(log.filter(d => d.element === "thunder").length, 4, "4 秒共 4 跳");
    run(st, 2);
    assert.equal(log.filter(d => d.element === "thunder").length, 4, "感电结束后不再放电");
    st.destroy();
});

// ---------------- 反应（设计 04 §2.2） ----------------

test("融化：带冰的目标被火箭命中，本次伤害 ×2", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 2);
    // 反应倍数在算伤害之前读（设计 04 §2.2"本次伤害 ×2"）
    assert.equal(st.reactionMul(a, "fire"), 2);
    assert.equal(st.reactionMul(a, "ice"), 1, "同元素不反应");
    st.onElementHit(a, "fire", 1);
    assert.equal(st.stateOf(a)!.stacks, 0, "两种状态都被消耗");
    assert.equal(st.reactionMul(a, "fire"), 1, "反应后不再放大");
    st.destroy();
});

test("爆燃：带火的目标被雷箭命中，4 米爆炸 250% 火伤", () => {
    const a = mon(1, 0), b = mon(2, 3), far = mon(3, 6);
    const { st, log } = rig(a, b, far);
    st.onElementHit(a, "fire", 1);
    st.onElementHit(a, "thunder", 1);
    // 250% = 250 点（resolver = skillMul × 100）；4 米内的 a、b 受击，6 米外的不受
    const hits = log.map(d => [d.id, d.amount, d.element]).sort();
    assert.deepEqual(hits, [[1, 250, "fire"], [2, 250, "fire"]].sort());
    assert.equal(st.stateOf(a)!.stacks, 0, "火和雷的状态都被消耗");
    st.destroy();
});

test("碎冰：带冰的目标被雷箭命中，本次伤害 ×1.8", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    // 设计 04 §2.2"本次伤害 ×1.8"
    assert.equal(st.reactionMul(a, "thunder"), 1.8);
    st.destroy();
});

test("碎冰：被冻结的目标被雷箭命中，立刻解冻并再受 150% 额外伤害", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "ice", 3);   // 冻结
    run(st, DT);
    assert.ok(st.stateOf(a)!.freezeLeft > 0, "先确认被冻结");
    st.onElementHit(a, "thunder", 1);
    assert.equal(st.stateOf(a)!.freezeLeft, 0, "立刻解冻");
    // 解冻额外伤害 150% = 150 点（设计 04 §2.2"再受到 150% 额外伤害"）
    assert.equal(log.length, 1);
    assert.equal(log[0].amount, 150);
    assert.equal(log[0].element, "ice");
    st.destroy();
});

test("碎冰：没被冻结的目标被雷箭命中，不附加额外伤害", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "ice", 1);   // 只有 1 层，没冻结
    st.onElementHit(a, "thunder", 1);
    assert.equal(log.length, 0, "没冻结时没有解冻额外伤害");
    st.destroy();
});

test("霜风：带冰的目标被风箭命中，6 米内减速 40%、3 秒，并叠 1 层冰", () => {
    const a = mon(1, 0), b = mon(2, 5), far = mon(3, 8);
    const { st } = rig(a, b, far);
    st.onElementHit(a, "ice", 1);
    st.onElementHit(a, "wind", 1);
    run(st, DT);
    // 减速 40%：移速乘 0.6（设计 04 §2.2"减速 40%"）
    assert.equal(a.mods!.speedMul, 0.6);
    assert.equal(b.mods!.speedMul, 0.6, "6 米内的也被减速");
    assert.equal(far.mods!.speedMul, 1, "6 米外不受影响");
    // 叠 1 层冰
    assert.equal(st.stateOf(b)!.element, "ice");
    assert.equal(st.stateOf(b)!.stacks, 1);
    assert.equal(st.stateOf(far), null, "6 米外不叠层");
    // 减速持续 3 秒
    run(st, 3);
    assert.equal(a.mods!.speedMul, 1, "3 秒后减速结束");
    st.destroy();
});

test("雷云：带雷的目标被风箭命中，5 秒内每秒落雷 60%", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.onElementHit(a, "thunder", 1);
    st.onElementHit(a, "wind", 1);
    assert.equal(log.length, 0, "雷云不立刻打，从 1 秒后开始");
    run(st, 1.01);
    assert.equal(log.length, 1);
    assert.equal(log[0].amount, 60, "落雷 60% 攻击");
    assert.equal(log[0].element, "thunder");
    run(st, 4);
    assert.equal(log.length, 5, "5 秒共 5 跳");
    run(st, 2);
    assert.equal(log.length, 5, "5 秒后不再落雷");
    st.destroy();
});

test("雷云：雷暴天持续 10 秒", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.storm = () => true;
    st.onElementHit(a, "wind", 1);
    st.onElementHit(a, "thunder", 1);
    run(st, 10.01);
    // 设计 04 §2.2"雷暴天变为 10 秒"：每秒一跳，10 秒共 10 跳
    assert.equal(log.length, 10, "雷暴天 10 秒共 10 跳");
    run(st, 2);
    assert.equal(log.length, 10, "10 秒后不再落雷");
    st.destroy();
});

test("火旋：生成移动的旋风，4 秒内共打 320%", () => {
    const a = mon(1, 0), b = mon(2, 8);
    const { st, log } = rig(a, b);
    st.facing = () => ({ x: 1, z: 0 });   // 朝 +x 移动，4 米/秒
    st.onElementHit(a, "wind", 1);
    st.onElementHit(a, "fire", 1);
    // 触发这一下打 160%（前 2 跳合并，兼容阶段 3 的旧测试），a 在范围内
    assert.deepEqual(log.map(d => d.id).sort(), [1]);
    assert.equal(log[0].amount, 160);
    // 第 3 秒旋风走到 8 米处，打中 b（80%）；第 4 秒走到 12 米，两个都不在 3 米半径内。
    // 燃烧跳伤是 20%，和旋风的 80% 分开数
    run(st, 4);
    const later = log.slice(1).filter(d => d.amount === 80);
    assert.equal(later.length, 1, "后续只打到还在半径内的目标");
    assert.equal(later[0].id, 2, "第 3 秒打中 8 米处的 b，旋风确实在移动");
    run(st, 2);
    assert.equal(log.filter(d => d.amount === 80).length, 1, "4 秒后不再打");
    st.destroy();
});

test("反应：触发时发 reaction 事件，先有的元素在前", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    const got: { kind: string; elements: [string, string] }[] = [];
    const owner = {};
    events.on("reaction", owner, e => got.push({ kind: e.kind, elements: e.elements }));
    st.onElementHit(a, "ice", 1);
    st.onElementHit(a, "fire", 1);
    assert.equal(got.length, 1);
    assert.equal(got[0].kind, "melt");
    assert.deepEqual(got[0].elements, ["ice", "fire"]);
    events.offAll(owner);
    st.destroy();
});

// ---------------- 环境元素（设计 04 §2.2） ----------------

test("环境：水里的目标带湿，雷伤 +30%、火伤 −50%", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.applyEnv(a, "wet");
    // 设计 04 §2.2"湿（雷 +30%，火 −50%）"
    assert.equal(st.envDamageMod(a, "thunder"), 0.3);
    assert.equal(st.envDamageMod(a, "fire"), -0.5);
    assert.equal(st.envDamageMod(a, "ice"), 0, "湿不影响冰伤");
    // 湿不是层数，不触发反应
    assert.equal(st.reactionMul(a, "thunder"), 1, "湿不触发反应");
    st.clearEnv(a);
    assert.equal(st.envDamageMod(a, "thunder"), 0, "离开水后湿消失");
    st.destroy();
});

test("环境：雪地的目标带冰，能触发反应", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.applyEnv(a, "snow");
    assert.equal(st.stateOf(a)!.element, "ice", "雪地视为带冰");
    assert.equal(st.stateOf(a)!.stacks, 1);
    // 带冰后被火箭命中触发融化
    assert.equal(st.reactionMul(a, "fire"), 2);
    st.destroy();
});

test("环境：燃烧的灌木里的目标带火", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.applyEnv(a, "bush");
    assert.equal(st.stateOf(a)!.element, "fire");
    assert.equal(st.stateOf(a)!.stacks, 1);
    st.destroy();
});

test("环境：身上已有别的元素层数时，雪地不覆盖", () => {
    const a = mon(1, 0);
    const { st } = rig(a);
    st.onElementHit(a, "wind", 2);
    st.applyEnv(a, "snow");
    assert.equal(st.stateOf(a)!.element, "wind", "不覆盖正在叠的层数");
    assert.equal(st.stateOf(a)!.stacks, 2);
    st.destroy();
});

// ---------------- 导电（设计 04 §2.2） ----------------

test("导电：雷箭射中水面，5 米内每个目标受 60% 雷伤", () => {
    const a = mon(1, 2), b = mon(2, 4), far = mon(3, 10);
    const { st, log } = rig(a, b, far);
    st.conduct(0, 0);
    // 60% = 60 点；5 米内的 a（2 米）、b（4 米）受击，10 米外的不受
    const hits = log.map(d => [d.id, d.amount, d.element]).sort();
    assert.deepEqual(hits, [[1, 60, "thunder"], [2, 60, "thunder"]].sort());
    assert.equal(log[0].stacks, 0, "导电是附带伤害，不叠层");
    st.destroy();
});

// ---------------- 湿对附带伤害的影响 ----------------

test("湿：燃烧跳伤打到湿的目标上火伤 −50%", () => {
    const a = mon(1, 0);
    const { st, log } = rig(a);
    st.applyEnv(a, "wet");
    st.applyBurn(a, "fire");
    run(st, 1.01);
    // 燃烧一跳 20% = 20 点，湿的火伤 −50%：20 × (1 − 0.5) = 10
    assert.equal(log[0].amount, 10);
    st.destroy();
});

// ---------------- CombatRules 接线 ----------------

test("Q 键：冰、雷在切换顺序里，默认未解锁（首杀解锁，批次 C 接线）", () => {
    assert.equal(nextElement("fire", DEFAULT_UNLOCKED_ELEMENTS), "none", "默认只有风、火");
    assert.equal(nextElement("none", new Set(["ice", "thunder"])), "ice", "解锁后能切到冰");
    assert.equal(nextElement("ice", new Set(["ice", "thunder"])), "thunder");
    assert.equal(elementDef("ice")!.slow!.mul, 0.2, "冰已经有数据");
    assert.equal(elementDef("thunder")!.chainChance, 0.15, "雷已经有数据");
});

test("CombatRules：融化的 ×2 乘进箭伤", () => {
    // 1 级主角攻击 20（playerStats），打 1 级防御 0 的怪：
    // 基础伤害 = 20 × 1（技能）× 1（元素系数，无抗性）× 1（等级差）× 1（减伤 0）= 20
    // 融化 ×2 后 = 40。浮动和暴击用 Math.random，这里只验证 reactionMul 被读到
    const a = mon(1, 0);
    a.stats = { level: 1, def: 0, tier: "normal", maxHp: 100 };
    const { st } = rig(a);
    st.onElementHit(a, "ice", 1);
    const rules = new CombatRules(
        { invulnerable: false, hurt() {}, incomingHit() {} },
        { hurtPlayer: null, defender: playerStats(1) },
        { onArrowFired() {}, onChargeFull() {}, onBowDraw() {} },
        () => playerStats(1),
    );
    rules.status = st;
    const shot = { charge: 0, perfect: false, pierce: 0, skillMul: 1, element: "fire", elementStacks: 1 };
    const target = { ...a, centerY: 1, def: { size: 1 } };
    // resolveArrow 的暴击和浮动用 Math.random（批次 B 复核退回 3：两次各自浮动 ±5%，四成概率超出容差）。
    // 固定 0.5：暴击率 5% 不暴击，浮动 ×1（daynight.test 同一做法）
    const rnd = Math.random;
    Math.random = () => 0.5;
    try {
        // 没有反应时的伤害（风打冰层不反应，倍数 1）
        const base = rules.resolveArrow(target as never, { ...shot, element: "wind" });
        // 融化：×2
        const melt = rules.resolveArrow(target as never, shot);
        assert.equal(base.crit, false);
        assert.equal(melt.crit, false);
        near(melt.amount, base.amount * 2, 1, "融化后的伤害是基础的 2 倍（取整误差 1）");
    } finally { Math.random = rnd; }
    rules.destroy();
    st.destroy();
});
