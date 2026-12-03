/**
 * 手机按钮布局检查（任务 2.7a，计划修订 #91）：右上角新加的背包、角色按钮和现有按钮、小地图、左上状态区都不重叠，
 * 所有按钮都在屏幕内。用 ui/TouchControls 的 layoutTouchButtons（和运行时同一个函数）算位置。
 *
 * 屏幕尺寸：项目是 fixedheight 1334×750（发布配置 scaleMode），舞台高度恒为 750。手机只支持横屏（右下按钮改成攻击键外一圈、
 * 和背包键一样大以后竖屏放不下），所以只查横屏的几种宽度；竖屏和"物理像素当舞台"不再检查。
 * 重叠的标准：任何两个按钮的命中圆（1.15r）之间至少 MIN_GAP 像素。
 * bottomInset 0 和 54（DEBUG 面板占的高度：按钮 44 + 边距 10）都检查。
 * 右下组除攻击键外都要在摇杆区（左 45%）之外。
 */
import { test, assert, near } from "./run.ts";
import { ButtonPlace, layoutTouchButtons, topRightButtonsBottom } from "../../src/ui/TouchControls.ts";
import { statusRect } from "../../src/ui/HudLayout.ts";

/** 小地图（ui/Minimap：边长 200，离右边、上边 10） */
const MINIMAP = 200, MINIMAP_MARGIN = 10;
/** 左上状态区：ui/HudLayout 的 statusRect（手机，按舞台宽缩放） */
/** TouchControls.buttonAt 的命中半径是 1.15r：按命中圆检查，保证不误触 */
const HIT = 1.15;
/** 新按钮和其他按钮命中圆之间至少留的距离（像素） */
const MIN_GAP = 4;

interface Rect { x0: number; y0: number; x1: number; y1: number }

function circleRectGap(b: ButtonPlace, r: Rect, k = 1): number {
    const cx = Math.max(r.x0, Math.min(b.x, r.x1)), cy = Math.max(r.y0, Math.min(b.y, r.y1));
    return Math.hypot(b.x - cx, b.y - cy) - b.r * k;
}
function circleGap(a: ButtonPlace, b: ButtonPlace, k = 1): number {
    return Math.hypot(a.x - b.x, a.y - b.y) - (a.r + b.r) * k;
}

/** 手机只按横屏检查（竖屏放不下右下的按钮，不支持）：16:9、19.5:9、截图里的 1649 宽 */
const SCREENS: [string, number, number][] = [
    ["667×375 横屏（fixedheight 舞台 1334×750）", 1334, 750],
    ["2340×1080 横屏（舞台 1625×750）", 750 * 2340 / 1080, 750],
    ["截图里的横屏（舞台 1649×750）", 1649, 750],
];
const INSETS = [0, 54];

const SKILL_IDS = ["skill1", "skill2", "skill3"];

function check(name: string, W: number, H: number, inset: number) {
    const places = layoutTouchButtons(W, H, inset);
    const minimap: Rect = { x0: W - MINIMAP_MARGIN - MINIMAP, y0: MINIMAP_MARGIN, x1: W - MINIMAP_MARGIN, y1: MINIMAP_MARGIN + MINIMAP };
    const sr = statusRect(W, true);
    const bars: Rect = { x0: sr.x, y0: sr.y, x1: sr.x + sr.w, y1: sr.y + sr.h };
    const tag = `${name} inset=${inset}`;
    for (const p of places) {
        assert.ok(p.x - p.r >= 0 && p.x + p.r <= W && p.y - p.r >= 0 && p.y + p.r <= H, `${tag}：${p.id} 超出屏幕`);
        assert.ok(circleRectGap(p, minimap) > 0, `${tag}：${p.id} 压到小地图`);
        assert.ok(circleRectGap(p, bars) > 0, `${tag}：${p.id} 压到状态区`);
        if (p.group === "attack" && p.id !== "attack") assert.ok(p.x - p.r * HIT > W * 0.45, `${tag}：${p.id} 在摇杆区`);
        for (const q of places) {
            if (q === p) continue;
            const gap = circleGap(p, q, HIT);
            assert.ok(gap >= MIN_GAP, `${tag}：${p.id} 和 ${q.id} 的命中范围重叠（间隔 ${gap.toFixed(1)} px）`);
        }
    }
}

