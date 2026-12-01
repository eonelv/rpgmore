/**
 * LogicBase - 逻辑基类
 * 所有游戏逻辑类的基类，提供统一的生命周期管理
 */

import { RealtimeTimer } from "../../core/utils/RealtimeTimer";

export class LogicBase {
    protected _bReady: boolean = false;
    protected _bInitialized: boolean = false;
    protected _bLogicOK: boolean = false;
    protected _bRoleInfoOK: boolean = false;
    protected _bReconnectReady: boolean = false;

    /**
     * 类似构造函数，处理一些本地初始化的逻辑
     * 在 LogicMgr 注册后立即调用
     */
    public init?(): void;

    /**
     * 登录初始化
     * 例如登录时需要向服务器查询数据，在这里发送查询消息
     */
    protected initLogin?(): void;

    /**
     * 初始化完成回调
     * 整个游戏登录成功之后会有一个标记，之后会轮到 initReady 执行
     * 这里主要是初始化一些跟服务器消息无关的，减少登录时间
     */
    protected initReady?(): void;

    /**
     * 重连游戏服务器时调用
     */
    protected initReconnect?(): void;

    /**
     * 登录完成回调
     */
    public onLoginOK(): void {
        if (!this._bLogicOK) {
            this._bLogicOK = true;
            this.loginOK?.();
            return;
        }

        this.loginOKReconnect?.();
    }

    /**
     * 登录完成后的额外处理
     */
    public onAfterLoginOK(): void {
        this.afterLoginOK?.();
    }

    /**
     * 用户信息初始化
     */
    public onRoleInfo(): void {
        if (!this._bRoleInfoOK) {
            this.initLogin?.();
            this._bRoleInfoOK = true;
            RealtimeTimer.once(50, this, () => {
                this.initReady?.();
            });
            return;
        }

        this.initReconnect?.();
        this._bReconnectReady = true;
    }

    /**
     * 服务器日期变化（跨天）
     * @param daysCrossed 已开服天数
     */
    public onDayChange?(daysCrossed: number): void;

    /**
     * 登出游戏时调用，清理数据缓存
     */
    public onLogout?(): void;

    /**
     * 登录完成后的逻辑钩子
     */
    protected loginOK?(): void;

    /**
     * 重连登录完成后的逻辑钩子
     */
    protected loginOKReconnect?(): void;

    /**
     * 登录完成后额外处理钩子
     */
    protected afterLoginOK?(): void;

    /**
     * 调试用奖励
     */
    public debugAward?(): void;

    /**
     * 是否已准备好
     */
    public get isReady(): boolean {
        return this._bReady;
    }

    /**
     * 设置为已准备
     */
    protected setReady(): void {
        this._bReady = true;
    }

    /**
     * 是否已初始化
     */
    public get isInitialized(): boolean {
        return this._bInitialized;
    }

    /**
     * 逻辑是否已完成登录
     */
    public get isLogicOK(): boolean {
        return this._bLogicOK;
    }

    /**
     * 设置为已初始化
     */
    protected setInitialized(): void {
        this._bInitialized = true;
    }

    /**
     * 重置状态
     */
    public reset(): void {
        this._bReady = false;
        this._bInitialized = false;
        this._bLogicOK = false;
        this._bRoleInfoOK = false;
        this._bReconnectReady = false;
    }

    public logout(): void {
        this._bLogicOK = false;
        this._bRoleInfoOK = false;
        this._bReconnectReady = false;
        this.onLogout?.();
    }

    /**
     * 获取模块名称（用于调试和日志）
     */
    public getModuleName(): string {
        return this.constructor.name;
    }
}
