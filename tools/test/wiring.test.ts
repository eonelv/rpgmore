/**
 * 阶段 1 批次 C 接线的测试：SfxRouter 的事件 → 音效映射，CombatRules 把伤害来源传给主角、把拉弓回调转成事件。
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { SfxRouter, hitSfx } from "../../src/game/SfxRouter.ts";
import { CombatRules } from "../../src/game/combat/CombatRules.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";
import type { Vec2 } from "../../src/core/Types.ts";

function router() {
    const played: string[] = [];
    const r = new SfxRouter({ play: id => { played.push(id); return true; } });
    return { played, r };
}

test("SfxRouter：射箭类事件", () => {
    const { played, r } = router();
    try {
        events.emit("bowDraw", {});
        events.emit("arrowFired", { charge: 0, perfect: false });
        events.emit("arrowFired", { charge: 1.05, perfect: true });
        events.emit("chargeFull", {});
        assert.deepStrictEqual(played, ["bowDraw", "arrowRelease", "perfectShot", "chargeFull"]);
    } finally { r.destroy(); }
});

test("SfxRouter：命中和击杀，暴击优先于重击", () => {
    const { played, r } = router();
    try {
        const pos = { x: 0, z: 0 };
        events.emit("monsterHit", { kind: "wolf", pos, dmg: 10 });
        events.emit("monsterHit", { kind: "wolf", pos, dmg: 10, heavy: true });
        events.emit("monsterHit", { kind: "wolf", pos, dmg: 10, heavy: true, crit: true });
        events.emit("monsterKilled", { kind: "wolf", spawnId: null, pos });
        assert.deepStrictEqual(played, [
            "hit", "monsterHurt", "hitPierce", "monsterHurt", "hitCrit", "monsterHurt", "hit", "monsterDeath",
        ]);
        assert.strictEqual(hitSfx({}), "hit");
    } finally { r.destroy(); }
});

test("SfxRouter：受伤、升级、只有金币播拾取音；destroy 后不再响", () => {
    const { played, r } = router();
    events.emit("playerHurt", { dmg: 0, hpAfter: 300 });
    events.emit("levelUp", { level: 2 });
    events.emit("itemGained", { id: "gold", count: 5, source: "loot" });
    events.emit("itemGained", { id: "wood", count: 1, source: "loot" });
    r.destroy();
    events.emit("levelUp", { level: 3 });
    assert.deepStrictEqual(played, ["playerHurt", "levelUp", "coinPickup"]);
});

function rules(invulnerable = false) {
    const hurts: { dmg: number; from?: Vec2 }[] = [];
    const player = { invulnerable, hurt: (dmg: number, from?: Vec2) => { hurts.push({ dmg, from }); }, incomingHit() { } };
    const monsters = { hurtPlayer: null as ((dmg: number, from: Vec2) => void) | null, defender: null as any };
    const shooter = { onArrowFired: () => { }, onChargeFull: () => { }, onBowDraw: () => { } };
    const r = new CombatRules(player, monsters, shooter, () => playerStats(1));
    return { hurts, monsters, shooter, r };
}

test("CombatRules：扑咬和投石把来源位置传给主角；无敌时不扣血", () => {
    const a = rules();
    try {
        a.monsters.hurtPlayer!(12, { x: 3, z: -4 });
        a.r.takeHit(7, { x: 10, z: 20 });
        a.r.takeHit(0, { x: 1, z: 1 });
        assert.deepStrictEqual(a.hurts, [{ dmg: 12, from: { x: 3, z: -4 } }, { dmg: 7, from: { x: 10, z: 20 } }]);
    } finally { a.r.destroy(); }
    const b = rules(true);
    try {
        b.monsters.hurtPlayer!(12, { x: 3, z: -4 });
        assert.strictEqual(b.hurts.length, 0);
    } finally { b.r.destroy(); }
});

test("CombatRules：开始拉弓回调转成 bowDraw 事件", () => {
    const a = rules();
    let n = 0;
    const owner = {};
    events.on("bowDraw", owner, () => n++);
    try {
        a.shooter.onBowDraw();
        assert.strictEqual(n, 1);
    } finally { events.offAll(owner); a.r.destroy(); }
});

/**
 * 阶段 3 批次 A 接线（计划修订 #94）：元素切换的顺序、箭带的元素和叠层、E 键在 NPC 和砍树之间的优先级。
 * 这些是接线时最容易接反的几处，Game.ts 依赖 Laya 测不了，这里测它调用的纯函数。
 */
import { nextElement, NO_ELEMENT, stacksForShot } from "../../src/data/Elements.ts";
import { shotElement } from "../../src/game/actors/Charge.ts";
import { interactAction } from "../../src/game/actors/NpcManager.ts";

const ALL = new Set(["wind", "fire"]);

test("元素切换：无 → 风 → 火 → 无，循环一圈回到起点", () => {
    let e = NO_ELEMENT;
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { e = nextElement(e, ALL); seen.push(e); }
    assert.deepStrictEqual(seen, ["wind", "fire", "none", "wind"]);
});

test("箭带的元素和叠层：普攻 1 层，满蓄重击 3 层，无元素也写 1 层", () => {
    const normal = shotElement("wind", { charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false });
    assert.strictEqual(normal.element, "wind");
    assert.strictEqual(normal.elementStacks, 1);
    const heavy = shotElement("fire", { charge: 1.1, perfect: false, pierce: 1, skillMul: 1.5, crit: false, heavy: true, charged: true });
    assert.strictEqual(heavy.element, "fire");
    assert.strictEqual(heavy.elementStacks, 3);
    assert.strictEqual(stacksForShot(false), 1);
    assert.strictEqual(stacksForShot(true), 3);
    const none = shotElement("none", { charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false });
    assert.strictEqual(none.element, "none");
});

test("E 键优先级：靠近 NPC 交谈，对话开着时什么都不做，否则砍树", () => {
    assert.strictEqual(interactAction(true, false), "talk");
    assert.strictEqual(interactAction(true, true), "none");
    assert.strictEqual(interactAction(false, false), "chop");
    assert.strictEqual(interactAction(false, true), "none");
});
