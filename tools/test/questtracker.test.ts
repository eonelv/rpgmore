/**
 * 任务追踪栏 + 首领血条（任务 3.14；3.14b 加 RESIZE、按 1~3 张卡片检查；3.16 加距离文字）：设计值、布局不重叠、refresh 的步骤变化、血条显隐和宽度。
 *
 * 布局检查仿 touchlayout.test.ts：三种舞台（421.7×750 竖屏、1334×750 横屏、按物理像素的 375×667 竖屏），
 * 电脑/手机，bottomInset 0 和 54（DEBUG 面板）。重叠按矩形和按钮命中圆（1.15r）算，至少隔 MIN_GAP。
 */
import { test, assert, near } from "./run.ts";
import {
    ADVICE_ROW_H, QuestTracker, QuestTrackerEntry, QuestTrackerSource, TRACKER_W_MAX, TRACKER_TOAST_GAP,
    diffTracked, distanceBucket, distanceText, eventCardsFit, questToastText, questTrackerLayout, trackerHeaderText, trackerStepLine,
} from "../../src/ui/QuestTracker.ts";
import {
    BOSS_BAR_W_MIN, BossBar, BossBarTarget, bannerTitleTop, bossBarLayout, bossHpFraction, bossStateText, phaseTickXs,
} from "../../src/ui/BossBar.ts";
import { MAX_TRACKED } from "../../src/data/Quests.ts";
import { BOSS_PHASE_THRESHOLDS } from "../../src/data/Bosses.ts";
import { ButtonPlace, layoutTouchButtons } from "../../src/ui/TouchControls.ts";
import { skillBarLayout } from "../../src/ui/SkillBarHud.ts";
import { PLAYER_BARS_BOTTOM } from "../../src/ui/PlayerBars.ts";
import { EVENT_MAX_VISIBLE, EventArea, Toast } from "../../src/ui/kit/Toast.ts";
import { UI_Z, destroyUiLayers } from "../../src/ui/Layers.ts";

const SCREENS: [number, number][] = [[421.7, 750], [1334, 750], [375, 667]];
const INSETS = [0, 54];
const MIN_GAP = 2;
/** 小地图（右上，边长 200，边距 10） */
const minimapRect = (W: number): Rect => ({ x0: W - 210, y0: 10, x1: W - 10, y1: 210 });
/** 左上状态区：x 10 ~ 10 + 260 + 药瓶 47，y 10 ~ PLAYER_BARS_BOTTOM */
const BARS_RECT: Rect = { x0: 10, y0: 10, x1: 317, y1: PLAYER_BARS_BOTTOM };
/** 事件卡片（ui/kit/Toast：单行 28 高、间隔 6、宽 min(320, W − 20)、右边距 10） */
const CARD_H = 28, CARD_GAP = 6;

interface Rect { x0: number; y0: number; x1: number; y1: number }
const rectsGap = (a: Rect, b: Rect) => Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);
function circleRectGap(b: ButtonPlace, r: Rect, k = 1.15): number {
    const dx = Math.max(r.x0 - b.x, 0, b.x - r.x1), dy = Math.max(r.y0 - b.y, 0, b.y - r.y1);
    return Math.hypot(dx, dy) - b.r * k;
}
const placeRect = (p: { x: number; y: number; w: number; h: number }): Rect => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
/** k 张单行事件卡片从布局给的卡片区顶边往下排占的范围（右边、宽取布局的 eventRight、eventW） */
const cardsRect = (p: { areaTop: number; eventRight: number; eventW: number }, k: number): Rect =>
    ({ x0: p.eventRight - p.eventW, y0: p.areaTop, x1: p.eventRight, y1: p.areaTop + k * CARD_H + (k - 1) * CARD_GAP });

function entry(id: string, step: number, progress = 0, need = 1, stepCount = 5, kind = "main"): QuestTrackerEntry {
    return { id, name: "任务" + id, kind, step, stepCount, text: `${id} 第 ${step} 步`, progress, need };
}

// ───────── 设计值 ─────────

