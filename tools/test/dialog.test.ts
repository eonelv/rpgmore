/**
 * 任务 3.7 的对话测试：翻页、选项、跳转、结束、引用了不存在的对话 id，以及看过的对话存档。
 * 对话状态机（game/quest/Dialog）是纯逻辑，不依赖 Laya，这里直接跑。
 * 期望值都是字面量（计划修订 #51）。
 */
import { test, assert } from "./run.ts";
import { Dialog } from "../../src/game/quest/Dialog.ts";
import { SeenDialogs } from "../../src/game/quest/SeenDialogs.ts";
import { DIALOGS, MAX_CHOICES, MAX_LINES_PER_DIALOG } from "../../src/data/Dialogs.ts";
import type { DialogTable } from "../../src/data/Dialogs.ts";
import { SaveManager } from "../../src/core/Save.ts";
import { SEED } from "../../src/world/WorldConfig.ts";

/** 测试用的小对话表：4 句、2 个选项、跳转、结束、没有选项的一段 */
const TABLE: DialogTable = {
    greet: {
        id: "greet",
        lines: [
            { who: "narrator", text: "第一句" },
            { who: "postmaster", text: "第二句" },
            { who: "player", text: "第三句" },
            { who: "postmaster", text: "第四句" },
        ],
        choices: [
            { text: "去看看", action: "quest.main1.accept" },
            { text: "问问女儿", goto: "daughter" },
        ],
    },
    daughter: {
        id: "daughter",
        lines: [
            { who: "postmaster", text: "女儿不见了" },
            { who: "player", text: "我去找" },
        ],
        choices: [
            { text: "记下", action: "quest.town1.note", end: true },
        ],
    },
    // 没有选项：翻完就结束
    shop: {
        id: "shop",
        lines: [
            { who: "smith", text: "拿着这张弓" },
        ],
    },
};

/** 记录回调调用顺序 */
function log() {
    const calls: string[] = [];
    const d = new Dialog(TABLE);
    d.onShown = id => calls.push("shown:" + id);
    d.onAction = id => calls.push("action:" + id);
    d.onEnd = id => calls.push("end:" + id);
    return { d, calls };
}

test("设计数值：每段对话最多 4 句、选项最多 2 个（设计 11 §8）", () => {
    assert.equal(MAX_LINES_PER_DIALOG, 4);
    assert.equal(MAX_CHOICES, 2);
});

test("翻页：逐句翻到最后，hasNext 和 atEnd 跟着变", () => {
    const { d } = log();
    assert.equal(d.start("greet"), true);
    assert.equal(d.active, true);
    assert.equal(d.id, "greet");
    assert.equal(d.lineCount, 4);
    // 第一句
    assert.equal(d.lineIndex, 0);
    assert.deepEqual(d.current, { who: "narrator", text: "第一句" });
    assert.equal(d.hasNext, true);
    assert.equal(d.atEnd, false);
    assert.deepEqual(d.choices, [], "没翻完时不给选项");
    // 翻到第二、第三句
    assert.equal(d.next(), true);
    assert.equal(d.current?.text, "第二句");
    assert.equal(d.next(), true);
    assert.equal(d.current?.text, "第三句");
    assert.equal(d.hasNext, true);
    // 翻到第四句（最后一句）：atEnd，选项出现
    assert.equal(d.next(), true);
    assert.equal(d.lineIndex, 3);
    assert.equal(d.current?.text, "第四句");
    assert.equal(d.hasNext, false);
    assert.equal(d.atEnd, true);
    assert.equal(d.choices.length, 2);
    // 已经在最后一句：next 不动
    assert.equal(d.next(), false);
    assert.equal(d.lineIndex, 3);
});

test("选项：选带 action 的选项先发动作，再结束", () => {
    const { d, calls } = log();
    d.start("greet");
    while (d.hasNext) d.next();
    assert.equal(d.atEnd, true);
    d.choose(0);
    assert.deepEqual(calls, ["shown:greet", "action:quest.main1.accept", "end:greet"]);
    assert.equal(d.active, false, "选完结束");
    assert.equal(d.current, null);
    assert.equal(d.id, null);
});

test("跳转：选带 goto 的选项进入另一段对话，从第一句重新开始", () => {
    const { d, calls } = log();
    d.start("greet");
    while (d.hasNext) d.next();
    d.choose(1);
    assert.equal(d.active, true, "跳转后对话还开着");
    assert.equal(d.id, "daughter");
    assert.equal(d.lineIndex, 0);
    assert.equal(d.current?.text, "女儿不见了");
    assert.deepEqual(calls, ["shown:greet", "shown:daughter"], "跳转时再记一次看过");
});

test("结束：没有选项的对话翻完最后一句后 advance 结束；有选项时 advance 不动", () => {
    const { d, calls } = log();
    // 有选项：advance 不结束
    d.start("greet");
    while (d.hasNext) d.next();
    d.advance();
    assert.equal(d.active, true, "有选项时必须选，advance 不结束");
    // 没有选项：只有一句，开场就是 atEnd，advance 结束
    d.close();
    calls.length = 0;
    d.start("shop");
    assert.equal(d.atEnd, true);
    assert.equal(d.hasNext, false);
    assert.equal(d.choices.length, 0);
    d.advance();
    assert.equal(d.active, false);
    assert.deepEqual(calls, ["shown:shop", "end:shop"]);
});

