/**
 * 音频接入层测试（任务 1.9）：被测对象是 src/core/Audio.ts、src/core/SynthSfx.ts、src/data/Audio.ts。
 * 用假的 AudioContext（只记录调用、时间可以手动推进）验证：去重、同时上限 16、分组音量、
 * 没有 WebAudio 时静默降级、解锁前不出声，以及清单里每个 ID 都有合法的合成参数。音色本身无法在这里验证（未试听）。
 */
import { test, assert, near } from "./run.ts";
import { AudioSystem, DEDUPE_SEC, MAX_VOICES, SfxDef, GestureTarget, FileSource } from "../../src/core/Audio.ts";
import { renderSynth, synthDuration, validateSynth, SynthParams } from "../../src/core/SynthSfx.ts";
import { SFX_LIST } from "../../src/data/Audio.ts";

// ───────── 假的 WebAudio ─────────

class FakeParam {
    value = 1;
    ramps: number[] = [];
    cancelScheduledValues() { }
    setValueAtTime(v: number) { this.value = v; }
    linearRampToValueAtTime(v: number) { this.ramps.push(v); }
}
class FakeNode {
    out: FakeNode[] = [];
    disconnects = 0;
    connect(n: FakeNode) { this.out.push(n); return n; }
    disconnect() { this.disconnects++; }
}
class FakeGain extends FakeNode {
    gain = new FakeParam();
}
class FakeBuffer {
    data: Float32Array;
    constructor(public numberOfChannels: number, public length: number, public sampleRate: number) {
        this.data = new Float32Array(length);
    }
    get duration() { return this.length / this.sampleRate; }
    getChannelData() { return this.data; }
}
class FakeSource extends FakeNode {
    buffer: FakeBuffer | null = null;
    playbackRate = new FakeParam();
    started = false;
    stoppedAt = -1;
    onended: ((ev: unknown) => void) | null = null;
    constructor(private ctx: FakeCtx) { super(); }
    start() { this.started = true; this.ctx.started.push(this); }
    stop(t: number) { this.stoppedAt = t; }
    /** 模拟浏览器在源节点结束时派发 ended */
    finish() { if (this.onended) this.onended({ target: this }); }
    /** 这次播放的增益节点 */
    get gainNode() { return this.out[0] as FakeGain; }
}
class FakeCtx {
    sampleRate = 8000;   // 低采样率让合成快一点
    currentTime = 0;
    state = "suspended";
    destination = new FakeNode();
    started: FakeSource[] = [];
    buffersCreated = 0;
    resume() { this.state = "running"; return Promise.resolve(); }
    close() { this.state = "closed"; return Promise.resolve(); }
    createGain() { return new FakeGain(); }
    createBufferSource() { return new FakeSource(this); }
    createBuffer(c: number, len: number, sr: number) { this.buffersCreated++; return new FakeBuffer(c, len, sr); }
}

/** 只有一个短合成音效的清单，便于计算时长 */
const SHORT: SynthParams = { layers: [{ wave: "sine", freq: 440, dur: 1, attack: 0.01, decay: 0.2, gain: 0.5 }] };
function def(id: string, extra: Partial<SfxDef> = {}): SfxDef {
    return { id, group: "sfx", volume: 0.5, pitchVar: 0, source: { kind: "synth", params: SHORT }, ...extra };
}

/** 建一个已经解锁的系统 */
async function make(list: SfxDef[]) {
    const ctx = new FakeCtx();
    const sys = new AudioSystem(list, { createContext: () => ctx as unknown as AudioContext, gestureTarget: null, debug: false });
    sys.unlock();
    await Promise.resolve();   // 等 resume 的 then
    ctx.started.length = 0;    // 去掉 unlock 为 iOS 播的 1 采样静音缓冲
    return { ctx, sys };
}

/** 从源节点沿连接找到它最终接到的分组节点：source → gain → group */
function groupOf(src: FakeSource): FakeGain {
    return (src.out[0] as FakeNode).out[0] as FakeGain;
}

// ───────── Audio ─────────

test("模块在 Node 里 import 不抛异常；没有 WebAudio 时所有方法静默返回", () => {
    const sys = new AudioSystem(SFX_LIST, { gestureTarget: null, debug: false });   // 默认 createContext，Node 里没有 AudioContext
    assert.doesNotThrow(() => sys.unlock());
    assert.equal(sys.state, "unsupported");
    assert.equal(sys.play("hit"), false);
    assert.doesNotThrow(() => sys.setVolume("sfx", 0.3));
    assert.equal(sys.getVolume("sfx"), 0.3);
    assert.equal(sys.activeVoices(), 0);
    assert.doesNotThrow(() => sys.destroy());
});

