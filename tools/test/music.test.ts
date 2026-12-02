/**
 * 任务 4.10 的单元测试：src/core/Music.ts（播放器）、src/game/MusicRouter.ts（选曲）、src/data/Audio.ts 的 MUSIC_LIST。
 * 播放器用假的后端 / 假的 audio 元素 / 假的 AudioContext（只记录调用），验证：交叉淡入淡出的音量曲线、战斗层、
 * 夜晚效果、文件缺失时只警告一次不抛错、手势解锁、按平台选格式。路由用伪造输入，验证规则和区域滞回。
 * 设计数值（3 秒、5 秒、×0.8、20 米）用字面量断言（实现计划 §3.4）。真实浏览器、小游戏里的播放没法在这里验证（未试听）。
 */
import { existsSync } from "node:fs";
import { test, assert, near } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import {
    Music, MusicBackend, MusicVoice, MusicHost, MusicPlatform, WebMusicBackend, ElementVoice,
    stepLevel, fadeCurve, voiceVolume, nightFx, newNightFx, fillImpulse, COMBAT_FADE_IN_SEC, MAIN_FADE_SEC,
    detectMusicPlatform, MiniGameMusicBackend, InnerAudioLike,
} from "../../src/core/Music.ts";
import {
    MUSIC_LIST, REGION_MUSIC_BY_BIOME, MUSIC_RAIN_MUL, MUSIC_AREA_HYSTERESIS, BOSS_MUSIC, HOME_MUSIC, COMBAT_MUSIC,
} from "../../src/data/Audio.ts";
import { Biome, BIOME_COUNT } from "../../src/world/Biome.ts";
import {
    AreaHysteresis, MusicRouter, MusicSink, MusicPlace, MusicInputs, decideMusic, newMusicDecision, regionMusicOf,
} from "../../src/game/MusicRouter.ts";
import { PlayerLife } from "../../src/game/actors/PlayerLife.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";

// ───────── 假对象 ─────────

/** 假轨：记录调用 */
class FakeVoice implements MusicVoice {
    url = "";
    loop = false;
    playing = false;
    volume = 0;
    plays = 0;
    stops = 0;
    gestures = 0;
    constructor(public onError: () => void) { }
    load(url: string, loop: boolean) { this.url = url; this.loop = loop; }
    pauses = 0;
    play() { this.playing = true; this.plays++; }
    pause() { this.playing = false; this.pauses++; }
    stop() { this.playing = false; this.stops++; }
    setVolume(v: number) { this.volume = v; }
    gesture() { this.gestures++; }
    destroy() { }
}

class FakeBackend implements MusicBackend {
    name = "fake";
    voices: FakeVoice[] = [];
    fx: [number, number] | null = null;
    inits = 0;
    constructor(public needsGesture = false, public routed = true, public hasFx = true) { }
    init() { this.inits++; return true; }
    createVoice(onError: () => void) { const v = new FakeVoice(onError); this.voices.push(v); return v; }
    setFx(hz: number, wet: number) { this.fx = [hz, wet]; }
    destroy() { }
}

class FakeHost implements MusicHost {
    context: AudioContext | null = null;
    unlocks = 0;
    vol = { master: 1, music: 1 };
    groupInput() { return null; }
    unlock() { this.unlocks++; }
    getVolume(g: "master" | "music") { return this.vol[g]; }
}

const WEB: MusicPlatform = { kind: "web" };

function make(opts: { needsGesture?: boolean; routed?: boolean; hasFx?: boolean } = {}) {
    const backend = new FakeBackend(opts.needsGesture ?? false, opts.routed ?? true, opts.hasFx ?? true);
    const host = new FakeHost();
    const music = new Music(MUSIC_LIST, host, { platform: WEB, backend, gestureTarget: null, debug: false });
    return { backend, host, music };
}

/** 推进 sec 秒（每帧 0.05 秒） */
function run(m: { update(dt: number): void }, sec: number, dt = 0.05) {
    const n = Math.round(sec / dt);
    for (let i = 0; i < n; i++) m.update(dt);
}

/** 临时替换 console.warn，返回收集到的警告 */
function captureWarn<T>(fn: () => T): { result: T; warns: string[] } {
    const warns: string[] = [];
    const old = console.warn;
    console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); };
    try { return { result: fn(), warns }; } finally { console.warn = old; }
}

// ───────── 纯函数：音量曲线 ─────────

test("音乐：stepLevel 线性推进，3 秒走完 0→1，不越过目标", () => {
    near(stepLevel(0, 1, 1.5, 3), 0.5, 1e-9);
    assert.equal(stepLevel(0.9, 1, 1, 3), 1);
    near(stepLevel(1, 0, 1, 3), 2 / 3, 1e-9);
    assert.equal(stepLevel(0.2, 0, 1, 3), 0);
    assert.equal(stepLevel(0.3, 1, 0, 0), 1, "用时 0 时直接到目标");
    assert.equal(stepLevel(0.3, 1, NaN, 3), 0.3, "坏 dt 当 0");
});

