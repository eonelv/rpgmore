/**
 * ui/kit 的测试（任务 2.7a）：Skins 的 9 宫格转换和路径、Assets 的加载失败退路和状态、Panel / Slot 的布局纯函数，
 * 以及 InputMap.blocked（面板打开时游戏输入不穿透）。
 * 9 宫格的期望值是需求单 docs/素材需求/S2-UI与图标.md §2 的原文（左,上,右,下）按手工换成 上,右,下,左 的字面量（计划修订 #51）。
 */
import { test, assert } from "./run.ts";
import { SKINS, equipIcon, ltrbToSizeGrid, matIcon, preloadUrls, qualityFrame } from "../../src/ui/kit/Skins.ts";
import { UiAssets } from "../../src/ui/kit/Assets.ts";
import { CONTENT_PAD, PANEL_MARGIN, TITLE_H, TAB_H, contentRect, panelRect, tabWidth } from "../../src/ui/kit/Panel.ts";
import { colsFor, countLabel, gridPos, gridSize } from "../../src/ui/kit/Slot.ts";
import { InputMap, PANEL_ACTIONS } from "../../src/core/InputMap.ts";
import { INPUT_BINDINGS, TOP_RIGHT_BUTTONS } from "../../src/data/Input.ts";
import { BAG_CAPACITY, MATERIAL_STACK_MAX } from "../../src/data/Items.ts";
import * as Inv from "../../src/game/items/Inventory.ts";

// ───────── Skins ─────────

test("ltrbToSizeGrid：左,上,右,下 → 上,右,下,左", () => {
    assert.deepEqual(ltrbToSizeGrid([1, 2, 3, 4]), [2, 3, 4, 1]);
});

test("9 宫格：需求单里的素材（字面量）", () => {
    // 需求单 #4 title_bar 左 24 上 16 右 24 下 16 → "16,24,16,24"（2.8 接入说明的例子）
    assert.deepEqual(SKINS.title_bar.grid, [16, 24, 16, 24]);
    // #9 #10 tab 12,12,12,8 → 上 12 右 12 下 8 左 12
    assert.deepEqual(SKINS.tab_normal.grid, [12, 12, 8, 12]);
    assert.deepEqual(SKINS.tab_selected.grid, [12, 12, 8, 12]);
    // #11 #12 滚动条 4,8,4,8 → 上 8 右 4 下 8 左 4
    assert.deepEqual(SKINS.scroll_track.grid, [8, 4, 8, 4]);
    assert.deepEqual(SKINS.scroll_thumb.grid, [8, 4, 8, 4]);
    // #15~18 血条 8,6,8,6 → 上 6 右 8 下 6 左 8
    assert.deepEqual(SKINS.bar_bg.grid, [6, 8, 6, 8]);
    assert.deepEqual(SKINS.bar_fill_hp.grid, [6, 8, 6, 8]);
    // 四边相同的
    assert.deepEqual(SKINS.panel_large.grid, [24, 24, 24, 24]);
    assert.deepEqual(SKINS.panel_medium.grid, [16, 16, 16, 16]);
    assert.deepEqual(SKINS.panel_small.grid, [12, 12, 12, 12]);
    assert.deepEqual(SKINS.slot_bg.grid, [10, 10, 10, 10]);
    assert.deepEqual(SKINS.tooltip_bg.grid, [12, 12, 12, 12]);
    assert.deepEqual(SKINS.btn_normal.grid, [16, 16, 16, 16]);
    // 整图
    assert.equal(SKINS.btn_close.grid, null);
    assert.equal(SKINS.skill_frame.grid, null);
});

