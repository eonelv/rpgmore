/**
 * 提示组件（任务 2.7a，计划修订 #73；设计 19 §5 提示规范）。代替 AreaBanner.hint 的一次性提示队列。
 *
 * 本任务实现设计 19 §5 的两个级别：
 * | 级别 | 位置和样子 | 持续 | 同一条再来 |
 * |---|---|---|---|
 * | 事件 event | 右上，小地图（手机上是小地图下方的按钮）下面，一条一张卡片，从上往下排 | 10 秒 | 正在显示或在排队时不再加入 |
 * | 拾取 pickup | 左侧中部，一行一条，新的排在下面，到期的从上面消失 | 2 秒 | 同一个 key 合并数量并重新计时 |
 * 拾取级还可以放一行普通文字（pickupText，例如"背包已满"），同一条文字在显示或排队时不再加入。
 * 重大、引导、环境、操作提示四级不在本任务（阶段 3 以后用到时再加）。
 *
 * 队列上限（2.B 复核建议 2：hint 队列不去重、无上限，素材满时一直捡会越积越多）：每级同时显示的条数有上限，
 * 多出的排队；排队也有上限，满了丢掉最早排队的那条（新的消息更能反映现在的状态，例如"保存失败"之后的"已保存"）。
 *
 * 计时：update(dt) 用帧的真实 dt（实现计划 §3.1 计时规则；面板暂停时提示照常走完），不用 Laya.timer。
 *
 * 结构：ToastModel 是纯逻辑（不依赖 Laya，tools/test/toast.test.ts 直接测），Toast 是显示（Laya 2D 节点，
 * 节点在构造时按显示上限一次建好，之后只改文字和透明度，不在帧循环里 new）。
 *
 * 本文件的常量是界面表现参数（秒、条数、像素），和 ui/HudViews 一样放在 ui/。设计 19 §5 规定的 10 秒、2 秒由测试用字面量锁住。
 */
import { UI_Z } from "../Layers";
import { FALLBACK, TEXT_COLOR } from "./Skins";

// ───────────────────────── 常量 ─────────────────────────

/** 事件卡片的持续时间（秒，设计 19 §5） */
export const EVENT_LIFE = 10;
/** 拾取行的持续时间（秒，设计 19 §5） */
export const PICKUP_LIFE = 2;
/** 同时显示的事件卡片数 */
export const EVENT_MAX_VISIBLE = 3;
/** 排队等待显示的事件数上限 */
export const EVENT_QUEUE_MAX = 5;
/** 同时显示的拾取行数 */
export const PICKUP_MAX_VISIBLE = 5;
/** 排队等待显示的拾取行数上限 */
export const PICKUP_QUEUE_MAX = 10;
/** 淡入、淡出时长（秒，包含在持续时间里） */
export const TOAST_FADE_IN = 0.2;
export const TOAST_FADE_OUT = 0.4;

/** 事件卡片：最大宽度、左右内边距、上下内边距、卡片间隔、离舞台右边的距离、字号（像素） */
export const EVENT_CARD_W_MAX = 320;
const CARD_W_MAX = EVENT_CARD_W_MAX;
const CARD_PAD_X = 10;
const CARD_PAD_Y = 6;
export const EVENT_CARD_GAP = 6;
const CARD_GAP = EVENT_CARD_GAP;
export const EVENT_CARD_RIGHT = 10;
const CARD_RIGHT = EVENT_CARD_RIGHT;
const CARD_FONT = 16;
/** 单行事件卡片的高度：字号 16 + 上下内边距 6 × 2（3.16：ui/QuestTracker 按它算同屏能放几张） */
export const EVENT_CARD_H = CARD_FONT + CARD_PAD_Y * 2;
/** 卡片底色的透明度（只作用于底色，文字不透明） */
const CARD_BG_ALPHA = 0.8;
/** 事件卡片默认的顶边（像素）：小地图上边距 10 + 边长 200 + 间隔 10。手机上组装根用 setEventTop 挪到按钮下面 */
const EVENT_TOP_DEFAULT = 220;
/** 拾取列表：离舞台左边的距离、第一行的位置（舞台高的比例）、行高、字号（像素） */
const PICK_LEFT = 12;
const PICK_TOP_FRAC = 0.45;
const PICK_ROW_H = 24;
const PICK_FONT = 18;

