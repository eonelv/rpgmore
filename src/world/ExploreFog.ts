/**
 * 场景迷雾（3.9a 补）：没点亮的小地名格子在 3D 场景里显示雾，雾里的怪和标记看不见；跨进格子点亮后这一格的雾 FADE_TIME 秒淡掉。
 *
 * 两种做法，构造时按设备选：
 * - 电脑（有深度贴图格式）：后期处理。遮罩贴图 = 主角周围 ±MASK_HALF 米、每像素 MASK_TEXEL 米的"这里有没有雾"（0~1，淡出时逐帧变小）。
 *   shader 读相机深度图、用逆 VP 矩阵还原每个像素的世界坐标：
 *   ① 表面点所在格子的遮罩值直接盖住（= 1 时完全是雾色，怪物、宝箱、风铃石都看不见）；
 *   ② 从眼睛到表面点沿视线步进 RAY_STEPS 次，累加"遮罩 × 高度衰减"得雾厚度，交界处从亮格子看过去是一道有厚度的雾墙。
 *   两者取大，雾色 = 天气雾色（Weather.currentFogColor，含时段、雨沙变暗），加一点缓慢流动的明暗。
 * - 手机（或没有深度格式）：雾墙。已点亮和没点亮的格子交界线上竖半透明面片，贴图向上流动，底部最浓、顶部透明。
 *   采样点对齐世界网格（WALL_STEP 米），主角走 WALL_REBUILD_MOVE 米或点亮版本变了才重新找交界；每面墙单独淡入淡出。
 *
 * 遮罩的格子编号（placeKeyAt，约 0.4 微秒一次）按像素缓存：主角走出中心 RECENTER_MOVE 米时整格平移，
 * 新露出来的像素每帧最多查 SCAN_BUDGET 个（这些像素在 180 米以外，已经在距离雾里）；跳得太远（传送）时当帧全部查完（约 7 毫秒）。
 *
 * 地面要写进深度图：GroundMesh 的地面 shader 有 ShadowCaster pass。水面是半透明的，不在深度图里（看到的是水底），不影响。
 * NPC 头顶的名字、感叹号是 2D 文字，后期处理盖不到：组装根给 NpcManager.labelHidden 传 fogged（见 Game.ts）。
 *
 * world 层：发现状态只通过 FogSource（PlaceDiscovery 满足）读，不 import game/。
 * 纯函数（遮罩平移、淡出、交界查找）不碰 Laya，tools/test/explorefog.test.ts 测；Laya 的类在构造时才创建。
 */
import { registerToggle } from "../core/Debug";
import { placeKeyAt } from "./Areas";

/** 迷雾来源：小地名格子点亮了没有、点亮列表的版本（game/explore/Discovery 的 PlaceDiscovery 满足） */
export interface FogSource {
    isLit(placeKey: number): boolean;
    readonly version: number;
}

/** 遮罩覆盖主角周围 ±MASK_HALF 米 */
export const MASK_HALF = 256;
/** 遮罩每个像素多少米 */
export const MASK_TEXEL = 4;
/** 遮罩边长（像素） */
export const MASK_SIZE = (MASK_HALF * 2) / MASK_TEXEL;
/** 点亮后雾淡掉的时间（秒） */
export const FADE_TIME = 1.5;
/** 主角离遮罩中心超过这个距离（米）时平移遮罩 */
const RECENTER_MOVE = 64;
/** 每帧最多查多少个新像素的格子编号 */
const SCAN_BUDGET = 2048;
/** 视线步进次数 */
const RAY_STEPS = 12;
/** 视线步进的最远距离（米）：镜头远平面 200 */
const RAY_MAX = 180;
/** 雾层高度（米，从表面点往上，越高越淡） */
const FOG_HEIGHT = 10;
/** 雾的浓度（每米）：在雾里走 30 米约 95% 盖住 */
const FOG_DENSITY = 0.1;

/** 雾墙：交界采样间距（米） */
export const WALL_STEP = 8;
/** 雾墙：主角周围多大范围找交界（米） */
const WALL_RANGE = 72;
/** 雾墙：最多多少面 */
const WALL_MAX = 160;
/** 雾墙：宽（米，比间距多 1 米，相邻的接上）、高（米）、埋进地下多少（米） */
const WALL_W = WALL_STEP + 1;
const WALL_H = 12;
const WALL_SINK = 1.5;
/** 雾墙：底部最浓时的不透明度 */
const WALL_ALPHA = 0.7;
/** 雾墙：主角走多少米重新找交界 */
const WALL_REBUILD_MOVE = 4;
/** 雾墙贴图向上流动的速度（贴图 / 秒） */
const WALL_FLOW = 0.04;

