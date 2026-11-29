/**
 * 音乐播放器（任务 4.10，设计 22 §4.1，计划修订 #112）：流式播放、循环、交叉淡入淡出、战斗层、夜晚效果。
 * "现在该放什么"由 game/MusicRouter 决定，本类只负责"怎么放"。
 *
 * 为什么不走 core/Audio 的 play()：那是一次性音效通道（不循环、占 16 个声部之一、文件来源整首 decodeAudioData，
 * 2 分钟立体声解码后约 42 MB 内存）。音乐用流式播放：
 * - 浏览器（含 LayaAir IDE 预览、手机浏览器）：HTMLAudioElement 流式解码，
 *   有 WebAudio 时用 MediaElementAudioSourceNode 接进 AudioSystem 的 "music" 分组（受 master × music 音量控制），
 *   中间串一条效果链（低通滤波 + 卷积混响）给夜晚用；没有 WebAudio 时只用 element.volume，夜晚只降音量。
 * - 微信、抖音小游戏：平台的 InnerAudioContext（wx / tt.createInnerAudioContext，流式、可多实例、可调音量、可循环）。
 *   不用 Laya.SoundManager.playMusic：它同一时间只有一条音乐声道（播新的会停旧的），做不了两条轨交叉淡入 + 战斗层叠加；
 *   也不用 playSound 当音乐：它在不同平台的实现不一（浏览器里是整首解码的 WebAudioSound）。
 *   InnerAudioContext 接不进 WebAudio，没有滤波和混响，夜晚只降音量；分组音量（master × music）由本类乘进 volume。
 * - Node（测试）等都没有时：后端为 none，所有方法静默返回。
 *
 * 轨道：三个固定槽位，解锁时一次建好、之后复用（帧循环里不 new）：
 * - 主轨 A、B：交叉淡入淡出（MAIN_FADE_SEC 3 秒，设计 22 §4.1）。换曲时新曲在另一条轨从 0 淡入，旧曲淡出；
 *   淡出途中又换回旧曲，就直接把方向反过来。3 秒内连换三首时，较响的那条保留，较轻的那条直接停掉换成新曲。
 * - 战斗层 L：叠加在主轨上，淡入 LAYER_FADE_IN_SEC、淡出 LAYER_FADE_OUT_SEC。"脱战 5 秒"的判定在路由层（PlayerLife.outOfCombat）。
 * - 每条轨的进度 level（0~1）线性变化，实际音量按等功率曲线 sin(level·π/2)：交叉淡入的中点两条轨都是 0.707，总响度不塌。
 * - level 回到 0 且目标是 0 时停止该轨（不再解码）；再次淡入时从头播放。
 *
 * 夜晚效果（删减方案：不做夜晚变奏，同一首曲子运行时处理）：night（0~1，平滑过渡 MIX_FADE_SEC）控制
 * 音量 × (1 − 0.25·night)、低通截止频率 20 kHz → 1.8 kHz（按对数插值）、混响湿声 0 → 0.35。冲激响应程序生成（衰减白噪声）。
 * 这些数值设计里没有给，是本任务定的，未试听。雨天等其他音量倍数由 setMix 的 volumeMul 传入（路由层算好 ×0.8）。
 *
 * 解锁：浏览器要求用户手势后才能出声，HTMLAudioElement 在 iOS 上还要求第一次 play() / load() 在手势里调用。
 * 本类自己监听手势（同 AudioSystem），在手势里：先调 host.unlock()（AudioSystem 已解锁时什么都不做），
 * 再建效果链和三个 audio 元素、对每个元素调一次 load()（让 iOS 认为它是用户启动的），并立刻开始当前要放的曲子。
 * 解锁之前只记录"想放什么"，不推进淡入进度；解锁后从当前状态开始（主曲从 0 淡入 3 秒，不补放解锁前的切换过程）。
 * 之后某个元素的 play() 被拒绝（NotAllowedError）时记下来，下一次手势里重试。小游戏不需要手势，第一次 update 就开始。
 *
 * 文件加载失败（文件还没交付、格式不支持、404）：每个曲目只 console.warn 一次，之后这首曲子不再加载（静音），
 * 淡入淡出的进度照常走，游戏不受影响。
 *
 * 计时全部用 update(dt) 累计（组装根传真实帧时间：暂停、慢动作时音乐照常淡入淡出），不用 Laya.timer / Date.now。
 *
 * 分层：core/ 不 import game/world/data。曲目表（data/Audio 的 MUSIC_LIST）由组装根传进来；本文件不依赖 Laya。
 * 模块加载时不访问 window / document / wx，用到时才判断，所以在 Node 里 import 不会出错。
 */
import { registerReadout, registerToggle } from "./Debug";

// ───────────────────────── 清单 ─────────────────────────

/** 清单里的一首曲子（data/Audio 的 MUSIC_LIST 每一行） */
export interface MusicDef {
    readonly id: string;
    /** OGG Vorbis 文件（Android、PC 浏览器），路径相对资源根 */
    readonly ogg: string;
    /** M4A AAC 文件（iOS、小游戏），路径相对资源根 */
    readonly m4a: string;
    /** 默认音量（0~1） */
    readonly volume: number;
    /** 是否循环（第一批全部整首循环） */
    readonly loop: boolean;
}

// ───────────────────────── 数值 ─────────────────────────

