/**
 * 通用格子动作（任务 3.2，设计 05 §7）：砍、烧、冻、破、融。把原来只管砍树的 chopResult 扩展成"动作 → 结果格子"的表
 * （data/World 的 CELL_ACTIONS），本类负责按表改格子、记临时改动、按帧计时融化。
 *
 * 分工：
 * - 永久动作（砍、烧、破）：nav.setCell → 触发 cellChanged → WorldEdits 记时间、存档、过期长回（本类不直接碰存档）。
 *   烧掉的灌木要 30 分钟长回（比表里的草地 1 天短不了，反而是 1800 秒 > 1440 秒），这里调 WorldEdits.extendLife 补时间；
 *   不传 edits 时（ChopController 只做砍）不补。
 * - 临时动作（冻）：nav.setCellTemp，不进 edits、不存档；本类记"还剩多少秒、融化后恢复成什么"，update(dt) 按帧 dt 累计，
 *   到时恢复。不用 Laya.timer、不用 Date.now（实现计划 §3.1）。
 * - 融：把冰面立刻恢复（取消计时）。
 * - 永久标记（任务 3.3）：data/World 的 PERMANENT_FROM 里列的"动作 + 改动前类型"（烧藤蔓墙）改完后调
 *   WorldEdits.markPermanent，烧掉的藤蔓墙不会长回（设计 05 §4.8，3.2 已知问题 1 的方案 b）。不传 edits 时不标。
 * - terrainChanged（任务 3.3，计划修订 #97）：apply 成功改了格子时发 {gx, gz, from, to, cause}，cause 是动作名。
 *   到期自动融化（update）不是动作，不发；cellChanged 仍由 NavGrid 发，两者并存。
 *
 * 不依赖 Laya，可在 Node 里测试。
 */
import { events } from "../../core/GameEvents";
import { BURN_REGROW_SECONDS, CELL_ACTIONS, CellAction, EDIT_EXPIRE_SECONDS, ICE_SECONDS, PERMANENT_FROM } from "../../data/World";
import { NavGrid } from "../../world/NavGrid";
import { CHUNK_CELLS, Cell } from "../../world/WorldConfig";
import { WorldEdits } from "./WorldEdits";

/** 一处临时冰面 */
interface TempCell {
    gx: number;
    gz: number;
    /** 冻之前的格子类型，融化时恢复成它 */
    before: number;
    /** 剩余秒数（现实秒，按 dt 递减） */
    left: number;
}

export class CellActions {
    /** 临时改动：key = gx,gz 拼成的字符串（全局格子坐标可为负，不能用 chunkKey） */
    private temps = new Map<string, TempCell>();
    /** 累计融化的格子数（测试和 DEBUG 用） */
    melted = 0;
    /**
     * 冰面持续时间倍数（任务 4.2，设计 07 §4.1"雪：冰面持续时间 ×2"）：组装根设为 WeatherState.iceMul，冻的那一下现读。
     * 为 null 或 1 时和 4.2 之前一样（iceSeconds）。已经冻上的不因天气变化而改剩余时间
     */
    iceMul: (() => number) | null = null;

    /**
     * @param edits 烧灌木要补长回时间时才需要；只做砍、破、冻时可以不传
     * @param iceSeconds 冰面持续秒数，默认 ICE_SECONDS；雪天由调用方传 2 倍（设计 05 §4.1）
     */
    constructor(private nav: NavGrid, private edits: WorldEdits | null = null, private iceSeconds = ICE_SECONDS) { }

    /** 这个动作对这种格子类型有没有效（点击前判断用，不改格子） */
    static can(action: CellAction, kind: number): boolean {
        return CELL_ACTIONS[action][kind] !== undefined;
    }

    /** 这个动作对这个格子有没有效 */
    canApply(action: CellAction, gx: number, gz: number): boolean {
        return CellActions.can(action, this.nav.kind(gx, gz));
    }

    /** 当前临时冰面数 */
    get tempCount(): number { return this.temps.size; }

    /** 某个格子的临时冰面还剩几秒；不是临时冰面返回 -1（测试用） */
    tempLeft(gx: number, gz: number): number {
        const t = this.temps.get(gx + "," + gz);
        return t ? t.left : -1;
    }

    /**
     * 对格子执行动作。成功改了格子返回 true；动作对这种格子无效返回 false，格子不变。
     * 永久动作触发 cellChanged（CellEdits 重建画面、重新寻路）；临时动作走 NavGrid.onCellChanged，同一条路径。
     */
    apply(action: CellAction, gx: number, gz: number): boolean {
        const from = this.nav.kind(gx, gz);
        const r = CELL_ACTIONS[action][from];
        if (!r) return false;
        const k = gx + "," + gz;
        if (action === "melt") {
            // 冰面融化：取消计时，恢复成冻之前的类型（没记录就按表）
            const t = this.temps.get(k);
            this.temps.delete(k);
            const to = t ? t.before : r.to;
            this.nav.setCellTemp(gx, gz, to);
            this.melted++;
            this.changed(gx, gz, from, to, action);
            return true;
        }
        if (r.temp) {
            const mul = this.iceMul ? this.iceMul() : 1;
            this.temps.set(k, { gx, gz, before: from, left: mul === 1 || !(mul > 0) ? this.iceSeconds : this.iceSeconds * mul });
            this.nav.setCellTemp(gx, gz, r.to);
            this.changed(gx, gz, from, r.to, action);
            return true;
        }
        this.nav.setCell(gx, gz, r.to);
        if (action === "burn" && (from === Cell.Bush || from === Cell.Thicket) && this.edits) {
            this.edits.extendLife(gx, gz, BURN_REGROW_SECONDS - EDIT_EXPIRE_SECONDS[r.to]);
        }
        const perm = PERMANENT_FROM[action];
        if (perm && perm.indexOf(from) >= 0 && this.edits) this.edits.markPermanent(gx, gz);
        this.changed(gx, gz, from, r.to, action);
        return true;
    }

    /** 发 terrainChanged（任务 3.3） */
    private changed(gx: number, gz: number, from: number, to: number, cause: CellAction) {
        events.emit("terrainChanged", { gx, gz, from, to, cause });
    }

    /** 每帧调用，dt 是真实秒。临时冰面到时融化 */
    update(dt: number) {
        if (!(dt > 0) || !isFinite(dt) || this.temps.size === 0) return;
        for (const [k, t] of this.temps) {
            t.left -= dt;
            if (t.left > 0) continue;
            this.temps.delete(k);
            // 块被回收过：重新生成时本来就是原样，不用恢复（也不为了恢复去生成块）
            const cx = Math.floor(t.gx / CHUNK_CELLS), cz = Math.floor(t.gz / CHUNK_CELLS);
            if (!this.nav.isCached(cx, cz)) continue;
            if (this.nav.kind(t.gx, t.gz) === Cell.Ice) { this.nav.setCellTemp(t.gx, t.gz, t.before); this.melted++; }
        }
    }
}

