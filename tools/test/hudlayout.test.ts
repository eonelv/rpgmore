/**
 * 主界面布局（ui/HudLayout、ui/HudData，FGUI MainHudUI 按这些摆）：电脑的菜单列、技能盘和小地图、任务栏、提示卡片、状态区、
 * 操作提示、重大横幅、GM 面板入口不重叠；状态区窄屏缩放；快捷键文字从键位表来；圆形小地图的贴边。
 *
 * 屏幕：1334×750（发布配置）和较窄的电脑窗口 1000×750、800×750、640×750、480×750（电脑浏览器窗口变窄时 fixedheight 舞台变窄），
 * DEBUG 底部 0 / 54。GM 面板入口（RenderDebugPanel）：x 10~66，y 舞台高 − 54 ~ 舞台高 − 10。
 */
import { test, assert, near } from "./run.ts";
import {
    HudRect, MINIMAP_SIZE, PC_MENU_IDS, PC_TRACKER_TOP, STATUS_BOTTOM, STATUS_W, minimapRect, pcMenuLayout, pcWheelLayout, pcWheelScale,
    closeMapRect, placeRect, portraitRect, rectsOverlap, ringRect, statusLayout, statusRect, weatherRect,
} from "../../src/ui/HudLayout.ts";
import { onlineText } from "../../src/ui/Hud.ts";
import { HUD_ELEMENTS, WHEEL_ACTIONS, actionKeys, bigMapRect, hpFraction, keyDisplayName, keyLabel } from "../../src/ui/HudData.ts";
import { questTrackerLayout } from "../../src/ui/QuestTracker.ts";
import { hintLayout, majorLayout } from "../../src/ui/TutorialLayout.ts";
import { markerPlaceRound, MarkerPlace } from "../../src/ui/Minimap.ts";
import { layoutTouchButtons } from "../../src/ui/TouchControls.ts";
import { MAX_TRACKED } from "../../src/data/Quests.ts";
import { INPUT_BINDINGS } from "../../src/data/Input.ts";

interface Rect { x0: number; y0: number; x1: number; y1: number }
const gap = (a: Rect, b: Rect) => Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);
const R = (p: HudRect): Rect => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
const C = (c: { x: number; y: number; r: number }): Rect => ({ x0: c.x - c.r, y0: c.y - c.r, x1: c.x + c.r, y1: c.y + c.r });
const MIN_GAP = 2;
const SCREENS: [number, number][] = [[1334, 750], [1216, 750], [1000, 750], [800, 750], [640, 750], [480, 750]];
const INSETS = [0, 54];

test("1334×750 下的位置（字面量）", () => {
    const menu = Object.fromEntries(pcMenuLayout(1334).map(b => [b.id, [b.x, b.y, b.w, b.h]]));
    assert.deepEqual(menu.bag, [1042, 26, 52, 52]);
    assert.deepEqual(menu.help, [1042, 80, 52, 52]);
    assert.deepEqual(PC_MENU_IDS, ["bag", "help"]);
    const wheel = Object.fromEntries(pcWheelLayout(1334, 750).map(c => [c.id, [c.x, c.y, c.r]]));
    // 技能盘和手机右下同一张表（data/Input 的 TOUCH_BUTTONS），单位是攻击键半径 48；攻击键离右边、下边 1.75 × 48 = 84
    assert.deepEqual(wheel.attack, [1250, 666, 48]);
    // 5.17 加大招键（技能圈左边）；灵视在右上组，电脑技能盘没有它
    assert.deepEqual(Object.keys(wheel), ["attack", "dodge", "skill1", "skill2", "skill3", "potion", "mount", "chop", "element", "ultimate"]);
    assert.deepEqual(minimapRect(1334), { x: 1124, y: 10, w: MINIMAP_SIZE, h: MINIMAP_SIZE });
    assert.deepEqual(ringRect(1334), { x: 1118, y: 4, w: 212, h: 212 });
    assert.equal(PC_TRACKER_TOP, 266);
    assert.equal(STATUS_BOTTOM, 150);
});

test("状态区：宽够时 1 倍；窄屏先缩小（最小 0.5）再缩短条，不压小地图（手机）或菜单列（电脑）", () => {
    assert.deepEqual(statusLayout(1334, false), { scale: 1, barW: 272, compW: STATUS_W, w: STATUS_W, h: 150 });
    for (const W of [1334, 1000, 800, 640, 480, 421.7, 375, 346.2]) for (const touch of [false, true]) {
        if (!touch && W < 480) {
            continue;   // 电脑窗口最窄按 480 算
        }
        const s = statusRect(W, touch);
        const right = touch ? minimapRect(W).x : pcMenuLayout(W)[0].x;
        assert.ok(s.x + s.w <= right - 4, `${W} ${touch ? "手机" : "电脑"}：状态区右边 ${s.x + s.w} 压到 ${right}`);
        assert.ok(s.h <= STATUS_BOTTOM);
        const l = statusLayout(W, touch);
        assert.ok(l.scale >= 0.5 && l.scale <= 1 && l.barW >= 60);
    }
});

