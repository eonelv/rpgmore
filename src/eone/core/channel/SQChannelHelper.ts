import { AppHelper } from "../ext/AppHelper";
import { BuildConfig } from "../../game/BuildConfig";

const REWARDED_AD_PRELOAD_TIMEOUT_MS = 10000;

const SQ_DEFAULT_COMMON_GAME_PARAMS = {
    default_share_title: "比一比谁的防御更强！",
    default_share_img: "https://img2.37wanimg.com/faxing/images/20260610/101043169sUox.jpg",
};

// 微小参数
const SQ_DEFAULT_WX_GAME_PARAMS = {
    fx_game_id: 561,
    zy_game_id: 1335,
    c_game_id: "android.game.wfycq2_wxxyxtg",
    fx_c_game_id: "25636",
    appid: "37wxxyx",
    midas_pay_type: "android.game.wfycq2_wxxyx",
    ios_pay_type: "com.wfycq2.wxxyx",
    mini_program_appid: "wx52f35432d97f6be1",
    share_referer: "haxyxfx_g1_zd_wxxyxfxiaa",
    adver_unitid: "adunit-ededc12535b0d0a8",
    ...SQ_DEFAULT_COMMON_GAME_PARAMS,
};

// 抖小参数
const SQ_DEFAULT_DY_GAME_PARAMS = {
    fx_game_id: 600,
    zy_game_id: 1376,
    c_game_id: "android.game.wfycq_dyxyxtg",
    fx_c_game_id: "25897",
    appid: "37dyxyx",
    midas_pay_type: "android.game.wfycq_dyxyxtg",
    ios_pay_type: "com.wfycq.dyxyx",
    mini_program_appid: "tt08167eab971b402902",
    share_referer: "haxyxfx_g1_xmt_dyxyxfxiaa",
    adver_unitid: "934d9ae86k0i2igeh2",
    ...SQ_DEFAULT_COMMON_GAME_PARAMS,
};

// 微信媒体/行为上报参数，只用于 SQ 微信 SDK 初始化；不是 PHP 登录验签 key。
const SQ_DEFAULT_WX_PARAMS = {
    user_action_set_id: 1221698381,
    secret_key: "ce690c8189f48efa3842692375d01e1c",
};

function firstStringParam(fallback: string, ...values: any[]): string {
    for (const value of values) {
        if (value !== undefined && value !== null && String(value) !== "") {
            return String(value);
        }
    }
    return fallback;
}

function firstNumberParam(fallback: number, allowZero: boolean, ...values: any[]): number {
    for (const value of values) {
        if (value === undefined || value === null || value === "") {
            continue;
        }

        const num = Number(value);
        if (!isNaN(num) && (allowZero || num !== 0)) {
            return num;
        }
    }
    return fallback;
}

function normalizeShareQuery(query: Record<string, string> | string): Record<string, string> {
    const result: Record<string, string> = {};
    if (!query) {
        return result;
    }

    if (typeof query === "string") {
        const parts = query.split("&");
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (!part) {
                continue;
            }
            const equalIndex = part.indexOf("=");
            const rawKey = equalIndex >= 0 ? part.substring(0, equalIndex) : part;
            const rawValue = equalIndex >= 0 ? part.substring(equalIndex + 1) : "";
            if (!rawKey) {
                continue;
            }
            result[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue);
        }
        return result;
    }

    for (const key in query) {
        if (query.hasOwnProperty(key) && query[key] !== undefined && query[key] !== null) {
            result[key] = String(query[key]);
        }
    }
    return result;
}

export function isSaveToDesktopAlreadyAddedError(err: any): boolean {
    const message = String(err?.errMsg || err?.message || "").toLowerCase();
    return message.indexOf("already") >= 0
        || message.indexOf("exist") >= 0
        || message.indexOf("duplicate") >= 0
        || message.indexOf("已添加") >= 0
        || message.indexOf("已存在") >= 0
        || message.indexOf("添加过") >= 0;
}