test("结束：end 标记的选项选完结束；close 立即结束且不重复发 onEnd", () => {
    const { d, calls } = log();
    d.start("daughter");
    while (d.hasNext) d.next();
    d.choose(0);
    assert.equal(d.active, false);
    assert.deepEqual(calls, ["shown:daughter", "action:quest.town1.note", "end:daughter"]);
    // 已经结束：close 不再发 onEnd
    d.close();
    assert.deepEqual(calls, ["shown:daughter", "action:quest.town1.note", "end:daughter"]);
    // 开着时 close 立即结束
    d.start("greet");
    d.close();
    assert.equal(d.active, false);
    assert.equal(calls[calls.length - 1], "end:greet");
});

test("引用了不存在的对话 id：start 失败并结束，不抛异常", () => {
    const { d, calls } = log();
    const warns: string[] = [];
    const old = console.warn;
    console.warn = (m: unknown) => warns.push(String(m));
    try {
        assert.equal(d.start("no_such_dialog"), false);
    } finally { console.warn = old; }
    assert.equal(d.active, false);
    assert.equal(d.current, null);
    assert.deepEqual(calls, [], "没进入任何对话，不发 onShown / onEnd");
    assert.equal(warns.length, 1);
    assert.match(warns[0], /no_such_dialog/);
});

test("跳转到不存在的对话 id：当作结束，发一次 onEnd", () => {
    const broken: DialogTable = {
        a: { id: "a", lines: [{ who: "player", text: "走" }], choices: [{ text: "走", goto: "missing" }] },
    };
    const calls: string[] = [];
    const d = new Dialog(broken);
    d.onShown = id => calls.push("shown:" + id);
    d.onEnd = id => calls.push("end:" + id);
    const warns: string[] = [];
    const old = console.warn;
    console.warn = (m: unknown) => warns.push(String(m));
    try {
        d.start("a");
        d.choose(0);
    } finally { console.warn = old; }
    assert.equal(d.active, false);
    assert.deepEqual(calls, ["shown:a", "end:a"]);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /missing/);
});

test("越界的选项下标忽略，对话不动", () => {
    const { d, calls } = log();
    d.start("greet");
    while (d.hasNext) d.next();
    d.choose(-1);
    d.choose(2);
    assert.equal(d.active, true);
    assert.equal(d.id, "greet");
    assert.deepEqual(calls, ["shown:greet"], "越界不发动作、不结束");
});

test("没翻完就选选项无效：选项只在 atEnd 时有效", () => {
    const { d, calls } = log();
    d.start("greet");
    assert.equal(d.atEnd, false);
    d.choose(0);
    assert.equal(d.active, true);
    assert.equal(d.lineIndex, 0, "还停在第一句");
    assert.deepEqual(calls, ["shown:greet"]);
});

test("真实对话表：驿丞的问候能翻完、选到女儿的分支再结束", () => {
    const d = new Dialog(DIALOGS);
    const shown: string[] = [];
    const actions: string[] = [];
    d.onShown = id => shown.push(id);
    d.onAction = id => actions.push(id);
    assert.equal(d.start("postmaster_greet"), true);
    assert.equal(d.lineCount, 3);
    while (d.hasNext) d.next();
    assert.equal(d.choices.length, 2);
    d.choose(1);   // 问问失踪的女儿 → postmaster_daughter
    assert.equal(d.id, "postmaster_daughter");
    while (d.hasNext) d.next();
    d.choose(0);   // 记下这件事
    assert.equal(d.active, false);
    assert.deepEqual(shown, ["postmaster_greet", "postmaster_daughter"]);
    assert.deepEqual(actions, ["quest.town1.note"]);
});

test("看过的对话存档：mark 去重、serialize 排序稳定、读档恢复、坏数据跳过", () => {
    const s = new SeenDialogs();
    assert.equal(s.saveKey, "dialogs");
    assert.equal(s.count, 0);
    s.mark("b"); s.mark("a"); s.mark("b");
    assert.equal(s.has("a"), true);
    assert.equal(s.has("c"), false);
    assert.equal(s.count, 2);
    assert.deepEqual(s.serialize(), ["a", "b"], "排序，和标记顺序无关");

    // 经 SaveManager 存一次再读回来
    const mgr = new SaveManager(SEED);
    mgr.register(s);
    const file = mgr.collect();
    const s2 = new SeenDialogs();
    s2.mark("不该留下的");
    const mgr2 = new SaveManager(SEED);
    mgr2.register(s2);
    assert.equal(mgr2.apply(file).ok, true);
    assert.equal(s2.has("a"), true);
    assert.equal(s2.has("b"), true);
    assert.equal(s2.has("不该留下的"), false, "读档先清空再恢复");

    // 坏数据：不是数组、空字符串、非字符串都跳过
    s2.deserialize(undefined);
    assert.equal(s2.count, 0, "新存档（undefined）清空");
    s2.deserialize(["ok", "", 3, "also"] as unknown as string[]);
    assert.equal(s2.has("ok"), true);
    assert.equal(s2.has("also"), true);
    assert.equal(s2.count, 2);
    s2.deserialize({ a: 1 } as unknown as string[]);
    assert.equal(s2.count, 0, "不是数组就清空");
});
