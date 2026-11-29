/**
 * 素材定义表。来源：设计/10-采集与制作.md §3.1（普通素材按区域）。任务 1.6 新建。
 *
 * 阶段 1 只放掉落会用到的长风原普通素材（橡木、车前草、铜矿、狼皮）。4.3 补上鲫鱼、赤枫丘的普通素材和
 * 风铃草、枫心木两种稀有素材；其他区域的素材、四域素材由后续任务补齐。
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
};

/** 按 id 取素材定义；不存在返回 undefined */
export function materialDef(id: string): MaterialDef | undefined {
    return Object.prototype.hasOwnProperty.call(MATERIALS, id) ? MATERIALS[id] : undefined;
}
