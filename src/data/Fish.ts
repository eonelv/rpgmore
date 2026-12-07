/**
 * 鱼表和钓鱼的数值（任务 4.4；设计 10 §2.1、§3.1、§3.4、§8）。
 *
 * 流程（game/world/Fishing 的状态机）：抛竿 FISH_CAST_SECONDS → 等 FISH_WAIT_MIN~FISH_WAIT_MAX 秒上钩 →
 * FISH_BITE_WINDOW 秒内按键收线 → 拉力条：按住收线（指针往上）、松开放线（指针往下），鱼的挣扎推着指针乱动，
 * 指针在绿区里累计 FISH_HOLD_SECONDS 秒钓到；连续 FISH_ESCAPE_SECONDS 秒在绿区外断线。
 *
 * 鱼的抽取（drawFish）：按地貌（world/Biome 的编号）给基础权重，再乘时段、天气的倍数。阶段 4 有长风原（平原）、
 * 赤枫丘（秋丘）两种鱼。月华鳞（设计 10 §3.4：明月湖望月台、夜晚 + 满月、10%）4.4 先登记数据；阶段 5 明月湖已摆好，
 * 5.18 验收把 FISH_MOONSCALE_ENABLED 改成 true，不开 DEBUG 也能钓（DEBUG"钓鱼：全部鱼可钓"仍管别的阶段开关）。
 *
 * 5.14 补上四区的鱼（湖鲤、银鱼、盲鱼、霞鳟、冰鱼），先放在 FISH_STAGE5 里。5.18 全部并进 FISH，
 * 素材表 data/Materials 同步补上：四区的水边平时都能钓；满月夜望月台没抽中月华鳞时出湖鲤（清晨还有银鱼），不会空竿。
 * FISH_STAGE5 留着空表（5.14 的测试和文档还引用它）。
 *
 * 只放数据和纯函数，不依赖 Laya，也不 import world（实现计划 §2.1）：地貌编号用字面量，
 * tools/test/fishing.test.ts 拿 world/Biome 的 Biome 核对。
 */

// ───────────────────────── 流程数值 ─────────────────────────

/** 抛竿动作（秒）：这段时间里按键不算 */
export const FISH_CAST_SECONDS = 0.6;
/** 等待上钩的时间范围（秒，设计 10 §2.1"等待 2~8 秒"） */
export const FISH_WAIT_MIN = 2;
export const FISH_WAIT_MAX = 8;
/** 上钩后收线的窗口（秒，设计 10 §2.1"0.5 秒内按键收线"） */
export const FISH_BITE_WINDOW = 0.5;
/** 指针在绿区里累计这么久钓到（秒，设计 10 §2.1"保持指针在绿色区域 3 秒"） */
export const FISH_HOLD_SECONDS = 3;
/** 指针在绿区外时，进度每秒倒退这么多秒（4.4 定：出区不清零，倒退一半速度） */
export const FISH_PROGRESS_DECAY = 0.5;
/** 指针连续在绿区外这么久断线（秒，4.4 定） */
export const FISH_ESCAPE_SECONDS = 2;
/** 拉力条最长多久（秒）：超时算鱼跑了（4.4 定，防止一直拖着） */
export const FISH_REEL_MAX_SECONDS = 30;
/** 按住时指针每秒往上走的距离（拉力条全长 = 1） */
export const FISH_REEL_RATE = 0.7;
/** 松开时指针每秒往下走的距离 */
export const FISH_SLACK_RATE = 0.7;
/** 鱼的挣扎力向目标值靠拢的速度（每秒，越大换向越突然） */
export const FISH_FORCE_LERP = 4;
/** 绿区的中心（拉力条 0~1 上的位置），开始拉线时指针也在这里 */
export const FISH_ZONE_CENTER = 0.5;
/** 钓到或跑掉后结果停留多久（秒），之后回到空闲 */
export const FISH_RESULT_SECONDS = 1.2;
/** 主角这么近（米）有水格才能钓（到水格方块的最近距离） */
export const FISH_WATER_RANGE = 2;
/** 主角离开抛竿位置这么远（米）算移动，中断钓鱼 */
export const FISH_MOVE_EPS = 0.3;
/** 一次钓到几条 */
export const FISH_YIELD = 1;
/** 月华鳞的固定概率（设计 10 §3.4"10%"）：条件满足时先按它抽，没抽中再按普通权重抽 */
export const MOONSCALE_CHANCE = 0.1;
/** 月华鳞能不能钓。阶段 4 是 false（明月湖还没有），阶段 5 明月湖摆好后改成 true（5.18 验收第 4 项） */
export const FISH_MOONSCALE_ENABLED = true;

// ───────────────────────── 鱼表 ─────────────────────────

