import { SeededRng } from "../core/Rng";
import { ELITE_REPLACE_CHANCE, ELITE_ROLL_SALT } from "../data/Monsters";
import { NavGrid } from "./NavGrid";
import { hash2 } from "./Noise";
import { Vec2 } from "./PathFinder";
import { CELL, CHUNK_SIZE, SEED, chunkKey } from "./WorldConfig";

/** 一个刷怪点的数据（与编辑器组件分离，运行时和编辑器预览共用） */
export interface SpawnInfo {
    /**
     * 唯一标识：编辑器里的节点名（editor/SpawnPoint.toInfo）。monsterKilled 的 spawnId、复活计时的存档键（2.6）。
     * 节点改名后 id 就变了，存档里旧名字的复活计时作废（提前复活）；调整节点顺序、移动位置不影响。
     * 重名或空名的刷怪点不计复活时间（game/actors/SpawnTimers）
     */
    id: string;
    kind: string;
    /** 中心（世界坐标） */
    x: number;
    z: number;
    count: number;
    /** 生成和闲逛的半径（米） */
    radius: number;
    /** 中心所在块不再刷野外随机怪 */
    clearRandom: boolean;
    /**
     * 精英营地（任务 3.15，设计 09 §4、§6）：勾上后这个刷怪点的怪全部是精英（生命 ×4、攻击 ×1.5、经验 ×5、放大 1.3 倍），
     * 被杀后 30 分钟复活。不勾的普通刷怪点每只有 5% 概率替换成精英（spawnIsElite），复活仍是 5 分钟。不填按 false
     */
    elite?: boolean;
}

/** 刷怪点 id（节点名）→ 32 位整数（FNV-1a），给精英替换的确定性随机用 */
function idHash(id: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
    return h | 0;
}

/**
 * 刷怪点 s 的第 slot 只、第 generation 次刷出（0 = 第一次；被杀后复活算下一次）是不是精英（任务 3.15）：
 * - 精英营地（s.elite）：总是精英
 * - 普通刷怪点：按 (刷怪点 id, 序号, 刷出次数) 的哈希，ELITE_REPLACE_CHANCE（5%）替换成精英（设计 09 §4）
 * 确定性随机（实现计划 §3.1 第 1 条）：同一只、同一次刷出永远得到同样的结果，块卸载再加载不会变；
 * 只有被杀、复活之后才重新抽。刷出次数由 MonsterManager 记在内存里，不存档（重开游戏从 0 算，结果和上次开局一样）
 */
export function spawnIsElite(s: Pick<SpawnInfo, "id" | "elite">, slot: number, generation: number): boolean {
    if (s.elite) return true;
    // 序列编号 = 刷怪点 id 和序号混合；序列里第 generation 个数（只在块加载时调用，new 一个小对象可以接受）
    const rng = new SeededRng(SEED + ELITE_ROLL_SALT, idHash(s.id) ^ Math.imul(slot + 1, 0x9e3779b1));
    rng.state = generation;
    return rng.next() < ELITE_REPLACE_CHANCE;
}

/**
 * 第 i 只怪物的出生位置：按刷怪点坐标和序号确定，每次都一样。
 * 编辑器预览和游戏运行用的是同一个函数，所以看到的位置就是实际位置（找不到可走格子时返回 null）。
 */
export function spawnPosition(s: SpawnInfo, i: number, nav: NavGrid): Vec2 | null {
    const seedX = Math.round(s.x * 10), seedZ = Math.round(s.z * 10);
    const a = hash2(seedX + i * 131, seedZ, SEED + 51) * Math.PI * 2;
    const r = Math.sqrt(hash2(seedX, seedZ + i * 137, SEED + 53)) * s.radius;
    const gx = Math.floor((s.x + Math.cos(a) * r) / CELL), gz = Math.floor((s.z + Math.sin(a) * r) / CELL);
    const p = nav.nearestWalkable(gx, gz, 4);
    return p ? { x: (p.gx + 0.5) * CELL, z: (p.gz + 0.5) * CELL } : null;
}

/** 按中心所在的块索引所有刷怪点 */
export class SpawnRegistry {
    private byChunk = new Map<number, SpawnInfo[]>();
    readonly all: SpawnInfo[] = [];

    add(s: SpawnInfo) {
        this.all.push(s);
        const key = chunkKey(Math.floor(s.x / CHUNK_SIZE), Math.floor(s.z / CHUNK_SIZE));
        let list = this.byChunk.get(key);
        if (!list) { list = []; this.byChunk.set(key, list); }
        list.push(s);
    }

    inChunk(cx: number, cz: number): SpawnInfo[] {
        return this.byChunk.get(chunkKey(cx, cz)) ?? [];
    }
}
