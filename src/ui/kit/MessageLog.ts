/**
 * 消息记录（说明面板"消息记录"页）：把一闪而过的提示记下来，玩家能翻回去看。
 *
 * 记什么（组装根接线，见 src/Game.ts）：事件卡片（ui/kit/Toast.onEvent）、操作提示（ui/kit/Hint.onShown）、
 * 重大横幅（ui/kit/MajorBanner.onShown）、地名横幅（ui/AreaBanner.onShow：换区域和点亮新地点，同一区域里换小地名不记）。
 * 拾取（"+3 橡木"）不记：数量多、价值低，会把别的消息挤掉。
 *
 * 规则：
 * - 新的在前（entries[0] 是最新的），最多 MESSAGE_LOG_MAX 条，超出丢最旧的；
 * - 和最新一条的种类、文字都相同时不新增，只把次数 +1、时间改成这一次（例如反复切换元素时"风元素"只占一行）；
 * - 不存档（关掉游戏就没了）。
 * 时间用组装根给的秒数（游戏启动后的真实秒数），显示时用 messageAgo 换成"刚才""3 分钟前"。
 *
 * 纯逻辑，不依赖 Laya（tools/test/messagelog.test.ts 测）。
 */

/** 最多保留几条 */
export const MESSAGE_LOG_MAX = 60;

/** 消息来源：事件卡片、操作提示、重大横幅、地名横幅 */
export type MessageKind = "event" | "hint" | "major" | "place";

/** 每种来源在列表里的前缀 */
export const MESSAGE_KIND_TAG: Readonly<Record<MessageKind, string>> = {
    event: "提示",
    hint: "操作",
    major: "重要",
    place: "地点",
};

export interface MessageEntry {
    readonly kind: MessageKind;
    readonly text: string;
    /** 最近一次出现的时间（秒） */
    time: number;
    /** 连续出现了几次（≥ 1） */
    count: number;
}

export class MessageLog {
    /** 新的在前 */
    readonly entries: MessageEntry[] = [];
    /** 每变一次 +1（面板据此判断要不要重画） */
    revision = 0;

    constructor(readonly max = MESSAGE_LOG_MAX) { }

    /** 记一条。空文字忽略；和最新一条相同时合并（次数 +1） */
    add(kind: MessageKind, text: string, time: number): void {
        if (!text) return;
        const t = time >= 0 && isFinite(time) ? time : 0;
        const top = this.entries[0];
        if (top && top.kind === kind && top.text === text) {
            top.count++;
            top.time = t;
        } else {
            this.entries.unshift({ kind, text, time: t, count: 1 });
            if (this.entries.length > this.max) this.entries.length = this.max;
        }
        this.revision++;
    }

    clear(): void {
        if (this.entries.length === 0) return;
        this.entries.length = 0;
        this.revision++;
    }
}

/** 过了多久："刚才"（不到 1 分钟）、"N 分钟前"、"N 小时前" */
export function messageAgo(now: number, time: number): string {
    const s = Math.max(0, now - time);
    if (!(s >= 60)) return "刚才";
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} 分钟前`;
    return `${Math.floor(m / 60)} 小时前`;
}

/** 列表里的一行："[提示] 刚才 · 已保存 ×3" */
export function messageLine(e: MessageEntry, now: number): string {
    const times = e.count > 1 ? ` ×${e.count}` : "";
    return `[${MESSAGE_KIND_TAG[e.kind]}] ${messageAgo(now, e.time)} · ${e.text}${times}`;
}
