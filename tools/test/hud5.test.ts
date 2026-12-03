/**
 * 任务 5.17（HUD 和手机按钮）的检查：
 * - 大招键（能量遮罩、满了发光、槽没开上锁）、灵视键（获得后出现）的纯逻辑：ui/HudData
 * - 灵息圈、滑翔攀爬操作提示：ui/HudLoco（显隐、颜色、位置、提示种类、提示条不压引导提示和按钮）
 * - 首领血条兼容镜像和空中首领：ui/BossBar 的状态键、状态字、颜色
 * - 按钮显隐：TouchControls.shown（藏起来的按不到，按着时藏起来立即松开）、HudModel.setWheelHidden（电脑上点不到）
 * - 新按钮的位置：data/Input 还没有大招、灵视的表项（规划者接线时加，见 docs/进度/5.17.md 集成说明），
 *   先用集成说明里的同一组数值（PROPOSED_*）按 touchlayout.test.ts 的规则检查；表里已经有了就检查表里的
 * 设计数值用字面量：灵息圈 25% 变红、淡出 0.4 秒、滑翔离地 6 米、蹬墙 25 灵息、大招槽 10 级。
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, assert, near } from "./run.ts";
import {
    HudSpiritView, HudUltimateView, UltButtonState, WHEEL_ACTIONS, WHEEL_ICONS, iconIsPath, keyLabel, skillIconKey, ultButtonState,
    ultimateIconKey, wheelVisible,
} from "../../src/ui/HudData.ts";
import {
    LOCO_HINT, LOCO_HINT_H, LOCO_HINT_W_MIN, STAMINA_RING_SIZE, StaminaRingFade, locoHintKind, locoHintRect, staminaRingFraction, staminaRingLow, staminaRingPos,
    staminaRingWanted,
} from "../../src/ui/HudLoco.ts";
import { bossFillColor, bossStateText, bossStatusColor, bossStatusKey, bossStatusText, BossBarTarget } from "../../src/ui/BossBar.ts";
import { ButtonPlace, layoutTouchButtons, stickRest } from "../../src/ui/TouchControls.ts";
import { HudCircle, minimapRect, pcWheelLayout, statusRect } from "../../src/ui/HudLayout.ts";
import { hintLayout, tutorialObstacles, boxesOverlap } from "../../src/ui/TutorialLayout.ts";
import { questTrackerLayout, trackerEventArea } from "../../src/ui/QuestTracker.ts";
import { EVENT_CARD_H, EVENT_CARD_GAP } from "../../src/ui/kit/Toast.ts";
import { HudModel } from "../../src/ui/HudModel.ts";
import { TOP_RIGHT_BUTTONS, TOUCH_BUTTONS, TouchButtonDef } from "../../src/data/Input.ts";
import { MAX_TRACKED } from "../../src/data/Quests.ts";

const F = 1 / 60;
const ROOT = join(import.meta.dirname, "..", "..");

// ───────── 大招键、灵视键 ─────────

function ult(value: number, open: boolean, id: string | null = "arrowStorm"): HudUltimateView {
    return { value, max: 100, full: value >= 100, id, slotOpen: () => open };
}

test("大招键：槽没开上锁、没有遮罩；充能中银圈、遮罩盖住没充满的部分；满了金圈发光", () => {
    const out: UltButtonState = { style: -1, mask: -1, full: true };
    assert.deepEqual({ ...ultButtonState(ult(100, false), out) }, { style: 2, mask: 0, full: false }, "10 级前：锁");
    assert.equal(ultButtonState(ult(0, true), out), out, "写进 out，不分配");
    assert.deepEqual({ ...out }, { style: 1, mask: 1, full: false });
    ultButtonState(ult(30, true), out);
    assert.equal(out.style, 1);
    near(out.mask, 0.7, 1e-9, "30% 能量：遮罩 70%");
    assert.deepEqual({ ...ultButtonState(ult(100, true), out) }, { style: 0, mask: 0, full: true });
    assert.deepEqual({ ...ultButtonState({ value: 5, max: 0, full: false, id: null, slotOpen: () => true }, out) }, { style: 1, mask: 1, full: false }, "max 为 0 不出 NaN");
});

test("灵视键获得灵视后才出现；其他按钮一直显示", () => {
    assert.equal(wheelVisible("spirit", false), false);
    assert.equal(wheelVisible("spirit", true), true);
    for (const id of ["attack", "skill3", "ultimate", "chop", "bag"]) assert.equal(wheelVisible(id, false), true, id);
    const s: HudSpiritView = { active: false, owned: () => true };
    assert.equal(wheelVisible("spirit", s.owned()), true);
});

test("技能盘动作：大招键 = ultimate（R），灵视键 = spiritSight（V）；图标", () => {
    assert.equal(WHEEL_ACTIONS.ultimate, "ultimate");
    assert.equal(WHEEL_ACTIONS.spirit, "spiritSight");
    assert.equal(keyLabel("ultimate"), "R");
    assert.equal(keyLabel("spiritSight"), "V");
    assert.equal(WHEEL_ICONS.spirit, "eye");
    assert.equal(WHEEL_ICONS.ultimate, "star");
});

test("技能、大招图标：MainHud 包里有的用 hud 键，5.6a 的新技能和大招用素材图（文件都在）", () => {
    assert.equal(skillIconKey("scatter"), "scatter");
    assert.equal(skillIconKey("backleap"), "leap");
    assert.equal(skillIconKey(null), "");
    assert.equal(skillIconKey("noSuchSkill"), "");
    assert.equal(skillIconKey("trap"), "gen/icons/skill/icon_skill_tripwire.png");
    assert.equal(skillIconKey("rain"), "gen/icons/skill/icon_skill_arrowRain.png");
    assert.equal(skillIconKey("trap"), skillIconKey("trap"), "同一个字符串（模块加载时拼好）");
    assert.equal(iconIsPath(skillIconKey("trap")), true);
    assert.equal(iconIsPath("scatter"), false);
    for (const id of ["pierce", "trap", "homing", "rain", "quake", "decoy", "burst", "barrage", "windwalk", "eagleEye"]) {
        const k = skillIconKey(id);
        assert.ok(iconIsPath(k) && existsSync(join(ROOT, "assets", k)), `${id}：${k}`);
    }
    assert.equal(ultimateIconKey(null), "star");
    assert.equal(ultimateIconKey("arrowStorm"), "gen/icons/skill/icon_ult_volley.png");
    for (const id of ["arrowStorm", "judgement", "phoenix", "absoluteZero"]) {
        assert.ok(existsSync(join(ROOT, "assets", ultimateIconKey(id))), id);
    }
    for (const k of ["eye", "star"]) assert.ok(existsSync(join(ROOT, "FGUIProject/assets/MainHud/img", `hud_${k}.png`)), k);
});

// ───────── 灵息圈 ─────────

test("灵息圈：游泳、攀爬、滑翔时显示；进入立刻显示，离开后 0.4 秒淡出", () => {
    assert.deepEqual(["walk", "swim", "climb", "glide", "ride"].map(s => staminaRingWanted(s as any)), [false, true, true, true, false]);
    const f = new StaminaRingFade();
    assert.equal(f.update(F, false), 0, "开始不显示");
    assert.equal(f.update(F, true), 1, "进水立刻显示");
    f.update(0.2, false);
    near(f.alpha, 0.5, 1e-9, "离开 0.2 秒：一半");
    f.update(0.2, false);
    assert.equal(f.alpha, 0);
    f.update(-1, true);
    f.update(-1, false);
    assert.equal(f.alpha, 1, "负 dt 不动");
});

test("灵息圈：比例、低于 25% 变红；位置在头顶往上，没有头顶投影时在屏幕中间偏上", () => {
    assert.equal(staminaRingFraction(50, 200), 0.25);
    assert.equal(staminaRingFraction(300, 200), 1);
    assert.equal(staminaRingFraction(-1, 200), 0);
    assert.equal(staminaRingFraction(5, 0), 0);
    assert.equal(staminaRingLow(24, 100), true);
    assert.equal(staminaRingLow(25, 100), false);
    const out = { x: 0, y: 0 };
    assert.equal(staminaRingPos(1334, 750, { x: 600, y: 300 }, out), out);
    assert.deepEqual(out, { x: 600 - STAMINA_RING_SIZE / 2, y: 300 - 70 - STAMINA_RING_SIZE / 2 });
    staminaRingPos(1334, 750, null, out);
    assert.equal(out.x + STAMINA_RING_SIZE / 2, 667, "水平居中");
    assert.ok(out.y + STAMINA_RING_SIZE < 750 / 2, "在屏幕上半（主角头顶附近）");
});

// ───────── 操作提示 ─────────

test("操作提示：攀爬时蹬墙（灵息 < 25 时灵息不足）、滑翔中收起、空中离地 ≥ 6 米且有滑翔能力时展开；其余不提示", () => {
    const v = (locomotion: string, airHeight = 0) => ({ locomotion: locomotion as any, airHeight });
    assert.equal(locoHintKind(v("climb"), 25, false), LOCO_HINT.climb);
    assert.equal(locoHintKind(v("climb"), 24.9, false), LOCO_HINT.climbTired);
    assert.equal(locoHintKind(v("glide", 10), 0, true), LOCO_HINT.glideClose);
    assert.equal(locoHintKind(v("walk", 6), 100, true), LOCO_HINT.glideOpen);
    assert.equal(locoHintKind(v("walk", 5.9), 100, true), LOCO_HINT.none, "不到 6 米");
    assert.equal(locoHintKind(v("walk", 20), 100, false), LOCO_HINT.none, "没有滑翔能力");
    assert.equal(locoHintKind(v("walk"), 100, true), LOCO_HINT.none);
    assert.equal(locoHintKind(v("swim"), 100, true), LOCO_HINT.none);
    assert.equal(locoHintKind(v("ride", 8), 100, true), LOCO_HINT.none);
    assert.equal(LOCO_HINT.none, 0);
});

const SCREENS: [string, number, number][] = [
    ["1334×750", 1334, 750], ["1625×750", 750 * 2340 / 1080, 750], ["1649×750", 1649, 750], ["800×750 窄窗口", 800, 750],
];

test("操作提示条：在新手引导操作提示上方、不重叠，宽度一样，不压按钮、摇杆、任务栏、小地图，在屏幕内", () => {
    for (const [name, W, H] of SCREENS) for (const touch of [false, true]) for (const inset of [0, 54]) {
        const tag = `${name} ${touch ? "手机" : "电脑"} inset=${inset}`;
        const r = locoHintRect(W, H, touch, inset);
        const h = hintLayout(W, H, touch, inset);
        assert.equal(r.h, LOCO_HINT_H);
        assert.ok(r.x >= h.x && r.x + r.w <= h.x + h.w && r.w >= LOCO_HINT_W_MIN, `${tag}：在引导提示的左右范围内、不窄于下限`);
        // 窄窗口手机：正上方右侧被按钮挡住、往上推会出屏幕，缩窄放在正上方；其他屏幕同宽同位
        if (W > 800) assert.deepEqual([r.x, r.w], [h.x, h.w], `${tag}：和引导提示同宽同位`);
        assert.ok(r.y + r.h + 6 <= h.y, `${tag}：在引导提示上方，隔 6`);
        assert.ok(r.x >= 0 && r.x + r.w <= W && r.y >= 0, `${tag}：在屏幕内`);
        const me = { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
        for (const o of tutorialObstacles(W, H, touch, inset)) assert.equal(boxesOverlap(me, o), false, `${tag}：压到 ${JSON.stringify(o)}`);
        assert.ok(r.y > H / 3, `${tag}：在屏幕下部`);
    }
});

// ───────── 首领血条 ─────────

function boss(extra: Partial<BossBarTarget> = {}): BossBarTarget {
    return { def: { name: "镜中客" }, hp: 100, maxHp: 100, phase: 0, enraged: false, invulnerable: false, ...extra };
}

test("首领血条：旧首领（不填新字段）状态字和颜色和以前一样", () => {
    assert.equal(bossStatusText(bossStatusKey(boss())), "");
    assert.equal(bossStatusText(bossStatusKey(boss({ enraged: true }))), "狂暴");
    assert.equal(bossStatusText(bossStatusKey(boss({ enraged: true, invulnerable: true }))), "无敌");
    assert.equal(bossFillColor(bossStatusKey(boss())), "#c0392b");
    assert.equal(bossFillColor(bossStatusKey(boss({ enraged: true }))), "#ff5a1f");
    assert.equal(bossFillColor(bossStatusKey(boss({ invulnerable: true, enraged: true }))), "#8a8f98");
    assert.equal(bossStatusColor(bossStatusKey(boss({ enraged: true }))), "#ffb46a");
    assert.equal(bossStatusColor(bossStatusKey(boss({ invulnerable: true }))), "#cfd6e0");
    assert.equal(bossStateText(true, true), "无敌", "3.14 的旧函数不变");
});

test("首领血条：镜像写剩几个、灵视开着时提示；空中变暗、俯冲亮色写可反击；键变了才重新拼字", () => {
    const m3 = bossStatusKey(boss({ mirrors: 3 }));
    assert.equal(bossStatusText(m3), "镜像 ×3");
    assert.equal(bossStatusText(bossStatusKey(boss({ mirrors: 3 }), true)), "镜像 ×3（灵视中）");
    assert.equal(bossStatusText(bossStatusKey(boss({ mirrors: 0 }), true)), "", "镜像打光了：灵视不提示");
    assert.notEqual(bossStatusKey(boss({ mirrors: 2 })), m3, "镜像数变了键就变");
    assert.equal(bossStatusKey(boss({ mirrors: 3 })), m3, "同样的状态同样的键");
    assert.equal(bossFillColor(m3), "#c0392b", "镜像不改血条颜色");
    const air = bossStatusKey(boss({ airborne: true }));
    assert.equal(bossStatusText(air), "空中");
    assert.equal(bossFillColor(air), "#7a4a52");
    const dive = bossStatusKey(boss({ airborne: true, diving: true, enraged: true }));
    assert.equal(bossStatusText(dive), "俯冲·可反击  狂暴", "俯冲时不写空中");
    assert.equal(bossFillColor(dive), "#ff7a3c");
    assert.equal(bossStatusColor(dive), "#ffe27a");
    assert.equal(bossStatusText(bossStatusKey(boss({ airborne: true, enraged: true, mirrors: 1 }))), "空中  狂暴  镜像 ×1");
    assert.equal(bossStatusText(bossStatusKey(boss({ airborne: true, invulnerable: true }))), "无敌", "无敌时只写无敌");
});

// ───────── 按钮显隐 ─────────

class FakeG { clear() { } drawCircle() { } }
class FakeSp {
    graphics = new FakeG(); alpha = 1; x = 0; y = 0; zOrder = 0; mouseEnabled = false; visible = true;
    addChild(c: unknown) { return c; } pos(x: number, y: number) { this.x = x; this.y = y; } destroy() { }
}
class FakeTx extends FakeSp { text = ""; color = ""; stroke = 0; strokeColor = ""; align = ""; valign = ""; fontSize = 0; size() { } }

test("TouchControls.shown：藏起来的按钮按不到（当成镜头区）；按着时藏起来立即松开，抬手不算点击", async () => {
    const { TouchControls } = await import("../../src/ui/TouchControls.ts");
    const g = globalThis as any, old = g.Laya;
    const h = new Map<string, ((e: any) => void)[]>();
    g.Laya = {
        Sprite: FakeSp, Text: FakeTx,
        Event: { RESIZE: "resize", MOUSE_DOWN: "down", MOUSE_MOVE: "move", MOUSE_UP: "up" },
        stage: {
            width: 1334, height: 750, addChild() { },
            on(t: string, caller: any, fn: (e: any) => void) { (h.get(t) || h.set(t, []).get(t)!).push(fn.bind(caller)); },
            offAllCaller() { h.clear(); },
        },
    };
    try {
        const tc = new TouchControls(() => false, 0);
        const send = (t: string, id: number, x = 0, y = 0) => { for (const f of h.get(t) || []) f({ touchId: id, touchPos: { x, y } }); };
        const at = (id: string) => layoutTouchButtons(1334, 750).find(p => p.id === id)!;
        const pressed: string[] = [];
        const taps: number[] = [];
        tc.onPress = (id: string) => pressed.push(id);
        tc.onTap = (x: number) => taps.push(x);
        const hidden = new Set<string>(["skill3"]);
        tc.shown = (id: string) => !hidden.has(id);
        tc.update(F);
        const s3 = at("skill3"), dodge = at("dodge");
        send("down", 1, s3.x, s3.y);
        assert.equal(tc.held("skill3"), false, "藏着的按不到");
        assert.deepEqual(pressed, []);
        send("up", 1, s3.x, s3.y);
        assert.equal(taps.length, 1, "按在藏着的按钮上：当成点地面");
        send("down", 2, dodge.x, dodge.y);
        assert.equal(tc.held("dodge"), true);
        hidden.add("dodge");
        tc.update(F);
        assert.equal(tc.held("dodge"), false, "藏起来时松开");
        send("up", 2, dodge.x, dodge.y);
        assert.equal(taps.length, 1, "这根手指抬起不算点击");
        hidden.clear();
        tc.update(F);
        send("down", 3, s3.x, s3.y);
        assert.equal(tc.held("skill3"), true, "显示后照常");
        assert.deepEqual(pressed, ["dodge", "skill3"]);
        tc.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
});

test("HudModel.setWheelHidden：电脑上藏着的技能盘按钮点不到", () => {
    const m = new HudModel({ tracked: () => [] }, false, 0, 1334, 750);
    const c = pcWheelLayout(1334, 750).find(x => x.id === "skill1")!;
    assert.equal(m.hitTest(c.x, c.y), true);
    m.setWheelHidden("skill1", true);
    m.setWheelHidden("skill1", true);
    assert.equal(m.hitTest(c.x, c.y), false);
    m.setWheelHidden("skill1", false);
    assert.equal(m.hitTest(c.x, c.y), true);
});

// ───────── 新按钮的位置（集成说明里给 data/Input 加的表项） ─────────

/** 和 docs/进度/5.17.md 集成说明一致：大招键在技能圈左边、灵视键在右上背包左边 */
const PROPOSED_ATTACK = [{ action: "ultimate", id: "ultimate", label: "大招", dx: -3.3, dy: -1.45, r: 0.6 }] as unknown as TouchButtonDef[];
const PROPOSED_TOP = [{ action: "spiritSight", id: "spirit", label: "灵视", dx: -2.0, dy: 0.65, r: 0.55 }] as unknown as TouchButtonDef[];
/** 表里已经有的不再追加（接线后检查的是表本身） */
const has = (id: string) => TOUCH_BUTTONS.some(b => b.id === id) || TOP_RIGHT_BUTTONS.some(b => b.id === id);
const EXTRA = PROPOSED_ATTACK.filter(b => !has(b.id));
const EXTRA_TOP = PROPOSED_TOP.filter(b => !has(b.id));
const NEW_IDS = ["ultimate", "spirit"];

