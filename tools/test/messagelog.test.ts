/**
 * 消息记录（ui/kit/MessageLog）和提示组件的记录回调（Toast.onEvent、Hint.onShown、MajorBanner.onShown）、地名横幅的新地点（AreaBanner.lit）。
 */
import { test, assert } from "./run.ts";
import { MESSAGE_LOG_MAX, MessageLog, messageAgo, messageLine } from "../../src/ui/kit/MessageLog.ts";
import { ToastModel } from "../../src/ui/kit/Toast.ts";
import { HintModel } from "../../src/ui/kit/Hint.ts";
import { AreaBanner, LIT_HOLD, litLogText, litSubText } from "../../src/ui/AreaBanner.ts";
import { placeAt, newPlaceInfo } from "../../src/world/Areas.ts";

test("MessageLog：新的在前，至少保留最近 50 条（上限 60），超出丢最旧的", () => {
    const log = new MessageLog();
    assert.ok(MESSAGE_LOG_MAX >= 50);
    for (let i = 0; i < 70; i++) log.add("event", `第 ${i} 条`, i);
    assert.equal(log.entries.length, MESSAGE_LOG_MAX);
    assert.equal(log.entries[0].text, "第 69 条", "最新的在最前");
    assert.equal(log.entries[log.entries.length - 1].text, `第 ${70 - MESSAGE_LOG_MAX} 条`);
});

test("MessageLog：和最新一条相同时合并次数；不同种类、不相邻的不合并；空文字忽略", () => {
    const log = new MessageLog();
    log.add("event", "风元素", 1);
    log.add("event", "风元素", 2);
    assert.equal(log.entries.length, 1);
    assert.deepEqual([log.entries[0].count, log.entries[0].time], [2, 2]);
    log.add("hint", "风元素", 3);
    log.add("event", "火元素", 4);
    log.add("event", "风元素", 5);
    assert.deepEqual(log.entries.map(e => `${e.kind}:${e.text}:${e.count}`), ["event:风元素:1", "event:火元素:1", "hint:风元素:1", "event:风元素:2"]);
    const rev = log.revision;
    log.add("event", "", 6);
    assert.equal(log.revision, rev, "空文字不记");
    log.clear();
    assert.equal(log.entries.length, 0);
});

test("messageAgo / messageLine：刚才、N 分钟前、N 小时前；带来源和次数", () => {
    assert.equal(messageAgo(100, 50), "刚才");
    assert.equal(messageAgo(200, 50), "2 分钟前");
    assert.equal(messageAgo(7300, 0), "2 小时前");
    assert.equal(messageAgo(0, 10), "刚才", "时间倒着走也不出负数");
    assert.equal(messageLine({ kind: "event", text: "已保存", time: 0, count: 3 }, 10), "[提示] 刚才 · 已保存 ×3");
    assert.equal(messageLine({ kind: "place", text: "长风原 · 十里亭", time: 0, count: 1 }, 600), "[地点] 10 分钟前 · 长风原 · 十里亭");
});

test("ToastModel.onEvent：收下的事件提示回调一次；正在显示的同一条（去重丢掉）不回调；拾取不回调", () => {
    const m = new ToastModel();
    const got: string[] = [];
    m.onEvent = t => got.push(t);
    m.event("已保存");
    m.event("已保存");
    m.pickup("oak", "橡木", 3);
    m.pickupText("背包已满");
    assert.deepEqual(got, ["已保存"]);
});

test("HintModel.onShown：开始显示时回调（排队的等轮到才回调，被 done 丢掉的不回调）", () => {
    const m = new HintModel();
    const got: string[] = [];
    m.onShown = t => got.push(t);
    m.show("a", "按 J 射箭", null, "attack");
    m.show("b", "按空格翻滚", null, "dodge");
    m.show("c", "按 I 打开背包", null, "bag");
    assert.deepEqual(got, ["按 J 射箭"]);
    m.done("dodge");
    m.done("attack");
    for (let i = 0; i < 60; i++) m.update(1 / 60);
    assert.deepEqual(got, ["按 J 射箭", "按 I 打开背包"]);
});

// ───────── 地名横幅：新地点（顶替式） ─────────

class FakeText {
    text = ""; alpha = 1; width = 0;
    fontSize = 0; bold = false; color = ""; stroke = 0; strokeColor = ""; align = ""; mouseEnabled = true;
    pos() { } destroy() { }
}
function makeBanner(): AreaBanner {
    const g = globalThis as any, old = g.Laya;
    g.Laya = { Text: FakeText, stage: { width: 800, height: 600, addChild() { }, on() { }, offAllCaller() { } }, Event: { RESIZE: "resize" } };
    try { return new AreaBanner(); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}
const title = (b: AreaBanner) => (b as any).title as FakeText;
const sub = (b: AreaBanner) => (b as any).sub as FakeText;
const F = 1 / 60;
const X = 100, Z = 100;
function run(b: AreaBanner, sec: number) { for (let t = 0; t < sec - 1e-9; t += F) b.update(F, X, Z); }

test("AreaBanner.lit：大字地名、小字\"新地点 · 探索经验 +N\"，停留 4 秒（比普通地名长）", () => {
    const b = makeBanner();
    run(b, 5);   // 开局的地名放完
    b.lit("风车岗", "长风原", 50);
    assert.equal(title(b).text, "风车岗");
    assert.equal(sub(b).text, "新地点 · 探索经验 +50");
    run(b, 0.5 + LIT_HOLD - 0.1);
    assert.equal(sub(b).alpha, 1, "停留 4 秒内完全显示");
    run(b, 1.2);
    assert.equal(sub(b).alpha, 0, "之后淡出消失");
    assert.equal(LIT_HOLD, 4);
});

test("AreaBanner.lit：顶替正在显示的（不排队），新的马上满不透明；地名横幅不会把它盖掉", () => {
    const b = makeBanner();
    b.update(F, X, Z);   // 开局地名刚开始淡入
    const start = placeAt(X, Z, newPlaceInfo());
    assert.equal(sub(b).text, start.placeName);
    b.lit("风车岗", "长风原", 50);
    b.update(F, X, Z);
    assert.equal(title(b).text, "风车岗", "直接替换");
    assert.equal(sub(b).alpha, 1, "顶替时不重新淡入");
    b.lit("牧歌坪", "长风原", 60);
    b.update(F, X, Z);
    assert.deepEqual([title(b).text, sub(b).text], ["牧歌坪", "新地点 · 探索经验 +60"], "再来一个也直接替换");
});

test("AreaBanner.onShow：开局（换区域）和新地点都记；文字带地名和经验", () => {
    const b = makeBanner();
    const got: string[] = [];
    b.onShow = t => got.push(t);
    b.update(F, X, Z);
    const start = placeAt(X, Z, newPlaceInfo());
    b.lit("风车岗", "长风原", 50);
    assert.deepEqual(got, [`${start.areaName} · ${start.placeName}`, "新地点：风车岗（探索经验 +50）"]);
    assert.equal(litSubText(0), "新地点");
    assert.equal(litLogText("风车岗", 0), "新地点：风车岗");
});
