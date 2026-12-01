import { AppHelper } from "../ext/AppHelper";
import { BuildConfig } from "../../game/BuildConfig";
import { isSaveToDesktopAlreadyAddedError } from "./SQChannelHelper";
import { HttpPost } from "../login/HttpPost";
import { Login } from "../login/Login";

const XL_DEFAULT_COMMON_GAME_PARAMS = {
    default_share_title: "",
    default_share_img: "",
};

// 微小参数
const XL_DEFAULT_WX_GAME_PARAMS = {
    // 为空时使用 BuildConfig.appID（打包工具传入）
    mini_program_appid: "",
    // 激励视频广告位 id（微信流量主后台创建）
    adver_unitid: "adunit-ce91f4fa278ce26a",
    // 插屏广告位 id（微信流量主后台创建）
    interstitial_unitid: "adunit-04d73c22acfa0248",
    ...XL_DEFAULT_COMMON_GAME_PARAMS,
};

// 抖小参数
const XL_DEFAULT_DY_GAME_PARAMS = {
    mini_program_appid: "",
    // 激励视频广告位 id（抖音开发者后台流量主创建）
    adver_unitid: "",
    // 插屏广告位 id，抖音暂不接入
    interstitial_unitid: "",
    ...XL_DEFAULT_COMMON_GAME_PARAMS,
};

// 腾讯广告媒体行为上报参数（数据源），只用于心蓝微信 SDK 初始化。
const XL_DEFAULT_WX_PARAMS = {
    user_action_set_id: 1224845155,
    secret_key: "eef7be0f5133a1cc8b0179146c7607d1",
};

/** 心蓝 SDK 统一回调结果，code: 1 成功 / 0 失败 / 1000 暂无广告 */
interface IXLSdkResult {
    code: number;
    isEnded?: boolean;
    msg?: string;
    raw?: any;
}

export interface IXLChannelLoginResult {
    success: boolean;
    account: string;
    raw?: any;
    token?: string;
    message?: string;
}

export interface IXLLoginSuccessData {
    /** 登录游服使用的账号（微信为 openid） */
    account?: string;
    /** PHP /game/wxgame/login 返回的本轮登录 token */
    token?: string;
    uid?: number | string;
    openid?: string;
    unionid?: string;
    time?: number;
    sign?: string;
}

export interface IXLLoginResponse {
    code: number;
    data?: IXLLoginSuccessData | {};
    msg?: string;
}

export interface IXLRewardedAdResult {
    success: boolean;
    isEnded?: boolean;
    code?: number;
    message?: string;
    raw?: any;
}

export interface IXLRewardedAdPreloadParams {
    adUnitId?: string;
}

export interface IXLRewardedAdParams {
    /** 视频点场景id（AdverType 数字）。 */
    scene: number;
    adUnitId?: string;
    /** 上报 sceneId，格式：视频点场景id|关卡ID|关卡类型|当前波次。 */
    sceneId?: string;
}

export interface IXLInterstitialAdResult {
    /** true = 已展示并被关闭；false = 展示失败（未加载、频控、无广告等） */
    success: boolean;
    code?: number;
    message?: string;
    raw?: any;
}

export interface IXLShareParams {
    title?: string;
    imageUrl?: string;
    query?: Record<string, string> | string;
    sceneId?: string;
    callback?: (res?: any) => void;
    fail?: (err?: any) => void;
}

export interface IXLSaveToDesktopResult {
    success: boolean;
    alreadyAdded?: boolean;
    message?: string;
    raw?: any;
}

export interface IXLSdkConstructor {
    setDebug?: (debug: boolean) => void;
    new(options: any): IXLSdkInstance;
}

export interface IXLSdkInstance {
    isLoginSupported?: () => boolean;
    login?: (options?: { platformId: number }) => Promise<IXLLoginResponse>;
    preloadRewardedVideoAd?: (params: any, callback?: (res: IXLSdkResult) => void) => void;
    showRewardedVideoAd?: (params: any, callback?: (res: IXLSdkResult) => void) => void;
    preloadInterstitialAd?: (params: any, callback?: (res: IXLSdkResult) => void) => void;
    showInterstitialAd?: (params: any, callback?: (res: IXLSdkResult) => void) => void;
    share?: (params?: any) => void;
    saveToDesktop?: (params?: {
        success?: (res: any) => void;
        fail?: (err: any) => void;
    }) => void;
    sdkReport?: (type: string, data?: any) => void;
    userActionReport?: (params: { eventType: string; eventValue: string }, callback?: (res: any) => void) => void;
}

