import { LoginConfig } from "./ILoginConfig";
import { HttpPost } from "./HttpPost";
import { AppHelper } from "../ext/AppHelper";
import { GameConfig } from "../../game/GameConfig";

export interface ServerInfo {
    serverId:number;
    serverName:string;
    openDate:string;
    serverStatus:number;
    country : number;
    isTest : boolean;
    isDefault:boolean;
    layaVersionId:string;
    isShow:boolean;
    showTime:string;
    isNew:boolean;
    isHot:boolean;
    isStop:boolean;
}

export interface LoginUserInfo {
    userName:string;
    platformId:number;
    serverId:number;
    loginTime:string;
    roleName:string;
    roleLevel:number;
    roleID:string;
    profession:number;
}

export class Login {
    public static ins = new Login();

    public canReconnect:boolean = true;
    public platformId:number = 0;
    public serverId:number = 0;
    //好像没有什么
    public userId:string = "";
    //OPEN-ID，账号ID。登录游服的accountID
    public userName:string = "";
    public password:string = "";
    public isChannelLogin:boolean = false;
    public channelLoginData:any = null;
    /** 渠道登录凭证（心蓝微信），密码登录为空 */
    public token:string = "";
    /** PHP 登录返回的角色 ID（int64 字符串），玩家数据接口 /game/data/* 按它区分玩家 */
    public roleId:string = "0";
    /** PHP 登录返回的会话 id：每次登录生成新值，/game/data/* 带上它，旧设备的 sid 失效（后登录者胜出） */
    public sid:string = "";

    public host:string = "";
    public port:number = 0;
    public sslPort:number = 0;
    public useWss:boolean = false;
    public verify:number = 0;

    public resVersion : number = 0;

    public defaultServerIds:number[] = [];
    public defaultServers:Map<number, ServerInfo> = new Map<number, ServerInfo>;

    public allServerIds:number[] = [];
    public allServers:Map<number, ServerInfo> = new Map<number, ServerInfo>;

    public myServerIds:number[] = [];
    public myServers:Map<number, LoginUserInfo> = new Map<number, LoginUserInfo>;

    //显示登陆界面或创建界面
    //public bLogin : boolean = false;
    public bLogin : boolean = true; // 先强制显示登录界面 gamelogin里面也有一处强制设置

    private pvTime:Map<string, number> = new Map<string, number>();

    /**
     * 获取登陆历史（弹珠分支不选服，登录流程不再调用，保留接口）
     * @param plat 平台ID
     * @param userName 用户名
     * @param successHandler
     * @param errorHandler
     */
    public getLoginHistory(plat:number, userName:string, successHandler: Laya.Handler, errorHandler: Laya.Handler) : void {
        const api = "/game/server/history";
        const param = {platformId:plat, userName:userName};
        HttpPost.ins.request(api, param, successHandler, errorHandler, true);
    }

    /**
     * 获取游戏初始化信息（资源地址、资源版本、平台ID等）
     * @param successHandler 
     * @param errorHandler 
     */
    public getGameInit(successHandler: Laya.Handler, errorHandler: Laya.Handler) : void {
        const api = "/game/init";
        const config = LoginConfig.config;
        const packageName = String(config?.packageName || config?.appID || "");
        const packageType = String(config?.runPlatform || "");
        const version = String(config?.version || "");
        const time = Math.floor(Date.now() / 1000);
        const param: any = {
            packageName: packageName,
            packageType: packageType,
            version: version,
            time: time,
        };
        HttpPost.ins.request(api, param, successHandler, errorHandler, true);
    }

