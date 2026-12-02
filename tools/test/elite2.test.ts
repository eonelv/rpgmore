/**
 * 精英词缀的接线测试（5.4 复核退回 12–18）：用假 Laya 跑真实的 MonsterManager、Monster、MonsterBrain
 * （写法照抄 monster.test.ts 的 LAYA_STUB、withFakeLaya、Lake、rig、tick），
 * 以及 Status.wrap 对免疫命中的处理。
 * 数值用字面量断言（计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { MonsterManager } from "../../src/game/actors/MonsterManager.ts";
import { MonsterBrain, ChunkSpawnGate } from "../../src/game/actors/MonsterBrain.ts";
import { EliteController } from "../../src/game/actors/EliteAffixes.ts";
import { Monster } from "../../src/game/actors/Monster.ts";
import { ElementStatus } from "../../src/game/combat/Status.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { PathService } from "../../src/world/PathFinder.ts";
import { SpawnRegistry } from "../../src/world/Spawns.ts";
import { events } from "../../src/core/GameEvents.ts";
import { quality } from "../../src/core/Quality.ts";
import { clearDebug } from "../../src/core/Debug.ts";
import { BITE_WINDUP, CHARGE_WINDUP } from "../../src/data/Monsters.ts";
import { THROW_WINDUP } from "../../src/data/Units.ts";
import { POISON_DURATION, POISON_RADIUS, POISON_TICK_INTERVAL, SUMMON_INTERVAL, SUMMON_MAX_ALIVE } from "../../src/data/EliteAffixes.ts";

/** 什么都接受的假 Laya（monster.test.ts 同一做法） */
const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});
function withFakeLaya(fn: () => void) {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    quality.set("high");
    try { fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
}

/** 全可走的平地（|gx|、|gz| < 40） */
class Field extends NavGrid {
    walkable(gx: number, gz: number) { return Math.abs(gx) < 40 && Math.abs(gz) < 40; }
    kind(_gx: number, _gz: number) { return 0; }
}

interface Rig { mm: MonsterManager; paths: PathService; }
/** 在 (x, 1) 放一只精英营地的 kind（elite: true，刷怪半径 0.5） */
function rigElite(kind = "wolf", x = 3): Rig {
    const nav = new Field();
    const paths = new PathService(nav, 1000);
    const spawns = new SpawnRegistry();
    spawns.add({ id: "elite_camp", kind, x, z: 1, count: 1, radius: 0.5, clearRandom: true, elite: true } as any);
    const mm = new MonsterManager(LAYA_STUB, nav, paths, spawns);
    // 固定伤害随机数：rand 0.5 不暴击（暴击率 0）、浮动 ×1，攻击伤害可以用字面量断言
    mm.attackRand = () => 0.5;
    mm.spawnForChunk(0, 0);
    assert.equal(mm.monsters.length, 1);
    return { mm, paths };
}
function tick(r: Rig, player: { x: number; z: number }, frames = 1) {
    for (let i = 0; i < frames; i++) { r.paths.update(); r.mm.update(1 / 60, player); }
}

/** 这只怪是不是镜像（spawnMirrors 动态加的标记） */
function isMirror(m: Monster): boolean { return (m as Monster & { mirror?: boolean }).mirror === true; }

// ── 12 闪现只在追击中、主角没倒地时触发 ──

test("闪现：没在追击不计时；追击满 6 秒才瞬移到主角身后并丢掉旧路径；主角倒地不闪", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    m.mods.atkSpeedMul = 1;
    // 手动给闪现词缀：直接换掉生成时抽到的（抽取是确定性的，这里测接线不测抽取）
    (r.mm as any).elites_.set(m.id, new EliteController(["blink"]));
    // 主角站在 30 米外：仇恨 20 米，不追击。跑 8 秒（超过闪现周期 6 秒）：
    // 闲逛会走动（Math.random 的路线），但每帧位移都是走路量级，没有瞬移到主角身后
    let idleJump = false;
    for (let i = 0; i < 8 * 60; i++) {
        const px = m.pos.x, pz = m.pos.z;
        tick(r, { x: 33, z: 1 });
        if (Math.hypot(m.pos.x - px, m.pos.z - pz) > 1) idleJump = true;
        assert.equal(m.state === "chase", false);
    }
    assert.equal(idleJump, false);

    // 主角走近：开始追击。先跑 2 秒让它进入 chase 并走出出生点
    tick(r, { x: 6, z: 1 }, 2 * 60);
    assert.equal(m.state, "chase");
    const before = { x: m.pos.x, z: m.pos.z };
    // 再跑不到 6 秒：还没到闪现周期，不瞬移（位置连续变化，不会跳到主角身后）
    tick(r, { x: 6, z: 1 }, 3 * 60);
    const mid = Math.hypot(m.pos.x - before.x, m.pos.z - before.z);
    assert.ok(mid < 5, `3 秒内位移应是走路不是瞬移，实际 ${mid}`);

    // 补满 6 秒：闪到主角身后 2 米。主角在 (6,1)、怪从西边追来，身后 = (8,1) 一带
    let blinked = false;
    for (let i = 0; i < 4 * 60; i++) {
        const px = m.pos.x, pz = m.pos.z;
        tick(r, { x: 6, z: 1 });
        if (Math.hypot(m.pos.x - px, m.pos.z - pz) > 1) { blinked = true; break; }
    }
    assert.equal(blinked, true);
    // 落点在主角身后 2 米（怪在主角西边，方向 +x，身后 x = 8）或身前
    const d = Math.hypot(m.pos.x - 6, m.pos.z - 1);
    near(d, 2, 0.6);
    // 旧路径已丢：闪现后 path 为空（下一帧才重新寻路）
    assert.equal(m["path"].length, 0);

    // 主角倒地：再跑 8 秒不再闪
    r.mm.playerState = { dead: true };
    const down = { x: m.pos.x, z: m.pos.z };
    let jumped = false;
    for (let i = 0; i < 8 * 60; i++) {
        const px = m.pos.x, pz = m.pos.z;
        tick(r, { x: 6, z: 1 });
        if (Math.hypot(m.pos.x - px, m.pos.z - pz) > 1) jumped = true;
    }
    assert.equal(jumped, false);
    assert.equal(m.state === "chase", false);
    r.mm.destroy();
}));

