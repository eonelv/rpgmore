/**
 * 任务 1.4、1.10a 的单元测试：game/actors/MonsterBrain.ts（前摇、扑咬判定、僵直、追击名额、死亡）和 data/Units.ts 的攻击分配。
 * 设计数值用字面量断言（计划修订 #51）：扑咬前摇 0.6 秒（设计 01 §7、设计 09 §2）、徘徊 5 秒放弃（设计 01 §7）、
 * 死亡动画 0.6 秒（设计 01 §6）。
 * 1.10a 第 1 次复核后：game/actors/MonsterControl.ts（ReachTracker、returnStep、ChaseDirector）用假怪物 + 真 MonsterBrain 测接线；
 * Monster 本身用假 Laya 全局 + 假导航网格 + 真 PathService 跑完整的"下水徘徊"场景。
 */
import { test, assert, near } from "./run.ts";
import { ChaseSlots, ChunkSpawnGate, MonsterBrain, BITE_RADIUS, biteCenter, biteHits, returnRegen } from "../../src/game/actors/MonsterBrain.ts";
import { BITE_WINDUP, DEATH_TIME, LOITER_GIVE_UP, RETURN_REGEN_RATE, UNREACHABLE_REAGGRO_CD, UNREACHABLE_REPROVOKE_MAX } from "../../src/data/Monsters.ts";
import { ChaseDirector, DirectedMonster, MonsterAction, ReachTracker, returnStep } from "../../src/game/actors/MonsterControl.ts";
import { ParticlePool, RockManager, rockFlightTime } from "../../src/world/Projectiles.ts";
import { groundY } from "../../src/world/WorldGen.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";
import { quality } from "../../src/core/Quality.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import type { Monster } from "../../src/game/actors/Monster.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";

/** 只会扑咬的怪（仇恨 20 米、放弃 36 米，和狼一样） */
const BITER = { attacks: ["bite"] as const, aggro: 20, leash: 36, throwRange: 10, throwCd: 2.8 };
/** 只会投石的怪（射程 14 米、冷却 2.4 秒，和小恶魔一样） */
const THROWER = { attacks: ["throw"] as const, aggro: 18, leash: 32, throwRange: 14, throwCd: 2.4 };
/** 随机数固定为 0.5：冷却不浮动；初始投石冷却 = 冷却 × 0.75 */
const HALF = () => 0.5;

test("设计数值：扑咬前摇 0.6 秒、死亡动画 0.6 秒（追击上限 8/8/6 在 quality.test.ts）", () => {
    assert.equal(BITE_WINDUP, 0.6);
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
    const s = new ChaseSlots(8);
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

// ---------------- 1.10a：放弃追击（设计 01 §7）、追击名额、活跃怪物上限、投石即将命中时间 ----------------

test("1.10a 设计数值：徘徊 5 秒放弃；回家每秒回 20%（5 秒回满）", () => {
    assert.equal(LOITER_GIVE_UP, 5);
    assert.equal(RETURN_REGEN_RATE, 0.2);
});

test("放弃追击按离出生点的距离：离主角再远也照追，离出生点超过 36 米才放弃", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(25, 0), false);          // 主角在仇恨距离 20 米外
    assert.equal(b.wantsChase(19, 0), true);
    b.tick(0.016, 19, true);
    assert.equal(b.wantsChase(50, 30), true);          // 离主角 50 米（旧规则会放弃），离出生点 30 米：照追
    assert.equal(b.wantsChase(5, 36), true);           // 正好 36 米不放弃
    assert.equal(b.wantsChase(5, 36.01), false);       // 超过 36 米：放弃
    assert.equal(b.returning, true);
    assert.equal(b.chasing, false);
});

test("回家途中：不想追、挨打不记仇；到家后重新按仇恨距离判断", () => {
    const b = new MonsterBrain(BITER, HALF);
    b.provoke();
    assert.equal(b.wantsChase(30, 40), false);         // 被打过，但离出生点 40 米：放弃
    assert.equal(b.returning, true);
    assert.equal(b.provoked, false);
    assert.equal(b.wantsChase(1, 10), false);          // 主角就在身边也不追
    b.provoke();
    assert.equal(b.provoked, false);                   // 回家途中挨打不记仇
    assert.equal(b.tick(0.016, 1, false), "none");     // 没名额，不起手
    b.endReturn();
    assert.equal(b.returning, false);
    assert.equal(b.wantsChase(25, 0), false);          // 到家后：仇恨距离外不追
    assert.equal(b.wantsChase(19, 0), true);
});

test("回家超时 20 秒算到家（路被堵住时不会一直回不去）", () => {
    const b = new MonsterBrain(BITER, HALF);
    b.giveUp();
    for (let i = 0; i < 39; i++) b.tick(0.5, 30, false);
    assert.equal(b.returnTimedOut, false);             // 19.5 秒
    b.tick(0.5, 30, false);
    assert.equal(b.returnTimedOut, true);              // 20 秒
});

test("够不着主角（下水、上山）：loitering 为真的帧才计时，满 5 秒放弃", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(5, 0), true);
    b.reachable = false;
    // 还在路上（没走到最近处）：不计时
    for (let i = 0; i < 20; i++) b.tick(0.5, 5, true, false);
    assert.equal(b.loiter, 0);
    // 走到最近处：开始计时；中间有一帧不计（tick 只按 loitering 累加，不自己延续）
    for (let i = 0; i < 9; i++) b.tick(0.5, 5, true, true);
    b.tick(0.5, 5, true, false);
    near(b.loiter, 4.5, 1e-9);
    assert.equal(b.wantsChase(5, 0), true);            // 4.5 秒，还在徘徊
    b.tick(0.5, 5, true, true);
    near(b.loiter, 5, 1e-9);
    assert.equal(b.wantsChase(5, 0), false);           // 5 秒：放弃
    assert.equal(b.returning, true);
    assert.equal(b.loiter, 0);
});

