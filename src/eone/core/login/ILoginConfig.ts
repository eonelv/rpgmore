/**
 * 登录模块配置接口
 * 用于解耦外部依赖
 */
export interface ILoginConfig {
    /** 应用ID */
    appID: string;
    /** 运行平台 */
    runPlatform: string;
    /** 包名，未配置时使用 appID */
    packageName?: string;
    /** 游戏版本号 */
    version?: string;
    /** 配置地址 */
    configURL?: string;
    /** 获取唯一ID */
    getUniID(): string;
}

/**
 * 登录模块配置
 */
export class LoginConfig {
    private static _config: ILoginConfig;

    /**
     * 初始化配置
     */
    public static init(config: ILoginConfig): void {
        this._config = config;
    }

    public static get config(): ILoginConfig {
        return this._config;
    }

     public static get configURL(): string {
        // 去掉首尾空格和末尾的 /，避免拼接出 "host/ /game/init" 这类地址
        return (this._config?.configURL || "").trim().replace(/\/+$/, "");
    }
}
