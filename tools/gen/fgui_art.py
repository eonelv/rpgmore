"""FGUI 第一版界面的切图（"青石描金"风格，设计稿 design/src）。

用法：
    C:/Python312/python tools/gen/fgui_art.py

做法：把每张切图写成一小段 HTML（直接用设计稿的 style.css 和 icons.js），排在一张透明底的大图上，
用 Chrome 无头模式截图，再按坐标裁成单张 PNG，写到 FGUIProject/assets/<包>/img/。
同时写出 tools/gen/out/fgui_art.json（每张图的包、文件名、尺寸、九宫格），给 fgui_pkg.py 生成 package.xml。

这些是第一版的程序化切图，和设计稿同一套 CSS，不是最终美术。图片里不含文字（文字由 FGUI 文本绘制）。
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DESIGN = ROOT / "design" / "src"
FGUI = ROOT / "FGUIProject" / "assets"
OUT = ROOT / "tools" / "gen" / "out"
CHROME = Path("C:/Program Files/Google/Chrome/Application/chrome.exe")

# 每项：(包, 文件名, 宽, 高, HTML, 九宫格 "x,y,w,h" 或 None)
ART: list[tuple[str, str, int, int, str, str | None]] = []


def add(pkg: str, name: str, w: int, h: int, html: str, grid: str | None = None) -> None:
    ART.append((pkg, name, w, h, html, grid))


def ico(key: str, size: int, extra: str = "") -> str:
    return f'<div class="ico" data-ico="{key}" style="position:absolute;left:0;top:0;width:{size}px;height:{size}px;{extra}"></div>'


# ───────────── Common：面板、按钮、格子、品质框 ─────────────
RINGS = "box-shadow:0 0 0 1px rgba(0,0,0,.6),0 0 0 4px rgba(18,27,34,.85),0 0 0 5px rgba(140,122,82,.55),0 3px 6px rgba(0,0,0,.5)"
add("Common", "panel_bg", 96, 96, f'<div class="panel" style="left:8px;top:8px;width:80px;height:80px;background:var(--slate-1);{RINGS}"></div>', "22,22,52,52")
add("Common", "corner", 46, 46, '<i class="corner" style="left:0;top:0"></i>')
add("Common", "title_plaque", 260, 50,
    '<div class="title-plaque" style="left:4px;top:2px;transform:none;min-width:0;width:252px;height:40px;padding:0"></div>', "52,12,156,24")
add("Common", "btn_close", 48, 48, '<div class="btn-close" style="left:4px;top:3px;right:auto"></div>')
add("Common", "tab_normal", 104, 40, '<div class="tab" style="position:absolute;left:0;top:2px"></div>', "14,14,76,20")
add("Common", "tab_selected", 104, 40, '<div class="tab on" style="position:absolute;left:0;top:2px"></div>', "14,14,76,20")
add("Common", "tab_line", 600, 2, '<div class="tab-line" style="left:0;top:0;width:600px"></div>')
for name, cls in [("btn_jade", "btn"), ("btn_jade_down", "btn pressed"), ("btn_warm", "btn warm"), ("btn_gray", "btn disabled")]:
    add("Common", name, 120, 48, f'<span class="{cls}" style="position:absolute;left:4px;top:2px;width:112px;min-width:0"></span>', "16,12,88,22")
add("Common", "chip_off", 64, 28, '<span class="chip" style="position:absolute;left:1px;top:1px;width:62px"></span>', "14,8,36,12")
add("Common", "chip_on", 64, 28, '<span class="chip on" style="position:absolute;left:1px;top:1px;width:62px"></span>', "14,8,36,12")
SLOT = "position:absolute;left:6px;top:6px;width:72px;height:72px"
add("Common", "slot_bg", 84, 84, f'<div class="slot" style="{SLOT}"></div>')
for q in ["white", "green", "blue", "purple", "orange"]:
    gem = '<i class="gem"></i>' if q in ("purple", "orange") else ""
    add("Common", f"frame_{q}", 84, 84, f'<div class="slot q q-{q}" style="{SLOT}">{gem}</div>')
add("Common", "slot_sel", 84, 84,
    f'<div style="{SLOT};border-radius:6px;outline:2px solid var(--gold-hi);outline-offset:2px;box-shadow:0 0 10px rgba(241,226,180,.6)"></div>')
add("Common", "slot_hover", 84, 84,
    f'<div style="{SLOT};border-radius:6px;background:rgba(255,255,255,.12);border:1px solid rgba(241,226,180,.7)"></div>')
add("Common", "divider_line", 240, 1,
    '<div style="position:absolute;left:0;top:0;width:240px;height:1px;background:linear-gradient(90deg,transparent,var(--gold-dim),transparent)"></div>')
add("Common", "diamond", 10, 10,
    '<div style="position:absolute;left:2px;top:2px;width:6px;height:6px;transform:rotate(45deg);background:var(--gold)"></div>')
add("Common", "tooltip_bg", 48, 48,
    '<div class="tooltip" style="left:4px;top:4px;width:40px;height:40px;padding:0;box-shadow:0 2px 4px rgba(0,0,0,.7)"></div>', "10,10,28,28")
add("Common", "detail_bg", 48, 48,
    '<div style="position:absolute;left:0;top:0;width:48px;height:48px;border-radius:5px;background:rgba(10,15,20,.6);border:1px solid var(--line)"></div>', "8,8,32,32")
add("Common", "key_cap", 24, 24, '<span class="key" style="position:absolute;left:1px;top:1px;width:22px;height:20px;min-width:0"></span>', "6,6,12,8")
add("Common", "ico_gold", 24, 24, ico("gold", 24))
add("Common", "tag_bg", 24, 16,
    '<div style="position:absolute;left:0;top:0;width:24px;height:16px;border-radius:3px;background:#fff"></div>', "4,4,16,8")

# 装备、素材图标（设计稿 icons.js 的低多边形图形；同类素材用色相区分）。名字和 data/Items 的 icon、data/Materials 的 id 对应
EQUIP_ICON = {"icon_bow_01": ("bow", ""), "icon_bow_02": ("bow2", ""), "icon_armor_01": ("armor", ""), "icon_armor_02": ("armor2", ""),
              "icon_trinket_01": ("ring", ""), "icon_trinket_02": ("charm", "")}
MAT_ICON = {"oak": ("oak", ""), "plantain": ("herb", ""), "copper": ("ore", ""), "wolfHide": ("hide", ""), "crucian": ("fish", ""),
            "maple": ("oak", "hue-rotate(-25deg) saturate(1.6)"), "daisy": ("herb", "hue-rotate(-60deg)"),
            "boarBristle": ("hide", "sepia(.6) hue-rotate(-20deg)"), "creekFish": ("fish", "hue-rotate(40deg)"),
            "windbell": ("windbell", ""), "mapleHeart": ("oak", "hue-rotate(-45deg) saturate(2.2) brightness(1.1)")}
for name, (key, flt) in EQUIP_ICON.items():
    add("Common", name, 64, 64, ico(key, 64, f"filter:{flt}" if flt else ""))
for mid, (key, flt) in MAT_ICON.items():
    add("Common", f"icon_mat_{mid}", 64, 64, ico(key, 64, f"filter:{flt}" if flt else ""))

# ───────────── Character：展台、属性、能力 ─────────────
add("Character", "stage_bg", 210, 263,
    '<div style="position:absolute;left:0;top:0;width:210px;height:263px;border-radius:3px;'
    'background:radial-gradient(ellipse at 50% 70%,rgba(95,192,178,.22),rgba(10,15,20,0) 60%),linear-gradient(180deg,rgba(10,15,20,.2),rgba(10,15,20,.6));'
    'border:1px solid var(--line)"></div>')
add("Character", "stage_ring", 240, 70,
    '<div style="position:absolute;left:10px;top:7px;width:220px;height:56px;border-radius:50%;border:2px solid rgba(217,194,138,.5);'
    'box-shadow:0 0 10px rgba(95,192,178,.4),inset 0 0 18px rgba(95,192,178,.35)">'
    '<div style="position:absolute;inset:8px 24px;border-radius:50%;border:1px dashed rgba(217,194,138,.4)"></div></div>')
HERO = """<svg viewBox="0 0 200 390" style="position:absolute;left:0;top:0;width:200px;height:390px">
<ellipse cx="100" cy="376" rx="60" ry="10" fill="#000" opacity="0.3"/>
<polygon points="80,370 74,260 96,260 94,370" fill="#2f4f4c"/><polygon points="106,370 104,260 126,260 120,370" fill="#264340"/>
<polygon points="66,270 60,150 140,150 134,270" fill="#3f6e6a"/><polygon points="100,150 140,150 134,270 100,270" fill="#335b58"/>
<polygon points="70,160 100,140 130,160 100,215" fill="#e4d6b0"/>
<rect x="62" y="226" width="76" height="10" fill="#9b7a4a"/><rect x="94" y="226" width="12" height="10" fill="#e8c86a"/>
<polygon points="60,155 40,240 52,244 70,170" fill="#3f6e6a"/><polygon points="140,155 162,230 150,236 132,170" fill="#335b58"/>
<polygon points="88,140 112,140 110,124 90,124" fill="#e8c4a0"/>
<polygon points="76,98 82,72 100,62 118,72 124,98 116,124 84,124" fill="#f0d2b0"/><polygon points="100,62 118,72 124,98 116,124 100,124" fill="#e2bf98"/>
<polygon points="70,92 100,40 130,92 118,80 82,80" fill="#2a2a32"/>
<path d="M164 120 q34 90 0 180" stroke="#3d7e74" stroke-width="7" fill="none"/><path d="M164 120 q30 90 0 180" stroke="#6ec5b4" stroke-width="2" fill="none"/>
<line x1="164" y1="120" x2="164" y2="300" stroke="#efe6cf" stroke-width="1.5"/>
<polygon points="22,120 46,110 48,230 26,236" fill="#6e4726"/><g stroke="#d8dde0" stroke-width="2"><line x1="30" y1="120" x2="28" y2="96"/><line x1="38" y1="116" x2="40" y2="92"/></g>
</svg>"""
add("Character", "hero", 200, 390, HERO)
add("Character", "stat_bg", 40, 34,
    '<div style="position:absolute;left:0;top:0;width:40px;height:34px;border-radius:4px;background:rgba(10,15,20,.55);border:1px solid rgba(217,194,138,.12)"></div>',
    "6,6,28,22")
add("Character", "sec_line", 300, 1,
    '<div style="position:absolute;left:0;top:0;width:300px;height:1px;background:linear-gradient(90deg,var(--gold-dim),transparent)"></div>')
CIRCLE = "position:absolute;left:4px;top:4px;width:50px;height:50px;border-radius:50%;background:radial-gradient(circle at 50% 35%,#2d4450,#10181e 75%)"
add("Character", "ability_on", 58, 58, f'<div style="{CIRCLE};border:2px solid var(--gold);box-shadow:0 0 8px rgba(241,226,180,.3)"></div>')
add("Character", "ability_off", 58, 58, f'<div style="{CIRCLE};border:2px solid #3c4a52"></div>')
ABILITY_ICON = {
    "wind": "wind", "fire": "fire", "swim": "swim", "ice": "ice", "climb": "climb", "spiritSight": "eye", "glide": "glide",
    "thunder": "thunder", "heatResist": "sun", "breakRock": "rock", "poisonResist": "poison", "coldResist": "cold", "seafaring": "boat",
}
for aid, key in ABILITY_ICON.items():
    add("Character", f"ab_{aid}", 48, 48, ico(key, 48))
    # 没获得的剪影：同一个图形压成暗灰
    add("Character", f"ab_{aid}_off", 48, 48, ico(key, 48, "filter:brightness(0) invert(0.2);opacity:.8"))
STAT_ICON = {
    "atk": "sword", "maxHp": "heart", "def": "shield", "critRate": "crit", "critDmg": "crit", "mastery": "star",
    "attackSpeed": "speed", "moveSpeed": "speed", "cdr": "leap", "maxStamina": "potion",
    "windDmg": "wind", "fireDmg": "fire", "iceDmg": "ice", "thunderDmg": "thunder",
}
for sid, key in STAT_ICON.items():
    add("Character", f"st_{sid}", 20, 20, ico(key, 20))

# ───────────── MainHud：主界面 ─────────────
PORTRAIT = """<div style="position:absolute;left:6px;top:6px;width:84px;height:84px;border-radius:50%;overflow:hidden;
background:radial-gradient(circle at 50% 35%,#3a5866,#17242c 70%);border:3px solid var(--gold);
box-shadow:0 0 0 2px #17242c,0 0 0 3px var(--gold-dim),0 2px 4px rgba(0,0,0,.5)">
<svg viewBox="0 0 84 84" style="width:100%;height:100%"><circle cx="42" cy="34" r="14" fill="#f0d2b0"/><polygon points="27,32 42,10 57,32" fill="#2a2a32"/>
<polygon points="14,84 20,58 42,50 64,58 70,84" fill="#3f6e6a"/><polygon points="30,56 42,50 54,56 42,70" fill="#e4d6b0"/></svg></div>"""
add("MainHud", "portrait", 96, 96, PORTRAIT)
add("MainHud", "lv_badge", 48, 48,
    '<div style="position:absolute;left:7px;top:7px;width:34px;height:34px;transform:rotate(45deg);'
    'background:linear-gradient(135deg,#6a4a34,#2e1f16);border:2px solid var(--gold);box-shadow:0 2px 3px rgba(0,0,0,.6)"></div>')
add("MainHud", "bar_bg", 40, 18, '<div class="bar" style="position:absolute;left:0;top:0;width:40px;height:18px;border-radius:9px"></div>', "10,6,20,6")
for name, cls in [("bar_hp", "fill-hp"), ("bar_hp_lag", "fill-hp-lag")]:
    add("MainHud", name, 40, 16,
        f'<div style="position:absolute;left:0;top:0;width:40px;height:16px;overflow:hidden;border-radius:8px"><div class="bar" style="border:none;height:16px;background:none;box-shadow:none"><i class="{cls}" style="width:100%"></i></div></div>',
        "9,5,22,6")
add("MainHud", "thin_bg", 30, 6, '<div class="bar thin" style="position:absolute;left:0;top:0;width:30px;height:6px"></div>', "4,2,22,2")
for name, cls in [("thin_spirit", "fill-spirit"), ("thin_ult", "fill-ult"), ("thin_exp", "fill-exp")]:
    add("MainHud", name, 30, 4, f'<div class="{cls}" style="position:absolute;left:0;top:0;width:30px;height:4px;border-radius:2px"></div>', "3,1,24,2")
add("MainHud", "flask", 28, 30, ico("potion", 28))
add("MainHud", "mm_ring", 212, 212,
    '<div style="position:absolute;left:3px;top:3px;width:206px;height:206px;border-radius:50%;border:3px solid var(--gold);'
    'box-shadow:0 0 0 3px #17242c,0 0 0 4px var(--gold-dim)"></div>')
add("MainHud", "mm_north", 24, 24,
    '<div style="position:absolute;left:1px;top:1px;width:22px;height:22px;border-radius:50%;background:#7c2622;border:2px solid var(--gold)"></div>')
add("MainHud", "place_plaque", 60, 26,
    '<div style="position:absolute;left:0;top:0;width:60px;height:26px;background:linear-gradient(180deg,#4a3426,#2a1c14);border:1px solid var(--gold);border-radius:3px"></div>',
    "6,6,48,14")
add("MainHud", "round_btn", 52, 52,
    '<div style="position:absolute;left:3px;top:3px;width:42px;height:42px;border-radius:50%;'
    'background:radial-gradient(circle at 50% 35%,#2d4450,#10181e 75%);border:2px solid var(--gold);box-shadow:0 0 0 2px #17242c,0 2px 4px rgba(0,0,0,.5)"></div>')
add("MainHud", "fade_dark", 120, 40,
    '<div style="position:absolute;left:0;top:0;width:120px;height:40px;background:linear-gradient(90deg,rgba(12,18,22,0),rgba(12,18,22,.75) 25%)"></div>')
add("MainHud", "fade_wood", 120, 30,
    '<div style="position:absolute;left:0;top:0;width:120px;height:30px;background:linear-gradient(90deg,rgba(74,52,38,0),rgba(74,52,38,.9) 30%);border-bottom:1px solid var(--gold-dim)"></div>')
add("MainHud", "fade_jade", 120, 40,
    '<div style="position:absolute;left:0;top:0;width:117px;height:40px;background:linear-gradient(90deg,rgba(31,77,74,0),rgba(31,77,74,.9) 20%);border-right:3px solid var(--jade-hi)"></div>')
# 技能盘的圆按钮：都是 80×80、外圈直径 74（半径 37），代码按 半径 / 37 缩放（eone/game/module/mainhud/MainHudUI）
SK = "position:absolute;left:3px;top:3px;width:68px;height:68px;border-radius:50%;background:radial-gradient(circle at 50% 35%,#2d4450,#10181e 75%)"
add("MainHud", "ring_gold", 80, 80,
    f'<div style="{SK};border:3px solid var(--gold);box-shadow:0 0 0 2px #17242c,inset 0 0 12px rgba(0,0,0,.6)"></div>')
add("MainHud", "ring_silver", 80, 80,
    f'<div style="{SK};border:3px solid #c7ccd0;box-shadow:0 0 0 2px #17242c,inset 0 0 10px rgba(0,0,0,.6)"></div>')
add("MainHud", "ring_lock", 80, 80,
    f'<div style="{SK};border:3px solid #6d7378;box-shadow:0 0 0 2px #17242c,inset 0 0 10px rgba(0,0,0,.6);opacity:.85"></div>')
# 新手引导高亮：金色粗圈（叠在按钮上）
add("MainHud", "ring_hi", 80, 80,
    '<div style="position:absolute;left:1px;top:1px;width:72px;height:72px;border-radius:50%;border:4px solid #ffd75a;box-shadow:0 0 8px #ffd75a"></div>')
# 冷却遮罩：整圆，代码用 Radial360 填充比例
add("MainHud", "cd_mask", 80, 80,
    '<div style="position:absolute;left:6px;top:6px;width:68px;height:68px;border-radius:50%;background:rgba(0,0,0,.62)"></div>')
add("MainHud", "elem_on", 34, 34,
    '<div style="position:absolute;left:2px;top:2px;width:30px;height:30px;border-radius:50%;border:2px solid #9fe8d8;background:#10181e;box-shadow:0 0 6px rgba(159,232,216,.7)"></div>')
add("MainHud", "elem_off", 34, 34,
    '<div style="position:absolute;left:2px;top:2px;width:30px;height:30px;border-radius:50%;border:2px solid #4b5a62;background:#10181e;opacity:.75"></div>')
for key in ["map", "bag", "person", "house", "quest", "bow", "scatter", "leap", "speed", "potion", "horse", "oak", "wind", "fire", "ice",
            "thunder", "lock", "gold"]:
    add("MainHud", f"hud_{key}", 40, 40, ico(key, 40))


# ───────────── Dialog：NPC 对话（设计稿 design/src/dialog.html） ─────────────
DLG_RINGS = "box-shadow:0 0 0 1px rgba(0,0,0,.6),0 0 0 3px rgba(18,27,34,.85),0 0 0 4px rgba(140,122,82,.55),0 3px 8px rgba(0,0,0,.5)"
add("Dialog", "dlg_panel", 1000, 214,
    f'<div style="position:absolute;left:8px;top:8px;width:984px;height:198px;background:rgba(24,35,44,0.94);border-radius:6px;{DLG_RINGS}"></div>',
    "24,24,952,166")
# 头像圆环：内部透明，头像由 loader 画在下面
add("Dialog", "dlg_portrait_ring", 160, 160,
    '<div style="position:absolute;left:5px;top:5px;width:144px;height:144px;border-radius:50%;'
    'border:3px solid var(--gold);box-shadow:0 0 0 4px rgba(18,27,34,0.9),0 0 0 5px var(--gold-dim),0 6px 8px rgba(0,0,0,0.5)"></div>')
# 头像底（没有头像图时也有底色）
add("Dialog", "dlg_portrait_bg", 144, 144,
    '<div style="position:absolute;left:0;top:0;width:144px;height:144px;border-radius:50%;'
    'background:radial-gradient(circle at 50% 38%,#36505a,#15212a 70%)"></div>')
# 角色徽章（菱形，文字由代码填）
add("Dialog", "dlg_badge", 56, 56,
    '<div style="position:absolute;left:9px;top:9px;width:34px;height:34px;transform:rotate(45deg);'
    'background:linear-gradient(135deg,#3b8a82,#1f4d4a);border:2px solid var(--gold);box-shadow:0 2px 4px rgba(0,0,0,0.6)"></div>')
add("Dialog", "dlg_namebar", 300, 40,
    '<div style="position:absolute;left:0;top:0;width:300px;height:40px;'
    'background:linear-gradient(90deg,#5a3e2c,#3d2a1e 70%,rgba(46,31,22,0));'
    'border-top:1px solid var(--gold);border-bottom:1px solid var(--gold-dim);border-left:1px solid var(--gold);border-radius:4px 0 0 4px;box-sizing:border-box"></div>',
    "60,8,180,24")
add("Dialog", "dlg_vline", 2, 162,
    '<div style="position:absolute;left:0;top:0;width:1px;height:162px;'
    'background:linear-gradient(180deg,transparent,var(--gold-dim) 20%,var(--gold-dim) 80%,transparent)"></div>')
# 选项底：普通、悬停、告辞
CHOICE = "position:absolute;left:0;top:0;width:290px;border-radius:6px;box-sizing:border-box"
add("Dialog", "dlg_choice_bg", 290, 44,
    f'<div style="{CHOICE};height:44px;background:linear-gradient(90deg,rgba(34,49,60,0.95),rgba(20,30,38,0.9));'
    'border:1px solid rgba(140,122,82,0.5);box-shadow:inset 0 1px 0 rgba(255,255,255,0.05)"></div>', "12,10,266,24")
add("Dialog", "dlg_choice_hover", 290, 44,
    f'<div style="{CHOICE};height:44px;background:linear-gradient(90deg,rgba(47,133,125,0.55),rgba(31,77,74,0.35));'
    'border:1px solid var(--gold-hi);box-shadow:inset 0 0 0 1px rgba(241,226,180,0.25)"></div>', "12,10,266,24")
add("Dialog", "dlg_choice_bye", 290, 36,
    f'<div style="{CHOICE};height:36px;background:rgba(10,16,20,0.5);border:1px solid rgba(140,122,82,0.5)"></div>', "12,8,266,20")
# 选项前的标记圆（符号由代码填）
add("Dialog", "dlg_mark_quest", 30, 30,
    '<div style="position:absolute;left:2px;top:2px;width:26px;height:26px;border-radius:50%;'
    'background:radial-gradient(circle at 40% 35%,#ffe08a,#d39a2a);box-shadow:0 0 3px rgba(232,181,74,0.8)"></div>')
add("Dialog", "dlg_mark_talk", 30, 30,
    '<div style="position:absolute;left:2px;top:2px;width:26px;height:26px;border-radius:50%;'
    'background:radial-gradient(circle at 40% 35%,#8fe0d4,#2f857d)"></div>')
add("Dialog", "dlg_mark_bye", 30, 30,
    '<div style="position:absolute;left:4px;top:4px;width:22px;height:22px;border-radius:50%;background:rgba(140,122,82,0.3)"></div>')
# 选项后的小标签底（"接取任务""追问"）
add("Dialog", "dlg_tag_quest", 24, 18,
    '<div style="position:absolute;left:0;top:0;width:24px;height:18px;border-radius:3px;box-sizing:border-box;'
    'background:rgba(232,181,74,0.18);border:1px solid rgba(232,181,74,0.5)"></div>', "5,5,14,8")
add("Dialog", "dlg_tag_talk", 24, 18,
    '<div style="position:absolute;left:0;top:0;width:24px;height:18px;border-radius:3px;box-sizing:border-box;'
    'background:rgba(95,192,178,0.15);border:1px solid rgba(95,192,178,0.4)"></div>', "5,5,14,8")
# 继续箭头（向下的三角）
add("Dialog", "dlg_arrow", 18, 14,
    '<div style="position:absolute;left:2px;top:2px;width:0;height:0;'
    'border-left:7px solid transparent;border-right:7px solid transparent;border-top:9px solid var(--gold-hi)"></div>')


def render_sheet() -> dict:
    """排版、截图、裁切。返回 {包: [图片信息]}"""
    sheet_w, gap = 2048, 4
    x = y = row_h = 0
    boxes = []
    for pkg, name, w, h, html, grid in ART:
        if x + w > sheet_w:
            x, y, row_h = 0, y + row_h + gap, 0
        boxes.append((pkg, name, x, y, w, h, html, grid))
        x += w + gap
        row_h = max(row_h, h)
    sheet_h = y + row_h
    parts = [f'<div style="position:absolute;left:{bx}px;top:{by}px;width:{w}px;height:{h}px;overflow:hidden">{html}</div>'
             for _, _, bx, by, w, h, html, _ in boxes]
    page = DESIGN / "_fgui_sheet.html"
    page.write_text(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css">'
        '<style>html,body{width:auto;height:auto;background:transparent!important;overflow:visible}'
        '.slot .ico{inset:7px}</style></head><body>'
        + "".join(parts) + '<script src="icons.js"></script></body></html>', encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    shot = OUT / "_fgui_sheet.png"
    subprocess.run([str(CHROME), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                    "--default-background-color=00000000", f"--window-size={sheet_w},{sheet_h}",
                    f"--screenshot={shot}", page.as_uri()], check=True, capture_output=True)
    page.unlink()
    sheet = Image.open(shot).convert("RGBA")
    info: dict[str, list] = {}
    for pkg, name, bx, by, w, h, _, grid in boxes:
        dst = FGUI / pkg / "img" / f"{name}.png"
        dst.parent.mkdir(parents=True, exist_ok=True)
        sheet.crop((bx, by, bx + w, by + h)).save(dst, optimize=True)
        info.setdefault(pkg, []).append({"name": f"{name}.png", "w": w, "h": h, "grid": grid})
    shot.unlink()
    return info


def main() -> int:
    if not CHROME.exists():
        print("找不到 Chrome：" + str(CHROME))
        return 1
    info = render_sheet()
    (OUT / "fgui_art.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    for pkg, items in info.items():
        print(f"{pkg}: {len(items)} 张")
    return 0


if __name__ == "__main__":
    sys.exit(main())
