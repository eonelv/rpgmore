/**
 * 任务 2.2 的单元测试：game/items/Inventory.ts（背包、装备栏、素材袋、uid、存档）、game/items/Wallet.ts 的过渡转发、
 * core/Save.ts 的 v1 → v2 迁移、game/combat/Stats.ts 的 recalc，以及 #74 ② 的验收数值（几箭打死 1 级狼和小恶魔）。
 *
 * 设计数值（60 格、999、弓 7.7、衣服 64、蓝 1.3、强化 4%/级、狼 102 血等）用字面量断言（计划修订 #51），
 * 手算过程写在注释里。装备用字面量构造（不用 generateItem），开局白装除外。
 */
import { test, assert, near } from "./run.ts";
import { CURRENT_VERSION, SaveFile, SaveManager, checksumOf, migrations } from "../../src/core/Save.ts";
import { EquipSlot, Inventory, InventorySave, ItemSink, MaterialSink } from "../../src/game/items/Inventory.ts";
import { ItemInstance } from "../../src/game/items/Item.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Stats, monsterStats, playerStats, recalc } from "../../src/game/combat/Stats.ts";
import { calc } from "../../src/game/combat/Damage.ts";
import { UNIT_DEFS } from "../../src/data/Units.ts";

const SEED = 4242;

/** 字面量构造一件装备（默认 1 级白猎弓） */
function mk(p: Partial<ItemInstance> = {}): ItemInstance {
    return {
        uid: 1, templateId: "bow_hunter", slot: "bow", level: 1, quality: "white", mainOption: "atk",
        affixes: [], playAffixes: [], enhance: 0, rerolls: 0, ...p,
    };
}
const bow = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, ...p });
const armor = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", ...p });
const trinket = (uid: number, p: Partial<ItemInstance> = {}) => mk({ uid, templateId: "trinket_ring", slot: "trinket", mainOption: "critRate", ...p });

/** 新开局的背包（已送白装），并记录 onEquipChanged */
function fresh() {
    const inv = new Inventory();
    inv.deserialize(undefined);
    const changed: EquipSlot[] = [];
    inv.onEquipChanged = s => changed.push(s);
    return { inv, changed };
}

/** 空背包（不送白装：读一个已经送过、什么都没有的存档） */
function empty() {
    const inv = new Inventory();
    inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, trinket1: null, trinket2: null }, mats: {}, starterGiven: true });
    const changed: EquipSlot[] = [];
    inv.onEquipChanged = s => changed.push(s);
    return { inv, changed };
}

/** 读档并返回背包（静音 console.warn） */
function load(d: unknown): Inventory {
    const inv = new Inventory();
    const w = console.warn;
    console.warn = () => { };
    try { inv.deserialize(d as InventorySave); } finally { console.warn = w; }
    return inv;
}

function v1File(data: Record<string, unknown>, version = 1): SaveFile {
    return { version, seed: SEED, savedAt: 0, revision: 1, playTime: 0, data, checksum: checksumOf(data) };
}

// ───────────────────────── 新开局 ─────────────────────────

test("新开局：送 1 级白装猎弓和布衣并装上，背包空，nextUid = 3，不触发 onEquipChanged", () => {
    const { inv, changed } = fresh();
    const b = inv.equippedIn("bow"), a = inv.equippedIn("armor");
    assert.ok(b && a);
    assert.deepEqual([b.templateId, b.quality, b.level, b.uid], ["bow_hunter", "white", 1, 1]);
    assert.deepEqual([a.templateId, a.quality, a.level, a.uid], ["armor_cloth", "white", 1, 2]);
    assert.equal(b.affixes.length, 0);
    assert.equal(inv.equippedIn("trinket1"), null);
    assert.equal(inv.equippedIn("trinket2"), null);
    assert.equal(inv.count, 0);
    assert.equal(inv.nextUid, 3);
    assert.deepEqual(changed, []);
    assert.equal(inv.serialize().starterGiven, true);
    assert.equal(inv.saveKey, "inventory");
    assert.equal(inv.capacity, 60);
    // 白装开局：攻击 20 + 7.7 = 27.7，生命 200 + 64 = 264（2.1 日志 #74 ② 的新数据）
    const s = recalc(1, inv.equippedItems());
    near(s.atk, 27.7, 1e-9);
    assert.equal(s.maxHp, 264);
});

