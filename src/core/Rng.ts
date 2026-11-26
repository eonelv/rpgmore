/**
 * 确定性随机。
 *
 * 玩法逻辑禁止用 Math.random（见实现计划 §3.1 第 1 条）：世界、刷新位置、天气、事件、外圈内容
 * 必须用这里的函数，保证同一个种子、同样的输入永远得到同样的结果（存档、多端、复现问题都依赖这一点）。
 * Math.random 只允许用于纯表现：粒子抖动、伤害浮动、AI 闲逛、音效变调。
 *
 * 唯一的例外依赖：这里 import 了 world/Noise.ts 的 hash2。
 * 原因：Noise.ts 是纯函数、不依赖 Laya；而且世界生成已经大量使用 hash2，
 * 只保留一份算法才能保证 Rng.hash 和现有代码的结果逐位相同（复制一份将来容易改了一边忘了另一边）。
 * core/ 不允许 import world/ 的其他任何文件。
 */
import { hash2 } from "../world/Noise";

/**
 * 坐标哈希，返回 [0,1)。和 hash2(a, b, salt) 完全相同。
 * salt 的写法沿用现有代码：世界种子 + 每种用途一个固定常量，例如 hash(gx, gz, SEED + 777)。
 * 不同用途必须用不同的常量，否则两处随机会完全相关。
 */
export function hash(a: number, b: number, salt: number): number {
    return hash2(a, b, salt);
}

/** 坐标哈希取整，返回 [0, n) 的整数；n 必须 ≥ 1 */
export function int(a: number, b: number, salt: number, n: number): number {
    return Math.floor(hash2(a, b, salt) * n);
}

/** 按坐标哈希从数组里选一个元素；空数组返回 undefined */
export function pick<T>(arr: readonly T[], a: number, b: number, salt: number): T {
    return arr[int(a, b, salt, arr.length)];
}

/**
 * 带状态的确定性随机序列（用于外圈内容生成这类"一次要很多个随机数"的场合）。
 *
 * 实现是计数器式的：第 i 个数 = hash2(i, stream, seed)。好处是状态只有一个整数，
 * 可以直接存档（state），也可以跳到任意位置；同一个 seed 下不同 stream 互不相关。
 */
export class SeededRng {
    /** 下一个要取的序号 */
    private counter = 0;

    /**
     * @param seed 种子，通常是 SEED + 用途常量
     * @param stream 序列编号（例如外圈单元的编号），同一 seed 下不同 stream 得到不同的序列
     */
    constructor(private readonly seed: number, private readonly stream = 0) { }

    /** 下一个 [0,1) 的数 */
    next(): number {
        return hash2(this.counter++, this.stream, this.seed);
    }

    /** 下一个 [min, max) 的浮点数 */
    range(min: number, max: number): number {
        return min + (max - min) * this.next();
    }

    /** 下一个 [0, n) 的整数；n 必须 ≥ 1 */
    int(n: number): number {
        return Math.floor(this.next() * n);
    }

    /** 从数组里随机选一个元素；空数组返回 undefined（但仍然消耗一个数，保证序列位置不受数组长度影响） */
    pick<T>(arr: readonly T[]): T {
        return arr[this.int(arr.length)];
    }

    /** 当前序号，可以存档；赋值后从该位置继续 */
    get state(): number { return this.counter; }
    set state(v: number) { this.counter = v | 0; }
}
