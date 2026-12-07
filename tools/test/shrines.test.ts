/**
 * 神龛（game/explore/Shrines）和锁点奖励（game/explore/SpotRewards），任务 5.12。
 * - 神龛：到达过就激活，每座灵息上限 +10，写进灵息对象，发 shrineActivated；存档 "shrines"，旧存档没有这个键按空处理
 * - 锁点奖励：按 reward 发宝箱、紫装、剧情碎片、符文（注入回调）；背包满走出去再回来重试；存档 "spotRewards"
 * - 隐藏宝箱：需要灵视的宝箱锁点，灵视开着才看得见、才能领
 */
import { test, assert } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";
import { Shrines, shrineStaminaMax, shrineActivatedText } from "../../src/game/explore/Shrines.ts";
import { SpotRewards, RewardSpotRef, SpotRewardSink, isHiddenChest, spotReward, spotRewardText } from "../../src/game/explore/SpotRewards.ts";
import { SHRINE_STAMINA_BONUS, SPOT_REWARDS } from "../../src/data/Explore.ts";
import { LOCK_LAYOUT } from "../scene/layout311.ts";
import { LOCK_LAYOUT as LOCK_LAYOUT_5 } from "../scene/layout5.ts";

const SHRINE_SPOTS = [
    { id: "s1", kind: "shrine" as const },
    { id: "s2", kind: "shrine" as const },
    { id: "c1", kind: "chest" as const },
];

test("shrines：数值和文字", () => {
    assert.equal(SHRINE_STAMINA_BONUS, 10);
    assert.equal(shrineStaminaMax(0), 100);
    assert.equal(shrineStaminaMax(4), 140);
    assert.equal(shrineActivatedText(110), "神龛激活了：灵息上限 +10（现在 110）");
});

test("shrines：到达过才激活，上限 +10 并回满，发 shrineActivated，不重复", () => {
    const reached = new Set<string>();
    const st = new Stamina();
    st.value = 30;
    const sh = new Shrines({ spots: SHRINE_SPOTS, reached: id => reached.has(id), stamina: st });
    const got: string[] = [];
    const evs: number[] = [];
    sh.onActivated = (id, max) => got.push(id + ":" + max);
    const ctx = {};
    events.on("shrineActivated", ctx, e => evs.push(e.newMax));
    try {
        assert.deepEqual(sh.ids, ["s1", "s2"]);
        sh.update();
        assert.equal(sh.count, 0);
        assert.equal(st.max, 100);
        reached.add("s1"); reached.add("c1");
        sh.update(); sh.update();
        assert.deepEqual(got, ["s1:110"]);
        assert.deepEqual(evs, [110]);
        assert.equal(st.max, 110);
        assert.equal(st.value, 110);
        reached.add("s2");
        sh.update();
        assert.equal(sh.staminaMax, 120);
        assert.equal(st.max, 120);
        assert.equal(sh.activate("c1"), false);   // 不是神龛
        assert.equal(sh.activate("s1"), false);   // 已激活
    } finally {
        events.offAll(ctx);
    }
});

test("shrines：存档往返；旧存档没有键按空；未知 id 保留并算上限；读档不发事件、压当前值", () => {
    const st = new Stamina();
    const a = new Shrines({ spots: SHRINE_SPOTS, reached: () => true, stamina: st });
    a.update();
    assert.deepEqual(a.serialize(), { v: 1, active: ["s1", "s2"] });

    const st2 = new Stamina();
    const b = new Shrines({ spots: SHRINE_SPOTS, reached: () => false, stamina: st2 });
    let n = 0;
    b.onActivated = () => n++;
    b.deserialize({ v: 1, active: ["s2", "gone", 5 as unknown as string] });
    assert.equal(b.count, 2);
    assert.equal(st2.max, 120);
    assert.equal(b.isActive("s2"), true);
    assert.deepEqual(b.serialize(), { v: 1, active: ["gone", "s2"] });
    assert.equal(n, 0);

    st2.value = 120;
    b.deserialize(undefined);
    assert.equal(b.count, 0);
    assert.equal(st2.max, 100);
    assert.equal(st2.value, 100);
    b.deserialize({ v: 9, active: ["s1"] } as never);
    assert.equal(b.count, 0);

    // 换灵息对象时写入当前上限
    b.deserialize({ v: 1, active: ["s1"] });
    const st3 = new Stamina();
    b.setStamina(st3);
    assert.equal(st3.max, 110);
});