    /**
     * 登陆到指定服务器。返回游戏服务器地址，端口等
     * @param plat 平台
     * @param serverID 服务器id
     * @param username 角色名
     * @param successHandler 
     * @param errorHandler 
     */
    public loginToServer(plat:number, serverID:number, username:string, password:string, successHandler: Laya.Handler, errorHandler: Laya.Handler) : void {
        const api = "/game/server/login";
        // gameId / time 参与签名（HttpPost 自动加 sign）：PHP 用 gameId 区分游戏，time 超时会返回"时间错误"
        const param:any = {
            gameId: String(GameConfig.gameId),
            platformId: plat,
            serverId: serverID,
            userName: username,
            password: password || "",
            time: Math.floor(Date.now() / 1000),
        };
        // 心蓝微信登录额外带 token
        if (this.token) {
            param.token = this.token;
        }
        if (this.channelLoginData) {
            param.sdk = JSON.stringify(this.channelLoginData);
        }
        // PHP 网关只接受 JSON body，表单格式会返回 400
        HttpPost.ins.request(api, param, successHandler, errorHandler, true);
    }

    public reportLogin(roleId:number, roleName:string, level:number, fight:number, prof:number) : void {
        const api = "/game/report/login";
        const param = {platformId:this.platformId, serverId:this.serverId, userName:this.userName, roleId:roleId, roleName:roleName, level:level, fight:fight, prof:prof};
        HttpPost.ins.request(api, param, null, null);
    }

    /**
     * 
     * @param roleId 角色ID
     * @param evt 事件
     * @param url 
     */
    public reportPV(evt:string, time:number=0) : void {
        if (!GameConfig.enablePhpLogin) {
            return;
        }
        const api = "/game/report/login";
        const uniID = LoginConfig.config?.getUniID() || "";
        const extData = {time:time};
        const param = {platformId:this.platformId, serverId:this.serverId, userName:this.userName, onlyId:uniID, url:evt, data:extData};
        HttpPost.ins.request(api, param, null, null);
        // console.log(`LV::上报事件：${evt}，时间${time}`);
    }

    public reportPV2(evt:string) : void {
        if (!this.pvTime.has(evt)) {
            this.pvTime.set(evt, Date.now());
            return;
        }
        const time = Date.now() - this.pvTime.get(evt);
        this.reportPV(evt, time);
        this.pvTime.delete(evt);
    }

    /**
     * 检查关键词
     * 
     * @param evt 关键词
     * @param successHandler 是否包含关键词
     * @param errorHandler 错误处理
     */
    public checkWord(evt:string, successHandler: Laya.Handler) : void {
        const api = "/game/words/check";
        const param = {word:evt};
        const handler = Laya.Handler.create(this, (msg:string, data:any) => {
            successHandler.runWith([!data.result, msg]);
        }, [evt]);
        HttpPost.ins.request(api, param, handler, null);
    }

    /**
     * 发送兑换码
     * @param roleId 角色 id
     * @param roleName 角色名
     * @param cdkey 兑换码
     * @param successHandler 
     * @param errorHandler 
     */
    public checkExchangeCode(roleId:number, roleName:string, cdkey: string, successHandler: Laya.Handler) {
        const api = "/game/cdkey/send";
        const param = {platformId:this.platformId, serverId:this.serverId, userName:this.userName, roleId:roleId, roleName:roleName, cdkey:cdkey};
        HttpPost.ins.request(api, param, successHandler, null);
    }

    /**
     * 直购
     * @param roleId 角色 id
     * @param roleName 角色名
     * @param directpurchaseId 充值商品 id
     * @param successHandler 成功回调
     * @param errorHandler 错误回调
     */
    public recharge(roleId:number, roleName:string, directpurchaseId:string, successHandler: Laya.Handler, errorHandler: Laya.Handler) {
        const api = "/weixin/user/buy";
        // 根据平台设置不同的 platform 值
        let platform: string = "Web";
        if (AppHelper.isMiniGame()) {
            platform = "Mini";
        } else if (Laya.Browser.onAndroid) {
            platform = "Android";
        } else if (Laya.Browser.onIOS) {
            platform = "IOS";
        } else if (Laya.Browser.onWeiXin) {
            platform = "WeiXin";
        }
        const param = {platformId:this.platformId, serverId:this.serverId, userName:this.userName, roleName:roleName, roleId:roleId, productId:directpurchaseId, env:"develop", platform:platform};
        HttpPost.ins.request(api, param, successHandler, errorHandler);
    }
}
