"""任务 2.8：UI 和图标的程序化占位素材。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/ui_placeholder.py               重画全部占位并打图集
    C:/Python312/python tools/gen/ui_placeholder.py --atlas-only  只按现有单图重打图集
                                                                  （正式素材覆盖单图后用这个）

输出：
    assets/gen/ui/*.png               UI 框架、品质框
    assets/gen/icons/equip/*.png      装备图标单图（40）
    assets/gen/icons/mat/*.png        素材图标单图（30）
    assets/gen/icons/icons_equip.png + .json   装备图标图集
    assets/gen/icons/icons_mat.png + .json     素材图标图集

这些都是占位：几何图形加文字/编号，不是最终美术。文件名和尺寸与需求单
docs/素材需求/S2-UI与图标.md 一致，最终素材到位后直接覆盖同名文件。

确定性：不用随机数、不写时间戳，同样的 Pillow 版本和字体得到同样的字节。
"""
from __future__ import annotations

import colorsys
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT_UI = ROOT / "assets" / "gen" / "ui"
OUT_ICONS = ROOT / "assets" / "gen" / "icons"

# 中文字体：有就用，没有改用拼音首字母（见 MATERIALS 的第 4 列）
FONT_CANDIDATES = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]

# 品质色：设计 22 §2.4
QUALITY_COLORS = [
    ("white", (0xE6, 0xE6, 0xE6)),
    ("green", (0x5C, 0xCB, 0x5F)),
    ("blue", (0x4A, 0xA3, 0xFF)),
    ("purple", (0xB3, 0x6B, 0xFF)),
    ("orange", (0xFF, 0x9A, 0x2E)),
]

# 装备部位和数量（任务 2.8 派工单）：部位英文名待 2.1 核对
EQUIP_SLOTS = [("bow", 14), ("armor", 14), ("trinket", 12)]

# 素材：(id, 显示名, 类别, 拼音首字母, 是否稀有)。
# 前 4 个 id 来自 src/data/Materials.ts，其余是本任务按设计 10 §3.1/§3.2 提议的 id。
MATERIALS = [
    ("oak", "橡木", "wood", "XM", False),
    ("plantain", "车前草", "herb", "CQ", False),
    ("copper", "铜矿", "ore", "TK", False),
    ("wolfHide", "狼皮", "hide", "LP", False),
    ("crucian", "鲫鱼", "fish", "JY", False),
    ("maple", "枫木", "wood", "FM", False),
    ("daisy", "野菊", "herb", "YJ", False),
    ("boarBristle", "猪鬃", "hide", "ZZ", False),
    ("creekFish", "溪鱼", "fish", "XY", False),
    ("windbell", "风铃草", "herb", "FL", True),
    ("mapleHeart", "枫心木", "wood", "FX", True),
    ("willow", "柳木", "wood", "LM", False),
    ("reedRoot", "芦根", "herb", "LG", False),
    ("frogSkin", "蛙皮", "hide", "WP", False),
    ("lakeCarp", "湖鲤", "fish", "HL", False),
    ("silverfish", "银鱼", "fish", "YY", False),
    ("ancientWood", "古木", "wood", "GM", False),
    ("mistShroom", "雾菇", "herb", "WG", False),
    ("mistWolfFur", "雾狼毛", "hide", "WL", False),
    ("blindFish", "盲鱼", "fish", "MY", False),
    ("peachWood", "桃木", "wood", "TM", False),
    ("glowGrass", "霞草", "herb", "XC", False),
    ("silver", "银矿", "ore", "YK", False),
    ("pollen", "花粉", "hide", "HF", False),
    ("glowTrout", "霞鳟", "fish", "XZ", False),
    ("pine", "松木", "wood", "SM", False),
    ("snowLotus", "雪莲", "herb", "XL", False),
    ("iron", "铁矿", "ore", "TK", False),
    ("snowWolfHide", "雪狼皮", "hide", "XL", False),
    ("eagleFeather", "鹰羽", "hide", "YY", False),
    ("iceFish", "冰鱼", "fish", "BY", False),   # 5.18：鱼并进素材表时补上（5.14 漏登记）
    # 5.14：四区稀有素材（设计 10 §3.2）。月华鳞是稀有鱼，其余三种是资源点；雷羽是雷鸟掉落的普通兽材（5.19 改为非稀有，同 data/Materials.ts）
    ("moonScale", "月华鳞", "fish", "YH", True),
    ("glowcap", "萤芝", "herb", "YZ", True),
    ("glowDew", "霞露", "herb", "LU", True),   # 5.19：原 "XL" 和雪莲、雪狼皮重复
    ("thunderCrystal", "雷晶", "ore", "LJ", True),
    ("thunderFeather", "雷羽", "hide", "LY", False),  # 5.19：同 data/Materials.ts，雷羽不是稀有
]

