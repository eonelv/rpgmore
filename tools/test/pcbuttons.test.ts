/**
 * 电脑主界面按钮（ui/PcButtons）：布局不重叠（仿 touchlayout.test.ts）、快捷键文字从键位表来、点按钮 = 按快捷键（InputMap.trigger）、
 * 点按钮不寻路不射箭（hitTest 进 blocked）、大地图盖住时隐藏。
 *
 * 屏幕：1334×750（发布配置）和较窄的电脑窗口 1000×750、800×750、640×750（电脑浏览器窗口变窄时 fixedheight 舞台变窄），
 * DEBUG 底部 0 / 54。要避开：小地图、任务栏（追踪 0/1/3 条、展开/折叠）、提示卡片区（同屏张数以内）、技能栏、
 * 左上状态区、左下 GM 面板入口（RenderDebugPanel：x 10~66，y 舞台高 − 54 ~ 舞台高 − 10）、操作提示和重大横幅（ui/TutorialLayout）。
 */
import { test, assert } from "./run.ts";
import { PC_BUTTONS, PC_TOP_ROW_BOTTOM, PcButtons, actionKeys, bigMapRect, keyDisplayName, keyLabel, pcButtonText, pcButtonsLayout } from "../../src/ui/PcButtons.ts";
import { questTrackerLayout } from "../../src/ui/QuestTracker.ts";
import { skillBarLayout } from "../../src/ui/SkillBarHud.ts";
import { hintLayout, majorLayout } from "../../src/ui/TutorialLayout.ts";
import { PLAYER_BARS_BOTTOM } from "../../src/ui/PlayerBars.ts";
import { MAX_TRACKED } from "../../src/data/Quests.ts";
import { INPUT_BINDINGS } from "../../src/data/Input.ts";

interface Rect { x0: number; y0: number; x1: number; y1: number }
const gap = (a: Rect, b: Rect) => Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);
const R = (p: { x: number; y: number; w: number; h: number }): Rect => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
const MIN_GAP = 2;
const SCREENS: [number, number][] = [[1334, 750], [1216, 750], [1000, 750], [832, 750], [831, 750], [800, 750], [640, 750], [480, 750]];
const INSETS = [0, 54];

test("1334×750 下的位置（字面量，回复里写的坐标）", () => {
    const p = Object.fromEntries(pcButtonsLayout(1334, 750, 0).map(b => [b.id, [b.x, b.y, b.w, b.h]]));
    assert.deepEqual(p.bag, [1124, 220, 45.5, 30]);
    assert.deepEqual(p.character, [1175.5, 220, 45.5, 30]);
    assert.deepEqual(p.map, [1227, 220, 45.5, 30]);
    assert.deepEqual(p.help, [1278.5, 220, 45.5, 30]);
    assert.deepEqual(p.element, [1138, 636, 56, 38]);
    assert.deepEqual(p.mount, [1202, 636, 56, 38]);
    assert.deepEqual(p.potion, [1266, 636, 56, 38]);
    assert.equal(PC_TOP_ROW_BOTTOM, 250);
});