test("音乐：等功率曲线，交叉淡入中点两条轨各 0.707、平方和恒为 1", () => {
    assert.equal(fadeCurve(0), 0);
    assert.equal(fadeCurve(1), 1);
    near(fadeCurve(0.5), Math.SQRT1_2, 1e-9);
    for (let x = 0; x <= 1.0001; x += 0.1) near(fadeCurve(x) ** 2 + fadeCurve(1 - x) ** 2, 1, 1e-9);
    assert.equal(fadeCurve(-1), 0);
    assert.equal(fadeCurve(2), 1);
    near(voiceVolume(0.7, 1, 0.8), 0.56, 1e-9);
    assert.equal(voiceVolume(0.7, 1, NaN), 0);
    assert.equal(voiceVolume(2, 1, 1), 1, "夹在 1 以内");
});

test("音乐：夜晚效果参数（音量 ×0.75、低通 1800 Hz、混响 0.35），白天不处理", () => {
    const fx = nightFx(1, newNightFx());
    near(fx.volumeMul, 0.75, 1e-9);
    near(fx.lowpassHz, 1800, 1e-6);
    near(fx.wet, 0.35, 1e-9);
    nightFx(0, fx);
    assert.equal(fx.volumeMul, 1);
    near(fx.lowpassHz, 20000, 1e-6);
    assert.equal(fx.wet, 0);
    nightFx(0.5, fx);
    near(fx.lowpassHz, Math.sqrt(20000 * 1800), 1e-6, "对数插值");
});

test("音乐：程序生成的冲激响应确定、有界、逐渐衰减", () => {
    const a = fillImpulse(new Float32Array(1000), 3, 7), b = fillImpulse(new Float32Array(1000), 3, 7);
    assert.deepEqual(Array.from(a), Array.from(b));
    let head = 0, tail = 0;
    for (let i = 0; i < 1000; i++) {
        assert.ok(Math.abs(a[i]) <= 1);
        if (i < 100) head += Math.abs(a[i]); else if (i >= 900) tail += Math.abs(a[i]);
    }
    assert.ok(head > tail * 10, `开头 ${head} 应远大于结尾 ${tail}`);
});

// ───────── 播放器：交叉淡入淡出 ─────────

test("音乐：换曲交叉淡入 3 秒；1.5 秒时两条轨各一半，3 秒后旧曲停止", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    const [a, b] = backend.voices;
    assert.equal(music.levelOf(0), 1);
    assert.ok(a.playing);
    assert.equal(a.url, "resources/audio/music/bgm_changfeng.mp3");
    assert.equal(a.loop, true);
    near(a.volume, 0.7, 1e-9);

    music.setMain("bgmChifeng");
    run(music, 1.5);
    near(music.levelOf(0), 0.5, 1e-6);
    near(music.levelOf(1), 0.5, 1e-6);
    near(a.volume, 0.7 * Math.SQRT1_2, 1e-6);
    near(b.volume, 0.7 * Math.SQRT1_2, 1e-6);
    assert.equal(b.url, "resources/audio/music/bgm_chifeng.mp3");
    run(music, 1.5);
    assert.equal(music.levelOf(0), 0);
    assert.equal(music.levelOf(1), 1);
    assert.equal(a.playing, false, "淡出完停止");
    assert.ok(b.playing);
    assert.equal(music.current, "bgmChifeng");
});

test("音乐：淡出途中换回原曲，方向反过来，不从头再淡入", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    music.setMain("bgmChifeng");
    run(music, 1);
    music.setMain("bgmChangfeng");
    near(music.levelOf(0), 2 / 3, 1e-6);
    run(music, 1);
    assert.equal(music.levelOf(0), 1, "1 秒补回剩下的 1/3");
    const a = backend.voices[0];
    assert.equal(a.plays, 1, "原曲没有重新开始");
});

test("音乐：3 秒内连换三首，保留较响的轨淡出，较轻的直接换成新曲", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    music.setMain("bgmChifeng");
    run(music, 1);          // A 0.667↓，B 0.333↑
    music.setMain("bgmHome");
    // 主轨 B（赤枫丘 0.333）比 A（长风原 0.667）轻：家园曲装进 B，A 继续淡出
    assert.equal(music.levelOf(1), 0, "较轻的轨归零装新曲");
    near(music.levelOf(0), 2 / 3, 1e-6, "较响的轨保留、继续淡出");
    run(music, 1);
    assert.ok(backend.voices[1].url.endsWith("bgm_home.mp3"));
    near(music.levelOf(0), 1 / 3, 1e-6);
    near(music.levelOf(1), 1 / 3, 1e-6);
    run(music, 2);
    assert.equal(music.current, "bgmHome");
    assert.ok(backend.voices.some(v => v.playing && v.url.endsWith("bgm_home.mp3")));
    assert.equal(backend.voices.filter(v => v.playing).length, 1, "只剩新曲在放");
});