test("皮肤尺寸和路径：需求单的尺寸，URL 不带 assets/", () => {
    assert.equal(Object.keys(SKINS).length, 19, "需求单 §2 有 19 项");
    assert.deepEqual([SKINS.panel_large.w, SKINS.panel_large.h], [256, 256]);
    assert.deepEqual([SKINS.title_bar.w, SKINS.title_bar.h], [256, 48]);
    assert.deepEqual([SKINS.tab_normal.w, SKINS.tab_normal.h], [96, 40]);
    assert.deepEqual([SKINS.scroll_track.w, SKINS.scroll_track.h], [16, 64]);
    assert.equal(SKINS.panel_large.url, "gen/ui/panel_large.png");
    // 9 宫格的左右之和、上下之和都小于原图尺寸（否则中间没有可拉伸的部分）
    for (const k of Object.keys(SKINS) as (keyof typeof SKINS)[]) {
        const s = SKINS[k];
        if (!s.grid) continue;
        const [t, r, b, l] = s.grid;
        assert.ok(l + r < s.w && t + b < s.h, `${k} 的 9 宫格超过原图`);
    }
});

test("品质框和图标路径", () => {
    assert.equal(qualityFrame("purple"), "gen/ui/frame_purple.png");
    assert.equal(equipIcon("icon_bow_01"), "gen/icons/equip/icon_bow_01.png");
    assert.equal(matIcon("wolfHide"), "gen/icons/mat/icon_mat_wolfHide.png");
});

test("preloadUrls：UI 19 + 品质框 5 + 装备图标 + 素材图标，没有重复，文件都存在", async () => {
    const urls = preloadUrls();
    assert.equal(new Set(urls).size, urls.length);
    assert.ok(urls.indexOf("gen/ui/frame_orange.png") >= 0);
    assert.ok(urls.indexOf("gen/icons/equip/icon_bow_01.png") >= 0);
    assert.ok(urls.indexOf("gen/icons/mat/icon_mat_oak.png") >= 0);
    const { existsSync } = await import("node:fs");
    const { join, dirname } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const assets = join(dirname(fileURLToPath(import.meta.url)), "../../assets");
    for (const u of urls) assert.ok(existsSync(join(assets, u)), `缺文件 assets/${u}`);
});

// ───────── Assets ─────────

const tex = (name: string) => ({ name }) as unknown as Laya.Texture;

test("Assets：状态 idle → loading → done；成功的能取到，失败的记为缺失", async () => {
    const a = new UiAssets(async urls => urls.map(u => u.indexOf("bad") >= 0 ? null : tex(u)));
    assert.equal(a.state, "idle");
    const warn = console.warn; console.warn = () => { };
    const p = a.preload(["ok.png", "bad.png"]);
    assert.equal(a.state, "loading");
    assert.equal(a.ready, false);
    await p;
    console.warn = warn;
    assert.equal(a.state, "done");
    assert.equal(a.ready, true);
    assert.ok(a.get("ok.png"));
    assert.equal(a.get("bad.png"), null);
    assert.equal(a.isMissing("bad.png"), true);
    assert.equal(a.isMissing("never.png"), false);
    assert.equal(a.failed, 1);
});

test("Assets：加载函数抛异常或 reject 时不报错，全部退回纯色", async () => {
    const warn = console.warn; console.warn = () => { };
    try {
        const a = new UiAssets(() => { throw new Error("boom"); });
        await a.preload(["x.png", "y.png"]);
        assert.equal(a.ready, true);
        assert.equal(a.failed, 2);
        const b = new UiAssets(() => Promise.reject(new Error("404")));
        await b.preload(["x.png"]);
        assert.equal(b.ready, true);
        assert.equal(b.get("x.png"), null);
        const c = new UiAssets(async () => null as any);   // 返回值不是数组
        await c.preload(["x.png"]);
        assert.equal(c.isMissing("x.png"), true);
    } finally { console.warn = warn; }
});

test("Assets：preload 只加载一次；ensure 按需加载、去重，完成后通知 onChange", async () => {
    let calls = 0;
    const a = new UiAssets(async urls => { calls++; return urls.map(u => tex(u)); });
    await a.preload(["a.png"]);
    await a.preload(["b.png"]);
    assert.equal(calls, 1);
    assert.equal(a.get("b.png"), null);
    let changed = 0;
    const off = a.onChange(() => changed++);
    a.ensure("c.png"); a.ensure("c.png"); a.ensure("a.png");
    await new Promise(r => setTimeout(r, 0));
    assert.equal(calls, 2, "c.png 只加载一次，a.png 已加载");
    assert.ok(a.get("c.png"));
    assert.equal(changed, 1);
    off();
    a.ensure("d.png");
    await new Promise(r => setTimeout(r, 0));
    assert.equal(changed, 1, "取消后不再通知");
});

