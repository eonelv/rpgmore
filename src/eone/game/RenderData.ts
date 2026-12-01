import { PoolMgr, POOL_TYPES } from "../core/PoolMgr";
import { ObjectPool } from "../core/ObjectPool";

export class RenderData
{
    id: number;
    data: any;

    /** 自定义参数*/
    param1: any = -1;
    param0: any = -1;
    param2: any;
    public static create(): RenderData
    {
        let magic = PoolMgr.poolRequest(POOL_TYPES.RenderData);
        return magic;
    }

    reset(): void
    {
        this.id = 0;
        this.data = null;
        this.param0 = -1;
        this.param1 = -1;
        this.param2 = undefined;
    }

    public clone(): RenderData
    {
        const r = RenderData.create();
        r.id = this.id;
        r.data = this.data;
        r.param0 = this.param0;
        r.param1 = this.param1;
        r.param2 = this.param2;
        return r;
    }

    static release(r: RenderData): void
    {
        PoolMgr.poolRelease(POOL_TYPES.RenderData, r, true);
    }
}

PoolMgr.register(POOL_TYPES.RenderData, new ObjectPool<RenderData>(RenderData, 50, 100, 1));
