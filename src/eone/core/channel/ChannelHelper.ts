import { AppHelper } from "../ext/AppHelper";
import { BuildConfig } from "../../game/BuildConfig";
import { SQChannelHelper, isSaveToDesktopAlreadyAddedError } from "./SQChannelHelper";
import { XinLanChannelHelper } from "./XinLanChannelHelper";

export interface IChannelLoginResult {
    success: boolean;
    account: string;
    /** 渠道原始登录数据，随 /game/server/login 的 sdk 字段提交（SQ 用） */
    raw?: any;
    /** 本轮登录凭证，随 /game/server/login 的 token 字段提交（心蓝微信用） */
    token?: string;
    message?: string;
}

export interface IChannelUserActionReportParams {
    eventType: string;
    eventValue: string;
}

export interface IChannelRewardedAdParams {
    /** 视频点场景id（AdverType 数字），SDK 侧称为「场景点」。 */
    scene: number;
    adUnitId?: string;
    /** 上报 sceneId，格式：视频点场景id|关卡ID|关卡类型|当前波次。 */
    sceneId?: string;
    sid?: string;
}

export interface IChannelRewardedAdPreloadParams {
    adUnitId?: string;
    sid?: string;
}

export interface IChannelRewardedAdResult {
    success: boolean;
    isEnded?: boolean;
    code?: number;
    message?: string;
    raw?: any;
}

export interface IChannelInterstitialAdResult {
    /** true = 已展示并被关闭；false = 展示失败（未加载、频控、无广告等） */
    success: boolean;
    code?: number;
    message?: string;
    raw?: any;
}

export interface IChannelShareParams {
    title?: string;
    imageUrl?: string;
    query?: Record<string, string> | string;
    sceneId?: string;
    callback?: (res?: any) => void;
    fail?: (err?: any) => void;
}

export interface IChannelSaveToDesktopResult {
    success: boolean;
    alreadyAdded?: boolean;
    message?: string;
    raw?: any;
}

/**
 * ChannelHelper is the single entry for channel SDK behavior.
 *
 * Keep platform capability differences in AppHelper. Keep game logic out of
 * channel adapters. Call this class for SDK init/login/report dispatch.
 */
export class ChannelHelper {
    public static readonly CHANNEL_SQ = "SQ";
    /** 心蓝渠道，BuildConfig.channelName = "XinLan"（比较时统一转大写） */
    public static readonly CHANNEL_XINLAN = "XINLAN";
    public static readonly INTRANET_VERSION_MAJOR = 200;

    public static init(): boolean {
        if (this.isIntranetVersion()) {
            return true;
        }

        if (this.isXinLanChannel()) {
            // 心蓝 SDK 同时负责广告/分享/媒体上报，与是否走渠道登录无关，统一在这里初始化。
            return XinLanChannelHelper.init();
        }

        if (this.shouldUseChannelLogin()) {
            return SQChannelHelper.init();
        }

        return true;
    }

    public static shouldUseChannelLogin(): boolean {
        // 内网版本号从 200.0.0 开始。内网版本无论配置了什么 channelName、
        // 接了什么渠道 SDK，登录流程都必须走项目自己的非渠道登录方式。
        // 后续新增渠道时也必须让渠道登录判断统一经过这里，避免误走 SDK 登录。
        if (this.isIntranetVersion()) {
            return false;
        }

        if (this.isSQChannel()) {
            return SQChannelHelper.isSupportedPlatform();
        }

        // 心蓝 SDK 未接入渠道登录前（isLoginSupported=false），继续走原有选账号登录。
        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.isLoginSupported();
        }