// ───────── Panel / Slot 纯函数 ─────────

test("panelRect：居中；屏幕放不下时缩到 舞台 − 2 × 边距", () => {
    assert.deepEqual(panelRect(1334, 750, 800, 560), { x: 267, y: 95, w: 800, h: 560 });
    const r = panelRect(421, 750, 800, 560);
    assert.equal(r.w, 421 - 24);
    assert.equal(r.x, 12);
    assert.equal(PANEL_MARGIN, 12);
});

test("contentRect：在标题栏和页签下面，四周留内边距", () => {
    const c = contentRect(800, 560, true);
    assert.equal(c.y, TITLE_H + TAB_H + CONTENT_PAD / 2);
    assert.equal(c.x, CONTENT_PAD);
    assert.equal(c.w, 800 - CONTENT_PAD * 2);
    assert.equal(c.h, 560 - c.y - CONTENT_PAD);
    assert.equal(contentRect(800, 560, false).y, TITLE_H + CONTENT_PAD / 2);
    assert.deepEqual(contentRect(10, 10, true).w, 0, "太小时不出负数");
});

test("tabWidth：平分，不超过 96", () => {
    assert.equal(tabWidth(800, 2), 96);
    assert.equal(tabWidth(200, 3), Math.floor((200 - 40 - 8) / 3));
    assert.equal(tabWidth(800, 0), 0);
});

test("格子：位置、总大小、按宽度选列数、数量角标", () => {
    assert.deepEqual(gridPos(0, 10, 64, 6), { x: 0, y: 0 });
    assert.deepEqual(gridPos(11, 10, 64, 6), { x: 70, y: 70 });
    assert.deepEqual(gridSize(60, 10, 64, 6), { w: 694, h: 414 });
    assert.deepEqual(gridSize(4, 10, 64, 6), { w: 274, h: 64 });
    assert.deepEqual(gridSize(0, 10, 64, 6), { w: 0, h: 0 });
    assert.equal(colsFor(694, 64, 6), 10);
    assert.equal(colsFor(693, 64, 6), 9);
    assert.equal(colsFor(10, 64, 6), 1);
    assert.equal(countLabel(1), "");
    assert.equal(countLabel(0), "");
    assert.equal(countLabel(999), "999");
});

// ───────── 背包常量（计划修订 #86 ②） ─────────

test("背包常量在 data/Items，Inventory 重新导出的是同一个值", () => {
    assert.equal(BAG_CAPACITY, 60);
    assert.equal(MATERIAL_STACK_MAX, 999);
    assert.equal(Inv.BAG_CAPACITY, 60);
    assert.equal(Inv.MATERIAL_STACK_MAX, 999);
});

// ───────── 键位 ─────────

test("键位：I = 背包，C = 角色；触屏表含右上两个按钮", () => {
    const keyOf = (a: string) => INPUT_BINDINGS.keys.find(k => k.action === a)?.keys;
    assert.deepEqual(keyOf("bag"), ["I"]);
    assert.deepEqual(keyOf("character"), ["C"]);
    const ids = INPUT_BINDINGS.touch.map(t => t.id);
    for (const b of TOP_RIGHT_BUTTONS) assert.ok(ids.indexOf(b.id) >= 0);
    assert.equal(new Set(ids).size, ids.length, "按钮 id 不重复");
    // 新键不和已有的键冲突
    const all = INPUT_BINDINGS.keys.flatMap(k => k.keys);
    assert.equal(new Set(all).size, all.length, "一个键只绑一个动作");
});

// ───────── InputMap.blocked ─────────