test("徘徊中主角回到能走到的地方：计时清零，继续追", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(5, 0), true);
    b.reachable = false;
    for (let i = 0; i < 8; i++) b.tick(0.5, 5, true, true);   // 4 秒
    b.reachable = true;
    b.tick(0.5, 5, true, true);
    assert.equal(b.loiter, 0);
    b.reachable = false;
    for (let i = 0; i < 8; i++) b.tick(0.5, 5, true, true);   // 又 4 秒
    assert.equal(b.wantsChase(5, 0), true);
});

test("主角倒地：正在追、被打过的放弃；没在追的不追也不回家", () => {
    const chaser = new MonsterBrain(BITER, HALF);
    assert.equal(chaser.wantsChase(5, 0), true);
    chaser.tick(0.016, 5, true);
    assert.equal(chaser.wantsChase(5, 0, true), false);
    assert.equal(chaser.returning, true);

    const angry = new MonsterBrain(BITER, HALF);
    angry.provoke();
    assert.equal(angry.wantsChase(30, 0, true), false);
    assert.equal(angry.returning, true);

    const idle = new MonsterBrain(BITER, HALF);
    assert.equal(idle.wantsChase(5, 0, true), false);   // 主角倒在仇恨范围内也不追
    assert.equal(idle.returning, false);
    assert.equal(idle.wantsChase(5, 0, false), true);   // 复活后照常
});

test("放弃追击当帧释放追击名额，排队的补上（MonsterManager 的调用方式）", () => {
    const s = new ChaseSlots(1);
    const a = new MonsterBrain(BITER, HALF), b = new MonsterBrain(BITER, HALF);
    const step = (br: MonsterBrain, id: number, home: number) => {
        let g = false;
        if (br.wantsChase(5, home)) g = s.want(id); else s.release(id);
        br.tick(0.016, 5, g);
        return g;
    };
    assert.equal(step(a, 1, 0), true);
    assert.equal(step(b, 2, 0), false);
    assert.equal(s.waiting, 1);
    assert.equal(step(a, 1, 40), false);              // a 离出生点 40 米：放弃，交还名额
    assert.equal(s.has(1), false);
    assert.equal(step(b, 2, 0), true);                // b 补上
    assert.equal(step(a, 1, 0), false);               // a 回家途中不再排队
    assert.equal(s.waiting, 0);
});

test("前摇中放弃追击：下一帧取消前摇（收起预警圈）", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(1.5, 0), true);
    assert.equal(b.tick(0.016, 1.5, true), "biteStart");
    assert.equal(b.wantsChase(1.5, 40), false);
    assert.equal(b.tick(0.016, 1.5, false), "cancel");
});

test("回家回血：每秒 20% 最大生命，不超过上限", () => {
    near(returnRegen(10, 100, 1), 30, 1e-9);
    near(returnRegen(10, 100, 0.5), 20, 1e-9);
    assert.equal(returnRegen(95, 100, 1), 100);
    // 从 0 开始 5 秒回满
    let hp = 0;
    for (let i = 0; i < 50; i++) hp = returnRegen(hp, 90, 0.1);
    near(hp, 90, 1e-9);
});

test("即将命中时间（#62）：扑咬 0.6 秒；投石 = 前摇 0.4 + 石头飞行 0.55 + 距离/15", () => {
    near(rockFlightTime(0), 0.55, 1e-9);
    near(rockFlightTime(15), 1.55, 1e-9);
    near(rockFlightTime(7.5), 1.05, 1e-9);
    const biter = new MonsterBrain(BITER, HALF);
    assert.equal(biter.hitDelay(1.5, rockFlightTime), 0);   // 没在攻击
    biter.tick(0.016, 1.5, true);
    near(biter.hitDelay(1.5, rockFlightTime), 0.6, 1e-9);
    const thrower = new MonsterBrain(THROWER, HALF);
    thrower.tick(1.8, 12, true);                            // 初始冷却 1.8 秒刚好到
    assert.equal(thrower.attack, "throw");
    near(thrower.hitDelay(12, rockFlightTime), 0.4 + 0.55 + 12 / 15, 1e-9);   // 1.75 秒
    near(thrower.hitDelay(12, rockFlightTime), 1.75, 1e-9);
});

test("追击名额的上限可以是函数：上限变小不收回已有名额，降到上限以下才放新的", () => {
    let cap = 8;
    const s = new ChaseSlots(() => cap);
    for (let id = 1; id <= 8; id++) assert.equal(s.want(id), true);
    cap = 6;
    assert.equal(s.max, 6);
    assert.equal(s.want(3), true);                    // 已有的不收回
    assert.equal(s.count, 8);
    s.release(1); s.release(2);
    assert.equal(s.want(9), false);                   // 6 只，已经到上限
    s.release(3);
    assert.equal(s.want(9), true);                    // 5 只 → 补到 6
    assert.equal(s.want(10), false);
    s.clear();
    assert.equal(s.count, 0);
    assert.equal(s.waiting, 0);
});

test("活跃怪物上限：放不下整块就推迟；场上没怪时总是允许", () => {
    let cap = 10;
    const g = new ChunkSpawnGate(() => cap);
    assert.equal(g.admit(0, 15), true);               // 一只都没有：哪怕超过上限也刷
    assert.equal(g.admit(8, 2), true);                // 正好 10
    assert.equal(g.admit(9, 2), false);               // 11 > 10
    cap = 12;
    assert.equal(g.admit(9, 2), true);                // 上限每次现读
});