test("新开局：再读一次已送过的存档不会重复送；SaveManager.newGame 也会送", () => {
    const { inv } = fresh();
    const d = JSON.parse(JSON.stringify(inv.serialize()));
    const inv2 = load(d);
    assert.equal(inv2.count, 0);
    assert.equal(inv2.equippedItems().length, 2);
    assert.equal(inv2.nextUid, 3);
    const m = new SaveManager(SEED);
    const inv3 = new Inventory();
    m.register(inv3);
    assert.deepEqual(m.newGame(), []);
    assert.equal(inv3.equippedItems().length, 2);
});

// ───────────────────────── 背包容量 ─────────────────────────

test("满格：60 件后 addItem 返回 false，不改状态；结构接口 ItemSink 可用", () => {
    const { inv } = empty();
    const sink: ItemSink = inv;
    for (let i = 0; i < 60; i++) assert.equal(sink.addItem(bow(inv.allocUid())), true, `第 ${i + 1} 件`);
    assert.equal(inv.count, 60);
    assert.equal(inv.full, true);
    const before = inv.nextUid;
    assert.equal(sink.addItem(bow(inv.allocUid())), false);
    assert.equal(inv.count, 60);
    assert.equal(inv.nextUid, before + 1, "只有 allocUid 的那一次");
});

test("remove：从背包移除并返回；装备栏上的、不存在的返回 null", () => {
    const { inv } = fresh();
    inv.addItem(bow(10));
    const r = inv.remove(10);
    assert.equal(r && r.uid, 10);
    assert.equal(inv.count, 0);
    assert.equal(inv.remove(10), null);
    assert.equal(inv.remove(1), null, "装着的猎弓不能 remove");
    assert.ok(inv.equippedIn("bow"));
});

// ───────────────────────── 装备栏 ─────────────────────────

test("替换装备：新弓装上，旧弓回到新弓原来的位置；onEquipChanged(bow)", () => {
    const { inv, changed } = fresh();
    inv.addItem(armor(10));
    inv.addItem(bow(11, { quality: "blue" }));
    inv.addItem(armor(12));
    assert.equal(inv.equip(11), true);
    assert.equal(inv.equippedIn("bow").uid, 11);
    assert.deepEqual(inv.items.map(i => i.uid), [10, 1, 12]);
    assert.deepEqual(changed, ["bow"]);
    assert.equal(inv.equip(11), true, "已经装着：不变");
    assert.deepEqual(changed, ["bow"], "已经装着时不通知");
});

test("替换装备：背包满时仍能换（交换不占格），但卸下被拒绝", () => {
    const { inv, changed } = fresh();
    for (let i = 0; i < 60; i++) inv.addItem(bow(100 + i));
    assert.equal(inv.full, true);
    assert.equal(inv.equip(130), true);
    assert.equal(inv.equippedIn("bow").uid, 130);
    assert.equal(inv.count, 60);
    assert.equal(inv.items[30].uid, 1, "旧猎弓回到空出来的位置");
    assert.equal(inv.unequip("armor"), false);
    assert.equal(inv.equippedIn("armor").uid, 2);
    assert.deepEqual(changed, ["bow"]);
});

test("卸下：放到背包末尾；空槽返回 false", () => {
    const { inv, changed } = fresh();
    assert.equal(inv.unequip("bow"), true);
    assert.equal(inv.equippedIn("bow"), null);
    assert.deepEqual(inv.items.map(i => i.uid), [1]);
    assert.equal(inv.unequip("bow"), false);
    assert.equal(inv.unequip("trinket2"), false);
    assert.deepEqual(changed, ["bow"]);
    // 卸光以后属性等于基础值 ×1
    inv.unequip("armor");
    const s = recalc(1, inv.equippedItems());
    near(s.atk, 20, 1e-9);
    assert.equal(s.maxHp, 200);
});

