import { cellColor } from "../world/ChunkRenderer";
import { Vec2 } from "../world/PathFinder";
import { SpawnInfo } from "../world/Spawns";
import { rgbToCss, unitDef } from "../data/Units";
import { gridHeight } from "../world/WorldGen";
import { NavGrid } from "../world/NavGrid";
import { CELL, CHUNK_CELLS, CHUNK_SIZE, Cell, chunkKey } from "../world/WorldConfig";
import { areaKeyAt, isNamedArea, newPlaceInfo, placeAt } from "../world/Areas";
import { unwarp, warped } from "../world/Biome";
import { UI_Z } from "./Layers";
import { bigMapRect } from "./HudData";

/**
 * 山体台地的平顶（任务 5.10）在小地图上的颜色：比山体（COLORS[Mountain] 0.52,0.49,0.45）亮、偏暖的土黄，
 * 一眼看出"山上有一块平地"。灵桥、灵门的颜色在 world/ChunkRenderer 的 COLORS 里（cellColor 自动用上）。
 */
export const MAP_TERRACE_COLOR: readonly [number, number, number] = [0.74, 0.66, 0.48];
/** 台地查询（world/TerrainStamps 的 TerraceRegistry 满足） */
export interface MapTerraceSource { onTop(wx: number, wz: number): boolean; }

/** 小地图上要画的怪物（只需要位置和种类） */
export interface MapUnit { pos: Vec2; kind: string; state: string; readonly mods?: { readonly hidden: boolean } }

// ───────── 任务指引、聚落、首领巢穴（任务 3.16） ─────────

/** 一个任务目标感叹号（game/quest/QuestGuide 的 GuideTarget 满足） */
export interface MapQuestMarker { readonly x: number; readonly z: number; readonly main: boolean; }
/** 任务目标的来源：markers 每帧读（QuestGuide 满足，它只在 refresh 时换数组） */
export interface MapQuestSource { readonly markers: readonly MapQuestMarker[]; }
/** 地图上的一个地点图标（聚落、首领巢穴）。label 只在大地图上写 */
export interface MapPoi { readonly x: number; readonly z: number; readonly label?: string; }

/** 感叹号颜色：主线金色、其他（区域故事）银色（设计 11 §3）。和 game/actors/Npc 的 NPC_MARK_COLOR 同值 */
export const MAP_MARK_COLOR = { main: "#ffc83a", area: "#d9dee8" } as const;
/** 感叹号圆的半径（像素）、贴边时离地图边的距离（像素） */
export const MAP_MARK_R = 7;
export const MAP_MARK_EDGE = MAP_MARK_R + 3;

// ───────────────────────── 探索：迷雾、锁点问号、风铃石（任务 3.9） ─────────────────────────

/** 大地图迷雾的来源（game/explore/Discovery 满足）：小地名格子点亮了没有；version 在点亮列表变化时增加 */
export interface MapFogSource {
    isLit(placeKey: number): boolean;
    readonly version: number;
}
/** 锁点标记的状态：unknown 不画、locked 灰色问号、open 金色问号、done ✓（game/explore/SpotSight 的 SpotMarkState） */
export type MapSpotState = "unknown" | "locked" | "open" | "done";
/** 一个锁点标记（game/explore/SpotSight 的 SpotMarker 满足） */
export interface MapSpotMarker {
    readonly x: number;
    readonly z: number;
    readonly state: MapSpotState;
    /** 小地图上闪烁（获得能力后最近的 3 个） */
    readonly blink: boolean;
    /** 大地图上闪烁（获得能力后这次变金色的全部） */
    readonly blinkBig: boolean;
}
/** 锁点标记的来源：markers 每帧读；time 是累计秒数（金色问号的脉动用） */
export interface MapSpotSource {
    readonly markers: readonly MapSpotMarker[];
    readonly time: number;
}
/** 一个风铃石（game/explore/Waystones 的 WaystoneMarker 满足）。只画 active 的（设计 12 §3"激活后"） */
export interface MapWaystone {
    readonly x: number;
    readonly z: number;
    readonly active: boolean;
    readonly label: string;
}
export interface MapWaystoneSource {
    readonly markers: readonly MapWaystone[];
}

/** 迷雾：没点亮的小地名格子盖一层 50% 的深色（设计 12 §2"雾化 50%"）。颜色同地图底色 #1a2a3a */
export const MAP_FOG_RGBA = [26, 42, 58, 128] as const;
/** 迷雾的采样：每块 FOG_SAMPLES × FOG_SAMPLES 个点（块 64 米，一个点 4 米） */
export const FOG_SAMPLES = 16;
/** 问号颜色：灰色 = 能力不足，金色 = 现在能去；✓ 的颜色 */
export const MAP_SPOT_COLOR = { locked: "#9aa0a8", open: "#ffd23a", done: "#7ee08a" } as const;
/** 风铃石图标颜色 */
export const MAP_WAYSTONE_COLOR = "#5ef0ff";
/** 大地图上点中风铃石的半径（像素） */
export const MAP_WAYSTONE_PICK_R = 12;

