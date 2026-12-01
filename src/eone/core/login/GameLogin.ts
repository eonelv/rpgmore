
import { LoadMgr } from "../LoadMgr";
import { AppHelper } from "../ext/AppHelper";
import { EvtMgr } from "../EvtMgr";
import { EvtModule } from "../EvtModule";
import { CoreEvent } from "../CoreEvent";
import { LoginConfig } from "./ILoginConfig";
import { Login, ServerInfo } from "./Login";
import { BuildConfig } from "../../game/BuildConfig";
import { ChannelHelper } from "../channel/ChannelHelper";
import { StartupTrace } from "../utils/StartupTrace";
import type { IChannelLoginResult } from "../channel/ChannelHelper";
import { LoginString } from "../../game/strings/LoginString";
import { GameEventReport } from "../../game/report/GameEventReport";

/**
 * GameLogin 回调接口
 */
export interface IGameLoginCallbacks {
    /** 显示错误消息 */
    onShowError?: (msg: string) => void;
    /** 加载进度回调 */
    onLoadProgress?: (progress: number) => void;
    /** 资源列表加载完成 */
    onReslistLoaded?: (res: any[]) => void;
    /** 非渠道登录：本地账号已准备好，需要弹登录界面 */
    onLocalAccountReady?: () => void;
    /** 渠道账号登录完成，可以直接登录游服 */
    onChannelLoginReady?: () => void;
    /** 渠道账号登录失败 */
    onChannelLoginFail?: () => void;
    /** 登录服务器成功 */
    onLoginToServerSuccess?: (data: any) => void;
    /** 登录服务器返回业务错误 */
    onLoginToServerReturnError?: (data: any) => void;
    /** 登录服务器失败 */
    onLoginToServerError?: (err: any) => void;
}

export class GameLogin {
    public static ins = new GameLogin();

    /** 回调配置 */
    private _callbacks: IGameLoginCallbacks = {};
    private _continueAfterEngineReady: boolean = false;
    private _gameInitTraceStart: number = 0;
    private _channelSdkTraceStart: number = 0;
    private _channelLoginTraceStart: number = 0;
    private _reslistTraceStart: number = 0;
    private _loginToServerTraceStart: number = 0;

    /**
     * 设置回调
     */
    public setCallbacks(callbacks: IGameLoginCallbacks): void {
        this._callbacks = callbacks;
    }
    
    public loginStart(): void {
        StartupTrace.mark("GameLogin.loginStart.begin", `channel=${ChannelHelper.getChannelName()} platform=${AppHelper.getPlatformName()} version=${BuildConfig.version}`);
        this.logStep("LoginStart", `channel=${ChannelHelper.getChannelName()} platform=${AppHelper.getPlatformName()} version=${BuildConfig.version} intranet=${ChannelHelper.isIntranetVersion()}`);
        Login.ins.reportPV("LoginStart");

        if (ChannelHelper.shouldUseChannelLogin()) {
            this.initChannelSdk();
        }

        this.loadGameInit();
        StartupTrace.mark("GameLogin.loginStart.end");
    }


    public loginToServer(reConnect:boolean = false) {
        // 弹珠分支不选服务器：统一传 0，由 PHP 分配并在返回里带回 serverId
        const requestServerId = 0;
        this._loginToServerTraceStart = StartupTrace.mark("GameLogin.loginToServer.request", `reconnect=${reConnect ? 1 : 0} account=${Login.ins.userName} server=${requestServerId} platform=${Login.ins.platformId}`);
        this.logStep("LoginToServerRequest", `reconnect=${reConnect} account=${Login.ins.userName} server=${requestServerId} platform=${Login.ins.platformId}`);
        Login.ins.reportPV(reConnect ? "LoginToServerReconnectRequest" : "LoginToServerRequest");
        Login.ins.reportPV2("loginToServer");
        Login.ins.loginToServer(Login.ins.platformId, requestServerId, Login.ins.userName, Login.ins.password, Laya.Handler.create(this, this.onLoginToServerSuccess, [reConnect]), Laya.Handler.create(this, this.onLoginToServerError, [reConnect]));
    }

