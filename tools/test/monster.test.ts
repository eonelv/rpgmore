/**
 * 任务 1.4 的单元测试：game/actors/MonsterBrain.ts（前摇、扑咬判定、僵直、追击名额、死亡）和 data/Units.ts 的攻击分配。
 * 设计数值用字面量断言（计划修订 #51）：扑咬前摇 0.6 秒（设计 01 §7、设计 09 §2）、同时追击上限 8 只（设计 01 §7、设计 23 §3）、
 * 死亡动画 0.6 秒（设计 01 §6）。
 */
import { test, assert, near } from "./run.ts";
import { ChaseSlots, MonsterBrain, BITE_RADIUS, biteCenter, biteHits } from "../../src/game/actors/MonsterBrain.ts";
import { BITE_WINDUP, DEATH_TIME, MAX_CHASERS } from "../../src/data/Monsters.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";

/** 只会扑咬的怪（仇恨 20 米、放弃 36 米，和狼一样） */
const BITER = { attacks: ["bite"] as const, aggro: 20, leash: 36, throwRange: 10, throwCd: 2.8 };
/** 只会投石的怪（射程 14 米、冷却 2.4 秒，和小恶魔一样） */
const THROWER = { attacks: ["throw"] as const, aggro: 18, leash: 32, throwRange: 14, throwCd: 2.4 };
/** 随机数固定为 0.5：冷却不浮动；初始投石冷却 = 冷却 × 0.75 */
const HALF = () => 0.5;

test("设计数值：扑咬前摇 0.6 秒、追击上限 8 只、死亡动画 0.6 秒", () => {
    assert.equal(BITE_WINDUP, 0.6);
    assert.equal(MAX_CHASERS, 8);
    assert.equal(DEATH_TIME, 0.6);
});

test("扑咬前摇：进入扑咬距离开始，0.6 秒后结束", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    assert.equal(b.attack, "bite");
    assert.equal(b.canMove, false);
    assert.equal(b.tick(0.3, 1.5, true), "none");
    near(b.progress, 0.5, 1e-9);
    assert.equal(b.tick(0.29, 1.5, true), "none");   // 0.59 秒
    assert.equal(b.tick(0.02, 1.5, true), "biteEnd"); // 0.61 秒
    assert.equal(b.attack, null);
    assert.equal(b.canMove, true);
});

test("扑咬：离得远不起手；冷却中不连续起手", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.016, 8, true), "none");      // 8 米，太远
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    assert.equal(b.tick(0.6, 1.5, true), "biteEnd");
    assert.equal(b.tick(0.1, 1.5, true), "none");      // 冷却 1.6 秒（rand 0.5 不浮动）
    assert.equal(b.tick(1.4, 1.5, true), "none");      // 共 1.5 秒
    assert.equal(b.tick(0.2, 1.5, true), "biteStart"); // 共 1.7 秒
});

test("没有追击名额时不攻击；前摇中失去名额则取消", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.016, 1.5, false), "none");
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    assert.equal(b.tick(0.1, 1.5, false), "cancel");
    assert.equal(b.attack, null);
});

test("扑咬命中判定：判定圆在身前，前摇结束时主角还在圈里才算咬中", () => {
    // 怪物在原点朝 +Z（heading 0）：圆心 (0, 1.3)，半径 1.3，加主角余量 0.3 = 1.6
    near(BITE_RADIUS, 1.3, 1e-9);
    const c = { x: 0, z: 0 };
    biteCenter(0, 0, 0, c);
    near(c.x, 0, 1e-9);
    near(c.z, 1.3, 1e-9);
    assert.equal(biteHits(c.x, c.z, 0, 1.5), true);     // 正前方 1.5 米
    assert.equal(biteHits(c.x, c.z, 0, 2.85), true);    // 正前方 2.85 米（离圆心 1.55）
    assert.equal(biteHits(c.x, c.z, 0, 3), false);      // 正前方 3 米（离圆心 1.7）
    assert.equal(biteHits(c.x, c.z, 2, 1.3), false);    // 侧面 2 米
    assert.equal(biteHits(c.x, c.z, 0, -1), false);     // 身后 1 米
    // 朝 +X（heading = π/2）：圆心 (1.3, 0)
    biteCenter(10, 10, Math.PI / 2, c);
    near(c.x, 11.3, 1e-9);
    near(c.z, 10, 1e-9);
});

test("受击僵直期间不开始攻击，僵直结束后可以", () => {
    const b = new MonsterBrain(BITER, HALF);
    b.stagger(0.25);
    assert.equal(b.canMove, false);
    assert.equal(b.tick(0.1, 1.5, true), "none");
    assert.equal(b.tick(0.1, 1.5, true), "none");       // 还剩 0.05 秒
    assert.equal(b.tick(0.1, 1.5, true), "biteStart");  // 僵直结束
});

test("僵直不打断已经开始的前摇；僵直取较长者、不累加", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    b.stagger(0.25);
    b.stagger(0.1);
    near(b.stun, 0.25, 1e-9);
    assert.equal(b.tick(0.3, 1.5, true), "none");
    assert.equal(b.tick(0.31, 1.5, true), "biteEnd");
});

