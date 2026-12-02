import { SpendResult } from "../../../../game/combat/Talents";

/**
 * TalentView - 天赋面板要用的只读视图（game/combat/Talents 的 Talents 类满足它）。
 * 用接口而不是直接 import 玩法类，保持 eone/game 模块不依赖具体玩法类（和 BagUI/CharacterUI 走 PanelHost.deps 同理）。
 */
export interface TalentView {
    /** 这个系是否已开放 */
    unlocked(tree: string): boolean;
    /** 某天赋当前点数 */
    pointsAt(tree: string, tier: number, slot: number): number;
    /** 某系已投入总点数 */
    treeSpent(tree: string): number;
    /** 第 N 层门槛 */
    tierGate(tier: number): number;
    /** 这一层是否已解锁 */
    tierUnlocked(tree: string, tier: number): boolean;
    /** 还能用的天赋点 */
    available(): number;
    /** 等级+境界给的总天赋点 */
    totalPoints(): number;
    /** 能不能点（null 可点，否则返回原因） */
    canSpend(tree: string, tier: number, slot: number): string | null;
    /** 加 1 点 */
    spend(tree: string, tier: number, slot: number): SpendResult;
    /** 重置（营火旁免费，atCampfire 由调用方给） */
    reset(atCampfire: boolean): boolean;
}

/**
 * TalentDeps - 天赋面板要读的数据（组装根 Game.ts 注入）。
 */
export interface TalentDeps {
    talents: TalentView;
    /** 当前等级 */
    level: () => number;
    /** 当前境界 */
    realm: () => number;
    /** 玩家现在是否在营火旁（决定能不能免费重置）；5.5 不读场景，由组装根判断 */
    atCampfire: () => boolean;
}

/**
 * TalentHost - 天赋面板和组装根的连接。组装根启动时设 deps。
 */
export class TalentHost {
    public static deps: TalentDeps | null = null;
}