test("createContext 抛异常或返回 null 时同样静默降级", () => {
    const a = new AudioSystem([def("x")], { createContext: () => { throw new Error("坏了"); }, gestureTarget: null, debug: false });
    a.unlock();
    assert.equal(a.state, "unsupported");
    assert.equal(a.play("x"), false);
    const b = new AudioSystem([def("x")], { createContext: () => null, gestureTarget: null, debug: false });
    b.unlock();
    assert.equal(b.play("x"), false);
});

test("解锁前不出声；第一次手势后创建并 resume，之后能播放", async () => {
    const ctx = new FakeCtx();
    const listeners = new Map<string, () => void>();
    const target: GestureTarget = {
        addEventListener: (t, fn) => { listeners.set(t, fn); },
        removeEventListener: (t) => { listeners.delete(t); },
    };
    let created = 0;
    const sys = new AudioSystem([def("x")], {
        createContext: () => { created++; return ctx as unknown as AudioContext; }, gestureTarget: target, debug: false,
    });
    assert.equal(created, 0, "构造时不创建 AudioContext");
    assert.equal(sys.play("x"), false);
    assert.ok(listeners.has("touchend") && listeners.has("pointerdown"));
    listeners.get("touchend")();
    await Promise.resolve();
    assert.equal(sys.state, "running");
    assert.equal(sys.play("x"), true);
    sys.destroy();
    assert.equal(listeners.size, 0, "destroy 移除手势监听");
});

test("同一 ID 在 0.05 秒内只播一次，不同 ID 互不影响", async () => {
    const { ctx, sys } = await make([def("a"), def("b")]);
    assert.equal(sys.play("a"), true);
    assert.equal(sys.play("a"), false, "同一时刻第二次");
    assert.equal(sys.play("b"), true, "不同 ID 不受影响");
    ctx.currentTime = DEDUPE_SEC * 0.9;
    assert.equal(sys.play("a"), false, "0.05 秒内");
    ctx.currentTime = DEDUPE_SEC + 0.001;
    assert.equal(sys.play("a"), true, "过了 0.05 秒");
    assert.equal(ctx.started.length, 3);
});

test("同时上限 16：满了替换最老的声音", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < MAX_VOICES + 4; i++) list.push(def("s" + i));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < MAX_VOICES; i++) {
        ctx.currentTime = i * 0.01;
        assert.equal(sys.play("s" + i), true);
    }
    assert.equal(sys.activeVoices(), MAX_VOICES);
    ctx.currentTime = 0.2;
    assert.equal(sys.play("s" + MAX_VOICES), true, "满了也能播新的");
    assert.equal(sys.activeVoices(), MAX_VOICES, "数量不超过上限");
    assert.ok(ctx.started[0].stoppedAt >= 0, "最老的被停掉");
    assert.ok(ctx.started.slice(1, MAX_VOICES).every(s => s.stoppedAt < 0), "其他的不受影响");
    ctx.currentTime = 0.21;
    sys.play("s" + (MAX_VOICES + 1));
    assert.ok(ctx.started[1].stoppedAt >= 0, "下一个被替换的是第二老的");
});

test("播完的声部会被回收，不算进上限", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < MAX_VOICES; i++) list.push(def("s" + i));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < MAX_VOICES; i++) sys.play("s" + i);
    assert.equal(sys.activeVoices(), MAX_VOICES);
    ctx.currentTime = synthDuration(SHORT) + 0.01;
    assert.equal(sys.activeVoices(), 0);
});

test("优先级：满了时不替换优先级更高的声音，新的低优先级声音被丢弃", async () => {
    const list: SfxDef[] = [def("low")];
    for (let i = 0; i < MAX_VOICES; i++) list.push(def("hi" + i, { priority: 2 }));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < MAX_VOICES; i++) sys.play("hi" + i);
    assert.equal(sys.play("low"), false);
    assert.ok(ctx.started.every(s => s.stoppedAt < 0));
});

