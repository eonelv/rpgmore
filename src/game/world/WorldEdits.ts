/**
 * 世界改动的持久化和过期（任务 2.5，设计 17 §2、§8）：砍掉的树、砍掉的灌木写进存档，过期后长回来。
 *
 * 分工：
 * - 改动本身（格子 → 新类型，按块）在 world/NavGrid 的 edits 里，块重新生成时由 NavGrid 叠加，ChunkManager 不改（计划修订 #84 ③）。
 * - 本类只记每条改动的**时间**（GameClock.seconds），负责存档（Persistent，saveKey "worldEdits"）、读档时把改动交给
 *   NavGrid.importEdits、定期检查过期并把格子恢复成生成时的类型。
 * - 画面重建、重新寻路仍由 CellEdits 监听 cellChanged 完成；恢复格子走 NavGrid 的 onCellChanged → cellChanged，同一条路径。
 *
 * 为什么不写在 CellEdits 里：CellEdits 依赖 ChunkManager、小地图（Laya），本类只依赖 NavGrid 和事件，可以在 Node 里测试。
 *
 * 规则（数值在 data/World.ts）：
 * - 烧掉的灌木 30 分钟长回：extendLife 给个别格子加额外时间（只在内存里，任务 3.2）。
 * - 永久标记（任务 3.3）：markPermanent 让个别格子的改动不过期（烧掉的藤蔓墙变成草地，但不能像灌木那样长回，设计 05 §4.8）。
 *   标记写进存档（字段 p），格子再次被改、改回原样时清掉。
 * - 过期按"改动后的类型"查表：树桩 3 个游戏日、草地（砍掉的灌木）1 个游戏日；表里没有的类型永久保留。
 * - 时间用游戏时间（GameClock.seconds，存档里有；休息跳过时间也算），不用 Date.now（计划修订 #83）。
 * - 过期的格子上有单位（主角或怪物，中心到格子边的方形距离不到 REGROW_CLEARANCE 米）时这次不长，下次检查再试，不会把单位卡在树里。
 * - 格子被改回生成时的类型时，从 edits 里删掉（不留无用记录）。
 * - 检查间隔 EXPIRE_CHECK_SECONDS（按帧 dt 累计）；还没到最早的过期时间时不遍历。
 *
 * 存档格式（紧凑，5000 棵树约 15 KB）：
 *   { v: 1, h: 保存时的游戏小时数, c: [[cx, cz, 类型, "格子串", 类型, "格子串", ...], ...], p?: [[cx, cz, 块内索引, ...], ...] }
 * p 是永久标记（任务 3.3），没有标记时不写这个字段，所以旧存档、没有藤蔓墙的存档和以前逐字节相同；
 * 旧存档没有 p，读出来就是没有永久标记，不需要迁移，v 仍为 1。
 * 每个格子 3 个字符（URL 安全的 base64，18 位）：块内索引（10 位）× 256 + 距保存时的小时数（8 位，最大 255）。
 * 时间精确到游戏 1 小时（EDIT_TIME_STEP），读档后最多提前 1 小时（现实 60 秒）过期。
 * 小时数超过 255 记成 255：会过期的类型过期时间都短于 255 小时（测试检查），所以只影响永久改动，而永久改动不看时间。
 */
import { events } from "../../core/GameEvents";
import { registerReadout } from "../../core/Debug";
import { Persistent } from "../../core/Save";
import { Vec2 } from "../../core/Types";
import {
    BASE_CACHE_CHUNKS, EDIT_EXPIRE_SECONDS, EDIT_TIME_STEP, EXPIRE_CHECK_SECONDS, EXPIRE_MAX_BASE_GEN, EXPIRE_MAX_PER_CHECK,
    REGROW_CLEARANCE,
} from "../../data/World";
import { EditChunk, NavGrid } from "../../world/NavGrid";
import { ChunkData, generateChunk } from "../../world/WorldGen";
import { CELL, CHUNK_CELLS, Cell, chunkKey } from "../../world/WorldConfig";

/** 存档内容 */
export interface WorldEditsSave {
    /** 格式版本 */
    v: number;
    /** 保存时的游戏小时数（floor(GameClock.seconds / EDIT_TIME_STEP)） */
    h: number;
    /** 每块一项：[cx, cz, 类型, 格子串, 类型, 格子串, ...] */
    c: (number | string)[][];
    /** 永久标记（任务 3.3，可选）：每块一项 [cx, cz, 块内索引, 块内索引, ...]，索引升序 */
    p?: number[][];
}

