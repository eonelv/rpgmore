import { ObjectPool } from "./ObjectPool";
import { PoolMgr } from "./PoolMgr";

/**
 * 时间管理器
 * 用于管理定时器,支持跳帧执行
 */
export class TimerMgr 
{
    private static _instance: TimerMgr;

    public static get ins(): TimerMgr 
    {
        if (!TimerMgr._instance) 
        {
            TimerMgr._instance = new TimerMgr();
        }
        return TimerMgr._instance;
    }
    
    private constructor()
    {
        this._timers = new Map<number, Map<number, TimerItem[]>>();
        this._timerById = new Map<number, TimerItem>();
        this._currentFrameTime = Laya.timer.currTimer;
        this._lastFrameTime = 0;
        this._nextCallerId = 1;
        this._nextTimerId = 1;
        this._nextHandlerId = 1;
        this._isExecuting = false;
        this._waitCancel = [];
        this._pendingAdd = [];
        
        // 每帧执行更新
        Laya.timer.frameLoop(1, this, this.onUpdate);
    }

    /**
     * 获取当前帧时间(毫秒)
     */
    public get currentFrameTime(): number
    {
        return this._currentFrameTime;
    }

    /**
     * 添加单次定时器
     * @param delay 延迟时间(毫秒)
     * @param caller 调用者
     * @param callback 回调函数
     * @param args 传递给回调函数的参数
     * @returns 定时器唯一ID
     */
    public once(delay: number, caller: any, callback: Function, args?: any[]): number
    {
        return this.addTimer(delay, caller, callback, 1, false, args);
    }

    /**
     * 添加循环定时器
     * @param delay 延迟时间(毫秒)
     * @param caller 调用者
     * @param callback 回调函数
     * @param args 传递给回调函数的参数
     * @param repeatCount 重复次数,0表示无限重复,默认0
     * @param allowSkipFrame 是否允许跳帧补偿执行,默认false
     * @returns 定时器唯一ID
     */
    public loop(delay: number, caller: any, callback: Function, args?: any[], repeatCount: number = 0, allowSkipFrame: boolean = false): number
    {
        return this.addTimer(delay, caller, callback, repeatCount, allowSkipFrame, args);
    }

    /**
     * 添加定时器(私有方法)
     * @param delay 延迟时间(毫秒)
     * @param caller 调用者
     * @param callback 回调函数
     * @param repeatCount 重复次数,0表示无限重复
     * @param allowSkipFrame 是否允许跳帧补偿执行
     * @param args 传递给回调函数的参数
     * @returns 定时器唯一ID
     */
    private addTimer(delay: number, caller: any, callback: Function, repeatCount: number = 0, allowSkipFrame: boolean = false, args?: any[]): number
    {
        let callerID = 0;
        if (caller)
        {
            callerID = caller.$_GTID || (caller.$_GTID = this._nextCallerId++);
        }
        else
        {
            callerID = this._nextCallerId++;
        }
        const handlerId = (callback as any).$_GHID || ((callback as any).$_GHID = this._nextHandlerId++);

        const item = TimerItem.request();
        item.id = this._nextTimerId++;
        item.callerId = callerID;
        item.handlerId = handlerId;
        item.delay = delay;
        item.caller = caller;
        item.callback = callback;
        item.repeatCount = repeatCount;
        item.allowSkipFrame = allowSkipFrame;
        item.args = args;
        item.executeCount = 0;
        item.startTime = this._currentFrameTime;
        item.isCancel = false;

        this._timerById.set(item.id, item);
        if (this._isExecuting)
        {
            this._pendingAdd.push(item);
        }
        else
        {
            this.addTimerToAll(item);
        }
        
        return item.id;
    }

    private addTimerToAll(item: TimerItem): void
    {
        let callerTimers : Map<number, TimerItem[]> = this._timers.get(item.callerId);
        if (!callerTimers)
        {
            callerTimers = new Map<number, TimerItem[]>();
            this._timers.set(item.callerId, callerTimers);
        }

        let handlerTimers : TimerItem[] = callerTimers.get(item.handlerId);
        if (!handlerTimers)
        {
            handlerTimers = [];
            callerTimers.set(item.handlerId, handlerTimers);
        }
        handlerTimers.push(item);
    }

    private markPendingTimers(callerId?: number, handlerId?: number): number
    {
        let clearCount = 0;
        for (const item of this._pendingAdd)
        {
            if (callerId !== undefined && item.callerId !== callerId)
            {
                continue;
            }
            if (handlerId !== undefined && item.handlerId !== handlerId)
            {
                continue;
            }
            if (item.isCancel)
            {
                continue;
            }
            item.isCancel = true;
            clearCount++;
        }
        return clearCount;
    }

