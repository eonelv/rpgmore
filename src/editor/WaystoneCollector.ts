/**
 * 启动时收集场景里所有 WaystonePoint 组件（任意层级），转成运行时数据（任务 3.9b，照 editor/BossCollector.ts）。
 * 组装根拿到列表后交给 game/explore/Waystones。编号重复的只保留第一个（控制台警告）。
 */
import { WaystoneInfo } from "../data/Explore";
import { WaystonePoint } from "./WaystonePoint";

export class WaystoneCollector {
    /** 递归收集 node 下所有启用的 WaystonePoint（深度优先），返回风铃石列表 */
    static collect(node: Laya.Node, out: WaystoneInfo[] = []): WaystoneInfo[] {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const w = child.getComponent(WaystonePoint);
            if (w && w.enabled) {
                const info = w.toInfo();
                if (out.some(o => o.id === info.id)) console.warn(`[WaystoneCollector] 风铃石编号 "${info.id}" 重复，忽略后一个`);
                else out.push(info);
            }
            WaystoneCollector.collect(child, out);
        }
        return out;
    }
}