        return false;
    }

    public static async login(): Promise<IChannelLoginResult> {
        if (this.isIntranetVersion()) {
            return {
                success: false,
                account: "",
                message: "intranet_version_channel_login_disabled",
            };
        }

        if (this.shouldUseChannelLogin()) {
            if (this.isXinLanChannel()) {
                return XinLanChannelHelper.login();
            }
            return SQChannelHelper.login();
        }

        return {
            success: false,
            account: "",
            message: `unsupported_channel_login:${this.getChannelName()}:${AppHelper.getPlatformName()}`,
        };
    }

    public static sdkReport(type: string, data?: any): void {
        if (this.isSQChannel()) {
            SQChannelHelper.sdkReport(type, data);
        } else if (this.isXinLanChannel()) {
            XinLanChannelHelper.sdkReport(type, data);
        }
    }

    public static userActionReport(params: IChannelUserActionReportParams, callback?: (res: any) => void): void {
        if (this.isSQChannel()) {
            SQChannelHelper.userActionReport(params, callback);
        } else if (this.isXinLanChannel()) {
            XinLanChannelHelper.userActionReport(params, callback);
        }
    }

    public static preloadRewardedVideoAd(params: IChannelRewardedAdPreloadParams = {}): boolean {
        if (this.isSQChannel()) {
            return SQChannelHelper.preloadRewardedVideoAd(params);
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.preloadRewardedVideoAd(params);
        }

        return false;
    }

    public static isRewardedVideoAdPreloading(): boolean {
        if (this.isSQChannel()) {
            return SQChannelHelper.isRewardedVideoAdPreloading();
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.isRewardedVideoAdPreloading();
        }

        return false;
    }

    public static showRewardedVideoAd(params: IChannelRewardedAdParams, callback?: (result: IChannelRewardedAdResult) => void): boolean {
        if (this.isSQChannel()) {
            return SQChannelHelper.showRewardedVideoAd(params, callback);
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.showRewardedVideoAd(params, callback);
        }

        return false;
    }

    /** 当前渠道/平台是否支持插屏广告（目前只有心蓝微信）。 */
    public static isInterstitialAdSupported(): boolean {
        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.isInterstitialAdSupported();
        }
        return false;
    }

    public static preloadInterstitialAd(): boolean {
        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.preloadInterstitialAd();
        }
        return false;
    }

    /**
     * 展示插屏广告。返回 false 表示不支持（不会回调）；返回 true 时 callback 一定会被调用一次。
     */
    public static showInterstitialAd(callback?: (result: IChannelInterstitialAdResult) => void): boolean {
        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.showInterstitialAd(callback);
        }
        return false;
    }

    public static share(params: IChannelShareParams = {}): boolean {
        if (this.isSQChannel()) {
            return SQChannelHelper.share(params);
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.share(params);
        }

        // 无渠道 SDK 时走平台原生分享（微信/抖音 shareAppMessage）
        return AppHelper.shareInvite({
            title: params.title,
            imageUrl: params.imageUrl,
            query: ChannelHelper.buildShareQueryString(params.query),
            onSuccess: () => params.callback?.(),
            onFail: (err?: any) => params.fail?.(err),
        });
    }

    /** 把分享 query 统一转成 `k1=v1&k2=v2` 字符串，值做 URL 编码 */
    public static buildShareQueryString(query?: Record<string, string> | string): string {
        if (!query) {
            return "";
        }
        if (typeof query === "string") {
            return query;
        }

        const parts: string[] = [];
        for (const key in query) {
            if (Object.prototype.hasOwnProperty.call(query, key) && query[key] !== undefined && query[key] !== null) {
                parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(query[key]))}`);
            }
        }
        return parts.join("&");
    }

    /**
     * 是否显示添加桌面入口：抖音、微信小游戏均显示，与渠道无关。
     * 抖音走 saveToDesktop 直接添加；微信无添加接口，由业务层打开引导界面。
     */
    public static canSaveToDesktop(): boolean {
        return AppHelper.isDyMiniGame() || AppHelper.isWxMiniGame();
    }

    /** 是否支持直接调用接口添加桌面（目前仅抖音） */
    public static canDirectSaveToDesktop(): boolean {
        return AppHelper.isDyMiniGame();
    }

    public static saveToDesktop(callback?: (result: IChannelSaveToDesktopResult) => void): boolean {
        if (!this.canDirectSaveToDesktop()) {
            return false;
        }

        if (this.isSQChannel()) {
            return SQChannelHelper.saveToDesktop(callback);
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.saveToDesktop(callback);
        }

        return AppHelper.addDyShortcut(
            (res: any) => {
                callback?.({
                    success: true,
                    message: res?.errMsg || "",
                    raw: res,
                });
            },
            (err: any) => {
                callback?.({
                    success: false,
                    alreadyAdded: isSaveToDesktopAlreadyAddedError(err),
                    message: err?.errMsg || err?.message || "save_to_desktop_failed",
                    raw: err,
                });
            }
        );
    }

    public static isSQChannel(): boolean {
        return this.getChannelName() === ChannelHelper.CHANNEL_SQ;
    }

    public static isXinLanChannel(): boolean {
        return this.getChannelName() === ChannelHelper.CHANNEL_XINLAN;
    }

    public static getChannelName(): string {
        return String((BuildConfig as any).channelName || "").toUpperCase();
    }

    public static isIntranetVersion(): boolean {
        return this.getBuildVersionMajor() >= ChannelHelper.INTRANET_VERSION_MAJOR;
    }

    public static getBuildVersionMajor(): number {
        const version = String((BuildConfig as any).version || "");
        const match = version.match(/^\s*(\d+)/);
        if (!match) {
            return 0;
        }

        const major = Number(match[1]);
        return isNaN(major) ? 0 : major;
    }

    public static validateBuildSdkMatch(): boolean {
        // 内网版本不走渠道登录，也不要求登录阶段加载渠道 SDK。
        if (this.isIntranetVersion()) {
            return true;
        }

        if (this.isSQChannel()) {
            return SQChannelHelper.validateBuildSdkMatch();
        }

        if (this.isXinLanChannel()) {
            return XinLanChannelHelper.validateBuildSdkMatch();
        }

        return true;
    }

    public static getPlatformName(): string {
        return AppHelper.getPlatformName();
    }
}
