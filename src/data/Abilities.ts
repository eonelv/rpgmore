/**
 * 世界能力表和能力位掩码。
 * 来源：设计/05-世界能力.md §2（能力一览，13 项，含 4 种元素箭）、§7（寻路接受"能力集合"）；设计/17-存档与服务器.md §2（能力存为位掩码）。
 *
 * 能力集合用位掩码（number）：寻路每个格子都要判断一次，位运算比 Set 快，存档也小。
 * 怪物用空集合 NO_ABILITIES（怪物不游泳不攀爬，这是玩家脱战的手段，设计 05 §7）。
 *
 * **位一旦定下不能改**：存档里的能力位掩码按这些位解释，改了旧存档的能力会错位。新能力只能用新的位。
 *
 * 不依赖 Laya，只是数据（实现计划 §2.1）。
 */

/** 能力 ID（顺序同设计 05 §2 的表） */
export type AbilityId =
    | "wind" | "fire" | "swim" | "ice" | "climb" | "spiritSight" | "glide"
    | "thunder" | "heatResist" | "breakRock" | "poisonResist" | "coldResist" | "seafaring";

/** 每项能力占的位（固定，不能改，见文件头） */
export const ABILITY_BITS: Readonly<Record<AbilityId, number>> = {
    /** 风箭（元素）：迷雾、风车机关、沙堆 */
    wind: 1 << 0,
    /** 火箭（元素）：灌木、枯木、藤蔓墙、冰墙 */
    fire: 1 << 1,
    /** 游泳：水（Water 格子） */
    swim: 1 << 2,
    /** 冰箭（元素）：把水面冻成冰面 */
    ice: 1 << 3,
    /** 攀爬：山体（Mountain 格子） */
    climb: 1 << 4,
    /** 灵视：灵桥、灵门、隐藏宝箱、幽灵 */
    spiritSight: 1 << 5,
    /** 滑翔：从高处往远处飞 */
    glide: 1 << 6,
    /** 雷箭（元素）：雷石机关、引雷 */
    thunder: 1 << 7,
    /** 耐热：西域酷热 */
    heatResist: 1 << 8,
    /** 破岩：带裂纹的岩石（CrackedRock 格子） */
    breakRock: 1 << 9,
    /** 避毒：毒沼、南域瘴气 */
    poisonResist: 1 << 10,
    /** 御寒：北域严寒 */
    coldResist: 1 << 11,
    /** 渡海：东域外海 */
    seafaring: 1 << 12,
};

/** 空能力集合（怪物、还没获得任何能力的主角） */
export const NO_ABILITIES = 0;

/** 一项能力的说明（能力面板、获得提示用） */
export interface AbilityDef {
    readonly id: AbilityId;
    /** 显示名 */
    readonly name: string;
    /** 获得地点（设计 05 §2"获取地点"列） */
    readonly where: string;
}

/** 能力表，顺序同设计 05 §2 */
export const ABILITIES: readonly AbilityDef[] = [
    { id: "wind", name: "风箭", where: "长风原" },
    { id: "fire", name: "火箭", where: "赤枫丘" },
    { id: "swim", name: "游泳", where: "明月湖" },
    { id: "ice", name: "冰箭", where: "明月湖湖心岛" },
    { id: "climb", name: "攀爬", where: "迷雾林" },
    { id: "spiritSight", name: "灵视", where: "栖霞谷" },
    { id: "glide", name: "滑翔", where: "苍龙岭" },
    { id: "thunder", name: "雷箭", where: "苍龙岭" },
    { id: "heatResist", name: "耐热", where: "落日原" },
    { id: "breakRock", name: "破岩", where: "乱石林" },
    { id: "poisonResist", name: "避毒", where: "落星泽" },
    { id: "coldResist", name: "御寒", where: "家园" },
    { id: "seafaring", name: "渡海", where: "家园、明月湖" },
];

/** 把能力 ID 列表合成位掩码，例如 abilityMask(["swim", "climb"]) */
export function abilityMask(ids: readonly AbilityId[]): number {
    let m = NO_ABILITIES;
    for (const id of ids) m |= ABILITY_BITS[id];
    return m;
}

/** 位掩码 abilities 里是否有能力 id */
export function hasAbility(abilities: number, id: AbilityId): boolean {
    return (abilities & ABILITY_BITS[id]) !== 0;
}
