/**
 * 数值模拟：实现设计 02 的公式，打印标准值表、等级差验算、经验表和节奏核对。
 * 来源：设计/02-角色成长与数值.md §3、§3.1、§4、§4.1、§6
 *
 * 注意：公式的正式位置是 src/data/Balance.ts（任务 0.4 创建）。
 * 这里是临时副本，0.4 完成后改为 import src/data/Balance.ts，这里的副本删除，
 * 本文件只保留打印部分。
 *
 * 用法：cd tools && npm run balance
 */
import { pathToFileURL } from "node:url";

// ───────────────────────── 公式副本（0.4 后删除） ─────────────────────────

/** 每级基础属性涨幅（设计 02 §3），g(L) = 1.05^(L−1) */
export const LEVEL_GROWTH = 1.05;
/** 1 级基础攻击 */
export const BASE_ATK = 20;
/** 1 级基础生命 */
export const BASE_HP = 200;
/** 每级基础防御 */
export const BASE_DEF_PER_LEVEL = 18;
/** 标准装备（同级蓝装 +5）的攻击倍数 */
export const STD_ATK_MUL = 1.6;
/** 标准装备的生命倍数 */
export const STD_HP_MUL = 1.5;
/** 标准装备的防御倍数 */
export const STD_DEF_MUL = 2;

/** 怪物标准值（设计 02 §3.1）：普通怪生命 = 4 × 标准攻击(L) */
export const MONSTER_HP_PER_STD_ATK = 4;
/** 普通怪攻击 = 0.086 × 标准生命(L) */
export const MONSTER_ATK_PER_STD_HP = 0.086;

/** 怪物档次倍数（相对普通怪），设计 02 §3.1 */
export const MONSTER_TIERS = {
  normal: { hp: 1, atk: 1 },
  elite: { hp: 4, atk: 1.5 },
  areaBoss: { hp: 40, atk: 2 },
  domainBoss: { hp: 60, atk: 2.5 },
} as const;
export type MonsterTier = keyof typeof MONSTER_TIERS;

/** 减伤公式里每级攻击者等级的系数：减伤 = 防御 / (防御 + 40 × 攻击者等级 + 200) */
export const DR_PER_LEVEL = 40;
/** 减伤公式里的常数项 */
export const DR_CONST = 200;

/** 升级经验（设计 02 §6.1）：升到 L+1 所需 = 100 × 1.09^(L−1) */
export const XP_BASE = 100;
/** 经验每级涨幅 */
export const XP_GROWTH = 1.09;
/** 普通怪经验 = 4 × 1.09^(L−1)（设计 02 §6.2） */
export const MONSTER_XP_BASE = 4;
/** 满级 */
export const MAX_LEVEL = 60;

/** g(L) = 1.05^(L−1) */
export function g(level: number): number {
  return Math.pow(LEVEL_GROWTH, level - 1);
}
export function baseAtk(level: number): number {
  return BASE_ATK * g(level);
}
export function baseHp(level: number): number {
  return BASE_HP * g(level);
}
export function baseDef(level: number): number {
  return BASE_DEF_PER_LEVEL * level;
}
export function stdAtk(level: number): number {
  return baseAtk(level) * STD_ATK_MUL;
}
export function stdHp(level: number): number {
  return baseHp(level) * STD_HP_MUL;
}
export function stdDef(level: number): number {
  return baseDef(level) * STD_DEF_MUL;
}

/** 怪物生命（设计 02 §3.1），tier 默认普通怪 */
export function monsterHp(level: number, tier: MonsterTier = "normal"): number {
  return MONSTER_HP_PER_STD_ATK * stdAtk(level) * MONSTER_TIERS[tier].hp;
}
/** 怪物攻击（设计 02 §3.1） */
export function monsterAtk(level: number, tier: MonsterTier = "normal"): number {
  return MONSTER_ATK_PER_STD_HP * stdHp(level) * MONSTER_TIERS[tier].atk;
}

/** 减伤比例（设计 02 §4）。怪物没有防御，玩家打怪时不用 */
export function damageReduction(defense: number, attackerLevel: number): number {
  return defense / (defense + DR_PER_LEVEL * attackerLevel + DR_CONST);
}

/**
 * 玩家打怪的等级差系数（设计 02 §4.1）。
 * d = 怪物等级 − 玩家等级。d>0：max(0.3, 1−0.07d)；d<0：min(1.5, 1+0.03|d|)。
 */
