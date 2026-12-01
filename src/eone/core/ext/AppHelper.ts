export enum OS {
    Unknown = 0,
    IOS,
    Android,
    Windows,
    Mac,
    Linux,
}

/**
 * AppHelper 回调接口
 */
export interface IAppHelperCallbacks {
    /** 网络状态变化回调 */
    onNetworkChanged?: Laya.Handler;
}

export interface IPlatformShareInviteOptions {
    title?: string;
    imageUrl?: string;
    query?: string;
    onSuccess?: () => void;
    onFail?: (err?: any) => void;
}

export interface IPlatformUserProfile {
    nickName: string;
    avatarUrl: string;
}

export interface IPlatformUserProfileButtonStyle {
    left: number;
    top: number;
    width: number;
    height: number;
}

export interface IPlatformUserProfileButton {
    destroy?: () => void;
    show?: () => void;
    hide?: () => void;
}

export interface IPlatformUserProfileAuthResult {
    supported: boolean;
    authorized: boolean;
}

export interface IDySidebarAvailabilityResult {
    available: boolean;
    error?: any;
}

export interface IWxAddedToMyMiniProgramResult {
    added: boolean;
    /** 当前微信版本不支持该接口 */
    unsupported: boolean;
    error?: any;
}

export interface IDySidebarNavigateResult {
    success: boolean;
    unsupported: boolean;
    error?: any;
}

export type ClearCacheCompleteHandler = () => void;
export type ClearCacheFailHandler = (err?: any) => void;
export type AppLifecycleUnregister = () => void;

/**
 * AppHelper handles platform compatibility only.
 *
 * Keep channel SDK behavior such as channel login, SDK init, and reporting in
 * ChannelHelper or channel adapters. AppHelper should stay focused on Web,
 * native, and minigame capability differences.
 */
export class AppHelper {
    public static readonly DEVICE_UNIQUE_ID_KEY = "device_unique_id";
    public static readonly DY_SIDEBAR_SCENE = "sidebar";
    public static readonly DY_SIDEBAR_ENTRY_SCENES: ReadonlySet<string> = new Set<string>([
        "021036",
        "101036",
        "181036",
        "261036",
    ]);

    private static os : OS = OS.Unknown;
    private static deviceInfo : any = undefined;
    private static systemInfo : any = undefined;
    private static batteryInfo : any = undefined;
    private static conch : any = undefined;
    private static PlatormClass : any = undefined;
    private static bridge : any = undefined;
    private static javaInfoUtils : any = undefined;

    /** 回调配置 */
    private static _callbacks: IAppHelperCallbacks = {};

    /**
     * localStorage 不可用时的内存兜底。
     * 部分原生容器（如某些模拟器上的 Conch runtime）会报 "LocalStorage not implemented"，
     * 此时裸调 localStorage 会抛异常导致启动流程中断、黑屏。
     * 这里退化成内存存储，保证当次会话可用、不阻塞启动。
     */
    private static _memoryCache: Map<string, string> = new Map();
    private static _localStorageUsable: boolean | undefined = undefined;

    /** 检测原生 localStorage 是否真正可用（读写一次探测），结果缓存。 */
    public static isLocalStorageUsable(): boolean {
        if (this._localStorageUsable !== undefined) {
            return this._localStorageUsable;
        }
        try {
            const probeKey = "__eone_ls_probe__";
            const ls = (Laya.Browser.window as any)?.localStorage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
            if (!ls) {
                throw new Error("localStorage undefined");
            }
            ls.setItem(probeKey, "1");
            ls.removeItem(probeKey);
            this._localStorageUsable = true;
        } catch (err) {
            console.warn("[AppHelper] localStorage 不可用，使用内存兜底:", err);
            this._localStorageUsable = false;
        }
        return this._localStorageUsable;
    }

    public static getWxMiniGameAPI(): any {
        if (!Laya.Browser.onMiniGame) {
            return null;
        }
        return (Laya.Browser.window as any).wx || null;
    }

    public static isWxMiniGame(): boolean {
        return !!this.getWxMiniGameAPI();
    }

    public static getDyMiniGameAPI(): any {
        if (!Laya.Browser.onTTMiniGame) {
            return null;
        }
        return (Laya.Browser.window as any).tt || null;
    }

    public static isDyMiniGame(): boolean {
        return !!this.getDyMiniGameAPI();
    }

    public static getMiniGameAPI(): any {
        return this.getWxMiniGameAPI() || this.getDyMiniGameAPI();
    }

    public static isMiniGame(): boolean {
        return !!this.getMiniGameAPI()
            || !!Laya.Browser.onMiniGame
            || !!Laya.Browser.onTTMiniGame;
    }

