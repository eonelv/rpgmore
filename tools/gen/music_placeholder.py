"""音乐占位：程序合成 S4 需求单 M1–M5 的 5 首、S5 需求单 M1–M4 的 4 首（任务 5.19）循环曲，输出 MP3。

用法（在任意目录都可以）：
    C:/Python312/python tools/gen/music_placeholder.py            # 全部 9 首
    C:/Python312/python tools/gen/music_placeholder.py bgm_home   # 只出一首

依赖：numpy、lameenc（pip install numpy lameenc）。不需要 ffmpeg。

输出：assets/resources/audio/music/<名>.mp3（立体声，44.1 kHz，192 kbps CBR），和 src/data/Audio.ts 的 MUSIC_LIST 一一对应。

这些是占位，不是最终音乐：加法合成的拨弦、笛子、胡琴、唢呐和鼓，五声音阶随机旋律（固定种子）。
配器、BPM、情绪按 docs/素材需求/S4-世界会变.md §8 的 M1–M5 和 S5-素材S5.md §3 的 M1–M4（S5 加了编钟音色 bell）。正式音乐覆盖同名文件以后不要再运行本脚本。

无缝循环：每首是整小节，音符超出结尾的尾音加回开头，混响用循环卷积，所以 PCM 首尾相接没有缝。
MP3 编码器会在开头补几十毫秒的空白，循环时可能听到一个很小的缝（S3 §6 第 6 条）。

确定性：随机数都用固定种子，同样的 numpy、lameenc 版本得到同样的字节。
"""
from __future__ import annotations

import sys
from pathlib import Path

import lameenc
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets" / "resources" / "audio" / "music"
SR = 44100
TAIL = 4.0  # 每个音最长的尾音（秒），超出结尾的部分加回开头


def mtof(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


# ───────────────────────── 音色 ─────────────────────────

def _t(dur: float) -> np.ndarray:
    return np.arange(int(dur * SR)) / SR


def pluck(freq: float, dur: float, bright: float = 1.0, decay: float = 1.0) -> np.ndarray:
    """古筝、琵琶、阮：泛音按 1/n 递减，高泛音衰减更快"""
    length = min(TAIL, max(dur, 0.25) + 1.2 * decay)
    t = _t(length)
    y = np.zeros_like(t)
    for n in range(1, 9):
        f = freq * n * (1 + 0.0004 * n * n)  # 弦的轻微非谐性
        if f > SR / 2.2:
            break
        amp = bright ** (n - 1) / n
        y += amp * np.sin(2 * np.pi * f * t + n) * np.exp(-t * (1.6 + 1.2 * n) / decay)
    att = np.minimum(1, t / 0.003)
    return y * att


def flute(freq: float, dur: float, rng: np.random.Generator, breath: float = 0.12) -> np.ndarray:
    """笛子：近似正弦 + 少量二、三次泛音，延迟颤音，气声噪音"""
    rel = 0.09
    t = _t(dur + rel)
    vib = 1 + 0.005 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - 0.25) / 0.3, 0, 1)
    ph = 2 * np.pi * np.cumsum(freq * vib) / SR
    y = np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    noise = rng.standard_normal(len(t))
    noise = noise - np.convolve(noise, np.ones(6) / 6, "same")  # 去掉低频，留"嘶"声
    y += breath * noise * (0.4 + 0.6 * np.exp(-t / 0.08))
    env = np.minimum(1, t / 0.045) * np.clip((dur + rel - t) / rel, 0, 1)
    return y * env * 0.55


def bowed(freq: float, dur: float, nasal: bool = False) -> np.ndarray:
    """二胡（nasal=False）、唢呐（nasal=True）：锯齿类泛音 + 颤音，慢起音"""
    rel = 0.12 if not nasal else 0.06
    t = _t(dur + rel)
    depth = 0.007 if not nasal else 0.004
    vib = 1 + depth * np.sin(2 * np.pi * 5.8 * t) * np.clip((t - 0.15) / 0.3, 0, 1)
    ph = 2 * np.pi * np.cumsum(freq * vib) / SR
    y = np.zeros_like(t)
    harm = 10 if nasal else 7
    for n in range(1, harm + 1):
        if freq * n > SR / 2.2:
            break
        amp = 1 / n if not nasal else (1 / n ** 0.6) * (1.6 if n in (3, 4, 5) else 1)
        y += amp * np.sin(n * ph)
    att = 0.09 if not nasal else 0.02
    env = np.minimum(1, t / att) * np.clip((dur + rel - t) / rel, 0, 1)
    return y * env * (0.28 if not nasal else 0.22)


