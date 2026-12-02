/**
 * 新手引导的界面（任务 3.10）：ui/kit/Hint（操作提示）、ui/kit/MajorBanner（重大）、ui/CastBar（传送读条）、
 * ui/TutorialLayout（位置）、TouchControls.highlight、Toast 按累计高度少排（#106 ①）、CameraRig 开场镜头。
 * 设计数值用字面量（重大 5 秒：原来 3 秒太短，改成 5 秒）。
 */
import { test, assert, near } from "./run.ts";
import { HINT_LIFE, HintModel, Hint, hintAlpha } from "../../src/ui/kit/Hint.ts";
import { MajorModel, MajorBanner, rectsOverlap } from "../../src/ui/kit/MajorBanner.ts";
import { CastBar, castStep } from "../../src/ui/CastBar.ts";
import { castBarLayout, hintLayout, majorLayout, rectClear, tutorialObstacles, boxesOverlap } from "../../src/ui/TutorialLayout.ts";
import { bannerBottom } from "../../src/ui/BossBar.ts";
import { stickRest } from "../../src/ui/TouchControls.ts";
import { Toast } from "../../src/ui/kit/Toast.ts";
import { UI_Z } from "../../src/ui/Layers.ts";
import { CameraRig, introEase, introPose, introStart, followPoint } from "../../src/world/CameraRig.ts";
import { groundY } from "../../src/world/WorldGen.ts";

const F = 1 / 60;

// ───────── 操作提示 ─────────

test("HintModel：同屏 1 条，几秒后消失接着放排队的；同 id 不重复加入", () => {
    const m = new HintModel();
    assert.equal(m.show("a", "甲", null, "move"), true);
    assert.equal(m.show("a", "甲"), false, "正在显示");
    assert.equal(m.show("b", "乙", null, "attack"), true);
    assert.equal(m.show("b", "乙"), false, "在排队");
    assert.equal(m.current!.id, "a");
    for (let t = 0; t < HINT_LIFE - 0.1; t += F) m.update(F);
    assert.equal(m.current!.id, "a");
    for (let i = 0; i < 12; i++) m.update(F);
    assert.equal(m.current!.id, "b", "到期后换下一条");
    assert.ok(HINT_LIFE >= 3 && HINT_LIFE <= 10, "几秒");
});

test("HintModel：做了对应操作当前这条淡出、排队里同操作的丢掉；按钮高亮先关后开", () => {
    const m = new HintModel();
    const log: string[] = [];
    m.onButton = (id, on) => log.push(`${id}:${on}`);
    m.show("attack", "射箭", "attack", "attack");
    m.show("charge", "蓄力", "attack", "charge");
    m.show("bag", "背包", "bag", "bag");
    m.done("bag");
    assert.deepEqual(m.queue.map(e => e.id), ["charge"], "排队里的背包丢掉");
    m.update(1);
    m.done("attack");
    for (let i = 0; i < 30; i++) m.update(F);
    assert.equal(m.current!.id, "charge", "0.5 秒内换下一条");
    assert.deepEqual(log, ["attack:true", "attack:false", "attack:true"]);
    m.clear();
    assert.equal(m.current, null);
    assert.deepEqual(log.at(-1), "attack:false", "清空时关掉高亮");
    assert.equal(hintAlpha(0, 6), 0);
    assert.equal(hintAlpha(1, 6), 1);
});

test("HintModel：排队上限，满了丢最早的", () => {
    const m = new HintModel();
    for (let i = 0; i < 6; i++) m.show("h" + i, "x" + i);
    assert.equal(m.current!.id, "h0");
    assert.deepEqual(m.queue.map(e => e.id), ["h3", "h4", "h5"]);
    assert.equal(m.dropped, 2);
});

// ───────── 重大 ─────────

