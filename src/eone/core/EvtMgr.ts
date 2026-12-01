import { EvtModule } from "./EvtModule";
import { ObjectPool } from "./ObjectPool";
import { POOL_TYPES, PoolMgr } from "./PoolMgr";

export class EvtMgr 
{
    private static _instance: EvtMgr;

    public static get ins(): EvtMgr 
    {
        if (!EvtMgr._instance) 
        {
            EvtMgr._instance = new EvtMgr();
        }
        return EvtMgr._instance;
    }
    
    private constructor()
    {
        this._byMessage = new Map<string, Array<Item>>();
        this.handlerTemp = new Map<string, Array<Item>>();
        this.executingMessage = new Map<string, number>();
    }

    public hasListen(m:EvtModule, msg:number, caller: any, listener: Function): boolean
    {
        let key = `${m}-${msg}`;
        return this._hasListen(key, caller, listener);
    }

    /**是否存在监听 */
    private _hasListen(msg: string, caller: any, listener: Function): boolean
    {
        let ar = this._byMessage.get(msg) || this.handlerTemp.get(msg);
        if (!ar) return false;
        let item: Item;
        for (let index = 0, len = ar.length; index < len; index++)
        {
            item = ar[index];
            if (item.caller == caller && item.listener == listener) return true;
        }
        return false;
    }

    listen(m:EvtModule, msg:number, caller: any, listener: Function, times: number = 0): void
    {
        let key = `${m}-${msg}`;
        this._listen(key, caller, listener, times);
    }

    /**
     * 监听消息
     **/
    private _listen(msg: string, caller: any, listener: Function, times: number = 0): void
    {
        if (this._hasListen(msg, caller, listener)) return;

        var item : Item = Item.request();
        item.message = msg;
        item.caller = caller;
        item.listener = listener;
        item.times = times;
        item.trigger = 0;
        item.isCancel = false;

        let FItems = this.findEvtItem(msg);
        FItems.push(item);
    }

    cancel(m:EvtModule, msg:number, caller: any, listener: Function): boolean
    {
        let key = `${m}-${msg}`;
        return this._cancel(key, caller, listener);
    }


    /**
     * 取消监听
     **/
    private _cancel(msg: string, caller: any, listener: Function): boolean
    {
        var listeners: Array<Item> = this._byMessage.get(msg);
        var item: Item;
        var deleted: boolean = false;

        if (!listeners || listeners.length <= 0)
        {
            return false;
        }

        for (var i: number = listeners.length - 1; i >= 0; i--)
        {
            item = listeners[i];
            if (item && (!caller || caller == item.caller) && (!listener || item.listener == listener))
            {
                if (this.executingMessage.has(msg))
                {
                    item.isCancel = true;
                    continue;
                }
                else
                {
                    listeners.splice(i, 1);
                    item.release();
                }
                deleted = true;
            }
        }
        if (!deleted)
        {
            listeners = this.handlerTemp.get(msg);
            if (listeners)
            {
                for (item of listeners)
                {
                    if (item && (!caller || caller == item.caller) && (!listener || item.listener == listener))
                    {
                        listeners.splice(i, 1);
                        item.release();
                        deleted = true;
                    }
                }
            }
        }
        else
        {
            if (listeners.length == 0)
            {
                this._byMessage.delete(msg);
            }
        }

        return deleted;
    }

    dispatch(m:EvtModule, msg:number, ... params: any[]): any
    {
        let key = `${m}-${msg}`;
        return this._dispatch(key, ... params);
    }

    /**
     * 广播消息
     **/
    private _dispatch(msg: string, ... params: any[]): any
    {
        var listeners: Array<Item> = this._byMessage.get(msg);
        
        if (!listeners)
        {
            return null;
        }

        var item: Item;
        var result: any;

        let exeCount = this.executingMessage.get(msg) || 0;
        exeCount++;
        this.executingMessage.set(msg, exeCount);

        this.waitCancel.length = 0;
        for (let i=0; i < listeners.length; i++)
        {
            item = listeners[i];
            //本次消息执行前，监听已经被取消了
            if (item && item.isCancel)
            {
                this.waitCancel.push(item);
                continue;
            }
            if (item == null || item.listener == null)
            {
                continue;
            }
            result = item.listener.call(item.caller, ... params);
            item.trigger++;
            if (item.times != 0 && item.trigger >= item.times)
            {
                this.waitCancel.push(item);
            }
            //单个函数执行后，如果在该函数中取消了监听，加到待取消列表中。不然会多保留一次
            if (item.isCancel)
            {
                this.waitCancel.push(item);
            }
        }

        for (item of this.waitCancel)
        {
            const idx = listeners.indexOf(item);
            if (idx === -1)
            {
                continue;
            }
            listeners.splice(idx, 1);
            item.release();
        }

        if (listeners.length == 0)
        {
            this._byMessage.delete(msg);
        }

        exeCount = this.executingMessage.get(msg) || 0;
	    exeCount--;
        if (exeCount <= 0)
        {
            this.executingMessage.delete(msg);
        }
        else
        {
            this.executingMessage.set(msg, exeCount);
        }

        if (this.executingMessage.size == 0)
        {
            for (let [key, value] of this.handlerTemp)
            {
                let FItems = this.findEvtItem(key);
                for (let VV of value)
                {
                    FItems.push(VV);
                }
            }
            this.handlerTemp.clear();
        }
        return result;
    }

    dispatchAndClear(m:EvtModule, msg:number, ... params: any[]): any
    {
        let key = `${m}-${msg}`;
        return this._dispatchAndClear(key, ... params);
    }

    private _dispatchAndClear(...params: any[]): any
    {
        var msg: string = params[0];
        var listeners: Array<Item> = this._byMessage.get(msg);

        if (listeners == null || listeners.length == 0) return;

        this._dispatch(msg, ...params);

        var items: Array<Item> = listeners.splice(0, listeners.length);
        listeners.length = 0;
        var item: Item;
        while (items.length)
        {
            item = items.shift();
            item.listener = null;
            item.release();
        }

        this._cancel(msg, null, null);
    }

    private findEvtItem(msg : string) : Array<Item>
    {
        let items : Array<Item> = null;
        if (this.executingMessage.has(msg))
        {
            items = this.handlerTemp.get(msg);
            if (items == null)
            {
                items = new Array<Item>();
                this.handlerTemp.set(msg, items);
            }
        }
        else
        {
            items = this._byMessage.get(msg);
            if (items == null)
            {
                items = new Array<Item>();
                this._byMessage.set(msg, items);
            }
        }
        return items;
    }

    private _byMessage: Map<string, Array<Item>>;
    private handlerTemp: Map<string, Array<Item>>;
    private executingMessage : Map<string, number>;
    private waitCancel:any[] = [];
}

class Item
{
    public static POOL_NAME: string = "EvtMgr_Item";
    message: string;
    caller: any;
    listener: Function;
    times: number;
    trigger: number;
    isCancel: boolean;
    cacheStatus: number = 0;

    public static _counter: number = 0;

    public static request(): Item {
        return PoolMgr.poolRequest(Item.POOL_NAME);
    }

    constructor() {
        Item._counter++;
    }

    public release(): void {
        this.reset();
        PoolMgr.poolRelease(Item.POOL_NAME, this);
    }

    reset(): void
    {
        this.message = null;
        this.caller = null;
        this.listener = null;
        this.times = 0;
        this.trigger = 0;
        this.isCancel = false;
    }

    destroy(): void
    {
        this.reset();
    }
}

PoolMgr.register(Item.POOL_NAME, new ObjectPool<Item>(Item, 100, 1000, 10));