function optionalBooleanParam(value: any): boolean | null {
    if (value === undefined || value === null || value === "") {
        return null;
    }

    if (typeof value === "boolean") {
        return value;
    }

    if (typeof value === "number") {
        return value > 0;
    }

    const text = String(value).toLowerCase();
    if (text === "true" || text === "1" || text === "yes" || text === "success" || text === "complete" || text === "completed" || text === "finish" || text === "finished") {
        return true;
    }
    if (text === "false" || text === "0" || text === "no" || text === "fail" || text === "failed" || text === "close" || text === "closed" || text === "cancel" || text === "canceled" || text === "cancelled") {
        return false;
    }
    return null;
}

function firstOptionalBooleanParam(...values: any[]): boolean | null {
    for (const value of values) {
        const result = optionalBooleanParam(value);
        if (result !== null) {
            return result;
        }
    }
    return null;
}

function getRewardedAdResultMessage(res: any): string {
    return firstStringParam(
        "",
        res?.message,
        res?.msg,
        res?.data?.message,
        res?.data?.msg,
    ).toLowerCase();
}

function getRewardedAdCompletionState(res: any, allowCodeSuccess: boolean, allowGenericSuccess: boolean = true): boolean | null {
    const explicitState = firstOptionalBooleanParam(
        res?.isEnded,
        res?.isEnd,
        res?.ended,
        res?.isComplete,
        res?.complete,
        res?.completed,
        res?.data?.isEnded,
        res?.data?.isEnd,
        res?.data?.ended,
        res?.data?.isComplete,
        res?.data?.complete,
        res?.data?.completed,
        allowGenericSuccess ? res?.success : undefined,
        allowGenericSuccess ? res?.data?.success : undefined,
    );
    if (explicitState !== null) {
        return explicitState;
    }

    const message = getRewardedAdResultMessage(res);
    if (message.indexOf("cancel") >= 0
        || message.indexOf("close") >= 0
        || message.indexOf("abort") >= 0
        || message.indexOf("closed") >= 0
        || message.indexOf("incomplete") >= 0
        || message.indexOf("not complete") >= 0
        || message.indexOf("中途") >= 0
        || message.indexOf("关闭") >= 0
        || message.indexOf("未完成") >= 0) {
        return false;
    }
    if (message.indexOf("complete") >= 0
        || message.indexOf("finish") >= 0
        || message.indexOf("ended") >= 0
        || message.indexOf("完成") >= 0) {
        return true;
    }

    if (allowCodeSuccess) {
        const code = firstNumberParam(-1, true, res?.code, res?.data?.code, res?.errCode);
        if (code === 1) {
            return true;
        }
        if (code === 0) {
            return false;
        }
    }

    return null;
}

export interface ISQChannelLoginResult {
    success: boolean;
    account: string;
    raw?: any;
    message?: string;
}

export interface ISQLoginSuccessData {
    app_domain?: string;
    app_ext?: string;
    appid?: string;
    fx_c_game_id?: number | string;
    game_id?: number;
    guid?: string;
    id_verify?: number;
    id_verify_switch?: number;
    is_adult?: number;
    is_tg?: number;
    nickname?: string;
    openid?: string;
    referer?: string;
    shared_switch?: string;
    sign?: string;
    subscribe_switch?: string;
    time?: number;
    uid?: number;
    unionid?: string;
    wx_is_subscribe?: number;
}

export interface ISQLoginResponse {
    code: number;
    data?: ISQLoginSuccessData | {};
    msg?: string;
}

export interface ISQRewardedAdResult {
    success: boolean;
    isEnded?: boolean;
    code?: number;
    message?: string;
    raw?: any;
}

export interface ISQRewardedAdPreloadParams {
    adUnitId?: string;
    sid?: string;
}

export interface ISQRewardedAdInstance {
    load?: () => Promise<void> | void;
}

export interface ISQRewardedAdParams {
    /** 视频点场景id（AdverType 数字），SDK 侧称为「场景点」。 */
    scene: number;
    adUnitId?: string;
    /** 上报 sceneId，格式：视频点场景id|关卡ID|关卡类型|当前波次。 */
    sceneId?: string;
    sid?: string;
}