    private flushPendingAdds(): void
    {
        if (this._pendingAdd.length === 0)
        {
            return;
        }
        for (const item of this._pendingAdd)
        {
            if (item.isCancel)
            {
                this._timerById.delete(item.id);
                item.release();
                continue;
            }
            this.addTimerToAll(item);
        }
        this._pendingAdd.length = 0;
    }

    public clearSingle(timerID:number): void
    {
        const timerItem = this._timerById.get(timerID);
        if (!timerItem)
        {
            return;
        }
        if (this._isExecuting)
        {
            timerItem.isCancel = true;
            return;
        }
        else
        {
            this._clearItem(timerItem);
            timerItem.release();
        }
    }

    /**
     * 清除定时器
     * @param timerId 定时器ID
     * @returns 是否成功清除
     */
    public clearTimer(timerId: number | any, callback: Function): boolean
    {
        let tTimerID : number;
        if (timerId && typeof timerId === 'number')
        {
            tTimerID = timerId;
        }
        else
        {
            if (!timerId || !timerId.$_GTID)
            {
                return false;
            }
            tTimerID = timerId.$_GTID;
        }
        const tHandlerID : number = (callback as any).$_GHID;
        if (!tHandlerID)
        {
            return false;
        }
        let clearCount = this.markPendingTimers(tTimerID, tHandlerID);
        const itemMap : Map<number, TimerItem[]> = this._timers.get(tTimerID  );
        if (!itemMap)
        {
            return clearCount > 0;
        }
        const items : TimerItem[] = itemMap.get(tHandlerID);
        if (!items)
        {
            return clearCount > 0;
        }
        const waitClearItems : TimerItem[] = [];
        for (const item of items)
        {
            // 如果正在执行定时器回调,标记为取消,稍后删除
            if (this._isExecuting)
            {
                if (!item.isCancel)
                {
                    item.isCancel = true;
                    clearCount++;
                }
            }
            else 
            {
                waitClearItems.push(item);
            }
        }
        for (const item of waitClearItems)
        {
            clearCount++;
            this._timerById.delete(item.id);
            items.splice(items.indexOf(item), 1);
            item.release();
        }
        if (items.length === 0)
        {
            itemMap.delete(tHandlerID);
        }
        if (itemMap.size === 0)
        {
            this._timers.delete(tTimerID);
        }
        return clearCount > 0;
    }

    private _clearItem(item: TimerItem): void
    {
        if (!item) 
        {
            return;
        }
        if (!item.callerId)
        {
            return;
        }
        if (!item.id)
        {
            return;
        }
        this._timerById.delete(item.id);
        let tTimerID : number = item.callerId;
        let tHandlerID : number = item.handlerId;
        const itemMap : Map<number, TimerItem[]> = this._timers.get(tTimerID);
        if (!itemMap)
        {
            return;
        }
        const items : TimerItem[] = itemMap.get(tHandlerID);
        if (!items)
        {
            return;
        }
        items.splice(items.indexOf(item), 1);
        if (items.length === 0)
        {
            itemMap.delete(tHandlerID);
        }
        if (itemMap.size === 0)
        {
            this._timers.delete(tTimerID);
        }
    }

    /**
     * 清除指定caller的所有定时器
     * @param caller 调用者
     * @returns 清除的定时器数量
     */
    public clearAll(caller: number | any): number
    {
        if (!caller)
        {
            return 0;
        }

        let tTimerID : number;
        if (caller && typeof caller === 'number')
        {
            tTimerID = caller;
        }
        else
        {
            tTimerID = caller.$_GTID;
        }
        if (!tTimerID)
        {
            return 0;
        }
        let clearCount = this.markPendingTimers(tTimerID);
        const itemMap : Map<number, TimerItem[]> = this._timers.get(tTimerID);
        if (!itemMap)
        {
            return clearCount;
        }
        for (const [handlerId, items] of itemMap)
        {
            for (const item of items)
            {
                if (this._isExecuting)
                {
                    if (!item.isCancel)
                    {
                        item.isCancel = true;
                        clearCount++;
                    }
                }
                else
                {
                    clearCount++;
                    this._timerById.delete(item.id);
                    item.release();
                }
            }
        }

        if (this._isExecuting)
        {
            return clearCount;
        }

        itemMap.clear();
        this._timers.delete(tTimerID);
        return clearCount;
    }

    /**
     * 清除所有定时器
     */
    public clearAllTimers(): void
    {
        for (const [timerId, itemMap] of this._timers)
        {
            this.clearAll(timerId);
        }
        this.markPendingTimers();

        if (this._isExecuting)
        {
            return;
        }

        this._timers.clear();
        this._timerById.clear();
    }

