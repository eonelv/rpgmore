/**
 * 怪物种类表和全怪物通用的玩法数值。
 * 来源：设计/09-怪物与首领.md §3（种类表）；字段和数值沿用原 world/UnitDefs.ts（任务 0.4 迁移，数值不变）。
 *
 * 加新种类只需要在 UNIT_DEFS 里加一项，刷怪点（editor/SpawnPoint）的下拉框会自动出现。
 * world/UnitDefs.ts 保留为转发文件（编辑器组件可能被场景和 IDE 缓存引用），新代码直接 import 本文件。
 * 任务 1.1（设计 02 §3.1、§10，设计 09 §3）：新增生命倍数 hpMul、攻击倍数 atkMul、经验倍数 xpMul，
 * 实际数值由 game/combat/Stats.ts 的 monsterStats() 按怪物等级和倍数计算。
 * 任务 3.4：新增元素抗性 affinity（亲和元素，抗性 50%）、weakness（弱点元素，多受 30%），设计 04 §2.3、设计 09 §3；
 *   倍数和计算在 data/Elements.ts 的 resistMul()。设计表里写"—"的不填。
 * 任务 1.4：删除旧的整数 hp（生命改由 monsterStats() 计算）；新增攻击方式 attacks（设计 09 §2、§3 的行为分型）。
 * 全怪物通用的战斗数值（前摇、僵直、死亡、追击上限）在 data/Monsters.ts。
 *
 * 依赖 core/Types，以及同层 data/Elements 的 ElementId 类型（仅类型导入，data 层内部，实现计划 §2.1）；不依赖 Laya。
 */
import { RGB } from "../core/Types";
import type { ElementId } from "./Elements";

/**
 * 怪物的攻击方式（设计 01 §7）：
 * - bite：近战扑咬，前摇 0.6 秒、地面预警圈，前摇结束时主角还在圈里就咬中（数值在 data/Monsters.ts）
 * - throw：远程投石（原有），落点画预警圈
 * - charge：冲锋（3.15，设计 09 §2）：前摇 0.6 秒后沿锁定方向直线冲刺，途中撞到主角就命中；撞到不可走的格子眩晕 2 秒
 * - explode：自爆（3.15，设计 09 §2）：追到身边后原地引爆，前摇 1 秒，范围伤害，自己死掉；前摇中被打死不爆
 * 冲锋、自爆的数值在 data/Monsters.ts
 */
export type AttackKind = "bite" | "throw" | "charge" | "explode";

/** 怪物种类配置 */
export interface UnitDef {
    /** 显示名（编辑器下拉框里用） */
    name: string;
    /** 闲逛时的颜色（0~1 RGB） */
    color: RGB;
    /** 追击时的颜色 */
    chaseColor: RGB;
    /** 移动速度（米/秒） */
    speed: number;
    /** 玩家进入这个距离开始追击（米） */
    aggro: number;
    /** 玩家超出这个距离放弃追击（米） */
    leash: number;
    /** 体型缩放 */
    size: number;
    /** 生命倍数：相对设计 02 §3.1 普通怪标准生命（4 × 标准攻击(L)）的倍数，设计 09 §3 */
    hpMul: number;
    /** 攻击倍数：相对设计 02 §3.1 普通怪标准攻击（0.086 × 标准生命(L)）的倍数，设计 09 §3 */
    atkMul: number;
    /** 经验倍数：相对设计 02 §6.2 普通怪经验（4 × 1.09^(L−1)）的倍数。设计 09 没有给，阶段 1 都取 1 */
    xpMul: number;
    /**
     * 会的攻击（设计 09 §3 的类型）。两种都有时：主角在扑咬距离内扑咬，否则投石。
     * 只会 bite 的种类不读 throwRange、throwCd（字段保留，configCheck 要求它们为正数）
     */
    attacks: readonly AttackKind[];
    /** 追击时在这个距离内会朝玩家扔石头（米） */
    throwRange: number;
    /** 两次扔石头的间隔（秒，实际会上下浮动 20%） */
    throwCd: number;
    /** 亲和元素：这种元素的伤害 ×0.5（设计 04 §2.3、设计 09 §3"亲和"列，任务 3.4）；没有不填 */
    affinity?: ElementId;
    /** 弱点元素：这种元素的伤害 ×1.3（设计 09 §3"弱点"列，任务 3.4）；没有不填 */
    weakness?: ElementId;

    // --- 5.0 接口先行（5.8 新怪物行为用） ---

    /** 行为类型（默认 "normal" = 无特殊行为）：5.8 按此取 BehaviorPlugin */
    behavior?: string;
    /** 能游泳（寻路和移动带 ABILITY_BITS.swim） */
    canSwim?: boolean;
    /** 能攀爬（寻路和移动带 ABILITY_BITS.climb） */
    canClimb?: boolean;
    /** 只在特定条件时出现（null / 不填 = 总是；"night" = 夜晚；"thunderstorm" = 雷暴天） */
    spawnCondition?: "night" | "thunderstorm" | null;
}

