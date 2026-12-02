/**
 * 音频接入层（任务 1.9，设计 22 §4.2）：调用方只按 ID 播放，`audio.play("hit")`；声音从哪来（运行时合成或文件）由清单决定。
 *
 * 规则（设计 22 §4.2）：
 * - 同一 ID 在 DEDUPE_SEC（0.05 秒）内只播一次，多支箭同一帧命中时不会叠成爆音。
 * - 同时最多 MAX_VOICES（16）个声音。满了时**替换最老的**（优先级不高于新声音的里面最老的那个，快速淡出），
 *   而不是丢弃新的：新声音是玩家最近一次操作的反馈（命中、受击），比已经响了一会儿的尾音重要。
 *   如果正在响的全是更高优先级的声音（例如升级），新的低优先级声音被丢弃。
 * - 音量分组：master → sfx / music / ambient，最终音量 = master × 分组 × 清单默认音量 × opts.volume。
 * - 浏览器（尤其手机）要求用户手势后才能出声：第一次点击 / 触摸 / 按键时才创建并 resume AudioContext；
 *   解锁之前 play() 直接丢弃（不排队，免得解锁瞬间一起响）。iOS 来电等打断后 state 变为 interrupted，下一次手势会再 resume。
 * - 没有 WebAudio 时：给了 fallback（组装根给预先导出的 MP3 文件地址，tools/gen/sfx_mp3.py 生成）就用 audio 元素播放，
 *   否则（Node 测试环境等）所有方法静默返回，不抛异常。LayaNative（Android APK）没有 AudioContext，走的就是 audio 元素：
 *   它的 audio 只认 mp3 / wav / ogg 文件路径，不能播运行时合成的缓冲，所以合成音效要预先导出成 MP3（项目音频文件统一用 MP3）。
 *   元素模式同样有去重、16 个声部上限和优先级替换（被替换的直接停，没有淡出）；变调用 playbackRate，
 *   音量 = master × 分组 × 清单 × opts（元素没有分组节点，播放时乘好）。
 *
 * 分层：core/ 不能 import data/，清单（data/Audio 的 SFX_LIST）由组装根 Game.ts 传进来。
 * 模块加载时不访问 window / AudioContext，用到时才判断，所以在 Node 里 import 不会出错。
 * 每次播放会建一个 AudioBufferSourceNode 和一个 GainNode（WebAudio 的源节点只能用一次，无法复用）；
 * 声部记录（Voice）是固定 16 个槽位，循环复用，不在播放时分配。
 * 节点回收：源节点结束（自然播完或被 stop）时触发 onended，回调是固定的成员函数 onEnded（不每次建闭包），
 * 按 event.target 在"正在响的槽位"和"淡出中的记录"里找到这次播放的源和增益，只断开这两个节点。
 * 槽位被替换后马上被新声音占用，旧节点转到淡出记录里，所以旧节点的回调不会误断新节点。
 * 不断开的话旧版 iOS Safari 会把节点一直留在音频图里，长时间战斗时越积越多。
 */
import { registerReadout } from "./Debug";
import { SynthParams, SynthSource, synthDuration } from "./SynthSfx";

/** 音量分组（不含 master）。每个音效属于其中一个 */
export type SfxGroup = "sfx" | "music" | "ambient";
/** 可以调音量的分组（含总音量） */
export type VolumeGroup = "master" | SfxGroup;

/** 清单里一个音效的来源：运行时合成参数，或者（将来的）文件 */
export type SfxSourceDef =
    | { kind: "synth"; params: SynthParams }
    /** 同一个声音的两种格式：OGG 给 Android/PC，M4A 给 iOS（设计 22 §4.2）。路径相对游戏根目录 */
    | { kind: "file"; ogg: string; m4a: string };

/** 清单里的一个音效（data/Audio 的每一行） */
export interface SfxDef {
    readonly id: string;
    readonly group: SfxGroup;
    /** 默认音量（0~1） */
    readonly volume: number;
    /** 随机变调幅度（半音）：每次播放在 ±pitchVar 内随机。0 = 不变调 */
    readonly pitchVar: number;
    /** 优先级，不填为 0。满 16 个时只替换优先级不高于新声音的 */
    readonly priority?: number;
    readonly source: SfxSourceDef;
}

