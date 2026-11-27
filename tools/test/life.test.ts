/**
 * 任务 1.7 的单元测试：game/actors/PlayerLife.ts（脱战回血、药瓶、死亡、遗落标记、生命上限随等级、存档）。
 * 主角和钱包用假对象（假主角模仿 Player.hurt 的死亡规则），显示用假的 MarkerView。
 * 设计数值（5 秒、3%、3 格、40%、10%、10 分钟、3 米）用字面量断言（实现计划 §3.4、计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { events } from "../../src/core/GameEvents.ts";
import { DEATH_GOLD_LOSS, DEATH_MARKER_PICKUP_RADIUS, DEATH_MARKER_SECONDS } from "../../src/data/Balance.ts";
import { DEATH_DOWN_TIME, OUT_OF_COMBAT_DELAY, POTION_HEAL_PCT, POTION_SLOTS, REGEN_PCT_PER_SEC } from "../../src/data/Player.ts";
import { LifePlayer, LifeSave, MarkerView, PlayerLife, PlayerLifeOptions } from "../../src/game/actors/PlayerLife.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { playerStats } from "../../src/game/combat/Stats.ts";

/**
 * 假的属性来源：按 lv.level 取标准装（攻击 ×1.6、生命 ×1.5、防御 ×2，设计 02 §3）属性。
 * 2.2 起 PlayerLife 的生命上限来自注入的 stats()（游戏里是 recalc(等级, 装备)），测试里用标准装保持 1.7 的期望值
 */
function stdStats(lv: { level: number }) {
    return () => playerStats(lv.level, { atk: 1.6, hp: 1.5, def: 2 });
}

/** 假主角：hurt 的规则和 Player 一样（扣到 0 死亡，死了不再受伤），但不 emit 事件，由测试直接调用 life.onHurt() */
class FakePlayer implements LifePlayer {
    maxHp = 300;
    hp = 300;
    dead = false;
    pos = { x: 0, z: 0 };
    revives = 0;
    hurt(d: number) {
        if (this.dead) return;
        this.hp = Math.max(0, this.hp - d);
        if (this.hp <= 0) this.dead = true;
    }
    revive(x: number, z: number) {
        this.dead = false;
        this.hp = this.maxHp;
        this.pos.x = x; this.pos.z = z;
        this.revives++;
    }
}

class FakeView implements MarkerView {
    shown: { x: number; z: number } | null = null;
    shows = 0;
    show(x: number, z: number) { this.shown = { x, z }; this.shows++; }
    hide() { this.shown = null; }
    update() { }
}

const SPAWN = { x: 100, z: 200 };

function setup(extra: Partial<PlayerLifeOptions> = {}) {
    const player = new FakePlayer();
    const wallet = new Wallet();
    const view = new FakeView();
    const lv = { level: 1 };
    const life = new PlayerLife({ player, wallet, spawn: SPAWN, view, noEvents: true, stats: stdStats(lv), ...extra });
    return { player, wallet, view, life, lv };
}

/** 受伤：假主角扣血 + PlayerLife 收到 playerHurt */
function hit(s: ReturnType<typeof setup>, dmg: number) {
    s.player.hurt(dmg);
    s.life.onHurt();
}

/** 按 0.05 秒一帧推进 sec 秒 */
function run(life: PlayerLife, sec: number) {
    const step = 0.05;
    for (let t = 0; t < sec - 1e-9; t += step) life.update(Math.min(step, sec - t));
}

/** 杀死主角并等倒地结束 */
function killAndRevive(s: ReturnType<typeof setup>) {
    hit(s, s.player.hp + 1);
    run(s.life, DEATH_DOWN_TIME + 0.1);
}

// ── 设计数值 ──