/** 假的 Laya：记录舞台监听，能模拟按键和触屏 */
function fakeLaya(down: Set<number>) {
    const handlers = new Map<string, ((e: any) => void)[]>();
    const keyCodes: Record<string, number> = {};
    let n = 1;
    for (const k of ["J", "K", "SPACE", "SHIFT", "E", "F", "M", "G", "H", "I", "C", "W", "S", "A", "D", "UP", "DOWN", "LEFT", "RIGHT",
        "NUMBER_0", "NUMBER_1", "NUMBER_2", "NUMBER_3", "NUMBER_4", "NUMBER_5", "NUMBER_6", "ESCAPE"]) keyCodes[k] = n++;
    return {
        keyCodes,
        handlers,
        Laya: {
            Keyboard: keyCodes,
            InputManager: { hasKeyDown: (c: number) => down.has(c) },
            Event: { KEY_DOWN: "keydown", MOUSE_WHEEL: "wheel", MOUSE_DOWN: "down", MOUSE_UP: "up", MOUSE_MOVE: "move", RIGHT_MOUSE_DOWN: "rdown", BLUR: "blur" },
            Browser: { mainCanvas: null },
            stage: {
                width: 1334, height: 750, mouseX: 0, mouseY: 0,
                on(type: string, _c: unknown, fn: (e: any) => void) { (handlers.get(type) || handlers.set(type, []).get(type)).push(fn); },
                offAllCaller() { handlers.clear(); },
            },
        },
    };
}

class FakeTouch {
    moveX = 0; moveZ = 0; pressed = new Set<string>();
    held(id: string) { return this.pressed.has(id); }
    onTap(_x: number, _y: number) { } onRotate(_dx: number, _dy: number) { } onPinch(_r: number) { } onPress(_id: string) { }
}

