/**
 * 靠近提示框的文字（ui/panels/TalkPrompt 的 interactPromptText、interactButtonLabel）。
 */
import { test, assert } from "./run.ts";
import { interactButtonLabel, interactPromptText } from "../../src/ui/panels/TalkPrompt.ts";

test("靠近提示：电脑带「按 E」，手机只写动作", () => {
    assert.equal(interactPromptText({ action: "talk" }, false), "按 E 交谈");
    assert.equal(interactPromptText({ action: "talk" }, true), "交谈");
    assert.equal(interactPromptText({ action: "windmill" }, false), "按 E 打开宝箱");
    assert.equal(interactPromptText({ action: "tame" }, false), "按 E 驯服野马");
    assert.equal(interactPromptText({ action: "weatherStone" }, false), "按 E 查看天气预报");
});

test("靠近提示：风铃石激活过不提示；资源点按种类和素材名；家园写建筑名", () => {
    assert.equal(interactPromptText({ action: "waystone", waystoneActive: false }, false), "按 E 激活风铃石");
    assert.equal(interactPromptText({ action: "waystone", waystoneActive: true }, false), "");
    assert.equal(interactPromptText({ action: "resource", resourceKind: "chest" }, false), "按 E 打开宝箱");
    assert.equal(interactPromptText({ action: "resource", resourceKind: "herb", name: "车前草" }, false), "按 E 采集车前草");
    assert.equal(interactPromptText({ action: "resource", resourceKind: "rare", name: "" }, false), "按 E 采集");
    assert.equal(interactPromptText({ action: "home", name: "营火" }, false), "按 E 使用营火");
    assert.equal(interactPromptText({ action: "home" }, false), "按 E 家园");
});

test("靠近提示：水边提示钓鱼，钓鱼中、砍树、没有动作不显示", () => {
    assert.equal(interactPromptText({ action: "fish", fishing: false }, false), "按 E 钓鱼");
    assert.equal(interactPromptText({ action: "fish", fishing: true }, false), "");
    assert.equal(interactPromptText({ action: "chop" }, false), "");
    assert.equal(interactPromptText({ action: "none" }, false), "");
});

test("手机交互按钮：按动作给两三个字，其他是砍树", () => {
    assert.equal(interactButtonLabel("windmill"), "开宝箱");
    assert.equal(interactButtonLabel("weatherStone"), "看天气");
    assert.equal(interactButtonLabel("chop"), "砍树");
    assert.equal(interactButtonLabel("none"), "砍树");
});