test("推迟的块：有空位时先补最近的、放得下的；卸载的块取消", () => {
    const g = new ChunkSpawnGate(() => 10);
    g.defer(5, 0, 50, 2);
    g.defer(2, 0, 20, 2);
    g.defer(3, 0, 30, 6);
    g.defer(2, 0, 20, 2);                             // 重复推迟不重复记
    assert.equal(g.count, 3);
    // 主角在 (0.5, 0.5)：离 2 号块最近
    assert.equal(g.nearest(10, 0.5, 0.5), null);      // 满了
    assert.equal(g.nearest(8, 0.5, 0.5)!.key, 20);
    // 6 只的 3 号块要等到场上 ≤ 4 只
    assert.equal(g.drop(20), true);
    assert.equal(g.nearest(8, 0.5, 0.5)!.key, 50);    // 3 号块放不下，跳过它补 5 号
    assert.equal(g.nearest(4, 0.5, 0.5)!.key, 30);
    assert.equal(g.drop(30), true);
    assert.equal(g.drop(30), false);
    assert.equal(g.count, 1);
    g.clear();
    assert.equal(g.count, 0);
    assert.equal(g.nearest(0, 0, 0), null);
});

test("没在追的怪在放弃距离外：不开始追，也不进入回家", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(b.wantsChase(5, 40), false);          // 主角在仇恨范围内，但怪离出生点 40 米
    assert.equal(b.returning, false);
    assert.equal(b.wantsChase(5, 30), true);
});

// ---------------- 1.10a 第 1 次复核后：徘徊计时的开始时机（ReachTracker） ----------------

/** 一帧的 ReachTracker 调用顺序和 Monster.update 一致：reachable → loitering */
function frame(r: ReachTracker, onWalkable: boolean, pathEmpty: boolean, pending: boolean): boolean {
    const reach = r.reachable(onWalkable);
    return r.loitering(reach, pathEmpty, pending);
}

test("徘徊计时：拿到名额的第一帧（还没寻过路、没有路径）不算走到最近处", () => {
    const r = new ReachTracker();
    r.startChase();
    assert.equal(frame(r, false, true, false), false);   // 复核问题 (a)：原来这一帧就开始计
    r.requested("chase");
    assert.equal(frame(r, false, true, true), false);    // 等寻路结果
    r.resolved(true, false);                              // 只到最近处
    assert.equal(r.chaseReached, false);
    assert.equal(frame(r, false, false, false), false);  // 还在路上
    assert.equal(frame(r, false, true, false), true);    // 走完：开始计
    assert.equal(r.hasArrived, true);
});

test("徘徊计时：路上被击退、路上重新寻路不算到达；到岸后被击退照常计时", () => {
    const r = new ReachTracker();
    r.startChase();
    r.requested("chase");
    r.resolved(true, false);
    assert.equal(frame(r, false, false, false), false);
    r.lost();                                             // 复核问题 (b)：路上被箭击退，路径清空
    assert.equal(frame(r, false, true, false), false);
    r.requested("chase");
    assert.equal(frame(r, false, true, true), false);
    r.resolved(true, false);
    assert.equal(frame(r, false, true, false), true);    // 重新走到最近处
    r.lost();                                             // 岸边被击退
    assert.equal(frame(r, false, true, false), true);    // 已经在徘徊：继续计
    r.requested("chase");
    assert.equal(frame(r, false, true, true), true);     // 等寻路结果也继续计
});

test("徘徊计时：主角回到可走的格子立刻清零；再下水要重新走到最近处", () => {
    const r = new ReachTracker();
    r.startChase();
    r.requested("chase");
    r.resolved(true, false);
    assert.equal(frame(r, false, true, false), true);
    assert.equal(frame(r, true, true, false), false);    // 上岸：先按够得着处理
    assert.equal(r.chaseReached, true);
    assert.equal(r.hasArrived, false);
    assert.equal(frame(r, false, true, false), false);   // 又下水：上一次的寻路结果已作废
    r.requested("chase");
    r.resolved(true, false);
    assert.equal(frame(r, false, true, false), true);
    r.startChase();                                       // 新的一次追击：重新开始
    assert.equal(r.hasArrived, false);
});

test("寻路被同步返回、失败的寻路：结果仍然记到这次请求上", () => {
    const r = new ReachTracker();
    r.startChase();
    r.requested("chase");
    r.resolved(false, false);                             // 起点附近都不可走：没有路径
    assert.equal(r.chaseReached, false);
    assert.equal(r.reachable(true), false);               // 主角在可走格子上，但寻路到不了：够不着
    assert.equal(r.atNearest(true, false), true);         // 停在原地就是最近处
    assert.equal(frame(r, true, true, false), true);      // 开始徘徊
});

test("停在最近处、主角在水里不动时不反复寻路；主角移动或上岸时重新寻路", () => {
    const r = new ReachTracker();
    assert.equal(r.needsChaseRepath(true, false, false), true);    // 还没寻过路
    r.requested("chase");
    r.resolved(true, false);
    assert.equal(r.needsChaseRepath(false, false, false), false);  // 路上，主角没动
    assert.equal(r.needsChaseRepath(true, false, false), false);   // 停在岸边，主角在水里没动
    assert.equal(r.needsChaseRepath(true, true, false), true);     // 主角在水里移动了 2 米以上
    assert.equal(r.needsChaseRepath(true, false, true), true);     // 主角上岸
    r.lost();
    assert.equal(r.needsChaseRepath(true, false, false), true);    // 被击退：重新寻路
});

