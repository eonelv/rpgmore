/**
 * 主角的输入分发：把 InputMap 的动作接到各系统（由 0.3 从 Main.ts 拆出，逻辑不变）。
 * - 每帧轮询：按住 interact（F / 砍树按钮）连续砍；按住 attack（J / 空格 / 攻击按钮）连续射箭
 * - 按下：debugFar（G / 去远方）、debugPeak（H / 去山顶）、map（M）
 * - 点击（鼠标左键 / 手机轻点）的优先级：DEBUG 面板 > 小地图/大地图 > 树 > 地面
 * - 滚轮、拖动、双指缩放 → 镜头
 * 小地图属于 ui/，这里只认 MapControl 结构，不 import ui/。
 */
import { InputMap } from "../../core/InputMap";
import { CameraRig } from "../../world/CameraRig";
import { Vec2 } from "../../world/PathFinder";
import { CELL } from "../../world/WorldConfig";
import { PlayerCombat } from "../combat/PlayerCombat";
import { ChopController } from "../world/ChopController";
import { DebugTravel } from "../world/DebugTravel";
import { PlayerNavigator } from "./PlayerNavigator";

/** 能点击寻路、能切换大小的地图（ui/Minimap） */
export interface MapControl {
    /** 舞台坐标 → 世界坐标；没点在地图上返回 null */
    pick(x: number, y: number): Vec2 | null;
    toggle(): void;
}

export class PlayerInput {
    /**
     * @param blocked 这个舞台位置被别的界面占了（DEBUG 面板），点击不寻路
     */
    constructor(private input: InputMap, private camera: CameraRig, private navigator: PlayerNavigator,
        private chop: ChopController, private combat: PlayerCombat, private travel: DebugTravel,
        private map: MapControl, private blocked: (x: number, y: number) => boolean) {
        input.onPoint = (x, y) => this.onClick(x, y);
        input.onWheel = delta => camera.wheel(delta);
        input.onRotate = (dx, dy) => camera.rotate(dx, dy);
        input.onPinch = ratio => camera.pinch(ratio);
        input.bind("debugFar", this, () => travel.travelFar());
        input.bind("debugPeak", this, () => travel.climbNearestPeak());
        input.bind("map", this, () => map.toggle());
    }

    /** 每帧轮询按住的动作（顺序和原来一样：先砍树，后射箭） */
    update() {
        if (this.input.held("interact")) this.chop.chopNearby();   // 按住 F / 砍树按钮 连续砍
        if (this.input.held("attack")) this.combat.attack();       // 按住 J / 空格 / 攻击按钮 连续射箭
    }

    destroy() {
        this.input.unbindAll(this);
        this.input.onPoint = () => { };
        this.input.onWheel = () => { };
        this.input.onRotate = () => { };
        this.input.onPinch = () => { };
    }

    /** 鼠标左键 / 手机轻点：(x, y) 是舞台坐标 */
    private onClick(x: number, y: number) {
        // 点在排查帧率的按钮上：不寻路
        if (this.blocked(x, y)) return;
        // 点在小地图/大地图上：寻路到对应的世界位置（不再穿透到地面）
        const mapHit = this.map.pick(x, y);
        if (mapHit) { this.navigator.walkTo(mapHit); return; }
        const hit = this.camera.pickGround(x, y);
        if (!hit) return;
        const gx = Math.floor(hit.x / CELL), gz = Math.floor(hit.z / CELL);
        if (this.chop.canChop(gx, gz)) this.chop.walkToChop(gx, gz);
        else this.navigator.walkTo(hit);
    }
}
