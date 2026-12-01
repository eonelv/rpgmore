/**
 * 任务 1.1 的单元测试：game/combat/Stats.ts、Damage.ts、Progression.ts，以及 data/Units.ts 的新倍数。
 * 期望值是手算的数字或设计文档里的数字（设计 02 §3、§4、§4.1、§6，设计 09 §3），不调用被测函数自己算期望值。
 * 手算过程写在每个用例的注释里。
 */
import { test, assert, near } from "./run.ts";
import { Stats, clampStats, masteryBonus, monsterStats, playerStats } from "../../src/game/combat/Stats.ts";
import { calc, varianceOf } from "../../src/game/combat/Damage.ts";
import { Progression, killXp } from "../../src/game/combat/Progression.ts";
import { STAGE1_MONSTER_LEVEL, UNIT_DEFS } from "../../src/data/Units.ts";
import { ATTACK_RANGE, OUT_OF_COMBAT_DELAY, REGEN_PCT_PER_SEC } from "../../src/data/Player.ts";

/** 按顺序返回给定数字的随机数源；用完后重复最后一个 */
function seq(...vals: number[]): () => number {
    let i = 0;
    return () => vals[Math.min(i++, vals.length - 1)];
}
/** 不暴击（0.99 ≥ 任何暴击率）、不浮动（0.5 → ×1） */
const NO_CRIT_NO_VAR = () => seq(0.99, 0.5);
/**
 * 标准装（同级蓝装 +5：攻击 ×1.6、生命 ×1.5、防御 ×2，设计 02 §3）。2.2 删掉了 playerStats 的默认标准装（计划修订 #82），
 * 按标准装校准的用例显式传它；字面量，不从 data/ import（计划修订 #51）
 */
const STD_GEAR = { atk: 1.6, hp: 1.5, def: 2 };
/** 标准装的玩家（阶段 1 的默认） */
const stdPlayer = (level: number) => playerStats(level, STD_GEAR);
/** 标准普通怪的倍数 */
const STD_MONSTER = { hpMul: 1, atkMul: 1 };

/** 手工构造属性，只填伤害计算要用的字段 */
function mk(p: Partial<Stats>): Stats {
    return {
        level: 1, maxHp: 1, atk: 0, def: 0, critRate: 0, critDmg: 1.5, mastery: 0,
        attackSpeed: 0, moveSpeed: 0, maxStamina: 0, cdr: 0, ...p,
    };
}

// ── Stats ──

test("Stats：1 级玩家（标准装）生命 300、攻击 32、防御 36（设计 02 §3 表）", () => {
    const s = stdPlayer(1);
    assert.equal(s.level, 1);
    assert.equal(s.maxHp, 300);
    near(s.atk, 32, 1e-9);
    assert.equal(s.def, 36);
    assert.equal(s.critRate, 0.05);
    assert.equal(s.critDmg, 1.5);
    assert.equal(s.maxStamina, 100);
    assert.equal(s.attackSpeed, 0);
    assert.equal(s.cdr, 0);
});

test("Stats：20 级玩家标准装 攻击 81、生命 758、防御 720（设计 02 §3 表，±1）", () => {
    const s = stdPlayer(20);
    near(s.atk, 81, 1);
    near(s.maxHp, 758, 1);
    assert.equal(s.def, 720);
});

test("Stats：指定装备系数（1 级白装 ×1.3：攻击 26、生命 260）", () => {
    const s = playerStats(1, { atk: 1.3, hp: 1.3, def: 1 });
    near(s.atk, 26, 1e-9);
    assert.equal(s.maxHp, 260);
    assert.equal(s.def, 18);
});

test("Stats：按设计 02 §2 上限截断", () => {
    const s = playerStats(1, STD_GEAR, { critRate: 1, attackSpeed: 2, moveSpeed: 1, cdr: 1, mastery: 5000 });
    assert.equal(s.critRate, 0.75);
    assert.equal(s.attackSpeed, 0.5);
    assert.equal(s.moveSpeed, 0.2);
    assert.equal(s.cdr, 0.4);
    assert.equal(masteryBonus(s), 1);                     // 5000 点 × 0.1% = 500%，截到 +100%
    assert.equal(masteryBonus({ mastery: 200 }), 0.2);    // 200 × 0.1% = 20%
    const neg = clampStats(mk({ critRate: -1, attackSpeed: -1, cdr: -0.5, mastery: -10 }));
    assert.equal(neg.critRate, 0);
    assert.equal(neg.attackSpeed, 0);
    assert.equal(neg.cdr, 0);
    assert.equal(neg.mastery, 0);
});