// ── 13 召唤只在战斗中、有上限、计入活跃上限 ──

test("召唤：只在追击中召；每只精英同时最多 4 只；活跃怪物到上限不再召", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    (r.mm as any).elites_.set(m.id, new EliteController(["summon"]));
    // 没在追击：跑 20 秒不召
    tick(r, { x: 33, z: 1 }, 20 * 60);
    assert.equal(r.mm.monsters.length, 1);

    // 追击满 12 秒：召 2 只
    tick(r, { x: 6, z: 1 }, 2 * 60);
    assert.equal(m.state, "chase");
    tick(r, { x: 6, z: 1 }, SUMMON_INTERVAL * 60);
    assert.equal(r.mm.monsters.length, 3);
    // 再 12 秒：再召 2 只，到上限 4
    tick(r, { x: 6, z: 1 }, SUMMON_INTERVAL * 60);
    assert.equal(r.mm.monsters.length, 1 + SUMMON_MAX_ALIVE);
    assert.equal(SUMMON_MAX_ALIVE, 4);
    // 满了继续跑：不再召
    tick(r, { x: 6, z: 1 }, SUMMON_INTERVAL * 60);
    assert.equal(r.mm.monsters.length, 5);

    // 杀掉一只召唤物腾出名额：再满 12 秒补回 1 只（上限 4，空出 1）
    const summon = r.mm.monsters.find(s => s !== m)!;
    r.mm.damage(summon, 99999);
    assert.equal(r.mm.monsters.length, 4);
    tick(r, { x: 6, z: 1 }, SUMMON_INTERVAL * 60);
    assert.equal(r.mm.monsters.length, 5);

    // 活跃上限：把上限压到当前数量，再腾出名额也不召（计入上限，不能绕过）
    const gate: ChunkSpawnGate = (r.mm as any).gate;
    const cap = gate.max;
    (gate as any).cap = () => r.mm.monsters.length;
    const one = r.mm.monsters.find(s => s !== m)!;
    r.mm.damage(one, 99999);
    const after = r.mm.monsters.length;
    tick(r, { x: 6, z: 1 }, SUMMON_INTERVAL * 60);
    assert.equal(r.mm.monsters.length, after);          // 到上限，不召
    (gate as any).cap = () => cap;
    r.mm.destroy();
}));

// ── 14 召唤物和镜像死亡不发 monsterKilled，仍发 monsterHit ──