    /**
     * 非渠道登录（内网 / 未接渠道 SDK）：读取本地账号后交给登录界面输入，不再请求登录历史、不选服务器
     */
    public prepareLocalAccountLogin(): void {
        const account = this.getLocalAccountOrDefault();
        Login.ins.userName = account;
        Login.ins.userId = account;
        Login.ins.isChannelLogin = false;
        Login.ins.channelLoginData = null;
        Login.ins.token = "";
        Login.ins.serverId = 0;
        Login.ins.bLogin = true;
        this.logStep("LocalAccountLoginReady", `account=${account} platform=${Login.ins.platformId}`);
        Login.ins.reportPV("LocalAccountLoginReady");
        this._callbacks.onLocalAccountReady?.();
    }

    public continueLoginAfterEngineReady(): boolean {
        if (!this._continueAfterEngineReady) {
            return false;
        }

        this._continueAfterEngineReady = false;
        if (ChannelHelper.shouldUseChannelLogin()) {
            this.startChannelLogin();
            return true;
        }

        this.prepareLocalAccountLogin();
        return true;
    }

    public continueChannelLoginAfterReslistLoaded(): boolean {
        if (!this._continueAfterEngineReady || !ChannelHelper.shouldUseChannelLogin()) {
            return false;
        }

        this._continueAfterEngineReady = false;
        this.logStep("ChannelLoginAfterReslistLoaded");
        Login.ins.reportPV("ChannelLoginAfterReslistLoaded");
        this.startChannelLogin();
        return true;
    }

    private loadGameInit(): void {
        this._continueAfterEngineReady = true;
        this._gameInitTraceStart = StartupTrace.mark("GameLogin.gameInit.request");
        this.logStep("GameInitRequest");
        Login.ins.reportPV("GameInitRequest");
        Login.ins.getGameInit(Laya.Handler.create(this, this.onGameInitSuccess), Laya.Handler.create(this, this.onGameInitError));
    }

    private initChannelSdk(): void {
        this._channelSdkTraceStart = StartupTrace.mark("GameLogin.channelSdk.init.begin");
        this.logStep("ChannelSdkInitStart");
        Login.ins.reportPV("ChannelSdkInitStart");

        try {
            const success = ChannelHelper.init();
            if (success) {
                StartupTrace.end("GameLogin.channelSdk.init.end", this._channelSdkTraceStart, "success=1");
                this.logStep("ChannelSdkInitComplete");
                Login.ins.reportPV("ChannelSdkInitComplete");
            } else {
                StartupTrace.end("GameLogin.channelSdk.init.end", this._channelSdkTraceStart, "success=0");
                this.logStep("ChannelSdkInitFail");
                Login.ins.reportPV("ChannelSdkInitFail");
            }
        } catch (err) {
            StartupTrace.end("GameLogin.channelSdk.init.error", this._channelSdkTraceStart, `err=${err}`);
            this.logStep("ChannelSdkInitError", `${err}`);
            Login.ins.reportPV("ChannelSdkInitError");
        }
    }

    private getLocalAccountOrDefault(): string {
        const localAccount = AppHelper.getLocalCache("account") || "";
        return this.sanitizeAccount(localAccount || LoginString.DEFAULT_ACCOUNT);
    }

    private sanitizeAccount(value: string): string {
        return (value || "").replace(/\s+/g, "");
    }