/** 声音的来源：合成器或文件。Audio 层只认这个接口 */
export interface SfxSource {
    readonly kind: string;
    /** 解锁后调用一次：合成器在这里渲染，文件在这里开始下载解码 */
    prepare(ctx: BaseAudioContext): void;
    /** 可以播放的缓冲；还没准备好时返回 null（这次播放被跳过） */
    buffer(ctx: BaseAudioContext): AudioBuffer | null;
}

/** play 的可选参数 */
export interface PlayOpts {
    /** 音量倍数，乘在清单默认音量上，不填为 1 */
    volume?: number;
    /** 额外变调（半音），加在随机变调上，不填为 0 */
    pitch?: number;
}

/** 监听用户手势的对象（默认 window），测试时可以传假的 */
export interface GestureTarget {
    addEventListener(type: string, fn: () => void, opts?: unknown): void;
    removeEventListener(type: string, fn: () => void, opts?: unknown): void;
}

/** 构造参数：测试时注入假的 AudioContext 和事件源 */
export interface AudioOptions {
    /** 创建 AudioContext；返回 null 表示没有 WebAudio。不填则用浏览器的 AudioContext / webkitAudioContext */
    createContext?: () => AudioContext | null;
    /** 手势事件源，不填为 window；传 null 表示不自动监听（只能手动 unlock） */
    gestureTarget?: GestureTarget | null;
    /** 是否注册 DEBUG 读数，不填为 true */
    debug?: boolean;
    /** 没有 WebAudio 时的 audio 元素后备。不填则没有 WebAudio 时静音 */
    fallback?: ElementFallback | null;
}

/** 没有 WebAudio 时用 audio 元素播放：每个音效对应一个文件 */
export interface ElementFallback {
    /** 音效 → 文件 URL；返回 null 表示这个音效没有文件（不播） */
    url(def: SfxDef): string | null;
    /** 建 audio 元素（不填为 document.createElement("audio")，测试时注入） */
    createElement?: () => HTMLAudioElement | null;
    /** 当前时间（秒），去重和找最老声部用（不填为 performance.now / Date.now，测试时注入） */
    now?: () => number;
}

/** 同一 ID 的去重间隔（秒），设计 22 §4.2 */
export const DEDUPE_SEC = 0.05;
/** 同时播放上限，设计 22 §4.2 */
export const MAX_VOICES = 16;
/** 被替换的声音淡出用时（秒）：直接 stop 会有咔哒声 */
const STEAL_FADE_SEC = 0.015;
/** 解锁用的手势事件。touchend 是 iOS Safari 认可的手势；pointerdown / mousedown / keydown 给其他浏览器 */
const GESTURE_EVENTS = ["touchend", "pointerdown", "mousedown", "keydown"];
/** 每个半音的频率比 */
const SEMITONE = Math.pow(2, 1 / 12);

/** 一个声部槽位（循环复用） */
interface Voice {
    id: string;
    priority: number;
    /** 开始时间（ctx 时间，秒；元素模式是 fallback.now 的时间），找最老的用 */
    start: number;
    /** 预计结束时间（ctx 时间，秒）；≤ 当前时间就是空闲（onended 可能晚一点才到，判断空闲不依赖它） */
    end: number;
    src: AudioBufferSourceNode | null;
    gain: GainNode | null;
    /** 元素模式：这个声部的 audio 元素（解锁时建好，循环复用）和它当前装的 URL */
    el: HTMLAudioElement | null;
    elUrl: string;
}

/** 被替换、正在淡出的一次播放（等它的 onended 再断开） */
interface Fading {
    src: AudioBufferSourceNode | null;
    gain: GainNode | null;
}

