/**
 * 动态天气的数据（任务 4.2，设计 07 §4、§5；计划修订 #112）。只放数值和纯函数，不依赖 Laya（实现计划 §2.1）。
 *
 * - 天气种类：设计 07 §4.1 的 11 种去掉"风浪（海上）"，共 10 种。id 和素材 S4 的图标一致（gen/icons/weather/icon_weather_<id>.png）。
 * - 每种天气：能见度倍数（乘在雾全白距离上）、环境光倍数、粒子强度（乘在地貌基准上的倍数 + 下限）、横风倍数、元素增伤。
 * - 各地貌的天气概率（设计 07 §4.2 全表，每行合计 100）。
 * - 段长：每段 4~10 分钟（现实时间），由 hash 决定（world/WeatherState 的切段方法）；切换过渡 20 秒。
 *
 * 粒子强度（设计 07 §4.2 说明"现有的雪/雨/沙强度变成该天气下的粒子强度基准"）：
 *   强度 = max(地貌基准 × mul, min)，再截到 1。地貌基准是 world/Biome 的 BIOME_WEATHER（雨、沙已含阵发）。
 *   例：北域 Snow 基准 1，晴天 mul 0.1 → 0.1；雪天 mul 1、min 0.7 → 1；暴风雪 min 1 并加横风。
 *   min 让"雨天在平原（基准 0）也下雨"。具体的 mul、min、横风、环境光（除多云 0.85）设计没给数，本任务定。
 */

// ───────────────────────── 种类 ─────────────────────────

/** 天气 id（和素材 S4 的图标 id 一致） */
export type WeatherId = "clear" | "cloudy" | "rain" | "storm" | "snow" | "blizzard" | "dust" | "sandstorm" | "fog" | "wind";

/** 全部天气（概率表的列顺序：晴 多云 雨 雷暴 雪 暴风雪 沙尘 沙暴 雾 大风） */
export const WEATHER_IDS: readonly WeatherId[] = ["clear", "cloudy", "rain", "storm", "snow", "blizzard", "dust", "sandstorm", "fog", "wind"];

/** 粒子种类在 mul、min 数组里的下标（和 world/Weather 的 5 个粒子图层对应） */
export const PK = { Snow: 0, Rain: 1, Dust: 2, Firefly: 3, Leaves: 4 } as const;
export const PK_COUNT = 5;

export interface WeatherDef {
    readonly id: WeatherId;
    /** 显示名 */
    readonly name: string;
    /** 图标路径（assets 下） */
    readonly icon: string;
    /** 能见度：雾全白距离的倍数（设计 07 §4.1"能见度"列；"默认"= 1） */
    readonly sightMul: number;
    /** 环境光倍数（多云 0.85 是设计值，其余本任务定） */
    readonly ambientMul: number;
    /** 粒子强度 = max(地貌基准 × mul[k], min[k])（下标见 PK） */
    readonly mul: readonly number[];
    readonly min: readonly number[];
    /** 雪、沙、落叶的水平风速倍数（暴风雪横风、大风落叶加速飘） */
    readonly windMul: number;
    /** 元素增伤（加进增伤合计，设计 02 §4"增伤合计相加"；设计 07 §4.1"玩法影响"列）。没写的元素 0 */
    readonly element: Readonly<Partial<Record<"fire" | "wind" | "ice" | "thunder", number>>>;
    /** 换到这种天气时的提示文字（含玩法影响） */
    readonly changeText: string;
}

//                              雪 雨 沙 萤火 落叶
function p(snow: number, rain: number, dust: number, firefly: number, leaves: number): number[] {
    return [snow, rain, dust, firefly, leaves];
}

const icon = (id: WeatherId) => `gen/icons/weather/icon_weather_${id}.png`;

