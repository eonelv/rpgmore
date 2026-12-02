/**
 * 制作配方表（任务 4.6）。来源：设计/10-采集与制作.md §4.1（制作台）、§4.2（配方示例）、§3.4（鱼的用途）；
 * 设计/13-家园营地.md §3（工坊 1 级 = 白~蓝，药炉要药师入住）；设计/03-装备与词条.md §3（品质）。
 *
 * - 制作台（CraftStation）：workshop 工坊、campfire 营火、furnace 药炉。id 和 data/Home 的建筑 id 一致，
 *   组装根直接用 home.level(station) 给等级；药炉不在 4.5 的建筑表里，level 返回 0（阶段 4 达不到，设计 13 §3）。
 * - 装备配方（工坊 1 级）：设计 10 §4.2 没给白~蓝装的具体配方，4.6 定：每个装备模板一张，长风原素材做白、绿装，
 *   蓝装要加赤枫丘的素材（"高级配方需要好几个区域的素材"，设计 10 §1）。产出等级 = min(主角等级, 配方的 maxLevel)，
 *   maxLevel 取素材所在区域等级段的上限（长风原 6、赤枫丘 12，data/Areas），符合"装备等级 = 区域等级"（设计 03 §5）。
 *   金币 4.6 定（设计没给）：白 200、绿 600、蓝 1500。
 * - 料理（营火）：烤鱼、草药汤照设计 10 §4.2。设计 10 §3.4 把料理算作"药水的一种"，料理和药水都是消耗品（CONSUMABLES）。
 * - 药水（药炉）：解毒药、解暑茶、灵息药、雷系增伤药照设计 10 §4.2；药炉阶段 4 没有，面板里显示为锁定。
 *   素材还没进 data/Materials 的用 PENDING_MATERIALS 给名字；补进素材表后从那里删掉。
 *   5.14 把芦根、霞草、萤芝、雪莲、银矿补进了素材表，已从 PENDING_MATERIALS 删掉。
 * - 5.14 加了御寒裘（设计 10 §4.2，做出授予 coldResist）。四区鱼的料理等普通鱼进素材表后再加。
 *   御寒裘·极、毒箭药、鞍具、避瘴香囊、沙漠头巾、小船、橙装不在本表，见 docs/进度/4.6.md、docs/进度/5.14.md。
 * - 5.20：配方可以标 locked（要先学会，Crafting.learn），learnFrom 写从哪学。阶段 5 只有御寒裘带 locked。
 * - 结果码和提示文字也放在这里，ui 不 import game 也能显示。
 *
 * 纯数据 + 纯函数，不依赖 Laya；只 import data/。
 */
import { ITEM_TEMPLATES, QUALITIES, Quality } from "./Items";
import { MATERIALS } from "./Materials";

// ───────────────────────── 制作台 ─────────────────────────

/** 制作台 id（和 data/Home 的建筑 id 一致；furnace 是将来的药炉） */
export type CraftStation = "workshop" | "campfire" | "furnace";

export interface CraftStationDef {
    readonly id: CraftStation;
    /** 显示名，也是制作面板的页签名 */
    readonly name: string;
    /** 没有这个制作台（等级 0）时的说明 */
    readonly why: string;
}

/** 制作台表，按面板页签顺序 */
export const CRAFT_STATIONS: readonly CraftStationDef[] = [
    { id: "workshop", name: "工坊", why: "在家园建好工坊" },
    { id: "campfire", name: "营火", why: "家园开放后才有营火" },
    { id: "furnace", name: "药炉", why: "迷雾林守林人小屋的药师入住家园后（阶段 5）" },
];

/** 按 id 取制作台；不存在返回 null */
export function craftStation(id: string): CraftStationDef | null {
    for (const s of CRAFT_STATIONS) if (s.id === id) return s;
    return null;
}

/** 面板页签的文字（和 CRAFT_STATIONS 同序） */
export const CRAFT_TABS: readonly string[] = CRAFT_STATIONS.map(s => s.name);

/** 从某个制作台打开面板时选第几页 */
export function craftTabFor(station: CraftStation): number {
    const i = CRAFT_STATIONS.findIndex(s => s.id === station);
    return i < 0 ? 0 : i;
}

// ───────────────────────── 素材 ─────────────────────────

