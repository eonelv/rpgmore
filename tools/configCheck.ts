/**
 * 配置表检查（计划 §3.2）。提交前必须通过：cd tools && npm run check
 *
 * 后续每张配置表（src/data/ 下的 Units、Items、Drops、Quests……）的检查项都加在这里：
 * ID 唯一、引用存在（掉落表引用的素材 ID、任务引用的 NPC 和刷怪点）、数值在合理范围、
 * 设计文档里写明的规则（例如"每件橙装 ≥ 3 个区域素材"）。
 *
 * 加检查项：调用 register(name, fn)，fn 返回错误信息列表，空列表表示通过。
 * 任何检查有错误、或检查函数自身抛异常，进程退出码为 1。
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { RANDOM_KIND, UNIT_DEFS } from "../src/data/Units.ts";
import { DROP_TABLES, MAX_MAT_ENTRIES } from "../src/data/Drops.ts";
import { MATERIALS } from "../src/data/Materials.ts";

/** 一个检查项 */
export interface CheckItem {
  /** 检查名，输出时显示 */
  name: string;
  /** 返回错误列表，空表示通过 */
  run: () => string[] | Promise<string[]>;
}

const items: CheckItem[] = [];

/** 注册检查项 */
export function register(name: string, run: CheckItem["run"]): void {
  items.push({ name, run });
}

/** tools/ 目录 */
const TOOLS_DIR = dirname(fileURLToPath(import.meta.url));

// ───────────────────────── 检查项 ─────────────────────────

// 占位：tools/ 自身的目录结构完整。等 src/data/ 建好后换成真正的配置表检查。
register("tools 目录结构", () => {
  const required = ["package.json", "tsconfig.json", "balanceSim.ts", "configCheck.ts", "test/run.ts"];
  return required.filter((f) => !existsSync(join(TOOLS_DIR, f))).map((f) => `缺少 tools/${f}`);
});

// 怪物种类表（data/Units.ts，计划修订 #34）：野外随机种类存在；倍数、速度、距离、体型为正数；放弃追击距离不小于仇恨距离
register("怪物种类表 UNIT_DEFS", () => {
  const errs: string[] = [];
  if (!UNIT_DEFS[RANDOM_KIND]) errs.push(`RANDOM_KIND "${RANDOM_KIND}" 不在表中`);
  const positive = ["hpMul", "atkMul", "xpMul", "speed", "aggro", "leash", "size", "throwRange", "throwCd"] as const;
  for (const [id, d] of Object.entries(UNIT_DEFS)) {
    if (!d.name) errs.push(`${id}：缺少 name`);
    for (const k of positive) {
      const v = (d as unknown as Record<string, number>)[k];
      if (!(typeof v === "number" && isFinite(v) && v > 0)) errs.push(`${id}.${k} 应为正数，现为 ${v}`);
    }
    if (d.leash < d.aggro) errs.push(`${id}：leash(${d.leash}) 小于 aggro(${d.aggro})`);
    for (const c of [d.color, d.chaseColor]) {
      if (!Array.isArray(c) || c.length !== 3 || c.some((x) => !(x >= 0 && x <= 1))) errs.push(`${id}：颜色应为 3 个 0~1 的数`);
    }
  }
  return errs;
});

// 掉落表（data/Drops.ts，任务 1.6）：每个怪物种类都有掉落表、引用的素材存在、概率在 0~1、
// 金币和数量范围 min ≤ max 且非负；素材表的 id 和键一致
register("掉落表 DROP_TABLES", () => {
  const errs: string[] = [];
  const range = (where: string, r: readonly number[], int: boolean) => {
    if (!Array.isArray(r) || r.length !== 2 || r.some((x) => !(typeof x === "number" && isFinite(x) && x >= 0)))
      errs.push(`${where} 应为两个非负数，现为 ${JSON.stringify(r)}`);
    else if (r[0] > r[1]) errs.push(`${where}：min(${r[0]}) > max(${r[1]})`);
    else if (int && r.some((x) => x !== Math.floor(x))) errs.push(`${where} 应为整数，现为 ${JSON.stringify(r)}`);
  };
  for (const [id, m] of Object.entries(MATERIALS)) {
    if (m.id !== id) errs.push(`素材 ${id}：id 字段是 "${m.id}"，应和键相同`);
    if (!m.name) errs.push(`素材 ${id}：缺少 name`);
  }
  for (const kind of Object.keys(UNIT_DEFS)) if (!DROP_TABLES[kind]) errs.push(`怪物 ${kind} 没有掉落表`);
  for (const [kind, t] of Object.entries(DROP_TABLES)) {
    if (!UNIT_DEFS[kind]) errs.push(`掉落表 ${kind}：不是已有的怪物种类`);
    range(`${kind}.gold`, t.gold, false);
    t.mats.forEach((m, i) => {
      if (!MATERIALS[m.id]) errs.push(`${kind}.mats[${i}]：素材 "${m.id}" 不在素材表里`);
      if (!(typeof m.chance === "number" && m.chance >= 0 && m.chance <= 1)) errs.push(`${kind}.mats[${i}].chance 应在 0~1，现为 ${m.chance}`);
      range(`${kind}.mats[${i}].count`, m.count, true);
    });
    if (t.mats.length > MAX_MAT_ENTRIES) errs.push(`${kind}：素材条目 ${t.mats.length} 个，超过 MAX_MAT_ENTRIES(${MAX_MAT_ENTRIES})`);
  }
  return errs;
});

// ───────────────────────── 运行 ─────────────────────────

/** 运行全部检查，返回错误总数 */
export async function runAll(list: ReadonlyArray<CheckItem> = items): Promise<number> {
  let total = 0;
  for (const it of list) {
    let errs: string[];
    try {
      errs = await it.run();
    } catch (e) {
      errs = [`检查自身出错：${e instanceof Error ? e.message : String(e)}`];
    }
    total += errs.length;
    if (errs.length === 0) console.log(`✓ ${it.name}`);
    else {
      console.log(`✗ ${it.name}（${errs.length} 个错误）`);
      for (const e of errs) console.log(`    ${e}`);
    }
  }
  console.log(`\n配置检查：${list.length} 项，错误 ${total} 个`);
  return total;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const n = await runAll();
  if (n > 0) process.exitCode = 1;
}