test("音乐：进入战斗时探索曲和战斗曲交叉淡入（1.5 秒），淡完探索曲暂停；脱战后 3 秒切回，探索曲接着放", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    assert.equal(backend.voices.length, 2, "只有两条主轨，没有叠加层");
    const explore = backend.voices[0], combat = backend.voices[1];
    music.setMain("bgmCombatLayer", COMBAT_FADE_IN_SEC);
    run(music, COMBAT_FADE_IN_SEC / 2);
    near(music.levelOf(0), 0.5, 1e-6, "中途两首都在响");
    near(music.levelOf(1), 0.5, 1e-6);
    assert.ok(explore.playing && combat.playing);
    run(music, COMBAT_FADE_IN_SEC / 2 + 0.05);   // 多一帧：浮点累加可能差一点点
    assert.equal(music.levelOf(1), 1);
    near(combat.volume, 0.6, 1e-9);
    assert.equal(explore.playing, false, "探索曲淡完后暂停");
    assert.equal(explore.pauses, 1);
    assert.equal(explore.stops, 0, "暂停而不是停止：保留播放位置");
    music.setMain("bgmChangfeng", MAIN_FADE_SEC);
    run(music, 1.5);
    near(music.levelOf(0), 0.5, 1e-6);
    assert.ok(explore.playing, "探索曲从暂停处接着放");
    assert.ok(explore.url.endsWith("bgm_changfeng.mp3"), "同一条轨，没有重新加载");
    run(music, 1.55);
    assert.equal(combat.playing, false, "战斗曲淡完后暂停");
    assert.equal(music.levelOf(0), 1);
});

test("音乐：夜晚 3 秒过渡到音量 ×0.75 并设置低通、混响；雨天 ×0.8 乘在音量上", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    music.setMix(1, 0.8);
    run(music, 3);
    near(music.nightAmount, 1, 1e-9);
    near(backend.voices[0].volume, 0.7 * 0.75 * 0.8, 1e-6);
    assert.ok(backend.fx);
    near(backend.fx[0], 1800, 1e-3);
    near(backend.fx[1], 0.35, 1e-6);
});

test("音乐：后端没有效果链时夜晚只降音量；不经分组时自己乘 master × music", () => {
    const { backend, host, music } = make({ routed: false, hasFx: false });
    host.vol.master = 0.5; host.vol.music = 0.5;
    music.setMain("bgmChangfeng");
    music.setMix(1, 1);
    run(music, 3);
    assert.equal(backend.fx, null);
    near(backend.voices[0].volume, 0.7 * 0.75 * 0.25, 1e-6);
});

test("音乐：DEBUG 静音开关把音量写成 0，但照常播放，关掉后恢复", () => {
    const { backend, music } = make();
    music.setMain("bgmChangfeng");
    run(music, 3);
    music.muted = true;
    music.update(0.05);
    assert.equal(backend.voices[0].volume, 0);
    assert.ok(backend.voices[0].playing);
    music.muted = false;
    music.update(0.05);
    near(backend.voices[0].volume, 0.7, 1e-9);
});

test("音乐：切后台回来的大 dt 不会一帧跳完淡入", () => {
    const { music } = make();
    music.setMain("bgmChangfeng");
    music.update(10);
    assert.ok(music.levelOf(0) < 0.1);
});

// ───────── 解锁 ─────────

test("音乐：浏览器手势解锁前不播放、不推进；解锁后在手势里开始并从 0 淡入", () => {
    const { backend, host, music } = make({ needsGesture: true });
    music.setMain("bgmChangfeng");
    music.setMain("bgmChifeng");
    run(music, 5);
    assert.equal(backend.voices.length, 0, "解锁前不建轨");
    assert.equal(music.levelOf(0) + music.levelOf(1), 0);
    music.unlock();
    assert.equal(host.unlocks, 1, "顺带解锁 AudioSystem");
    const playing = backend.voices.filter(v => v.playing);
    assert.equal(playing.length, 1, "手势里立刻开始，不等下一帧");
    assert.ok(playing[0].url.endsWith("bgm_chifeng.mp3"), "只放当前要放的，不补放解锁前的切换");
    assert.equal(playing[0].volume, 0);
    run(music, 1.5);
    near(music.levelOf(music.levelOf(0) > 0 ? 0 : 1), 0.5, 1e-6);
    music.unlock();
    assert.equal(backend.inits, 1, "再次手势不重复初始化");
    assert.ok(backend.voices.every(v => v.gestures === 2), "每次手势都让轨重试");
});