test("右上按钮组：背包和灵视（5.17；角色面板改成点头像打开）", () => {
    const ids = layoutTouchButtons(1334, 750).filter(p => p.group === "topRight").map(p => p.id).sort();
    assert.deepEqual(ids, ["bag", "spirit"]);
});

for (const [name, W, H] of SCREENS) {
    for (const inset of INSETS) {
        test(`${name}，DEBUG 底部 ${inset}px：全部按钮不重叠、不压小地图和状态区、都在屏幕内`, () => check(name, W, H, inset));
    }
}

test("右上按钮在小地图正下方、右对齐；在摇杆区（左 45%）之外", () => {
    for (const [, W, H] of SCREENS) {
        for (const p of layoutTouchButtons(W, H).filter(b => b.group === "topRight")) {
            assert.ok(p.y - p.r > MINIMAP_MARGIN + MINIMAP, "在小地图下边之下");
            assert.ok(p.x - p.r >= W - MINIMAP_MARGIN - MINIMAP, "不超出小地图左边");
            assert.ok(p.x - p.r * HIT > W * 0.45, "不在摇杆区");
        }
    }
});

test("topRightButtonsBottom：返回右上按钮的下边缘，提示卡片排在它下面", () => {
    const W = 1334, H = 750;
    const bottom = Math.max(...layoutTouchButtons(W, H).filter(p => p.group === "topRight").map(p => p.y + p.r));
    assert.equal(topRightButtonsBottom(W, H), bottom);
    assert.ok(bottom > MINIMAP_MARGIN + MINIMAP);
});

// ───────── 2.7b：TouchControls 的 suspended 和面板按钮切换（计划修订 #92 ⑥ ⑦） ─────────

class FakeG { clear() { } drawCircle() { } }
class FakeSp {
    graphics = new FakeG(); alpha = 1; x = 0; y = 0; zOrder = 0; mouseEnabled = false;
    addChild(c: unknown) { return c; } pos(x: number, y: number) { this.x = x; this.y = y; } destroy() { }
}
class FakeTx extends FakeSp { text = ""; color = ""; stroke = 0; strokeColor = ""; align = ""; valign = ""; fontSize = 0; size() { } }

