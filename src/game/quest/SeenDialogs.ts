/**
 * 看过的对话记录（任务 3.7，设计 17：对话标记要存档）。纯逻辑，不依赖 Laya，tools/test 直接测。
 *
 * 实现 core/Save 的 Persistent，saveKey "dialogs"。
 * - mark(id)：标记一段对话看过（Dialog.onShown 进入每段对话时调一次，含 goto 跳到的分支）。
 * - has(id)：这段对话看过没有（以后任务系统可以用来只触发一次的剧情；阶段 3 仅存档，不改玩法）。
 * - serialize：排序后的 id 数组，结果稳定（存档小、diff 稳定，和 SpawnTimers 导出顺序稳定一致）。
 * - deserialize：坏数据（不是数组、元素不是非空字符串）逐项跳过，其余照常恢复。
 */
import type { Persistent } from "../../core/Save";

export type SeenDialogsSave = string[];

export class SeenDialogs implements Persistent<SeenDialogsSave> {
    readonly saveKey = "dialogs";
    private seen = new Set<string>();

    /** 标记一段对话看过 */
    mark(id: string): void {
        if (id) this.seen.add(id);
    }

    /** 这段对话看过没有 */
    has(id: string): boolean {
        return this.seen.has(id);
    }

    /** 看过的对话数（DEBUG、测试） */
    get count(): number {
        return this.seen.size;
    }

    serialize(): SeenDialogsSave {
        return [...this.seen].sort();
    }

    deserialize(data: SeenDialogsSave | undefined): void {
        this.seen.clear();
        if (!Array.isArray(data)) return;
        for (const id of data) if (typeof id === "string" && id) this.seen.add(id);
    }
}
