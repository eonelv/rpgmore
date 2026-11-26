/**
 * 主角移动：WASD / 方向键 / 摇杆直接移动（方向相对镜头），拉弓时站定，没有输入时沿自动寻路的路径走。
 * 由 0.3 从 Main.ts 的 onUpdate 开头一段拆出，逻辑和数值不变。
 */
import { InputMap, MoveInput } from "../../core/InputMap";
import { CameraRig } from "../../world/CameraRig";
import { Player } from "./Player";
import { PlayerNavigator } from "./PlayerNavigator";

export class PlayerMovement {
    /** 直接移动时调用（在取消路径之前）。原来 WASD 会清空砍树目标，由组装根接到 ChopController.cancel */
    onManualMove: () => void = () => { };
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
        // 拉弓的一瞬间站定，箭射出去之后才能继续走
        if (p.drawing) {
            // 不移动
        } else if (mx || mz) {
            this.onManualMove();
            if (p.path.length || p.pending) this.navigator.cancel();
            const len = Math.sqrt(mx * mx + mz * mz);
            const step = p.speed * speedK * dt / len;
            p.moveFree(mx * step, mz * step);
        } else if (p.advance(dt)) {
            // 分段路径走完一段后，继续规划下一段
            this.navigator.continuePartial();
        }
    }
}
