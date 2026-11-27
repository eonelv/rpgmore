/**
 * 事件 → 音效（阶段 1 批次 C 接线，任务 1.9 的集成说明）：监听 GameEvents，按事件内容选音效 ID 交给音频接口播放。
 * 游戏规则代码不直接调用音频（实现计划 §3.1 第 3 条），音频通过下面的只读接口注入，不 import core/Audio 的实例。
 *
 * | 事件 | 音效 |
 * |---|---|
 * | bowDraw | bowDraw |
 * | arrowFired | perfect ? perfectShot : arrowRelease |
 * | chargeFull | chargeFull |
 * | monsterHit | 命中音（crit → hitCrit，heavy → hitPierce，否则 hit）+ monsterHurt |
 * | monsterKilled | 命中音（同上）+ monsterDeath（击杀那一下没有 monsterHit） |
 * | playerHurt | playerHurt（dmg 为 0 时也播：怪物确实打中了） |
 * | levelUp | levelUp |
 * | itemGained（id 为金币） | coinPickup |
 *
 * 暂缺：playerDeath（需求单里的 death 还没有合成占位音）、翻滚、极限闪避、怪物前摇（S1 #38–#43，素材到位后在这里加）。
 */
import { events } from "../core/GameEvents";
import { GOLD_ID } from "../data/Drops";
import type { SfxId } from "../data/Audio";

/** 音频上这一层要用到的部分（core/Audio 的 AudioSystem 满足） */
export interface SfxPlayer {
    play(id: SfxId): boolean;
}

/** 命中音：暴击优先，其次重击（满蓄、完美射击），否则普通 */
export function hitSfx(e: { crit?: boolean; heavy?: boolean }): SfxId {
    return e.crit ? "hitCrit" : e.heavy ? "hitPierce" : "hit";
}

export class SfxRouter {
    constructor(private audio: SfxPlayer) {
        const a = audio;
        events.on("bowDraw", this, () => a.play("bowDraw"));
        events.on("arrowFired", this, e => a.play(e.perfect ? "perfectShot" : "arrowRelease"));
        events.on("chargeFull", this, () => a.play("chargeFull"));
        events.on("monsterHit", this, e => { a.play(hitSfx(e)); a.play("monsterHurt"); });
        events.on("monsterKilled", this, e => { a.play(hitSfx(e)); a.play("monsterDeath"); });
        events.on("playerHurt", this, () => a.play("playerHurt"));
        events.on("levelUp", this, () => a.play("levelUp"));
        events.on("itemGained", this, e => { if (e.id === GOLD_ID) a.play("coinPickup"); });
    }

    destroy() {
        events.offAll(this);
    }
}