/** "任意鱼"（设计 10 §4.2 烤鱼）：扣的时候按素材表顺序从非稀有的鱼里扣 */
export const ANY_FISH = "anyFish";
export const ANY_FISH_NAME = "任意鱼";

/**
 * 药炉配方用到、但还不在 data/Materials 里的素材（id → 显示名）。后续任务把它们补进素材表时请用这些 id，
 * 补完后从这里删掉（tools/test/crafting.test.ts 检查：配方的每个素材要么在素材表里，要么在这里，不能两边都有）
 */
export const PENDING_MATERIALS: Readonly<Record<string, string>> = {
    poisonHerb: "毒草",
    seabuckthorn: "沙棘",
};

/** 一项素材消耗：素材 id 或 ANY_FISH */
export interface RecipeMat {
    readonly id: string;
    readonly count: number;
}

/** 组合素材（ANY_FISH）对应的具体素材 id，按素材表顺序；不是组合素材返回 null */
export function anyMatIds(id: string): string[] | null {
    if (id !== ANY_FISH) return null;
    return Object.keys(MATERIALS).filter(k => MATERIALS[k].category === "fish" && !MATERIALS[k].rare);
}

/** 素材显示名（组合素材、待补素材也能显示；都不认识时显示 id） */
export function recipeMatName(id: string): string {
    if (id === ANY_FISH) return ANY_FISH_NAME;
    if (Object.prototype.hasOwnProperty.call(MATERIALS, id)) return MATERIALS[id].name;
    if (Object.prototype.hasOwnProperty.call(PENDING_MATERIALS, id)) return PENDING_MATERIALS[id];
    return id;
}

// ───────────────────────── 消耗品（料理、药水） ─────────────────────────

export interface ConsumableDef {
    /** id，也是图标文件名 icon_<id>.png 的一部分（素材需求 S4 §3）；存在素材袋里，不要改名 */
    readonly id: string;
    readonly name: string;
    /** 效果说明（设计 10 §4.2）。效果本身阶段 4 还没有实现，见 docs/进度/4.6.md */
    readonly desc: string;
}

/** 消耗品表 */
export const CONSUMABLES: Readonly<Record<string, ConsumableDef>> = {
    food_grilledFish: { id: "food_grilledFish", name: "烤鱼", desc: "回 30% 生命" },
    food_herbSoup: { id: "food_herbSoup", name: "草药汤", desc: "脱战回血 ×2，10 分钟" },
    potion_antidote: { id: "potion_antidote", name: "解毒药", desc: "免疫毒 3 分钟" },
    potion_coolTea: { id: "potion_coolTea", name: "解暑茶", desc: "免疫酷热 10 分钟" },
    potion_spirit: { id: "potion_spirit", name: "灵息药", desc: "灵息上限 +50，10 分钟" },
    potion_thunderDmg: { id: "potion_thunderDmg", name: "雷系增伤药", desc: "雷伤 +20%，10 分钟" },
    // 5.14：御寒裘（设计 10 §4.2）。做出后授予 coldResist（配方的 grants 字段），这里的消耗品只是产出的占位。
    // 四区鱼的料理（鱼汤、夜视汤、霞光汤、寒冰汤）不在本任务：它们的素材是普通鱼，现在只登记在 data/Fish，
    // 还没进 MATERIALS（见 Materials.ts 的说明），接线把普通鱼补进素材表后再加这些料理配方，见 docs/进度/5.14.md
    coldCoat: { id: "coldCoat", name: "御寒裘", desc: "御寒 1 级" },
};

/** 按 id 取消耗品；不存在返回 null */
export function consumableDef(id: string): ConsumableDef | null {
    return Object.prototype.hasOwnProperty.call(CONSUMABLES, id) ? CONSUMABLES[id] : null;
}

/** 消耗品图标 URL（gen/icons/consumable/，64×64；还没出图的由格子画品质色方块代替） */
export function consumableIcon(id: string): string {
    return `gen/icons/consumable/icon_${id}.png`;
}

// ───────────────────────── 配方 ─────────────────────────

/** 产出：一件装备（按品质随机生成词条），或若干个消耗品 */
export type RecipeOutput =
    | { readonly kind: "equip"; readonly templateId: string; readonly quality: Quality; readonly maxLevel: number }
    | { readonly kind: "consumable"; readonly id: string; readonly count: number };