test("饰品双槽：必须指定槽；两槽各装一件；第三件替换 trinket1；两槽互换", () => {
    const { inv, changed } = fresh();
    inv.addItem(trinket(10));
    inv.addItem(trinket(11, { templateId: "trinket_charm", mainOption: "mastery" }));
    inv.addItem(trinket(12, { mainOption: "critDmg" }));
    assert.equal(inv.equip(10), false, "饰品不给槽");
    assert.equal(inv.equip(10, "bow"), false, "饰品不能装进弓槽");
    assert.equal(inv.equip(1, "trinket1"), false, "弓不能装进饰品槽");
    assert.equal(inv.equip(10, "trinket1"), true);
    assert.equal(inv.equip(11, "trinket2"), true);
    assert.deepEqual([inv.equippedIn("trinket1").uid, inv.equippedIn("trinket2").uid], [10, 11]);
    assert.deepEqual(inv.items.map(i => i.uid), [12]);
    assert.equal(inv.equip(12, "trinket1"), true);
    assert.equal(inv.equippedIn("trinket1").uid, 12);
    assert.deepEqual(inv.items.map(i => i.uid), [10]);
    // 已装在 trinket2 的换到 trinket1：两槽互换，背包不变
    assert.equal(inv.equip(11, "trinket1"), true);
    assert.deepEqual([inv.equippedIn("trinket1").uid, inv.equippedIn("trinket2").uid], [11, 12]);
    assert.deepEqual(inv.items.map(i => i.uid), [10]);
    assert.deepEqual(changed, ["trinket1", "trinket2", "trinket1", "trinket2", "trinket1"]);
    assert.equal(inv.equippedItems().length, 4);
    assert.equal(inv.equip(999), false, "不存在");
    assert.equal(inv.equip(10, "trinket3" as EquipSlot), false, "不存在的槽");
});

test("弓、衣服可以显式给槽；给错槽拒绝", () => {
    const { inv } = fresh();
    inv.addItem(armor(10));
    assert.equal(inv.equip(10, "bow"), false);
    assert.equal(inv.equip(10, "armor"), true);
    assert.equal(inv.equippedIn("armor").uid, 10);
});

// ───────────────────────── 素材袋 ─────────────────────────

test("素材：每种上限 999，超出丢弃并返回丢弃数；MaterialSink 接口", () => {
    const { inv } = fresh();
    const sink: MaterialSink = inv;
    assert.equal(sink.addMaterial("oak", 998), 0);
    assert.equal(sink.addMaterial("oak", 5), 4);
    assert.equal(inv.materialCount("oak"), 999);
    assert.equal(sink.addMaterial("oak", 3), 3);
    assert.equal(inv.materialCount("oak"), 999);
    assert.equal(sink.addMaterial("copper", 1200), 201);
    assert.equal(inv.materialCount("copper"), 999);
    assert.equal(sink.addMaterial("wolfHide", 2.7), 0);
    assert.equal(inv.materialCount("wolfHide"), 2);
    // 非法输入
    assert.equal(sink.addMaterial("", 3), 0);
    assert.equal(sink.addMaterial("x", -1), 0);
    assert.equal(sink.addMaterial("x", NaN), 0);
    assert.equal(inv.materialCount("x"), 0);
    assert.equal(inv.materialCount("toString"), 0);
    assert.equal(inv.materialKinds, 3);
    assert.equal(inv.count, 0, "素材不占装备格");
});

test("素材：spendMaterial 不足不扣，扣到 0 删掉这项", () => {
    const { inv } = fresh();
    inv.addMaterial("oak", 5);
    assert.equal(inv.spendMaterial("oak", 6), false);
    assert.equal(inv.spendMaterial("oak", 0), false);
    assert.equal(inv.spendMaterial("oak", 1.5), false);
    assert.equal(inv.spendMaterial("oak", -1), false);
    assert.equal(inv.materialCount("oak"), 5);
    assert.equal(inv.spendMaterial("oak", 2), true);
    assert.equal(inv.materialCount("oak"), 3);
    assert.equal(inv.spendMaterial("oak", 3), true);
    assert.equal(inv.materialCount("oak"), 0);
    assert.equal(inv.materialKinds, 0);
    assert.deepEqual(inv.serialize().mats, {});
    assert.equal(inv.spendMaterial("none", 1), false);
});

// ───────────────────────── uid ─────────────────────────

