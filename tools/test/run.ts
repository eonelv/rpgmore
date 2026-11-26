/**
 * 极简测试运行器（计划 §3.4）。不引入 jest/mocha，只用 Node 自带模块。
 *
 * 用法：cd tools && npm test           运行 tools/test/ 下全部 *.test.ts
 *       npx tsx test/run.ts balance     只运行文件名包含 "balance" 的测试文件
 *
 * 写测试：在 tools/test/ 任意子目录建 xxx.test.ts，
 *   import { test, assert } from "./run.ts";
 *   test("名字", () => { assert.equal(1 + 1, 2); });
 * 用例可以是 async 函数。抛出异常即失败。有失败时进程退出码为 1。
 */
import nodeAssert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 断言：直接用 node:assert/strict */
export const assert = nodeAssert;

/** 一个已注册的用例 */
interface Case {
  name: string;
  fn: () => void | Promise<void>;
  /** 来自哪个测试文件（相对 tools/test） */
  file: string;
}

/** 单个用例的执行结果 */
export interface CaseResult {
  name: string;
  file: string;
  ok: boolean;
  error?: unknown;
  ms: number;
}

const cases: Case[] = [];
/** 正在加载的测试文件，test() 注册时记录来源 */
let currentFile = "";

/** 注册一个用例 */
export function test(name: string, fn: () => void | Promise<void>): void {
  cases.push({ name, fn, file: currentFile });
}

/** 近似相等：|actual − expected| ≤ tol */
export function near(actual: number, expected: number, tol: number, msg?: string): void {
  if (!(Math.abs(actual - expected) <= tol)) {
    throw new nodeAssert.AssertionError({
      message: msg ?? `期望 ${expected} ±${tol}，实际 ${actual}`,
      actual,
      expected,
      operator: "near",
    });
  }
}

/** 依次执行一组用例，返回结果（运行器自测也用它） */
export async function runCases(list: ReadonlyArray<Omit<Case, "file"> & { file?: string }>): Promise<CaseResult[]> {
  const out: CaseResult[] = [];
  for (const c of list) {
    const t0 = performance.now();
    try {
      await c.fn();
      out.push({ name: c.name, file: c.file ?? "", ok: true, ms: performance.now() - t0 });
    } catch (e) {
      out.push({ name: c.name, file: c.file ?? "", ok: false, error: e, ms: performance.now() - t0 });
    }
  }
  return out;
}

/** 递归找出目录下所有 *.test.ts */
export function findTestFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...findTestFiles(p));
    else if (name.endsWith(".test.ts")) out.push(p);
  }
  return out.sort();
}

function describeError(e: unknown): string {
  if (e instanceof Error) return e.message.split("\n").map((l) => "      " + l).join("\n");
  return "      " + String(e);
}

async function main(): Promise<void> {
  const testDir = dirname(fileURLToPath(import.meta.url));
  const filter = process.argv[2];
  const files = findTestFiles(testDir).filter((f) => !filter || relative(testDir, f).includes(filter));
  if (files.length === 0) {
    console.log("没有找到测试文件");
    process.exitCode = 1;
    return;
  }

  // 逐个加载测试文件，加载时 test() 把用例注册进 cases
  let loadFailed = 0;
  for (const f of files) {
    currentFile = relative(testDir, f).replace(/\\/g, "/");
    try {
      await import(pathToFileURL(resolve(f)).href);
    } catch (e) {
      loadFailed++;
      console.log(`✗ 加载失败 ${currentFile}\n${describeError(e)}`);
    }
  }
  currentFile = "";

  const results = await runCases(cases);
  let lastFile = "";
  for (const r of results) {
    if (r.file !== lastFile) {
      console.log(`\n${r.file}`);
      lastFile = r.file;
    }
    if (r.ok) console.log(`  ✓ ${r.name} (${r.ms.toFixed(0)}ms)`);
    else console.log(`  ✗ ${r.name}\n${describeError(r.error)}`);
  }

  const failed = results.filter((r) => !r.ok).length;
  const passed = results.length - failed;
  console.log(`\n汇总：${files.length} 个文件，${results.length} 个用例，通过 ${passed}，失败 ${failed}` + (loadFailed ? `，加载失败 ${loadFailed} 个文件` : ""));
  if (failed > 0 || loadFailed > 0) process.exitCode = 1;
}

// 只有作为入口运行时才扫描执行；被测试文件 import 时只提供 test/assert。
// 这里不能用顶层 await：测试文件会反过来 import 本模块，顶层 await 会让两边互相等待。
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
