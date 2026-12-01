import { LoginConfig } from "./ILoginConfig";
import { HashUtils } from "../utils/HashUtils";
import { StartupTrace } from "../utils/StartupTrace";
import { GameConfig } from "../../game/GameConfig";

export class HttpPost {
    private static _ins : HttpPost = new HttpPost();
    private _phpSignKey: string = "94FD69A67015C2E0DABCD7E1E5C1EAD8";

    public static get ins() : HttpPost {
        return HttpPost._ins;
    }

    /**
     * PHP 网关（api.w.92k.xin）只接受 JSON body，表单格式会返回 400，所以 jsonBody 默认 true。
     * @param signExclude 不参与签名的字段（例如 /game/data/* 的 data、key）
     */
    public request(url:string, params : any, successHandler:Laya.Handler, errorHandler:Laya.Handler, jsonBody:boolean = true, logRequest:boolean = true, signExclude:string[] = null) {
        // 本地模式不发任何 PHP 请求（登录、上报、错误日志都在这里统一拦截）
        if (!GameConfig.enablePhpLogin) {
            return;
        }
        const requestPath = url;
        const shouldTrace = logRequest && requestPath.indexOf("/game/report/") < 0;
        const traceStart = shouldTrace ? StartupTrace.mark("HttpPost.request.begin", `path=${requestPath} json=${jsonBody ? 1 : 0}`) : 0;
        this.addPhpSign(params, signExclude);
        const request = new Laya.HttpRequest();
        request.once(Laya.Event.COMPLETE, this, (res : any)=> {
            if (shouldTrace) {
                StartupTrace.end("HttpPost.request.complete", traceStart, `path=${requestPath}`);
            }
            successHandler?.runWith(res);
        }
        );
        request.once(Laya.Event.ERROR, this, (err : Event) => {
            if (shouldTrace) {
                StartupTrace.end("HttpPost.request.error", traceStart, `path=${requestPath} err=${err}`);
            }
            // console.log("URL=:",url, "请求参数:", JSON.stringify(params), "错误:", err);
            errorHandler?.runWith(err);
        }
        );

        let host = LoginConfig.configURL;
        url = `${host}${url}`;
        if (logRequest) {
           // console.log("LV:Login:URL=:", url, "请求参数:", JSON.stringify(this.getLogParams(params)));
        }
        if (jsonBody) {
            request.send(url, JSON.stringify(params), "post", "json", ["Content-Type", "application/json"]);
            return;
        }

        request.send(url, params, "post", "json");
    }

    private addPhpSign(params: any, signExclude: string[]): void {
        if (!params || typeof params !== "object") {
            return;
        }

        params.sign = HashUtils.signSortedParams(params, this._phpSignKey, signExclude);
    }

    private getLogParams(params: any): any {
        if (!params || typeof params !== "object") {
            return params;
        }

        const logParams = {...params};
        if (Object.prototype.hasOwnProperty.call(logParams, "password")) {
            logParams.password = logParams.password ? "***" : "";
        }
        if (Object.prototype.hasOwnProperty.call(logParams, "sdkret")) {
            logParams.sdkret = logParams.sdkret ? "***" : "";
        }
        if (Object.prototype.hasOwnProperty.call(logParams, "token")) {
            logParams.token = logParams.token ? "***" : "";
        }
        return logParams;
    }
}