/** 提示的颜色 */
export const TOAST_COLOR = {
    /** 普通 */
    normal: TEXT_COLOR.body,
    /** 警告（背包满、存档失败） */
    warn: "#ffb46a",
    /** 拾取数量 */
    pickup: "#e9f5c8",
} as const;

// ───────────────────────── 纯逻辑 ─────────────────────────

/** 一条提示 */
export interface ToastEntry {
    /** 去重 / 合并用的键 */
    readonly key: string;
    /** 显示的文字（拾取合并后会变） */
    text: string;
    /** 拾取合并的数量；普通文字为 0 */
    count: number;
    /** 拾取的名称（text = "+count label"）；普通文字为 "" */
    readonly label: string;
    color: string;
    /** 已显示的时间（秒）；排队中为 0 */
    age: number;
    /** 到期时刻（age 达到 life 时消失）；拾取合并时延长 */
    life: number;
}

/** 一个级别的显示列表和排队 */
class Lane {
    readonly shown: ToastEntry[] = [];
    readonly queue: ToastEntry[] = [];
    /** 因为排队满被丢掉的条数（DEBUG 读数） */
    dropped = 0;
    constructor(public maxShown: number, readonly maxQueue: number) { }

    /**
     * 改同时显示的上限（3.14b：手机上按剩余高度减少同屏卡片数）。
     * 调小时多出来的、最新显示的几条退回排队的最前面（再显示时重新计时）；调大时下一次 update 从排队里补。
     * 返回显示列表是否变了
     */
    setMaxShown(n: number): boolean {
        this.maxShown = n;
        let changed = false;
        while (this.shown.length > n) {
            const e = this.shown.pop()!;
            e.age = 0;
            this.queue.unshift(e);
            changed = true;
        }
        while (this.queue.length > this.maxQueue) { this.queue.shift(); this.dropped++; }
        return changed;
    }

    find(key: string): ToastEntry | null {
        for (const e of this.shown) if (e.key === key) return e;
        for (const e of this.queue) if (e.key === key) return e;
        return null;
    }

    isShown(e: ToastEntry): boolean { return this.shown.indexOf(e) >= 0; }

    add(e: ToastEntry) {
        if (this.shown.length < this.maxShown) { this.shown.push(e); return; }
        this.queue.push(e);
        while (this.queue.length > this.maxQueue) { this.queue.shift(); this.dropped++; }
    }

    /** 推进 dt 秒；返回是否有变化（有条目到期或补进来） */
    update(dt: number): boolean {
        let changed = false;
        for (let i = this.shown.length - 1; i >= 0; i--) {
            const e = this.shown[i];
            e.age += dt;
            if (e.age >= e.life) { this.shown.splice(i, 1); changed = true; }
        }
        while (this.shown.length < this.maxShown && this.queue.length > 0) {
            const e = this.queue.shift();
            e.age = 0;
            this.shown.push(e);
            changed = true;
        }
        return changed;
    }

    clear() { this.shown.length = 0; this.queue.length = 0; }
}

/** 透明度：淡入、停留、淡出 */
export function toastAlpha(age: number, life: number): number {
    if (!(life > 0)) return 0;
    const a = Math.min(1, age / TOAST_FADE_IN, (life - age) / TOAST_FADE_OUT);
    return a > 0 ? a : 0;
}

