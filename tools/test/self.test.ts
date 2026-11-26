/**
 * 测试运行器自身的冒烟测试：通过的用例、预期失败能被捕获、异步用例、near 容差。
 */
import { test, assert, near, runCases, findTestFiles } from "./run.ts";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

test("同步用例通过", () => {
  assert.equal(1 + 1, 2);
});

test("异步用例通过", async () => {
  const v = await Promise.resolve(42);
  assert.equal(v, 42);
});

test("runCases 能捕获失败用例，不中断后续用例", async () => {
  const r = await runCases([
    { name: "失败", fn: () => assert.equal(1, 2) },
    { name: "抛异常", fn: () => { throw new Error("故意的"); } },
    { name: "异步失败", fn: async () => { await Promise.reject(new Error("异步故意的")); } },
    { name: "通过", fn: () => {} },
  ]);
  assert.deepEqual(r.map((x) => x.ok), [false, false, false, true]);
  assert.ok(r[0].error instanceof assert.AssertionError);
  assert.equal((r[1].error as Error).message, "故意的");
});

test("near 在容差内通过、容差外失败", () => {
  near(10.4, 10, 0.5);
  assert.throws(() => near(10.6, 10, 0.5), assert.AssertionError);
});

test("findTestFiles 能找到本文件", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const files = findTestFiles(dir).map((f) => f.replace(/\\/g, "/"));
  assert.ok(files.some((f) => f.endsWith("/self.test.ts")));
  assert.ok(!files.some((f) => f.endsWith("/run.ts")));
});
