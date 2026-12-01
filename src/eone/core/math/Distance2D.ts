/**
 * Distance2D - 战斗用二维距离工具
 *
 * 战斗里的范围判定、目标筛选、目标排序都属于高频热路径，
 * 每帧可能对全部存活怪物执行多次。这里统一提供不开平方的距离运算：
 * 比较两段距离、判断是否在半径内，都只用平方值，避免 Math.sqrt。
 *
 * 使用约定：
 * - 只做"远近比较"和"是否在范围内"时，一律用本类的平方距离接口。
 * - 只有确实需要距离数值本身（比如按距离算衰减系数、算飞行时间）时，
 *   才使用 distance()，它内部才会开平方。
 */
export class Distance2D {
    /**
     * 两点距离的平方。
     * 用于远近比较和范围判定，不开平方。
     */
    public static distanceSq(x1: number, y1: number, x2: number, y2: number): number {
        const dx = x2 - x1;
        const dy = y2 - y1;
        return dx * dx + dy * dy;
    }

    /**
     * 判断两点距离是否在 radius 之内（含边界），不开平方。
     * radius <= 0 时直接返回 false。
     */
    public static isInRange(x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        if (!(radius > 0)) {
            return false;
        }
        return Distance2D.distanceSq(x1, y1, x2, y2) <= radius * radius;
    }

    /**
     * 判断两点距离是否严格小于 radius，不开平方。
     * 用于需要排除边界的旧逻辑（例如原来写成 distance < range 的判定）。
     */
    public static isInRangeExclusive(x1: number, y1: number, x2: number, y2: number, radius: number): boolean {
        if (!(radius > 0)) {
            return false;
        }
        return Distance2D.distanceSq(x1, y1, x2, y2) < radius * radius;
    }

    /**
     * 真实距离，内部会开平方。
     * 只在确实需要距离数值参与后续计算时使用，不要用它做范围判定或排序。
     */
    public static distance(x1: number, y1: number, x2: number, y2: number): number {
        return Math.sqrt(Distance2D.distanceSq(x1, y1, x2, y2));
    }
}