test("追踪栏设计值：最多 3 条（MAX_TRACKED）；首领阶段刻度 60%、25%", () => {
    assert.equal(MAX_TRACKED, 3);
    assert.deepEqual([...BOSS_PHASE_THRESHOLDS], [1, 0.6, 0.25]);
    assert.deepEqual(phaseTickXs(400), [240, 100], "刻度在 60%、25%");
    assert.deepEqual(phaseTickXs(200), [120, 50]);
    assert.equal(UI_Z.bossBar > UI_Z.bars && UI_Z.bossBar < UI_Z.minimap, true, "血条盖住状态条，在小地图下面");
    assert.equal(UI_Z.questTracker < UI_Z.minimap, true, "大地图打开时盖住追踪栏");
    assert.equal(UI_Z.questTracker < UI_Z.toast && UI_Z.questTracker < UI_Z.touch && UI_Z.questTracker < UI_Z.panel, true);
});

test("步骤行：need > 1 时显示 进度/需要，计数超过需要时按需要显示", () => {
    assert.equal(trackerStepLine(entry("a", 1, 0, 1)), "a 第 1 步");
    assert.equal(trackerStepLine(entry("a", 1, 2, 6)), "a 第 1 步 2/6");
    assert.equal(trackerStepLine(entry("a", 1, 9, 6)), "a 第 1 步 6/6");
    assert.equal(trackerHeaderText(2, false), "任务（2）▾");
    assert.equal(trackerHeaderText(2, true), "任务（2）▸");
});

// ───────── refresh 的变化 ─────────

test("diffTracked：接取 new、换步 step、只涨计数不报、完成 done、取消追踪不报", () => {
    const a0 = entry("a", 0), b2 = entry("b", 2, 1, 6);
    assert.deepEqual(diffTracked([], [a0]).map(c => c.type), ["new"]);
    assert.deepEqual(diffTracked([a0], [entry("a", 0, 3, 6)]), [], "只是计数变了");
    const st = diffTracked([a0], [entry("a", 1)]);
    assert.deepEqual(st, [{ type: "step", id: "a", name: "任务a", text: "a 第 1 步" }]);
    // 没有 status：上次在最后一步才算完成
    const last = entry("c", 4, 0, 1, 5);
    assert.deepEqual(diffTracked([last, b2], [b2]).map(c => c.type), ["done"]);
    assert.deepEqual(diffTracked([b2], []), [], "不在最后一步就被移出：取消追踪");
    // 有 status：以 status 为准（settle 一次跳过多步直接完成）
    const status = (id: string) => (id === "b" ? "done" : "active");
    assert.deepEqual(diffTracked([b2], [], status).map(c => c.id), ["b"]);
    assert.deepEqual(diffTracked([last], [], status), [], "status 说没完成");
    assert.equal(questToastText({ type: "done", id: "m", name: "风起长原", text: "" }), "任务完成：风起长原");
    assert.equal(questToastText({ type: "step", id: "m", name: "风起长原", text: "和驿丞说说话" }), "新目标：和驿丞说说话");
    assert.equal(questToastText({ type: "new", id: "m", name: "风起长原", text: "和驿丞说说话" }), "新目标：和驿丞说说话");
});

/** 可改的假任务来源 */
function fakeQuests() {
    const list: QuestTrackerEntry[] = [];
    const done = new Set<string>();
    let calls = 0;
    const src: QuestTrackerSource = {
        tracked() { calls++; return list.map(q => ({ ...q })); },
        status: id => (done.has(id) ? "done" : list.some(q => q.id === id) ? "active" : "none"),
    };
    return { list, done, src, calls: () => calls };
}

test("QuestTracker.refresh：第一次和读档（silent）不报；之后报变化；没有追踪时隐藏", () => {
    withLaya(stage => {
        const q = fakeQuests();
        q.list.push(entry("a", 0));
        const t = new QuestTracker(q.src, false);
        const root = stage.children.find(c => c.name === "questTracker")!;
        assert.ok(root, "根节点直接加到舞台");
        assert.equal(root.zOrder, UI_Z.questTracker);
        assert.equal(root.visible, false, "refresh 之前不显示");
        assert.deepEqual(t.refresh(), [], "第一次 refresh 只画");
        assert.equal(root.visible, true);
        q.list[0] = entry("a", 1);
        q.list.push(entry("b", 0, 0, 5, 3, "area"));
        assert.deepEqual(t.refresh().map(c => `${c.type}:${c.id}`), ["step:a", "new:b"]);
        q.list.shift(); q.done.add("a");
        assert.deepEqual(t.refresh().map(questToastText), ["任务完成：任务a"]);
        q.list[0] = entry("b", 2);
        assert.deepEqual(t.refresh(true), [], "读档不报");
        q.list.length = 0;
        t.refresh();
        assert.equal(root.visible, false, "没有追踪的任务时隐藏");
        assert.equal(t.hitTest(stage.width - 20, 230), false, "隐藏时不挡点击");
        t.destroy();
        assert.equal(root.destroyed, true);
    });
});

