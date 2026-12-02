/**
 * 合成音效导出的第一步：把 SFX_LIST 里每个合成音效渲染成 16 位单声道 PCM，写到 tools/gen/out/sfx_pcm/<ID>.pcm。
 * 第二步由 tools/gen/sfx_mp3.py 编码成 MP3（项目约定音频文件统一用 MP3）。一般直接运行 sfx_mp3.py，它会先调用本脚本。
 *
 * 用法（在 tools/ 下）：npx tsx gen/sfx_pcm.ts
 *
 * 渲染用 core/SynthSfx 的 renderSynth（和运行时同一个函数，结果确定），采样率 SFX_EXPORT_RATE。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderSynth } from "../../src/core/SynthSfx.ts";
import { SFX_LIST } from "../../src/data/Audio.ts";

/** 导出采样率：MP3 编码器开头补的延迟约 1105 个采样，44.1 kHz 下约 25 毫秒 */
export const SFX_EXPORT_RATE = 44100;

const OUT = join(resolve(dirname(fileURLToPath(import.meta.url))), "out", "sfx_pcm");

/** Float32（-1~1）→ 16 位小端 PCM */
export function toPcm16(data: Float32Array): Uint8Array {
    const buf = new ArrayBuffer(data.length * 2);
    const v = new DataView(buf);
    for (let i = 0; i < data.length; i++) {
        const x = Math.max(-1, Math.min(1, data[i]));
        v.setInt16(i * 2, Math.round(x * 32767), true);
    }
    return new Uint8Array(buf);
}

mkdirSync(OUT, { recursive: true });
let n = 0;
for (const d of SFX_LIST) {
    if (d.source.kind !== "synth") continue;
    writeFileSync(join(OUT, `${d.id}.pcm`), toPcm16(renderSynth(d.source.params, SFX_EXPORT_RATE)));
    n++;
}
console.log(`渲染 ${n} 个音效 PCM 到 ${OUT}`);