for (const [W, H] of SCREENS) for (const inset of INSETS) {
    test(`${W}×${H} DEBUG 底部 ${inset}：按钮在屏幕内，互不重叠，不压小地图、任务栏、提示卡片、技能栏、状态区、GM 面板、操作提示、重大横幅`, () => {
        const tag = `${W}×${H} inset ${inset}`;
        const places = pcButtonsLayout(W, H, inset);
        assert.equal(places.length, PC_BUTTONS.length);
        const minimap: Rect = { x0: W - 210, y0: 10, x1: W - 10, y1: 210 };
        const bars: Rect = { x0: 10, y0: 10, x1: Math.min(317, W - 220), y1: PLAYER_BARS_BOTTOM };
        const gm: Rect = { x0: 10, y0: H - 54, x1: 66, y1: H - 10 };
        const skills = skillBarLayout(W, H, 3, false, inset).map(s => ({ x0: s.x - s.size / 2, y0: s.y - s.size / 2, x1: s.x + s.size / 2, y1: s.y + s.size / 2 }));
        const hint = R(hintLayout(W, H, false, inset)), major = R(majorLayout(W, H, false, inset));
        for (const p of places) {
            const B = R(p), t = `${tag}：${p.id}`;
            assert.ok(B.x0 >= 0 && B.y0 >= 0 && B.x1 <= W && B.y1 <= H - inset, `${t} 超出屏幕`);
            assert.ok(gap(B, minimap) >= MIN_GAP, `${t} 压到小地图`);
            assert.ok(gap(B, bars) >= MIN_GAP, `${t} 压到状态区`);
            assert.ok(gap(B, gm) >= MIN_GAP, `${t} 压到 GM 面板入口`);
            for (const s of skills) assert.ok(gap(B, s) >= MIN_GAP, `${t} 压到技能栏`);
            // 操作提示、重大横幅：不重叠即可（832~835 宽时操作提示的右边正好贴着元素按钮的左边，0~1 像素，不算压到）
            assert.ok(gap(B, hint) >= 0, `${t} 压到操作提示`);
            assert.ok(gap(B, major) >= 0, `${t} 压到重大横幅`);
            for (const q of places) if (q !== p) assert.ok(gap(B, R(q)) >= MIN_GAP, `${t} 和 ${q.id} 重叠`);
            for (const n of [0, 1, MAX_TRACKED]) for (const collapsed of [false, true]) {
                const tr = questTrackerLayout(W, H, false, inset, n, collapsed);
                assert.ok(gap(B, R(tr)) >= MIN_GAP, `${t} 压到任务栏（${n} 条${collapsed ? "折叠" : ""}）`);
                for (let k = 1; k <= tr.eventMax; k++) {
                    const C: Rect = { x0: tr.eventRight - tr.eventW, y0: tr.areaTop, x1: tr.eventRight, y1: tr.areaTop + k * 28 + (k - 1) * 6 };
                    assert.ok(gap(B, C) >= MIN_GAP, `${t} 压到提示卡片（${n} 条 ${k} 张）`);
                }
            }
        }
    });
}

test("上面一排在小地图正下方、和小地图同宽；下面一排宽屏在技能栏正上方对齐，窄屏在技能栏左边同一行", () => {
    for (const [W, H] of SCREENS) {
        const places = pcButtonsLayout(W, H, 0);
        const top = places.filter(p => p.group === "top");
        assert.deepEqual(top.map(p => p.id), ["bag", "character", "map", "help"]);
        assert.equal(top[0].x, W - 210);
        assert.equal(top[top.length - 1].x + top[top.length - 1].w, W - 10);
        const slots = skillBarLayout(W, H, 3, false, 0);
        const acts = places.filter(p => p.group === "action");
        assert.deepEqual(acts.map(p => p.id), ["element", "mount", "potion"]);
        if (W >= 832) acts.forEach((p, i) => assert.equal(p.x + p.w / 2, slots[i].x, `${W}：在技能格 ${i} 正上方`));
        else for (const p of acts) {
            assert.equal(p.y + p.h / 2, slots[0].y, `${W}：和技能栏同一行`);
            assert.ok(p.x + p.w < slots[0].x - slots[0].size / 2, `${W}：在技能栏左边`);
        }
    }
});

test("PC_HINT_W 和 ui/TutorialLayout 的 HINT_W_MAX 一致", async () => {
    const { HINT_W_MAX } = await import("../../src/ui/TutorialLayout.ts");
    const { PC_HINT_W } = await import("../../src/ui/PcButtons.ts");
    assert.equal(PC_HINT_W, HINT_W_MAX);
});

test("快捷键文字从键位表读：背包 I、角色 C、地图 M、元素 Q、坐骑 X、喝药 F；说明没有快捷键", () => {
    assert.equal(keyLabel("bag"), "I");
    assert.equal(keyLabel("character"), "C");
    assert.equal(keyLabel("map"), "M");
    assert.equal(keyLabel("element"), "Q");
    assert.equal(keyLabel("mount"), "X");
    assert.equal(keyLabel("potion"), "F");
    assert.deepEqual(actionKeys("dodge"), ["空格"]);
    assert.equal(keyDisplayName("NUMBER_2"), "2");
    const help = PC_BUTTONS.find(b => b.id === "help")!;
    assert.equal(help.action, null);
    assert.equal(pcButtonText(help, "说明"), "说明");
    assert.equal(pcButtonText(PC_BUTTONS[0], "背包"), "背包 I");
    for (const b of PC_BUTTONS) if (b.action) assert.ok(INPUT_BINDINGS.keys.some(k => k.action === b.action), `${b.id} 有键`);
});

