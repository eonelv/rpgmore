/**
 * 精英词缀表和数值（任务 5.4，设计 09 §4）。
 * 精英怪 = 普通怪 × 精英倍数（02 §3.1：生命 ×4、攻击 ×1.5，在 data/Balance 的 MONSTER_TIERS.elite）+ 1~2 个词缀。
 * 词缀效果通过 5.0 的 Monster.mods 入口生效，逻辑在 game/actors/EliteAffixes.ts，接线在 game/actors/MonsterManager.ts。
 *
 * 设计没写具体数值的（护盾周期、再生节奏、毒云半径和伤害）标"5.4 定"，运行验收时按手感调。
 * 纯数据，不依赖 Laya（实现计划 §2.1）。
 */
import type { ElementId } from "./Elements";

/**
 * 词缀 id。元素护体按元素拆成 4 个独立 id（wardFire / wardIce / wardThunder / wardWind），
 * 这样"免疫哪个元素、攻击带哪个元素"直接由 id 决定（设计 09 §4"元素护体（火/冰/雷/风）"）。
 */
export type AffixId =
    | "swift" | "berserk" | "shield" | "regen" | "blink" | "mirror"
    | "wardFire" | "wardIce" | "wardThunder" | "wardWind"
    | "summon" | "poison" | "tough";

/** 全部词缀 id（确定性抽取的候选池；顺序固定，改动会改变历史抽取结果） */
export const AFFIX_IDS: readonly AffixId[] = [
    "swift", "berserk", "shield", "regen", "blink", "mirror",
    "wardFire", "wardIce", "wardThunder", "wardWind",
    "summon", "poison", "tough",
];

/** 词缀中文名（头顶名字、DEBUG、日志用；画面表现见集成说明） */
export const AFFIX_NAME: Readonly<Record<AffixId, string>> = {
    swift: "迅捷", berserk: "狂暴", shield: "护盾", regen: "再生", blink: "闪现", mirror: "镜像",
    wardFire: "炎体", wardIce: "冰体", wardThunder: "雷体", wardWind: "风体",
    summon: "召唤", poison: "毒云", tough: "坚韧",
};

/** 元素护体词缀 → 免疫 / 携带的元素 id（设计 09 §4） */
export const WARD_ELEMENT: Readonly<Partial<Record<AffixId, ElementId>>> = {
    wardFire: "fire", wardIce: "ice", wardThunder: "thunder", wardWind: "wind",
};

// ── 抽取（按刷怪点 id + 序号 + 刷出次数确定性抽取，不用 Math.random） ──

/** 抽取用的随机种子 salt（SEED + 这个数；和精英替换的 ELITE_ROLL_SALT 必须不同，否则两处随机相关） */
export const AFFIX_ROLL_SALT = 31507;
/** 每次刷出（generation）在序列里占用的下标跨度：留足 1 个数抽数量 + 最多 2 个数抽词缀，取整十方便读 */
export const AFFIX_DRAW_STRIDE = 8;
/** 每只精英最少、最多几个词缀（设计 09 §4"1~2 个词缀"） */
export const AFFIX_MIN = 1;
export const AFFIX_MAX = 2;

// ── 迅捷（移速、攻速 ×1.4，设计 09 §4） ──

/** 迅捷：移速倍数（mods.speedMul）和攻速倍数（mods.atkSpeedMul）都乘这个 */
export const SWIFT_MUL = 1.4;

// ── 狂暴（生命低于 30% 时攻击 ×1.8，设计 09 §4） ──

/** 狂暴触发的生命比例阈值（当前生命 / 最大生命 低于它时生效） */
export const BERSERK_HP_FRAC = 0.3;
/** 狂暴生效时的攻击倍数（mods.atkMul） */
export const BERSERK_ATK_MUL = 1.8;

// ── 护盾（每 10 秒获得 20% 最大生命的护盾；雷伤对护盾 ×2，设计 09 §4） ──

/** 护盾的获得周期（秒），设计 09 §4"每 10 秒" */
export const SHIELD_INTERVAL = 10;
/** 每次获得的护盾值 = 最大生命 × 这个比例，设计 09 §4"20% 生命" */
export const SHIELD_HP_FRAC = 0.2;
/** 雷伤打护盾的倍数，设计 09 §4"雷伤对护盾 ×2" */
export const THUNDER_SHIELD_MUL = 2;

// ── 再生（每秒回 2% 最大生命；燃烧时不回，设计 09 §4） ──

/** 再生的跳动间隔（秒），设计 09 §4"每秒" */
export const REGEN_INTERVAL = 1;
/** 每跳回复 = 最大生命 × 这个比例，设计 09 §4"2% 生命" */
export const REGEN_HP_FRAC = 0.02;

// ── 闪现（每 6 秒闪到玩家身后 2 米，设计 09 §4） ──

/** 闪现周期（秒），设计 09 §4"每 6 秒" */
export const BLINK_INTERVAL = 6;
/** 闪到玩家身后的距离（米），设计 09 §4"玩家身后 2 米" */
export const BLINK_DIST = 2;

// ── 镜像（生成 2 个 1 血镜像，设计 09 §4） ──

/** 生成的镜像数量 */
export const MIRROR_COUNT = 2;
/** 镜像的生命（点） */
export const MIRROR_HP = 1;
/** 镜像生成时离本体的半径（米）。5.4 定 */
export const MIRROR_SPAWN_RADIUS = 1.5;

// ── 召唤（每 12 秒召唤 2 只同种普通怪，设计 09 §4） ──

/** 召唤周期（秒），设计 09 §4"每 12 秒" */
export const SUMMON_INTERVAL = 12;
/** 每次召唤的数量，设计 09 §4"2 只普通怪" */
export const SUMMON_COUNT = 2;
/**
 * 每只精英同时存活的召唤物上限（5.4 复核退回 13）。5.4 定：2 波，即 4 只。
 * 满了就不再召（已召的被杀后空出名额才继续）；镜像不算召唤物，不占这个上限
 */
export const SUMMON_MAX_ALIVE = 4;
/** 召唤物离本体的半径（米）。5.4 定 */
export const SUMMON_SPAWN_RADIUS = 2;

// ── 毒云（死后留下 8 秒毒云，设计 09 §4） ──

/** 毒云持续时间（秒），设计 09 §4"死后留下 8 秒毒云" */
export const POISON_DURATION = 8;
/** 毒云半径（米）。5.4 定 */
export const POISON_RADIUS = 2.5;
/** 毒云跳伤间隔（秒）。5.4 定 */
export const POISON_TICK_INTERVAL = 0.5;
/** 每跳伤害 = 这只精英一次攻击伤害 × 这个倍率。5.4 定：半秒一跳、每跳约三成攻击，站在里面很快掉血 */
export const POISON_TICK_DMG_MUL = 0.3;