/** 主轨交叉淡入淡出用时（秒），设计 22 §4.1"进入区域交叉淡入 3 秒" */
export const MAIN_FADE_SEC = 3;
/** 战斗层淡入用时（秒）：进入战斗要尽快听到鼓点。设计没给，本任务定 */
export const LAYER_FADE_IN_SEC = 1;
/** 战斗层淡出用时（秒）：脱战（已经 5 秒没有攻防）后开始淡出。设计没给，本任务定，同主轨 */
export const LAYER_FADE_OUT_SEC = 3;
/** 夜晚效果、雨天音量的过渡用时（秒）：时段、天气变化时不突变 */
export const MIX_FADE_SEC = 3;
/** 夜晚满强度时的音量倍数 */
export const NIGHT_VOLUME_MUL = 0.75;
/** 低通截止频率：白天（相当于不滤波）、夜晚满强度（Hz） */
export const LOWPASS_DAY_HZ = 20000;
export const LOWPASS_NIGHT_HZ = 1800;
/** 夜晚满强度时的混响湿声音量 */
export const NIGHT_REVERB_WET = 0.35;
/** 程序生成冲激响应：时长（秒）、衰减指数（越大尾巴越短） */
export const REVERB_SEC = 1.8;
export const REVERB_DECAY = 3;
/** 解锁用的手势事件，同 core/Audio */
const GESTURE_EVENTS = ["touchend", "pointerdown", "mousedown", "keydown"];
/** 音量变化小于这个值时不写入（小游戏每次写 volume 都要过桥接层） */
const VOLUME_EPS = 1e-4;
/** 单帧最多推进的秒数：切后台回来的第一帧 dt 很大，不让淡入淡出一下跳完 */
const MAX_STEP_SEC = 0.25;

// ───────────────────────── 纯函数（测试直接测） ─────────────────────────

/**
 * 进度 level 向 target 线性推进 dt 秒，fadeSec 秒走完 0→1 全程；不越过 target。
 * fadeSec ≤ 0 时直接到 target。非有限数的 dt 当 0
 */
export function stepLevel(level: number, target: number, dt: number, fadeSec: number): number {
    if (!(fadeSec > 0)) return target;
    const d = (dt > 0 && isFinite(dt) ? dt : 0) / fadeSec;
    return level < target ? Math.min(target, level + d) : Math.max(target, level - d);
}

/** 等功率淡入淡出曲线：进度 0~1 → 增益 0~1。交叉淡入时两条轨的增益平方和恒为 1 */
export function fadeCurve(level: number): number {
    const x = level <= 0 ? 0 : level >= 1 ? 1 : level;
    return Math.sin(x * Math.PI / 2);
}

/** 一条轨的最终音量 = 清单音量 × 淡入淡出曲线 × 混合倍数（夜晚、雨天、静音、非路由后端的分组音量），夹在 0~1 */
export function voiceVolume(defVolume: number, level: number, mixMul: number): number {
    const v = defVolume * fadeCurve(level) * mixMul;
    return v > 0 && isFinite(v) ? (v < 1 ? v : 1) : 0;
}

/** 夜晚效果参数（nightFx 写入，复用对象） */
export interface NightFx {
    /** 音量倍数 */
    volumeMul: number;
    /** 低通截止频率（Hz） */
    lowpassHz: number;
    /** 混响湿声音量 */
    wet: number;
}

export function newNightFx(): NightFx {
    return { volumeMul: 1, lowpassHz: LOWPASS_DAY_HZ, wet: 0 };
}

/** 夜晚强度 w（0~1）→ 效果参数，写到 out。截止频率按对数插值（听感上均匀） */
export function nightFx(w: number, out: NightFx): NightFx {
    const x = w > 0 ? (w < 1 ? w : 1) : 0;
    out.volumeMul = 1 - (1 - NIGHT_VOLUME_MUL) * x;
    out.lowpassHz = LOWPASS_DAY_HZ * Math.pow(LOWPASS_NIGHT_HZ / LOWPASS_DAY_HZ, x);
    out.wet = NIGHT_REVERB_WET * x;
    return out;
}

/**
 * 程序生成的冲激响应（一个声道）：白噪声 × (1 − t/len)^decay。seed 决定噪声（两个声道用不同 seed 得到立体声宽度），
 * 用线性同余随机数，结果确定（测试可比较）
 */
export function fillImpulse(ch: Float32Array, decay: number, seed: number): Float32Array {
    let s = (seed >>> 0) || 1;
    const n = ch.length;
    for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const noise = s / 2147483648 - 1;
        ch[i] = noise * Math.pow(1 - i / n, decay);
    }
    return ch;
}

/** 运行平台（选格式用） */
export interface FormatEnv {
    /** 微信、抖音小游戏 */
    miniGame: boolean;
    /** iOS / iPadOS（包括 iOS 上的各种浏览器，内核都是 WebKit） */
    ios: boolean;
    /** 浏览器能播 OGG Vorbis */
    canOgg: boolean;
}

/**
 * 选文件格式（设计 22 §4.1：OGG 给 Android/PC，M4A 给 iOS）。小游戏一律 M4A（微信 iOS 不支持 OGG，两个平台都支持 AAC）；
 * iOS 一律 M4A（新版 Safari 能播部分 OGG，但循环和流式不可靠）；其余浏览器能播 OGG 就用 OGG，否则 M4A
 */