    public static normalizeDyScene(scene: any): string {
        const value = scene === undefined || scene === null ? "" : String(scene).trim();
        if (!/^\d+$/.test(value)) {
            return value;
        }
        return value.length < 6 ? ("000000" + value).slice(-6) : value;
    }

    public static isDySidebarScene(scene: any): boolean {
        return AppHelper.DY_SIDEBAR_ENTRY_SCENES.has(AppHelper.normalizeDyScene(scene));
    }

    public static getDyLaunchScene(): string {
        const ttApi = AppHelper.getDyMiniGameAPI();
        if (!ttApi || typeof ttApi.getLaunchOptionsSync !== "function") {
            return "";
        }
        try {
            return AppHelper.normalizeDyScene(ttApi.getLaunchOptionsSync()?.scene);
        } catch (error) {
            console.warn("[AppHelper] getLaunchOptionsSync failed", error);
            return "";
        }
    }

    /**
     * 统一读取小游戏启动 query（微信/抖音冷启动），用于分享链接等携带的参数。
     * 非小游戏平台或读取失败时返回空对象。
     */
    public static getLaunchQuery(): Record<string, string> {
        const platformApi = AppHelper.getMiniGameAPI();
        if (!platformApi || typeof platformApi.getLaunchOptionsSync !== "function") {
            return {};
        }
        try {
            return AppHelper.normalizeLaunchQuery(platformApi.getLaunchOptionsSync()?.query);
        } catch (error) {
            console.warn("[AppHelper] getLaunchOptionsSync query failed", error);
            return {};
        }
    }

    /**
     * 监听小游戏切回前台（微信/抖音热启动），回调参数为规范化后的启动 query。
     */
    public static registerLaunchQueryListener(
        caller: any,
        callback: (query: Record<string, string>) => void
    ): AppLifecycleUnregister {
        const handler = (options: any): void => {
            callback?.call(caller, AppHelper.normalizeLaunchQuery(options?.query));
        };
        if (AppHelper.isWxMiniGame()) {
            return AppHelper.registerWxShowListener(caller, handler);
        }
        if (AppHelper.isDyMiniGame()) {
            return AppHelper.registerDyShowListener(caller, handler);
        }
        return (): void => {};
    }

    public static normalizeLaunchQuery(query: any): Record<string, string> {
        const result: Record<string, string> = {};
        if (!query || typeof query !== "object") {
            return result;
        }
        for (const key in query) {
            if (Object.prototype.hasOwnProperty.call(query, key) && query[key] !== undefined && query[key] !== null) {
                result[key] = String(query[key]);
            }
        }
        return result;
    }

    public static registerDyShowListener(
        caller: any,
        callback: (options: any) => void
    ): AppLifecycleUnregister {
        const ttApi = AppHelper.getDyMiniGameAPI();
        if (!ttApi || typeof ttApi.onShow !== "function") {
            return (): void => {};
        }

        let disposed = false;
        const handler = (options: any): void => {
            if (!disposed) {
                callback?.call(caller, options);
            }
        };
        ttApi.onShow(handler);
        return (): void => {
            if (disposed) {
                return;
            }
            disposed = true;
            if (typeof ttApi.offShow === "function") {
                ttApi.offShow(handler);
            }
        };
    }

    public static registerWxShowListener(
        caller: any,
        callback: (options: any) => void
    ): AppLifecycleUnregister {
        const wxApi = AppHelper.getWxMiniGameAPI();
        if (!wxApi || typeof wxApi.onShow !== "function") {
            return (): void => {};
        }

        let disposed = false;
        const handler = (options: any): void => {
            if (!disposed) {
                callback?.call(caller, options);
            }
        };
        wxApi.onShow(handler);
        return (): void => {
            if (disposed) {
                return;
            }
            disposed = true;
            if (typeof wxApi.offShow === "function") {
                wxApi.offShow(handler);
            }
        };
    }

    /**
     * 微信：检查当前小游戏是否已添加到"我的小程序"
     * @returns 是否成功发起检查（接口不存在时返回 false，并回调 added=false）
     */
    public static checkWxAddedToMyMiniProgram(
        callback: (result: IWxAddedToMyMiniProgramResult) => void
    ): boolean {
        const wxApi = AppHelper.getWxMiniGameAPI();
        if (!wxApi || typeof wxApi.checkIsAddedToMyMiniProgram !== "function") {
            callback?.({ added: false, unsupported: true });
            return false;
        }

        try {
            wxApi.checkIsAddedToMyMiniProgram({
                success: (res: any) => {
                    callback?.({ added: res?.added === true, unsupported: false });
                },
                fail: (error: any) => {
                    callback?.({ added: false, unsupported: false, error });
                },
            });
            return true;
        } catch (error) {
            console.warn("[AppHelper] checkIsAddedToMyMiniProgram failed", error);
            callback?.({ added: false, unsupported: true, error });
            return false;
        }
    }