/** 迷雾贴图的一个采样点该不该盖雾（没有迷雾来源时都不盖） */
export function fogged(fog: MapFogSource | null, placeKey: number): boolean {
    return !!fog && !fog.isLit(placeKey);
}

/** spotGlyph 的结果 */
export interface SpotGlyph { text: string; color: string; ring: boolean; }

/**
 * 锁点标记在 t 秒时怎么画（纯函数，测试用）：null = 不画；text 是 "?" 或 "✓"；
 * ring = 闪烁中外面那圈亮环这一刻亮不亮（每 0.25 秒切换）。big = 大地图（看 blinkBig），否则看 blink
 */
export function spotGlyph(m: MapSpotMarker, big: boolean, t: number, out: SpotGlyph): SpotGlyph | null {
    if (m.state === "unknown") return null;
    out.ring = false;
    if (m.state === "done") { out.text = "✓"; out.color = MAP_SPOT_COLOR.done; return out; }
    out.text = "?";
    if (m.state === "locked") { out.color = MAP_SPOT_COLOR.locked; return out; }
    out.color = MAP_SPOT_COLOR.open;
    out.ring = (big ? m.blinkBig : m.blink) && Math.floor(t * 4) % 2 === 0;
    return out;
}

/** markerPlace 的结果（复用，不每帧 new） */
export interface MarkerPlace { x: number; y: number; edge: boolean; }

/**
 * 任务目标在地图上的位置（纯函数，tools/test/questguide.test.ts 测）。
 * (dx, dy) 是目标相对地图中心（主角）的像素偏移，S 是地图边长。
 * 在 [margin, S − margin] 的方框里：原样画，edge = false；
 * 在方框外：沿"中心 → 目标"的方向缩到方框边上（方向不变），edge = true，用来贴边指方向。
 */
export function markerPlace(dx: number, dy: number, S: number, margin: number, out: MarkerPlace): MarkerPlace {
    const half = S / 2 - margin;
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    if (m <= half || m === 0) { out.x = S / 2 + dx; out.y = S / 2 + dy; out.edge = false; return out; }
    const k = half / m;
    out.x = S / 2 + dx * k; out.y = S / 2 + dy * k; out.edge = true;
    return out;
}

/**
 * 圆形小地图的贴边（主界面设计稿的小地图是圆的）：离圆心超过 半径 − margin 时沿中心 → 目标方向贴到圆上
 */
export function markerPlaceRound(dx: number, dy: number, S: number, margin: number, out: MarkerPlace): MarkerPlace {
    const r = S / 2 - margin;
    const d = Math.hypot(dx, dy);
    if (d <= r || d === 0) {
        out.x = S / 2 + dx;
        out.y = S / 2 + dy;
        out.edge = false;
        return out;
    }
    const k = r / d;
    out.x = S / 2 + dx * k;
    out.y = S / 2 + dy * k;
    out.edge = true;
    return out;
}

interface Tile {
    tex: Laya.Texture;
    t2d: Laya.Texture2D;
    /** 迷雾采样点的小地名编号（FOG_SAMPLES²，第一次在大地图上画时算） */
    fogKeys: Float64Array | null;
    /** 迷雾贴图（null = 全部点亮，不盖） */
    fogTex: Laya.Texture | null;
    /** 部分点亮时这一块自己的迷雾贴图（全部没点亮时用共享的 fullFog） */
    fogT2d: Laya.Texture2D | null;
    /** 迷雾贴图生成时的点亮版本；-1 = 还没生成 */
    fogVer: number;
}

/** 一个地图画面：右上角的小地图，或者大地图界面（WorldMapUI）里的大地图。两者共用贴图缓存 */
interface MapPane {
    readonly big: boolean;
    readonly view: Laya.Sprite;
    readonly mapLayer: Laya.Sprite;
    readonly iconLayer: Laya.Sprite;
    /** 边长（像素）和显示的世界范围（米） */
    size: number;
    range: number;
    /** 地图左上角的舞台坐标（点击换算用） */
    x: number;
    y: number;
    lastKey: string;
}

function newPane(big: boolean, size: number, range: number): MapPane {
    const view = new Laya.Sprite(), mapLayer = new Laya.Sprite(), iconLayer = new Laya.Sprite();
    view.addChild(mapLayer);
    view.addChild(iconLayer);
    view.mouseEnabled = false;
    return { big, view, mapLayer, iconLayer, size, range, x: 0, y: 0, lastKey: "" };
}

/** 大地图显示的世界范围（米） */
const BIG_RANGE = 1600;