test("分组音量：master 和分组各自是一个增益节点，最终音量 = master × 分组 × 默认音量 × opts.volume", async () => {
    const { ctx, sys } = await make([def("s", { volume: 0.5 }), def("m", { group: "music" })]);
    sys.setVolume("sfx", 0.4);
    sys.setVolume("master", 0.5);
    sys.play("s", { volume: 0.5 });
    sys.play("m");
    const [s, m] = ctx.started;
    const sGain = s.out[0] as FakeGain;
    near(sGain.gain.value, 0.25, 1e-9, "清单 0.5 × opts 0.5");
    const sfx = groupOf(s), music = groupOf(m);
    assert.notEqual(sfx, music, "不同分组接到不同节点");
    near(sfx.gain.value, 0.4, 1e-9);
    near(music.gain.value, 1, 1e-9);
    const master = sfx.out[0] as FakeGain;
    assert.equal(music.out[0], master, "分组都接到 master");
    near(master.gain.value, 0.5, 1e-9);
    assert.equal(master.out[0], ctx.destination);
    sys.setVolume("sfx", 2);
    assert.equal(sys.getVolume("sfx"), 1, "音量钳到 0~1");
});

test("解锁前设的音量在解锁后生效", async () => {
    const ctx = new FakeCtx();
    const sys = new AudioSystem([def("s")], { createContext: () => ctx as unknown as AudioContext, gestureTarget: null, debug: false });
    sys.setVolume("sfx", 0.3);
    sys.unlock();
    await Promise.resolve();
    ctx.started.length = 0;
    sys.play("s");
    near(groupOf(ctx.started[0]).gain.value, 0.3, 1e-9);
});

test("变调：pitchVar = 0 时 playbackRate 为 1；opts.pitch = 12 时为 2；pitchVar 内的随机变调不超过范围", async () => {
    const { ctx, sys } = await make([def("a"), def("b", { pitchVar: 2 })]);
    sys.play("a");
    near(ctx.started[0].playbackRate.value, 1, 1e-9);
    ctx.currentTime = 1;
    sys.play("a", { pitch: 12 });
    near(ctx.started[1].playbackRate.value, 2, 1e-9);
    for (let i = 0; i < 50; i++) {
        ctx.currentTime = 2 + i;
        sys.play("b");
        const r = ctx.started[ctx.started.length - 1].playbackRate.value;
        assert.ok(r >= Math.pow(2, -2 / 12) - 1e-9 && r <= Math.pow(2, 2 / 12) + 1e-9, `rate ${r}`);
    }
});

test("合成结果缓存：同一音效多次播放只建一个 AudioBuffer", async () => {
    const { ctx, sys } = await make([def("a"), def("b")]);
    const afterPrepare = ctx.buffersCreated;
    for (let i = 0; i < 10; i++) { ctx.currentTime = i; sys.play("a"); sys.play("b"); }
    assert.equal(ctx.buffersCreated, afterPrepare, "播放时不再新建缓冲");
    assert.equal(ctx.started[0].buffer, ctx.started[2].buffer);
});

test("未登记的 ID 返回 false，不抛异常", async () => {
    const { sys } = await make([def("a")]);
    assert.equal(sys.play("nope"), false);
});

// ───────── 合成器和清单 ─────────

test("清单：ID 唯一、至少包含任务要求的 12 种，每条都有合法的合成参数", () => {
    const ids = SFX_LIST.map(d => d.id);
    assert.equal(new Set(ids).size, ids.length, "ID 唯一");
    const required = ["bowDraw", "arrowRelease", "chargeFull", "perfectShot", "hit", "hitCrit", "hitPierce",
        "monsterHurt", "monsterDeath", "playerHurt", "levelUp", "coinPickup"];
    for (const id of required) assert.ok(ids.indexOf(id as never) >= 0, `缺少 ${id}`);
    for (const d of SFX_LIST) {
        assert.ok(d.volume > 0 && d.volume <= 1, `${d.id} 音量`);
        assert.ok(d.pitchVar >= 0 && d.pitchVar <= 12, `${d.id} 变调范围`);
        assert.ok(["sfx", "music", "ambient"].indexOf(d.group) >= 0, `${d.id} 分组`);
        assert.equal(d.source.kind, "synth", `${d.id} 第一批应为合成`);
        if (d.source.kind === "synth") assert.deepEqual(validateSynth(d.source.params), [], `${d.id} 合成参数`);
    }
});