def pad(freq: float, dur: float) -> np.ndarray:
    """弦乐铺底：三条微失谐的柔和锯齿，慢起音慢收尾"""
    rel = 1.0
    t = _t(dur + rel)
    y = np.zeros_like(t)
    for det in (-0.004, 0.0, 0.0045):
        for n in range(1, 6):
            y += np.sin(2 * np.pi * freq * (1 + det) * n * t + det * 1000 * n) / (n * n)
    env = np.minimum(1, t / 0.8) * np.clip((dur + rel - t) / rel, 0, 1)
    return y * env * 0.12


def drum(kind: str, rng: np.random.Generator) -> np.ndarray:
    """打击乐：hand 手鼓、tang 堂鼓、big 大鼓、small 小鼓、block 木鱼、cym 铙钹"""
    if kind == "cym":
        t = _t(1.6)
        n = rng.standard_normal(len(t))
        n = n - np.convolve(n, np.ones(3) / 3, "same")
        return n * np.exp(-t / 0.45) * 0.25
    if kind == "block":
        t = _t(0.12)
        return (np.sin(2 * np.pi * 1250 * t) + 0.4 * np.sin(2 * np.pi * 2900 * t)) * np.exp(-t / 0.022) * 0.5
    if kind == "small":
        t = _t(0.25)
        body = np.sin(2 * np.pi * (330 + 120 * np.exp(-t / 0.01)) * t) * np.exp(-t / 0.06)
        snap = rng.standard_normal(len(t)) * np.exp(-t / 0.025) * 0.5
        return (body + snap) * 0.5
    f0, f1, dec, length = {"hand": (230, 150, 0.12, 0.5), "tang": (150, 95, 0.22, 0.9), "big": (85, 50, 0.45, 1.6)}[kind]
    t = _t(length)
    f = f1 + (f0 - f1) * np.exp(-t / 0.04)
    ph = 2 * np.pi * np.cumsum(f) / SR
    hit = rng.standard_normal(len(t)) * np.exp(-t / 0.008) * 0.3
    return (np.sin(ph) * np.exp(-t / dec) + hit) * 0.9


# ───────────────────────── 编曲工具 ─────────────────────────

class Track:
    """一首曲子的若干声部，每个声部单声道 + 声像"""

    def __init__(self, bpm: float, bars: int, seed: int):
        self.bpm = bpm
        self.beat = 60.0 / bpm
        self.bars = bars
        self.length = int(round(bars * 4 * self.beat * SR))
        self.rng = np.random.default_rng(seed)
        self.parts: dict[str, list] = {}

    def add(self, part: str, pan: float, beat_pos: float, sig: np.ndarray, gain: float = 1.0) -> None:
        if part not in self.parts:
            self.parts[part] = [np.zeros(self.length + int(TAIL * SR) + SR), pan]
        buf = self.parts[part][0]
        # 轻微人性化：起点随机偏 ±6 毫秒
        i = int(round(beat_pos * self.beat * SR + self.rng.uniform(-0.006, 0.006) * SR))
        i = max(i, 0)
        n = min(len(sig), len(buf) - i)
        buf[i:i + n] += sig[:n] * gain

    def render(self, wet: float = 0.12) -> np.ndarray:
        L = self.length
        out = np.zeros((L, 2))
        for buf, pan in self.parts.values():
            mono = buf[:L].copy()
            extra = buf[L:]
            for k in range(0, len(extra), L):  # 尾音加回开头
                seg = extra[k:k + L]
                mono[:len(seg)] += seg
            a = (pan + 1) * np.pi / 4  # 等功率声像
            out[:, 0] += mono * np.cos(a)
            out[:, 1] += mono * np.sin(a)
        if wet > 0:
            out = out + wet * reverb(out, self.rng)
        return out

    @property
    def total_beats(self) -> int:
        return self.bars * 4


