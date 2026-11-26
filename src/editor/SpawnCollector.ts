/**
 * 启动时收集场景里所有 SpawnPoint 组件（任意层级），转成运行时数据放进 SpawnRegistry。
 * 由 0.3 从 Main.ts 拆出（collectSpawnPoints），逻辑不变。
 */
import { SpawnRegistry } from "../world/Spawns";
import { SpawnPoint } from "./SpawnPoint";

export class SpawnCollector {
    /** 递归收集 node 下所有启用的 SpawnPoint（深度优先，顺序和原来一样） */
    static collect(node: Laya.Node, registry: SpawnRegistry) {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const sp = child.getComponent(SpawnPoint);
            if (sp && sp.enabled) registry.add(sp.toInfo());
            SpawnCollector.collect(child, registry);
        }
    }
}