export function pickMusicFormat(env: FormatEnv): "ogg" | "m4a" {
    if (env.miniGame || env.ios) return "m4a";
    return env.canOgg ? "ogg" : "m4a";
}

/** 按 UA 判断 iOS（iPadOS 13+ 的 UA 是 Macintosh，要看触点数） */
export function isIOSUserAgent(ua: string, platform: string, maxTouchPoints: number): boolean {
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return platform === "MacIntel" && maxTouchPoints > 1;
}

// ───────────────────────── 后端 ─────────────────────────

/** 一条轨的播放器（一个 audio 元素或一个 InnerAudioContext）。由后端创建，Music 复用 */
export interface MusicVoice {
    /** 换文件（不播放）；和当前文件相同时什么都不做 */
    load(url: string, loop: boolean): void;
    /** 从当前位置播放 */
    play(): void;
    /** 停止并回到开头 */
    stop(): void;
    /** 设置音量（0~1） */
    setVolume(v: number): void;
    /** 在用户手势里调用：iOS 解锁元素、重试被拒绝的 play()。可选 */
    gesture?(): void;
    destroy(): void;
}

/** 播放后端：决定音乐怎么出声 */
export interface MusicBackend {
    /** DEBUG 显示用：web-audio、element、minigame、none…… */
    readonly name: string;
    /** 第一次出声之前是否需要用户手势（浏览器要，小游戏不要） */
    readonly needsGesture: boolean;
    /** 音量是否已经经过 AudioSystem 的 master × music 分组；false 时 Music 自己乘分组音量 */
    readonly routed: boolean;
    /** 是否支持低通和混响；false 时夜晚只降音量 */
    readonly hasFx: boolean;
    /** 第一次可以出声时调用（浏览器在手势里）。返回 false 表示这个环境放不了音乐 */
    init(): boolean;
    /** 建一条轨；onError 在文件加载或播放失败时调用（可能多次，Music 去重） */
    createVoice(onError: () => void): MusicVoice | null;
    /** 设置夜晚效果的低通频率和湿声（hasFx 为 false 时忽略） */
    setFx(lowpassHz: number, wet: number): void;
    destroy(): void;
}

/** Music 需要的 AudioSystem 的部分（core/Audio 的 AudioSystem 满足） */
export interface MusicHost {
    /** AudioContext；没解锁、没有 WebAudio 时为 null */
    readonly context: AudioContext | null;
    /** 分组输入节点（音乐接 "music"） */
    groupInput(group: "music"): AudioNode | null;
    /** 解锁 AudioContext（幂等） */
    unlock(): void;
    /** 分组音量（非路由后端用） */
    getVolume(group: "master" | "music"): number;
}

/** 断开节点（已断开或 null 时忽略） */
function disconnect(n: AudioNode | null): void {
    try { if (n) n.disconnect(); } catch (e) { /* 已断开 */ }
}

/** 用 HTMLAudioElement 播放的一条轨；有 AudioContext 时经 MediaElementSource → GainNode 接到 bus */
export class ElementVoice implements MusicVoice {
    private url = "";
    /** play() 被浏览器拒绝（没有手势）：下一次手势里重试 */
    private blocked = false;
    /** 想要在播放（stop 之后为 false），被拒绝后重试时据此判断 */
    private wanted = false;
    private src: AudioNode | null = null;
    private gain: GainNode | null = null;

    constructor(private el: HTMLAudioElement, ctx: AudioContext | null, bus: AudioNode | null, private onError: () => void) {
        el.preload = "auto";
        el.addEventListener("error", this.onElError);
        if (ctx && bus) {
            try {
                this.src = ctx.createMediaElementSource(el);
                this.gain = ctx.createGain();
                this.gain.gain.value = 0;
                this.src.connect(this.gain);
                this.gain.connect(bus);
            } catch (e) {
                // 接不进 WebAudio（例如元素已经被别的 AudioContext 接过）：退回 element.volume
                disconnect(this.src); disconnect(this.gain);
                this.src = null; this.gain = null;
            }
        }
        if (!this.gain) el.volume = 0;
    }

    /** 是否接进了 WebAudio（测试、DEBUG） */
    get routed(): boolean { return !!this.gain; }

    load(url: string, loop: boolean): void {
        this.el.loop = loop;
        if (url === this.url) return;
        this.url = url;
        this.blocked = false;
        this.el.src = url;
    }

    play(): void {
        this.wanted = true;
        this.blocked = false;
        let p: any;
        try { p = this.el.play(); } catch (e) { this.onPlayError(e); return; }
        if (p && typeof p.catch === "function") p.catch(this.onPlayError);
    }

    stop(): void {
        this.wanted = false;
        this.blocked = false;
        try {
            this.el.pause();
            this.el.currentTime = 0;
        } catch (e) { /* 还没加载元数据时设置 currentTime 可能抛 */ }
    }

    setVolume(v: number): void {
        if (this.gain) this.gain.gain.value = v;
        else this.el.volume = v;
    }

    gesture(): void {
        // 还没放过的元素：在手势里 load() 一次，iOS 之后才允许脚本调用 play()
        if (!this.url) { try { this.el.load(); } catch (e) { /* 忽略 */ } return; }
        if (this.blocked && this.wanted) this.play();
    }