test("shrines：旧存档到过神龛、没有 shrines 键时，读档后第一帧补激活", () => {
    const st = new Stamina();
    const sh = new Shrines({ spots: SHRINE_SPOTS, reached: id => id === "s2", stamina: st });
    sh.deserialize(undefined);
    let got = "";
    sh.onActivated = id => { got = id; };
    sh.update();
    assert.equal(got, "s2");
    assert.equal(st.max, 110);
});

test("shrines：场景里摆好的 4 座神龛都是 shrine 种类、shrine 奖励", () => {
    const ids = LOCK_LAYOUT.filter(e => e.props.kind === "shrine").map(e => e.props.spotId + ":" + e.props.reward);
    assert.deepEqual(ids, [
        "changfeng_bushHollow:shrine", "changfeng_floatStone:shrine", "chifeng_bushMaze:shrine", "chifeng_glideLanding:shrine",
    ]);
    const sh = new Shrines({
        spots: LOCK_LAYOUT.map(e => ({ id: e.props.spotId as string, kind: e.props.kind as never })), reached: () => true,
    });
    sh.update();
    assert.equal(sh.staminaMax, 140);
});

// ───────────────────────── 锁点奖励 ─────────────────────────

const SPOTS: RewardSpotRef[] = [
    { id: "isle", x: 0, z: 0, kind: "chest", reward: "lockChest", needs: ["swim"] },
    { id: "cellar", x: 100, z: 0, kind: "chest", reward: "purpleGear", needs: ["fire", "spiritSight"] },
    { id: "well", x: 200, z: 0, kind: "lore", reward: "lore_stationTale1", needs: ["spiritSight"] },
    { id: "cave", x: 300, z: 0, kind: "chest", reward: "skillRune", needs: ["climb"] },
    { id: "rock", x: 400, z: 0, kind: "chest", reward: "legendaryAffixRecipe", needs: ["breakRock"] },
    { id: "shrine", x: 500, z: 0, kind: "shrine", reward: "shrine", needs: ["fire"] },
    { id: "mill", x: 600, z: 0, kind: "chest", reward: "tutorialBlueTrinket", needs: ["wind"] },
    { id: "odd", x: 700, z: 0, kind: "chest", reward: "nope", needs: [] },
];

function make(opts: { reached?: string[]; sight?: boolean; bagFull?: boolean; rune?: boolean } = {}) {
    const log: string[] = [];
    const state = { sight: !!opts.sight, bagFull: !!opts.bagFull, reached: new Set(opts.reached ?? SPOTS.map(s => s.id)) };
    const sink: SpotRewardSink = {
        chest: (s, src) => { log.push("chest:" + s.id + ":" + src); return true; },
        gear: (s, q) => { if (state.bagFull) { log.push("full:" + s.id); return false; } log.push("gear:" + s.id + ":" + q); return true; },
        lore: (lore, name) => { log.push("lore:" + lore + ":" + name); return true; },
    };
    if (opts.rune) sink.rune = (r, s) => { log.push("rune:" + s.id + ":" + r); return true; };
    const r = new SpotRewards({ spots: SPOTS, reached: id => state.reached.has(id), sightActive: () => state.sight, sink });
    const claimed: string[] = [];
    r.onClaimed = (id, rw) => claimed.push(id + ":" + rw.type);
    return { r, log, state, claimed };
}

