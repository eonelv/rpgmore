/**
 * 掉落模拟（任务 2.3；设计 16 §8 验收）：
 * 1. 每种来源各模拟 1 万次掉落，统计每次抽取的品质分布，和设计 16 §3.2 的表格比较，误差（百分点）要 < 1。
 *    普通怪另外统计"抽取次数"（设计 0.15 = 15% 抽 1 次）；它的品质分布按约 1 万件装备统计（见下面的注释）。防脸黑会抬高精英的紫装比例，所以精英分两种统计：
 *    不带计数器（每次都是 0，对照设计表格）和带计数器（连续掉落，看防脸黑后的实际比例，只打印）。
 * 2. 等级差：玩家比区域高 10 级时，1 万次普通怪和精英不出白绿装。
 * 3. 30 级 1 小时金币流（设计 16 §4）：产出按 §4 的表（普通怪和精英、宝箱用 rollDrop / rollSourceDrop 实际模拟，
 *    任务和出售按表里的常数），消耗按"强化 2 次 + 药水"，结果应为净流入。
 *
 * 只调用 src/data/Drops.ts 的纯函数，固定种子，结果每次相同。任一项不通过时退出码为 1。
 * 用法：cd tools && npm run dropsim
 */
import {
    DROP_SOURCES, DropSource, LOOT_SALT, SOURCE_TABLES, newDropResult, rollDrop, rollSourceDrop,
} from "../src/data/Drops.ts";
import { QUALITY_ORDER, Quality } from "../src/data/Items.ts";
import { SEED } from "../src/world/WorldConfig.ts";

const SALT = SEED + LOOT_SALT;
const N = 10000;
/** 品质分布允许的误差（百分点），设计 16 §8 */
const TOL_PCT = 1;
let failed = 0;

function pct(x: number): string { return (x * 100).toFixed(2).padStart(6); }

/** 一个来源 N 次掉落的品质统计。pity = true 时把计数器带到下一次（真实游戏的情况） */
function simSource(src: DropSource, level: number, carryPity: boolean, drops = N) {
    const out = newDropResult();
    const cnt: Record<Quality, number> = { white: 0, green: 0, blue: 0, purple: 0, orange: 0 };
    let items = 0, dropsWithItem = 0, pity = 0;
    for (let i = 0; i < drops; i++) {
        const ctx = { playerLevel: level, pity: carryPity ? pity : 0 };
        if (src === "normal" || src === "elite") rollDrop("wolf", level, src === "elite", i, 1, SALT, out, ctx);
        else rollSourceDrop(src, level, i, 1, SALT, out, ctx);
        pity = out.pity;
        if (out.itemCount > 0) dropsWithItem++;
        for (let k = 0; k < out.itemCount; k++) { cnt[out.items[k].quality]++; items++; }
    }
    return { cnt, items, dropsWithItem };
}

console.log(`== 品质分布（每种来源 ${N} 次，30 级，固定种子）==`);
console.log("件数     白%     绿%     蓝%     紫%     橙%   最大误差  来源");
for (const src of DROP_SOURCES) {
    const t = SOURCE_TABLES[src];
    // 普通怪只有 15% 掉装备：1 万次掉落只有约 1500 件，品质误差的标准差约 0.7 个百分点，按 1% 判断不可靠；
    // 所以品质分布按 1 万 / 0.15 次掉落（约 1 万件）统计，抽取率另外按 1 万次掉落统计
    const r = simSource(src, 30, false, Math.ceil(N / Math.min(1, t.rolls)));
    let total = 0;
    for (const q of QUALITY_ORDER) total += t.quality[q];
    // 首杀有保底：保底会把一部分蓝装改成紫装，按"每次抽取"的表格比较不成立；保底的效果单独检查（每次至少 1 件紫）
    let maxErr = 0;
    const cols: string[] = [];
    for (const q of QUALITY_ORDER) {
        const got = r.items ? r.cnt[q] / r.items : 0;
        const want = t.quality[q] / total;
        if (!t.guaranteed) maxErr = Math.max(maxErr, Math.abs(got - want) * 100);
        cols.push(pct(got));
    }
    const ok = maxErr < TOL_PCT;
    if (!ok) failed++;
    const errText = t.guaranteed ? "  保底" : maxErr.toFixed(2).padStart(6);
    console.log(`${String(r.items).padStart(5)} ${cols.join("  ")}   ${errText}  ${t.name}${ok ? "" : "  ✗ 超过 1%"}`);
    if (src === "normal") {
        const rate = simSource(src, 30, false).dropsWithItem / N;
        const err = Math.abs(rate - t.rolls) * 100;
        if (err >= TOL_PCT) failed++;
        console.log(`  普通怪抽取率 ${pct(rate)}%（设计 15%），误差 ${err.toFixed(2)}${err < TOL_PCT ? "" : "  ✗"}`);
    }
}

// 首杀保底：每次至少 1 件紫
{
    const out = newDropResult();
    let bad = 0;
    for (let i = 0; i < N; i++) {
        rollSourceDrop("bossFirst", 30, i, 1, SALT, out);
        let has = false;
        for (let k = 0; k < out.itemCount; k++) if (out.items[k].quality === "purple") has = true;
        if (!has || out.itemCount !== 3) bad++;
    }
    if (bad) failed++;
    console.log(`区域首领首杀保底：${N} 次中没有紫装或件数不是 3 的有 ${bad} 次${bad ? "  ✗" : "（通过）"}`);
}