    destroy(): void {
        this.el.removeEventListener("error", this.onElError);
        try {
            this.el.pause();
            this.el.removeAttribute("src");
            this.el.load();   // 释放网络连接和解码器
        } catch (e) { /* 忽略 */ }
        disconnect(this.src); disconnect(this.gain);
        this.src = null; this.gain = null;
        this.url = "";
    }

    /** 元素报错（文件不存在、格式不支持、网络错误） */
    private onElError = () => {
        if (this.url) this.onError();
    };

    /** play() 的 Promise 被拒绝 */
    private onPlayError = (e: unknown) => {
        const name = e && (e as { name?: string }).name;
        if (name === "NotAllowedError") { this.blocked = true; return; }   // 没有手势：等下一次手势
        if (name === "AbortError") return;                                 // 播放途中换了 src：正常
        this.onError();                                                    // NotSupportedError 等：文件有问题
    };
}

/** 浏览器后端：HTMLAudioElement，有 WebAudio 时接进 music 分组并带效果链 */
export class WebMusicBackend implements MusicBackend {
    readonly needsGesture = true;
    private ctx: AudioContext | null = null;
    /** 所有轨汇到这里 → 低通 → 干声 / 混响 → music 分组 */
    private bus: GainNode | null = null;
    private lowpass: BiquadFilterNode | null = null;
    private convolver: ConvolverNode | null = null;
    private wetGain: GainNode | null = null;
    private _hasFx = false;
    private inited = false;

    /**
     * @param host AudioSystem
     * @param createElement 建 audio 元素（默认 document.createElement("audio")，测试时注入）
     */
    constructor(private host: MusicHost, private createElement: () => HTMLAudioElement | null = defaultCreateAudioElement) { }

    get name(): string { return !this.inited ? "web" : this.bus ? "web-audio" : "element"; }
    get routed(): boolean { return !!this.bus; }
    get hasFx(): boolean { return this._hasFx; }

    init(): boolean {
        if (this.inited) return true;
        this.inited = true;
        const ctx = this.host.context, out = this.host.groupInput("music");
        if (!ctx || !out || typeof ctx.createMediaElementSource !== "function") return true;   // 只用 element.volume
        try {
            this.ctx = ctx;
            this.bus = ctx.createGain();
            this.bus.gain.value = 1;
            // 效果链：bus → lowpass → out（干声），lowpass → convolver → wet → out（湿声）
            if (typeof ctx.createBiquadFilter === "function") {
                this.lowpass = ctx.createBiquadFilter();
                this.lowpass.type = "lowpass";
                this.lowpass.frequency.value = LOWPASS_DAY_HZ;
                this.lowpass.Q.value = 0.7;
                this.bus.connect(this.lowpass);
                this.lowpass.connect(out);
                if (typeof ctx.createConvolver === "function") {
                    const len = Math.max(1, Math.floor(ctx.sampleRate * REVERB_SEC));
                    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
                    fillImpulse(ir.getChannelData(0), REVERB_DECAY, 0x5eed1);
                    fillImpulse(ir.getChannelData(1), REVERB_DECAY, 0x5eed2);
                    this.convolver = ctx.createConvolver();
                    this.convolver.buffer = ir;
                    this.wetGain = ctx.createGain();
                    this.wetGain.gain.value = 0;
                    this.lowpass.connect(this.convolver);
                    this.convolver.connect(this.wetGain);
                    this.wetGain.connect(out);
                }
                this._hasFx = true;
            } else {
                this.bus.connect(out);
            }
        } catch (e) {
            console.warn("[Music] 建立音乐效果链失败，夜晚只降音量：", e);
            this.disconnectAll();
            this.bus = null; this._hasFx = false;
            // bus 都没建成就退回 element.volume；建成了就直连
            try {
                this.bus = ctx.createGain();
                this.bus.connect(out);
            } catch (e2) { this.bus = null; }
        }
        return true;
    }

    createVoice(onError: () => void): MusicVoice | null {
        let el: HTMLAudioElement | null = null;
        try { el = this.createElement(); } catch (e) { el = null; }
        if (!el) return null;
        return new ElementVoice(el, this.bus ? this.ctx : null, this.bus, onError);
    }

    setFx(lowpassHz: number, wet: number): void {
        if (this.lowpass) this.lowpass.frequency.value = lowpassHz;
        if (this.wetGain) this.wetGain.gain.value = wet;
    }

    destroy(): void {
        this.disconnectAll();
        this.bus = null; this.lowpass = null; this.convolver = null; this.wetGain = null;
        this.ctx = null; this._hasFx = false;
    }

    private disconnectAll(): void {
        disconnect(this.bus); disconnect(this.lowpass); disconnect(this.convolver); disconnect(this.wetGain);
        this.lowpass = null; this.convolver = null; this.wetGain = null;
    }
}

function defaultCreateAudioElement(): HTMLAudioElement | null {
    return typeof document !== "undefined" && document.createElement ? document.createElement("audio") : null;
}

/** 小游戏 InnerAudioContext 的最小子集（wx、tt 同名同签名） */
export interface InnerAudioLike {
    src: string;
    loop: boolean;
    volume: number;
    play(): void;
    stop(): void;
    destroy(): void;
    onError(cb: (res: unknown) => void): void;
    offError?(cb: (res: unknown) => void): void;
}

