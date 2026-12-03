/**
 * 任务 5.1 移动状态机的纯逻辑测试（设计 05 §3、§4.1、§4.2、§4.3）。
 * 期望值都是设计文档的字面量，不从被测模块 import 常量再断言常量。
 * 被测类不依赖 Laya，这里直接 new。
 */
import { test, assert, near } from "./run.ts";
import { Locomotion, type LocoContext, type LocoEvent } from "../../src/game/actors/Locomotion.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";

/** 格子编号只在本测试里用（状态机不认编号，由调用方传入 waterKind/mountainKind）。不 import world/ */
const WATER = 2, MOUNTAIN = 7, GRASS = 0;

const EPS = 1e-6;

/** 地形：平地；沿 +z 坡度 1 的陡坡（往 +z 是上坡）；沿 +z 坡度 0.1 的缓坡 */
const FLAT = () => 0;
const STEEP = (_x: number, z: number) => z;
const GENTLE = (_x: number, z: number) => z * 0.1;

/** 造一帧输入，缺的字段用"站在岸上、没有输入"补 */
function ctx(over: Partial<LocoContext> = {}): LocoContext {
  return {
    x: 0, z: 0, cellKind: GRASS, shoreCells: 0,
    dirX: 0, dirZ: 0, jumpPressed: false, dt: 0.1, abilities: 0,
    raining: false, maxHp: 200, waterKind: WATER, mountainKind: MOUNTAIN, riding: false,
    groundAt: FLAT, canStand: () => true, canFly: () => true,
    ...over,
  };
}

/** 能力位（和 data/Abilities 的 ABILITY_BITS 一致：swim 1<<2、climb 1<<4、glide 1<<6；写字面量） */
const SWIM = 4, CLIMB = 16, GLIDE = 64;

/** 连续跑 frames 帧，返回最后一帧、累计位移和全部事件 */
function run(l: Locomotion, s: Stamina, c: LocoContext, frames: number) {
  let dx = 0, dz = 0;
  const events: LocoEvent[] = [];
  let last = l.step(c, s);
  dx += last.dx; dz += last.dz;
  for (const e of last.events) events.push(e);
  for (let i = 1; i < frames; i++) {
    last = l.step(c, s);
    dx += last.dx; dz += last.dz;
    for (const e of last.events) events.push(e);
  }
  return { dx, dz, events, last };
}

function kinds(events: LocoEvent[]): string[] { return events.map(e => e.kind); }

// ---------------- 涉水不耗灵息（设计 05 §4.1） ----------------

test("离岸 ≤ 1 格涉水：按步行处理（不接管、能攻击能翻滚能恢复灵息），不耗灵息，inWater 仍为 true", () => {
  const l = new Locomotion(), s = new Stamina();
  l.setShore(0, 0);
  const r = run(l, s, ctx({ cellKind: WATER, shoreCells: 1, dirX: 0, dirZ: 1, abilities: SWIM }), 10);
  assert.equal(l.state, "walk");
  assert.equal(l.inWater, true, "涉水也算湿（环境元素用）");
  assert.equal(r.last.takeover, false, "步行分支照常走");
  assert.equal(r.dz, 0);
  assert.equal(s.value, 100, "涉水不耗灵息");
  assert.equal(l.canAttack, true);
  assert.equal(l.canDodge, true);
  assert.equal(l.canRegen, true);
  assert.equal(r.events.length, 0, "没有状态切换");
});

test("深水游泳：按 9 米/秒走、接管移动；回到浅水变回步行", () => {
  const l = new Locomotion(), s = new Stamina();
  const r = run(l, s, ctx({ cellKind: WATER, shoreCells: 2, dirZ: 1, abilities: SWIM }), 10);
  assert.equal(l.state, "swim");
  assert.equal(r.last.takeover, true);
  near(r.dz, 9, EPS, "10 帧 × 0.1 秒 × 9 米/秒 = 9 米");
  const back = l.step(ctx({ cellKind: WATER, shoreCells: 1, dirZ: 1, abilities: SWIM }), s);
  assert.equal(l.state, "walk");
  assert.equal(back.takeover, false);
});

