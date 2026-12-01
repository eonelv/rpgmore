/**
 * 数值公式测试：被测对象是 src/data/Balance.ts（任务 0.4 起），对照设计/02-角色成长与数值.md 的表格和验算。
 * §4.1 四个验算用 balanceSim.ts 的 check()（它只组合 Balance.ts 的公式）。期望值和 0.5 时完全相同。
 */
import { test, assert, near } from "./run.ts";
import {
  g, baseAtk, stdAtk, baseHp, stdHp, stdDef, baseDef,
  monsterHp, monsterAtk, damageReduction, damage,
  levelFactorPlayerHit, levelFactorMonsterHit,
  xpToNext, totalXp, monsterXp, xpDecay,
  BASE_CRIT_DMG,
} from "../../src/data/Balance.ts";
import { check } from "../balanceSim.ts";

// 期望值是设计文档里的原始数字，故意放在测试文件里，不和被测代码放在一起（复核意见 0.5 #3）
/** 设计 02 §3 表格里写的数字：[L, g, 基础攻击, 标准攻击, 基础生命, 标准生命, 标准防御] */
const DOC_STD_TABLE: ReadonlyArray<readonly number[]> = [
  [1, 1.0, 20, 32, 200, 300, 36],
  [10, 1.55, 31, 50, 310, 465, 360],
  [20, 2.53, 51, 81, 505, 758, 720],
  [30, 4.12, 82, 132, 823, 1235, 1080],
  [40, 6.71, 134, 215, 1341, 2012, 1440],
  [50, 10.92, 218, 349, 2184, 3276, 1800],
  [60, 17.79, 356, 569, 3558, 5337, 2160],
];

/** 设计 02 §6.1 表格：[L, 所需经验] */
const DOC_XP_TABLE: ReadonlyArray<[number, number]> = [
  [1, 100],
  [10, 217],
  [20, 514],
  [30, 1217],
  [40, 2880],
  [50, 6818],
  [59, 14800],
];

// ── §3 标准值表 ──

for (const [L, gv, ba, sa, bh, sh, sd] of DOC_STD_TABLE) {
  test(`§3 标准值 ${L} 级（±1 取整误差）`, () => {
    near(g(L), gv, 0.01, `g(${L})`);
    near(baseAtk(L), ba, 1, `基础攻击(${L})`);
    near(stdAtk(L), sa, 1, `标准攻击(${L})`);
    near(baseHp(L), bh, 1, `基础生命(${L})`);
    near(stdHp(L), sh, 1, `标准生命(${L})`);
    near(stdDef(L), sd, 1, `标准防御(${L})`);
    assert.equal(baseDef(L), 18 * L);
  });
}

test("§3 标准防御对同级怪减伤：1 级 13%、20 级 42%、60 级 45%", () => {
  near(damageReduction(stdDef(1), 1), 0.13, 0.005);
  near(damageReduction(stdDef(20), 20), 0.42, 0.005);
  near(damageReduction(stdDef(60), 60), 0.45, 0.005);
});

// ── §3.1 怪物标准值 ──

test("§3.1 普通怪：同级标准装 4 箭打死", () => {
  for (const L of [1, 10, 20, 40, 60]) {
    assert.equal(Math.ceil(monsterHp(L) / stdAtk(L)), 4);
  }
});

test("§3.1 普通怪减伤后每击掉玩家 4.7%~7.5% 血", () => {
  for (const L of [1, 10, 20, 30, 40, 50, 60]) {
    const pct = damage({ atk: monsterAtk(L), reduction: damageReduction(stdDef(L), L) }) / stdHp(L);
    assert.ok(pct >= 0.0465 && pct <= 0.075, `${L} 级 ${pct}`);
  }
});

test("§3.1 精英、首领倍数", () => {
  near(monsterHp(20, "elite"), monsterHp(20) * 4, 1e-9);
  near(monsterAtk(20, "elite"), monsterAtk(20) * 1.5, 1e-9);
  near(monsterHp(20, "areaBoss"), monsterHp(20) * 40, 1e-9);
  near(monsterAtk(20, "areaBoss"), monsterAtk(20) * 2, 1e-9);
  near(monsterHp(20, "domainBoss"), monsterHp(20) * 60, 1e-9);
  near(monsterAtk(20, "domainBoss"), monsterAtk(20) * 2.5, 1e-9);
});