/**
 * 右上角小地图和大地图。
 * - 每个块生成一张 32x32 贴图（1 格 = 1 像素），颜色取自地形配色，缓存起来（小地图、大地图共用）
 * - 格子被修改（砍树）时只重画那一块
 * - 区域分界画在贴图里（深色描边）；区域名写在区域露在地图里的那部分的中间，大地图上还写小地名
 * - 叠加：玩家箭头、怪物点、刷怪点范围、路径终点
 * - 3.16：聚落、首领巢穴图标（setLandmarks）；追踪任务的感叹号（quests，主线金色、其他银色），超出范围时贴边指方向
 * - 3.9：大地图迷雾（fog，没点亮的小地名格子盖 50% 深色、不写小地名；小地图不画迷雾）、锁点问号和 ✓（spots）、
 *   已激活的风铃石（waystones）；waystoneAt 给大地图点击传送用
 * - M 键开关大地图：小地图一直显示；大地图是 FGUI 界面 WorldMapUI（在主界面上层），界面把 bigView 放进自己的地图框，
 *   打开、改大小时调 openBig，关闭时调 closeBig。没接界面（onToggle 为 null，测试用）时大地图直接加到舞台中间
 */
export class Minimap {
    private small = newPane(false, 200, 320);
    private large = newPane(true, 0, BIG_RANGE);
    /** 正在画的画面（各 draw 函数读它的 size、range、big） */
    private cur: MapPane = this.small;
    private bigOpen = false;
    /** 小地图的圆形遮罩 */
    private roundMask = new Laya.Sprite();
    private tiles = new Map<number, Tile>();
    private pixels = new Uint8Array(CHUNK_CELLS * CHUNK_CELLS * 4);
    private areaKeys = new Float64Array((CHUNK_CELLS + 2) * (CHUNK_CELLS + 2));

    /** M 键 / 点地名牌：组装根设为开关大地图界面；null = 直接在舞台上开关（测试用） */
    onToggle: (() => void) | null = null;
    /** 任务目标来源（3.16，组装根设）；null = 不画感叹号 */
    quests: MapQuestSource | null = null;
    /** 聚落和首领巢穴（3.16，setLandmarks 设；阶段 3 一开始就全部显示） */
    private towns: readonly MapPoi[] = [];
    private lairs: readonly MapPoi[] = [];
    private mark: MarkerPlace = { x: 0, y: 0, edge: false };
    /** 大地图迷雾（3.9，组装根设 discovery）；null = 不画迷雾、所有小地名都写 */
    fog: MapFogSource | null = null;
    /** 锁点问号（3.9，组装根设 spotSight）；null = 不画 */
    spots: MapSpotSource | null = null;
    /** 风铃石（3.9b，组装根设 waystones）；null = 不画 */
    waystones: MapWaystoneSource | null = null;
    /** 山体台地（5.10，组装根设 TerraceRegistry）；null = 不单独着色。要在第一次画地图之前设，之后再设要 invalidate 相关的块 */
    terraces: MapTerraceSource | null = null;
    private fogPixels = new Uint8Array(FOG_SAMPLES * FOG_SAMPLES * 4);
    private fullFog: { t2d: Laya.Texture2D; tex: Laya.Texture } | null = null;
    private placeTmp = newPlaceInfo();
    private glyph: SpotGlyph = { text: "", color: "", ring: false };

    constructor(private nav: NavGrid, private spawns: SpawnInfo[]) {
        const v = this.small.view;
        Laya.stage.addChild(v);
        v.zOrder = UI_Z.minimap;   // 1.8：图层顺序见 ui/Layers
        const S = this.small.size;
        v.scrollRect = new Laya.Rectangle(0, 0, S, S);
        // 小地图是圆的（外面的金环由 FGUI 主界面画）
        this.roundMask.graphics.drawCircle(S / 2, S / 2, S / 2, "#ffffff");
        v.mask = this.roundMask;
        this.layoutSmall();
        Laya.stage.on(Laya.Event.RESIZE, this, this.onStageResize);
    }

    /** 开关大地图（M 键、点地名牌） */
    toggle() {
        if (this.onToggle) { this.onToggle(); return; }
        if (this.bigOpen) {
            this.large.view.removeSelf();
            this.closeBig();
            return;
        }
        Laya.stage.addChild(this.large.view);
        this.large.view.zOrder = UI_Z.minimap;
        this.placeBigOnStage();
    }

    /** 大地图开着（3.9b：只有大地图上能点风铃石传送） */
    get isBig(): boolean { return this.bigOpen; }

    /** 大地图的画面：大地图界面打开时把它加到自己的地图框里（左上角对齐） */
    get bigView(): Laya.Sprite { return this.large.view; }

    /** 大地图打开或改大小：(x, y) 是地图左上角的舞台坐标，size 是边长（像素） */
    openBig(x: number, y: number, size: number) {
        const p = this.large;
        p.x = x;
        p.y = y;
        if (p.size !== size) {
            p.size = size;
            p.view.scrollRect = new Laya.Rectangle(0, 0, size, size);
        }
        p.lastKey = "";
        this.bigOpen = true;
    }

    /** 大地图关上 */
    closeBig() {
        this.bigOpen = false;
    }