// ---------------- 回家（returnStep）和出生点到不了 ----------------

test("回家：途中每秒回 20%，离出生点 2 米内到家回满；不在回家时不改生命", () => {
    const b = new MonsterBrain(BITER, HALF);
    assert.equal(returnStep(b, 10, 100, 1, 30, false), 10);        // 没在回家
    b.giveUp();
    near(returnStep(b, 10, 100, 1, 30, false), 30, 1e-9);
    assert.equal(b.returning, true);
    near(returnStep(b, 30, 100, 0.5, 2.01, false), 40, 1e-9);
    assert.equal(returnStep(b, 40, 100, 0.016, 2, false), 100);    // 2 米：到家回满
    assert.equal(b.returning, false);
});

test("回家：超时 20 秒、或回家路径已走完（出生点不可走）就算到家", () => {
    const b = new MonsterBrain(BITER, HALF);
    b.giveUp();
    for (let i = 0; i < 40; i++) b.tick(0.5, 30, false);
    assert.equal(returnStep(b, 5, 100, 0.016, 30, false), 100);
    assert.equal(b.returning, false);

    const c = new MonsterBrain(BITER, HALF);
    c.giveUp();
    assert.equal(returnStep(c, 5, 100, 0.1, 6, true), 100);        // 出生点在岩石上：停在 6 米外的最近处
    assert.equal(c.returning, false);
});

test("回家路径：完整的回家寻路走完才算到家；分段寻路、被击退丢路径、还在等结果都不算", () => {
    const r = new ReachTracker();
    assert.equal(r.homePathDone(true, false), false);               // 还没寻过路
    r.requested("home");
    assert.equal(r.homePathDone(true, true), false);                // 等结果
    r.resolved(true, true, true);                                   // 太远，只是一段
    assert.equal(r.homePathDone(true, false), false);
    r.requested("home");
    r.resolved(true, false);                                        // 出生点不可走：走到最近处
    assert.equal(r.homePathDone(false, false), false);              // 还在路上
    r.lost();                                                       // 被击退
    assert.equal(r.homePathDone(true, false), false);
    r.requested("home");
    r.resolved(true, false);
    assert.equal(r.homePathDone(true, false), true);
    r.requested("wander");
    assert.equal(r.homePathDone(true, false), false);
});

// ---------------- 因够不着放弃后的冷静期（复核必须修改 2） ----------------

test("1.10a 复核后设计数值：冷静期 30 秒（主角在可走格子上时）、冷静期里被打最多重新追 1 次", () => {
    assert.equal(UNREACHABLE_REAGGRO_CD, 30);
    assert.equal(UNREACHABLE_REPROVOKE_MAX, 1);
});

/** 追到够不着并放弃：徘徊满 5 秒 */
function loiterUntilGiveUp(b: MonsterBrain, onWalkable: boolean) {
    assert.equal(b.wantsChase(10, 0, false, onWalkable), true);
    b.reachable = false;
    for (let i = 0; i < 10; i++) { b.tick(0.5, 10, true, true); b.wantsChase(10, 0, false, onWalkable); }
    assert.equal(b.returning, true);
}

test("因够不着放弃、主角还在水里：到家后仇恨距离内也不再追，主角上岸后恢复", () => {
    const b = new MonsterBrain(BITER, HALF);
    loiterUntilGiveUp(b, false);
    assert.equal(b.calmUntilLand, true);
    b.endReturn();
    for (let i = 0; i < 120; i++) {                                  // 60 秒
        assert.equal(b.wantsChase(10, 0, false, false), false);
        b.tick(0.5, 10, false);
    }
    assert.equal(b.wantsChase(10, 0, false, true), true);           // 上岸
    assert.equal(b.calm, false);
});

test("因够不着放弃、主角站在可走的格子上（岛上）：30 秒冷静期，到时恢复", () => {
    const b = new MonsterBrain(BITER, HALF);
    loiterUntilGiveUp(b, true);
    assert.equal(b.calmUntilLand, false);
    near(b.calmLeft, 30, 1e-9);
    b.endReturn();
    for (let i = 0; i < 59; i++) { assert.equal(b.wantsChase(10, 0), false); b.tick(0.5, 10, false); }
    assert.equal(b.wantsChase(10, 0), false);                        // 29.5 秒
    b.tick(0.5, 10, false);
    assert.equal(b.wantsChase(10, 0), true);                         // 30 秒
});

test("冷静期里被打：第 1 次照追，之后挨打不追；冷静期结束后被打照常", () => {
    const b = new MonsterBrain(BITER, HALF);
    loiterUntilGiveUp(b, false);
    b.endReturn();
    b.provoke();
    assert.equal(b.provoked, true);
    assert.equal(b.wantsChase(10, 0, false, false), true);          // 被射中回头追（第 1 次）
    loiterUntilGiveUp(b, false);                                     // 又追到岸边徘徊 5 秒放弃
    b.endReturn();
    b.provoke();
    assert.equal(b.provoked, false);                                 // 用完：不再追
    assert.equal(b.wantsChase(10, 0, false, false), false);
    b.wantsChase(10, 0, false, true);                                // 主角上岸：冷静期结束
    b.provoke();
    assert.equal(b.provoked, true);
});

