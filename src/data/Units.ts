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
import { ABILITY_BITS } from "./Abilities";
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
    /** 只在特定条件时出现（null / 不填 = 总是；"night" = 夜晚；"thunderstorm" = 雷暴天）。判断用本文件的 spawnAllowed */
    spawnCondition?: SpawnCondition | null;
}

/**
 * 怪物种类表，键是种类 id（存在场景的刷怪点里，不要改名）。
 * hpMul、atkMul 来自设计 09 §3 怪物表（幽灵在设计里属于栖霞谷，这里照表取值）；其余字段沿用原代码。
 * attacks（1.4）按设计 09 §3 的类型：狼"冲锋" → 扑咬；小恶魔"远程" → 投石（现有）；
 * 史莱姆"分裂"、幽灵"潜伏"的特殊行为不在阶段 1，攻击先用近战扑咬。
 * 5.8：幽灵改版只加 behavior = "dayHidden"（白天隐身，灵视可见），生命、攻击等数值不改（旧数值见 docs/进度/5.8.md）。
 */
export const UNIT_DEFS: Record<string, UnitDef> = {
    imp: { name: "小恶魔（野外随机）", color: [0.85, 0.25, 0.2], chaseColor: [1, 0.05, 0.6], speed: 4, aggro: 18, leash: 32, size: 1, hpMul: 0.7, atkMul: 0.9, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.4, affinity: "fire", weakness: "ice" },
    wolf: { name: "狼", color: [0.55, 0.55, 0.58], chaseColor: [0.85, 0.3, 0.3], speed: 6, aggro: 20, leash: 36, size: 0.8, hpMul: 0.8, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 2.8, weakness: "fire" },
    slime: { name: "史莱姆", color: [0.3, 0.85, 0.4], chaseColor: [0.6, 1, 0.2], speed: 3, aggro: 10, leash: 20, size: 0.9, hpMul: 0.6, atkMul: 0.6, xpMul: 1, attacks: ["bite"], throwRange: 9, throwCd: 3.2, affinity: "ice", weakness: "thunder" },
    ghost: { name: "幽灵", color: [0.8, 0.8, 1.0], chaseColor: [0.6, 0.4, 1.0], speed: 5, aggro: 25, leash: 40, size: 1.2, hpMul: 1.0, atkMul: 1.0, xpMul: 1, attacks: ["bite"], throwRange: 16, throwCd: 2, affinity: "ice", weakness: "thunder", behavior: "dayHidden" },
    // ── 任务 3.15（设计 09 §3、设计 08 §4–§5）。外观沿用方块模型，只换颜色和大小；速度、仇恨、放弃距离是 3.15 定 ──
    // 野猪：长风原、赤枫丘，冲锋（撞树眩晕 2 秒），生命 1.3、攻击 1.2，弱风。throwRange、throwCd 不读（configCheck 要求正数）
    boar: { name: "野猪", color: [0.45, 0.3, 0.2], chaseColor: [0.75, 0.25, 0.12], speed: 5, aggro: 16, leash: 30, size: 1.1, hpMul: 1.3, atkMul: 1.2, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, weakness: "wind" },
    // 林猴：赤枫丘，远程（复用投石，扔果子）；"在树间跳跃"没做。生命 0.6、攻击 0.8，亲风弱火
    monkey: { name: "林猴", color: [0.62, 0.45, 0.26], chaseColor: [0.9, 0.55, 0.2], speed: 5, aggro: 18, leash: 32, size: 0.7, hpMul: 0.6, atkMul: 0.8, xpMul: 1, attacks: ["throw"], throwRange: 14, throwCd: 2.6, affinity: "wind", weakness: "fire" },
    // 枫叶精：赤枫丘，自爆。生命 0.5、攻击 2.0，亲火弱冰；"秋天落叶粒子"没做。焚枫者召唤的也是它（data/Bosses 的 mb_sprites）
    mapleSprite: { name: "枫叶精", color: [0.9, 0.35, 0.1], chaseColor: [1, 0.6, 0.1], speed: 4.5, aggro: 16, leash: 30, size: 0.6, hpMul: 0.5, atkMul: 2.0, xpMul: 1, attacks: ["explode"], throwRange: 10, throwCd: 3, affinity: "fire", weakness: "ice" },
    // ── 任务 5.8（设计 09 §3、设计 08 §6–§9）。生命、攻击倍数照设计表；经验设计没给，沿用阶段 1 的 1。
    //    速度、仇恨、放弃距离、体型设计没写，按类型参照现有怪定（远程参照小恶魔，冲锋参照狼，潜伏参照幽灵），标"5.8 定"。
    //    behavior 的取值见本文件 BEHAVIOR_IDS，插件在 game/actors/behaviors（由 MonsterManager 按这个字段赋值，见进度日志集成说明）。
    //    throwRange、throwCd 不会投石的种类不读，configCheck 要求为正数，统一填占位值。
    // 水蛙：明月湖，远程 + 游泳，生命 0.8、攻击 0.9，亲冰弱雷。吐水弹带"湿"（wetSpit 插件，和 swim 组合）
    frog: { name: "水蛙", color: [0.3, 0.62, 0.28], chaseColor: [0.45, 0.85, 0.3], speed: 3.5, aggro: 14, leash: 26, size: 0.7, hpMul: 0.8, atkMul: 0.9, xpMul: 1, attacks: ["throw"], throwRange: 12, throwCd: 2.6, affinity: "ice", weakness: "thunder", behavior: "swim+wetSpit", canSwim: true },
    // 芦苇妖：明月湖，潜伏，生命 1.0、攻击 1.3，亲风弱火。藏在芦苇里，靠近才现形（ambush 插件）
    reedWraith: { name: "芦苇妖", color: [0.45, 0.6, 0.3], chaseColor: [0.7, 0.85, 0.35], speed: 4, aggro: 12, leash: 24, size: 1.1, hpMul: 1.0, atkMul: 1.3, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "wind", weakness: "fire", behavior: "ambush" },
    // 水鬼：明月湖，潜伏 + 游泳，生命 1.2、攻击 1.4，亲冰弱雷。只在夜晚出现（spawnCondition，刷怪过滤见集成说明），把玩家拖入水中（drag 插件）
    drowned: { name: "水鬼", color: [0.25, 0.4, 0.45], chaseColor: [0.35, 0.6, 0.7], speed: 4, aggro: 16, leash: 28, size: 1.1, hpMul: 1.2, atkMul: 1.4, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 3, affinity: "ice", weakness: "thunder", behavior: "ambush+swim+drag", canSwim: true, spawnCondition: "night" },
    // 雾狼：迷雾林，冲锋 + 潜伏，生命 0.9、攻击 1.1，亲风弱火。雾中隐身（ambush 插件）
    mistWolf: { name: "雾狼", color: [0.62, 0.64, 0.66], chaseColor: [0.85, 0.85, 0.9], speed: 6, aggro: 18, leash: 32, size: 0.85, hpMul: 0.9, atkMul: 1.1, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, affinity: "wind", weakness: "fire", behavior: "ambush" },
    // 蘑菇人：迷雾林，分裂，生命 1.0、攻击 0.8，弱火。死后毒孢子区域（spore 插件）；分裂本身没做，见进度日志
    mushroom: { name: "蘑菇人", color: [0.75, 0.55, 0.7], chaseColor: [0.9, 0.4, 0.55], speed: 3, aggro: 12, leash: 22, size: 0.9, hpMul: 1.0, atkMul: 0.8, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 3, weakness: "fire", behavior: "spore" },
    // 藤蔓怪：迷雾林，召唤，生命 1.5、攻击 0.7，弱火。定身藤蔓（root 插件）；召唤本身没做，见进度日志
    vine: { name: "藤蔓怪", color: [0.28, 0.5, 0.22], chaseColor: [0.4, 0.7, 0.25], speed: 3, aggro: 14, leash: 24, size: 1.2, hpMul: 1.5, atkMul: 0.7, xpMul: 1, attacks: ["bite"], throwRange: 10, throwCd: 3, weakness: "fire", behavior: "root" },
    // 花妖：栖霞谷，远程，生命 0.8、攻击 1.0，亲风弱冰。花粉致盲、视野缩小（pollen 插件）
    flowerSprite: { name: "花妖", color: [0.9, 0.55, 0.7], chaseColor: [1, 0.4, 0.6], speed: 4, aggro: 16, leash: 30, size: 0.8, hpMul: 0.8, atkMul: 1.0, xpMul: 1, attacks: ["throw"], throwRange: 12, throwCd: 2.8, affinity: "wind", weakness: "ice", behavior: "pollen" },
    // 山魈：栖霞谷，冲锋 + 攀爬，生命 1.2、攻击 1.2，弱雷。会爬山追击（climb 插件）
    mandrill: { name: "山魈", color: [0.55, 0.35, 0.25], chaseColor: [0.8, 0.4, 0.2], speed: 5.5, aggro: 18, leash: 34, size: 1.15, hpMul: 1.2, atkMul: 1.2, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, weakness: "thunder", behavior: "climb", canClimb: true },
    // 雪狼：苍龙岭，冲锋，生命 1.0、攻击 1.1，亲冰弱火。掉雪狼皮（掉落在 data/Drops 的 DROP_TABLES）
    snowWolf: { name: "雪狼", color: [0.85, 0.88, 0.92], chaseColor: [0.95, 0.95, 1], speed: 6, aggro: 20, leash: 36, size: 0.9, hpMul: 1.0, atkMul: 1.1, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, affinity: "ice", weakness: "fire" },
    // 岩鹰：苍龙岭，飞行，生命 0.7、攻击 1.3，亲风弱雷。俯冲前摇时才能打到（fly 插件）
    eagle: { name: "岩鹰", color: [0.5, 0.42, 0.32], chaseColor: [0.7, 0.5, 0.3], speed: 7, aggro: 22, leash: 40, size: 0.8, hpMul: 0.7, atkMul: 1.3, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, affinity: "wind", weakness: "thunder", behavior: "fly" },
    // 雷鸟：苍龙岭，飞行，生命 1.2、攻击 1.5，亲雷弱冰。只在雷暴天出现（spawnCondition），掉雷羽
    thunderBird: { name: "雷鸟", color: [0.45, 0.5, 0.75], chaseColor: [0.7, 0.75, 1], speed: 7.5, aggro: 24, leash: 42, size: 0.9, hpMul: 1.2, atkMul: 1.5, xpMul: 1, attacks: ["charge"], throwRange: 10, throwCd: 3, affinity: "thunder", weakness: "ice", behavior: "fly", spawnCondition: "thunderstorm" },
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

// ───────────────────────── 5.8 新怪物的行为（设计 09 §2、§3） ─────────────────────────

/**
 * 行为插件的 id（UNIT_DEFS 的 behavior 字段用这些值，多个用 "+" 连接，顺序不限）。
 * 插件实现在 game/actors/behaviors，由 MonsterManager 按这个字段赋值（见 docs/进度/5.8.md 集成说明）。
 * - swim：能下水追击（可走掩码带游泳）
 * - climb：能追上山体（可走掩码带攀爬）
 * - ambush：潜伏，靠近或挨打才现形
 * - dayHidden：白天隐身，灵视可见
 * - fly：飞行，平时打不着，俯冲时可打
 * - root：定身藤蔓
 * - drag：把玩家拖向自己
 * - spore：死后留下毒孢子区域
 * - pollen：花粉致盲，视野缩小
 * - wetSpit：吐水弹带"湿"（水蛙和 swim 组合）
 */
export type BehaviorId = "swim" | "climb" | "ambush" | "dayHidden" | "fly" | "root" | "drag" | "spore" | "pollen" | "wetSpit";

/** 全部行为 id（固定顺序，测试和接线用） */
export const BEHAVIOR_IDS: readonly BehaviorId[] = ["swim", "climb", "ambush", "dayHidden", "fly", "root", "drag", "spore", "pollen", "wetSpit"];

/** 出现条件（UnitDef.spawnCondition）："night" 只在夜晚，"thunderstorm" 只在雷暴天 */
export type SpawnCondition = "night" | "thunderstorm";

/**
 * 现在该不该刷这种怪（设计 09 §3：水鬼只在夜晚、雷鸟只在雷暴；不填条件的总是刷）。
 * 判断放这里而不是 MonsterManager：5.8 不改 MonsterManager，组装根在刷怪时调用本函数过滤（见集成说明）。
 * night = 当前时段是夜晚（core/GameClock 的 DayPhase 为 "night"），storm = 当前天气是雷暴（data/Weather 的 "storm"）。
 * condition 为空（null / undefined）时总是返回 true。
 */
export function spawnAllowed(condition: SpawnCondition | null | undefined, night: boolean, storm: boolean): boolean {
    if (condition === "night") {
        return night;
    }
    if (condition === "thunderstorm") {
        return storm;
    }
    return true;
}

/** 把 behavior 字段拆成行为 id 列表（"ambush+swim+drag" → ["ambush", "swim", "drag"]）；不认识的片段丢掉，没填返回空数组 */
export function behaviorIds(behavior: string | undefined): BehaviorId[] {
    const out: BehaviorId[] = [];
    if (!behavior) {
        return out;
    }
    for (const part of behavior.split("+")) {
        const id = BEHAVIOR_IDS.find(b => b === part);
        if (id === undefined) {
            continue;
        }
        out.push(id);
    }
    return out;
}

// ── 行为数值。设计只给了行为名称，没给具体数字，全部标"5.8 定"，运行验收时可以按手感调 ──

/** 能游泳的怪物的可走能力掩码（水和普通地面都能走；设计 09 §2"游泳：能下水追击"） */
export const SWIM_ABILITIES = ABILITY_BITS.swim;
/** 能攀爬的怪物的可走能力掩码（山体和普通地面都能走；设计 09 §2"攀爬：能追上山体"） */
export const CLIMB_ABILITIES = ABILITY_BITS.climb;

/** 潜伏现形距离（米，5.8 定）：主角进入这个距离才现身。设计只说"靠近才现形"，没给距离，取和扑咬起手距离相近的值 */
export const AMBUSH_REVEAL_RANGE = 4;
/**
 * 会冲锋的潜伏怪的现形距离（米，5.8 定）：比冲锋起手距离（data/Monsters 的 CHARGE_START_RANGE，10 米）多 2 米。
 * 插件 update 在 brain.tick 之前（5.0），先现身再起手，冲锋预警圈才看得见。用近战现形距离的话，雾狼会在隐身时冲出来
 */
export const AMBUSH_CHARGE_REVEAL_RANGE = 12;
/**
 * 潜伏中是否不动（5.8 定）：只认 0——等于 0 时藏着用定身（mods.rooted）表达不动，现身后恢复；
 * 不是 0 时藏着完全不受限制，不会按这个值减速（不是倍数，改成 0.3 不会变成慢走）
 */
export const AMBUSH_SPEED_MUL = 0;
/** 现身之后多久不再重新潜伏（秒，5.8 定）：打一下或靠近都会惊醒，醒来后这段时间保持现身 */
export const AMBUSH_WAKE_TIME = 6;

/** 揭示隐身怪的能力位（灵视）。mods.revealedBy 写这个值，灵视开着时 hidden 置回 false */
export const HIDDEN_REVEALED_BY = ABILITY_BITS.spiritSight;

/** 飞行高度（米，5.8 定）：盘旋时离地这么高，箭打不着 */
export const FLY_HEIGHT = 8;
/** 俯冲时的离地高度（米，5.8 定）：前摇和冲刺期间降到这个高度，可以被箭射中 */
export const DIVE_HEIGHT = 1.2;

/** 定身时长（秒，5.8 定）：设计没写时长，取和受击僵直同量级、翻滚能挣脱的值 */
export const ROOT_DURATION = 2;
/** 定身起手距离（米，5.8 定）：扑咬出手的同时定身，主角在这个距离内才被定住 */
export const ROOT_RANGE = 3;
/** 两次定身的间隔（秒，5.8 定）：不会每下扑咬都定身 */
export const ROOT_COOLDOWN = 8;

/** 毒孢子区域半径（米，5.8 定） */
export const SPORE_RADIUS = 3;
/** 毒孢子持续时间（秒，5.8 定） */
export const SPORE_DURATION = 5;
/** 毒孢子每跳间隔（秒，5.8 定） */
export const SPORE_TICK = 1;
/** 毒孢子每跳伤害占怪物攻击的比例（5.8 定）：设计没写伤害，取攻击的一半 */
export const SPORE_DMG_MUL = 0.5;

/** 花粉生效距离（米，5.8 定）：投石前摇时主角在这个距离内才中招 */
export const POLLEN_RANGE = 2;
/** 视野缩小的倍数（5.8 定）：中招后相机视野角乘这个值，1 = 不变 */
export const POLLEN_FOV_MUL = 0.6;
/** 花粉持续时间（秒，5.8 定） */
export const POLLEN_DURATION = 4;

/** 拖拽距离（米，5.8 定）：扑咬出手时把主角朝自己拉这么远（Player.pull，由组装根注入的回调执行） */
export const DRAG_DISTANCE = 2;
/** 两次拖拽的间隔（秒，5.8 定） */
export const DRAG_COOLDOWN = 6;

/** "湿"状态的标记（5.8 定）：元素表里没有"湿"这个元素（只有风火冰雷），不进 ElementStatus，由接线方按这个标记施加 */
export const WET_MARK = "wet";
/** "湿"持续时间（秒，5.8 定） */
export const WET_DURATION = 4;