    public static checkDySidebarAvailable(
        callback: (result: IDySidebarAvailabilityResult) => void
    ): boolean {
        const ttApi = AppHelper.getDyMiniGameAPI();
        if (!ttApi || typeof ttApi.navigateToScene !== "function") {
            callback?.({ available: false });
            return false;
        }

        try {
            if (typeof ttApi.canIUse === "function" && !ttApi.canIUse("navigateToScene")) {
                callback?.({ available: false });
                return false;
            }
        } catch (error) {
            console.warn("[AppHelper] canIUse(navigateToScene) failed", error);
        }

        if (typeof ttApi.checkScene !== "function") {
            callback?.({ available: true });
            return true;
        }

        try {
            ttApi.checkScene({
                scene: AppHelper.DY_SIDEBAR_SCENE,
                success: (result: any) => {
                    callback?.({ available: result?.isExist === true });
                },
                fail: (error: any) => {
                    callback?.({ available: false, error });
                },
            });
            return true;
        } catch (error) {
            callback?.({ available: false, error });
            return false;
        }
    }

    public static navigateToDySidebar(
        callback?: (result: IDySidebarNavigateResult) => void
    ): boolean {
        const ttApi = AppHelper.getDyMiniGameAPI();
        if (!ttApi || typeof ttApi.navigateToScene !== "function") {
            callback?.({ success: false, unsupported: true });
            return false;
        }

        try {
            ttApi.navigateToScene({
                scene: AppHelper.DY_SIDEBAR_SCENE,
                success: () => {
                    callback?.({ success: true, unsupported: false });
                },
                fail: (error: any) => {
                    callback?.({
                        success: false,
                        unsupported: AppHelper.isDySidebarUnsupportedError(error),
                        error,
                    });
                },
            });
            return true;
        } catch (error) {
            callback?.({
                success: false,
                unsupported: AppHelper.isDySidebarUnsupportedError(error),
                error,
            });
            return false;
        }
    }

    public static isDySidebarUnsupportedError(error: any): boolean {
        const message = String(error?.errMsg || error?.message || error || "").toLowerCase();
        return message.indexOf("not support") >= 0
            || message.indexOf("unsupported") >= 0
            || message.indexOf("not exist") >= 0
            || message.indexOf("not available") >= 0
            || message.indexOf("不支持") >= 0;
    }

    public static isAppVisible(): boolean {
        if (Laya.stage && Laya.stage.isVisibility === false) {
            return false;
        }

        const browserWindow = Laya.Browser.window as any;
        const browserDocument = browserWindow?.document as any;
        if (browserDocument && browserDocument.hidden === true) {
            return false;
        }

        return true;
    }

    public static registerAppLifecycleListeners(
        caller: any,
        onBackground: (reason: string) => void,
        onForeground: (reason: string) => void
    ): AppLifecycleUnregister {
        let disposed = false;
        let isVisible = AppHelper.isAppVisible();

        const notifyBackground = (reason: string): void => {
            if (disposed || isVisible === false) {
                return;
            }

            isVisible = false;
            onBackground?.call(caller, reason);
        };

        const notifyForeground = (reason: string): void => {
            if (disposed || isVisible === true) {
                return;
            }

            isVisible = true;
            onForeground?.call(caller, reason);
        };

        const onStageVisibilityChange = (): void => {
            if (AppHelper.isAppVisible()) {
                notifyForeground("laya.visibility");
            } else {
                notifyBackground("laya.visibility");
            }
        };

        const browserWindow = Laya.Browser.window as any;
        const browserDocument = browserWindow?.document as any;
        const documentVisibilityHandler = browserDocument?.addEventListener ? (): void => {
            if (browserDocument.hidden) {
                notifyBackground("document.hidden");
            } else {
                notifyForeground("document.visible");
            }
        } : null;

        if (documentVisibilityHandler) {
            browserDocument.addEventListener("visibilitychange", documentVisibilityHandler);
        }

        const platformApi = AppHelper.getMiniGameAPI();
        const platformName = AppHelper.isDyMiniGame() ? "tt" : "wx";
        const platformOnHideHandler = platformApi?.onHide ? (): void => {
            notifyBackground(`${platformName}.onHide`);
        } : null;
        const platformOnShowHandler = platformApi?.onShow ? (): void => {
            notifyForeground(`${platformName}.onShow`);
        } : null;

        if (platformOnHideHandler) {
            platformApi.onHide(platformOnHideHandler);
        }
        if (platformOnShowHandler) {
            platformApi.onShow(platformOnShowHandler);
        }

        const shouldUseLayaVisibilityFallback = !documentVisibilityHandler && !platformOnHideHandler && !platformOnShowHandler;
        if (shouldUseLayaVisibilityFallback && Laya.stage) {
            Laya.stage.off(Laya.Event.VISIBILITY_CHANGE, caller, onStageVisibilityChange);
            Laya.stage.on(Laya.Event.VISIBILITY_CHANGE, caller, onStageVisibilityChange);
        }

        return (): void => {
            if (disposed) {
                return;
            }

            disposed = true;
            if (shouldUseLayaVisibilityFallback && Laya.stage) {
                Laya.stage.off(Laya.Event.VISIBILITY_CHANGE, caller, onStageVisibilityChange);
            }

            if (documentVisibilityHandler && browserDocument?.removeEventListener) {
                browserDocument.removeEventListener("visibilitychange", documentVisibilityHandler);
            }

            if (platformOnHideHandler && platformApi?.offHide) {
                platformApi.offHide(platformOnHideHandler);
            }
            if (platformOnShowHandler && platformApi?.offShow) {
                platformApi.offShow(platformOnShowHandler);
            }
        };
    }

