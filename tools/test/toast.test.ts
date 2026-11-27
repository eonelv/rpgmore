/**
 * ui/kit/Toast 测试（任务 2.7a，计划修订 #73；设计 19 §5）：去重、队列上限、计时（帧 dt）、拾取合并。
 * 纯逻辑部分直接测 ToastModel；显示部分用假的 Laya 驱动真实的 Toast，确认节点数量固定、文字和位置正确。
 * 设计规定的数值（事件 10 秒、拾取 2 秒）用字面量断言（计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import {
    EVENT_LIFE, EVENT_MAX_VISIBLE, EVENT_QUEUE_MAX, PICKUP_LIFE, PICKUP_MAX_VISIBLE, PICKUP_QUEUE_MAX,
    Toast, ToastModel, pickupLabel, toastAlpha,
} from "../../src/ui/kit/Toast.ts";

const F = 1 / 60;
function run(m: { update(dt: number): void }, sec: number, dt = F) {
    for (let t = 0; t < sec - 1e-9; t += dt) m.update(dt);
}
const texts = (l: { text: string }[]) => l.map(e => e.text);

// ───────── 常量（字面量，设计 19 §5） ─────────

test("设计数值：事件 10 秒、拾取 2 秒", () => {
    assert.equal(EVENT_LIFE, 10);
    assert.equal(PICKUP_LIFE, 2);
    assert.ok(EVENT_QUEUE_MAX > 0 && PICKUP_QUEUE_MAX > 0, "队列有上限");
});

// ───────── 去重 ─────────

test("事件：同一条文字在显示中时不再加入", () => {
    const m = new ToastModel();
    assert.equal(m.event("已保存"), true);
    assert.equal(m.event("已保存"), false);
    run(m, 5);
    assert.equal(m.event("已保存"), false, "5 秒时仍在显示");
    assert.deepEqual(texts(m.events.shown), ["已保存"]);
});

test("事件：同一条文字在排队时也不再加入", () => {
    const m = new ToastModel();
    for (let i = 0; i < EVENT_MAX_VISIBLE; i++) m.event("事件" + i);
    assert.equal(m.event("排队的"), true);
    assert.equal(m.event("排队的"), false);
    assert.equal(m.events.queue.length, 1);
});

test("事件：放完之后同一条文字可以再显示", () => {
    const m = new ToastModel();
    m.event("保存失败，稍后会自动重试");
    run(m, 10.05);
    assert.equal(m.events.shown.length, 0);
    assert.equal(m.event("保存失败，稍后会自动重试"), true);
});

test("拾取文字：同一条在显示或排队时不再加入（背包满一直捡不积压，2.B 复核建议 2）", () => {
    const m = new ToastModel();
    for (let i = 0; i < 100; i++) {
        m.pickupText("背包已满，装备留在地上");
        m.pickupText("橡木已满（上限 999），多出的已丢弃");
        m.update(F);
    }
    assert.deepEqual(texts(m.picks.shown), ["背包已满，装备留在地上", "橡木已满（上限 999），多出的已丢弃"]);
    assert.equal(m.picks.queue.length, 0);
});

test("空文字忽略", () => {
    const m = new ToastModel();
    assert.equal(m.event(""), false);
    assert.equal(m.pickupText(""), false);
    assert.equal(m.pickup("oak", "橡木", 0), false);
    assert.equal(m.pickup("oak", "橡木", -3), false);
    assert.equal(m.events.shown.length + m.picks.shown.length, 0);
});

// ───────── 上限 ─────────

test("事件：同时显示 3 张，多出的排队，排队最多 5 条，满了丢最早排队的", () => {
    const m = new ToastModel();
    for (let i = 0; i < 20; i++) m.event("e" + i);
    assert.equal(m.events.shown.length, 3);
    assert.equal(m.events.queue.length, 5);
    assert.deepEqual(texts(m.events.shown), ["e0", "e1", "e2"]);
    assert.deepEqual(texts(m.events.queue), ["e15", "e16", "e17", "e18", "e19"]);
    assert.equal(m.events.dropped, 12);
});

test("拾取：同时显示 5 行，排队最多 10 行", () => {
    const m = new ToastModel();
    for (let i = 0; i < 30; i++) m.pickup("m" + i, "素材" + i, 1);
    assert.equal(m.picks.shown.length, 5);
    assert.equal(m.picks.queue.length, 10);
    assert.equal(m.picks.queue[0].label, "素材20");
});

test("排队的条目在前面的到期后补上，并从 0 开始计时", () => {
    const m = new ToastModel();
    for (let i = 0; i < 4; i++) m.event("e" + i);
    run(m, 9.9);
    assert.deepEqual(texts(m.events.shown), ["e0", "e1", "e2"]);
    run(m, 0.2);
    assert.deepEqual(texts(m.events.shown), ["e3"]);
    assert.ok(m.events.shown[0].age < 0.2, "补上来的从头计时");
    run(m, 9.7);
    assert.deepEqual(texts(m.events.shown), ["e3"], "补上来的也显示满 10 秒");
    run(m, 0.2);
    assert.equal(m.events.shown.length, 0);
});

// ───────── 计时 ─────────

test("计时用帧 dt：事件 10 秒后消失，拾取 2 秒后消失", () => {
    const m = new ToastModel();
    m.event("星蚀入侵 · 长风原");
    m.pickup("oak", "橡木", 3);
    run(m, 1.95);
    assert.equal(m.picks.shown.length, 1);
    run(m, 0.1);
    assert.equal(m.picks.shown.length, 0, "拾取 2 秒");
    run(m, 7.9);
    assert.equal(m.events.shown.length, 1);
    run(m, 0.1);
    assert.equal(m.events.shown.length, 0, "事件 10 秒");
});

test("计时：大 dt 一帧跨过也会到期；dt 为 0、负数、NaN 不推进", () => {
    const m = new ToastModel();
    m.event("甲");
    m.update(0); m.update(-5); m.update(NaN); m.update(Infinity);
    assert.equal(m.events.shown[0].age, 0);
    m.update(10);
    assert.equal(m.events.shown.length, 0);
});

test("透明度：淡入、停留、淡出", () => {
    assert.equal(toastAlpha(0, 10), 0);
    near(toastAlpha(0.1, 10), 0.5, 1e-9);
    assert.equal(toastAlpha(5, 10), 1);
    near(toastAlpha(9.8, 10), 0.5, 1e-9);
    assert.equal(toastAlpha(10, 10), 0);
    assert.equal(toastAlpha(1, 0), 0);
});

// ───────── 合并 ─────────

test("拾取合并：同一个 key 的数量相加，文字是 '+5 橡木'", () => {
    const m = new ToastModel();
    m.pickup("oak", "橡木", 3);
    m.pickup("oak", "橡木", 2);
    m.pickup("copper", "铜矿", 1);
    assert.deepEqual(texts(m.picks.shown), ["+5 橡木", "+1 铜矿"]);
    assert.equal(pickupLabel(5, "橡木"), "+5 橡木");
});

test("拾取合并：显示中的合并后重新计时（连续捡 3 秒，最后一次之后再显示 2 秒）", () => {
    const m = new ToastModel();
    for (let i = 0; i < 6; i++) { m.pickup("oak", "橡木", 1); run(m, 0.5); }
    assert.deepEqual(texts(m.picks.shown), ["+6 橡木"]);
    run(m, 1.4);
    assert.equal(m.picks.shown.length, 1, "最后一次 1.9 秒后仍在");
    run(m, 0.2);
    assert.equal(m.picks.shown.length, 0);
});

test("拾取合并：合并时已淡入的保持完全显示，不闪", () => {
    const m = new ToastModel();
    m.pickup("oak", "橡木", 1);
    run(m, 1.9);
    m.pickup("oak", "橡木", 1);
    const e = m.picks.shown[0];
    assert.equal(toastAlpha(e.age, e.life), 1);
});

test("拾取合并：排队中的也合并，只加数量，不多占一行", () => {
    const m = new ToastModel();
    for (let i = 0; i < PICKUP_MAX_VISIBLE; i++) m.pickup("m" + i, "素材" + i, 1);
    m.pickup("oak", "橡木", 1);
    m.pickup("oak", "橡木", 4);
    assert.equal(m.picks.queue.length, 1);
    assert.equal(m.picks.queue[0].text, "+5 橡木");
});

test("拾取合并：不同 key 名字相同时不合并；拾取和同文字的普通行互不影响", () => {
    const m = new ToastModel();
    m.pickup("a", "同名", 1);
    m.pickup("b", "同名", 1);
    m.pickupText("+1 同名");
    assert.equal(m.picks.shown.length, 3);
});

test("clear 清空显示和排队", () => {
    const m = new ToastModel();
    for (let i = 0; i < 10; i++) { m.event("e" + i); m.pickup("k" + i, "x", 1); }
    m.clear();
    assert.equal(m.events.shown.length + m.events.queue.length + m.picks.shown.length + m.picks.queue.length, 0);
});

// ───────── 显示（假的 Laya） ─────────

let created = 0;
class FakeGraphics { clear() { } drawRect() { } }
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; visible = true; alpha = 1; x = 0; y = 0;
    mouseEnabled = false; zOrder = 0; destroyed = false; width = 0;
    constructor() { created++; }
    addChild(c: FakeSprite) { this.children.push(c); return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite {
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; wordWrap = false;
    get textHeight() { return this.fontSize; }
}

function withLaya<T>(fn: () => T): T {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = {
        Sprite: FakeSprite, Text: FakeText,
        stage: { width: 1334, height: 750, addChild() { }, on() { }, offAllCaller() { } },
        Event: { RESIZE: "resize" },
    };
    try { return fn(); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("Toast 显示：节点在构造时建好，之后加提示、更新都不再创建节点", () => {
    withLaya(() => {
        created = 0;
        const t = new Toast();
        const base = created;
        for (let i = 0; i < 50; i++) { t.event("e" + i); t.pickup("k" + (i % 7), "素材", 1); t.pickupText("满了"); t.update(F); }
        for (let i = 0; i < 1200; i++) t.update(F);
        assert.equal(created, base);
        t.destroy();
    });
});

test("Toast 显示：卡片在右上从上往下排，setEventTop 改顶边；拾取行在左侧", () => {
    withLaya(() => {
        const t = new Toast();
        t.event("甲");
        t.event("乙");
        t.pickup("oak", "橡木", 3);
        t.update(F);
        const root = (t as any).root as FakeSprite;
        const cards = root.children.slice(0, EVENT_MAX_VISIBLE);
        const rows = root.children.slice(EVENT_MAX_VISIBLE) as FakeText[];
        assert.equal(cards[0].visible && cards[1].visible, true);
        assert.equal(cards[2].visible, false);
        assert.equal(cards[0].y, 220, "默认在小地图下面（10 + 200 + 10）");
        assert.ok(cards[1].y > cards[0].y);
        assert.ok(cards[0].x > 1334 / 2, "在右半边");
        assert.equal(rows[0].text, "+3 橡木");
        assert.ok(rows[0].visible && rows[0].x < 100, "拾取行在左侧");
        t.setEventTop(300);
        assert.equal(cards[0].y, 300);
        t.destroy();
    });
});
