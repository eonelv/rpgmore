import { ObjectPool } from "./ObjectPool";
import { PoolMgr } from "./PoolMgr";
import { Object3DUtils } from "./utils/Object3DUtils";
import BatchProgress = Laya.BatchProgress;

const { regClass, property } = Laya;

export type ProgressCallback = (progress: number) => void;
export type CompleteCallback = (rurl:string, data: any) => void;

export class CacheMgr {
    //清理缓存时间
    //这里为了测试设置为1分钟，正式环境应该设置为5分钟
    private static CLEAR_TIME : number = 1 * 60 * 1000;
    private static _ins: CacheMgr = null;
    private _cache: Map<string, PrefabImplCacheItem> = new Map<string, PrefabImplCacheItem>();

    public static get ins(): CacheMgr {
        if (CacheMgr._ins == null) {
            CacheMgr._ins = new CacheMgr();
        }
        return CacheMgr._ins;
    }
    
    constructor() {
        Laya.timer.loop(1000, this, this.checkCache);
    }

    private checkCache()
    {
        let now = Date.now();
        for (const [key, value] of this._cache)
        {
            if (now - value.time > CacheMgr.CLEAR_TIME)
            {
                this.clear(key);
            }
        }
    }

    private _getPool(key: string): ObjectPool<any> {
        let item = this._cache.get(key)
        let pool = null;
        if (!item) {
            item = PrefabImplCacheItem.request();
            pool = new ObjectPool<any>(null, 50, 50, 10);
            item.data = pool;
            this._cache.set(key, item);
        }
        pool = item.data;
        item.time = Date.now();
        return pool;
    }

    public release(key: string, value: Laya.Sprite3D): void {
        if (!value) {
            return;
        }
        const comps = Object3DUtils.getComponents(value, Laya.TrailRenderer, null);
        for (let i = 0; i < comps.length; i++) {
            const comp = comps[i];
            (comp as Laya.TrailRenderer).clear();
        }
        value.removeSelf();

        //回收所有在对象池中的Component和Sprite3D
        const test = false;
        if (test) {
            const effectMaterials = Object3DUtils.getAllMaterials(value, null);
            for (let i = 0; i < effectMaterials.length; i++) {
                const mat = effectMaterials[i];
                mat.destroy();
            }
            Object3DUtils.removeAndDestoryRender(value);
            return;
        }
        const pool = this._getPool(key);
        pool.release(value);
    }

    public request(key: string): any {
        const pool = this._getPool(key);
        let result = pool.request();
        if (!result) {
            const prefab = PrefabImplCache.getCache(key);
            if (!prefab) {
                return null;
            }
            result = prefab.create();
            Object3DUtils.cloneAllMaterials(result);
        }
        return result;
    }

    public clear(key: string): void {
        const item = this._cache.get(key);
        if (!item) {
            return;
        }
        let value = null;
        const pool = item.data;
        let count = 0;
        let bDeleteComplete = false;
        do {
            value = pool.request();
            if (!value) {
                bDeleteComplete = true;
                break;
            }
            
            count++;
            const effectMaterials = Object3DUtils.getAllMaterials(value, null);
            for (let i = 0; i < effectMaterials.length; i++) {
                const mat = effectMaterials[i];
                mat.destroy();
            }
            Object3DUtils.removeAndDestoryRender(value);

            //一次只释放两个
            if (count >= 2) {
                break;
            }
        } while (true);
        if (bDeleteComplete) {
            this._cache.delete(key);
            // console.log("LV::CacheMgr::clear key:", key);
        }
    }
}

class PrefabImplCacheItem
{
    public static POOL_NAME = "PrefabImplCacheItem";
    public static _counter: number = 0;

    public static request(): PrefabImplCacheItem {
        return PoolMgr.poolRequest(PrefabImplCacheItem.POOL_NAME) as PrefabImplCacheItem;
    }

    constructor() {
        PrefabImplCacheItem._counter++;
    }