test("清单里每个音效都能渲染：非空、无 NaN、峰值归一到 0.8、开头和结尾接近 0（无爆音）", () => {
    const sr = 44100;
    for (const d of SFX_LIST) {
        if (d.source.kind !== "synth") continue;
        const data = renderSynth(d.source.params, sr);
        near(data.length / sr, synthDuration(d.source.params), 1 / sr + 1e-9, `${d.id} 长度`);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
            assert.ok(Number.isFinite(data[i]), `${d.id} 第 ${i} 个采样不是有限数`);
            peak = Math.max(peak, Math.abs(data[i]));
        }
        near(peak, 0.8, 1e-6, `${d.id} 峰值`);
        assert.ok(Math.abs(data[0]) < 0.05, `${d.id} 开头 ${data[0]}`);
        assert.ok(Math.abs(data[data.length - 1]) < 0.05, `${d.id} 结尾 ${data[data.length - 1]}`);
    }
});

test("合成是确定性的：同样参数两次渲染完全相同", () => {
    const p = SFX_LIST[0].source.kind === "synth" ? SFX_LIST[0].source.params : SHORT;
    assert.deepEqual(renderSynth(p, 22050), renderSynth(p, 22050));
});

test("validateSynth 能发现错误参数", () => {
    assert.ok(validateSynth({ layers: [] }).length > 0);
    assert.ok(validateSynth({ layers: [{ wave: "sine", freq: 5, dur: 0.1, attack: 0, decay: 0.1, gain: 0.5 }] }).length > 0, "频率太低");
    assert.ok(validateSynth({ layers: [{ wave: "sine", freq: 440, dur: 0.1, attack: 0.5, decay: 0.1, gain: 0.5 }] }).length > 0, "attack > dur");
    assert.ok(validateSynth({ layers: [{ wave: "noise", freq: 440, dur: 0.1, attack: 0, decay: 0.1, gain: 0.5 }] }).length > 0, "noise 带 freq");
    assert.ok(validateSynth({ layers: [{ wave: "sine", freq: 440, dur: 3, attack: 0, decay: 0.1, gain: 0.5 }] }).length > 0, "太长");
    assert.deepEqual(validateSynth(SHORT), []);
});

// ───────── 退回后补充（复核问题 1、2、3、4、5） ─────────

test("设计 22 §4.2 的字面量：上限 16 个、去重 0.05 秒，含边界", async () => {
    assert.equal(MAX_VOICES, 16);
    assert.equal(DEDUPE_SEC, 0.05);
    // 上限：前 16 个都能播且不替换任何声音；第 17 个替换最老的，活动数仍为 16
    const list: SfxDef[] = [];
    for (let i = 0; i < 17; i++) list.push(def("v" + i));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < 16; i++) {
        ctx.currentTime = i * 0.001;
        assert.equal(sys.play("v" + i), true, `第 ${i + 1} 个`);
    }
    assert.equal(sys.activeVoices(), 16);
    assert.ok(ctx.started.every(x => x.stoppedAt < 0), "16 个以内不替换");
    ctx.currentTime = 0.02;
    assert.equal(sys.play("v16"), true, "第 17 个");
    assert.equal(sys.activeVoices(), 16);
    assert.ok(ctx.started[0].stoppedAt >= 0, "第 17 个替换了最老的");
    assert.equal(ctx.started.filter(x => x.stoppedAt >= 0).length, 1, "只替换一个");
    // 去重：0.049 秒被拒，0.051 秒放行
    const d = await make([def("a")]);
    d.ctx.currentTime = 10;
    assert.equal(d.sys.play("a"), true);
    d.ctx.currentTime = 10.049;
    assert.equal(d.sys.play("a"), false, "0.049 秒内");
    d.ctx.currentTime = 10.051;
    assert.equal(d.sys.play("a"), true, "0.051 秒后");
});

test("自然播完：源和增益节点都 disconnect，槽位清空；重复的 ended 不再断开", async () => {
    const { ctx, sys } = await make([def("a")]);
    sys.play("a");
    const s0 = ctx.started[0];
    assert.equal(s0.disconnects, 0);
    s0.finish();
    assert.equal(s0.disconnects, 1);
    assert.equal(s0.gainNode.disconnects, 1);
    s0.finish();
    assert.equal(s0.disconnects, 1);
    assert.equal(sys.activeVoices(), 0, "ended 后槽位清空");
});

