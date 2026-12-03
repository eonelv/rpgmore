/**
 * 任务 5.2 灵视的测试（设计 05 §4.4）。
 * 期望值都是设计文档的字面量，不从被测模块 import 常量再断言常量。
 */
import { test, assert } from "./run.ts";
import { SpiritSight } from "../../src/game/world/SpiritSight.ts";
import { events } from "../../src/core/GameEvents.ts";
import { isWalkableFor, Cell } from "../../src/world/WorldConfig.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";

/** 假灵息：value 和 drain（扣到 0 为止） */
function fakeStamina(value: number) {
  return { value, drain(n: number) { const u = Math.min(this.value, Math.max(0, n)); this.value -= u; return u; } };
}

/** 能力位（和 data/Abilities 的 ABILITY_BITS 一致：swim 1<<2、climb 1<<4、spiritSight 1<<5；写字面量） */
const SWIM = 4, CLIMB = 16, SIGHT = 32;

/** 收集 spiritSightToggled 事件，用完注销 */
function watch() {
  const got: boolean[] = [];
  const fn = (e: { active: boolean }) => got.push(e.active);
  events.on("spiritSightToggled", null, fn);
  return { got, off: () => events.off("spiritSightToggled", null, fn) };
}

test("默认关着；toggle 打开并发 spiritSightToggled(true)，再 toggle 关闭并发 false", () => {
  const ss = new SpiritSight();
  const w = watch();
  assert.equal(ss.active, false);
  ss.toggle();
  assert.equal(ss.active, true);
  ss.toggle();
  assert.equal(ss.active, false);
  w.off();
  assert.deepEqual(w.got, [true, false]);
});

test("开着时每秒扣 5 灵息：注入的灵息对象 1 秒后从 100 变成 95", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(100);
  ss.setStamina(stamina);
  ss.toggle();
  ss.update(1);
  assert.equal(stamina.value, 95);
  assert.equal(ss.active, true);
});

test("灵息耗尽自动关闭：20 点灵息开着跑 4 秒，扣到 0 并自动关闭、发 false 事件", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(20);
  ss.setStamina(stamina);
  const w = watch();
  ss.toggle();
  ss.update(4);
  w.off();
  assert.equal(stamina.value, 0);
  assert.equal(ss.active, false);
  assert.deepEqual(w.got, [true, false]);
});

test("grant：原本关着，免费 5 秒到期自动关；期间不扣灵息", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(100);
  ss.setStamina(stamina);
  ss.grant(5);
  assert.equal(ss.active, true);
  ss.update(6);
  assert.equal(ss.active, false);
  assert.equal(stamina.value, 100);
});

test("grant：主角已经手动开着，免费期到了不关，之后接着每秒扣 5 灵息（5.C 复核 S6）", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(100);
  ss.setStamina(stamina);
  ss.toggle();
  ss.grant(5);
  ss.update(6);
  assert.equal(ss.active, true);
  assert.equal(stamina.value, 100);
  ss.update(1);
  assert.equal(stamina.value, 95);
  assert.equal(ss.active, true);
});

test("grant：免费期内手动关掉，再开按正常规则耗灵息，之后到期也不会被关", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(100);
  ss.setStamina(stamina);
  ss.grant(5);
  ss.toggle();                    // 手动关
  assert.equal(ss.active, false);
  ss.toggle();                    // 再开：耗灵息
  ss.update(1);
  assert.equal(stamina.value, 95);
  ss.update(10);
  assert.equal(ss.active, true);
});

test("灵息已经是 0 时 toggle 打不开，也不发事件", () => {
  const ss = new SpiritSight();
  ss.setStamina(fakeStamina(0));
  const w = watch();
  ss.toggle();
  w.off();
  assert.equal(ss.active, false);
  assert.deepEqual(w.got, []);
});

test("没注入灵息时开着不消耗、不自动关闭", () => {
  const ss = new SpiritSight();
  ss.toggle();
  ss.update(10);
  assert.equal(ss.active, true);
});

test("关着时 update 不扣灵息", () => {
  const ss = new SpiritSight();
  const stamina = fakeStamina(100);
  ss.setStamina(stamina);
  ss.update(5);
  assert.equal(stamina.value, 100);
});

test("灵桥、灵门：不带灵视位不可走，带灵视位（32）可走", () => {
  assert.equal(isWalkableFor(Cell.SpiritBridge, 0), false);
  assert.equal(isWalkableFor(Cell.SpiritGate, 0), false);
  assert.equal(isWalkableFor(Cell.SpiritBridge, SIGHT), true);
  assert.equal(isWalkableFor(Cell.SpiritGate, SIGHT), true);
  // 只带游泳、攀爬时灵桥灵门仍然不可走
  assert.equal(isWalkableFor(Cell.SpiritBridge, SWIM | CLIMB), false);
  assert.equal(isWalkableFor(Cell.SpiritGate, SWIM | CLIMB), false);
});

test("不带灵视位时水和山的判断与改动前一致：水要游泳位、山要攀爬位，其他位不影响", () => {
  assert.equal(isWalkableFor(Cell.Water, 0), false);
  assert.equal(isWalkableFor(Cell.Water, SWIM), true);
  assert.equal(isWalkableFor(Cell.Water, SIGHT), false);
  assert.equal(isWalkableFor(Cell.Mountain, 0), false);
  assert.equal(isWalkableFor(Cell.Mountain, CLIMB), true);
  assert.equal(isWalkableFor(Cell.Mountain, SIGHT), false);
  // 带灵视位不改变草地、岩石的判断
  assert.equal(isWalkableFor(Cell.Grass, SIGHT), true);
  assert.equal(isWalkableFor(Cell.Rock, SIGHT), false);
});

test("接真的 Stamina（批次 B 复核退回 2）：开着灵视时灵息不恢复，50 点开 10 秒（每帧 1/60）剩 0 并自动关闭", () => {
  const ss = new SpiritSight();
  const st = new Stamina();
  st.value = 50;
  ss.setStamina(st);
  ss.toggle();
  for (let i = 0; i < 600; i++) { ss.update(1 / 60); st.update(1 / 60); }
  assert.equal(ss.active, false);
  assert.ok(st.value < 5, `灵视耗尽后才开始恢复，实际 ${st.value}`);
});
