/**
 * 任务 4.7 坐骑的测试：地形分类和系数、召唤（1 秒、冷却 3 秒、战斗中 / 水里 / 忙时不能）、骑乘速度、冲刺参数、
 * 被撞下（> 10% 生命，10 秒不能召唤）、进水下马、存档；野马群（逃跑、喘气）、驯服（前置、条满成功、失衡 3 次、灵息耗尽、受伤、冷却 30 秒）；
 * 骑乘战斗（普攻 ×0.7、不能蓄力 / 技能 / 翻滚）在 PlayerCombat 里，用 Mounts 的常量核对；驯服界面文字和位置。
 *
 * 设计数值用字面量（设计 06）：草原马 22 米/秒，道路 1.15、草地 1.0、沙地 0.7、林地 0.7、雪地 0.6；冲刺 ×1.4、每秒 8 灵息；
 * 召唤 1 秒、冷却 3 秒；超过 10% 生命撞下、10 秒不能召唤；骑乘普攻 ×0.7、仇恨 ×0.7；驯服约 8 秒、失衡 3 次、冷却 30 秒。
 */
import { test, assert, near } from "./run.ts";
import { Mount } from "../../src/game/actors/Mount.ts";
import { Taming, TamingOptions } from "../../src/game/actors/Taming.ts";
import { Stamina } from "../../src/game/actors/Stamina.ts";
import {
    HORSE, MOUNT_AGGRO_MUL, MOUNT_ATTACK_MUL, RARE_COAT_CHANCE, mountTerrainOf, mountToggleText, pickCoat, tameDirVec,
} from "../../src/data/Mounts.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { tamingHudText, tamingLayout } from "../../src/ui/TamingHud.ts";
import { hintLayout } from "../../src/ui/TutorialLayout.ts";

// ───────── 装置 ─────────

/** 格子地图：默认草地；set(gx, gz, kind) 改 */
function grid() {
    const m = new Map<string, number>();
    return {
        kindAt: (gx: number, gz: number) => m.get(gx + "," + gz) ?? Cell.Grass,
        set(gx: number, gz: number, k: number) { m.set(gx + "," + gz, k); },
    };
}

function mkMount() {
    const g = grid();
    const pos = { x: 1, z: 1 };   // 格子 (0, 0)
    let combat = false, busy = false;
    const m = new Mount({ pos, kindAt: g.kindAt, inCombat: () => combat, busy: () => busy, debug: false });
    m.deserialize(undefined);
    const log: string[] = [];
    m.onMounted = id => log.push("up:" + id);
    m.onDismounted = r => log.push("down:" + r);
    return { m, g, pos, log, setCombat(v: boolean) { combat = v; }, setBusy(v: boolean) { busy = v; } };
}

function ride(s: ReturnType<typeof mkMount>) {
    s.m.tame("horse", 0);
    assert.equal(s.m.toggle(), "summon");
    s.m.update(0.5);
    assert.equal(s.m.riding, false);
    s.m.update(0.5);
    assert.equal(s.m.riding, true);
}

// ───────── 数据 ─────────

test("数据：草原马 22 米/秒，地形系数照设计 06 §3，冲刺 ×1.4、8 灵息/秒；骑乘普攻、仇恨 ×0.7", () => {
    assert.equal(HORSE.speed, 22);
    assert.deepEqual(HORSE.terrain, { road: 1.15, grass: 1.0, sand: 0.7, forest: 0.7, snow: 0.6 });
    assert.equal(HORSE.sprintMul, 1.4);
    assert.equal(HORSE.sprintRate, 8);
    assert.equal(HORSE.boss, "galeWolfKing");
    assert.equal(MOUNT_ATTACK_MUL, 0.7);
    assert.equal(MOUNT_AGGRO_MUL, 0.7);
    assert.equal(RARE_COAT_CHANCE, 0.05);
});

test("毛色：< 5% 稀有（最后一种），其余在普通毛色里均分", () => {
    assert.equal(pickCoat(HORSE, 0), 2);
    assert.equal(pickCoat(HORSE, 0.049), 2);
    assert.equal(pickCoat(HORSE, 0.05), 0);
    assert.equal(pickCoat(HORSE, 0.5), 0);
    assert.equal(pickCoat(HORSE, 0.53), 1);
    assert.equal(pickCoat(HORSE, 0.9999), 1);
});