// ── §4 伤害公式 ──

test("§4 伤害最少 1 点", () => {
  assert.equal(damage({ atk: 0.1 }), 1);
  assert.equal(damage({ atk: 100, reduction: 1 }), 1);
});

test("§4 伤害各系数相乘、增伤相加", () => {
  near(damage({ atk: 100, skillMul: 2, bonus: 0.5, crit: 1.5, element: 1.2, levelFactor: 0.8, reduction: 0.25 }),
    100 * 2 * 1.5 * 1.5 * 1.2 * 0.8 * 0.75, 1e-9);
});

// ── §4.1 等级差系数 ──

test("§4.1 玩家打怪系数", () => {
  assert.equal(levelFactorPlayerHit(0), 1);
  near(levelFactorPlayerHit(5), 0.65, 1e-9);
  assert.equal(levelFactorPlayerHit(10), 0.3);
  assert.equal(levelFactorPlayerHit(20), 0.3);
  near(levelFactorPlayerHit(-10), 1.3, 1e-9);
  assert.equal(levelFactorPlayerHit(-20), 1.5);
  assert.equal(levelFactorPlayerHit(-30), 1.5);
});

test("§4.1 怪打玩家系数（d = 怪物等级 − 玩家等级）", () => {
  assert.equal(levelFactorMonsterHit(0), 1);
  near(levelFactorMonsterHit(5), 1.3, 1e-9);
  assert.equal(levelFactorMonsterHit(20), 2.0);
  near(levelFactorMonsterHit(-10), 0.5, 1e-9);
  assert.equal(levelFactorMonsterHit(-20), 0.3);
});

// ── §4.1 四个验算 ──

test("§4.1 验算 1：20 级打 25 级普通怪，约 8 箭，受伤 ×1.3", () => {
  const c = check(20, 25);
  near(c.perArrow, 53, 1);
  near(c.monsterHp, 413, 1);
  assert.equal(c.arrows, 8);
  near(c.takenMul, 1.3, 1e-9);
});

test("§4.1 验算 2：20 级打 30 级普通怪，约 22 箭", () => {
  const c = check(20, 30);
  near(c.perArrow, 24, 1);
  near(c.monsterHp, 527, 1); // 文档 527，算得 526.9
  assert.equal(c.arrows, 22);
});

test("§4.1 验算 3：30 级回到 20 级区域，2 箭", () => {
  const c = check(30, 20);
  near(c.perArrow, 172, 1);
  near(c.monsterHp, 324, 1);
  assert.equal(c.arrows, 2);
});

test("§4.1 验算 4：40 级回到 20 级区域，1~2 箭，暴击必定 1 箭", () => {
  const c = check(40, 20);
  near(c.perArrow, 322, 1);
  near(c.monsterHp, 324, 1);
  assert.ok(c.arrows >= 1 && c.arrows <= 2);
  assert.equal(c.arrowsCrit, 1);
  // 浮动 ±5% 下暴击也必定 1 箭
  assert.ok(damage({ atk: stdAtk(40), levelFactor: 1.5, crit: BASE_CRIT_DMG, variance: 0.95 }) >= c.monsterHp);
});

// ── §6 经验 ──

for (const [L, xp] of DOC_XP_TABLE) {
  test(`§6.1 ${L} 级升级所需 ${xp}（±0.5%）`, () => {
    near(xpToNext(L), xp, Math.max(1, xp * 0.005));
  });
}

test("§6.1 1 到 60 级总计约 17.8 万", () => {
  const t = totalXp(1, 60);
  assert.ok(t >= 177500 && t < 178500, String(t));
});

test("§6.2 同级普通怪约 25 只升一级（经验取整后相差不到 1 只）", () => {
  // xpToNext、monsterXp 都四舍五入成整数，比例不再正好是 25（20 级 = 24.48）
  for (const L of [1, 20, 59]) near(xpToNext(L) / monsterXp(L), 25, 1);
});

test("§6.2 经验递减：d<5 不减，高出 10 级只剩 10%", () => {
  assert.equal(xpDecay(24, 20), 1);
  near(xpDecay(25, 20), 0.85, 1e-9);
  near(xpDecay(28, 20), 0.4, 1e-9);
  near(xpDecay(30, 20), 0.1, 1e-9);
  near(xpDecay(40, 20), 0.1, 1e-9);
  assert.equal(xpDecay(10, 20), 1);
});
