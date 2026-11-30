/**
 * 砍树得木材（设计 10 §2；阶段 4 补上）：监听 terrainChanged，cause 为 "chop"、砍前是树（Cell.Tree）时，
 * 按树所在区域给 CHOP_WOOD 表里的木材 CHOP_WOOD_YIELD 个（长风原橡木、赤枫丘枫木）。砍灌木、表外区域不给。
 *
 * 给的东西走注入的 give 回调（组装根：加进背包、左侧拾取提示、发 itemGained，source "gather"，收集任务照常计数）。
 * 不依赖 Laya，tools/test/chopwood.test.ts 直接测。
 */
import { events } from "../../core/GameEvents";
import { CHOP_WOOD, CHOP_WOOD_YIELD } from "../../data/World";
import { areaAt } from "../../world/Areas";
import { CELL, Cell } from "../../world/WorldConfig";

export interface ChopWoodOptions {
    /** 给木材（组装根接背包、提示、itemGained） */
    give: (id: string, n: number) => void;
    /** 世界坐标所在区域名，默认 world/Areas 的 areaAt（测试注入） */
    areaOf?: (x: number, z: number) => string;
}

/** 砍倒 (gx, gz) 这棵树给什么木材；不给时 null（纯函数） */
export function chopWoodFor(from: number, cause: string, areaName: string): string | null {
    if (cause !== "chop" || from !== Cell.Tree) return null;
    return Object.prototype.hasOwnProperty.call(CHOP_WOOD, areaName) ? CHOP_WOOD[areaName] : null;
}

export class ChopWood {
    constructor(private readonly o: ChopWoodOptions) {
        events.on("terrainChanged", this, e => this.onChanged(e.gx, e.gz, e.from, e.cause));
    }

    destroy() {
        events.offAll(this);
    }

    /** terrainChanged 的处理（测试也直接调） */
    onChanged(gx: number, gz: number, from: number, cause: string) {
        if (cause !== "chop" || from !== Cell.Tree) return;
        const x = (gx + 0.5) * CELL, z = (gz + 0.5) * CELL;
        const id = chopWoodFor(from, cause, (this.o.areaOf || areaAt)(x, z));
        if (id) this.o.give(id, CHOP_WOOD_YIELD);
    }
}