test("地形分类：道路桥 road、沙 sand、冰 snow、草地 grass、旁边有树 forest；水、山、树不能骑", () => {
    const g = grid();
    g.set(0, 0, Cell.Road); g.set(1, 0, Cell.Bridge); g.set(2, 0, Cell.Sand); g.set(3, 0, Cell.Ice);
    g.set(5, 5, Cell.Tree); g.set(6, 6, Cell.Grass);
    g.set(9, 0, Cell.Water); g.set(10, 0, Cell.Mountain);
    assert.equal(mountTerrainOf(g.kindAt, 0, 0), "road");
    assert.equal(mountTerrainOf(g.kindAt, 1, 0), "road");
    assert.equal(mountTerrainOf(g.kindAt, 2, 0), "sand");
    assert.equal(mountTerrainOf(g.kindAt, 3, 0), "snow");
    assert.equal(mountTerrainOf(g.kindAt, 6, 6), "forest");
    assert.equal(mountTerrainOf(g.kindAt, 20, 20), "grass");
    assert.equal(mountTerrainOf(g.kindAt, 9, 0), null);
    assert.equal(mountTerrainOf(g.kindAt, 10, 0), null);
    assert.equal(mountTerrainOf(g.kindAt, 5, 5), null);
});

// ───────── 召唤和骑乘 ─────────

test("召唤：没有坐骑 none；1 秒后上马；骑着按 X 下马，3 秒冷却", () => {
    const s = mkMount();
    assert.equal(s.m.toggle(), "none");
    ride(s);
    assert.deepEqual(s.log, ["up:horse"]);
    assert.equal(s.m.toggle(), "dismount");
    assert.equal(s.m.riding, false);
    assert.equal(s.m.toggle(), "cooldown");
    s.m.update(2.9);
    assert.equal(s.m.toggle(), "cooldown");
    s.m.update(0.2);
    assert.equal(s.m.toggle(), "summon");
    assert.equal(s.m.toggle(), "cancel", "召唤中再按取消");
    assert.equal(s.m.summoning, false);
});

test("不能召唤：战斗中、忙（倒地 / 钓鱼 / 驯服）、站在水里、山上", () => {
    const s = mkMount();
    s.m.tame("horse", 1);
    s.setCombat(true); assert.equal(s.m.toggle(), "combat"); s.setCombat(false);
    s.setBusy(true); assert.equal(s.m.toggle(), "busy"); s.setBusy(false);
    s.g.set(0, 0, Cell.Water); assert.equal(s.m.toggle(), "water");
    s.g.set(0, 0, Cell.Mountain); assert.equal(s.m.toggle(), "mountain");
    s.g.set(0, 0, Cell.Grass); assert.equal(s.m.toggle(), "summon");
});

test("召唤中忙、走进水或山打断召唤；0 伤害不打断", () => {
    for (const k of ["busy", Cell.Water, Cell.Mountain] as const) {
        const s = mkMount();
        s.m.tame("horse", 0);
        s.m.toggle(); s.m.update(0.3);
        s.m.onHurt(0, 1000);
        assert.equal(s.m.summoning, true, "0 伤害不打断");
        if (k === "busy") s.setBusy(true); else s.g.set(0, 0, k);
        s.m.update(0.1);
        assert.equal(s.m.summoning, false, String(k));
        s.m.update(1);
        assert.equal(s.m.riding, false, String(k));
    }
});

test("召唤中受伤、进入战斗打断召唤", () => {
    const s = mkMount();
    s.m.tame("horse", 0);
    s.m.toggle(); s.m.update(0.5);
    s.m.onHurt(1, 1000);
    assert.equal(s.m.summoning, false);
    assert.deepEqual(s.log, ["down:summonHurt"]);
    s.m.toggle(); s.m.update(0.2);
    s.setCombat(true); s.m.update(0.1);
    assert.equal(s.m.summoning, false);
    assert.equal(s.m.riding, false);
});

