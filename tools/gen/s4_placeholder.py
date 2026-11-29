"""任务 4.12：阶段 4（世界会变）图标和 UI 的程序化占位。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/s4_placeholder.py

输出（和需求单 docs/素材需求/S4-世界会变.md 的表一一对应）：
    assets/gen/icons/consumable/icon_food_<id>.png、icon_potion_<id>.png   料理、药水 64×64（§3）
    assets/gen/icons/home/icon_home_<id>.png                              家园建筑 128×128（§4）
    assets/gen/icons/weather/icon_weather_<id>.png                        天气 64×64（§5）
    assets/gen/icons/time/icon_time_<id>.png、icon_moon_<0-7>.png          昼夜时段、月相 64×64（§6）
    assets/gen/ui/icon_mount.png、tame_*.png、bar_fill_tame.png            坐骑 UI（§7）

素材图标（橡木……枫心木）2.8 已经出过占位（gen/icons/mat/），本脚本不画。音乐不做占位（需求单 §8）。

这些都是占位，不是最终美术：几何图形 + 两个字的名字 + 左上角洋红三角（和 ui_placeholder.py、s3_placeholder.py 同一套标记）。
配色按设计 22 §2：区域色（长风原草绿 / 天蓝 / 风车白）、元素色（火 #FF7A2E、风 #CFF5F0、雷 #C9A6FF、冰 #9FD8FF）。
正式素材覆盖同名文件以后不要再运行本脚本（会把它们画回占位）。

确定性：不用随机数、不写时间戳，同样的 Pillow 版本和字体得到同样的字节，可以重复运行。
"""
from __future__ import annotations

import math
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
GEN = ROOT / "assets" / "gen"

FONT_CANDIDATES = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]

MARK = (255, 64, 200, 255)  # 占位标记色（洋红），和其他占位脚本相同
WHITE = (255, 255, 255, 255)
STROKE = (20, 20, 24, 255)
INK = (40, 36, 34, 255)

# 设计 22 §2.2 长风原（家园在望乡坡下）
GRASS = (111, 168, 82)
SKY = (126, 190, 228)
MILL_WHITE = (240, 236, 224)
# 设计 22 §2.3 元素色
FIRE = (255, 122, 46)
WIND = (207, 245, 240)
THUNDER = (201, 166, 255)
ICE = (159, 216, 255)

# ---------------------------------------------------------------- 表（和需求单一一对应）

# 料理、药水（需求单 §3）：(文件名, 显示名, 底色, 图形)
CONSUMABLES = [
    ("icon_food_grilledFish", "烤鱼", (196, 132, 64), "fish"),
    ("icon_food_herbSoup", "草药汤", (120, 150, 70), "bowl"),
    ("icon_food_mapleCake", "枫糖饼", (192, 70, 48), "cake"),
    ("icon_food_boarMeat", "野猪肉", (150, 84, 60), "meat"),
    ("icon_potion_heal", "药瓶", (200, 64, 60), "flask"),
    ("icon_potion_spirit", "灵息药", (70, 170, 190), "flask"),
    ("icon_potion_fireDmg", "火伤药", FIRE, "flask"),
]

# 家园建筑（需求单 §4）：(文件名, 显示名, 图形)
BUILDINGS = [
    ("icon_home_campfire", "营火", "campfire"),
    ("icon_home_storage", "仓库", "storage"),
    ("icon_home_workshop", "工坊", "workshop"),
    ("icon_home_stable", "马厩", "stable"),
    ("icon_home_potionRack", "药瓶架", "rack"),
    ("icon_home_house", "民居", "house"),
]

# 天气（需求单 §5）：(文件名, 显示名, 底色)
WEATHERS = [
    ("icon_weather_clear", "晴", (110, 176, 228)),
    ("icon_weather_cloudy", "多云", (130, 150, 172)),
    ("icon_weather_rain", "雨", (84, 110, 140)),
    ("icon_weather_storm", "雷暴", (62, 64, 98)),
    ("icon_weather_snow", "雪", (150, 180, 210)),
    ("icon_weather_blizzard", "暴风雪", (120, 140, 170)),
    ("icon_weather_dust", "沙尘", (190, 160, 100)),
    ("icon_weather_sandstorm", "沙暴", (160, 112, 64)),
    ("icon_weather_fog", "雾", (150, 156, 160)),
    ("icon_weather_wind", "大风", (96, 160, 150)),
]