/** 一个已登记的音效 */
interface Entry {
    def: SfxDef;
    source: SfxSource | null;
    /** 上次播放的 ctx 时间（秒），去重用 */
    last: number;
    /** 元素模式：文件 URL（null = 没有文件） */
    url: string | null;
    /** 时长（秒）：合成音效按参数算，文件来源不知道时长，按 1 秒算声部占用 */
    dur: number;
}

/** v 是有限数就返回 v，否则（NaN、Infinity、非 number）返回默认值 d。浏览器给 AudioParam 赋非有限数会抛 TypeError */
function finiteOr(v: unknown, d: number): number {
    return typeof v === "number" && isFinite(v) ? v : d;
}

/** 断开一次播放的源和增益节点（已经断开或为 null 时忽略） */
function disconnectPair(src: AudioNode | null, gain: AudioNode | null): void {
    try { if (src) src.disconnect(); } catch (e) { /* 已断开 */ }
    try { if (gain) gain.disconnect(); } catch (e) { /* 已断开 */ }
}

/** 浏览器自带的 AudioContext 构造函数；没有时返回 null（在调用时才访问全局） */
function defaultCreateContext(): AudioContext | null {
    const g: any = typeof globalThis !== "undefined" ? globalThis : null;
    const Ctor = g && (g.AudioContext || g.webkitAudioContext);
    if (!Ctor) return null;
    try {
        return new Ctor();
    } catch (e) {
        console.warn("[Audio] 创建 AudioContext 失败，静音运行：", e);
        return null;
    }
}

/** 默认手势事件源 */
function defaultGestureTarget(): GestureTarget | null {
    return typeof window !== "undefined" && window.addEventListener ? window as unknown as GestureTarget : null;
}

/**
 * 文件来源（第一批没用到，正式素材到位后清单改成 kind: "file" 即可）。
 * prepare 时按浏览器支持选 OGG 或 M4A，fetch 后 decodeAudioData；解码完之前 buffer() 返回 null。
 * 未在运行时验证，接入正式素材时要在 IDE 和手机上各试一次（见 docs/进度/1.9.md 已知问题）。
 */
export class FileSource implements SfxSource {
    readonly kind = "file";
    private buf: AudioBuffer | null = null;
    private loading = false;

    constructor(private ogg: string, private m4a: string) { }

    prepare(ctx: BaseAudioContext): void {
        if (this.loading || this.buf || typeof fetch === "undefined") return;
        this.loading = true;
        const url = FileSource.canPlayOgg() ? this.ogg : this.m4a;
        fetch(url)
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.arrayBuffer();
            })
            // 用回调形式：旧版 Safari 的 decodeAudioData 不返回 Promise
            // 现代浏览器传了回调也会返回 Promise，失败时它也会被拒；这里吞掉，错误由 fail 回调走下面的 catch
            .then(data => new Promise<AudioBuffer>((ok, fail) => {
                const p: any = ctx.decodeAudioData(data, ok, fail);
                if (p && p.catch) p.catch(() => { });
            }))
            .then(b => { this.buf = b; })
            .catch(e => console.warn(`[Audio] 加载音效 ${url} 失败：`, e));
    }

    buffer(): AudioBuffer | null {
        return this.buf;
    }

    private static oggOk: boolean | null = null;
    /** 浏览器能否播放 OGG Vorbis（iOS Safari 不能） */
    private static canPlayOgg(): boolean {
        if (FileSource.oggOk === null) {
            const el = typeof document !== "undefined" ? document.createElement("audio") : null;
            FileSource.oggOk = !!el && el.canPlayType('audio/ogg; codecs="vorbis"') !== "";
        }
        return FileSource.oggOk;
    }
}

function defaultCreateElement(): HTMLAudioElement | null {
    return typeof document !== "undefined" && document.createElement ? document.createElement("audio") : null;
}

function defaultNow(): number {
    const p: any = typeof performance !== "undefined" ? performance : null;
    return (p && typeof p.now === "function" ? p.now() : Date.now()) / 1000;
}

/** 按清单的来源定义建来源对象 */
function createSource(def: SfxSourceDef): SfxSource | null {
    if (def.kind === "synth") return new SynthSource(def.params);
    if (def.kind === "file") return new FileSource(def.ogg, def.m4a);
    return null;
}

