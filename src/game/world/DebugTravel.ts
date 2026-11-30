/**
 * 测试用的远距离寻路（由 0.3 从 Main.ts 拆出，逻辑不变）：
 * - G 键：前往 1~2 公里外的随机地点（测试长距离分段寻路和流式加载）
 * - H 键：沿山路去最近的、还没到过的山顶（在山顶再按去下一座）
 * （4.7 起手机上的"去远方""去山顶"按钮去掉了，位置给了坐骑键）
 * 随机地点用 Math.random：只是测试入口，不影响世界和存档。
 */
import { Player } from "../actors/Player";
import { PlayerNavigator } from "../actors/PlayerNavigator";
import { Vec2 } from "../../world/PathFinder";
import { nearestMountainTop } from "../../world/WorldGen";

export class DebugTravel {
    /** 已经到过的山顶；H 键会跳过它们，去还没去过的山 */
    private visitedPeaks: Vec2[] = [];
    /** 当前 H 键的目标山顶 */
    private peakTarget: Vec2 | null = null;

    constructor(private player: Player, private navigator: PlayerNavigator) { }

    travelFar() {
        const a = Math.random() * Math.PI * 2, d = 1000 + Math.random() * 1000;
        this.navigator.walkTo({ x: this.player.pos.x + Math.cos(a) * d, z: this.player.pos.z + Math.sin(a) * d });
    }

    /** H 键：沿山路寻路到最近的、还没到过的山顶 */
    climbNearestPeak() {
        const p = this.player.pos;
        // 到了（或站在）上一个目标山顶附近，记为到过
        const t = this.peakTarget;
        if (t && Math.hypot(t.x - p.x, t.z - p.z) < 20) this.visitedPeaks.push(t);
        const top = nearestMountainTop(p.x, p.z, this.visitedPeaks);
        if (!top) { console.log("附近没有修了山路的山"); return; }
        this.peakTarget = top;
        this.navigator.walkTo(top);
    }
}