CATEGORY_COLORS = {
    "wood": (139, 98, 60),
    "herb": (82, 150, 78),
    "ore": (120, 128, 140),
    "hide": (176, 132, 92),
    "fish": (70, 128, 186),
}

# UI 框架：(文件名, 宽, 高, 9 宫格边距 (左,上,右,下) 或 None, 画法)
# 和需求单 §2 的表一一对应。
PANEL_FILL = (44, 50, 62, 235)
PANEL_EDGE = (168, 176, 190, 255)
MARK = (255, 64, 200, 255)  # 占位标记色（洋红），一眼能看出是占位

ATLAS_PAD = 2
ATLAS_COLS = 8


def load_font(size: int):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size, index=0) if p.endswith(".ttc") else ImageFont.truetype(p, size)
    return None


def new_img(w: int, h: int) -> Image.Image:
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def corner_marks(d: ImageDraw.ImageDraw, w: int, h: int, s: int):
    """四角画洋红小三角：标明是占位，同时落在 9 宫格的角上，拉伸时不变形。"""
    d.polygon([(1, 1), (1 + s, 1), (1, 1 + s)], fill=MARK)
    d.polygon([(w - 2, 1), (w - 2 - s, 1), (w - 2, 1 + s)], fill=MARK)
    d.polygon([(1, h - 2), (1 + s, h - 2), (1, h - 2 - s)], fill=MARK)
    d.polygon([(w - 2, h - 2), (w - 2 - s, h - 2), (w - 2, h - 2 - s)], fill=MARK)