test("uid：allocUid 递增不重复；addItem 遇到重复或非法 uid 换新的，不改传入对象", () => {
    const { inv } = fresh();      // 1、2 已用，nextUid 3
    assert.equal(inv.allocUid(), 3);
    assert.equal(inv.allocUid(), 4);
    const dup = bow(1);
    assert.equal(inv.addItem(dup), true);
    assert.equal(dup.uid, 1, "传入对象不变");
    assert.equal(inv.items[0].uid, 5);
    assert.notEqual(inv.items[0], dup, "存的是拷贝");
    inv.addItem(bow(0));
    inv.addItem(bow(2.5));
    assert.deepEqual(inv.items.map(i => i.uid), [5, 6, 7]);
    // 比 nextUid 大的合法 uid 原样保留，nextUid 推到它之后
    inv.addItem(bow(50));
    assert.equal(inv.items[3].uid, 50);
    assert.equal(inv.nextUid, 51);
    const all = inv.items.map(i => i.uid).concat(inv.equippedItems().map(i => i.uid));
    assert.equal(new Set(all).size, all.length);
});

test("读档 uid：nextUid = max(存档值, 最大 uid + 1)；重复的 uid 给后面那件重新分配", () => {
    const d = {
        nextUid: 3,
        items: [bow(7), armor(7), bow(9)],
        equipped: { bow: bow(9), armor: armor(2), trinket1: null, trinket2: null },
        mats: {}, starterGiven: true,
    };
    const inv = load(d);
    // 最大 uid 9 → nextUid 10；装备栏先处理：bow 9 保留；背包 7 保留、第二个 7 → 10、9 → 11
    assert.equal(inv.equippedIn("bow").uid, 9);
    assert.equal(inv.equippedIn("armor").uid, 2);
    assert.deepEqual(inv.items.map(i => i.uid), [7, 10, 11]);
    assert.equal(inv.nextUid, 12);
    assert.ok(inv.loadWarnings.some(w => w.indexOf("重复") >= 0));
    assert.ok(inv.loadWarnings.some(w => w.indexOf("nextUid") >= 0));
    // 存档值更大时用存档值
    const inv2 = load({ ...d, nextUid: 100, items: [], equipped: { bow: bow(9), armor: null, trinket1: null, trinket2: null } });
    assert.equal(inv2.nextUid, 100);
    assert.deepEqual(inv2.loadWarnings, []);
});

// ───────────────────────── 存档 ─────────────────────────

test("存档往返（经过 JSON）：背包顺序、装备栏、素材、nextUid；serialize 是副本", () => {
    const { inv } = fresh();
    inv.addItem(bow(inv.allocUid(), { quality: "blue", enhance: 5, affixes: [{ id: "critRate", value: 0.01, boosts: 1 }] }));
    inv.addItem(trinket(inv.allocUid()));
    inv.equip(4, "trinket2");
    inv.addMaterial("oak", 12);
    const d = JSON.parse(JSON.stringify(inv.serialize()));
    const inv2 = load(d);
    assert.deepEqual(inv2.serialize(), inv.serialize());
    assert.deepEqual(inv2.loadWarnings, []);
    assert.equal(inv2.equippedIn("trinket2").uid, 4);
    assert.equal(inv2.items[0].affixes[0].boosts, 1);
    const s = inv2.serialize();
    s.mats.oak = 1;
    s.items[0].enhance = 15;
    assert.equal(inv2.materialCount("oak"), 12);
    assert.equal(inv2.items[0].enhance, 5);
});