test("被替换：先 ramp 到 0 再 stop，ended 后断开旧节点，不误断占用同一槽位的新节点", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < 17; i++) list.push(def("v" + i));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < 16; i++) { ctx.currentTime = i * 0.001; sys.play("v" + i); }
    ctx.currentTime = 0.1;
    sys.play("v16");
    const old = ctx.started[0], fresh = ctx.started[16];
    assert.deepEqual(old.gainNode.gain.ramps, [0], "淡出到 0");
    assert.ok(old.stoppedAt > ctx.currentTime, "淡出之后才 stop");
    assert.equal(old.disconnects, 0, "淡出期间还连着");
    old.finish();
    assert.equal(old.disconnects, 1);
    assert.equal(old.gainNode.disconnects, 1);
    assert.equal(fresh.disconnects, 0, "新节点不受影响");
    assert.equal(fresh.gainNode.disconnects, 0);
    assert.equal(sys.activeVoices(), 16, "新声音仍占着槽位");
    fresh.finish();
    assert.equal(fresh.disconnects, 1);
});

test("槽位按时长判定空闲后被复用、旧节点的 ended 晚到：旧节点已断开，新节点不被误断", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < 16; i++) list.push(def("v" + i));
    list.push(def("late", { source: { kind: "synth", params: { layers: [{ wave: "sine", freq: 440, dur: 0.1, attack: 0.01, decay: 0.05, gain: 0.5 }] } } }));
    list.push(def("next"));
    const { ctx, sys } = await make(list);
    // 15 个长声音 + 1 个短声音占满 16 个槽位
    for (let i = 0; i < 15; i++) sys.play("v" + i);
    sys.play("late");
    const late = ctx.started[15];
    ctx.currentTime = 0.2;   // 短声音已按时长播完，ended 还没派发
    sys.play("next");
    const next = ctx.started[16];
    assert.ok(late.stoppedAt < 0, "复用的是空闲槽位，不是替换");
    assert.equal(late.disconnects, 1, "复用槽位时直接断开播完的旧节点");
    late.finish();   // 旧回调晚到
    assert.equal(late.disconnects, 1);
    assert.equal(next.disconnects, 0, "新节点不被误断");
    assert.equal(next.gainNode.disconnects, 0);
    assert.equal(sys.activeVoices(), 16);
});

test("destroy 断开所有正在响和淡出中的节点", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < 17; i++) list.push(def("v" + i));
    const { ctx, sys } = await make(list);
    for (let i = 0; i < 17; i++) { ctx.currentTime = i * 0.001; sys.play("v" + i); }
    sys.destroy();
    assert.ok(ctx.started.every(x => x.disconnects === 1 && x.gainNode.disconnects === 1));
});

test("setVolume 遇到 NaN、Infinity 时忽略", async () => {
    const { ctx, sys } = await make([def("s")]);
    sys.setVolume("sfx", 0.4);
    sys.setVolume("sfx", NaN);
    sys.setVolume("master", Infinity);
    sys.setVolume("master", -Infinity);
    assert.equal(sys.getVolume("sfx"), 0.4);
    assert.equal(sys.getVolume("master"), 1);
    sys.play("s");
    near(groupOf(ctx.started[0]).gain.value, 0.4, 1e-9);
    near((groupOf(ctx.started[0]).out[0] as FakeGain).gain.value, 1, 1e-9);
});

test("iOS 打断：state 变成 interrupted / suspended 后，下一次手势再 resume，不重复创建 context", async () => {
    const ctx = new FakeCtx();
    const listeners = new Map<string, () => void>();
    const target: GestureTarget = {
        addEventListener: (t, fn) => { listeners.set(t, fn); },
        removeEventListener: (t) => { listeners.delete(t); },
    };
    let created = 0;
    const sys = new AudioSystem([def("x")], {
        createContext: () => { created++; return ctx as unknown as AudioContext; }, gestureTarget: target, debug: false,
    });
    listeners.get("touchend")();
    await Promise.resolve();
    assert.equal(sys.state, "running");
    for (const st of ["interrupted", "suspended"]) {
        ctx.state = st;
        assert.equal(sys.play("x"), false, `${st} 时不出声`);
        listeners.get("pointerdown")();
        await Promise.resolve();
        assert.equal(sys.state, "running", `${st} 后手势恢复`);
        ctx.currentTime += 1;
        assert.equal(sys.play("x"), true);
    }
    assert.equal(created, 1);
    sys.destroy();
});