    public static getPlatformName(): string {
        if (this.isDyMiniGame()) {
            return "dygame";
        }
        if (this.isWxMiniGame()) {
            return "wxgame";
        }
        if (Laya.Browser.onMiniGame) {
            return "minigame";
        }
        if ((window as any).conch) {
            return "native";
        }
        return "web";
    }

    public static shareInvite(options: IPlatformShareInviteOptions = {}): boolean {
        const platformApi = this.getMiniGameAPI();
        if (!platformApi || typeof platformApi.shareAppMessage !== "function") {
            return false;
        }

        try {
            // 空字段不传，避免部分平台对空 imageUrl/title 校验失败
            const shareData: any = {
                success: () => {
                    options.onSuccess?.();
                },
                fail: (err: any) => {
                    console.warn("[AppHelper] shareAppMessage fail", err);
                    options.onFail?.(err);
                },
            };
            if (options.title) {
                shareData.title = options.title;
            }
            if (options.imageUrl) {
                shareData.imageUrl = options.imageUrl;
            }
            if (options.query) {
                shareData.query = options.query;
            }
            console.log("[AppHelper] shareAppMessage", options.query || "");
            platformApi.shareAppMessage(shareData);
            return true;
        } catch (error) {
            console.warn("[AppHelper] shareAppMessage error", error);
            options.onFail?.(error);
            return false;
        }
    }

    /**
     * 抖音原生添加桌面快捷方式（会弹出系统确认框）
     * @returns 是否成功发起调用
     */
    public static addDyShortcut(onSuccess?: (res?: any) => void, onFail?: (err?: any) => void): boolean {
        const dyApi = this.getDyMiniGameAPI();
        if (!dyApi || typeof dyApi.addShortcut !== "function") {
            return false;
        }

        try {
            dyApi.addShortcut({
                success: (res: any) => {
                    onSuccess?.(res);
                },
                fail: (err: any) => {
                    onFail?.(err);
                },
            });
            return true;
        } catch (error) {
            onFail?.(error);
            return true;
        }
    }

    public static canGetPlatformUserProfile(): boolean {
        const platformApi = this.getMiniGameAPI();
        return !!platformApi
            && typeof platformApi.getSetting === "function"
            && typeof platformApi.getUserInfo === "function";
    }

    public static canCreatePlatformUserProfileButton(): boolean {
        const wxApi = this.getWxMiniGameAPI();
        return !!wxApi && typeof wxApi.createUserInfoButton === "function";
    }

    public static getPlatformUserProfileAuthStatus(
        callback: (result: IPlatformUserProfileAuthResult) => void
    ): void {
        const platformApi = this.getMiniGameAPI();
        if (!platformApi || typeof platformApi.getSetting !== "function") {
            callback({ supported: false, authorized: false });
            return;
        }

        try {
            platformApi.getSetting({
                success: (res: any) => {
                    callback({
                        supported: true,
                        authorized: res?.authSetting?.["scope.userInfo"] === true,
                    });
                },
                fail: () => {
                    console.warn("get user profile auth status failed");
                    callback({ supported: true, authorized: false });
                },
            });
        } catch (_err) {
            console.warn("get user profile auth status exception", _err);
            callback({ supported: true, authorized: false });
        }
    }