test("QuestTracker：条目文字和颜色（主线不同色）、节点预先建好、标题栏点击折叠/展开、hitTest", () => {
    withLaya(stage => {
        const q = fakeQuests();
        q.list.push(entry("a", 0, 2, 6, 7, "main"), entry("b", 1, 0, 1, 4, "area"));
        const before = spritesCreated;
        const t = new QuestTracker(q.src, false);
        const made = spritesCreated - before;
        t.refresh();
        const root = stage.children.find(c => c.name === "questTracker")!;
        const texts = () => allTexts(root).filter(x => x.visible).map(x => x.text);
        assert.deepEqual(texts(), ["任务（2）▾", "任务a", "a 第 0 步 2/6", "任务b", "b 第 1 步"]);
        const names = allTexts(root).filter(x => x.text === "任务a" || x.text === "任务b");
        assert.notEqual(names[0].color, names[1].color, "主线和区域任务名颜色不同");
        for (let i = 0; i < 5; i++) { q.list[0] = entry("a", 0, i, 6); t.refresh(); }
        assert.equal(spritesCreated - before, made, "refresh 不新建节点");

        const r = t.rect;
        assert.equal(t.hitTest(r.x + 5, r.y + 5), true);
        assert.equal(t.hitTest(r.x + 5, r.y + r.h - r.adviceH - 2), true, "展开时列表也挡点击");
        assert.equal(t.hitTest(r.x + 5, r.y + r.h - 2), false, "没有建议文字时，留给建议行的那一块不挡点击");
        t.setAdvice("去风车岗");
        assert.equal(t.hitTest(r.x + 5, r.y + r.h - 2), true, "有建议文字时建议行也挡点击");
        assert.equal(t.advice, "去风车岗");
        t.setAdvice("");
        assert.equal(t.hitTest(r.x - 2, r.y + 5), false);
        const header = root.children.find(c => c.mouseEnabled && c.width === r.w && c.height > 0)!;
        assert.ok(header, "标题栏可点击（mouseEnabled 且有大小）");
        assert.equal(root.mouseEnabled, true, "根节点要接收鼠标，子节点才点得到");
        const h0 = r.h;
        header.event("click");
        assert.equal(t.isCollapsed, true);
        assert.deepEqual(texts(), ["任务（2）▸"], "折叠后只剩标题栏");
        assert.ok(t.rect.h < h0);
        assert.equal(t.hitTest(r.x + 5, r.y + h0 - 2), false, "折叠后下面不挡点击");
        header.event("click");
        assert.equal(t.isCollapsed, false);
        assert.equal(t.rect.h, h0);
        t.destroy();
    });
});

test("QuestTracker.onEventTop：卡片排到栏下面，栏变高、折叠、隐藏时跟着变", () => {
    withLaya(() => {
        const q = fakeQuests();
        const tops: number[] = [];
        const t = new QuestTracker(q.src, false);
        t.onEventTop = y => tops.push(y);
        q.list.push(entry("a", 0));
        t.refresh();
        const r1 = t.rect;
        assert.equal(tops.at(-1), r1.y + r1.h + TRACKER_TOAST_GAP);
        q.list.push(entry("b", 0));
        t.refresh();
        assert.equal(tops.at(-1), t.rect.y + t.rect.h + TRACKER_TOAST_GAP);
        assert.ok(tops.at(-1)! > r1.y + r1.h);
        const n = tops.length;
        q.list[0] = entry("a", 0, 1, 3);
        t.refresh();
        assert.equal(tops.length, n, "高度没变时不重复回调");
        t.toggle();
        assert.equal(tops.at(-1), t.rect.y + t.rect.h + TRACKER_TOAST_GAP);
        q.list.length = 0;
        t.refresh();
        // 没有追踪时任务部分收起，只剩建议行（总是留位置）：卡片排在主界面按钮下面 258 + 建议行 40 + 间隔 8
        assert.equal(tops.at(-1), 258 + ADVICE_ROW_H + TRACKER_TOAST_GAP, "没有追踪时卡片排在建议行下面");
        t.destroy();
    });
});

// ───────── 布局不重叠 ─────────