test("骑乘速度 = 22 × 地形系数；没骑返回步行速度；冲刺参数 ×1.4 / 8", () => {
    const s = mkMount();
    assert.equal(s.m.moveSpeed(14), 14);
    assert.equal(s.m.sprint(), null);
    ride(s);
    near(s.m.moveSpeed(14), 22, 1e-9);
    s.g.set(0, 0, Cell.Road); s.m.update(0.016);
    near(s.m.moveSpeed(14), 25.3, 1e-9);
    s.g.set(0, 0, Cell.Sand); s.m.update(0.016);
    near(s.m.moveSpeed(14), 15.4, 1e-9);
    s.g.set(0, 0, Cell.Grass); s.g.set(1, 1, Cell.Tree); s.m.update(0.016);
    near(s.m.moveSpeed(14), 15.4, 1e-9);
    assert.deepEqual(s.m.sprint(), { mul: 1.4, rate: 8 });
});

test("验收：骑马走道路比步行少 40% 以上用时（25.3 对 14 米/秒）", () => {
    const s = mkMount();
    ride(s);
    s.g.set(0, 0, Cell.Road); s.m.update(0.016);
    assert.ok(1 - 14 / s.m.moveSpeed(14) > 0.4);
});

test("被撞下：一次伤害 > 10% 生命上限下马，10 秒不能召唤；≤ 10% 不下", () => {
    const s = mkMount();
    ride(s);
    s.m.onHurt(100, 1000);
    assert.equal(s.m.riding, true, "正好 10% 不下");
    s.m.onHurt(101, 1000);
    assert.equal(s.m.riding, false);
    assert.equal(s.log.at(-1), "down:knock");
    assert.equal(s.m.toggle(), "knocked");
    s.m.update(9.9);
    assert.equal(s.m.toggle(), "knocked");
    s.m.update(0.2);
    assert.equal(s.m.toggle(), "summon");
    assert.equal(mountToggleText("knocked", 9.1), "刚被撞下马，10 秒后才能召唤");
});

test("骑进水、山下马；倒地等忙状态下马", () => {
    const s = mkMount();
    ride(s);
    s.g.set(0, 0, Cell.Water); s.m.update(0.016);
    assert.equal(s.log.at(-1), "down:water");
    s.g.set(0, 0, Cell.Grass); s.m.update(5);
    s.m.toggle(); s.m.update(1);
    s.g.set(0, 0, Cell.Mountain); s.m.update(0.016);
    assert.equal(s.log.at(-1), "down:mountain");
    s.g.set(0, 0, Cell.Grass); s.m.update(5);
    s.m.toggle(); s.m.update(1);
    s.setBusy(true); s.m.update(0.016);
    assert.equal(s.log.at(-1), "down:busy");
});

test("ride：驯服成功后直接骑上（不走召唤）；没有这只坐骑时不行", () => {
    const s = mkMount();
    assert.equal(s.m.ride("horse"), false);
    s.m.tame("horse", 2);
    assert.equal(s.m.ride("horse"), true);
    assert.equal(s.m.riding, true);
    assert.equal(s.m.coatOf("horse"), 2);
});

test("存档：只存拥有的坐骑和毛色；骑乘状态不存；坏档和不认识的 id 丢掉，毛色截到范围", () => {
    const s = mkMount();
    ride(s);
    // 5.13 存档格式 2 加了当前坐骑 cur（原来断言 { v: 1, owned: { horse: 0 } }），格式 1 仍能读（下一行）
    assert.deepEqual(s.m.serialize(), { v: 2, owned: { horse: 0 }, cur: "horse" });
    s.m.deserialize({ v: 1, owned: { horse: 9, dragon: 1 } });
    assert.equal(s.m.riding, false);
    assert.equal(s.m.coatOf("horse"), 2);
    assert.deepEqual(s.m.ownedIds, ["horse"]);
    // 5.13：格式 2 是现在的格式，不认识的格式改用 3（原来用 v: 2）
    s.m.deserialize({ v: 3, owned: { horse: 0 } });
    assert.equal(s.m.has("horse"), false);
    s.m.deserialize({ v: 1, owned: [] as any });
    assert.equal(s.m.has("horse"), false);
    s.m.deserialize({ v: 1, owned: { horse: "1" as any } });
    assert.equal(s.m.has("horse"), false);
    assert.equal(s.m.tame("horse", 0), true);
    assert.equal(s.m.tame("horse", 1), false, "已有的不重复给");
});