export class AudioSystem {
    private ctx: AudioContext | null = null;
    /** 已经试过创建 AudioContext 并且失败（没有 WebAudio）：之后不再尝试 */
    private unsupported = false;
    private master: GainNode | null = null;
    private groups: { [g in SfxGroup]: GainNode | null } = { sfx: null, music: null, ambient: null };
    private volumes: { [g in VolumeGroup]: number } = { master: 1, sfx: 1, music: 1, ambient: 1 };
    private entries = new Map<string, Entry>();
    private voices: Voice[] = [];
    /** 淡出中的播放（环形，固定 MAX_VOICES 条）。写满时最早的一条直接断开 */
    private fading: Fading[] = [];
    private fadingNext = 0;
    private prepared = false;
    private gestureTarget: GestureTarget | null;
    private createContext: () => AudioContext | null;
    private unregisterDebug: () => void = () => { };
    /** 统计（DEBUG 读数）：播放、去重丢弃、上限替换、上限丢弃 */
    private stats = { played: 0, deduped: 0, stolen: 0, dropped: 0 };
    private warnedIds = new Set<string>();
    private fallback: ElementFallback | null;
    /** 元素模式：没有 WebAudio、有 fallback，解锁时建好了 audio 元素 */
    private elementMode = false;

    constructor(list: readonly SfxDef[], opts: AudioOptions = {}) {
        this.createContext = opts.createContext || defaultCreateContext;
        this.fallback = opts.fallback || null;
        for (const def of list) {
            if (this.entries.has(def.id)) console.warn(`[Audio] 音效 ID 重复：${def.id}，后一条覆盖前一条`);
            const dur = def.source.kind === "synth" ? synthDuration(def.source.params) : 1;
            this.entries.set(def.id, { def, source: createSource(def.source), last: -Infinity, url: null, dur });
        }
        for (let i = 0; i < MAX_VOICES; i++) {
            this.voices.push({ id: "", priority: 0, start: 0, end: 0, src: null, gain: null, el: null, elUrl: "" });
            this.fading.push({ src: null, gain: null });
        }
        this.gestureTarget = opts.gestureTarget === undefined ? defaultGestureTarget() : opts.gestureTarget;
        if (this.gestureTarget) for (const t of GESTURE_EVENTS) this.gestureTarget.addEventListener(t, this.onGesture, true);
        if (opts.debug !== false) this.unregisterDebug = registerReadout("音频", () => this.describe());
    }

    /** 当前状态：none（还没创建）、unsupported（没有 WebAudio）、element（audio 元素后备）、suspended / running / interrupted / closed */
    get state(): string {
        if (this.elementMode) return "element";
        if (this.unsupported) return "unsupported";
        return this.ctx ? this.ctx.state : "none";
    }

    /** 是否能出声 */
    get running(): boolean {
        return !!this.ctx && this.ctx.state === "running";
    }

    /**
     * 解锁：创建（如果还没有）并 resume AudioContext。手势监听会自动调用；也可以在自己的点击回调里手动调。
     * 必须在用户手势的同步回调里调用，手机浏览器才会放行。
     */
    unlock(): void {
        if (this.unsupported || this.elementMode) return;
        if (!this.ctx && !this.initContext()) { this.initElements(); return; }
        const ctx = this.ctx;
        if (ctx.state !== "running") {
            // iOS：在手势里播一个 1 采样的静音缓冲，老版本 Safari 靠这个才真正解锁
            try {
                const src = ctx.createBufferSource();
                src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
                src.connect(ctx.destination);
                src.start(0);
            } catch (e) { /* 忽略：只是解锁辅助 */ }
            const p: any = ctx.resume();
            if (p && p.then) p.then(() => this.prepareAll(), (e: unknown) => console.warn("[Audio] resume 失败：", e));
        }
        if (ctx.state === "running") this.prepareAll();
    }

