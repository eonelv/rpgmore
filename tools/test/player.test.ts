/**
 * 任务 1.2 玩家动作的纯逻辑测试：蓄力 → ShotInfo、翻滚、极限闪避窗口、灵息、大招能量。
 * 期望值都是设计文档的字面量（设计 01 §4、§5、§9，设计 05 §3；计划 §3.4、计划修订 #51），不从被测模块 import 常量。
 */
import { test, assert, near } from "./run.ts";
import { isPerfectRelease, shotFromCharge, ChargeTimer } from "../../src/game/actors/Charge.ts";
import { DodgeControl, DodgeMotion, IncomingHits } from "../../src/game/actors/Dodge.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";
import { UltimateEnergy } from "../../src/game/combat/UltimateEnergy.ts";
import { events } from "../../src/core/GameEvents.ts";
import { PlayerMovement } from "../../src/game/actors/PlayerMovement.ts";
import type { ShotInfo } from "../../src/world/Targets.ts";

const EPS = 1e-9;
const shot = (): ShotInfo => ({ charge: -1, perfect: true, pierce: -1, skillMul: -1 });

// ---------------- 蓄力（设计 01 §4） ----------------

test("蓄力 0 秒和 0.29 秒：普攻 { 0, false, 0, 1 }", () => {
  assert.deepEqual(shotFromCharge(0, shot()), { charge: 0, perfect: false, pierce: 0, skillMul: 1, heavy: false, charged: false });
  assert.deepEqual(shotFromCharge(0.29, shot()), { charge: 0, perfect: false, pierce: 0, skillMul: 1, heavy: false, charged: false });
});

test("蓄力 0.3 秒：150%，穿透 1", () => {
  const s = shotFromCharge(0.3, shot());
  near(s.skillMul, 1.5, EPS);
  assert.equal(s.pierce, 1);
  assert.equal(s.perfect, false);
  near(s.charge, 0.3, EPS);
});

test("蓄力 0.65 秒：线性插值 225%，穿透 1", () => {
  const s = shotFromCharge(0.65, shot());
  near(s.skillMul, 2.25, 1e-9);
  assert.equal(s.pierce, 1);
});

test("蓄力 0.999 秒：接近 300%，仍然穿透 1", () => {
  const s = shotFromCharge(0.999, shot());
  near(s.skillMul, 3, 0.01);
  assert.equal(s.pierce, 1);
});

test("蓄力 1.0 秒（满蓄）：400%，穿透全部，完美", () => {
  const s = shotFromCharge(1.0, shot());
  near(s.skillMul, 4, EPS);
  assert.equal(s.pierce, Infinity);
  assert.equal(s.perfect, true);
});

test("完美射击窗口：满蓄后 0.15 秒内完美，0.16 秒不完美", () => {
  assert.equal(isPerfectRelease(1.0), true);
  assert.equal(isPerfectRelease(1.15), true);
  assert.equal(isPerfectRelease(1.16), false);
  assert.equal(isPerfectRelease(0.99), false);
  const late = shotFromCharge(1.16, shot());
  assert.equal(late.perfect, false);
  near(late.skillMul, 4, EPS);
  assert.equal(late.pierce, Infinity);
});

test("NaN、负数按普攻", () => {
  assert.equal(shotFromCharge(NaN, shot()).skillMul, 1);
  assert.equal(shotFromCharge(-1, shot()).pierce, 0);
});

test("蓄力计时：满 1.0 秒那一帧提示一次", () => {
  const c = new ChargeTimer();
  assert.equal(c.update(0.1), false);   // 没在蓄力
  c.start();
  let fulls = 0;
  for (let i = 0; i < 100; i++) if (c.update(0.016)) fulls++;
  assert.equal(fulls, 1);
  assert.equal(c.full, true);
  c.stop();
  assert.equal(c.active, false);
});

// ---------------- 翻滚（设计 01 §5） ----------------

test("翻滚：总时长 0.35 秒，位移 6 米，前 0.25 秒无敌", () => {
  const m = new DodgeMotion();
  m.start(3, 4);
  near(m.dirX, 0.6, EPS);
  near(m.dirZ, 0.8, EPS);
  let dist = 0, t = 0;
  const dt = 0.01;
  while (t < 0.245) {
    assert.equal(m.invulnerable, true, `t=${t.toFixed(2)} 应无敌`);
    dist += m.step(dt); t += dt;
  }
  // 0.25 秒附近之后不无敌，但还在翻滚
  dist += m.step(dt); t += dt;   // t≈0.26
  assert.equal(m.invulnerable, false);
  assert.equal(m.active, true);
  while (m.active) { dist += m.step(dt); t += dt; }
  near(t, 0.35, 0.011);
  near(dist, 6, 1e-6);
});