    public release(): void {
        this.reset();
        PoolMgr.poolRelease(PrefabImplCacheItem.POOL_NAME, this);
    }

    public reset(): void {
        this.data = null;
        this.time = 0;
    }
    time : number;
    data : any;
}
PoolMgr.register(PrefabImplCacheItem.POOL_NAME, new ObjectPool<PrefabImplCacheItem>(PrefabImplCacheItem, 200, 1000, 10));

export class PrefabImplCache
{
    private static CLEAR_TIME : number = 5 * 60  * 1000;
    private static cache = new Map<string, PrefabImplCacheItem>();

    public static getCache(url:string):any
    {
        let item = PrefabImplCache.cache.get(url);
        if (!item)
        {
            return null;
        }
        item.time = Date.now();
        return item.data;
    }

    public static addCache(url:string, data:any)
    {
        if (data == null)
        {
            return;
        }
        if (!(data instanceof Laya.PrefabImpl))
        {
            return;
        }
        let item = PrefabImplCache.cache.get(url);
        if (!item)
        {
            let deps = (data as Laya.PrefabImpl).deps;
            const AnimatorController = (Laya as any).AnimatorController;
            if (typeof AnimatorController === "function")
            {
                for (const dep of deps)
                {
                    if (!(dep instanceof AnimatorController))
                    {
                        continue;
                    }
                    let layers = ((dep as any).data as Laya.TypeAnimatorControllerData).controllerLayers;
                    for (const layer of layers)
                    {
                        for (const state of layer.states)
                        {
                            const clip = state.clip;
                            if (clip)
                            {
                                (clip as any)._addReference();
                            }
                        }
                    }
                }
            }
            data._addReference();
            item = PrefabImplCacheItem.request();
            item.data = data;
        }
       
        item.time = Date.now();
        PrefabImplCache.cache.set(url, item);
    }

    public static clearRes(url : string)
    {
        let item = PrefabImplCache.cache.get(url);
        if (item)
        {
            let deps = (item.data as Laya.PrefabImpl).deps;
            const AnimatorController = (Laya as any).AnimatorController;
            if (typeof AnimatorController === "function")
            {
                for (const dep of deps)
                {
                    if (!(dep instanceof AnimatorController))
                    {
                        continue;
                    }
                    let layers = ((dep as any).data as Laya.TypeAnimatorControllerData).controllerLayers;
                    for (const layer of layers)
                    {
                        for (const state of layer.states)
                        {
                            const clip = state.clip;
                            if (clip)
                            {
                                (clip as any)._removeReference();
                            }
                        }
                    }
                }
            }
            item.data._removeReference();
            item.release();
            PrefabImplCache.cache.delete(url);
        }
    }

    public static checkCache()
    {
        let now = Date.now();
        let count = 0;
        for (const [key, value] of PrefabImplCache.cache)
        {
            if (now - value.time > PrefabImplCache.CLEAR_TIME)
            {
                PrefabImplCache.clearRes(key);
                count++;
                if (count >= 2) {
                    break;
                }
            }
        }
    }
}

class LoadTask
{
    private static taskPool : Array<LoadTask> = new Array<LoadTask>();

    // 是否限制对象数量
    public static request() : LoadTask
    {
        return LoadTask.taskPool.pop() || new LoadTask();
    }

    // 对象池满了不在push
    public static release(task : LoadTask)
    {
        LoadTask.taskPool.push(task);
    }

    _rurl : any;          //原始资源地址
    url : string;           //请求地址
    type : string;          //请求类型
    state : number;         //加载状态
    errorCount : number;    //错误次数
    byteLoaded : number;    //已加载字节数
    byteTotal : number;     //总字节数
    relTask : Array<LoadTask>;//关联任务
    session : LoadSession;  //关联组
    next : LoadTask = null;        //下一个任务
    progressHandler : ProgressCallback;      //回调函数
    completeHandler : CompleteCallback;      //回调函数