test("离岸 > 1 格游泳：每秒消耗 8 灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: WATER, shoreCells: 2, dirZ: 1, abilities: SWIM }), 10);
  assert.equal(l.state, "swim");
  near(s.value, 100 - 8, EPS, "1 秒消耗 8 点");
});

test("没有游泳能力走进水：不进入游泳（由导航网格挡住，状态机也不切）", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ cellKind: WATER, shoreCells: 5, abilities: 0 }), s);
  assert.equal(l.state, "walk");
  assert.equal(s.value, 100);
});

// ---------------- 游泳耗尽溺水回岸（设计 05 §3） ----------------

test("游泳中灵息耗尽：溺水，扣 25% 生命，位移回到最后站立的岸边", () => {
  const l = new Locomotion(), s = new Stamina();
  l.setShore(10, 20);
  // 先在岸上走一帧，确认岸边被记录
  l.step(ctx({ x: 10, z: 20, cellKind: GRASS }), s);
  // 游进深水，把灵息耗到临界再推一帧：耗尽只在"从有到无"那一帧触发一次
  s.drain(100);
  const step = l.step(ctx({ x: 30, z: 40, cellKind: WATER, shoreCells: 5, abilities: SWIM, maxHp: 200, dt: 0.1 }), s);
  const drowned = step.events.find(e => e.kind === "drowned");
  assert.ok(drowned && drowned.kind === "drowned");
  assert.equal(drowned.hpLost, 50, "200 × 25% = 50");
  assert.deepEqual(drowned.pos, { x: 30, z: 40 }, "事件记录溺水处");
  near(step.dx, 10 - 30, EPS, "位移回到岸边 x");
  near(step.dz, 20 - 40, EPS, "位移回到岸边 z");
  assert.equal(step.flying, true, "回岸不受地形阻挡");
  assert.equal(l.state, "walk", "溺水后回到行走");
});

test("溺水回的是最后站立的岸边，不是刚走进水的那一格", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ x: 5, z: 5, cellKind: GRASS }), s);          // 岸上
  l.step(ctx({ x: 7, z: 5, cellKind: WATER, shoreCells: 1, abilities: SWIM }), s); // 涉水（也是水格，不更新岸边）
  s.drain(100);
  const step = l.step(ctx({ x: 20, z: 5, cellKind: WATER, shoreCells: 6, abilities: SWIM, maxHp: 100 }), s);
  const drowned = step.events.find(e => e.kind === "drowned");
  assert.ok(drowned && drowned.kind === "drowned");
  assert.equal(drowned.hpLost, 25, "100 × 25% = 25");
  near(step.dx, 5 - 20, EPS);
});

test("溺水只触发一次：耗尽后回到岸上不再重复溺水", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ x: 0, z: 0, cellKind: GRASS }), s);
  l.step(ctx({ cellKind: WATER, shoreCells: 5, abilities: SWIM }), s);
  s.drain(s.value);
  const first = l.step(ctx({ x: 10, z: 0, cellKind: WATER, shoreCells: 5, abilities: SWIM, maxHp: 200 }), s);
  assert.equal(first.events.filter(e => e.kind === "drowned").length, 1);
  // 溺水后已回到岸上（state=walk）；再推一帧停在岸上，不应再溺水
  const again = l.step(ctx({ x: 0, z: 0, cellKind: GRASS, maxHp: 200 }), s);
  assert.equal(again.events.filter(e => e.kind === "drowned").length, 0, "已经在岸上，不再溺水");
});

// ---------------- 攀爬 0.3 秒才开始（设计 05 §4.2） ----------------

test("朝山体推 0.2 秒：还没开始攀爬，不耗灵息，移动被接管", () => {
  const l = new Locomotion(), s = new Stamina();
  const r = run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 2);
  assert.equal(l.state, "walk", "0.2 秒 < 0.3 秒，仍是行走");
  assert.equal(s.value, 100, "没开始爬不耗灵息");
  assert.equal(r.last.takeover, true, "顶在山壁上，不让步行直接走上山");
  assert.equal(r.dz, 0, "蓄力期间不产生攀爬位移");
});