def framed_box(w, h, border, fill, edge, radius, mark=True, edge_w=2):
    img = new_img(w, h)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=fill, outline=edge, width=edge_w)
    inset = max(3, border // 2)
    if w > 2 * inset + 2 and h > 2 * inset + 2:
        lighter = tuple(min(255, c + 30) for c in edge[:3]) + (120,)
        d.rounded_rectangle([inset, inset, w - 1 - inset, h - 1 - inset], radius=max(1, radius // 2), outline=lighter, width=1)
    if mark:
        corner_marks(d, w, h, max(3, min(border, 10) // 2))
    return img


def ui_panel(w, h, b):
    return framed_box(w, h, b, PANEL_FILL, PANEL_EDGE, radius=b // 2)


def ui_title_bar(w, h, b):
    return framed_box(w, h, b, (92, 70, 48, 240), (214, 180, 120, 255), radius=6)


def ui_button(state):
    def f(w, h, b):
        fill, edge = {
            "normal": ((72, 112, 150, 255), (190, 214, 236, 255)),
            "pressed": ((44, 74, 104, 255), (140, 164, 186, 255)),
            "disabled": ((96, 96, 100, 255), (140, 140, 144, 255)),
        }[state]
        img = framed_box(w, h, b, fill, edge, radius=8)
        d = ImageDraw.Draw(img)
        if state == "pressed":
            d.line([(4, 3), (w - 5, 3)], fill=(20, 30, 44, 255), width=2)  # 内凹阴影
        elif state == "normal":
            d.line([(6, 4), (w - 7, 4)], fill=(230, 240, 250, 140), width=1)  # 顶部高光
        else:
            for x in range(-h, w, 8):  # 禁用：斜线纹
                d.line([(x, h - 3), (x + h, 3)], fill=(120, 120, 124, 255), width=1)
            img = framed_overlay_edge(img, w, h, edge)
        return img
    return f


def framed_overlay_edge(img, w, h, edge):
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=8, outline=edge, width=2)
    corner_marks(d, w, h, 4)
    return img


def ui_close(w, h, b):
    img = new_img(w, h)
    d = ImageDraw.Draw(img)
    d.ellipse([2, 2, w - 3, h - 3], fill=(160, 56, 56, 255), outline=(240, 200, 200, 255), width=2)
    m = w // 4 + 2
    d.line([(m, m), (w - 1 - m, h - 1 - m)], fill=(250, 240, 240, 255), width=4)
    d.line([(w - 1 - m, m), (m, h - 1 - m)], fill=(250, 240, 240, 255), width=4)
    return img


def ui_tab(selected):
    def f(w, h, b):
        img = new_img(w, h)
        d = ImageDraw.Draw(img)
        fill = (72, 112, 150, 255) if selected else (52, 60, 74, 255)
        edge = (230, 210, 150, 255) if selected else (130, 140, 156, 255)
        # 只圆上面两个角：画一个高出底边的圆角矩形
        d.rounded_rectangle([0, 0, w - 1, h + 8], radius=8, fill=fill, outline=edge, width=2)
        if selected:
            d.line([(6, 3), (w - 7, 3)], fill=(240, 220, 160, 255), width=2)
        d.polygon([(1, 1), (6, 1), (1, 6)], fill=MARK)
        d.polygon([(w - 2, 1), (w - 7, 1), (w - 2, 6)], fill=MARK)
        return img
    return f


def ui_scroll_track(w, h, b):
    return framed_box(w, h, b, (30, 34, 42, 200), (90, 98, 112, 255), radius=w // 2 - 1, mark=False, edge_w=1)


def ui_scroll_thumb(w, h, b):
    img = framed_box(w, h, b, (150, 162, 180, 255), (220, 228, 238, 255), radius=w // 2 - 1, mark=False, edge_w=1)
    d = ImageDraw.Draw(img)
    cy = h // 2
    for dy in (-4, 0, 4):
        d.line([(4, cy + dy), (w - 5, cy + dy)], fill=MARK, width=1)
    return img


def ui_slot(w, h, b):
    return framed_box(w, h, b, (28, 32, 40, 220), (96, 104, 118, 255), radius=6)


def ui_tooltip(w, h, b):
    return framed_box(w, h, b, (24, 26, 32, 240), (200, 190, 150, 255), radius=6)


def ui_bar_bg(w, h, b):
    return framed_box(w, h, b, (24, 24, 28, 220), (120, 120, 130, 255), radius=h // 2 - 1, mark=False)


def ui_bar_fill(color):
    def f(w, h, b):
        img = new_img(w, h)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=h // 2 - 1, fill=color + (255,))
        light = tuple(min(255, c + 60) for c in color) + (200,)
        d.line([(b, 2), (w - 1 - b, 2)], fill=light, width=1)
        return img
    return f


def ui_skill_frame(w, h, b):
    img = new_img(w, h)
    d = ImageDraw.Draw(img)
    d.ellipse([1, 1, w - 2, h - 2], fill=(30, 36, 46, 200), outline=(200, 208, 220, 255), width=4)
    d.ellipse([10, 10, w - 11, h - 11], outline=(110, 120, 136, 255), width=1)
    for ang_pts in ([(w // 2, 0), (w // 2 - 5, 9), (w // 2 + 5, 9)],):
        d.polygon(ang_pts, fill=MARK)
    return img


def quality_frame(color):
    def f(w, h, b):
        img = new_img(w, h)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=6, outline=color + (255,), width=4)
        light = tuple(min(255, c + 50) for c in color) + (200,)
        d.rounded_rectangle([4, 4, w - 5, h - 5], radius=3, outline=light, width=1)
        # 四角加厚的小三角，品质越高越容易分辨（颜色本身已区分）
        for (x0, y0, sx, sy) in ((0, 0, 1, 1), (w - 1, 0, -1, 1), (0, h - 1, 1, -1), (w - 1, h - 1, -1, -1)):
            d.polygon([(x0, y0), (x0 + 12 * sx, y0), (x0, y0 + 12 * sy)], fill=color + (255,))
        return img
    return f


# (文件名, 宽, 高, 9 宫格边距, 画法)。边距格式：左, 上, 右, 下
UI_SPECS = [
    ("panel_large", 256, 256, (24, 24, 24, 24), ui_panel),
    ("panel_medium", 128, 128, (16, 16, 16, 16), ui_panel),
    ("panel_small", 64, 64, (12, 12, 12, 12), ui_panel),
    ("title_bar", 256, 48, (24, 16, 24, 16), ui_title_bar),
    ("btn_normal", 128, 48, (16, 16, 16, 16), ui_button("normal")),
    ("btn_pressed", 128, 48, (16, 16, 16, 16), ui_button("pressed")),
    ("btn_disabled", 128, 48, (16, 16, 16, 16), ui_button("disabled")),
    ("btn_close", 48, 48, None, ui_close),
    ("tab_normal", 96, 40, (12, 12, 12, 8), ui_tab(False)),
    ("tab_selected", 96, 40, (12, 12, 12, 8), ui_tab(True)),
    ("scroll_track", 16, 64, (4, 8, 4, 8), ui_scroll_track),
    ("scroll_thumb", 16, 32, (4, 8, 4, 8), ui_scroll_thumb),
    ("slot_bg", 64, 64, (10, 10, 10, 10), ui_slot),
    ("tooltip_bg", 64, 64, (12, 12, 12, 12), ui_tooltip),
    ("bar_bg", 128, 16, (8, 6, 8, 6), ui_bar_bg),
    ("bar_fill_hp", 128, 16, (8, 6, 8, 6), ui_bar_fill((200, 64, 60))),
    ("bar_fill_spirit", 128, 16, (8, 6, 8, 6), ui_bar_fill((90, 200, 210))),
    ("bar_fill_boss", 128, 16, (8, 6, 8, 6), ui_bar_fill((170, 40, 120))),
    ("skill_frame", 96, 96, None, ui_skill_frame),
] + [(f"frame_{name}", 64, 64, None, quality_frame(col)) for name, col in QUALITY_COLORS]


# ---------------------------------------------------------------- 图标

def hue_color(i: int, n: int, s=0.45, v=0.62):
    r, g, b = colorsys.hsv_to_rgb((i / n) % 1.0, s, v)
    return (round(r * 255), round(g * 255), round(b * 255))


def outlined_text(d, xy, text, font, fill, stroke=(20, 20, 24, 255), anchor="mm", sw=2):
    d.text(xy, text, font=font, fill=fill, anchor=anchor, stroke_width=sw, stroke_fill=stroke)


SILHOUETTE = (240, 236, 222, 255)
SIL_DARK = (60, 48, 40, 255)


def draw_bow(d, i):
    # 弧线（弓身）+ 直线（弦）+ 一支箭；弧度随序号略变
    bend = 14 + (i % 4) * 3
    box = [14 - bend + 14, 8, 14 + bend + 14 + 10, 56]
    d.arc(box, start=100, end=260, fill=SILHOUETTE, width=5)
    x_tip = (box[0] + box[2]) / 2
    d.line([(x_tip - 1, 10), (x_tip - 1, 54)], fill=(210, 210, 210, 255), width=1)
    d.line([(box[0] + 4, 32), (54, 32)], fill=SILHOUETTE, width=2)
    d.polygon([(56, 32), (50, 28), (50, 36)], fill=SILHOUETTE)


def draw_armor(d, i):
    # 梯形（衣身）+ 两个小梯形（袖子）+ 领口
    top = 14 + (i % 3) * 2
    d.polygon([(22, top), (42, top), (48, 54), (16, 54)], fill=SILHOUETTE, outline=SIL_DARK)
    d.polygon([(22, top), (10, top + 10), (14, top + 20), (20, top + 12)], fill=SILHOUETTE, outline=SIL_DARK)
    d.polygon([(42, top), (54, top + 10), (50, top + 20), (44, top + 12)], fill=SILHOUETTE, outline=SIL_DARK)
    d.polygon([(27, top), (37, top), (32, top + 8)], fill=SIL_DARK)
    d.line([(32, top + 8), (32, 54)], fill=SIL_DARK, width=1)


def draw_trinket(d, i):
    # 圆环 + 挂绳 + 一颗宝石
    r = 14 + (i % 3) * 2
    cx, cy = 32, 34
    d.line([(cx, 6), (cx, cy - r)], fill=(210, 200, 170, 255), width=2)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=SILHOUETTE, width=5)
    d.ellipse([cx - 5, cy + r - 5, cx + 5, cy + r + 5], fill=(250, 250, 255, 255), outline=SIL_DARK)


DRAWERS = {"bow": draw_bow, "armor": draw_armor, "trinket": draw_trinket}


def equip_icon(slot: str, idx: int, count: int, font_num) -> Image.Image:
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    base = hue_color(idx - 1, count)
    d.rounded_rectangle([5, 5, 58, 58], radius=10, fill=base + (255,))
    DRAWERS[slot](d, idx)
    num = f"{idx:02d}"
    if font_num:
        outlined_text(d, (60, 61), num, font_num, (255, 255, 255, 255), anchor="rs")
    else:
        d.text((44, 50), num, fill=(255, 255, 255, 255))
    return img


def mat_icon(name: str, cat: str, initials: str, rare: bool, font_cn, font_lat) -> Image.Image:
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    col = CATEGORY_COLORS[cat]
    ring = (255, 200, 60, 255) if rare else tuple(min(255, c + 70) for c in col) + (255,)
    d.ellipse([4, 4, 59, 59], fill=col + (255,), outline=ring, width=5 if rare else 3)
    if font_cn:
        outlined_text(d, (32, 32), name[:2], font_cn, (255, 255, 255, 255))
    else:
        outlined_text(d, (32, 32), initials, font_lat, (255, 255, 255, 255)) if font_lat else d.text((22, 26), initials, fill=(255, 255, 255, 255))
    return img


def save(img: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    assert img.mode == "RGBA"
    img.save(path, format="PNG", optimize=False, compress_level=9)


def build_atlas(items: list[tuple[str, Image.Image]], out_png: Path, out_json: Path):
    cell = 64
    cols = min(ATLAS_COLS, len(items))
    rows = (len(items) + cols - 1) // cols
    w = ATLAS_PAD + cols * (cell + ATLAS_PAD)
    h = ATLAS_PAD + rows * (cell + ATLAS_PAD)
    atlas = new_img(w, h)
    frames = {}
    for k, (name, img) in enumerate(items):
        x = ATLAS_PAD + (k % cols) * (cell + ATLAS_PAD)
        y = ATLAS_PAD + (k // cols) * (cell + ATLAS_PAD)
        atlas.paste(img, (x, y))
        frames[name] = {"x": x, "y": y, "w": img.width, "h": img.height}
    save(atlas, out_png)
    meta = {
        "image": out_png.name,
        "size": {"w": w, "h": h},
        "format": "generic-grid-v1（通用格式，不是 Laya .atlas；接入时由规划者转换或改用单图）",
        "frames": frames,
    }
    out_json.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


def equip_names():
    return [f"icon_{slot}_{i:02d}" for slot, count in EQUIP_SLOTS for i in range(1, count + 1)]


def mat_names():
    return [f"icon_mat_{m[0]}" for m in MATERIALS]


def atlas_only() -> int:
    """只读现有单图重新打图集。正式素材覆盖单图后用这个，不会重画单图。"""
    for sub, names, stem in (("equip", equip_names(), "icons_equip"), ("mat", mat_names(), "icons_mat")):
        items = []
        for n in names:
            img = Image.open(OUT_ICONS / sub / f"{n}.png").convert("RGBA")
            if img.size != (64, 64):
                print(f"错误：{sub}/{n}.png 尺寸 {img.size}，应为 (64, 64)")
                return 1
            items.append((n, img))
        build_atlas(items, OUT_ICONS / f"{stem}.png", OUT_ICONS / f"{stem}.json")
    print("图集已按现有单图重建")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if "--atlas-only" in sys.argv[1:]:
        return atlas_only()
    font_cn = load_font(21)
    font_num = load_font(14)
    font_lat = load_font(22)
    print(f"中文字体：{'有' if font_cn else '无（素材图标改用拼音首字母）'}")

    for name, w, h, border, fn in UI_SPECS:
        img = fn(w, h, border[1] if border else 0)
        assert img.size == (w, h), name
        save(img, OUT_UI / f"{name}.png")

    equip = []
    for slot, count in EQUIP_SLOTS:
        for i in range(1, count + 1):
            name = f"icon_{slot}_{i:02d}"
            img = equip_icon(slot, i, count, font_num)
            save(img, OUT_ICONS / "equip" / f"{name}.png")
            equip.append((name, img))
    build_atlas(equip, OUT_ICONS / "icons_equip.png", OUT_ICONS / "icons_equip.json")

    mats = []
    for mid, mname, cat, initials, rare in MATERIALS:
        name = f"icon_mat_{mid}"
        img = mat_icon(mname, cat, initials, rare, font_cn, font_lat)
        save(img, OUT_ICONS / "mat" / f"{name}.png")
        mats.append((name, img))
    build_atlas(mats, OUT_ICONS / "icons_mat.png", OUT_ICONS / "icons_mat.json")

    print(f"UI {len(UI_SPECS)} 个，装备图标 {len(equip)} 个，素材图标 {len(mats)} 个，图集 2 张")
    return 0


if __name__ == "__main__":
    sys.exit(main())