test("音乐：小游戏不需要手势，第一次 update 就开始", () => {
    const { backend, music } = make({ needsGesture: false });
    music.setMain("bgmChangfeng");
    music.update(0.05);
    assert.equal(backend.voices.length, 2);
    assert.ok(backend.voices[0].playing);
});

// ───────── 文件缺失 ─────────

test("音乐：文件加载失败只警告一次、该曲静音、不抛错，其他曲照常", () => {
    const { backend, music } = make();
    const { warns } = captureWarn(() => {
        music.setMain("bgmChangfeng");
        music.update(0.05);
        const a = backend.voices[0];
        a.onError(); a.onError(); a.onError();   // 元素可能报多次错
        assert.equal(a.playing, false);
        run(music, 3);
        assert.equal(a.plays, 1, "失败后不再加载");
        music.setMain("bgmChifeng");
        run(music, 3);
        music.setMain("bgmChangfeng");
        run(music, 3);
    });
    assert.equal(warns.length, 1, warns.join("\n"));
    assert.match(warns[0], /bgmChangfeng/);
    assert.deepEqual(music.failedIds(), ["bgmChangfeng"]);
    assert.ok(backend.voices.some(v => v.url.endsWith("bgm_chifeng.mp3") && v.plays >= 1), "另一首照常放过");
});

test("音乐：未登记的曲目 ID 只警告一次，当作无声", () => {
    const { music } = make();
    const { warns } = captureWarn(() => {
        music.setMain("noSuch");
        music.setMain("bgmChangfeng");
        music.setMain("noSuch");
        run(music, 3);
    });
    assert.equal(warns.length, 1);
    assert.equal(music.current, null);
});

test("音乐：Node 里自动检测（没有 document、wx、tt）所有方法静默返回", () => {
    const host = new FakeHost();
    const m = new Music(MUSIC_LIST, host, { gestureTarget: null, debug: false });
    m.setMain("bgmChangfeng"); m.setMain("bgmCombatLayer", COMBAT_FADE_IN_SEC); m.setMix(1, 0.8);
    m.update(0.1); m.unlock(); m.update(0.1);
    assert.equal(m.isReady, false);
    assert.match(m.describe(), /none/);
    m.destroy();
});

// ── 真实的 ElementVoice / WebMusicBackend，用假元素 ──

class FakeEl {
    src = ""; loop = false; volume = 1; preload = ""; currentTime = 0; paused = true;
    loads = 0;
    listeners = new Map<string, () => void>();
    /** 下一次 play() 的结果：ok、拒绝的错误名 */
    next: "ok" | string = "ok";
    addEventListener(t: string, fn: () => void) { this.listeners.set(t, fn); }
    removeEventListener(t: string) { this.listeners.delete(t); }
    play() {
        if (this.next === "ok") { this.paused = false; return Promise.resolve(); }
        const e = new Error(this.next); e.name = this.next;
        return Promise.reject(e);
    }
    pause() { this.paused = true; }
    load() { this.loads++; }
    /** 模拟放完一遍 */
    end() { this.paused = true; this.fire("ended"); }
    removeAttribute() { this.src = ""; }
    canPlayType() { return "maybe"; }
    fire(t: string) { const f = this.listeners.get(t); if (f) f(); }
}

test("音乐：audio 元素 404（error 事件）和格式不支持（play 拒绝）都只警告一次；没有手势时等下一次手势重试", async () => {
    const els: FakeEl[] = [];
    const host = new FakeHost();
    const backend = new WebMusicBackend(host, () => { const e = new FakeEl(); els.push(e); return e as unknown as HTMLAudioElement; });
    const music = new Music(MUSIC_LIST, host, { platform: WEB, backend, gestureTarget: null, debug: false });
    const { warns } = await (async () => {
        const warns: string[] = [];
        const old = console.warn;
        console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); };
        try {
            music.setMain("bgmChangfeng");
            music.unlock();
            assert.equal(backend.name, "element", "没有 AudioContext：只用 element.volume");
            assert.equal(els.length, 2);
            assert.ok(els.slice(1).every(e => e.loads === 1), "空轨在手势里 load 一次（iOS 解锁元素）");
            const a = els[0];
            assert.equal(a.src, "resources/audio/music/bgm_changfeng.mp3");
            a.fire("error"); a.fire("error");
            run(music, 1);
            // 格式不支持
            els[1].next = "NotSupportedError";
            music.setMain("bgmChifeng");
            music.update(0.05);
            await Promise.resolve(); await Promise.resolve();
            // 没有手势被拒绝：不算失败，下一次手势重试
            for (const e of els) e.next = "NotAllowedError";
            music.setMain("bgmHome");
            music.update(0.05);
            await Promise.resolve(); await Promise.resolve();
            const home = els.find(e => e.src.endsWith("bgm_home.mp3"));
            assert.equal(home.paused, true, "被拒绝：没在放");
            for (const e of els) e.next = "ok";
            music.unlock();
            assert.equal(home.paused, false, "手势里重试成功");
        } finally { console.warn = old; }
        return { warns };
    })();
    assert.equal(warns.length, 2, warns.join("\n"));
    assert.deepEqual(music.failedIds().sort(), ["bgmChangfeng", "bgmChifeng"]);
    music.destroy();
});