test("朝山体持续推满 0.3 秒：开始攀爬，沿坡面 5 米/秒，每秒 12 灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  // 3 帧 × 0.1 = 0.3 秒：第 3 帧开始爬
  const r = run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  assert.equal(l.state, "climb");
  // 开始那一帧就按攀爬速度走 0.1 秒
  near(r.dz, 5 * 0.1, EPS, "开始那一帧走 0.5 米");
  near(s.value, 100 - 12 * 0.1, EPS, "开始那一帧消耗 1.2 点");
});

test("没有攀爬能力朝山体推：一直不开始攀爬", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: 0, dt: 0.1 }), 10);
  assert.equal(l.state, "walk");
  assert.equal(s.value, 100);
});

test("推到一半松手再推：重新计时，不会累计", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.2 }), s); // 推 0.2 秒
  l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 0, abilities: CLIMB, dt: 0.1 }), s); // 松手
  l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.2 }), s); // 再推 0.2 秒
  assert.equal(l.state, "walk", "中断后重新计时，0.2 秒还没到 0.3");
});

// ---------------- 蹬墙（设计 05 §4.2） ----------------

test("攀爬中按跳：蹬墙向上 3 米，消耗 25 灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3); // 进入攀爬
  const before = s.value;
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, jumpPressed: true, dt: 0.1 }), s);
  assert.equal(step.wallKick, 3, "蹬墙向上 3 米");
  near(s.value, before - 25 - 12 * 0.1, EPS, "蹬墙 25 点 + 这一帧攀爬 1.2 点");
  assert.equal(l.state, "climb", "蹬墙后仍在攀爬");
  // 位移：攀爬 0.5 米 + 坡度 1 的坡面上 3 米 = 水平 3/√2 ≈ 2.1213 米（往上坡 +z）
  near(step.dz, 0.5 + 2.1213203, 1e-6, "攀爬 0.5 + 蹬墙水平 2.1213");
  near(step.dx, 0, EPS);
});

test("蹬墙沿坡面的上坡方向，和输入方向无关；不按方向键也能蹬", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, abilities: CLIMB, jumpPressed: true, dt: 0.1 }), s);
  near(step.dz, 2.1213203, 1e-6, "只有蹬墙的位移");
  near(step.dx, 0, EPS);
});

test("攀爬中灵息不足 25：蹬不了墙，不扣蹬墙的灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  s.drain(s.value - 20); // 剩 20 < 25
  const before = s.value;
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, jumpPressed: true, dt: 0.1 }), s);
  assert.equal(step.wallKick, 0, "灵息不够，不蹬墙");
  assert.equal(l.state, "climb");
  // 只扣攀爬本身的消耗，不扣 25
  near(s.value, before - 12 * 0.1, EPS, "只扣攀爬消耗");
});

// ---------------- 雨天消耗 ×1.5（设计 05 §4.2） ----------------

test("雨天攀爬：每秒消耗 12 × 1.5 = 18 灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3); // 进入攀爬（这一帧不下雨）
  const before = s.value;
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, raining: true, dt: 0.1 }), 10);
  near(s.value, before - 18, EPS, "1 秒消耗 18 点");
});

test("攀爬中爬到坡度小的台地：自动站立", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  assert.equal(l.state, "climb");
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: GENTLE, abilities: CLIMB, dt: 0.1 }), s);
  assert.equal(l.state, "walk", "坡度 < 0.5 自动站立");
  assert.ok(step.events.some(e => e.kind === "locomotionChanged"));
});

// ---------------- 攀爬耗尽滑落 ----------------

test("攀爬中灵息耗尽：沿坡面往下滑（8 米/秒，按地形阻挡），对外仍是 climb、不能攻击、不恢复", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  s.drain(s.value); // 耗尽
  // 玩家还在往上推：照样往下滑
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), s);
  assert.equal(l.state, "climb");
  assert.equal(l.falling, false);
  assert.equal(step.takeover, true);
  assert.equal(step.flying, false, "滑落按地形阻挡应用");
  near(step.dz, -0.8, EPS, "沿坡面向下（−z）8 米/秒 × 0.1 秒");
  near(step.dx, 0, EPS);
  assert.equal(l.canAttack, false);
  assert.equal(l.canRegen, false);
  // 滑到缓坡：站起来
  l.step(ctx({ cellKind: MOUNTAIN, groundAt: GENTLE, abilities: CLIMB, dt: 0.1 }), s);
  assert.equal(l.state, "walk");
});