# 昼夜时段（需求单 §6），id 同 core/GameClock.ts 的 DayPhase：(文件名, 显示名, 底色)
TIMES = [
    ("icon_time_dawn", "清晨", (226, 150, 170)),
    ("icon_time_day", "白天", (110, 176, 228)),
    ("icon_time_dusk", "黄昏", (220, 120, 60)),
    ("icon_time_night", "夜晚", (36, 46, 90)),
]
MOON_PHASES = 8  # core/GameClock.ts MOON_CYCLE_DAYS；0 = 新月，4 = 满月

# 坐骑 UI（需求单 §7）：(文件名, 宽, 高)
MOUNT_UI = [
    ("icon_mount", 64, 64),
    ("tame_bar_bg", 256, 40),
    ("bar_fill_tame", 128, 16),
    ("tame_arrow", 64, 64),
    ("tame_strike", 32, 32),
]


# ---------------------------------------------------------------- 公共

def load_font(size: int):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size, index=0) if p.endswith(".ttc") else ImageFont.truetype(p, size)
    return None


def new_img(w: int, h: int) -> Image.Image:
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def rgba(c, a=255):
    return tuple(c[:3]) + (a,)


def shade(c, k: float):
    """k < 1 压暗，k > 1 提亮（向白色靠）"""
    if k <= 1:
        return tuple(round(v * k) for v in c[:3])
    t = k - 1
    return tuple(round(v + (255 - v) * t) for v in c[:3])


def label(d: ImageDraw.ImageDraw, xy, s: str, font, sw=2):
    if font:
        d.text(xy, s, font=font, fill=WHITE, anchor="mm", stroke_width=sw, stroke_fill=STROKE)
    else:
        d.text(xy, s, fill=WHITE, anchor="mm")


def mark(d: ImageDraw.ImageDraw, s: int = 12):
    d.polygon([(0, 0), (s, 0), (0, s)], fill=MARK)