    public static getPlatformUserProfile(
        onSuccess: (profile: IPlatformUserProfile) => void,
        onFail?: (err?: any) => void
    ): void {
        const wxApi = this.getWxMiniGameAPI();
        const platformApi = wxApi || this.getDyMiniGameAPI();
        if (!platformApi || typeof platformApi.getUserInfo !== "function") {
            onFail?.("getUserInfo unsupported");
            return;
        }

        const options: any = {
            withCredentials: false,
            success: (res: any) => {
                const profile = this.normalizePlatformUserProfile(res?.userInfo);
                if (!profile) {
                    onFail?.(res);
                    return;
                }

                onSuccess(profile);
            },
            fail: (err: any) => {
                onFail?.(err);
            },
        };
        if (wxApi) {
            options.lang = "zh_CN";
        }

        try {
            platformApi.getUserInfo(options);
        } catch (err) {
            onFail?.(err);
        }
    }

    public static createPlatformUserProfileButton(
        style: IPlatformUserProfileButtonStyle,
        onTap: (profile: IPlatformUserProfile | null, raw?: any) => void
    ): IPlatformUserProfileButton | null {
        const wxApi = this.getWxMiniGameAPI();
        if (!wxApi || typeof wxApi.createUserInfoButton !== "function") {
            return null;
        }

        const wxStyle = this.toWxNativeRect(style);
        try {
            const button = wxApi.createUserInfoButton({
                type: "text",
                text: " ",
                style: {
                    left: wxStyle.left,
                    top: wxStyle.top,
                    width: wxStyle.width,
                    height: wxStyle.height,
                    lineHeight: wxStyle.height,
                    backgroundColor: "rgba(255,255,255,0)",
                    color: "#ffffff",
                    textAlign: "center",
                    fontSize: 1,
                    borderRadius: 0,
                },
                withCredentials: false,
                lang: "zh_CN",
            });

            if (!button || typeof button.onTap !== "function") {
                this.destroyPlatformUserProfileButton(button);
                return null;
            }

            button.onTap((res: any) => {
                onTap(this.normalizePlatformUserProfile(res?.userInfo), res);
            });
            if (typeof button.show === "function") {
                button.show();
            }
            return button;
        } catch (err) {
            console.warn("create user profile button failed", err);
            return null;
        }
    }

    public static destroyPlatformUserProfileButton(button: IPlatformUserProfileButton | null): void {
        if (!button || typeof button.destroy !== "function") {
            return;
        }

        try {
            button.destroy();
        } catch (err) {
            console.warn("destroy user profile button failed", err);
        }
    }

    public static normalizePlatformUserProfile(userInfo: any): IPlatformUserProfile | null {
        const nickName = String(userInfo?.nickName || "").trim();
        const avatarUrl = String(userInfo?.avatarUrl || "").trim();
        if (!nickName && !avatarUrl) {
            return null;
        }

        return {
            nickName: nickName,
            avatarUrl: avatarUrl,
        };
    }

    public static toWxNativeRect(style: IPlatformUserProfileButtonStyle): IPlatformUserProfileButtonStyle {
        const systemInfo = this.getWxSystemInfo();
        const screenWidth = Number(systemInfo?.screenWidth || 0);
        const screenHeight = Number(systemInfo?.screenHeight || 0);
        const stageWidth = Number(Laya.stage?.width || 0);
        const stageHeight = Number(Laya.stage?.height || 0);
        const scaleX = stageWidth > 0 && screenWidth > 0 ? screenWidth / stageWidth : 1;
        const scaleY = stageHeight > 0 && screenHeight > 0 ? screenHeight / stageHeight : scaleX;

        return {
            left: Math.round(Number(style.left || 0) * scaleX),
            top: Math.round(Number(style.top || 0) * scaleY),
            width: Math.max(1, Math.round(Number(style.width || 0) * scaleX)),
            height: Math.max(1, Math.round(Number(style.height || 0) * scaleY)),
        };
    }

    public static getWxSystemInfo(): any {
        const wxApi = this.getWxMiniGameAPI();
        if (!wxApi || typeof wxApi.getSystemInfoSync !== "function") {
            return null;
        }

        try {
            return wxApi.getSystemInfoSync();
        } catch (_err) {
            return null;
        }
    }

    public static getMiniGameSystemInfo(): any {
        const platformApi = this.getMiniGameAPI();
        if (!platformApi || typeof platformApi.getSystemInfoSync !== "function") {
            return null;
        }

        try {
            return platformApi.getSystemInfoSync();
        } catch (_err) {
            return null;
        }
    }