/** 小游戏的音频接口 */
export interface MiniGameAudioApi {
    createInnerAudioContext(): InnerAudioLike;
    /** 回到前台。部分基础库切后台会暂停 InnerAudioContext，回来要重新 play */
    onShow?(cb: () => void): void;
    offShow?(cb: () => void): void;
}

/** 小游戏的一条轨 */
class InnerVoice implements MusicVoice {
    private url = "";
    private playing = false;

    constructor(private a: InnerAudioLike, private onError: () => void) {
        a.volume = 0;
        a.onError(this.onErr);
    }

    load(url: string, loop: boolean): void {
        this.a.loop = loop;
        if (url === this.url) return;
        this.url = url;
        this.a.src = url;
    }

    play(): void {
        this.playing = true;
        try { this.a.play(); } catch (e) { this.onError(); }
    }

    stop(): void {
        this.playing = false;
        try { this.a.stop(); } catch (e) { /* 忽略 */ }
    }

    setVolume(v: number): void {
        this.a.volume = v;
    }

    /** 回到前台时恢复（由后端的 onShow 调用） */
    resume(): void {
        if (this.playing) { try { this.a.play(); } catch (e) { /* 忽略 */ } }
    }

    destroy(): void {
        try { if (this.a.offError) this.a.offError(this.onErr); this.a.destroy(); } catch (e) { /* 忽略 */ }
    }

    private onErr = () => {
        if (this.url) this.onError();
    };
}

/** 小游戏后端：InnerAudioContext。没有效果链，音量自己乘分组 */
export class MiniGameMusicBackend implements MusicBackend {
    readonly needsGesture = false;
    readonly routed = false;
    readonly hasFx = false;
    private voices: InnerVoice[] = [];
    private listening = false;

    constructor(readonly name: string, private api: MiniGameAudioApi) { }

    init(): boolean {
        if (!this.listening && typeof this.api.onShow === "function") {
            this.api.onShow(this.onShow);
            this.listening = true;
        }
        return true;
    }

    createVoice(onError: () => void): MusicVoice | null {
        let a: InnerAudioLike | null = null;
        try { a = this.api.createInnerAudioContext(); } catch (e) { a = null; }
        if (!a) return null;
        const v = new InnerVoice(a, onError);
        this.voices.push(v);
        return v;
    }

    setFx(): void { /* 不支持：夜晚只降音量 */ }

    destroy(): void {
        if (this.listening && typeof this.api.offShow === "function") this.api.offShow(this.onShow);
        this.listening = false;
        this.voices.length = 0;
    }

    private onShow = () => {
        for (const v of this.voices) v.resume();
    };
}

/** 什么都放不了（Node 测试环境等） */
class NoneBackend implements MusicBackend {
    readonly name = "none";
    readonly needsGesture = false;
    readonly routed = false;
    readonly hasFx = false;
    init(): boolean { return false; }
    createVoice(): MusicVoice | null { return null; }
    setFx(): void { }
    destroy(): void { }
}

// ───────────────────────── 平台检测 ─────────────────────────

/** 平台检测用的全局对象（测试时注入） */
export interface MusicGlobals {
    wx?: unknown;
    tt?: unknown;
    /** 有 document.createElement 的浏览器环境 */
    document?: { createElement(tag: string): unknown } | null;
    navigator?: { userAgent?: string; platform?: string; maxTouchPoints?: number } | null;
}

/** 检测结果 */
export type MusicPlatform =
    | { kind: "minigame"; name: "tt" | "wx"; api: MiniGameAudioApi }
    | { kind: "web"; ios: boolean; canOgg: boolean }
    | { kind: "none" };

declare const wx: unknown;
declare const tt: unknown;

function runtimeGlobals(): MusicGlobals {
    return {
        wx: typeof wx !== "undefined" ? wx : undefined,
        tt: typeof tt !== "undefined" ? tt : undefined,
        document: typeof document !== "undefined" ? document : null,
        navigator: typeof navigator !== "undefined" ? navigator : null,
    };
}

function hasInnerAudio(o: unknown): o is MiniGameAudioApi {
    return !!o && typeof (o as MiniGameAudioApi).createInnerAudioContext === "function";
}

/**
 * 检测平台。小游戏优先（Laya 的小游戏适配层会模拟 window / document，不能先看 document）；
 * 先查 tt 再查 wx，理由同 core/MiniGameBackend 的 detectMiniGame（抖音的适配层可能把 wx 指向 tt）
 */
export function detectMusicPlatform(g: MusicGlobals = runtimeGlobals()): MusicPlatform {
    if (hasInnerAudio(g.tt)) return { kind: "minigame", name: "tt", api: g.tt };
    if (hasInnerAudio(g.wx)) return { kind: "minigame", name: "wx", api: g.wx };
    const doc = g.document;
    if (!doc || typeof doc.createElement !== "function") return { kind: "none" };
    const nav = g.navigator || {};
    const ios = isIOSUserAgent(nav.userAgent || "", nav.platform || "", nav.maxTouchPoints || 0);
    let canOgg = false;
    try {
        const el = doc.createElement("audio") as { canPlayType?(t: string): string };
        canOgg = !!el && typeof el.canPlayType === "function" && el.canPlayType('audio/ogg; codecs="vorbis"') !== "";
    } catch (e) { canOgg = false; }
    return { kind: "web", ios, canOgg };
}

