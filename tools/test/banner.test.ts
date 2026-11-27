/**
 * ui/AreaBanner 测试。2.7a 起 AreaBanner 只显示地名（一次性提示 hint 和它的队列移到 ui/kit/Toast，计划修订 #73），
 * 这里确认地名横幅的行为：开局显示、淡入停留淡出、换小地名再显示、没有 hint 接口。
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

/** 读 banner 的大字和小字 */
function title(b: AreaBanner): { text: string; alpha: number } { return (b as any).title; }
function sub(b: AreaBanner): { text: string; alpha: number } { return (b as any).sub; }

const X = 100, Z = 100;
const start = placeAt(X, Z, newPlaceInfo());
const F = 1 / 60;
function run(b: AreaBanner, sec: number, x = X, z = Z) { for (let t = 0; t < sec - 1e-9; t += F) b.update(F, x, z); }

/** 同一个区域里、离 (X, Z) 最近的另一个小地名的位置（往 +x 方向找，再往里走 200 米确保整个身位都在里面） */
function otherPlace(): { x: number; name: string; area: number } {
    for (let d = 50; d < 5000; d += 50) {
        const p = placeAt(X + d, Z, newPlaceInfo());
        if (p.placeKey !== start.placeKey) {
            const q = placeAt(X + d + 200, Z, newPlaceInfo());
            return { x: X + d + 200, name: q.placeName, area: q.area.key };
        }
    }
    throw new Error("找不到别的小地名");
}

test("开局显示区域名和小地名；淡入 0.5、停留 2.2、淡出 1.0 秒后消失", () => {
    const b = makeBanner();
    b.update(F, X, Z);
    assert.equal(title(b).text, start.areaName);
    assert.equal(sub(b).text, start.placeName);
    run(b, 1);
    assert.equal(sub(b).alpha, 1, "1 秒时完全显示");
    run(b, 2.5);
    assert.ok(sub(b).alpha > 0 && sub(b).alpha < 1, "3.5 秒时在淡出");
    run(b, 0.3);
    assert.equal(sub(b).alpha, 0, "3.7 秒后消失");
    assert.equal(b.area, `${start.areaName} · ${start.placeName}`);
});

test("走进别的小地名：再显示一次；同一个地方不重复显示", () => {
    const b = makeBanner();
    run(b, 4);
    run(b, 2);
    assert.equal(sub(b).alpha, 0, "原地不动不再显示");
    const o = otherPlace();
    run(b, 0.6, o.x, Z);
    assert.equal(sub(b).text, o.name);
    assert.equal(sub(b).alpha, 1);
});

test("hint 已移除（提示改用 ui/kit/Toast）", () => {
    const b = makeBanner();
    assert.equal((b as any).hint, undefined);
    assert.equal((b as any).hints, undefined);
});