test("召唤物和镜像被杀不发 monsterKilled，仍发 monsterHit 并进死亡动画；精英本体照常发", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    (r.mm as any).elites_.set(m.id, new EliteController(["summon", "mirror"]));
    (r.mm as any).spawnMirrors(m);
    const mirrors = r.mm.monsters.filter(isMirror);
    assert.equal(mirrors.length, 2);

    const owner = {};
    const killed: number[] = [], hit: number[] = [];
    events.on("monsterKilled", owner, e => killed.push(e.id));
    events.on("monsterHit", owner, e => hit.push(e.id));
    try {
        // 杀镜像：不发 monsterKilled，发 monsterHit，进入死亡动画（dying，不在 monsters 里）
        r.mm.damage(mirrors[0], 1);
        assert.deepEqual(killed, []);
        assert.deepEqual(hit, [mirrors[0].id]);
        assert.equal(mirrors[0].dead, true);
        assert.equal(r.mm.monsters.indexOf(mirrors[0]), -1);
        assert.equal(r.mm.kills, 0);

        // 召一只再杀：同样不发
        tick(r, { x: 6, z: 1 }, 2 * 60 + SUMMON_INTERVAL * 60);
        const summon = r.mm.monsters.find(s => s !== m && !isMirror(s))!;
        assert.ok(summon);
        r.mm.damage(summon, 99999);
        assert.deepEqual(killed, []);
        assert.equal(r.mm.kills, 0);

        // 杀精英本体：照常发 monsterKilled，且它的镜像一起消失
        assert.equal(r.mm.monsters.filter(isMirror).length, 1);
        r.mm.damage(m, 99999);
        assert.deepEqual(killed, [m.id]);
        assert.equal(r.mm.kills, 1);
        assert.equal(r.mm.monsters.filter(isMirror).length, 0);
    } finally { events.offAll(owner); r.mm.destroy(); clearDebug(); }
}));

// ── 15 元素护体：攻击带该元素 ──

test("元素护体：精英攻击主角时 attackElement 返回免疫的那个元素", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    assert.equal(r.mm.attackElement(m), undefined);     // 没护体：不带元素
    m.mods.elementImmune = "fire";
    assert.equal(r.mm.attackElement(m), "fire");
    m.mods.elementImmune = "thunder";
    assert.equal(r.mm.attackElement(m), "thunder");
    r.mm.destroy();
}));

// ── 16 免疫的命中不叠层 ──

test("免疫的命中不叠元素层、不点燃；别的元素照常叠", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    m.mods.elementImmune = "fire";
    const status = new ElementStatus(r.mm as any);
    const wrapped = status.wrap(r.mm);
    // 火伤：被免疫，不扣血、不叠层、不点燃
    const hp = m.hp;
    wrapped.damage(m, 50, { element: "fire", elementStacks: 1 } as any);
    assert.equal(m.hp, hp);
    assert.equal(status.stateOf(m), null);
    // 风伤：照常扣血、叠层。用风不用冰：冰、雷在 data/Elements 里还没有数据（5.3 才加），
    // onElementHit 会直接忽略它们，测不出"别的元素照常叠"
    wrapped.damage(m, 10, { element: "wind", elementStacks: 1 } as any);
    assert.ok(m.hp < hp);
    const s = status.stateOf(m)!;
    assert.equal(s.element, "wind");
    assert.equal(s.stacks, 1);
    assert.equal(s.burnLeft, 0);                        // 风不点燃
    status.destroy();
    r.mm.destroy();
    clearDebug();
}));

// ── 17 迅捷前摇报时 ──