test("其他原因放弃（离出生点太远、主角倒地）不进入冷静期", () => {
    const a = new MonsterBrain(BITER, HALF);
    a.provoke();
    a.wantsChase(5, 40, false, false);
    assert.equal(a.returning, true);
    assert.equal(a.calm, false);
    const d = new MonsterBrain(BITER, HALF);
    d.reachable = false;
    d.wantsChase(5, 0);
    for (let i = 0; i < 10; i++) d.tick(0.5, 5, true, true);
    d.wantsChase(5, 0, true, false);                                 // 徘徊满了，但主角同时倒地：按倒地处理
    assert.equal(d.calm, false);
    d.kill();
    assert.equal(d.calm, false);
});

// ---------------- 接线：ChaseDirector（MonsterManager 每帧对每只怪调用） ----------------

/** 假怪物：真 MonsterBrain，update 只调用 tick 并记录参数（就是 Monster.update 对 brain 做的事） */
class FakeMonster implements DirectedMonster<null> {
    readonly brain: MonsterBrain;
    windupStarted = false;
    homeDist = 0;
    lastGranted: boolean | null = null;
    lastOnWalkable: boolean | null = null;
    constructor(readonly id: number, readonly pos: { x: number; z: number }, cfg = BITER) {
        this.brain = new MonsterBrain(cfg, HALF);
    }
    update(dt: number, _p: { x: number; z: number }, dist: number, _paths: null, granted: boolean, onWalkable: boolean): MonsterAction {
        this.lastGranted = granted;
        this.lastOnWalkable = onWalkable;
        const ev = this.brain.tick(dt, dist, granted);
        this.windupStarted = ev === "biteStart" || ev === "throwStart";
        return "none";
    }
}

const LAND = () => true;

test("ChaseDirector：想追就拿名额，放弃的那一帧交还名额，排队的下一帧补上", () => {
    const d = new ChaseDirector(LAND, new ChaseSlots(1));
    const a = new FakeMonster(1, { x: 5, z: 0 }), b = new FakeMonster(2, { x: 6, z: 0 });
    const player = { x: 0, z: 0 };
    d.step(a, 0.016, player, null);
    d.step(b, 0.016, player, null);
    assert.equal(a.lastGranted, true);
    assert.equal(b.lastGranted, false);
    assert.equal(d.slots.count, 1);
    assert.equal(d.slots.waiting, 1);
    a.homeDist = 40;                                                 // a 跑出放弃距离
    d.step(a, 0.016, player, null);
    assert.equal(a.lastGranted, false);
    assert.equal(a.brain.returning, true);
    assert.equal(d.slots.has(1), false);                             // 同一帧释放
    d.step(b, 0.016, player, null);
    assert.equal(b.lastGranted, true);
    d.remove(2);
    assert.equal(d.slots.count, 0);
});

test("ChaseDirector：主角倒地时追击的怪全部放弃并交还名额", () => {
    const d = new ChaseDirector(LAND, new ChaseSlots(8));
    const ms = [1, 2, 3].map(id => new FakeMonster(id, { x: id, z: 0 }));
    const player = { x: 0, z: 0 };
    for (const m of ms) d.step(m, 0.016, player, null);
    assert.equal(d.slots.count, 3);
    d.playerState = { dead: true };
    for (const m of ms) d.step(m, 0.016, player, null);
    assert.equal(d.slots.count, 0);
    for (const m of ms) assert.equal(m.brain.returning, true);
});

test("ChaseDirector：主角站的格子是否可走按主角位置查，传给怪物", () => {
    const d = new ChaseDirector((x) => x < 10, new ChaseSlots(8));
    const m = new FakeMonster(1, { x: 5, z: 0 });
    d.step(m, 0.016, { x: 12, z: 0 }, null);
    assert.equal(m.lastOnWalkable, false);
    d.step(m, 0.016, { x: 8, z: 0 }, null);
    assert.equal(m.lastOnWalkable, true);
});

test("ChaseDirector：前摇开始那一帧通知即将命中时间（扑咬 0.6，投石 0.4 + 0.55 + 距离/15）", () => {
    const got: number[] = [];
    const d = new ChaseDirector(LAND, new ChaseSlots(8));
    d.onWindup = t => got.push(t);
    const biter = new FakeMonster(1, { x: 1.5, z: 0 });
    d.step(biter, 0.016, { x: 0, z: 0 }, null);
    assert.equal(got.length, 1);
    near(got[0], 0.6, 1e-9);
    d.step(biter, 0.016, { x: 0, z: 0 }, null);                     // 前摇中：不再通知
    assert.equal(got.length, 1);
    const thrower = new FakeMonster(2, { x: 12, z: 0 }, THROWER);
    d.step(thrower, 1.8, { x: 0, z: 0 }, null);                     // 初始冷却 1.8 秒刚好到
    assert.equal(got.length, 2);
    near(got[1], 1.75, 1e-9);
});

test("ChaseDirector：notifyWindup = false 时前摇开始也不通知（5.C 复核 M1：被影分身引走的怪不提醒主角）", () => {
    const got: number[] = [];
    const d = new ChaseDirector(LAND, new ChaseSlots(8));
    d.onWindup = t => got.push(t);
    const biter = new FakeMonster(1, { x: 1.5, z: 0 });
    d.step(biter, 0.016, { x: 0, z: 0 }, null, false);
    assert.equal(biter.windupStarted, true);                         // 前摇照常开始
    assert.equal(got.length, 0);                                     // 只是不通知
    const other = new FakeMonster(2, { x: 1.5, z: 0 });
    d.step(other, 0.016, { x: 0, z: 0 }, null);                     // 默认参数照旧通知
    assert.equal(got.length, 1);
});