test("音乐：audio 元素先设 src 再设 loop（LayaNative 设 src 会重置 loop）；loop 没生效收到 ended 时从头再放", () => {
    const els: FakeEl[] = [];
    const host = new FakeHost();
    const backend = new WebMusicBackend(host, () => {
        const e = new FakeEl();
        // 模拟 LayaNative：设置 src 时把 loop 重置为 false
        let src = "";
        Object.defineProperty(e, "src", { get: () => src, set: (v: string) => { src = v; e.loop = false; } });
        els.push(e);
        return e as unknown as HTMLAudioElement;
    });
    const music = new Music(MUSIC_LIST, host, { platform: WEB, backend, gestureTarget: null, debug: false });
    music.setMain("bgmChangfeng");
    music.unlock();
    const a = els[0];
    assert.equal(a.loop, true, "src 之后设 loop");
    run(music, 1);
    a.loop = false;   // 平台的 loop 不生效
    a.currentTime = 106;
    a.end();
    assert.equal(a.paused, false, "放完一遍后手动从头再放");
    assert.equal(a.currentTime, 0);
    music.destroy();
});

class FakeParam { value = 0; }
class FakeNode {
    out: unknown[] = [];
    connect(n: unknown) { this.out.push(n); return n; }
    disconnect() { this.out.length = 0; }
}
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeAudioCtx {
    sampleRate = 8000;
    sources = 0;
    createGain() { return new FakeGain(); }
    createMediaElementSource() { this.sources++; return new FakeNode(); }
    createBiquadFilter() { const n = new FakeNode() as any; n.type = ""; n.frequency = new FakeParam(); n.Q = new FakeParam(); return n; }
    createConvolver() { const n = new FakeNode() as any; n.buffer = null; return n; }
    createBuffer(c: number, len: number) { const d = [new Float32Array(len), new Float32Array(len)]; return { getChannelData: (i: number) => d[i] }; }
}

test("音乐：有 AudioContext 时元素经 MediaElementSource 接进 music 分组，带低通和混响", () => {
    const ctx = new FakeAudioCtx();
    const group = new FakeGain();
    const host = new FakeHost();
    host.context = ctx as unknown as AudioContext;
    host.groupInput = () => group as unknown as AudioNode;
    const els: FakeEl[] = [];
    const backend = new WebMusicBackend(host, () => { const e = new FakeEl(); els.push(e); return e as unknown as HTMLAudioElement; });
    const music = new Music(MUSIC_LIST, host, { platform: WEB, backend, gestureTarget: null, debug: false });
    music.setMain("bgmChangfeng");
    music.setMix(1, 1);
    music.unlock();
    assert.equal(backend.name, "web-audio");
    assert.ok(backend.hasFx);
    assert.equal(ctx.sources, 2, "两条轨各一个 MediaElementSource（只建一次）");
    assert.equal(group.out.length, 0, "分组节点本身不连到别处（由 AudioSystem 接 master）");
    run(music, 3);
    assert.equal(els[0].volume, 1, "音量走 GainNode，不改 element.volume");
    music.destroy();
});

test("音乐：小游戏后端用 InnerAudioContext，循环、音量乘分组、回到前台恢复播放", () => {
    const made: any[] = [];
    let show: (() => void) | null = null;
    const api = {
        createInnerAudioContext(): InnerAudioLike {
            const a = { src: "", loop: false, volume: 1, plays: 0, playing: false,
                play() { this.plays++; this.playing = true; }, pause() { this.playing = false; },
                stop() { this.playing = false; }, destroy() { },
                onError() { } };
            made.push(a);
            return a;
        },
        onShow(cb: () => void) { show = cb; },
        offShow() { show = null; },
    };
    const host = new FakeHost();
    host.vol.music = 0.5;
    const platform: MusicPlatform = { kind: "minigame", name: "wx", api };
    const music = new Music(MUSIC_LIST, host, { platform, gestureTarget: null, debug: false });
    music.setMain("bgmChangfeng");
    run(music, 3);
    assert.equal(made.length, 2);
    assert.equal(made[0].src, "resources/audio/music/bgm_changfeng.mp3");
    assert.equal(made[0].loop, true);
    near(made[0].volume, 0.7 * 0.5, 1e-6);
    made[0].playing = false;   // 切后台被平台暂停
    show();
    assert.equal(made[0].plays, 2);
    music.destroy();
    assert.equal(show, null);
    assert.ok(new MiniGameMusicBackend("x", api).hasFx === false);
});