// ───────── 纯函数 ─────────

/** 遮罩左下角（世界坐标，对齐 MASK_TEXEL）：主角在 (x, z) 时 */
export function maskOrigin(x: number, z: number): { x: number; z: number } {
    return {
        x: Math.round((x - MASK_HALF) / MASK_TEXEL) * MASK_TEXEL,
        z: Math.round((z - MASK_HALF) / MASK_TEXEL) * MASK_TEXEL,
    };
}

/** 一帧的淡出：alpha 每秒减 1 / FADE_TIME，到 0 为止 */
export function fadeStep(alpha: number, dt: number): number {
    return alpha <= 0 ? 0 : Math.max(0, alpha - dt / FADE_TIME);
}

/**
 * 遮罩数据（纯数据，不碰 Laya）：每像素的格子编号缓存（NaN = 还没查）和雾的浓度 0~1。
 * 没查过的像素当作有雾（1）：它们在遮罩边上，比镜头远平面还远。
 */
export class FogMaskData {
    readonly keys = new Float64Array(MASK_SIZE * MASK_SIZE).fill(NaN);
    readonly alpha = new Float32Array(MASK_SIZE * MASK_SIZE).fill(1);
    originX = NaN;
    originZ = NaN;
    /** 下一个要检查的像素（扫描进度） */
    private scanAt = 0;
    /** 还有没查过的像素 */
    private pending = 0;
    /** 正在淡出的像素数（0 时 fade 直接返回） */
    private fading = 0;
    /** 上一次同步点亮状态时的版本 */
    private version = -1;
    /** alpha 变过，要重新上传贴图 */
    dirty = true;
    private tmpK = new Float64Array(MASK_SIZE * MASK_SIZE);
    private tmpA = new Float32Array(MASK_SIZE * MASK_SIZE);

    /** 主角在 (x, z)：离中心够远时平移，平移距离超过遮罩边长时等于重建。返回平移了没有 */
    follow(x: number, z: number): boolean {
        const cx = this.originX + MASK_HALF, cz = this.originZ + MASK_HALF;
        if (Math.abs(x - cx) <= RECENTER_MOVE && Math.abs(z - cz) <= RECENTER_MOVE) return false;   // NaN 比较为 false，第一次一定平移
        const o = maskOrigin(x, z);
        this.shift(o.x, o.z);
        return true;
    }

    /** 平移到新的左下角：旧数据按像素搬过去，新露出的像素标成没查 */
    private shift(ox: number, oz: number) {
        const S = MASK_SIZE, keys = this.keys, alpha = this.alpha;
        const dc = Number.isNaN(this.originX) ? S : Math.round((ox - this.originX) / MASK_TEXEL);
        const dr = Number.isNaN(this.originZ) ? S : Math.round((oz - this.originZ) / MASK_TEXEL);
        this.originX = ox;
        this.originZ = oz;
        const tk = this.tmpK, ta = this.tmpA;
        tk.set(keys);
        ta.set(alpha);
        keys.fill(NaN);
        alpha.fill(1);
        let fading = 0;
        if (Math.abs(dc) < S && Math.abs(dr) < S) {
            for (let r = 0; r < S; r++) {
                const sr = r + dr;
                if (sr < 0 || sr >= S) continue;
                for (let c = 0; c < S; c++) {
                    const sc = c + dc;
                    if (sc < 0 || sc >= S) continue;
                    const d = r * S + c, s = sr * S + sc;
                    keys[d] = tk[s];
                    alpha[d] = ta[s];
                    if (ta[s] > 0 && ta[s] < 1) fading++;
                }
            }
        }
        this.fading = fading;
        let pending = 0;
        for (let i = 0; i < keys.length; i++) if (Number.isNaN(keys[i])) pending++;
        this.pending = pending;
        this.scanAt = 0;
        this.dirty = true;
    }

