/**
 * 数值模拟：调用 src/data/Balance.ts 的公式，打印标准值表、等级差验算、经验表和节奏核对。
 * 来源：设计/02-角色成长与数值.md §3、§3.1、§4、§4.1、§6
 *
 * 公式和常量只在 src/data/Balance.ts 一处（任务 0.4 起；0.5 时的临时副本已删除），
 * 本文件只保留验算（check）、文档原始数字（DOC_*）和打印部分。
 *
 * 用法：cd tools && npm run balance
 */
import { pathToFileURL } from "node:url";
import {
  g, baseAtk, baseHp, stdAtk, stdHp, stdDef,
  monsterHp, monsterAtk, damageReduction, damage,
  levelFactorPlayerHit, levelFactorMonsterHit,
  xpToNext, totalXp, monsterXp, xpDecay,
  BASE_ATTACK_INTERVAL, BASE_CRIT_DMG, MAX_LEVEL, MONSTER_XP_SHARE,
} from "../src/data/Balance.ts";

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
  console.log("  文档：减伤后每击掉玩家 4.7%~7.5% 血（同级、标准装）");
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