test("生存：设计数值（5 秒、3%、3 格、40%、10%、10 分钟、3 米）", () => {
    assert.equal(OUT_OF_COMBAT_DELAY, 5);
    assert.equal(REGEN_PCT_PER_SEC, 0.03);
    assert.equal(POTION_SLOTS, 3);
    assert.equal(POTION_HEAL_PCT, 0.4);
    assert.equal(DEATH_GOLD_LOSS, 0.1);
    assert.equal(DEATH_MARKER_SECONDS, 600);
    assert.equal(DEATH_MARKER_PICKUP_RADIUS, 3);
    assert.ok(DEATH_DOWN_TIME > 0 && DEATH_DOWN_TIME <= 3);
});

// ── 脱战回血 ──

test("回血：受伤后 5 秒内不回，之后每秒 3% 上限", () => {
    const s = setup();
    hit(s, 150);
    assert.equal(s.player.hp, 150);
    run(s.life, 4.9);
    assert.equal(s.player.hp, 150);
    assert.equal(s.life.outOfCombat, false);
    run(s.life, 0.1);           // 刚好 5 秒，还没开始回
    near(s.player.hp, 150, 1e-6);
    run(s.life, 1);             // 第 6 秒：+3% × 300 = +9
    near(s.player.hp, 159, 1e-6);
    run(s.life, 2);
    near(s.player.hp, 177, 1e-6);
    assert.equal(s.life.outOfCombat, true);
});

test("回血：跨过 5 秒的那一帧只算 5 秒之后的部分", () => {
    const s = setup();
    hit(s, 100);
    s.life.update(4.5);
    s.life.update(1);           // 只有 0.5 秒在脱战中：+0.5 × 9 = 4.5
    near(s.player.hp, 204.5, 1e-6);
});

test("回血：造成伤害（monsterHit / monsterKilled）也重置 5 秒", () => {
    const s = setup();
    hit(s, 100);
    run(s.life, 4);
    s.life.onDealtDamage();     // 打中了怪
    run(s.life, 4.9);
    assert.equal(s.player.hp, 200, "造成伤害后 5 秒内不回");
    run(s.life, 1.1);
    near(s.player.hp, 200 + 9 * 1, 1e-6);
});

test("回血：受伤重置计时（回血中途挨打又等 5 秒）", () => {
    const s = setup();
    hit(s, 100);
    run(s.life, 6);
    near(s.player.hp, 209, 1e-6);
    hit(s, 9);
    run(s.life, 4.9);
    near(s.player.hp, 200, 1e-6);
});

test("回血：不超过上限", () => {
    const s = setup();
    hit(s, 5);
    run(s.life, 20);
    assert.equal(s.player.hp, 300);
});

test("回血：通过事件接入（playerHurt / monsterHit / monsterKilled 重置计时）", () => {
    const player = new FakePlayer();
    const life = new PlayerLife({ player, wallet: new Wallet(), spawn: SPAWN, stats: stdStats({ level: 1 }) });
    try {
        player.hp = 100;
        events.emit("playerHurt", { dmg: 200, hpAfter: 100 });
        run(life, 4);
        events.emit("monsterHit", { kind: "wolf", pos: { x: 0, z: 0 }, dmg: 10 });
        run(life, 4);
        events.emit("monsterKilled", { kind: "wolf", spawnId: null, pos: { x: 0, z: 0 } });
        run(life, 4.9);
        assert.equal(player.hp, 100);
        run(life, 1.1);
        near(player.hp, 109, 1e-6);
    } finally {
        life.destroy();
    }
    assert.equal(events.count("playerHurt"), 0, "destroy 后注销监听");
});

// ── 药瓶 ──