test("追踪栏布局：三种屏幕、电脑/手机、inset 0/54 下在屏幕内，不压小地图、右上按钮、右下按钮/技能栏、状态区；卡片也不压按钮", () => {
    for (const [W, H] of SCREENS) for (const touch of [false, true]) for (const inset of INSETS) {
        const tag = `${W}×${H} ${touch ? "手机" : "电脑"} inset ${inset}`;
        for (const collapsed of [false, true]) {
            const p = questTrackerLayout(W, H, touch, inset, MAX_TRACKED, collapsed);
            const R = placeRect(p);
            assert.ok(R.x0 >= 0 && R.x1 <= W && R.y0 >= 0 && R.y1 <= H - inset, `${tag}：超出屏幕`);
            assert.ok(p.w <= TRACKER_W_MAX);
            assert.ok(rectsGap(R, minimapRect(W)) >= MIN_GAP, `${tag}：压到小地图`);
            assert.ok(rectsGap(R, BARS_RECT) >= MIN_GAP, `${tag}：压到左上状态区`);
            if (!collapsed) assert.ok(p.rows >= 1, `${tag}：至少显示一条`);
            if (touch) for (const b of layoutTouchButtons(W, H, inset)) assert.ok(circleRectGap(b, R) >= MIN_GAP, `${tag}：追踪栏压到按钮 ${b.id}`);
            else for (const s of skillBarLayout(W, H, 3, false, inset)) assert.ok(rectsGap(R, skillRect(s)) >= MIN_GAP, `${tag}：追踪栏压到技能栏`);
        }
    }
});

const skillRect = (s: { x: number; y: number; size: number }): Rect =>
    ({ x0: s.x - s.size / 2, y0: s.y - s.size / 2, x1: s.x + s.size / 2, y1: s.y + s.size / 2 });

test("提示卡片区（3.14b）：追踪 0/1/3 条、展开/折叠下，1、2、3 张卡片分别检查；同屏张数以内的不压任何按钮、技能栏、小地图、追踪栏，没有豁免", () => {
    for (const [W, H] of SCREENS) for (const touch of [false, true]) for (const inset of INSETS) for (const n of [0, 1, MAX_TRACKED]) for (const collapsed of [false, true]) {
        const p = questTrackerLayout(W, H, touch, inset, n, collapsed);
        const tag = `${W}×${H} ${touch ? "手机" : "电脑"} inset ${inset} 追踪 ${n} 条${collapsed ? " 折叠" : ""}`;
        assert.ok(p.eventMax >= 1 && p.eventMax <= EVENT_MAX_VISIBLE, `${tag}：同屏张数 ${p.eventMax}`);
        const R = placeRect(p);
        for (let k = 1; k <= p.eventMax; k++) {
            const C = cardsRect(p, k), t = `${tag} ${k} 张`;
            assert.ok(C.x0 >= 0 && C.x1 <= W && C.y1 <= H - inset, `${t}：超出屏幕`);
            if (n > 0) assert.ok(rectsGap(C, R) >= MIN_GAP, `${t}：压到追踪栏`);
            assert.ok(rectsGap(C, minimapRect(W)) >= MIN_GAP, `${t}：压到小地图`);
            assert.ok(rectsGap(C, BARS_RECT) >= MIN_GAP, `${t}：压到左上状态区`);
            if (touch) for (const b of layoutTouchButtons(W, H, inset)) assert.ok(circleRectGap(b, C) >= MIN_GAP, `${t}：压到按钮 ${b.id}`);
            else for (const s of skillBarLayout(W, H, 3, false, inset)) assert.ok(rectsGap(C, skillRect(s)) >= MIN_GAP, `${t}：压到技能栏`);
        }
        // 张数已经用满：再多一张就会碰到下面的按钮或技能栏（或者已经是上限 3 张）
        if (p.eventMax < EVENT_MAX_VISIBLE) {
            const C = cardsRect(p, p.eventMax + 1);
            const hit = touch
                ? layoutTouchButtons(W, H, inset).some(b => circleRectGap(b, C) < 6)
                : skillBarLayout(W, H, 3, false, inset).some(s => rectsGap(C, skillRect(s)) < 6) || C.y1 > H - inset - 6;
            assert.ok(hit, `${tag}：还能多放一张却少排了`);
        }
    }
    // 两个点名的屏幕（字面量）：375×667 手机 DEBUG 54 追踪 3 条时只排 2 张；1334×750 手机横屏卡片在追踪栏下面、和栏对齐，3 张
    const small = questTrackerLayout(375, 667, true, 54, 3, false);
    assert.deepEqual([small.mode, small.eventTop, small.areaTop, small.eventMax], ["column", 347, 347, 2]);
    const land = questTrackerLayout(1334, 750, true, 0, 3, false);
    // 横屏手机：栏下面多了建议行（40），卡片区顶边 158 → 198
    assert.deepEqual([land.mode, land.areaTop, land.eventRight, land.eventW, land.eventMax], ["side", 198, 1114, 230, 3]);
    // 375×667 手机 DEBUG 54 太挤：不显示建议行（adviceH 0），卡片区和以前一样
    assert.equal(small.adviceH, 0);
    assert.equal(land.adviceH, ADVICE_ROW_H);
    assert.equal(land.eventTop, 320, "eventTop（onEventTop）保持 3.14 的值：右上按钮下面 + 10，组装根改接 onEventArea 之前行为不变");
    for (const [W, H] of SCREENS) for (const touch of [false, true]) for (const inset of INSETS) for (const n of [0, 1, 3]) {
        const p = questTrackerLayout(W, H, touch, inset, n, false);
        if (p.mode === "column") assert.equal(p.areaTop, p.eventTop, "column 时两者相同");
    }
    assert.equal(questTrackerLayout(1334, 750, false, 0, 3, false).eventMax, 3, "电脑横屏 3 张");
    assert.equal(eventCardsFit(100, 100 + 28), 1, "正好一张");
    assert.equal(eventCardsFit(100, 100 + 28 + 6 + 27), 1, "第二张差 1 像素");
    assert.equal(eventCardsFit(100, 100 + 28 * 2 + 6), 2);
    assert.equal(eventCardsFit(100, 90), 1, "放不下也至少 1 张");
    assert.equal(eventCardsFit(0, 10000), EVENT_MAX_VISIBLE);
});