// ───────── 野马和驯服 ─────────

function mkTame(extra: Partial<TamingOptions> = {}) {
    const pos = { x: 0, z: 0 };
    const stamina = new Stamina();
    let unlocked = true, stable = true, owned = false, combat = false, busy = false;
    const t = new Taming({
        pos, center: { x: 0, z: 0 }, walkable: () => true, stamina, inCombat: () => combat,
        unlocked: () => unlocked, hasStable: () => stable, owned: () => owned, busy: () => busy, seed: 777, debug: false, ...extra,
    });
    const ends: string[] = [];
    let tamed: [string, number] | null = null;
    t.onEnded = r => ends.push(r);
    t.onTamed = (id, c) => { tamed = [id, c]; };
    return {
        t, pos, stamina, ends, get tamed() { return tamed; },
        set(o: { unlocked?: boolean; stable?: boolean; owned?: boolean; combat?: boolean; busy?: boolean }) {
            if (o.unlocked !== undefined) unlocked = o.unlocked;
            if (o.stable !== undefined) stable = o.stable;
            if (o.owned !== undefined) owned = o.owned;
            if (o.combat !== undefined) combat = o.combat;
            if (o.busy !== undefined) busy = o.busy;
        },
    };
}

/** 主角站到第 0 匹马身上 */
function standOn(s: ReturnType<typeof mkTame>, i = 0) {
    s.pos.x = s.t.horses[i].x; s.pos.z = s.t.horses[i].z;
}

/** 按提示方向推 dt 秒 */
function follow(s: ReturnType<typeof mkTame>, sec: number, dt = 0.05) {
    for (let t = 0; t < sec - 1e-9 && s.t.active; t += dt) {
        const v = tameDirVec(s.t.prompt);
        s.t.update(dt, v.x, v.z);
        s.stamina.update(0);   // 不恢复
    }
}

test("马群：5 匹，散在中心 30 米内；同一个种子位置相同", () => {
    const a = mkTame(), b = mkTame();
    assert.equal(a.t.horses.length, 5);
    for (const h of a.t.horses) assert.ok(Math.hypot(h.x, h.z) <= 30 + 1e-9);
    assert.deepEqual(a.t.horses.map(h => [h.x, h.z, h.coat]), b.t.horses.map(h => [h.x, h.z, h.coat]));
});

test("马群：主角靠近 12 米内就逃，最多 3 秒，然后喘气 3 秒不动", () => {
    const s = mkTame();
    const h = s.t.horses[0];
    s.pos.x = h.x + 5; s.pos.z = h.z;
    const x0 = h.x;
    s.t.update(0.1, 0, 0);
    assert.equal(h.mode, "flee");
    for (let i = 0; i < 29; i++) s.t.update(0.1, 0, 0);
    assert.ok(h.x < x0 - 40, `逃了 ${x0 - h.x} 米`);
    s.t.update(0.1, 0, 0);
    assert.equal(h.mode, "rest");
    const x1 = h.x;
    s.pos.x = h.x + 1; s.pos.z = h.z;
    for (let i = 0; i < 25; i++) s.t.update(0.1, 0, 0);
    assert.equal(h.x, x1, "喘气时不动");
});

test("马群：主角离中心超过 160 米时不更新", () => {
    const s = mkTame();
    s.pos.x = 500;
    const before = s.t.horses.map(h => [h.x, h.z]);
    for (let i = 0; i < 10; i++) s.t.update(0.1, 0, 0);
    assert.deepEqual(s.t.horses.map(h => [h.x, h.z]), before);
});