test("FileSource：decodeAudioData 同时调失败回调并返回被拒的 Promise 时，没有未处理的 rejection", async () => {
    const g = globalThis as any;
    const oldFetch = g.fetch;
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => { unhandled.push(e); };
    const oldWarn = console.warn;
    const proc = g.process;
    proc.on("unhandledRejection", onUnhandled);
    console.warn = () => { };
    try {
        g.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) });
        const ctx = {
            decodeAudioData(_d: ArrayBuffer, _ok: unknown, fail: (e: unknown) => void) {
                const err = new Error("解码失败");
                fail(err);
                return Promise.reject(err);
            },
        };
        const src = new FileSource("a.ogg", "a.m4a");
        src.prepare(ctx as unknown as BaseAudioContext);
        await new Promise(r => setTimeout(r, 20));
        assert.equal(src.buffer(), null);
        assert.equal(unhandled.length, 0);
    } finally {
        g.fetch = oldFetch;
        console.warn = oldWarn;
        proc.off("unhandledRejection", onUnhandled);
    }
});

// ───────── 1.10b 补充（计划修订 #67 ③④） ─────────

test("淡出记录写满：同一时刻连续替换 20 次、ended 都没到，最早 4 条被断开，其余仍在淡出，连着的源不超过 32 个", async () => {
    const list: SfxDef[] = [];
    for (let i = 0; i < 36; i++) list.push(def("v" + i));
    const { ctx, sys } = await make(list);
    // 先占满 16 个槽位（时长 1 秒，0.5 秒时都还在响）
    for (let i = 0; i < 16; i++) { ctx.currentTime = i * 0.001; assert.equal(sys.play("v" + i), true); }
    // 同一时刻再播 20 个：每个都替换一个，被替换的进淡出记录；ended 一直不派发
    ctx.currentTime = 0.5;
    for (let i = 16; i < 36; i++) assert.equal(sys.play("v" + i), true, `第 ${i + 1} 个`);
    const s = ctx.started;
    assert.equal(s.length, 36);
    // 共替换 20 次：前 16 次替换原来的 16 个（s[0..15]，按开始时间从老到新），之后 4 次替换本轮播的。
    // 淡出记录 16 条：写到第 17 条时覆盖第 1 条（s[0]），……，第 20 条覆盖第 4 条（s[3]）
    assert.equal(s.filter(x => x.stoppedAt >= 0).length, 20, "替换了 20 次");
    for (let i = 0; i < 4; i++) {
        assert.equal(s[i].disconnects, 1, `s[${i}] 的源被覆盖时断开`);
        assert.equal(s[i].gainNode.disconnects, 1, `s[${i}] 的增益被覆盖时断开`);
    }
    for (let i = 4; i < 36; i++) {
        assert.equal(s[i].disconnects, 0, `s[${i}] 还在淡出或在响，不能断开`);
        assert.equal(s[i].gainNode.disconnects, 0, `s[${i}] 的增益`);
    }
    const connected = s.filter(x => x.disconnects === 0).length;
    assert.ok(connected <= 32, `连着的源 ${connected} 个，上限 16 个槽位 + 16 条淡出记录`);
    assert.equal(connected, 32);
    // 被覆盖的旧节点的 ended 晚到：不再断开第二次，也不误断别的
    s[0].finish();
    assert.equal(s[0].disconnects, 1);
    assert.equal(s.filter(x => x.disconnects === 0).length, 32);
    // 还在淡出记录里的 16 个（被 stop 过、还没断开）的 ended 到了：各断开一次，不影响正在响的 16 个
    const fading = s.filter(x => x.stoppedAt >= 0 && x.disconnects === 0);
    assert.equal(fading.length, 16);
    for (const f of fading) f.finish();
    for (const f of fading) assert.equal(f.gainNode.disconnects, 1, "ended 后断开");
    assert.equal(sys.activeVoices(), 16);
    assert.equal(s.filter(x => x.disconnects === 0).length, 16);
});

