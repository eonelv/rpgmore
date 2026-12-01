/**
 * FGUI 对话界面的显示数据（ui/panels/DialogData）：选项行（种类、标签、快捷键、告辞）、正文和翻页的 UBB、名字牌、自动翻页的停留时间。
 * 期望值都是字面量（计划修订 #51）。
 */
import { test, assert } from "./run.ts";
import {
    BYE_TEXT, DIALOG_COLOR, autoDelay, branchActions, badgeChar, bodyUbb, choiceKind, choiceRows, pagerUbb, speakerOf, speakerSub,
} from "../../src/ui/panels/DialogData.ts";
import { DIALOGS } from "../../src/data/Dialogs.ts";
import { NPCS } from "../../src/data/Npcs.ts";

test("选项种类：有 action 是任务，只有 goto 是追问，都没有是告辞", () => {
    assert.equal(choiceKind({ text: "a", action: "quest.main1.accept" }), "quest");
    assert.equal(choiceKind({ text: "a", action: "quest.town1.note", end: true }), "quest");
    assert.equal(choiceKind({ text: "a", goto: "x" }), "talk");
    assert.equal(choiceKind({ text: "a", end: true }), "bye");
});

test("驿丞开场：接取任务、追问，再加固定的告辞（Esc）", () => {
    const rows = choiceRows(DIALOGS.postmaster_greet.choices!);
    assert.deepEqual(rows.map(r => [r.text, r.kind, r.tag, r.key, r.index]), [
        ["我去看看狼群的事", "quest", "接取任务", "1", 0],
        ["问问失踪的女儿", "talk", "追问", "2", 1],
        [BYE_TEXT, "bye", "", "Esc", -1],
    ]);
});

test("非接取的任务动作没有标签", () => {
    const rows = choiceRows([{ text: "记下这件事", action: "quest.town1.note", end: true }]);
    assert.equal(rows[0].tag, "");
    assert.equal(rows.length, 2);
});

test("数据里已有只结束的选项时不再加告辞", () => {
    const rows = choiceRows([{ text: "多谢提点", end: true }]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "bye");
    assert.equal(rows[0].key, "1");
    assert.equal(rows[0].index, 0);
});

test("看过的追问标记 seen，没传 seen 时都没看过", () => {
    const ch = DIALOGS.postmaster_greet.choices!;
    assert.equal(choiceRows(ch, { seen: id => id === "postmaster_daughter" })[1].seen, true);
    assert.equal(choiceRows(ch, { seen: () => false })[1].seen, false);
    assert.equal(choiceRows(ch)[1].seen, false);
    // 任务选项不看 seen
    assert.equal(choiceRows(ch, { seen: () => true })[0].seen, false);
});

test("正文：旁白灰色斜体，主角加前缀，方括号转义", () => {
    assert.equal(bodyUbb(null), "");
    assert.equal(bodyUbb({ who: "narrator", text: "风起" }), `[color=${DIALOG_COLOR.dim}][i]风起[/i][/color]`);
    assert.equal(bodyUbb({ who: "player", text: "好" }), `[color=${DIALOG_COLOR.jade}]你：[/color]好`);
    assert.equal(bodyUbb({ who: "postmaster", text: "[x]" }), "［x］");
});

test("翻页：看过、当前、没看的三种颜色，1 句时不显示", () => {
    const s = pagerUbb(1, 3);
    assert.equal(s, `[color=${DIALOG_COLOR.dotRead}]◆[/color] [color=${DIALOG_COLOR.dotOn}]◆[/color] [color=${DIALOG_COLOR.dotOff}]◆[/color]   [color=${DIALOG_COLOR.mute}]2 / 3[/color]`);
    assert.equal(pagerUbb(0, 1), "");
    assert.equal(pagerUbb(-1, 3), "");
});

test("名字牌：NPC 说话时换成他，主角和旁白时用发起的 NPC", () => {
    const pm = NPCS.postmaster;
    assert.equal(speakerOf("smith", pm), NPCS.smith);
    assert.equal(speakerOf("player", pm), pm);
    assert.equal(speakerOf("narrator", pm), pm);
    assert.equal(speakerOf("nobody", null), null);
    assert.equal(speakerSub(pm), "十里亭驿");
    assert.equal(speakerSub(null), "");
    assert.equal(badgeChar(pm), "驿");
    assert.equal(badgeChar(null), "");
});

test("自动翻页：1.6 秒 + 每字 0.06 秒", () => {
    assert.equal(autoDelay(""), 1.6);
    assert.equal(autoDelay("一二三四五六七八九十"), 2.2);
});

test("追问分支能走到的动作：沿 goto 收集、去重", () => {
    assert.deepEqual(branchActions(DIALOGS, "postmaster_daughter"), ["quest.town1.note"]);
    assert.deepEqual(branchActions(DIALOGS, "postmaster_greet"), ["quest.main1.accept", "quest.town1.note"]);
    assert.deepEqual(branchActions(DIALOGS, "nope"), []);
});

test("已接的任务：接取选项和只通向它的追问都不显示，快捷键重新编号", () => {
    const ch = DIALOGS.postmaster_greet.choices!;
    // 主线已完成：只剩追问（编号 1，数据下标 1）和告辞
    const a = choiceRows(ch, { offered: x => x !== "quest.main1.accept", table: DIALOGS });
    assert.deepEqual(a.map(r => [r.text, r.key, r.index]), [["问问失踪的女儿", "1", 1], [BYE_TEXT, "Esc", -1]]);
    // 主线完成、驿站旧事也接了：只剩告辞
    const b = choiceRows(ch, { offered: () => false, table: DIALOGS });
    assert.deepEqual(b.map(r => r.text), [BYE_TEXT]);
    // 不传 table 时追问照常显示
    assert.equal(choiceRows(ch, { offered: () => false }).length, 2);
});

test("纯剧情的追问不受任务状态影响", () => {
    // hunter_village 分支里没有接取动作（offered 对非接取动作返回 true）
    const rows = choiceRows([{ text: "问问", goto: "hunter_village" }], { offered: x => !x.endsWith(".accept"), table: DIALOGS });
    assert.equal(rows[0].text, "问问");
});