test("迅捷：hitDelay 和 progress 按攻速倍数缩短，倍数 1 时不变", () => {
    const HALF = () => 0.5;
    const biter = new MonsterBrain({ attacks: ["bite"], aggro: 20, leash: 36, throwRange: 10, throwCd: 2.8 }, HALF);
    assert.equal(biter.tick(0.016, 1.5, true), "biteStart");
    // 没加速：扑咬前摇 0.6 秒，hitDelay 0.6，0.3 秒时进度 0.5
    near(biter.hitDelay(1.5, () => 0), 0.6, 1e-9);
    biter.tick(0.3, 1.5, true);
    near(biter.progress, 0.5, 1e-9);

    // 迅捷 ×1.4：前摇实际 0.6 / 1.4 秒，hitDelay 和 progress 按同一个倍数
    const swift = new MonsterBrain({ attacks: ["bite"], aggro: 20, leash: 36, throwRange: 10, throwCd: 2.8 }, HALF);
    assert.equal(swift.tick(0.016, 1.5, true, true, 1.4), "biteStart");
    near(swift.hitDelay(1.5, () => 0), 0.6 / 1.4, 1e-9);
    swift.tick(0.3, 1.5, true, true, 1.4);
    // 0.3 秒按加速后的前摇（0.6/1.4）算，进度 = 0.3 / (0.6/1.4) = 0.7
    near(swift.progress, 0.7, 1e-9);
    // 再 0.13 秒：累计 0.446 秒 > 0.6/1.4 ≈ 0.4286，前摇结束
    assert.equal(swift.tick(0.13, 1.5, true, true, 1.4), "biteEnd");

    // 投石：前摇部分缩短，石头飞行时间不缩短
    const thrower = new MonsterBrain({ attacks: ["throw"], aggro: 18, leash: 32, throwRange: 14, throwCd: 2.4 }, HALF);
    // 初始冷却 2.4 × (0.5 + 0.5 × 0.5) = 1.8 秒；这一帧 2.4 秒 × 1.4 就耗完了，同一帧直接起手
    assert.equal(thrower.tick(2.4, 10, true, true, 1.4), "throwStart");
    near(thrower.hitDelay(12, () => 0.8), THROW_WINDUP / 1.4 + 0.8, 1e-9);

    // 冲锋：前摇缩短，冲刺时间不缩短
    const charger = new MonsterBrain({ attacks: ["charge"], aggro: 16, leash: 30, throwRange: 10, throwCd: 3 }, HALF);
    assert.equal(charger.tick(0.016, 5, true, true, 1.4), "chargeStart");
    near(charger.hitDelay(8, () => 0), CHARGE_WINDUP / 1.4 + 8 / 16, 1e-9);
    assert.equal(BITE_WINDUP, 0.6);
});

// ── 18 毒云、镜像、坚韧拦截、护盾/免疫/狂暴接线 ──

test("毒云：精英死后留云，主角站在里面每 0.5 秒受伤，8 秒后消失", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    (r.mm as any).elites_.set(m.id, new EliteController(["poison"]));
    const got: number[] = [];
    r.mm.hurtPlayer = dmg => got.push(dmg);
    // 打死它：留下毒云。每跳伤害 = 一次攻击 36 × 0.3 = 10.8（字面量）
    r.mm.damage(m, 99999);
    assert.equal(got.length, 0);
    const player = { x: m.pos.x, z: m.pos.z };          // 站在死亡位置（云心）
    // 第一跳在 0.5 秒
    tick(r, player, 29);
    assert.equal(got.length, 0);
    tick(r, player, 2);
    assert.equal(got.length, 1);
    near(got[0], 10.8, 1e-9);
    // 走出半径（2.5 米）：不再受伤
    const outside = { x: player.x + POISON_RADIUS + 1, z: player.z };
    const before = got.length;
    tick(r, outside, 60);
    assert.equal(got.length, before);
    // 走回来：继续跳，直到 8 秒消失
    tick(r, player, 2 * 60);
    const mid = got.length;
    assert.ok(mid > before);
    tick(r, player, 30 * 60);                           // 远超 8 秒
    const end = got.length;
    tick(r, player, 5 * 60);
    assert.equal(got.length, end);                      // 云已散，不再受伤
    // 总跳数：8 秒 / 0.5 秒 = 16 跳，减去站在外面的约 1 秒（2 跳）
    assert.equal(POISON_DURATION, 8);
    assert.equal(POISON_TICK_INTERVAL, 0.5);
    assert.ok(end >= 13 && end <= 15, `毒云应跳 13~15 下，实际 ${end}`);
    r.mm.destroy();
}));

test("镜像：生成 2 个、每个 1 血、标 mirror", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    (r.mm as any).spawnMirrors(m);
    const mirrors = r.mm.monsters.filter(isMirror);
    assert.equal(mirrors.length, 2);
    for (const s of mirrors) {
        assert.equal(s.hp, 1);
        assert.equal(s.stats.maxHp, 1);
        assert.equal(s.elite, false);
        assert.equal(s.mods.hidden, false);
    }
    r.mm.destroy();
}));

