/**
 * 装备随机生成（设计 03 §2–§4.2）。任务 2.1 新建。
 *
 * - generateItem(rng, opts)：只用传入的确定性随机源（core/Rng 的 SeededRng 或同结构对象），不用 Math.random
 *   （实现计划 §3.1 第 1 条）。同一个种子、同样的 opts 永远得到同样的装备。
 * - 抽取顺序固定：部位（未指定时）→ 模板（未指定时）→ 主属性组合（饰品三选一）→ 每条数值词条（选词条、取值各一个数）→ 玩法词条。
 *   以后加步骤只能加在最后，否则同一种子的旧结果会变。
 * - 唯一 id（uid）由调用方传入，生成器不分配。约定（给 2.2）：背包存一个计数器 nextUid（从 1 开始，随背包存档），
 *   每生成一件装备取 nextUid 后 +1；读档时 nextUid 取 max(存档值, 现有最大 uid + 1)，防止坏档造成重复。
 *   uid 只要求在同一存档内唯一，和随机种子无关。
 * - 随机源的约定（给 2.3）：new SeededRng(SEED + ITEM_GEN_SALT, stream)，stream 用掉落的种子键（例如 rollDrop 的混合值 + 抽取序号），
 *   同一次掉落的多件装备可以共用一个 SeededRng 依次生成。
 *
 * 纯逻辑，不依赖 Laya；只 import data/ 和同目录的 Item.ts。
 */
import {
    ITEM_LEVEL_MAX, ITEM_LEVEL_MIN, ItemSlot, MAIN_OPTIONS, QUALITIES, Quality, SLOTS, SLOT_IDS, isQuality, isSlot,
    itemTemplate, templatesOfSlot,
} from "../../data/Items";
import { PLAY_AFFIXES, STAT_AFFIXES, affixValueAt, playAffixPool, statAffixPool } from "../../data/Affixes";
import { AffixRoll, ItemInstance } from "./Item";

/** 随机源：每次返回 [0,1) 的数。core/Rng 的 SeededRng 满足这个接口 */
export interface ItemRng {
    next(): number;
}

/**
 * 装备生成随机的用途常量。core/Rng 的约定是 salt = 世界 SEED + 每种用途一个固定常量（和 data/Drops 的 LOOT_SALT 不同）；
 * 调用方用 new SeededRng(SEED + ITEM_GEN_SALT, stream)
 */
export const ITEM_GEN_SALT = 210101;

/** generateItem 的参数 */
export interface GenerateItemOptions {
    /** 唯一 id（正整数），由背包分配 */
    uid: number;
    /** 装备等级；取整并截断到 1~ITEM_LEVEL_MAX */
    level: number;
    quality: Quality;
    /** 指定部位；不指定时按部位权重随机 */
    slot?: ItemSlot;
    /** 指定模板；不指定时在部位的模板里随机。和 slot 同时给出时必须一致 */
    templateId?: string;
}

/** 按权重从 ids 里选一个；r ∈ [0,1)。ids 非空 */
function pickWeighted(ids: readonly string[], weight: (id: string) => number, r: number): string {
    let total = 0;
    for (const id of ids) total += weight(id);
    let x = r * total;
    for (const id of ids) {
        x -= weight(id);
        if (x < 0) return id;
    }
    return ids[ids.length - 1];
}

/** 从 ids 里等概率选一个；r ∈ [0,1)。ids 非空 */
function pickUniform<T>(ids: readonly T[], r: number): T {
    return ids[Math.min(ids.length - 1, Math.floor(r * ids.length))];
}

/**
 * 随机生成一件装备。参数错误（uid 不是正整数、等级不是有限数、品质/部位/模板未知、部位和模板不一致）抛异常：
 * 这些是调用方的程序错误，不是玩家数据。
 * 词条不重复；词条池不够时少出（阶段 2 的词条池都够，configCheck 检查）。
 */
export function generateItem(rng: ItemRng, opts: GenerateItemOptions): ItemInstance {
    if (!(isFinite(opts.uid) && opts.uid >= 1 && Math.floor(opts.uid) === opts.uid)) throw new Error(`generateItem：uid 应为正整数，现为 ${opts.uid}`);
    if (!isFinite(opts.level)) throw new Error(`generateItem：等级应为有限数，现为 ${opts.level}`);
    if (!isQuality(opts.quality)) throw new Error(`generateItem：未知品质 ${opts.quality}`);
    if (opts.slot !== undefined && !isSlot(opts.slot)) throw new Error(`generateItem：未知部位 ${opts.slot}`);
    const level = Math.min(ITEM_LEVEL_MAX, Math.max(ITEM_LEVEL_MIN, Math.floor(opts.level)));
    const q = QUALITIES[opts.quality];

    // 部位和模板
    let slot: ItemSlot;
    let templateId: string;
    if (opts.templateId !== undefined) {
        const tpl = itemTemplate(opts.templateId);
        if (!tpl) throw new Error(`generateItem：未知模板 ${opts.templateId}`);
        if (opts.slot !== undefined && opts.slot !== tpl.slot) throw new Error(`generateItem：模板 ${tpl.id} 的部位是 ${tpl.slot}，不是 ${opts.slot}`);
        slot = tpl.slot;
        templateId = tpl.id;
    } else {
        slot = opts.slot !== undefined ? opts.slot : pickWeighted(SLOT_IDS, (id) => SLOTS[id as ItemSlot].dropWeight, rng.next()) as ItemSlot;
        const tpls = templatesOfSlot(slot);
        if (tpls.length === 0) throw new Error(`generateItem：部位 ${slot} 没有模板`);
        templateId = pickUniform(tpls, rng.next());
    }

    // 主属性组合（只有一个选项时不消耗随机数）
    const options = SLOTS[slot].mainOptions;
    const mainOption = options.length === 1 ? options[0] : pickUniform(options, rng.next());
    const mainStats = MAIN_OPTIONS[mainOption].map((p) => p.stat);

    // 数值词条：不放回抽取
    const pool = statAffixPool(slot, mainStats);
    const affixes: AffixRoll[] = [];
    for (let i = 0; i < q.statAffixes && pool.length > 0; i++) {
        const id = pickWeighted(pool, (a) => STAT_AFFIXES[a].weight, rng.next());
        pool.splice(pool.indexOf(id), 1);
        affixes.push({ id, value: affixValueAt(STAT_AFFIXES[id], level, rng.next()), boosts: 0 });
    }

    // 玩法词条
    const playPool = playAffixPool(slot);
    const playAffixes: string[] = [];
    for (let i = 0; i < q.playAffixes && playPool.length > 0; i++) {
        const id = pickWeighted(playPool, (a) => PLAY_AFFIXES[a].weight, rng.next());
        playPool.splice(playPool.indexOf(id), 1);
        playAffixes.push(id);
    }

    return { uid: opts.uid, templateId, slot, level, quality: opts.quality, mainOption, affixes, playAffixes, enhance: 0, rerolls: 0 };
}
