/**
 * 首领机制的工厂（任务 5.9）：按首领 id 建对应的机制。3.6 的裂风狼王、焚枫者没有机制（返回 null），行为不变。
 * 纯逻辑，不依赖 Laya。
 */
import type { BossDef } from "../../../data/Bosses";
import type { BossMechanic } from "./BossMechanic";
import { ColdPoolDragon } from "./ColdPoolDragon";
import { MirrorGuest } from "./MirrorGuest";
import { ThunderRoc } from "./ThunderRoc";
import { VineMother } from "./VineMother";

/**
 * 建一个首领的机制；没有机制的首领返回 null。
 * rng：影响结果的随机（镜像站位、落雷散布），BossController 传 core/Rng 的 SeededRng（每个首领一条序列）
 */
export function createMechanic(def: BossDef, rng: () => number): BossMechanic | null {
    switch (def.id) {
        case "coldPoolDragon": return new ColdPoolDragon(def);
        case "vineMother": return new VineMother(def);
        case "mirrorGuest": return new MirrorGuest(def, rng);
        case "thunderRoc": return new ThunderRoc(def, rng);
        default: return null;
    }
}
