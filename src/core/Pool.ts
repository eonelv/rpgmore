/**
 * 通用对象池（实现计划 §3.1 第 8 条）：伤害数字、粒子、投射物、掉落物、留言石、怪物模型都从池里取，
 * 不在帧循环里 new，避免手机上的 GC 卡顿。
 *
 * 池只管"借出 / 归还"，不管对象的显示：reset 回调负责把对象恢复成可复用的状态（例如隐藏节点、清零速度）。
 * max 是空闲对象的保留上限：归还时空闲数已满，就调用 dispose（如果给了）丢弃该对象。
 * 同屏数量上限（设计 23 §3）由使用方读 active 判断，池本身不拒绝借出。
 */
export interface PoolOptions<T> {
    /** 创建新对象 */
    create: () => T;
    /** 归还时调用，把对象恢复到可复用的状态 */
    reset?: (obj: T) => void;
    /** 空闲数超过 max 时丢弃对象前调用（例如销毁 Laya 节点） */
    dispose?: (obj: T) => void;
    /** 最多保留多少个空闲对象，默认不限 */
    max?: number;
}

export class Pool<T> {
    private readonly free: T[] = [];
    /** 借出中的对象（Set 保持插入顺序，releaseAll 按借出顺序归还） */
    private readonly used = new Set<T>();
    private readonly create: () => T;
    private readonly reset: ((obj: T) => void) | undefined;
    private readonly dispose: ((obj: T) => void) | undefined;
    private readonly max: number;
    /** 累计创建过多少个对象（DEBUG 用，持续增长说明有对象没归还） */
    created = 0;

    constructor(opts: PoolOptions<T>) {
        this.create = opts.create;
        this.reset = opts.reset;
        this.dispose = opts.dispose;
        this.max = opts.max === undefined ? Infinity : opts.max;
    }

    /** 借出一个对象：优先复用空闲的，没有就新建 */
    get(): T {
        let obj: T;
        if (this.free.length) {
            obj = this.free.pop();
        } else {
            obj = this.create();
            this.created++;
        }
        this.used.add(obj);
        return obj;
    }

    /** 归还对象。不是从本池借出的（或已经归还过的）对象直接忽略，返回 false */
    release(obj: T): boolean {
        if (!this.used.delete(obj)) return false;
        if (this.reset) this.reset(obj);
        if (this.free.length < this.max) this.free.push(obj);
        else if (this.dispose) this.dispose(obj);
        return true;
    }

    /** 归还全部借出中的对象（例如切换场景、清空战场） */
    releaseAll(): void {
        const list = Array.from(this.used);
        for (const obj of list) this.release(obj);
    }

    /** 借出中的对象数量 */
    get active(): number { return this.used.size; }
    /** 空闲对象数量 */
    get freeCount(): number { return this.free.length; }

    /** 遍历借出中的对象（遍历时不要 release，需要的话先复制） */
    forEachActive(fn: (obj: T) => void): void {
        this.used.forEach(fn);
    }

    /** DEBUG 读数，例如 "12/30（新建 30）" */
    stats(): string {
        return `${this.active}/${this.active + this.freeCount}（新建 ${this.created}）`;
    }
}