export const WEATHERS: Readonly<Record<WeatherId, WeatherDef>> = {
    clear: {
        id: "clear", name: "晴", icon: icon("clear"), sightMul: 1, ambientMul: 1,
        mul: p(0.1, 0, 0.2, 1, 1), min: p(0, 0, 0, 0, 0), windMul: 1,
        element: { fire: 0.1 }, changeText: "放晴了：火伤提高 10%",
    },
    cloudy: {
        id: "cloudy", name: "多云", icon: icon("cloudy"), sightMul: 1, ambientMul: 0.85,
        mul: p(0.3, 0, 0.5, 1, 1), min: p(0, 0, 0, 0, 0), windMul: 1,
        element: {}, changeText: "转多云了",
    },
    rain: {
        id: "rain", name: "雨", icon: icon("rain"), sightMul: 0.85, ambientMul: 1,
        mul: p(0, 1, 0, 0.3, 1), min: p(0, 0.6, 0, 0, 0), windMul: 1,
        element: { fire: -0.3, thunder: 0.2 }, changeText: "下雨了：火伤降低 30%，雷伤提高 20%，燃烧时间减半",
    },
    storm: {
        id: "storm", name: "雷暴", icon: icon("storm"), sightMul: 0.7, ambientMul: 0.8,
        mul: p(0, 1, 0, 0, 1), min: p(0, 0.9, 0, 0, 0), windMul: 1,
        element: { thunder: 0.5 }, changeText: "雷暴来了：雷伤提高 50%",
    },
    snow: {
        id: "snow", name: "雪", icon: icon("snow"), sightMul: 0.8, ambientMul: 1,
        mul: p(1, 0, 0, 0, 0.5), min: p(0.7, 0, 0, 0, 0), windMul: 1,
        element: { ice: 0.3, fire: -0.2 }, changeText: "下雪了：冰伤提高 30%，火伤降低 20%，冰面持续时间翻倍",
    },
    blizzard: {
        id: "blizzard", name: "暴风雪", icon: icon("blizzard"), sightMul: 0.3, ambientMul: 0.9,
        mul: p(1, 0, 0, 0, 0), min: p(1, 0, 0, 0, 0), windMul: 4,
        element: { ice: 0.5 }, changeText: "暴风雪：冰伤提高 50%，移动变慢 15%，看不远",
    },
    dust: {
        id: "dust", name: "沙尘", icon: icon("dust"), sightMul: 0.6, ambientMul: 1,
        mul: p(0, 0, 1, 0, 0.5), min: p(0, 0, 0.6, 0, 0), windMul: 1.2,
        element: { wind: 0.3 }, changeText: "起沙尘了：风伤提高 30%",
    },
    sandstorm: {
        id: "sandstorm", name: "沙暴", icon: icon("sandstorm"), sightMul: 0.25, ambientMul: 0.85,
        mul: p(0, 0, 1, 0, 0), min: p(0, 0, 1, 0, 0), windMul: 1.6,
        element: { wind: 0.5 }, changeText: "沙暴来了：风伤提高 50%，看不远",
    },
    fog: {
        id: "fog", name: "雾", icon: icon("fog"), sightMul: 0.4, ambientMul: 1,
        mul: p(0.1, 0, 0, 1, 0.5), min: p(0, 0, 0, 0, 0), windMul: 0.5,
        element: {}, changeText: "起雾了：怪物要离得更近才会发现你",
    },
    wind: {
        id: "wind", name: "大风", icon: icon("wind"), sightMul: 1, ambientMul: 1,
        mul: p(0.3, 0, 1, 0.5, 1), min: p(0, 0, 0, 0, 0.6), windMul: 2.5,
        element: { wind: 0.2 }, changeText: "起大风了：风伤提高 20%",
    },
};

/** 天气定义；不认识的 id 返回晴 */
export function weatherDef(id: string): WeatherDef {
    return WEATHERS[id as WeatherId] ?? WEATHERS.clear;
}

