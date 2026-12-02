/**
 * 任务 5.14 的测试：阶段 5 四个区域（明月湖、迷雾林、栖霞谷、苍龙岭）的素材、配方、掉落、鱼类数据。
 *
 * 只测数据，不测流程（采集、制作流程在 4.3–4.6 已测）。设计数值用字面量断言（计划修订 #51）：
 * - 素材按设计 10 §3.1、§3.2；御寒裘按设计 10 §4.2；掉落按设计 16 §3.4；鱼按设计 10 §3.4。
 * - 还抽查现有条目（橡木、长风原掉落、鲫鱼）没被本任务改动。
 */
import { test, assert } from "./run.ts";
import { MATERIALS, materialDef } from "../../src/data/Materials.ts";
import { AREA_DROP_TABLES, DROP_TABLES, NORMAL_GOLD, NORMAL_MAT_CHANCE, NORMAL_MAT_COUNT } from "../../src/data/Drops.ts";
import { RECIPES, recipe } from "../../src/data/Recipes.ts";
import { FISH, FISH_STAGE5, fishDef } from "../../src/data/Fish.ts";
import { ABILITY_BITS } from "../../src/data/Abilities.ts";

// ───────── 素材 ─────────

test("素材：四区普通素材都能查到，区域和类别对（设计 10 §3.1）", () => {
    const want: Array<[string, string, string, string]> = [
        ["willow", "柳木", "明月湖", "wood"],
        ["reedRoot", "芦根", "明月湖", "herb"],
        ["frogSkin", "蛙皮", "明月湖", "hide"],
        ["ancientWood", "古木", "迷雾林", "wood"],
        ["mistShroom", "雾菇", "迷雾林", "herb"],
        ["mistWolfFur", "雾狼毛", "迷雾林", "hide"],
        ["peachWood", "桃木", "栖霞谷", "wood"],
        ["glowGrass", "霞草", "栖霞谷", "herb"],
        ["silver", "银矿", "栖霞谷", "ore"],
        ["pollen", "花粉", "栖霞谷", "hide"],
        ["pine", "松木", "苍龙岭", "wood"],
        ["snowLotus", "雪莲", "苍龙岭", "herb"],
        ["iron", "铁矿", "苍龙岭", "ore"],
        ["snowWolfHide", "雪狼皮", "苍龙岭", "hide"],
        ["eagleFeather", "鹰羽", "苍龙岭", "hide"],
        // 雷羽：雷鸟的普通掉落（设计 09 §3），不是资源点稀有素材
        ["thunderFeather", "雷羽", "苍龙岭", "hide"],
    ];
    for (const [id, name, area, cat] of want) {
        const m = materialDef(id);
        assert.ok(m, `查不到素材 ${id}`);
        assert.equal(m!.name, name, id);
        assert.equal(m!.area, area, id);
        assert.equal(m!.category, cat, id);
        assert.notEqual(m!.rare, true, `${id} 不该是稀有素材`);
    }
});

test("素材：四区稀有素材都能查到且 rare（设计 10 §3.2）", () => {
    const want: Array<[string, string, string, string]> = [
        ["moonScale", "月华鳞", "明月湖", "fish"],
        ["glowcap", "萤芝", "迷雾林", "herb"],
        ["glowDew", "霞露", "栖霞谷", "herb"],
        ["thunderCrystal", "雷晶", "苍龙岭", "ore"],
    ];
    for (const [id, name, area, cat] of want) {
        const m = materialDef(id);
        assert.ok(m, `查不到稀有素材 ${id}`);
        assert.equal(m!.name, name, id);
        assert.equal(m!.area, area, id);
        assert.equal(m!.category, cat, id);
        assert.equal(m!.rare, true, `${id} 应是稀有素材`);
    }
});

// ───────── 御寒裘配方 ─────────

test("配方：御寒裘的材料和产出正确，做出授予 coldResist（设计 10 §4.2）", () => {
    const r = recipe("coldCoat");
    assert.ok(r, "查不到御寒裘配方");
    assert.equal(r!.station, "workshop");
    assert.deepEqual(r!.mats, [
        { id: "snowWolfHide", count: 6 },
        { id: "wolfHide", count: 10 },
        { id: "silver", count: 5 },
    ]);
    assert.equal(r!.output.kind, "consumable");
    assert.deepEqual(r!.output, { kind: "consumable", id: "coldCoat", count: 1 });
    assert.equal(r!.grants, "coldResist");
    // 授予字段必须是 data/Abilities 认识的能力 id
    assert.ok(Object.prototype.hasOwnProperty.call(ABILITY_BITS, r!.grants!), "coldResist 不在 ABILITY_BITS");
});

// ───────── 鱼 ─────────