test("spotRewards：奖励表和隐藏宝箱判定", () => {
    assert.equal(spotReward({ reward: "shrine" }), null);
    assert.equal(spotReward({ reward: "tutorialBlueTrinket" }), null);
    assert.equal(spotReward({ reward: "nope" }), null);
    assert.equal(spotReward({ reward: "toString" }), null);
    assert.deepEqual(spotReward({ reward: "purpleGear" }), { type: "gear", quality: "purple" });
    assert.deepEqual(SPOT_REWARDS.skillRune, { type: "rune", runeId: "backleap_doubleJump" });
    assert.equal(isHiddenChest({ kind: "chest", needs: ["fire", "spiritSight"] }), true);
    assert.equal(isHiddenChest({ kind: "lore", needs: ["spiritSight"] }), false);
    assert.equal(isHiddenChest({ kind: "chest", needs: ["swim"] }), false);
    // 场景里每个锁点的 reward 都在表里（layout311 + 5.18 的 layout5）
    for (const e of [...LOCK_LAYOUT, ...LOCK_LAYOUT_5]) assert.ok(Object.prototype.hasOwnProperty.call(SPOT_REWARDS, e.props.reward as string), e.name);
});

test("spotRewards：到达过、走到半径内发奖，只发一次；没到达过不发", () => {
    const { r, log, claimed } = make({ reached: ["well"] });
    r.update(0, 0);
    assert.deepEqual(log, []);                 // isle 没到达过
    r.update(201, 1);
    assert.deepEqual(log, ["lore:lore_stationTale1:驿站旧事 1"]);
    r.update(200, 0);
    assert.deepEqual(claimed, ["well:lore"]);
    assert.deepEqual(r.loreIds(), ["lore_stationTale1"]);
    r.update(204, 0);   // 半径 3 米外
    r.update(200, 0);
    assert.equal(log.length, 1);
});

test("spotRewards：宝箱、神龛和风车不归这里、查不到的编号不发", () => {
    const { r, log } = make();
    r.update(0, 0); r.update(500, 0); r.update(600, 0); r.update(700, 0);
    assert.deepEqual(log, ["chest:isle:lockChest"]);
    assert.deepEqual(r.chests.map(c => c.id), ["isle", "cellar", "cave", "rock"]);
    assert.equal(r.isClaimed("isle"), true);
    assert.equal(r.chests[0].claimed, true);
});

test("spotRewards：背包满不领，站着不重试，走出去再回来重试", () => {
    const { r, log, state } = make({ sight: true, bagFull: true });
    r.update(100, 0); r.update(100, 0);
    assert.deepEqual(log, ["full:cellar"]);
    state.bagFull = false;
    r.update(101, 0);
    assert.deepEqual(log, ["full:cellar"]);
    r.update(110, 0); r.update(100, 0);
    assert.deepEqual(log, ["full:cellar", "gear:cellar:purple"]);
    assert.equal(r.isClaimed("cellar"), true);
});

test("spotRewards：隐藏宝箱灵视关着看不见、领不到，打开灵视后能领", () => {
    const { r, log, state } = make();
    assert.deepEqual(r.hiddenChestIds(), ["cellar"]);
    r.update(100, 0);
    assert.deepEqual(log, []);
    assert.equal(r.chests[1].visible, false);
    assert.equal(r.chestVisible("cellar"), false);
    assert.equal(r.chestVisible("isle"), true);
    state.sight = true;
    assert.equal(r.chestVisible("cellar"), true);
    r.update(100, 0);
    assert.equal(r.chests[1].visible, true);
    assert.deepEqual(log, ["gear:cellar:purple"]);
    state.sight = false;
    r.update(0, 50);
    assert.equal(r.chests[1].visible, false);
    assert.equal(r.chests[1].claimed, true);
});

test("spotRewards：符文和传说图纸没有回调时不发、不记已领；给了回调后能领", () => {
    const a = make();
    a.r.update(300, 0); a.r.update(400, 0);
    assert.deepEqual(a.log, []);
    assert.equal(a.r.isClaimed("cave"), false);
    const b = make({ rune: true });
    b.r.update(300, 0);
    assert.deepEqual(b.log, ["rune:cave:backleap_doubleJump"]);
    assert.deepEqual(b.claimed, ["cave:rune"]);
});

