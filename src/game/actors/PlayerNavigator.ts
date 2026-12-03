/**
 * 主角自动寻路：走到目标点（含分段寻路续接）、目标标记、取消路径、格子变成阻挡时重新寻路。
 * 由 0.3 从 Main.ts 拆出（walkTo、requestPlayerPath、marker、各处取消路径的代码），逻辑不变。
 * 点地面、点地图、砍树、DebugTravel 都通过它寻路。
 */
import { PathService, Vec2 } from "../../world/PathFinder";
import { groundY } from "../../world/WorldGen";
import { Player } from "./Player";

export class PlayerNavigator {
    /**
     * walkTo 开始时调用（在取消旧路径之前）。原来 walkTo 第一件事是清空砍树目标，
     * 由组装根接到 ChopController.cancel
     */
    onWalk: () => void = () => { };
    /** 目标点上的黄色标记 */
    private marker: Laya.MeshSprite3D;

    /**
     * 寻路用的能力掩码（5.13，可选）。不注入时用主角自己的 abilities。
     * 骑乘时组装根注入 mountAbilityMask：灵鹤加游泳位，其他坐骑去掉游泳、攀爬位，不往会下马的地方规划
     */
    pathAbilities: (() => number) | null = null;

    constructor(scene: Laya.Scene3D, private player: Player, private paths: PathService) {
        this.marker = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createCylinder(0.5, 0.1, 12));
        const mm = new Laya.BlinnPhongMaterial();
        mm.albedoColor = new Laya.Color(1, 0.85, 0.1, 1);
        this.marker.meshRenderer.sharedMaterial = mm;
        this.marker.active = false;
        scene.addChild(this.marker);
    }

    /** 小地图上显示的目标：标记显示时是最终目标，否则没有 */
    get markerTarget(): Vec2 | null {
        return this.marker.active ? this.player.finalTarget : null;
    }

    /** 寻路到 target（远处目标会分段规划），并在目标点显示标记 */
    walkTo(target: Vec2) {
        this.onWalk();
        this.player.cancelPath();
        this.player.finalTarget = target;
        this.requestPath(target);
        this.marker.active = true;
        this.marker.transform.position = new Laya.Vector3(target.x, groundY(target.x, target.z) + 0.05, target.z);
    }

    /** 放弃当前路径和最终目标，隐藏标记（WASD 移动、攻击时） */
    cancel() {
        const p = this.player;
        p.cancelPath(); p.finalTarget = null; this.marker.active = false;
    }

    /** p.advance 走完当前这段路径后调用：分段路径继续规划下一段，否则隐藏标记 */
    continuePartial() {
        const p = this.player;
        if (p.partial && p.finalTarget && !p.pending) this.requestPath(p.finalTarget);
        else if (!p.pending && !p.partial) this.marker.active = false;
    }

    /** 有格子变成了阻挡：正在走的路径作废，朝最终目标重新寻路 */
    onCellBlocked() {
        const p = this.player;
        if (p.finalTarget && (p.path.length || p.pending)) { p.cancelPath(); this.requestPath(p.finalTarget); }
    }

    private requestPath(target: Vec2) {
        const p = this.player;
        p.pending = this.paths.request(p.pos, target, r => {
            p.pending = null;
            p.path = r.ok ? r.points : [];
            p.partial = r.ok && r.partial;
            if (!r.ok) { p.finalTarget = null; this.marker.active = false; }
        // 主角的能力（游泳、攀爬…）现读，读档后不用刷新。
        // 5.13：pathAbilities 有注入时用它（骑乘时按坐骑寻路：灵鹤加游泳位，其他坐骑去掉会下马的地方）
        }, this.pathAbilities ? this.pathAbilities() : (p.abilities ? p.abilities() : 0));
    }
}
