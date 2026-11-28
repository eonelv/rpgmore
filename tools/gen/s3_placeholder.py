"""任务 3.12：第一章（长风原、赤枫丘）头像和区域横幅的程序化占位。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/s3_placeholder.py

输出：
    assets/gen/portraits/npc_<id>.png    NPC 头像 128×128（十里亭驿 5、枫林村 5）
    assets/gen/portraits/boss_<id>.png   首领头像 128×128（裂风狼王、焚枫者）
    assets/gen/banners/banner_<id>.png   区域横幅 512×128（长风原、赤枫丘）

这些都是占位，不是最终美术：
    头像 = 圆形底色（聚落所在区域的主色）+ 名字首字 + 左上角洋红三角 + 底部洋红"占位"标签；
           首领用红色粗圈（设计 22 §2.1：首领红色描边）。
    横幅 = 主色到辅色的横向渐变 + 底部点缀色细带 + 区域名 + 四角洋红三角 + 右上角"占位"。
文件名和尺寸与需求单 docs/素材需求/S3-第一章.md 一致，正式素材到位后直接覆盖同名文件。
正式素材覆盖以后不要再运行本脚本（会把它们画回占位）。

音乐不做占位：本机没有音频合成和转码工具（需求单 §2）。

确定性：不用随机数、不写时间戳，同样的 Pillow 版本和字体得到同样的字节（写法同 ui_placeholder.py）。
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT_PORTRAITS = ROOT / "assets" / "gen" / "portraits"
OUT_BANNERS = ROOT / "assets" / "gen" / "banners"

FONT_CANDIDATES = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]

MARK = (255, 64, 200, 255)  # 占位标记色（洋红），和 ui_placeholder.py 相同
TEXT = (255, 255, 255, 255)
STROKE = (20, 20, 24, 255)
BOSS_RING = (210, 60, 60, 255)  # 首领红色描边（设计 22 §2.1）

# 区域配色（设计 22 §2.2 的色名换成具体值，需求单 §1 同表）：主色、辅色、点缀
AREAS = {
    "changfeng": {"name": "长风原", "main": (111, 168, 82), "sub": (126, 190, 228), "accent": (240, 236, 224)},
    "chifeng": {"name": "赤枫丘", "main": (192, 70, 48), "sub": (226, 168, 62), "accent": (92, 60, 40)},
}

# 头像：(文件名, 显示名, 区域 id, 是否首领)。和需求单 §3、§4 的表一一对应
PORTRAITS = [
    ("npc_postmaster", "驿丞", "changfeng", False),
    ("npc_smith", "铁匠", "changfeng", False),
    ("npc_grocerShili", "杂货商", "changfeng", False),
    ("npc_herbalist", "药师", "changfeng", False),
    ("npc_rancher", "牧场主", "changfeng", False),
    ("npc_hunter", "猎户", "chifeng", False),
    ("npc_bowyer", "制弓匠", "chifeng", False),
    ("npc_mapleElder", "守枫老人", "chifeng", False),
    ("npc_grocerFenglin", "杂货婶", "chifeng", False),
    ("npc_ranger", "巡山人", "chifeng", False),
    ("boss_galeWolfKing", "裂风狼王", "changfeng", True),
    ("boss_mapleBurner", "焚枫者", "chifeng", True),
]

# 横幅：(文件名, 区域 id)。和需求单 §5 的表一一对应
BANNERS = [
    ("banner_changfeng", "changfeng"),
    ("banner_chifeng", "chifeng"),
]


def load_font(size: int):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size, index=0) if p.endswith(".ttc") else ImageFont.truetype(p, size)
    return None


def shade(c: tuple[int, int, int], k: float) -> tuple[int, int, int]:
    """k < 1 压暗，k > 1 提亮（向白色靠）"""
    if k <= 1:
        return tuple(round(v * k) for v in c)  # type: ignore[return-value]
    t = k - 1
    return tuple(round(v + (255 - v) * t) for v in c)  # type: ignore[return-value]


def text(d: ImageDraw.ImageDraw, xy, s: str, font, fill=TEXT, sw=3, anchor="mm"):
    if font:
        d.text(xy, s, font=font, fill=fill, anchor=anchor, stroke_width=sw, stroke_fill=STROKE)
    else:
        d.text(xy, s, fill=fill, anchor=anchor)


def tag(d: ImageDraw.ImageDraw, cx: int, cy: int, s: str, font):
    """洋红底的小标签（"占位"）"""
    if font:
        l, t, r, b = d.textbbox((cx, cy), s, font=font, anchor="mm")
    else:
        l, t, r, b = cx - 12, cy - 6, cx + 12, cy + 6
    d.rounded_rectangle([l - 5, t - 2, r + 5, b + 2], radius=4, fill=MARK)
    if font:
        d.text((cx, cy), s, font=font, fill=TEXT, anchor="mm")
    else:
        d.text((cx, cy), s, fill=TEXT, anchor="mm")


def portrait(fname: str, name: str, area: str, boss: bool, font_big, font_tag) -> Image.Image:
    a = AREAS[area]
    img = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    fill = shade(a["main"], 0.62 if boss else 0.8) + (255,)
    ring = BOSS_RING if boss else shade(a["sub"], 1.0) + (255,)
    d.ellipse([4, 4, 123, 123], fill=fill, outline=ring, width=8 if boss else 5)
    # 内圈细线：点缀色，区分区域
    d.ellipse([14, 14, 113, 113], outline=a["accent"] + (255,), width=1)
    text(d, (64, 58), name[0] if font_big else fname.split("_", 1)[1][0].upper(), font_big)
    tag(d, 64, 104, "占位", font_tag)
    d.polygon([(0, 0), (22, 0), (0, 22)], fill=MARK)
    return img


def banner(area: str, font_big, font_tag) -> Image.Image:
    a = AREAS[area]
    w, h = 512, 128
    img = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    d = ImageDraw.Draw(img)
    c0, c1 = shade(a["main"], 0.85), shade(a["sub"], 0.9)
    for x in range(w):
        t = x / (w - 1)
        col = tuple(round(c0[i] + (c1[i] - c0[i]) * t) for i in range(3)) + (255,)
        d.line([(x, 0), (x, h - 1)], fill=col)
    d.rectangle([0, h - 12, w - 1, h - 1], fill=a["accent"] + (255,))
    text(d, (w // 2, 56), a["name"], font_big, sw=4)
    tag(d, w - 40, 18, "占位", font_tag)
    s = 16
    for (x, y, dx, dy) in ((0, 0, 1, 1), (w - 1, 0, -1, 1), (0, h - 1, 1, -1), (w - 1, h - 1, -1, -1)):
        d.polygon([(x, y), (x + dx * s, y), (x, y + dy * s)], fill=MARK)
    return img


def save(img: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    assert img.mode == "RGBA"
    img.save(path, format="PNG", optimize=False, compress_level=9)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    font_portrait = load_font(60)
    font_banner = load_font(56)
    font_tag = load_font(14)
    print(f"中文字体：{'有' if font_portrait else '无（首字改用 id 的首字母）'}")

    for fname, disp, area, boss in PORTRAITS:
        save(portrait(fname, disp, area, boss, font_portrait, font_tag), OUT_PORTRAITS / f"{fname}.png")
    for fname, area in BANNERS:
        save(banner(area, font_banner, font_tag), OUT_BANNERS / f"{fname}.png")

    n_boss = sum(1 for p in PORTRAITS if p[3])
    print(f"NPC 头像 {len(PORTRAITS) - n_boss} 个，首领头像 {n_boss} 个，区域横幅 {len(BANNERS)} 张")
    return 0


if __name__ == "__main__":
    sys.exit(main())