/** 地貌编号（world/Biome 的 Biome，字面量；测试核对）。Peak、Forest、Valley 是 5.14 加的（苍龙岭、迷雾林、栖霞谷） */
export const FISH_BIOME = { Plain: 0, Lake: 1, Peak: 2, Forest: 3, Valley: 4, Maple: 7 } as const;

export interface FishDef {
    /** 鱼的 id = 素材 id（data/Materials），进背包按它计数 */
    readonly id: string;
    readonly name: string;
    /** 地貌编号 → 基础权重；不在表里 = 0 */
    readonly biomes: Readonly<Record<number, number>>;
    /** 时段（core/GameClock 的 DayPhase）→ 权重倍数；不在表里 = 1 */
    readonly phaseMul?: Readonly<Record<string, number>>;
    /** 天气（data/Weather 的 WeatherId）→ 权重倍数；不在表里 = 1 */
    readonly weatherMul?: Readonly<Record<string, number>>;
    /** 只在这些天气能钓（不写 = 不限）。5.14 加：霞鳟要晴、冰鱼要雪（设计 10 §3.4 的条件列） */
    readonly weathers?: readonly string[];
    /** 只在这些时段能钓（不写 = 不限） */
    readonly phases?: readonly string[];
    /** 要求满月 */
    readonly fullMoon?: boolean;
    /** 要求的小地名（world/Areas 的 placeName；不写 = 不限） */
    readonly place?: string;
    /** 稀有鱼：用固定概率 chance 先抽（设计 10 §3.4 的"概率"列），不参加普通权重 */
    readonly chance?: number;
    /** 阶段开关：false = 现在钓不到（只有 DEBUG"全部鱼可钓"能钓到） */
    readonly enabled: boolean;
    /** 拉力条：绿区宽度（拉力条全长 = 1） */
    readonly zone: number;
    /** 挣扎强度：挣扎力的最大值（每秒推动指针的距离）。要小于 FISH_REEL_RATE、FISH_SLACK_RATE，否则按不住 */
    readonly strength: number;
    /** 挣扎换向的间隔范围（秒） */
    readonly turnMin: number;
    readonly turnMax: number;
}

/**
 * 鱼表（设计 10 §3.4）。鲫鱼、溪鱼的条件列是"—"（常见），这里的地貌外溢、时段和天气倍数是 4.4 定的：
 * - 鲫鱼：平原 100；秋丘也有一点（20）；清晨、黄昏 ×1.5（鱼在早晚活跃），雨天、雷暴 ×1.5。
 * - 溪鱼：秋丘 100；清晨 ×1.5；多云、雨天、雷暴 ×1.3。
 * - 湖鲤（5.18 并入）：明月湖 100，常见，条件"—"（设计原文），不分时段、天气；量级同鲫鱼。
 * - 银鱼（5.18 并入）：明月湖 40，只在清晨，少见（设计原文）；量级同溪鱼。清晨湖鲤 100 : 银鱼 40，银鱼约 29%。
 * - 盲鱼（5.18 并入）：迷雾林地下河，常见，条件"—"（设计原文）。小地名取 world/Areas 的"古木林"
 *   （设计 08 §7 的"古木林地下河"锁点），量级同鲫鱼。
 * - 霞鳟（5.18 并入）：栖霞谷 40，只在晴天，少见（设计原文），量级同溪鱼。
 * - 冰鱼（5.18 并入）：苍龙岭雪线以上 40，只在雪天，少见（设计原文）。小地名取 world/Areas 的"雪松坳"
 *   （设计 08 §9"雪线以上的松林"），量级介于溪鱼和月华鳞之间。
 * - 月华鳞：明月湖望月台、夜晚、满月、10%（设计原文），天气不限；阶段 4 关闭，阶段 5 打开。
 *   没抽中的 90% 按普通权重抽，夜晚只有湖鲤。
 */
