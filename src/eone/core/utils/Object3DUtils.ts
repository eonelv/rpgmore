import Material = Laya.Material;
import Vector3 = Laya.Vector3;
export class Object3DUtils
{
    private static AB = new Vector3();
    private static AP = new Vector3();

    public static cloneAllMaterials(sprite3d: Laya.Sprite3D) : number {
        let count = 0;
        const comps = Object3DUtils.getComponents(sprite3d, Laya.BaseRender, null);
        for (let i = 0; i < comps.length; i++) {
            const comp = comps[i] as Laya.BaseRender;
            let mats = [];
            for (let j = 0; j < comp.sharedMaterials.length; j++) {
                const mat = comp.sharedMaterials[j];
                if (mat != null) {
                    count++;
                    mats.push(mat.clone());
                }
            }
            if (mats.length > 0) {
                comp.sharedMaterials = mats;
            }
        }
        return count;
    }

    public static getAllMaterials(sprite3d: Laya.Sprite3D, materials: Material[] = null): Material[]
    {
        if (materials === null)
        {
            materials = [];
        }
        if (sprite3d == null)
        {
            return materials;
        }
        let components = sprite3d.components;
        if (components)
        {
            for (let i = 0; i < components.length; i++)
            {
                let comp = components[i];
                if (comp instanceof Laya.BaseRender)
                {
                    const sharedMaterials = (comp as Laya.BaseRender).sharedMaterials;
                    for (let j = 0; j < sharedMaterials.length; j++)
                    {
                        if (sharedMaterials[j] != null)
                        {
                            materials.push(sharedMaterials[j]);
                        }
                    }
                }
            }
        }

        let numChildren = sprite3d.numChildren;
        for (let i = 0; i < numChildren; i++)
        {
            Object3DUtils.getAllMaterials(sprite3d.getChildAt(i) as Laya.Sprite3D, materials)
        }
        return materials;
    }

    public static removeAndDestoryRender(sprite3d: Laya.Sprite3D): void {
        if (sprite3d == null)
        {
            return;
        }
        Object3DUtils.destoryEffectInstance(sprite3d);
        sprite3d.destroy();
    }

    private static destoryEffectInstance(sprite3d: Laya.Sprite3D): void {
        Object3DUtils.setRenderMaterialNull(sprite3d);
        let numChildren = sprite3d.numChildren;
        for (let i = 0; i < numChildren; i++)
        {
            let child = sprite3d.getChildAt(i) as Laya.Sprite3D;
            Object3DUtils.setRenderMaterialNull(child);
            Object3DUtils.destoryEffectInstance(child);
        }
    }

    private static setRenderMaterialNull(sprite3d: Laya.Sprite3D)
    {
        if (sprite3d == null)
        {
            return;
        }
        let components = sprite3d.components;
        if (components)
        {
            for (let i = 0; i < components.length; i++)
            {
                let comp = components[i];
                // 将材质设置为null，会移除掉ownerelements，否则材质中的ownerelements数组会一直增大，且持有Material引用
                // 导致材质对象无法释放
                if (comp instanceof Laya.BaseRender)
                {
                    (comp as Laya.BaseRender).sharedMaterial = null;
                }
                // 粒子系统中，源码没有释放bufferState，_deviceBufferState对象经过测试，应该会导致显存泄露
                if (comp instanceof Laya.ShurikenParticleRenderer)
                {
                    (comp as Laya.ShurikenParticleRenderer).particleSystem.bufferState.destroy();
                }
            }
        }
    }

    public static getComponents(sprite3d : Laya.Sprite3D, com:any, comps : Laya.Component[]) : Laya.Component[]
    {
        let result : Laya.Component[] = comps;
        if (result == null)
        {
            result = [];
        }
        if (sprite3d == null)
        {
            return result;
        }

        let components = sprite3d.components;
        if (components)
        {
            for (let i = 0; i < components.length; i++)
            {
                let comp = components[i];
                if (comp instanceof com)
                {
                    result.push(comp);
                }
            }
        }

        let numChildren = sprite3d.numChildren;
        for (let i = 0; i < numChildren; i++)
        {
            Object3DUtils.getComponents(sprite3d.getChildAt(i) as Laya.Sprite3D, com, result)
        }

        return result;
    }