    /** 查没查过的像素的格子编号，最多 budget 个；查到的按点亮状态直接设（不淡出）。返回这次查了多少个 */
    scan(fog: FogSource, budget = SCAN_BUDGET): number {
        if (this.pending <= 0) return 0;
        const S = MASK_SIZE, n = S * S, keys = this.keys, alpha = this.alpha;
        let done = 0, i = this.scanAt;
        while (done < budget && this.pending > 0) {
            if (i >= n) i = 0;
            if (Number.isNaN(keys[i])) {
                const c = i % S, r = (i - c) / S;
                const k = placeKeyAt(this.originX + (c + 0.5) * MASK_TEXEL, this.originZ + (r + 0.5) * MASK_TEXEL);
                keys[i] = k;
                const a = fog.isLit(k) ? 0 : 1;
                if (a !== alpha[i]) { alpha[i] = a; this.dirty = true; }
                this.pending--;
                done++;
            }
            i++;
        }
        this.scanAt = i;
        return done;
    }

    /** 点亮版本变了：已点亮格子里还有雾的像素开始淡出 */
    sync(fog: FogSource) {
        if (fog.version === this.version) return;
        this.version = fog.version;
        const keys = this.keys, alpha = this.alpha;
        let fading = 0;
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (Number.isNaN(k)) continue;
            if (fog.isLit(k)) {
                if (alpha[i] > 0) {
                    if (alpha[i] >= 1) alpha[i] = 0.9999;   // 标记"正在淡出"（< 1）
                    fading++;
                }
            } else if (alpha[i] < 1) {
                alpha[i] = 1;   // 读档回退等：没点亮的格子立刻有雾
                this.dirty = true;
            }
        }
        this.fading = fading;
    }

    /** 推进淡出 */
    fade(dt: number) {
        if (this.fading <= 0 || dt <= 0) return;
        const alpha = this.alpha;
        let fading = 0;
        for (let i = 0; i < alpha.length; i++) {
            const a = alpha[i];
            if (a > 0 && a < 1) {
                const b = fadeStep(a, dt);
                alpha[i] = b;
                if (b > 0) fading++;
            }
        }
        this.fading = fading;
        this.dirty = true;
    }

    /** 还没查格子编号的像素数 */
    get pendingCount(): number { return this.pending; }
    /** 正在淡出 */
    get isFading(): boolean { return this.fading > 0; }
}

/** 一面雾墙的位置：采样格 (ix, iz) 和它右边（dir 0，+x）或上边（dir 1，+z）那一格的交界 */
export interface WallSlot {
    ix: number;
    iz: number;
    dir: 0 | 1;
}

/**
 * 找主角周围的交界（纯函数）：采样点在 ((ix + 0.5) × step, (iz + 0.5) × step)，
 * 相邻两个采样点一个点亮一个没点亮、且格子编号不同时，它们中间立一面墙。最多 max 面，近的优先。
 */
export function findWalls(x: number, z: number, range: number, step: number, fog: FogSource,
    keyAt: (x: number, z: number) => number = placeKeyAt, max = WALL_MAX): WallSlot[] {
    const i0 = Math.floor((x - range) / step), i1 = Math.floor((x + range) / step);
    const j0 = Math.floor((z - range) / step), j1 = Math.floor((z + range) / step);
    const w = i1 - i0 + 2, h = j1 - j0 + 2;
    const keys = new Float64Array(w * h);
    for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) keys[j * w + i] = keyAt((i0 + i + 0.5) * step, (j0 + j + 0.5) * step);
    const out: (WallSlot & { d: number })[] = [];
    const add = (i: number, j: number, dir: 0 | 1) => {
        const mx = (i0 + i + (dir === 0 ? 1 : 0.5)) * step, mz = (j0 + j + (dir === 0 ? 0.5 : 1)) * step;
        out.push({ ix: i0 + i, iz: j0 + j, dir, d: (mx - x) * (mx - x) + (mz - z) * (mz - z) });
    };
    for (let j = 0; j < h - 1; j++)
        for (let i = 0; i < w - 1; i++) {
            const k = keys[j * w + i], lit = fog.isLit(k);
            const kr = keys[j * w + i + 1], ku = keys[(j + 1) * w + i];
            if (kr !== k && fog.isLit(kr) !== lit) add(i, j, 0);
            if (ku !== k && fog.isLit(ku) !== lit) add(i, j, 1);
        }
    out.sort((a, b) => a.d - b.d);
    if (out.length > max) out.length = max;
    return out.map(s => ({ ix: s.ix, iz: s.iz, dir: s.dir }));
}

// ───────── 后期处理（电脑） ─────────

const FOG_SHADER = "RpgExploreFog";