def reverb(x: np.ndarray, rng: np.random.Generator, sec: float = 1.1) -> np.ndarray:
    """短房间混响：衰减噪音冲激响应，循环卷积（首尾相接）"""
    L = len(x)
    n = int(sec * SR)
    t = np.arange(n) / SR
    out = np.zeros_like(x)
    for ch in range(2):
        ir = np.zeros(L)
        ir[:n] = rng.standard_normal(n) * np.exp(-t / (sec / 6.9))
        ir[:int(0.012 * SR)] = 0  # 预延迟
        ir /= np.sqrt(np.sum(ir ** 2))
        out[:, ch] = np.fft.irfft(np.fft.rfft(x[:, ch]) * np.fft.rfft(ir), L)
    return out


def scale_notes(root: int, mode: list[int], lo: int, hi: int) -> list[int]:
    """root 为主音的五声音阶，取 [lo, hi] 范围内的 MIDI 音"""
    return [m for m in range(lo, hi + 1) if (m - root) % 12 in mode]


RHYTHMS = [  # 每小节 4 拍的节奏型（拍数）
    [1, 1, 1, 1], [1.5, 0.5, 1, 1], [0.5, 0.5, 1, 2], [1, 0.5, 0.5, 2], [2, 1, 1],
    [0.5, 0.5, 0.5, 0.5, 1, 1], [1, 1, 2], [1.5, 0.5, 2], [0.75, 0.25, 1, 1, 1],
]
CADENCE = [[1, 1, 2], [2, 2], [1.5, 0.5, 2], [4]]


def phrase(rng: np.random.Generator, notes: list[int], chord_roots: list[int], start_idx: int,
           end_tone: int, density: float = 1.0) -> list[tuple[float, float, int]]:
    """4 小节乐句：[(拍, 时值, MIDI)]。随机游走，小节第一拍落在和弦音上，句末落 end_tone"""
    out = []
    idx = start_idx
    for bar in range(4):
        pool = CADENCE if bar == 3 else RHYTHMS
        if density < 1:
            pool = [r for r in pool if len(r) <= 4] or pool
        rhythm = pool[rng.integers(len(pool))]
        pos = 0.0
        for j, d in enumerate(rhythm):
            if bar == 3 and j == len(rhythm) - 1:
                idx = min(range(len(notes)), key=lambda k: abs(notes[k] - end_tone) + (0 if notes[k] % 12 == end_tone % 12 else 99))
            elif j == 0:
                root = chord_roots[bar] % 12
                cands = [k for k in range(len(notes)) if (notes[k] - root) % 12 in (0, 7, 4, 3) and abs(k - idx) <= 3]
                if cands:
                    idx = cands[rng.integers(len(cands))]
            else:
                step = rng.choice([-2, -1, -1, 0, 1, 1, 2, 3, -3], p=[.1, .22, .1, .06, .22, .1, .1, .05, .05])
                idx = int(np.clip(idx + step, 0, len(notes) - 1))
            out.append((bar * 4 + pos, d, notes[idx]))
            pos += d
    return out


def place(track: Track, notes: list[tuple[float, float, int]], at: float, fn, part: str, pan: float,
          gain: float = 1.0, transpose: int = 0) -> None:
    for pos, d, m in notes:
        track.add(part, pan, at + pos, fn(mtof(m + transpose), d * track.beat), gain)


def progression_bass(track: Track, roots: list[int], at_bar: int, part: str, pan: float, gain: float,
                     pattern: str = "root5", decay: float = 1.4) -> None:
    """每小节一个和弦根音：root5 = 根-五，whole = 全音符"""
    for b, r in enumerate(roots):
        pos = (at_bar + b) * 4
        if pattern == "whole":
            track.add(part, pan, pos, pluck(mtof(r), 4 * track.beat, 0.45, decay * 1.5), gain)
        else:
            track.add(part, pan, pos, pluck(mtof(r), 2 * track.beat, 0.45, decay), gain)
            track.add(part, pan, pos + 2, pluck(mtof(r + 7), 2 * track.beat, 0.45, decay), gain * 0.8)