test("Stats：playerStats 默认裸装 ×1（2.2 删除默认标准装）：1 级攻击 20、生命 200、防御 18", () => {
    const s = playerStats(1);
    near(s.atk, 20, 1e-9);
    assert.equal(s.maxHp, 200);
    assert.equal(s.def, 18);
});

// ── 怪物属性工厂 ──

test("怪物工厂：1 级狼 生命 = 0.8 × 4 × 32 = 102.4 → 102，攻击 = 1.0 × 0.086 × 300 = 25.8 → 26", () => {
    const s = monsterStats(UNIT_DEFS.wolf, 1);
    assert.equal(s.maxHp, 102);
    assert.equal(s.atk, 26);
    assert.equal(s.def, 0);
    assert.equal(s.critRate, 0);
    assert.equal(s.level, 1);
});

test("怪物工厂：其余 3 种 1 级（小恶魔 0.7/0.9、史莱姆 0.6/0.6、幽灵 1.0/1.0）", () => {
    // 生命 = 倍数 × 128，攻击 = 倍数 × 25.8，都取整
    assert.equal(monsterStats(UNIT_DEFS.imp).maxHp, 90);      // 89.6
    assert.equal(monsterStats(UNIT_DEFS.imp).atk, 23);    // 23.22
    assert.equal(monsterStats(UNIT_DEFS.slime).maxHp, 77);    // 76.8
    assert.equal(monsterStats(UNIT_DEFS.slime).atk, 15);  // 15.48
    assert.equal(monsterStats(UNIT_DEFS.ghost).maxHp, 128);
    assert.equal(monsterStats(UNIT_DEFS.ghost).atk, 26);  // 25.8
});

test("怪物工厂：默认等级 = 阶段 1 固定 1 级；精英 ×4 生命 ×1.5 攻击", () => {
    assert.equal(STAGE1_MONSTER_LEVEL, 1);
    assert.equal(monsterStats(STD_MONSTER).level, 1);
    assert.equal(monsterStats(STD_MONSTER).maxHp, 128);
    const e = monsterStats(STD_MONSTER, 1, "elite");
    assert.equal(e.maxHp, 512);
    assert.equal(e.atk, 39);   // 38.7
});

test("Units：4 种怪物的倍数照设计 09 §3", () => {
    const want: Record<string, [number, number, number]> = {
        imp: [0.7, 0.9, 1], wolf: [0.8, 1.0, 1], slime: [0.6, 0.6, 1], ghost: [1.0, 1.0, 1],
    };
    for (const k of Object.keys(want)) {
        const d = UNIT_DEFS[k];
        assert.deepEqual([d.hpMul, d.atkMul, d.xpMul], want[k], k);
    }
});

test("Player：射程 28 米、脱战 5 秒后每秒 3%（设计 01 §3、§8）", () => {
    assert.equal(ATTACK_RANGE, 28);
    assert.equal(OUT_OF_COMBAT_DELAY, 5);
    assert.equal(REGEN_PCT_PER_SEC, 0.03);
});

// ── Damage.calc ──

test("Damage：1 级玩家打 1 级狼，不暴击不浮动 = 32；狼要 4 箭（102 / 32 = 3.19）", () => {
    const r = calc({ attacker: stdPlayer(1), defender: monsterStats(UNIT_DEFS.wolf), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() });
    assert.equal(r.amount, 32);
    assert.equal(r.crit, false);
    assert.equal(r.levelFactor, 1);
    assert.equal(r.reduction, 0);
    assert.equal(r.variance, 1);
});

test("Damage：全公式逐项相乘 100 × 2 × 1.5 × 1.5 × 1.2 × 0.65 × 1 × 1.025 = 359.775 → 360", () => {
    // 攻击 100、技能 ×2、增伤 +50%、暴击 150%、元素精通 200 点（+20%）、怪物高 5 级（0.65）、怪物无防御、浮动 rand 0.75 → 1.025
    const attacker = mk({ level: 10, atk: 100, critRate: 0.05, critDmg: 1.5, mastery: 200 });
    const defender = mk({ level: 15 });
    const r = calc({ attacker, defender, side: "playerHitsMonster", rand: seq(0, 0.75), skillMul: 2, bonus: 0.5, elemental: true });
    near(r.raw, 359.775, 1e-9);
    assert.equal(r.amount, 360);
    assert.equal(r.crit, true);
    near(r.levelFactor, 0.65, 1e-12);
    near(r.variance, 1.025, 1e-12);
});

