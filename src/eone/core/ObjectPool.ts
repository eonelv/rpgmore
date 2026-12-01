export class Node
{
    private static headNode : Node;
    private static tailNode : Node;
    public static request() : Node
    {
        if (Node.headNode == null || Node.headNode == undefined)
        {
            return new Node();
        }
        let temp = Node.headNode;
        Node.headNode = Node.headNode.next;
        if (Node.headNode == null)
        {
            Node.tailNode = null;
        }
        temp.next = null;
        return temp;
    }

    public release() : void
    {
        this.data = null;
        this.next = null;
        if (Node.headNode == null || Node.headNode == undefined)
        {
            Node.headNode = this;
            Node.tailNode = this;
        } 
        else 
        {
            Node.tailNode.next = this;
            Node.tailNode = this;
        }
    }

    data : any;
    next : Node;
    constructor(data:any = null)
    {
        this.data = data;
        this.next = null;
    }
}
/**
 * 数组对象池工具类，可以适用于任意对象
 */
export class ObjectPool<T>
{
    private _clz: any;
    private _poolSize: number = 0;
    private _poolMaxSize: number = 0;
    private _poolStep: number = 0;
    private _count: number = 0;
    private _headNode : Node;
    private _tailNode : Node;

    private status : Map<T, number> = new Map<T, number>();

    /**
     * @param nClz 对象池对象类型
     * @param nInitSize 对象池初始大小
     * @param nMaxSize 对象池最大大小
     * @param nStep 对象池扩容尺寸
     */
    constructor(nClz: Function, nInitSize: number = 30, nMaxSize: number = 120, nStep: number = 10)
    {
        this._headNode = null;
        this._tailNode = null;
        this._count = 0;
        this._clz = nClz;
        this._poolSize = nInitSize;
        this._poolMaxSize = nMaxSize;
        this._poolStep = nStep;
    }

    get size(): number { return this._poolSize; }
    get count(): number { return this._count; }
    /**
     * 取最大数量
     */
    get maxNum(): number { 
        if (this._clz.prototype && this._clz.prototype.constructor) {
            if (this._clz._counter) {
                return this._clz._counter;
            }
            return 0;
        }
        return 0;
    }

    private createNew(): T
    {
        if (!this._clz) {
            return null;
        }
        if (this._clz.prototype && this._clz.prototype.constructor) {
            return new this._clz();
        }
        return this._clz();
    }

    request(): T
    {
        var result: T = null;
        if (this._count <= 0)
        {
            result = this.createNew();
            return result;
        }
        if (this._headNode == null)
        {
            result = this.createNew();
            return result;
        }
        var result: T = this._headNode.data;
        let oldNode = this._headNode;
        this._headNode = this._headNode.next;
        oldNode.release();

        if (this._headNode == null)
        {
            this._tailNode = null;
        }
        --this._count;
        if (result != null)
        {
            this.status.delete(result);
        }
        else
        {
            result = this.createNew();
        }
        return result;
    }

    release(s: any): void
    {
        if (s == null)
        {
            return;
        }

        if (this.status.has(s))
        {
            return;
        }

        if (this.count >= this._poolSize && this._poolMaxSize > this._poolSize)
        {
            this._poolSize += this._poolStep;
        }
        if (this._count >= this._poolSize)
        {
            if (this.status.has(s))
            {
                this.status.delete(s);
            }
            // 池子满了，销毁对象以释放资源
            if (s.destroy && typeof s.destroy === 'function')
            {
                try {
                    s.destroy();
                } catch (e) {
                    // 忽略销毁错误
                }
            }
            return;
        }
        let newNode = Node.request();
        newNode.data = s;
        if (this._headNode == null)
        {
            this._headNode = newNode;
        }
        else
        {
            this._tailNode.next = newNode;
        }
        this._tailNode = newNode;
        this.status.set(s, PoolStatus.STATE_READY);
        this._count++;
    }
}

export const enum PoolStatus
{
    STATE_NONE = 0,
    STATE_USING = 1,
    STATE_READY = 2,
    STATE_DESTORY = 3,
}