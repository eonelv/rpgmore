/**
 * core/PointerKind 测试（任务 1.11，触屏笔记本规则 A）：指针类型分流、手指轻点和拖动 / 长按 / 多指的区分、
 * 第一次触摸只提示一次。阈值用字面量（计划修订 #51）：15 像素、350 毫秒，和 ui/TouchControls 的 TAP_MOVE / TAP_TIME 相同。
 */
import { test, assert } from "./run.ts";
import { DEFAULT_TAP_RULE, PointerRouter, TapTracker, classifyPointer, routeDown } from "../../src/core/PointerKind.ts";

const RULE = { maxMove: 15, maxTime: 350 };

/** 记录 router 的所有回调 */
function mkRouter(session = { touchSeen: false }) {
    const r = new PointerRouter(RULE, session);
    const log: string[] = [];
    r.onPrimary = (x, y) => log.push(`primary ${x},${y}`);
    r.onTap = (x, y) => log.push(`tap ${x},${y}`);
    r.onFirstTouch = () => log.push("first");
    return { r, log, session };
}

test("默认阈值是 15 像素、350 毫秒（和 TouchControls 一致）", () => {
    assert.deepEqual(DEFAULT_TAP_RULE, { maxMove: 15, maxTime: 350 });
});

test("classifyPointer：PointerEvent 按 pointerType 分", () => {
    assert.equal(classifyPointer({ pointerType: "touch" }), "touch");
    assert.equal(classifyPointer({ pointerType: "pen" }), "pen");
    assert.equal(classifyPointer({ pointerType: "mouse" }), "mouse");
    assert.equal(classifyPointer({ pointerType: "" }), "mouse");
});

test("classifyPointer：TouchEvent 是手指，Apple Pencil（stylus）是笔", () => {
    assert.equal(classifyPointer({ type: "touchstart", changedTouches: [{}] }), "touch");
    assert.equal(classifyPointer({ changedTouches: [{ touchType: "direct" }] }), "touch");
    assert.equal(classifyPointer({ changedTouches: [{ touchType: "stylus" }] }), "pen");
    assert.equal(classifyPointer({ changedTouches: [{ touchType: "stylus" }, { touchType: "direct" }] }), "touch");
    assert.equal(classifyPointer({ changedTouches: [] }), "touch");
});

test("classifyPointer：MouseEvent 是鼠标；触摸补发的兼容鼠标事件丢掉；拿不到原生事件按鼠标", () => {
    assert.equal(classifyPointer({ type: "mousedown" }), "mouse");
    assert.equal(classifyPointer({ sourceCapabilities: { firesTouchEvents: false } }), "mouse");
    assert.equal(classifyPointer({ sourceCapabilities: null }), "mouse");
    assert.equal(classifyPointer({ sourceCapabilities: { firesTouchEvents: true } }), "ignore");
    assert.equal(classifyPointer(null), "mouse");
    assert.equal(classifyPointer(undefined), "mouse");
});

test("routeDown：鼠标和笔射击，手指判轻点，兼容事件不处理", () => {
    assert.equal(routeDown("mouse"), "primary");
    assert.equal(routeDown("pen"), "primary");
    assert.equal(routeDown("touch"), "tap");
    assert.equal(routeDown("ignore"), "none");
});

test("TapTracker：原地轻点返回按下时的位置", () => {
    const t = new TapTracker(RULE);
    t.down(1, 100, 200, 1000);
    assert.deepEqual(t.up(1, 100, 200, 1100), { x: 100, y: 200 });
    assert.equal(t.count, 0);
});

test("TapTracker：移动 15 像素以内仍是轻点，超过就是拖动", () => {
    const t = new TapTracker(RULE);
    t.down(1, 0, 0, 0);
    t.move(1, 9, 12);                 // 距离正好 15
    assert.deepEqual(t.up(1, 9, 12, 100), { x: 0, y: 0 });
    t.down(2, 0, 0, 0);
    t.move(2, 16, 0);
    assert.equal(t.up(2, 16, 0, 100), null);
});

test("TapTracker：拖出去再拖回来也算拖动；抬起时离开超过 15 像素也算拖动（没收到 move）", () => {
    const t = new TapTracker(RULE);
    t.down(1, 50, 50, 0);
    t.move(1, 80, 50);
    t.move(1, 50, 50);
    assert.equal(t.up(1, 50, 50, 100), null);
    t.down(2, 50, 50, 0);
    assert.equal(t.up(2, 50, 70, 100), null);
});