const FOG_VS = `
#define SHADER_NAME RpgExploreFogVS
varying vec2 v_Texcoord0;
vec4 remapPositionZ(vec4 position)
{
#ifdef BLITSCREEN_INVERTY
    position.y = -position.y;
#endif
    return position;
}
void main()
{
    gl_Position = vec4(u_OffsetScale.x * 2.0 - 1.0 + (a_PositionTexcoord.x + 1.0) * u_OffsetScale.z,
        (1.0 - ((u_OffsetScale.y * 2.0 - 1.0 + (-a_PositionTexcoord.y + 1.0) * u_OffsetScale.w) + 1.0) / 2.0) * 2.0 - 1.0, 0.0, 1.0);
    v_Texcoord0 = a_PositionTexcoord.zw;
    gl_Position = remapPositionZ(gl_Position);
}
`;

const FOG_FS = `
#define SHADER_NAME RpgExploreFogFS
#include "Color.glsl";

uniform sampler2D u_CameraDepthTexture;
varying vec2 v_Texcoord0;

// 遮罩：r = 雾的浓度
float fogMask(vec2 xz)
{
    vec2 uv = (xz - u_FogMaskRect.xy) * u_FogMaskRect.z;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    return texture2D(u_FogMask, uv).r;
}

void main()
{
    vec2 uv = v_Texcoord0;
    vec4 src = texture2D(u_MainTex, uv);
#ifdef Gamma_u_MainTex
    src = gammaToLinear(src);
#endif
    float z = texture2D(u_CameraDepthTexture, uv).r;
#ifdef REMAP_Z
    vec4 ndc = vec4(uv * 2.0 - 1.0, z, 1.0);
#else
    vec4 ndc = vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
#endif
    vec4 w = u_FogInvViewProj * ndc;
    vec3 p = w.xyz / w.w;
    vec3 eye = u_FogEye.xyz;
    vec3 ray = p - eye;
    float len = length(ray);
    vec3 dir = ray / max(len, 0.001);
    float rayLen = min(len, ${RAY_MAX.toFixed(1)});

    // ① 表面点所在的格子
    float surface = fogMask(p.xz);
    // ② 视线上的雾厚度：从主角那么远处开始步进（镜头和主角之间不算，镜头在没点亮的格子上方时不会给主角蒙一层），
    //    雾层从表面点往上 FOG_HEIGHT 米渐淡
    float t0 = min(max(0.0, u_FogFocus.x), rayLen);
    float stepLen = (rayLen - t0) / ${RAY_STEPS.toFixed(1)};
    float optical = 0.0;
    for (int i = 0; i < ${RAY_STEPS}; i++) {
        vec3 s = eye + dir * (t0 + stepLen * (float(i) + 0.5));
        float hf = 1.0 - smoothstep(0.0, ${FOG_HEIGHT.toFixed(1)}, s.y - p.y);
        optical += fogMask(s.xz) * hf;
    }
    float volume = 1.0 - exp(-optical * stepLen * ${FOG_DENSITY.toFixed(3)});
    // 天空没有地块，不能让远平面处的未探索遮罩把云层涂掉。
    float amount = z >= 1.0 ? 0.0 : max(surface, volume);

    // 缓慢流动的明暗（±6%）
    float t = u_FogEye.w;
    float n = sin(p.x * 0.07 + t * 0.21) * sin(p.z * 0.06 - t * 0.17) + 0.5 * sin((p.x + p.z) * 0.13 + t * 0.33);
    vec3 fogCol = u_FogTint.rgb * (1.0 + 0.04 * n);
    // 只按视线仰角给雾上色，避免未探索目标的深度轮廓透出。
    fogCol *= mix(vec3(0.57, 0.8, 0.89), vec3(0.95, 0.98, 1.0), smoothstep(-0.08, 0.29, dir.y));
    gl_FragColor = vec4(mix(src.rgb, fogCol, clamp(amount, 0.0, 1.0)), src.a);
    // 和引擎的 BlitFS 一样：写进中间贴图时引擎去掉 GAMMACORRECT，这里不做 gamma；直接上屏时才做
    gl_FragColor = outputTransform(gl_FragColor);
}
`;

let fogShaderReady = false;
const ids = { mask: 0, rect: 0, invVP: 0, eye: 0, tint: 0, focus: 0 };

