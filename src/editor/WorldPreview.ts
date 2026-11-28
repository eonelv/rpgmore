import { buildChunkMeshes, buildWaterMesh, createWorldMaterials } from "../world/ChunkRenderer";
import { CELL } from "../world/WorldConfig";
import { groundY, setChunkStamp, spawnPoint } from "../world/WorldGen";
import { NavGrid } from "../world/NavGrid";
import { TownRegistry } from "../world/Towns";
import { TownCollector } from "./TownCollector";
import { LockStampRegistry } from "../world/LockStamps";
import { LockSpotCollector } from "./LockSpotCollector";

const { regClass, property, runInEditor } = Laya;

/** 预览半径上限（块）。12 = 25x25 块，1600 米见方 */
const MAX_RADIUS = 12;
/** 离中心块超过这么多块的用简化版网格（和游戏里远处的块一样），省显存 */
const FULL_DETAIL_RADIUS = 3;
/** 每帧最多花这么多毫秒构建预览，避免半径大时编辑器卡死 */
const BUDGET_MS = 12;

/**
 * 在 IDE 场景视图里显示程序生成的地形，方便摆放刷怪点等内容。
 * - 只在编辑器里生效，游戏运行时什么都不做（运行时由 ChunkManager 流式加载）
 * - 预览出来的节点不保存进场景文件
 * - 黄色竖线是玩家出生点
 * - 聚落（任务 3.7）：重建预览时收集场景里的 TownArea，注入 generateChunk 的印章钩子，
 *   所以预览里聚落半径内没有树和岩石、地面换成聚落地面，和游戏里一致
 * - 锁点（任务 3.3）：同时收集 LockSpotPoint，钩子串成 [聚落, 锁点]（和游戏里同一个顺序），预览能看到护城河、灌木圈等印章
 */
@regClass()
@runInEditor
export class WorldPreview extends Laya.Script {
    @property({ type: Number, caption: "中心块 X", tips: "预览区域中心所在的块坐标（1 块 = 64 米）" })
    centerChunkX = 0;

    @property({ type: Number, caption: "中心块 Z" })
    centerChunkZ = 0;

    @property({ type: Number, caption: "半径（块）", min: 0, max: MAX_RADIUS, step: 1, tips: "3 = 7x7 块（约 450 米见方），最大 12。世界没有边界，只能预览一部分；离中心超过 3 块的用简化版网格" })
    radius = 3;

    private root: Laya.Sprite3D | null = null;
    private meshes: Laya.Mesh[] = [];
    private builtKey = "";
    /** 还没构建的块，从中心向外排 */
    private queue: { cx: number; cz: number; far: boolean }[] = [];
    private mats: ReturnType<typeof createWorldMaterials> | null = null;
    /** 预览自己的一份世界数据：每次重建时收集场景里的聚落、注入印章钩子后重新生成，所以能看到聚落清地和铺地面 */
    private nav: NavGrid | null = null;

    onEnable() {
        if (Laya.LayaEnv.isPlaying) return;
        this.builtKey = "";
    }

    onUpdate() {
        if (Laya.LayaEnv.isPlaying) return;
        const r = Math.max(0, Math.min(MAX_RADIUS, Math.round(this.radius)));
        const key = `${Math.round(this.centerChunkX)},${Math.round(this.centerChunkZ)},${r}`;
        if (key !== this.builtKey) {
            this.builtKey = key;
            this.rebuild(Math.round(this.centerChunkX), Math.round(this.centerChunkZ), r);
        }
        // 分帧构建：先出中心，再逐圈向外。印章钩子要留到这一批块全部生成完再撤（NavGrid 生成时读它）
        const t0 = performance.now();
        while (this.root && this.queue.length > 0 && performance.now() - t0 < BUDGET_MS) {
            const q = this.queue.shift()!;
            this.buildChunk(this.root, q.cx, q.cz, q.far);
        }
        if (this.queue.length === 0) setChunkStamp(null);
    }