def arpeggio(track: Track, roots: list[int], at_bar: int, notes: list[int], part: str, pan: float, gain: float,
             step: float = 0.5, bright: float = 0.85, decay: float = 0.9) -> None:
    """拨弦分解：每小节在根音上方取五声音阶里的音来回拨"""
    for b, r in enumerate(roots):
        tones = [m for m in notes if m >= r + 12][:5]
        seq = tones[:4] + tones[1:3][::-1] + tones[:2]
        k = 0
        pos = 0.0
        while pos < 4 - 1e-6:
            m = seq[k % len(seq)]
            acc = 1.0 if abs(pos % 1) < 1e-6 else 0.7
            track.add(part, pan, (at_bar + b) * 4 + pos, pluck(mtof(m), step * track.beat * 2, bright, decay), gain * acc)
            pos += step
            k += 1


def master(x: np.ndarray, rms_db: float = -17.0, peak_db: float = -1.0) -> np.ndarray:
    """按 RMS 拉到目标响度，再压住峰值（软限幅），近似 −16 LUFS / −1 dBTP"""
    x = x - x.mean(axis=0)
    rms = np.sqrt(np.mean(x ** 2))
    x = x * (10 ** (rms_db / 20) / max(rms, 1e-9))
    lim = 10 ** (peak_db / 20)
    over = np.abs(x) > lim * 0.7
    k = lim * 0.7
    x[over] = np.sign(x[over]) * (k + (lim - k) * np.tanh((np.abs(x[over]) - k) / (lim - k)))
    return x


def write_mp3(name: str, x: np.ndarray) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2")
    enc = lameenc.Encoder()
    enc.set_bit_rate(192)
    enc.set_in_sample_rate(SR)
    enc.set_channels(2)
    enc.set_quality(2)
    data = enc.encode(pcm.tobytes()) + enc.flush()
    p = OUT / f"{name}.mp3"
    p.write_bytes(data)
    return p


# ───────────────────────── 五首曲子 ─────────────────────────

GONG = [0, 2, 4, 7, 9]   # 宫调式（大调五声）
YU = [0, 3, 5, 7, 10]    # 羽调式（小调五声）


def m1_changfeng() -> np.ndarray:
    """M1 长风原：108 BPM，笛子主奏，古筝拨弦，轻手鼓；轻快明亮"""
    tr = Track(108, 48, seed=101)
    root = 62  # D 宫
    mel = scale_notes(root, GONG, 69, 93)
    acc = scale_notes(root, GONG, 50, 86)
    progs = {"A": [62, 59, 67, 69], "B": [67, 69, 64, 62], "C": [59, 67, 62, 69]}
    form = ["A", "A", "B", "A", "C", "B", "A", "A", "B", "C", "A", "B"]  # 12 句 × 4 小节
    phrases = {}
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        key = (sec, i % 2)
        if key not in phrases:
            phrases[key] = phrase(tr.rng, mel, roots, 6 + (i % 3), 74 if sec != "B" else 81)
        lead_on = not (i in (0, 6))  # 有两句只有伴奏，给耳朵喘口气
        if lead_on:
            place(tr, phrases[key], bar * 4, lambda f, d: flute(f, d, tr.rng), "dizi", 0.1, 0.9)
        arpeggio(tr, roots, bar, acc, "guzheng", -0.35, 0.32, step=0.5, bright=0.9)
        progression_bass(tr, [r - 24 for r in roots], bar, "bass", 0.0, 0.45)
        for b in range(4):
            pos = (bar + b) * 4
            for beat, kind, g in ((0, "hand", 0.5), (1.5, "hand", 0.3), (2, "hand", 0.42), (3, "hand", 0.3), (3.5, "hand", 0.22)):
                tr.add("drum", 0.25, pos + beat, drum(kind, tr.rng), g)
    return master(tr.render(0.1))