test("坏存档：各种结构错误退回合法值，不丢正常的部分", () => {
    // 整体不是对象：按新存档处理（送白装），并警告
    for (const bad of [null, 5, "x", []]) {
        const inv = load(bad);
        assert.equal(inv.equippedItems().length, 2, JSON.stringify(bad));
        assert.equal(inv.count, 0);
        assert.ok(inv.loadWarnings.length > 0, JSON.stringify(bad));
    }
    // 字段坏
    const inv = load({
        nextUid: "x",
        items: [bow(5), null, { uid: 6, templateId: "nope" }, armor(7, { level: 9999 })],
        equipped: { bow: armor(8), armor: "y", trinket1: trinket(9), trinket2: null },
        mats: { oak: 3, copper: -1, plantain: "2", wolfHide: NaN, stone: 5000, "": 4 },
        starterGiven: true,
    });
    assert.deepEqual(inv.items.map(i => i.uid), [8, 5, 7], "装错槽的衣服放回背包（先放）、坏装备丢弃");
    assert.equal(inv.items[2].level, 300, "等级截断（parseItem）");
    assert.equal(inv.equippedIn("bow"), null);
    assert.equal(inv.equippedIn("armor"), null);
    assert.equal(inv.equippedIn("trinket1").uid, 9);
    assert.equal(inv.nextUid, 10);
    assert.equal(inv.materialCount("oak"), 3);
    assert.equal(inv.materialCount("stone"), 999);
    assert.equal(inv.materialKinds, 2);
    assert.ok(inv.loadWarnings.length >= 7, inv.loadWarnings.join("\n"));
    // items、equipped、mats 类型不对：清空
    const inv2 = load({ nextUid: 1, items: "x", equipped: [], mats: [1], starterGiven: true });
    assert.equal(inv2.count, 0);
    assert.equal(inv2.equippedItems().length, 0);
    assert.equal(inv2.materialKinds, 0);
    assert.equal(inv2.loadWarnings.length, 3);
});

test("坏存档：背包超过 60 件全部保留（不丢东西），full 为 true，不能再加", () => {
    const items: ItemInstance[] = [];
    for (let i = 1; i <= 65; i++) items.push(bow(i));
    const inv = load({ nextUid: 66, items, equipped: { bow: null, armor: null, trinket1: null, trinket2: null }, mats: {}, starterGiven: true });
    assert.equal(inv.count, 65);
    assert.equal(inv.full, true);
    assert.equal(inv.addItem(bow(100)), false);
    assert.ok(inv.loadWarnings.some(w => w.indexOf("65") >= 0));
});

test("读档会清掉旧状态（同一个实例读两次）", () => {
    const { inv } = fresh();
    inv.addItem(bow(10));
    inv.addMaterial("oak", 3);
    const w = console.warn;
    console.warn = () => { };
    try { inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, trinket1: null, trinket2: null }, mats: {}, starterGiven: true }); } finally { console.warn = w; }
    assert.equal(inv.count, 0);
    assert.equal(inv.equippedItems().length, 0);
    assert.equal(inv.materialCount("oak"), 0);
    assert.equal(inv.nextUid, 1);
});

// ───────────────────────── Wallet 过渡转发 ─────────────────────────

test("Wallet：注入 Inventory 后素材转发给它，存档只有金币；不注入时保持 1.6 的行为", () => {
    const { inv } = fresh();
    const w = new Wallet(inv);
    assert.equal(w.addMaterial("oak", 3), 3);
    assert.equal(w.addMaterial("oak", 2000), 999, "返回加后的数量（旧语义），丢弃由背包处理");
    assert.equal(inv.materialCount("oak"), 999);
    assert.equal(w.materialCount("oak"), 999);
    assert.equal(w.materialKinds, 1);
    assert.equal(w.addMaterial("", 1), 0);
    w.addGold(12);
    assert.deepEqual(w.serialize(), { gold: 12 });
    // 读档：忽略 mats，不改背包
    w.deserialize({ gold: 7, mats: { oak: 1 } });
    assert.equal(w.gold, 7);
    assert.equal(inv.materialCount("oak"), 999);
    // 不注入
    const old = new Wallet();
    old.addMaterial("oak", 4);
    assert.deepEqual(old.serialize(), { gold: 0, mats: { oak: 4 } });
});

// ───────────────────────── 迁移 v1 → v2 ─────────────────────────

test("迁移 v1 → v2：CURRENT_VERSION 2，migrations 只有 [1]", () => {
    assert.equal(CURRENT_VERSION, 2);
    assert.deepEqual(Object.keys(migrations), ["1"]);
});

