/**
 * BuildConfig - 编译期配置（框架 eone/core 读取）。
 * 本项目是单机游戏，没有渠道和服务器，这里只保留框架用到的字段。
 */
export class BuildConfig {
    /** 是否调试 */
    public static readonly isDebug: boolean = true;
    /** 游戏版本号 */
    public static version: string = "0.4.0";
    /** 渠道名称 */
    public static channelName: string = "rpgmore";
    /** 小游戏 appID（没有渠道时为空） */
    public static appID: string = "";
    /** 项目名称 */
    public static projectName: string = "rpgmore";
}