interface Box { x0: number; y0: number; x1: number; y1: number }
const box = (r: { x: number; y: number; w: number; h: number }): Box => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });
function circleBoxGap(c: { x: number; y: number; r: number }, b: Box, k: number): number {
    const cx = Math.max(b.x0, Math.min(c.x, b.x1)), cy = Math.max(b.y0, Math.min(c.y, b.y1));
    return Math.hypot(c.x - cx, c.y - cy) - c.r * k;
}

/** 新按钮要避开的矩形：引导提示、状态区、小地图、任务栏（满 3 条展开，含建议行）、事件卡片区（满张数） */
function avoidBoxes(W: number, H: number, touch: boolean, inset: number): Box[] {
    const t = questTrackerLayout(W, H, touch, inset, MAX_TRACKED, false);
    const ev = trackerEventArea(t);
    return [
        box(hintLayout(W, H, touch, inset)), box(statusRect(W, touch)), box(minimapRect(W)),
        { x0: t.x, y0: t.y, x1: t.x + t.w, y1: t.y + t.h + t.adviceH },
        { x0: ev.right - ev.width, y0: ev.top, x1: ev.right, y1: ev.top + ev.max * (EVENT_CARD_H + EVENT_CARD_GAP) },
    ];
}

test("新按钮（手机）：大招、灵视和所有按钮的命中圆（1.15r）隔 ≥ 4 像素，不在摇杆区，不压引导提示、状态区、小地图、任务栏、事件卡片", () => {
    for (const [name, W, H] of SCREENS.slice(0, 3)) for (const inset of [0, 54]) {
        const tag = `${name} inset=${inset}`;
        const all = layoutTouchButtons(W, H, inset, EXTRA, EXTRA_TOP);
        const mine = all.filter(p => NEW_IDS.indexOf(p.id) >= 0);
        assert.equal(mine.length, 2, `${tag}：两个新按钮都在`);
        for (const p of mine) {
            assert.ok(p.x - p.r >= 0 && p.x + p.r <= W && p.y - p.r >= 0 && p.y + p.r <= H, `${tag}：${p.id} 在屏幕内`);
            assert.ok(p.x - p.r * 1.15 > W * 0.45, `${tag}：${p.id} 不在摇杆区`);
            const st = stickRest(W, H);
            assert.ok(Math.hypot(p.x - st.x, p.y - st.y) > st.r + p.r * 1.15, `${tag}：${p.id} 不压摇杆`);
            for (const q of all) {
                if (q === p) continue;
                const gap = Math.hypot(p.x - q.x, p.y - q.y) - (p.r + q.r) * 1.15;
                assert.ok(gap >= 4, `${tag}：${p.id} 和 ${q.id} 间隔 ${gap.toFixed(1)}`);
            }
            for (const b of avoidBoxes(W, H, true, inset)) assert.ok(circleBoxGap(p, b, 1.15) > 0, `${tag}：${p.id} 压到 ${JSON.stringify(b)}`);
        }
        const spirit = mine.find(p => p.id === "spirit") as ButtonPlace;
        assert.equal(spirit.group, "topRight", "灵视键在右上组");
        assert.ok(spirit.y - spirit.r > 210, "在小地图下面");
    }
});

test("新按钮（电脑技能盘）：大招键和技能盘的圆不重叠，不压引导提示、任务栏、事件卡片；灵视键电脑上没有圆（用 V 键）", () => {
    for (const [name, W, H] of SCREENS) for (const inset of [0, 54]) {
        const tag = `${name} inset=${inset}`;
        const all: HudCircle[] = pcWheelLayout(W, H, inset, EXTRA);
        const u = all.find(c => c.id === "ultimate")!;
        assert.ok(u, `${tag}：有大招键`);
        assert.equal(all.some(c => c.id === "spirit"), false);
        for (const q of all) {
            if (q === u) continue;
            assert.ok(Math.hypot(u.x - q.x, u.y - q.y) - u.r - q.r >= 4, `${tag}：大招键和 ${q.id}`);
        }
        for (const b of avoidBoxes(W, H, false, inset)) assert.ok(circleBoxGap(u, b, 1) > 0, `${tag}：大招键压到 ${JSON.stringify(b)}`);
    }
});