test("QuestTracker.onEventArea + Toast.setEventArea：卡片按卡片区排、多出的卡片排队，区变大后补上", () => {
    withLaya(stage => {
        stage.width = 375; stage.height = 667;
        const q = fakeQuests();
        q.list.push(entry("a", 0), entry("b", 0), entry("c", 0));
        const toast = new Toast();
        const t = new QuestTracker(q.src, true, 54);
        const areas: EventArea[] = [];
        t.onEventArea = a => { areas.push(a); toast.setEventArea(a); };
        t.refresh(true);
        assert.deepEqual(areas.at(-1), { top: 347, right: 365, width: 320, max: 2 });
        for (const s of ["一", "二", "三"]) toast.event(s);
        toast.update(0.016);
        assert.deepEqual(toast.model.events.shown.map(e => e.text), ["一", "二"], "同屏只排 2 张");
        assert.deepEqual(toast.model.events.queue.map(e => e.text), ["三"]);
        const cards = stage.children.filter(c => c.zOrder === UI_Z.toast)[0].children.filter(c => c.visible);
        assert.deepEqual(cards.map(c => [c.x, c.y]), [[45, 347], [45, 381]], "右边 365、宽 320、从 347 往下");
        // 换成横屏：卡片区变成追踪栏下面、和栏对齐，3 张
        stage.width = 1334; stage.height = 750;
        stage.event("resize");
        assert.deepEqual(areas.at(-1), { top: 198, right: 1114, width: 230, max: 3 });
        toast.update(0.016);
        assert.deepEqual(toast.model.events.shown.map(e => e.text), ["一", "二", "三"], "区变大后排队的补上");
        // 再变回竖屏：多出的那张（最新显示的）退回排队
        stage.width = 375; stage.height = 667;
        stage.event("resize");
        assert.deepEqual(toast.model.events.shown.map(e => e.text), ["一", "二"]);
        assert.deepEqual(toast.model.events.queue.map(e => e.text), ["三"]);
        t.destroy();
        toast.destroy();
    });
});

test("QuestTracker RESIZE（3.14b ①）：舞台尺寸变了重排栏，onEventTop 跟着变；destroy 后不再响应", () => {
    withLaya(stage => {
        const q = fakeQuests();
        q.list.push(entry("a", 0), entry("b", 0));
        const t = new QuestTracker(q.src, true);
        const tops: number[] = [];
        t.onEventTop = y => tops.push(y);
        t.refresh(true);
        assert.deepEqual([t.rect.mode, t.rect.x, t.rect.y], ["side", 884, 10], "1334×750 手机横屏：小地图左边");
        stage.width = 421.7; stage.height = 750;
        stage.event("resize");
        assert.equal(t.rect.mode, "column", "竖屏换到右上按钮下面");
        near(t.rect.x + t.rect.w, 411.7, 1e-9);
        assert.equal(t.rect.y, 281);
        assert.equal(tops.at(-1), 281 + t.rect.h + TRACKER_TOAST_GAP);
        const root = stage.children.find(c => c.name === "questTracker")!;
        assert.deepEqual([root.x, root.y], [t.rect.x, 281], "节点也挪了");
        t.destroy();
        const n = tops.length;
        stage.width = 1334;
        stage.event("resize");
        assert.equal(tops.length, n, "destroy 后不再监听 RESIZE");
    });
});