test("攀爬耗尽后：灵息恢复到 30 之前不能重新开始攀爬，恢复到 30 后可以；离开山体不解除", () => {
  const l = new Locomotion(), s = new Stamina();
  const steep = ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 });
  run(l, s, steep, 3);
  s.drain(s.value);
  l.step(steep, s);                                       // 耗尽 → 滑落
  // 滑落最长 3 秒，到时间就地站立（这里位置不变，模拟一直在陡坡上）
  const r = run(l, s, steep, 31);
  assert.equal(l.state, "walk", "滑满 3 秒站立");
  assert.ok(r.events.some(e => e.kind === "locomotionChanged" && e.state === "walk"));
  assert.equal(l.climbLocked, true);
  // 灵息 29：推 1 秒仍不攀爬，顶在坡下
  s.value = 29;
  const pushed = run(l, s, steep, 10);
  assert.equal(l.state, "walk", "灵息 < 30 不重新攀爬");
  assert.equal(pushed.dz, 0);
  assert.equal(pushed.last.takeover, true, "顶在陡坡下，不让步行直接走上去");
  // 灵息 30：解锁，0.3 秒后开始攀爬
  s.value = 30;
  run(l, s, steep, 3);
  assert.equal(l.state, "climb");

  // 滑出山体踩到草地：站立，但锁不解除（灵息还是 0，回去推坡也不攀爬）
  const l2 = new Locomotion(), s2 = new Stamina();
  run(l2, s2, steep, 3);
  s2.drain(s2.value);
  l2.step(steep, s2);
  l2.step(ctx({ cellKind: GRASS, abilities: CLIMB }), s2);
  assert.equal(l2.state, "walk");
  assert.equal(l2.climbLocked, true, "离开山体不解锁");
  run(l2, s2, steep, 10);
  assert.equal(l2.state, "walk", "灵息 0，推坡不攀爬");
});

test("滑落被挡住（前面站不住）：就地站立，不穿过障碍", () => {
  const l = new Locomotion(), s = new Stamina();
  run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  s.drain(s.value);
  const step = l.step(ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1, canStand: () => false }), s);
  assert.equal(l.state, "walk");
  assert.equal(step.dz, 0);
});

// ---------------- 缓坡山体按步行（复核退回第 4 条） ----------------

test("有攀爬能力、站在坡度 0.1 的山体格上推 2 秒：按步行走（不接管），不切状态", () => {
  const l = new Locomotion(), s = new Stamina();
  const r = run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: GENTLE, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 20);
  assert.equal(l.state, "walk");
  assert.equal(r.events.length, 0, "没有状态切换");
  assert.equal(r.last.takeover, false, "步行分支照常走（14 米/秒）");
  assert.equal(s.value, 100);
});

test("陡坡上往下坡方向推：不蓄力攀爬，按步行走", () => {
  const l = new Locomotion(), s = new Stamina();
  const r = run(l, s, ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: -1, abilities: CLIMB, dt: 0.1 }), 10);
  assert.equal(l.state, "walk");
  assert.equal(r.last.takeover, false);
});

// ---------------- 滑翔（设计 05 §4.3） ----------------