// ───────── 平台选格式 ─────────

test("音乐：平台检测（小游戏优先于 document，先查 tt）", () => {
    const doc = { createElement: () => ({}) };
    const inner = { createInnerAudioContext() { return null; } };
    assert.equal(detectMusicPlatform({ document: doc }).kind, "web");
    const tt = detectMusicPlatform({ tt: inner, wx: inner, document: doc });
    assert.equal(tt.kind === "minigame" && tt.name, "tt", "先查 tt");
    assert.equal(detectMusicPlatform({ wx: inner, document: doc }).kind, "minigame", "小游戏优先于适配层模拟的 document");
    assert.equal(detectMusicPlatform({ wx: {}, document: null }).kind, "none");
    const m = new Music(MUSIC_LIST, new FakeHost(), { platform: WEB, backend: new FakeBackend(), gestureTarget: null, debug: false,
        resolveUrl: p => "cdn/" + p });
    m.setMain("bgmHome"); m.update(0.05);
    assert.match(m.describe(), /bgmHome/);
});

// ───────── 清单 ─────────

test("音乐：清单 9 首、文件名同 S4 M1–M5 与 S5 M1–M4、地貌表覆盖全部地貌", () => {
    const ids = MUSIC_LIST.map(m => m.id);
    assert.deepEqual(ids, ["bgmChangfeng", "bgmChifeng", "bgmCombatLayer", "bgmBossRegion", "bgmHome",
        "bgmMingyue", "bgmMiwu", "bgmQixia", "bgmCanglong"]);
    for (const [id, base] of [["bgmChangfeng", "bgm_changfeng"], ["bgmChifeng", "bgm_chifeng"], ["bgmCombatLayer", "bgm_combat_layer"],
        ["bgmBossRegion", "bgm_boss_region"], ["bgmHome", "bgm_home"],
        ["bgmMingyue", "bgm_mingyue"], ["bgmMiwu", "bgm_miwu"], ["bgmQixia", "bgm_qixia"], ["bgmCanglong", "bgm_canglong"]]) {
        const m = MUSIC_LIST.find(x => x.id === id);
        assert.equal(m.file, `resources/audio/music/${base}.mp3`);
        assert.equal(m.loop, true);
        assert.ok(m.volume > 0 && m.volume <= 1);
    }
    assert.equal(REGION_MUSIC_BY_BIOME.length, BIOME_COUNT);
    assert.equal(REGION_MUSIC_BY_BIOME[Biome.Plain], "bgmChangfeng");
    assert.equal(REGION_MUSIC_BY_BIOME[Biome.Maple], "bgmChifeng");
    for (const id of REGION_MUSIC_BY_BIOME) assert.ok(ids.includes(id));
    for (const id of [BOSS_MUSIC, HOME_MUSIC, COMBAT_MUSIC]) assert.ok(ids.includes(id));
    assert.equal(MUSIC_RAIN_MUL, 0.8);
    assert.equal(MUSIC_AREA_HYSTERESIS, 20);
});

test("音乐：地貌表指到的每首区域曲在 assets/ 下都有文件（5.19 复核 23：没有文件会静音，比回退长风原更差）", () => {
    for (const id of new Set(REGION_MUSIC_BY_BIOME)) {
        const m = MUSIC_LIST.find(x => x.id === id);
        assert.ok(existsSync(new URL(`../../assets/${m.file}`, import.meta.url)), `${id} 缺文件 ${m.file}`);
    }
});

// ───────── 路由：决策 ─────────

function inputs(extra: Partial<MusicInputs> = {}): MusicInputs {
    return { biome: Biome.Plain, atHome: false, inTown: false, boss: false, combat: false, night: false, rain: false, ...extra };
}

test("音乐路由：区域曲按地貌（平原长风原、秋丘赤枫丘、湖泊/密林/山谷/高山用 S5 区域曲、其余回退长风原）", () => {
    const d = newMusicDecision();
    assert.equal(decideMusic(inputs(), d).main, "bgmChangfeng");
    assert.equal(decideMusic(inputs({ biome: Biome.Maple }), d).main, "bgmChifeng");
    assert.equal(decideMusic(inputs({ biome: Biome.Lake }), d).main, "bgmMingyue");
    assert.equal(decideMusic(inputs({ biome: Biome.Forest }), d).main, "bgmMiwu");
    assert.equal(decideMusic(inputs({ biome: Biome.Valley }), d).main, "bgmQixia");
    assert.equal(decideMusic(inputs({ biome: Biome.Peak }), d).main, "bgmCanglong");
    assert.equal(decideMusic(inputs({ biome: Biome.Seam }), d).main, "bgmChangfeng");
    assert.equal(regionMusicOf(99), "bgmChangfeng");
    assert.equal(regionMusicOf(NaN), "bgmChangfeng");
    assert.equal(d.combat, false);
    assert.equal(d.night, 0);
    assert.equal(d.volumeMul, 1);
});

