/**
 * 说明面板：按键说明表（ui/HelpData，以 data/Input 为准）、折行分页、InputMap.trigger 和按键同一条路、面板三页的内容。
 */
import { test, assert } from "./run.ts";
import {
    ACTION_HELP, adviceLines, controlLines, isDebugAction, pageCount, pcKeyLines, touchKeyLines, wrapLines, wrapText,
} from "../../src/ui/HelpData.ts";
import { INPUT_BINDINGS, TOP_RIGHT_BUTTONS, TOUCH_BUTTONS } from "../../src/data/Input.ts";
import { MessageLog } from "../../src/ui/kit/MessageLog.ts";

const allText = (lines: { text: string }[]) => lines.map(l => l.text).join("\n");

test("电脑按键说明：键位表里每个玩家动作都列了（键从表里读），DEBUG 键不列", () => {
    const pc = allText(pcKeyLines());
    for (const b of INPUT_BINDINGS.keys) {
        if (isDebugAction(b.action)) continue;
        assert.ok(ACTION_HELP.some(h => h.action === b.action), `动作 ${b.action} 有说明`);
    }
    for (const want of ["J　射箭", "K　蓄力", "空格　翻滚", "Shift　冲刺", "E　交互", "Q　切换元素", "1　技能 1", "F　喝药", "X　召唤坐骑", "M　切换小地图", "I　背包", "C　角色", "Esc　关闭"]) {
        assert.ok(pc.includes(want), `有"${want}"`);
    }
    assert.ok(pc.includes("W A S D / ↑←↓→　移动"));
    assert.ok(pc.includes("鼠标左键") && pc.includes("鼠标右键") && pc.includes("滚轮"));
    for (const bad of ["G　", "H　", "NUMPAD", "去远方", "去山顶", "渲染"]) assert.ok(!pc.includes(bad), `不列 DEBUG：${bad}`);
    assert.equal(isDebugAction("debugLayer3"), true);
    assert.equal(isDebugAction("dodge"), false);
});

test("手机操作说明：摇杆、手势、全部触屏按钮（按钮上的字读 TOUCH_BUTTONS / TOP_RIGHT_BUTTONS）", () => {
    const t = allText(touchKeyLines());
    for (const b of [...TOUCH_BUTTONS, ...TOP_RIGHT_BUTTONS]) assert.ok(t.includes(b.label), `有按钮 ${b.label}`);
    assert.ok(t.includes("摇杆") && t.includes("双指"));
});

test("操作页：当前平台的在前", () => {
    assert.equal(controlLines(false)[0].text, "电脑");
    assert.equal(controlLines(true)[0].text, "手机");
    assert.ok(controlLines(false).some(l => l.text === "手机"), "电脑上也能看到手机的说明");
});

test("当前建议页：编号列出全部；没有时说明", () => {
    assert.deepEqual(adviceLines([{ text: "甲" }, { text: "乙" }]).slice(1).map(l => l.text), ["1. 甲", "2. 乙"]);
    assert.equal(adviceLines([]).length, 2);
});

test("折行：按字宽估算（中文 1、其他 0.55），后续行缩进；分页至少 1 页", () => {
    assert.deepEqual(wrapText("", 10), [""]);
    assert.deepEqual(wrapText("一二三四五", 10), ["一二三四五"]);
    const w = wrapText("一二三四五六七八九十甲乙", 10);
    assert.equal(w.length, 2);
    assert.equal(w[0], "一二三四五六七八九十");
    assert.ok(w[1].startsWith("  "));
    assert.equal(wrapText("abcdefghijklmnopqr", 10).length, 1, "18 个半角字符 ≈ 9.9 宽，一行");
    const lines = wrapLines([{ text: "一二三四五六七八九十甲乙", head: true }], 10);
    assert.equal(lines.every(l => l.head), true, "折出来的行保留样式");
    assert.equal(pageCount(0, 10), 1);
    assert.equal(pageCount(21, 10), 3);
});