test("距离文字（3.16）：四舍五入到 10 米，< 10 米就在附近，没有位置不显示", () => {
    assert.equal(distanceText(480), "约 480 米");
    assert.equal(distanceText(484.9), "约 480 米");
    assert.equal(distanceText(485), "约 490 米");
    assert.equal(distanceText(10), "约 10 米");
    assert.equal(distanceText(9.99), "就在附近");
    assert.equal(distanceText(0), "就在附近");
    assert.equal(distanceText(-1), "");
    assert.equal(distanceText(NaN), "");
    assert.equal(distanceText(Infinity), "");
    assert.equal(distanceBucket(1234), 1230);
});

test("QuestTracker 距离（3.16）：每条任务名右边显示距离，档位变了才改文字，没有位置时空着；换任务后重设", () => {
    withLaya(() => {
        const q = fakeQuests();
        q.list.push(entry("a", 0), entry("b", 0, 0, 1, 4, "area"));
        const d: Record<string, number> = { a: 483, b: -1 };
        const t = new QuestTracker(q.src, false);
        t.distances = { distanceOf: id => (id in d ? d[id] : -1) };
        t.refresh(true);
        const root = (globalThis as any).Laya.stage.children.find((c: FakeSprite) => c.name === "questTracker") as FakeSprite;
        const dists = () => allTexts(root).filter(x => x.align === "right" && x.visible).map(x => x.text);
        assert.deepEqual(dists(), ["约 480 米", ""]);
        // 文字对象被赋值的次数：同一档不重复赋值
        const texts = allTexts(root).filter(x => x.align === "right");
        let sets = 0;
        for (const x of texts) {
            let v = x.text;
            Object.defineProperty(x, "text", { get: () => v, set: nv => { sets++; v = nv; } });
        }
        for (let i = 0; i < 20; i++) { d.a = 481 + i * 0.1; t.updateDistances(); }
        assert.equal(sets, 0, "还在 480 档：不改文字");
        d.a = 6;
        t.updateDistances();
        assert.equal(sets, 1);
        assert.deepEqual(dists(), ["就在附近", ""]);
        d.b = 1500;
        t.updateDistances();
        assert.deepEqual(dists(), ["就在附近", "约 1500 米"]);
        // 第一条完成移出：b 挪到第一行，距离跟着 b
        q.list.shift(); q.done.add("a");
        t.refresh();
        assert.deepEqual(dists(), ["约 1500 米"]);
        t.toggle();
        assert.deepEqual(dists(), [], "折叠后不显示");
        t.destroy();
    });
});

test("追踪栏布局：电脑和手机竖屏在小地图（按钮）下面靠右；手机横屏换到小地图左边；放不下时少显示", () => {
    const pc = questTrackerLayout(1334, 750, false, 0, 3, false);
    // 电脑：小地图下面先是主界面按钮（220 ~ 250），栏的顶边 258
    assert.deepEqual([pc.mode, pc.x + pc.w, pc.y, pc.rows], ["column", 1324, 258, 3]);
    const portrait = questTrackerLayout(421.7, 750, true, 0, 3, false);
    assert.equal(portrait.mode, "column");
    near(portrait.x + portrait.w, 411.7, 1e-9);
    assert.ok(portrait.y > 274, "在右上按钮下面");
    const land = questTrackerLayout(1334, 750, true, 0, 3, false);
    assert.deepEqual([land.mode, land.x + land.w, land.y, land.rows], ["side", 1114, 10, 3]);
    const small = questTrackerLayout(375, 667, true, 54, 3, false);
    assert.ok(small.rows >= 1 && small.rows < 3, "375×667 手机放不下 3 条时少显示");
    assert.equal(questTrackerLayout(1334, 750, false, 0, 1, false).rows, 1, "只有一条就显示一条");
    assert.equal(questTrackerLayout(1334, 750, false, 0, 5, false).rows, 3, "最多 3 条");
});

