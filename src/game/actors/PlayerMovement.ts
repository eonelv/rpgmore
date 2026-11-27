/**
 * 主角移动：WASD / 方向键 / 摇杆直接移动（方向相对镜头），拉弓时站定，没有输入时沿自动寻路的路径走。
 * 由 0.3 从 Main.ts 的 onUpdate 开头一段拆出，逻辑和数值不变。
 *
 * 1.2 加入：
 * - 每帧把移动输入方向（世界坐标）写进 Player.moveDirX/Z，翻滚方向用
 * - 翻滚中：只做翻滚位移（Player.dodgeStep，撞墙停下），不读移动输入、不走寻路路径
 * - 蓄力中：移速 ×CHARGE_MOVE_MUL（0.4），不会被冲刺加速
 * - 冲刺（按住 Shift）：直接移动时移速 ×SPRINT_SPEED_MUL（1.5），每秒消耗 SPRINT_STAMINA_RATE（10）灵息，灵息耗尽就恢复正常速度。
 *   自动寻路不冲刺
 * dt：玩法 dt（gdt）
 */
import { InputMap, MoveInput } from "../../core/InputMap";
import { CHARGE_MOVE_MUL, SPRINT_SPEED_MUL, SPRINT_STAMINA_RATE } from "../../data/Player";
import { CameraRig } from "../../world/CameraRig";
import { Player } from "./Player";
import { PlayerNavigator } from "./PlayerNavigator";

export class PlayerMovement {
    /** 直接移动时调用（在取消路径之前）。原来 WASD 会清空砍树目标，由组装根接到 ChopController.cancel */
    onManualMove: () => void = () => { };
    /** 这一帧在冲刺（HUD、DEBUG 用） */
    sprinting = false;
    private move: MoveInput = { x: 0, z: 0, k: 1 };

    constructor(private player: Player, private input: InputMap, private camera: CameraRig,
        private navigator: PlayerNavigator) { }

    update(dt: number) {
        const p = this.player;
        // WASD 移动（取消自动寻路）；摇杆：推的幅度决定速度（键盘一直是全速）
        this.input.readMove(this.move);
        let mx = this.move.x, mz = this.move.z;
        const speedK = this.move.k;
        // 方向相对镜头：往上推 = 朝镜头看的方向走
        if (mx || mz) {
            const yaw = this.camera.yaw;
            const c = Math.cos(yaw), s = Math.sin(yaw);
            [mx, mz] = [mx * c + mz * s, -mx * s + mz * c];
        }
        p.moveDirX = mx;
        p.moveDirZ = mz;
        this.sprinting = false;
        if (p.dodging) {
            // 翻滚：按翻滚方向位移，撞墙停下
            p.dodgeStep(dt);
        } else if (p.drawing) {
            // 拉弓的一瞬间站定，箭射出去之后才能继续走
        } else if (mx || mz) {
            this.onManualMove();
            if (p.path.length || p.pending) this.navigator.cancel();
            let mul = speedK;
            if (p.charging) mul *= CHARGE_MOVE_MUL;
            else if (this.input.held("sprint") && p.stamina.drain(SPRINT_STAMINA_RATE * dt) > 0) {
                mul *= SPRINT_SPEED_MUL;
                this.sprinting = true;
            }
            const len = Math.sqrt(mx * mx + mz * mz);
            const step = p.speed * mul * dt / len;
            p.moveFree(mx * step, mz * step);
        } else if (p.advance(dt)) {
            // 分段路径走完一段后，继续规划下一段
            this.navigator.continuePartial();
        }
    }
}