test("MajorModel：5 秒、排队、点击关闭；同一条不重复；开始显示时回调 onShown", () => {
    const m = new MajorModel();
    const shown: string[] = [];
    m.onShown = t => shown.push(t);
    m.show("有 1 处地方现在可以去了");
    m.show("获得 · 风箭");
    assert.equal(m.show("获得 · 风箭"), false);
    assert.deepEqual(shown, ["有 1 处地方现在可以去了"], "排队的那条还没显示，不回调");
    for (let i = 0; i < Math.round(4.9 * 60); i++) m.update(F);
    assert.equal(m.current!.text, "有 1 处地方现在可以去了", "4.9 秒还在");
    for (let i = 0; i < 12; i++) m.update(F);
    assert.equal(m.current!.text, "获得 · 风箭", "5 秒后换下一条");
    assert.deepEqual(shown, ["有 1 处地方现在可以去了", "获得 · 风箭"]);
    m.dismiss();
    for (let i = 0; i < 30; i++) m.update(F);
    assert.equal(m.current, null, "点击后 0.5 秒内关掉");
});

// ───────── 读条 ─────────

test("castStep：0~1 映射到 0~100 档，非法值 0", () => {
    assert.equal(castStep(0), 0);
    assert.equal(castStep(0.505), 50);
    assert.equal(castStep(1), 100);
    assert.equal(castStep(2), 100);
    assert.equal(castStep(NaN), 0);
});

// ───────── 位置 ─────────

const SCREENS: [string, number, number][] = [
    ["375×667（fixedheight 421.7×750）", 750 * 375 / 667, 750],
    ["1080×2340（fixedheight 346.2×750）", 750 * 1080 / 2340, 750],
    ["1334×750", 1334, 750],
    ["375×667 物理像素", 375, 667],
    ["1080×2340 物理像素", 1080, 2340],
];

test("位置：3 种屏幕 × 电脑/手机 × DEBUG 底部 0/54：操作提示、读条、重大横幅都在屏幕内，不压摇杆区、按钮、技能栏、小地图、任务栏", () => {
    for (const [name, W, H] of SCREENS) for (const touch of [false, true]) for (const inset of [0, 54]) {
        const tag = `${name} ${touch ? "手机" : "电脑"} inset=${inset}`;
        const h = hintLayout(W, H, touch, inset), c = castBarLayout(W, H, touch, inset), m = majorLayout(W, H, touch, inset);
        assert.ok(rectClear(h, W, H, touch, inset), `${tag}：操作提示 ${JSON.stringify(h)}`);
        assert.ok(rectClear(c, W, H, touch, inset), `${tag}：读条 ${JSON.stringify(c)}`);
        assert.ok(rectClear(m, W, H, touch, inset), `${tag}：重大 ${JSON.stringify(m)}`);
        assert.ok(m.y >= bannerBottom(H), `${tag}：重大横幅在区域横幅副标题下面`);
        assert.ok(h.w >= 200 && m.w >= 200, `${tag}：够宽`);
        near(h.x + h.w / 2, W / 2, 1, `${tag}：操作提示水平居中`);
        assert.ok(h.y > H / 2, `${tag}：操作提示在下半屏`);
        assert.ok(c.y + c.h <= h.y + h.h && c.y >= h.y, `${tag}：读条在操作提示的位置里（读条时操作提示让开）`);
    }
});

test("位置：障碍里有摇杆底座（静止位置，四周留 10）、小地图；电脑有技能盘", () => {
    const o = tutorialObstacles(1334, 750, true, 0);
    const st = stickRest(1334, 750);
    assert.ok(o.some(b => b.x0 === st.x - st.r - 10 && b.y1 === st.y + st.r + 10), "摇杆底座");
    assert.ok(o.some(b => b.x0 === 1124 && b.y0 === 10 && b.y1 === 210), "小地图");
    const p = tutorialObstacles(1334, 750, false, 0);
    assert.ok(p.some(b => b.y1 === 750 - 84 + 48), "技能盘攻击键（圆心离右下 84、半径 48）");
    assert.equal(boxesOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 10, y0: 0, x1: 20, y1: 10 }), false, "贴边不算");
});