test("药瓶：3 格，每格回 40% 上限，用完不能喝", () => {
    const s = setup();
    assert.equal(s.life.potions, 3);
    assert.equal(s.life.maxPotions, 3);
    hit(s, 290);                // 剩 10
    assert.ok(s.life.drinkPotion());
    near(s.player.hp, 130, 1e-6);    // +120
    assert.equal(s.life.potions, 2);
    hit(s, 120);
    assert.ok(s.life.drinkPotion());
    near(s.player.hp, 130, 1e-6);
    hit(s, 120);
    assert.ok(s.life.drinkPotion());
    assert.equal(s.life.potions, 0);
    hit(s, 120);
    assert.equal(s.life.drinkPotion(), false, "没药了");
    near(s.player.hp, 10, 1e-6);
});

test("药瓶：不超过上限；满血不喝", () => {
    const s = setup();
    assert.equal(s.life.drinkPotion(), false, "满血不浪费药");
    assert.equal(s.life.potions, 3);
    hit(s, 50);
    assert.ok(s.life.drinkPotion());
    assert.equal(s.player.hp, 300);
    assert.equal(s.life.potions, 2);
});

test("药瓶：死亡中不能喝；复活后补满", () => {
    const s = setup();
    hit(s, 200);
    s.life.drinkPotion();
    s.life.drinkPotion();
    assert.equal(s.life.potions, 1);
    hit(s, 1000);
    assert.equal(s.life.drinkPotion(), false);
    assert.equal(s.life.potions, 1);
    run(s.life, DEATH_DOWN_TIME + 0.1);
    assert.equal(s.life.potions, 3);
});

// ── 死亡 ──

test("死亡：扣 10% 金币、死亡位置留 10 分钟标记、倒地后在出生点复活", () => {
    const s = setup();
    s.wallet.addGold(1234);
    s.player.pos.x = 7; s.player.pos.z = -3;
    let deaths = 0, revives = 0;
    s.life.onDeath = (x, z, lost) => { deaths++; assert.equal(x, 7); assert.equal(z, -3); assert.equal(lost, 123); };
    s.life.onRevive = () => revives++;
    hit(s, 1000);
    assert.equal(s.player.dead, true);
    assert.equal(s.player.hp, 0, "不再保底 1 点");
    assert.equal(deaths, 1);
    assert.equal(s.wallet.gold, 1111);          // 1234 − floor(123.4)
    const m = s.life.marker;
    assert.ok(m);
    assert.equal(m.gold, 123);
    assert.equal(m.x, 7); assert.equal(m.z, -3);
    assert.equal(m.left, 600);
    assert.deepEqual(s.view.shown, { x: 7, z: -3 });
    assert.equal(s.life.downed, true);
    // 倒地期间不回血、不复活
    run(s.life, DEATH_DOWN_TIME - 0.1);
    assert.equal(s.player.dead, true);
    assert.equal(s.player.hp, 0);
    run(s.life, 0.2);
    assert.equal(s.player.dead, false);
    assert.equal(s.life.downed, false);
    assert.equal(revives, 1);
    assert.equal(s.player.hp, 300);
    assert.deepEqual(s.player.pos, SPAWN);
    // 复活后不用再等 5 秒就算脱战
    assert.equal(s.life.outOfCombat, true);
});

test("死亡：再收到 playerHurt 不会重复扣金币", () => {
    const s = setup();
    s.wallet.addGold(100);
    hit(s, 1000);
    s.life.onHurt();
    s.life.onHurt();
    assert.equal(s.wallet.gold, 90);
});

test("死亡：没有金币时不留标记", () => {
    const s = setup();
    s.wallet.addGold(9);    // floor(0.9) = 0
    hit(s, 1000);
    assert.equal(s.wallet.gold, 9);
    assert.equal(s.life.marker, null);
    assert.equal(s.view.shown, null);
});

// ── 遗落标记 ──