/** 假的 Laya：舞台 1334×750，能发触摸按下、移动、抬起 */
async function withTouch(fn: (ctx: { tc: any; down: (id: number, x: number, y: number) => void; move: (id: number, x: number, y: number) => void; up: (id: number) => void; at: (id: string) => ButtonPlace }) => void) {
    const { TouchControls } = await import("../../src/ui/TouchControls.ts");
    const g = globalThis as any, old = g.Laya;
    const h = new Map<string, ((e: any) => void)[]>();
    g.Laya = {
        Sprite: FakeSp, Text: FakeTx,
        Event: { RESIZE: "resize", MOUSE_DOWN: "down", MOUSE_MOVE: "move", MOUSE_UP: "up" },
        stage: {
            width: 1334, height: 750, addChild() { },
            on(t: string, caller: any, fn: (e: any) => void) { (h.get(t) || h.set(t, []).get(t)).push(fn.bind(caller)); },
            offAllCaller() { h.clear(); },
        },
    };
    try {
        const tc = new TouchControls(() => false, 0);
        const send = (t: string, id: number, x = 0, y = 0) => { for (const f of h.get(t) || []) f({ touchId: id, touchPos: { x, y } }); };
        const places = layoutTouchButtons(1334, 750, 0);
        fn({
            tc, down: (id, x, y) => send("down", id, x, y), move: (id, x, y) => send("move", id, x, y), up: id => send("up", id),
            at: id => places.find(p => p.id === id),
        });
        tc.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("TouchControls.suspended：松开所有手指（摇杆回位、按钮弹起），之后新的触摸不处理", async () => {
    await withTouch(({ tc, down, move, up, at }) => {
        const pressed: string[] = [];
        tc.onPress = (id: string) => pressed.push(id);
        const atk = at("attack");
        down(1, atk.x, atk.y);
        down(2, 100, 600);
        move(2, 160, 600);
        assert.equal(tc.held("attack"), true);
        assert.ok(tc.moveX > 0);
        tc.suspended = true;
        assert.equal(tc.held("attack"), false, "按钮弹起");
        assert.deepEqual([tc.moveX, tc.moveZ], [0, 0], "摇杆回位");
        move(2, 200, 600);
        assert.equal(tc.moveX, 0, "旧手指的移动不再生效");
        down(3, atk.x, atk.y);
        assert.equal(tc.held("attack"), false);
        assert.deepEqual(pressed, ["attack"], "suspended 时攻击键不触发");
        up(1); up(2); up(3);
        tc.suspended = false;
        down(4, atk.x, atk.y);
        assert.equal(tc.held("attack"), true, "恢复后照常");
    });
});

test("TouchControls：面板开着时再点背包按钮照常触发（切换面板）；点在面板本体上不算", async () => {
    await withTouch(({ tc, down, at }) => {
        const pressed: string[] = [];
        tc.onPress = (id: string) => pressed.push(id);
        let onPanel = false;
        tc.panelHit = () => onPanel;
        tc.suspended = true;
        const bag = at("bag"), dodge = at("dodge");
        down(1, bag.x, bag.y);
        down(3, dodge.x, dodge.y);
        assert.deepEqual(pressed, ["bag"], "只有开关面板的按钮");
        assert.equal(tc.held("bag"), false, "不记成按住");
        onPanel = true;
        down(4, bag.x, bag.y);
        assert.deepEqual(pressed, ["bag"], "被面板盖住时点的是面板");
    });
});

test("TouchControls：点背包按钮打开面板（回调里 suspended）后，这根手指不再记成按住", async () => {
    await withTouch(({ tc, down, at }) => {
        tc.onPress = (id: string) => { if (id === "bag") tc.suspended = true; };
        const bag = at("bag");
        down(1, bag.x, bag.y);
        assert.equal(tc.held("bag"), false);
        assert.equal(tc.suspended, true);
    });
});

// ───────── 4.7：坐骑键（去掉 DEBUG 的去山顶、去远方触屏键） ─────────

test("坐骑键：在右下组、接 mount 动作；DEBUG 的去山顶、去远方不再有触屏键（G / H 键还在）", async () => {
    const { TOUCH_BUTTONS, INPUT_BINDINGS } = await import("../../src/data/Input.ts");
    const m = TOUCH_BUTTONS.find(b => b.id === "mount");
    assert.ok(m, "有坐骑键");
    assert.equal(m.action, "mount");
    assert.equal(INPUT_BINDINGS.touch.filter(b => b.action === "debugFar" || b.action === "debugPeak").length, 0);
    assert.ok(INPUT_BINDINGS.keys.some(k => k.action === "debugFar"));
    assert.ok(INPUT_BINDINGS.keys.some(k => k.action === "debugPeak"));
    for (const [, W, H] of SCREENS) {
        const p = layoutTouchButtons(W, H).find(b => b.id === "mount");
        assert.equal(p.group, "attack");
        assert.ok(p.x - p.r * HIT > W * 0.45, "不在摇杆区");
    }
});

// ───────── 3.5：技能键 ─────────

test("技能键：技1~技3 都在右下组，在摇杆区（左 45%）之外，三种屏幕下和其他按钮至少隔 2 像素", () => {
    for (const [, W, H] of SCREENS) {
        for (const inset of INSETS) {
            const places = layoutTouchButtons(W, H, inset);
            const skills = places.filter(p => SKILL_IDS.indexOf(p.id) >= 0);
            assert.deepEqual(skills.map(p => p.id), SKILL_IDS);
            for (const p of skills) {
                assert.equal(p.group, "attack");
                assert.ok(p.x - p.r * HIT > W * 0.45, `${p.id} 不在摇杆区`);
                for (const q of places) if (q !== p) assert.ok(circleGap(p, q, HIT) >= MIN_GAP, `${p.id} 和 ${q.id}`);
            }
        }
    }
});

// ───────── 横屏布局：攻击键外一圈、底排、和背包键一样大；摇杆透明度 ─────────

test("右下组：翻滚、技1~技3、药在攻击键外一圈（离攻击键中心一样远、角度等距）；坐骑、砍树、元素在底排；都和背包键一样大", () => {
    for (const [, W, H] of SCREENS) {
        const places = layoutTouchButtons(W, H);
        const at = (id: string) => places.find(p => p.id === id);
        const atk = at("attack"), bag = at("bag");
        const ring = ["dodge", "skill1", "skill2", "skill3", "potion"].map(at);
        const d = ring.map(p => Math.hypot(p.x - atk.x, p.y - atk.y));
        for (const x of d) near(x, d[0], 0.5);
        const ang = ring.map(p => Math.atan2(atk.y - p.y, p.x - atk.x) * 180 / Math.PI).map(a => (a + 360) % 360);
        for (let i = 1; i < ang.length; i++) near(ang[i - 1] - ang[i], ang[0] - ang[1], 0.6, "等距");
        const row = ["mount", "chop", "element"].map(at);
        for (const p of row) near(p.y, row[0].y, 1e-9);
        assert.ok(row[0].x < row[1].x && row[1].x < row[2].x, "从左到右：坐骑、砍树、元素");
        for (const p of [...ring, ...row]) near(p.r, bag.r, 1e-9);
    }
});

test("攻击键离右边、下边 1.75R；不随 DEBUG 底部面板上移（GM 键在左下角）", () => {
    const [a0] = layoutTouchButtons(1334, 750, 0).filter(p => p.id === "attack");
    const [a1] = layoutTouchButtons(1334, 750, 54).filter(p => p.id === "attack");
    assert.deepEqual([a0.x, a0.y, a0.r], [1334 - 131.25, 750 - 131.25, 75]);
    assert.deepEqual([a1.x, a1.y], [a0.x, a0.y]);
});

test("摇杆静止位置：底座在屏幕内、在左 45% 里，不压 GM 键（左下 10, 696 起 64×44）和状态区", async () => {
    const { stickRest } = await import("../../src/ui/TouchControls.ts");
    for (const [, W, H] of SCREENS) {
        const s = stickRest(W, H);
        assert.ok(s.x - s.r > 0 && s.y + s.r < H && s.x + s.r < W * 0.45);
        assert.ok(s.y + s.r < H - 54, "GM 键上面");
        assert.ok(s.y - s.r > statusRect(W, true).h, "状态区下面");
    }
});

test("stickAlpha：按下 0.1 秒到 1；松手 2 秒内保持，之后 0.5 秒匀速降回 0.4", async () => {
    const { stickAlpha, STICK_ALPHA: A } = await import("../../src/ui/TouchControls.ts");
    let a: number = A.IDLE;
    a = stickAlpha(a, true, 0, 0.05);
    near(a, 0.7, 1e-9);
    a = stickAlpha(a, true, 0, 0.05);
    near(a, 1, 1e-9);
    a = stickAlpha(a, true, 0, 1);
    assert.equal(a, 1, "不超过 1");
    assert.equal(stickAlpha(1, false, 1.9, 0.1), 1, "松手 2 秒内不变");
    near(stickAlpha(1, false, 2, 0.25), 0.7, 1e-9);
    assert.equal(stickAlpha(0.5, false, 3, 1), A.IDLE, "不低于 0.4");
});

test("TouchControls.update：按住摇杆变不透明，松手过 2.5 秒回到半透明", async () => {
    await withTouch(({ tc, down, up }) => {
        assert.equal(tc.stickOpacity, 0.4);
        down(1, 200, 500);
        for (let i = 0; i < 10; i++) tc.update(1 / 60);
        assert.equal(tc.stickOpacity, 1);
        up(1);
        for (let i = 0; i < 60; i++) tc.update(1 / 60);
        assert.equal(tc.stickOpacity, 1, "1 秒后还不透明");
        for (let i = 0; i < 90; i++) tc.update(1 / 60);
        assert.equal(tc.stickOpacity, 0.4);
    });
});