test("位置：手机竖屏 inset 54 时重大横幅和操作提示可能重叠——组装根按 rectsOverlap 让操作提示让开", () => {
    const W = 375, H = 667;
    const h = hintLayout(W, H, true, 54), m = majorLayout(W, H, true, 54);
    assert.equal(rectsOverlap(h, m), true, "这个尺寸会重叠（记在日志里，重大优先）");
    assert.equal(rectsOverlap(hintLayout(1334, 750, true, 0), majorLayout(1334, 750, true, 0)), false);
});

// ───────── 显示（假的 Laya） ─────────

type Handler = { caller: unknown; fn: (e?: any) => void };
let created = 0;
class FakeGraphics {
    rects: number[][] = []; circles: any[][] = [];
    clear() { this.rects.length = 0; this.circles.length = 0; }
    drawRect(x: number, y: number, w: number, h: number) { this.rects.push([x, y, w, h]); }
    drawCircle(...a: any[]) { this.circles.push(a); }
}
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0;
    mouseEnabled = false; mouseThrough = false; zOrder = 0; destroyed = false; name = "";
    private h = new Map<string, Handler[]>();
    constructor() { created++; }
    addChild(c: FakeSprite) { this.children.push(c); return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)!).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; }
}
/** 文字高度按字数折行算：每行 lineChars 个字 */
class FakeText extends FakeSprite {
    static lineChars = 1000;
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; wordWrap = false; align = ""; valign = ""; bold = false; leading = 0;
    get textHeight() { return this.fontSize * Math.max(1, Math.ceil(this.text.length / FakeText.lineChars)); }
}
function withLaya<T>(fn: (stage: FakeSprite & { width: number; height: number }) => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750 });
    g.Laya = { Sprite: FakeSprite, Text: FakeText, stage, Event: { RESIZE: "resize", CLICK: "click", MOUSE_DOWN: "mousedown", MOUSE_MOVE: "mousemove", MOUSE_UP: "mouseup" } };
    try { return fn(stage); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; FakeText.lineChars = 1000; }
}

test("Hint 显示：按 layout 摆、zOrder hint；setCovered 时不显示；帧循环里不建节点", () => {
    withLaya(stage => {
        const h = new Hint(() => hintLayout(stage.width, stage.height, false, 0));
        assert.equal(stage.children[0].zOrder, UI_Z.hint);
        assert.deepEqual(h.place, hintLayout(1334, 750, false, 0));
        const base = created;
        h.show("move", "WASD 移动", null, "move");
        h.update(0.5);
        assert.equal(stage.children[0].visible, true);
        h.setCovered(true);
        h.update(F);
        assert.equal(stage.children[0].visible, false);
        h.setCovered(false);
        for (let i = 0; i < 600; i++) { h.show("x" + (i % 5), "t"); h.update(F); }
        assert.equal(created, base);
        stage.width = 375; stage.height = 667;
        stage.event("resize");
        assert.deepEqual(h.place, hintLayout(375, 667, false, 0), "RESIZE 重排");
        h.destroy();
    });
});

test("MajorBanner 显示：点击关闭、zOrder major、在区域横幅下面", () => {
    withLaya(stage => {
        const b = new MajorBanner(() => majorLayout(stage.width, stage.height, false, 0));
        const root = stage.children[0];
        assert.equal(root.zOrder, UI_Z.major);
        assert.equal(root.mouseEnabled, true);
        assert.ok(b.place.y >= bannerBottom(750));
        b.show("有 1 处地方现在可以去了：风车顶的宝箱");
        b.update(F);
        assert.equal(b.showing, true);
        root.event("click", { stopPropagation() { } });
        for (let i = 0; i < 30; i++) b.update(F);
        assert.equal(b.showing, false);
        assert.equal(root.visible, false);
        b.destroy();
    });
});