test("驯服开始的条件：够近、没有、打败狼王、有马厩、不在冷却、不在战斗、灵息 ≥ 60", () => {
    const s = mkTame();
    s.pos.x = 999;
    assert.equal(s.t.check(999, 0), "far");
    standOn(s);
    s.set({ owned: true }); assert.equal(s.t.start(), "owned"); s.set({ owned: false });
    s.set({ unlocked: false }); assert.equal(s.t.start(), "locked"); s.set({ unlocked: true });
    s.set({ stable: false }); assert.equal(s.t.start(), "noStable"); s.set({ stable: true });
    s.set({ combat: true }); assert.equal(s.t.start(), "combat"); s.set({ combat: false });
    s.set({ busy: true }); assert.equal(s.t.start(), "busy"); s.set({ busy: false });
    s.stamina.value = 59; assert.equal(s.t.start(), "noStamina"); s.stamina.value = 100;
    assert.equal(s.t.start(), "ok");
    assert.equal(s.t.active, true);
});

test("驯服：一直跟对方向约 8 秒成功，马从马群移走，onTamed 给毛色", () => {
    const s = mkTame();
    standOn(s);
    const coat = s.t.horses[0].coat;
    s.t.start();
    follow(s, 7.9);
    assert.equal(s.t.active, true);
    follow(s, 0.2);
    assert.equal(s.t.active, false);
    assert.deepEqual(s.ends, ["ok"]);
    assert.deepEqual(s.tamed, ["horse", coat]);
    assert.equal(s.t.horses[0].present, false);
    near(s.stamina.value, 100 - 8 * 6, 0.5, "8 秒每秒 6 灵息");
});

test("驯服：不动（方向一直不对）失衡 3 次被甩下，30 秒冷却", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    let slips = 0;
    s.t.onSlip = () => { slips++; };
    for (let i = 0; i < 200 && s.t.active; i++) s.t.update(0.05, 0, 0);
    assert.equal(slips, 3);
    assert.deepEqual(s.ends, ["slips"]);
    assert.equal(s.t.cooldown, 30);
    standOn(s, 1);
    assert.equal(s.t.start(), "cooldown");
    for (let i = 0; i < 300; i++) s.t.update(0.1, 0, 0);
    standOn(s, 1);
    s.t.horses[1].mode = "rest"; s.t.horses[1].t = 10;
    s.stamina.value = 100;
    assert.equal(s.t.start(), "ok");
});

test("驯服：miss 只是提示：没按对持续 0.2 秒才报（没按 idle、按反 wrong、斜 45° mixed），按对清掉；判定不变", () => {
    const s = mkTame();
    standOn(s);
    assert.equal(s.t.miss, null);
    s.t.start();
    s.t.update(0.5, 0, 0);   // 这一帧开头还在反应时间里，之后反应时间用完
    assert.equal(s.t.miss, null, "反应时间里不算错");
    s.t.update(0.1, 0, 0);
    assert.equal(s.t.miss, null, "没按 0.1 秒还不报（换键的空档）");
    s.t.update(0.15, 0, 0);
    assert.equal(s.t.miss, "idle");
    const v = tameDirVec(s.t.prompt), d = Math.SQRT1_2;
    s.t.update(0.1, -v.x, -v.z);
    assert.equal(s.t.miss, null, "换了原因重新计时");
    s.t.update(0.1, -v.x, -v.z);
    assert.equal(s.t.miss, "wrong");
    const p0 = s.t.progress;
    for (let i = 0; i < 3; i++) s.t.update(0.1, (v.x - v.z) * d, (v.z + v.x) * d);
    assert.equal(s.t.miss, "mixed");
    assert.ok(s.t.progress < p0, "斜向照旧算不对、条倒退");
    s.t.update(0.01, v.x, v.z);
    assert.equal(s.t.miss, null);
});

test("驯服：按对时松键换键的一两帧空档不标红", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    let flagged = false;
    for (let i = 0; i < 300 && s.t.active; i++) {
        const v = tameDirVec(s.t.prompt);
        if (i % 25 < 3) s.t.update(0.02, 0, 0); else s.t.update(0.02, v.x, v.z);
        if (s.t.miss !== null) flagged = true;
    }
    assert.equal(flagged, false);
});