test("TapTracker：按住 350 毫秒以内是轻点，超过是长按", () => {
    const t = new TapTracker(RULE);
    t.down(1, 0, 0, 1000);
    assert.deepEqual(t.up(1, 0, 0, 1350), { x: 0, y: 0 });
    t.down(2, 0, 0, 1000);
    assert.equal(t.up(2, 0, 0, 1351), null);
});

test("TapTracker：两根手指同时按着（双指缩放）都不算轻点，之后单指轻点照常", () => {
    const t = new TapTracker(RULE);
    t.down(1, 10, 10, 0);
    t.down(2, 300, 300, 50);
    assert.equal(t.count, 2);
    assert.equal(t.up(1, 10, 10, 100), null);
    assert.equal(t.up(2, 300, 300, 120), null);
    t.down(3, 20, 20, 200);
    assert.deepEqual(t.up(3, 20, 20, 250), { x: 20, y: 20 });
});

test("TapTracker：没见过按下的手指抬起返回 null；cancel 和 clear 之后不算轻点", () => {
    const t = new TapTracker(RULE);
    assert.equal(t.up(7, 0, 0, 0), null);
    t.down(1, 0, 0, 0);
    t.cancel(1);
    assert.equal(t.up(1, 0, 0, 10), null);
    t.down(2, 0, 0, 0);
    t.clear();
    assert.equal(t.up(2, 0, 0, 10), null);
});

test("PointerRouter：鼠标和笔按下立即射击，抬起不触发轻点", () => {
    const { r, log } = mkRouter();
    assert.equal(r.down("mouse", 0, 5, 6, 0), "primary");
    r.up("mouse", 0, 5, 6, 10, false);
    assert.equal(r.down("pen", 0, 7, 8, 20), "primary");
    r.up("pen", 0, 7, 8, 30, false);
    assert.deepEqual(log, ["primary 5,6", "primary 7,8"]);
});

test("PointerRouter：手指按下不射击，轻点抬起才调 onTap；第一次触摸先提示", () => {
    const { r, log, session } = mkRouter();
    assert.equal(r.down("touch", 3, 40, 60, 0), "tap");
    assert.deepEqual(log, ["first"]);
    assert.equal(session.touchSeen, true);
    r.move("touch", 3, 45, 60);
    r.up("touch", 3, 45, 60, 200, false);
    assert.deepEqual(log, ["first", "tap 40,60"]);
});

test("PointerRouter：手指拖动、长按、系统取消都不调 onTap，也不射击", () => {
    const { r, log } = mkRouter();
    r.down("touch", 1, 0, 0, 0);
    r.move("touch", 1, 100, 0);
    r.up("touch", 1, 100, 0, 100, false);
    r.down("touch", 2, 0, 0, 0);
    r.up("touch", 2, 0, 0, 800, false);
    r.down("touch", 3, 0, 0, 0);
    r.up("touch", 3, 0, 0, 50, true);
    assert.deepEqual(log, ["first"]);
});

test("PointerRouter：触摸补发的兼容鼠标事件什么都不做", () => {
    const { r, log } = mkRouter();
    assert.equal(r.down("ignore", 0, 1, 1, 0), "none");
    r.up("ignore", 0, 1, 1, 10, false);
    assert.deepEqual(log, []);
});

test("PointerRouter：同一会话只提示一次，换一个 router（重开一局）也不再提示", () => {
    const session = { touchSeen: false };
    const a = mkRouter(session);
    a.r.down("touch", 1, 0, 0, 0); a.r.up("touch", 1, 0, 0, 10, false);
    a.r.down("touch", 2, 0, 0, 20); a.r.up("touch", 2, 0, 0, 30, false);
    assert.deepEqual(a.log, ["first", "tap 0,0", "tap 0,0"]);
    const b = mkRouter(session);
    b.r.down("touch", 1, 9, 9, 0); b.r.up("touch", 1, 9, 9, 10, false);
    assert.deepEqual(b.log, ["tap 9,9"]);
});

test("PointerRouter：手指和鼠标交替互不影响", () => {
    const { r, log } = mkRouter();
    r.down("touch", 1, 10, 10, 0);
    r.down("mouse", 0, 50, 50, 5);
    r.up("mouse", 0, 50, 50, 8, false);
    r.up("touch", 1, 10, 10, 100, false);
    assert.deepEqual(log, ["first", "primary 50,50", "tap 10,10"]);
});
