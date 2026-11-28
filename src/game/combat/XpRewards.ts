/**
 * 击杀经验：监听 monsterKilled，按怪物等级、经验倍数、是否精英给主角加经验；监听 bossKilled 给首领经验（批次 B 接线）。升级时发 levelUp。
 *
 * 为什么单独一个类：Game.ts 只做接线（实现计划 §4.1），"给多少经验、什么时候发 levelUp"是玩法规则，
 * Progression 本身又是不依赖 GameEvents 的纯逻辑（见 Progression.ts 文件头），所以放在这里。
 * 阶段 1 批次 A 接线时由规划者新增（计划修订 #52）。
 *
 * 怪物等级和精英标记在 1.4 之前事件里没有，按 STAGE1_MONSTER_LEVEL 和"非精英"处理（任务 1.1 的集成说明）。
 */
import { registerReadout } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import { bossXp } from "../../data/Balance";
import { bossDef } from "../../data/Bosses";
import { STAGE1_MONSTER_LEVEL, unitDef } from "../../data/Units";
import { Progression } from "./Progression";

export class XpRewards {
    private unregister: () => void;

    constructor(private progression: Progression) {
        events.on("monsterKilled", this, e => {
            const level = e.level !== undefined ? e.level : STAGE1_MONSTER_LEVEL;
            const r = progression.gainFromKill(level, unitDef(e.kind).xpMul, e.elite === true);
            if (r.levelsGained > 0) events.emit("levelUp", { level: progression.level });
        });
        // 首领经验（批次 B 接线，计划修订 #99）：首领本体不发 monsterKilled，经验在这里按 bossKilled 给
        events.on("bossKilled", this, e => {
            const def = bossDef(e.bossId);
            if (!def) return;
            const r = progression.gain(bossXp(def.level, e.first));
            if (r.levelsGained > 0) events.emit("levelUp", { level: progression.level });
        });
        const p = progression;
        this.unregister = registerReadout("等级", () =>
            `${p.level} 级 ${Math.floor(p.xp)}/${Math.floor(p.xpNeeded)}${p.realm > 0 ? ` 境界 ${p.realm}` : ""}`);
    }

    destroy() {
        events.offAll(this);
        this.unregister();
    }
}