/** 读取游戏时间（core/GameClock） */
export interface ClockReader {
    readonly seconds: number;
}

/** 可能站在格子上的单位：主角（game/actors/Player）和怪物（game/actors/MonsterManager） */
export interface Occupants {
    readonly player: { readonly pos: Vec2 };
    readonly monsters: readonly { readonly pos: Vec2 }[];
}

/** 存档格式版本 */
const FORMAT = 1;
/** 一个块的格子数 */
const CELLS = CHUNK_CELLS * CHUNK_CELLS;
/** 时间占的位数对应的范围（8 位） */
const AGE_RANGE = 256;
/** 每个格子的字符数 */
const CHARS_PER_CELL = 3;
/** base64 一个字符的取值数 */
const B64 = 64;
/** URL 安全的 base64 字母表（不需要 JSON 转义） */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** 合法的格子类型的最大值 */
const MAX_KIND = Math.max(...Object.keys(Cell).map(k => (Cell as Record<string, number>)[k]));
/** chunkKey 能表示的块坐标范围 */
const CHUNK_MIN = -32768, CHUNK_MAX = 32767;

const B64_INDEX: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) B64_INDEX[ALPHABET[i]] = i;

function isInt(v: unknown, lo: number, hi: number): v is number {
    return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
}

/**
 * 单位中心到格子 (gx, gz) 的方形距离（x、z 两个方向取大的）是否小于 r（米）。
 * 用方形距离是因为 world/Mover 按边长 2 × 0.45 米的方形检查碰撞：斜对角贴着格子角的单位也会被卡住。
 */
export function nearCell(p: Vec2, gx: number, gz: number, r: number): boolean {
    const x0 = gx * CELL, z0 = gz * CELL;
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + CELL));
    const dz = Math.max(z0 - p.z, 0, p.z - (z0 + CELL));
    return Math.max(dx, dz) < r;
}

export class WorldEdits implements Persistent<WorldEditsSave> {
    readonly saveKey = "worldEdits";
    /** 每条改动的时间（GameClock.seconds）：chunkKey → (块内索引 → 时间)。和 NavGrid 的 edits 一一对应 */
    private times = new Map<number, Map<number, number>>();
    /** 个别格子的额外存活时间（秒）：chunkKey → (块内索引 → 秒)。只在内存里，不存档（见 extendLife） */
    private extra = new Map<number, Map<number, number>>();
    /** 永久标记：chunkKey → 块内索引的集合。标记的格子不过期（见 markPermanent），写进存档 */
    private permanent = new Map<number, Set<number>>();
    /** 生成时的原始块数据（最近用过的几块），判断"改回原样"、恢复格子时用 */
    private bases = new Map<number, ChunkData>();
    /** 正在由本类修改 NavGrid（读档、过期恢复）：这时的 cellChanged 不当作玩家的改动 */
    private applying = false;
    /** 距上次检查累计的真实秒数 */
    private acc = 0;
    /** 上次检查没做完（数量或生成预算用完），下一帧接着做 */
    private pending = false;
    /** 最早的过期时间；当前时间小于它时检查不用遍历 */
    private nextExpiry = 0;
    /** 累计长回来的格子数（DEBUG 读数和测试用） */
    regrown = 0;
    private unregisterReadout: () => void = () => { };

    constructor(private nav: NavGrid, private clock: ClockReader, private occupants: Occupants) {
        events.on("cellChanged", this, e => this.onCellChanged(e.cx, e.cz, e.gx, e.gz));
        this.unregisterReadout = registerReadout("世界改动", () => this.describe());
    }

    destroy() {
        events.offAll(this);
        this.unregisterReadout();
    }

    /** 记录的改动条数 */
    get count(): number {
        let n = 0;
        for (const m of this.times.values()) n += m.size;
        return n;
    }

    /** 某个格子改动的时间；没有改动返回 -1（测试和 DEBUG 用） */
    timeOf(gx: number, gz: number): number {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const m = this.times.get(chunkKey(cx, cz));
        const t = m ? m.get((gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS)) : undefined;
        return t === undefined ? -1 : t;
    }