def m2_chifeng() -> np.ndarray:
    """M2 赤枫丘：92 BPM，琵琶主奏，二胡副旋律，木鱼；温暖悠闲带寂寥"""
    tr = Track(92, 44, seed=202)
    root = 64  # E 羽
    mel = scale_notes(root, YU, 64, 88)
    sub = scale_notes(root, YU, 55, 79)
    acc = scale_notes(root, YU, 45, 81)
    progs = {"A": [64, 60, 67, 62], "B": [57, 60, 62, 64], "C": [67, 62, 57, 64]}
    form = ["A", "A", "B", "C", "A", "B", "A", "C", "B", "B", "A"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        lead = phrase(tr.rng, mel, roots, 5, 64 if sec != "B" else 71)
        place(tr, lead, bar * 4, lambda f, d: pluck(f, d, 0.8, 1.1), "pipa", 0.15, 0.6)
        # 琵琶长音轮指：时值 ≥ 2 拍的音补几下轻轮
        for pos, d, m in lead:
            if d >= 2:
                k = 0.25
                while k < d - 0.25:
                    tr.add("pipa", 0.15, bar * 4 + pos + k, pluck(mtof(m), 0.3, 0.8, 0.5), 0.22)
                    k += 0.25
        if i % 2 == 1:
            counter = phrase(tr.rng, sub, roots, 6, 59, density=0.5)
            place(tr, [(p, d * 1.0, m) for p, d, m in counter if d >= 1], bar * 4, bowed, "erhu", -0.3, 0.8)
        arpeggio(tr, roots, bar, acc, "ruan", -0.15, 0.24, step=1.0, bright=0.6, decay=1.3)
        progression_bass(tr, [r - 24 for r in roots], bar, "bass", 0.0, 0.5, decay=1.6)
        for b in range(4):
            pos = (bar + b) * 4
            for beat, g in ((0, 0.4), (1, 0.25), (2, 0.35), (3, 0.25)):
                tr.add("block", 0.4, pos + beat, drum("block", tr.rng), g)
    return master(tr.render(0.12))


def m3_combat_layer() -> np.ndarray:
    """M3 战斗层：120 BPM，只用无固定音高的打击乐（堂鼓、小鼓、铙钹）；紧张推进"""
    tr = Track(120, 30, seed=303)
    pats = [
        # (拍, 种类, 音量)
        [(0, "tang", .8), (1, "small", .4), (1.5, "tang", .5), (2, "tang", .7), (3, "small", .45), (3.5, "small", .3), (3.75, "small", .3)],
        [(0, "tang", .8), (0.5, "tang", .45), (1, "small", .4), (2, "tang", .7), (2.5, "small", .3), (3, "small", .45), (3.5, "tang", .55)],
    ]
    for bar in range(tr.bars):
        p = pats[bar % 2]
        if bar % 8 == 7:  # 每 8 小节一个过门
            p = [(k * 0.25, "small", 0.25 + 0.03 * k) for k in range(16)] + [(0, "tang", .8)]
        for beat, kind, g in p:
            tr.add(kind, -0.2 if kind == "tang" else 0.25, bar * 4 + beat, drum(kind, tr.rng), g)
        for k in range(8):  # 八分音符细碎小鼓
            tr.add("ghost", 0.4, bar * 4 + k * 0.5, drum("small", tr.rng), 0.1)
        if bar % 4 == 0:
            tr.add("cym", 0.0, bar * 4, drum("cym", tr.rng), 0.5)
    return master(tr.render(0.08), rms_db=-18.0)


def m4_boss_region() -> np.ndarray:
    """M4 区域首领战：140 BPM，大鼓、琵琶轮指、弦乐急奏、唢呐短句；激烈压迫"""
    tr = Track(140, 48, seed=404)
    root = 62  # D 羽
    mel = scale_notes(root, YU, 70, 89)
    progs = {"A": [62, 62, 60, 57], "B": [55, 57, 60, 62], "C": [58, 60, 57, 62]}
    form = ["A", "A", "B", "C", "A", "B", "C", "A", "B", "A", "C", "B"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        for b, r in enumerate(roots):
            pos = (bar + b) * 4
            # 弦乐急奏：十六分音符根音 + 五度
            for k in range(16):
                m = r - 12 + (7 if k % 4 == 2 else 0)
                tr.add("strings", -0.3, pos + k * 0.25, bowed(mtof(m), 0.2), 0.55 if k % 4 == 0 else 0.35)
            # 琵琶轮指：三十二分音符的高音震音
            tone = scale_notes(root, YU, r + 12, r + 24)[1 if b % 2 else 2]
            for k in range(32):
                tr.add("pipa", 0.3, pos + k * 0.125, pluck(mtof(tone), 0.15, 0.85, 0.35), 0.16)
            tr.add("bass", 0.0, pos, pluck(mtof(r - 24), 2 * tr.beat, 0.5, 1.2), 0.6)
            tr.add("bass", 0.0, pos + 2, pluck(mtof(r - 24), 2 * tr.beat, 0.5, 1.2), 0.5)
            # 大鼓
            for beat, kind, g in ((0, "big", .9), (1, "tang", .5), (1.5, "big", .6), (2, "big", .85), (3, "tang", .5), (3.5, "tang", .45)):
                tr.add(kind, -0.1, pos + beat, drum(kind, tr.rng), g)
            if b == 0 and i % 4 == 0:
                tr.add("cym", 0.1, pos, drum("cym", tr.rng), 0.55)
        if i % 2 == 1:  # 唢呐短句：后两小节
            line = phrase(tr.rng, mel, roots, 4, 74)
            line = [(p, d, m) for p, d, m in line if p >= 8]
            place(tr, line, bar * 4, lambda f, d: bowed(f, d, nasal=True), "suona", 0.05, 0.75)
    return master(tr.render(0.1))


def m5_home() -> np.ndarray:
    """M5 家园：80 BPM，古筝主奏，竹笛轻和，低音阮，后半段加轻弦乐；温馨安定"""
    tr = Track(80, 40, seed=505)
    root = 65  # F 宫
    mel = scale_notes(root, GONG, 65, 89)
    hi = scale_notes(root, GONG, 72, 96)
    acc = scale_notes(root, GONG, 53, 84)
    progs = {"A": [65, 62, 70, 72], "B": [70, 72, 69, 65], "C": [62, 70, 65, 72]}
    form = ["A", "B", "A", "C", "A", "B", "C", "A", "B", "A"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        lead = phrase(tr.rng, mel, roots, 6, 65 if sec != "B" else 72, density=0.5)
        place(tr, lead, bar * 4, lambda f, d: pluck(f, d, 0.9, 1.6), "guzheng", -0.1, 0.65)
        if i % 2 == 1:
            harm = phrase(tr.rng, hi, roots, 4, 77, density=0.5)
            place(tr, [(p, d, m) for p, d, m in harm if d >= 1], bar * 4,
                  lambda f, d: flute(f, d, tr.rng, breath=0.08), "dizi", 0.35, 0.5)
        arpeggio(tr, roots, bar, acc, "zheng_acc", -0.4, 0.18, step=1.0, bright=0.8, decay=1.6)
        progression_bass(tr, [r - 24 for r in roots], bar, "ruan", 0.05, 0.5, pattern="whole")
        if i >= len(form) // 2:  # 后半段加弦乐铺底
            for b, r in enumerate(roots):
                for m in (r - 12, r - 5, r):
                    tr.add("pad", 0.0, (bar + b) * 4, pad(mtof(m), 4 * tr.beat), 0.8)
    return master(tr.render(0.14))


# ───────────────────────── S5 第二批区域曲（任务 5.19，docs/素材需求/S5-素材S5.md §3 M1–M4） ─────────────────────────
# 只新增函数，上面 5 首的参数和种子不变（重跑输出逐字节相同）。
# 新乐器用现有音色近似：古琴 = 低亮度长衰减的 pluck；箫、埙 = 气声更重的 flute（埙再降八度）；
# 编钟用下面的 bell（非谐泛音的金属钟声）。

def bell(freq: float, dur: float) -> np.ndarray:
    """编钟：非谐泛音（钟的 1、2.76、5.4、8.93 倍），长衰减，高泛音衰减更快"""
    length = min(TAIL, max(dur, 0.5) + 2.5)
    t = _t(length)
    y = np.zeros_like(t)
    for ratio, amp, dec in ((1.0, 1.0, 1.6), (2.76, 0.5, 0.9), (5.4, 0.25, 0.45), (8.93, 0.12, 0.25)):
        f = freq * ratio
        if f > SR / 2.2:
            break
        y += amp * np.sin(2 * np.pi * f * t) * np.exp(-t / dec)
    return y * np.minimum(1, t / 0.002) * 0.4


def s5m1_mingyue() -> np.ndarray:
    """S5 M1 明月湖：72 BPM，古琴主奏，箫轻和，古筝泛音；空灵宁静"""
    tr = Track(72, 36, seed=611)
    root = 67  # G 宫
    mel = scale_notes(root, GONG, 55, 79)      # 古琴在中低音区
    hi = scale_notes(root, GONG, 74, 98)
    progs = {"A": [67, 64, 60, 62], "B": [60, 62, 64, 67], "C": [64, 60, 62, 67]}
    form = ["A", "B", "A", "C", "B", "A", "C", "A", "B"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        lead = phrase(tr.rng, mel, roots, 5, 67 if sec != "B" else 62, density=0.5)
        place(tr, lead, bar * 4, lambda f, d: pluck(f, d, 0.6, 2.2), "guqin", -0.1, 0.8)
        if i % 2 == 1:
            line = phrase(tr.rng, hi, roots, 3, 79, density=0.5)
            place(tr, [(p, d, m) for p, d, m in line if d >= 1], bar * 4,
                  lambda f, d: flute(f, d, tr.rng, breath=0.2), "xiao", 0.3, 0.4, transpose=-12)
        for b, r in enumerate(roots):  # 水滴般的高音泛音：每小节两下
            pos = (bar + b) * 4
            tones = [m for m in hi if (m - r) % 12 in (0, 7)]
            for k, beat in enumerate((1.5, 3.0)):
                tr.add("harm", 0.45 if k else -0.45, pos + beat, pluck(mtof(tones[(i + b + k) % len(tones)]), 0.3, 0.3, 1.4), 0.18)
        progression_bass(tr, [r - 24 for r in roots], bar, "bass", 0.0, 0.35, pattern="whole")
    return master(tr.render(0.12))


def s5m2_miwu() -> np.ndarray:
    """S5 M2 迷雾林：84 BPM，埙主奏，低音阮持续音，零星木鱼；神秘幽深"""
    tr = Track(84, 40, seed=622)
    root = 57  # A 羽
    mel = scale_notes(root, YU, 69, 88)        # 写在高八度，演奏降八度（埙）
    progs = {"A": [57, 57, 55, 52], "B": [53, 55, 57, 57], "C": [52, 53, 55, 57]}
    form = ["A", "A", "B", "C", "A", "B", "C", "B", "A", "A"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        if i not in (0, 5):  # 两句只有持续音，留出雾气感
            lead = phrase(tr.rng, mel, roots, 4, 69 if sec != "B" else 64, density=0.5)
            place(tr, lead, bar * 4, lambda f, d: flute(f, d, tr.rng, breath=0.28), "xun", 0.05, 0.85, transpose=-12)
        for b, r in enumerate(roots):
            pos = (bar + b) * 4
            tr.add("drone", -0.2, pos, pluck(mtof(r - 12), 4 * tr.beat, 0.4, 2.0), 0.4)
            tr.add("drone5", 0.2, pos + 2, pluck(mtof(r - 5), 2 * tr.beat, 0.35, 1.5), 0.2)
            for k, (beat, g) in enumerate(((0.0, 0.3), (2.5, 0.2))):
                if (bar + b + k) % 3 != 2:  # 零星：跳掉一部分
                    tr.add("block", 0.35, pos + beat, drum("block", tr.rng), g)
    return master(tr.render(0.14))


def s5m3_qixia() -> np.ndarray:
    """S5 M3 栖霞谷：76 BPM，箫主奏，古筝拨弦，远处风铃；悠远祥和"""
    tr = Track(76, 38, seed=633)
    root = 65  # F 宫
    mel = scale_notes(root, GONG, 72, 93)      # 箫：写高八度，演奏降八度
    acc = scale_notes(root, GONG, 53, 84)
    chime = scale_notes(root, GONG, 89, 101)
    progs = {"A": [65, 62, 70, 72], "B": [70, 72, 65, 69], "C": [62, 70, 72, 65]}
    form = ["A", "B", "A", "C", "B", "C", "A", "B", "A"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        lead = phrase(tr.rng, mel, roots, 5, 77 if sec != "B" else 72, density=0.5)
        place(tr, lead, bar * 4, lambda f, d: flute(f, d, tr.rng, breath=0.18), "xiao", 0.1, 0.85, transpose=-12)
        arpeggio(tr, roots, bar, acc, "guzheng", -0.35, 0.22, step=1.0, bright=0.85, decay=1.4)
        progression_bass(tr, [r - 24 for r in roots], bar, "bass", 0.0, 0.35, pattern="whole")
        for b in range(4):  # 远处风铃：每两小节两三下高音
            if (bar + b) % 2 == 0:
                pos = (bar + b) * 4
                for k in range(3):
                    tr.add("chime", 0.5 - 0.3 * k, pos + 0.5 + k * 0.75, bell(mtof(chime[(i + b + k) % len(chime)]), 0.3), 0.08)
    return master(tr.render(0.13))


def s5m4_canglong() -> np.ndarray:
    """S5 M4 苍龙岭：88 BPM，编钟主奏，低音弦乐，大鼓轻衬；雄浑肃穆"""
    tr = Track(88, 44, seed=644)
    root = 62  # D 宫（编钟主奏用宫调，雄浑）
    mel = scale_notes(root, GONG, 62, 86)
    progs = {"A": [62, 57, 55, 62], "B": [55, 57, 59, 62], "C": [59, 55, 57, 62]}
    form = ["A", "A", "B", "C", "A", "B", "A", "C", "B", "C", "A"]
    for i, sec in enumerate(form):
        bar = i * 4
        roots = progs[sec]
        lead = phrase(tr.rng, mel, roots, 5, 74 if sec != "B" else 69, density=0.5)
        place(tr, lead, bar * 4, bell, "bianzhong", 0.0, 0.7)
        for b, r in enumerate(roots):
            pos = (bar + b) * 4
            for m in (r - 24, r - 17, r - 12):  # 低音弦乐铺底
                tr.add("lowstr", -0.25, pos, pad(mtof(m), 4 * tr.beat), 1.0)
            tr.add("drum", 0.15, pos, drum("big", tr.rng), 0.55)
            if b % 2 == 1:
                tr.add("drum", 0.15, pos + 2.5, drum("big", tr.rng), 0.35)
        if i % 4 == 0:
            tr.add("cym", 0.1, bar * 4, drum("cym", tr.rng), 0.25)
    return master(tr.render(0.12))


TRACKS = {
    "bgm_changfeng": m1_changfeng,
    "bgm_chifeng": m2_chifeng,
    "bgm_combat_layer": m3_combat_layer,
    "bgm_boss_region": m4_boss_region,
    "bgm_home": m5_home,
    # S5（任务 5.19）
    "bgm_mingyue": s5m1_mingyue,
    "bgm_miwu": s5m2_miwu,
    "bgm_qixia": s5m3_qixia,
    "bgm_canglong": s5m4_canglong,
}


def main(argv: list[str]) -> int:
    names = argv or list(TRACKS)
    for n in names:
        if n not in TRACKS:
            print(f"未知曲目 {n}，可选：{', '.join(TRACKS)}")
            return 1
    for n in names:
        x = TRACKS[n]()
        p = write_mp3(n, x)
        peak = 20 * np.log10(np.max(np.abs(x)))
        rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)))
        print(f"{p.relative_to(ROOT).as_posix()}：{len(x) / SR:.1f} 秒，RMS {rms:.1f} dB，峰值 {peak:.1f} dB，{p.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
