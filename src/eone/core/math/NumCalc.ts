/**
 * NumCalc - 属性与伤害计算的整数运算工具
 *
 * 属性、战力、伤害等内部数值统一使用 number 存储，取整语义与原 MyBigInt 保持一致：
 * 每一步乘除都立即向零截断，不保留小数，避免连乘链上出现浮点尾差。
 * 与后端通讯的 int64 字段仍然使用 MyBigInt，不走这里。
 */
export class NumCalc {
    /** 万分比基数 */
    public static readonly TEN_K = 10000;

    /**
     * 向零截断取整，语义与 MyBigInt 的整数除法一致
     */
    public static trunc(value: number): number {
        if (!isFinite(value)) {
            return 0;
        }
        return Math.trunc(value);
    }

    /**
     * 按万分比缩放：value * ratio / 10000，结果向零截断
     * 对应原 MyBigInt.scaleByTenK
     */
    public static scaleByTenK(value: number, ratio: number): number {
        if (ratio === NumCalc.TEN_K) {
            return NumCalc.trunc(value);
        }
        if (ratio === 0 || value === 0) {
            return 0;
        }
        if (!isFinite(value) || !isFinite(ratio)) {
            return 0;
        }
        return Math.trunc(value * ratio / NumCalc.TEN_K);
    }

    /**
     * 除以 10000 并向零截断
     * 对应原 MyBigInt.divTenK / divTenKFast
     */
    public static divTenK(value: number): number {
        if (!isFinite(value)) {
            return 0;
        }
        return Math.trunc(value / NumCalc.TEN_K);
    }

    /**
     * 整数除法，向零截断；除数为 0 时返回 0
     * 对应原 MyBigInt.div
     */
    public static div(value: number, divisor: number): number {
        if (!divisor || !isFinite(value) || !isFinite(divisor)) {
            return 0;
        }
        return Math.trunc(value / divisor);
    }

    /**
     * 把任意来源的数值（含协议 MyBigInt、配置字符串）安全转成内部 number
     */
    public static toNumber(value: any): number {
        if (value === null || value === undefined) {
            return 0;
        }
        if (typeof value === "number") {
            return isFinite(value) ? value : 0;
        }
        // MyBigInt 及其他带 toString 的大数对象，统一按十进制字符串解析
        if (typeof value === "object" && typeof value.toString === "function") {
            const parsed = Number(value.toString());
            return isFinite(parsed) ? parsed : 0;
        }
        const parsed = Number(value);
        return isFinite(parsed) ? parsed : 0;
    }

    /**
     * 转成非负整数，用于血量、消耗等不允许负值的场景
     */
    public static toNonNegativeInt(value: any): number {
        return Math.max(0, NumCalc.trunc(NumCalc.toNumber(value)));
    }
}