def save(img: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    assert img.mode == "RGBA"
    img.save(path, format="PNG", optimize=False, compress_level=9)


# ---------------------------------------------------------------- 料理、药水

def draw_consumable(kind: str, d: ImageDraw.ImageDraw):
    if kind == "fish":  # 鱼身椭圆 + 尾巴 + 签子
        d.line([(10, 40), (54, 22)], fill=(210, 180, 130, 255), width=2)
        d.ellipse([16, 18, 44, 36], fill=(230, 200, 150, 255), outline=INK)
        d.polygon([(44, 27), (54, 19), (54, 35)], fill=(230, 200, 150, 255), outline=INK)
        d.ellipse([20, 24, 24, 28], fill=INK)
    elif kind == "bowl":  # 碗 + 热气
        d.chord([12, 14, 52, 46], start=0, end=180, fill=(236, 228, 210, 255), outline=INK)
        d.line([(14, 30), (50, 30)], fill=(150, 190, 90, 255), width=3)
        for x in (24, 32, 40):
            d.arc([x - 4, 10, x + 4, 26], start=200, end=340, fill=WHITE, width=2)
    elif kind == "cake":  # 圆饼 + 枫叶形的星
        d.ellipse([12, 16, 52, 44], fill=(232, 176, 92, 255), outline=INK)
        cx, cy = 32, 30
        pts = []
        for i in range(10):
            r = 9 if i % 2 == 0 else 4
            a = -math.pi / 2 + i * math.pi / 5
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        d.polygon(pts, fill=(192, 70, 48, 255))
    elif kind == "meat":  # 带骨肉
        d.line([(40, 34), (52, 46)], fill=(240, 232, 214, 255), width=5)
        d.ellipse([48, 42, 56, 50], fill=(240, 232, 214, 255))
        d.ellipse([12, 14, 44, 40], fill=(170, 80, 56, 255), outline=INK)
        d.ellipse([18, 18, 30, 26], fill=(210, 130, 100, 255))
    elif kind == "flask":  # 圆底瓶 + 瓶颈 + 瓶塞（液体颜色就是底色提亮）
        d.ellipse([18, 22, 46, 48], fill=(240, 236, 230, 230), outline=INK, width=2)
        d.rectangle([28, 12, 36, 24], fill=(240, 236, 230, 230), outline=INK)
        d.rectangle([27, 8, 37, 13], fill=(140, 100, 60, 255))


def consumable_icon(name: str, col, kind: str, font) -> Image.Image:
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([3, 3, 60, 60], radius=10, fill=rgba(shade(col, 0.75)), outline=rgba(shade(col, 1.35)), width=2)
    draw_consumable(kind, d)
    if kind == "flask":  # 瓶里的液体
        d.chord([20, 26, 44, 46], start=0, end=180, fill=rgba(shade(col, 1.15)))
    label(d, (32, 54), name[:3], font)
    mark(d)
    return img


# ---------------------------------------------------------------- 家园建筑

def draw_building(kind: str, d: ImageDraw.ImageDraw):
    wood = (150, 104, 64, 255)
    wood_d = (100, 66, 40, 255)
    roof = (192, 70, 48, 255)
    wall = rgba(MILL_WHITE)
    if kind == "campfire":
        for a, b in (((30, 92), (98, 70)), ((30, 70), (98, 92))):
            d.line([a, b], fill=wood, width=10)
        d.polygon([(44, 80), (64, 22), (84, 80)], fill=rgba(FIRE))
        d.polygon([(54, 80), (64, 44), (74, 80)], fill=(255, 210, 90, 255))
        for i in range(8):  # 一圈石头
            a = i * math.pi / 4
            x, y = 64 + 44 * math.cos(a), 84 + 14 * math.sin(a)
            d.ellipse([x - 6, y - 5, x + 6, y + 5], fill=(150, 150, 146, 255), outline=INK)
    elif kind == "storage":  # 木箱叠放
        for box in ([18, 54, 62, 96], [66, 54, 110, 96], [42, 16, 86, 56]):
            d.rectangle(box, fill=wood, outline=wood_d, width=3)
            d.line([(box[0], box[1]), (box[2], box[3])], fill=wood_d, width=3)
            d.line([(box[2], box[1]), (box[0], box[3])], fill=wood_d, width=3)
    elif kind == "workshop":  # 小屋 + 砧子 + 锤子
        d.rectangle([22, 50, 74, 96], fill=wall, outline=INK, width=2)
        d.polygon([(14, 52), (48, 20), (82, 52)], fill=roof, outline=INK)
        d.polygon([(82, 76), (114, 76), (106, 86), (90, 86)], fill=(110, 116, 124, 255), outline=INK)
        d.rectangle([94, 86, 102, 96], fill=(110, 116, 124, 255))
        d.line([(88, 40), (106, 64)], fill=wood, width=5)
        d.rectangle([80, 30, 98, 42], fill=(140, 146, 154, 255), outline=INK)
    elif kind == "stable":  # 宽棚子 + 栅栏 + 马头圆
        d.rectangle([14, 50, 114, 96], fill=wood, outline=wood_d, width=3)
        d.polygon([(8, 52), (64, 18), (120, 52)], fill=roof, outline=INK)
        d.rectangle([46, 62, 82, 96], fill=wood_d)
        for x in range(18, 112, 12):
            d.line([(x, 84), (x, 96)], fill=(220, 190, 140, 255), width=3)
        d.line([(14, 88), (114, 88)], fill=(220, 190, 140, 255), width=3)
        d.ellipse([56, 66, 72, 82], fill=(190, 140, 90, 255), outline=INK)
    elif kind == "rack":  # 三层架子 + 瓶子
        d.rectangle([20, 16, 26, 104], fill=wood)
        d.rectangle([102, 16, 108, 104], fill=wood)
        colors = [(200, 64, 60, 255), (70, 170, 190, 255), rgba(FIRE), (92, 203, 95, 255), (200, 64, 60, 255)]
        for row, y in enumerate((40, 70, 100)):
            d.rectangle([20, y, 108, y + 5], fill=wood_d)
            for k in range(5 if row < 2 else 3):
                x = 32 + k * 15
                c = colors[(row + k) % len(colors)]
                d.ellipse([x, y - 16, x + 12, y - 2], fill=c, outline=INK)
                d.rectangle([x + 4, y - 22, x + 8, y - 15], fill=(240, 236, 230, 255))
    elif kind == "house":  # 民居：白墙 + 红顶 + 门窗
        d.rectangle([24, 50, 104, 100], fill=wall, outline=INK, width=2)
        d.polygon([(14, 52), (64, 14), (114, 52)], fill=roof, outline=INK)
        d.rectangle([56, 70, 72, 100], fill=wood_d)
        d.rectangle([32, 62, 48, 76], fill=rgba(SKY), outline=INK)
        d.rectangle([80, 62, 96, 76], fill=rgba(SKY), outline=INK)


def building_icon(name: str, kind: str, font) -> Image.Image:
    img = new_img(128, 128)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([3, 3, 124, 124], radius=14, fill=rgba(shade(GRASS, 0.7)), outline=rgba(SKY), width=3)
    d.rectangle([8, 96, 119, 106], fill=rgba(shade(GRASS, 0.55)))  # 地面
    draw_building(kind, d)
    label(d, (64, 114), name, font)
    mark(d, 18)
    return img


# ---------------------------------------------------------------- 天气

def sun(d, cx, cy, r, col=(255, 210, 90, 255), rays=True):
    if rays:
        for i in range(8):
            a = i * math.pi / 4
            d.line([(cx + (r + 3) * math.cos(a), cy + (r + 3) * math.sin(a)),
                    (cx + (r + 8) * math.cos(a), cy + (r + 8) * math.sin(a))], fill=col, width=3)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)


