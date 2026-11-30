/**
 * 主角的输入分发：把 InputMap 的动作接到各系统（由 0.3 从 Main.ts 拆出；0.6 按设计 19 §2.1、计划修订 #36 改键位）。
 * - 每帧轮询：按住 interact（E / 砍树按钮）连续砍；按住 attack（J）或按住鼠标左键（点在 3D 世界里按下的）连续射箭
 * - 按下：debugFar（G，去远方）、debugPeak（H，去山顶；4.7 起只有键盘，没有触屏键）、map（M）；potion（F / 手机药按钮）喝药（1.7，转给 potions.drinkPotion）
 * - 1.2：dodge（空格 / 翻滚按钮）翻滚；charge（按住 K / 手机攻击键）蓄力，松开发射（< 0.3 秒按普攻）；
 *   鼠标左键每次按下至少射一箭（计划修订 #42：按下和松开在同一帧也射；正在射箭、翻滚时先记住，能射时马上射）。
 *   sprint（Shift）由 PlayerMovement 轮询
 * - 手机轻点 / 鼠标右键的优先级：DEBUG 面板 > 小地图/大地图 > 树 > 地面（和原来的左键一样）
 * - 触屏笔记本（1.11）：手指轻点由 InputMap 转成 onPoint，和手机轻点走同一条路（onClick），不会进 onPrimaryDown
 * - 鼠标左键的优先级：DEBUG 面板（不处理） > 小地图/大地图（寻路） > 3D 世界（射箭，按住连射）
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
    /** 舞台坐标下点中的已激活风铃石下标，没有为 −1（3.9b，可选；不提供时和原来一样） */
    waystoneAt?(x: number, y: number): number;
}

/** 喝药（game/actors/PlayerLife 满足它） */
export interface PotionDrinker {
    /** 喝一格药；不能喝（没药、满血、死亡中）返回 false */
    drinkPotion(): boolean;
}

export class PlayerInput {
    /** 这次按住的鼠标左键是在 3D 世界里按下的（按在地图或 DEBUG 面板上的不算射击） */
    private shooting = false;
    /** 喝药（1.7）：组装根设为 PlayerLife（`playerInput.potions = life`）；为 null 时按 F 什么都不做 */
    potions: PotionDrinker | null = null;
    /**
     * 交谈（3.7，批次 A 接线）：按住 interact 时先问它。返回 true 表示这一帧用于交谈（对话开着或刚打开），
     * 不砍树。为 null 时 interact 只砍树，和原来一样
     */
    talk: (() => boolean) | null = null;
    /** 地图上点中已激活风铃石时调用（3.9b，参数是风铃石下标）；不设时点风铃石和点地图一样寻路 */
    onWaystoneClick: ((index: number) => void) | null = null;
    /** 鼠标左键按下过、还没射出这一箭（计划修订 #42） */
    private clickPending = false;
    /** 蓄力键按下过（KEY_DOWN / 按钮按下的一瞬间）：这一帧即使已经松开也先开始蓄力，保证点按也能射出 */
    private chargePressed = false;

    /**
     * @param blocked 这个舞台位置被别的界面占了（DEBUG 面板），点击不寻路
     */
    constructor(private input: InputMap, private camera: CameraRig, private navigator: PlayerNavigator,
        private chop: ChopController, private combat: PlayerCombat, private travel: DebugTravel,
        private map: MapControl, private blocked: (x: number, y: number) => boolean) {
        input.onPoint = (x, y) => this.onClick(x, y);
        input.onPrimaryDown = (x, y) => this.onPrimaryDown(x, y);
        input.onWheel = delta => camera.wheel(delta);
        input.onRotate = (dx, dy) => camera.rotate(dx, dy);
        input.onPinch = ratio => camera.pinch(ratio);
        input.bind("debugFar", this, () => travel.travelFar());
        input.bind("debugPeak", this, () => travel.climbNearestPeak());
        input.bind("map", this, () => map.toggle());
        input.bind("dodge", this, () => combat.dodge());
        input.bind("charge", this, () => { this.chargePressed = true; });
        input.bind("potion", this, () => { if (this.potions) this.potions.drinkPotion(); });
    }

    /** 每帧轮询按住的动作（顺序和原来一样：先砍树，后射箭；1.2 的蓄力放在射箭之后） */
    update() {
        // 靠近 NPC 时 interact 用于交谈，不砍树（3.7）；对话开着时 talk 也返回 true，避免面板暂停前那一帧砍下去
        if (this.input.held("interact") && !(this.talk && this.talk())) this.chop.chopNearby();
        if (!this.input.primaryHeld) this.shooting = false;
        // 按住 J / 鼠标左键（在 3D 世界里按下的）连续射箭；左键点一下至少射一箭
        if (this.input.held("attack") || this.shooting || this.clickPending) {
            if (this.combat.attack()) this.clickPending = false;
        }
        // 蓄力：按住时（忙的话等能射时）开始蓄力，松开时发射。按下和松开在同一帧也会射出一箭普攻
        const chargeHeld = this.input.held("charge");
        if ((chargeHeld || this.chargePressed) && !this.combat.charging) {
            if (this.combat.beginCharge()) this.chargePressed = false;
            else if (!chargeHeld) this.chargePressed = false;   // 点按时正忙：不缓冲（和按住 J 一样）
        }
        if (!chargeHeld && this.combat.charging) this.combat.releaseCharge();
    }

    /** 清掉"点了一下还没射出"、左键连射、蓄力按下这些缓冲（打开面板时，2.7b），关面板后不会补射 */
    reset() {
        this.shooting = false;
        this.clickPending = false;
        this.chargePressed = false;
    }

    destroy() {
        this.input.unbindAll(this);
        this.input.onPoint = () => { };
        this.input.onPrimaryDown = () => { };
        this.input.onWheel = () => { };
        this.input.onRotate = () => { };
        this.input.onPinch = () => { };
    }

    /**
     * 鼠标左键按下：(x, y) 是舞台坐标。DEBUG 面板上不处理；地图上寻路（和原来一样）；
     * 3D 世界里开始射箭，之后每帧在 update 里按住连射，松开为止
     */
    private onPrimaryDown(x: number, y: number) {
        this.shooting = false;
        if (this.blocked(x, y)) return;
        if (this.pickWaystone(x, y)) return;
        const mapHit = this.map.pick(x, y);
        if (mapHit) { this.navigator.walkTo(mapHit); return; }
        this.shooting = true;
        this.clickPending = true;
    }

    /** 地图上点中了已激活的风铃石：交给 onWaystoneClick（传送读条），不寻路、不射箭。返回是否点中 */
    private pickWaystone(x: number, y: number): boolean {
        if (!this.map.waystoneAt || !this.onWaystoneClick) return false;
        const i = this.map.waystoneAt(x, y);
        if (i < 0) return false;
        this.onWaystoneClick(i);
        return true;
    }

    /** 手机轻点 / 触屏笔记本的手指轻点 / 鼠标右键：(x, y) 是舞台坐标 */
    private onClick(x: number, y: number) {
        // 点在排查帧率的按钮上：不寻路
        if (this.blocked(x, y)) return;
        if (this.pickWaystone(x, y)) return;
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