export interface ISQShareParams {
    title?: string;
    imageUrl?: string;
    query?: Record<string, string> | string;
    sceneId?: string;
    callback?: (res?: any) => void;
    fail?: (err?: any) => void;
}

export interface ISQSaveToDesktopResult {
    success: boolean;
    alreadyAdded?: boolean;
    message?: string;
    raw?: any;
}

export interface ISQSdkConstructor {
    setDebug?: (debug: boolean) => void;
    new(options: any): ISQSdkInstance;
}

export interface ISQSdkInstance {
    login(): Promise<ISQLoginResponse>;
    saveToDesktop?: (params?: {
        success?: (res: any) => void;
        fail?: (err: any) => void;
    }) => void;
    share?: (shareData?: any) => void;
    sdkReport?: (type: string, data?: any) => void;
    userActionReport?: (params: { eventType: string; eventValue: string }, callback?: (res: any) => void) => void;
    createRewardedVideoAd?: (params: any, callback?: (res: any) => void) => void;
    showRewardedVideoAd?: (params: any, callback?: (res: any) => void) => void;
}

/**
 * SQ channel adapter.
 *
 * Channel adapters own SDK-specific differences only. Platform checks stay in
 * AppHelper, and game logic should call ChannelHelper instead of this class.
 */
export class SQChannelHelper {
    private static _sdk: ISQSdkInstance = null;
    private static _lastLoginData: ISQLoginSuccessData = null;
    private static _rewardedAdPreloadAttempted: boolean = false;
    private static _rewardedAdPreloadLoading: boolean = false;
    private static _rewardedAdRuntimeErrorHandler: ((err: any) => void) | null = null;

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

        const SQSDK = this.getSdkConstructor();
        if (!SQSDK) {
            this.logSdkMissing();
            return false;
        }

        SQSDK.setDebug?.(false);
        const sdkOptions: any = {
            gameParams: this.getGameParams(),
        };
        if (AppHelper.isWxMiniGame()) {
            sdkOptions.wxParams = this.getWxParams();
        }
        this._sdk = new SQSDK(sdkOptions);

        if (this._sdk) {
            console.log("[SQChannel] sdk init ok.");
        }