test("翻滚：大步长也不会多走", () => {
  const m = new DodgeMotion();
  m.start(1, 0);
  const d = m.step(0.05) + m.step(1);
  near(d, 6, 1e-9);
  assert.equal(m.active, false);
});

test("翻滚：撞墙后不再位移，但动作和无敌照常", () => {
  const m = new DodgeMotion();
  m.start(0, 1);
  m.step(0.1);
  m.stop();
  assert.equal(m.step(0.05), 0);
  assert.equal(m.invulnerable, true);
  assert.equal(m.active, true);
});

test("翻滚：消耗 20 灵息，灵息不足不能翻", () => {
  const st = new Stamina();
  const d = new DodgeControl(st);
  assert.equal(d.tryStart(0, 1, false), "started");
  near(st.value, 80, EPS);
  assert.equal(d.tryStart(0, 1, false), "busy");    // 翻滚中
  st.value = 19;
  for (let i = 0; i < 40; i++) d.motion.step(0.01);
  assert.equal(d.motion.active, false);
  assert.equal(d.tryStart(0, 1, false), "noStamina");
  near(st.value, 19, EPS);
  st.value = 20;
  assert.equal(d.tryStart(0, 1, false), "started");
  near(st.value, 0, EPS);
});

test("翻滚：拉弓时缓冲（不扣灵息），缓冲过期后失效", () => {
  const st = new Stamina();
  const d = new DodgeControl(st);
  assert.equal(d.tryStart(0, 1, true), "buffered");
  near(st.value, 100, EPS);
  assert.equal(d.buffered, true);
  d.update(0.29);
  assert.equal(d.buffered, true);   // 拉弓全程 0.28 秒都能缓冲到
  d.update(0.1);
  assert.equal(d.buffered, false);
});

// ---------------- 极限闪避（设计 01 §5） ----------------

test("极限闪避：命中前 0.15 秒内翻滚触发", () => {
  const st = new Stamina();
  const d = new DodgeControl(st);
  d.incoming.add(0.5);
  d.incoming.update(0.35);   // 还剩 0.15 秒
  assert.equal(d.tryStart(0, 1, false), "perfect");
  assert.equal(d.incoming.count, 0);   // 闪过的攻击清掉，不会重复触发
});

test("极限闪避：命中前 0.16 秒翻滚不触发", () => {
  const d = new DodgeControl(new Stamina());
  d.incoming.add(0.16);
  assert.equal(d.tryStart(0, 1, false), "started");
  assert.equal(d.incoming.count, 1);
});

test("极限闪避：攻击已经命中（时间到）后翻滚不触发；没人调用 incomingHit 时也正常翻滚", () => {
  const d = new DodgeControl(new Stamina());
  d.incoming.add(0.1);
  d.incoming.update(0.11);
  assert.equal(d.incoming.count, 0);
  assert.equal(d.tryStart(0, 1, false), "started");
});

test("极限闪避：灵息不足时不触发，攻击记录保留", () => {
  const st = new Stamina();
  st.value = 10;
  const d = new DodgeControl(st);
  d.incoming.add(0.1);
  assert.equal(d.tryStart(0, 1, false), "noStamina");
  assert.equal(d.incoming.count, 1);
});

test("即将命中的攻击：槽位满时替换最晚的，忽略无效值", () => {
  const h = new IncomingHits();
  h.add(0); h.add(-1); h.add(NaN); h.add(Infinity);
  assert.equal(h.count, 0);
  for (let i = 0; i < 8; i++) h.add(1 + i);
  assert.equal(h.count, 8);
  h.add(20);                 // 比已有的都晚：不记
  assert.equal(h.consumeWithin(0.15), false);
  h.add(0.1);                // 替换最晚的 8 秒
  assert.equal(h.count, 8);
  assert.equal(h.consumeWithin(0.15), true);
  assert.equal(h.count, 7);
});

// ---------------- 灵息（设计 05 §3） ----------------

