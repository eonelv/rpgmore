# tools/

开发工具：测试、数值模拟、配置检查。只在开发时用，不进入游戏构建，也不给游戏引入运行时依赖（计划 §3.1、§9）。

## 安装

需要 Node（本机 v24）。

```
cd tools
npm install
```

开发依赖只有 `typescript`（5.9.3）和 `tsx`，版本锁定在 package.json 和 package-lock.json。

TypeScript 没用 6.x/7.x：项目根 tsconfig.json 用的是 `moduleResolution: "node"`，TS 7 已移除这个选项，TS 6 会把它当弃用错误报出来。

## 脚本

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 `tools/test/` 下全部 `*.test.ts`，有失败时退出码为 1 |
| `npx tsx test/run.ts balance` | 只运行文件路径包含 `balance` 的测试文件 |
| `npm run typecheck` | 用本目录的 tsc 对**项目根** tsconfig.json 做 `--noEmit`（检查整个游戏工程） |
| `npm run balance` | 运行 balanceSim，打印设计 02 的标准值表、§4.1 验算、经验表、节奏核对 |
| `npm run check` | 运行 configCheck，配置表检查（提交前必须通过，计划 §3.3） |

## 写测试

在 `tools/test/` 下（可以有子目录）新建 `xxx.test.ts`：

```ts
import { test, assert, near } from "./run.ts";

test("名字", () => {
  assert.equal(1 + 1, 2);   // assert 就是 node:assert/strict
  near(0.1 + 0.2, 0.3, 1e-9);
});
```

只测试不依赖 Laya 的代码：`src/core/`、`src/data/`、`game/combat/Damage.ts` 这类纯函数（计划 §3.4）。

## 加配置检查

在 `configCheck.ts` 里调用 `register("检查名", () => 错误列表)`，返回空数组表示通过。

## 文件

- `balanceSim.ts`：设计 02 的公式和打印。公式部分是临时副本，任务 0.4 建好 `src/data/Balance.ts` 后改为 import 那边的实现。
- `configCheck.ts`：配置检查的注册和运行。
- `test/run.ts`：测试运行器。
- `tsconfig.json`：tools 自身的配置（Node、tsx）。可以用相对路径 `../src/core/xxx`、`../src/data/xxx`，也可以用别名 `@core/xxx`、`@data/xxx`。
