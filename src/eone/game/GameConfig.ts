/**
 * GameConfig - 项目固定配置（框架 eone/core/login 读取）。
 */
export class GameConfig {
    /** 游戏 ID（PHP 登录用；本项目不登录） */
    public static readonly gameId: number = 0;
    /** 是否走 PHP 登录。本项目完全本地运行 */
    public static readonly enablePhpLogin: boolean = false;
}