export function levelFactorPlayerHit(d: number): number {
  if (d > 0) return Math.max(0.3, 1 - 0.07 * d);
  if (d < 0) return Math.min(1.5, 1 + 0.03 * -d);
  return 1;
}

/**
 * 怪打玩家的等级差系数（设计 02 §4.1）。
 * d 同样取"怪物等级 − 玩家等级"（与表头"d>0 怪物等级高"和验算 1 的"×1.3"一致，
 * 而不是字面上的"目标 − 攻击者"，见进度日志 0.5 的差异说明）。
 * d>0：min(2.0, 1+0.06d)；d<0：max(0.3, 1−0.05|d|)。
 */
export function levelFactorMonsterHit(d: number): number {
  if (d > 0) return Math.min(2.0, 1 + 0.06 * d);
  if (d < 0) return Math.max(0.3, 1 - 0.05 * -d);
  return 1;
}

/** 伤害计算的输入（设计 02 §4） */
export interface DamageInput {
  /** 攻击者攻击 */
  atk: number;
  /** 技能倍率，普攻 1 */
  skillMul?: number;
  /** 增伤合计（相加），例如 0.3 表示 +30% */
  bonus?: number;
  /** 暴击系数：暴击时为暴击伤害（如 1.5），否则 1 */
  crit?: number;
  /** 元素系数，无元素 1 */
  element?: number;
  /** 等级差系数 */
  levelFactor?: number;
  /** 目标减伤比例，0~1 */
  reduction?: number;
  /** 浮动系数，0.95~1.05；模拟时默认 1（不浮动） */
  variance?: number;
}

/** 最少伤害（设计 02 §4） */
export const MIN_DAMAGE = 1;
/** 伤害浮动幅度 ±5% */
export const DAMAGE_VARIANCE = 0.05;

/** 伤害公式（设计 02 §4），返回未取整的伤害，最少 1 */
export function damage(i: DamageInput): number {
  const v =
    i.atk *
    (i.skillMul ?? 1) *
    (1 + (i.bonus ?? 0)) *
    (i.crit ?? 1) *
    (i.element ?? 1) *
    (i.levelFactor ?? 1) *
    (1 - (i.reduction ?? 0)) *
    (i.variance ?? 1);
  return Math.max(MIN_DAMAGE, v);
}

/** 升到 L+1 级所需经验（设计 02 §6.1） */
export function xpToNext(level: number): number {
  return XP_BASE * Math.pow(XP_GROWTH, level - 1);
}
/** 从 from 级升到 to 级的总经验 */
export function totalXp(from: number, to: number): number {
  let s = 0;
  for (let l = from; l < to; l++) s += xpToNext(l);
  return s;
}
/** 普通怪经验（设计 02 §6.2），L 为怪物等级 */
export function monsterXp(level: number): number {
  return MONSTER_XP_BASE * Math.pow(XP_GROWTH, level - 1);
}
/** 精英经验倍数 */
export const ELITE_XP_MUL = 5;

/**
 * 经验递减系数（设计 02 §6.2）。d = 玩家等级 − 怪物等级；
 * d ≥ 5 时 max(0.1, 1 − 0.15 × (d − 4))，否则 1。
 */
export function xpDecay(playerLevel: number, monsterLevel: number): number {
  const d = playerLevel - monsterLevel;
  if (d >= 5) return Math.max(0.1, 1 - 0.15 * (d - 4));
  return 1;
}

// ───────────────────────── 验算 ─────────────────────────

/** 一次"玩家打普通怪"的验算结果（标准装、不暴击、不浮动） */
export interface Check {
  playerLevel: number;
  monsterLevel: number;
  /** 每箭伤害 */
  perArrow: number;
  /** 怪物生命 */
  monsterHp: number;
  /** 需要几箭 */
  arrows: number;
  /** 暴击（150%）时需要几箭 */
  arrowsCrit: number;
  /** 怪物打玩家的等级差系数 */
  takenMul: number;
}

/** 普攻间隔 0.5 秒（设计 02 §2） */
export const BASE_ATTACK_INTERVAL = 0.5;
/** 基础暴击伤害 150%（设计 02 §2） */
export const BASE_CRIT_DMG = 1.5;