    /** (sx, sy)（舞台坐标）落在开着的大地图上 */
    bigContains(sx: number, sy: number): boolean {
        const p = this.large;
        return this.bigOpen && sx >= p.x && sy >= p.y && sx <= p.x + p.size && sy <= p.y + p.size;
    }

    /**
     * 大地图上 (sx, sy)（舞台坐标）点中的已激活风铃石：返回它在 waystones.markers 里的下标，没点中返回 -1。
     * 小地图上总是 -1（设计 12 §5"在大地图上点击"）。组装根在 PlayerInput 的地图点击寻路之前先问它（见 docs/进度/3.9.md）
     */
    waystoneAt(sx: number, sy: number): number {
        const src = this.waystones, c = this.center, p = this.large;
        if (!this.bigOpen || !src || !c) return -1;
        const S = p.size, scale = S / p.range;
        const lx = sx - p.x, ly = sy - p.y;
        if (lx < 0 || ly < 0 || lx > S || ly > S) return -1;
        let best = -1, bestD = MAP_WAYSTONE_PICK_R * MAP_WAYSTONE_PICK_R;
        const ms = src.markers;
        for (let i = 0; i < ms.length; i++) {
            const w = ms[i];
            if (!w.active) continue;
            const dx = S / 2 + (w.x - c.x) * scale - lx, dy = S / 2 + (w.z - c.z) * scale - ly;
            const d = dx * dx + dy * dy;
            if (d <= bestD) { bestD = d; best = i; }
        }
        return best;
    }

    /** 聚落、首领巢穴图标（3.16）。组装根在收集完场景后调用一次 */
    setLandmarks(towns: readonly MapPoi[], lairs: readonly MapPoi[]) {
        this.towns = towns;
        this.lairs = lairs;
    }

    private onStageResize() {
        this.layoutSmall();
        // 舞台上的大地图（没接界面时）跟着居中；接了界面时由界面的 onResize 调 openBig
        if (this.bigOpen && !this.onToggle) this.placeBigOnStage();
    }

    private layoutSmall() {
        const p = this.small;
        p.x = Laya.stage.width - p.size - 10;
        p.y = 10;
        p.view.pos(p.x, p.y);
        p.lastKey = "";
    }

    /** 没接界面时：大地图放在舞台中间，边长 min(W, H) − 80（同 ui/HudData 的 bigMapRect） */
    private placeBigOnStage() {
        const r = bigMapRect(Laya.stage.width, Laya.stage.height);
        this.large.view.pos(r.x, r.y);
        this.openBig(r.x, r.y, r.w);
    }

    /** 格子被修改后调用：丢掉这一块的缓存，下次绘制时重画 */
    invalidate(cx: number, cz: number) {
        const key = chunkKey(cx, cz);
        const t = this.tiles.get(key);
        if (t) { this.freeTile(t); this.tiles.delete(key); this.small.lastKey = this.large.lastKey = ""; }
    }

    /** 每帧最多新生成几块贴图（打开大地图时分几帧画完，不卡顿） */
    private buildBudget = 0;

    private tile(cx: number, cz: number): Tile | null {
        const key = chunkKey(cx, cz);
        let t = this.tiles.get(key);
        if (t) return t;
        if (this.buildBudget <= 0) return null;
        this.buildBudget--;
        const data = this.nav.getChunk(cx, cz);
        const px = this.pixels, N = CHUNK_CELLS, M = N + 2;
        // 每格所在区域（多算一圈），和上下左右任一格不同的格子是分界，画暗一些
        const keys = this.areaKeys;
        for (let lz = -1; lz <= N; lz++)
            for (let lx = -1; lx <= N; lx++)
                keys[(lz + 1) * M + lx + 1] = areaKeyAt((cx * N + lx + 0.5) * CELL, (cz * N + lz + 0.5) * CELL);
        for (let lz = 0; lz < N; lz++) {
            for (let lx = 0; lx < N; lx++) {
                // 草地、沙地按地貌着色（荒原枯黄、北域雪白……）
                const gx = cx * N + lx, gz = cz * N + lz;
                const kind = data.kindLocal(lx, lz);
                const wx = (gx + 0.5) * CELL, wz = (gz + 0.5) * CELL;
                const c = this.terraces && this.terraces.onTop(wx, wz) ? MAP_TERRACE_COLOR : cellColor(kind, wx, wz);
                // 水用固定的蓝色（不走 cellColor 的水底色）；灵桥、灵门走 COLORS 里的冷色（5.10）
                const water = kind === Cell.Water;
                const k = (lz + 1) * M + lx + 1, key = keys[k];
                const edge = keys[k - 1] !== key || keys[k + 1] !== key || keys[k - M] !== key || keys[k + M] !== key;
                // 西北向光照。保留道路、桥和水面的辨识度。
                const relief = kind === Cell.Grass || kind === Cell.Sand || kind === Cell.Mountain
                    ? Math.max(0.64, Math.min(1.18, 1 + 0.14 * (gridHeight(gx + 1, gz + 1) - gridHeight(gx, gz)))) : 1;
                const f = edge ? 0.35 : relief;
                const i = (lz * N + lx) * 4;
                px[i] = Math.min(255, (water ? 0.16 : c[0]) * 255 * f);
                px[i + 1] = Math.min(255, (water ? 0.73 : c[1]) * 255 * f);
                px[i + 2] = Math.min(255, (water ? 0.71 : c[2]) * 255 * f);
                px[i + 3] = 255;
            }
        }
        const t2d = new Laya.Texture2D(N, N, Laya.TextureFormat.R8G8B8A8, false, false, false);
        t2d.filterMode = Laya.FilterMode.Point;
        t2d.wrapModeU = Laya.WrapMode.Clamp;
        t2d.wrapModeV = Laya.WrapMode.Clamp;
        t2d.setPixelsData(px, false, false);
        t = { t2d, tex: new Laya.Texture(t2d), fogKeys: null, fogTex: null, fogT2d: null, fogVer: -1 };
        this.tiles.set(key, t);
        return t;
    }