test("音乐路由：首领战放首领曲；战斗中切战斗曲（家园里也是）；家园放家园曲；聚落先用区域曲", () => {
    const d = newMusicDecision();
    decideMusic(inputs({ boss: true, combat: true, biome: Biome.Maple }), d);
    assert.equal(d.main, "bgmBossRegion");
    assert.equal(d.combat, true);
    decideMusic(inputs({ combat: true, biome: Biome.Maple }), d);
    assert.equal(d.main, "bgmCombatLayer");
    assert.equal(d.combat, true);
    decideMusic(inputs({ atHome: true }), d);
    assert.equal(d.main, "bgmHome");
    assert.equal(d.combat, false);
    decideMusic(inputs({ atHome: true, combat: true }), d);
    assert.equal(d.main, "bgmCombatLayer");
    decideMusic(inputs({ inTown: true, biome: Biome.Maple }), d);
    assert.equal(d.main, "bgmChifeng", "聚落曲阶段 4 没有，用区域曲");
});

test("音乐路由：夜晚 → 夜晚效果；雨天 → 音量 ×0.8", () => {
    const d = newMusicDecision();
    decideMusic(inputs({ night: true }), d);
    assert.equal(d.night, 1);
    assert.equal(d.volumeMul, 1);
    decideMusic(inputs({ rain: true }), d);
    assert.equal(d.night, 0);
    assert.equal(d.volumeMul, 0.8);
});

// ───────── 路由：滞回 ─────────

/** 假地图：x < 0 是区域 1（平原），x ≥ 0 是区域 2（秋丘） */
function fakeLocate(x: number, _z: number, out: MusicPlace) {
    if (x < 0) { out.key = 1; out.biome = Biome.Plain; } else { out.key = 2; out.biome = Biome.Maple; }
}

test("音乐路由：区域滞回，越界 20 米以内不切，超过才切；回头同样要走 20 米", () => {
    const h = new AreaHysteresis(20);
    const p: MusicPlace = { key: 0, biome: 0 };
    const at = (x: number) => { fakeLocate(x, 0, p); h.feed(x, 0, p); return h.key; };
    assert.equal(at(-50), 1);
    for (let x = -50; x <= -1; x++) at(x);           // 走到边界前 1 米
    assert.equal(at(5), 1);
    assert.equal(at(19), 1, "离原区域最后一点 20 米以内");
    assert.equal(at(-1), 1);
    assert.equal(at(10), 1);
    assert.equal(at(19.5), 2, "超过 20 米才切");
    for (let x = 20; x >= 0; x--) at(x);
    assert.equal(at(-15), 2, "回头也要走 20 米");
    assert.equal(at(-21), 1);
    assert.equal(at(5000), 2, "传送：一帧就切");
});

class FakeSink implements MusicSink {
    log: string[] = [];
    main: string | null = null;
    night = -1; mul = -1;
    setMain(id: string | null, fadeSec: number) { this.setMain2(id, fadeSec); }
    fade = -1;
    setMain2(id: string | null, fadeSec: number) { this.main = id; this.fade = fadeSec; this.log.push(`main ${id}`); }
    setMix(n: number, m: number) { this.night = n; this.mul = m; this.log.push(`mix ${n} ${m}`); }
}

test("音乐路由：交界来回走不抖动，只在确认换区域时切一次曲", () => {
    const sink = new FakeSink();
    const pos = { x: -30, z: 0 };
    const r = new MusicRouter({ music: sink, pos, bossActive: () => false, inCombat: () => false, locate: fakeLocate, noEvents: true });
    r.update();
    assert.equal(sink.main, "bgmChangfeng");
    for (let k = 0; k < 10; k++) {
        for (const x of [-3, 3, 12, 15, -2]) { pos.x = x; r.update(); }
    }
    assert.equal(sink.log.filter(s => s.startsWith("main")).length, 1, sink.log.join(","));
    pos.x = 30; r.update();
    assert.equal(sink.main, "bgmChifeng");
    assert.equal(sink.log.filter(s => s.startsWith("main")).length, 2);
});

