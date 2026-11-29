/**
 * 小地名点亮（任务 3.9a，设计 12 §2、§9；经验见设计 02 §6.2）。
 *
 * - update(x, z)：每帧调用。主角第一次进入某个小地名格子（world/Areas 的 placeKey）时点亮：
 *   记进已点亮列表，给经验 placeXp(区域等级) = 升级所需(区域等级) × 0.5，调用 onLit。每个小地名只点亮一次。
 *   区域等级按主角进入时的位置算（注入的 areaLevel，游戏里是 game/world/AreaLevel 的 areaLevelAt）。
 * - 出生点所在的小地名：开局（读档时，包括新存档）直接算点亮，**不给经验、不调 onLit**。
 *   理由：玩家没有"发现"它，开局弹经验会和新手引导的第一条提示抢位置；少的这一份经验（1 级时 50 点）不影响节奏。
 * - 存档（Persistent，saveKey "explore"）：只存已点亮的小地名编号列表（设计 12 §9"迷雾状态只存已点亮列表"）。
 *   读档不调 onLit、不给经验（实现计划 §3.1 第 12 条）。
 * - 地图迷雾：本类满足 ui/Minimap 的 MapFogSource（isLit、version），由组装根 `minimap.fog = discovery` 注入。
 *
 * 点亮和横幅（ui/AreaBanner）是两件独立的事：横幅要整个身位进入 8 米才弹，点亮在跨进格子的那一帧就算。
 * 时间：不计时，只看位置；主角移动不到 1 米时不重算（placeKeyAt 要算一次扭曲坐标）。
 * 跨 game 子目录只用注入的函数（计划修订 #28）；不依赖 Laya，可在 Node 里测试。
 */
import type { Persistent } from "../../core/Save";
import { placeXp } from "../../data/Balance";
import { PlaceInfo, newPlaceInfo, placeAt } from "../../world/Areas";

/** 存档内容：已点亮的小地名格子编号（排序） */
export interface DiscoverySave {
    v: number;
    lit: number[];
}

/** 点亮回调的参数（对象复用，回调里要立刻读出来） */
export interface LitInfo {
    placeKey: number;
    placeName: string;
    areaName: string;
    /** 给的经验（点） */
    xp: number;
}

export interface DiscoveryOptions {
    /** 出生点（世界坐标，米）：这里的小地名开局点亮，不给经验 */
    home: { readonly x: number; readonly z: number };
    /** 世界坐标处的区域等级（游戏里是 areaLevelAt） */
    areaLevel: (x: number, z: number) => number;
    /** 给主角加经验（组装根：progression.gain + 升级时发 levelUp） */
    gainXp?: ((amount: number) => void) | null;
}

const FORMAT = 1;
/** 主角移动超过这个距离（米）才重新查所在小地名 */
const RECHECK_MOVE = 1;

export class PlaceDiscovery implements Persistent<DiscoverySave> {
    readonly saveKey = "explore";
    /** 第一次点亮某个小地名时调用（读档、出生点不调）。组装根可以在这里发 placeDiscovered 事件、出提示 */
    onLit: ((info: LitInfo) => void) | null = null;

    private lit = new Set<number>();
    private _version = 0;
    private lastX = NaN;
    private lastZ = NaN;
    private place: PlaceInfo = newPlaceInfo();
    private info: LitInfo = { placeKey: 0, placeName: "", areaName: "", xp: 0 };
    private homeKey: number;

    constructor(private opts: DiscoveryOptions) {
        this.homeKey = placeAt(opts.home.x, opts.home.z, this.place).placeKey;
        this.lit.add(this.homeKey);
    }

    /** 小地名格子 placeKey 点亮了没有（ui/Minimap 的 MapFogSource） */
    isLit(placeKey: number): boolean {
        return this.lit.has(placeKey);
    }

    /** 点亮列表每变一次 +1（小地图据此重画雾化的贴图） */
    get version(): number {
        return this._version;
    }

    /** 已点亮的小地名数 */
    get litCount(): number {
        return this.lit.size;
    }

    /** 每帧调用：主角位置（米） */
    update(x: number, z: number) {
        const dx = x - this.lastX, dz = z - this.lastZ;
        if (dx * dx + dz * dz < RECHECK_MOVE * RECHECK_MOVE) return;   // NaN 比较为 false，第一次一定往下走
        this.lastX = x;
        this.lastZ = z;
        const p = placeAt(x, z, this.place);
        if (this.lit.has(p.placeKey)) return;
        this.lit.add(p.placeKey);
        this._version++;
        const xp = placeXp(this.opts.areaLevel(x, z));
        if (this.opts.gainXp) this.opts.gainXp(xp);
        const info = this.info;
        info.placeKey = p.placeKey;
        info.placeName = p.placeName;
        info.areaName = p.areaName;
        info.xp = xp;
        if (this.onLit) this.onLit(info);
    }

    serialize(): DiscoverySave {
        return { v: FORMAT, lit: Array.from(this.lit).sort((a, b) => a - b) };
    }

    /** 读档：坏数据逐项跳过；出生点的小地名总是点亮。不调 onLit、不给经验 */
    deserialize(data: DiscoverySave | undefined): void {
        this.lit.clear();
        this.lit.add(this.homeKey);
        this.lastX = NaN;
        this.lastZ = NaN;
        this._version++;
        if (!data || typeof data !== "object" || data.v !== FORMAT || !Array.isArray(data.lit)) return;
        for (const k of data.lit) if (typeof k === "number" && Number.isInteger(k) && k >= 0) this.lit.add(k);
    }
}