/** 天气对某元素的增伤（不认识的元素、无元素为 0） */
export function weatherElementBonus(id: WeatherId, element: string | undefined): number {
    const e = weatherDef(id).element as Record<string, number | undefined>;
    if (!element || !Object.prototype.hasOwnProperty.call(e, element)) return 0;
    const v = e[element];
    return typeof v === "number" ? v : 0;
}

/** 天气变化提示文字（含玩法影响） */
export function weatherChangeText(id: WeatherId): string {
    return weatherDef(id).changeText;
}

// ───────────────────────── 玩法影响（设计 07 §4.1，阶段 4 能做的） ─────────────────────────

/** 雾天怪物仇恨距离倍数 */
export const FOG_AGGRO_MUL = 0.6;
/** 雨天（含雷暴）燃烧持续时间倍数。设计只写"雨"；雷暴也是雨天，一起减半（本任务定） */
export const RAIN_BURN_MUL = 0.5;
/** 雪天冰面持续时间倍数。设计只写"雪"；暴风雪不翻倍（本任务按字面） */
export const SNOW_ICE_MUL = 2;
/** 暴风雪移速倍数（−15%） */
export const BLIZZARD_MOVE_MUL = 0.85;

/** 怪物仇恨距离倍数：雾 0.6，其余 1 */
export function aggroMulOf(id: WeatherId): number {
    return id === "fog" ? FOG_AGGRO_MUL : 1;
}
/** 燃烧持续时间倍数：雨、雷暴 0.5，其余 1（只对火的燃烧） */
export function burnDurationMulOf(id: WeatherId, element: string): number {
    return element === "fire" && (id === "rain" || id === "storm") ? RAIN_BURN_MUL : 1;
}
/** 冰面持续时间倍数：雪 2，其余 1 */
export function iceMulOf(id: WeatherId): number {
    return id === "snow" ? SNOW_ICE_MUL : 1;
}
/** 主角移速倍数：暴风雪 0.85，其余 1 */
export function moveSpeedMulOf(id: WeatherId): number {
    return id === "blizzard" ? BLIZZARD_MOVE_MUL : 1;
}

// ───────────────────────── 各地貌概率（设计 07 §4.2） ─────────────────────────

/**
 * 按地貌（world/Biome 的 Biome 编号 0~13）的天气概率，列顺序同 WEATHER_IDS。每行合计 100。
 * 东域只用陆上的一行（海上的风浪不做）
 */
//                                   晴  多云 雨  雷暴 雪  暴雪 沙尘 沙暴 雾  大风
export const BIOME_WEATHER_ODDS: readonly (readonly number[])[] = [
    /*  0 平原（长风原） */ [35, 20, 15, 5, 0, 0, 0, 0, 5, 20],
    /*  1 湖泊（明月湖） */ [30, 20, 20, 10, 0, 0, 0, 0, 15, 5],
    /*  2 高山（苍龙岭） */ [20, 15, 5, 25, 25, 0, 0, 0, 5, 5],
    /*  3 密林（迷雾林） */ [15, 15, 20, 5, 0, 0, 0, 0, 45, 0],
    /*  4 山谷（栖霞谷） */ [40, 20, 15, 10, 0, 0, 0, 0, 10, 5],
    /*  5 荒原（落日原） */ [45, 10, 5, 5, 0, 0, 25, 0, 0, 10],
    /*  6 石林（乱石林） */ [30, 25, 20, 15, 0, 0, 5, 0, 0, 5],
    /*  7 秋丘（赤枫丘） */ [40, 20, 15, 5, 0, 0, 0, 0, 10, 10],
    /*  8 沼泽（落星泽） */ [10, 20, 25, 10, 0, 0, 0, 0, 35, 0],
    /*  9 北域         */ [15, 15, 0, 0, 45, 25, 0, 0, 0, 0],
    /* 10 东域（陆上）  */ [35, 15, 25, 15, 0, 0, 0, 0, 5, 5],
    /* 11 南域         */ [10, 10, 45, 25, 0, 0, 0, 0, 10, 0],
    /* 12 西域         */ [45, 5, 0, 0, 0, 0, 25, 25, 0, 0],
    /* 13 界山         */ [20, 15, 10, 25, 20, 5, 0, 0, 5, 0],
];