function ensureFogShader() {
    if (fogShaderReady) return;
    fogShaderReady = true;
    ids.mask = Laya.Shader3D.propertyNameToID("u_FogMask");
    ids.rect = Laya.Shader3D.propertyNameToID("u_FogMaskRect");
    ids.invVP = Laya.Shader3D.propertyNameToID("u_FogInvViewProj");
    ids.eye = Laya.Shader3D.propertyNameToID("u_FogEye");
    ids.tint = Laya.Shader3D.propertyNameToID("u_FogTint");
    ids.focus = Laya.Shader3D.propertyNameToID("u_FogFocus");
    const attr: Record<string, [number, Laya.ShaderDataType]> = {
        a_PositionTexcoord: [Laya.VertexMesh.MESH_POSITION0, Laya.ShaderDataType.Vector4],
    };
    const uniforms: any = {
        u_MainTex: Laya.ShaderDataType.Texture2D,
        u_MainTex_TexelSize: Laya.ShaderDataType.Vector4,
        u_OffsetScale: Laya.ShaderDataType.Vector4,
        // u_CameraDepthTexture 不放这里：属于相机的 uniform，FS 里自己声明（和引擎的景深效果一样）
        u_FogMask: Laya.ShaderDataType.Texture2D,
        u_FogMaskRect: Laya.ShaderDataType.Vector4,
        u_FogInvViewProj: Laya.ShaderDataType.Matrix4x4,
        u_FogEye: Laya.ShaderDataType.Vector4,
        u_FogTint: Laya.ShaderDataType.Vector4,
        u_FogFocus: Laya.ShaderDataType.Vector4,
    };
    const shader = Laya.Shader3D.add(FOG_SHADER, false, false);
    shader.shaderType = Laya.ShaderFeatureType.PostProcess;
    const sub = new Laya.SubShader(attr, uniforms);
    shader.addSubShader(sub);
    const pass = sub.addShaderPass(FOG_VS, FOG_FS);
    pass.statefirst = true;
    pass.renderState.cull = Laya.RenderState.CULL_NONE;
    pass.renderState.depthTest = Laya.RenderState.DEPTHTEST_ALWAYS;
    pass.renderState.depthWrite = false;
}

/** 每帧由 ExploreFog 写入、后期处理渲染时读的参数 */
interface FogParams {
    mask: Laya.Texture2D;
    originX: number;
    originZ: number;
    /** 雾色（gamma 空间） */
    color: Laya.Color;
    time: number;
    /** 主角位置（米）：视线步进从镜头到主角的距离开始 */
    focusX: number;
    focusZ: number;
}

/** 后期处理效果（类在第一次用时才定义：模块加载时不碰 Laya） */
function createFogEffect(params: FogParams): Laya.PostProcessEffect {
    ensureFogShader();
    class ExploreFogEffect extends Laya.PostProcessEffect {
        private shader = Laya.Shader3D.find(FOG_SHADER);
        private data = Laya.LayaGL.renderDeviceFactory.createShaderData(null);
        private rect = new Laya.Vector4();
        private eye = new Laya.Vector4();
        private tint = new Laya.Vector4();
        private focus = new Laya.Vector4();
        private invVP = new Laya.Matrix4x4();

        getCameraDepthTextureModeFlag(): number {
            return Laya.DepthTextureMode.Depth;
        }

        render(context: Laya.PostProcessRenderContext): void {
            // u_CameraDepthTexture 在相机的 shader 数据里（深度 pass 设的），这里不用设
            const cam = context.camera!, d = this.data;
            d.setTexture(ids.mask, params.mask);
            this.rect.setValue(params.originX, params.originZ, 1 / (MASK_SIZE * MASK_TEXEL), 0);
            d.setVector(ids.rect, this.rect);
            cam.projectionViewMatrix.invert(this.invVP);
            d.setMatrix4x4(ids.invVP, this.invVP);
            const p = cam.transform.position;
            this.eye.setValue(p.x, p.y, p.z, params.time);
            d.setVector(ids.eye, this.eye);
            const c = params.color;   // 源图是线性空间
            this.tint.setValue(Laya.Color.gammaToLinearSpace(c.r), Laya.Color.gammaToLinearSpace(c.g), Laya.Color.gammaToLinearSpace(c.b), 1);
            d.setVector(ids.tint, this.tint);
            // 镜头到主角的水平距离（米），减 4 米余量：主角脚下那一段也算
            this.focus.setValue(Math.max(0, Math.hypot(params.focusX - p.x, params.focusZ - p.z) - 4), 0, 0, 0);
            d.setVector(ids.focus, this.focus);
            context.command!.blitScreenTriangle(context.source!, context.destination!, null, this.shader, d, 0);
        }
    }
    return new ExploreFogEffect();
}

// ───────── 雾墙（手机） ─────────