    /**
     * 每帧更新
     */
    private onUpdate(): void
    {
        this._currentFrameTime = Laya.timer.currTimer;
        
        // 第一次调用,初始化上一帧时间
        if (this._lastFrameTime === 0)
        {
            this._lastFrameTime = this._currentFrameTime;
            return;
        }

        this._isExecuting = true;
        this._waitCancel.length = 0;

        for (const [timerId, itemMap] of this._timers)
        {
            for (const [handlerId, items] of itemMap)
            {
                for (const item of items)
                {
                    // 已经被标记为取消
                    if (item.isCancel)
                    {
                        this._waitCancel.push(item);
                        continue;
                    }

                    // 计算经过的时间
                    const elapsedTime = this._currentFrameTime - item.startTime;
                    
                    // 检查是否到达执行时间
                    if (elapsedTime >= item.delay)
                    {
                        // 计算跳帧次数(应该执行的次数)
                        let executeCount = 1;
                        if (item.allowSkipFrame && item.delay > 0)
                        {
                            // 计算应该执行的次数
                            executeCount = Math.floor(elapsedTime / item.delay);
                        }

                        // 执行回调
                        for (let i = 0; i < executeCount; i++)
                        {
                            // 检查是否在回调中被取消
                            if (item.isCancel)
                            {
                                break;
                            }

                            try
                            {
                                if (item.args && item.args.length > 0)
                                {
                                    item.callback.call(item.caller, ...item.args);
                                }
                                else
                                {
                                    item.callback.call(item.caller);
                                }
                            }
                            catch (e)
                            {
                                console.error(`TimerMgr执行定时器回调出错, timerId=${timerId}:`, e);
                            }

                            item.executeCount++;

                            // 检查是否达到重复次数限制(repeatCount > 0表示有限次数)
                            if (item.repeatCount > 0 && item.executeCount >= item.repeatCount)
                            {
                                item.isCancel = true;
                                break;
                            }
                        }

                        // 如果未取消,更新开始时间
                        if (!item.isCancel)
                        {
                            // 重置开始时间,减去余数保持精度
                            const remainder = elapsedTime % item.delay;
                            item.startTime = this._currentFrameTime - remainder;
                        }

                        // 如果在回调中被取消,添加到待删除列表
                        if (item.isCancel)
                        {
                            this._waitCancel.push(item);
                        }
                    }
                }
            }
        }

        // 清理被取消的定时器
        for (const item of this._waitCancel)
        {
            this._clearItem(item);
            item.release();
        }
        this.flushPendingAdds();

        this._isExecuting = false;
        this._lastFrameTime = this._currentFrameTime;
    }

    /**
     * 获取定时器数量
     */
    public get timerCount(): number
    {
        return this._timers.size;
    }

    /**
     * 检查定时器是否存在
     */
    public hasTimer(timerId: number): boolean
    {
        return this._timers.has(timerId);
    }

    private _timerById: Map<number, TimerItem>;
    private _timers: Map<number, Map<number, TimerItem[]>>;
    private _currentFrameTime: number;
    private _lastFrameTime: number;
    private _nextTimerId: number;
    private _nextCallerId: number;
    private _nextHandlerId: number;
    private _isExecuting: boolean;
    private _waitCancel: TimerItem[];
    private _pendingAdd: TimerItem[];
}

/**
 * 定时器项
 */
class TimerItem
{
    public static POOL_NAME: string = "TimerMgr_TimerItem";
    
    id: number;
    callerId: number;
    handlerId: number;
    delay: number;
    caller: any;
    callback: Function;
    repeatCount: number;
    allowSkipFrame: boolean;
    args: any[];
    executeCount: number;
    startTime: number;
    isCancel: boolean;

    public static _counter: number = 0;

    public static request(): TimerItem 
    {
        return PoolMgr.poolRequest(TimerItem.POOL_NAME);
    }

    constructor() 
    {
        TimerItem._counter++;
    }

    public release(): void 
    {
        this.reset();
        PoolMgr.poolRelease(TimerItem.POOL_NAME, this);
    }

    reset(): void
    {
        this.id = 0;
        this.callerId = 0;
        this.handlerId = 0;
        this.delay = 0;
        this.caller = null;
        this.callback = null;
        this.repeatCount = 0;
        this.allowSkipFrame = false;
        this.args = null;
        this.executeCount = 0;
        this.startTime = 0;
        this.isCancel = false;
    }

    destroy(): void
    {
        this.reset();
    }
}

PoolMgr.register(TimerItem.POOL_NAME, new ObjectPool<TimerItem>(TimerItem, 50, 500, 10));