test("CastBar：读结构接口，读条时显示、按档重画，结束隐藏", () => {
    withLaya(stage => {
        const src = { casting: -1, castProgress: 0 };
        const c = new CastBar(src, () => castBarLayout(stage.width, stage.height, true, 0));
        const root = stage.children[0];
        assert.equal(root.zOrder, UI_Z.castBar);
        c.update();
        assert.equal(root.visible, false);
        assert.equal(c.showing, false);
        src.casting = 2; src.castProgress = 0.5;
        c.update();
        assert.equal(root.visible, true);
        assert.equal(c.step, 50);
        const fill = root.children[1].graphics.rects;
        assert.equal(fill[0][2], Math.round(c.place.w * 0.5));
        src.casting = -1;
        c.update();
        assert.equal(root.visible, false);
        assert.equal(c.step, -1);
        c.destroy();
    });
});

test("Toast（#106 ①）：两行卡片累计高度超过卡片区底边时少排一张，到期后补回", () => {
    withLaya(stage => {
        stage.width = 375; stage.height = 667;
        const t = new Toast();
        t.setEventArea({ top: 347, right: 365, width: 320, max: 2 });
        FakeText.lineChars = 10;
        t.event("新目标：一二三四五六七八九十一二");   // 两行
        t.event("新目标：一二三四五六七八九十一二三");   // 两行
        t.update(F);
        const shown = t.model.events.shown.map(e => e.text);
        assert.equal(shown.length, 1, "两张两行卡片放不下 2 张单行卡片的高度：只排 1 张");
        assert.equal(t.model.events.queue.length, 1);
        const cards = stage.children[0].children.filter(c => c.visible);
        assert.equal(cards.length, 1);
        assert.ok(cards[0].y + 44 <= 347 + 2 * 28 + 6, "在卡片区底边以内");
        for (let i = 0; i < 10.1 * 60; i++) t.update(F);
        assert.equal(t.model.events.shown.length, 1, "第一张到期后，排队的那张补上");
        assert.equal(t.model.events.queue.length, 0);
        t.event("短");
        t.update(F);
        // 第二张两行 + 短卡单行：28 + 6 + 44 > 62，短卡继续排队
        assert.equal(t.model.events.shown.length, 1);
        t.destroy();
    });
});

test("Toast（#106 ①）：单行卡片照旧排满 setEventArea 给的张数", () => {
    withLaya(stage => {
        stage.width = 375; stage.height = 667;
        const t = new Toast();
        t.setEventArea({ top: 347, right: 365, width: 320, max: 2 });
        t.event("一"); t.event("二"); t.event("三");
        t.update(F);
        assert.deepEqual(t.model.events.shown.map(e => e.text), ["一", "二"]);
        assert.equal(t.model.eventMax, 2);
        t.destroy();
    });
});

// ───────── TouchControls.highlight ─────────

test("TouchControls.highlight：高亮换金色粗描边，取消恢复；没有的按钮忽略", async () => {
    const { TouchControls } = await import("../../src/ui/TouchControls.ts");
    withLaya(stage => {
        const tc = new TouchControls(() => false, 0);
        const view = (id: string) => {
            // 按钮节点按 ALL_BUTTONS 顺序加在摇杆两个节点后面；找圆心在攻击键位置的那个
            return stage.children[0].children.slice(2).find(v => v.graphics.circles.length && v.children[0] && (v.children[0] as any).text === id)!;
        };
        const atk = view("攻击");
        const before = atk.graphics.circles[0].slice();
        tc.highlight("attack", true);
        assert.equal(tc.highlighted("attack"), true);
        assert.equal(atk.graphics.circles[0][4], "#ffd75a");
        assert.equal(atk.graphics.circles[0][5], 5);
        tc.highlight("attack", false);
        assert.deepEqual(atk.graphics.circles[0], before);
        tc.highlight("nope" as any, true);
        tc.destroy();
    });
});

// ───────── 开场镜头 ─────────