test("驯服：换方向后 0.5 秒是反应时间，条照常涨、不算失衡；之后方向不对条倒退", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    for (let i = 0; i < 10; i++) s.t.update(0.04, 0, 0);   // 0.4 秒，都在反应时间里
    assert.equal(s.t.slips, 0);
    near(s.t.progress, 0.4 / 8, 1e-9);
    for (let i = 0; i < 5; i++) s.t.update(0.04, 0, 0);   // 再 0.2 秒：前 0.1 秒（2.5 帧，按帧开头判断是 3 帧）涨，后面倒退
    assert.ok(s.t.progress < (0.4 + 0.12 + 1e-9) / 8 && s.t.progress > 0.4 / 8, `进度 ${s.t.progress * 8}`);
    const p0 = s.t.progress;
    for (let i = 0; i < 5; i++) s.t.update(0.04, 0, 0);
    near(s.t.progress, p0 - 0.5 * 0.2 / 8, 1e-9);
});

/** 模拟反应延迟 delay 秒的玩家：看到新方向后 delay 秒才推过去，之前一直推着旧方向 */
function playWithDelay(seed: number, delay: number, stamina: number): string {
    const s = mkTame({ seed });
    standOn(s);
    s.stamina.value = stamina;
    if (s.t.start() !== "ok") return "start:" + s.t.check(s.pos.x, s.pos.z);
    let shown = s.t.prompt, held = s.t.prompt, since = 0;
    for (let i = 0; i < 2000 && s.t.active; i++) {
        if (s.t.prompt !== shown) { shown = s.t.prompt; since = 0; }
        if (since >= delay) held = shown;
        const v = tameDirVec(held);
        s.t.update(0.02, v.x, v.z);
        since += 0.02;
    }
    return s.ends[0] ?? "running";
}

test("驯服：反应延迟 0~0.45 秒的玩家都能成功（各 30 个种子，灵息 60 起步）", () => {
    for (const delay of [0, 0.25, 0.35, 0.45]) {
        for (let seed = 1; seed <= 30; seed++) assert.equal(playWithDelay(seed, delay, 60), "ok", `延迟 ${delay} 种子 ${seed}`);
    }
});

test("驯服：反应太慢（1.2 秒）会失衡被甩下", () => {
    let fails = 0;
    for (let seed = 1; seed <= 20; seed++) if (playWithDelay(seed, 1.2, 100) !== "ok") fails++;
    assert.equal(fails, 20);
});

test("驯服：提示方向按 1.5 秒换，新方向和旧的不同；方向对时清掉失衡计时", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    const seen: string[] = [s.t.prompt];
    for (let i = 0; i < 300; i++) {
        const v = tameDirVec(s.t.prompt);
        s.t.update(0.02, v.x, v.z);
        if (s.t.prompt !== seen[seen.length - 1]) seen.push(s.t.prompt);
        if (!s.t.active) break;
    }
    assert.ok(seen.length >= 4, `换了 ${seen.length - 1} 次`);
    // 交替：0.6 秒错 + 0.1 秒对，反复，失衡计时每次被清零，永远到不了 0.8 秒
    const b = mkTame();
    standOn(b);
    b.t.start();
    for (let i = 0; i < 25; i++) b.t.update(0.02, 0, 0);   // 过反应时间
    for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 30; i++) b.t.update(0.02, 0, 0);
        const v = tameDirVec(b.t.prompt);
        for (let i = 0; i < 5; i++) b.t.update(0.02, v.x, v.z);
    }
    assert.equal(b.t.slips, 0);
});

test("驯服：灵息耗尽被甩下；受伤、打开面板中断", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    s.stamina.value = 5;
    follow(s, 1);
    assert.deepEqual(s.ends, ["stamina"]);
    const b = mkTame();
    standOn(b);
    b.t.start();
    b.t.interrupt("hurt");
    assert.deepEqual(b.ends, ["hurt"]);
    assert.equal(b.t.cooldown, 30);
    b.t.interrupt("blocked");
    assert.deepEqual(b.ends, ["hurt"], "没在驯时不调");
});