test("Damage：元素克制倍数只在元素伤害时生效", () => {
    const attacker = mk({ atk: 100, mastery: 100 });  // +10%
    const d = mk({});
    near(calc({ attacker, defender: d, side: "playerHitsMonster", rand: NO_CRIT_NO_VAR(), elemental: true, elementMul: 2 }).raw, 220, 1e-9);
    near(calc({ attacker, defender: d, side: "playerHitsMonster", rand: NO_CRIT_NO_VAR(), elementMul: 2 }).raw, 100, 1e-9);
});

test("Damage：1 级狼打 1 级玩家 = 26 × (1 − 36/276) = 22.61 → 23", () => {
    // 减伤 = 36 / (36 + 40 × 1 + 200) = 0.13043
    const r = calc({ attacker: monsterStats(UNIT_DEFS.wolf), defender: stdPlayer(1), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() });
    near(r.reduction, 36 / 276, 1e-12);
    near(r.raw, 26 * 240 / 276, 1e-9);
    assert.equal(r.amount, 23);
    assert.equal(r.crit, false);
});

test("Damage：暴击判定 rand < 暴击率，暴击 ×1.5", () => {
    const a = stdPlayer(1), d = monsterStats(STD_MONSTER);
    const c = calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.04, 0.5) });
    assert.equal(c.crit, true);
    assert.equal(c.amount, 48);
    const n = calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.05, 0.5) });
    assert.equal(n.crit, false);
    assert.equal(n.amount, 32);
    const f = calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.99, 0.5), forceCrit: true });
    assert.equal(f.crit, true);
    assert.equal(f.amount, 48);
});

test("Damage：每次 calc 正好消耗 2 个随机数（先暴击后浮动）", () => {
    let n = 0;
    calc({ attacker: stdPlayer(1), defender: monsterStats(STD_MONSTER), side: "playerHitsMonster", rand: () => { n++; return 0.5; }, forceCrit: true });
    assert.equal(n, 2);
});

test("Damage：最少 1 点", () => {
    const r = calc({ attacker: mk({ atk: 0.1 }), defender: mk({}), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() });
    near(r.raw, 1, 1e-12);
    assert.equal(r.amount, 1);
    // 攻击 0.5，怪物低 0 级、减伤 0：0.5 → 1
    assert.equal(calc({ attacker: mk({ atk: 0.5 }), defender: mk({}), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() }).amount, 1);
});

test("Damage：浮动 ±5%（rand 0 → 0.95，rand → 1 时接近 1.05）", () => {
    assert.equal(varianceOf(0), 0.95);
    assert.equal(varianceOf(0.5), 1);
    near(varianceOf(0.999999), 1.05, 1e-5);
    const a = mk({ atk: 100 }), d = mk({});
    near(calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.99, 0) }).raw, 95, 1e-9);
    const hi = calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.99, 0.999999) }).raw;
    assert.ok(hi < 105 && hi > 104.99, String(hi));
    // 随机扫一遍：都在 [95, 105) 内
    for (let i = 0; i < 200; i++) {
        const r = i / 200;
        const v = calc({ attacker: a, defender: d, side: "playerHitsMonster", rand: seq(0.99, r) }).raw;
        assert.ok(v >= 95 && v < 105, `${r} → ${v}`);
    }
});

test("Damage：等级差两个方向（d = 怪物等级 − 玩家等级）", () => {
    const atk100 = (level: number) => mk({ level, atk: 100 });
    const at = (level: number) => mk({ level });
    // 玩家打怪：怪高 5 级 0.65；怪低 10 级 1.3；怪高 20 级 0.3（下限）；怪低 30 级 1.5（上限）
    near(calc({ attacker: atk100(20), defender: at(25), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() }).raw, 65, 1e-9);
    near(calc({ attacker: atk100(30), defender: at(20), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() }).raw, 130, 1e-9);
    near(calc({ attacker: atk100(10), defender: at(30), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() }).raw, 30, 1e-9);
    near(calc({ attacker: atk100(40), defender: at(10), side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() }).raw, 150, 1e-9);
    // 怪打玩家（玩家防御 0）：怪高 5 级 1.3；怪低 10 级 0.5；怪高 20 级 2.0（上限）；怪低 20 级 0.3（下限）
    near(calc({ attacker: atk100(25), defender: at(20), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() }).raw, 130, 1e-9);
    near(calc({ attacker: atk100(10), defender: at(20), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() }).raw, 50, 1e-9);
    near(calc({ attacker: atk100(40), defender: at(20), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() }).raw, 200, 1e-9);
    near(calc({ attacker: atk100(1), defender: at(21), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() }).raw, 30, 1e-9);
});