export function check(playerLevel: number, monsterLevel: number): Check {
  const d = monsterLevel - playerLevel;
  const lf = levelFactorPlayerHit(d);
  const perArrow = damage({ atk: stdAtk(playerLevel), levelFactor: lf });
  const hp = monsterHp(monsterLevel);
  const crit = damage({ atk: stdAtk(playerLevel), levelFactor: lf, crit: BASE_CRIT_DMG });
  return {
    playerLevel,
    monsterLevel,
    perArrow,
    monsterHp: hp,
    arrows: Math.ceil(hp / perArrow),
    arrowsCrit: Math.ceil(hp / crit),
    takenMul: levelFactorMonsterHit(d),
  };
}

/** 设计 02 §4.1 的四个验算：[玩家等级, 怪物等级, 文档写的箭数] */
export const DOC_CHECKS: ReadonlyArray<[number, number, string]> = [
  [20, 25, "约 8 箭"],
  [20, 30, "约 22 箭"],
  [30, 20, "2 箭"],
  [40, 20, "1~2 箭（暴击必定 1 箭）"],
];

/** 设计 02 §3 表格里写的数字：[L, g, 基础攻击, 标准攻击, 基础生命, 标准生命, 标准防御] */
export const DOC_STD_TABLE: ReadonlyArray<readonly number[]> = [
  [1, 1.0, 20, 32, 200, 300, 36],
  [10, 1.55, 31, 50, 310, 465, 360],
  [20, 2.53, 51, 81, 505, 758, 720],
  [30, 4.12, 82, 132, 823, 1235, 1080],
  [40, 6.71, 134, 215, 1341, 2012, 1440],
  [50, 10.92, 218, 349, 2184, 3276, 1800],
  [60, 17.79, 356, 569, 3558, 5337, 2160],
];

/** 设计 02 §6.1 表格：[L, 所需经验] */
export const DOC_XP_TABLE: ReadonlyArray<[number, number]> = [
  [1, 100],
  [10, 217],
  [20, 514],
  [30, 1217],
  [40, 2880],
  [50, 6818],
  [59, 14800],
];

/** 设计 02 §6.3 节奏目标：[起始级, 结束级, 每级分钟, 文档写的段落小时] */
export const DOC_PACING: ReadonlyArray<[number, number, number, number]> = [
  [1, 10, 8, 1.2],
  [10, 20, 20, 3.3],
  [20, 40, 35, 12],
  [40, 60, 60, 20],
];
/** 设计 02 §6.2：经验来自怪物的目标比例 */
export const MONSTER_XP_SHARE = 0.4;

// ───────────────────────── 打印 ─────────────────────────

function pad(s: string | number, w: number): string {
  const t = String(s);
  return t.length >= w ? t : " ".repeat(w - t.length) + t;
}
function row(cells: Array<string | number>, w = 10): string {
  return cells.map((c) => pad(c, w)).join("");
}
function f(n: number, digits = 0): string {
  return n.toFixed(digits);
}

/** 文档值和计算值是否在容差内，返回标记 */
function mark(doc: number, calc: number, tol: number): string {
  return Math.abs(doc - calc) <= tol ? "一致" : `差异(文档 ${doc})`;
}

function printStdTable(): number {
  let diffs = 0;
  console.log("\n== 设计 02 §3 标准值表 ==");
  console.log(row(["等级", "g(L)", "基础攻击", "标准攻击", "基础生命", "标准生命", "标准防御", "核对"]));
  for (const d of DOC_STD_TABLE) {
    const L = d[0];
    const calc = [g(L), baseAtk(L), stdAtk(L), baseHp(L), stdHp(L), stdDef(L)];
    const notes: string[] = [];
    if (f(calc[0], 2) !== f(d[1], 2)) notes.push(`g 文档 ${d[1]} 算得 ${f(calc[0], 4)}`);
    const names = ["基础攻击", "标准攻击", "基础生命", "标准生命", "标准防御"];
    for (let k = 1; k < 6; k++) {
      const r = Math.round(calc[k]);
      if (r !== d[k + 1]) {
        notes.push(`${names[k - 1]} 文档 ${d[k + 1]} 算得 ${f(calc[k], 2)}`);
        if (Math.abs(calc[k] - d[k + 1]) > 1) diffs++;
      }
    }
    console.log(
      row([L, f(calc[0], 2), f(calc[1]), f(calc[2]), f(calc[3]), f(calc[4]), f(calc[5])]) +
        "  " +
        (notes.length ? notes.join("；") : "一致"),
    );
  }

  console.log("\n-- 标准防御对同级怪的减伤（文档：1 级 13%、20 级 42%、60 级 45%）--");
  for (const L of [1, 20, 60]) {
    console.log(`  ${L} 级：${f(damageReduction(stdDef(L), L) * 100, 1)}%`);
  }

  console.log("\n== 设计 02 §3.1 怪物标准值（普通怪）==");
  console.log(row(["等级", "生命", "攻击", "掉玩家血%", "精英生命", "区域首领", "域首领"]));
  for (const L of [1, 10, 20, 30, 40, 50, 60]) {
    const hitPct = damage({ atk: monsterAtk(L), reduction: damageReduction(stdDef(L), L) }) / stdHp(L);
    console.log(
      row([L, f(monsterHp(L)), f(monsterAtk(L), 1), f(hitPct * 100, 2), f(monsterHp(L, "elite")), f(monsterHp(L, "areaBoss")), f(monsterHp(L, "domainBoss"))]),
    );
  }
  console.log("  文档：减伤后每击掉玩家 5%~7.5% 血（同级、标准装）");
  const bossArrows = monsterHp(20, "areaBoss") / stdAtk(20);
  console.log(
    `  区域首领（同级、普攻 0.5 秒一箭、不暴击）：${f(bossArrows)} 箭 ≈ ${f(bossArrows * BASE_ATTACK_INTERVAL)} 秒（文档：约 60~90 秒）`,
  );
  return diffs;
}

