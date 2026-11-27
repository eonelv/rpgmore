/**
 * 主角受伤时的全屏红色闪光（由 0.3 从 Main.ts 拆出：flashHurt、updateHurtFlash、hurtFlash），逻辑和数值不变。
 * 监听 GameEvents 的 playerHurt，不直接被战斗代码调用。
 */
import { events } from "../core/GameEvents";
import { UI_Z } from "./Layers";

export class HurtFlash {
    private sprite = new Laya.Sprite();

    constructor() {
        this.sprite.mouseEnabled = false;
        this.sprite.alpha = 0;
        Laya.stage.addChild(this.sprite);
        this.sprite.zOrder = UI_Z.hurtFlash;   // 1.8：图层顺序见 ui/Layers
        events.on("playerHurt", this, () => this.flash());
    }

    /** 每帧淡出 */
    update(dt: number) {
        const f = this.sprite;
        if (f.alpha > 0) f.alpha = Math.max(0, f.alpha - dt * 1.4);
    }

    destroy() {
        events.offAll(this);
        this.sprite.destroy();
    }

    /** 被砸中：屏幕泛红一下 */
    private flash() {
        const f = this.sprite;
        f.graphics.clear();
        f.graphics.drawRect(0, 0, Laya.stage.width, Laya.stage.height, "#c01010");
        f.alpha = 0.35;
    }
}