test("音乐路由：可选输入不注入时为 false；注入后家园、雨生效", () => {
    const sink = new FakeSink();
    const pos = { x: -30, z: 0 };
    let home = false, rain = false;
    const r1 = new MusicRouter({ music: sink, pos, bossActive: () => false, inCombat: () => false, locate: fakeLocate, noEvents: true });
    r1.update();
    assert.equal(sink.mul, 1);
    const r = new MusicRouter({ music: sink, pos, bossActive: () => false, inCombat: () => false, locate: fakeLocate, noEvents: true,
        atHome: () => home, raining: () => rain, inTown: () => true });
    r.update();
    assert.equal(sink.main, "bgmChangfeng");
    home = true; rain = true; r.update();
    assert.equal(sink.main, "bgmHome");
    assert.equal(sink.mul, 0.8);
});

test("音乐路由：timeOfDay 夜晚 → 夜晚效果，天亮取消", () => {
    const sink = new FakeSink();
    const r = new MusicRouter({ music: sink, pos: { x: -30, z: 0 }, bossActive: () => false, inCombat: () => false, locate: fakeLocate });
    try {
        events.emit("timeOfDay", { period: "night", prev: null });
        r.update();
        assert.equal(sink.night, 1);
        events.emit("timeOfDay", { period: "dawn", prev: "night" });
        r.update();
        assert.equal(sink.night, 0);
        events.emit("timeOfDay", { period: "dusk", prev: "day" });
        r.update();
        assert.equal(sink.night, 0, "黄昏不算夜晚");
    } finally {
        r.destroy();
    }
});

test("音乐路由：接 PlayerLife.outOfCombat，受伤切战斗曲（快速淡入），脱战 5 秒后才切回（3 秒淡入）；首领战换首领曲", () => {
    const player = { maxHp: 300, hp: 300, dead: false, pos: { x: -30, z: 0 }, hurt(d: number) { this.hp -= d; }, revive() { } };
    const life = new PlayerLife({ player, wallet: new Wallet(), spawn: { x: 0, z: 0 }, noEvents: true,
        stats: () => playerStats(1, { atk: 1.6, hp: 1.5, def: 2 }) });
    const sink = new FakeSink();
    let boss = false;
    const r = new MusicRouter({ music: sink, pos: player.pos, bossActive: () => boss, inCombat: () => !life.outOfCombat,
        locate: fakeLocate, noEvents: true });
    r.update();
    assert.equal(sink.main, "bgmChangfeng");
    player.hurt(10); life.onHurt();
    r.update();
    assert.equal(sink.main, "bgmCombatLayer");
    assert.equal(sink.fade, COMBAT_FADE_IN_SEC);
    run({ update: (dt: number) => { life.update(dt); r.update(); } }, 4.9, 0.1);
    assert.equal(sink.main, "bgmCombatLayer", "4.9 秒还在战斗");
    run({ update: (dt: number) => { life.update(dt); r.update(); } }, 0.2, 0.1);
    assert.equal(sink.main, "bgmChangfeng", "脱战 5 秒后切回探索曲");
    assert.equal(sink.fade, MAIN_FADE_SEC);
    boss = true; life.onDealtDamage(); r.update();
    assert.equal(sink.main, "bgmBossRegion");
    assert.equal(sink.fade, COMBAT_FADE_IN_SEC);
    boss = false; r.update();
    assert.equal(sink.main, "bgmCombatLayer", "首领死后还没脱战：切到战斗曲");
    life.destroy();
});

test("音乐：MusicRouter 驱动真实 Music（假后端），帧循环里不抛错", () => {
    const { backend, music } = make();
    const r = new MusicRouter({ music, pos: { x: -30, z: 0 }, bossActive: () => false, inCombat: () => true, locate: fakeLocate, noEvents: true });
    for (let i = 0; i < 100; i++) { r.update(); music.update(0.05); }
    assert.equal(music.current, "bgmCombatLayer");
    assert.equal(backend.voices.filter(v => v.playing).length, 1, "只剩战斗曲在放");
    assert.ok(backend.voices.some(v => v.playing && v.url.endsWith("bgm_combat_layer.mp3")));
});

test("音乐路由：destroy 后不再响应 timeOfDay（规划者补，4.10 复核建议 1）", () => {
    const sink = new FakeSink();
    const r = new MusicRouter({ music: sink, pos: { x: -30, z: 0 }, bossActive: () => false, inCombat: () => false, locate: fakeLocate });
    events.emit("timeOfDay", { period: "day", prev: null });
    r.update();
    assert.equal(sink.night, 0);
    r.destroy();
    const before = events.count("timeOfDay");
    events.emit("timeOfDay", { period: "night", prev: "dusk" });
    assert.equal(sink.night, 0, "destroy 之后夜晚事件不应再改音乐");
    assert.equal(before, 0, "timeOfDay 上不应再有 MusicRouter 的监听");
});
