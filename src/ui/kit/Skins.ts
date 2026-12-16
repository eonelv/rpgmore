/**
 * UI 皮肤表（任务 2.7a）：素材文件名 → 路径、原图尺寸、9 宫格边距；品质 → 品质框；图标路径。
 *
 * 来源：docs/素材需求/S2-UI与图标.md §2、§3（2.8 的需求单），docs/进度/2.8.md"接入说明"。
 *
 * 9 宫格顺序：需求单写的是 **左, 上, 右, 下**；Laya 的 sizeGrid（Graphics.draw9Grid、Texture._sizeGrid）是
 * **上, 右, 下, 左**（engine/types/LayaAir.d.ts 的 Draw9GridTextureCmd.sizeGrid 注释；引擎 writeNineGridAxes 里
 * o[0] 用在 y 方向上边、o[1] 右、o[2] 下、o[3] 左，已核对 3.4.2 的 laya.core.js）。表里按需求单的顺序抄写（方便对照），
 * 由 ltrbToSizeGrid 转换。tools/test/ui.test.ts 用需求单原文核对这张表。
 *
 * 路径：IDE 构建后 assets/ 是资源根，所以 URL 不带 "assets/"（和 world/WaterShader 的 "resources/RpgWater.shader" 一样）。
 * 发布包是否包含 gen/ 见 docs/进度/2.7a.md"发布包和 mipmap"；以后素材挪到 resources/ 下时只改 UI_ASSET_ROOT。
 *
 * 纯数据和纯函数，不依赖 Laya（Node 里可以直接 import）。
 */
import { ITEM_TEMPLATES, Quality, QUALITY_ORDER } from "../../data/Items";
import { MATERIALS } from "../../data/Materials";

/** UI 素材的根路径（相对 IDE 的资源根） */
export const UI_ASSET_ROOT = "gen/";

/** 需求单里的 9 宫格边距，顺序 左, 上, 右, 下（像素） */
export type GridLTRB = readonly [number, number, number, number];

/** 需求单顺序（左, 上, 右, 下）→ Laya 顺序（上, 右, 下, 左） */
export function ltrbToSizeGrid(g: GridLTRB): number[] {
    const [l, t, r, b] = g;
    return [t, r, b, l];
}

/** 一张 UI 皮肤 */
export interface SkinDef {
    /** 加载用的 URL */
    readonly url: string;
    /** 原图宽、高（像素） */
    readonly w: number;
    readonly h: number;
    /** Laya 顺序的 9 宫格（上, 右, 下, 左）；null = 整图，不拉伸 */
    readonly grid: readonly number[] | null;
}

/** UI 框架的文件名（不含扩展名），需求单 §2 的 19 项 */
export type SkinId =
    | "panel_large" | "panel_medium" | "panel_small" | "title_bar"
    | "btn_normal" | "btn_pressed" | "btn_disabled" | "btn_close"
    | "tab_normal" | "tab_selected" | "scroll_track" | "scroll_thumb"
    | "slot_bg" | "tooltip_bg"
    | "bar_bg" | "bar_fill_hp" | "bar_fill_spirit" | "bar_fill_boss"
    | "skill_frame";

/** 需求单 §2 原样抄写：[宽, 高, 9 宫格（左,上,右,下）或 null] */
const SKIN_TABLE: Readonly<Record<SkinId, readonly [number, number, GridLTRB | null]>> = {
    panel_large: [256, 256, [24, 24, 24, 24]],
    panel_medium: [128, 128, [16, 16, 16, 16]],
    panel_small: [64, 64, [12, 12, 12, 12]],
    title_bar: [256, 48, [24, 16, 24, 16]],
    btn_normal: [128, 48, [16, 16, 16, 16]],
    btn_pressed: [128, 48, [16, 16, 16, 16]],
    btn_disabled: [128, 48, [16, 16, 16, 16]],
    btn_close: [48, 48, null],
    tab_normal: [96, 40, [12, 12, 12, 8]],
    tab_selected: [96, 40, [12, 12, 12, 8]],
    scroll_track: [16, 64, [4, 8, 4, 8]],
    scroll_thumb: [16, 32, [4, 8, 4, 8]],
    slot_bg: [64, 64, [10, 10, 10, 10]],
    tooltip_bg: [64, 64, [12, 12, 12, 12]],
    bar_bg: [128, 16, [8, 6, 8, 6]],
    bar_fill_hp: [128, 16, [8, 6, 8, 6]],
    bar_fill_spirit: [128, 16, [8, 6, 8, 6]],
    bar_fill_boss: [128, 16, [8, 6, 8, 6]],
    skill_frame: [96, 96, null],
};