/** 雾墙贴图：64×64 可平铺的云雾（几组整周期正弦叠加），白色，alpha 是浓淡 */
function wallTexture(): Laya.Texture2D {
    const N = 64, px = new Uint8Array(N * N * 4), T = Math.PI * 2 / N;
    for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
            const v = 0.55
                + 0.20 * Math.sin(i * T * 1 + Math.sin(j * T * 2) * 1.3)
                + 0.15 * Math.sin(j * T * 3 + Math.cos(i * T * 2) * 1.1)
                + 0.10 * Math.sin((i * 2 + j * 3) * T + 0.7);
            const o = (j * N + i) * 4;
            px[o] = px[o + 1] = px[o + 2] = 255;
            px[o + 3] = Math.max(0, Math.min(255, Math.round(v * 255)));
        }
    const t = new Laya.Texture2D(N, N, Laya.TextureFormat.R8G8B8A8, false, false, false);
    t.wrapModeU = Laya.WrapMode.Repeat;
    t.wrapModeV = Laya.WrapMode.Repeat;
    t.filterMode = Laya.FilterMode.Bilinear;
    t.setPixelsData(px, false, false);
    return t;
}

const WALL_FPV = 9;   // 位置 3 + 颜色 4 + UV 2
const WALL_FPQ = WALL_FPV * 4;

interface Wall {
    slot: WallSlot;
    /** 中点（米）、地面高度 */
    x: number; z: number; y: number;
    /** 当前不透明度系数 0~1、目标（1 = 交界还在，0 = 正在消失） */
    a: number; target: number;
}

class FogWalls {
    private sprite: Laya.MeshSprite3D;
    private mesh: Laya.Mesh;
    private mat: Laya.UnlitMaterial;
    private tex: Laya.Texture2D;
    private verts = new Float32Array(WALL_MAX * WALL_FPQ);
    private walls = new Map<string, Wall>();
    private shown = 0;
    private lastX = NaN;
    private lastZ = NaN;
    private lastVersion = -1;
    private tiling = new Laya.Vector4(1, 1, 0, 0);

    constructor(scene: Laya.Scene3D, private groundAt: (x: number, z: number) => number) {
        const idx = new Uint16Array(WALL_MAX * 6);
        for (let i = 0; i < WALL_MAX; i++) {
            const v = i * 4, o = i * 6;
            idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
            idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3;
        }
        const decl = Laya.VertexMesh.getVertexDeclaration("POSITION,COLOR,UV");
        this.mesh = Laya.PrimitiveMesh._createMesh(decl, this.verts, idx);
        // 顶点每帧都在变：包围盒放大，不让引擎按旧包围盒剔除
        this.mesh.bounds = new Laya.Bounds(new Laya.Vector3(-1e5, -1e3, -1e5), new Laya.Vector3(1e5, 1e3, 1e5));
        this.tex = wallTexture();
        const m = this.mat = new Laya.UnlitMaterial();
        m.enableVertexColor = true;
        m.albedoTexture = this.tex;
        m.albedoColor = new Laya.Color(1, 1, 1, 1);
        m.materialRenderMode = Laya.MaterialRenderMode.RENDERMODE_TRANSPARENT;
        m.cull = Laya.RenderState.CULL_NONE;
        this.sprite = new Laya.MeshSprite3D(this.mesh, "ExploreFogWalls");
        this.sprite.meshRenderer.sharedMaterial = m;
        this.sprite.meshRenderer.castShadow = false;
        this.sprite.meshRenderer.receiveShadow = false;
        this.sprite.active = false;
        scene.addChild(this.sprite);
    }

    set visible(on: boolean) { this.sprite.active = on && this.shown > 0; }

    update(dt: number, x: number, z: number, fog: FogSource, color: Laya.Color, time: number, on: boolean) {
        const dx = x - this.lastX, dz = z - this.lastZ;
        if (fog.version !== this.lastVersion || !(dx * dx + dz * dz < WALL_REBUILD_MOVE * WALL_REBUILD_MOVE)) {
            this.lastX = x; this.lastZ = z; this.lastVersion = fog.version;
            this.rebuild(x, z, fog, dt === 0);
        }
        // 淡入淡出
        const k = dt / FADE_TIME;
        for (const [key, w] of this.walls) {
            w.a = w.target > w.a ? Math.min(w.target, w.a + k) : Math.max(w.target, w.a - k);
            if (w.a <= 0 && w.target <= 0) this.walls.delete(key);
        }
        this.fill(x, z, color);
        this.tiling.setValue(1, 1, 0, -(time * WALL_FLOW) % 1);
        this.mat.tilingOffset = this.tiling;
        this.sprite.active = on && this.shown > 0;
    }

