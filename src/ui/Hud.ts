/**
 * 调试 HUD（正式版隐藏，设计 19 §3）。
 * 由 0.3 从 Main.ts 拆出（updateHud、hud、FPS 统计）。
 * - 小地图金环左上角一行小字（右对齐）：位置 (x, z)、FPS、本次在线时长（ui/HudLayout 的 ringRect），图层用 ui/Layers 的 debugText。
 * - 区域和天气、块、加载和寻路统计、实体数量注册成 GM 面板的读数（core/Debug，ui/RenderDebugPanel 展开时显示）。
 * - 操作说明不再显示（主界面有说明面板）。
 * ui 层只读各系统的状态。
 */
import { registerReadout } from "../core/Debug";
import { ChopController } from "../game/world/ChopController";
import { MonsterManager } from "../game/actors/MonsterManager";
import { Player } from "../game/actors/Player";
import { ChunkManager } from "../world/ChunkManager";
import { NavGrid } from "../world/NavGrid";
import { PathService } from "../world/PathFinder";
import { ArrowManager, ParticlePool, RockManager } from "../world/Projectiles";
import { SpawnRegistry } from "../world/Spawns";
import { Weather } from "../world/Weather";
import { CHUNK_SIZE } from "../world/WorldConfig";
import { AreaBanner } from "./AreaBanner";
import { UI_Z } from "./Layers";
import { ringRect } from "./HudLayout";

/** HUD 读取的系统 */
export interface HudSources {
    player: Player;
    banner: AreaBanner;
    weather: Weather;
    chunks: ChunkManager;
    nav: NavGrid;
    chop: ChopController;
    spawns: SpawnRegistry;
    monsters: MonsterManager;
    arrows: ArrowManager;
    rocks: RockManager;
    particles: ParticlePool;
    paths: PathService;
}

/** 位置、FPS 和在线时长一行：字号、离舞台上边的距离、文字框宽（右对齐）、右边超出金环左边的距离（像素，不碰到顶上的"北"） */
const FPS_FONT = 12;
const FPS_TOP = 2;
const FPS_W = 240;
const FPS_RIGHT = 60;

/** 小地图左上角一行的位置和 FPS 部分（纯函数，测试用）：位置在前，FPS 在后 */
export function fpsPosText(fps: number, x: number, z: number): string {
    return `(${x.toFixed(0)}, ${z.toFixed(0)})  FPS ${fps}`;
}

/** 在线时长：不满 1 小时 "在线 m:ss"，否则 "在线 h:mm:ss"（纯函数，测试用） */
export function onlineText(seconds: number): string {
    const t = Math.max(0, Math.floor(seconds));
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = t % 60;
    // 补零不用 padStart：tsconfig 的 lib 是 ES2015，没有它（5.0 修复类型检查）
    const ss = (sec < 10 ? "0" : "") + sec;
    return h > 0 ? `在线 ${h}:${(m < 10 ? "0" : "") + m}:${ss}` : `在线 ${m}:${ss}`;
}

export class Hud {
    private hud = new Laya.Text();
    private fpsAcc = 0; private fpsFrames = 0; private fps = 0;
    /** 本次进游戏的时刻（真实时间，不受暂停和时间倍率影响） */
    private startMs = Date.now();
    private unregister: (() => void)[] = [];

    constructor(private s: HudSources) {
        this.hud.fontSize = FPS_FONT;
        this.hud.color = "#ffffff";
        this.hud.stroke = 2;
        this.hud.strokeColor = "#000000";
        this.hud.mouseEnabled = false;
        this.hud.width = FPS_W;
        this.hud.align = "right";
        Laya.stage.addChild(this.hud);
        this.hud.zOrder = UI_Z.debugText;
        this.place();
        Laya.stage.on(Laya.Event.RESIZE, this, this.place);

        const p = s.player.pos;
        this.unregister.push(
            registerReadout("区域", () => `${s.banner.area}  ${s.weather.describe(p.x, p.z)}`),
            registerReadout("块", () => `(${Math.floor(p.x / CHUNK_SIZE)}, ${Math.floor(p.z / CHUNK_SIZE)})  已加载 ${s.chunks.loadedCount}  排队 ${s.chunks.queuedCount}`),
            registerReadout("寻路", () => `数据缓存 ${s.nav.cachedCount}  排队 ${s.paths.pending}  耗时 ${s.paths.lastFrameMs.toFixed(1)}ms  地图修改 ${s.nav.editCount}  已砍 ${s.chop.count}`),
            registerReadout("怪物", () => `刷怪点 ${s.spawns.all.length}  怪物 ${s.monsters.monsters.length}  追击 ${s.monsters.chasingCount}  击杀 ${s.monsters.kills}`),
            registerReadout("实体", () => `箭 ${s.arrows.count}  石头 ${s.rocks.count}  粒子 ${s.particles.count}`),
        );
    }

    /** 小地图金环的左上角：右边伸进金环外接框的左上空角，左边落在菜单列上方的空白里 */
    private place() {
        const r = ringRect(Laya.stage.width);
        this.hud.pos(r.x + FPS_RIGHT - FPS_W, FPS_TOP);
    }

    update(dt: number) {
        this.fpsAcc += dt; this.fpsFrames++;
        if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }
        const p = this.s.player.pos;
        // 顺序：位置、FPS、在线时长；右对齐，最右边的时长宽度几乎不变，整行不会左右跳
        const text = `${fpsPosText(this.fps, p.x, p.z)}  ${onlineText((Date.now() - this.startMs) / 1000)}`;
        // 内容没变就不重新排版
        if (text !== this.hud.text) this.hud.text = text;
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        for (const u of this.unregister) u();
        this.unregister = [];
        this.hud.destroy();
    }
}