/** 按平台选格式 */
export function formatFor(p: MusicPlatform): "ogg" | "m4a" {
    if (p.kind === "minigame") return pickMusicFormat({ miniGame: true, ios: false, canOgg: false });
    if (p.kind === "web") return pickMusicFormat({ miniGame: false, ios: p.ios, canOgg: p.canOgg });
    return "m4a";
}

/** 按平台建后端 */
export function createMusicBackend(p: MusicPlatform, host: MusicHost): MusicBackend {
    if (p.kind === "minigame") return new MiniGameMusicBackend(`minigame-${p.name}`, p.api);
    if (p.kind === "web") return new WebMusicBackend(host);
    return new NoneBackend();
}

// ───────────────────────── 播放器 ─────────────────────────

/** 监听用户手势的对象（同 core/Audio 的 GestureTarget） */
export interface MusicGestureTarget {
    addEventListener(type: string, fn: () => void, opts?: unknown): void;
    removeEventListener(type: string, fn: () => void, opts?: unknown): void;
}

export interface MusicOptions {
    /** 平台（不填则自动检测）。决定格式和默认后端 */
    platform?: MusicPlatform;
    /** 后端（测试时注入）。不填按平台建 */
    backend?: MusicBackend;
    /** 清单路径 → 实际 URL（组装根传 Laya.URL.formatURL，处理发布时的路径和版本号）。不填原样使用 */
    resolveUrl?: (path: string) => string;
    /** 手势事件源，不填为 window；null 表示不自动监听（测试时手动 unlock） */
    gestureTarget?: MusicGestureTarget | null;
    /** 是否注册 DEBUG 读数和"静音音乐"开关，不填为 true */
    debug?: boolean;
}

/** 一首已登记的曲子 */
interface Track {
    def: MusicDef;
    url: string;
    /** 加载失败过：不再加载 */
    failed: boolean;
}

/** 一条轨（槽位） */
interface Slot {
    /** 当前装的曲子；null = 空 */
    track: Track | null;
    /** 淡入淡出进度 0~1 */
    level: number;
    target: number;
    /** 播放器已经在放 */
    playing: boolean;
    voice: MusicVoice | null;
    /** 上次写入的音量（-1 = 还没写过） */
    lastVol: number;
    /** 这条轨的报错回调（建一次，不每帧建闭包） */
    onError: () => void;
}

function newSlot(): Slot {
    return { track: null, level: 0, target: 0, playing: false, voice: null, lastVol: -1, onError: null };
}

const MAIN_A = 0, MAIN_B = 1, LAYER = 2;

function defaultGestureTarget(): MusicGestureTarget | null {
    return typeof window !== "undefined" && window.addEventListener ? window as unknown as MusicGestureTarget : null;
}

function clamp01(v: number): number {
    return v > 0 && isFinite(v) ? (v < 1 ? v : 1) : 0;
}

export class Music {
    /** DEBUG"静音音乐"：音量写 0，但照常播放和淡入淡出（关掉后接着放） */
    muted = false;
    readonly format: "ogg" | "m4a";
    private tracks = new Map<string, Track>();
    private slots: Slot[] = [newSlot(), newSlot(), newSlot()];
    /** 当前主轨是 A 还是 B */
    private mainIdx = MAIN_A;
    /** 想放的主曲、战斗层（未登记的 ID 当 null） */
    private wantMain: Track | null = null;
    private wantLayer: Track | null = null;
    /** 夜晚强度、音量倍数：目标值和当前（平滑后的）值 */
    private nightTarget = 0;
    private night = 0;
    private mulTarget = 1;
    private mul = 1;
    private fx = newNightFx();
    private lastFxNight = -1;
    private backend: MusicBackend;
    /** 后端已初始化、轨道已建好 */
    private ready = false;
    /** 后端初始化失败：不再尝试 */
    private dead = false;
    private gestureTarget: MusicGestureTarget | null;
    private unregister: (() => void)[] = [];
    private warnedIds = new Set<string>();

    constructor(list: readonly MusicDef[], private host: MusicHost, opts: MusicOptions = {}) {
        const platform = opts.platform || detectMusicPlatform();
        this.format = formatFor(platform);
        this.backend = opts.backend || createMusicBackend(platform, host);
        const resolve = opts.resolveUrl || ((p: string) => p);
        for (const def of list) {
            if (this.tracks.has(def.id)) console.warn(`[Music] 曲目 ID 重复：${def.id}，后一条覆盖前一条`);
            this.tracks.set(def.id, { def, url: resolve(this.format === "ogg" ? def.ogg : def.m4a), failed: false });
        }
        this.slots.forEach(s => { s.onError = () => this.onSlotError(s); });
        this.gestureTarget = opts.gestureTarget === undefined ? defaultGestureTarget() : opts.gestureTarget;
        if (this.backend.needsGesture && this.gestureTarget) {
            for (const t of GESTURE_EVENTS) this.gestureTarget.addEventListener(t, this.onGesture, true);
        } else {
            this.gestureTarget = null;
        }
        if (opts.debug !== false) {
            this.unregister.push(registerReadout("音乐", () => this.describe()));
            this.unregister.push(registerToggle("静音音乐", () => this.muted, on => { this.muted = on; }));
        }
    }

    // ───── 路由层调用 ─────