class V3 { constructor(public x = 0, public y = 0, public z = 0) { } setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } }
class V2 { constructor(public x = 0, public y = 0) { } setValue(x: number, y: number) { this.x = x; this.y = y; } }
class FakeTransform {
    private p = new V3(); look = new V3();
    get position() { return this.p; }
    set position(v: V3) { this.p.setValue(v.x, v.y, v.z); }
    lookAt(t: V3) { this.look.setValue(t.x, t.y, t.z); }
    getRight(o: V3) { o.setValue(1, 0, 0); } getUp(o: V3) { o.setValue(0, 1, 0); }
}
function makeRig() {
    const g = globalThis as any, old = g.Laya;
    g.Laya = { Vector3: V3, Vector2: V2, Ray: class { constructor(public origin: V3, public direction: V3) { } } };
    try {
        const cam = { transform: new FakeTransform() };
        return { rig: new CameraRig(cam as unknown as Laya.Camera), tr: cam.transform };
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("introEase / introPose / introStart：纯函数", () => {
    assert.equal(introEase(-1), 0);
    assert.equal(introEase(0.5), 0.5);
    assert.equal(introEase(2), 1);
    const pos = { x: 0, y: 0, z: 0 }, at = { x: 0, y: 0, z: 0 };
    introPose(0.5, { x: 0, y: 100, z: 0 }, { x: 0, y: 50, z: -1000 }, { x: 10, y: 20, z: 30 }, { x: 10, y: 1, z: 0 }, pos, at);
    assert.deepEqual([pos, at], [{ x: 5, y: 60, z: 15 }, { x: 5, y: 25.5, z: -500 }]);
    const s = introStart(0, 0, { x: 0, z: -100 }, 40, 50, () => 3, { x: 0, y: 0, z: 0 });
    assert.deepEqual(s, { x: 0, y: 53, z: 40 }, "背向雪顶退 40 米、离地 50 米");
});

test("CameraRig 开场镜头：3 秒拉回跟随位置，期间返回 true；跳过后立刻结束；之后 update 不跳", () => {
    const { rig, tr } = makeRig();
    const p = { x: 35, z: 53 };
    rig.update(F, p);
    const from = { x: 35, y: 200, z: 100 }, look = { x: 240, y: 69, z: -1276 };
    rig.startIntro(3, from, look);
    assert.equal(rig.introActive, true);
    assert.equal(rig.updateIntro(0.0001, p), true);
    near(tr.position.y, 200, 0.01, "从起点开始");
    near(tr.look.z, -1276, 0.1, "看雪顶");
    for (let i = 0; i < Math.round(2.9 * 60); i++) rig.updateIntro(F, p);
    assert.equal(rig.introActive, true, "2.9 秒还在放");
    for (let i = 0; i < 12; i++) rig.updateIntro(F, p);
    assert.equal(rig.introActive, false);
    assert.equal(rig.updateIntro(F, p), false);
    const f = followPoint(35, 53, 26, 0, Math.atan2(0.85, 0.75), groundY, { x: 0, y: 0, z: 0 });
    near(tr.position.x, f.x, 1e-6); near(tr.position.y, f.y, 1e-6); near(tr.position.z, f.z, 1e-6);
    near(tr.look.y, groundY(35, 53) + 1, 1e-6, "最后看着角色");
    rig.update(F, p);
    near(tr.position.y, f.y, 1e-6, "接着 update 不跳");
    rig.startIntro(3, from, look);
    rig.updateIntro(F, p);
    rig.skipIntro();
    assert.equal(rig.introActive, false);
    assert.equal(rig.updateIntro(F, p), false, "跳过后组装根改调 update");
    rig.startIntro(0, from, look);
    assert.equal(rig.introActive, false, "0 秒不放");
});

test("CameraRig 开场镜头：角色在放的时候走动，终点跟着角色", () => {
    const { rig, tr } = makeRig();
    const p = { x: 35, z: 53 };
    rig.startIntro(3, { x: 35, y: 200, z: 100 }, { x: 240, y: 69, z: -1276 });
    for (let i = 0; i < 180; i++) { p.x += 0.05; rig.updateIntro(F, p); }
    const f = followPoint(p.x, p.z, 26, 0, Math.atan2(0.85, 0.75), groundY, { x: 0, y: 0, z: 0 });
    near(tr.position.x, f.x, 1e-6);
});