test("投石：前摇 0.4 秒后扔出；超出射程不扔", () => {
    const b = new MonsterBrain(THROWER, HALF);
    // 初始冷却 2.4 × 0.75 = 1.8 秒
    assert.equal(b.tick(1.7, 10, true), "none");
    assert.equal(b.tick(0.2, 20, true), "none");        // 冷却好了但 20 米超出 14 米射程
    assert.equal(b.tick(0.016, 10, true), "throwStart");
    assert.equal(b.tick(0.39, 10, true), "none");
    assert.equal(b.tick(0.02, 10, true), "throwRelease");
});

test("只会投石的怪贴身时也不扑咬", () => {
    const b = new MonsterBrain(THROWER, HALF);
    assert.equal(b.tick(0.016, 1, true), "none");
});

test("仇恨：进入仇恨距离想追，超过放弃距离不想追；被打过的在仇恨距离外也想追", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(25), false);
    assert.equal(b.wantsChase(19), true);
    b.tick(0.016, 19, true);
    assert.equal(b.wantsChase(30), true);    // 追击中，没超过 36 米
    assert.equal(b.wantsChase(37), false);
    b.tick(0.016, 37, false);
    assert.equal(b.wantsChase(30), false);   // 放弃后要重新进入 20 米
    b.provoke();
    assert.equal(b.wantsChase(30), true);    // 被打了
    assert.equal(b.wantsChase(40), false);   // 超出放弃距离，忘掉
    assert.equal(b.wantsChase(30), false);
});

test("死亡后不再追击、不再攻击；死在前摇中会报告要收起预警圈", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    assert.equal(b.kill(), true);
    assert.equal(b.attack, null);
    assert.equal(b.wantsChase(1), false);
    for (let i = 0; i < 10; i++) assert.equal(b.tick(0.2, 1.5, true), "none");
    assert.equal(b.canMove, false);
    b.provoke();
    b.stagger(1);
    assert.equal(b.provoked, false);
    assert.equal(b.stun, 0);
});

test("追击上限 8 只：第 9 只排队，有一只退出后补上", () => {
    const s = new ChaseSlots(8);
    for (let id = 1; id <= 8; id++) assert.equal(s.want(id), true);
    assert.equal(s.count, 8);
    assert.equal(s.want(9), false);
    assert.equal(s.want(10), false);
    assert.equal(s.waiting, 2);
    assert.equal(s.want(9), false);           // 重复想追不重复排队
    assert.equal(s.waiting, 2);
    assert.equal(s.want(3), true);            // 已有名额的照常
    s.release(3);
    assert.equal(s.count, 7);
    assert.equal(s.want(10), false);          // 10 排在 9 后面，不能插队
    assert.equal(s.want(9), true);            // 9 补上
    assert.equal(s.count, 8);
    assert.equal(s.waiting, 1);
    s.release(10);                            // 排队的离开（例如走出放弃距离）
    assert.equal(s.waiting, 0);
    assert.equal(s.has(9), true);
    assert.equal(s.has(3), false);
});

test("追击名额和 MonsterBrain 一起用：9 只狼同时进入仇恨，只有 8 只起手", () => {
    const s = new ChaseSlots(MAX_CHASERS);
    const brains: MonsterBrain[] = [];
    for (let i = 0; i < 9; i++) brains.push(new MonsterBrain(BITER, HALF));
    let started = 0;
    brains.forEach((b, i) => {
        const granted = b.wantsChase(1.5) && s.want(i);
        if (b.tick(0.016, 1.5, granted) === "biteStart") started++;
    });
    assert.equal(started, 8);
    assert.equal(brains[8].chasing, false);
    // 第 1 只死了，交还名额；第 9 只下一帧补上
    brains[0].kill();
    s.release(0);
    const granted = brains[8].wantsChase(1.5) && s.want(8);
    assert.equal(granted, true);
    assert.equal(brains[8].tick(0.016, 1.5, granted), "biteStart");
});

test("怪物表的攻击分配：狼扑咬、小恶魔投石（设计 09 §3），旧的 hp 字段已删除", () => {
    assert.deepEqual(UNIT_DEFS.wolf.attacks, ["bite"]);
    assert.deepEqual(UNIT_DEFS.imp.attacks, ["throw"]);
    assert.deepEqual(UNIT_DEFS.slime.attacks, ["bite"]);
    assert.deepEqual(UNIT_DEFS.ghost.attacks, ["bite"]);
    for (const d of Object.values(UNIT_DEFS)) assert.equal("hp" in d, false);
});

// 复核建议 1：小步长、每步都重新施加僵直时，已开始的前摇仍按 0.6 秒结束（不会被僵直暂停）
test("前摇中每帧都被僵直（连续中箭），仍在 0.6 秒时出手", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.tick(0.01, 1.5, true), "biteStart");
    let t = 0, ev = "none";
    // 每 0.01 秒中一箭（僵直 0.25 秒），一直打到前摇应当结束之后
    while (t < 0.6 + 1e-9 && ev !== "biteEnd") { b.stagger(0.25); ev = b.tick(0.01, 1.5, true); t += 0.01; }
    assert.equal(ev, "biteEnd");
    near(t, 0.6, 0.011);
});