    private onGameInitSuccess(data:any):void {
        StartupTrace.end("GameLogin.gameInit.success", this._gameInitTraceStart, `platform=${data?.platformId || 0} resVersion=${data?.resId || 0}`);
        const platformId = Number(data?.platformId || 0);
        const baseUrlRoot = data?.baseUrl || "";
        const resVersion = Number(data?.resId || 0);

        if (!platformId || !baseUrlRoot || !resVersion) {
            this.logStep("GameInitDataError", JSON.stringify(data));
            Login.ins.reportPV("GameInitDataError");
            this.showErrorMsg(LoginString.GAME_INIT_FAIL);
            return;
        }

        Login.ins.platformId = platformId;
        Login.ins.resVersion = resVersion;

        const config = LoginConfig.config;
        const runPlatform = config?.runPlatform || "";
        const baseUrl = `${baseUrlRoot}${BuildConfig.projectName}/${runPlatform}/`;
        LoadMgr.ins.setBasePath("resources", baseUrl);

        this.logStep("GameInitSuccess", `platform=${platformId} resVersion=${resVersion} baseUrl=${baseUrl}`);
        Login.ins.reportPV("GameInitSuccess");
        this.loadReslist(resVersion);
    }

    private onGameInitError(err:Event):void {
        StartupTrace.end("GameLogin.gameInit.error", this._gameInitTraceStart, `err=${err}`);
        this.logStep("GameInitError", `${err}`);
        Login.ins.reportPV("GameInitError");
        this.showErrorMsg(LoginString.GAME_INIT_FAIL);
    }

    private startChannelLogin(): void {
        this._channelLoginTraceStart = StartupTrace.mark("GameLogin.channelLogin.begin");
        this.logStep("ChannelLoginStart");
        Login.ins.reportPV("ChannelLoginStart");
        Login.ins.reportPV2("ChannelLogin");
        ChannelHelper.login()
            .then((result: IChannelLoginResult) => this.onChannelLoginSuccess(result))
            .catch((err: any) => this.onChannelLoginError(err));
    }

    private onChannelLoginSuccess(result: IChannelLoginResult): void {
        if (!result?.success || !result.account) {
            StartupTrace.end("GameLogin.channelLogin.fail", this._channelLoginTraceStart, `message=${result?.message || ""}`);
            this.logStep("ChannelLoginFail", JSON.stringify(result));
            Login.ins.reportPV("ChannelLoginFail");
            Login.ins.reportPV2("ChannelLogin");
            this.showChannelLoginFailTip();
            return;
        }

        Login.ins.userName = result.account;
        Login.ins.userId = result.account;
        Login.ins.password = "";
        Login.ins.isChannelLogin = true;
        Login.ins.channelLoginData = result.raw || null;
        Login.ins.token = result.token || "";
        Login.ins.bLogin = false;
        AppHelper.saveLocalCache("account", result.account);
        this.applyLocalServerForDirectLogin();
        EvtMgr.ins.dispatch(EvtModule.CoreEvent, CoreEvent.EVT_CHANNEL_ACCOUNT_CHANGED, result.account);

        StartupTrace.end("GameLogin.channelLogin.success", this._channelLoginTraceStart, `account=${result.account} server=${Login.ins.serverId}`);
        this.logStep("ChannelLoginSuccess", `account=${result.account} platform=${Login.ins.platformId} server=${Login.ins.serverId}`);
        Login.ins.reportPV("ChannelLoginSuccess");
        Login.ins.reportPV2("ChannelLogin");
        GameEventReport.reportLoginSuccess();
        this._callbacks.onChannelLoginReady?.();
    }

    private onChannelLoginError(err: any): void {
        StartupTrace.end("GameLogin.channelLogin.error", this._channelLoginTraceStart, `err=${err}`);
        this.logStep("ChannelLoginError", `${err}`);
        Login.ins.reportPV("ChannelLoginError");
        Login.ins.reportPV2("ChannelLogin");
        this.showChannelLoginFailTip();
    }

    private applyLocalServerForDirectLogin(): void {
        const serverId = parseInt(AppHelper.getLocalCache("serverid") || "0");
        if (serverId > 0) {
            Login.ins.serverId = serverId;
            AppHelper.removeLocalCache("serverid");
            this.logStep("ChannelDirectLoginUseLocalServer", `server=${serverId}`);
        }
    }

    private showChannelLoginFailTip(): void {
        this._callbacks.onChannelLoginFail?.();
    }