function buildSkins(): Record<SkinId, SkinDef> {
    const out = {} as Record<SkinId, SkinDef>;
    for (const id of Object.keys(SKIN_TABLE) as SkinId[]) {
        const [w, h, g] = SKIN_TABLE[id];
        out[id] = { url: `${UI_ASSET_ROOT}ui/${id}.png`, w, h, grid: g ? ltrbToSizeGrid(g) : null };
    }
    return out;
}

/** 全部 UI 皮肤（Laya 顺序的 9 宫格） */
export const SKINS: Readonly<Record<SkinId, SkinDef>> = buildSkins();

/**
 * 钓鱼拉力条（4.4，ui/FishingHud）用的皮肤：没有单独素材，复用 S2 的条（S4 需求单 4.12 复核建议 4）。
 * 绿区、指针由代码画。图片没加载时 paintSkin 画纯色块
 */
export const FISH_BAR_SKINS: Readonly<{ bg: SkinId; progress: SkinId }> = { bg: "bar_bg", progress: "bar_fill_spirit" };

/** 品质框的原图边长（像素，需求单 §3：64×64，中间 48×48 透明，整图不拉伸） */
export const QUALITY_FRAME_SIZE = 64;

/** 品质 → 品质框 URL（文件名 frame_<品质 id>，和 data/Items 的 Quality 一致） */
export function qualityFrame(q: Quality): string {
    return `${UI_ASSET_ROOT}ui/frame_${q}.png`;
}

/** 装备图标 URL。icon 是模板的 icon 字段，例如 "icon_bow_01"（data/Items ITEM_TEMPLATES） */
export function equipIcon(icon: string): string {
    return `${UI_ASSET_ROOT}icons/equip/${icon}.png`;
}

/** 素材图标 URL。id 是 data/Materials 的素材 id，例如 "oak" */
export function matIcon(id: string): string {
    return `${UI_ASSET_ROOT}icons/mat/icon_mat_${id}.png`;
}

/**
 * 第一批要预加载的全部 URL：UI 框架 19 张、品质框 5 张、现有装备模板用到的图标、现有素材的图标。
 * 去重（两个模板可能共用一个图标）。顺序固定，方便测试
 */
export function preloadUrls(): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (u: string) => { if (!seen.has(u)) { seen.add(u); out.push(u); } };
    for (const id of Object.keys(SKINS) as SkinId[]) add(SKINS[id].url);
    for (const q of QUALITY_ORDER) add(qualityFrame(q));
    for (const id of Object.keys(ITEM_TEMPLATES)) add(equipIcon(ITEM_TEMPLATES[id].icon));
    for (const id of Object.keys(MATERIALS)) add(matIcon(id));
    return out;
}

/**
 * 加载失败时代替皮肤的纯色（皮革和黄铜）。
 * 只在图片没加载到时使用，所以不追求和素材一样
 */
export const FALLBACK = {
    /** 面板底色 */
    panel: "#783b24",
    /** 面板描边 */
    panelLine: "#ca8b45",
    /** 标题栏 */
    title: "#783b24",
    /** 格子底色 */
    slot: "#40251f",
    /** 格子描边 */
    slotLine: "#ac693a",
    /** 页签（未选中 / 选中） */
    tab: "#86421f",
    tabSelected: "#08766f",
    /** 关闭按钮 */
    close: "#8a2c2c",
    /** 提示卡片底色 */
    tooltip: "#40251f",
    /** 按钮 */
    button: "#08766f",
} as const;

/** 面板文字颜色（米白和浅金，设计 22 §2.1 避免纯白） */
export const TEXT_COLOR = {
    /** 正文 */
    body: "#ece6d6",
    /** 标题 */
    title: "#fff0c4",
    /** 描边 */
    stroke: "#34180f",
    /** 次要文字（数量角标等） */
    dim: "#e1c7a5",
} as const;

/** Laya 动态行与读条共用的纸底，边界和文字分别排版。 */
export function paperCard(g: Laya.Graphics, x: number, y: number, w: number, h: number) {
    if (w < 6 || h < 6) return;
    if (typeof g.loadImage === "function") {
        g.loadImage("resources/ui/journey/dialogue.png", x - 5, y - 4, w + 10, h + 8);
        return;
    }
    g.drawRect(x, y, w, h, "#86421f", "#40251f", 1);
    g.drawRect(x + 2, y + 2, w - 4, h - 4, "#ffe2b1", "#ca8b45", 1);
    g.drawRect(x + 3, y + 3, w - 6, 1, "#fff0c4");
}