export class ToastModel {
    readonly events = new Lane(EVENT_MAX_VISIBLE, EVENT_QUEUE_MAX);
    readonly picks = new Lane(PICKUP_MAX_VISIBLE, PICKUP_QUEUE_MAX);
    /** 显示列表变化的计数（视图据此判断要不要重排） */
    revision = 0;
    /** setEventMax 给的同屏上限（fitEvents 只临时收紧 events.maxShown） */
    private eventCap = EVENT_MAX_VISIBLE;
    /** 一条事件提示被收下时调用（去重丢掉的不调）。组装根记进消息记录（ui/kit/MessageLog） */
    onEvent: ((text: string) => void) | null = null;

    /**
     * 事件级提示（右上卡片，10 秒）。同一条文字正在显示或在排队时不加入，返回 false
     */
    event(text: string, color: string = TOAST_COLOR.normal): boolean {
        if (!text || this.events.find(text)) return false;
        this.events.add({ key: text, text, count: 0, label: "", color, age: 0, life: EVENT_LIFE });
        this.revision++;
        if (this.onEvent) this.onEvent(text);
        return true;
    }

    /**
     * 拾取级：同一个 key 的数量合并（"+3 橡木" 再捡 2 个变成 "+5 橡木"）。
     * 正在显示的合并后重新计时；还在排队的只加数量。count <= 0 忽略
     * @param key 合并用的键（素材 id、"gold" 等） @param label 显示的名称
     */
    pickup(key: string, label: string, count: number, color: string = TOAST_COLOR.pickup): boolean {
        if (!(count > 0) || !key) return false;
        const k = "pick:" + key;
        const old = this.picks.find(k);
        if (old) {
            old.count += count;
            old.text = pickupLabel(old.count, old.label);
            // 正在显示的重新计时：从现在起再显示满 PICKUP_LIFE 秒。已经淡入完的保持完全显示（不重新淡入），
            // 所以 age 不清零，只把到期时刻往后推
            if (this.picks.isShown(old)) old.life = old.age + PICKUP_LIFE;
            this.revision++;
            return true;
        }
        this.picks.add({ key: k, text: pickupLabel(count, label), count, label, color, age: 0, life: PICKUP_LIFE });
        this.revision++;
        return true;
    }

    /** 拾取列表里的一行普通文字（"背包已满，装备留在地上"）。同一条正在显示或排队时不加入 */
    pickupText(text: string, color: string = TOAST_COLOR.warn): boolean {
        const k = "text:" + text;
        if (!text || this.picks.find(k)) return false;
        this.picks.add({ key: k, text, count: 0, label: "", color, age: 0, life: PICKUP_LIFE });
        this.revision++;
        return true;
    }

    /** 每帧调用，dt 是真实时间（秒）；非法值当作 0 */
    update(dt: number) {
        const t = dt > 0 && isFinite(dt) ? dt : 0;
        const a = this.events.update(t);
        const b = this.picks.update(t);
        if (a || b) this.revision++;
    }

    /**
     * 同时显示的事件卡片数（1 ~ EVENT_MAX_VISIBLE，非法值按 EVENT_MAX_VISIBLE）。
     * 调小时多出的卡片退回排队，调大时下一次 update 补上
     */
    setEventMax(n: number) {
        const v = n >= 1 && isFinite(n) ? Math.min(EVENT_MAX_VISIBLE, Math.floor(n)) : EVENT_MAX_VISIBLE;
        this.eventCap = v;
        if (v === this.events.maxShown) return;
        this.events.setMaxShown(v);
        this.revision++;
    }

    /**
     * 按实际高度少排（3.10，计划修订 #106 ①）：显示的卡片超过 n 张时，多出的（最新显示的）退回排队最前面。
     * 只临时收紧 events.maxShown，不改 setEventMax 记下的上限 eventMax；restoreEventMax 恢复
     */
    fitEvents(n: number) {
        const v = Math.max(1, Math.floor(n));
        if (v >= this.events.maxShown) return;
        this.events.setMaxShown(v);
        this.revision++;
    }

    /** setEventMax 记下的上限（fitEvents 收紧前） */
    get eventMax(): number { return this.eventCap; }

