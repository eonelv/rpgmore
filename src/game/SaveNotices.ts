/**
 * 存档状态 → 给玩家的提示（阶段 2 批次 A 接线，2.4 集成说明第 3 条）。
 * 规则在这里，显示交给注入的 show（目前是 AreaBanner.hint 那一行小字；阶段 2 做设计 19 §5 的提示组件后改为"事件"卡片，计划修订 #73）。
 *
 * | 条件 | 文字 | 时机 |
 * |---|---|---|
 * | savingDisabled | 存档读取失败，且无法备份。本次不会自动保存，原存档已保留 | 读档后一次 |
 * | loadError 且 backedUp | 存档无法读取，已开始新游戏。原存档已备份 | 读档后一次 |
 * | 有 loadWarnings、没有 loadError、已备份 | 部分存档数据读取失败，原存档已备份 | 读档后一次（空槽开新档时初始化失败没有原存档，不提示） |
 * | volatile | 无法使用本地存储，进度在关闭页面后会丢失 | 读档后一次 |
 * | lastResult 变成 notWritable（且不是 savingDisabled） | 存储空间已满，无法保存 | 每次从别的结果变过来时 |
 * | lastResult 变成 failed | 保存失败，稍后会自动重试 | 同上 |
 * | 从 failed / notWritable 回到 ok | 已保存 | 一次 |
 *
 * 正常保存成功不提示；oversize 只在控制台和 DEBUG 面板（AutoSave 已处理）。错误详情只打控制台。
 */
import type { AutoSaveStatus, SaveOutcome } from "./AutoSave";

/** AutoSave 上这一层要用到的部分 */
export interface SaveStatusSource {
    readonly status: AutoSaveStatus;
    onChange(fn: (s: AutoSaveStatus) => void): () => void;
}

export const SAVE_NOTICE = {
    disabled: "存档读取失败，且无法备份。本次不会自动保存，原存档已保留",
    loadError: "存档无法读取，已开始新游戏。原存档已备份",
    warnings: "部分存档数据读取失败，原存档已备份",
    volatile: "无法使用本地存储，进度在关闭页面后会丢失",
    notWritable: "存储空间已满，无法保存",
    failed: "保存失败，稍后会自动重试",
    recovered: "已保存",
} as const;

export class SaveNotices {
    private loadShown = false;
    private lastResult: SaveOutcome = "none";
    private readonly off: () => void;

    constructor(src: SaveStatusSource, private readonly show: (text: string) => void) {
        this.off = src.onChange(s => this.onStatus(s));
    }

    /** 读档完成后调用一次（onChange 在读档完成时也会触发，这里防止重复） */
    private onStatus(s: AutoSaveStatus) {
        if (!this.loadShown) {
            this.loadShown = true;
            const t = s.savingDisabled ? SAVE_NOTICE.disabled
                : s.loadError && s.backedUp ? SAVE_NOTICE.loadError
                    : s.loadWarnings.length > 0 && !s.loadError && s.backedUp ? SAVE_NOTICE.warnings
                        : s.volatile ? SAVE_NOTICE.volatile : null;
            if (t) this.show(t);
            if (s.lastError) console.warn("[Save]", s.lastError, s.backupKey ? `备份：${s.backupKey}` : "");
        }
        const prev = this.lastResult, cur = s.lastResult;
        if (cur === prev) return;
        this.lastResult = cur;
        if (cur === "notWritable" && !s.savingDisabled) this.show(SAVE_NOTICE.notWritable);
        else if (cur === "failed") this.show(SAVE_NOTICE.failed);
        else if (cur === "ok" && (prev === "failed" || prev === "notWritable")) this.show(SAVE_NOTICE.recovered);
        if ((cur === "failed" || cur === "notWritable") && s.lastError) console.warn("[Save]", s.lastError);
    }

    destroy() {
        this.off();
    }
}
