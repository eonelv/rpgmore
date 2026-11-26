import { Game } from "./Game";

const { regClass } = Laya;

/**
 * 开放世界原型入口：只取得 Scene3D 和 Main Camera，交给 Game。
 * 各系统的创建、接线和每帧更新顺序都在 Game.ts（0.3 拆分）。
 * 本文件的路径和类名不能改：assets/Scene.ls 用 scriptPath 引用它。
 */
@regClass()
export class Main extends Laya.Script {
    private game: Game | null = null;

    async onStart() {
        // Laya 3 的 Scene3D 不在 2D 场景的子节点里，要通过 scene.scene3D 获取
        const owner = this.owner as Laya.Scene;
        const scene3D = owner.scene3D;
        const camera = scene3D?.getChildByName("Main Camera") as Laya.Camera;
        if (!scene3D || !camera) {
            console.error("Main: 找不到 Scene3D 或 Main Camera", scene3D, camera);
            this.enabled = false;
            return;
        }
        this.game = new Game(scene3D, camera);
        await this.game.start();
    }

    onUpdate() {
        this.game?.update(Laya.timer.delta / 1000);
    }

    onDestroy() {
        this.game?.destroy();
    }
}