test("遗落标记：3 米内拾回金币，emit 用的回调带 source deathMark", () => {
    const s = setup();
    s.wallet.addGold(1000);
    s.player.pos.x = 50; s.player.pos.z = 50;
    killAndRevive(s);
    assert.equal(s.wallet.gold, 900);
    const got: [string, number, string][] = [];
    s.life.onItemGained = (id, n, src) => got.push([id, n, src]);
    // 走到 3.1 米：捡不到
    s.player.pos.x = 53.1; s.player.pos.z = 50;
    s.life.update(0.05);
    assert.ok(s.life.marker);
    // 走到 3 米：捡到
    s.player.pos.x = 50; s.player.pos.z = 47;
    s.life.update(0.05);
    assert.equal(s.life.marker, null);
    assert.equal(s.view.shown, null);
    assert.equal(s.wallet.gold, 1000);
    assert.deepEqual(got, [["gold", 100, "deathMark"]]);
    // 只能捡一次
    s.life.update(0.05);
    assert.equal(s.wallet.gold, 1000);
});

test("遗落标记：倒地时主角就在标记上，也要复活后走回来才拾回", () => {
    const s = setup();
    s.wallet.addGold(500);
    s.player.pos.x = 30; s.player.pos.z = 30;
    hit(s, 1000);
    run(s.life, DEATH_DOWN_TIME / 2);
    assert.ok(s.life.marker, "倒地中不拾取");
    assert.equal(s.wallet.gold, 450);
});

test("遗落标记：10 分钟后消失", () => {
    const s = setup();
    s.wallet.addGold(1000);
    s.player.pos.x = 500; s.player.pos.z = 500;
    killAndRevive(s);
    s.life.update(600 - DEATH_DOWN_TIME - 0.2);
    assert.ok(s.life.marker);
    s.life.update(0.2);
    assert.equal(s.life.marker, null);
    assert.equal(s.view.shown, null);
    // 消失后回去也捡不到
    s.player.pos.x = 500; s.player.pos.z = 500;
    s.life.update(0.05);
    assert.equal(s.wallet.gold, 900);
});

test("遗落标记：再死一次时旧标记作废，只保留最新的", () => {
    const s = setup();
    s.wallet.addGold(1000);
    s.player.pos.x = 500; s.player.pos.z = 0;
    killAndRevive(s);                       // 掉 100，剩 900
    s.player.pos.x = -500; s.player.pos.z = 0;
    killAndRevive(s);                       // 掉 90，剩 810
    assert.equal(s.wallet.gold, 810);
    const m = s.life.marker;
    assert.equal(m.gold, 90);
    assert.equal(m.x, -500);
    assert.equal(m.left > 600 - 2 * DEATH_DOWN_TIME, true);
    // 回到第一个死亡地点：捡不到
    s.player.pos.x = 500; s.player.pos.z = 0;
    s.life.update(0.05);
    assert.equal(s.wallet.gold, 810);
    s.player.pos.x = -500;
    s.life.update(0.05);
    assert.equal(s.wallet.gold, 900);
});

// ── 生命上限随等级 ──

test("升级：生命上限 = stats().maxHp（这里是标准装），当前生命按比例", () => {
    const s = setup();
    assert.equal(s.player.maxHp, 300);
    s.player.hp = 150;
    s.lv.level = 10;
    s.life.refresh(10);
    // 10 级标准装：200 × 1.05^9 × 1.5 = 465.4 → 465
    assert.equal(s.player.maxHp, 465);
    near(s.player.hp, 232.5, 1e-6);
    s.life.refresh(10);         // 重复调用不变
    near(s.player.hp, 232.5, 1e-6);
});

test("升级：levelUp 事件自动刷新上限", () => {
    const player = new FakePlayer();
    const lv = { level: 1 };
    const life = new PlayerLife({ player, wallet: new Wallet(), spawn: SPAWN, stats: stdStats(lv) });
    try {
        lv.level = 2;       // 游戏里 Progression 先升级再发 levelUp，stats() 读到的是新等级
        events.emit("levelUp", { level: 2 });
        assert.equal(player.maxHp, 315);    // 300 × 1.05
        assert.equal(player.hp, 315);
    } finally {
        life.destroy();
    }
});