def cloud(d, x, y, s=1.0, col=(236, 240, 246, 255)):
    for (ox, oy, r) in ((0, 6, 9), (12, 0, 11), (24, 6, 9)):
        r2 = r * s
        cx, cy = x + ox * s, y + oy * s
        d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=col)
    d.rectangle([x, y + 6 * s, x + 24 * s, y + 15 * s], fill=col)


def draw_weather(fname: str, d: ImageDraw.ImageDraw):
    k = fname.split("_", 2)[2]
    if k == "clear":
        sun(d, 32, 26, 11)
    elif k == "cloudy":
        sun(d, 40, 18, 8, rays=False)
        cloud(d, 14, 18, 1.0)
    elif k in ("rain", "storm"):
        cloud(d, 14, 12, 1.0, (200, 206, 216, 255) if k == "rain" else (120, 124, 150, 255))
        for x in (20, 30, 40):
            d.line([(x, 32), (x - 4, 42)], fill=(170, 210, 240, 255), width=2)
        if k == "storm":
            d.polygon([(36, 24), (28, 36), (34, 36), (28, 46), (42, 32), (35, 32), (40, 24)], fill=rgba(THUNDER))
    elif k in ("snow", "blizzard"):
        flakes = [(20, 22), (36, 16), (44, 32), (26, 38), (34, 28)]
        if k == "blizzard":
            flakes += [(14, 34), (48, 20), (40, 42)]
            for y in (18, 30, 42):
                d.line([(8, y + 4), (56, y - 4)], fill=(230, 240, 250, 200), width=2)
        for (x, y) in flakes:
            for a in (0, math.pi / 3, 2 * math.pi / 3):
                d.line([(x - 4 * math.cos(a), y - 4 * math.sin(a)), (x + 4 * math.cos(a), y + 4 * math.sin(a))],
                       fill=WHITE, width=2)
    elif k in ("dust", "sandstorm"):
        n = 7 if k == "dust" else 13
        for i in range(n):  # 确定性的"沙团"位置
            x = 12 + (i * 23) % 40
            y = 12 + (i * 17) % 30
            r = 3 + (i % 3)
            d.ellipse([x - r, y - r, x + r, y + r], fill=(236, 210, 150, 255))
        if k == "sandstorm":
            d.arc([12, 8, 52, 44], start=200, end=520, fill=(250, 230, 180, 255), width=3)
    elif k == "fog":
        for i, y in enumerate((16, 24, 32, 40)):
            d.line([(10 + (i % 2) * 6, y), (54 - ((i + 1) % 2) * 6, y)], fill=(236, 238, 240, 255), width=4)
    elif k == "wind":
        for (y, w) in ((18, 36), (28, 44), (38, 30)):
            d.line([(10, y), (10 + w, y)], fill=rgba(WIND), width=3)
            d.arc([10 + w - 6, y - 8, 10 + w + 6, y + 0], start=90, end=360, fill=rgba(WIND), width=3)