for (const [W, H] of SCREENS) for (const inset of INSETS) {
    test(`${W}×${H} DEBUG 底部 ${inset}：电脑菜单列、技能盘在屏幕内，互不重叠，不压小地图、任务栏、提示卡片、状态区、GM 面板、操作提示、重大横幅`, () => {
        const tag = `${W}×${H} inset ${inset}`;
        const ring = R(ringRect(W));
        const bars = R(statusRect(W, false));
        const gm: Rect = { x0: 10, y0: H - 54, x1: 66, y1: H - 10 };
        const hint = R(hintLayout(W, H, false, inset));
        const major = R(majorLayout(W, H, false, inset));
        const items: { id: string; r: Rect; round: boolean; c?: { x: number; y: number; r: number } }[] = [
            ...pcMenuLayout(W).map(b => ({ id: b.id, r: R(b), round: false })),
            ...pcWheelLayout(W, H, inset).map(c => ({ id: c.id, r: C(c), round: true, c })),
        ];
        for (const it of items) {
            const B = it.r, t = `${tag}：${it.id}`;
            assert.ok(B.x0 >= 0 && B.y0 >= 0 && B.x1 <= W && B.y1 <= H, `${t} 超出屏幕`);
            assert.ok(gap(B, ring) >= MIN_GAP, `${t} 压到小地图`);
            assert.ok(gap(B, bars) >= MIN_GAP, `${t} 压到状态区`);
            assert.ok(gap(B, gm) >= MIN_GAP, `${t} 压到 GM 面板入口`);
            assert.ok(gap(B, hint) >= 0, `${t} 压到操作提示`);
            assert.ok(gap(B, major) >= 0, `${t} 压到重大横幅`);
            for (const o of items) {
                if (o === it) {
                    continue;
                }
                if (it.c && o.c) {
                    assert.ok(Math.hypot(it.c.x - o.c.x, it.c.y - o.c.y) >= it.c.r + o.c.r, `${t} 和 ${o.id} 重叠`);
                } else {
                    assert.ok(gap(B, o.r) >= MIN_GAP, `${t} 和 ${o.id} 重叠`);
                }
            }
            for (const n of [0, 1, MAX_TRACKED]) for (const collapsed of [false, true]) {
                const tr = questTrackerLayout(W, H, false, inset, n, collapsed);
                assert.ok(gap(B, R(tr)) >= MIN_GAP, `${t} 压到任务栏（${n} 条${collapsed ? "折叠" : ""}）`);
                for (let k = 1; k <= tr.eventMax; k++) {
                    const card: Rect = { x0: tr.eventRight - tr.eventW, y0: tr.areaTop, x1: tr.eventRight, y1: tr.areaTop + k * 28 + (k - 1) * 6 };
                    assert.ok(gap(B, card) >= MIN_GAP, `${t} 压到提示卡片（${n} 条 ${k} 张）`);
                }
            }
        }
    });
}

test("地名牌、天气：电脑在金环下面；手机地名牌叠在小地图下部，不压右上按钮", () => {
    for (const W of [1334, 800, 421.7]) {
        const pl = placeRect(W, false), ring = ringRect(W), we = weatherRect(W);
        assert.ok(pl.y + pl.h <= we.y + 2, `${W}：地名牌在天气上面`);
        assert.ok(we.y + we.h <= PC_TRACKER_TOP, `${W}：天气在任务栏上面`);
        near(pl.x + pl.w / 2, ring.x + ring.w / 2, 1e-9);
        const tp = R(placeRect(W, true));
        for (const b of layoutTouchButtons(W, 750)) {
            if (b.group !== "topRight") {
                continue;
            }
            assert.ok(gap(tp, C({ x: b.x, y: b.y, r: b.r * 1.15 })) >= 0, `${W}：手机地名牌压到 ${b.id}`);
        }
    }
});

