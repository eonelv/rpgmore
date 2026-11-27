/**
 * 运行时合成音效（任务 1.9，计划修订 #43）：本机没有音频文件和生成工具，第一批音效按 data/Audio 里的参数现场合成。
 *
 * 做法：用纯 JS 把参数渲染成单声道采样（Float32Array），再拷进一个 AudioBuffer 缓存起来，之后每次播放只建一个
 * AudioBufferSourceNode。没有用 OscillatorNode 实时连图，原因：
 * - 每次播放要建好几个振荡器、滤波器、增益节点并安排包络，同时 16 个声音时节点数量和调度开销都更大；
 * - 渲染函数不碰 WebAudio，可以在 Node 里测试（tools/test/audio.test.ts）；
 * - 以后换成文件时，Audio 层拿到的同样是 AudioBuffer，调用方完全不变。
 *
 * 一个音效 = 若干"层"（SynthLayer）叠加，每层是：波形（四种振荡器或白噪声）+ 频率曲线（指数滑音）+ 包络 + 可选滤波（可滑动）。
 * 混合后按峰值归一到 PEAK，响度差异交给清单里的 volume 调（正式素材按 −20 LUFS 统一，见 docs/素材需求/S1-音效.md）。
 *
 * 本文件只在调用时才用到 AudioContext（由 Audio 层传进来），模块加载时不碰任何浏览器全局。
 */
import type { SfxSource } from "./Audio";

/** 振荡器波形，或 "noise"（白噪声，忽略频率，靠滤波塑形） */
export type SynthWave = "sine" | "square" | "sawtooth" | "triangle" | "noise";

/** 滤波器类型（RBJ 二阶双二次滤波器，和 WebAudio BiquadFilterNode 的同名类型一致） */
export type SynthFilterType = "lowpass" | "highpass" | "bandpass";

/** 一层的滤波设置 */
export interface SynthFilter {
    type: SynthFilterType;
    /** 起始截止频率（Hz） */
    freq: number;
    /** 结束截止频率（Hz），不填则不滑动；在本层时长内指数滑动 */
    freqEnd?: number;
    /** 品质因数，不填为 0.707（无共振的巴特沃斯） */
    q?: number;
}

/** 一层：一个波形 + 频率曲线 + 包络 + 滤波 */
export interface SynthLayer {
    wave: SynthWave;
    /** 起始频率（Hz）。noise 层忽略 */
    freq?: number;
    /** 结束频率（Hz），不填则不滑音；从 freq 指数滑到 freqEnd，用时 sweep 秒 */
    freqEnd?: number;
    /** 滑音用时（秒），不填等于本层时长 */
    sweep?: number;
    /** 本层相对整个音效开头的延迟（秒），不填为 0。用来做琶音、先后两声 */
    delay?: number;
    /** 本层时长（秒），从 delay 开始算 */
    dur: number;
    /** 起音时间（秒）：从 0 线性升到 1 */
    attack: number;
    /** 衰减时间常数（秒）：起音后按 e^(−t/decay) 从 1 落向 sustain */
    decay: number;
    /** 衰减后保持的电平（0~1），不填为 0 */
    sustain?: number;
    /** 结尾淡出（秒），不填为 FADE_OUT_DEFAULT，防止截断时的爆音 */
    release?: number;
    /** 本层混合音量（0~1） */
    gain: number;
    /** 滤波，不填不过滤 */
    filter?: SynthFilter;
    /** 噪声种子（只对 noise 层有意义），不填为 1。固定种子让每次渲染结果相同，方便测试 */
    seed?: number;
}

/** 一个合成音效的完整参数 */
export interface SynthParams {
    layers: readonly SynthLayer[];
}

/** 混合后归一到的峰值（留一点余量，多个声音叠加时不容易削波） */
const PEAK = 0.8;
/** 每层默认的结尾淡出（秒） */
const FADE_OUT_DEFAULT = 0.01;
/** 滤波系数每隔多少个采样更新一次（滑动滤波时） */
const FILTER_STEP = 32;
/** 默认 Q（1/√2） */
const DEFAULT_Q = Math.SQRT1_2;
/** 参数校验的范围 */
const LIMITS = {
    /** 整个音效最长（秒）；第一批都是短音效 */
    maxTotal: 2,
    minFreq: 20,
    maxFreq: 20000,
    minQ: 0.1,
    maxQ: 30,
};
const TWO_PI = Math.PI * 2;

