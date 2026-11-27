/**
 * 左上角的调试 HUD：FPS、区域和天气、位置、加载和寻路统计、操作说明（正式版隐藏，设计 19 §3）。
 * 由 0.3 从 Main.ts 拆出（updateHud、hud、FPS 统计）。
 * 1.8：生命改由 ui/PlayerBars 显示，这里去掉"生命 x/y"；文字移到状态条下面（PLAYER_BARS_BOTTOM），
 * 图层用 ui/Layers 的 debugText；PC 操作说明写明"左键 / 右键点地图: 寻路"（计划修订 #42）。
 * ui 层只读各系统的状态。
 */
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
import { PLAYER_BARS_BOTTOM } from "./PlayerBars";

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
    /** 是否用触屏操作（决定最后的操作说明） */
    touchMode: boolean;
}

export class Hud {
    private hud = new Laya.Text();
    private fpsAcc = 0; private fpsFrames = 0; private fps = 0;

    constructor(private s: HudSources) {
        this.hud.fontSize = 16;
        this.hud.color = "#ffffff";
        this.hud.stroke = 3;
        this.hud.strokeColor = "#000000";
        this.hud.mouseEnabled = false;
        this.hud.pos(10, PLAYER_BARS_BOTTOM + 6);
        Laya.stage.addChild(this.hud);
        this.hud.zOrder = UI_Z.debugText;
    }

    update(dt: number) {
        this.fpsAcc += dt; this.fpsFrames++;
        if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }
        const s = this.s;
        const p = s.player.pos;
        const text =
            `FPS ${this.fps}\n` +
            `${s.banner.area}  ${s.weather.describe(p.x, p.z)}  位置 (${p.x.toFixed(0)}, ${p.z.toFixed(0)})  块 (${Math.floor(p.x / CHUNK_SIZE)}, ${Math.floor(p.z / CHUNK_SIZE)})\n` +
            `已加载块 ${s.chunks.loadedCount}  排队 ${s.chunks.queuedCount}  寻路数据缓存 ${s.nav.cachedCount}  已砍 ${s.chop.count}  地图修改 ${s.nav.editCount}\n` +
            `刷怪点 ${s.spawns.all.length}  怪物 ${s.monsters.monsters.length}  追击 ${s.monsters.chasingCount}  击杀 ${s.monsters.kills}  箭 ${s.arrows.count}  石头 ${s.rocks.count}  粒子 ${s.particles.count}  寻路排队 ${s.paths.pending}  寻路耗时 ${s.paths.lastFrameMs.toFixed(1)}ms\n` +
            (s.touchMode
                ? `左边摇杆: 移动   拖动: 转镜头   双指: 缩放   轻点地面/地图: 自动寻路   轻点树: 走过去砍掉`
                : `右键点地面: 自动寻路   左键 / 右键点地图: 寻路到该处   右键点树: 走过去砍掉   E(按住): 砍面前的树   左键 / J(按住): 射箭   K(按住): 蓄力   空格: 翻滚   Shift(按住): 冲刺   F: 喝药
WASD: 移动   滚轮: 缩放   G: 前往远方   H: 去最近的山顶   M: 大地图`);
        // 内容没变就不重新排版（DEBUG 文字每帧拼一次字符串，正式版隐藏）
        if (text !== this.hud.text) this.hud.text = text;
    }

    destroy() {
        this.hud.destroy();
    }
}
