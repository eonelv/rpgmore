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