    /**
     * 按 ID 播放。返回是否真的播出（测试用；调用方不需要关心）。
     * 不播的情况：还没解锁、没有 WebAudio、ID 不存在（第一次警告一次）、0.05 秒内播过、上限已满且都是更高优先级、来源还没准备好。
     */
    play(id: string, opts?: PlayOpts): boolean {
        if (!this.running && !this.elementMode) return false;
        const e = this.entries.get(id);
        if (!e) {
            if (!this.warnedIds.has(id)) { this.warnedIds.add(id); console.warn(`[Audio] 未登记的音效 ID：${id}`); }
            return false;
        }
        if (this.elementMode) return this.playElement(e, opts);
        const ctx = this.ctx, now = ctx.currentTime;
        if (now - e.last < DEDUPE_SEC) { this.stats.deduped++; return false; }
        const buf = e.source ? e.source.buffer(ctx) : null;
        if (!buf) return false;
        const priority = e.def.priority || 0;
        const v = this.pickVoice(now, priority);
        if (!v) { this.stats.dropped++; return false; }

        // opts 的音量、变调不是有限数时按默认值（音量 1、变调 0）处理，和 setVolume 一样不让坏值进 AudioParam
        let semi = finiteOr(opts && opts.pitch, 0);
        if (e.def.pitchVar > 0) semi += (Math.random() * 2 - 1) * e.def.pitchVar;   // 音效变调：纯表现，允许 Math.random（计划 §3.1 第 1 条）
        const rate = Math.pow(SEMITONE, semi);
        const vol = e.def.volume * finiteOr(opts && opts.volume, 1);
        try {
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = rate;
            const gain = ctx.createGain();
            gain.gain.value = vol;
            src.connect(gain);
            gain.connect(this.groups[e.def.group]);
            src.onended = this.onEnded;
            src.start(now);
            v.id = id; v.priority = priority; v.start = now; v.end = now + buf.duration / rate;
            v.src = src; v.gain = gain;
        } catch (err) {
            console.warn(`[Audio] 播放 ${id} 失败：`, err);
            return false;
        }
        e.last = now;
        this.stats.played++;
        return true;
    }

    /** 设置分组音量（0~1）。没解锁时先记下，解锁后生效 */
    setVolume(group: VolumeGroup, v: number): void {
        // NaN / Infinity（例如坏存档）直接忽略：浏览器给 AudioParam 赋非有限数会抛 TypeError
        if (typeof v !== "number" || !isFinite(v)) return;
        const x = Math.max(0, Math.min(1, v));
        this.volumes[group] = x;
        const node = group === "master" ? this.master : this.groups[group];
        if (node) node.gain.value = x;
    }

    getVolume(group: VolumeGroup): number {
        return this.volumes[group];
    }

    /** 正在响的声音数量 */
    activeVoices(): number {
        if (!this.ctx && !this.elementMode) return 0;
        const now = this.now();
        let n = 0;
        for (const v of this.voices) if (v.end > now) n++;
        return n;
    }

    /** 清单里有没有这个 ID */
    has(id: string): boolean {
        return this.entries.has(id);
    }

    /**
     * AudioContext（任务 4.10 加：core/Music 把音乐接进同一个音频图）。还没解锁创建、没有 WebAudio、已销毁时为 null。
     * 只读用途：调用方不要 close / suspend 它
     */
    get context(): AudioContext | null {
        return this.ctx;
    }

    /** 分组的输入节点（任务 4.10 加：音乐接到 "music" 分组，受 master × music 音量控制）。还没创建时为 null */
    groupInput(group: SfxGroup): AudioNode | null {
        return this.groups[group];
    }

    /** DEBUG 读数 */
    describe(): string {
        const s = this.stats;
        return `${this.state} 声部 ${this.activeVoices()}/${MAX_VOICES} 播放 ${s.played} 去重 ${s.deduped} 替换 ${s.stolen} 丢弃 ${s.dropped}`;
    }