test("滑翔距离 ≈ 高度 × 8：从 16 米高滑到地面，水平约 128 米", () => {
  const l = new Locomotion(), s = new Stamina();
  // 模拟走下 16 米的坎
  l.dropOff(16, 0);
  assert.equal(l.airHeight, 16);
  assert.equal(l.falling, true);
  // 下落中按跳、有滑翔能力：展开滑翔
  let step = l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  assert.equal(l.state, "glide");
  assert.ok(step.events.some(e => e.kind === "locomotionChanged" && e.state === "glide"));
  // 继续滑到落地：下降 2 米/秒，16 米要 8 秒；水平 16 米/秒 × 8 秒 = 128 米
  let dist = step.dz, frames = 0;
  while (l.state === "glide" && frames < 1000) {
    step = l.step(ctx({ abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
    dist += step.dz;
    frames++;
  }
  assert.equal(l.state, "walk", "降到地面回到行走");
  assert.equal(step.landed, true);
  near(dist, 128, 1, "滑翔距离 ≈ 16 × 8 = 128 米（按帧离散有不到 1 米误差）");
  const landed = step.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  assert.equal(landed.damage, 0, "滑翔着地不扣血");
  near(landed.fallHeight, 16, EPS);
});

test("滑翔每秒消耗 6 灵息", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(100, 0); // 很高，不会在 1 秒内落地
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  const before = s.value;
  run(l, s, ctx({ abilities: GLIDE, dirZ: 1, dt: 0.1 }), 10);
  near(s.value, before - 6, EPS, "1 秒消耗 6 点");
});

test("6 米以下不能起滑：下落中离地 5.9 米按跳，仍在下落", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(5.9, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dt: 0.05 }), s);
  assert.equal(l.state, "walk", "对外仍报 walk");
  assert.equal(l.falling, true, "没有展开滑翔，继续下落");
});

test("没有滑翔能力：离地再高按跳也不展开", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(30, 0);
  l.step(ctx({ jumpPressed: true, abilities: 0, dt: 0.05 }), s);
  assert.equal(l.falling, true);
  assert.equal(l.state, "walk");
});

// ---------------- 8 米坠落扣血（设计 05 §4.3） ----------------

test("8 米坠落：不扣血（满 8 米不扣）", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(8, 0);
  // 下落 20 米/秒，8 米用 0.4 秒；用大 dt 一步落地
  const step = l.step(ctx({ dt: 1, maxHp: 200 }), s);
  assert.equal(step.landed, true);
  const landed = step.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  assert.equal(landed.damage, 0, "8 米整不扣血");
  near(landed.fallHeight, 8, EPS);
});

test("8 米以上坠落：每多 1 米扣 3% 生命，四舍五入", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(18, 0); // 超出 10 米
  const step = l.step(ctx({ dt: 2, maxHp: 200 }), s);
  const landed = step.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  assert.equal(landed.damage, 60, "10 米 × 3% × 200 = 60");
});

test("坠落扣血按 maxHp 算：100 点生命、超出 1 米 → 3 点", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(9, 0);
  const step = l.step(ctx({ dt: 1, maxHp: 100 }), s);
  const landed = step.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  assert.equal(landed.damage, 3, "1 × 0.03 × 100 = 3");
});

test("不足 8 米坠落：不扣血", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(7.9, 0);
  const step = l.step(ctx({ dt: 1, maxHp: 200 }), s);
  const landed = step.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  assert.equal(landed.damage, 0);
});

// ---------------- 滑翔中灵息耗尽 → 下落按落差扣血 ----------------

test("滑翔中灵息耗尽：转入下落，落差从耗尽那一刻的高度算", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(18.1, 0);
  // 展开那一帧降 2 × 0.05 = 0.1 米，到 18 米
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  assert.equal(l.state, "glide");
  near(l.airHeight, 18, EPS);
  s.drain(s.value); // 耗尽
  l.step(ctx({ abilities: GLIDE, dirZ: 1, dt: 0.05, maxHp: 200 }), s);
  assert.equal(l.falling, true, "耗尽后转入下落");
  const land = l.step(ctx({ dt: 5, maxHp: 200 }), s);
  const landed = land.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  near(landed.fallHeight, 18, EPS, "落差 = 耗尽时的 18 米");
  assert.equal(landed.damage, 60, "(18 − 8) × 3% × 200 = 60");
});