test("迁移 v1 → v2：素材搬进背包、金币留在钱包；读档后送开局白装", () => {
    const m = new SaveManager(SEED);
    const inv = new Inventory();
    const w = new Wallet(inv);
    m.register(inv);
    m.register(w);
    const data = { wallet: { gold: 40, mats: { oak: 3, wolfHide: 2 } }, progression: { level: 3, xp: 10, realm: 0 } };
    const r = m.apply(v1File(data));
    assert.equal(r.ok, true);
    if (r.ok) assert.deepEqual(r.warnings, []);
    assert.equal(w.gold, 40);
    assert.equal(inv.materialCount("oak"), 3);
    assert.equal(inv.materialCount("wolfHide"), 2);
    assert.equal(inv.equippedItems().length, 2, "v1 没有装备：送白装");
    // 存回去是 v2 结构
    const f = m.collect();
    assert.equal(f.version, 2);
    assert.deepEqual(f.data.wallet, { gold: 40 });
    assert.deepEqual((f.data.inventory as InventorySave).mats, { oak: 3, wolfHide: 2 });
    assert.equal((f.data.inventory as InventorySave).starterGiven, true);
    assert.deepEqual(f.data.progression, { level: 3, xp: 10, realm: 0 }, "没注册的系统原样保留");
});

test("迁移 v1 → v2：坏数据（mats 不是对象、负数、NaN、字符串、小数、wallet 不是对象）", () => {
    const mig = migrations[1];
    const run = (d: Record<string, unknown>) => mig(JSON.parse(JSON.stringify(d)));
    assert.deepEqual(run({ wallet: { gold: 5, mats: "oak" } }), { wallet: { gold: 5 }, inventory: { mats: {} } });
    assert.deepEqual(run({ wallet: { gold: 5, mats: [1, 2] } }), { wallet: { gold: 5 }, inventory: { mats: {} } });
    assert.deepEqual(run({ wallet: { gold: 5, mats: null } }), { wallet: { gold: 5 }, inventory: { mats: {} } });
    assert.deepEqual(
        run({ wallet: { gold: 9.7, mats: { oak: -1, copper: null, plantain: "2", wolfHide: 2.5, stone: 3 } } }),
        { wallet: { gold: 9 }, inventory: { mats: { wolfHide: 2, stone: 3 } } });
    // NaN 经过 JSON 会变成 null，这里不经过 JSON 直接测
    assert.deepEqual(mig({ wallet: { gold: NaN, mats: { oak: NaN, ash: Infinity } } }), { wallet: { gold: 0 }, inventory: { mats: {} } });
    assert.deepEqual(run({ wallet: { gold: -3 } }), { wallet: { gold: 0 }, inventory: { mats: {} } });
    assert.deepEqual(run({ wallet: "x" }), { wallet: { gold: 0 }, inventory: { mats: {} } });
    assert.deepEqual(run({}), { wallet: { gold: 0 }, inventory: { mats: {} } });
    // 已有 inventory（v1 不应有）：保留其他字段，素材相加
    assert.deepEqual(
        run({ wallet: { gold: 1, mats: { oak: 2 } }, inventory: { nextUid: 5, mats: { oak: 1, ash: 4 } } }),
        { wallet: { gold: 1 }, inventory: { nextUid: 5, mats: { oak: 3, ash: 4 } } });
    assert.deepEqual(run({ wallet: { gold: 1 }, inventory: [1] }), { wallet: { gold: 1 }, inventory: { mats: {} } });
});

test("迁移 v1 → v2：超过 999 的素材由背包读档截断并警告", () => {
    const m = new SaveManager(SEED);
    const inv = new Inventory();
    m.register(inv);
    const w = console.warn;
    console.warn = () => { };
    try {
        const r = m.apply(v1File({ wallet: { gold: 0, mats: { oak: 1500 } } }));
        assert.equal(r.ok, true);
    } finally { console.warn = w; }
    assert.equal(inv.materialCount("oak"), 999);
    assert.ok(inv.loadWarnings.some(s => s.indexOf("999") >= 0));
});

// ───────────────────────── Stats.recalc ─────────────────────────

test("recalc：装备栏为空 = 基础值 ×1（1 级攻击 20、生命 200、防御 18），和 playerStats(1) 相同", () => {
    const s = recalc(1, []);
    near(s.atk, 20, 1e-9);
    assert.equal(s.maxHp, 200);
    assert.equal(s.def, 18);
    assert.equal(s.critRate, 0.05);
    assert.equal(s.critDmg, 1.5);
    assert.equal(s.mastery, 0);
    assert.equal(s.maxStamina, 100);
    assert.equal(s.attackSpeed, 0);
    assert.equal(s.fireDmg, 0);
    assert.equal(s.eliteDmg, 0);
    const p = playerStats(1);
    assert.deepEqual([p.atk, p.maxHp, p.def], [s.atk, s.maxHp, s.def]);
});

