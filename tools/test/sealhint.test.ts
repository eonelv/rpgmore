/**
 * 锁点外圈提示（game/explore/SealHint）：走到印章旁边提示一次，走远再回来再提示；到达过、没印章、有游泳的水圈不提示。
 * 1 格 = 2 米：内圈 6 米、厚 3 格的灌木圈外半径 12 米，"旁边"到 16 米，走远到 32 米以外才重新计。
 */
import { test, assert } from "./run.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";
import { SealHint, SealSpot, sealHintText } from "../../src/game/explore/SealHint.ts";

const BUSH: SealSpot = { id: "b", x: 0, z: 0, stamp: "bush", inner: 6, thickness: 3 };
const MOAT: SealSpot = { id: "m", x: 100, z: 0, stamp: "moat", inner: 6, thickness: 5 };

function make(spots: SealSpot[], mask = 0, reached: string[] = []) {
    const got: string[] = [];
    const h = new SealHint({ spots, mask: () => mask, reached: id => reached.indexOf(id) >= 0 });
    h.onHint = (_t, id) => got.push(id);
    return { h, got };
}

test("sealHint：文字说明原因、所需能力和获得地点", () => {
    assert.equal(sealHintText("bush", 0), "这圈密灌木砍不动，要用火箭烧开。你还没有火箭，火箭在赤枫丘获得");
    assert.equal(sealHintText("moat", 0), "这圈水太深，学会游泳才能游过去。你还没有游泳，游泳在明月湖获得");
    assert.equal(sealHintText("bush", ABILITY_BITS.fire), null, "有火箭：能烧开（批次 C 接上），不再提示");
    assert.equal(sealHintText("crackedRock", ABILITY_BITS.breakRock), null, "有破岩：满蓄重箭能碎裂岩，不再提示");
    assert.equal(sealHintText("moat", ABILITY_BITS.swim), null);
    assert.equal(sealHintText("none", 0), null);
});

test("sealHint：靠近提示一次，走远再回来再提示", () => {
    const { h, got } = make([BUSH]);
    h.check(30, 0); assert.deepEqual(got, []);       // 太远
    h.check(15, 0); assert.deepEqual(got, ["b"]);    // 旁边
    h.check(14, 0); assert.deepEqual(got, ["b"]);    // 不重复
    h.check(31, 0); h.check(15, 0); assert.deepEqual(got, ["b"]);   // 没走够远
    h.check(33, 0); h.check(15, 0); assert.deepEqual(got, ["b", "b"]);
});

test("sealHint：内圈里、到达过、有游泳的水圈不提示", () => {
    const a = make([BUSH]); a.h.check(3, 0); assert.deepEqual(a.got, []);
    const b = make([BUSH], 0, ["b"]); b.h.check(15, 0); assert.deepEqual(b.got, []);
    const c = make([MOAT], ABILITY_BITS.swim); c.h.check(118, 0); assert.deepEqual(c.got, []);
    const d = make([MOAT]); d.h.check(118, 0); assert.deepEqual(d.got, ["m"]);
});

test("sealHint：update 按 0.5 秒检查", () => {
    const { h, got } = make([BUSH]);
    h.update(0.1, 50, 0);            // 第一帧检查（远）
    h.update(0.1, 15, 0); assert.deepEqual(got, []);
    h.update(0.4, 15, 0); assert.deepEqual(got, ["b"]);
});
