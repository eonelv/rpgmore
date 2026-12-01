import { ObjectPool } from "./ObjectPool";

export class PoolMgr 
{
    private static _PoolByClass: Map<string, ObjectPool<any>> = new Map<string, ObjectPool<any>>();

    public static register(name:string, p : ObjectPool<any>)
    {
        PoolMgr._PoolByClass.set(name, p);
    }

    public static poolRequest(name : string) : any
    {
        const target = PoolMgr.poolRequestByName(name);
        return target;
    }

    public static poolRequestByName(name : string) : any
    {
        const pool = PoolMgr._PoolByClass.get(name);
        if (pool)
        {
            return pool.request();
        }
        return null;
    }

    public static poolRelease(name : string, target : any, bNeedReset : boolean = false) : any
    {
        if (target == null)
        {
            return;
        }
        if (bNeedReset && target.reset)
        {
            target.reset();
        }
        
        const pool = PoolMgr._PoolByClass.get(name);
        if (pool)
        {
            return pool.release(target);
        }
        return null;
    }

    public static getPoolSize(key : string) : number
    {
        const pool = PoolMgr._PoolByClass.get(key);
        if (pool)
        {
            return pool.count;
        }
        return 0;
    }

    public static getCount(key : string) : number
    {
        const pool = PoolMgr._PoolByClass.get(key);
        if (pool)
        {
            return pool.maxNum;
        }
        return 0;
    }

    public static getAll() : Map<string, ObjectPool<any>> {
        return PoolMgr._PoolByClass;
    }
}

export enum POOL_TYPES
{
    MySprite3D = "MySprite3D",
    Sprite3D = "Sprite3D",
    Monster = "Monster",
    Character = "Character",
    Pet = "Pet",
    NPC = "NPC",
    UIRole = "UIRole",
    RoleFightProxy = "RoleFightProxy",
    MyMeshRender = "MyMeshRender",
    MeshRenderer = "MeshRenderer",
    MyMeshFilter = "MyMeshFilter",
    MeshFilter = "MeshFilter",

    MyTrailRenderer = "MyTrailRenderer",
    TrailRenderer = "TrailRenderer",
    
    MyShurikenParticleRenderer = "MyShurikenParticleRenderer",
    ShurikenParticleRenderer = "ShurikenParticleRenderer",
    Bullet = "Bullet",
    GameSprite = "GameSprite",
    Vector3D = "Vector3D",
    TweenObj = "TweenObj",
    MagicAttack = "MagicAttack",
    MagicDamage = "MagicDamage",
    MagicExplode = "MagicExplode",
    MagicMove = "MagicMove",
    MagicFly = "MagicFly",
    MagicRandomPos = "MagicRandomPos",
    MagicRandomTarget = "MagicRandomTarget",
    MagicRandom = "MagicRandom",
    MagicFreeFly = "MagicFreeFly",
    MagicBulletPerform = "MagicBulletPerform",
    MagicLine = "MagicLine",
    MagicStageEffect = "MagicStageEffect",
    MagicPosition = "MagicPosition",
    LightingChainEffect = "LightingChainEffect",
    PlacedObject = "PlacedObject",
    RenderData = "RenderData",

    FloatItem = "FloatItem",
    NpcBubble = "NpcBubble",
}