test("recalc：1 级白装（猎弓 + 布衣）攻击 27.7、生命 264、防御 29.7", () => {
    // 攻击 20 + 7.7；生命 200 + 64；防御 18 + 0.65 × 18 × 1 = 29.7
    const s = recalc(1, [bow(1), armor(2)]);
    near(s.atk, 27.7, 1e-9);
    assert.equal(s.maxHp, 264);
    near(s.def, 29.7, 1e-9);
});

test("recalc：1 级蓝装 +5（标准装）攻击约 32、生命约 300、防御约 36（设计 02 §3）", () => {
    // 弓 7.7 × 1.3 × 1.2 = 12.012 → 32.012；衣服生命 64 × 1.56 = 99.84 → 299.84 → 300；防御 11.7 × 1.56 = 18.252 → 36.252
    const s = recalc(1, [bow(1, { quality: "blue", enhance: 5 }), armor(2, { quality: "blue", enhance: 5 })]);
    near(s.atk, 32.012, 1e-9);
    assert.equal(s.maxHp, 300);
    near(s.def, 36.252, 1e-9);
    near(s.atk, 32, 0.05);
});

test("recalc：20 级蓝装 +5 攻击约 81、生命约 758（设计 02 §3 表）", () => {
    // g(20) = 1.05^19 = 2.52695；攻击 (20 + 12.012) × 2.52695 = 80.89；生命 (200 + 99.84) × 2.52695 = 757.68 → 758
    const s = recalc(20, [bow(1, { level: 20, quality: "blue", enhance: 5 }), armor(2, { level: 20, quality: "blue", enhance: 5 })]);
    near(s.atk, 80.89, 0.01);
    assert.equal(s.maxHp, 758);
    // 防御 18 × 20 + 0.65 × 18 × 20 × 1.56 = 360 + 365.04 = 725.04
    near(s.def, 725.04, 1e-6);
});

test("recalc：攻击%、生命% 乘在（基础 + 主属性）上；饰品主属性和词条相加；增伤存进新字段", () => {
    const items = [
        bow(1),                                                                                 // 攻击 7.7
        armor(2, { quality: "green", affixes: [{ id: "atkPct", value: 0.02, boosts: 0 }] }),   // 生命 64 × 1.15 = 73.6，防御 11.7 × 1.15 = 13.455
        trinket(3, { quality: "green", affixes: [{ id: "hpPct", value: 0.02, boosts: 0 }] }),  // 暴击率 0.04 × 1.15 = 0.046
        trinket(4, { mainOption: "critDmg", quality: "green", affixes: [{ id: "fireDmg", value: 0.03, boosts: 0 }] }), // 暴击伤害 0.1 × 1.15 = 0.115
    ];
    const s = recalc(1, items);
    near(s.atk, 27.7 * 1.02, 1e-9);                 // 28.254（乘在 27.7 上，不是 20 上）
    assert.equal(s.maxHp, 279);                     // (200 + 73.6) × 1.02 = 279.07 → 279
    near(s.def, 31.455, 1e-9);
    near(s.critRate, 0.096, 1e-12);                 // 0.05 + 0.046
    near(s.critDmg, 1.615, 1e-12);                  // 1.5 + 0.115
    near(s.fireDmg, 0.03, 1e-12);
    assert.equal(s.iceDmg, 0);
    // 传入的装备不被修改
    assert.equal(items[1].affixes[0].value, 0.02);
});