    /** 移除手势监听、停止所有声音、关闭 AudioContext */
    destroy(): void {
        if (this.gestureTarget) for (const t of GESTURE_EVENTS) this.gestureTarget.removeEventListener(t, this.onGesture, true);
        this.gestureTarget = null;
        this.unregisterDebug();
        for (const v of this.voices) {
            this.stopVoice(v, 0);
            if (v.el) {
                try { v.el.pause(); v.el.removeAttribute("src"); v.el.load(); } catch (e) { /* 忽略 */ }
                v.el = null; v.elUrl = "";
            }
        }
        this.elementMode = false;
        for (const f of this.fading) disconnectPair(f.src, f.gain);
        if (this.ctx) {
            try { this.ctx.close(); } catch (e) { /* 忽略 */ }
        }
        this.ctx = null;
        this.unsupported = true;   // 销毁后不再出声
    }

    /**
     * 源节点结束（自然播完或被 stop）：断开这次播放的源和增益。固定的成员函数，所有源节点共用。
     * 先在正在响的槽位里找（找到就清空槽位），再在淡出记录里找；都找不到说明已经断开过，什么都不做。
     */
    private onEnded = (ev: Event) => {
        const src = ev && (ev.target as AudioBufferSourceNode);
        if (!src) return;
        for (const v of this.voices) {
            if (v.src === src) {
                disconnectPair(v.src, v.gain);
                v.src = null; v.gain = null; v.end = 0; v.id = "";
                return;
            }
        }
        for (const f of this.fading) {
            if (f.src === src) {
                disconnectPair(f.src, f.gain);
                f.src = null; f.gain = null;
                return;
            }
        }
    };

    /** 当前时间（秒）：WebAudio 用 ctx 时间，元素模式用 fallback.now */
    private now(): number {
        if (this.ctx) return this.ctx.currentTime;
        return this.fallback && this.fallback.now ? this.fallback.now() : defaultNow();
    }

    /** 没有 WebAudio 时：有 fallback 就建 16 个 audio 元素（在手势里建），进入元素模式 */
    private initElements(): void {
        const fb = this.fallback;
        if (!fb || this.elementMode) return;
        const create = fb.createElement || defaultCreateElement;
        let n = 0;
        for (const v of this.voices) {
            try { v.el = create(); } catch (e) { v.el = null; }
            if (v.el) n++;
        }
        if (!n) return;
        this.entries.forEach(e => {
            try { e.url = fb.url(e.def); } catch (err) { e.url = null; }
        });
        this.elementMode = true;
        this.unsupported = false;
        console.warn("[Audio] 没有 WebAudio，音效改用 audio 元素播放预先导出的文件");
    }

    /** 元素模式的播放：规则同 WebAudio（去重、上限、优先级替换），被替换的直接停 */
    private playElement(e: Entry, opts?: PlayOpts): boolean {
        if (!e.url) return false;
        const now = this.now();
        if (now - e.last < DEDUPE_SEC) { this.stats.deduped++; return false; }
        const priority = e.def.priority || 0;
        const v = this.pickElement(now, priority);
        if (!v) { this.stats.dropped++; return false; }
        let semi = finiteOr(opts && opts.pitch, 0);
        if (e.def.pitchVar > 0) semi += (Math.random() * 2 - 1) * e.def.pitchVar;   // 纯表现，允许 Math.random
        const rate = Math.pow(SEMITONE, semi);
        const g = this.volumes.master * this.volumes[e.def.group];
        const vol = Math.max(0, Math.min(1, e.def.volume * finiteOr(opts && opts.volume, 1) * g));
        const el = v.el;
        try {
            if (v.elUrl !== e.url) {
                // 先 src 后 loop：LayaNative 设置 src 时会重建播放器
                el.src = e.url;
                el.loop = false;
                v.elUrl = e.url;
            } else {
                el.pause();
                el.currentTime = 0;
            }
            el.volume = vol;
            el.playbackRate = rate;
            const p: any = el.play();
            if (p && typeof p.catch === "function") p.catch(() => { /* 没有手势、文件缺失：这一下不响 */ });
        } catch (err) {
            console.warn(`[Audio] 播放 ${e.def.id} 失败：`, err);
            return false;
        }
        v.id = e.def.id; v.priority = priority; v.start = now; v.end = now + e.dur / rate;
        e.last = now;
        this.stats.played++;
        return true;
    }