test("play 的 opts.volume、opts.pitch 是 NaN、Infinity 或非 number 时按默认值（音量 1、变调 0）", async () => {
    const { ctx, sys } = await make([def("s", { volume: 0.5 })]);
    const bad: unknown[] = [NaN, Infinity, -Infinity, "0.3", null, {}];
    let t = 0;
    for (const b of bad) {
        ctx.currentTime = t; t += 1;
        assert.equal(sys.play("s", { volume: b as number }), true, `volume ${String(b)}`);
        const src = ctx.started[ctx.started.length - 1];
        near(src.gainNode.gain.value, 0.5, 1e-9, `volume ${String(b)} → 清单默认 0.5 × 1`);
        ctx.currentTime = t; t += 1;
        assert.equal(sys.play("s", { pitch: b as number }), true, `pitch ${String(b)}`);
        near(ctx.started[ctx.started.length - 1].playbackRate.value, 1, 1e-9, `pitch ${String(b)} → rate 1`);
    }
    // 正常值不受影响
    ctx.currentTime = t; t += 1;
    sys.play("s", { volume: 0.4, pitch: 12 });
    const last = ctx.started[ctx.started.length - 1];
    near(last.gainNode.gain.value, 0.2, 1e-9);
    near(last.playbackRate.value, 2, 1e-9);
    ctx.currentTime = t;
    sys.play("s", { volume: 0 });
    near(ctx.started[ctx.started.length - 1].gainNode.gain.value, 0, 1e-9, "音量 0 是合法值，不当成默认");
});

// ───────── 没有 WebAudio：audio 元素后备（LayaNative 的 Android APK） ─────────

class FakeAudioEl {
    src = ""; loop = true; volume = 1; playbackRate = 1; currentTime = 0; preload = "";
    plays = 0; pauses = 0;
    play() { this.plays++; return Promise.resolve(); }
    pause() { this.pauses++; }
    load() { }
    removeAttribute() { this.src = ""; }
}

test("没有 WebAudio 时用 audio 元素播放导出的文件：去重、音量乘分组、16 个上限替换最老的", () => {
    const els: FakeAudioEl[] = [];
    let now = 0;
    const list = [def("a"), def("b", { priority: 1 }), def("nofile")];
    const sys = new AudioSystem(list, {
        createContext: () => null, gestureTarget: null, debug: false,
        fallback: {
            url: d => d.id === "nofile" ? null : `sfx/${d.id}.mp3`,
            createElement: () => { const e = new FakeAudioEl(); els.push(e); return e as unknown as HTMLAudioElement; },
            now: () => now,
        },
    });
    assert.equal(sys.play("a"), false, "解锁前不出声");
    sys.unlock();
    assert.equal(sys.state, "element");
    assert.equal(els.length, MAX_VOICES);
    sys.setVolume("sfx", 0.5);
    assert.equal(sys.play("a"), true);
    assert.equal(els[0].src, "sfx/a.mp3");
    assert.equal(els[0].loop, false, "src 之后设 loop = false");
    near(els[0].volume, 0.5 * 0.5, 1e-9, "清单音量 × 分组");
    assert.equal(sys.play("a"), false, "0.05 秒内去重");
    assert.equal(sys.play("nofile"), false, "没有文件不播");
    now = 0.1;
    for (let i = 0; i < MAX_VOICES - 1; i++) { now += 0.051; assert.equal(sys.play("a"), true); }
    assert.equal(sys.activeVoices(), MAX_VOICES);
    now += 0.051;
    assert.equal(sys.play("b"), true, "满了：替换优先级不高于它的最老的");
    assert.equal(els[0].src, "sfx/b.mp3");
    assert.equal(els[0].pauses, 1);
    now += 2;
    assert.equal(sys.activeVoices(), 0, "按合成时长算，1 秒后都空闲");
    assert.equal(sys.play("a"), true);
    sys.destroy();
    assert.equal(sys.play("a"), false, "销毁后不出声");
});

test("没有 WebAudio 也没有 fallback 时照旧静音", () => {
    const sys = new AudioSystem([def("a")], { createContext: () => null, gestureTarget: null, debug: false });
    sys.unlock();
    assert.equal(sys.state, "unsupported");
    assert.equal(sys.play("a"), false);
});

test("每个合成音效都导出了 MP3（tools/gen/sfx_mp3.py），没有导出的 APK 里会没声", async () => {
    const { existsSync } = await import("node:fs");
    const { SFX_FILE_DIR } = await import("../../src/data/Audio.ts");
    const root = new URL("../../assets/", import.meta.url);
    const missing = SFX_LIST.filter(d => d.source.kind === "synth" && !existsSync(new URL(`${SFX_FILE_DIR}${d.id}.mp3`, root)))
        .map(d => d.id);
    assert.deepEqual(missing, [], "缺少的请运行 C:/Python312/python tools/gen/sfx_mp3.py");
});