    /**
     * 设置回调
     */
    public static setCallbacks(callbacks: IAppHelperCallbacks): void {
        this._callbacks = callbacks;
    }

    public static getOS(): OS {
        return AppHelper.os;
    }

    public static isIOS(): boolean {
        if (AppHelper.os === OS.IOS) {
            return true;
        }

        if ((window as any).conch) {
            this.getConch();
            const os = AppHelper.getOS();
            if (os === OS.IOS) {
                return true;
            }
        }

        return !!(Laya.Browser.onIOS || Laya.Browser.onIPhone || Laya.Browser.onIPad);
    }

    public static getConch(): any {
        if (AppHelper.conch == undefined) {
            AppHelper.conch = (window as any).conch;
            if (!AppHelper.conch) {
                return;
            }
            AppHelper.PlatormClass = (window as any).PlatformClass;
            const os = AppHelper.conch.config.getOS();
            if (os == "Conch-ios") {
                AppHelper.bridge = AppHelper.PlatormClass.createClass("JSBridge");//创建脚步代理
                AppHelper.os = OS.IOS;
            } else if (os == "Conch-android") {
                //需要完整的类路径，注意与iOS的不同
                AppHelper.bridge = AppHelper.PlatormClass.createClass("demo.MainActivity");//创建脚步代理
                AppHelper.javaInfoUtils = AppHelper.PlatormClass.createClass("com.eone.OsInfoUtils");
                AppHelper.os = OS.Android;
            } 
            if (AppHelper.javaInfoUtils) {
                AppHelper.deviceInfo = AppHelper.javaInfoUtils.call("getHardware");
                // console.log("AppHelper call java method getHardware() success.", AppHelper.deviceInfo);

                (Laya.Browser.window as any).AppHelperCallback = AppHelper.AppHelperCallback;
                //调用java函数并传入回调函数，注意在java端callback时需要传同样的函数名[getPlatName]
                let objParam = {name:"eone", plat:1}
                AppHelper.javaInfoUtils.callWithBack(function(value: any) {
                    var obj = JSON.parse(value)
                    // console.log("AppHelper call back.", obj.Plat);
                  },"getPlatName",JSON.stringify(objParam));
            }
            
            // AppHelper.deviceInfo = AppHelper.conch.config.getDeviceInfo();
            // AppHelper.systemInfo = AppHelper.conch.config.getSystemInfoSync();
            // AppHelper.batteryInfo = AppHelper.conch.config.getBatteryInfo();
            // AppHelper.conch.vibrateShort();
        }
        AppHelper.RegisterNetworkCallback();
        return AppHelper.conch;
    }

    //虽然java调用时传入的是字符串形式的json，但这里的param参数为object。可以直接访问对应属性
    public static AppHelperCallback(param : any) {
        // console.log("AppHelper AppHelperCallback.", param.gamename);
    }

    public static RegisterNetworkCallback(): void {
        if (AppHelper.conch) {
            AppHelper.conch.setNetworkEvtFunction(function(type : any) {
                const msg = `当前网络状态${type}`;
                AppHelper._callbacks.onNetworkChanged?.runWith(msg);
            });
            let nType = AppHelper.conch.config.getNetworkType();
            const msg = `当前网络状态${nType}. deviceInfo=${AppHelper.deviceInfo}. bridge:${AppHelper.bridge}`;
            // console.log("AppHelper", msg);
            AppHelper._callbacks.onNetworkChanged?.runWith(msg);
        }
    }

    public static saveLocalCache(key: string, value: string): void {
        const platformApi = this.getMiniGameAPI();
        if (platformApi && typeof platformApi.setStorageSync === "function") {
            try {
                platformApi.setStorageSync(key, value);
            } catch (err) {
                console.warn(`[AppHelper] 小游戏 setStorageSync 失败 key=${key}`, err);
                this._memoryCache.set(key, value);
            }
            return;
        }

        if (this.isLocalStorageUsable()) {
            try {
                (Laya.Browser.window as any).localStorage.setItem(key, value);
                return;
            } catch (err) {
                console.warn(`[AppHelper] localStorage.setItem 失败 key=${key}，转内存兜底`, err);
                this._localStorageUsable = false;
            }
        }
        this._memoryCache.set(key, value);
    }