test("20 米起滑、滑到 7 米收伞：落地按 7 米算，不扣血（不是按 20 米扣 36%）", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(20, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);   // 19.9 米
  l.step(ctx({ abilities: GLIDE, dirZ: 1, dt: 6.45 }), s);                     // 再降 12.9 米 → 7 米
  near(l.airHeight, 7, EPS);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dt: 0.01 }), s);           // 收伞
  assert.equal(l.falling, true);
  const land = l.step(ctx({ dt: 1, maxHp: 200 }), s);
  const landed = land.events.find(e => e.kind === "glideLanded");
  assert.ok(landed && landed.kind === "glideLanded");
  near(landed.fallHeight, 7, EPS, "落差从收伞时算");
  assert.equal(landed.damage, 0, "7 米 < 8 米，不扣血");
});

test("滑翔中按跳：收起滑翔转入下落，不会又展开", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(20, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dt: 0.05 }), s);
  assert.equal(l.state, "glide");
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dt: 0.05 }), s);
  assert.equal(l.falling, true, "按跳收起后停在下落，不重新展开");
});

// ---------------- 游泳和攀爬时不能攻击、不能召唤 ----------------

test("游泳和攀爬时 canAttack 为 false，canSummonMount 为 false", () => {
  const swim = new Locomotion();
  swim.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM }), new Stamina());
  assert.equal(swim.state, "swim");
  assert.equal(swim.canAttack, false);
  assert.equal(swim.canSummonMount, false);
  assert.equal(swim.canDodge, false, "水里空格是跳不是翻滚");

  const climb = new Locomotion();
  run(climb, new Stamina(), ctx({ cellKind: MOUNTAIN, groundAt: STEEP, dirZ: 1, abilities: CLIMB, dt: 0.1 }), 3);
  assert.equal(climb.state, "climb");
  assert.equal(climb.canAttack, false);
  assert.equal(climb.canSummonMount, false);
});

test("站在地上、滑翔、下落时的 canAttack", () => {
  const ground = new Locomotion();
  assert.equal(ground.canAttack, true, "地上可以攻击");
  assert.equal(ground.canSummonMount, true);
  assert.equal(ground.canDodge, true);

  const air = new Locomotion();
  air.dropOff(20, 0);
  assert.equal(air.canAttack, false, "下落中不能攻击");
  air.step(ctx({ jumpPressed: true, abilities: GLIDE, dt: 0.05 }), new Stamina());
  assert.equal(air.state, "glide");
  assert.equal(air.canAttack, false, "滑翔中不能攻击");
  assert.equal(air.canSummonMount, true, "滑翔中可以召唤（设计只禁游泳、攀爬中召唤）");
});

// ---------------- 状态切换事件 ----------------

test("状态切换发 locomotionChanged，带 state 和 prev", () => {
  const l = new Locomotion(), s = new Stamina();
  const into = l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM }), s);
  const changed = into.events.find(e => e.kind === "locomotionChanged");
  assert.ok(changed && changed.kind === "locomotionChanged");
  assert.equal(changed.state, "swim");
  assert.equal(changed.prev, "walk");

  // 上岸
  const back = l.step(ctx({ cellKind: GRASS }), s);
  const back2 = back.events.find(e => e.kind === "locomotionChanged");
  assert.ok(back2 && back2.kind === "locomotionChanged");
  assert.equal(back2.state, "walk");
  assert.equal(back2.prev, "swim");
});

test("状态没变不发事件", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM }), s);
  const step = l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM, dirZ: 1 }), s);
  assert.equal(kinds(step.events).length, 0);
});

// ---------------- 骑乘 ----------------

test("骑乘：状态切到 ride，离开后回到 walk", () => {
  const l = new Locomotion(), s = new Stamina();
  const into = l.step(ctx({ riding: true, dirZ: 1 }), s);
  assert.equal(l.state, "ride");
  assert.equal(into.takeover, false, "骑乘不接管移动（坐骑速度在步行分支生效）");
  assert.equal(l.canAttack, true, "骑乘可以攻击（伤害 ×0.7 由别处置）");
  assert.ok(into.events.some(e => e.kind === "locomotionChanged" && e.state === "ride"));
  const out = l.step(ctx({ riding: false }), s);
  assert.equal(l.state, "walk");
  assert.ok(out.events.some(e => e.kind === "locomotionChanged" && e.prev === "ride"));
});