    private freeTile(t: Tile) {
        t.t2d.destroy();
        if (t.fogT2d) t.fogT2d.destroy();
    }

    /**
     * 这一块的迷雾贴图（3.9）：null = 不用盖；undefined = 这一帧的生成预算用完了，下一帧再画。
     * 每块按 FOG_SAMPLES² 个点取小地名（第一次时算，之后缓存），点亮版本变了才重新生成贴图。
     * 全部没点亮的块共用一张贴图（fullFog），部分点亮的块各自一张。
     */
    private fogTile(t: Tile, cx: number, cz: number): Laya.Texture | null | undefined {
        const fog = this.fog;
        if (!fog) return null;
        if (t.fogVer === fog.version) return t.fogTex;
        const n = FOG_SAMPLES, step = CHUNK_SIZE / n;
        if (!t.fogKeys) {
            if (this.buildBudget <= 0) return undefined;
            this.buildBudget--;
            const keys = new Float64Array(n * n), p = this.placeTmp;
            for (let j = 0; j < n; j++)
                for (let i = 0; i < n; i++)
                    keys[j * n + i] = placeAt(cx * CHUNK_SIZE + (i + 0.5) * step, cz * CHUNK_SIZE + (j + 0.5) * step, p).placeKey;
            t.fogKeys = keys;
        }
        const keys = t.fogKeys;
        let unlit = 0;
        for (let i = 0; i < keys.length; i++) if (fogged(fog, keys[i])) unlit++;
        if (t.fogT2d) { t.fogT2d.destroy(); t.fogT2d = null; }
        t.fogVer = fog.version;
        if (unlit === 0) { t.fogTex = null; return null; }
        if (unlit === keys.length) { t.fogTex = this.fullFogTex(); return t.fogTex; }
        const px = this.fogPixels, c = MAP_FOG_RGBA;
        for (let i = 0; i < keys.length; i++) {
            px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = fogged(fog, keys[i]) ? c[3] : 0;
        }
        t.fogT2d = this.makeTex(n, px);
        t.fogTex = new Laya.Texture(t.fogT2d);
        return t.fogTex;
    }

    private fullFogTex(): Laya.Texture {
        if (!this.fullFog) {
            const px = this.fogPixels, c = MAP_FOG_RGBA;
            for (let i = 0; i < FOG_SAMPLES * FOG_SAMPLES; i++) { px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = c[3]; }
            const t2d = this.makeTex(FOG_SAMPLES, px);
            this.fullFog = { t2d, tex: new Laya.Texture(t2d) };
        }
        return this.fullFog.tex;
    }

    /** 迷雾贴图要线性过滤（边缘柔一些），其余同地形贴图 */
    private makeTex(n: number, px: Uint8Array): Laya.Texture2D {
        const t2d = new Laya.Texture2D(n, n, Laya.TextureFormat.R8G8B8A8, false, false, false);
        t2d.filterMode = Laya.FilterMode.Bilinear;
        t2d.wrapModeU = Laya.WrapMode.Clamp;
        t2d.wrapModeV = Laya.WrapMode.Clamp;
        t2d.setPixelsData(px, false, false);
        return t2d;
    }

    /** 地图中心（玩家）的世界坐标，update 时记录，供点击换算用 */
    private center: Vec2 | null = null;

    /**
     * 屏幕坐标是否落在地图上；落在地图上则返回对应的世界坐标，否则返回 null。
     * 大地图开着时先看大地图，再看小地图（两者只是 size / range 不同）。
     */
    pick(sx: number, sy: number): Vec2 | null {
        if (!this.center) return null;
        if (this.bigOpen) {
            const r = this.pickPane(this.large, sx, sy);
            if (r) return r;
        }
        return this.small.view.visible ? this.pickPane(this.small, sx, sy) : null;
    }