        return !!this._sdk;
    }

    public static async login(): Promise<ISQChannelLoginResult> {
        if (!this.isSupportedPlatform()) {
            return {
                success: false,
                account: "",
                message: `sq_unsupported_platform:${AppHelper.getPlatformName()}`,
            };
        }

        this.init();

        if (!this._sdk) {
            return {
                success: false,
                account: "",
                message: "sq_sdk_not_initialized",
            };
        }

        const result = await this._sdk.login();
        console.log("[SQChannel] login result", result);

        if (!result || result.code !== 1) {
            return {
                success: false,
                account: "",
                raw: result,
                message: "sq_login_failed",
            };
        }

        const data = result.data as ISQLoginSuccessData;
        const account = this.getAccountFromLoginData(data);
        this._lastLoginData = data;

        return {
            success: !!account,
            account: account,
            raw: result,
            message: account ? result.msg : "sq_login_account_empty",
        };
    }

    public static validateBuildSdkMatch(): boolean {
        if (!this.isSupportedPlatform()) {
            return true;
        }

        const browserWindow = Laya.Browser.window as any;
        let valid = true;

        if (!browserWindow?.esdk) {
            console.error("[ChannelHelper] BuildConfig.channelName=SQ, 但 window.esdk 不存在，请检查渠道SDK是否已加载");
            valid = false;
        }

        return valid;
    }

    public static getLastLoginData(): ISQLoginSuccessData {
        return this._lastLoginData;
    }

    public static sdkReport(type: string, data?: any): void {
        if (!this.isSupportedPlatform()) {
            return;
        }

        this.init();

        if (!this._sdk?.sdkReport) {
            console.warn(`[SQChannel] sdkReport unavailable, type=${type}`);
            return;
        }

        try {
            this._sdk.sdkReport(type, data);
        } catch (err) {
            console.error(`[SQChannel] sdkReport error, type=${type}`, err);
        }
    }

    public static userActionReport(params: { eventType: string; eventValue: string }, callback?: (res: any) => void): void {
        if (!this.isSupportedPlatform()) {
            return;
        }

        this.init();

        if (!this._sdk?.userActionReport) {
            console.warn(`[SQChannel] userActionReport unavailable, eventType=${params?.eventType}`);
            return;
        }

        try {
            this._sdk.userActionReport(params, callback);
        } catch (err) {
            console.error(`[SQChannel] userActionReport error, eventType=${params?.eventType}`, err);
        }
    }

    /**
     * 单次预加载激励视频广告。预加载失败后不重试，实际点击仍走原展示流程。
     */
    public static preloadRewardedVideoAd(params: ISQRewardedAdPreloadParams = {}): boolean {
        if (!this.isSupportedPlatform() || this._rewardedAdPreloadAttempted) {
            return false;
        }

        this._rewardedAdPreloadAttempted = true;
        this.init();

        if (!this._sdk?.createRewardedVideoAd) {
            this._rewardedAdPreloadLoading = false;
            console.warn("[ad-debug][SQ] rewarded video preload unavailable.");
            return false;
        }

        const adUnitId = firstStringParam("", params?.adUnitId, this.getRewardedAdUnitId());
        if (!adUnitId) {
            this._rewardedAdPreloadLoading = false;
            console.warn("[ad-debug][SQ] rewarded video preload skipped because adUnitId is empty.");
            return false;
        }

        const sid = firstStringParam("0", params?.sid);
        let completed = false;
        let preloadTimeoutId: ReturnType<typeof setTimeout> | null = null;
        const clearPreloadTimeout = (): void => {
            if (preloadTimeoutId === null) {
                return;
            }

            clearTimeout(preloadTimeoutId);
            preloadTimeoutId = null;
        };
        const finishSuccess = (source: string): void => {
            if (completed) {
                return;
            }
            completed = true;
            clearPreloadTimeout();
            this._rewardedAdPreloadLoading = false;
            console.log(`[ad-debug][SQ] rewarded video preload ready source=${source} adUnitId=${adUnitId}`);
        };
        const finishFailure = (message: string, raw?: any): void => {
            if (completed) {
                return;
            }
            completed = true;
            clearPreloadTimeout();
            this._rewardedAdPreloadLoading = false;
            console.warn(`[ad-debug][SQ] rewarded video preload failed message=${message} adUnitId=${adUnitId}`, raw);
        };

        const createParams: any = {
            adUnitId: adUnitId,
            sid: sid,
            multiton: false,
            onClose: (): void => {},
            onLoad: (): void => finishSuccess("onLoad"),
            onError: (err: any): void => {
                const runtimeHandler = SQChannelHelper._rewardedAdRuntimeErrorHandler;
                finishFailure(err?.errMsg || err?.message || "rewarded_ad_preload_error", err);
                if (runtimeHandler) {
                    runtimeHandler(err);
                }
            },
        };

        this._rewardedAdPreloadLoading = true;
        preloadTimeoutId = setTimeout(() => {
            finishFailure("rewarded_ad_preload_timeout");
        }, REWARDED_AD_PRELOAD_TIMEOUT_MS);
        console.log(`[ad-debug][SQ] rewarded video preload start sid=${sid} adUnitId=${adUnitId}`);
        try {
            this._sdk.createRewardedVideoAd(createParams, (createResult: any) => {
                if (completed) {
                    return;
                }
                if (!createResult || Number(createResult.code) !== 1) {
                    finishFailure(createResult?.msg || "rewarded_ad_preload_create_failed", createResult);
                    return;
                }

                const rewardedAd = createResult.data as ISQRewardedAdInstance;
                if (typeof rewardedAd?.load !== "function") {
                    finishFailure("rewarded_ad_preload_load_unavailable", createResult);
                    return;
                }

                try {
                    const loadResult = rewardedAd.load();
                    if (loadResult && typeof (loadResult as Promise<void>).then === "function") {
                        Promise.resolve(loadResult)
                            .then(() => finishSuccess("loadPromise"))
                            .catch((err: any) => finishFailure(err?.errMsg || err?.message || "rewarded_ad_preload_load_failed", err));
                    }
                } catch (err) {
                    finishFailure("rewarded_ad_preload_load_exception", err);
                }
            });
        } catch (err) {
            finishFailure("rewarded_ad_preload_create_exception", err);
        }

        return true;
    }

    public static isRewardedVideoAdPreloading(): boolean {
        return this._rewardedAdPreloadLoading;
    }

    public static showRewardedVideoAd(params: ISQRewardedAdParams, callback?: (res: ISQRewardedAdResult) => void): boolean {
        if (!this.isSupportedPlatform()) {
            return false;
        }

        this.init();

        if (!this._sdk) {
            callback?.({
                success: false,
                code: 0,
                message: "sq_sdk_not_initialized",
            });
            return true;
        }

        if (!this._sdk.createRewardedVideoAd || !this._sdk.showRewardedVideoAd) {
            console.warn("[SQChannel] rewarded video ad unavailable.");
            callback?.({
                success: false,
                code: 0,
                message: "sq_rewarded_ad_unavailable",
            });
            return true;
        }

        const adUnitId = firstStringParam("", params?.adUnitId, this.getRewardedAdUnitId());
        if (!adUnitId) {
            console.warn("[SQChannel] rewarded video adUnitId is empty.");
            callback?.({
                success: false,
                code: 0,
                message: "sq_rewarded_ad_unit_id_empty",
            });
            return true;
        }

        // scene 即视频点场景id（AdverType 数字），SDK 侧称为「场景点」。
        const scene = firstNumberParam(0, true, params?.scene);
        const sceneId = firstStringParam(String(scene), params?.sceneId);
        const sid = firstStringParam("0", params?.sid);
        console.log(`[ad-debug][SQ] showRewardedVideoAd start scene=${scene} sceneId=${sceneId} sid=${sid} adUnitId=${adUnitId}`);
        let finished = false;
        let activeErrorHandler: ((err: any) => void) | null = null;
        const finish = (result: ISQRewardedAdResult): void => {
            if (finished) {
                console.warn("[ad-debug][SQ] finish ignored because already finished", result);
                return;
            }
            finished = true;
            if (activeErrorHandler && SQChannelHelper._rewardedAdRuntimeErrorHandler === activeErrorHandler) {
                SQChannelHelper._rewardedAdRuntimeErrorHandler = null;
            }
            console.log(`[ad-debug][SQ] finish success=${!!result?.success} isEnded=${result?.isEnded} code=${result?.code} message=${result?.message}`, result?.raw);
            callback?.(result);
        };

        const onRewardedClose = (res: any): void => {
            const completionState = getRewardedAdCompletionState(res, true, true);
            const isEnded = completionState !== false;
            console.log(`[ad-debug][SQ] onClose completionState=${completionState} isEnded=${isEnded}`, res);
            finish({
                success: isEnded,
                isEnded: isEnded,
                code: isEnded ? 1 : 0,
                message: isEnded ? "rewarded_ad_completed" : "rewarded_ad_closed",
                raw: res,
            });
        };
        const onRewardedError = (err: any): void => {
            console.error("[ad-debug][SQ] onError", err);
            const code = Number(err?.errCode ?? err?.code ?? 0);
            finish({
                success: false,
                code: code,
                message: err?.errMsg || err?.message || "rewarded_ad_error",
                raw: err,
            });
        };
        activeErrorHandler = onRewardedError;
        SQChannelHelper._rewardedAdRuntimeErrorHandler = onRewardedError;
        const createParams: any = {
            adUnitId: adUnitId,
            sid: sid,
            sceneId: sceneId,
            onClose: onRewardedClose,
            onError: onRewardedError,
        };

        try {
            this._sdk.createRewardedVideoAd(createParams, (createResult: any) => {
                console.log("[ad-debug][SQ] createRewardedVideoAd callback", createResult);
                if (!createResult || Number(createResult.code) !== 1) {
                    console.warn("[ad-debug][SQ] createRewardedVideoAd failed", createResult);
                    finish({
                        success: false,
                        code: Number(createResult?.code || 0),
                        message: createResult?.msg || "rewarded_ad_create_failed",
                        raw: createResult,
                    });
                    return;
                }

                if (typeof createResult?.data?.onClose === "function") {
                    console.log("[ad-debug][SQ] register createResult.data.onClose");
                    createResult.data.onClose(onRewardedClose);
                } else {
                    console.warn("[ad-debug][SQ] createResult.data.onClose missing", createResult);
                }

                const showParams: any = {
                    adUnitId: adUnitId,
                    sceneId: sceneId,
                };

                this._sdk.showRewardedVideoAd(showParams, (showResult: any) => {
                    const completionState = getRewardedAdCompletionState(showResult, false, false);
                    console.log(`[ad-debug][SQ] showRewardedVideoAd callback completionState=${completionState}`, showResult);
                    if (completionState !== null) {
                        finish({
                            success: completionState,
                            isEnded: completionState,
                            code: completionState ? 1 : 0,
                            message: completionState ? "rewarded_ad_completed" : "rewarded_ad_closed",
                            raw: showResult,
                        });
                        return;
                    }

                    if (!showResult || Number(showResult.code) !== 1) {
                        console.warn("[ad-debug][SQ] showRewardedVideoAd failed", showResult);
                        finish({
                            success: false,
                            code: Number(showResult?.code || 0),
                            message: showResult?.msg || "rewarded_ad_show_failed",
                            raw: showResult,
                        });
                    }
                });
            });
        } catch (err) {
            console.error("[SQChannel] showRewardedVideoAd error", err);
            finish({
                success: false,
                code: 0,
                message: "rewarded_ad_exception",
                raw: err,
            });
        }

        return true;
    }

    public static share(params: ISQShareParams = {}): boolean {
        if (!this.isSupportedPlatform()) {
            return false;
        }

        this.init();

        if (!this._sdk?.share) {
            console.warn("[SQChannel] share unavailable.");
            return false;
        }

        const shareData: any = {};
        if (params.title !== undefined) {
            shareData.title = params.title;
        }
        if (params.imageUrl !== undefined) {
            shareData.imageUrl = params.imageUrl;
        }
        if (params.sceneId !== undefined) {
            shareData.sceneId = params.sceneId;
        }
        const query = normalizeShareQuery(params.query);
        if (Object.keys(query).length > 0) {
            shareData.query = query;
        }
        shareData.callback = (res: any) => {
            params.callback?.(res);
        };

        try {
            this._sdk.share(shareData);
            return true;
        } catch (err) {
            console.error("[SQChannel] share error", err);
            params.fail?.(err);
            return true;
        }
    }

    public static saveToDesktop(callback?: (result: ISQSaveToDesktopResult) => void): boolean {
        if (!AppHelper.isDyMiniGame()) {
            return false;
        }

        this.init();
        if (!this._sdk?.saveToDesktop) {
            console.warn("[SQChannel] saveToDesktop unavailable.");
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
                    const message = err?.errMsg || err?.message || "save_to_desktop_failed";
                    callback?.({
                        success: false,
                        alreadyAdded: isSaveToDesktopAlreadyAddedError(err),
                        message: message,
                        raw: err,
                    });
                },
            });
            return true;
        } catch (err) {
            console.error("[SQChannel] saveToDesktop error", err);
            callback?.({
                success: false,
                message: "save_to_desktop_exception",
                raw: err,
            });
            return true;
        }
    }

    public static getSdkConstructor(): ISQSdkConstructor {
        const browserWindow = Laya.Browser.window as any;
        return browserWindow?.esdk || null;
    }

    public static getDefaultGameParams(): any {
        return AppHelper.isDyMiniGame() ? SQ_DEFAULT_DY_GAME_PARAMS : SQ_DEFAULT_WX_GAME_PARAMS;
    }

    public static getGameParams(): any {
        const config = BuildConfig as any;
        const commonParams = config.sqGameParams || config.SQGameParams || config.gameParams || {};
        const platformParams = AppHelper.isDyMiniGame()
            ? (config.sqDyGameParams || config.SQDyGameParams || config.dyGameParams || {})
            : (config.sqWxGameParams || config.SQWxGameParams || config.wxGameParams || {});
        const params = Object.assign({}, commonParams, platformParams);
        const defaultParams = this.getDefaultGameParams();

        return {
            fx_game_id: firstNumberParam(defaultParams.fx_game_id, false, params.fx_game_id, config.fx_game_id),
            zy_game_id: firstNumberParam(defaultParams.zy_game_id, false, params.zy_game_id, config.zy_game_id),
            c_game_id: firstStringParam(defaultParams.c_game_id, params.c_game_id, config.c_game_id),
            fx_c_game_id: firstStringParam(defaultParams.fx_c_game_id, params.fx_c_game_id, config.fx_c_game_id),
            appid: firstStringParam(defaultParams.appid, params.appid, config.sq_appid, config.sqAppid, config.appid),
            midas_pay_type: firstStringParam(defaultParams.midas_pay_type, params.midas_pay_type, config.midas_pay_type),
            ios_pay_type: firstStringParam(defaultParams.ios_pay_type, params.ios_pay_type, config.ios_pay_type),
            mini_program_appid: firstStringParam(defaultParams.mini_program_appid, params.mini_program_appid, config.mini_program_appid, config.appID),
            game_version: firstStringParam("", params.game_version, config.game_version, config.version),
            share_referer: firstStringParam(defaultParams.share_referer, params.share_referer, config.share_referer),
            default_share_title: firstStringParam(defaultParams.default_share_title, params.default_share_title, config.default_share_title),
            default_share_img: firstStringParam(defaultParams.default_share_img, params.default_share_img, config.default_share_img),
        };
    }

    public static getWxParams(): any {
        const config = BuildConfig as any;
        const params = config.sqWxParams || config.SQWxParams || config.wxParams || {};

        return {
            user_action_set_id: firstNumberParam(SQ_DEFAULT_WX_PARAMS.user_action_set_id, true, params.user_action_set_id, config.user_action_set_id),
            secret_key: firstStringParam(SQ_DEFAULT_WX_PARAMS.secret_key, params.secret_key, config.secret_key),
        };
    }

    public static getRewardedAdUnitId(): string {
        const config = BuildConfig as any;
        const platformParams = AppHelper.isDyMiniGame()
            ? (config.sqDyGameParams || config.SQDyGameParams || config.dyGameParams || {})
            : (config.sqWxGameParams || config.SQWxGameParams || config.wxGameParams || {});
        const params = config.sqAdParams || config.SQAdParams || config.adParams || {};
        const defaultParams = this.getDefaultGameParams();

        return firstStringParam(
            defaultParams.adver_unitid,
            platformParams.rewarded_ad_unit_id,
            platformParams.adver_unitid,
            params.adver_unitid,
            params.rewarded_ad_unit_id,
            params.adverUnitId,
            params.rewardedAdUnitId,
            params.rewardedVideoAdUnitId,
            params.adUnitId,
            config.sq_adver_unitid,
            config.sq_rewarded_ad_unit_id,
            config.sqAdverUnitId,
            config.adver_unitid,
            config.rewarded_ad_unit_id,
            config.adverUnitId,
            config.sqRewardedAdUnitId,
            config.rewardedAdUnitId,
            config.rewardedVideoAdUnitId,
            config.adUnitId
        );
    }

    public static getAccountFromLoginData(data: ISQLoginSuccessData): string {
        if (!data) {
            return "";
        }

        if (data.uid !== undefined && data.uid !== null) {
            return String(data.uid);
        }

        return data.openid || data.unionid || "";
    }

    public static logSdkMissing(): void {
        const platform = AppHelper.getPlatformName();
        console.error(`[SQChannel] ${platform}平台缺少SQ SDK全局对象 window.esdk`);
    }
}