    /** 恢复 fitEvents 收紧前的上限，并从排队里补（返回有没有收紧过） */
    restoreEventMax(): boolean {
        if (this.events.maxShown >= this.eventCap) return false;
        this.events.setMaxShown(this.eventCap);
        if (this.events.update(0)) this.revision++;
        return true;
    }

    clear() {
        this.events.clear();
        this.picks.clear();
        this.revision++;
    }
}

/** 事件卡片区（3.16 / 3.14b，ui/QuestTracker 算）：顶边、右边（舞台 x）、卡片宽、同屏最多几张 */
export interface EventArea {
    readonly top: number;
    readonly right: number;
    readonly width: number;
    readonly max: number;
}

/** 拾取行的文字："+3 橡木" */
export function pickupLabel(count: number, label: string): string {
    return `+${count} ${label}`;
}

// ───────────────────────── 显示 ─────────────────────────

interface Card { box: Laya.Sprite; bg: Laya.Sprite; text: Laya.Text; entry: ToastEntry | null; w: number; h: number }

/**
 * 提示的显示。用法（组装根）：
 *   const toast = new Toast();
 *   toast.event("已保存");                         // 事件卡片
 *   toast.pickup("oak", "橡木", 3);                // 拾取合并
 *   toast.pickupText("背包已满，装备留在地上");      // 拾取列表里的一行文字
 *   每帧 toast.update(dt)（真实 dt）
 *   手机上 toast.setEventTop(topRightButtonsBottom(...) + 间隔)，让卡片排在右上按钮下面
 *   有任务栏时 toast.setEventArea(...)（ui/QuestTracker.onEventArea 给出顶边、右边、宽、同屏张数，3.14b）
 */
export class Toast {
    readonly model = new ToastModel();
    private root = new Laya.Sprite();
    private cards: Card[] = [];
    private rows: Laya.Text[] = [];
    private eventTop = EVENT_TOP_DEFAULT;
    /** setEventArea 给的卡片右边（舞台 x）和宽；null = 默认（靠舞台右边，宽 min(320, W − 20)） */
    private eventRight: number | null = null;
    private eventW: number | null = null;
    private shownRev = -1;

    constructor() {
        this.root.mouseEnabled = false;
        for (let i = 0; i < EVENT_MAX_VISIBLE; i++) {
            const box = new Laya.Sprite();
            box.mouseEnabled = false;
            const bg = new Laya.Sprite();
            bg.alpha = CARD_BG_ALPHA;
            box.addChild(bg);
            const text = new Laya.Text();
            text.fontSize = CARD_FONT;
            text.wordWrap = true;
            text.stroke = 2;
            text.strokeColor = TEXT_COLOR.stroke;
            text.mouseEnabled = false;
            box.addChild(text);
            box.visible = false;
            this.root.addChild(box);
            this.cards.push({ box, bg, text, entry: null, w: 0, h: 0 });
        }
        for (let i = 0; i < PICKUP_MAX_VISIBLE; i++) {
            const t = new Laya.Text();
            t.fontSize = PICK_FONT;
            t.stroke = 3;
            t.strokeColor = TEXT_COLOR.stroke;
            t.mouseEnabled = false;
            t.visible = false;
            this.root.addChild(t);
            this.rows.push(t);
        }
        Laya.stage.addChild(this.root);
        this.root.zOrder = UI_Z.toast;
        Laya.stage.on(Laya.Event.RESIZE, this, this.relayout);
    }

    /** 事件卡片 */
    event(text: string, color?: string): boolean { return this.model.event(text, color); }
    /** 拾取合并 */
    pickup(key: string, label: string, count: number, color?: string): boolean { return this.model.pickup(key, label, count, color); }
    /** 拾取列表里的一行文字 */
    pickupText(text: string, color?: string): boolean { return this.model.pickupText(text, color); }

    /** 事件卡片的顶边（舞台 y，像素）。手机上组装根设到右上按钮下面 */
    setEventTop(y: number) {
        if (y === this.eventTop) return;
        this.eventTop = y;
        this.relayout();
    }