// 精英带防脸黑计数器
{
    const r = simSource("elite", 30, true);
    console.log(`精英（连续掉落、带防脸黑）：紫装 ${pct(r.cnt.purple / r.items)}%（设计表格 7%，防脸黑后会高一些）`);
    const out = newDropResult();
    let pity = 0, run = 0, maxRun = 0;
    for (let i = 0; i < N; i++) {
        rollDrop("wolf", 30, true, i, 2, SALT, out, { pity });
        pity = out.pity;
        let purple = false;
        for (let k = 0; k < out.itemCount; k++) if (out.items[k].quality === "purple") purple = true;
        run = purple ? 0 : run + 1;
        maxRun = Math.max(maxRun, run);
    }
    if (maxRun > 8) failed++;
    console.log(`  最长连续无紫：${maxRun} 次（应 ≤ 8）${maxRun > 8 ? "  ✗" : ""}`);
}

// 等级差
{
    const out = newDropResult();
    let junk = 0, converted = 0, convGold = 0;
    for (const elite of [false, true]) {
        for (let i = 0; i < N; i++) {
            rollDrop("wolf", 20, elite, i, 3, SALT, out, { playerLevel: 30 });
            for (let k = 0; k < out.itemCount; k++) if (out.items[k].quality === "white" || out.items[k].quality === "green") junk++;
            converted += out.convertedCount;
            convGold += out.convertedGold;
        }
    }
    if (junk) failed++;
    console.log(`\n== 等级差（30 级玩家在 20 级区域，普通怪和精英各 ${N} 次）==`);
    console.log(`白绿装 ${junk} 件${junk ? "  ✗" : "（通过）"}；换成金币 ${converted} 件，共 ${convGold} 金币（平均 ${(convGold / Math.max(1, converted)).toFixed(1)}）`);
}

// ── 30 级 1 小时金币流（设计 16 §4） ──
{
    const L = 30;
    /** 设计 16 §4：1 小时约 150 只普通怪 */
    const NORMAL_PER_HOUR = 150;
    /** 2.3 定：1 小时 10 只精英 + 2 个精英营地宝箱（设计 16 §4 合计 2000） */
    const ELITE_PER_HOUR = 10;
    const CAMP_PER_HOUR = 2;
    /** 设计 16 §4 表里的常数项 */
    const QUEST_GOLD = 2500, SELL_GOLD = 1500;
    /**
     * 消耗：按设计 16 §4 消耗表"强化 +5 → +6（30 级装备）3000"算 2 次（§4"每小时的收入够强化 2~3 次"取下限），
     * 药水 10 瓶 × 175（表里 50~300 取中）。注意：同节的公式 1000 × 1.1^5 = 1611，和表里的 3000 不一致，
     * 这里取较贵的表值（更保守），不一致记在进度/2.3.md 的已知问题里
     */
    const ENHANCE_COST = 3000, ENHANCES = 2;
    const POTIONS = 10, POTION_COST = 175;
    const HOURS = 20;   // 模拟 20 个小时取平均，减少随机波动
    const out = newDropResult();
    let normal = 0, elite = 0, camp = 0, kills = 0;
    for (let h = 0; h < HOURS; h++) {
        for (let i = 0; i < NORMAL_PER_HOUR; i++) normal += rollDrop("wolf", L, false, kills++, h, SALT, out).gold;
        for (let i = 0; i < ELITE_PER_HOUR; i++) elite += rollDrop("imp", L, true, kills++, h, SALT, out).gold;
        for (let i = 0; i < CAMP_PER_HOUR; i++) camp += rollSourceDrop("eliteCamp", L, kills++, h, SALT, out).gold;
    }
    normal /= HOURS; elite /= HOURS; camp /= HOURS;
    const income = normal + elite + camp + QUEST_GOLD + SELL_GOLD;
    const spend = ENHANCE_COST * ENHANCES + POTIONS * POTION_COST;
    console.log(`\n== 30 级 1 小时金币流（设计 16 §4，${HOURS} 小时平均）==`);
    console.log(`产出：普通怪 ${NORMAL_PER_HOUR} 只 ${normal.toFixed(0)}（设计 3000）；精英 ${ELITE_PER_HOUR} 只 ${elite.toFixed(0)} + 营地宝箱 ${CAMP_PER_HOUR} 个 ${camp.toFixed(0)} = ${(elite + camp).toFixed(0)}（设计 2000）；`
        + `任务、悬赏 ${QUEST_GOLD}；出售、分解 ${SELL_GOLD}；合计 ${income.toFixed(0)}（设计约 9000）`);
    console.log(`消耗：强化 +5→+6 ${ENHANCE_COST} × ${ENHANCES}、药水 ${POTIONS} × ${POTION_COST}；合计 ${spend}`);
    const net = income - spend;
    if (!(net > 0)) failed++;
    const rel = (x: number, want: number) => Math.abs(x - want) / want;
    if (rel(normal, 3000) > 0.05 || rel(elite + camp, 2000) > 0.1) { failed++; console.log("  ✗ 普通怪或精英、宝箱的产出偏离设计 16 §4"); }
    console.log(`净流入 ${net.toFixed(0)}${net > 0 ? "（为正，通过）" : "  ✗ 不是净流入"}`);
}

if (failed) {
    console.log(`\n${failed} 项不通过`);
    process.exit(1);
}
console.log("\n全部通过");