function firstStringParam(fallback: string, ...values: any[]): string {
    for (const value of values) {
        if (value !== undefined && value !== null && String(value) !== "") {
            return String(value);
        }
    }
    return fallback;
}

function firstNumberParam(fallback: number, ...values: any[]): number {
    for (const value of values) {
        if (value === undefined || value === null || value === "") {
            continue;
        }
        const num = Number(value);
        if (!isNaN(num) && num !== 0) {
            return num;
        }
    }
    return fallback;
}

/**
 * 心蓝（XinLan）渠道适配层。
 *
 * SDK 为项目自研（EPlatform/sdk/XinLan），由打包工具拷贝并通过 index.js 挂到 window.esdk。
 * 渠道参数统一放在本文件，平台判断走 AppHelper，游戏逻辑只调用 ChannelHelper。
 */
export class XinLanChannelHelper {
    private static _sdk: IXLSdkInstance = null;
    private static _lastLoginData: IXLLoginSuccessData = null;
    private static _rewardedAdPreloadAttempted: boolean = false;
    private static _rewardedAdPreloadLoading: boolean = false;

    public static isSupportedPlatform(): boolean {
        return AppHelper.isWxMiniGame() || AppHelper.isDyMiniGame();
    }

    public static init(): boolean {
        if (!this.isSupportedPlatform()) {
            return true;
        }

        if (this._sdk) {
            return true;
        }

        const XLSDK = this.getSdkConstructor();
        if (!XLSDK) {
            this.logSdkMissing();
            return false;
        }

        XLSDK.setDebug?.(!!BuildConfig.isDebug);
        const sdkOptions: any = {
            gameParams: this.getGameParams(),
            // SDK 通过这个函数请求 PHP：签名、服务器地址由 HttpPost 负责，key 不下放到 SDK
            request: (path: string, params: any, callback: (err: any, res?: any) => void) => XinLanChannelHelper.requestPhp(path, params, callback),
        };
        if (AppHelper.isWxMiniGame()) {
            sdkOptions.wxParams = this.getWxParams();
        }

        try {
            this._sdk = new XLSDK(sdkOptions);
        } catch (err) {
            console.error("[XinLanChannel] sdk init error", err);
            this._sdk = null;
        }

        if (this._sdk) {
            console.log("[XinLanChannel] sdk init ok.");
        }
        return !!this._sdk;
    }

    /** SDK 是否已接入渠道登录；未接入时游戏走原有选账号登录 */
    public static isLoginSupported(): boolean {
        if (!this.isSupportedPlatform()) {
            return false;
        }

        this.init();
        try {
            return !!this._sdk?.isLoginSupported?.() && typeof this._sdk.login === "function";
        } catch (err) {
            console.error("[XinLanChannel] isLoginSupported error", err);
            return false;
        }
    }

    public static async login(): Promise<IXLChannelLoginResult> {
        if (!this.isLoginSupported()) {
            return {
                success: false,
                account: "",
                message: `xinlan_login_unsupported:${AppHelper.getPlatformName()}`,
            };
        }

        const result = await this._sdk.login({ platformId: Login.ins.platformId });
        console.log(`[XinLanChannel] login result code=${result?.code} msg=${result?.msg || ""}`);

        if (!result || result.code !== 1) {
            return {
                success: false,
                account: "",
                raw: result,
                message: "xinlan_login_failed",
            };
        }

        const data = result.data as IXLLoginSuccessData;
        const account = this.getAccountFromLoginData(data);
        const token = firstStringParam("", data?.token);
        this._lastLoginData = data;

        if (!account || !token) {
            return {
                success: false,
                account: "",
                message: account ? "xinlan_login_token_empty" : "xinlan_login_account_empty",
            };
        }

        // 心蓝不走 sdk 字段：/game/server/login 只提交 userName + token，由 PHP 校验 token
        return {
            success: true,
            account: account,
            token: token,
            message: result.msg,
        };
    }

    /**
     * 给心蓝 SDK 用的 PHP 请求入口：JSON body，HttpPost 自动加签名并拼接 configURL。
     * callback(err, res)，回调只会调用一次。
     */
    public static requestPhp(path: string, params: any, callback: (err: any, res?: any) => void): void {
        let done = false;
        const finish = (err: any, res?: any): void => {
            if (done) {
                return;
            }
            done = true;
            callback?.(err, res);
        };

        try {
            HttpPost.ins.request(
                path,
                Object.assign({}, params || {}),
                Laya.Handler.create(null, (res: any) => finish(null, res)),
                Laya.Handler.create(null, (err: any) => finish(err || { errMsg: "php_request_error" })),
                true,
            );
        } catch (err) {
            finish(err);
        }
    }

