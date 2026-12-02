"""合成音效导出成 MP3（给没有 WebAudio 的环境用：LayaNative 打的 Android APK）。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/sfx_mp3.py

依赖：lameenc（同 music_placeholder.py），Node + tools/ 下的 tsx（npm install 过）。

流程：先运行 tools/gen/sfx_pcm.ts，按 src/data/Audio.ts 的 SFX_LIST 用运行时同一个合成函数渲染 PCM，
再编码成 assets/resources/audio/sfx/<音效 ID>.mp3（单声道、44.1 kHz、128 kbps CBR）。
合成参数改了以后要重新运行，否则 APK 里的音效和浏览器里的不一致。浏览器、小游戏（有 WebAudio）照旧运行时合成，不读这些文件。

MP3 编码器会在开头补约 1105 个采样（约 25 毫秒）的空白，命中音会晚这么一点，可以接受。
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

import lameenc

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / "tools"
PCM_DIR = TOOLS / "gen" / "out" / "sfx_pcm"
OUT = ROOT / "assets" / "resources" / "audio" / "sfx"
SR = 44100  # 和 sfx_pcm.ts 的 SFX_EXPORT_RATE 一致


def render_pcm() -> None:
    if PCM_DIR.exists():
        shutil.rmtree(PCM_DIR)
    npx = "npx.cmd" if sys.platform == "win32" else "npx"
    subprocess.run([npx, "tsx", "gen/sfx_pcm.ts"], cwd=TOOLS, check=True)


def encode(pcm: bytes) -> bytes:
    enc = lameenc.Encoder()
    enc.set_bit_rate(128)
    enc.set_in_sample_rate(SR)
    enc.set_channels(1)
    enc.set_quality(2)
    return bytes(enc.encode(pcm) + enc.flush())


def main() -> None:
    render_pcm()
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    files = sorted(PCM_DIR.glob("*.pcm"))
    for f in files:
        data = encode(f.read_bytes())
        (OUT / f"{f.stem}.mp3").write_bytes(data)
        total += len(data)
    print(f"导出 {len(files)} 个音效 MP3 到 {OUT}，共 {total // 1024} KB")


if __name__ == "__main__":
    main()