test("鱼：四区的鱼登记在 FISH_STAGE5，都能查到（设计 10 §3.4）", () => {
    assert.deepEqual(FISH_STAGE5.map(f => f.id), ["lakeCarp", "silverfish", "blindFish", "glowTrout", "iceFish"]);
    const byId = new Map(FISH_STAGE5.map(f => [f.id, f] as const));
    assert.equal(byId.get("silverfish")!.phases?.[0], "dawn", "银鱼清晨");
    assert.deepEqual(byId.get("glowTrout")!.weathers, ["clear"], "霞鳟晴天");
    assert.deepEqual(byId.get("iceFish")!.weathers, ["snow"], "冰鱼雪天");
    assert.equal(byId.get("blindFish")!.place, "古木林", "盲鱼地下河");
    assert.equal(byId.get("iceFish")!.place, "雪松坳", "冰鱼雪线以上");
    // FISH_STAGE5 的鱼不该混进阶段 4 的 FISH（接线才并入，fishing.test.ts 锁了 FISH 的 id）
    const stage4 = new Set(FISH.map(f => f.id));
    for (const f of FISH_STAGE5) assert.equal(stage4.has(f.id), false, `${f.id} 不该在 FISH 里`);
});

// ───────── 掉落 ─────────

test("掉落：四区掉落表的不变量（设计 16 §3.4）：每种怪物掉 1 种本区域普通素材", () => {
    const want: Array<[string, string]> = [
        ["frog", "frogSkin"], ["reedWraith", "reedRoot"], ["drowned", "willow"],
        ["mistWolf", "mistWolfFur"], ["mushroom", "mistShroom"], ["vine", "ancientWood"],
        ["flowerSprite", "pollen"], ["mandrill", "peachWood"],
        ["snowWolf", "snowWolfHide"], ["eagle", "eagleFeather"], ["thunderBird", "thunderFeather"],
    ];
    assert.equal(Object.keys(AREA_DROP_TABLES).length, want.length, "表里的怪物数量");
    for (const [kind, matId] of want) {
        const t = AREA_DROP_TABLES[kind];
        assert.ok(t, `${kind} 没有掉落表`);
        // 和现有掉落表同样的不变量：金币 = NORMAL_GOLD，恰好 1 种素材，概率 = NORMAL_MAT_CHANCE，数量 = NORMAL_MAT_COUNT
        assert.deepEqual(t.gold, NORMAL_GOLD, `${kind}.gold`);
        assert.equal(t.mats.length, 1, `${kind} 应掉 1 种素材`);
        assert.equal(t.mats[0].id, matId, `${kind}.mats[0].id`);
        assert.equal(t.mats[0].chance, NORMAL_MAT_CHANCE, `${kind}.mats[0].chance`);
        assert.deepEqual(t.mats[0].count, NORMAL_MAT_COUNT, `${kind}.mats[0].count`);
        // 素材 id 必须在素材表里
        assert.ok(MATERIALS[matId], `${kind} 的素材 ${matId} 不在素材表`);
    }
    // 四区掉落另放 AREA_DROP_TABLES，不混进 DROP_TABLES（configCheck 要求 DROP_TABLES 的键都是已有怪物）
    for (const kind of Object.keys(AREA_DROP_TABLES)) assert.equal(DROP_TABLES[kind], undefined, `${kind} 不该在 DROP_TABLES`);
});

// ───────── 现有条目没被改动（抽查字面量） ─────────

test("回归：现有素材、掉落、鱼的字面量没被 5.14 改动", () => {
    // 橡木（长风原木材）
    assert.deepEqual(MATERIALS["oak"], { id: "oak", name: "橡木", area: "长风原", category: "wood" });
    // 长风原掉落：幽灵掉橡木、狼掉狼皮，概率数量照旧
    assert.deepEqual(DROP_TABLES["ghost"], { gold: NORMAL_GOLD, mats: [{ id: "oak", chance: 0.6, count: [1, 1] }] });
    assert.deepEqual(DROP_TABLES["wolf"], { gold: NORMAL_GOLD, mats: [{ id: "wolfHide", chance: 0.6, count: [1, 1] }] });
    assert.equal(NORMAL_MAT_CHANCE, 0.6);
    assert.deepEqual(NORMAL_MAT_COUNT, [1, 1]);
    // 阶段 4 的鱼表：id 快照（fishing.test.ts 也锁了这个，这里再抽查一次）
    assert.deepEqual(FISH.map(f => f.id), ["crucian", "creekFish", "moonScale"]);
    // 鲫鱼还在素材表（长风原的鱼）
    assert.deepEqual(MATERIALS["crucian"], { id: "crucian", name: "鲫鱼", area: "长风原", category: "fish" });
    // 现有配方抽查：白弓 = 橡木 ×10 + 狼皮 ×2，金币 200
    const bow = recipe("bow_hunter_white");
    assert.deepEqual(bow!.mats, [{ id: "oak", count: 10 }, { id: "wolfHide", count: 2 }]);
    assert.equal(bow!.gold, 200);
    // 现有配方不带 grants（只有御寒裘带）
    for (const r of RECIPES) if (r.id !== "coldCoat") assert.equal(r.grants, undefined, `${r.id} 不该有 grants`);
});