test("recalc：其余词条（防御%、暴击、精通、攻速、移速、冷却、灵息、精英增伤，含强化提升）", () => {
    const items = [
        bow(1, { quality: "blue", enhance: 5, affixes: [{ id: "attackSpeed", value: 0.02, boosts: 1 }, { id: "eliteDmg", value: 0.04, boosts: 0 }] }),
        armor(2, { quality: "blue", affixes: [{ id: "defPct", value: 0.1, boosts: 0 }, { id: "moveSpeed", value: 0.01, boosts: 0 }] }),
        trinket(3, { mainOption: "mastery", quality: "blue", affixes: [{ id: "critRate", value: 0.01, boosts: 0 }, { id: "maxStamina", value: 5, boosts: 0 }] }),
        trinket(4, { quality: "green", affixes: [{ id: "cdr", value: 0.02, boosts: 0 }] }),
    ];
    const s = recalc(1, items);
    near(s.attackSpeed, 0.03, 1e-12);               // 0.02 × 1.5
    near(s.eliteDmg, 0.04, 1e-12);
    near(s.moveSpeed, 0.01, 1e-12);
    near(s.cdr, 0.02, 1e-12);
    assert.equal(s.maxStamina, 105);
    near(s.mastery, 52, 1e-9);                      // 40 × 1.3
    near(s.critRate, 0.05 + 0.01 + 0.046, 1e-12);   // 基础 + 词条 + 绿饰品暴击率 0.046
    near(s.def, (18 + 11.7 * 1.3) * 1.1, 1e-9);     // (18 + 15.21) × 1.1 = 36.531
    near(s.atk, 32.012, 1e-9);
});

test("recalc：按设计 02 §2 上限截断（暴击率 75%、攻速 +50%）", () => {
    const t = (uid: number, v: number) => trinket(uid, { quality: "blue", affixes: [{ id: "critRate", value: v, boosts: 0 }, { id: "attackSpeed", value: 0.4, boosts: 0 }] });
    const s = recalc(1, [t(1, 0.5), t(2, 0.5)]);
    assert.equal(s.critRate, 0.75);
    assert.equal(s.attackSpeed, 0.5);
});

// ───────────────────────── 验收数值（#74 ②） ─────────────────────────

/** 一箭的伤害（不暴击），r 是浮动用的随机数：0 → ×0.95，接近 1 → ×1.05 */
function arrow(a: Stats, kind: string, r: number): number {
    let n = 0;
    return calc({ attacker: a, defender: monsterStats(UNIT_DEFS[kind], 1), side: "playerHitsMonster", rand: () => (n++ === 0 ? 0.99 : r) }).amount;
}
/** 不暴击时最少、最多几箭（每箭都取最大或最小浮动） */
function arrowRange(a: Stats, kind: string): [number, number] {
    const hp = monsterStats(UNIT_DEFS[kind], 1).maxHp;
    return [Math.ceil(hp / arrow(a, kind, 0.999999)), Math.ceil(hp / arrow(a, kind, 0))];
}

test("验收：1 级狼 102 血、小恶魔 90 血", () => {
    assert.equal(monsterStats(UNIT_DEFS.wolf, 1).maxHp, 102);
    assert.equal(monsterStats(UNIT_DEFS.imp, 1).maxHp, 90);
});

test("验收：新开局白装每箭 26~29，狼、小恶魔都固定 4 箭（不暴击）", () => {
    const a = recalc(1, [bow(1), armor(2)]);
    // 27.7 × 0.95 = 26.3 → 26；27.7 × 1.05 = 29.09 → 29。狼 102：3 箭最多 87，4 箭最少 104；小恶魔 90：3 箭最多 87，4 箭最少 104
    assert.deepEqual([arrow(a, "wolf", 0), arrow(a, "wolf", 0.999999)], [26, 29]);
    assert.deepEqual(arrowRange(a, "wolf"), [4, 4]);
    assert.deepEqual(arrowRange(a, "imp"), [4, 4]);
});

test("验收：蓝装 +5 每箭 30~34，狼 3~4 箭（几乎总是 4），小恶魔固定 3 箭（不暴击）", () => {
    const a = recalc(1, [bow(1, { quality: "blue", enhance: 5 }), armor(2, { quality: "blue", enhance: 5 })]);
    // 32.012 × 0.95 = 30.4 → 30；× 1.05 = 33.6 → 34。狼 102：3 箭最多 102（每箭都 34 才行）；小恶魔 90：3 箭最少 90
    assert.deepEqual([arrow(a, "wolf", 0), arrow(a, "wolf", 0.999999)], [30, 34]);
    assert.deepEqual(arrowRange(a, "wolf"), [3, 4]);
    assert.deepEqual(arrowRange(a, "imp"), [3, 3]);
});
