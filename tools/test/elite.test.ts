/**
 * 精英词缀（任务 5.4，设计 09 §4）。测的是纯逻辑：抽取、静态效果、周期效果、结算函数。
 * 这些函数不依赖 Laya，直接构造普通对象当宿主（EliteHost / AffixMods 结构接口）。
 * MonsterManager 里的接线（召唤落点、毒云区域、闪现瞬移、击退门）在 monster.test 的全场景外，
 * 这里只验证它们调用的纯函数（召唤数量、免控、免疫、护盾吸收、闪现落点）。
 */
import { test, assert } from "./run.ts";
import {
    AffixMods, EliteController, EliteHost, absorbShield, applyStatic, blinkTarget,
    elementPassesImmunity, pickAffixes,
} from "../../src/game/actors/EliteAffixes.ts";
import {
    AFFIX_IDS, BERSERK_ATK_MUL, BLINK_DIST, REGEN_HP_FRAC, SHIELD_HP_FRAC, SUMMON_COUNT, SWIFT_MUL,
} from "../../src/data/EliteAffixes.ts";

/** 全默认的 mods（和 Monster.defaultMods 的相关字段一致：全无效果） */
function mods(): AffixMods {
    return { speedMul: 1, atkSpeedMul: 1, atkMul: 1, shield: 0, elementImmune: "", controlImmune: false };
}

/** 构造一个测试宿主 */
function host(maxHp: number, hp = maxHp): EliteHost {
    return { hp, stats: { maxHp }, mods: mods() };
}

// ── 迅捷 ──

test("迅捷：移速、攻速 ×1.4", () => {
    const m = mods();
    applyStatic(["swift"], m);
    assert.equal(m.speedMul, 1.4);
    assert.equal(m.atkSpeedMul, 1.4);
    assert.equal(SWIFT_MUL, 1.4);
});

// ── 狂暴 ──

test("狂暴：生命低于 30% 时攻击 ×1.8，否则 1", () => {
    const ctrl = new EliteController(["berserk"]);
    const h = host(100, 31);            // 31% 不触发
    ctrl.update(h, 0.016, false);
    assert.equal(h.mods.atkMul, 1);
    h.hp = 29;                          // 29% 触发
    ctrl.update(h, 0.016, false);
    assert.equal(h.mods.atkMul, BERSERK_ATK_MUL);
    assert.equal(h.mods.atkMul, 1.8);
});

// ── 护盾 ──

test("护盾：每 10 秒获得 20% 最大生命的护盾", () => {
    const ctrl = new EliteController(["shield"]);
    const h = host(200);
    ctrl.update(h, 9, false);           // 不到 10 秒，还没有盾
    assert.equal(h.mods.shield, 0);
    ctrl.update(h, 1, false);           // 满 10 秒
    assert.equal(h.mods.shield, 200 * SHIELD_HP_FRAC);
    assert.equal(h.mods.shield, 40);
});

test("护盾：雷伤对护盾 ×2，普通伤害 1:1", () => {
    const m = mods();
    m.shield = 40;
    // 10 点火伤：扣 10 点盾，打空
    assert.equal(absorbShield(m, 10, "fire"), 0);
    assert.equal(m.shield, 30);
    // 10 点雷伤：扣 20 点盾（×2），打空
    assert.equal(absorbShield(m, 10, "thunder"), 0);
    assert.equal(m.shield, 10);
    // 10 点雷伤：盾只剩 10，挡掉 5 点雷伤（消耗 10 盾），剩 5 点雷伤打到血上
    const leftover = absorbShield(m, 10, "thunder");
    assert.equal(m.shield, 0);
    assert.equal(leftover, 5);
});

// ── 再生 ──

test("再生：每秒回 2% 最大生命；燃烧时不回", () => {
    const ctrl = new EliteController(["regen"]);
    const h = host(100, 50);
    ctrl.update(h, 1, true);            // 燃烧中：这一跳不回
    assert.equal(h.hp, 50);
    ctrl.update(h, 1, false);           // 不燃烧：回 2%
    assert.equal(h.hp, 50 + 100 * REGEN_HP_FRAC);
    assert.equal(h.hp, 52);
});

// ── 闪现 ──

test("闪现：每 6 秒触发一次", () => {
    const ctrl = new EliteController(["blink"]);
    const h = host(100);
    assert.equal(ctrl.update(h, 5, false).blink, false);
    assert.equal(ctrl.update(h, 1, false).blink, true);     // 满 6 秒
    assert.equal(ctrl.update(h, 5, false).blink, false);
    assert.equal(ctrl.update(h, 1, false).blink, true);     // 再 6 秒
});