function withInput(fn: (ctx: { input: InputMap; touch: FakeTouch; down: Set<number>; key: (k: string) => void; codes: Record<string, number> }) => void) {
    const g = globalThis as any, old = g.Laya;
    const down = new Set<number>();
    const f = fakeLaya(down);
    g.Laya = f.Laya;
    try {
        const touch = new FakeTouch();
        const input = new InputMap(INPUT_BINDINGS, touch);
        const key = (k: string) => { for (const h of f.handlers.get("keydown") || []) h({ keyCode: f.keyCodes[k] }); };
        fn({ input, touch, down, key, codes: f.keyCodes });
        input.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("InputMap.blocked：按住的动作、移动、轻点、转镜头都不穿透；I / C / M 仍然有效", () => {
    withInput(({ input, touch, down, key, codes }) => {
        const fired: string[] = [];
        for (const a of ["dodge", "potion", "bag", "character", "map", "charge"] as const) input.bind(a, null, () => fired.push(a));
        let taps = 0, rot = 0, pinch = 0;
        input.onPoint = () => taps++;
        input.onRotate = () => rot++;
        input.onPinch = () => pinch++;
        down.add(codes.J); down.add(codes.W); down.add(codes.SHIFT); down.add(codes.I);
        touch.pressed.add("chop");
        touch.moveX = 0.5;
        const mv = { x: 9, z: 9, k: 9 };
        // 没挡住时
        assert.equal(input.held("attack"), true);
        assert.equal(input.held("interact"), true);
        input.readMove(mv);
        assert.equal(mv.x, 0.5);
        // 挡住
        input.blocked = true;
        assert.equal(input.held("attack"), false);
        assert.equal(input.held("sprint"), false);
        assert.equal(input.held("interact"), false, "触屏砍树键按着也不算");
        assert.equal(input.held("bag"), true, "面板键照常");
        input.readMove(mv);
        assert.deepEqual(mv, { x: 0, z: 0, k: 1 });
        key("SPACE"); key("F"); key("K"); key("I"); key("C"); key("M");
        touch.onPress("dodge"); touch.onPress("bag");
        touch.onTap(1, 1); touch.onRotate(1, 1); touch.onPinch(2);
        assert.deepEqual(fired, ["bag", "character", "map", "bag"]);
        assert.equal(taps + rot + pinch, 0);
        // 放开
        input.blocked = false;
        fired.length = 0;
        key("SPACE"); touch.onTap(1, 1); touch.onRotate(1, 1);
        assert.deepEqual(fired, ["dodge"]);
        assert.equal(taps, 1);
        assert.equal(rot, 1);
        assert.equal(input.held("attack"), true);
    });
});

test("PANEL_ACTIONS 只有开关面板和地图的动作", () => {
    assert.deepEqual([...PANEL_ACTIONS].sort(), ["bag", "character", "map", "menu", "mountPanel", "skills", "talent"]);
});

// ───────── 2.7b：InputMap 补测（计划修订 #92 ② ④ ⑦） ─────────

/** 电脑分支（没有触屏控件）：能发鼠标左键、右键、滚轮 */
function withPcInput(fn: (ctx: { input: InputMap; emit: (type: string, e?: any) => void; stage: any; key: (k: string, repeat?: boolean) => void }) => void) {
    const g = globalThis as any, old = g.Laya;
    const f = fakeLaya(new Set<number>());
    g.Laya = f.Laya;
    try {
        const input = new InputMap(INPUT_BINDINGS, null);
        const emit = (type: string, e: any = {}) => { for (const h of f.handlers.get(type) || []) h(e); };
        const key = (k: string, repeat = false) => emit("keydown", { keyCode: f.keyCodes[k], nativeEvent: { repeat } });
        fn({ input, emit, stage: f.Laya.stage, key });
        input.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("InputMap.blocked（电脑）：挡住左键按住状态、滚轮、左键按下、右键寻路；解除后照常", () => {
    withPcInput(({ input, emit, stage }) => {
        let prim = 0, point = 0, wheel = 0;
        input.onPrimaryDown = () => prim++;
        input.onPoint = () => point++;
        input.onWheel = () => wheel++;
        stage.mouseX = 100; stage.mouseY = 100;
        // 没挡住
        emit("down", { nativeEvent: { type: "mousedown" } });
        assert.equal(prim, 1);
        assert.equal(input.primaryHeld, true);
        // 按着左键时挡住：立即不算按着
        input.blocked = true;
        assert.equal(input.primaryHeld, false);
        emit("down", { nativeEvent: { type: "mousedown" } });
        emit("rdown", { button: 2 });
        emit("wheel", { delta: 3 });
        assert.deepEqual([prim, point, wheel], [1, 0, 0], "挡住时都不转发");
        assert.equal(input.primaryHeld, false, "挡住时按下也不记成按着");
        // 解除：之前的按住状态不恢复，新的输入照常
        input.blocked = false;
        assert.equal(input.primaryHeld, false);
        emit("rdown", { button: 2 });
        emit("wheel", { delta: 3 });
        emit("down", { nativeEvent: { type: "mousedown" } });
        assert.deepEqual([prim, point, wheel], [2, 1, 1]);
        assert.equal(input.primaryHeld, true);
    });
});

test("InputMap：按键只认按下的那一下，按住不放的自动重复不触发（I 不会反复开关）", () => {
    withPcInput(({ input, key }) => {
        let bag = 0, potion = 0;
        input.bind("bag", null, () => bag++);
        input.bind("potion", null, () => potion++);
        key("I"); key("I", true); key("I", true); key("I", true);
        key("F"); key("F", true);
        assert.deepEqual([bag, potion], [1, 1]);
        key("I");
        assert.equal(bag, 2, "松开再按照常触发");
    });
});

test("isRepeat：只看原生事件的 repeat", async () => {
    const { isRepeat } = await import("../../src/core/InputMap.ts");
    assert.equal(isRepeat({ nativeEvent: { repeat: true } }), true);
    assert.equal(isRepeat({ nativeEvent: { repeat: false } }), false);
    assert.equal(isRepeat({ nativeEvent: null }), false);
    assert.equal(isRepeat({}), false);
});

test("键位：Esc = 菜单；面板开着时 Esc 仍然触发（关最上层面板）", () => {
    const keyOf = (a: string) => INPUT_BINDINGS.keys.find(k => k.action === a)?.keys;
    assert.deepEqual(keyOf("menu"), ["ESCAPE"]);
    withPcInput(({ input, key }) => {
        let menu = 0;
        input.bind("menu", null, () => menu++);
        input.blocked = true;
        key("ESCAPE");
        assert.equal(menu, 1);
    });
});