// 设计 02 §4.1 的四个验算：[玩家等级, 怪物等级, 文档每箭伤害, 文档怪物生命, 箭数]（全部按标准装、不暴击、不浮动）
const DOC_CHECKS: ReadonlyArray<[number, number, number, number, number]> = [
    [20, 25, 53, 413, 8],
    [20, 30, 24, 527, 22],
    [30, 20, 172, 324, 2],
    [40, 20, 323, 323, 1],   // 文档"1~2 箭"：攻击取整后 215 × 1.5 = 322.5 → 323，正好 1 箭
];
for (const [pl, ml, per, hp, arrows] of DOC_CHECKS) {
    test(`Damage：设计 02 §4.1 验算 ${pl} 级打 ${ml} 级普通怪 ≈ ${per}/箭，生命 ≈ ${hp}，${arrows} 箭`, () => {
        const m = monsterStats(STD_MONSTER, ml);
        const r = calc({ attacker: stdPlayer(pl), defender: m, side: "playerHitsMonster", rand: NO_CRIT_NO_VAR() });
        near(r.amount, per, 1);
        near(m.maxHp, hp, 1);
        assert.equal(Math.ceil(m.maxHp / r.amount), arrows);
    });
}

test("Damage：验算 4 暴击必定 1 箭（40 级打 20 级）", () => {
    const m = monsterStats(STD_MONSTER, 20);
    const r = calc({ attacker: stdPlayer(40), defender: m, side: "playerHitsMonster", rand: seq(0, 0.5) });
    assert.equal(r.crit, true);
    assert.ok(r.amount >= m.maxHp, `${r.amount} vs ${m.maxHp}`);  // 322 × 1.5 ≈ 483 ≥ 323
});

test("Damage：验算 1 同时受到的伤害 ×1.3（25 级怪打 20 级玩家）", () => {
    // 玩家防御 0 时，只看等级差：怪物攻击 × 1.3
    const m = monsterStats(STD_MONSTER, 25);
    const r = calc({ attacker: m, defender: mk({ level: 20 }), side: "monsterHitsPlayer", rand: NO_CRIT_NO_VAR() });
    near(r.levelFactor, 1.3, 1e-12);
    near(r.raw, m.atk * 1.3, 1e-9);
});

// ── Progression ──

test("Progression：新存档 1 级 0 经验，所需 100", () => {
    const p = new Progression();
    p.deserialize(undefined);
    assert.equal(p.level, 1);
    assert.equal(p.xp, 0);
    assert.equal(p.realm, 0);
    assert.equal(p.xpNeeded, 100);
    assert.equal(p.saveKey, "progression");
});

test("Progression：刚好升级、溢出经验", () => {
    const p = new Progression();
    let r = p.gain(99);
    assert.equal(r.levelsGained, 0);
    assert.equal(p.xp, 99);
    r = p.gain(1);
    assert.equal(r.levelsGained, 1);
    assert.equal(p.level, 2);
    assert.equal(p.xp, 0);
    near(p.xpNeeded, 109, 1e-9);
    r = p.gain(150);                         // 2 级需要 109，溢出 41
    assert.equal(p.level, 3);
    near(p.xp, 41, 1e-9);
});

test("Progression：一次连续升 3 级（100 + 109 + 119 = 328）", () => {
    const p = new Progression();
    const r = p.gain(330);
    assert.equal(r.levelsGained, 3);
    assert.equal(r.level, 4);
    assert.equal(p.xp, 2);
    assert.equal(r.gained, 330);
});

test("Progression：负数、NaN 不加经验", () => {
    const p = new Progression();
    assert.equal(p.gain(-5).gained, 0);
    assert.equal(p.gain(NaN).gained, 0);
    assert.equal(p.xp, 0);
});

test("Progression：击杀经验和经验递减（设计 02 §6.2）", () => {
    // 经验全部是整数：怪物经验先取整（10 级 4 × 1.09^9 = 8.69 → 9），递减后再四舍五入，最少 1 点
    assert.equal(killXp(1, 1), 4);                    // 4 × 1.09^0
    assert.equal(killXp(1, 1, 1, true), 20);          // 精英 ×5
    assert.equal(killXp(1, 1, 2), 8);                 // xpMul ×2
    assert.equal(killXp(6, 1), 3);                    // 高 5 级：4 × 0.85 = 3.4 → 3
    assert.equal(killXp(9, 1), 2);                    // 高 8 级：4 × 0.4 = 1.6 → 2
    assert.equal(killXp(20, 10), 1);                  // 高 10 级：9 × 0.1 = 0.9 → 1
    assert.equal(killXp(30, 10), 1);                  // 下限 10%，最少 1 点
    assert.equal(killXp(5, 1), 4);                    // 高 4 级不递减
    assert.equal(killXp(1, 10), 9);                   // 打高级怪不加成
    const p = new Progression();
    p.setLevel(20);
    assert.equal(p.gainFromKill(10).gained, 1);
});

