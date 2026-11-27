/**
 * 音效清单（来源：设计/22-美术与音频.md §4.2；设计/01-战斗系统.md §4、§6 的音效描述；任务 1.9、计划修订 #43）。
 *
 * 只放数据，不依赖 Laya 和 WebAudio。core/ 不能 import data/，所以由组装根（Game.ts）把 SFX_LIST 传给 core/Audio 的 AudioSystem。
 * 调用方只认 ID（SfxId），不关心来源：
 * - 第一批（本文件现在的全部条目）：source.kind = "synth"，运行时按参数合成（core/SynthSfx），没有音频文件；
 * - 正式素材到位后：把对应条目的 source 改成 { kind: "file", ogg: "...", m4a: "..." }，调用方代码不变。
 *   每个 ID 对应哪个正式素材文件见 docs/素材需求/S1-音效.md。
 *
 * 字段：group 分组（音量分组）；volume 默认音量 0~1；pitchVar 随机变调幅度（半音，0 = 不变调）；
 * priority 优先级（满 16 个声音时只替换优先级不高于新声音的，默认 0）。
 * 合成参数的含义见 core/SynthSfx 的 SynthLayer：freq/freqEnd 是频率（Hz）及其指数滑音终点，
 * delay/dur/attack/decay/release 单位秒，gain 是本层混合音量。音色未试听，参数需要在 IDE 里听过后再调。
 */
import type { SfxDef } from "../core/Audio";

/** 第一批音效的 ID */
export type SfxId =
    | "bowDraw" | "arrowRelease" | "chargeFull" | "perfectShot"
    | "hit" | "hitCrit" | "hitPierce"
    | "monsterHurt" | "monsterDeath" | "playerHurt"
    | "levelUp" | "coinPickup";

/** 一行清单，id 限定为 SfxId */
export interface SfxEntry extends SfxDef {
    readonly id: SfxId;
}