    /**
     * 让某个格子的改动比过期表多活 seconds 秒（任务 3.2：烧掉的灌木 30 分钟长回，表里的草地是 1 个游戏日）。
     * 要在格子改动（setCell 触发 cellChanged）之后调用；格子没有改动记录时什么都不做。
     * 只在内存里：存档不记，读档后按过期表算。格子再次被改、改回原样或长回时清掉。
     */
    extendLife(gx: number, gz: number, seconds: number) {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const key = chunkKey(cx, cz);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        const m = this.times.get(key);
        if (!m || !m.has(i) || !(seconds > 0)) return;
        let e = this.extra.get(key);
        if (!e) { e = new Map(); this.extra.set(key, e); }
        e.set(i, seconds);
    }

    /**
     * 让某个格子的改动永久保留，不按过期表长回（任务 3.3：烧掉的藤蔓墙，设计 05 §4.8）。
     * 要在格子改动（setCell 触发 cellChanged）之后调用；格子没有改动记录时什么都不做。
     * 写进存档。格子再次被改或改回原样时清掉。
     */
    markPermanent(gx: number, gz: number) {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const key = chunkKey(cx, cz);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        const m = this.times.get(key);
        if (!m || !m.has(i)) return;
        let p = this.permanent.get(key);
        if (!p) { p = new Set(); this.permanent.set(key, p); }
        p.add(i);
        this.clearExtra(key, i);
    }

    /** 这个格子有没有永久标记（测试和 DEBUG 用） */
    isPermanent(gx: number, gz: number): boolean {
        const cx = Math.floor(gx / CHUNK_CELLS), cz = Math.floor(gz / CHUNK_CELLS);
        const p = this.permanent.get(chunkKey(cx, cz));
        return !!p && p.has((gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS));
    }

    private clearPermanent(key: number, i: number) {
        const p = this.permanent.get(key);
        if (p) { p.delete(i); if (p.size === 0) this.permanent.delete(key); }
    }

    private clearExtra(key: number, i: number) {
        const e = this.extra.get(key);
        if (e) { e.delete(i); if (e.size === 0) this.extra.delete(key); }
    }

    /** DEBUG 读数，例如 "312 格 · 已长回 5" */
    describe(): string {
        return `${this.count} 格 · 已长回 ${this.regrown}`;
    }

    /**
     * 每帧调用，dt 是真实秒（和 GameClock.advance 同一个 dt，§3.1 第 11 条）。
     * 每 EXPIRE_CHECK_SECONDS 秒检查一次过期；上次没做完时下一帧接着做。
     */
    update(dt: number) {
        if (dt > 0 && isFinite(dt)) this.acc += dt;
        if (!this.pending && this.acc < EXPIRE_CHECK_SECONDS) return;
        this.acc = 0;
        this.pending = this.expire();
    }

    /**
     * 过期检查：恢复已过期的格子。返回 true = 还有没做完的（数量上限或生成预算用完）。
     * 当前时间小于最早的过期时间时直接返回，不遍历。
     */
    expire(): boolean {
        const now = this.clock.seconds;
        if (now < this.nextExpiry) return false;
        let next = Infinity, done = 0, gens = 0, more = false;
        for (const [key, m] of this.times) {
            const cx = Math.floor(key / 65536) - 32768, cz = (key % 65536) - 32768;
            for (const [i, t0] of m) {
                const gx = cx * CHUNK_CELLS + (i % CHUNK_CELLS), gz = cz * CHUNK_CELLS + Math.floor(i / CHUNK_CELLS);
                const kind = this.nav.editOf(gx, gz);
                if (kind < 0) { m.delete(i); this.clearPermanent(key, i); continue; }   // NavGrid 里已经没有这条（不应发生），同步删掉
                const life = EDIT_EXPIRE_SECONDS[kind];
                if (life === undefined) continue;   // 永久改动
                const perm = this.permanent.get(key);
                if (perm && perm.has(i)) continue;   // 永久标记（烧掉的藤蔓墙）
                // 时间在未来（读档时游戏时钟没恢复成功等）：按现在算，不让它永远不过期
                const t = t0 > now ? now : t0;
                if (t !== t0) m.set(i, t);
                const ex = this.extra.get(key);
                const at = t + life + ((ex && ex.get(i)) || 0);
                if (at > now) { if (at < next) next = at; continue; }
                if (done >= EXPIRE_MAX_PER_CHECK) { more = true; continue; }
                if (this.occupied(gx, gz)) { next = now; continue; }   // 有单位站着：下次检查再试
                let base = -1;
                if (this.nav.isCached(cx, cz)) {
                    // 只有寻路数据在缓存里的块才需要原始类型；生成一块约 3 毫秒，每次检查限量
                    if (!this.bases.has(key) && gens >= EXPIRE_MAX_BASE_GEN) { more = true; continue; }
                    if (!this.bases.has(key)) gens++;
                    base = this.baseKind(cx, cz, i);
                }
                m.delete(i);
                this.clearExtra(key, i);
                this.clearPermanent(key, i);
                this.applying = true;
                try { this.nav.revertCell(gx, gz, base); } finally { this.applying = false; }
                this.regrown++;
                done++;
            }
            if (m.size === 0) this.times.delete(key);
        }
        this.nextExpiry = more ? now : next;
        return more;
    }