export interface RecipeDef {
    /** 配方 id，唯一 */
    readonly id: string;
    readonly station: CraftStation;
    /** 需要的制作台等级（工坊 1 级 = 白~蓝，设计 13 §3） */
    readonly stationLevel: number;
    readonly mats: readonly RecipeMat[];
    /** 金币（设计没给的为 0） */
    readonly gold: number;
    readonly output: RecipeOutput;
    /**
     * 做出后授予的能力 id（data/Abilities 的 ABILITY_BITS 的键）。不写 = 不授予。
     * 5.14 加：御寒裘授予 coldResist。谁来调用见 docs/进度/5.14.md 集成说明
     */
    readonly grants?: string;
    /**
     * 5.20（计划修订 #115）：true = 要先学会才能做（Crafting.learn）。不写 = 一开始就会，行为和以前一样。
     * 阶段 5 只有御寒裘带它（任务 cross6 完成时教会）
     */
    readonly locked?: boolean;
    /** 5.20：锁定时面板上写从哪学（不写时显示 craftText("locked")） */
    readonly learnFrom?: string;
}

/** 装备配方的金币（4.6 定，设计 10、16 没给）：按品质 */
export const EQUIP_CRAFT_GOLD: Readonly<Partial<Record<Quality, number>>> = { white: 200, green: 600, blue: 1500 };
/** 长风原、赤枫丘素材做的装备的等级上限（data/Areas 的等级段上限） */
const CHANGFENG_MAX = 6;
const CHIFENG_MAX = 12;

function equip(id: string, templateId: string, quality: Quality, maxLevel: number, mats: RecipeMat[]): RecipeDef {
    return { id, station: "workshop", stationLevel: 1, mats, gold: EQUIP_CRAFT_GOLD[quality] ?? 0, output: { kind: "equip", templateId, quality, maxLevel } };
}

function brew(id: string, station: CraftStation, out: string, mats: RecipeMat[]): RecipeDef {
    return { id, station, stationLevel: 1, mats, gold: 0, output: { kind: "consumable", id: out, count: 1 } };
}

/** 配方表，按面板里的显示顺序（同一制作台内从低品质到高品质） */
export const RECIPES: readonly RecipeDef[] = [
    // 工坊：白装（长风原素材）
    equip("bow_hunter_white", "bow_hunter", "white", CHANGFENG_MAX, [{ id: "oak", count: 10 }, { id: "wolfHide", count: 2 }]),
    equip("armor_cloth_white", "armor_cloth", "white", CHANGFENG_MAX, [{ id: "wolfHide", count: 4 }, { id: "plantain", count: 4 }]),
    equip("trinket_ring_white", "trinket_ring", "white", CHANGFENG_MAX, [{ id: "copper", count: 6 }]),
    // 工坊：绿装（长风原素材）
    equip("bow_longwind_green", "bow_longwind", "green", CHANGFENG_MAX, [{ id: "oak", count: 20 }, { id: "wolfHide", count: 6 }, { id: "copper", count: 4 }]),
    equip("armor_leather_green", "armor_leather", "green", CHANGFENG_MAX, [{ id: "wolfHide", count: 12 }, { id: "copper", count: 4 }]),
    equip("trinket_charm_green", "trinket_charm", "green", CHANGFENG_MAX, [{ id: "copper", count: 10 }, { id: "plantain", count: 6 }]),
    // 工坊：蓝装（长风原 + 赤枫丘素材）
    equip("bow_longwind_blue", "bow_longwind", "blue", CHIFENG_MAX,
        [{ id: "maple", count: 20 }, { id: "oak", count: 10 }, { id: "boarBristle", count: 6 }, { id: "copper", count: 8 }]),
    equip("armor_leather_blue", "armor_leather", "blue", CHIFENG_MAX,
        [{ id: "boarBristle", count: 12 }, { id: "wolfHide", count: 10 }, { id: "copper", count: 8 }]),
    equip("trinket_charm_blue", "trinket_charm", "blue", CHIFENG_MAX,
        [{ id: "copper", count: 15 }, { id: "daisy", count: 8 }, { id: "plantain", count: 8 }]),
    // 营火：料理（设计 10 §4.2）
    brew("grilledFish", "campfire", "food_grilledFish", [{ id: ANY_FISH, count: 2 }]),
    brew("herbSoup", "campfire", "food_herbSoup", [{ id: "plantain", count: 3 }, { id: "crucian", count: 1 }]),
    // 药炉：药水（设计 10 §4.2；阶段 4 没有药炉）
    brew("antidote", "furnace", "potion_antidote", [{ id: "poisonHerb", count: 2 }, { id: "reedRoot", count: 2 }]),
    brew("coolTea", "furnace", "potion_coolTea", [{ id: "seabuckthorn", count: 2 }, { id: "glowGrass", count: 1 }]),
    brew("spiritPotion", "furnace", "potion_spirit", [{ id: "glowcap", count: 1 }, { id: "snowLotus", count: 2 }]),
    brew("thunderPotion", "furnace", "potion_thunderDmg", [{ id: "thunderCrystal", count: 1 }, { id: "silver", count: 2 }]),
    // 5.14：御寒裘（设计 10 §4.2）。产出是消耗品占位（没有装备模板），做出后按 grants 授予御寒 1 级
    // 5.20：要先学会（任务"御寒的方子" cross6 教会，计划修订 #115）
    { id: "coldCoat", station: "workshop", stationLevel: 1, gold: 0, grants: "coldResist",
        locked: true, learnFrom: "龙脊驿老裁缝传授",
        mats: [{ id: "snowWolfHide", count: 6 }, { id: "wolfHide", count: 10 }, { id: "silver", count: 5 }],
        output: { kind: "consumable", id: "coldCoat", count: 1 } },
];