    /** 元素模式找声部：先找空闲的；满了替换优先级不高于 priority 的里面最老的（直接停） */
    private pickElement(now: number, priority: number): Voice | null {
        let oldest: Voice | null = null;
        for (const v of this.voices) {
            if (!v.el) continue;
            if (v.end <= now) return v;
            if (v.priority <= priority && (!oldest || v.start < oldest.start)) oldest = v;
        }
        if (oldest) {
            try { oldest.el.pause(); } catch (e) { /* 忽略 */ }
            oldest.end = 0;
            this.stats.stolen++;
        }
        return oldest;
    }

    /** 手势回调：已经在响就什么都不做（监听一直保留，iOS 打断后要靠下一次手势恢复） */
    private onGesture = () => {
        if (!this.running) this.unlock();
    };

    /** 创建 AudioContext 和分组节点。失败返回 false，并标记为不支持 */
    private initContext(): boolean {
        let ctx: AudioContext | null = null;
        try { ctx = this.createContext(); } catch (e) { ctx = null; }
        if (!ctx) {
            this.unsupported = true;
            console.warn("[Audio] 当前环境没有 WebAudio，音效关闭");
            return false;
        }
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.volumes.master;
        this.master.connect(ctx.destination);
        const gs: SfxGroup[] = ["sfx", "music", "ambient"];
        for (const g of gs) {
            const node = ctx.createGain();
            node.gain.value = this.volumes[g];
            node.connect(this.master);
            this.groups[g] = node;
        }
        return true;
    }

    /** 第一次能出声时准备全部来源（合成音效在这里渲染缓存；12 个短音效，一次做完） */
    private prepareAll(): void {
        if (this.prepared || !this.ctx) return;
        this.prepared = true;
        this.entries.forEach(e => {
            try {
                if (e.source) e.source.prepare(this.ctx);
            } catch (err) {
                console.warn(`[Audio] 准备音效 ${e.def.id} 失败：`, err);
                e.source = null;
            }
        });
    }

    /** 找一个声部：先找空闲的；满了就替换优先级不高于 priority 的里面最老的；都比它高返回 null */
    private pickVoice(now: number, priority: number): Voice | null {
        let oldest: Voice | null = null;
        for (const v of this.voices) {
            if (v.end <= now) {
                // 已经按时长播完、但 onended 还没到：节点已经不出声，直接断开，旧回调到达时找不到它，什么都不做
                if (v.src) { disconnectPair(v.src, v.gain); v.src = null; v.gain = null; }
                return v;
            }
            if (v.priority <= priority && (!oldest || v.start < oldest.start)) oldest = v;
        }
        if (oldest) {
            this.stopVoice(oldest, STEAL_FADE_SEC);
            this.stats.stolen++;
        }
        return oldest;
    }

    /**
     * 停掉一个声部并清空槽位。
     * fade > 0（被替换）：fade 秒内淡出后 stop，节点转到淡出记录，等 onended 再断开；
     * fade = 0（destroy）：立刻 stop 并断开。
     */
    private stopVoice(v: Voice, fade: number): void {
        if (v.src && this.ctx) {
            const t = this.ctx.currentTime;
            try {
                if (fade > 0 && v.gain) {
                    v.gain.gain.cancelScheduledValues(t);
                    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
                    v.gain.gain.linearRampToValueAtTime(0, t + fade);
                }
                v.src.stop(t + fade);
            } catch (e) { /* 已经停了 */ }
            if (fade > 0) {
                const f = this.fading[this.fadingNext];
                // 环形记录写满（同一时刻替换超过 MAX_VOICES 次）：最早那条直接断开，最多少一点淡出
                disconnectPair(f.src, f.gain);
                f.src = v.src; f.gain = v.gain;
                this.fadingNext = (this.fadingNext + 1) % this.fading.length;
            } else {
                disconnectPair(v.src, v.gain);
            }
        }
        v.src = null; v.gain = null; v.end = 0; v.id = "";
    }
}