    public static getLastLoginData(): IXLLoginSuccessData {
        return this._lastLoginData;
    }

    public static validateBuildSdkMatch(): boolean {
        if (!this.isSupportedPlatform()) {
            return true;
        }

        const browserWindow = Laya.Browser.window as any;
        let valid = true;

        if (!browserWindow?.esdk) {
            console.error("[ChannelHelper] BuildConfig.channelName=XinLan, 但 window.esdk 不存在，请检查渠道SDK是否已加载");
            valid = false;
        }

        if (AppHelper.isWxMiniGame() && !browserWindow?.WxXinLanSDK) {
            console.error("[ChannelHelper] BuildConfig.channelName=XinLan, 微信平台 window.WxXinLanSDK 不存在，请检查是否打入了微信版心蓝SDK");
            valid = false;
        }

        if (AppHelper.isDyMiniGame() && !browserWindow?.DyXinLanSDK) {
            console.error("[ChannelHelper] BuildConfig.channelName=XinLan, 抖音平台 window.DyXinLanSDK 不存在，请检查是否打入了抖音版心蓝SDK");
            valid = false;
        }

        return valid;
    }

    public static sdkReport(type: string, data?: any): void {
        if (!this.isSupportedPlatform()) {
            return;
        }

        this.init();
        if (!this._sdk?.sdkReport) {
            return;
        }

        try {
            this._sdk.sdkReport(type, data);
        } catch (err) {
            console.error(`[XinLanChannel] sdkReport error, type=${type}`, err);
        }
    }

    public static userActionReport(params: { eventType: string; eventValue: string }, callback?: (res: any) => void): void {
        if (!this.isSupportedPlatform()) {
            return;
        }

        this.init();
        if (!this._sdk?.userActionReport) {
            return;
        }

        try {
            this._sdk.userActionReport(params, callback);
        } catch (err) {
            console.error(`[XinLanChannel] userActionReport error, eventType=${params?.eventType}`, err);
        }
    }

    /**
     * 单次预加载激励视频广告。预加载失败后不重试，实际点击时 SDK 会再 load 一次。
     */
    public static preloadRewardedVideoAd(params: IXLRewardedAdPreloadParams = {}): boolean {
        if (!this.isSupportedPlatform() || this._rewardedAdPreloadAttempted) {
            return false;
        }

        this._rewardedAdPreloadAttempted = true;
        this.init();

        if (!this._sdk?.preloadRewardedVideoAd) {
            console.warn("[ad-debug][XinLan] rewarded video preload unavailable.");
            return false;
        }

        const adUnitId = firstStringParam("", params?.adUnitId, this.getRewardedAdUnitId());
        if (!adUnitId) {
            console.warn("[ad-debug][XinLan] rewarded video preload skipped because adUnitId is empty.");
            return false;
        }

        this._rewardedAdPreloadLoading = true;
        console.log(`[ad-debug][XinLan] rewarded video preload start adUnitId=${adUnitId}`);
        try {
            this._sdk.preloadRewardedVideoAd({ adUnitId: adUnitId }, (res: IXLSdkResult) => {
                this._rewardedAdPreloadLoading = false;
                if (Number(res?.code) === 1) {
                    console.log(`[ad-debug][XinLan] rewarded video preload ready adUnitId=${adUnitId}`);
                } else {
                    console.warn(`[ad-debug][XinLan] rewarded video preload failed message=${res?.msg} adUnitId=${adUnitId}`, res?.raw);
                }
            });
        } catch (err) {
            this._rewardedAdPreloadLoading = false;
            console.warn("[ad-debug][XinLan] rewarded video preload exception", err);
        }
        return true;
    }

    public static isRewardedVideoAdPreloading(): boolean {
        return this._rewardedAdPreloadLoading;
    }

