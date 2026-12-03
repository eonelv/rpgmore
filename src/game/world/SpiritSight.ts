/**
 * 灵视（任务 5.2，设计 05 §4.4）：按键开关的纯逻辑。
 * - 开着时每秒消耗 SPIRIT_SIGHT_STAMINA_RATE 灵息；灵息不够（扣完 ≤0）时自动关闭。
 * - 开关时发 spiritSightToggled 事件（core/GameEvents）。
 * - 开/关状态不存档：读档默认关，不实现 Persistent。
 * - 只读 active 给隐身怪、隐藏宝箱、镜中客查询（显隐本身由 5.8、5.9、5.12 做）。
 *
 * 本类不碰格子、不碰寻路：灵桥、灵门的可走判断在 world/WorldConfig.isWalkableFor（能力掩码的 spiritSight 位）。
 * 开关时寻路缓存失效、冷色调画面由组装根做（见 docs/进度/5.2.md 集成说明）。
 * 不依赖 Laya。
 */
import { SPIRIT_SIGHT_STAMINA_RATE } from "../../data/Locomotion";
import { events } from "../../core/GameEvents";

/** 灵视消耗的灵息对象：只需要当前值。Player.stamina（game/actors/Stamina）满足这个形状，由组装根注入 */
export interface SpiritStamina {
    /** 当前灵息（点） */
    readonly value: number;
    /** 持续消耗：最多扣 amount（Stamina.drain，会打断恢复计时；直接写 value 不打断，灵视就等于免费） */
    drain(amount: number): number;
}

export class SpiritSight {
    /** 现在是否开着（只读；外部用 toggle 切换） */
    private on = false;
    /** 注入的灵息对象；没注入时开着不消耗（组装根接线前的安全默认） */
    private stamina: SpiritStamina | null = null;
    /** grant 给的免费灵视还剩几秒（0 = 没有）。期间不耗灵息，到时自动关 */
    private grantLeft = 0;
    /** grant 之前主角已经手动开着（耗灵息）：免费期到了不关，接着按正常规则耗灵息（5.C 复核 S6） */
    private grantKeep = false;

    /** 灵视是否开着。隐身怪、隐藏宝箱、镜中客只读这个 */
    get active(): boolean {
        return this.on;
    }

    /** 注入灵息对象（组装根在创建时调用一次）。换档重建时重新注入 */
    setStamina(stamina: SpiritStamina): void {
        this.stamina = stamina;
    }

    /**
     * 切换开关（V 键由组装根调这个）。
     * 灵息已经是 0 时不能打开（打开即耗尽，没有意义）；关闭不受限制。
     * 状态真的变了才发 spiritSightToggled。
     */
    toggle(): void {
        if (!this.on && this.stamina !== null && this.stamina.value <= 0) return;
        this.grantLeft = 0;   // 手动关掉免费灵视后，再开就按正常规则耗灵息
        this.grantKeep = false;
        this.setActive(!this.on);
    }

    /**
     * 免费灵视 sec 秒（5.9 镜中客的灵符）：不要求已获得灵视、不耗灵息，到时自动关。已经在免费期内时取较长的剩余时间。
     * 开关照常发 spiritSightToggled
     */
    grant(sec: number): void {
        if (!(sec > 0)) return;
        if (this.grantLeft <= 0) this.grantKeep = this.on;   // 已经在免费期内时沿用第一次记下的
        this.grantLeft = Math.max(this.grantLeft, sec);
        this.setActive(true);
    }

    /** 每帧推进 dt 秒：开着时按 SPIRIT_SIGHT_STAMINA_RATE 扣灵息，扣完（≤0）自动关闭 */
    update(dt: number): void {
        if (!this.on || !(dt > 0)) return;
        if (this.grantLeft > 0) {
            this.grantLeft -= dt;
            if (this.grantLeft <= 0) {
                this.grantLeft = 0;
                if (!this.grantKeep) this.setActive(false);
                this.grantKeep = false;
            }
            return;
        }
        if (this.stamina === null) return;
        const s = this.stamina;
        s.drain(SPIRIT_SIGHT_STAMINA_RATE * dt);
        if (s.value <= 0) this.setActive(false);
    }

    /** 改状态并发事件。状态没变什么都不做 */
    private setActive(on: boolean): void {
        if (this.on === on) return;
        this.on = on;
        events.emit("spiritSightToggled", { active: on });
    }
}