test("读档：deserialize 之后 refresh(读档等级)，上限和生命都按读档的等级", () => {
    const s = setup();
    s.life.deserialize({ potions: 1, hp: 0.5, marker: null });
    s.lv.level = 10;
    s.life.refresh(10);
    assert.equal(s.player.maxHp, 465);
    near(s.player.hp, 232.5, 1e-6);
    assert.equal(s.life.potions, 1);
});

// ── 存档 ──

test("存档：往返（药瓶、生命比例、遗落标记）", () => {
    const a = setup();
    a.wallet.addGold(1000);
    a.player.pos.x = 12; a.player.pos.z = 34;
    killAndRevive(a);
    a.life.update(100);
    hit(a, 150);
    a.life.drinkPotion();       // 150 + 120 = 270
    const data = JSON.parse(JSON.stringify(a.life.serialize())) as LifeSave;
    assert.equal(data.potions, 2);
    near(data.hp, 0.9, 1e-9);
    assert.equal(data.marker.gold, 100);
    near(data.marker.left, 600 - (DEATH_DOWN_TIME + 0.1) - 100, 1e-6);

    const b = setup();
    b.life.deserialize(data);
    assert.equal(b.life.potions, 2);
    near(b.player.hp, 270, 1e-6);
    const m = b.life.marker;
    assert.equal(m.x, 12); assert.equal(m.z, 34); assert.equal(m.gold, 100);
    assert.deepEqual(b.view.shown, { x: 12, z: 34 });
    // 读档后走过去还能捡回
    b.player.pos.x = 12; b.player.pos.z = 34;
    b.life.update(0.05);
    assert.equal(b.wallet.gold, 100);
});

test("存档：倒地中保存按已复活保存（生命满、药瓶满），金币不会再扣", () => {
    const s = setup();
    s.wallet.addGold(100);
    hit(s, 100);
    s.life.drinkPotion();
    hit(s, 1000);
    const data = s.life.serialize();
    assert.equal(data.hp, 1);
    assert.equal(data.potions, 3);
    assert.equal(data.marker.gold, 10);
});

test("存档：新存档和坏存档退回默认（药瓶满、生命满、没有标记）", () => {
    const bad: unknown[] = [
        undefined, null, 42, "x", [],
        { potions: -1, hp: NaN, marker: { x: 1 } },
        { potions: "3", hp: 0, marker: { x: 1, z: 2, gold: 5, left: -1 } },
        { potions: Infinity, hp: -0.5, marker: { x: NaN, z: 2, gold: 5, left: 10 } },
        { marker: { x: 1, z: 2, gold: 0.5, left: 10 } },
    ];
    for (const d of bad) {
        const s = setup();
        s.player.hp = 1;
        s.life.deserialize(d as LifeSave);
        assert.equal(s.life.potions, 3, JSON.stringify(d));
        assert.equal(s.player.hp, 300, JSON.stringify(d));
        assert.equal(s.life.marker, null, JSON.stringify(d));
    }
    // 超出范围的截断
    const s = setup();
    s.life.deserialize({ potions: 99.7, hp: 5, marker: { x: 1, z: 2, gold: 7.9, left: 99999 } });
    assert.equal(s.life.potions, 3);
    assert.equal(s.player.hp, 300);
    assert.equal(s.life.marker.gold, 7);
    assert.equal(s.life.marker.left, 600);
    const t = setup();
    t.life.deserialize({ potions: 1.9, hp: 0.25, marker: null });
    assert.equal(t.life.potions, 1);
    near(t.player.hp, 75, 1e-6);
});

test("存档：读档清掉倒地状态和旧标记", () => {
    const s = setup();
    s.wallet.addGold(100);
    hit(s, 1000);
    assert.ok(s.life.marker);
    s.life.deserialize(undefined);
    assert.equal(s.life.downed, false);
    assert.equal(s.life.marker, null);
    assert.equal(s.view.shown, null);
});
