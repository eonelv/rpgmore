/**
 * core/TimeScale 测试（任务 1.3）：顿帧、子弹时间、叠加取最慢、按真实时间倒计时、结束后恢复 1。
 */
import { test, assert, near } from "./run.ts";
import { TimeScale, TIME_SCALE_SLOTS } from "../../src/core/TimeScale.ts";

const EPS = 1e-9;

test("没有请求时倍率为 1", () => {
  const ts = new TimeScale();
  ts.tick(0.016);
  near(ts.scaled(0.016), 0.016, EPS);
  near(ts.scaledEnemy(0.016), 0.016, EPS);
  assert.equal(ts.active, false);
});

test("顿帧：0.04 秒内接近停住，影响全部玩法和敌人", () => {
  const ts = new TimeScale();
  ts.hitStop(0.04, 0.05);
  ts.tick(0.02);
  near(ts.factor, 0.05, EPS);
  near(ts.scaled(0.02), 0.001, EPS);
  near(ts.scaledEnemy(0.02), 0.001, EPS);
  ts.tick(0.02);
  near(ts.factor, 0.05, EPS);
  ts.tick(0.02);   // 已经结束
  near(ts.factor, 1, EPS);
  assert.equal(ts.active, false);
});

test("帧比顿帧长：按真实时间分段积分，不会整帧冻住", () => {
  const ts = new TimeScale();
  ts.hitStop(0.04, 0);
  ts.tick(0.05);
  // 前 0.04 秒倍率 0，后 0.01 秒倍率 1
  near(ts.scaled(0.05), 0.01, EPS);
  ts.tick(0.05);
  near(ts.scaled(0.05), 0.05, EPS);
});

test("子弹时间：只影响敌人，主角正常", () => {
  const ts = new TimeScale();
  ts.slowMo(0.3, 1);
  ts.tick(0.1);
  near(ts.scaled(0.1), 0.1, EPS);
  near(ts.scaledEnemy(0.1), 0.03, EPS);
});

test("持续时间按真实时间倒计时：1 秒子弹时间在 1 秒真实时间后结束", () => {
  const ts = new TimeScale();
  ts.slowMo(0.3, 1);
  for (let i = 0; i < 9; i++) ts.tick(0.1);   // 0.9 秒
  near(ts.enemyFactorValue, 0.3, 1e-6);
  assert.equal(ts.active, true);
  ts.tick(0.1);   // 1.0 秒（浮点累计可能留下极小的剩余，下一帧一定结束）
  ts.tick(0.1);
  near(ts.enemyFactorValue, 1, EPS);
  assert.equal(ts.active, false);
});

test("叠加取最慢：顿帧和子弹时间同时有效时敌人取较慢的", () => {
  const ts = new TimeScale();
  ts.slowMo(0.3, 1);
  ts.hitStop(0.08, 0.05);
  ts.tick(0.04);
  near(ts.factor, 0.05, EPS);
  near(ts.enemyFactorValue, 0.05, EPS);   // min(0.3, 0.05)
  ts.tick(0.04);
  ts.tick(0.04);   // 顿帧结束，子弹时间还在
  near(ts.factor, 1, EPS);
  near(ts.enemyFactorValue, 0.3, EPS);
});

test("叠加取最慢：两个顿帧取较慢的，不相乘", () => {
  const ts = new TimeScale();
  ts.hitStop(0.1, 0.5);
  ts.hitStop(0.05, 0.2);
  ts.tick(0.05);
  near(ts.factor, 0.2, EPS);
  ts.tick(0.05);   // 较慢的结束，较快的还剩
  near(ts.factor, 0.5, EPS);
  ts.tick(0.05);
  near(ts.factor, 1, EPS);
});

test("同倍率重复请求：剩余时间取较长的，不累加", () => {
  const ts = new TimeScale();
  ts.hitStop(0.08, 0.05);
  ts.hitStop(0.04, 0.05);
  ts.hitStop(0.08, 0.05);
  ts.tick(0.08);
  near(ts.factor, 0.05, EPS);
  ts.tick(0.01);
  near(ts.factor, 1, EPS);
});

test("结束后恢复 1；clear 立即恢复", () => {
  const ts = new TimeScale();
  ts.hitStop(0.04, 0.05);
  ts.slowMo(0.3, 1);
  ts.tick(0.01);
  ts.clear();
  near(ts.factor, 1, EPS);
  near(ts.enemyFactorValue, 1, EPS);
  ts.tick(0.016);
  near(ts.scaled(0.016), 0.016, EPS);
  near(ts.scaledEnemy(0.016), 0.016, EPS);
});

test("无效请求被忽略：倍率 >= 1、时长 <= 0", () => {
  const ts = new TimeScale();
  ts.hitStop(0.1, 1);
  ts.hitStop(0, 0.05);
  ts.slowMo(2, 1);
  ts.tick(0.016);
  assert.equal(ts.active, false);
  near(ts.factor, 1, EPS);
});

test("槽位用满时替换剩余最短的，不抛异常", () => {
  const ts = new TimeScale();
  for (let i = 0; i < TIME_SCALE_SLOTS + 3; i++) ts.hitStop(0.1 + i * 0.01, 0.5 - i * 0.01);
  ts.tick(0.01);
  assert.ok(ts.factor < 0.5);
  for (let i = 0; i < 100; i++) ts.tick(0.01);
  near(ts.factor, 1, EPS);
});
