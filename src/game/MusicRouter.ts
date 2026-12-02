/**
 * 音乐路由（任务 4.10，设计 22 §4.1）：每帧根据游戏状态决定"现在该放什么"，交给 core/Music 播放。
 * 游戏规则代码不直接调用音乐；输入全部通过回调注入（结构接口），不 import PlayerLife、BossController 的实例。
 *
 * 规则（decideMusic，纯函数），按优先级从上往下取第一条：
 * | 状态 | 曲目 |
 * |---|---|
 * | 首领战（BossController.active 不为 null） | 首领曲 |
 * | 战斗中 | 战斗曲 |
 * | 在家园（4.5 才有，不注入时 false） | 家园曲 |
 * | 在聚落（聚落曲阶段 4 没有） | **先用区域曲**（TOWN_MUSIC 为 null） |
 * | 其余 | 区域曲（地貌 → 曲目，data/Audio 的 REGION_MUSIC_BY_BIOME） |
 * - 只有一条主曲，换曲都是交叉淡入淡出（core/Music）：进入战斗、首领战用 COMBAT_FADE_IN_SEC（快），
 *   其余（脱战回探索曲、换区域）用 MAIN_FADE_SEC。淡出完的曲子暂停，脱战后探索曲接着原来的位置放。
 * - 战斗中 = !PlayerLife.outOfCombat（5 秒内受到或造成过伤害），所以"脱战 5 秒后才切回"的 5 秒由 PlayerLife 计，
 *   路由层不再另计时。
 * - 夜晚（timeOfDay 的 period 为 night）→ 夜晚效果强度 1，其余时段 0（Music 内部 3 秒平滑过渡）。
 * - 下雨（4.2 才有，不注入时 false）→ 音量 ×0.8（设计 22 §4.1"降低音乐音量 20%"）。
 *
 * 区域滞回：主角走进另一个区域时，先不切；离开原区域里最后一个点超过 MUSIC_AREA_HYSTERESIS（20 米）才确认换区域。
 * 交界处来回走（分界线是弯曲的）不会反复交叉淡入。传送（风铃石）一下跳很远，第一帧就切。
 * 区域判断用 world/Biome 的 areaOf（区域编号 + 地貌）；区域曲按地貌共用，所以同地貌的两个区域之间切换时曲子不变。
 *
 * 分层：game → world → data → core；本文件不依赖 Laya。帧循环里不分配对象（AreaRef、决策结果都复用）。
 */
import { registerReadout } from "../core/Debug";
import { events } from "../core/GameEvents";
import { Vec2 } from "../core/Types";
import { COMBAT_FADE_IN_SEC, MAIN_FADE_SEC } from "../core/Music";
import {
    BOSS_MUSIC, COMBAT_MUSIC, DEFAULT_REGION_MUSIC, HOME_MUSIC, MUSIC_AREA_HYSTERESIS, MUSIC_RAIN_MUL, MusicId,
    REGION_MUSIC_BY_BIOME,
} from "../data/Audio";
import { areaOf, newAreaRef } from "../world/Biome";

/** 聚落曲：阶段 4 没有，聚落里先放区域曲。有了以后在 data/Audio 登记并改这里 */
const TOWN_MUSIC: MusicId | null = null;

/** 音乐播放器上这一层要用到的部分（core/Music 的 Music 满足） */
export interface MusicSink {
    /** fadeSec：交叉淡入淡出用时（秒） */
    setMain(id: string | null, fadeSec: number): void;
    setMix(night: number, volumeMul: number): void;
}

/** 区域查询的结果（world/Biome 的 AreaRef 满足） */
export interface MusicPlace {
    key: number;
    biome: number;
}

/** 某一帧的输入（decideMusic 用） */
export interface MusicInputs {
    /** 当前（滞回后的）区域的地貌编号 */
    biome: number;
    atHome: boolean;
    inTown: boolean;
    boss: boolean;
    combat: boolean;
    night: boolean;
    rain: boolean;
}

/** 决策结果 */
export interface MusicDecision {
    main: MusicId;
    /** 战斗曲或首领曲（换到它时用快速淡入） */
    combat: boolean;
    /** 夜晚效果强度 0~1 */
    night: number;
    /** 音量倍数（雨天 0.8） */
    volumeMul: number;
}

export function newMusicDecision(): MusicDecision {
    return { main: DEFAULT_REGION_MUSIC, combat: false, night: 0, volumeMul: 1 };
}

/** 地貌 → 区域曲；表里没有的编号回退到 DEFAULT_REGION_MUSIC */
export function regionMusicOf(biome: number): MusicId {
    const id = REGION_MUSIC_BY_BIOME[biome];
    return id || DEFAULT_REGION_MUSIC;
}

/** 按规则决定放什么（纯函数），写到 out */
export function decideMusic(i: MusicInputs, out: MusicDecision): MusicDecision {
    out.combat = i.boss || i.combat;
    out.main = i.boss ? BOSS_MUSIC
        : i.combat ? COMBAT_MUSIC
        : i.atHome ? HOME_MUSIC
        : i.inTown && TOWN_MUSIC ? TOWN_MUSIC
        : regionMusicOf(i.biome);
    out.night = i.night ? 1 : 0;
    out.volumeMul = i.rain ? MUSIC_RAIN_MUL : 1;
    return out;
}

