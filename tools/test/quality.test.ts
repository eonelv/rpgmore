/**
 * 任务 1.10a 的单元测试：core/Quality.ts（选档）、data/Quality.ts（三档上限），以及读者是否按当前档位取上限
 * （ChaseSlots + capsFor、Loot、ParticlePool、DamageText 的同屏上限；后两个用假 Laya 全局跑真实代码）。
 * 设计数值用字面量断言（计划修订 #51）：设计 23 §3 的同屏上限表，预警圈一行来自计划修订 #57。
 */
import { test, assert } from "./run.ts";
import { Quality, QualityEnv, chooseTier, parseTier, quality } from "../../src/core/Quality.ts";
import { QUALITY_CAPS, capsFor } from "../../src/data/Quality.ts";
import { ChaseSlots } from "../../src/game/actors/MonsterBrain.ts";
import { Loot, LootView } from "../../src/game/items/Loot.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { ParticlePool } from "../../src/world/Projectiles.ts";
import { DamageText } from "../../src/ui/DamageText.ts";

test("设计 23 §3：三档同屏上限", () => {
    assert.deepEqual({ ...QUALITY_CAPS.high }, { damageText: 40, lootBeams: 30, telegraphs: 16, chasers: 8, activeMonsters: 60, particles: 420 });
    assert.deepEqual({ ...QUALITY_CAPS.mid }, { damageText: 30, lootBeams: 20, telegraphs: 12, chasers: 8, activeMonsters: 40, particles: 300 });
    assert.deepEqual({ ...QUALITY_CAPS.low }, { damageText: 20, lootBeams: 12, telegraphs: 8, chasers: 6, activeMonsters: 25, particles: 160 });
    assert.equal(capsFor("mid").telegraphs, 12);
});

test("档位名解析：大小写、空白不敏感，不认识的为 null", () => {
    assert.equal(parseTier("high"), "high");
    assert.equal(parseTier(" Mid "), "mid");
    assert.equal(parseTier("LOW"), "low");
    assert.equal(parseTier("ultra"), null);
    assert.equal(parseTier(""), null);
    assert.equal(parseTier(null), null);
    assert.equal(parseTier(undefined), null);
});

test("选档：手机中档、其他高档", () => {
    assert.deepEqual(chooseTier({ mobile: true, url: null, stored: null }), { tier: "mid", source: "device" });
    assert.deepEqual(chooseTier({ mobile: false, url: null, stored: null }), { tier: "high", source: "device" });
});

test("选档优先级：URL 参数 > localStorage > 设备；无效值跳过", () => {
    assert.deepEqual(chooseTier({ mobile: false, url: "low", stored: "mid" }), { tier: "low", source: "url" });
    assert.deepEqual(chooseTier({ mobile: false, url: null, stored: "mid" }), { tier: "mid", source: "storage" });
    assert.deepEqual(chooseTier({ mobile: true, url: "bad", stored: "high" }), { tier: "high", source: "storage" });
    assert.deepEqual(chooseTier({ mobile: true, url: "bad", stored: "bad" }), { tier: "mid", source: "device" });
});

test("Quality：第一次读时检测环境；set 注入；reset 后重新检测", () => {
    let env: QualityEnv = { mobile: true, url: null, stored: null };
    let reads = 0;
    const q = new Quality(() => { reads++; return env; });
    assert.equal(reads, 0);                    // 构造时不读环境（Laya 可能还没初始化）
    assert.equal(q.tier, "mid");
    assert.equal(q.source, "device");
    assert.equal(q.tier, "mid");
    assert.equal(reads, 1);                    // 只检测一次
    q.set("low");
    assert.equal(q.tier, "low");
    assert.equal(q.source, "set");
    env = { mobile: false, url: "high", stored: null };
    q.reset();
    assert.equal(q.tier, "high");
    assert.equal(q.source, "url");
});

test("Node 里没有 Laya、location：全局档位按非手机选高档", () => {
    quality.reset();
    try {
        assert.equal(quality.tier, "high");
    } finally { quality.reset(); }
});

test("追击名额按当前档位：低档 6 只，切到高档 8 只", () => {
    quality.set("low");
    try {
        const s = new ChaseSlots(() => capsFor(quality.tier).chasers);
        let got = 0;
        for (let id = 1; id <= 10; id++) if (s.want(id)) got++;
        assert.equal(got, 6);
        quality.set("high");
        for (let id = 7; id <= 10; id++) s.want(id);
        assert.equal(s.count, 8);
    } finally { quality.reset(); }
});