    private rebuild(x: number, z: number, fog: FogSource, instant: boolean) {
        for (const w of this.walls.values()) w.target = 0;
        for (const s of findWalls(x, z, WALL_RANGE, WALL_STEP, fog)) {
            const key = `${s.ix},${s.iz},${s.dir}`;
            let w = this.walls.get(key);
            if (!w) {
                const mx = (s.ix + (s.dir === 0 ? 1 : 0.5)) * WALL_STEP, mz = (s.iz + (s.dir === 0 ? 0.5 : 1)) * WALL_STEP;
                w = { slot: s, x: mx, z: mz, y: this.groundAt(mx, mz), a: instant ? 1 : 0, target: 1 };
                this.walls.set(key, w);
            }
            w.target = 1;
        }
        if (instant) for (const w of this.walls.values()) w.a = w.target;
    }

    /** 写顶点：底部（埋进地下）最浓，顶部透明；离主角越远越淡 */
    private fill(x: number, z: number, color: Laya.Color) {
        const v = this.verts, hw = WALL_W / 2, r = color.r, g = color.g, b = color.b;
        let n = 0;
        for (const w of this.walls.values()) {
            if (n >= WALL_MAX || w.a <= 0) continue;
            const dist = Math.hypot(w.x - x, w.z - z);
            const a = WALL_ALPHA * w.a * Math.max(0, Math.min(1, (WALL_RANGE - dist) / (WALL_RANGE * 0.3)));
            if (a <= 0) continue;
            const ax = w.slot.dir === 0 ? 0 : hw, az = w.slot.dir === 0 ? hw : 0;   // dir 0：墙沿 z；dir 1：墙沿 x
            const y0 = w.y - WALL_SINK, y1 = w.y + WALL_H;
            const u0 = (w.slot.ix + w.slot.iz) * 0.37 % 1, u1 = u0 + WALL_W / WALL_H * 0.5;
            let o = n * WALL_FPQ;
            o = put(v, o, w.x - ax, y0, w.z - az, r, g, b, a, u0, 1);
            o = put(v, o, w.x - ax, y1, w.z - az, r, g, b, 0, u0, 0);
            o = put(v, o, w.x + ax, y1, w.z + az, r, g, b, 0, u1, 0);
            put(v, o, w.x + ax, y0, w.z + az, r, g, b, a, u1, 1);
            n++;
        }
        if (n < this.shown) v.fill(0, n * WALL_FPQ, this.shown * WALL_FPQ);
        const upload = Math.max(n, this.shown);
        this.shown = n;
        if (upload > 0) this.mesh.vertexBuffer.setData(v.buffer, 0, 0, upload * WALL_FPQ * 4);
    }

    destroy() {
        this.sprite.destroy(true);
        this.mat.destroy();
        this.tex.destroy();
        this.walls.clear();
    }
}

function put(v: Float32Array, o: number, x: number, y: number, z: number,
    r: number, g: number, b: number, a: number, u: number, w: number): number {
    v[o] = x; v[o + 1] = y; v[o + 2] = z; v[o + 3] = r; v[o + 4] = g; v[o + 5] = b; v[o + 6] = a; v[o + 7] = u; v[o + 8] = w;
    return o + WALL_FPV;
}

// ───────── 组装 ─────────

export interface ExploreFogOptions {
    scene: Laya.Scene3D;
    camera: Laya.Camera;
    fog: FogSource;
    /** 当前雾色（gamma 空间，Weather.currentFogColor；每帧现读） */
    fogColor: () => Laya.Color;
    /** 地面高度（雾墙用，world/WorldGen 的 groundY） */
    groundAt: (x: number, z: number) => number;
    /** 强制用雾墙（调试；默认按设备选） */
    forceWalls?: boolean;
}

export class ExploreFog {
    /** 用的是后期处理（电脑）还是雾墙（手机） */
    readonly mode: "post" | "walls";
    private data = new FogMaskData();
    private pixels = new Uint8Array(MASK_SIZE * MASK_SIZE * 4);
    private maskTex: Laya.Texture2D | null = null;
    private effect: Laya.PostProcessEffect | null = null;
    private ownPost: Laya.PostProcess | null = null;
    private params: FogParams | null = null;
    private walls: FogWalls | null = null;
    private time = 0;
    private on = true;
    private unregister: () => void;