test("灵息：上限 100，初始满", () => {
  const st = new Stamina();
  assert.equal(st.max, 100);
  assert.equal(st.value, 100);
});

test("灵息：停止消耗 1 秒后每秒恢复 35", () => {
  const st = new Stamina();
  assert.equal(st.tryUse(20), true);
  assert.equal(st.tryUse(20), true);   // 60
  st.update(0.5);
  near(st.value, 60, EPS);            // 1 秒内不恢复
  st.update(0.5);
  near(st.value, 60, EPS);            // 正好 1 秒
  st.update(1);
  near(st.value, 95, 1e-9);           // 恢复 35
  st.update(1);
  near(st.value, 100, EPS);           // 不超过上限
});

test("灵息：跨过 1 秒延迟的那一帧只算延迟之后的部分", () => {
  const st = new Stamina();
  st.tryUse(50);
  st.update(0.8);
  st.update(0.4);   // 其中 0.2 秒在恢复
  near(st.value, 50 + 35 * 0.2, 1e-9);
});

test("灵息：再次消耗会重新计时", () => {
  const st = new Stamina();
  st.tryUse(50);
  st.update(0.9);
  st.tryUse(10);
  st.update(0.9);
  near(st.value, 40, EPS);
});

test("冲刺：每秒 10，扣到 0 为止", () => {
  const st = new Stamina();
  let used = 0;
  for (let i = 0; i < 100; i++) used += st.drain(10 * 0.01);   // 1 秒
  near(used, 10, 1e-9);
  near(st.value, 90, 1e-9);
  st.value = 0.05;
  near(st.drain(0.1), 0.05, EPS);
  assert.equal(st.value, 0);
  assert.equal(st.drain(0.1), 0);
});

// ---------------- 大招能量（设计 01 §9） ----------------

test("能量：普攻命中 +2，蓄力命中 +8，极限闪避 +15，受击 +3", () => {
  const e = new UltimateEnergy(false);
  e.hit(false);
  assert.equal(e.value, 2);
  e.hit(true);
  assert.equal(e.value, 10);
  e.perfectDodge();
  assert.equal(e.value, 25);
  e.add(3);
  assert.equal(e.value, 28);
});

test("能量：上限 100", () => {
  const e = new UltimateEnergy(false);
  assert.equal(e.max, 100);
  for (let i = 0; i < 20; i++) e.perfectDodge();
  assert.equal(e.value, 100);
  assert.equal(e.full, true);
  e.spend();
  assert.equal(e.value, 0);
});

test("能量：监听 monsterHit / monsterKilled / playerHurt", () => {
  const e = new UltimateEnergy();
  try {
    events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 30 });
    assert.equal(e.value, 2);
    events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 120, heavy: true });
    assert.equal(e.value, 10);
    events.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: { x: 0, z: 0 } });
    assert.equal(e.value, 12);
    events.emit("playerHurt", { dmg: 20, hpAfter: 280 });
    assert.equal(e.value, 15);
  } finally {
    e.destroy();
  }
  events.emit("playerHurt", { dmg: 20, hpAfter: 260 });
  assert.equal(e.value, 15);   // 销毁后不再监听
});

// 批次 B 接线（计划修订 #59）：重击和蓄力标记由 Charge.ts 给出，满蓄阈值只在 data/Player.ts 定义
test("重击和蓄力标记：0.29 秒都没有；0.3 / 0.99 秒蓄力但不重击；1.0 秒起两者都有", () => {
  const a = shotFromCharge(0.29, shot()); assert.equal(a.charged, false); assert.equal(a.heavy, false);
  const b = shotFromCharge(0.3, shot());  assert.equal(b.charged, true);  assert.equal(b.heavy, false);
  const c = shotFromCharge(0.99, shot()); assert.equal(c.charged, true);  assert.equal(c.heavy, false);
  const d = shotFromCharge(1.0, shot());  assert.equal(d.charged, true);  assert.equal(d.heavy, true);
  const e = shotFromCharge(1.5, shot());  assert.equal(e.charged, true);  assert.equal(e.heavy, true); assert.equal(e.perfect, false);
});

// ---------------- 冲刺与倒地（1.10b，1.7 复核建议 2） ----------------
// 真实的 PlayerMovement + 真实的 Stamina，主角、输入、镜头、寻路用结构相同的假对象（不加载 Laya）。