test("ChaseDirector：默认名额上限按画质档位（低档 6）", () => {
    quality.set("low");
    try {
        const d = new ChaseDirector(LAND);
        for (let id = 1; id <= 8; id++) d.step(new FakeMonster(id, { x: 5, z: 0 }), 0.016, { x: 0, z: 0 }, null);
        assert.equal(d.slots.count, 6);
        assert.equal(d.slots.waiting, 2);
    } finally { quality.reset(); }
});

// ---------------- 接线：真实的 MonsterManager + Monster + PathService（假 Laya 全局、假导航网格） ----------------

/**
 * 什么都接受的假 Laya：任何属性、调用、new 都返回它自己。Monster、MonsterManager 只在构造模型、材质、预警圈时碰 Laya，
 * 决策和移动是纯逻辑，所以可以在 Node 里跑真实代码。用完恢复原来的全局（camera.test.ts 同样做法）
 */
const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});
function withFakeLaya(fn: () => void) {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    try { fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
}

/** 格子 gx >= 10（世界 x >= 20 米）是水，-20 < gx、|gz| < 20 以外不可走；岸边最近的可走格子中心 x = 19 */
class Lake extends NavGrid {
    walkable(gx: number, gz: number) { return gx < 10 && gx > -20 && Math.abs(gz) < 20; }
    /** 全是草地（石头不会撞到真实世界生成的树和岩石） */
    kind(_gx: number, _gz: number) { return 0; }
}

interface Rig { mm: MonsterManager; paths: PathService; nav: Lake; }
/** 在 (x, 1) 放 count 只 kind（刷怪半径 0.5，都刷在同一格），返回管理器 */
function rig(kind: string, x: number, count: number): Rig {
    const nav = new Lake();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "t", kind, x, z: 1, count, radius: 0.5, clearRandom: true });
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    mm.spawnForChunk(0, 0);
    assert.equal(mm.monsters.length, count);
    return { mm, paths, nav };
}
function tick(r: Rig, player: { x: number; z: number }, frames = 1) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(1 / 60, player); }
}

test("接线：MonsterManager 的追击名额按画质档位（低档 6），主角倒地时全部放弃并交还名额", () => withFakeLaya(() => {
    quality.set("low");
    const r = rig("wolf", 3, 9);
    tick(r, { x: 8, z: 1 }, 2);
    assert.equal(r.mm.chasingCount, 6);
    r.mm.playerState = { dead: true };
    tick(r, { x: 8, z: 1 });
    assert.equal(r.mm.chasingCount, 0);
    for (const m of r.mm.monsters) assert.equal(m.state === "chase", false);
    tick(r, { x: 8, z: 1 }, 60);
    assert.equal(r.mm.chasingCount, 0);                              // 倒地期间不重新追
    r.mm.destroy();
}));

test("接线：MonsterManager 放弃的那一帧交还名额（狼跑出 36 米放弃距离），排队的补上", () => withFakeLaya(() => {
    quality.set("low");
    const r = rig("wolf", 3, 7);
    tick(r, { x: 8, z: 1 }, 2);
    assert.equal(r.mm.chasingCount, 6);
    const chaser = r.mm.monsters.find(m => m.state === "chase")!;
    chaser.pos.x = -40;                                              // 离出生点 43 米
    tick(r, { x: 8, z: 1 });
    assert.equal(chaser.brain.returning, true);
    tick(r, { x: 8, z: 1 });
    assert.equal(r.mm.chasingCount, 6);                              // 第 7 只补上
    assert.equal(r.mm.monsters.filter(m => m.state === "chase").length, 6);
    r.mm.destroy();
}));

test("接线：onWindup 收到的即将命中时间：狼扑咬 0.6 秒，小恶魔投石 = 0.4 + 0.55 + 距离/15", () => withFakeLaya(() => {
    const w = rig("wolf", 3, 1);
    const wolfGot: number[] = [];
    w.mm.onWindup = t => wolfGot.push(t);
    tick(w, { x: 4, z: 1 }, 30);
    assert.ok(wolfGot.length >= 1);
    near(wolfGot[0], 0.6, 1e-9);
    w.mm.destroy();

    const i = rig("imp", 3, 1);
    const imp = i.mm.monsters[0];
    const player = { x: 15, z: 1 };
    const got: { t: number; d: number }[] = [];
    i.mm.onWindup = t => got.push({ t, d: Math.hypot(player.x - imp.pos.x, player.z - imp.pos.z) });
    tick(i, player, 240);                                            // 初始冷却最多 2.4 秒
    assert.ok(got.length >= 1);
    near(got[0].t, 0.4 + 0.55 + got[0].d / 15, 1e-6);
    assert.ok(got[0].t > 0.95);                                      // 一定比只算前摇（0.4）长
    i.mm.destroy();
}));

test("分身吸引（5.C 第二次复核建议 4）：被引走的狼扑咬打分身，不提醒主角、不伤主角（主角和分身站在一起）", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    const hurts: number[] = [], winds: number[] = [];
    r.mm.hurtPlayer = d => hurts.push(d);
    r.mm.onWindup = t => winds.push(t);
    const spot = { x: 4, z: 1 };
    r.mm.lure = () => spot;
    tick(r, spot, 180);
    assert.deepEqual(hurts, []);
    assert.deepEqual(winds, []);
    r.mm.destroy();
}));