export const FISH: readonly FishDef[] = [
    {
        id: "crucian", name: "鲫鱼", biomes: { [FISH_BIOME.Plain]: 100, [FISH_BIOME.Maple]: 20 },
        phaseMul: { dawn: 1.5, dusk: 1.5 }, weatherMul: { rain: 1.5, storm: 1.5 },
        enabled: true, zone: 0.3, strength: 0.35, turnMin: 0.8, turnMax: 1.6,
    },
    {
        id: "creekFish", name: "溪鱼", biomes: { [FISH_BIOME.Maple]: 100 },
        phaseMul: { dawn: 1.5 }, weatherMul: { cloudy: 1.3, rain: 1.3, storm: 1.3 },
        enabled: true, zone: 0.24, strength: 0.45, turnMin: 0.5, turnMax: 1.2,
    },
    {
        id: "lakeCarp", name: "湖鲤", biomes: { [FISH_BIOME.Lake]: 100 },
        enabled: true, zone: 0.3, strength: 0.35, turnMin: 0.8, turnMax: 1.6,
    },
    {
        id: "silverfish", name: "银鱼", biomes: { [FISH_BIOME.Lake]: 40 }, phases: ["dawn"],
        enabled: true, zone: 0.24, strength: 0.45, turnMin: 0.5, turnMax: 1.2,
    },
    {
        id: "moonScale", name: "月华鳞", biomes: { [FISH_BIOME.Lake]: 1 }, phases: ["night"], fullMoon: true, place: "望月台",
        chance: MOONSCALE_CHANCE, enabled: FISH_MOONSCALE_ENABLED, zone: 0.16, strength: 0.6, turnMin: 0.4, turnMax: 0.9,
    },
    {
        id: "blindFish", name: "盲鱼", biomes: { [FISH_BIOME.Forest]: 100 }, place: "古木林",
        enabled: true, zone: 0.3, strength: 0.35, turnMin: 0.8, turnMax: 1.6,
    },
    {
        id: "glowTrout", name: "霞鳟", biomes: { [FISH_BIOME.Valley]: 40 }, weathers: ["clear"],
        enabled: true, zone: 0.24, strength: 0.45, turnMin: 0.5, turnMax: 1.2,
    },
    {
        id: "iceFish", name: "冰鱼", biomes: { [FISH_BIOME.Peak]: 40 }, place: "雪松坳", weathers: ["snow"],
        enabled: true, zone: 0.2, strength: 0.5, turnMin: 0.45, turnMax: 1.0,
    },
];

/** 阶段 5 的鱼已全部并进 FISH（5.18，见文件头的说明）。留着空表，5.14 的测试和文档还引用它 */
export const FISH_STAGE5: readonly FishDef[] = [];

/** 按 id 查鱼；没有返回 undefined */
export function fishDef(id: string): FishDef | undefined {
    for (const f of FISH) if (f.id === id) return f;
    return undefined;
}

/** 抽鱼时的环境 */
export interface FishEnv {
    biome: number;
    phase: string;
    weather: string;
    fullMoon: boolean;
    place: string;
}

/** 这条鱼的条件（时段、满月、小地名、开关）满足没有。all = DEBUG"全部鱼可钓"：忽略开关 */
export function fishAllowed(f: FishDef, env: FishEnv, all = false): boolean {
    if (!f.enabled && !all) return false;
    if ((f.biomes[env.biome] || 0) <= 0) return false;
    if (f.phases && f.phases.indexOf(env.phase) < 0) return false;
    if (f.weathers && f.weathers.indexOf(env.weather) < 0) return false;
    if (f.fullMoon && !env.fullMoon) return false;
    if (f.place && f.place !== env.place) return false;
    return true;
}

/** 普通鱼在这个环境下的权重（纯函数）：地貌基础权重 × 时段倍数 × 天气倍数；条件不满足或是稀有鱼时 0 */
export function fishWeight(f: FishDef, env: FishEnv, all = false): number {
    if (f.chance !== undefined || !fishAllowed(f, env, all)) return 0;
    const pm = f.phaseMul && f.phaseMul[env.phase] !== undefined ? f.phaseMul[env.phase] : 1;
    const wm = f.weatherMul && f.weatherMul[env.weather] !== undefined ? f.weatherMul[env.weather] : 1;
    return (f.biomes[env.biome] || 0) * pm * wm;
}

/** 这里能不能钓到东西（普通鱼的权重合计 > 0，或者有条件满足的稀有鱼） */
export function fishAvailable(env: FishEnv, all = false): boolean {
    for (const f of FISH) {
        if (f.chance !== undefined ? fishAllowed(f, env, all) : fishWeight(f, env, all) > 0) return true;
    }
    return false;
}

/**
 * 抽一条鱼（纯函数）：u ∈ [0,1)。先看条件满足的稀有鱼（按表的顺序，各自用固定概率），没抽中再把剩下的
 * u 拉伸回 [0,1) 按普通权重抽。这里钓不到东西时返回 null
 */
export function drawFish(env: FishEnv, u: number, all = false): FishDef | null {
    for (const f of FISH) {
        if (f.chance === undefined || !fishAllowed(f, env, all)) continue;
        if (u < f.chance) return f;
        u = (u - f.chance) / (1 - f.chance);
    }
    let total = 0;
    for (const f of FISH) total += fishWeight(f, env, all);
    if (total <= 0) return null;
    let x = u * total;
    let last: FishDef | null = null;
    for (const f of FISH) {
        const w = fishWeight(f, env, all);
        if (w <= 0) continue;
        last = f;
        if (x < w) return f;
        x -= w;
    }
    return last;
}