    public static getLocalCache(key: string): string {
        const platformApi = this.getMiniGameAPI();
        if (platformApi && typeof platformApi.getStorageSync === "function") {
            try {
                return platformApi.getStorageSync(key) || "";
            } catch (err) {
                console.warn(`[AppHelper] 小游戏 getStorageSync 失败 key=${key}`, err);
                return this._memoryCache.get(key) || "";
            }
        }

        if (this.isLocalStorageUsable()) {
            try {
                return (Laya.Browser.window as any).localStorage.getItem(key) || "";
            } catch (err) {
                console.warn(`[AppHelper] localStorage.getItem 失败 key=${key}，转内存兜底`, err);
                this._localStorageUsable = false;
            }
        }
        return this._memoryCache.get(key) || "";
    }

    public static removeLocalCache(key: string): void {
        const platformApi = this.getMiniGameAPI();
        if (platformApi && typeof platformApi.removeStorageSync === "function") {
            try {
                platformApi.removeStorageSync(key);
            } catch (err) {
                console.warn(`[AppHelper] 小游戏 removeStorageSync 失败 key=${key}`, err);
            }
            this._memoryCache.delete(key);
            return;
        }

        if (this.isLocalStorageUsable()) {
            try {
                (Laya.Browser.window as any).localStorage.removeItem(key);
            } catch (err) {
                console.warn(`[AppHelper] localStorage.removeItem 失败 key=${key}`, err);
                this._localStorageUsable = false;
            }
        }
        this._memoryCache.delete(key);
    }

    public static getDeviceUniqueId(): string {
        let deviceId = this.getLocalCache(this.DEVICE_UNIQUE_ID_KEY);
        if (!deviceId) {
            deviceId = this.generateDeviceUniqueId();
            try {
                this.saveLocalCache(this.DEVICE_UNIQUE_ID_KEY, deviceId);
            } catch (err) {
                console.warn("[device] save unique id failed, use memory id only", err);
            }
        }
        return deviceId;
    }

    public static generateDeviceUniqueId(): string {
        try {
            const browserWindow = Laya.Browser.window as any;
            const cryptoObj = browserWindow?.crypto;
            if (cryptoObj?.randomUUID) {
                return cryptoObj.randomUUID();
            }

            if (cryptoObj?.getRandomValues) {
                const bytes = new Uint8Array(16);
                cryptoObj.getRandomValues(bytes);
                bytes[6] = (bytes[6] & 0x0f) | 0x40;
                bytes[8] = (bytes[8] & 0x3f) | 0x80;
                let hex = "";
                for (let i = 0; i < bytes.length; i++) {
                    let item = bytes[i].toString(16);
                    if (item.length < 2) {
                        item = "0" + item;
                    }
                    hex += item;
                }
                return `${hex.substr(0, 8)}-${hex.substr(8, 4)}-${hex.substr(12, 4)}-${hex.substr(16, 4)}-${hex.substr(20)}`;
            }
        } catch (err) {
            console.warn("[device] crypto unique id failed, fallback to random id", err);
        }

        const timestamp = Date.now().toString(36);
        const random1 = Math.floor(Math.random() * 0xffffffff).toString(36);
        const random2 = Math.floor(Math.random() * 0xffffffff).toString(36);
        return `device_${timestamp}_${random1}_${random2}`;
    }

    public static saveUserLocalCache(key: string, userid:number, value: string): void {
        const userKey = key + "_" + userid;
        this.saveLocalCache(userKey, value);
    }

    public static getUserLocalCache(key: string, userid:number): string {
        const userKey = key + "_" + userid;
        return this.getLocalCache(userKey);
    }

    public static removeUserLocalCache(key: string, userid:number): void {
        const userKey = key + "_" + userid;
        this.removeLocalCache(userKey);
    }

    public static clearCache(
        clearStorage: boolean = false,
        onComplete?: ClearCacheCompleteHandler,
        onFail?: ClearCacheFailHandler
    ): boolean {
        const platformApi = this.getMiniGameAPI();
        if (!platformApi) {
            console.warn("[AppHelper] 当前平台暂不支持清理缓存");
            return false;
        }

        console.log(`[AppHelper] 清理${this.getPlatformName()}缓存`);
        const cacheManager = (Laya.Loader.downloader as any)?.cacheManager;
        if (cacheManager && typeof cacheManager.doClearAllCache === "function") {
            cacheManager.doClearAllCache();
        }

        try {
            if ((Laya as any).MiniFileMgr && (Laya as any).MiniFileMgr.fakeObj) {
                (Laya as any).MiniFileMgr.fakeObj = {};
            }
        } catch (err) {
            console.error("清除Laya内存缓存失败", err);
        }

        this.clearMiniGameFileCache(platformApi);

        if (!clearStorage) {
            onComplete?.();
            return true;
        }

        if (typeof platformApi.clearStorage !== "function") {
            onComplete?.();
            return true;
        }

        platformApi.clearStorage({
            success: () => {
                this._memoryCache.clear();
                console.log("清除小游戏本地存储成功");
                onComplete?.();
            },
            fail: (err: any) => {
                console.error("清除小游戏本地存储失败", err);
                onFail?.(err);
            }
        });
        return true;
    }