    private showErrorMsg(msg: string): void {
        this._callbacks.onShowError?.(msg);
    }

    private loadReslist(version:number) {
        this._reslistTraceStart = StartupTrace.mark("GameLogin.reslist.load.begin", `version=${version}`);
        this.logStep("ReslistLoadStart", `version=${version}`);
        Login.ins.reportPV("ReslistLoadStart");
        Login.ins.reportPV2("ReslistLoadComplete");
        const config = LoginConfig.config;

        let jsons = [ 
            { url: `resources/reslist_${version}.json`, type: Laya.Loader.JSON, sort: LoadMgr.TYPE_JSON},
        ];
        this.logStep("ReslistLoadUrl", jsons[0].url);
        LoadMgr.ins.Load2(jsons, undefined, (value : number) => {
            this._callbacks.onLoadProgress?.(value);
        }).then((res:any[])=>{
            StartupTrace.end("GameLogin.reslist.load.end", this._reslistTraceStart, `version=${version} count=${res?.length || 0}`);
            this.logStep("ReslistLoadComplete", `version=${version} count=${res?.length || 0}`);
            this._callbacks.onReslistLoaded?.(res);
        }).catch((err:any) => {
            StartupTrace.end("GameLogin.reslist.load.error", this._reslistTraceStart, `err=${err}`);
            this.logStep("ReslistLoadError", `${err}`);
            Login.ins.reportPV("ReslistLoadError");
            this.showErrorMsg(LoginString.GAME_INIT_FAIL);
        });
    }

    private onLoginToServerSuccess(reConnect:boolean, data:any) : void {
        StartupTrace.end("GameLogin.loginToServer.success", this._loginToServerTraceStart, `reconnect=${reConnect ? 1 : 0} server=${data?.serverId || data?.serverid || 0} host=${data?.host || ""}:${data?.port || 0}`);
        Login.ins.reportPV("LoginToServerSuccess");
        Login.ins.reportPV2("loginToServer");
        EvtMgr.ins.dispatch(EvtModule.CoreEvent, CoreEvent.EVT_LOGIN_TO_SERVER_SUCCESS, data);
       
        // 弹珠分支只走 PHP 短链：以 errno 判断成功，返回的 host/port 不再使用（不连游戏服）
        if (!data || Number(data.errno || 0) !== 0 || (data.error && !data.accountId)) {
            this.logStep("LoginToServerReturnError", `errno=${data?.errno} error=${data?.error || ""}`);
            this._callbacks.onLoginToServerReturnError?.(data);
            return;
        }
        const loginServerId = Number(data.serverId || data.serverid || 0);
        if (loginServerId > 0) {
            Login.ins.serverId = loginServerId;
        }
        if (data.accountId) {
            Login.ins.userId = String(data.accountId);
        }
        Login.ins.roleId = String(data.roleId || "0");
        Login.ins.sid = String(data.sid || "");
        Login.ins.verify = Number(data.verify || 0);
        this.logStep("LoginToServerSuccess", `account=${Login.ins.userName} accountId=${Login.ins.userId} server=${Login.ins.serverId} roleId=${Login.ins.roleId}`);
        this._callbacks.onLoginToServerSuccess?.(data);
    }

    private onLoginToServerError(reConnect:boolean, err:Event) : void {
        if (!reConnect) {
            this.showErrorMsg(`登陆到服务器失败:${err}`);
        }
        StartupTrace.end("GameLogin.loginToServer.error", this._loginToServerTraceStart, `reconnect=${reConnect ? 1 : 0} err=${err}`);
        this.logStep("LoginToServerError", `reconnect=${reConnect} err=${err}`);
        Login.ins.reportPV(reConnect ? "LoginToServerReconnectError" : "LoginToServerError");
        Login.ins.reportPV2("loginToServer");
        this._callbacks.onLoginToServerError?.(err);
    }

    private logStep(step: string, detail: string = ""): void {
        const suffix = detail ? ` ${detail}` : "";
        console.log(`[login] step=${step}${suffix}`);
    }
}
