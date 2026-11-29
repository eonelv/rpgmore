"""任务 2.8：素材校验（3.12 扩展到 S3）。

用法：C:/Python312/python tools/gen/check_assets.py
退出码：0 = 没有错误，1 = 有错误。

检查内容：
1. docs/素材需求/S2-UI与图标.md、S3-第一章.md 表格里列出的每个图像文件（反引号里的 `gen/...png`，
   同一行的 `宽×高`）都存在，是 PNG，模式 RGBA，尺寸一致；两张单子之间不能有重复路径。
2. 品质框 frame_*.png 中间 48×48 全透明（需求单 §3）。
3. 图集 JSON 的每一帧都在图集范围内，帧名和需求单里的单图一一对应，帧尺寸和单图一致；
   按坐标裁出的像素和单图逐像素相同（坐标错、两帧互换、换了单图没重打图集都会报出）。
4. assets/gen/ 下每个文件（.meta 除外）都被 assets/LICENSES.md 登记表第一列的某个路径或通配符覆盖。
5. assets/gen/ 下没有需求单以外的 PNG（防止改名后旧文件残留）。
6. （3.12）S3 的区域横幅 gen/banners/*.png 全不透明（需求单 §5）。
7. （3.12）S3 §2 的音乐行（编号 M1、M2……）格式完整：文件列是同名的 `audio/music/<名>.ogg` 和 `.m4a`，
   时长 m:ss，循环填"是/否"，可循环的要写循环点，响度 −16 LUFS，BPM 是整数，提示词含 "no vocals" 和同一个 BPM。
   音乐没有占位，所以**不检查文件存在**；但如果 assets/audio/music/ 下已经有文件，要求在 S3 表里、ogg 和 m4a 成对、
   被 LICENSES.md 覆盖。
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
SPECS = [ROOT / "docs" / "素材需求" / "S2-UI与图标.md", ROOT / "docs" / "素材需求" / "S3-第一章.md",
         ROOT / "docs" / "素材需求" / "S4-世界会变.md"]
# 有音乐表的需求单（4.12 起 S4 也有；两张单子里同一个文件只登记一次）
MUSIC_SPECS = [SPECS[1], SPECS[2]]
MUSIC_DIR = ASSETS / "audio" / "music"
LICENSES = ASSETS / "LICENSES.md"

ROW_RE = re.compile(r"^\|\s*\d+\s*\|\s*`(gen/[^`]+\.png)`\s*\|\s*(\d+)×(\d+)\s*\|")
MUSIC_ROW_RE = re.compile(r"^\|\s*(M\d+)\s*\|")


def parse_spec(errors: list[str]) -> dict[str, tuple[int, int]]:
    out: dict[str, tuple[int, int]] = {}
    for spec in SPECS:
        if not spec.is_file():
            errors.append(f"缺需求单：{spec}")
            continue
        n = 0
        for line in spec.read_text(encoding="utf-8").splitlines():
            m = ROW_RE.match(line)
            if m:
                n += 1
                if m.group(1) in out:
                    errors.append(f"{spec.name}：{m.group(1)} 和前面的行重复")
                out[m.group(1)] = (int(m.group(2)), int(m.group(3)))
        if n == 0:
            errors.append(f"需求单里没解析到任何图像行：{spec}")
    return out


def check_music(errors: list[str]) -> set[str]:
    """S3 §2、S4 音乐行的格式检查；返回表里登记的音乐文件（相对 assets/）"""
    files: set[str] = set()
    rows = 0
    lines: list[str] = []
    for spec in MUSIC_SPECS:
        if spec.is_file():
            lines += spec.read_text(encoding="utf-8").splitlines()
    for line in lines:
        m = MUSIC_ROW_RE.match(line)
        if not m:
            continue
        rows += 1
        tag = m.group(1)
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        # 列：# | 文件 | 时长 | 循环 | 循环点 | 响度 | BPM | 乐器 | 情绪 | 用途 | 提示词
        if len(cells) != 11:
            errors.append(f"音乐 {tag}：应有 11 列，实际 {len(cells)} 列")
            continue
        _, fcell, dur, loop, loop_pt, lufs, bpm, inst, mood, use, prompt = cells
        paths = re.findall(r"`([^`]+)`", fcell)
        oggs = [x for x in paths if x.endswith(".ogg")]
        m4as = [x for x in paths if x.endswith(".m4a")]
        if len(paths) != 2 or len(oggs) != 1 or len(m4as) != 1 or oggs[0][:-4] != m4as[0][:-4]                 or not oggs[0].startswith("audio/music/"):
            errors.append(f"音乐 {tag}：文件列应为同名的 `audio/music/<名>.ogg` 和 `.m4a`")
        files.update(paths)
        if not re.fullmatch(r"\d+:[0-5]\d", dur):
            errors.append(f"音乐 {tag}：时长 {dur!r} 应写成 m:ss")
        if loop not in ("是", "否"):
            errors.append(f"音乐 {tag}：循环列应为 是/否，实际 {loop!r}")
        if loop == "是" and not loop_pt:
            errors.append(f"音乐 {tag}：可循环但没写循环点")
        if lufs.replace("-", "−") != "−16 LUFS":
            errors.append(f"音乐 {tag}：响度 {lufs!r}，音乐应为 −16 LUFS（设计 22 §5）")
        if not bpm.isdigit():
            errors.append(f"音乐 {tag}：BPM {bpm!r} 应为整数")
        for name, v in (("乐器", inst), ("情绪", mood), ("用途", use)):
            if not v:
                errors.append(f"音乐 {tag}：{name}为空")
        pm = re.fullmatch(r"`([^`]+)`", prompt)
        if not pm:
            errors.append(f"音乐 {tag}：提示词应整格用反引号包住")
        else:
            text = pm.group(1)
            if "no vocals" not in text:
                errors.append(f"音乐 {tag}：提示词缺 \"no vocals\"")
            if bpm.isdigit() and f"{bpm} BPM" not in text:
                errors.append(f"音乐 {tag}：提示词里没有 \"{bpm} BPM\"，和 BPM 列不一致")
    if rows == 0:
        errors.append(f"需求单里没解析到音乐行（编号 M1、M2……）：{[str(p) for p in MUSIC_SPECS]}")
    return files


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
    spec = parse_spec(errors)
    music = check_music(errors)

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
                if rel.startswith("gen/banners/") and img.mode == "RGBA":
                    lo, _ = img.getchannel("A").getextrema()
                    if lo != 255:
                        errors.append(f"{rel}：横幅应全不透明（最小 alpha {lo}）")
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

    # 7（续）：已经放进来的音乐文件
    music_files = sorted(
        p.relative_to(ASSETS).as_posix()
        for p in MUSIC_DIR.rglob("*")
        if p.is_file() and p.suffix != ".meta"
    ) if MUSIC_DIR.is_dir() else []
    for rel in music_files:
        if rel not in music:
            errors.append(f"S3 音乐表里没有的文件：{rel}")
        if rel.endswith(".ogg") and rel[:-4] + ".m4a" not in music_files:
            errors.append(f"{rel} 缺同名 .m4a")
        if rel.endswith(".m4a") and rel[:-4] + ".ogg" not in music_files:
            errors.append(f"{rel} 缺同名 .ogg")
        if not any(fnmatch.fnmatchcase(rel, pat) for pat in pats):
            errors.append(f"LICENSES.md 没有覆盖：{rel}")

    n_png = sum(1 for r in gen_files if r.endswith(".png"))
    print(f"需求单图像 {len(spec)} 个；音乐 {len(music) // 2} 首（文件未交付 {len(music) - len(music_files)} 个，不算错误）；"
          f"assets/gen 下文件 {len(gen_files)} 个（PNG {n_png}）；LICENSES 路径 {len(pats)} 条")
    for e in errors:
        print("错误：" + e)
    print(f"{len(errors)} 个错误")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