/**
 * 区域滞回（纯逻辑，单独测）：喂主角位置和该位置的区域，返回确认后的区域编号和地貌。
 * 在原区域里时记下最后一个点；到了别的区域，离那个点超过 dist 米才换过去
 */
export class AreaHysteresis {
    /** 确认后的区域编号；-1 = 还没有（第一次 feed 直接确认） */
    key = -1;
    biome = 0;
    private lastX = 0;
    private lastZ = 0;

    constructor(private dist: number = MUSIC_AREA_HYSTERESIS) { }

    /** 返回本次是否换了区域 */
    feed(x: number, z: number, place: MusicPlace): boolean {
        if (this.key < 0 || place.key === this.key) {
            const changed = this.key < 0;
            this.key = place.key; this.biome = place.biome;
            this.lastX = x; this.lastZ = z;
            return changed;
        }
        const dx = x - this.lastX, dz = z - this.lastZ;
        if (dx * dx + dz * dz <= this.dist * this.dist) return false;
        this.key = place.key; this.biome = place.biome;
        this.lastX = x; this.lastZ = z;
        return true;
    }
}

export interface MusicRouterOptions {
    /** 播放器 */
    music: MusicSink;
    /** 主角位置（读引用，每帧取 x、z） */
    pos: Vec2;
    /** 是否在首领战（组装根给 () => !!bosses.active） */
    bossActive: () => boolean;
    /** 是否战斗中（组装根给 () => !life.outOfCombat） */
    inCombat: () => boolean;
    /** 是否在家园（4.5 才有）。不给时 false */
    atHome?: (() => boolean) | null;
    /** 是否在聚落里（聚落曲阶段 4 没有，现在不影响选曲，只显示在读数里）。不给时 false */
    inTown?: (() => boolean) | null;
    /** 是否在下雨（4.2 才有）。不给时 false */
    raining?: (() => boolean) | null;
    /** 区域查询（测试注入）。不给时用 world/Biome 的 areaOf */
    locate?: ((x: number, z: number, out: MusicPlace) => void) | null;
    /** 不监听 timeOfDay、不注册 DEBUG 读数（测试时直接 setNight） */
    noEvents?: boolean;
}

function defaultLocate(x: number, z: number, out: MusicPlace): void {
    areaOf(x, z, out as ReturnType<typeof newAreaRef>);
}

export class MusicRouter {
    private o: MusicRouterOptions;
    private locate: (x: number, z: number, out: MusicPlace) => void;
    private place: MusicPlace = newAreaRef();
    private area = new AreaHysteresis();
    private night = false;
    private inputs: MusicInputs = { biome: 0, atHome: false, inTown: false, boss: false, combat: false, night: false, rain: false };
    private out = newMusicDecision();
    /** 上次交给播放器的值（只在变化时调用，播放器内部也有去重） */
    private sentMain: MusicId | null = null;
    private sentNight = -1;
    private sentMul = -1;
    private unregister: () => void = () => { };

    constructor(opts: MusicRouterOptions) {
        this.o = opts;
        this.locate = opts.locate || defaultLocate;
        if (!opts.noEvents) {
            events.on("timeOfDay", this, e => this.setNight(e.period === "night"));
            this.unregister = registerReadout("音乐路由", () => this.describe());
        }
    }

    /** 设置是否夜晚（timeOfDay 监听调用；测试直接调） */
    setNight(night: boolean): void {
        this.night = night;
    }

    /** 当前决策（测试、DEBUG） */
    get decision(): Readonly<MusicDecision> {
        return this.out;
    }

    /** 滞回后的区域编号 */
    get areaKey(): number {
        return this.area.key;
    }

    /** 每帧调用（不需要 dt：计时都在 PlayerLife 和 Music 里） */
    update(): void {
        const o = this.o, p = o.pos, i = this.inputs;
        this.locate(p.x, p.z, this.place);
        this.area.feed(p.x, p.z, this.place);
        i.biome = this.area.biome;
        i.atHome = !!(o.atHome && o.atHome());
        i.inTown = !!(o.inTown && o.inTown());
        i.boss = !!o.bossActive();
        i.combat = !!o.inCombat();
        i.night = this.night;
        i.rain = !!(o.raining && o.raining());
        const d = decideMusic(i, this.out);
        const m = o.music;
        if (d.main !== this.sentMain) {
            this.sentMain = d.main;
            m.setMain(d.main, d.combat ? COMBAT_FADE_IN_SEC : MAIN_FADE_SEC);
        }
        if (d.night !== this.sentNight || d.volumeMul !== this.sentMul) {
            this.sentNight = d.night; this.sentMul = d.volumeMul;
            m.setMix(d.night, d.volumeMul);
        }
    }

    describe(): string {
        const i = this.inputs, d = this.out;
        const flags = [i.boss && "首领战", i.combat && "战斗", i.atHome && "家园", i.inTown && "聚落", i.night && "夜晚", i.rain && "雨"]
            .filter(Boolean).join(" ");
        return `区域 ${this.area.key} 地貌 ${i.biome} → ${d.main} ${flags || "-"}`;
    }

    destroy(): void {
        events.offAll(this);
        this.unregister();
    }
}
