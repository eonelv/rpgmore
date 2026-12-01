/**
 * 风车顶的宝箱（game/explore/Windmill）：风箭射中放下吊篮、别的箭只提示、落地后在宝箱旁边打开、背包满不打开、存档。
 */
import { test, assert } from "./run.ts";
import { Windmill, WindmillTarget } from "../../src/game/explore/Windmill.ts";

function host() {
    const list: WindmillTarget[] = [];
    return { list, addArrowTarget: (t: WindmillTarget) => { list.push(t); }, removeArrowTarget: (t: WindmillTarget) => { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); } };
}

function mill(grant: () => boolean = () => true, arrows = host()) {
    return { m: new Windmill({ x: 100, z: 200, arrows, grant, ground: () => 5 }), arrows };
}

test("风车：箭靶在中心上方 3 米；吊篮、宝箱在东边 2.4 米", () => {
    const { m, arrows } = mill();
    assert.equal(arrows.list.length, 1);
    assert.equal(m.target.centerY, 8);
    assert.equal(m.chestX, 102.4);
    assert.equal(m.chestZ, 200);
});

test("风车：火箭、无元素箭只提示（4 秒一次），燃烧跳伤不算；风箭射中开始放吊篮，箭靶撤掉", () => {
    const { m, arrows } = mill();
    let hints = 0, starts = 0;
    m.onHint = () => hints++;
    m.onStart = () => starts++;
    m.target.onArrowHit(10, { amount: 10, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "fire", elementStacks: 1 });
    m.target.onArrowHit(10, { amount: 10, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 } });
    assert.equal(hints, 1);
    m.update(4);
    m.arrowHit("none");
    assert.equal(hints, 2);
    m.target.onArrowHit(3, { amount: 3, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "wind", elementStacks: 0 });
    assert.equal(m.state, "idle");
    m.target.onArrowHit(10, { amount: 10, crit: false, heavy: false, charged: false, dir: { x: 1, z: 0 }, element: "wind", elementStacks: 1 });
    assert.equal(m.state, "lowering");
    assert.equal(starts, 1);
    assert.equal(arrows.list.length, 0);
    assert.equal(m.spinning, true);
});

test("风车：3 秒落地；落地前打不开，落地后宝箱 2.5 米内能开，远了不行", () => {
    const { m } = mill();
    let lowered = 0;
    m.onLowered = () => lowered++;
    m.arrowHit("wind");
    m.update(1.5);
    assert.equal(m.lowered01, 0.5);
    assert.equal(m.canOpen(102.4, 200), false);
    m.update(1.5);
    assert.equal(m.state, "lowered");
    assert.equal(lowered, 1);
    assert.equal(m.canOpen(102.4, 202.4), true);
    assert.equal(m.canOpen(102.4, 203), false);
});

test("风车：背包满（grant 返回 false）不打开，下次能开；开过不能再开", () => {
    let full = true, got = 0;
    const { m } = mill(() => { if (full) return false; got++; return true; });
    let opened = 0;
    m.onOpened = () => opened++;
    m.arrowHit("wind");
    m.update(3);
    assert.equal(m.open(), false);
    assert.equal(m.state, "lowered");
    full = false;
    assert.equal(m.open(), true);
    assert.equal(m.state, "opened");
    assert.equal(m.open(), false);
    assert.equal(got, 1);
    assert.equal(opened, 1);
    assert.equal(m.canOpen(102.4, 200), false);
});

test("风车存档：放到一半存成已落地；读档恢复箭靶；坏数据按新存档", () => {
    const { m } = mill();
    m.arrowHit("wind");
    m.update(1);
    assert.deepEqual(m.serialize(), { v: 1, state: "lowered" });

    const b = mill();
    b.m.deserialize({ v: 1, state: "lowered" });
    assert.equal(b.m.state, "lowered");
    assert.equal(b.arrows.list.length, 0);
    b.m.deserialize({ v: 1, state: "bogus" as never });
    assert.equal(b.m.state, "idle");
    assert.equal(b.arrows.list.length, 1);
    b.m.deserialize(undefined);
    assert.equal(b.m.state, "idle");
    assert.equal(b.arrows.list.length, 1);
    b.m.deserialize({ v: 1, state: "opened" });
    assert.equal(b.m.state, "opened");
    assert.equal(b.arrows.list.length, 0);
    b.m.destroy();
    assert.equal(b.arrows.list.length, 0);
});