test("分身吸引（5.C 第二次复核建议 1）：被引走的枫叶精自爆照常提醒（即将命中 1 秒），主角在爆炸范围内照样受伤", () => withFakeLaya(() => {
    const r = rig("mapleSprite", 3, 1);
    const hurts: number[] = [], winds: number[] = [];
    r.mm.hurtPlayer = d => hurts.push(d);
    r.mm.onWindup = t => winds.push(t);
    const spot = { x: 4, z: 1 };
    r.mm.lure = () => spot;
    tick(r, { x: 4.5, z: 1 }, 180);
    assert.equal(winds.length, 1);
    near(winds[0], 1.0, 1e-9);
    assert.equal(hurts.length, 1);
    r.mm.destroy();
}));

test("分身吸引（5.C 第二次复核建议 2）：投石前摇开始时被引走、出手前分身消失：不扔石头，预警圈收起；之后的投石照常提醒并扔向主角", () => withFakeLaya(() => {
    const r = rig("imp", 3, 1);
    const imp = r.mm.monsters[0];
    let throws = 0;
    const winds: number[] = [];
    r.mm.onThrow = () => throws++;
    r.mm.onWindup = t => winds.push(t);
    const player = { x: 12, z: 1 };
    let decoy: { x: number; z: number } | null = { x: 12, z: 1 };
    r.mm.lure = () => decoy;
    let f = 0;
    while (imp.brain.attack !== "throw" && f++ < 300) tick(r, player);
    assert.equal(imp.brain.attack, "throw", "被引走时开始投石前摇");
    assert.deepEqual(winds, []);                                     // 打分身：不提醒
    decoy = null;                                                    // 分身消失
    f = 0;
    while (imp.brain.attack !== null && f++ < 120) tick(r, player);
    assert.equal(imp.brain.attack, null);
    assert.equal(throws, 0, "开始时打的是分身，出手时不扔向主角");
    assert.equal(imp.takeTelegraph(), null, "预警圈已经收起");
    tick(r, player, 300);                                            // 之后不再被引走：照常提醒、扔石头
    assert.ok(winds.length >= 1);
    assert.ok(throws >= 1);
    r.mm.destroy();
}));

/** 跑 seconds 秒，记录追击次数、放弃次数、每次从走到最近处到放弃的时间 */
function lakeRun(kind: string, homeX: number, player: { x: number; z: number }, seconds: number, shootEvery: number | null) {
    const r = rig(kind, homeX, 1);
    const m: Monster = r.mm.monsters[0];
    let chases = 0, giveUps = 0, wasChase = false, wasReturning = false, nextShot = shootEvery ?? Infinity, t = 0;
    let arriveT = -1, shore = false;
    const loiters: number[] = [], hpAtGiveUp: number[] = [], hpAtHome: number[] = [], shoreAtGiveUp: boolean[] = [];
    for (let i = 0; i < seconds * 60; i++) {
        t += 1 / 60;
        tick(r, player);
        const chasing = m.state === "chase";
        if (chasing && !wasChase) { chases++; shore = false; }
        // 到岸：走进离水最近的那一格（格子 9，x 在 18~20 米；在这之前都还在路上）
        if (chasing && !shore && m.pos.x >= 18) { shore = true; arriveT = t; }
        if (m.brain.returning && !wasReturning) {
            giveUps++;
            loiters.push(t - arriveT);
            shoreAtGiveUp.push(shore);
            hpAtGiveUp.push(m.hp);
        }
        if (wasReturning && !m.brain.returning) hpAtHome.push(m.hp);
        wasChase = chasing; wasReturning = m.brain.returning;
        if (t >= nextShot) {
            nextShot += shootEvery!;
            m.hurt(Math.min(5, m.hp - 1));                          // 箭：扣血 + 记仇（不打死）
            m.knockback(-1, 0, 0.3);                                 // 普通命中的击退（data/Feedback 的 normal）
        }
    }
    r.mm.destroy();
    return { chases, giveUps, loiters, hpAtGiveUp, hpAtHome, shoreAtGiveUp, maxHp: m.stats.maxHp };
}

test("场景：离岸 3 秒路程的幽灵（复核必须修改 1），到岸后徘徊满 5 秒才放弃；60 秒内只来回一次，到家回满", () => withFakeLaya(() => {
    const res = lakeRun("ghost", 3, { x: 23, z: 1 }, 60, null);
    assert.equal(res.chases, 1);
    assert.equal(res.giveUps, 1);
    assert.ok(res.loiters[0] >= 5, `到岸后徘徊了 ${res.loiters[0].toFixed(2)} 秒`);
    assert.ok(res.loiters[0] < 5.5, `到岸后徘徊了 ${res.loiters[0].toFixed(2)} 秒`);
    assert.deepEqual(res.shoreAtGiveUp, [true]);
    assert.deepEqual(res.hpAtHome, [res.maxHp]);
}));

test("场景：主角站在水里每 0.6 秒射一箭，也要到岸徘徊满 5 秒；回家途中回血、到家回满；180 秒内最多来回 2 次", () => withFakeLaya(() => {
    const res = lakeRun("ghost", 3, { x: 23, z: 1 }, 180, 0.6);
    assert.ok(res.giveUps >= 1);
    assert.ok(res.chases <= 2, `追了 ${res.chases} 次`);
    assert.ok(res.giveUps <= 2);
    for (const l of res.loiters) assert.ok(l >= 5, `到岸后徘徊了 ${l.toFixed(2)} 秒`);
    assert.ok(res.shoreAtGiveUp.every(s => s), "每次都是走到岸边才放弃，没有在路上放弃");
    assert.ok(res.hpAtGiveUp[0] < res.maxHp);                         // 挨了箭
    assert.equal(res.hpAtHome[0], res.maxHp);
}));