    public static showRewardedVideoAd(params: IXLRewardedAdParams, callback?: (res: IXLRewardedAdResult) => void): boolean {
        if (!this.isSupportedPlatform()) {
            return false;
        }

        this.init();

        if (!this._sdk) {
            callback?.({ success: false, code: 0, message: "xinlan_sdk_not_initialized" });
            return true;
        }

        if (!this._sdk.showRewardedVideoAd) {
            console.warn("[XinLanChannel] rewarded video ad unavailable.");
            callback?.({ success: false, code: 0, message: "xinlan_rewarded_ad_unavailable" });
            return true;
        }

        const adUnitId = firstStringParam("", params?.adUnitId, this.getRewardedAdUnitId());
        if (!adUnitId) {
            console.warn("[XinLanChannel] rewarded video adUnitId is empty.");
            callback?.({ success: false, code: 0, message: "xinlan_rewarded_ad_unit_id_empty" });
            return true;
        }

        const scene = Number(params?.scene || 0);
        const sceneId = firstStringParam(String(scene), params?.sceneId);
        console.log(`[ad-debug][XinLan] showRewardedVideoAd start scene=${scene} sceneId=${sceneId} adUnitId=${adUnitId}`);

        let finished = false;
        const finish = (result: IXLRewardedAdResult): void => {
            if (finished) {
                console.warn("[ad-debug][XinLan] finish ignored because already finished", result);
                return;
            }
            finished = true;
            console.log(`[ad-debug][XinLan] finish success=${!!result?.success} isEnded=${result?.isEnded} code=${result?.code} message=${result?.message}`, result?.raw);
            callback?.(result);
        };

        try {
            this._sdk.showRewardedVideoAd({
                adUnitId: adUnitId,
                scene: scene,
                sceneId: sceneId,
            }, (res: IXLSdkResult) => {
                const code = Number(res?.code || 0);
                const isEnded = code === 1 && res?.isEnded !== false;
                finish({
                    success: isEnded,
                    isEnded: isEnded,
                    code: code,
                    message: res?.msg || (isEnded ? "rewarded_ad_completed" : "rewarded_ad_failed"),
                    raw: res?.raw,
                });
            });
        } catch (err) {
            console.error("[XinLanChannel] showRewardedVideoAd error", err);
            finish({ success: false, code: 0, message: "rewarded_ad_exception", raw: err });
        }

        return true;
    }

    /** 当前平台是否配置了插屏广告位。 */
    public static isInterstitialAdSupported(): boolean {
        return this.isSupportedPlatform() && !!this.getInterstitialAdUnitId();
    }

    /** 预加载插屏广告，失败不重试（展示时也不会补 load，频控期间展示本来就会失败）。 */
    public static preloadInterstitialAd(): boolean {
        if (!this.isInterstitialAdSupported()) {
            return false;
        }

        this.init();
        if (!this._sdk?.preloadInterstitialAd) {
            return false;
        }

        const adUnitId = this.getInterstitialAdUnitId();
        try {
            this._sdk.preloadInterstitialAd({ adUnitId: adUnitId }, (res: IXLSdkResult) => {
                if (Number(res?.code) === 1) {
                    console.log(`[ad-debug][XinLan] interstitial preload ready adUnitId=${adUnitId}`);
                } else {
                    console.warn(`[ad-debug][XinLan] interstitial preload failed message=${res?.msg} adUnitId=${adUnitId}`, res?.raw);
                }
            });
        } catch (err) {
            console.warn("[ad-debug][XinLan] interstitial preload exception", err);
        }
        return true;
    }

    /**
     * 展示插屏广告。返回 false 表示当前平台不支持（未调用 callback）；
     * 返回 true 时 callback 一定会被调用一次。
     */
    public static showInterstitialAd(callback?: (res: IXLInterstitialAdResult) => void): boolean {
        if (!this.isInterstitialAdSupported()) {
            return false;
        }

        this.init();
        if (!this._sdk?.showInterstitialAd) {
            console.warn("[XinLanChannel] interstitial ad unavailable.");
            return false;
        }

        const adUnitId = this.getInterstitialAdUnitId();
        console.log(`[ad-debug][XinLan] showInterstitialAd start adUnitId=${adUnitId}`);

        let finished = false;
        const finish = (result: IXLInterstitialAdResult): void => {
            if (finished) {
                return;
            }
            finished = true;
            console.log(`[ad-debug][XinLan] interstitial finish success=${!!result?.success} code=${result?.code} message=${result?.message}`, result?.raw);
            callback?.(result);
        };

        try {
            this._sdk.showInterstitialAd({ adUnitId: adUnitId }, (res: IXLSdkResult) => {
                const code = Number(res?.code || 0);
                finish({
                    success: code === 1,
                    code: code,
                    message: res?.msg || (code === 1 ? "interstitial_ad_closed" : "interstitial_ad_failed"),
                    raw: res?.raw,
                });
            });
        } catch (err) {
            console.error("[XinLanChannel] showInterstitialAd error", err);
            finish({ success: false, code: 0, message: "interstitial_ad_exception", raw: err });
        }
        return true;
    }