// ---------------- 定身 ----------------

test("定身中不产生位移，时间到了恢复", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM }), s);
  l.root(0.5);
  assert.equal(l.rootedNow, true);
  const step = l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM, dirZ: 1, dt: 0.1 }), s);
  assert.equal(step.dz, 0, "定身中不移动");
  l.breakRoot();
  assert.equal(l.rootedNow, false);
  const step2 = l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM, dirZ: 1, dt: 0.1 }), s);
  near(step2.dz, 0.9, EPS, "挣脱后按 9 米/秒走");
});

test("pull 原样返回位移（调用方无阻挡应用）", () => {
  const l = new Locomotion();
  assert.deepEqual(l.pull(3, -4), { dx: 3, dz: -4 });
});

// ---------------- 水里和攀爬中不恢复灵息（Stamina 的入口） ----------------

test("游泳中不恢复：深水里停着不动 3 秒，灵息只减不涨；涉水时照常恢复", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM, dt: 0 }), s);
  assert.equal(l.state, "swim");
  s.value = 50;
  // 和 Player.animate 一样：canRegen 为真才调 stamina.update
  for (let i = 0; i < 30; i++) {
    l.step(ctx({ cellKind: WATER, shoreCells: 2, abilities: SWIM, dt: 0.1 }), s);
    assert.equal(l.canRegen, false, "游泳中 canRegen 为 false");
    if (l.canRegen) s.update(0.1);
  }
  near(s.value, 26, EPS, "50 − 3 秒 × 8 = 26，没有涨");
  // 回到浅水（涉水）2 秒：1 秒延迟后每秒 35
  for (let i = 0; i < 20; i++) {
    l.step(ctx({ cellKind: WATER, shoreCells: 1, abilities: SWIM, dt: 0.1 }), s);
    if (l.canRegen) s.update(0.1);
  }
  assert.equal(l.state, "walk");
  near(s.value, 61, EPS, "26 + 1 秒 × 35 = 61");
});

test("上岸后恢复：停止消耗 1 秒后每秒 35", () => {
  const s = new Stamina();
  s.drain(50);
  // 岸上照常 update：1 秒延迟 + 1 秒恢复
  s.update(1);      // 延迟，不恢复
  assert.equal(s.value, 50);
  s.update(1);      // 恢复 35
  near(s.value, 85, EPS);
});

// ---------------- 空中用绝对高度（复核退回第 6 条） ----------------

/** 从 (0, 0) 的绝对高度 startY 起滑，往 +z 一直滑到着地，返回水平距离和着地事件 */
function glideFrom(startY: number, groundAt: (x: number, z: number) => number) {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(startY, groundAt(0, 0));
  let z = 0;
  let step = l.step(ctx({ z, jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05, groundAt }), s);
  z += step.dz;
  for (let i = 0; i < 2000 && !step.landed; i++) {
    step = l.step(ctx({ z, abilities: GLIDE, dirZ: 1, dt: 0.05, groundAt }), s);
    z += step.dz;
  }
  return { dist: z, step, l };
}

test("同样从绝对高度 16 米起滑：平地约 128 米（高度 × 8），往下坡滑得更远", () => {
  const flat = glideFrom(16, FLAT);
  near(flat.dist, 128, 1, "平地 16 × 8 = 128");
  // 坡度 −0.05 的下坡：地面每米降 0.05，离地高度每秒多 0.8 米，下降净速 1.2 米/秒 → 16 / 1.2 × 16 ≈ 213 米
  const down = glideFrom(16, (_x, z) => -0.05 * z);
  assert.ok(down.dist > flat.dist + 50, `下坡 ${down.dist.toFixed(1)} 米应明显大于平地 ${flat.dist.toFixed(1)} 米`);
  near(down.dist, 213.3, 1.5, "16 / (2 − 16 × 0.05) × 16 ≈ 213.3 米");
});

