/**
 * ui/AreaBanner 的一次性提示排队（2.A 复核：读档提示在 start 期间发出，不能被第一帧的开局地名替换掉）。
 * 用假的 Laya（Text 只记文字和透明度）驱动真实的 AreaBanner 和 world/Areas。
 */
import { test, assert } from "./run.ts";
import { AreaBanner } from "../../src/ui/AreaBanner.ts";
import { placeAt, newPlaceInfo } from "../../src/world/Areas.ts";

class FakeText {
    text = ""; alpha = 1; width = 0;
    fontSize = 0; bold = false; color = ""; stroke = 0; strokeColor = ""; align = ""; mouseEnabled = true;
    pos() { } destroy() { }
}

function makeBanner(): AreaBanner {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = {
        Text: FakeText,
        stage: { width: 800, height: 600, addChild() { }, on() { }, offAllCaller() { } },
        Event: { RESIZE: "resize" },
    };
    try { return new AreaBanner(); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

/** 读 banner 当前小字行的文字和透明度 */
function sub(b: AreaBanner): { text: string; alpha: number } {
    return (b as any).sub;
}

const X = 100, Z = 100;
const placeName = placeAt(X, Z, newPlaceInfo()).placeName;

test("start 期间发出的提示：先显示开局地名，地名放完后显示提示，不被替换", () => {
    const b = makeBanner();
    b.hint("存档无法读取，已开始新游戏。原存档已备份");
    b.update(1 / 60, X, Z);
    assert.strictEqual(sub(b).text, placeName, "第一帧显示开局地名");
    // 地名：淡入 0.5 + 停留 2.2 + 淡出 1.0 = 3.7 秒
    for (let t = 0; t < 3.8; t += 1 / 60) b.update(1 / 60, X, Z);
    assert.strictEqual(sub(b).text, "存档无法读取，已开始新游戏。原存档已备份");
    for (let t = 0; t < 2; t += 1 / 60) b.update(1 / 60, X, Z);
    assert.strictEqual(sub(b).alpha, 1, "提示停留 4 秒，2 秒时仍完全显示");
});

test("多条提示按顺序各显示一次；放完后不再显示", () => {
    const b = makeBanner();
    b.update(1 / 60, X, Z);
    b.hint("甲");
    b.hint("乙");
    const seen: string[] = [];
    for (let t = 0; t < 20; t += 1 / 60) {
        b.update(1 / 60, X, Z);
        const s = sub(b).text;
        if (s !== seen[seen.length - 1]) seen.push(s);
    }
    assert.deepStrictEqual(seen, [placeName, "甲", "乙"]);
    assert.strictEqual(sub(b).alpha, 0);
});

test("提示显示期间走进别的地名：地名等提示放完再显示", () => {
    const b = makeBanner();
    b.update(1 / 60, X, Z);
    for (let t = 0; t < 3.8; t += 1 / 60) b.update(1 / 60, X, Z);
    b.hint("甲");
    b.update(1 / 60, X, Z);
    assert.strictEqual(sub(b).text, "甲");
    // 找一个不同小地名的位置
    const base = placeAt(X, Z, newPlaceInfo()).placeKey;
    let fx = X;
    for (let d = 50; d < 5000; d += 50) { if (placeAt(X + d, Z, newPlaceInfo()).placeKey !== base) { fx = X + d + 200; break; } }
    const other = placeAt(fx, Z, newPlaceInfo()).placeName;
    for (let t = 0; t < 1; t += 1 / 60) b.update(1 / 60, fx, Z);
    assert.strictEqual(sub(b).text, "甲", "提示没放完时不换地名");
    for (let t = 0; t < 6; t += 1 / 60) b.update(1 / 60, fx, Z);
    assert.strictEqual(sub(b).text, other, "提示放完后补上新地名");
});
