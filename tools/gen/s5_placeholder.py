"""任务 5.19：阶段 5（素材 S5）图标的程序化占位。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/s5_placeholder.py          生成占位 PNG
    C:/Python312/python tools/gen/s5_placeholder.py --md     打印需求单的表格行（供 docs/素材需求/S5-*.md 核对）

输出（和需求单 docs/素材需求/S5-素材S5.md 的表一一对应，都是 64×64）：
    assets/gen/icons/skill/icon_skill_<id>.png   主动技能图标 10（§4）
    assets/gen/icons/skill/icon_ult_<id>.png     大招图标 4（§5）
    assets/gen/icons/rune/icon_rune_<技能>_<a|b|c>.png  符文图标 36（§6）
    assets/gen/icons/talent/icon_talent_<系 id>_<层>_<a|b|c>.png  天赋图标 45（§7；系 id 同 data/Talents.ts 的 TalentTreeId）
    assets/gen/icons/mount/icon_mount_<id>.png   新坐骑图标 3（§8）

这些都是占位，不是最终美术：几何图形 + 两三个字的名字 + 左上角洋红三角（和 s4_placeholder.py 同一套标记）。
配色按设计 22 §2.3 元素色、§2.4 品质色；技能/符文/天赋/坐骑各一套底色，靠名字辨认。
音乐（§3）只写需求，本脚本不生成任何音频文件。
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

# 设计 22 §2.3 元素色、§2.4 品质色
FIRE = (255, 122, 46)
ICE = (159, 216, 255)
THUNDER = (201, 166, 255)
WIND = (207, 245, 240)
GOLD = (255, 154, 46)       # 橙（大招、核心）

# 各类底色（占位辨认用，不是最终配色）
SKILL_COL = (74, 108, 150)   # 技能：钢蓝
RUNE_COL = (120, 92, 168)    # 符文：紫
MOUNT_COL = (150, 116, 80)   # 坐骑：土黄
SYS_COL = {"archery": (80, 150, 120), "element": (150, 96, 180), "ranger": (120, 110, 70)}
# ---------------------------------------------------------------- 表（和需求单一一对应）

# 主动技能（需求单 §4）：(技能 id, 显示名)。id 是本单提议，5.x 写 data/Skills.ts 时沿用。
# scatter、backleap 已在 data/Skills.ts（阶段 2/3 已可用），本脚本不画其图标（计划 5.19 的"技能图标 10"）。
SKILLS = [
    ("pierce", "穿云箭"),
    ("tripwire", "绊索陷阱"),
    ("homing", "追魂箭"),
    ("arrowRain", "箭雨"),
    ("quake", "震地箭"),
    ("shadow", "影分身"),
    ("elemBurst", "元素爆发"),
    ("barrage", "连珠箭"),
    ("windWalk", "风行"),
    ("eagleEye", "鹰眼"),
]

# 大招（需求单 §5）：(id, 显示名, 元素色)
ULTS = [
    ("volley", "万箭归宗", GOLD),
    ("smite", "天罚", THUNDER),
    ("phoenix", "凤翔", FIRE),
    ("absoluteZero", "绝对零度", ICE),
]

# 符文（需求单 §6）：12 个技能各 3 种符文 A/B/C（设计 04 §3.4）。
# (技能 id, 技能名, [符文 A 名, B 名, C 名])
RUNES = [
    ("scatter", "散射", ["聚焦", "回旋", "元素散射"]),
    ("backleap", "后跃射击", ["地雷", "二段跳", "迷雾"]),
    ("pierce", "穿云箭", ["贯日", "蓄能", "天穹"]),
    ("tripwire", "绊索陷阱", ["连锁", "冰牢", "诱饵"]),
    ("homing", "追魂箭", ["群狼", "钉魂", "回响"]),
    ("arrowRain", "箭雨", ["移动箭雨", "集中", "元素云"]),
    ("quake", "震地箭", ["地裂", "引力", "余震"]),
    ("shadow", "影分身", ["双影", "换位", "爆影"]),
    ("elemBurst", "元素爆发", ["链爆", "保留", "汲取"]),
    ("barrage", "连珠箭", ["移动连射", "散连", "收束"]),
    ("windWalk", "风行", ["疾风", "风墙", "乘风"]),
    ("eagleEye", "鹰眼", ["锁喉", "洞察", "猎杀"]),
]

# 天赋（需求单 §7）：3 系各 5 层各 3 个（设计 04 §4.2）。
# (系 id, 系名, [[层1 A,B,C],[层2 ...],...5 层])
TALENTS = [
    ("archery", "箭术", [
        ["锐目", "快弦", "稳手"],
        ["重箭", "透甲", "心算"],
        ["回气", "追击", "长弓"],
        ["专注", "弱点", "快放"],
        ["一念", "连环", "破甲"],
    ]),
    ("element", "元素", [
        ["精研", "持久", "速叠"],
        ["反应", "疾风", "余烬"],
        ["感应", "冰心", "雷鸣"],
        ["火焰专精", "冰霜专精", "雷霆专精"],
        ["天人合一", "元素共鸣", "风之子"],
    ]),
    ("ranger", "游侠", [
        ["长息", "灵动", "健步"],
        ["预判", "水性", "岩手"],
        ["疾行", "骑射", "采集者"],
        ["居高", "野性", "快手"],
        ["御风", "鹰隼", "不倦"],
    ]),
]

# 新坐骑（需求单 §8）：阶段 5 的三种（设计 06 §3：迷雾林灵鹿、苍龙岭雪狼、栖霞谷灵鹤）。(id, 显示名, 主色)。
# horse 已在 data/Mounts.ts，不画；骆驼（落日原）在阶段 6。
MOUNTS = [
    ("deer", "灵鹿", (196, 142, 92)),
    ("snowWolf", "雪狼", (210, 220, 232)),
    ("crane", "灵鹤", (236, 236, 240)),
]

LETTERS = ["a", "b", "c"]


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


# ---------------------------------------------------------------- 各类图标

def badge(col, outline=None, radius=10):
    """圆角方底图标（技能、符文、天赋、坐骑共用的底板）"""
    img = new_img(64, 64)
    d = ImageDraw.Draw(img)
    oc = outline if outline is not None else shade(col, 1.4)
    d.rounded_rectangle([3, 3, 60, 60], radius=radius, fill=rgba(shade(col, 0.72)), outline=rgba(oc), width=2)
    return img, d


def draw_arrow(d, cx, cy, col, length=16):
    """一支斜箭（技能/符文/大招共用的小图形）"""
    a = -math.pi / 4
    dx, dy = math.cos(a), math.sin(a)
    x0, y0 = cx - dx * length, cy - dy * length
    x1, y1 = cx + dx * length, cy + dy * length
    d.line([(x0, y0), (x1, y1)], fill=rgba(col), width=3)
    px, py = -dy, dx
    d.polygon([(x1, y1), (x1 - dx * 7 + px * 5, y1 - dy * 7 + py * 5),
               (x1 - dx * 7 - px * 5, y1 - dy * 7 - py * 5)], fill=rgba(col))


def skill_icon(name: str, font) -> Image.Image:
    img, d = badge(SKILL_COL)
    draw_arrow(d, 32, 26, (235, 240, 248))
    label(d, (32, 52), name[:3], font)
    mark(d)
    return img


def ult_icon(name: str, col, font) -> Image.Image:
    """大招：底色用元素色，画一个放射星 + 箭，和普通技能区分"""
    img, d = badge(col, outline=GOLD, radius=12)
    cx, cy = 32, 28
    for i in range(8):  # 放射芒
        a = i * math.pi / 4
        d.line([(cx, cy), (cx + 15 * math.cos(a), cy + 15 * math.sin(a))], fill=rgba(GOLD), width=2)
    d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], fill=rgba(shade(col, 1.25)), outline=STROKE)
    label(d, (32, 53), name[:3], font)
    mark(d)
    return img


def rune_icon(name: str, letter: str, font_s, font_t) -> Image.Image:
    """符文：六边形宝石 + 符文字母角标 + 名字"""
    img, d = badge(RUNE_COL)
    cx, cy, r = 32, 24, 13
    pts = [(cx + r * math.cos(math.pi / 6 + i * math.pi / 3),
            cy + r * math.sin(math.pi / 6 + i * math.pi / 3)) for i in range(6)]
    d.polygon(pts, fill=rgba(shade(RUNE_COL, 1.35)), outline=WHITE)
    d.line([(cx - r + 3, cy), (cx + r - 3, cy)], fill=rgba(shade(RUNE_COL, 0.6)), width=1)
    d.ellipse([52, 2, 63, 13], fill=(40, 30, 54, 255), outline=WHITE)  # A/B/C 角标
    label(d, (57, 7), letter.upper(), font_s, sw=1)
    label(d, (32, 52), name[:3], font_t)
    mark(d)
    return img


def talent_icon(name: str, sys_id: str, layer: int, font_s, font_t) -> Image.Image:
    """天赋：系色菱形 + 层数点（底部），第 5 层加金边表示核心"""
    col = SYS_COL[sys_id]
    core = layer == 5
    img, d = badge(col, outline=GOLD if core else None)
    cx, cy = 32, 24
    d.polygon([(cx, cy - 13), (cx + 13, cy), (cx, cy + 13), (cx - 13, cy)],
              fill=rgba(shade(col, 1.3)), outline=rgba(GOLD) if core else WHITE)
    for i in range(layer):  # 层数小点
        d.ellipse([10 + i * 9, 40, 16 + i * 9, 46], fill=rgba(GOLD) if core else WHITE)
    label(d, (32, 55), name[:3], font_t)
    mark(d)
    return img


def draw_animal_head(d, col):
    """坐骑：侧脸头像（和 s4 的马头同一套画法，换配色）"""
    pts = [(22, 52), (24, 30), (30, 16), (34, 10), (36, 16), (44, 20), (52, 32), (50, 38), (42, 36), (38, 52)]
    d.polygon(pts, fill=rgba(col), outline=STROKE)
    d.line([(30, 16), (24, 36)], fill=rgba(shade(col, 0.6)), width=4)  # 鬃毛/翎
    d.ellipse([38, 23, 42, 27], fill=STROKE)


def mount_icon(name: str, col, font) -> Image.Image:
    img, d = badge(MOUNT_COL)
    draw_animal_head(d, col)
    label(d, (32, 55), name[:3], font)
    mark(d)
    return img


# ---------------------------------------------------------------- 清单（路径 + 需求单信息）

SUFFIX = ", low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border"


def build_specs():
    """返回 [(相对 assets 的路径, 显示名/说明, 画图函数)]，顺序即需求单表格顺序。"""
    specs = []
    for sid, disp in SKILLS:
        specs.append((f"gen/icons/skill/icon_skill_{sid}.png", disp,
                      lambda f, n=disp: skill_icon(n, f["t"])))
    for uid, disp, col in ULTS:
        specs.append((f"gen/icons/skill/icon_ult_{uid}.png", disp,
                      lambda f, n=disp, c=col: ult_icon(n, c, f["t"])))
    for sid, _sname, rn in RUNES:
        for i, rname in enumerate(rn):
            specs.append((f"gen/icons/rune/icon_rune_{sid}_{LETTERS[i]}.png", rname,
                          lambda f, n=rname, le=LETTERS[i]: rune_icon(n, le, f["s"], f["t"])))
    for syid, _syname, layers in TALENTS:
        for li, row in enumerate(layers):
            for i, tname in enumerate(row):
                specs.append((f"gen/icons/talent/icon_talent_{syid}_{li + 1}_{LETTERS[i]}.png", tname,
                              lambda f, n=tname, sy=syid, ly=li + 1: talent_icon(n, sy, ly, f["s"], f["t"])))
    for mid, disp, col in MOUNTS:
        specs.append((f"gen/icons/mount/icon_mount_{mid}.png", disp,
                      lambda f, n=disp, c=col: mount_icon(n, c, f["t"])))
    return specs


def print_md():
    """打印需求单各节的表格行（| # | `路径` | 宽×高 | ...），供 docs/素材需求/S5 核对。"""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print("### §4 主动技能图标")
    for i, (sid, disp) in enumerate(SKILLS, 1):
        print(f"| {i} | `gen/icons/skill/icon_skill_{sid}.png` | 64×64 | {disp} |")
    print("### §5 大招图标")
    for i, (uid, disp, _c) in enumerate(ULTS, 1):
        print(f"| {i} | `gen/icons/skill/icon_ult_{uid}.png` | 64×64 | {disp} |")
    print("### §6 符文图标")
    i = 0
    for sid, sname, rn in RUNES:
        for k, rname in enumerate(rn):
            i += 1
            print(f"| {i} | `gen/icons/rune/icon_rune_{sid}_{LETTERS[k]}.png` | 64×64 | {sname}·{rname} |")
    print("### §7 天赋图标")
    i = 0
    for syid, syname, layers in TALENTS:
        for li, row in enumerate(layers):
            for k, tname in enumerate(row):
                i += 1
                print(f"| {i} | `gen/icons/talent/icon_talent_{syid}_{li + 1}_{LETTERS[k]}.png` | 64×64 | {syname}系 第{li + 1}层 {tname} |")
    print("### §8 新坐骑图标")
    for i, (mid, disp, _c) in enumerate(MOUNTS, 1):
        print(f"| {i} | `gen/icons/mount/icon_mount_{mid}.png` | 64×64 | {disp} |")


def main() -> int:
    if "--md" in sys.argv:
        print_md()
        return 0
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    fonts = {"s": load_font(10), "t": load_font(13)}
    print(f"中文字体：{'有' if fonts['t'] else '无（不画名字）'}")
    specs = build_specs()
    for rel, _disp, fn in specs:
        img = fn(fonts)
        assert img.size == (64, 64), rel
        save(img, GEN.parent / rel)
    print(f"技能 {len(SKILLS)}，大招 {len(ULTS)}，符文 {sum(len(r[2]) for r in RUNES)}，"
          f"天赋 {sum(len(x) for _a, _b, ls in TALENTS for x in ls)}，坐骑 {len(MOUNTS)}；共 {len(specs)} 个")
    return 0


if __name__ == "__main__":
    sys.exit(main())