    private pickPane(p: MapPane, sx: number, sy: number): Vec2 | null {
        const c = this.center!;
        const lx = sx - p.x, ly = sy - p.y, S = p.size;
        if (lx < 0 || ly < 0 || lx > S || ly > S) return null;
        // 小地图是圆的：圆外（四个角）不算
        if (!p.big && (lx - S / 2) ** 2 + (ly - S / 2) ** 2 > (S / 2) ** 2) return null;
        const k = p.range / S;
        return { x: c.x + (lx - S / 2) * k, z: c.z + (ly - S / 2) * k };
    }

    update(player: Vec2, heading: number, units: MapUnit[], target: Vec2 | null) {
        this.center = { x: player.x, z: player.z };
        this.buildBudget = 12;
        this.drawPane(this.small, player, heading, units, target);
        if (this.bigOpen) this.drawPane(this.large, player, heading, units, target);
        // 回收按显示范围大的那个算（大地图开着时它的范围包含小地图）
        const p = this.bigOpen ? this.large : this.small;
        const ox = player.x - p.range / 2, oz = player.z - p.range / 2;
        this.trimTiles(Math.floor(ox / CHUNK_SIZE), Math.floor((ox + p.range) / CHUNK_SIZE),
            Math.floor(oz / CHUNK_SIZE), Math.floor((oz + p.range) / CHUNK_SIZE));
    }

    private drawPane(pane: MapPane, player: Vec2, heading: number, units: MapUnit[], target: Vec2 | null) {
        this.cur = pane;
        const S = pane.size, R = pane.range, scale = S / R;
        const ox = player.x - R / 2, oz = player.z - R / 2;   // 左上角的世界坐标
        const toX = (wx: number) => (wx - ox) * scale, toY = (wz: number) => (wz - oz) * scale;

        // 地图层：玩家每移动约 1 像素才重画（贴图都已缓存，很便宜）
        // 大地图迷雾（3.9）：点亮列表变了也要重画。小地图不画迷雾（见 docs/进度/3.9.md）
        const fogOn = pane.big && !!this.fog;
        const key = `${Math.round(ox * scale)},${Math.round(oz * scale)},${S},${fogOn ? this.fog!.version : -1}`;
        if (key !== pane.lastKey) {
            pane.lastKey = key;
            const g = pane.mapLayer.graphics;
            g.clear();
            g.drawRect(0, 0, S, S, "#1a2a3a");
            const c0x = Math.floor(ox / CHUNK_SIZE), c1x = Math.floor((ox + R) / CHUNK_SIZE);
            const c0z = Math.floor(oz / CHUNK_SIZE), c1z = Math.floor((oz + R) / CHUNK_SIZE);
            const tw = CHUNK_SIZE * scale;
            let missing = false;
            for (let cz = c0z; cz <= c1z; cz++)
                for (let cx = c0x; cx <= c1x; cx++) {
                    const t = this.tile(cx, cz);
                    if (t) g.drawTexture(t.tex, toX(cx * CHUNK_SIZE), toY(cz * CHUNK_SIZE), tw + 0.5, tw + 0.5);
                    else missing = true;
                    if (t && fogOn) {
                        const f = this.fogTile(t, cx, cz);
                        if (f) g.drawTexture(f, toX(cx * CHUNK_SIZE), toY(cz * CHUNK_SIZE), tw + 0.5, tw + 0.5);
                        else if (f === undefined) missing = true;
                    }
                }
            if (missing) pane.lastKey = "";   // 下一帧继续画没生成完的块
        }

        // 图标层：每帧重画
        const g = pane.iconLayer.graphics;
        g.clear();
        for (const s of this.spawns) {
            const x = toX(s.x), y = toY(s.z), r = Math.max(3, s.radius * scale);
            if (x < -r || y < -r || x > S + r || y > S + r) continue;
            g.drawCircle(x, y, r, null, rgbToCss(unitDef(s.kind).color), 1);
        }
        this.drawNames(g, ox, oz, toX, toY);
        this.drawLandmarks(g, toX, toY);
        this.drawWaystones(g, toX, toY);
        this.drawSpots(g, toX, toY);
        const dot = pane.big ? 2 : 2.5;
        for (const u of units) {
            if (u.mods && u.mods.hidden) continue;   // 隐身的怪（5.8 潜伏、白天幽灵）不画，否则小地图暴露位置
            const x = toX(u.pos.x), y = toY(u.pos.z);
            if (x < 0 || y < 0 || x > S || y > S) continue;
            g.drawCircle(x, y, dot, u.state === "chase" ? "#ff3366" : rgbToCss(unitDef(u.kind).color), "#000000", 0.5);
        }
        if (target) {
            const x = Math.min(S - 4, Math.max(4, toX(target.x))), y = Math.min(S - 4, Math.max(4, toY(target.z)));
            g.drawCircle(x, y, 4, null, "#ffdd22", 2);
        }
        this.drawQuestMarks(g, player, scale);
        // 玩家箭头（heading 0 = +Z = 屏幕下方）
        const px = S / 2, py = S / 2, sn = Math.sin(heading), cs = Math.cos(heading), L = 8;
        g.drawPoly(0, 0, [
            px + sn * L, py + cs * L,
            px - sn * L * 0.5 + cs * L * 0.55, py - cs * L * 0.5 - sn * L * 0.55,
            px - sn * L * 0.5 - cs * L * 0.55, py - cs * L * 0.5 + sn * L * 0.55,
        ], "#3388ff", "#ffffff", 1.5);
        // 大地图画白框和北线；小地图的金环、"北"由 FGUI 主界面画
        if (pane.big) {
            g.drawRect(0, 0, S, S, null, "#482617", 8);
            g.drawRect(3, 3, S - 6, S - 6, null, "#efb764", 2);
            g.drawLine(S / 2, 3, S / 2, 12, "#ffffff", 1);   // 北 = -Z = 上方
        }
    }