    /** 主曲目（交叉淡入 3 秒）。null = 淡出到无声。未登记的 ID 第一次警告一次，当 null */
    setMain(id: string | null): void {
        const t = this.lookup(id);
        if (t === this.wantMain) return;
        this.wantMain = t;
        const cur = this.slots[this.mainIdx], other = this.slots[1 - this.mainIdx];
        if (!t) { cur.target = 0; other.target = 0; return; }
        if (cur.track === t) { cur.target = 1; other.target = 0; return; }
        if (other.track === t) {
            // 淡出途中换回来：方向反过来
            other.target = 1; cur.target = 0;
            this.mainIdx = 1 - this.mainIdx;
            return;
        }
        if (cur.level <= 0 || (other.level > 0 && cur.level < other.level)) {
            // 当前轨已经无声（开局、或者刚淡出完），或者 3 秒内连换三首、当前轨比另一条轻：
            // 新曲直接装进当前轨（掐掉较轻的），较响的另一条继续淡出
            this.replace(cur, t);
            cur.target = 1; other.target = 0;
            return;
        }
        // 新曲装进另一条轨（另一条无声，或者比当前轨轻，直接停掉），当前轨淡出
        this.replace(other, t);
        other.target = 1; cur.target = 0;
        this.mainIdx = 1 - this.mainIdx;
    }

    /** 叠加层（战斗层）。null = 淡出。换成别的层时等当前层淡出完再换 */
    setLayer(id: string | null): void {
        const t = this.lookup(id);
        if (t === this.wantLayer) return;
        this.wantLayer = t;
        const s = this.slots[LAYER];
        if (!t) { s.target = 0; return; }
        if (s.track === t) { s.target = 1; return; }
        if (s.level <= 0) { this.replace(s, t); s.target = 1; return; }
        s.target = 0;   // 先淡出，update 里淡出完再换
    }

    /** 混合参数：night 夜晚强度（0~1），volumeMul 其他音量倍数（雨天 0.8）。都平滑过渡 MIX_FADE_SEC */
    setMix(night: number, volumeMul: number): void {
        this.nightTarget = clamp01(night);
        this.mulTarget = typeof volumeMul === "number" && isFinite(volumeMul) && volumeMul > 0 ? volumeMul : 0;
    }

    // ───── 帧循环 ─────

    /** 每帧调用。dt 是真实帧时间（秒） */
    update(dt: number): void {
        if (!this.ready) {
            if (this.dead || this.backend.needsGesture) return;   // 浏览器：等手势（onGesture → start）
            this.start();
            if (!this.ready) return;
        }
        const step = dt > 0 && isFinite(dt) ? Math.min(dt, MAX_STEP_SEC) : 0;
        this.night = stepLevel(this.night, this.nightTarget, step, MIX_FADE_SEC);
        this.mul = stepLevel(this.mul, this.mulTarget, step, MIX_FADE_SEC);

        // 战斗层换曲：旧层淡出完再装新层
        const layer = this.slots[LAYER];
        if (this.wantLayer && layer.track !== this.wantLayer && layer.level <= 0) {
            this.replace(layer, this.wantLayer);
            layer.target = 1;
        }

        nightFx(this.night, this.fx);
        if (this.backend.hasFx && Math.abs(this.night - this.lastFxNight) > 1e-3) {
            this.lastFxNight = this.night;
            this.backend.setFx(this.fx.lowpassHz, this.fx.wet);
        }
        let mix = this.muted ? 0 : this.mul * this.fx.volumeMul;
        if (!this.backend.routed) mix *= clamp01(this.host.getVolume("master")) * clamp01(this.host.getVolume("music"));

        for (let i = 0; i < this.slots.length; i++) {
            const s = this.slots[i];
            const sec = i === LAYER ? (s.target > s.level ? LAYER_FADE_IN_SEC : LAYER_FADE_OUT_SEC) : MAIN_FADE_SEC;
            s.level = stepLevel(s.level, s.target, step, sec);
            this.sync(s, mix);
        }
    }

    /**
     * 解锁（手势监听自动调用；也可以在自己的点击回调里手动调）。必须在用户手势的同步回调里调用。
     * 第一次：解锁 AudioSystem、初始化后端、建轨道、开始当前曲目；之后：让各轨重试被拒绝的播放
     */
    unlock(): void {
        if (this.dead) return;
        try { this.host.unlock(); } catch (e) { /* AudioSystem 自己会警告 */ }
        if (!this.ready) this.start();
        if (!this.ready) return;
        for (const s of this.slots) if (s.voice && s.voice.gesture) s.voice.gesture();
        // 在手势里立刻开始（iOS 要求），不等下一帧
        for (const s of this.slots) this.sync(s, -1);
    }

    // ───── 读数 ─────

    /** 主轨当前曲目（DEBUG、测试）；没有为 null */
    get current(): string | null {
        return this.wantMain ? this.wantMain.def.id : null;
    }

    /** 某条轨的进度（测试用）：0 = 主轨 A，1 = 主轨 B，2 = 战斗层 */
    levelOf(slot: number): number {
        return this.slots[slot] ? this.slots[slot].level : 0;
    }

    /** 战斗层当前增益（淡入淡出曲线后，不含清单音量和混合） */
    get layerGain(): number {
        return fadeCurve(this.slots[LAYER].level);
    }

    /** 当前（平滑后的）夜晚强度 */
    get nightAmount(): number {
        return this.night;
    }