    serialize(): WorldEditsSave {
        const nowH = Math.floor(this.clock.seconds / EDIT_TIME_STEP);
        const c: (number | string)[][] = [];
        for (const ec of this.nav.exportEdits()) {
            const m = this.times.get(chunkKey(ec.cx, ec.cz));
            // 按类型分组，组内按索引升序（exportEdits 已排好）
            const groups = new Map<number, string[]>();
            for (const [i, kind] of ec.cells) {
                const t = m ? m.get(i) : undefined;
                const h = t === undefined ? nowH : Math.floor(t / EDIT_TIME_STEP);
                const age = Math.min(AGE_RANGE - 1, Math.max(0, nowH - h));
                let g = groups.get(kind);
                if (!g) { g = []; groups.set(kind, g); }
                g.push(encodeCell(i * AGE_RANGE + age));
            }
            const row: (number | string)[] = [ec.cx, ec.cz];
            const kinds = Array.from(groups.keys()).sort((a, b) => a - b);
            for (const k of kinds) row.push(k, groups.get(k).join(""));
            c.push(row);
        }
        const out: WorldEditsSave = { v: FORMAT, h: nowH, c };
        // 永久标记：只导出 NavGrid 里仍有改动的格子；没有标记时不写字段（和 3.3 之前的存档逐字节相同）
        const p: number[][] = [];
        const keys = Array.from(this.permanent.keys()).sort((a, b) => a - b);
        for (const key of keys) {
            const cx = Math.floor(key / 65536) - 32768, cz = (key % 65536) - 32768;
            const idx = Array.from(this.permanent.get(key)).filter(i =>
                this.nav.editOf(cx * CHUNK_CELLS + (i % CHUNK_CELLS), cz * CHUNK_CELLS + Math.floor(i / CHUNK_CELLS)) >= 0);
            if (!idx.length) continue;
            idx.sort((a, b) => a - b);
            p.push([cx, cz, ...idx]);
        }
        if (p.length) out.p = p;
        return out;
    }

    /**
     * 读档：解析存档，用 NavGrid.importEdits 整体替换改动（已加载的块立即更新并重建画面）。
     * 坏数据（版本不对、块坐标越界、类型非法、格子串有非法字符或长度不对、NaN）跳过对应的部分，其余照常恢复。
     */
    deserialize(data: WorldEditsSave | undefined): void {
        const list: EditChunk[] = [];
        const times = new Map<number, Map<number, number>>();
        const permanent = new Map<number, Set<number>>();
        let bad = 0;
        if (data && typeof data === "object" && data.v === FORMAT && isInt(data.h, 0, Number.MAX_SAFE_INTEGER)
            && Array.isArray(data.c)) {
            const nowH = data.h;
            for (const row of data.c) {
                if (!Array.isArray(row) || !isInt(row[0], CHUNK_MIN, CHUNK_MAX) || !isInt(row[1], CHUNK_MIN, CHUNK_MAX)) { bad++; continue; }
                const cx = row[0], cz = row[1];
                const key = chunkKey(cx, cz);
                const cells: [number, number][] = [];
                let m = times.get(key);
                for (let j = 2; j + 1 < row.length; j += 2) {
                    const kind = row[j], s = row[j + 1];
                    if (!isInt(kind, 0, MAX_KIND) || typeof s !== "string" || s.length % CHARS_PER_CELL !== 0) { bad++; continue; }
                    for (let p = 0; p < s.length; p += CHARS_PER_CELL) {
                        const v = decodeCell(s, p);
                        if (v < 0) { bad++; continue; }
                        const i = Math.floor(v / AGE_RANGE), age = v % AGE_RANGE;
                        if (i >= CELLS) { bad++; continue; }
                        cells.push([i, kind]);
                        if (!m) { m = new Map(); times.set(key, m); }
                        m.set(i, Math.max(0, nowH - age) * EDIT_TIME_STEP);
                    }
                }
                if ((row.length - 2) % 2 !== 0) bad++;
                if (cells.length) list.push({ cx, cz, cells });
            }
            // 永久标记（任务 3.3，可选字段）：只认存档里有改动的格子
            if (data.p !== undefined && !Array.isArray(data.p)) bad++;
            else if (data.p) for (const row of data.p) {
                if (!Array.isArray(row) || !isInt(row[0], CHUNK_MIN, CHUNK_MAX) || !isInt(row[1], CHUNK_MIN, CHUNK_MAX)) { bad++; continue; }
                const key = chunkKey(row[0], row[1]);
                const m = times.get(key);
                for (let j = 2; j < row.length; j++) {
                    const i = row[j];
                    if (!isInt(i, 0, CELLS - 1) || !m || !m.has(i)) { bad++; continue; }
                    let ps = permanent.get(key);
                    if (!ps) { ps = new Set(); permanent.set(key, ps); }
                    ps.add(i);
                }
            }
        } else if (data !== undefined) {
            bad++;
        }
        if (bad) console.warn(`[WorldEdits] 存档里有 ${bad} 处坏数据，已跳过`);
        this.times = times;
        this.permanent = permanent;
        this.extra.clear();
        this.applying = true;
        try { this.nav.importEdits(list); } finally { this.applying = false; }
        // 同一个格子在存档里出现两次时以后一次为准，importEdits 也是这样，两边一致
        this.acc = 0;
        this.pending = false;
        this.nextExpiry = 0;   // 读档后的第一次检查遍历一遍，算出最早的过期时间
    }