test("空中离地高度 = 绝对高度 − 当前位置的地面高度；airY 给节点用", () => {
  const l = new Locomotion(), s = new Stamina();
  const g = (_x: number, z: number) => -z;          // 往 +z 每米降 1 米
  l.dropOff(30, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.5, groundAt: g }), s);
  // 0.5 秒：绝对高度 30 − 1 = 29；水平走 8 米，那里地面 −8 → 离地 37
  near(l.airY, 29, EPS);
  near(l.airHeight, 37, EPS);
  const ground = new Locomotion();
  assert.equal(ground.airY, -Infinity, "不在空中时 −∞（节点贴地）");
});

test("走下坎：dropOff(坎上地面, 坎下地面)，落差按两者之差", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(25, 5);                                   // 从 25 米的坎上走到 5 米的地面
  near(l.airHeight, 20, EPS);
  const land = l.step(ctx({ dt: 2, maxHp: 200, groundAt: () => 5 }), s);
  const e = land.events.find(e => e.kind === "glideLanded");
  assert.ok(e && e.kind === "glideLanded");
  near(e.fallHeight, 20, EPS);
  assert.equal(e.damage, 72, "(20 − 8) × 3% × 200 = 72");
});

// ---------------- 空中撞墙、落点检查（复核退回第 9 条） ----------------

test("滑翔撞到不可走的格子：停住水平位移，结束滑翔转下落", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(30, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  assert.equal(l.state, "glide");
  // z ≥ 2 是树：从 z = 1.5 往前滑 0.8 米会进树
  const wall = (_x: number, z: number) => z < 2;
  const step = l.step(ctx({ z: 1.5, abilities: GLIDE, dirZ: 1, dt: 0.05, canFly: wall, canStand: wall }), s);
  assert.equal(step.dz, 0, "不穿过去");
  assert.equal(l.falling, true, "结束滑翔，转下落");
  assert.ok(step.events.some(e => e.kind === "locomotionChanged" && e.state === "walk" && e.prev === "glide"));
});

test("着地那一帧落点站不住：不移过去，原地落下", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(6, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  // 能飞过（比如水面）但站不住的格子在前面
  const step = l.step(ctx({ abilities: GLIDE, dirZ: 1, dt: 5, canFly: () => true, canStand: (_x, z) => z < 0.5 }), s);
  assert.equal(step.landed, true);
  assert.equal(step.dz, 0, "落点站不住，不移到那里");
  assert.equal(step.events.some(e => e.kind === "drowned"), false, "原地能站，不算溺水");
});

test("没有游泳能力、滑翔落进水里（原地也站不住）：按溺水回岸", () => {
  const l = new Locomotion(), s = new Stamina();
  l.step(ctx({ x: 3, z: -4, cellKind: GRASS }), s);  // 记录岸边
  l.dropOff(6, 0);
  l.step(ctx({ x: 10, z: 10, jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05 }), s);
  const step = l.step(ctx({ x: 10, z: 10, abilities: GLIDE, dirZ: 1, dt: 5, maxHp: 200, canFly: () => true, canStand: () => false }), s);
  assert.equal(step.landed, true);
  const d = step.events.find(e => e.kind === "drowned");
  assert.ok(d && d.kind === "drowned");
  assert.equal(d.hpLost, 50);
  near(step.dx, 3 - 10, EPS);
  near(step.dz, -4 - 10, EPS);
});

test("5.6b 风行「乘风」：glideFree 时滑翔不扣灵息，关掉后照常每秒 6 点", () => {
  const l = new Locomotion(), s = new Stamina();
  l.dropOff(100, 0);
  l.step(ctx({ jumpPressed: true, abilities: GLIDE, dirZ: 1, dt: 0.05, glideFree: true }), s);
  const before = s.value;
  run(l, s, ctx({ abilities: GLIDE, dirZ: 1, dt: 0.1, glideFree: true }), 10);
  near(s.value, before, EPS, "乘风期间 1 秒不扣");
  assert.equal(l.state, "glide");
  run(l, s, ctx({ abilities: GLIDE, dirZ: 1, dt: 0.1, glideFree: false }), 10);
  near(s.value, before - 6, EPS, "关掉后 1 秒扣 6 点");
});
