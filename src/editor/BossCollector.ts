/**
 * 启动时收集场景里所有 BossLair 组件（任意层级），转成运行时数据（任务 3.6，照 editor/SpawnCollector.ts）。
 * 组装根拿到列表后：
 * - 交给 game/actors/BossController（lairs 选项）
 * - 对每个巢穴调用 game/world/AreaLevel 的 setBossLair(x, z)（巢穴附近的怪物等级取区域上限）
 */
import { BossLairInfo } from "../data/Bosses";
import { BossLair } from "./BossLair";

export class BossCollector {
    /** 递归收集 node 下所有启用的 BossLair（深度优先），返回巢穴列表 */
    static collect(node: Laya.Node, out: BossLairInfo[] = []): BossLairInfo[] {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const lair = child.getComponent(BossLair);
            if (lair && lair.enabled) out.push(lair.toInfo());
            BossCollector.collect(child, out);
        }
        return out;
    }
}
