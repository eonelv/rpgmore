"""生成 FGUI 工程（FGUIProject）：包描述 package.xml 和组件 XML。

用法（先跑 fgui_art.py 出切图）：
    C:/Python312/python tools/gen/fgui_art.py
    C:/Python312/python tools/gen/fgui_pkg.py
    node .claude/skills/fgui-publish/scripts/publish.cjs Common     （Character、Bag、MainHud 同样）

包：
    Common     公共：通用按钮、页签、品质格子 ItemRender、详情文字框、提示框。常驻
    Bag        背包 BagUI（装备、素材两个页签），素材行 MaterialRender
    Character  角色 CharacterUI（装备、属性、世界能力三个页签），属性行 StatRender、能力格 AbilityRender
    MainHud    主界面 MainHudUI（状态区、小地图金环、菜单列、任务栏、技能盘），Render：QuestRender
    Dialog     NPC 对话 DialogUI（翻页、选项两种状态），选项行 ChoiceRender

组件里的对象按 name 取（getChild），改布局不要改 name。设计尺寸 1334×750（项目 fixedheight）。
Render（ItemRender、MaterialRender、StatRender、AbilityRender）是 Button 扩展，代码里用 RenderBase 子类绑定。
资源 id 由名字算出（同名同 id），重复生成结果不变。
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from xml.sax.saxutils import quoteattr

ROOT = Path(__file__).resolve().parents[2]
FGUI = ROOT / "FGUIProject"
ART = ROOT / "tools" / "gen" / "out" / "fgui_art.json"

PKG_IDS = {"Common": "rpgcmn01", "Bag": "rpgbag01", "Character": "rpgchr01", "MainHud": "rpghud01", "Dialog": "rpgdlg01"}

GOLD_HI = "#f1e2b4"
TEXT = "#ece4d0"
DIM = "#a59f8e"
MUTE = "#6f7a80"
STROKE = "#11181d"


def rid(pkg: str, name: str) -> str:
    """资源 id：包内唯一、稳定（按名字算）"""
    return "r" + hashlib.md5(f"{pkg}/{name}".encode()).hexdigest()[:6]


def url(pkg: str, name: str) -> str:
    return f"ui://{PKG_IDS[pkg]}{rid(pkg, name)}"


class Comp:
    """一个组件的 displayList 构造器"""

    def __init__(self, pkg: str, name: str, w: int, h: int, ext: str | None = None, exported: bool = True, path: str = "/"):
        self.pkg, self.name, self.w, self.h, self.ext, self.exported, self.path = pkg, name, w, h, ext, exported, path
        self.items: list[str] = []
        self.ctrls: list[str] = []
        self.tail: list[str] = []
        self.attrs: dict[str, str] = {}
        self.n = 0

    def _id(self) -> str:
        self.n += 1
        return f"n{self.n}_{rid(self.pkg, self.name)[1:5]}"

    def _attrs(self, d: dict) -> str:
        return "".join(f" {k}={quoteattr(str(v))}" for k, v in d.items() if v is not None)

    def _push(self, tag: str, a: dict, children: str = "") -> str:
        i = self._id()
        a = {"id": i, **a}
        self.items.append(f"    <{tag}{self._attrs(a)}" + (f">\n{children}    </{tag}>" if children else "/>"))
        return i

    @staticmethod
    def _rel(rels):
        out = ""
        for target, side in rels or []:
            out += f'      <relation target="{target}" sidePair="{side}"/>\n'
        return out

    @staticmethod
    def _gear(gear):
        return f'      <gearDisplay controller="{gear[0]}" pages="{gear[1]}"/>\n' if gear else ""

    def image(self, name, src_pkg, src, x, y, w=None, h=None, rels=None, gear=None, **kw):
        a = {"name": name, "src": rid(src_pkg, src), "fileName": f"img/{src}.png", "xy": f"{x},{y}"}
        if src_pkg != self.pkg:
            a["pkg"] = PKG_IDS[src_pkg]
        if w is not None:
            a["size"] = f"{w},{h}"
        a.update(kw)
        return self._push("image", a, self._gear(gear) + self._rel(rels))

    def text(self, name, x, y, w, h, text="", size=14, color=TEXT, align="left", valign="middle", rels=None, gear=None, rich=False, **kw):
        a = {"name": name, "xy": f"{x},{y}", "size": f"{w},{h}", "fontSize": size, "color": color, "align": align, "vAlign": valign,
             "autoSize": "none", "strokeColor": STROKE, "strokeSize": 1, "text": text}
        if rich:
            a["ubb"] = "true"
        a.update(kw)
        return self._push("richtext" if rich else "text", a, self._gear(gear) + self._rel(rels))

    def loader(self, name, x, y, w, h, fill="scale", rels=None, gear=None, **kw):
        a = {"name": name, "xy": f"{x},{y}", "size": f"{w},{h}", "align": "center", "vAlign": "middle", "fill": fill}
        a.update(kw)
        return self._push("loader", a, self._gear(gear) + self._rel(rels))

    def graph(self, name, x, y, w, h, color="#00000000", rels=None, gear=None, **kw):
        a = {"name": name, "xy": f"{x},{y}", "size": f"{w},{h}", "type": "rect", "lineSize": 0, "fillColor": color}
        a.update(kw)
        return self._push("graph", a, self._gear(gear) + self._rel(rels))

    def comp(self, name, src: "Comp", x, y, w=None, h=None, button: dict | None = None, rels=None, gear=None, label: dict | None = None, **kw):
        a = {"name": name, "src": rid(src.pkg, src.name), "fileName": f"{src.path.strip('/') + '/' if src.path != '/' else ''}{src.name}.xml",
             "xy": f"{x},{y}"}
        if src.pkg != self.pkg:
            a["pkg"] = PKG_IDS[src.pkg]
        if w is not None:
            a["size"] = f"{w},{h}"
        a.update(kw)
        inner = self._gear(gear) + self._rel(rels)
        if button:
            inner += f"      <Button{self._attrs(button)}/>\n"
        if label:
            inner += f"      <Label{self._attrs(label)}/>\n"
        return self._push("component", a, inner)

    def list(self, name, x, y, w, h, item: "Comp", layout="column", gear=None, **kw):
        a = {"name": name, "xy": f"{x},{y}", "size": f"{w},{h}", "layout": layout, "overflow": "scroll", "scroll": "vertical",
             "scrollBar": "hidden", "defaultItem": url(item.pkg, item.name), "autoClearItems": "true"}
        a.update(kw)
        return self._push("list", a, self._gear(gear))

    def controller(self, name, pages: list[str], selected=0):
        p = ",".join(f"{i},{n}" for i, n in enumerate(pages))
        self.ctrls.append(f'  <controller name="{name}" pages="{p}" selected="{selected}"/>')

    def xml(self) -> str:
        a = {"size": f"{self.w},{self.h}"}
        if self.ext:
            a["extention"] = self.ext
        a.update(self.attrs)
        head = f'<?xml version="1.0" encoding="utf-8"?>\n<component{self._attrs(a)}>\n'
        body = "\n".join(self.ctrls) + ("\n" if self.ctrls else "")
        body += "  <displayList>\n" + "\n".join(self.items) + "\n  </displayList>\n"
        body += "".join(t + "\n" for t in self.tail)
        return head + body + "</component>\n"


COMPS: dict[str, list[Comp]] = {k: [] for k in PKG_IDS}


def new(pkg, name, w, h, ext=None, exported=True) -> Comp:
    c = Comp(pkg, name, w, h, ext, exported)
    COMPS[pkg].append(c)
    return c


BTN_CTRL = ["up", "down", "over", "selectedOver"]

# ───────────────────────── Common ─────────────────────────

def btn(name, normal, w=120, h=44, size=16, spacing=4):
    c = new("Common", name, w, h, "Button")
    c.controller("button", BTN_CTRL)
    c.image("bg", "Common", normal, 0, 0, w, h, rels=[("", "width-width,height-height")])
    c.image("bgDown", "Common", "btn_jade_down", 0, 0, w, h, rels=[("", "width-width,height-height")], gear=("button", "1,3")) if normal == "btn_jade" else None
    c.text("title", 0, 0, w, h - 4, "", size=size, color="#f3f0e6", align="center", letterSpacing=spacing, rels=[("", "width-width,height-height")])
    c.tail.append('  <Button downEffect="scale" downEffectValue="0.95"/>')
    return c


BtnJade = btn("BtnJade", "btn_jade")
BtnWarm = btn("BtnWarm", "btn_warm")
BtnGray = btn("BtnGray", "btn_gray")

BtnClose = new("Common", "BtnClose", 48, 48, "Button")
BtnClose.controller("button", BTN_CTRL)
BtnClose.image("bg", "Common", "btn_close", 0, 0)
BtnClose.tail.append('  <Button downEffect="scale" downEffectValue="0.9"/>')

TabBtn = new("Common", "TabBtn", 104, 40, "Button")
TabBtn.controller("button", BTN_CTRL)
TabBtn.image("bg", "Common", "tab_normal", 0, 0, 104, 40, rels=[("", "width-width,height-height")], gear=("button", "0,2"))
TabBtn.image("bgOn", "Common", "tab_selected", 0, 0, 104, 40, rels=[("", "width-width,height-height")], gear=("button", "1,3"))
TabBtn.text("title", 0, 2, 104, 38, "", size=16, color=GOLD_HI, align="center", letterSpacing=4, font="KaiTi", rels=[("", "width-width,height-height")])
TabBtn.tail.append('  <Button mode="Radio"/>')

ChipBtn = new("Common", "ChipBtn", 64, 28, "Button")
ChipBtn.controller("button", BTN_CTRL)
ChipBtn.image("bg", "Common", "chip_off", 0, 0, 64, 28, rels=[("", "width-width,height-height")], gear=("button", "0,2"))
ChipBtn.image("bgOn", "Common", "chip_on", 0, 0, 64, 28, rels=[("", "width-width,height-height")], gear=("button", "1,3"))
ChipBtn.graph("dot", 12, 10, 8, 8, "#ffffffff", corner="4", visible="false")
ChipBtn.text("title", 0, 0, 64, 28, "", size=13, color=TEXT, align="center", rels=[("", "width-width,height-height")])
ChipBtn.tail.append('  <Button mode="Radio"/>')

# 物品格子（装备、素材共用）：品质框、图标、等级/数量、已装备标、新获得点、选中框
ItemRender = new("Common", "ItemRender", 64, 64, "Button")
ItemRender.controller("button", BTN_CTRL)
ItemRender.controller("quality", ["none", "white", "green", "blue", "purple", "orange"])
ItemRender.image("bg", "Common", "slot_bg", -6, -6, 76, 76, rels=[("", "width-width,height-height")])
for i, q in enumerate(["white", "green", "blue", "purple", "orange"], start=1):
    ItemRender.image(f"frame_{q}", "Common", f"frame_{q}", -6, -6, 76, 76, rels=[("", "width-width,height-height")], gear=("quality", str(i)))
ItemRender.loader("icon", 7, 7, 50, 50, rels=[("", "width-width,height-height")])
ItemRender.image("hover", "Common", "slot_hover", -6, -6, 76, 76, rels=[("", "width-width,height-height")], gear=("button", "2"))
ItemRender.image("sel", "Common", "slot_sel", -6, -6, 76, 76, rels=[("", "width-width,height-height")], gear=("button", "1,3"))
ItemRender.text("lv", 2, 44, 58, 18, "", size=12, color="#f3eee0", align="right", rels=[("", "right-right,bottom-bottom")])
ItemRender.image("eqTag", "Common", "tag_bg", 3, 3, 18, 15, color="#2f857d", visible="false")
ItemRender.text("eqText", 3, 2, 18, 16, "", size=10, color="#ffffff", align="center", visible="false", strokeSize=0)
ItemRender.graph("newDot", 52, 4, 8, 8, "#ffff5a4a", corner="4", visible="false", rels=[("", "right-right")])
ItemRender.tail.append('  <Button mode="Check"/>')

# 详情框里的富文本（UBB 颜色，一行一条）
DetailText = new("Common", "DetailText", 240, 300)
DetailText.text("title", 0, 0, 240, 300, "", size=14, color=TEXT, valign="top", rich=True, leading=8, rels=[("", "width-width,height-height")])

Tooltip = new("Common", "Tooltip", 240, 140)
Tooltip.image("bg", "Common", "tooltip_bg", 0, 0, 240, 140, rels=[("", "width-width,height-height")])
Tooltip.text("title", 14, 12, 212, 116, "", size=13, color=TEXT, valign="top", rich=True, leading=7, autoSize="height")
Tooltip.attrs["opaque"] = "false"

# 面板框：底板 + 四角 + 标题牌 + 关闭按钮（各界面复用）
PanelFrame = new("Common", "PanelFrame", 1000, 640, "Label")
PanelFrame.image("bg", "Common", "panel_bg", -8, -8, 1016, 656, rels=[("", "width-width,height-height")])
PanelFrame.image("cornerTL", "Common", "corner", -7, -7)
PanelFrame.image("cornerTR", "Common", "corner", 961, -7, flip="hz", rels=[("", "right-right")])
PanelFrame.image("cornerBL", "Common", "corner", -7, 601, flip="vt", rels=[("", "bottom-bottom")])
PanelFrame.image("cornerBR", "Common", "corner", 961, 601, flip="both", rels=[("", "right-right,bottom-bottom")])
PanelFrame.image("plaque", "Common", "title_plaque", 370, -25, 260, 50, rels=[("", "center-center")])
PanelFrame.text("title", 370, -22, 260, 40, "", size=24, color=GOLD_HI, align="center", letterSpacing=8, font="KaiTi", rels=[("", "center-center")])
PanelFrame.attrs["opaque"] = "true"

# ───────────────────────── Bag ─────────────────────────
MaterialRender = new("Bag", "MaterialRender", 300, 64, "Button")
MaterialRender.controller("button", BTN_CTRL)
MaterialRender.image("bg", "Common", "detail_bg", 0, 0, 300, 64, rels=[("", "width-width,height-height")])
MaterialRender.comp("item", ItemRender, 6, 4, 56, 56, touchable="false")
MaterialRender.text("title", 72, 8, 150, 26, "", size=16, color=TEXT)
MaterialRender.text("area", 72, 34, 150, 22, "", size=12, color=DIM)
MaterialRender.text("count", 200, 8, 90, 48, "", size=20, color=GOLD_HI, align="right")

BagUI = new("Bag", "BagUI", 1000, 640)
BagUI.controller("tab", ["equip", "mat"])
BagUI.comp("frame", PanelFrame, 0, 0, 1000, 640, rels=[("", "width-width,height-height")], label={"title": "背 包"})
BagUI.attrs["opaque"] = "true"
BagUI.comp("tabEquip", TabBtn, 28, 34, button={"title": "装备", "controller": "tab", "page": "0"})
BagUI.comp("tabMat", TabBtn, 138, 34, button={"title": "素材", "controller": "tab", "page": "1"})
BagUI.image("tabLine", "Common", "tab_line", 20, 72, 960, 2)
BagUI.text("notice", 260, 40, 450, 28, "", size=13, color="#ffb347")
# 部位 5 个、品质 5 个，每个 64 宽、间隔 4；两组中间空 12（品质组到 704，和装备列表右边对齐）
for i, (name, label) in enumerate([("chipAll", "全部"), ("chipBow", "武器"), ("chipArmor", "衣服"), ("chipAmulet", "护身符"), ("chipRing", "戒指")]):
    BagUI.comp(name, ChipBtn, 28 + i * 68, 86, gear=("tab", "0"), button={"title": label})
for i, (name, label) in enumerate([("chipQAll", "全部"), ("chipQGreen", "优秀+"), ("chipQBlue", "精良+"), ("chipQPurple", "史诗+"), ("chipQOrange", "传说")]):
    BagUI.comp(name, ChipBtn, 368 + i * 68, 86, gear=("tab", "0"), button={"title": label})
BagUI.list("itemList", 28, 124, 676, 456, ItemRender, layout="flow_hz", lineGap=4, colGap=4, selectionMode="none")
BagUI.list("matList", 28, 90, 940, 482, MaterialRender, layout="flow_hz", lineGap=10, colGap=20, selectionMode="none")
BagUI.text("matEmpty", 28, 100, 400, 30, "素材袋是空的", size=15, color=DIM)
BagUI.image("goldIco", "Common", "ico_gold", 28, 594)
BagUI.text("gold", 56, 590, 140, 32, "", size=16, color="#f1cd5a")
BagUI.text("count", 200, 590, 200, 32, "", size=13, color=DIM)
BagUI.image("detailBg", "Common", "detail_bg", 718, 86, 258, 530)
BagUI.comp("detail", DetailText, 734, 100, 226, 400)
BagUI.text("status", 734, 508, 226, 40, "", size=13, color="#ffb347", valign="bottom")
BagUI.comp("btnAct1", BtnJade, 734, 560, 108, 40, button={"title": ""})
BagUI.comp("btnAct2", BtnJade, 852, 560, 108, 40, button={"title": ""})
BagUI.comp("tooltip", Tooltip, 300, 200, touchable="false", visible="false")
BagUI.comp("btnClose", BtnClose, 966, -14)

# 列表、素材页只在对应页签显示（gearDisplay 由 XML 写；上面 list 没传 gear，这里补）
def _gear_after(c: Comp, names: list[str], page: str):
    for idx, line in enumerate(c.items):
        for n in names:
            if f'name="{n}"' in line:
                if line.endswith("/>"):
                    tag = line.strip().split()[0][1:]
                    c.items[idx] = line[:-2] + f'>\n      <gearDisplay controller="tab" pages="{page}"/>\n    </{tag}>'
                else:
                    head, rest = line.split(">\n", 1)
                    c.items[idx] = head + f'>\n      <gearDisplay controller="tab" pages="{page}"/>\n' + rest


_gear_after(BagUI, ["itemList", "detailBg", "detail", "status", "btnAct1", "btnAct2"], "0")
_gear_after(BagUI, ["matList", "matEmpty"], "1")

# ───────────────────────── Character ─────────────────────────
StatRender = new("Character", "StatRender", 236, 34, "Button")
StatRender.controller("button", BTN_CTRL)
StatRender.image("bg", "Character", "stat_bg", 0, 0, 236, 34, rels=[("", "width-width,height-height")])
StatRender.loader("icon", 8, 7, 20, 20)
StatRender.text("title", 34, 0, 150, 34, "", size=13, color=TEXT, singleLine="true")
StatRender.text("value", 150, 0, 76, 34, "", size=14, color=TEXT, align="right", rels=[("", "right-right")])

AbilityRender = new("Character", "AbilityRender", 64, 76, "Button")
AbilityRender.controller("button", BTN_CTRL)
AbilityRender.controller("lit", ["off", "on"])
AbilityRender.image("ring", "Character", "ability_off", 3, 0, gear=("lit", "0"))
AbilityRender.image("ringOn", "Character", "ability_on", 3, 0, gear=("lit", "1"))
AbilityRender.loader("icon", 14, 11, 36, 36)
AbilityRender.text("title", 0, 58, 64, 18, "", size=11, color=DIM, align="center")

CharacterUI = new("Character", "CharacterUI", 1000, 640)
CharacterUI.attrs["opaque"] = "true"
CharacterUI.controller("tab", ["equip", "stats", "ability"])
CharacterUI.comp("frame", PanelFrame, 0, 0, 1000, 640, rels=[("", "width-width,height-height")], label={"title": "角 色"})
CharacterUI.comp("tabEquip", TabBtn, 28, 34, button={"title": "装备", "controller": "tab", "page": "0"})
CharacterUI.comp("tabStats", TabBtn, 138, 34, button={"title": "属性", "controller": "tab", "page": "1"})
CharacterUI.comp("tabAbility", TabBtn, 248, 34, button={"title": "世界能力", "controller": "tab", "page": "2"})
CharacterUI.image("tabLine", "Common", "tab_line", 20, 72, 960, 2)
# 左：展台（三个页签都显示）
CharacterUI.image("stageBg", "Character", "stage_bg", 28, 90, 420, 526)
CharacterUI.text("powerHead", 28, 104, 420, 18, "战 力", size=12, color=DIM, align="center", letterSpacing=6)
CharacterUI.text("power", 28, 122, 420, 44, "", size=34, color=GOLD_HI, align="center", font="Georgia")
CharacterUI.image("ring", "Character", "stage_ring", 118, 513)
CharacterUI.image("hero", "Character", "hero", 138, 160)
SLOT_LABEL = {"slotBow": "武器", "slotArmor": "衣服", "slotAmulet": "护身符", "slotRing": "戒指"}
SLOT_POS = [("slotBow", 46, 210), ("slotArmor", 46, 350), ("slotAmulet", 358, 210), ("slotRing", 358, 350)]
for name, x, y in SLOT_POS:
    CharacterUI.comp(name, ItemRender, x, y, 72, 72)
    CharacterUI.text(name + "Label", x - 14, y + 76, 100, 20, SLOT_LABEL[name], size=12, color=DIM, align="center", letterSpacing=2)
CharacterUI.text("nameLine", 28, 576, 420, 30, "", size=14, color=TEXT, align="center", rich=True)
# 右：装备页（详情）
CharacterUI.image("detailBg", "Common", "detail_bg", 470, 90, 502, 526, gear=("tab", "0"))
CharacterUI.comp("detail", DetailText, 490, 106, 462, 420, gear=("tab", "0"))
CharacterUI.text("status", 490, 528, 300, 30, "", size=13, color="#ffb347", gear=("tab", "0"))
CharacterUI.comp("btnUnequip", BtnWarm, 834, 562, 118, 40, gear=("tab", "0"), button={"title": "卸下"})
# 右：属性页
CharacterUI.image("secStatsDot", "Common", "diamond", 470, 98, gear=("tab", "1"))
CharacterUI.text("secStats", 486, 90, 120, 26, "基础属性", size=15, color=GOLD_HI, letterSpacing=4, font="KaiTi", gear=("tab", "1"))
CharacterUI.image("secStatsLine", "Character", "sec_line", 590, 103, 382, 1, gear=("tab", "1"))
CharacterUI.list("statList", 470, 124, 502, 230, StatRender, layout="flow_hz", lineGap=6, colGap=14, selectionMode="none", gear=None)
CharacterUI.image("secElemDot", "Common", "diamond", 470, 378, gear=("tab", "1"))
CharacterUI.text("secElem", 486, 370, 120, 26, "元素伤害", size=15, color=GOLD_HI, letterSpacing=4, font="KaiTi", gear=("tab", "1"))
CharacterUI.image("secElemLine", "Character", "sec_line", 590, 383, 382, 1, gear=("tab", "1"))
CharacterUI.list("elemList", 470, 404, 502, 80, StatRender, layout="flow_hz", lineGap=6, colGap=14, selectionMode="none")
# 右：世界能力页
CharacterUI.image("secAbDot", "Common", "diamond", 470, 98, gear=("tab", "2"))
CharacterUI.text("secAb", 486, 90, 300, 26, "", size=15, color=GOLD_HI, letterSpacing=4, font="KaiTi", rich=True, gear=("tab", "2"))
CharacterUI.image("secAbLine", "Character", "sec_line", 680, 103, 292, 1, gear=("tab", "2"))
CharacterUI.list("abilityList", 470, 126, 502, 330, AbilityRender, layout="flow_hz", lineGap=10, colGap=8, selectionMode="none")
CharacterUI.text("abilityHint", 470, 470, 502, 60, "打败各区域的首领、探索地图上的锁点获得世界能力。没获得的显示为剪影。", size=12, color=DIM, valign="top")
CharacterUI.comp("btnClose", BtnClose, 966, -14)
_gear_after(CharacterUI, ["statList", "elemList"], "1")
_gear_after(CharacterUI, ["abilityList", "abilityHint"], "2")

# ───────────────────────── MainHud ─────────────────────────
# 设计稿 design/01_主界面.png。位置由代码按舞台大小摆（eone/game/module/mainhud/MainHudUI + ui/HudLayout），这里的坐标是 1334×750 的默认值

# 电脑菜单列的圆按钮（地图、背包、角色、说明）：图标 + 右下角快捷键
HudBtn = new("MainHud", "HudBtn", 52, 52, "Button")
HudBtn.controller("button", BTN_CTRL)
HudBtn.image("bg", "MainHud", "round_btn", 0, 0)
HudBtn.loader("icon", 12, 12, 28, 28)
HudBtn.image("keyBg", "Common", "key_cap", 34, 34, 20, 20)
HudBtn.text("title", 34, 34, 20, 20, "", size=11, color="#121b22", align="center", bold="true", strokeSize=0)
HudBtn.tail.append('  <Button downEffect="scale" downEffectValue="0.92"/>')

# 技能盘的圆按钮：80×80，外圈半径 37，代码按 半径 / 37 缩放。style：gold 攻击键、silver 其他、lock 未开放
WheelBtn = new("MainHud", "WheelBtn", 80, 80, "Button")
WheelBtn.controller("button", BTN_CTRL)
WheelBtn.controller("style", ["gold", "silver", "lock"])
WheelBtn.image("ringGold", "MainHud", "ring_gold", 0, 0, gear=("style", "0"))
WheelBtn.image("ringSilver", "MainHud", "ring_silver", 0, 0, gear=("style", "1"))
WheelBtn.image("ringLock", "MainHud", "ring_lock", 0, 0, gear=("style", "2"))
WheelBtn.loader("icon", 18, 18, 44, 44)
WheelBtn.image("cd", "MainHud", "cd_mask", 0, 0, visible="false")
WheelBtn.text("cdText", 0, 0, 80, 80, "", size=24, color="#ffffff", align="center", bold="true", strokeSize=2)
WheelBtn.text("lvReq", 0, 46, 80, 18, "", size=14, color=DIM, align="center", gear=("style", "2"))
WheelBtn.text("caption", 0, 50, 80, 22, "", size=15, color="#ffffff", align="center", bold="true", strokeSize=2)
WheelBtn.image("hi", "MainHud", "ring_hi", 0, 0, visible="false")
WheelBtn.image("keyBg", "Common", "key_cap", 29, 62, 22, 20)
WheelBtn.text("title", 20, 62, 40, 20, "", size=12, color="#121b22", align="center", bold="true", strokeSize=0)
WheelBtn.tail.append('  <Button downEffect="scale" downEffectValue="0.92"/>')

# 元素点：圈 + 元素图标（锁）
ElemPip = new("MainHud", "ElemPip", 34, 34, "Button")
ElemPip.controller("button", BTN_CTRL)
ElemPip.controller("on", ["off", "on"])
ElemPip.image("bgOff", "MainHud", "elem_off", 0, 0, gear=("on", "0"))
ElemPip.image("bgOn", "MainHud", "elem_on", 0, 0, gear=("on", "1"))
ElemPip.loader("icon", 7, 7, 20, 20)

# 任务栏：标题行（点击折叠）、每条任务（QuestRender）、当前建议行。高度和 ui/QuestTracker 的 TRACKER_HEADER_H 22、TRACKER_ENTRY_H 38、ADVICE_ROW_H 40 一致
QuestHead = new("MainHud", "QuestHead", 230, 22, "Button")
QuestHead.controller("button", BTN_CTRL)
QuestHead.image("bg", "MainHud", "fade_wood", 0, 0, 230, 22, rels=[("", "width-width,height-height")])
QuestHead.text("title", 8, 0, 214, 22, "", size=13, color=GOLD_HI, align="right", letterSpacing=2, font="KaiTi", rels=[("", "width-width")])

QuestRender = new("MainHud", "QuestRender", 230, 38, "Button")
QuestRender.controller("button", BTN_CTRL)
QuestRender.controller("kind", ["main", "side"])
QuestRender.image("bg", "MainHud", "fade_dark", 0, 0, 230, 37, rels=[("", "width-width")])
QuestRender.graph("barMain", 227, 3, 3, 32, "#fff1cd5a", gear=("kind", "0"), rels=[("", "right-right")])
QuestRender.graph("barSide", 227, 3, 3, 32, "#ffc8ccd2", gear=("kind", "1"), rels=[("", "right-right")])
QuestRender.text("dist", 8, 2, 70, 17, "", size=11, color="#5fc0b2", align="left")
QuestRender.text("title", 70, 1, 152, 18, "", size=14, color=TEXT, align="right", rels=[("", "width-width")])
QuestRender.text("step", 8, 19, 214, 17, "", size=12, color=DIM, align="right", rels=[("", "width-width")])

AdviceBtn = new("MainHud", "AdviceBtn", 230, 40, "Button")
AdviceBtn.controller("button", BTN_CTRL)
AdviceBtn.image("bg", "MainHud", "fade_jade", 0, 0, 230, 40, rels=[("", "width-width,height-height")])
AdviceBtn.text("title", 8, 2, 214, 36, "", size=13, color="#bfe6a0", align="right", valign="middle", rels=[("", "width-width,height-height")],
               singleLine="false", leading=2)

# 左上状态区（444×150；窄屏时整体缩小、条缩短，代码改条宽）
StatusPanel = new("MainHud", "StatusPanel", 444, 150)
StatusPanel.image("portrait", "MainHud", "portrait", 12, 10)
StatusPanel.image("lvBadge", "MainHud", "lv_badge", 4, 68)
StatusPanel.text("lv", 4, 68, 48, 48, "", size=15, color=GOLD_HI, align="center")
StatusPanel.text("name", 114, 14, 160, 22, "无名游侠", size=16, color=GOLD_HI, font="KaiTi")
StatusPanel.loader("elemIcon", 340, 16, 18, 18)
StatusPanel.text("elemName", 360, 14, 40, 22, "", size=13, color="#bdf3e6")
StatusPanel.image("hpBg", "MainHud", "bar_bg", 114, 40, 272, 18)
StatusPanel.image("hpLag", "MainHud", "bar_hp_lag", 115, 41, 270, 16)
StatusPanel.image("hpFill", "MainHud", "bar_hp", 115, 41, 270, 16)
StatusPanel.text("hpText", 114, 38, 272, 22, "", size=12, color="#ffffff", align="center")
StatusPanel.image("flask", "MainHud", "flask", 392, 34)
StatusPanel.text("flaskCount", 410, 50, 30, 18, "", size=12, color="#ffffff", bold="true")
for i, (name, fill, label) in enumerate([("spirit", "thin_spirit", "灵息"), ("ult", "thin_ult", "能量"), ("exp", "thin_exp", "经验")]):
    y = 70 + i * 18
    StatusPanel.text(name + "Label", 114, y - 6, 36, 18, label, size=11, color=DIM)
    StatusPanel.image(name + "Bg", "MainHud", "thin_bg", 150, y, 236, 6)
    StatusPanel.image(name + "Fill", "MainHud", fill, 151, y + 1, 234, 4)
StatusPanel.text("expPct", 390, 99, 54, 16, "", size=11, color=DIM)
StatusPanel.image("goldIco", "Common", "ico_gold", 22, 122, 20, 20)
StatusPanel.text("gold", 46, 120, 160, 24, "", size=13, color=TEXT)

MainHudUI = new("MainHud", "MainHudUI", 1334, 750)
MainHudUI.attrs["opaque"] = "false"
MainHudUI.comp("status", StatusPanel, 0, 0)
# 右上：小地图金环（小地图本身是 ui/Minimap，画在下面）、北、地名牌、天气
MainHudUI.image("mmRing", "MainHud", "mm_ring", 1118, 4)
MainHudUI.image("mmNorth", "MainHud", "mm_north", 1212, 0)
MainHudUI.text("mmNorthText", 1212, 0, 24, 24, "北", size=12, color="#ffffff", align="center", strokeSize=0)
MainHudUI.image("placeBg", "MainHud", "place_plaque", 1169, 206, 110, 26)
MainHudUI.text("place", 1169, 206, 110, 26, "", size=14, color=GOLD_HI, align="center", letterSpacing=2, font="KaiTi")
MainHudUI.text("weather", 1114, 236, 220, 20, "", size=12, color=TEXT, align="center")
# 电脑菜单列
for i, name in enumerate(["btnMap", "btnBag", "btnChar", "btnHelp"]):
    MainHudUI.comp(name, HudBtn, 1042, 26 + i * 54)
# 任务栏
MainHudUI.comp("questHead", QuestHead, 1094, 266)
MainHudUI.list("questList", 1094, 288, 230, 114, QuestRender, selectionMode="none", overflow="hidden")
MainHudUI.comp("advice", AdviceBtn, 1094, 406)
# 技能盘（电脑）/ 触屏按钮的画面（手机）
for name in ["w_attack", "w_skill1", "w_skill2", "w_skill3", "w_dodge", "w_potion", "w_mount", "w_chop", "w_bag", "w_character"]:
    MainHudUI.comp(name, WheelBtn, 1200, 600)
for i in range(3):
    MainHudUI.comp(f"elem{i}", ElemPip, 980 + i * 38, 558)

# ───────────────────────── Dialog ─────────────────────────
# 设计稿 design/src/dialog.html：底栏 1000×214，头像探出面板 64 像素，所以组件高 280，面板从 y=66 开始

# 选项一行：标记圆 + 文字 + 小标签 + 快捷键。kind：quest 任务（金）、talk 追问（青）、bye 告辞（暗）
ChoiceRender = new("Dialog", "ChoiceRender", 290, 44, "Button")
ChoiceRender.controller("button", BTN_CTRL)
ChoiceRender.controller("kind", ["quest", "talk", "bye"])
ChoiceRender.image("bg", "Dialog", "dlg_choice_bg", 0, 0, 290, 44, rels=[("", "width-width,height-height")], gear=("kind", "0,1"))
ChoiceRender.image("bgBye", "Dialog", "dlg_choice_bye", 0, 4, 290, 36, rels=[("", "width-width")], gear=("kind", "2"))
ChoiceRender.image("bgHover", "Dialog", "dlg_choice_hover", 0, 0, 290, 44, rels=[("", "width-width,height-height")], gear=("button", "1,2,3"))
ChoiceRender.image("markQuest", "Dialog", "dlg_mark_quest", 8, 7, gear=("kind", "0"))
ChoiceRender.text("markQuestText", 8, 7, 30, 30, "!", size=15, color="#3a2208", align="center", bold="true", strokeSize=0, gear=("kind", "0"))
ChoiceRender.image("markTalk", "Dialog", "dlg_mark_talk", 8, 7, gear=("kind", "1"))
ChoiceRender.text("markTalkText", 8, 5, 30, 30, "…", size=15, color="#0e2a27", align="center", bold="true", strokeSize=0, gear=("kind", "1"))
ChoiceRender.image("markBye", "Dialog", "dlg_mark_bye", 8, 7, gear=("kind", "2"))
ChoiceRender.text("markByeText", 8, 7, 30, 30, "×", size=12, color=DIM, align="center", strokeSize=0, gear=("kind", "2"))
ChoiceRender.text("title", 44, 0, 150, 44, "", size=15, color=TEXT, singleLine="true")
ChoiceRender.image("tagQuest", "Dialog", "dlg_tag_quest", 196, 13, 58, 18, gear=("kind", "0"))
ChoiceRender.image("tagTalk", "Dialog", "dlg_tag_talk", 196, 13, 58, 18, gear=("kind", "1"))
ChoiceRender.text("tag", 196, 13, 58, 18, "", size=11, color="#e8b54a", align="center", strokeSize=0)
ChoiceRender.image("keyBg", "Common", "key_cap", 256, 11, 26, 22, rels=[("", "right-right")])
ChoiceRender.text("key", 256, 11, 26, 22, "", size=11, color="#121b22", align="center", bold="true", strokeSize=0, rels=[("", "right-right")])

DialogUI = new("Dialog", "DialogUI", 1000, 280)
DialogUI.attrs["opaque"] = "true"
# state：line 翻页中（正文宽、显示"点击继续"），choice 翻完出选项（正文窄、右侧选项）
DialogUI.controller("state", ["line", "choice"])
DialogUI.image("panel", "Dialog", "dlg_panel", 0, 66, 1000, 214, rels=[("", "width-width")])
DialogUI.image("cornerTL", "Common", "corner", -7, 59)
DialogUI.image("cornerTR", "Common", "corner", 961, 59, flip="hz", rels=[("", "right-right")])
DialogUI.image("cornerBL", "Common", "corner", -7, 241, flip="vt")
DialogUI.image("cornerBR", "Common", "corner", 961, 241, flip="both", rels=[("", "right-right")])
# 头像：底色 + 头像图（loader）+ 金圈，再加角色徽章
DialogUI.image("portraitBg", "Dialog", "dlg_portrait_bg", 29, 5)
DialogUI.loader("portrait", 29, 5, 144, 144)
DialogUI.image("portraitRing", "Dialog", "dlg_portrait_ring", 21, -3)
DialogUI.image("badge", "Dialog", "dlg_badge", 73, 131)
DialogUI.text("badgeText", 82, 140, 38, 38, "", size=15, color=GOLD_HI, align="center", font="KaiTi")
# 名字牌：名字 + 所属聚落（跟在名字后面）
DialogUI.image("namebar", "Dialog", "dlg_namebar", 196, 46, 330, 40)
nameId = DialogUI.text("nameText", 222, 46, 60, 40, "", size=24, color=GOLD_HI, font="KaiTi", letterSpacing=6, autoSize="both")
DialogUI.text("nameSub", 294, 46, 200, 40, "", size=12, color=DIM, rels=[(nameId, "left-right")])
# 右上：自动、回顾、跳过（显示与否由代码决定）
DialogUI.comp("chipAuto", ChipBtn, 770, 50, button={"title": "自动"})
DialogUI.comp("chipReview", ChipBtn, 842, 50, button={"title": "回顾"})
DialogUI.comp("chipSkip", ChipBtn, 914, 50, button={"title": "跳过"})
# 正文（UBB：旁白、地名、主角用颜色区分）。翻页时宽 760，出选项时代码改成 470
DialogUI.text("body", 196, 104, 760, 120, "", size=18, color=TEXT, valign="top", rich=True, leading=12)
# 翻页：菱形字符 + "2 / 3"，颜色由代码用 UBB 写
DialogUI.text("pager", 196, 234, 300, 24, "", size=12, color=DIM, rich=True)
# 继续提示（只在翻页状态）
DialogUI.image("hintKey", "Common", "key_cap", 808, 236, 36, 22, gear=("state", "0"))
DialogUI.text("hintKeyText", 808, 236, 36, 22, "空格", size=12, color="#121b22", align="center", bold="true", strokeSize=0, gear=("state", "0"))
DialogUI.text("hint", 850, 234, 96, 26, "", size=13, color=DIM, gear=("state", "0"))
DialogUI.image("arrow", "Dialog", "dlg_arrow", 950, 241, gear=("state", "0"))
# 选项（只在选项状态）：分隔线 + 列表，最多 2 个选项加一个告辞
DialogUI.image("vline", "Dialog", "dlg_vline", 668, 92, gear=("state", "1"))
DialogUI.list("choiceList", 684, 92, 290, 160, ChoiceRender, lineGap=8, selectionMode="none", gear=("state", "1"))


def package_xml(pkg: str, art: list[dict]) -> str:
    lines = ['<?xml version="1.0" encoding="utf-8"?>', f'<packageDescription id="{PKG_IDS[pkg]}">', "  <resources>"]
    for c in COMPS[pkg]:
        lines.append(f'    <component id="{rid(pkg, c.name)}" name="{c.name}.xml" path="/" exported="{str(c.exported).lower()}"/>')
    for a in art:
        stem = a["name"][:-4]
        extra = f' scale="9grid" scale9grid="{a["grid"]}"' if a["grid"] else ""
        lines.append(f'    <image id="{rid(pkg, stem)}" name="{a["name"]}" path="/img/" exported="true"{extra}/>')
    lines += ["  </resources>", "  <publish/>", "</packageDescription>", ""]
    return "\n".join(lines)


def main() -> int:
    if not ART.exists():
        print("先运行 tools/gen/fgui_art.py")
        return 1
    art = json.loads(ART.read_text(encoding="utf-8"))
    (FGUI / "settings").mkdir(parents=True, exist_ok=True)
    (FGUI / "FGUIProject.fairy").write_text('<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="7e2f9a1c4b6d8e035f1a2b3c4d5e6f70" type="Layabox" version="5.0"/>', encoding="utf-8")
    publish = {"path": "..\\assets\\resources\\ui", "fileExtension": "fui", "binaryFormat": True, "compressDesc": True,
               "codeGeneration": {"allowGenCode": False}, "atlasSetting": {"maxSize": 2048, "paging": True, "sizeOption": "pot", "trimImage": False}}
    (FGUI / "settings" / "Publish.json").write_text(json.dumps(publish, indent=2), encoding="utf-8")
    for pkg in PKG_IDS:
        d = FGUI / "assets" / pkg
        d.mkdir(parents=True, exist_ok=True)
        (d / "package.xml").write_text(package_xml(pkg, art.get(pkg, [])), encoding="utf-8")
        for c in COMPS[pkg]:
            (d / f"{c.name}.xml").write_text(c.xml(), encoding="utf-8")
        print(f"{pkg}: {len(COMPS[pkg])} 个组件, {len(art.get(pkg, []))} 张图")
    return 0


if __name__ == "__main__":
    sys.exit(main())