test("spotRewards：存档往返；旧存档没有键按都没领；未知 id 保留；读档不调回调", () => {
    const a = make();
    a.r.update(0, 0); a.r.update(200, 0);
    assert.deepEqual(a.r.serialize(), { v: 1, claimed: ["isle", "well"] });

    const b = make();
    b.r.deserialize({ v: 1, claimed: ["isle", "gone", 3 as unknown as string] });
    assert.equal(b.r.chests[0].claimed, true);
    assert.deepEqual(b.r.serialize(), { v: 1, claimed: ["gone", "isle"] });
    assert.deepEqual(b.claimed, []);
    b.r.update(0, 0);
    assert.deepEqual(b.log, []);

    b.r.deserialize(undefined);
    assert.equal(b.r.chests[0].claimed, false);
    b.r.update(0, 0);
    assert.deepEqual(b.log, ["chest:isle:lockChest"]);
    b.r.deserialize({ v: 2, claimed: ["isle"] } as never);
    assert.equal(b.r.isClaimed("isle"), false);
});

test("spotRewards（5.6b 鹰眼「洞察」）：灵视关着，revealed 为真时隐藏宝箱看得见、能领；为假时看不见", () => {
    const log: string[] = [];
    const state = { reveal: false };
    const sink: SpotRewardSink = {
        chest: (s, src) => { log.push("chest:" + s.id + ":" + src); return true; },
        gear: (s, q) => { log.push("gear:" + s.id + ":" + q); return true; },
        lore: (lore, name) => { log.push("lore:" + lore + ":" + name); return true; },
    };
    const r = new SpotRewards({
        spots: SPOTS, reached: () => true, sightActive: () => false,
        revealed: (x, z) => state.reveal && x === 100 && z === 0, sink,
    });
    r.update(100, 0);
    assert.deepEqual(log, []);
    assert.equal(r.chests[1].visible, false);
    state.reveal = true;
    r.update(100, 0);
    assert.equal(r.chests[1].visible, true);
    assert.deepEqual(log, ["gear:cellar:purple"]);
    state.reveal = false;
    r.update(0, 50);
    assert.equal(r.chests[1].visible, false);
    assert.equal(r.chests[1].claimed, true);
});

test("spotRewards（5.18 偏差 4）：ability 奖励调 sink.ability；没有回调不发；摘星峰顶给滑翔", () => {
    assert.deepEqual(SPOT_REWARDS.ability_glide, { type: "ability", abilityId: "glide" });
    assert.deepEqual(spotReward({ reward: "ability_glide" }), { type: "ability", abilityId: "glide" });
    assert.equal(spotRewardText({ type: "ability", abilityId: "glide" }), "得到了新的能力");
    const peak = LOCK_LAYOUT_5.find(e => e.props.spotId === "canglong_peakTop");
    assert.ok(peak);
    assert.equal(peak!.props.reward, "ability_glide");

    const spots: RewardSpotRef[] = [{ id: "peak", x: 0, z: 0, kind: "chest", reward: "ability_glide", needs: [] }];
    const base: SpotRewardSink = { chest: () => true, gear: () => true, lore: () => true };
    // 没有 ability 回调：不发、不记已领
    const a = new SpotRewards({ spots, reached: () => true, sink: base });
    a.update(0, 0);
    assert.equal(a.isClaimed("peak"), false);
    // 有回调：模拟 Abilities.grant 的去重，只第一次真正授予
    const owned = new Set<string>();
    const gained: string[] = [];
    const grant = (id: string) => { if (!owned.has(id)) { owned.add(id); gained.push(id); } return true; };
    const b = new SpotRewards({ spots, reached: () => true, sink: { ...base, ability: id => grant(id) } });
    const claimed: string[] = [];
    b.onClaimed = (id, rw) => claimed.push(id + ":" + rw.type);
    b.update(0, 0); b.update(0, 0); b.update(10, 0); b.update(0, 0);
    assert.deepEqual(gained, ["glide"]);
    assert.deepEqual(claimed, ["peak:ability"]);
    assert.equal(b.isClaimed("peak"), true);
    // main6 老人随后再授予一次（保底）：已经有了，不再算获得
    grant("glide");
    assert.deepEqual(gained, ["glide"]);
    // 已经从老人那里拿到滑翔的玩家走到峰顶：回调返回 true，记为已领，不重复获得
    const c = new SpotRewards({ spots, reached: () => true, sink: { ...base, ability: id => grant(id) } });
    c.update(0, 0);
    assert.equal(c.isClaimed("peak"), true);
    assert.deepEqual(gained, ["glide"]);
});
