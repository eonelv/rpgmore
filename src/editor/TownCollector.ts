/**
 * 启动时收集场景里所有 TownArea 和 NpcPoint 组件（任意层级），转成运行时数据（任务 3.7，照 editor/SpawnCollector.ts）。
 * - 聚落 → TownInfo 放进 TownRegistry（组装根再注入 generateChunk 的印章钩子）
 * - NPC 放置点 → NpcPlacement（npcId + 位置 + 朝向），组装根交给 game/actors/NpcManager 建实体
 *
 * 和 SpawnCollector 一样只认组件、不认节点名（聚落 id、npcId 是组件属性里显式选的）。
 */
import { TownRegistry } from "../world/Towns";
import { TownArea } from "./TownArea";
import { NpcPoint } from "./NpcPoint";

/** 一个 NPC 的摆放：npcId + 位置（米）+ 初始朝向（弧度，节点的 Y 旋转） */
export interface NpcPlacement {
    npcId: string;
    x: number;
    z: number;
    heading: number;
}

export class TownCollector {
    /** 递归收集聚落（深度优先） */
    static collectTowns(node: Laya.Node, registry: TownRegistry) {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const t = child.getComponent(TownArea);
            if (t && t.enabled) registry.add(t.toInfo());
            TownCollector.collectTowns(child, registry);
        }
    }

    /** 递归收集 NPC 放置点（深度优先），返回摆放列表 */
    static collectNpcs(node: Laya.Node, out: NpcPlacement[] = []): NpcPlacement[] {
        for (let i = 0; i < node.numChildren; i++) {
            const child = node.getChildAt(i);
            const np = child.getComponent(NpcPoint);
            if (np && np.enabled) {
                const s = child as Laya.Sprite3D;
                const p = s.transform.position;
                out.push({ npcId: np.npcId, x: p.x, z: p.z, heading: s.transform.localRotationEulerY * Math.PI / 180 });
            }
            TownCollector.collectNpcs(child, out);
        }
        return out;
    }
}
