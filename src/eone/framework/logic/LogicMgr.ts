/**
 * LogicMgr - 逻辑管理器
 * 统一管理所有游戏逻辑模块的生命周期
 * 本项目是单机游戏：没有服务器登录回包，读完存档进入游戏时由 Game 直接调用 onLoginOK。
 */

import { LogicBase } from "./LogicBase";
import { UILogic } from "../../game/module/UILogic";

export class LogicMgr {
    private static _ins: LogicMgr;
    private _logics: Set<LogicBase> = new Set<LogicBase>();
    private _isInitialized: boolean = false;
    private _isLoginOK: boolean = false;

    /**
     * 获取单例
     */
    public static get ins(): LogicMgr {
        if (!this._ins) {
            this._ins = new LogicMgr();
        }
        return this._ins;
    }

    /**
     * 注册逻辑模块
     * @param logic 逻辑模块
     */
    public register(logic: LogicBase): void {
        if (this._logics.has(logic)) {
            console.warn(`LogicMgr: 逻辑模块 ${logic.getModuleName()} 已经注册过了`);
            return;
        }

        this._logics.add(logic);

        // 如果已经初始化过了，立即初始化新注册的模块
        if (this._isInitialized && logic.init) {
            logic.init();
        }
    }

    /**
     * 取消注册逻辑模块
     * @param logic 逻辑模块
     */
    public unregister(logic: LogicBase): void {
        if (this._logics.has(logic)) {
            this._logics.delete(logic);
        }
    }

    /**
     * 初始化所有逻辑模块
     */
    public init(): void {
        if (this._isInitialized) {
            console.warn("LogicMgr: 已经初始化过了");
            return;
        }

        this.register(UILogic.ins);

        for (const logic of this._logics) {
            if (logic.init) {
                try {
                    logic.init();
                } catch (error) {
                    console.error(`LogicMgr: ${logic.getModuleName()} 初始化失败:`, error);
                }
            }
        }

        this._isInitialized = true;
    }

    /**
     * 本地登录完成（读取本地存档后进入游戏前调用）
     */
    public onLoginOK(): void {
        if (this._isLoginOK) {
            return;
        }
        this._isLoginOK = true;

        for (const logic of this._logics) {
            try {
                logic.onRoleInfo();
            } catch (error) {
                console.error(`LogicMgr: ${logic.getModuleName()} onRoleInfo 失败:`, error);
            }
        }

        for (const logic of this._logics) {
            try {
                logic.onLoginOK();
            } catch (error) {
                console.error(`LogicMgr: ${logic.getModuleName()} onLoginOK 失败:`, error);
            }
        }

        for (const logic of this._logics) {
            try {
                logic.onAfterLoginOK();
            } catch (error) {
                console.error(`LogicMgr: ${logic.getModuleName()} onAfterLoginOK 失败:`, error);
            }
        }
    }

    /**
     * 登出
     */
    public logout(): void {
        this._isLoginOK = false;
        for (const logic of this._logics) {
            try {
                logic.logout();
            } catch (error) {
                console.error(`LogicMgr: ${logic.getModuleName()} onLogout 失败:`, error);
            }
        }
    }

    /**
     * 检查所有逻辑模块是否都准备好了
     */
    public checkAllReady(): boolean {
        for (const logic of this._logics) {
            if (!logic.isReady) {
                return false;
            }
        }
        return true;
    }

    /**
     * 获取所有已注册的逻辑模块
     */
    public getLogics(): Set<LogicBase> {
        return this._logics;
    }

    /**
     * 获取逻辑模块数量
     */
    public get logicCount(): number {
        return this._logics.size;
    }

    /**
     * 是否已初始化
     */
    public get isInitialized(): boolean {
        return this._isInitialized;
    }

    /**
     * 重置（用于测试或重新加载）
     */
    public reset(): void {
        this._isLoginOK = false;
        for (const logic of this._logics) {
            logic.reset();
        }
        this._isInitialized = false;
    }
}