    /** 玩家（或以后的其他来源）改了格子：记时间；改回了生成时的类型就删掉这条改动 */
    private onCellChanged(cx: number, cz: number, gx: number, gz: number) {
        if (this.applying) return;
        const kind = this.nav.editOf(gx, gz);
        if (kind < 0) return;
        const key = chunkKey(cx, cz);
        const i = (gz - cz * CHUNK_CELLS) * CHUNK_CELLS + (gx - cx * CHUNK_CELLS);
        let m = this.times.get(key);
        this.clearExtra(key, i);   // 格子又被改了：之前的额外时间作废
        this.clearPermanent(key, i);   // 永久标记也作废（要的话由改它的动作重新标）
        if (kind === this.baseKind(cx, cz, i)) {
            this.applying = true;
            try { this.nav.revertCell(gx, gz, kind); } finally { this.applying = false; }
            if (m) { m.delete(i); if (m.size === 0) this.times.delete(key); }
            return;
        }
        if (!m) { m = new Map(); this.times.set(key, m); }
        const now = this.clock.seconds;
        m.set(i, now);
        const life = EDIT_EXPIRE_SECONDS[kind];
        if (life !== undefined && now + life < this.nextExpiry) this.nextExpiry = now + life;
    }

    /** 主角或怪物是否站在（或贴着）这个格子 */
    private occupied(gx: number, gz: number): boolean {
        if (nearCell(this.occupants.player.pos, gx, gz, REGROW_CLEARANCE)) return true;
        for (const m of this.occupants.monsters) if (nearCell(m.pos, gx, gz, REGROW_CLEARANCE)) return true;
        return false;
    }

    /** 格子生成时的类型（原始块数据缓存最近 BASE_CACHE_CHUNKS 块） */
    private baseKind(cx: number, cz: number, i: number): number {
        const key = chunkKey(cx, cz);
        let b = this.bases.get(key);
        if (b) {
            this.bases.delete(key);   // 移到最后 = 最近用过
        } else {
            b = generateChunk(cx, cz);
            if (this.bases.size >= BASE_CACHE_CHUNKS) this.bases.delete(this.bases.keys().next().value);
        }
        this.bases.set(key, b);
        return b.kinds[i];
    }
}

/** 18 位整数 → 3 个 base64 字符（高位在前） */
function encodeCell(v: number): string {
    return ALPHABET[Math.floor(v / (B64 * B64)) % B64] + ALPHABET[Math.floor(v / B64) % B64] + ALPHABET[v % B64];
}

/** 从 s[p..p+2] 解出 18 位整数；有非法字符返回 -1 */
function decodeCell(s: string, p: number): number {
    const a = B64_INDEX[s[p]], b = B64_INDEX[s[p + 1]], c = B64_INDEX[s[p + 2]];
    if (a === undefined || b === undefined || c === undefined) return -1;
    return (a * B64 + b) * B64 + c;
}