    constructor(private opts: ExploreFogOptions) {
        const depthOk = Laya.LayaGL.renderEngine.getCapable(Laya.RenderCapable.RenderTextureFormat_Depth);
        this.mode = !opts.forceWalls && !Laya.Browser.onMobile && depthOk ? "post" : "walls";
        if (this.mode === "post") {
            const t = this.maskTex = new Laya.Texture2D(MASK_SIZE, MASK_SIZE, Laya.TextureFormat.R8G8B8A8, false, false, false);
            t.filterMode = Laya.FilterMode.Bilinear;
            t.wrapModeU = Laya.WrapMode.Clamp;
            t.wrapModeV = Laya.WrapMode.Clamp;
            this.params = { mask: t, originX: 0, originZ: 0, color: opts.fogColor(), time: 0, focusX: 0, focusZ: 0 };
            this.effect = createFogEffect(this.params);
            // LayaAir 3.4 的 PostProcess.addEffect 每次都 instanceof Laya.TemporalAAEffect；
            // 这个类在没开的引擎模块里（undefined 会抛错），补一个空类当"没有 TAA"。开了模块时不动
            const L = Laya as any;
            if (typeof L.TemporalAAEffect !== "function") L.TemporalAAEffect = class TemporalAAEffectMissing { };
            let pp = opts.camera.postProcess;
            if (!pp) pp = this.ownPost = opts.camera.postProcess = new Laya.PostProcess();
            pp.addEffect(this.effect);
        } else {
            this.walls = new FogWalls(opts.scene, opts.groundAt);
        }
        this.unregister = registerToggle("场景迷雾", () => this.on, v => this.setOn(v));
    }

    /**
     * (x, z) 被雾完全盖住（格子没点亮）：NPC 头顶文字据此隐藏。
     * 只有后期处理会盖住整个格子；雾墙只立在交界上、格子里的 NPC 还看得见，所以雾墙模式和关掉迷雾时总是 false
     */
    fogged(x: number, z: number): boolean {
        return this.mode === "post" && this.on && !this.opts.fog.isLit(placeKeyAt(x, z));
    }

    /** 每帧，在 Weather.update 之后（雾色是这一帧的）。dt = 0：出生、传送，直接到位 */
    update(dt: number, x: number, z: number) {
        this.time += dt;
        const fog = this.opts.fog, color = this.opts.fogColor();
        if (this.walls) {
            this.walls.update(dt, x, z, fog, color, this.time, this.on);
            return;
        }
        const d = this.data;
        // 平移超过 RECENTER_MOVE（传送）时新露出的像素可能在看得见的范围里：当帧查完，不出现"先全是雾再散开"；
        // 平常走路平移时新像素在 192 米以外（远平面 200 米、距离雾已经全白），每帧查一部分
        const ox = d.originX, oz = d.originZ;
        const moved = d.follow(x, z);
        const far = moved && (Number.isNaN(ox) || Math.max(Math.abs(d.originX - ox), Math.abs(d.originZ - oz)) > RECENTER_MOVE + MASK_TEXEL);
        d.scan(fog, far || dt === 0 ? Infinity : SCAN_BUDGET);
        d.sync(fog);
        d.fade(dt);
        if (d.dirty) this.upload();
        const p = this.params!;
        p.originX = d.originX;
        p.originZ = d.originZ;
        p.color = color;
        p.time = this.time;
        p.focusX = x;
        p.focusZ = z;
    }

    private upload() {
        const a = this.data.alpha, px = this.pixels;
        for (let i = 0; i < a.length; i++) {
            const v = (a[i] * 255 + 0.5) | 0, o = i * 4;
            px[o] = px[o + 1] = px[o + 2] = px[o + 3] = v;
        }
        this.maskTex!.setPixelsData(px, false, false);
        this.data.dirty = false;
    }

    private setOn(v: boolean) {
        this.on = v;
        if (this.effect) this.effect.active = v;
        if (this.walls) this.walls.visible = v;
    }

    destroy() {
        this.unregister();
        if (this.effect) {
            const pp = this.opts.camera.postProcess;
            if (pp) pp.removeEffect(this.effect);
            // 自己建的 PostProcess 摘下来（PostProcess 没有 destroy；中间贴图每帧从池里借、用完还，摘下后不再占用）
            if (this.ownPost && this.opts.camera.postProcess === this.ownPost) (this.opts.camera as any).postProcess = null;
            this.ownPost = null;
            this.effect = null;
        }
        if (this.maskTex) { this.maskTex.destroy(); this.maskTex = null; }
        if (this.walls) { this.walls.destroy(); this.walls = null; }
    }
}