    /** 已初始化、可以出声 */
    get isReady(): boolean {
        return this.ready;
    }

    /** 加载失败过的曲目 ID（测试、DEBUG） */
    failedIds(): string[] {
        const out: string[] = [];
        this.tracks.forEach(t => { if (t.failed) out.push(t.def.id); });
        return out;
    }

    describe(): string {
        const parts: string[] = [];
        for (let i = MAIN_A; i <= MAIN_B; i++) {
            const s = this.slots[i];
            if (s.track && (s.level > 0 || s.target > 0)) {
                parts.push(`${s.track.def.id} ${s.level.toFixed(2)}${s.target > s.level ? "↑" : s.target < s.level ? "↓" : ""}`);
            }
        }
        const l = this.slots[LAYER];
        nightFx(this.night, this.fx);
        const fx = this.backend.hasFx
            ? `低通 ${Math.round(this.fx.lowpassHz)}Hz 混响 ${Math.round(this.fx.wet * 100)}%`
            : "无效果链";
        const state = this.dead ? "不可用" : !this.ready ? "等待手势" : "";
        return `${this.backend.name}/${this.format}${state ? " " + state : ""}${this.muted ? " 静音" : ""}`
            + ` 主 ${parts.length ? parts.join(" + ") : "无"}`
            + ` 战斗层 ${l.track ? l.track.def.id : "无"} ${fadeCurve(l.level).toFixed(2)}`
            + ` 夜晚 ${this.night.toFixed(2)}（音量×${this.fx.volumeMul.toFixed(2)} ${fx}）`
            + ` 倍数×${this.mul.toFixed(2)}`
            + (this.warnedIds.size ? ` 缺失 ${this.failedIds().join(",") || "-"}` : "");
    }

    destroy(): void {
        if (this.gestureTarget) for (const t of GESTURE_EVENTS) this.gestureTarget.removeEventListener(t, this.onGesture, true);
        this.gestureTarget = null;
        for (const u of this.unregister) u();
        this.unregister.length = 0;
        for (const s of this.slots) {
            if (s.voice) { try { s.voice.destroy(); } catch (e) { /* 忽略 */ } }
            s.voice = null; s.playing = false;
        }
        this.backend.destroy();
        this.ready = false;
        this.dead = true;   // 销毁后不再出声
    }

    // ───── 内部 ─────

    private onGesture = () => {
        this.unlock();
    };

    /** 初始化后端、建三条轨 */
    private start(): void {
        let ok = false;
        try { ok = this.backend.init(); } catch (e) { ok = false; console.warn("[Music] 初始化音乐后端失败：", e); }
        if (!ok) { this.dead = true; return; }
        for (const s of this.slots) {
            try { s.voice = this.backend.createVoice(s.onError); } catch (e) { s.voice = null; }
        }
        this.ready = true;
    }

    private lookup(id: string | null): Track | null {
        if (id === null || id === undefined) return null;
        const t = this.tracks.get(id);
        if (!t && !this.warnedIds.has(id)) {
            this.warnedIds.add(id);
            console.warn(`[Music] 未登记的曲目 ID：${id}`);
        }
        return t || null;
    }

    /** 把一条轨换成另一首（直接停掉旧的，进度归零） */
    private replace(s: Slot, t: Track): void {
        if (s.playing && s.voice) { try { s.voice.stop(); } catch (e) { /* 忽略 */ } }
        s.playing = false;
        s.track = t;
        s.level = 0;
        s.lastVol = -1;
    }

    /**
     * 让播放器和这条轨的状态一致：有进度就播放、进度归零就停止，并写音量。
     * mix < 0 表示只开始 / 停止，不写音量（手势里调用，音量等下一帧）
     */
    private sync(s: Slot, mix: number): void {
        if (!this.ready || !s.voice) return;
        const t = s.track;
        const audible = !!t && !t.failed && (s.level > 0 || s.target > 0);
        if (audible && !s.playing) {
            try {
                s.voice.load(t.url, t.def.loop);
                if (s.lastVol < 0) { s.voice.setVolume(0); s.lastVol = 0; }
                s.voice.play();
                s.playing = true;
            } catch (e) {
                this.onSlotError(s);
            }
        } else if (!audible && s.playing) {
            try { s.voice.stop(); } catch (e) { /* 忽略 */ }
            s.playing = false;
        }
        if (mix < 0 || !s.playing) return;
        const v = voiceVolume(t.def.volume, s.level, mix);
        if (Math.abs(v - s.lastVol) > VOLUME_EPS || (v === 0 && s.lastVol !== 0)) {
            s.lastVol = v;
            try { s.voice.setVolume(v); } catch (e) { /* 忽略 */ }
        }
    }

    /** 一条轨加载或播放失败：这首曲子标记为失败（只警告一次），停掉这条轨 */
    private onSlotError(s: Slot): void {
        const t = s.track;
        if (!t || t.failed) return;
        t.failed = true;
        if (!this.warnedIds.has(t.def.id)) {
            this.warnedIds.add(t.def.id);
            console.warn(`[Music] 音乐 ${t.def.id}（${t.url}）加载失败，这首曲子静音`);
        }
        for (const x of this.slots) {
            if (x.track === t && x.playing && x.voice) {
                try { x.voice.stop(); } catch (e) { /* 忽略 */ }
                x.playing = false;
            }
        }
    }
}