    onDisable() { this.clear(); }
    onDestroy() { this.clear(); }

    private clear() {
        if (this.root) { this.root.destroy(true); this.root = null; }
        for (const m of this.meshes) m.destroy();
        this.meshes = [];
        this.queue = [];
        this.builtKey = "";
        this.nav = null;
        // 印章钩子是全局的：预览自己的一份数据用完就撤掉，别影响运行时和别的编辑器组件
        setChunkStamp(null);
    }

    private rebuild(ccx: number, ccz: number, r: number) {
        this.clear();
        this.builtKey = `${ccx},${ccz},${r}`;
        const scene = (this.owner as Laya.Sprite3D).scene;
        if (!scene) return;
        if (!this.mats) this.mats = createWorldMaterials();

        // 收集场景里的聚落和锁点，按 [聚落, 锁点] 的顺序注入印章钩子，再用全新的 NavGrid 生成（不吃旧缓存），
        // 这样预览能看到聚落清地、换地面和锁点印章。
        // 钩子在这一批块全部生成完（onUpdate 里队列清空）或预览关闭（clear）时撤掉，不影响运行时。
        const registry = new TownRegistry();
        TownCollector.collectTowns(scene, registry);
        const locks = new LockStampRegistry();
        LockSpotCollector.collect(scene, locks);
        setChunkStamp([registry.stamp, locks.stamp]);
        this.nav = new NavGrid();

        const root = new Laya.Sprite3D("WorldPreview(临时)");
        root.hideFlags = Laya.HideFlags.HideAndDontSave;
        for (let cz = ccz - r; cz <= ccz + r; cz++) {
            for (let cx = ccx - r; cx <= ccx + r; cx++) {
                const d = Math.max(Math.abs(cx - ccx), Math.abs(cz - ccz));
                this.queue.push({ cx, cz, far: d > FULL_DETAIL_RADIUS });
            }
        }
        const ring = (q: { cx: number; cz: number }) => Math.max(Math.abs(q.cx - ccx), Math.abs(q.cz - ccz));
        this.queue.sort((a, b) => ring(a) - ring(b));

        // 出生点标记（与 Main 里的出生逻辑一致：spawnPoint）
        const start = spawnPoint();
        const sx = (start.gx + 0.5) * CELL, sz = (start.gz + 0.5) * CELL, sy = groundY(sx, sz);
        const lines = new Laya.PixelLineSprite3D(4);
        const yellow = new Laya.Color(1, 0.9, 0.1, 1);
        lines.addLine(new Laya.Vector3(sx, sy, sz), new Laya.Vector3(sx, sy + 12, sz), yellow, yellow);
        lines.addLine(new Laya.Vector3(sx - 2, sy + 0.2, sz), new Laya.Vector3(sx + 2, sy + 0.2, sz), yellow, yellow);
        lines.addLine(new Laya.Vector3(sx, sy + 0.2, sz - 2), new Laya.Vector3(sx, sy + 0.2, sz + 2), yellow, yellow);
        root.addChild(lines);

        scene.addChild(root);
        this.root = root;
    }

    private buildChunk(root: Laya.Sprite3D, cx: number, cz: number, far: boolean) {
        const mats = this.mats!;
        const nav = this.nav!;
        for (const p of buildChunkMeshes(nav.getChunk(cx, cz), (gx, gz) => nav.kind(gx, gz), far)) {
            this.meshes.push(p.mesh);
            const ms = new Laya.MeshSprite3D(p.mesh);
            ms.meshRenderer.sharedMaterial = mats.terrain[p.layer];
            root.addChild(ms);
        }
        const wm = buildWaterMesh(cx, cz);
        if (wm) {
            this.meshes.push(wm);
            const water = new Laya.MeshSprite3D(wm);
            water.meshRenderer.sharedMaterial = mats.water;
            root.addChild(water);
        }
    }
}