    public static share(params: IXLShareParams = {}): boolean {
        if (!this.isSupportedPlatform()) {
            return false;
        }

        this.init();

        if (!this._sdk?.share) {
            console.warn("[XinLanChannel] share unavailable.");
            return false;
        }

        try {
            this._sdk.share({
                title: params.title,
                imageUrl: params.imageUrl,
                query: params.query,
                sceneId: params.sceneId,
                callback: (res: any) => params.callback?.(res),
                fail: (err: any) => params.fail?.(err),
            });
            return true;
        } catch (err) {
            console.error("[XinLanChannel] share error", err);
            params.fail?.(err);
            return true;
        }
    }

    public static saveToDesktop(callback?: (result: IXLSaveToDesktopResult) => void): boolean {
        if (!AppHelper.isDyMiniGame()) {
            return false;
        }

        this.init();
        if (!this._sdk?.saveToDesktop) {
            console.warn("[XinLanChannel] saveToDesktop unavailable.");
            return false;
        }

        try {
            this._sdk.saveToDesktop({
                success: (res: any) => {
                    callback?.({
                        success: true,
                        message: res?.errMsg || "",
                        raw: res,
                    });
                },
                fail: (err: any) => {
                    callback?.({
                        success: false,
                        alreadyAdded: isSaveToDesktopAlreadyAddedError(err),
                        message: err?.errMsg || err?.message || "save_to_desktop_failed",
                        raw: err,
                    });
                },
            });
            return true;
        } catch (err) {
            console.error("[XinLanChannel] saveToDesktop error", err);
            callback?.({
                success: false,
                message: "save_to_desktop_exception",
                raw: err,
            });
            return true;
        }
    }

    public static getSdkConstructor(): IXLSdkConstructor {
        const browserWindow = Laya.Browser.window as any;
        return browserWindow?.esdk || null;
    }

    public static getDefaultGameParams(): any {
        return AppHelper.isDyMiniGame() ? XL_DEFAULT_DY_GAME_PARAMS : XL_DEFAULT_WX_GAME_PARAMS;
    }

    /** 打包工具可通过 BuildConfig 覆盖：xlGameParams（通用）、xlWxGameParams / xlDyGameParams（分平台） */
    public static getPlatformGameParamsOverride(): any {
        const config = BuildConfig as any;
        const commonParams = config.xlGameParams || config.xinLanGameParams || {};
        const platformParams = AppHelper.isDyMiniGame()
            ? (config.xlDyGameParams || config.xinLanDyGameParams || {})
            : (config.xlWxGameParams || config.xinLanWxGameParams || {});
        return Object.assign({}, commonParams, platformParams);
    }

    public static getGameParams(): any {
        const config = BuildConfig as any;
        const params = this.getPlatformGameParamsOverride();
        const defaultParams = this.getDefaultGameParams();

        return {
            mini_program_appid: firstStringParam(defaultParams.mini_program_appid, params.mini_program_appid, config.appID),
            adver_unitid: this.getRewardedAdUnitId(),
            interstitial_unitid: this.getInterstitialAdUnitId(),
            game_version: firstStringParam("", params.game_version, config.version),
            default_share_title: firstStringParam(defaultParams.default_share_title, params.default_share_title),
            default_share_img: firstStringParam(defaultParams.default_share_img, params.default_share_img),
        };
    }

    public static getWxParams(): any {
        const config = BuildConfig as any;
        const params = config.xlWxParams || config.xinLanWxParams || {};

        return {
            user_action_set_id: firstNumberParam(XL_DEFAULT_WX_PARAMS.user_action_set_id, params.user_action_set_id),
            secret_key: firstStringParam(XL_DEFAULT_WX_PARAMS.secret_key, params.secret_key),
        };
    }

    public static getRewardedAdUnitId(): string {
        const params = this.getPlatformGameParamsOverride();
        return firstStringParam(this.getDefaultGameParams().adver_unitid, params.adver_unitid, params.rewarded_ad_unit_id);
    }

    public static getInterstitialAdUnitId(): string {
        const params = this.getPlatformGameParamsOverride();
        return firstStringParam(this.getDefaultGameParams().interstitial_unitid, params.interstitial_unitid);
    }

    public static getAccountFromLoginData(data: IXLLoginSuccessData): string {
        if (!data) {
            return "";
        }

        // 优先使用 SDK 指定的账号（微信为 PHP 返回的 openid），再按 openid / uid 兜底
        return firstStringParam("", data.account, data.openid, data.unionid, data.uid);
    }

    public static logSdkMissing(): void {
        const platform = AppHelper.getPlatformName();
        console.error(`[XinLanChannel] ${platform}平台缺少心蓝 SDK 全局对象 window.esdk`);
    }
}
