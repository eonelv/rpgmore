/**
 * 场景迷雾（world/ExploreFog）的纯函数：遮罩跟随和平移、格子编号扫描、点亮后淡出、雾墙交界查找。
 * 设计数值用字面量：遮罩 ±256 米、每像素 4 米（128×128），淡出 1.5 秒，雾墙采样 8 米。
 */
import { test, assert, near } from "./run.ts";
import { FADE_TIME, FogMaskData, FogSource, MASK_SIZE, MASK_TEXEL, fadeStep, findWalls, maskOrigin } from "../../src/world/ExploreFog.ts";
import { placeKeyAt } from "../../src/world/Areas.ts";
import { spawnWorldPoint } from "../../src/world/WorldGen.ts";

const HOME = spawnWorldPoint();

/** 可控的迷雾来源 */
function source(lit: number[] = []): FogSource & { lit: Set<number>; light(k: number): void } {
    const s = {
        lit: new Set(lit), version: 0,
        isLit(k: number) { return s.lit.has(k); },
        light(k: number) { s.lit.add(k); s.version++; },
    };
    return s;
}

test("遮罩常量：128×128，每像素 4 米，淡出 1.5 秒", () => {
    assert.equal(MASK_SIZE, 128);
    assert.equal(MASK_TEXEL, 4);
    assert.equal(FADE_TIME, 1.5);
});

test("maskOrigin：主角周围 ±256 米，对齐 4 米", () => {
    assert.deepEqual(maskOrigin(300, 300), { x: 44, z: 44 });
    const o = maskOrigin(35, 53);
    assert.ok(Math.abs(o.x % 4) === 0 && Math.abs(o.z % 4) === 0);
    assert.ok(Math.abs(o.x + 256 - 35) <= 2 && Math.abs(o.z + 256 - 53) <= 2);
});

test("fadeStep：1.5 秒从 1 到 0，不会变负", () => {
    near(fadeStep(1, 0.75), 0.5, 1e-9);
    assert.equal(fadeStep(0.1, 1), 0);
    assert.equal(fadeStep(0, 1), 0);
});

test("FogMaskData：第一次 follow 平移，所有像素待查、都当有雾", () => {
    const d = new FogMaskData();
    assert.equal(d.follow(HOME.x, HOME.z), true);
    assert.equal(d.pendingCount, 128 * 128);
    assert.ok(d.alpha.every(a => a === 1));
    assert.equal(d.follow(HOME.x + 10, HOME.z), false, "走 10 米不平移");
});

test("FogMaskData.scan：按预算分帧查；点亮的格子直接透明，没点亮的有雾", () => {
    const home = placeKeyAt(HOME.x, HOME.z);
    const d = new FogMaskData(), fog = source([home]);
    d.follow(HOME.x, HOME.z);
    assert.equal(d.scan(fog, 100), 100);
    assert.equal(d.pendingCount, 128 * 128 - 100);
    d.scan(fog, Infinity);
    assert.equal(d.pendingCount, 0);
    // 中心像素在出生点格子里
    const c = 64 * 128 + 64;
    assert.equal(d.keys[c], home);
    assert.equal(d.alpha[c], 0);
    let fogged = 0;
    for (let i = 0; i < d.keys.length; i++) {
        assert.equal(d.alpha[i], d.keys[i] === home ? 0 : 1);
        if (d.alpha[i] === 1) fogged++;
    }
    assert.ok(fogged > 0, "512 米范围里有别的格子");
});

test("FogMaskData：点亮后 1.5 秒淡掉，其他格子不变", () => {
    const d = new FogMaskData(), fog = source([]);
    d.follow(HOME.x, HOME.z);
    d.scan(fog, Infinity);
    d.sync(fog);
    const home = placeKeyAt(HOME.x, HOME.z), c = 64 * 128 + 64;
    assert.equal(d.alpha[c], 1);
    fog.light(home);
    d.sync(fog);
    assert.equal(d.isFading, true);
    d.fade(0.75);
    near(d.alpha[c], 0.5, 1e-3);
    d.fade(0.8);
    assert.equal(d.alpha[c], 0);
    assert.equal(d.isFading, false);
    for (let i = 0; i < d.keys.length; i++) if (d.keys[i] !== home) assert.equal(d.alpha[i], 1);
});

test("FogMaskData：平移保留已查的格子和淡出进度，新露出的像素待查", () => {
    const d = new FogMaskData(), fog = source([]);
    d.follow(HOME.x, HOME.z);
    d.scan(fog, Infinity);
    const ox = d.originX, k = d.keys[64 * 128 + 64];
    assert.equal(d.follow(HOME.x + 100, HOME.z), true);
    assert.equal(d.originX, ox + 100);
    // 原来的中心像素现在往左挪了 25 格
    assert.equal(d.keys[64 * 128 + 64 - 25], k);
    assert.equal(d.pendingCount, 25 * 128, "右边新露出 25 列");
});

test("FogMaskData：传送到很远处等于重建", () => {
    const d = new FogMaskData(), fog = source([]);
    d.follow(HOME.x, HOME.z);
    d.scan(fog, Infinity);
    d.follow(HOME.x + 5000, HOME.z);
    assert.equal(d.pendingCount, 128 * 128);
});

test("FogMaskData：读档后变回没点亮的格子立刻有雾", () => {
    const home = placeKeyAt(HOME.x, HOME.z);
    const d = new FogMaskData(), fog = source([home]);
    d.follow(HOME.x, HOME.z);
    d.scan(fog, Infinity);
    fog.lit.clear(); fog.version++;
    d.sync(fog);
    assert.equal(d.alpha[64 * 128 + 64], 1);
});

test("findWalls：只在点亮和没点亮的格子交界上，近的优先、不超过上限", () => {
    // 假格子：x < 0 是 1 号（点亮），x ≥ 0 是 2 号（没点亮）
    const keyAt = (x: number) => (x < 0 ? 1 : 2);
    const walls = findWalls(4, 0, 40, 8, source([1]), keyAt, 100);
    assert.ok(walls.length > 0);
    for (const w of walls) {
        assert.equal(w.dir, 0, "交界线沿 z，墙都是 dir 0");
        assert.equal((w.ix + 1) * 8, 0, "墙在 x = 0");
    }
    assert.equal(findWalls(4, 0, 40, 8, source([1]), keyAt, 3).length, 3);
    assert.equal(findWalls(4, 0, 40, 8, source([1, 2]), keyAt).length, 0, "两边都点亮了就没有墙");
    assert.equal(findWalls(4, 0, 40, 8, source([]), keyAt).length, 0, "两边都没点亮也没有墙");
});