test("Progression：满级后递减按 60 和怪物等级比较（设计 02 §7）", () => {
    assert.equal(killXp(60, 50), 27);    // 高 10 级 → 10%：273 × 0.1 = 27.3 → 27
    assert.equal(killXp(60, 56), 458);   // 高 4 级 → 不递减
});

test("Progression：60 级封顶，之后经验转境界（每 14800 升 1 级境界）", () => {
    const p = new Progression();
    p.setLevel(59);
    // 59 级升 60 需要 100 × 1.09^58 = 14816.2 → 14816
    let r = p.gain(14816 + 100);
    assert.equal(p.level, 60);
    assert.equal(r.levelsGained, 1);
    assert.equal(p.maxed, true);
    near(p.xp, 100, 0.01);
    assert.equal(p.xpNeeded, 14800);
    r = p.gain(14800 * 2);
    assert.equal(p.level, 60);
    assert.equal(r.levelsGained, 0);
    assert.equal(r.realmsGained, 2);
    assert.equal(p.realm, 2);
    near(p.xp, 100, 0.01);
});

test("Progression：境界 200 封顶后不再累计经验", () => {
    const p = new Progression();
    p.deserialize({ level: 60, xp: 14000, realm: 199 });
    const r = p.gain(5000);                  // 只需要 800 就到 200
    assert.equal(p.realm, 200);
    assert.equal(p.xp, 0);
    near(r.gained, 800, 1e-9);
    assert.equal(r.realmsGained, 1);
    assert.equal(p.gain(1000).gained, 0);
    assert.equal(p.realm, 200);
});

test("Progression：从 1 级一路升到 60 级（设计 02 §6.1 总计约 17.8 万，每级取整后合计 178334）", () => {
    const p = new Progression();
    const r = p.gain(178335);
    assert.equal(r.level, 60);
    assert.equal(r.levelsGained, 59);
    assert.equal(p.xp, 1);
    const q = new Progression();
    q.gain(178333);
    assert.equal(q.level, 59);
});

test("Progression：serialize / deserialize 往返", () => {
    const p = new Progression();
    p.gain(330);
    const data = JSON.parse(JSON.stringify(p.serialize()));
    const q = new Progression();
    q.deserialize(data);
    assert.equal(q.level, 4);
    assert.equal(q.xp, 2);
    assert.deepEqual(q.serialize(), p.serialize());

    const m = new Progression();
    m.deserialize({ level: 60, xp: 123, realm: 7 });
    assert.deepEqual(m.serialize(), { level: 60, xp: 123, realm: 7 });
});

test("Progression：坏存档退回合法值，经验超额时按升级处理", () => {
    const p = new Progression();
    p.deserialize({ level: 999, xp: -5, realm: 3 } as never);
    assert.equal(p.level, 60);
    assert.equal(p.xp, 0);
    assert.equal(p.realm, 3);
    p.deserialize({ level: "x", xp: null, realm: undefined } as never);
    assert.deepEqual(p.serialize(), { level: 1, xp: 0, realm: 0 });
    p.deserialize({ level: 1, xp: 150, realm: 5 });   // 60 级以前境界无效；150 经验 = 升 1 级余 50
    assert.deepEqual(p.serialize(), { level: 2, xp: 50, realm: 0 });
});

// 复核建议 1：减伤用攻击者等级（设计 02 §4：减伤 = 防御 / (防御 + 40 × 攻击者等级 + 200)）
test("减伤按攻击者等级计算：25 级怪打 20 级标准防御的玩家，减伤 0.375", () => {
  // 手算：20 级标准防御 = 18 × 20 × 2 = 720；720 / (720 + 40 × 25 + 200) = 720 / 1920 = 0.375
  const atk = monsterStats(UNIT_DEFS.wolf, 25);
  const def = stdPlayer(20);
  const r = calc({ attacker: atk, defender: def, side: "monsterHitsPlayer", rand: () => 0.999 });
  near(r.reduction, 0.375, 1e-9, "减伤");
});