    /** 聚落（房子：方块 + 屋顶）和首领巢穴（暗红菱形 + 白边）。不在地图里的不画；大地图上写名字 */
    private drawLandmarks(g: Laya.Graphics, toX: (x: number) => number, toY: (z: number) => number) {
        const S = this.cur.size, big = this.cur.big, font = "12px Arial";
        for (const t of this.towns) {
            const x = toX(t.x), y = toY(t.z);
            if (x < 6 || y < 6 || x > S - 6 || y > S - 6) continue;
            g.drawPoly(0, 0, [x - 6, y - 1, x, y - 7, x + 6, y - 1], "#c0603a", "#000000", 1);
            g.drawRect(x - 4.5, y - 1, 9, 6, "#f0e2c0", "#000000", 1);
            if (big && t.label) g.fillBorderText(t.label, x, y + 7, font, "#fff6d8", "center", 2, "#000000");
        }
        for (const l of this.lairs) {
            const x = toX(l.x), y = toY(l.z);
            if (x < 7 || y < 7 || x > S - 7 || y > S - 7) continue;
            g.drawPoly(0, 0, [x, y - 7, x + 6, y, x, y + 7, x - 6, y], "#7a1020", "#ffffff", 1.5);
            g.drawCircle(x, y, 1.8, "#ffffff");
            if (big && l.label) g.fillBorderText(l.label, x, y + 8, font, "#ffb0b0", "center", 2, "#000000");
        }
    }

    /** 已激活的风铃石（3.9b）：青色菱形 + 竖线；大地图上写名字 */
    private drawWaystones(g: Laya.Graphics, toX: (x: number) => number, toY: (z: number) => number) {
        const src = this.waystones;
        if (!src) return;
        const S = this.cur.size, big = this.cur.big;
        for (const w of src.markers) {
            if (!w.active) continue;
            const x = toX(w.x), y = toY(w.z);
            if (x < 6 || y < 8 || x > S - 6 || y > S - 8) continue;
            g.drawPoly(0, 0, [x, y - 8, x + 5, y, x, y + 8, x - 5, y], MAP_WAYSTONE_COLOR, "#000000", 1.5);
            g.drawLine(x, y - 4, x, y + 4, "#0a3a44", 1.5);
            if (big && w.label) g.fillBorderText(w.label, x, y + 9, "12px Arial", "#c8fbff", "center", 2, "#000000");
        }
    }

    /** 锁点问号和 ✓（3.9a）：灰色 = 能力不足；金色 = 现在能去（脉动，获得能力后闪烁 10 秒）；✓ = 已到达 */
    private drawSpots(g: Laya.Graphics, toX: (x: number) => number, toY: (z: number) => number) {
        const src = this.spots;
        if (!src) return;
        const S = this.cur.size, big = this.cur.big, t = src.time;
        for (const m of src.markers) {
            const gl = spotGlyph(m, big, t, this.glyph);
            if (!gl) continue;
            const x = toX(m.x), y = toY(m.z);
            if (x < 7 || y < 7 || x > S - 7 || y > S - 7) continue;
            if (m.state === "open") {
                // 金色问号脉动；闪烁期间再加一圈亮环
                g.drawCircle(x, y, 6.5 + Math.sin(t * 5), "#3a2a00", gl.color, 1.5);
                if (gl.ring) g.drawCircle(x, y, 11, null, "#fff2a0", 2);
            } else {
                g.drawCircle(x, y, 6, "#1c2128", gl.color, 1);
            }
            g.fillText(gl.text, x, y - 6.5, "bold 12px Arial", gl.color, "center");
        }
    }