    public static getChildNodeByName(sprite:any, name: string): Laya.Sprite3D {
        if (sprite == null)
        {
            return null;
        }
        for(let i: number = 0; i < sprite.numChildren; i++){
            let child: Laya.Sprite3D = sprite.getChildAt(i) as Laya.Sprite3D;
            if(child.name == name){
                return child;
            }
            let res = this.getChildNodeByName(child, name);
            if(res){
                return res;
            }
        }
    }

    public static getFXDuration(fx : Laya.Sprite3D) : number {
        let duration = Object3DUtils.getChildFXDuration(fx);
        let numChildren = fx.numChildren;
        for (let i = 0; i < numChildren; i++)
        {
            let child = fx.getChildAt(i) as Laya.Sprite3D;
            let tempDuration = Object3DUtils.getFXDuration(child);
            if (tempDuration == 0) {
                continue;
            }
            if (tempDuration > duration)
            {
                duration = tempDuration;
            }
        }
        return duration;
    }

    private static getChildFXDuration(fx : Laya.Sprite3D) : number {
        let duration = 0;
        let tempDuration = 0;
        let components = fx.components;
        if (components) {
            for (let i = 0; i < components.length; i++) {
                let comp = components[i];
                if (comp instanceof Laya.Animator) {
                    const state = comp.getControllerLayer(0).getCurrentPlayState();
                    let isLooping = false;
                    if (state == null || state.animatorState == null) {
                        isLooping = comp.getControllerLayer(0).defaultState.clip.islooping;
                        if (!isLooping) {
                            tempDuration = comp.getControllerLayer(0).defaultState.clip.duration() * 1000;
                        } 
                    } else {
                        isLooping = state.animatorState.islooping;
                        if (!isLooping) {
                            tempDuration = state.duration * 1000;
                        } 
                    }
                    if (isLooping) {
                        tempDuration = 0;
                        break;
                    }
                } else if (comp instanceof Laya.ShurikenParticleRenderer) {
                    const particleSystem = (comp as Laya.ShurikenParticleRenderer).particleSystem;
                    if (!particleSystem.looping) {
                        const delay = particleSystem.startDelay * 1000 || 0;
                        tempDuration = delay + particleSystem.duration * 1000;
                    } else {
                        tempDuration = 0;
                        break;
                    }
                }
                if (tempDuration > duration) {
                    duration = tempDuration;
                }
            }
        }
        
        return duration;
    }

    public static getRoundPoints(target : Laya.Vector3, point : Laya.Vector3, radius : number, delta:number, num : number) : Laya.Vector3[]
    {
        let points : Laya.Vector3[] = [];
        let targetPos = target;
        let selfPos = point;

        let dir = new Laya.Vector3();
        selfPos.vsub(targetPos, dir);

        dir.normalize();
        let pInCircle = new Laya.Vector3();
        
        pInCircle.x = targetPos.x + dir.x * radius;
        pInCircle.z = targetPos.z + dir.z * radius;

        points.push(pInCircle);
        //当前角度
        let angle = Math.atan2(dir.z, dir.x);
       
        for (let i = 0; i < num; i++)
        {
            let pLeft = new Laya.Vector3();
            let angleDeltaR = delta * (i + 1) * Math.PI / 180;
    
            pLeft.x = targetPos.x + radius * Math.cos(angle + angleDeltaR);
            pLeft.z = targetPos.z + radius * Math.sin(angle + angleDeltaR);
            points.push(pLeft);
            
            pLeft = new Laya.Vector3();
            pLeft.x = targetPos.x + radius * Math.cos(angle - angleDeltaR);
            pLeft.z = targetPos.z + radius * Math.sin(angle - angleDeltaR);
            points.push(pLeft);
        }
        return points;
    }

    /**
     * 检查点是否在线段上，前提是点必须和线段在同一条直线，否则还需要检查叉乘是否为0
     * @param startPoint 起点
     * @param endPoint 终点
     * @param P 需要检查的点
     * @returns 如果在线段上返回true
     */
    public static isPointOnLineSegment(startPoint : Vector3, endPoint : Vector3, P : Vector3) : boolean
    {
        endPoint.vsub(startPoint, Object3DUtils.AB);

        P.vsub(startPoint, Object3DUtils.AP);

        const dotLength = Object3DUtils.AP.dot(Object3DUtils.AB);
        const m = Object3DUtils.AB.dot(Object3DUtils.AB);
        if (dotLength >= 0 && dotLength <= m)
        {
            return true;
        }
        return false;
    }
}