test("闪现落点：身后 2 米可走就落身后，否则落身前", () => {
    // 怪在 (0,0)，玩家在 (0,5)：身后 = 玩家再往 +z 2 米 = (0,7)
    const behind = blinkTarget({ x: 0, z: 0 }, { x: 0, z: 5 }, () => true);
    assert.deepEqual(behind, { x: 0, z: 7 });
    assert.equal(BLINK_DIST, 2);
    // 身后不可走（z>6 挡住），落身前 = (0,3)
    const front = blinkTarget({ x: 0, z: 0 }, { x: 0, z: 5 }, (_x, z) => z <= 6);
    assert.deepEqual(front, { x: 0, z: 3 });
    // 两边都不可走：这一帧不闪
    assert.equal(blinkTarget({ x: 0, z: 0 }, { x: 0, z: 5 }, () => false), null);
});

// ── 召唤 ──

test("闪现、召唤：不在战斗中不计时（combatDt = 0）", () => {
    const blink = new EliteController(["blink"]);
    const summon = new EliteController(["summon"]);
    const h = host(100);
    // 第四个参数是战斗中的时间：传 0 表示没在追击或主角倒地，计时不推进
    assert.equal(blink.update(h, 100, false, 0).blink, false);
    assert.equal(summon.update(h, 100, false, 0).summon, 0);
    // 进入战斗后从 0 开始累计，不会瞬间触发
    assert.equal(blink.update(h, 0.016, false, 5).blink, false);
    assert.equal(summon.update(h, 0.016, false, 11).summon, 0);
});

test("召唤：每 12 秒召唤 2 只", () => {
    const ctrl = new EliteController(["summon"]);
    const h = host(100);
    assert.equal(ctrl.update(h, 11, false).summon, 0);
    assert.equal(ctrl.update(h, 1, false).summon, SUMMON_COUNT);
    assert.equal(ctrl.update(h, 1, false).summon, 0);
    assert.equal(SUMMON_COUNT, 2);
});

// ── 坚韧 ──

test("坚韧：免控标志写进 mods", () => {
    const m = mods();
    assert.equal(m.controlImmune, false);        // 普通怪：可击退
    applyStatic(["tough"], m);
    assert.equal(m.controlImmune, true);         // 坚韧：Monster.knockback 读这个标志直接返回（elite2.test 测真实拦截）
});

// ── 元素护体 ──

test("元素护体：免疫该元素，不免疫别的", () => {
    const m = mods();
    applyStatic(["wardFire"], m);
    assert.equal(m.elementImmune, "fire");
    assert.equal(elementPassesImmunity(m, "fire"), false);  // 火伤被免疫
    assert.equal(elementPassesImmunity(m, "ice"), true);    // 冰伤照常
    assert.equal(elementPassesImmunity(m, undefined), true);// 物理照常
});

test("元素护体：普通怪不免疫任何元素", () => {
    const m = mods();
    assert.equal(elementPassesImmunity(m, "fire"), true);
    assert.equal(elementPassesImmunity(m, "thunder"), true);
});

// ── 抽取确定性 ──

test("抽取：同一刷怪点同一序号同一次刷出，结果相同", () => {
    const a = pickAffixes("camp_a", 0, 0);
    const b = pickAffixes("camp_a", 0, 0);
    assert.deepEqual(a, b);
});

test("抽取：不同刷出次数结果不同（同一怪复活后换词缀）", () => {
    // 连续几次 generation 里至少有一对不同（确定性但会变）
    const seen = new Set<string>();
    for (let g = 0; g < 6; g++) seen.add(pickAffixes("camp_b", 0, g).join(","));
    assert.ok(seen.size > 1, "不同 generation 应抽出不同词缀组合");
});

test("抽取：数量 1~2，不重复，都是合法词缀", () => {
    for (let g = 0; g < 50; g++) {
        const a = pickAffixes("camp_c", g % 3, g);
        assert.ok(a.length >= 1 && a.length <= 2, `数量应为 1~2，实际 ${a.length}`);
        assert.equal(new Set(a).size, a.length);        // 不重复
        for (const id of a) assert.ok(AFFIX_IDS.includes(id), `非法词缀 ${id}`);
    }
});

test("抽取：不同刷怪点 id 结果不同", () => {
    // 同样的序号和次数、只有刷怪点 id 不同：结果必须不同（确定性，直接断言具体内容）
    assert.deepEqual(pickAffixes("camp_x", 0, 0), ["wardThunder", "berserk"]);
    assert.deepEqual(pickAffixes("camp_y", 0, 0), ["shield"]);
});

test("抽取：字面量快照（固定的刷怪点、序号、刷出次数）", () => {
    // 改抽取算法或词缀池顺序会让这些变；变了要确认是有意的再更新快照
    assert.deepEqual(pickAffixes("camp_a", 0, 0), ["wardFire", "tough"]);
    assert.deepEqual(pickAffixes("camp_a", 1, 0), ["blink", "tough"]);
    assert.deepEqual(pickAffixes("camp_a", 0, 1), ["regen", "swift"]);
    assert.deepEqual(pickAffixes("camp_b", 2, 3), ["wardWind"]);
    assert.deepEqual(pickAffixes("", 0, 0), ["summon", "wardIce"]);
});