// ───────── 首领血条 ─────────

test("bossHpFraction 限制在 0~1；状态字：无敌优先、狂暴、空", () => {
    assert.equal(bossHpFraction(50, 200), 0.25);
    assert.equal(bossHpFraction(-5, 200), 0);
    assert.equal(bossHpFraction(300, 200), 1);
    assert.equal(bossHpFraction(10, 0), 0);
    assert.equal(bossStateText(false, false), "");
    assert.equal(bossStateText(true, false), "狂暴");
    assert.equal(bossStateText(true, true), "无敌");
    assert.equal(bossStateText(false, true), "无敌");
});

test("首领血条布局：不压横幅标题、状态区、小地图、右上按钮、追踪栏，在屏幕内", () => {
    for (const [W, H] of SCREENS) for (const touch of [false, true]) for (const inset of INSETS) {
        const tag = `${W}×${H} ${touch ? "手机" : "电脑"} inset ${inset}`;
        const b = bossBarLayout(W, H, touch, inset);
        const B = placeRect(b);
        assert.ok(B.x0 >= 0 && B.x1 <= W && B.y0 >= 0, `${tag}：超出屏幕`);
        assert.ok(b.w >= 100, `${tag}：太窄 ${b.w}`);
        assert.ok(rectsGap(B, minimapRect(W)) >= MIN_GAP, `${tag}：压到小地图`);
        assert.ok(rectsGap(B, BARS_RECT) >= MIN_GAP, `${tag}：压到状态区`);
        // 横幅：标题字号 64 在 bannerTitleTop，副标题 30 在 +80；整宽居中，所以按竖直方向检查
        const top = bannerTitleTop(H);
        assert.ok(B.y1 + MIN_GAP <= top || B.y0 >= top + 80 + 30, `${tag}：压到区域横幅`);
        for (const collapsed of [false, true]) {
            const tr = placeRect(questTrackerLayout(W, H, touch, inset, MAX_TRACKED, collapsed));
            assert.ok(rectsGap(B, tr) >= MIN_GAP, `${tag}：压到追踪栏`);
        }
        if (touch) for (const p of layoutTouchButtons(W, H, inset)) assert.ok(circleRectGap(p, B) >= MIN_GAP, `${tag}：压到按钮 ${p.id}`);
        if (!b.narrow) assert.ok(b.w >= BOSS_BAR_W_MIN);
    }
    const wide = bossBarLayout(1334, 750, false);
    assert.deepEqual([wide.narrow, wide.y, wide.w], [false, 10, 420], "横屏电脑：顶部 420 宽");
    near(wide.x + wide.w / 2, (330 + 1334 - 220) / 2, 1, "在状态区和小地图之间居中");
    assert.equal(bossBarLayout(421.7, 750, true).narrow, true, "竖屏放到横幅下面");
});

/** 可改的假首领 */
function fakeBoss(): BossBarTarget & { hp: number; phase: number; enraged: boolean; invulnerable: boolean } {
    return { def: { name: "裂风狼王" }, hp: 1000, maxHp: 1000, phase: 0, enraged: false, invulnerable: false };
}

test("BossBar：active 为 null 时隐藏；显示名字；填充宽度跟血量；狂暴、无敌的状态字；每帧不新建节点", () => {
    withLaya(() => {
        destroyUiLayers();
        const src: { active: BossBarTarget | null } = { active: null };
        const bar = new BossBar(src, false);
        bar.update(0.016);
        assert.equal(bar.visible, false, "没有战斗：隐藏");
        const boss = fakeBoss();
        src.active = boss;
        bar.update(0.016);
        assert.equal(bar.visible, true);
        assert.equal(bar.fillScale, 1);
        const layer = (globalThis as any).Laya.stage.children.find((c: FakeSprite) => c.name === "ui_bossBar") as FakeSprite;
        assert.ok(layer, "在 bossBar 图层里");
        assert.equal(layer.zOrder, UI_Z.bossBar);
        const texts = () => allTexts(layer).map(t => t.text);
        assert.ok(texts().includes("裂风狼王"));
        boss.hp = 450;
        const before = spritesCreated;
        for (let i = 0; i < 10; i++) bar.update(0.016);
        assert.equal(spritesCreated, before, "update 不新建节点");
        near(bar.fillScale, 0.45, 1e-9);
        // 填充画的是整宽，靠 scaleX 缩：实际宽度 = 0.45 × 条宽
        const fill = layer.children[0].children.find(c => c.graphics.rects.length === 1 && c.scaleX !== 1)!;
        near(fill.graphics.rects[0].w * fill.scaleX, 0.45 * bar.rect.w, 1e-6);
        boss.enraged = true;
        bar.update(0.016);
        assert.ok(texts().includes("狂暴"));
        boss.invulnerable = true;
        bar.update(0.016);
        assert.ok(texts().includes("无敌"));
        assert.ok(!texts().includes("狂暴"));
        boss.hp = -10;
        bar.update(0.016);
        assert.equal(bar.fillScale, 0, "血量不足 0 按 0");
        src.active = null;
        bar.update(0.016);
        assert.equal(bar.visible, false, "战斗结束隐藏");
        // 刻度：2 条，在 60%、25%
        const ticks = layer.children[0].children.find(c => c.graphics.lines.length > 0)!;
        assert.deepEqual(ticks.graphics.lines.map(l => l.x0), phaseTickXs(bar.rect.w));
        assert.equal(ticks.graphics.lines.length, 2);
        bar.destroy();
        destroyUiLayers();
    });
});