    private constructor()
    {
        this._rurl = "";
        this.url = "";
        this.type = "";
        this.state = 0;
        this.errorCount = 0;
        this.byteLoaded = 0;
        this.byteTotal = 0;
        this.relTask = new Array<LoadTask>();
        this.session = null;
        this.next = null;
        this.progressHandler = null;
        this.completeHandler = null;
    }

    public get rurl(): string
    {
        if (typeof this._rurl == "string")
        {
            return this._rurl;
        }
        return this._rurl.url;
    }

    public set rurl(value: any)
    {
        this._rurl = value;
    }

    public onProgress(value : number)
    {
        if (this.progressHandler != null)
        {
            this.progressHandler(value);
        }
        for (const relTask of this.relTask)
        {
            relTask.onProgress(value);
        }
    }

    public complete(data : any) : void
    {
        if (this.completeHandler != null)
        {
            this.completeHandler(this._rurl, data);
            PrefabImplCache.addCache(this.rurl, data);
        }
        for (const relTask of this.relTask)
        {
            relTask.complete(data);
        }
    }    
}

class LoadSession
{
    private byteLoaded : number;
    private errorCount : number;
    private tasks : Map<string, LoadTask>;
    onTaskComplete(rurl : string)
    {

    }

    onTaskProgress(rurl : string, byteLoaded : number, byteTotal : number)
    {

    }
}

@regClass()
export class LoadMgr
{
    static readonly TYPE_PREFAB = "prefab";
    static readonly TYPE_MESH = "mesh";
    static readonly TYPE_EFF = "eff";
    static readonly TYPE_ANIM = "anim";
    static readonly TYPE_MAT = "mat";
    static readonly TYPE_TEX = "tex";
    static readonly TYPE_JSON = "json";
    static readonly TYPE_SHADER = "shader";
    private static readonly MAX_LOADING_COUNT: number = 3;
    private static readonly MAX_JSON_LOADING_COUNT: number = 16;

    private static _instance: LoadMgr;

    public static get ins(): LoadMgr 
    {
        if (!LoadMgr._instance) {
            
            LoadMgr._instance = new LoadMgr();
        }
        return LoadMgr._instance;
    }
    

    private waittingTasks : LoadTask;
    private lastWaittingTask : LoadTask;
    private taskQueue : Map<string, LoadTask>;
    private loadingCount : number = 0;
    private loadingJsonCount : number = 0;

    private constructor()
    {
        this.waittingTasks = null;
        this.lastWaittingTask = null;
        this.taskQueue = new Map<string, LoadTask>();
        Laya.timer.loop(1000, this, PrefabImplCache.checkCache);     
    }

    public setBasePath(key:string, resPath:string)
    {
        Laya.URL.basePaths[key] = resPath;
    }

    public setVersionData(versionData : any)
    {
        (Laya.URL as any).version = versionData;
    }

    public Load(rurl : string, resType : string, progressHandler : ProgressCallback, completeHandler : CompleteCallback)
    {
        let newTask = this.createTask(rurl, resType, progressHandler, completeHandler);
        this.buildTask(newTask);
        
        this.loadPendingTasks();
    }

    public Load2(rurl : any, resType? : string, onProgress : ProgressCallback = null) : Promise<any>
    {
        if (Array.isArray(rurl))
        {
            let pd: BatchProgress;
            if (onProgress)
                pd = new BatchProgress(onProgress);
            let pArr = new Array<Promise<any>>();
            for(let i = 0; i < rurl.length; i++)
            {
                pArr.push(this.Load2(rurl[i], resType, pd?.createCallback()));
            }
            return Promise.all(pArr);
        }
        
        return new Promise((resolve, reject) => {
            let type = resType;
            if (typeof rurl !== "string")
            {
                type = rurl.type;
            }
            this.Load(rurl, type, onProgress, (purl, pdata)=>{
                resolve({req:purl, data:pdata});
            });
        });
    }