/**
 * 怪物种类表，键是种类 id（存在场景的刷怪点里，不要改名）。
 * hpMul、atkMul 来自设计 09 §3 怪物表（幽灵在设计里属于栖霞谷，这里照表取值）；其余字段沿用原代码。
 * attacks（1.4）按设计 09 §3 的类型：狼"冲锋" → 扑咬；小恶魔"远程" → 投石（现有）；
 * 史莱姆"分裂"、幽灵"潜伏"的特殊行为不在阶段 1，攻击先用近战扑咬（分裂、隐身在阶段 3 做）。
 */
export const UNIT_DEFS: Record<string, UnitDef> = {
    imp: { name: "小恶魔（野外随机）", color: [0.85, 0.25, 0.2], chaseColor: [1, 0.05, 0.6], speed: 4, aggro: 18, leash: 32, size: 1, hpMul: 0.7, atkMul: 0.9, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.4, affinity: "fire", weakness: "ice" },
    wolf: { name: "狼", color: [0.55, 0.55, 0.58], chaseColor: [0.85, 0.3, 0.3], speed: 6, aggro: 20, leash: 36, size: 0.8, hpMul: 0.8, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 2.8, weakness: "fire" },
    slime: { name: "史莱姆", color: [0.3, 0.85, 0.4], chaseColor: [0.6, 1, 0.2], speed: 3, aggro: 10, leash: 20, size: 0.9, hpMul: 0.6, atkMul: 0.6, xpMul: 1, attacks: ["bite"], throwRange: 9, throwCd: 3.2, affinity: "ice", weakness: "thunder" },
    ghost: { name: "幽灵", color: [0.8, 0.8, 1.0], chaseColor: [0.6, 0.4, 1.0], speed: 5, aggro: 25, leash: 40, size: 1.2, hpMul: 1.0, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 16, throwCd: 2, affinity: "ice", weakness: "thunder" },
    // ── 任务 3.15（设计 09 §3、设计 08 §4–§5）。外观沿用方块模型，只换颜色和大小；速度、仇恨、放弃距离是 3.15 定 ──
    // 野猪：长风原、赤枫丘，冲锋（撞树眩晕 2 秒），生命 1.3、攻击 1.2，弱风。throwRange、throwCd 不读（configCheck 要求正数）
    boar: { name: "野猪", color: [0.45, 0.3, 0.2], chaseColor: [0.75, 0.25, 0.12], speed: 5, aggro: 16, leash: 30, size: 1.1, hpMul: 1.3, atkMul: 1.2, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, weakness: "wind" },
    // 林猴：赤枫丘，远程（复用投石，扔果子）；"在树间跳跃"没做。生命 0.6、攻击 0.8，亲风弱火
    monkey: { name: "林猴", color: [0.62, 0.45, 0.26], chaseColor: [0.9, 0.55, 0.2], speed: 5, aggro: 18, leash: 32, size: 0.7, hpMul: 0.6, atkMul: 0.8, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.6, affinity: "wind", weakness: "fire" },
    // 枫叶精：赤枫丘，自爆。生命 0.5、攻击 2.0，亲火弱冰；"秋天落叶粒子"没做。焚枫者召唤的也是它（data/Bosses 的 mb_sprites）
    mapleSprite: { name: "枫叶精", color: [0.9, 0.35, 0.1], chaseColor: [1, 0.6, 0.1], speed: 4.5, aggro: 16, leash: 30, size: 0.6, hpMul: 0.5, atkMul: 2.0, xpMul: 1, attacks: ["explode"], throwRange: 10, throwCd: 3, affinity: "fire", weakness: "ice" },
};

/**
 * 阶段 1 所有怪物的等级（级）。怪物等级由所在区域决定（设计 02 §5），区域等级 areaLevel() 在任务 3.1 实现；
 * 在那之前所有怪物固定 1 级，game/combat/Stats.ts 的 monsterStats() 用它作默认等级。
 */
export const STAGE1_MONSTER_LEVEL = 1;

/** 野外随机刷出的怪物种类 */
export const RANDOM_KIND = "imp";

/** 按种类取配置；未知种类退回 RANDOM_KIND */
export function unitDef(kind: string): UnitDef {
    return UNIT_DEFS[kind] ?? UNIT_DEFS[RANDOM_KIND];
}

/** 给编辑器属性面板用的下拉选项 */
export const UNIT_ENUM = Object.keys(UNIT_DEFS).map(k => ({ name: UNIT_DEFS[k].name, value: k }));

/** 0~1 的 RGB 转成 "#rrggbb"（小地图、编辑器预览用） */
export function rgbToCss(c: RGB): string {
    const h = (v: number) => { const s = Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16); return s.length < 2 ? "0" + s : s; };
    return "#" + h(c[0]) + h(c[1]) + h(c[2]);
}

// ───────────────────────── 全怪物通用的玩法数值（原 game/actors/Monster.ts） ─────────────────────────

/** 挨打后的抖动时长（秒，纯表现）。沿用原代码；设计 01 的受击僵直是 data/Monsters.ts 的 HIT_STUN（1.4） */
export const HIT_SHAKE = 0.18;
/** 扔石头前的蓄力（攻击前摇）时长（秒）：身体往下压再弹起，提示玩家该躲了。沿用原代码 */
export const THROW_WINDUP = 0.4;