/** 按 id 取配方；不存在返回 null */
export function recipe(id: string): RecipeDef | null {
    for (const r of RECIPES) if (r.id === id) return r;
    return null;
}

/** 某个制作台的配方，按表的顺序 */
export function recipesAt(station: CraftStation): RecipeDef[] {
    return RECIPES.filter(r => r.station === station);
}

/** 配方的显示名：装备 = 模板名，消耗品 = 消耗品名 */
export function recipeName(r: RecipeDef): string {
    const o = r.output;
    if (o.kind === "equip") return Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, o.templateId) ? ITEM_TEMPLATES[o.templateId].name : o.templateId;
    const c = consumableDef(o.id);
    return c ? c.name : o.id;
}

/** 配方产出的品质名（装备）；消耗品为空串 */
export function recipeQualityName(r: RecipeDef): string {
    return r.output.kind === "equip" ? QUALITIES[r.output.quality].name : "";
}

// ───────────────────────── 随机 ─────────────────────────

/**
 * 制作装备的随机用途常量（core/Rng 的约定：salt = 世界 SEED + 每种用途一个固定常量，和 ItemGen 的 ITEM_GEN_SALT、掉落的 LOOT_SALT 都不同）。
 * game/items/Crafting 用 new SeededRng(SEED + CRAFT_SALT, 第几次制作装备) 生成
 */
export const CRAFT_SALT = 460101;

// ───────────────────────── 结果码和提示 ─────────────────────────

/**
 * 制作的结果：ok；unknown 没有这个配方；station 制作台没有或等级不够；noMats 素材不够；noGold 金币不够；
 * bagFull 背包装备格满了（装备）；stackFull 这种消耗品已经放满 999 个；locked 配方要先学会（5.20）
 */
export type CraftResult = "ok" | "unknown" | "station" | "noMats" | "noGold" | "bagFull" | "stackFull" | "locked";

/** 5.20：没学会的配方在制作面板上的按钮文字 */
export const RECIPE_LOCKED_BUTTON = "未学会";

/** 结果提示。r = station 时用 def 说明缺哪个制作台 */
export function craftText(r: CraftResult, def: RecipeDef | null = null): string {
    switch (r) {
        case "ok": {
            if (!def) return "做好了";
            const q = recipeQualityName(def);
            return `做好了：${q ? q + " " : ""}${recipeName(def)}`;
        }
        case "unknown": return "没有这个配方";
        case "station": {
            const s = def ? craftStation(def.station) : null;
            if (!s || !def) return "制作台条件不满足";
            return def.stationLevel > 1 ? `需要${s.name} ${def.stationLevel} 级` : `需要${s.name}：${s.why}`;
        }
        case "noMats": return "素材不够";
        case "noGold": return "金币不够";
        case "bagFull": return "背包满了";
        case "stackFull": return "这种东西已经放满了（上限 999）";
        case "locked": return "还没学会这个配方";
    }
}