test("驯服中主角跟着马走；被甩下时落在马旁边", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    const h = s.t.horses[0];
    follow(s, 1);
    assert.equal(s.pos.x, h.x);
    assert.equal(s.pos.z, h.z);
    s.t.interrupt("hurt");
    near(Math.hypot(s.pos.x - h.x, s.pos.z - h.z), 1.5, 1e-6);
    assert.equal(h.mode, "flee", "被甩下后马跑开");
});

test("reset：立即结束驯服，不调回调、不进冷却", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    s.t.reset();
    assert.equal(s.t.active, false);
    assert.deepEqual(s.ends, []);
    assert.equal(s.t.cooldown, 0);
});

// ───────── 驯服界面 ─────────

test("驯服界面：文字写方向和剩余失衡次数；位置在操作提示里", () => {
    const v = { active: true, progress: 0.5, slips: 1, prompt: "left" as const, miss: null };
    assert.equal(tamingHudText(v, false), "长按 ← 左　还能失衡 2 次");
    assert.equal(tamingHudText(v, true), "摇杆一直推 ← 左　还能失衡 2 次");
    assert.equal(tamingHudText({ ...v, miss: "idle" }, false), "松手了！长按 ← 左　还能失衡 2 次");
    assert.equal(tamingHudText({ ...v, miss: "mixed" }, false), "松开别的方向键！长按 ← 左　还能失衡 2 次");
    assert.equal(tamingHudText({ ...v, miss: "wrong" }, true), "方向不对！摇杆一直推 ← 左　还能失衡 2 次");
    assert.equal(tamingHudText({ ...v, active: false }, false), "");
    for (const [W, H] of [[1334, 750], [421.7, 750], [375, 667]] as const) for (const touch of [false, true]) {
        const r = tamingLayout(W, H, touch, 0), h = hintLayout(W, H, touch, 0);
        assert.ok(r.x >= h.x && r.x + r.w <= h.x + h.w + 1 && r.y >= h.y - 1 && r.y + r.h <= h.y + h.h + 1, `${W}x${H}`);
    }
});

// ───────── 骑乘战斗（PlayerCombat 的 riding 分支） ─────────

test("骑乘战斗：不能翻滚、不能放技能；蓄力键按普攻；放箭时伤害 ×0.7", async () => {
    const { PlayerCombat } = await import("../../src/game/combat/PlayerCombat.ts");
    let riding = true;
    const calls: string[] = [];
    const shot = { charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false, element: "none", elementStacks: 1 };
    const fired: number[] = [];
    const c = Object.create(PlayerCombat.prototype) as any;
    c.riding = () => riding;
    c._element = "none";
    c.shot = shot;
    c.muzzle = {};
    c.atkTarget = null;
    c.onAttack = () => { };
    c.onBowDraw = () => calls.push("draw");
    c.onArrowFired = () => { };
    c.navigator = { cancel() { } };
    c.monsters = { nearest: () => null };
    c.arrows = { fire: (_m: unknown, _x: number, _y: number, _z: number, _t: unknown, s: { skillMul: number }) => fired.push(s.skillMul) };
    c.skills = { check: () => { calls.push("skillCheck"); return "ok"; }, cast: () => "ok" };
    c.player = {
        canAttack: true, path: [], pending: null, finalTarget: null, heading: 0, pos: { x: 0, z: 0 },
        requestDodge: () => calls.push("dodge"), startAttack: () => calls.push("attack"), startCharge: () => calls.push("charge"),
        cancelCharge() { }, syncNode() { }, muzzle() { }, fillShot: (o: typeof shot) => { o.skillMul = 1; return o; },
    };
    c.dodge();
    assert.equal(c.castSkill(0), "busy");
    assert.equal(c.beginCharge(), true);
    assert.deepEqual(calls, ["attack", "draw"], "没翻滚、没查技能、没蓄力，按普攻拉弓");
    // 放箭（releaseArrow 是私有的，直接调）。groundY 要用世界生成，这里给个目标绕开
    c.atkTarget = { dead: false, pos: { x: 0, z: 5 }, centerY: 1 };
    c.releaseArrow();
    near(fired[0], 0.7, 1e-9);
    riding = false;
    c.atkTarget = { dead: false, pos: { x: 0, z: 5 }, centerY: 1 };
    c.releaseArrow();
    near(fired[1], 1, 1e-9);
    c.dodge();
    assert.equal(calls.at(-1), "dodge");
});