    public static clearMiniGameFileCache(platformApi: any = AppHelper.getMiniGameAPI()): void {
        try {
            if (!platformApi || typeof platformApi.getFileSystemManager !== "function" || !platformApi.env?.USER_DATA_PATH) {
                return;
            }

            const fs = platformApi.getFileSystemManager();
            const userDataPath = platformApi.env.USER_DATA_PATH;

            fs.readdir({
                dirPath: userDataPath,
                success: (res: any) => {
                    for (const file of res.files) {
                        if (file.endsWith(".TTF") || file.endsWith(".ttf")) {
                            continue;
                        }

                        const filePath = `${userDataPath}/${file}`;
                        fs.unlink({
                            filePath: filePath,
                            success: () => {},
                            fail: () => {
                                fs.rmdir({
                                    dirPath: filePath,
                                    recursive: true,
                                    success: () => {},
                                    fail: () => {}
                                });
                            }
                        });
                    }
                },
                fail: (err: any) => {
                    console.error("读取用户数据目录失败:", err);
                }
            });
        } catch (err) {
            console.error("清除小游戏文件缓存失败:", err);
        }
    }

    public static restartApp(clearCache = false): void {
        const wxApi = this.getWxMiniGameAPI();
        if (wxApi) {
            if (clearCache) {
                this.clearCache(true, () => {
                    wxApi.restartMiniProgram();
                }, (err: any) => {
                    console.error("清除缓存失败", err);
                });
            } else {
                wxApi.restartMiniProgram();
            }
            return;
        }

        const ttApi = this.getDyMiniGameAPI();
        if (ttApi) {
            const restartDyMiniGame = (): void => {
                try {
                    if (typeof ttApi.restartMiniProgramSync === "function") {
                        ttApi.restartMiniProgramSync();
                        return;
                    }
                } catch (err) {
                    console.error("重启抖音小游戏失败", err);
                }

                if (typeof ttApi.exitMiniProgram === "function") {
                    ttApi.exitMiniProgram({
                        isFullExit: true,
                        fail: (err: any) => {
                            console.error("退出抖音小游戏失败", err);
                        },
                    });
                    return;
                }

                console.error("当前抖音小游戏环境不支持重启或退出接口");
            };

            if (clearCache) {
                this.clearCache(true, restartDyMiniGame, (err: any) => {
                    console.error("清除缓存失败", err);
                });
            } else {
                restartDyMiniGame();
            }
            return;
        }

        location.reload();
    }

    public static exitApp(): boolean {
        const wxApi = this.getWxMiniGameAPI();
        if (wxApi?.exitMiniProgram) {
            wxApi.exitMiniProgram({
                fail: (err: any) => {
                    console.error("退出小游戏失败", err);
                },
            });
            return true;
        }

        const ttApi = this.getDyMiniGameAPI();
        if (ttApi?.exitMiniProgram) {
            ttApi.exitMiniProgram({
                isFullExit: true,
                fail: (err: any) => {
                    console.error("退出抖音小游戏失败", err);
                },
            });
            return true;
        }

        if ((window as any).conch) {
            this.getConch();
            if (this.tryNativeExit()) {
                return true;
            }
        }

        console.warn("当前平台不支持主动退出，请手动关闭游戏");
        return false;
    }

    public static tryNativeExit(): boolean {
        if (AppHelper.javaInfoUtils?.call) {
            try {
                const result = AppHelper.javaInfoUtils.call("exitApp");
                if (result === "ok") {
                    return true;
                }
            } catch (err) {
                console.error("原生退出失败 javaInfoUtils.exitApp", err);
            }
        }

        const bridge = AppHelper.bridge;
        const conch = AppHelper.conch || (window as any).conch;
        const exitTargets = [bridge, conch, conch?.config, conch?.app];
        const exitMethods = ["exitApp", "exit", "quit", "close", "finish"];

        for (const target of exitTargets) {
            if (!target) {
                continue;
            }

            for (const method of exitMethods) {
                if (typeof target[method] !== "function") {
                    continue;
                }

                try {
                    target[method]();
                    return true;
                } catch (err) {
                    console.error(`原生退出失败 method=${method}`, err);
                }
            }
        }

        return false;
    }
}