function printChecks(): void {
  console.log("\n== 设计 02 §4.1 四个验算（标准装，不暴击、不浮动；怪物无防御）==");
  for (const [p, m, doc] of DOC_CHECKS) {
    const c = check(p, m);
    console.log(
      `  ${p} 级打 ${m} 级普通怪：每箭 ${f(c.perArrow, 1)}，怪物生命 ${f(c.monsterHp, 1)}，` +
        `需要 ${c.arrows} 箭（暴击 ${c.arrowsCrit} 箭），受到伤害 ×${f(c.takenMul, 2)}；文档：${doc}`,
    );
  }
}

function printXp(): void {
  console.log("\n== 设计 02 §6.1 升级所需经验 ==");
  console.log(row(["等级", "文档", "计算", "核对"]));
  for (const [L, doc] of DOC_XP_TABLE) {
    const c = xpToNext(L);
    console.log(row([L, doc, f(c, 1)]) + "  " + mark(doc, c, Math.max(1, doc * 0.005)));
  }
  const total = totalXp(1, MAX_LEVEL);
  console.log(`  1 到 60 级总计：${f(total)}（文档：约 17.8 万）`);

  console.log("\n-- 经验递减（玩家高出 d 级）--");
  console.log("  " + [0, 4, 5, 6, 8, 10, 15].map((d) => `d=${d}:${f(xpDecay(20 + d, 20) * 100)}%`).join("  "));
}

function printPacing(): void {
  console.log("\n== 设计 02 §6.3 节奏核对 ==");
  console.log("  每级需要杀的同级普通怪 = 升级所需(L) ÷ 普通怪经验(L)");
  console.log(row(["等级", "所需经验", "怪物经验", "只靠杀怪", "40%靠杀怪"], 12));
  for (const L of [1, 10, 20, 30, 40, 50, 59]) {
    const need = xpToNext(L);
    const per = monsterXp(L);
    console.log(row([L, f(need), f(per, 1), f(need / per, 1), f((need * MONSTER_XP_SHARE) / per, 1)], 12));
  }
  console.log("\n  段落时长（每级分钟 × 级数）；以及按 40% 经验、40% 时间来自杀怪时，平均每只怪可用的秒数：");
  let sum = 0;
  for (const [a, b, min, docH] of DOC_PACING) {
    const levels = b - a;
    const h = (levels * min) / 60;
    sum += h;
    const killsPerLevel = (xpToNext(a) * MONSTER_XP_SHARE) / monsterXp(a);
    const secPerKill = (min * 60 * MONSTER_XP_SHARE) / killsPerLevel;
    console.log(
      `  ${a}–${b}：${levels} 级 × ${min} 分钟 = ${f(h, 2)} 小时（文档约 ${docH}）；每只怪约 ${f(secPerKill)} 秒`,
    );
  }
  console.log(`  合计 ${f(sum, 1)} 小时（文档约 36 小时）`);
}

export function main(): void {
  console.log("rpgmore 数值模拟（设计 02）");
  const diffs = printStdTable();
  printChecks();
  printXp();
  printPacing();
  console.log(`\n超出 ±1 取整误差的标准值差异：${diffs} 处`);
}

// 只有直接运行时打印，被测试 import 时不打印
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