def round_icon(col, glyph, name: str, font) -> Image.Image:
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    d.ellipse([2, 2, 61, 61], fill=rgba(col), outline=rgba(shade(col, 1.4)), width=2)
    glyph(d)
    label(d, (32, 53), name, font)
    mark(d)
    return img


# ---------------------------------------------------------------- 昼夜、月相

def draw_time(fname: str, d: ImageDraw.ImageDraw):
    k = fname.split("_", 2)[2]
    if k == "dawn":
        sun(d, 32, 36, 11, (255, 200, 150, 255))
        d.rectangle([6, 36, 57, 46], fill=(160, 100, 130, 255))  # 地平线
    elif k == "day":
        sun(d, 32, 26, 11)
    elif k == "dusk":
        sun(d, 32, 36, 11, (255, 150, 60, 255))
        d.rectangle([6, 36, 57, 46], fill=(120, 60, 40, 255))
    elif k == "night":
        d.ellipse([20, 12, 44, 36], fill=(240, 236, 200, 255))
        d.ellipse([28, 8, 52, 32], fill=(36, 46, 90, 255))  # 挖出月牙
        for (x, y) in ((14, 18), (46, 38), (18, 38)):
            d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=WHITE)


def moon_icon(phase: int, font) -> Image.Image:
    """月相 phase：0 新月 → 4 满月 → 7。上弦亮右边，下弦亮左边（北半球看法）"""
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    d.ellipse([2, 2, 61, 61], fill=(30, 38, 76, 255), outline=(90, 104, 150, 255), width=2)
    cx, cy, r = 32, 28, 16
    k = math.cos(2 * math.pi * phase / MOON_PHASES)
    lit = (240, 236, 200, 255)
    dark = (70, 76, 100, 255)
    for py in range(cy - r, cy + r + 1):
        for px in range(cx - r, cx + r + 1):
            x, y = (px - cx + 0.5) / r, (py - cy + 0.5) / r
            if x * x + y * y > 1:
                continue
            t = k * math.sqrt(1 - y * y)
            on = (x > t) if phase <= MOON_PHASES // 2 else (x < -t)
            if phase == 0:
                on = False
            img.putpixel((px, py), lit if on else dark)
    label(d, (32, 54), "满月" if phase == MOON_PHASES // 2 else ("新月" if phase == 0 else f"月{phase}"), font)
    mark(d)
    return img


# ---------------------------------------------------------------- 坐骑 UI

def draw_horse_head(d: ImageDraw.ImageDraw, ox=0, oy=0, col=(190, 140, 90, 255)):
    pts = [(22, 52), (24, 30), (30, 16), (34, 10), (36, 16), (44, 20), (52, 32), (50, 38), (42, 36), (38, 52)]
    d.polygon([(x + ox, y + oy) for x, y in pts], fill=col, outline=INK)
    d.line([(30 + ox, 16 + oy), (24 + ox, 36 + oy)], fill=(90, 60, 40, 255), width=4)  # 鬃毛
    d.ellipse([38 + ox, 23 + oy, 42 + ox, 27 + oy], fill=INK)


def mount_ui(name: str, w: int, h: int, font_s, font_xs) -> Image.Image:
    img = new_img(w, h)
    d = ImageDraw.Draw(img)
    if name == "icon_mount":  # 召唤 / 下马按钮图标（放进 skill_frame 或手机按钮里）
        d.ellipse([2, 2, 61, 61], fill=rgba(shade(GRASS, 0.75)), outline=rgba(SKY), width=2)
        draw_horse_head(d, 0, -4)
        label(d, (32, 54), "坐骑", font_s)
        mark(d)
    elif name == "tame_bar_bg":  # 驯服条框，9 宫格边距 16,12,16,12；中间留空给 bar_fill_tame
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=12, fill=(28, 32, 40, 230), outline=(220, 200, 140, 255), width=3)
        d.rounded_rectangle([12, 12, w - 13, h - 13], radius=6, fill=(16, 18, 24, 255), outline=(90, 98, 112, 255), width=1)
        for (x, y, dx, dy) in ((1, 1, 1, 1), (w - 2, 1, -1, 1), (1, h - 2, 1, -1), (w - 2, h - 2, -1, -1)):
            d.polygon([(x, y), (x + 8 * dx, y), (x, y + 8 * dy)], fill=MARK)
    elif name == "bar_fill_tame":  # 驯服进度填充，格式同 bar_fill_hp（9 宫格 8,6,8,6）
        col = (226, 168, 62)
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=h // 2 - 1, fill=rgba(col))
        d.line([(8, 2), (w - 9, 2)], fill=rgba(shade(col, 1.3), 200), width=1)
    elif name == "tame_arrow":  # 方向提示箭头，画成朝上，代码旋转
        d.polygon([(32, 4), (58, 34), (42, 34), (42, 60), (22, 60), (22, 34), (6, 34)],
                  fill=(255, 220, 120, 255), outline=(120, 80, 30, 255))
        mark(d, 10)
    elif name == "tame_strike":  # 失衡次数标记（3 次被甩下），代码按次数点亮
        d.ellipse([1, 1, 30, 30], fill=(160, 56, 56, 255), outline=(240, 200, 200, 255), width=2)
        d.line([(10, 10), (21, 21)], fill=WHITE, width=3)
        d.line([(21, 10), (10, 21)], fill=WHITE, width=3)
        d.polygon([(0, 0), (6, 0), (0, 6)], fill=MARK)
    return img


