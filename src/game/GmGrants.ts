/**
 * GM 面板的"获取资源"按钮（测试用）：金币、素材、稀有素材、消耗品、经验、装备、药瓶。
 * 每个按钮是 core/Debug 的一个开关，get() 恒为 false（显示成灰色），点一下 set() 就给一次，和"重置引导"同一种用法。
 * 按钮显示在 ui/RenderDebugPanel（GM 面板）里。给完调 onGranted 出提示、刷新面板、请求保存（组装根接）。
 *
 * 不依赖 Laya，只通过结构接口碰背包、钱包、制作、经验和生存，tools/test/gmgrants.test.ts 直接测。
 */
import { registerToggle } from "../core/Debug";
import { SeededRng } from "../core/Rng";
import { ITEM_LEVEL_MAX, ITEM_LEVEL_MIN, Quality } from "../data/Items";
import { MATERIALS } from "../data/Materials";
import { CONSUMABLES } from "../data/Recipes";
import { ItemInstance } from "./items/Item";
import { generateItem } from "./items/ItemGen";

/** 每次给的数量 */
export const GM_GOLD = 1000;
export const GM_MATERIAL = 20;
export const GM_RARE = 5;
export const GM_CONSUMABLE = 5;

export interface GmGrantOptions {
    bag: {
        addMaterial(id: string, n: number): number;
        addItem(item: ItemInstance): boolean;
        allocUid(): number;
        readonly full: boolean;
    };
    wallet: { addGold(n: number): number };
    /** 消耗品（料理、药水）存在制作系统里 */
    consumables: { give(id: string, n: number): void };
    progression: { readonly level: number; readonly xp: number; readonly xpNeeded: number; readonly maxed: boolean; gain(n: number): { levelsGained: number } };
    /** 补满药瓶 */
    refillPotions: () => void;
    /** 每种素材实际加进背包后（组装根发 itemGained，收集任务照常计数）；count = 实际加了几个 */
    onMaterial?: (id: string, count: number) => void;
    /** 给完之后：text = 提示文字；levelUp = 升了级（组装根发 levelUp 事件） */
    onGranted?: (text: string, levelUp: boolean) => void;
    /** 装备随机的种子（不传用固定值；GM 装备不需要和存档一致） */
    seed?: number;
}

/** 按钮名（GM 面板里显示，也是测试里找按钮用的名字） */
export const GM_GRANT_NAMES = {
    gold: `金币 +${GM_GOLD}`,
    materials: `素材各 +${GM_MATERIAL}`,
    rares: `稀有素材各 +${GM_RARE}`,
    consumables: `料理药水各 +${GM_CONSUMABLE}`,
    level: "升 1 级",
    blue: "给蓝装",
    purple: "给紫装",
    potions: "补满药瓶",
} as const;

export class GmGrants {
    private unregister: (() => void)[] = [];
    private gearCount = 0;

    constructor(private readonly o: GmGrantOptions) {
        const btn = (name: string, fn: () => void) => this.unregister.push(registerToggle(name, () => false, () => fn()));
        btn(GM_GRANT_NAMES.gold, () => this.gold());
        btn(GM_GRANT_NAMES.materials, () => this.materials(false));
        btn(GM_GRANT_NAMES.rares, () => this.materials(true));
        btn(GM_GRANT_NAMES.consumables, () => this.consumables());
        btn(GM_GRANT_NAMES.level, () => this.levelUp());
        btn(GM_GRANT_NAMES.blue, () => this.gear("blue"));
        btn(GM_GRANT_NAMES.purple, () => this.gear("purple"));
        btn(GM_GRANT_NAMES.potions, () => { this.o.refillPotions(); this.done("药瓶补满了", false); });
    }

    destroy() {
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }

    gold() {
        this.o.wallet.addGold(GM_GOLD);
        this.done(`GM：金币 +${GM_GOLD}`, false);
    }

    /** rare = false：全部普通素材（含鱼）；true：全部稀有素材。满 999 的部分丢弃 */
    materials(rare: boolean) {
        const n = rare ? GM_RARE : GM_MATERIAL;
        let kinds = 0;
        for (const id of Object.keys(MATERIALS)) {
            if (!!MATERIALS[id].rare !== rare) continue;
            const got = n - this.o.bag.addMaterial(id, n);
            if (got > 0 && this.o.onMaterial) this.o.onMaterial(id, got);
            kinds++;
        }
        this.done(`GM：${rare ? "稀有素材" : "素材"} ${kinds} 种各 +${n}`, false);
    }

    consumables() {
        const ids = Object.keys(CONSUMABLES);
        for (const id of ids) this.o.consumables.give(id, GM_CONSUMABLE);
        this.done(`GM：料理、药水 ${ids.length} 种各 +${GM_CONSUMABLE}`, false);
    }

    /** 补够这一级剩下的经验（满级时不给） */
    levelUp() {
        const p = this.o.progression;
        if (p.maxed) { this.done("GM：已经满级", false); return; }
        const r = p.gain(Math.max(1, p.xpNeeded - p.xp));
        this.done(`GM：升到 ${p.level} 级`, r.levelsGained > 0);
    }

    /** 按主角等级随机一件指定品质的装备；背包满时不给 */
    gear(quality: Quality) {
        const bag = this.o.bag;
        if (bag.full) { this.done("GM：背包满了，没给装备", false); return; }
        const level = Math.max(ITEM_LEVEL_MIN, Math.min(ITEM_LEVEL_MAX, this.o.progression.level));
        const rng = new SeededRng(this.o.seed !== undefined ? this.o.seed : 0x6d17, this.gearCount++);
        const item = generateItem(rng, { uid: bag.allocUid(), level, quality });
        bag.addItem(item);
        this.done(`GM：给了一件 ${level} 级${quality === "blue" ? "蓝装" : "紫装"}`, false);
    }

    private done(text: string, levelUp: boolean) {
        if (this.o.onGranted) this.o.onGranted(text, levelUp);
    }
}