test("大地图打开时被盖住的按钮隐藏、不响应", () => {
    const big = bigMapRect(1334, 750);
    assert.deepEqual(big, { x: 332, y: 40, w: 670, h: 670 });
});

// ───────── 显示：点按钮 = trigger(action)；hitTest；setName；大地图 ─────────

class FakeG { clear() { } drawRect() { } }
class FakeSp {
    graphics = new FakeG(); children: FakeSp[] = []; visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0;
    mouseEnabled = false; name = ""; destroyed = false;
    private h = new Map<string, ((e?: any) => void)[]>();
    addChild(c: FakeSp) { this.children.push(c); return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; } size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)).push(fn.bind(caller)); }
    offAllCaller() { this.h.clear(); } event(t: string, e?: any) { for (const f of this.h.get(t) || []) f(e); } destroy() { this.destroyed = true; }
}
class FakeTx extends FakeSp { text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; align = ""; valign = ""; }

function withLaya<T>(fn: (stage: FakeSp & { width: number; height: number }) => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSp(), { width: 1334, height: 750 });
    g.Laya = { Sprite: FakeSp, Text: FakeTx, stage, Event: { RESIZE: "resize", CLICK: "click" } };
    try { return fn(stage); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("PcButtons：点按钮调 trigger(动作)（和按快捷键同一条路）；说明调 onHelp；hitTest 覆盖按钮；setName 改文字", () => {
    withLaya(stage => {
        const fired: string[] = [];
        const pb = new PcButtons(a => fired.push(a), 0);
        let help = 0;
        pb.onHelp = () => { help++; };
        const root = stage.children.find(c => c.name === "pcButtons")!;
        const views = root.children;
        assert.equal(views.length, PC_BUTTONS.length);
        views.forEach(v => v.event("click", { stopPropagation() { } }));
        assert.deepEqual(fired, ["bag", "character", "map", "element", "mount", "potion"]);
        assert.equal(help, 1);
        assert.equal(pb.hitTest(1130, 230), true, "背包按钮上");
        assert.equal(pb.hitTest(1150, 650), true, "元素按钮上");
        assert.equal(pb.hitTest(600, 400), false, "画面中间");
        pb.setName("element", "风元素");
        const elText = views[4].children[0] as FakeTx;
        assert.equal(elText.text, "风元素");
        assert.equal((views[4].children[1] as FakeTx).text, "Q", "下面一行是快捷键");
        assert.equal((views[0].children[0] as FakeTx).text, "背包 I");
        pb.destroy();
    });
});

test("PcButtons：大地图打开时盖住的按钮隐藏、hitTest 为 false、点了也不触发", () => {
    withLaya(stage => {
        stage.width = 800;
        const fired: string[] = [];
        const pb = new PcButtons(a => fired.push(a), 0);
        const views = stage.children.find(c => c.name === "pcButtons")!.children;
        const big = bigMapRect(800, 750);
        const covered = pcButtonsLayout(800, 750, 0).filter(p => p.x < big.x + big.w && big.x < p.x + p.w && p.y < big.y + big.h && big.y < p.y + p.h);
        assert.ok(covered.length > 0, "800 宽时上面一排在大地图范围里");
        pb.setBigMap(true);
        const i = PC_BUTTONS.findIndex(b => b.id === covered[0].id);
        assert.equal(views[i].visible, false);
        assert.equal(pb.hitTest(covered[0].x + 2, covered[0].y + 2), false);
        views[i].event("click");
        assert.deepEqual(fired, []);
        pb.setBigMap(false);
        assert.equal(views[i].visible, true);
        pb.destroy();
    });
});
