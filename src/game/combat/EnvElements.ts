/**
 * 环境元素的调用点（5.3 集成说明第 46 行，批次 B 接线）：谁在什么时候调 Status.applyEnv / clearEnv。
 *
 * 现在只有"湿"（设计 04 §2.2"水中目标视为湿：雷伤 +30%、火伤 −50%"）：
 * - 怪物站在水格上就湿，离开水格去掉（每 ENV_CHECK_INTERVAL 秒查一次格子，不每帧查）。
 * - 主角在水里（Player.inWater）就湿；水蛙的吐水弹（5.8 WetSpitBehavior → BehaviorEnv.markWet）让主角湿 seconds 秒。
 * 雪地（冰）要等 5.11 的雪地格子，燃烧的灌木没有"着火"的格子状态，这两种现在没有调用点。
 * 不依赖 Laya；格子查询由组装根注入。
 */
import type { StatusTarget } from "./Status";

/** 怪物查格子的间隔（秒）。5.3 接线定：湿只影响伤害系数，晚 0.25 秒生效看不出来 */
export const ENV_CHECK_INTERVAL = 0.25;

/** EnvElements 用到的 Status 入口 */
export interface EnvStatus {
    applyEnv(target: StatusTarget, env: string): void;
    clearEnv(target: StatusTarget): void;
    stateOf(target: { id?: number }): { readonly env: string } | null;
}

export class EnvElements {
    private checkT = 0;
    private wetLeft = 0;
    private playerWet = false;

    /**
     * @param status 元素状态
     * @param monsters 当前所有怪物（MonsterManager.targets）
     * @param inWaterAt (x, z) 是不是水格
     * @param player 主角（StatusTarget）和它在不在水里
     */
    constructor(private status: EnvStatus, private monsters: () => readonly StatusTarget[],
        private inWaterAt: (x: number, z: number) => boolean,
        private player: StatusTarget, private playerInWater: () => boolean) { }

    /** 主角被弄湿 seconds 秒（水蛙吐水）。已经湿着的取更长的剩余时间 */
    wetPlayer(seconds: number) {
        if (seconds > this.wetLeft) this.wetLeft = seconds;
    }

    /** 主角现在湿不湿（测试、HUD 用） */
    get playerIsWet(): boolean { return this.playerWet; }

    update(dt: number) {
        if (!(dt > 0)) return;
        if (this.wetLeft > 0) this.wetLeft = Math.max(0, this.wetLeft - dt);
        const wet = this.playerInWater() || this.wetLeft > 0;
        if (wet !== this.playerWet) {
            this.playerWet = wet;
            if (wet) this.status.applyEnv(this.player, "wet"); else this.status.clearEnv(this.player);
        }
        this.checkT -= dt;
        if (this.checkT > 0) return;
        this.checkT += ENV_CHECK_INTERVAL;
        if (this.checkT <= 0) this.checkT = ENV_CHECK_INTERVAL;
        for (const m of this.monsters()) {
            if (m.dead) continue;
            const inWater = this.inWaterAt(m.pos.x, m.pos.z);
            const s = this.status.stateOf(m);
            const isWet = !!s && s.env === "wet";
            if (inWater && !isWet) this.status.applyEnv(m, "wet");
            else if (!inWater && isWet) this.status.clearEnv(m);
        }
    }
}