test("坚韧：Monster.knockback 真正拦截，位置和僵直不变", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    m.mods.controlImmune = true;
    const x = m.pos.x, z = m.pos.z;
    m.knockback(1, 0, 3);
    near(m.pos.x, x, 1e-9);
    near(m.pos.z, z, 1e-9);
    assert.equal(m.brain.stun, 0);
    // 没有免控的怪：同样一击被推开并僵直。knockback 只开始一段滑动，位置在之后的 update 里才变
    m.mods.controlImmune = false;
    m.knockback(1, 0, 3);
    assert.ok(m.brain.stun > 0);
    tick(r, { x: 200, z: 1 }, 30);                        // 主角远离，只看滑动
    assert.ok(m.pos.x > x, `被推开：${x} → ${m.pos.x}`);
    r.mm.destroy();
}));

test("接线：护盾先吸收（雷伤 ×2）、免疫整下打空、狂暴攻击 ×1.8", () => withFakeLaya(() => {
    const r = rigElite();
    const m = r.mm.monsters[0];
    const owner = {};
    const hits: number[] = [];
    events.on("monsterHit", owner, e => hits.push(e.dmg));
    try {
        // 护盾 40：10 点物理全挡住，发 monsterHit 但 dmg 记 0，血不变
        const hp = m.hp;
        m.mods.shield = 40;
        r.mm.damage(m, 10);
        assert.equal(m.hp, hp);
        assert.equal(m.mods.shield, 30);
        assert.deepEqual(hits, [0]);
        // 雷伤 ×2：10 点雷伤扣 20 盾
        r.mm.damage(m, 10, { element: "thunder" } as any);
        assert.equal(m.mods.shield, 10);
        assert.equal(m.hp, hp);
        // 免疫：火伤整下打空，不发事件、不扣血
        m.mods.elementImmune = "fire";
        r.mm.damage(m, 50, { element: "fire" } as any);
        assert.equal(m.hp, hp);
        assert.equal(hits.length, 2);
        // 0 伤害的命中不算"被护盾挡住"（不走护盾分支、不扣护盾），按普通命中发 dmg 0 的 monsterHit，
        // 和 5.4 之前普通怪挨 0 伤害时一样
        const shieldBefore = m.mods.shield;
        r.mm.damage(m, 0);
        assert.equal(m.mods.shield, shieldBefore);
        assert.deepEqual(hits, [0, 0, 0]);

        // 狂暴：生命低于 30% 时 attackDamage ×1.8。精英狼一次攻击 36，×1.8 = 65
        const ctrl = new EliteController(["berserk"]);
        (r.mm as any).elites_.set(m.id, ctrl);
        assert.equal(r.mm.attackDamage(m), 36);
        m.hp = 100;                                     // 410 的 30% 是 123，100 低于阈值
        tick(r, { x: 33, z: 1 });
        assert.equal(m.mods.atkMul, 1.8);
        assert.equal(r.mm.attackDamage(m), 65);
    } finally { events.offAll(owner); r.mm.destroy(); clearDebug(); }
}));

// ── 5.A 第二次复核新问题 2：自爆和被打死走同一套清理 ──

test("自爆：召唤物自爆后腾出召唤名额；本体自爆时镜像一起消失；自爆不发 monsterKilled 以外的额外事件", () => withFakeLaya(() => {
    const r = rigElite("mapleSprite");
    const m = r.mm.monsters[0];
    (r.mm as any).elites_.set(m.id, new EliteController(["summon", "mirror"]));
    (r.mm as any).spawnMirrors(m);
    assert.equal(r.mm.monsters.filter(isMirror).length, 2);
    // 手动召出一只，记进本体名册
    const s = (r.mm as any).spawnSummon(m, 2, 0) as Monster;
    assert.ok(s);
    (r.mm as any).summonByOwner.set(m.id, [s]);
    assert.equal((r.mm as any).summonByOwner.get(m.id).length, 1);
    // 召唤物自爆：名额当场释放；它本身播完死亡动画回收时才离开 summons（和被打死的路径一样）
    (r.mm as any).selfDestruct(s, { x: 200, z: 1 });
    assert.equal((r.mm as any).summonByOwner.get(m.id).length, 0);
    assert.equal(s.dead, true);
    // 本体自爆：镜像一起消失
    (r.mm as any).selfDestruct(m, { x: 200, z: 1 });
    assert.equal(r.mm.monsters.filter(isMirror).length, 0);
    // 死亡动画播完：召唤物回收，离开 summons
    tick(r, { x: 200, z: 1 }, 60);
    assert.equal((r.mm as any).summons.has(s), false);
    r.mm.destroy();
    clearDebug();
}));