function fakeView(): { view: LootView; created: () => number } {
    let n = 0;
    return {
        view: { create() { n++; return { setKind() { }, place() { }, setVisible() { }, dispose() { } }; } },
        created: () => n,
    };
}

test("掉落物同屏上限默认按当前档位：低档 12、中档 20；超出的直接记入钱包", () => {
    for (const [tier, cap] of [["low", 12], ["mid", 20], ["high", 30]] as const) {
        quality.set(tier);
        try {
            const wallet = new Wallet();
            const f = fakeView();
            const loot = new Loot({ player: { pos: { x: 1000, z: 0 } }, gold: wallet, mats: { addMaterial: () => 0 }, items: null, view: f.view, ground: () => 0, noEvents: true });
            let drops = 0;
            for (let i = 0; i < 40; i++) drops += loot.drop("ghost", 1, false, 0, 0, 100 + i);
            assert.ok(drops > cap);
            assert.equal(loot.count, cap, `${tier} 档`);
            assert.equal(f.created(), cap);
            assert.ok(wallet.gold > 0, "超出上限的已经入账");
            loot.destroy();
        } finally { quality.reset(); }
    }
});

test("掉落物：档位中途调低，下一次掉落时把多出来的都收进钱包", () => {
    quality.set("high");
    try {
        const wallet = new Wallet();
        const loot = new Loot({ player: { pos: { x: 1000, z: 0 } }, gold: wallet, mats: { addMaterial: () => 0 }, items: null, view: fakeView().view, ground: () => 0, noEvents: true });
        for (let i = 0; i < 40; i++) loot.drop("ghost", 1, false, 0, 0, 100 + i);
        assert.equal(loot.count, 30);
        quality.set("low");
        loot.drop("ghost", 1, false, 0, 0, 999);
        assert.equal(loot.count, 12);
        loot.destroy();
    } finally { quality.reset(); }
});

test("Loot 的 cap 选项可以注入（不依赖全局档位）", () => {
    const loot = new Loot({ player: { pos: { x: 1000, z: 0 } }, gold: new Wallet(), mats: { addMaterial: () => 0 }, items: null, view: fakeView().view, ground: () => 0, noEvents: true, cap: () => 3 });
    for (let i = 0; i < 10; i++) loot.drop("ghost", 1, false, 0, 0, 100 + i);
    assert.equal(loot.count, 3);
    loot.destroy();
});

/** 什么都接受的假 Laya（任何属性、调用、new 都返回它自己），用完恢复 */
const STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : STUB),
    apply: () => STUB, construct: () => STUB, set: () => true,
});
function withFakeLaya(fn: () => void) {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = STUB;
    try { fn(); } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
        quality.reset();
    }
}

test("粒子同屏上限按当前档位：高档 420；切到低档后复用空闲粒子也不超过 160（1.10a 复核建议 2）", () => withFakeLaya(() => {
    quality.set("high");
    const p = new ParticlePool(STUB, STUB);
    for (let i = 0; i < 500; i++) p.emit("dust", 0, 0, 0, 0, 0, 0, 1, 1);
    assert.equal(p.count, 420);
    p.update(2);                                     // 全部到期，进空闲列表
    assert.equal(p.count, 0);
    quality.set("low");
    for (let i = 0; i < 500; i++) p.emit("dust", 0, 0, 0, 0, 0, 0, 1, 1);
    assert.equal(p.count, 160);
    quality.set("mid");
    for (let i = 0; i < 500; i++) p.emit("glow", 0, 0, 0, 0, 0, 0, 1, 1);
    assert.equal(p.count, 300);
}));

test("伤害数字同屏上限按当前档位：低档 20、中档 30、高档 40（满了替换最老的）", () => withFakeLaya(() => {
    for (const [tier, cap] of [["low", 20], ["mid", 30], ["high", 40]] as const) {
        quality.set(tier);
        const fb: { onDamage: ((x: number, z: number, d: number, t: "normal", k: string, key: number) => void) | null } = { onDamage: null };
        const d = new DamageText(STUB, fb as any);
        for (let i = 0; i < 50; i++) fb.onDamage!(i * 10, 0, 5, "normal", "wolf", i);   // 50 个不同目标，不合并
        assert.equal((d as unknown as { live: unknown[] }).live.length, cap, `${tier} 档`);
        d.destroy();
    }
}));
