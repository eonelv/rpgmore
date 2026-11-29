/**
 * 启动时收集场景里所有 WeatherStonePoint 组件（任意层级），转成运行时数据（任务 4.2，照 editor/WaystoneCollector.ts）。
 * 组装根拿到列表后，交互键按 world/WeatherState 的 nearestStone 判断靠近了哪块。编号重复的只保留第一个（控制台警告）。
 */
import { WeatherStoneInfo } from "../data/Weather";
import { WeatherStonePoint } from "./WeatherStonePoint";

export class WeatherStoneCollector {
    /** 递归收集 node 下所有启用的 WeatherStonePoint（深度优先），返回观天石列表 */
    static collect(node: Laya.Node, out: WeatherStoneInfo[] = []): WeatherStoneInfo[] {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const w = child.getComponent(WeatherStonePoint);
            if (w && w.enabled) {
                const info = w.toInfo();
                if (out.some(o => o.id === info.id)) console.warn(`[WeatherStoneCollector] 观天石编号 "${info.id}" 重复，忽略后一个`);
                else out.push(info);
            }
            WeatherStoneCollector.collect(child, out);
        }
        return out;
    }
}