test("InputMap.trigger：和按键走同一个 fire；面板开着（blocked）时只有开关面板的动作生效", async () => {
    const g = globalThis as any, old = g.Laya;
    const handlers: Record<string, ((e: any) => void)[]> = {};
    g.Laya = {
        Keyboard: { J: 74, K: 75, SPACE: 32, SHIFT: 16, E: 69, Q: 81, NUMBER_1: 49, NUMBER_2: 50, NUMBER_3: 51, F: 70, X: 88, M: 77, I: 73, C: 67, ESCAPE: 27, G: 71, H: 72,
            NUMPAD_1: 97, NUMPAD_2: 98, NUMPAD_3: 99, NUMPAD_4: 100, NUMPAD_5: 101, NUMPAD_6: 102, NUMPAD_0: 96, W: 87, S: 83, A: 65, D: 68, UP: 38, DOWN: 40, LEFT: 37, RIGHT: 39, V: 86, R: 82, T: 84 },
        Event: { MOUSE_DOWN: "md", MOUSE_UP: "mu", MOUSE_MOVE: "mm", MOUSE_WHEEL: "mw", KEY_DOWN: "kd", RIGHT_MOUSE_DOWN: "rmd", BLUR: "blur" },
        stage: { on(t: string, _c: unknown, fn: (e: any) => void) { (handlers[t] ||= []).push(fn); }, offAllCaller() { } },
        Browser: { mainCanvas: null },
    };
    try {
        const { InputMap } = await import("../../src/core/InputMap.ts");
        const im = new InputMap(INPUT_BINDINGS, null);
        const got: string[] = [];
        im.bind("bag", null, () => got.push("bag"));
        im.bind("element", null, () => got.push("element"));
        im.trigger("bag");
        for (const f of handlers.kd) f({ keyCode: 73 });
        assert.deepEqual(got, ["bag", "bag"], "点按钮和按 I 效果一样");
        im.blocked = true;
        im.trigger("element");
        im.trigger("bag");
        assert.deepEqual(got, ["bag", "bag", "bag"], "面板开着时切换元素不生效，背包照常（能关面板）");
        im.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
});

// ───────── 面板 ─────────

class FakeGraphics { clear() { } drawRect() { } draw9Grid() { } drawTexture() { } drawLine() { } drawCircle() { } }
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; parent: FakeSprite = null;
    visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0; mouseEnabled = false; destroyed = false; name = "";
    private h = new Map<string, { caller: unknown; fn: (e?: any) => void }[]>();
    addChild(c: FakeSprite) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.children.push(c); c.parent = this; return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; } size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite { text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; align = ""; valign = ""; }

async function withPanel(fn: (ctx: { hp: any; log: MessageLog; advice: { text: string }[]; bump: () => void; now: { t: number }; Panel: any }) => void) {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750 });
    g.Laya = { Sprite: FakeSprite, Text: FakeText, stage, Event: { RESIZE: "resize", CLICK: "click" }, loader: { load: () => Promise.resolve([]) }, Loader: { IMAGE: "image" } };
    try {
        const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
        const { Panel } = await import("../../src/ui/kit/Panel.ts");
        const { HelpPanel } = await import("../../src/ui/HelpPanel.ts");
        const log = new MessageLog();
        const advice: { text: string }[] = [];
        let rev = 0;
        const now = { t: 0 };
        const hp = new HelpPanel({ assets: new UiAssets(), touch: false, log, now: () => now.t, advice: () => advice, adviceRevision: () => rev });
        fn({ hp, log, advice, bump: () => { rev++; }, now, Panel });
        hp.destroy();
    } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("HelpPanel：三页（操作、当前建议、消息记录）；打开时 Panel.anyOpen（组装根据此暂停、挡输入）", async () => {
    await withPanel(({ hp, Panel }) => {
        assert.equal(Panel.anyOpen, false);
        hp.open();
        assert.equal(Panel.anyOpen, true);
        assert.equal(hp.panel.key, "help");
        assert.equal(hp.texts[0], "电脑");
        assert.ok(hp.texts.some((t: string) => t.startsWith("I　背包")));
        hp.close();
        assert.equal(Panel.anyOpen, false);
    });
});

test("HelpPanel：当前建议页列出全部，建议变了重画；openTab 直接打开到那一页", async () => {
    await withPanel(({ hp, advice, bump }) => {
        advice.push({ text: "去风车岗" });
        hp.openTab(1);
        assert.equal(hp.tab, 1);
        assert.ok(hp.texts.includes("1. 去风车岗"));
        advice.push({ text: "建马厩" });
        bump();
        hp.update(0.016);
        assert.ok(hp.texts.includes("2. 建马厩"));
        hp.close();
    });
});

test("HelpPanel：消息记录新的在上；超过一页时能翻页；记录变了重画", async () => {
    await withPanel(({ hp, log, now }) => {
        hp.openTab(2);
        assert.deepEqual(hp.texts, ["还没有提示"]);
        for (let i = 0; i < 55; i++) log.add("event", `第 ${i} 条`, 0);
        now.t = 120;
        hp.update(0.016);
        assert.equal(hp.texts[0], "[提示] 2 分钟前 · 第 54 条", "新的在最上");
        const info = hp.pageInfo;
        assert.ok(info.pages >= 2, `55 条要翻页（${info.pages} 页）`);
        const all: string[] = [];
        for (let p = 0; p < info.pages; p++) {
            all.push(...hp.texts);
            (hp as any).turn(1);
        }
        assert.equal(all.length, 55, "翻完全部页能看到 55 条");
        assert.equal(all[54], "[提示] 2 分钟前 · 第 0 条");
        hp.close();
    });
});