# ---------------------------------------------------------------- 主流程

def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    font_s = load_font(13)
    font_m = load_font(18)
    print(f"中文字体：{'有' if font_s else '无（不画名字）'}")

    out: list[tuple[Path, Image.Image]] = []
    for fname, disp, col, kind in CONSUMABLES:
        out.append((GEN / "icons" / "consumable" / f"{fname}.png", consumable_icon(disp, col, kind, font_s)))
    for fname, disp, kind in BUILDINGS:
        out.append((GEN / "icons" / "home" / f"{fname}.png", building_icon(disp, kind, font_m)))
    for fname, disp, col in WEATHERS:
        out.append((GEN / "icons" / "weather" / f"{fname}.png",
                    round_icon(col, lambda d, f=fname: draw_weather(f, d), disp, font_s)))
    for fname, disp, col in TIMES:
        out.append((GEN / "icons" / "time" / f"{fname}.png",
                    round_icon(col, lambda d, f=fname: draw_time(f, d), disp, font_s)))
    for p in range(MOON_PHASES):
        out.append((GEN / "icons" / "time" / f"icon_moon_{p}.png", moon_icon(p, font_s)))
    for fname, w, h in MOUNT_UI:
        img = mount_ui(fname, w, h, font_s, font_s)
        assert img.size == (w, h), fname
        out.append((GEN / "ui" / f"{fname}.png", img))

    for path, img in out:
        save(img, path)
    print(f"料理药水 {len(CONSUMABLES)}，家园建筑 {len(BUILDINGS)}，天气 {len(WEATHERS)}，"
          f"时段 {len(TIMES)}，月相 {MOON_PHASES}，坐骑 UI {len(MOUNT_UI)}；共 {len(out)} 个")
    return 0


if __name__ == "__main__":
    sys.exit(main())
