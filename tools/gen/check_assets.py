"""任务 2.8：素材校验。

用法：C:/Python312/python tools/gen/check_assets.py
退出码：0 = 没有错误，1 = 有错误。

检查内容：
1. docs/素材需求/S2-UI与图标.md 表格里列出的每个文件（反引号里的 `gen/...png`，同一行的 `宽×高`）
   都存在，是 PNG，模式 RGBA，尺寸一致。
2. 品质框 frame_*.png 中间 48×48 全透明（需求单 §3）。
3. 图集 JSON 的每一帧都在图集范围内，帧名和需求单里的单图一一对应，帧尺寸和单图一致；
   按坐标裁出的像素和单图逐像素相同（坐标错、两帧互换、换了单图没重打图集都会报出）。
4. assets/gen/ 下每个文件（.meta 除外）都被 assets/LICENSES.md 登记表第一列的某个路径或通配符覆盖。
5. assets/gen/ 下没有需求单以外的 PNG（防止改名后旧文件残留）。
"""
from __future__ import annotations

import fnmatch
import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets"
SPEC = ROOT / "docs" / "素材需求" / "S2-UI与图标.md"
LICENSES = ASSETS / "LICENSES.md"

ROW_RE = re.compile(r"^\|\s*\d+\s*\|\s*`(gen/[^`]+\.png)`\s*\|\s*(\d+)×(\d+)\s*\|")


def parse_spec() -> dict[str, tuple[int, int]]:
    out: dict[str, tuple[int, int]] = {}
    for line in SPEC.read_text(encoding="utf-8").splitlines():
        m = ROW_RE.match(line)
        if m:
            out[m.group(1)] = (int(m.group(2)), int(m.group(3)))
    return out


def parse_license_patterns() -> list[str]:
    pats: list[str] = []
    in_table = False
    for line in LICENSES.read_text(encoding="utf-8").splitlines():
        if line.startswith("## 登记"):
            in_table = True
            continue
        if not in_table or not line.startswith("|"):
            continue
        first = line.split("|")[1]
        pats.extend(re.findall(r"`([^`]+)`", first))
    return pats


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    errors: list[str] = []
    spec = parse_spec()
    if not spec:
        errors.append(f"需求单里没解析到任何文件行：{SPEC}")

    # 1、2：存在、格式、尺寸、品质框中心透明
    for rel, (w, h) in spec.items():
        p = ASSETS / rel
        if not p.is_file():
            errors.append(f"缺文件：{rel}")
            continue
        try:
            with Image.open(p) as img:
                if img.format != "PNG":
                    errors.append(f"{rel}：格式 {img.format}，应为 PNG")
                if img.mode != "RGBA":
                    errors.append(f"{rel}：模式 {img.mode}，应为 RGBA")
                if img.size != (w, h):
                    errors.append(f"{rel}：尺寸 {img.size[0]}×{img.size[1]}，应为 {w}×{h}")
                if Path(rel).name.startswith("frame_") and img.mode == "RGBA" and img.size == (w, h):
                    ox, oy = (w - 48) // 2, (h - 48) // 2
                    lo, hi = img.getchannel("A").crop((ox, oy, ox + 48, oy + 48)).getextrema()
                    if hi != 0:
                        errors.append(f"{rel}：中间 48×48 不是全透明（最大 alpha {hi}）")
        except Exception as e:  # noqa: BLE001 打不开就记错误，继续检查其他文件
            errors.append(f"{rel}：无法读取（{e}）")

    # 3：图集 JSON
    for stem, sub in (("icons_equip", "equip"), ("icons_mat", "mat")):
        jp = ASSETS / "gen" / "icons" / f"{stem}.json"
        ap = ASSETS / "gen" / "icons" / f"{stem}.png"
        if not jp.is_file() or not ap.is_file():
            errors.append(f"缺图集或坐标文件：gen/icons/{stem}.png / .json")
            continue
        meta = json.loads(jp.read_text(encoding="utf-8"))
        atlas = Image.open(ap).convert("RGBA")
        aw, ah = atlas.size
        if (meta.get("size", {}).get("w"), meta.get("size", {}).get("h")) != (aw, ah):
            errors.append(f"{stem}.json 的 size 和图集实际尺寸 {aw}×{ah} 不一致")
        expected = {Path(r).stem for r in spec if r.startswith(f"gen/icons/{sub}/")}
        frames = meta.get("frames", {})
        if set(frames) != expected:
            missing = sorted(expected - set(frames))
            extra = sorted(set(frames) - expected)
            errors.append(f"{stem}.json 帧名和需求单不一致：缺 {missing}，多 {extra}")
        for name, f in frames.items():
            x, y, fw, fh = f["x"], f["y"], f["w"], f["h"]
            if x < 0 or y < 0 or x + fw > aw or y + fh > ah:
                errors.append(f"{stem}.json：{name} 超出图集范围")
            single = spec.get(f"gen/icons/{sub}/{name}.png")
            if single and single != (fw, fh):
                errors.append(f"{stem}.json：{name} 帧尺寸 {fw}×{fh} 和单图 {single[0]}×{single[1]} 不一致")
                continue
            # 按坐标裁出来和单图逐像素比对：坐标写错、两帧互换、换了单图忘了重打图集（--atlas-only）都会在这里报出（2.8 复核）
            sp = ASSETS / "gen" / "icons" / sub / f"{name}.png"
            if not sp.is_file() or x < 0 or y < 0 or x + fw > aw or y + fh > ah:
                continue
            with Image.open(sp) as im:
                ref = im.convert("RGBA")
            if atlas.crop((x, y, x + fw, y + fh)).tobytes() != ref.tobytes():
                errors.append(f"{stem}.json：{name} 在图集里的像素和单图不一致（坐标错，或单图换过但没有运行 ui_placeholder.py --atlas-only）")
        atlas.close()

    # 4、5：LICENSES 覆盖、没有多余 PNG
    pats = parse_license_patterns()
    gen_files = sorted(
        p.relative_to(ASSETS).as_posix()
        for p in (ASSETS / "gen").rglob("*")
        if p.is_file() and p.suffix != ".meta"
    )
    for rel in gen_files:
        if not any(fnmatch.fnmatchcase(rel, pat) for pat in pats):
            errors.append(f"LICENSES.md 没有覆盖：{rel}")
        if rel.endswith(".png") and rel not in spec and not re.fullmatch(r"gen/icons/icons_\w+\.png", rel):
            errors.append(f"需求单里没有的 PNG（旧文件残留？）：{rel}")

    n_png = sum(1 for r in gen_files if r.endswith(".png"))
    print(f"需求单文件 {len(spec)} 个；assets/gen 下文件 {len(gen_files)} 个（PNG {n_png}）；LICENSES 路径 {len(pats)} 条")
    for e in errors:
        print("错误：" + e)
    print(f"{len(errors)} 个错误")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
