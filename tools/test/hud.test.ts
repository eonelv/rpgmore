/**
 * ui/HudViews 的纯逻辑测试（任务 1.8）：生命条残影、灵息条淡出、受击方向角度、方向指示淡出、经验条比例。
 */
import { test, assert, near } from "./run.ts";
import {
    FullFade, GHOST_DECAY, GHOST_HOLD, GhostBar, HIT_DIR_LIFE, STAMINA_FADE, STAMINA_HOLD,
    hitDirAlpha, hitScreenAngle, levelLabel, xpFraction,
} from "../../src/ui/HudViews.ts";

const EPS = 1e-9;

test("残影：扣血后先停留，再按速度退到实际值", () => {
    const g = new GhostBar();
    g.reset(1);
    g.update(0.016, 0.6);
    near(g.value, 0.6, EPS);
    near(g.ghost, 1, EPS);
    g.update(GHOST_HOLD - 0.016 - 0.01, 0.6);   // 还在停留
    near(g.ghost, 1, EPS);
    g.update(0.11, 0.6);                         // 停留在这一帧中途结束，剩 0.1 秒消退
    near(g.ghost, 1 - GHOST_DECAY * 0.1, 1e-6);
    g.update(10, 0.6);
    near(g.ghost, 0.6, EPS);
});

test("残影：连续受击时残影保持最高位，停留重新计时", () => {
    const g = new GhostBar();
    g.reset(1);
    g.update(0.01, 0.8);
    g.update(GHOST_HOLD * 0.5, 0.8);   // 停留还没结束
    g.update(0.01, 0.5);               // 又挨了一下
    near(g.ghost, 1, EPS);
    g.update(GHOST_HOLD * 0.9, 0.5);
    near(g.ghost, 1, EPS, "停留应从最后一次受击重新计时");
});

test("残影：回血时直接跟上，不低于实际值", () => {
    const g = new GhostBar();
    g.reset(0.5);
    g.update(0.1, 0.7);
    near(g.ghost, 0.7, EPS);
    near(g.value, 0.7, EPS);
    g.update(0.1, 2);   // 超出范围按 1
    near(g.value, 1, EPS);
});

test("灵息：初始满时不显示；消耗时显示；回满后停留再淡出", () => {
    const f = new FullFade();
    f.update(0.016, 100, 100);
    assert.equal(f.alpha, 0);
    f.update(0.016, 80, 100);
    assert.equal(f.alpha, 1);
    f.update(STAMINA_HOLD - 0.01, 100, 100);
    assert.equal(f.alpha, 1);
    f.update(0.01 + STAMINA_FADE / 2, 100, 100);
    near(f.alpha, 0.5, 1e-6);
    f.update(STAMINA_FADE, 100, 100);
    assert.equal(f.alpha, 0);
});

test("灵息：淡出途中又消耗，立刻完全显示", () => {
    const f = new FullFade();
    f.update(0.1, 50, 100);
    f.update(STAMINA_HOLD + STAMINA_FADE * 0.5, 100, 100);
    assert.ok(f.alpha < 1 && f.alpha > 0);
    f.update(0.016, 99, 100);
    assert.equal(f.alpha, 1);
});

test("受击方向：yaw = 0 时镜头朝 -Z 看", () => {
    // 镜头在 +Z、朝 -Z：-Z 方向是屏幕上，+X 是屏幕右
    near(hitScreenAngle(0, -5, 0, 0, 0), -Math.PI / 2, EPS);   // 前方 → 屏幕上
    near(hitScreenAngle(5, 0, 0, 0, 0), 0, EPS);               // 右边 → 屏幕右
    near(Math.abs(hitScreenAngle(0, 5, 0, 0, 0)), Math.PI / 2, EPS);
    assert.ok(hitScreenAngle(0, 5, 0, 0, 0) > 0, "后方 → 屏幕下（Laya y 向下为正角）");
    near(Math.abs(hitScreenAngle(-5, 0, 0, 0, 0)), Math.PI, EPS);   // 左边 → 屏幕左
});

test("受击方向：转镜头 90° 后，世界方向跟着转", () => {
    // yaw = π/2：镜头在角色 +X 方向、朝 -X 看，-X 是屏幕上；屏幕右 = (cos, -sin) = (0, -1) 即 -Z
    near(hitScreenAngle(-5, 0, 0, 0, Math.PI / 2), -Math.PI / 2, 1e-9);
    near(hitScreenAngle(0, -5, 0, 0, Math.PI / 2), 0, 1e-9);
    // 相对主角位置计算
    near(hitScreenAngle(10, 3, 10, 8, 0), -Math.PI / 2, EPS);
});

test("受击方向：来源和主角重合时不显示", () => {
    assert.equal(hitScreenAngle(1, 1, 1, 1, 0.3), null);
});

test("方向指示：0.6 秒线性淡出", () => {
    near(hitDirAlpha(0), 1, EPS);
    near(hitDirAlpha(HIT_DIR_LIFE / 2), 0.5, EPS);
    assert.equal(hitDirAlpha(HIT_DIR_LIFE), 0);
    assert.equal(hitDirAlpha(HIT_DIR_LIFE * 2), 0);
});

test("经验条：普通、满级境界中、境界到上限", () => {
    near(xpFraction({ level: 3, xp: 10, xpNeeded: 40, realm: 0, maxed: false }, 200), 0.25, EPS);
    near(xpFraction({ level: 60, xp: 250, xpNeeded: 500, realm: 5, maxed: true }, 200), 0.5, EPS);
    assert.equal(xpFraction({ level: 60, xp: 0, xpNeeded: 500, realm: 200, maxed: true }, 200), 1);
    assert.equal(xpFraction({ level: 1, xp: 5, xpNeeded: 0, realm: 0, maxed: false }, 200), 0);
});

test("设计数值用字面量（计划修订 #51，1.8 复核建议）", () => {
    assert(GHOST_HOLD === 0.4, "残影停留 0.4 秒");
    assert(GHOST_DECAY === 0.8, "残影每秒退 0.8");
    assert(STAMINA_HOLD === 1.5, "灵息回满后停留 1.5 秒");
    assert(STAMINA_FADE === 0.3, "灵息淡出 0.3 秒");
    assert(HIT_DIR_LIFE === 0.6, "受击方向 0.6 秒");
});

test("等级文字：经验和所需经验取整，不出现小数", () => {
    const p = { level: 2, xp: 0.7, xpNeeded: 109.00000000000001, realm: 0, maxed: false };
    assert.strictEqual(levelLabel(p, 200), "等级 2  0/109");
    const q = { level: 30, xp: 12.9, xpNeeded: 1217.2182081771812, realm: 0, maxed: false };
    assert.strictEqual(levelLabel(q, 200), "等级 30  12/1217");
    assert.strictEqual(levelLabel({ level: 60, xp: 120.5, xpNeeded: 500.2, realm: 3, maxed: true }, 200), "境界 3  120/500");
    assert.strictEqual(levelLabel({ level: 60, xp: 0, xpNeeded: 0, realm: 200, maxed: true }, 200), "境界 200");
});