test("场景：出生点离岸 4 米、主角在离出生点 10 米的水里（复核必须修改 2），60 秒内只追 1 次", () => withFakeLaya(() => {
    const res = lakeRun("wolf", 15, { x: 25, z: 1 }, 60, null);
    assert.equal(res.chases, 1);
    assert.equal(res.giveUps, 1);
    assert.ok(res.loiters[0] >= 5);
}));

test("接线：回家途中每帧回血（Monster 调用 returnStep）", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    const m = r.mm.monsters[0];
    m.hp = 10;
    tick(r, { x: 8, z: 1 }, 2);
    m.pos.x = -40;                                                   // 跑出放弃距离：开始回家
    tick(r, { x: 8, z: 1 });
    assert.equal(m.brain.returning, true);
    const before = m.hp;
    tick(r, { x: 8, z: 1 }, 30);                                     // 0.5 秒：回 10%
    near(m.hp - before, m.stats.maxHp * 0.2 * 0.5, m.stats.maxHp * 0.01);
    r.mm.destroy();
}));

test("接线：出生点本身不可走时，回家寻路走完就算到家，不再每 0.4 秒重试", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    const m = r.mm.monsters[0] as Monster & { home: { x: number; z: number } };
    // 把出生点挪到水里 10 米处（附近 6 格内没有可走格子）
    (m.home as { x: number }).x = 40;
    m.brain.giveUp();
    let solvedBefore = r.paths.totalSolved;
    tick(r, { x: -30, z: 1 }, 60 * 6);
    assert.equal(m.brain.returning, false);                           // 停在岸边算到家（不是等 20 秒超时）
    assert.ok(r.paths.totalSolved - solvedBefore <= 3, `寻路 ${r.paths.totalSolved - solvedBefore} 次`);
    r.mm.destroy();
}));

/** 只有 x/y/z 和 setValue 的假 Vector3（石头的位置要真的能读写） */
class FakeV3 {
    constructor(public x = 0, public y = 0, public z = 0) { }
    setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }
}

test("接线：RockManager 扔出的石头按 rockFlightTime 飞到主角处（15 米 1.55 秒），和 onWindup 的估算一致", () => withFakeLaya(() => {
    (globalThis as any).Laya = new Proxy(LAYA_STUB, { get: (t, k) => (k === "Vector3" ? FakeV3 : t[k]) });
    const nav = new Lake();
    const rocks = new RockManager(LAYA_STUB, nav, new ParticlePool(LAYA_STUB, LAYA_STUB));
    const fx = -10, fz = 1, tx = 5, tz = 1;
    const ty = groundY(tx, tz) + 0.8;
    rocks.throw(fx, groundY(fx, fz) + 1.4, fz, tx, ty, tz, 7);
    let t = 0, dmg = 0;
    while (dmg === 0 && t < 5) { t += 1 / 120; dmg = rocks.update(1 / 120, tx, ty, tz); }
    assert.equal(dmg, 7);
    near(t, rockFlightTime(15), 0.05);
    near(t, 1.55, 0.05);
}));

test("5.6b 诱饵（lures：双影第二个分身、绊索陷阱「诱饵」）：r 米内的狼被引走，不提醒、不伤主角", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    const hurts: number[] = [], winds: number[] = [];
    r.mm.hurtPlayer = d => hurts.push(d);
    r.mm.onWindup = t => winds.push(t);
    const spot = { x: 4, z: 1 };
    r.mm.lures = add => add(spot.x, spot.z, 10);
    tick(r, spot, 180);
    assert.deepEqual(hurts, []);
    assert.deepEqual(winds, []);
    r.mm.destroy();
}));

test("5.6b 诱饵：狼在诱饵半径外不被引走，照常扑咬主角", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    const hurts: number[] = [];
    r.mm.hurtPlayer = d => hurts.push(d);
    const spot = { x: 4, z: 1 };
    r.mm.lures = add => add(spot.x, spot.z, 0.5);   // 狼离诱饵 1 米 > 0.5
    tick(r, spot, 180);
    assert.ok(hurts.length >= 1);
    r.mm.destroy();
}));

test("5.6b 后跃「迷雾」：主角在烟雾里时没在追的狼不因仇恨距离开始追；出烟后开始追，再进烟雾也照追", () => withFakeLaya(() => {
    const r = rig("wolf", 3, 1);
    let hidden = true;
    r.mm.playerHidden = () => hidden;
    const player = { x: 8, z: 1 };
    tick(r, player, 30);
    assert.equal(r.mm.chasingCount, 0);
    hidden = false;
    tick(r, player, 2);
    assert.equal(r.mm.chasingCount, 1);
    hidden = true;
    tick(r, player, 30);
    assert.equal(r.mm.chasingCount, 1);
    r.mm.destroy();
}));

test("5.6b 鹰眼「洞察」：revealRadius 内的白天幽灵 hidden = false；半径外、或半径为 0 时照常隐身", () => withFakeLaya(() => {
    const r = rig("ghost", 3, 1);
    const g = r.mm.monsters[0];
    let rr = 0;
    r.mm.revealRadius = () => rr;
    tick(r, { x: -30, z: 1 }, 2);
    assert.equal(g.mods.hidden, true);
    rr = 30;
    tick(r, { x: -20, z: 1 }, 1);   // 离幽灵约 23 米
    assert.equal(g.mods.hidden, false);
    rr = 10;
    tick(r, { x: -20, z: 1 }, 1);
    assert.equal(g.mods.hidden, true);
    rr = 0;
    tick(r, { x: 3, z: 1 }, 1);
    assert.equal(g.mods.hidden, true);
    r.mm.destroy();
}));
