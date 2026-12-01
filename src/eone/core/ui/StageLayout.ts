import { GameConst } from "../../framework/GameConst";

/**
 * StageLayout - 舞台有效内容区布局工具
 * 统一处理“左右居中、最大宽度限制”的横向布局基准。
 */
export class StageLayout {
    /**
     * 获取当前有效内容宽度
     * 规则：不超过 MAX_WIDTH，其余情况下跟随当前舞台宽度。
     */
    public static getContentWidth(stageWidth: number = Number(Laya.stage?.width || 0)): number {
        const safeStageWidth = Math.max(0, Number(stageWidth || 0));
        return Math.min(safeStageWidth, GameConst.MAX_WIDTH);
    }

    /**
     * 获取当前有效内容区左边距
     * 规则：有效内容区在舞台中左右居中。
     */
    public static getContentLeft(stageWidth: number = Number(Laya.stage?.width || 0)): number {
        const safeStageWidth = Math.max(0, Number(stageWidth || 0));
        const contentWidth = this.getContentWidth(safeStageWidth);
        return (safeStageWidth - contentWidth) * 0.5;
    }

    /**
     * 获取当前有效内容区矩形
     */
    public static getContentRect(
        stageWidth: number = Number(Laya.stage?.width || 0),
        stageHeight: number = Number(Laya.stage?.height || 0)
    ): { x: number; y: number; width: number; height: number } {
        return {
            x: this.getContentLeft(stageWidth),
            y: 0,
            width: this.getContentWidth(stageWidth),
            height: Math.max(0, Number(stageHeight || 0))
        };
    }
}