function makeMovement(dead: boolean) {
  const stamina = new Stamina();
  const moves: Array<[number, number]> = [];
  const player = {
    dead, dodging: false, drawing: false, charging: false, pending: false,
    path: [] as unknown[], speed: 5, moveDirX: 9, moveDirZ: 9, stamina,
    dodgeStep() { },
    moveFree(dx: number, dz: number) { moves.push([dx, dz]); },
    advance() { return false; },
  };
  const input = {
    readMove(out: { x: number; z: number; k: number }) { out.x = 1; out.z = 0; out.k = 1; },
    held(a: string) { return a === "sprint"; },
  };
  let cancels = 0, manual = 0;
  const nav = { cancel() { cancels++; }, continuePartial() { } };
  const mv = new PlayerMovement(player as never, input as never, { yaw: 0 } as never, nav as never);
  mv.onManualMove = () => { manual++; };
  return { mv, player, stamina, moves, counts: () => ({ cancels, manual }) };
}

test("冲刺：按住 Shift + 方向键 1 秒，扣 10 灵息，速度 ×1.5", () => {
  const m = makeMovement(false);
  for (let i = 0; i < 100; i++) m.mv.update(0.01);
  near(m.stamina.value, 90, 1e-9);
  assert.equal(m.mv.sprinting, true);
  near(m.moves[0][0], 5 * 1.5 * 0.01, 1e-12);
});

test("倒地时按住 Shift + 方向键：不冲刺、不扣灵息、不移动、不调 onManualMove、不取消寻路，移动方向为 0", () => {
  const m = makeMovement(true);
  for (let i = 0; i < 100; i++) m.mv.update(0.01);
  assert.equal(m.stamina.value, 100, "灵息不变");
  assert.equal(m.mv.sprinting, false);
  assert.equal(m.moves.length, 0);
  assert.deepEqual(m.counts(), { cancels: 0, manual: 0 });
  assert.equal(m.player.moveDirX, 0);
  assert.equal(m.player.moveDirZ, 0);
  // 复活后恢复正常
  m.player.dead = false;
  m.mv.update(0.1);
  near(m.stamina.value, 99, 1e-9);
  assert.equal(m.mv.sprinting, true);
  // 冲刺中倒地：这一帧 sprinting 归零（HUD 不再显示冲刺），灵息不再扣
  m.player.dead = true;
  m.mv.update(0.1);
  assert.equal(m.mv.sprinting, false);
  near(m.stamina.value, 99, 1e-9);
});

// ── 2.C 接线：打开面板时取消蓄力（Player.cancelCharge）、清点击缓冲（PlayerInput.reset） ──
import { Player } from "../../src/game/actors/Player.ts";
import { PlayerInput } from "../../src/game/actors/PlayerInput.ts";

/** 不经过构造函数（构造要建 Laya 模型）：只放 cancelCharge 用到的字段 */
function bareCharging(): any {
    const p: any = Object.create(Player.prototype);
    p.stamina = new Stamina();
    p.dodge = new DodgeControl(p.stamina);
    p.charge = new ChargeTimer();
    p.atkT = 0.2; p.fireNow = true; p.shotChargeT = 0.8;
    p.charge.start();
    p.charge.update(0.8);
    return p;
}

test("Player.cancelCharge：停蓄力、清普攻和待放的箭；拉弓中缓冲的翻滚也清掉（2.C 第二步复核）", () => {
    const p = bareCharging();
    assert.equal(p.dodge.tryStart(1, 0, true), "buffered");
    assert.ok(p.dodge.buffered);
    p.cancelCharge();
    assert.equal(p.charge.active, false);
    assert.equal(p.atkT, -1);
    assert.equal(p.fireNow, false);
    assert.equal(p.shotChargeT, 0);
    assert.equal(p.dodge.buffered, false, "不清的话面板打开后的第一帧会开始翻滚");
    p.cancelCharge();   // 没在拉弓时再调：什么都不出错
    assert.equal(p.charge.active, false);
});

test("PlayerInput.reset：清掉左键连射、点一下待射、蓄力按下的缓冲", () => {
    const pi: any = Object.create(PlayerInput.prototype);
    pi.shooting = true; pi.clickPending = true; pi.chargePressed = true;
    pi.reset();
    assert.equal(pi.shooting, false);
    assert.equal(pi.clickPending, false);
    assert.equal(pi.chargePressed, false);
});
