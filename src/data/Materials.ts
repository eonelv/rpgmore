/**
 * 素材定义表。来源：设计/10-采集与制作.md §3.1（普通素材按区域）。任务 1.6 新建。
 *
 * 阶段 1 只放掉落会用到的长风原普通素材（橡木、车前草、铜矿、狼皮）。4.3 补上鲫鱼、赤枫丘的普通素材和
 * 风铃草、枫心木两种稀有素材。5.14 补上明月湖、迷雾林、栖霞谷、苍龙岭的普通素材和稀有素材（设计 10 §3.1、§3.2）；
 * 落日原往后的区域、四域素材由后续任务补齐。
 * 素材在阶段 1 只计数（game/items/Wallet），不进背包（背包在 2.2）。
 *
 * 只依赖 core/Types 以下（实现计划 §2.1），不依赖 Laya。
 */

/** 素材类别（设计 10 §3.1 的列） */
export type MaterialCategory = "wood" | "herb" | "ore" | "hide" | "fish";

/** 素材定义 */
export interface MaterialDef {
    /** 素材 id，和表的键相同；存档里用它计数，不要改名 */
    readonly id: string;
    /** 显示名 */
    readonly name: string;
    /** 所属区域（设计 10 §3.1 的行） */
    readonly area: string;
    /** 类别 */
    readonly category: MaterialCategory;
    /** 稀有素材（设计 10 §3.2：只在指定地点、满足天气或时段条件时出现）；不写按普通素材 */
    readonly rare?: boolean;
}

/** 素材表，键是素材 id */
export const MATERIALS: Readonly<Record<string, MaterialDef>> = {
    oak: { id: "oak", name: "橡木", area: "长风原", category: "wood" },
    plantain: { id: "plantain", name: "车前草", area: "长风原", category: "herb" },
    copper: { id: "copper", name: "铜矿", area: "长风原", category: "ore" },
    wolfHide: { id: "wolfHide", name: "狼皮", area: "长风原", category: "hide" },
    // 4.3 补齐：长风原的鲫鱼（钓鱼，4.4），赤枫丘的普通素材（设计 10 §3.1），两个稀有素材（设计 10 §3.2）
    crucian: { id: "crucian", name: "鲫鱼", area: "长风原", category: "fish" },
    maple: { id: "maple", name: "枫木", area: "赤枫丘", category: "wood" },
    daisy: { id: "daisy", name: "野菊", area: "赤枫丘", category: "herb" },
    boarBristle: { id: "boarBristle", name: "猪鬃", area: "赤枫丘", category: "hide" },
    creekFish: { id: "creekFish", name: "溪鱼", area: "赤枫丘", category: "fish" },
    windbell: { id: "windbell", name: "风铃草", area: "长风原", category: "herb", rare: true },
    mapleHeart: { id: "mapleHeart", name: "枫心木", area: "赤枫丘", category: "wood", rare: true },
    // 5.14 补齐：明月湖、迷雾林、栖霞谷、苍龙岭的普通素材（设计 10 §3.1）。
    // id 沿用 tools/gen/ui_placeholder.py 已出图的名字（Recipes.ts 的 PENDING_MATERIALS 也用了其中几个，补进来后从那里删掉）。
    // 普通鱼（湖鲤、银鱼、盲鱼、霞鳟、冰鱼）只登记在 data/Fish 的 FISH_STAGE5，不进素材表：进素材表会改变
    // anyMatIds("anyFish")（现在被 tools/test/crafting.test.ts 锁成 ["crucian","creekFish"]，那个测试不在写入范围）。
    // 接线时把 FISH_STAGE5 并进 FISH、把普通鱼补进 MATERIALS，并同步改那两个测试，见 docs/进度/5.14.md。
    willow: { id: "willow", name: "柳木", area: "明月湖", category: "wood" },
    reedRoot: { id: "reedRoot", name: "芦根", area: "明月湖", category: "herb" },
    frogSkin: { id: "frogSkin", name: "蛙皮", area: "明月湖", category: "hide" },
    ancientWood: { id: "ancientWood", name: "古木", area: "迷雾林", category: "wood" },
    mistShroom: { id: "mistShroom", name: "雾菇", area: "迷雾林", category: "herb" },
    mistWolfFur: { id: "mistWolfFur", name: "雾狼毛", area: "迷雾林", category: "hide" },
    peachWood: { id: "peachWood", name: "桃木", area: "栖霞谷", category: "wood" },
    glowGrass: { id: "glowGrass", name: "霞草", area: "栖霞谷", category: "herb" },
    silver: { id: "silver", name: "银矿", area: "栖霞谷", category: "ore" },
    pollen: { id: "pollen", name: "花粉", area: "栖霞谷", category: "hide" },
    pine: { id: "pine", name: "松木", area: "苍龙岭", category: "wood" },
    snowLotus: { id: "snowLotus", name: "雪莲", area: "苍龙岭", category: "herb" },
    iron: { id: "iron", name: "铁矿", area: "苍龙岭", category: "ore" },
    snowWolfHide: { id: "snowWolfHide", name: "雪狼皮", area: "苍龙岭", category: "hide" },
    eagleFeather: { id: "eagleFeather", name: "鹰羽", area: "苍龙岭", category: "hide" },
    // 5.14 补齐：四区的稀有素材（设计 10 §3.2）。月华鳞是鱼（钓鱼得到，不占资源点），萤芝/霞露/雷晶是资源点
    moonScale: { id: "moonScale", name: "月华鳞", area: "明月湖", category: "fish", rare: true },
    glowcap: { id: "glowcap", name: "萤芝", area: "迷雾林", category: "herb", rare: true },
    glowDew: { id: "glowDew", name: "霞露", area: "栖霞谷", category: "herb", rare: true },
    thunderCrystal: { id: "thunderCrystal", name: "雷晶", area: "苍龙岭", category: "ore", rare: true },
    // 雷羽：设计 09 §3 雷鸟"掉雷羽"，设计 10 的素材表没有它这一行。按普通兽材登记：它是怪物掉落，
    // 不是资源点（rare 会让它出现在编辑器 ResourcePoint 的稀有素材下拉里）
    thunderFeather: { id: "thunderFeather", name: "雷羽", area: "苍龙岭", category: "hide" },
};

/** 按 id 取素材定义；不存在返回 undefined */
export function materialDef(id: string): MaterialDef | undefined {
    return Object.prototype.hasOwnProperty.call(MATERIALS, id) ? MATERIALS[id] : undefined;
}