    /** 追踪任务的感叹号：在地图里画在目标处，在外面贴边并加一个指向目标的小三角 */
    private drawQuestMarks(g: Laya.Graphics, player: Vec2, scale: number) {
        const src = this.quests;
        if (!src) return;
        const S = this.cur.size, R = MAP_MARK_R, m = this.mark;
        for (const q of src.markers) {
            const place = this.cur.big ? markerPlace : markerPlaceRound;
            place((q.x - player.x) * scale, (q.z - player.z) * scale, S, MAP_MARK_EDGE, m);
            const c = q.main ? MAP_MARK_COLOR.main : MAP_MARK_COLOR.area;
            if (m.edge) {
                // 小三角：从圆心往"中心 → 目标"方向伸出去
                const ax = m.x - S / 2, ay = m.y - S / 2, len = Math.hypot(ax, ay) || 1;
                const ux = ax / len, uy = ay / len;
                g.drawPoly(0, 0, [
                    m.x + ux * (R + 5), m.y + uy * (R + 5),
                    m.x + ux * R - uy * 4, m.y + uy * R + ux * 4,
                    m.x + ux * R + uy * 4, m.y + uy * R - ux * 4,
                ], c, "#000000", 1);
            }
            g.drawCircle(m.x, m.y, R, c, "#000000", 1.5);
            g.fillText("!", m.x, m.y - 6.5, "bold 13px Arial", "#3a2a00", "center");
        }
    }

    private labelInfo = newPlaceInfo();

    /**
     * 区域名和小地名。在显示范围里每隔一段取样，找出露在地图里的区域和小地名格子：
     * - 区域名写在区域和显示范围相交部分的中间（小地图上当前区域的名字因此始终可见）；
     * - 大地图上小地名写在小地名格子的中心（格子中心不在地图里就不写）
     */
    private drawNames(g: Laya.Graphics, ox: number, oz: number, toX: (x: number) => number, toY: (z: number) => number) {
        const S = this.cur.size, R = this.cur.range, big = this.cur.big;
        const fs = big ? 20 : 14, font = `bold ${fs}px Arial`;
        const pfs = 13, pfont = `${pfs}px Arial`;
        const steps = big ? 8 : 3;
        const areas = new Map<number, { name: string; named: boolean; box: number[]; sx: number; sz: number }>();
        const places = new Map<number, { name: string; x: number; z: number }>();
        const p = this.labelInfo;
        for (let j = 0; j <= steps; j++) {
            for (let i = 0; i <= steps; i++) {
                const wx = ox + R * i / steps, wz = oz + R * j / steps;
                placeAt(wx, wz, p);
                if (!areas.has(p.area.key)) {
                    areas.set(p.area.key, { name: p.areaName, named: isNamedArea(p.area), box: [wx, wz, wx, wz], sx: wx, sz: wz });
                } else {
                    const b = areas.get(p.area.key)!.box;
                    b[0] = Math.min(b[0], wx); b[1] = Math.min(b[1], wz); b[2] = Math.max(b[2], wx); b[3] = Math.max(b[3], wz);
                }
                // 3.9：没点亮的小地名不写名字（设计 12 §2）
                if (big && !places.has(p.placeKey) && !fogged(this.fog, p.placeKey)) places.set(p.placeKey, { name: p.placeName, x: p.placeX, z: p.placeZ });
            }
        }
        if (big) {
            for (const pl of places.values()) {
                unwarp(pl.x, pl.z);
                const x = toX(warped.x), y = toY(warped.z);
                if (x < 30 || y < 10 || x > S - 30 || y > S - 10) continue;
                g.drawCircle(x, y, 2, "#fff6d8", "#000000", 0.5);
                g.fillBorderText(pl.name, x, y + 4, pfont, "#e8e0c8", "center", 2, "#000000");
            }
        }
        for (const a of areas.values()) {
            // 取样点在这个区域里的范围（区域露出来的部分）的中间；那里不属于这个区域（区域是弯的）就用第一个取样点
            let cx = (a.box[0] + a.box[2]) / 2, cz = (a.box[1] + a.box[3]) / 2;
            if (areaKeyAt(cx, cz) !== areaKeyAt(a.sx, a.sz)) { cx = a.sx; cz = a.sz; }
            const x = Math.min(S - fs * 3, Math.max(fs * 3, toX(cx)));
            const y = Math.min(S - fs * 2, Math.max(fs, toY(cz) - fs * 1.4));
            g.fillBorderText(a.name, x, y, font, a.named ? "#fff6d8" : "#cfd8e0", "center", 3, "#000000");
        }
    }

    /** 回收远离显示范围的贴图 */
    private trimTiles(c0x: number, c1x: number, c0z: number, c1z: number) {
        if (this.tiles.size < 1200) return;
        for (const [key, t] of this.tiles) {
            const cx = Math.floor(key / 65536) - 32768, cz = (key % 65536) - 32768;
            if (cx < c0x - 4 || cx > c1x + 4 || cz < c0z - 4 || cz > c1z + 4) { this.freeTile(t); this.tiles.delete(key); }
        }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        for (const t of this.tiles.values()) this.freeTile(t);
        this.tiles.clear();
        if (this.fullFog) { this.fullFog.t2d.destroy(); this.fullFog = null; }
        this.small.view.destroy(true);
        this.large.view.destroy(true);
    }
}