    /**
     * 事件卡片区（3.14b）：顶边、右边、宽、同屏最多几张。组装根把 QuestTracker.onEventArea 接到这里
     * （取代 setEventTop：手机横屏时卡片排在任务栏下面、和任务栏右对齐，手机上按剩余高度少排几张）
     */
    setEventArea(a: EventArea) {
        this.model.setEventMax(a.max);
        if (a.top === this.eventTop && a.right === this.eventRight && a.width === this.eventW) return;
        this.eventTop = a.top;
        this.eventRight = a.right;
        this.eventW = a.width;
        this.relayout();
    }

    /** 每帧调用，dt 是真实时间（秒） */
    update(dt: number) {
        const m = this.model;
        const before = m.events.shown.length;
        m.update(dt);
        // 按高度少排过（#106 ①）：有卡片到期后恢复上限，从排队里补，relayout 再按高度量一次
        if (m.events.shown.length < before && m.events.maxShown < m.eventMax) m.restoreEventMax();
        if (m.revision !== this.shownRev) this.relayout();
        for (const c of this.cards) if (c.entry) c.box.alpha = toastAlpha(c.entry.age, c.entry.life);
        const picks = m.picks.shown;
        for (let i = 0; i < this.rows.length; i++) {
            const e = picks[i];
            if (e) this.rows[i].alpha = toastAlpha(e.age, e.life);
        }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
        this.model.clear();
    }

    /** 文字或条目变了：重填节点、重排位置 */
    private relayout() {
        const m = this.model;
        this.shownRev = m.revision;
        const W = Laya.stage.width, H = Laya.stage.height;
        const cardW = this.eventW !== null ? this.eventW : Math.min(CARD_W_MAX, W - CARD_RIGHT * 2);
        const cardRight = this.eventRight !== null ? this.eventRight : W - CARD_RIGHT;
        let y = this.eventTop;
        const events = m.events.shown;
        // 卡片区的底边（#106 ①）：setEventArea 给的张数按单行卡片算出的高度。多行卡片累计超过底边时少排一张
        const bottom = this.eventRight !== null ? this.eventTop + m.eventMax * (EVENT_CARD_H + CARD_GAP) - CARD_GAP : Infinity;
        let fit = events.length;
        for (let i = 0; i < this.cards.length; i++) {
            const c = this.cards[i], e = events[i] || null;
            c.entry = e;
            c.box.visible = !!e;
            if (!e) continue;
            const t = c.text;
            t.width = cardW - CARD_PAD_X * 2;
            t.color = e.color;
            if (t.text !== e.text) t.text = e.text;
            t.pos(CARD_PAD_X, CARD_PAD_Y);
            const h = Math.ceil(t.textHeight || CARD_FONT) + CARD_PAD_Y * 2;
            if (c.w !== cardW || c.h !== h) {
                c.w = cardW; c.h = h;
                const g = c.bg.graphics;
                g.clear();
                g.drawRect(0, 0, cardW, h, FALLBACK.tooltip, FALLBACK.panelLine, 1);
            }
            if (i >= fit || (i > 0 && y + h > bottom)) {
                // 这张放不下：它和后面的退回排队（fitEvents），这一次先藏起来
                if (fit > i) fit = i;
                c.box.visible = false;
                c.entry = null;
                continue;
            }
            c.box.pos(cardRight - cardW, y);
            y += h + CARD_GAP;
        }
        if (fit < events.length) {
            m.fitEvents(fit);
            this.shownRev = m.revision;
        }
        const picks = m.picks.shown;
        const top = Math.round(H * PICK_TOP_FRAC);
        for (let i = 0; i < this.rows.length; i++) {
            const r = this.rows[i], e = picks[i];
            r.visible = !!e;
            if (!e) continue;
            if (r.text !== e.text) r.text = e.text;
            r.color = e.color;
            r.pos(PICK_LEFT, top + i * PICK_ROW_H);
        }
    }
}