// ───────── 冲刺参数接进 PlayerMovement ─────────

test("PlayerMovement：sprintParams 给的冲刺倍数和每秒灵息生效；返回 null 时用步行的 ×1.5 / 10", async () => {
    const { PlayerMovement } = await import("../../src/game/actors/PlayerMovement.ts");
    const run = (params: { mul: number; rate: number } | null) => {
        const stamina = new Stamina();
        const moved: number[] = [];
        const player: any = {
            dead: false, dodging: false, drawing: false, charging: false, path: [], pending: null, speed: 10, stamina,
            moveDirX: 0, moveDirZ: 0, moveFree: (dx: number, dz: number) => moved.push(Math.hypot(dx, dz)), advance: () => false,
        };
        const input: any = { readMove(o: any) { o.x = 1; o.z = 0; o.k = 1; }, held: (a: string) => a === "sprint" };
        const m = new PlayerMovement(player, input, { yaw: 0 } as any, { cancel() { }, continuePartial() { } } as any);
        m.sprintParams = () => params;
        m.update(1);
        return { step: moved[0], used: 100 - stamina.value };
    };
    const ride = run({ mul: 1.4, rate: 8 });
    near(ride.step, 14, 1e-9);
    near(ride.used, 8, 1e-9);
    const walk = run(null);
    near(walk.step, 15, 1e-9);
    near(walk.used, 10, 1e-9);
});

test("驯服：斜向输入不算对（不能一个斜向同时算两个方向）；斜向乱按不能成功", () => {
    const s = mkTame();
    standOn(s);
    s.t.start();
    for (let i = 0; i < 30; i++) s.t.update(0.02, 0, 0);   // 过反应时间
    const p0 = s.t.progress;
    const v = tameDirVec(s.t.prompt), d = Math.SQRT1_2;
    // 提示方向转 45° 的斜向：不算对，条倒退
    s.t.update(0.02, (v.x - v.z) * d, (v.z + v.x) * d);
    assert.ok(s.t.progress < p0);
    // 转 30°（摇杆推得不太准）：算对，条涨
    const p1 = s.t.progress, c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6);
    s.t.update(0.02, v.x * c - v.z * sn, v.z * c + v.x * sn);
    assert.ok(s.t.progress > p1, "偏 30° 算对");
    const diag: [number, number][] = [[d, -d], [-d, d], [d, d], [-d, -d]];
    for (const pattern of [[0], [0, 1], [0, 2, 1, 3]]) {
        let wins = 0;
        for (let seed = 1; seed <= 30; seed++) {
            const b = mkTame({ seed });
            standOn(b);
            b.t.start();
            for (let i = 0; i < 3000 && b.t.active; i++) {
                const [x, z] = diag[pattern[Math.floor(i / 5) % pattern.length]];
                b.t.update(0.02, x, z);
                b.stamina.update(0.02);
            }
            if (b.ends[0] === "ok") wins++;
        }
        assert.equal(wins, 0, `斜向 ${pattern.join(",")}`);
    }
});

test("驯服：失衡一次后换新的提示方向", () => {
    for (let seed = 1; seed <= 10; seed++) {
        const s = mkTame({ seed });
        standOn(s);
        s.t.start();
        let before = s.t.prompt;
        // 一直推着当前提示的反方向，直到第一次失衡（失衡发生在 1.5 秒换向之前：0.5 + 0.8 = 1.3 秒）
        for (let i = 0; i < 100 && s.t.slips === 0; i++) {
            before = s.t.prompt;
            const v = tameDirVec(s.t.prompt);
            s.t.update(0.02, -v.x, -v.z);
        }
        assert.equal(s.t.slips, 1);
        assert.notEqual(s.t.prompt, before, `种子 ${seed}`);
    }
});
