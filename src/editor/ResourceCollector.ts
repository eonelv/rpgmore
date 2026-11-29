/**
 * 启动时收集场景里所有 ResourcePoint 组件（任意层级），转成运行时数据（任务 4.3，照 editor/WeatherStoneCollector.ts）。
 * 组装根把列表交给 game/world/Resources 的 rarePoints。编号重复的只保留第一个（控制台警告）。
 */
import { RarePointInfo } from "../data/World";
import { ResourcePoint } from "./ResourcePoint";

export class ResourceCollector {
    /** 递归收集 node 下所有启用的 ResourcePoint（深度优先），返回稀有素材点列表 */
    static collect(node: Laya.Node, out: RarePointInfo[] = []): RarePointInfo[] {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const r = child.getComponent(ResourcePoint);
            if (r && r.enabled) {
                const info = r.toInfo();
                if (out.some(o => o.id === info.id)) console.warn(`[ResourceCollector] 稀有素材点编号 "${info.id}" 重复，忽略后一个`);
                else out.push(info);
            }
            ResourceCollector.collect(child, out);
        }
        return out;
    }
}