/** 整个音效的时长（秒）：最晚结束的那一层 */
export function synthDuration(p: SynthParams): number {
    let d = 0;
    for (const l of p.layers) d = Math.max(d, (l.delay || 0) + l.dur);
    return d;
}

/** 检查参数是否合法，返回错误列表（空 = 合法）。configCheck 和测试都用它 */
export function validateSynth(p: SynthParams): string[] {
    const errs: string[] = [];
    if (!p || !p.layers || !p.layers.length) return ["没有任何层"];
    const inFreq = (f: number) => typeof f === "number" && f >= LIMITS.minFreq && f <= LIMITS.maxFreq;
    p.layers.forEach((l, i) => {
        const at = `第 ${i + 1} 层`;
        if (!(l.dur > 0)) errs.push(`${at}：dur 必须 > 0`);
        if (!(l.attack >= 0) || l.attack > l.dur) errs.push(`${at}：attack 必须在 0~dur 之间`);
        if (!(l.decay > 0)) errs.push(`${at}：decay 必须 > 0`);
        if (l.sustain !== undefined && !(l.sustain >= 0 && l.sustain <= 1)) errs.push(`${at}：sustain 必须在 0~1 之间`);
        if (l.release !== undefined && !(l.release >= 0 && l.release <= l.dur)) errs.push(`${at}：release 必须在 0~dur 之间`);
        if (l.delay !== undefined && !(l.delay >= 0)) errs.push(`${at}：delay 不能为负`);
        if (l.sweep !== undefined && !(l.sweep > 0)) errs.push(`${at}：sweep 必须 > 0`);
        if (!(l.gain > 0 && l.gain <= 1)) errs.push(`${at}：gain 必须在 (0, 1] 之间`);
        if (l.wave !== "noise") {
            if (!inFreq(l.freq)) errs.push(`${at}：振荡器层的 freq 必须在 ${LIMITS.minFreq}~${LIMITS.maxFreq} Hz`);
            if (l.freqEnd !== undefined && !inFreq(l.freqEnd)) errs.push(`${at}：freqEnd 超出范围`);
        } else if (l.freq !== undefined || l.freqEnd !== undefined) {
            errs.push(`${at}：noise 层不用 freq/freqEnd，请用 filter 塑形`);
        }
        if (["sine", "square", "sawtooth", "triangle", "noise"].indexOf(l.wave) < 0) errs.push(`${at}：未知波形 ${l.wave}`);
        const f = l.filter;
        if (f) {
            if (["lowpass", "highpass", "bandpass"].indexOf(f.type) < 0) errs.push(`${at}：未知滤波类型 ${f.type}`);
            if (!inFreq(f.freq)) errs.push(`${at}：filter.freq 超出范围`);
            if (f.freqEnd !== undefined && !inFreq(f.freqEnd)) errs.push(`${at}：filter.freqEnd 超出范围`);
            if (f.q !== undefined && !(f.q >= LIMITS.minQ && f.q <= LIMITS.maxQ)) errs.push(`${at}：filter.q 必须在 ${LIMITS.minQ}~${LIMITS.maxQ}`);
        }
    });
    if (!errs.length && synthDuration(p) > LIMITS.maxTotal) errs.push(`总时长超过 ${LIMITS.maxTotal} 秒`);
    return errs;
}

/** 振荡器在相位 ph（0~1）处的值 */
function osc(wave: SynthWave, ph: number): number {
    switch (wave) {
        case "sine": return Math.sin(ph * TWO_PI);
        case "square": return ph < 0.5 ? 1 : -1;
        case "sawtooth": return ph * 2 - 1;
        default: return ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4;   // triangle
    }
}

/** RBJ 双二次滤波器的归一化系数（b0 b1 b2 a1 a2），写进 out，避免每次分配 */
function biquadCoeffs(type: SynthFilterType, freq: number, q: number, sampleRate: number, out: Float64Array) {
    const w0 = TWO_PI * Math.min(freq, sampleRate * 0.45) / sampleRate;
    const cos = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    let b0: number, b1: number, b2: number;
    if (type === "lowpass") { b1 = 1 - cos; b0 = b1 / 2; b2 = b0; }
    else if (type === "highpass") { b1 = -(1 + cos); b0 = (1 + cos) / 2; b2 = b0; }
    else { b0 = alpha; b1 = 0; b2 = -alpha; }   // bandpass（峰值增益 0 dB）
    const a0 = 1 + alpha;
    out[0] = b0 / a0; out[1] = b1 / a0; out[2] = b2 / a0;
    out[3] = -2 * cos / a0; out[4] = (1 - alpha) / a0;
}