/** 按概率表抽一种天气：u ∈ [0,1)。不认识的地貌按平原 */
export function pickWeather(biome: number, u: number): WeatherId {
    const row = BIOME_WEATHER_ODDS[biome] ?? BIOME_WEATHER_ODDS[0];
    let total = 0;
    for (const v of row) total += v;
    let x = u * total;
    for (let i = 0; i < row.length; i++) {
        if (row[i] <= 0) continue;
        if (x < row[i]) return WEATHER_IDS[i];
        x -= row[i];
    }
    // u 接近 1 的浮点误差：取最后一个概率不为 0 的
    for (let i = row.length - 1; i >= 0; i--) if (row[i] > 0) return WEATHER_IDS[i];
    return "clear";
}

// ───────────────────────── 段长、过渡 ─────────────────────────

/** 每段最短、最长（现实秒，设计 07 §4.2"4~10 分钟"） */
export const WEATHER_SEGMENT_MIN = 240;
export const WEATHER_SEGMENT_MAX = 600;
/**
 * 切段方法（world/WeatherState）：第 j 条分界在 j × 平均段长 + 偏移_j，偏移由 hash 决定、在 ±(最长 − 最短)/4 之内，
 * 相邻两条分界的偏移差在 ±(最长 − 最短)/2 之内，所以段长正好落在 [最短, 最长]
 */
export const WEATHER_SEGMENT_MEAN = (WEATHER_SEGMENT_MIN + WEATHER_SEGMENT_MAX) / 2;
export const WEATHER_SEGMENT_JITTER = (WEATHER_SEGMENT_MAX - WEATHER_SEGMENT_MIN) / 4;
/** 换天气的过渡时长（秒，设计 07 §4.2"切换天气时用 20 秒过渡"） */
export const WEATHER_TRANSITION = 20;

// ───────────────────────── 观天石（设计 07 §4.4） ─────────────────────────

/** 观天石预报的段数（"本区域接下来 3 段天气"） */
export const WEATHER_FORECAST_SEGMENTS = 3;
/** 走到观天石这个距离（米，水平）内按交互键看预报（和风铃石一样 4 米） */
export const WEATHER_STONE_INTERACT_RANGE = 4;

/** 一块观天石的运行时数据（editor/WeatherStonePoint.toInfo、tools/levelCheck 读 Scene.ls 都给这个） */
export interface WeatherStoneInfo {
    id: string;
    name: string;
    x: number;
    z: number;
}

/** 组件属性缺省值：editor/WeatherStonePoint 的字段初值必须和这里一致（Laya 不把等于缺省值的属性写进 Scene.ls） */
export const WEATHER_STONE_DEFAULTS = { stoneId: "", stoneName: "" } as const;

/** 预报里的一段 */
export interface ForecastEntry {
    readonly id: WeatherId;
    /** 离现在多少现实秒开始、结束 */
    readonly startIn: number;
    readonly endIn: number;
}

/** 现实秒 → "约 N 分钟"（不足 1 分钟按 1 分钟） */
export function minutesText(sec: number): string {
    return `约 ${Math.max(1, Math.round(sec / 60))} 分钟`;
}

/**
 * 观天石预报文字，例如
 * "长风原：现在 晴（还有约 3 分钟）；约 3 分钟后 多云，约 10 分钟后 雨，约 16 分钟后 晴"
 */
export function forecastText(areaName: string, now: WeatherId, nowLeft: number, next: readonly ForecastEntry[]): string {
    const parts = next.map(e => `${minutesText(e.startIn)}后 ${weatherDef(e.id).name}`);
    return `${areaName}：现在 ${weatherDef(now).name}（还有${minutesText(nowLeft)}）；${parts.join("，")}`;
}
