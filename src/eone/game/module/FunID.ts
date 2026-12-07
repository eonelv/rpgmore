/**
 * FunID - 功能 ID（UIMgr.registerUI / openUI 用）。
 * 子界面 FunID 必须是 100 的整数倍，UIMgr.openUI 会把非整百 ID 取整到所在百位。
 */
export class FunID {
    /** 主界面 HUD */
    public static readonly MAIN_HUD = 100;
    /** 背包 */
    public static readonly BAG = 200;
    /** 角色 */
    public static readonly CHARACTER = 300;
    /** NPC 对话 */
    public static readonly DIALOG = 400;
    /** 天赋（5.5） */
    public static readonly TALENT = 500;
    /** 换技能、符文（5.6a / 5.6b） */
    public static readonly SKILL = 600;
    /** 坐骑面板（5.13）：选当前坐骑、看马厩容量 */
    public static readonly MOUNT = 700;
    /** 大地图（M 键、点地名牌）：对话框层，盖在主界面上面 */
    public static readonly WORLD_MAP = 800;
}