    private loadPendingTasks()
    {
        while (this._load1())
        {
            // 持续补满当前可启动的并发槽。
        }
    }

    //加载一个任务
    private _load1(): boolean
    {
        let newTask = this.takeNextStartableTask();
        if (newTask == null)
        {
            // console.log("EONE::LoadMgr no task to load:", this.loadingCount);
            return false;
        }

        this.loadingCount++;
        if (this.isJsonTask(newTask))
        {
            this.loadingJsonCount++;
        }

        const data = PrefabImplCache.getCache(newTask.rurl);
        if (data)
        {
            this.onLoadSingleComplet(newTask, data);
            return true;
        }
        Laya.loader.load(newTask.rurl, newTask.type, newTask.progressHandler).then( (res:any )=>{
            this.onLoadSingleComplet(newTask, res);
        });
        return true;
    }

    private takeNextStartableTask(): LoadTask
    {
        let preTask: LoadTask = null;
        let task = this.waittingTasks;
        while (task != null)
        {
            if (this.canStartTask(task))
            {
                if (preTask == null)
                {
                    this.waittingTasks = task.next;
                }
                else
                {
                    preTask.next = task.next;
                }
                if (task == this.lastWaittingTask)
                {
                    this.lastWaittingTask = preTask;
                }
                task.next = null;
                return task;
            }
            preTask = task;
            task = task.next;
        }
        return null;
    }

    private canStartTask(task: LoadTask): boolean
    {
        const isJsonTask = this.isJsonTask(task);
        const loadingLimit = isJsonTask ? LoadMgr.MAX_JSON_LOADING_COUNT : LoadMgr.MAX_LOADING_COUNT;
        const loadingTypeCount = isJsonTask ? this.loadingJsonCount : this.loadingCount - this.loadingJsonCount;
        return loadingTypeCount < loadingLimit;
    }

    private isJsonTask(task: LoadTask): boolean
    {
        return task.type === Laya.Loader.JSON || task.type === LoadMgr.TYPE_JSON;
    }

    private onLoadSingleComplet(newTask : LoadTask, res : any)
    {
        this.taskQueue.delete(newTask.rurl);
        this.loadingCount--;
        if (this.isJsonTask(newTask))
        {
            this.loadingJsonCount--;
        }
        newTask.onProgress(1);
        newTask.complete(res);
        Laya.timer.frameOnce(1, this, this.loadPendingTasks);
    }

    private createTask(rurl : string, resType : string, progressHandler : ProgressCallback, completeHandler : CompleteCallback) : LoadTask
    {
        let newTask = LoadTask.request();
        newTask.rurl = rurl;
        newTask.type = resType;
        newTask.progressHandler = progressHandler;
        newTask.completeHandler = completeHandler;
    
        return newTask;
    }

    private buildTask(newTask : LoadTask)
    {
        if(this.taskQueue.has(newTask.rurl))
        {
            let oldTask = this.taskQueue.get(newTask.rurl);
            oldTask.relTask.push(newTask);

            let tempTask = this.waittingTasks;
            let preTask = null;
            while(tempTask != null)
            {
               if (tempTask.rurl == newTask.rurl)
               {
                   preTask = tempTask;
                   tempTask = tempTask.next;
                   continue;
               }
               if (preTask == null)
               {
                    break
               }
               if (tempTask == this.lastWaittingTask)
               {
                     this.lastWaittingTask = preTask;
                     preTask.next = null;
               }
               else
               {
                    preTask.next = tempTask.next;
               }
               tempTask.next = this.waittingTasks;
               this.waittingTasks = tempTask;
               break;
            }
        }
        else
        {
            this.taskQueue.set(newTask.rurl, newTask);
            if (this.waittingTasks == null)
            {
                this.waittingTasks = newTask;
                this.lastWaittingTask = newTask;
            }
            else
            {
                this.lastWaittingTask.next = newTask;
                this.lastWaittingTask = newTask;
            }
        }
    }
}
