/**
 * WorldMapView - 大地图界面要用的地图（ui/Minimap 满足它）。
 * 用结构接口而不是 import ui/Minimap，和 MountHost、TalentHost 同理。
 */
export interface WorldMapView {
    /** 大地图的画面（界面把它放进地图框） */
    readonly bigView: Laya.Sprite;
    /** 大地图打开或改大小：地图左上角的舞台坐标、边长（像素） */
    openBig(x: number, y: number, size: number): void;
    /** 大地图关上 */
    closeBig(): void;
}

/** WorldMapHost - 大地图界面和组装根之间的连接（组装根 Game.ts 在启动时设 deps） */
export class WorldMapHost {
    public static readonly PKG = "WorldMap";
    public static deps: { map: WorldMapView } | null = null;
}