/** 指数插值：从 a 到 b，k ∈ [0,1] */
function expLerp(a: number, b: number, k: number): number {
    return a * Math.pow(b / a, k);
}

/** 把一层渲染并叠加到 out 上 */
function renderLayer(l: SynthLayer, sampleRate: number, out: Float32Array) {
    const start = Math.round((l.delay || 0) * sampleRate);
    const n = Math.min(Math.round(l.dur * sampleRate), out.length - start);
    const sustain = l.sustain || 0;
    const release = l.release === undefined ? FADE_OUT_DEFAULT : l.release;
    const sweep = l.sweep || l.dur;
    const f0 = l.freq || 0, f1 = l.freqEnd === undefined ? f0 : l.freqEnd;
    let seed = (l.seed || 1) >>> 0;
    let ph = 0;
    const flt = l.filter;
    const c = new Float64Array(5);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const q = flt && flt.q !== undefined ? flt.q : DEFAULT_Q;
    for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        // 波形
        let v: number;
        if (l.wave === "noise") {
            // xorshift32：确定性白噪声
            seed ^= seed << 13; seed >>>= 0;
            seed ^= seed >>> 17;
            seed ^= seed << 5; seed >>>= 0;
            v = seed / 2147483648 - 1;
        } else {
            const f = f0 === f1 ? f0 : expLerp(f0, f1, Math.min(t / sweep, 1));
            v = osc(l.wave, ph);
            ph += f / sampleRate;
            ph -= Math.floor(ph);
        }
        // 滤波（滑动时每 FILTER_STEP 个采样重算系数）
        if (flt) {
            if (i % FILTER_STEP === 0) {
                const ff = flt.freqEnd === undefined ? flt.freq : expLerp(flt.freq, flt.freqEnd, t / l.dur);
                biquadCoeffs(flt.type, ff, q, sampleRate, c);
            }
            const y = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
            x2 = x1; x1 = v; y2 = y1; y1 = y;
            v = y;
        }
        // 包络
        let env = t < l.attack ? t / l.attack : sustain + (1 - sustain) * Math.exp(-(t - l.attack) / l.decay);
        const left = l.dur - t;
        if (release > 0 && left < release) env *= left / release;
        out[start + i] += v * env * l.gain;
    }
}

/**
 * 按参数渲染成单声道采样。纯函数，不依赖 WebAudio（Node 里可测）。
 * 结果按峰值归一到 PEAK；全静音时原样返回（全 0）。
 */
export function renderSynth(p: SynthParams, sampleRate: number): Float32Array {
    const out = new Float32Array(Math.max(1, Math.ceil(synthDuration(p) * sampleRate)));
    for (const l of p.layers) renderLayer(l, sampleRate, out);
    let peak = 0;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0) {
        const k = PEAK / peak;
        for (let i = 0; i < out.length; i++) out[i] *= k;
    }
    return out;
}

/**
 * 合成来源：第一次需要时渲染并缓存成 AudioBuffer，之后直接返回缓存。
 * 每个 AudioContext 只有一个（游戏里只有一个），所以缓存按 context 区分一次就够。
 */
export class SynthSource implements SfxSource {
    readonly kind = "synth";
    private cache: AudioBuffer | null = null;
    private cacheCtx: BaseAudioContext | null = null;

    constructor(private params: SynthParams) { }

    /** 合成是同步的，prepare 直接渲染（解锁后预热，避免第一次播放时卡一下） */
    prepare(ctx: BaseAudioContext): void {
        this.buffer(ctx);
    }

    buffer(ctx: BaseAudioContext): AudioBuffer | null {
        if (this.cache && this.cacheCtx === ctx) return this.cache;
        const data = renderSynth(this.params, ctx.sampleRate);
        const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
        buf.getChannelData(0).set(data);
        this.cache = buf;
        this.cacheCtx = ctx;
        return buf;
    }
}