// ───────── 假的 Laya（仿 panels.test.ts） ─────────

type Handler = { caller: unknown; fn: (e?: any) => void };
class FakeGraphics {
    rects: { x: number; y: number; w: number; h: number }[] = [];
    lines: { x0: number; y0: number; x1: number; y1: number }[] = [];
    clear() { this.rects.length = 0; this.lines.length = 0; }
    drawRect(x: number, y: number, w: number, h: number) { this.rects.push({ x, y, w, h }); }
    drawLine(x0: number, y0: number, x1: number, y1: number) { this.lines.push({ x0, y0, x1, y1 }); }
    drawCircle() { } drawPoly() { }
}
let spritesCreated = 0;
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; parent: FakeSprite | null = null;
    visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0; scaleX = 1; scaleY = 1;
    mouseEnabled = false; mouseThrough = false; destroyed = false; name = "";
    private h = new Map<string, Handler[]>();
    constructor() { spritesCreated++; }
    addChild(c: FakeSprite) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.children.push(c); c.parent = this; return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)!).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; for (const c of this.children) c.destroy(); }
}
class FakeText extends FakeSprite {
    static ELLIPSIS = "ellipsis"; static HIDDEN = "hidden";
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; align = ""; valign = ""; wordWrap = false; overflow = "";
    get textHeight() { return this.fontSize; }
    get textWidth() { return this.text.length * this.fontSize; }
}
function allTexts(s: FakeSprite): FakeText[] {
    const out: FakeText[] = [];
    const walk = (n: FakeSprite) => { if (n instanceof FakeText) out.push(n); n.children.forEach(walk); };
    walk(s);
    return out;
}

function withLaya<T>(fn: (stage: FakeSprite) => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750, mouseX: 0, mouseY: 0 });
    g.Laya = {
        Sprite: FakeSprite, Text: FakeText, stage,
        Event: { RESIZE: "resize", CLICK: "click", MOUSE_DOWN: "mousedown", MOUSE_UP: "mouseup" },
    };
    try { return fn(stage); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

// ───────── 当前建议行 ─────────

test("建议行：没有任务时只剩建议行（不画标题栏）；有任务时排在任务下面；点它调 onAdviceClick；折叠不收起建议行", () => {
    withLaya(stage => {
        const q = fakeQuests();
        const t = new QuestTracker(q.src, false);
        t.refresh(true);
        const root = stage.children.find(c => c.name === "questTracker")!;
        assert.equal(root.visible, false, "没有任务也没有建议：隐藏");
        t.setAdvice("去没去过的地方看看");
        assert.equal(root.visible, true, "只有建议也显示");
        const adv = allTexts(root).find(x => x.text === "去没去过的地方看看")!;
        assert.equal(adv.visible, true);
        assert.equal(adv.y, 2, "没有任务时建议行在最上面");
        const header = allTexts(root).find(x => x.text.startsWith("任务（"));
        assert.ok(!header || !header.visible, "不画标题栏");
        q.list.push(entry("a", 0));
        t.refresh();
        assert.ok(adv.y > TRACKER_TOAST_GAP + 30, "有任务时建议行排在任务下面");
        t.toggle();
        assert.equal(adv.visible, true, "折叠后建议行照常显示");
        let clicks = 0;
        t.onAdviceClick = () => { clicks++; };
        adv.event("click");
        assert.equal(clicks, 1);
        t.destroy();
    });
});