test("手机天气：在 FPS 那行（y 2 起、字号 12）下面，不压小地图圆环；横屏任务栏放在小地图左边时排在天气下面", () => {
    for (const W of [1334, 1656, 421.7]) {
        const we = weatherRect(W, true), ring = ringRect(W);
        assert.ok(we.y >= 16, `${W}：天气在 FPS 那行下面`);
        // 金环是圆（半径 ring.w / 2）：天气框右下角在圆外
        const cx = ring.x + ring.w / 2, cy = ring.y + ring.h / 2;
        assert.ok(Math.hypot(cx - (we.x + we.w), cy - (we.y + we.h)) > ring.w / 2, `${W}：天气压到金环`);
        const tr = questTrackerLayout(W, 750, true, 0, 3, false);
        if (tr.mode === "side") {
            assert.ok(tr.y >= we.y + we.h, `${W}：任务栏压到天气`);
        }
    }
});

test("窄窗口技能盘缩小：800 宽以上 1 倍，最小 0.6", () => {
    assert.equal(pcWheelScale(1334), 1);
    assert.equal(pcWheelScale(800), 1);
    assert.equal(pcWheelScale(640), 0.8);
    assert.equal(pcWheelScale(300), 0.6);
});

test("快捷键文字从键位表读：地图 M、背包 I、角色 C、元素 Q、坐骑 X、喝药 F、攻击 J", () => {
    assert.equal(keyLabel("map"), "M");
    assert.equal(keyLabel("bag"), "I");
    assert.equal(keyLabel("character"), "C");
    assert.equal(keyLabel("element"), "Q");
    assert.equal(keyLabel("mount"), "X");
    assert.equal(keyLabel("potion"), "F");
    assert.equal(keyLabel("attack"), "J");
    assert.deepEqual(actionKeys("dodge"), ["空格"]);
    assert.equal(keyDisplayName("NUMBER_2"), "2");
    for (const id of Object.keys(WHEEL_ACTIONS)) {
        assert.ok(INPUT_BINDINGS.keys.some(k => k.action === WHEEL_ACTIONS[id]), `${id} 的动作有键`);
    }
    assert.deepEqual(HUD_ELEMENTS, ["wind", "fire", "ice"]);
});

test("大地图矩形；大地图盖住时主界面要藏起来的部分", () => {
    const big = bigMapRect(1334, 750);
    assert.deepEqual(big, { x: 332, y: 40, w: 670, h: 670 });
    assert.equal(rectsOverlap(ringRect(1334), big), false, "1334 宽时金环不被盖住（照样藏起来：大地图开着时小地图不显示）");
    assert.equal(rectsOverlap(statusRect(1334, false), big), true, "状态区右边被大地图盖住，打开时整块藏起来");
});

test("生命条比例：死了为 0，限制在 0~1", () => {
    assert.equal(hpFraction(50, 200, false), 0.25);
    assert.equal(hpFraction(50, 200, true), 0);
    assert.equal(hpFraction(300, 200, false), 1);
    assert.equal(hpFraction(10, 0, false), 0);
});

test("圆形小地图的贴边：圆里原样，圆外沿方向贴到圆上", () => {
    const m: MarkerPlace = { x: 0, y: 0, edge: false };
    const S = 200, M = 10;   // 圆半径 90
    assert.deepEqual({ ...markerPlaceRound(30, -40, S, M, m) }, { x: 130, y: 60, edge: false });
    assert.deepEqual({ ...markerPlaceRound(1000, 0, S, M, m) }, { x: 190, y: 100, edge: true });
    markerPlaceRound(400, -400, S, M, m);
    assert.equal(m.edge, true);
    near(Math.hypot(m.x - 100, m.y - 100), 90, 1e-9, "东北角贴在圆上（方框时在角上）");
});

test("在线时长：不满 1 小时 m:ss，满 1 小时 h:mm:ss，负数和小数取整", () => {
    assert.equal(onlineText(0), "在线 0:00");
    assert.equal(onlineText(65.9), "在线 1:05");
    assert.equal(onlineText(3599), "在线 59:59");
    assert.equal(onlineText(3600), "在线 1:00:00");
    assert.equal(onlineText(3600 * 12 + 61), "在线 12:01:01");
    assert.equal(onlineText(-5), "在线 0:00");
});

test("手机：大地图打开时地名牌（收起地图）在大地图下面、屏幕内；头像矩形跟着状态区缩放", () => {
    for (const W of [1334, 1649]) {
        const big = bigMapRect(W, 750), c = closeMapRect(W, 750);
        assert.ok(c.y >= big.y + big.h && c.y + c.h <= 750, `${W}：在大地图下面、屏幕内`);
        near(c.x + c.w / 2, W / 2, 1e-9);
        const p = portraitRect(W, true), s = statusLayout(W, true);
        assert.deepEqual([p.x, p.y, p.w], [12 * s.scale, 10 * s.scale, 96 * s.scale]);
    }
});
