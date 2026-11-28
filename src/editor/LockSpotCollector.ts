/**
 * 启动时收集场景里所有 LockSpotPoint 组件（任意层级），转成运行时数据（任务 3.3，照 editor/TownCollector.ts）。
 * - 锁点 → LockSpotInfo 放进 world/LockStamps 的 LockStampRegistry（组装根再把 registry.stamp 挂到印章钩子上，在聚落之后）
 * - 同一份 registry.all 交给 game/world/LockSpots（到达判定、可达统计）
 *
 * 编号重复的锁点只收第一个，其余打警告（编号是任务目标和存档的引用，不能重复）。
 */
import { LockStampRegistry } from "../world/LockStamps";
import { LockSpotPoint } from "./LockSpotPoint";

export class LockSpotCollector {
    /** 递归收集锁点（深度优先） */
    static collect(node: Laya.Node, registry: LockStampRegistry) {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const lp = child.getComponent(LockSpotPoint);
            if (lp && lp.enabled) {
                const info = lp.toInfo();
                if (registry.byId(info.id)) console.warn(`[LockSpotCollector] 锁点编号重复："${info.id}"，后面的没有收`);
                else registry.add(info);
            }
            LockSpotCollector.collect(child, registry);
        }
    }
}
