/**
 * 手机按钮布局检查（任务 2.7a，计划修订 #91）：右上角新加的背包、角色按钮和现有按钮、小地图、左上状态区都不重叠，
 * 所有按钮都在屏幕内。用 ui/TouchControls 的 layoutTouchButtons（和运行时同一个函数）算位置。
 *
 * 屏幕尺寸：项目是 fixedheight 1334×750（发布配置 scaleMode），舞台高度恒为 750，所以
 *   375×667 竖屏 → 舞台 421.7×750；667×375 横屏 → 舞台 1334×750。
 * 另外按"物理像素直接当舞台"检查 375×667 竖屏（更窄，更严）。667×375 横屏按物理像素时屏幕只有 375 高，
 * 小地图（到 y = 210）和右下按钮组（顶到 y ≈ 213）之间没有空间，现有的喝药键（1.7）本来就压小地图（1.7 日志），
 * 右上新按钮也放不下；fixedheight 下不会出现这个尺寸，记为已知情况（docs/进度/2.7a.md），不在这里检查。
 * 重叠的标准：新按钮和任何按钮的命中圆（1.15r）之间至少 2 像素；已有按钮之间只要求命中圆不重叠
 * （去山顶和翻滚只差约 1 像素，是 1.2 / 1.7 的布局，不归本任务）。
 * bottomInset 0 和 54（DEBUG 面板占的高度：按钮 44 + 边距 10）都检查。
 */
import { test, assert } from "./run.ts";
import { ButtonPlace, layoutTouchButtons, topRightButtonsBottom } from "../../src/ui/TouchControls.ts";
import { PLAYER_BARS_BOTTOM } from "../../src/ui/PlayerBars.ts";

/** 小地图（ui/Minimap：边长 200，离右边、上边 10） */
const MINIMAP = 200, MINIMAP_MARGIN = 10;
/** 左上状态区：x 从 10 到 舞台宽 − 220（PlayerBars 的 MINIMAP_RESERVE），y 从 10 到 PLAYER_BARS_BOTTOM */
const BARS_RESERVE = 220, BARS_MARGIN = 10;
/** TouchControls.buttonAt 的命中半径是 1.15r：按命中圆检查，保证不误触 */
const HIT = 1.15;
/** 新按钮和其他按钮命中圆之间至少留的距离（像素） */
const MIN_GAP = 2;

interface Rect { x0: number; y0: number; x1: number; y1: number }

function circleRectGap(b: ButtonPlace, r: Rect, k = 1): number {
    const cx = Math.max(r.x0, Math.min(b.x, r.x1)), cy = Math.max(r.y0, Math.min(b.y, r.y1));
    return Math.hypot(b.x - cx, b.y - cy) - b.r * k;
}
function circleGap(a: ButtonPlace, b: ButtonPlace, k = 1): number {
    return Math.hypot(a.x - b.x, a.y - b.y) - (a.r + b.r) * k;
}

const SCREENS: [string, number, number][] = [
    ["375×667 竖屏（fixedheight 舞台 421.7×750）", 750 * 375 / 667, 750],
    ["667×375 横屏（fixedheight 舞台 1334×750）", 1334, 750],
    ["375×667 竖屏（物理像素当舞台）", 375, 667],
];
const INSETS = [0, 54];

function check(name: string, W: number, H: number, inset: number) {
    const places = layoutTouchButtons(W, H, inset);
    const minimap: Rect = { x0: W - MINIMAP_MARGIN - MINIMAP, y0: MINIMAP_MARGIN, x1: W - MINIMAP_MARGIN, y1: MINIMAP_MARGIN + MINIMAP };
    const bars: Rect = { x0: BARS_MARGIN, y0: BARS_MARGIN, x1: W - BARS_RESERVE, y1: PLAYER_BARS_BOTTOM };
    const tag = `${name} inset=${inset}`;
    for (const p of places) {
        assert.ok(p.x - p.r >= 0 && p.x + p.r <= W && p.y - p.r >= 0 && p.y + p.r <= H, `${tag}：${p.id} 超出屏幕`);
        assert.ok(circleRectGap(p, minimap) > 0, `${tag}：${p.id} 压到小地图`);
        assert.ok(circleRectGap(p, bars) > 0, `${tag}：${p.id} 压到状态区`);
        for (const q of places) {
            if (q === p) continue;
            const gap = circleGap(p, q, HIT);
            const need = p.group === "topRight" || q.group === "topRight" ? MIN_GAP : 0;
            assert.ok(gap >= need, `${tag}：${p.id} 和 ${q.id} 的命中范围重叠（间隔 ${gap.toFixed(1)} px）`);
        }
    }
}

test("右上按钮组：背包、角色两个按钮都在", () => {
    const ids = layoutTouchButtons(1334, 750).filter(p => p.group === "topRight").map(p => p.id).sort();
    assert.deepEqual(ids, ["bag", "character"]);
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