export const SFX_LIST: readonly SfxEntry[] = [
    // ───────── 射箭 ─────────
    {
        // 拉弓：弓弦绷紧的"吱"声，带通噪声从低往高滑 + 很轻的低频锯齿波（木弓受力）
        id: "bowDraw", group: "sfx", volume: 0.35, pitchVar: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "noise", dur: 0.4, attack: 0.3, decay: 0.2, gain: 0.6, release: 0.08, seed: 11,
                        filter: { type: "bandpass", freq: 500, freqEnd: 1800, q: 4 } },
                    { wave: "sawtooth", freq: 90, freqEnd: 140, dur: 0.4, attack: 0.3, decay: 0.2, gain: 0.15, release: 0.08,
                        filter: { type: "lowpass", freq: 600 } },
                ],
            },
        },
    },
    {
        // 放箭：弓弦"嘣"一声（三角波快速下滑、短衰减）+ 箭离弦的"嗖"（高通噪声，截止频率往下滑）
        id: "arrowRelease", group: "sfx", volume: 0.5, pitchVar: 2,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "triangle", freq: 260, freqEnd: 150, sweep: 0.08, dur: 0.18, attack: 0.002, decay: 0.05, gain: 0.8 },
                    { wave: "noise", dur: 0.22, attack: 0.01, decay: 0.08, gain: 0.5, release: 0.05, seed: 23,
                        filter: { type: "bandpass", freq: 4000, freqEnd: 900, q: 1.2 } },
                ],
            },
        },
    },
    {
        // 满蓄提示（设计 01 §4"清脆音效"）：两个高音正弦叠成的"叮"，五度音程，长一点的尾音
        id: "chargeFull", group: "sfx", volume: 0.5, pitchVar: 0, priority: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "sine", freq: 1760, dur: 0.4, attack: 0.003, decay: 0.12, gain: 0.7, release: 0.1 },
                    { wave: "sine", freq: 2637, dur: 0.3, attack: 0.003, decay: 0.07, gain: 0.35, release: 0.08 },
                ],
            },
        },
    },
    {
        // 完美射击：更亮的放箭，弦声 + 上行两音"叮叮" + 高频气流，让玩家听出"这一箭不一样"
        id: "perfectShot", group: "sfx", volume: 0.6, pitchVar: 0, priority: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "triangle", freq: 300, freqEnd: 160, sweep: 0.06, dur: 0.15, attack: 0.002, decay: 0.04, gain: 0.6 },
                    { wave: "sine", freq: 1319, dur: 0.2, attack: 0.002, decay: 0.08, gain: 0.5, release: 0.05 },
                    { wave: "sine", freq: 1976, delay: 0.06, dur: 0.35, attack: 0.002, decay: 0.12, gain: 0.5, release: 0.1 },
                    { wave: "noise", dur: 0.25, attack: 0.005, decay: 0.08, gain: 0.35, release: 0.05, seed: 37,
                        filter: { type: "highpass", freq: 5000, freqEnd: 2000 } },
                ],
            },
        },
    },
    // ───────── 命中 ─────────
    {
        // 普通命中：短促的"噗"，低通噪声冲击 + 下滑的正弦低音（箭扎进肉的闷响）
        id: "hit", group: "sfx", volume: 0.55, pitchVar: 2,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "noise", dur: 0.1, attack: 0.001, decay: 0.025, gain: 0.7, seed: 41,
                        filter: { type: "lowpass", freq: 3000, freqEnd: 500 } },
                    { wave: "sine", freq: 200, freqEnd: 80, sweep: 0.06, dur: 0.12, attack: 0.001, decay: 0.04, gain: 0.8 },
                ],
            },
        },
    },
    {
        // 暴击命中（设计 01 §6"加清脆的叮声"）：普通命中 + 高音金属"叮"（正弦和三角波泛音）
        id: "hitCrit", group: "sfx", volume: 0.6, pitchVar: 1, priority: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "noise", dur: 0.1, attack: 0.001, decay: 0.025, gain: 0.6, seed: 43,
                        filter: { type: "lowpass", freq: 3500, freqEnd: 600 } },
                    { wave: "sine", freq: 220, freqEnd: 85, sweep: 0.06, dur: 0.12, attack: 0.001, decay: 0.04, gain: 0.7 },
                    { wave: "sine", freq: 2489, dur: 0.3, attack: 0.001, decay: 0.08, gain: 0.5, release: 0.08 },
                    { wave: "triangle", freq: 3729, dur: 0.2, attack: 0.001, decay: 0.04, gain: 0.2, release: 0.05 },
                ],
            },
        },
    },
    {
        // 穿透命中（蓄力箭，设计 01 §6 满蓄"加重低音"）：更重的低音冲击 + 撕裂感的带通噪声往上扫
        id: "hitPierce", group: "sfx", volume: 0.65, pitchVar: 1, priority: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "sine", freq: 130, freqEnd: 45, sweep: 0.15, dur: 0.25, attack: 0.001, decay: 0.08, gain: 0.9 },
                    { wave: "noise", dur: 0.2, attack: 0.002, decay: 0.05, gain: 0.6, release: 0.05, seed: 47,
                        filter: { type: "bandpass", freq: 1200, freqEnd: 4500, q: 1.5 } },
                    { wave: "noise", dur: 0.08, attack: 0.001, decay: 0.02, gain: 0.5, seed: 53,
                        filter: { type: "lowpass", freq: 2000 } },
                ],
            },
        },
    },
    // ───────── 受击、死亡 ─────────
    {
        // 怪物受击：短促的低沉"呃"，低通锯齿波下滑；所有怪物共用，靠随机变调区分（设计 22 §4.2"共用基础音，变调区分"）
        id: "monsterHurt", group: "sfx", volume: 0.4, pitchVar: 3,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "sawtooth", freq: 280, freqEnd: 170, dur: 0.16, attack: 0.005, decay: 0.06, gain: 0.7, release: 0.03,
                        filter: { type: "lowpass", freq: 1400, freqEnd: 700, q: 2 } },
                ],
            },
        },
    },
    {
        // 怪物死亡：长一点的下滑哀鸣（锯齿波 320→60，低通跟着关上）+ 倒地的低频噪声
        id: "monsterDeath", group: "sfx", volume: 0.5, pitchVar: 2, priority: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "sawtooth", freq: 320, freqEnd: 60, dur: 0.55, attack: 0.01, decay: 0.25, gain: 0.6, release: 0.1,
                        filter: { type: "lowpass", freq: 1800, freqEnd: 250, q: 3 } },
                    { wave: "noise", delay: 0.25, dur: 0.3, attack: 0.005, decay: 0.08, gain: 0.5, release: 0.05, seed: 59,
                        filter: { type: "lowpass", freq: 500 } },
                ],
            },
        },
    },
    {
        // 玩家受击：沉闷的方波"咚"（低通，下滑）+ 中频噪声冲击，和怪物受击的锯齿波音色区分开；优先级 2，只会被同级或更高优先级的声音替换
        id: "playerHurt", group: "sfx", volume: 0.6, pitchVar: 1, priority: 2,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "square", freq: 170, freqEnd: 85, sweep: 0.12, dur: 0.22, attack: 0.002, decay: 0.07, gain: 0.6, release: 0.04,
                        filter: { type: "lowpass", freq: 900 } },
                    { wave: "noise", dur: 0.12, attack: 0.001, decay: 0.03, gain: 0.6, seed: 61,
                        filter: { type: "bandpass", freq: 1500, q: 0.8 } },
                ],
            },
        },
    },
    // ───────── 成长、拾取 ─────────
    {
        // 升级：三角波上行琶音 C5-E5-G5-C6，最后一个音延长，叠一层高八度正弦增加亮度
        id: "levelUp", group: "sfx", volume: 0.55, pitchVar: 0, priority: 2,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "triangle", freq: 523, dur: 0.2, attack: 0.005, decay: 0.12, sustain: 0.3, gain: 0.6, release: 0.06 },
                    { wave: "triangle", freq: 659, delay: 0.09, dur: 0.2, attack: 0.005, decay: 0.12, sustain: 0.3, gain: 0.6, release: 0.06 },
                    { wave: "triangle", freq: 784, delay: 0.18, dur: 0.2, attack: 0.005, decay: 0.12, sustain: 0.3, gain: 0.6, release: 0.06 },
                    { wave: "triangle", freq: 1047, delay: 0.27, dur: 0.6, attack: 0.005, decay: 0.3, sustain: 0.2, gain: 0.7, release: 0.25 },
                    { wave: "sine", freq: 2093, delay: 0.27, dur: 0.5, attack: 0.005, decay: 0.15, gain: 0.25, release: 0.2 },
                ],
            },
        },
    },
    {
        // 拾取金币：经典两音"叮-叮"（正弦 B6→E7），很短；连续拾取时靠去重和变调避免机械感
        id: "coinPickup", group: "sfx", volume: 0.4, pitchVar: 1,
        source: {
            kind: "synth", params: {
                layers: [
                    { wave: "sine", freq: 1976, dur: 0.08, attack: 0.002, decay: 0.04, gain: 0.6, release: 0.02 },
                    { wave: "sine", freq: 2637, delay: 0.06, dur: 0.22, attack: 0.002, decay: 0.07, gain: 0.6, release: 0.06 },
                    { wave: "square", freq: 2637, delay: 0.06, dur: 0.1, attack: 0.002, decay: 0.03, gain: 0.08,
                        filter: { type: "lowpass", freq: 6000 } },
                ],
            },
        },
    },
];
