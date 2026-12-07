/**
 * 任务 4.6 制作的测试：配方表数据（素材 id、模板 id、制作台）、检查顺序、扣素材和金币、"任意鱼"按素材表顺序扣、
 * 装备产出（品质、等级 = min(主角等级, 上限)、同种子可复现）、消耗品袋（上限 999、useConsumable）、存档往返和坏档，
 * 以及用假的 Laya 测制作面板的页签、按钮状态和点击制作。
 *
 * 设计数值用字面量（计划修订 #51）：烤鱼 = 任意鱼 ×2；草药汤 = 车前草 ×3 + 鲫鱼 ×1（设计 10 §4.2）；
 * 4.6 自定：装备金币 白 200 / 绿 600 / 蓝 1500；长风原上限 6 级、赤枫丘 12 级。
 */
import { test, assert } from "./run.ts";
import { Inventory } from "../../src/game/items/Inventory.ts";
import { Wallet } from "../../src/game/items/Wallet.ts";
import { Crafting } from "../../src/game/items/Crafting.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { ITEM_TEMPLATES } from "../../src/data/Items.ts";
import {
    ANY_FISH, CONSUMABLES, CRAFT_STATIONS, PENDING_MATERIALS, RECIPES, anyMatIds, craftTabFor, craftText, recipe, recipesAt,
} from "../../src/data/Recipes.ts";
import type { CraftStation } from "../../src/data/Recipes.ts";
import { craftPages, craftRowText, craftRowsLayout, recipeSlotView } from "../../src/ui/panels/CraftPanel.ts";

// ───────── 装置 ─────────

function emptyInv(): Inventory {
    const inv = new Inventory();
    inv.deserialize({ nextUid: 1, items: [], equipped: { bow: null, armor: null, amulet: null, ring: null }, mats: {}, starterGiven: true });
    return inv;
}

function setup(levels: Partial<Record<CraftStation, number>> = { workshop: 1, campfire: 1 }, playerLevel = 3, seed = 12345) {
    const bag = emptyInv();
    const wallet = new Wallet();
    let pl = playerLevel;
    const st = { ...levels };
    const craft = new Crafting({ bag, wallet, stationLevel: s => st[s] ?? 0, playerLevel: () => pl, seed });
    craft.deserialize(undefined);
    return { bag, wallet, craft, st, setLevel(n: number) { pl = n; } };
}

function fill(s: ReturnType<typeof setup>, n = 500, gold = 100000) {
    for (const id of Object.keys(MATERIALS)) s.bag.addMaterial(id, n);
    s.wallet.addGold(gold);
}

// ───────── 数据 ─────────

test("数据：配方 id 唯一；素材要么在素材表要么在待补表、不能两边都有；装备模板存在；消耗品存在", () => {
    const ids = new Set<string>();
    for (const r of RECIPES) {
        assert.equal(ids.has(r.id), false, `配方 id 重复：${r.id}`);
        ids.add(r.id);
        for (const m of r.mats) {
            if (m.id === ANY_FISH) continue;
            const inMat = Object.prototype.hasOwnProperty.call(MATERIALS, m.id);
            const inPending = Object.prototype.hasOwnProperty.call(PENDING_MATERIALS, m.id);
            assert.equal(inMat !== inPending, true, `${r.id} 的素材 ${m.id}`);
            assert.ok(m.count > 0 && Number.isInteger(m.count));
        }
        if (r.output.kind === "equip") assert.ok(ITEM_TEMPLATES[r.output.templateId], r.output.templateId);
        else assert.ok(CONSUMABLES[r.output.id], r.output.id);
    }
    for (const k of Object.keys(PENDING_MATERIALS)) assert.equal(Object.prototype.hasOwnProperty.call(MATERIALS, k), false, k);
});

test("数据：设计 10 §4.2 的料理配方；装备金币 白 200 / 绿 600 / 蓝 1500；药炉配方都在 furnace", () => {
    assert.deepEqual(recipe("grilledFish")!.mats, [{ id: "anyFish", count: 2 }]);
    assert.deepEqual(recipe("herbSoup")!.mats, [{ id: "plantain", count: 3 }, { id: "crucian", count: 1 }]);
    assert.equal(recipe("bow_hunter_white")!.gold, 200);
    assert.equal(recipe("bow_longwind_green")!.gold, 600);
    assert.equal(recipe("bow_longwind_blue")!.gold, 1500);
    assert.deepEqual(recipesAt("furnace").map(r => r.id), ["antidote", "coolTea", "spiritPotion", "thunderPotion"]);
    assert.deepEqual(CRAFT_STATIONS.map(s => s.id), ["workshop", "campfire", "furnace"]);
    assert.equal(craftTabFor("campfire"), 1);
    // 蓝装用到赤枫丘素材
    for (const r of RECIPES) if (r.output.kind === "equip" && r.output.quality === "blue")
        assert.ok(r.mats.some(m => MATERIALS[m.id] && MATERIALS[m.id].area === "赤枫丘"), r.id);
});

test("数据：任意鱼 = 非稀有的鱼，按素材表顺序", () => {
    assert.deepEqual(anyMatIds(ANY_FISH), ["crucian", "creekFish", "lakeCarp", "silverfish", "blindFish", "glowTrout", "iceFish"], "5.18 补进四区的鱼");
    assert.equal(anyMatIds("oak"), null);
});

// ───────── 检查和制作 ─────────

test("检查顺序：没有配方 → 制作台 → 素材 → 金币；不满足时什么都不扣", () => {
    const s = setup({});
    assert.equal(s.craft.check("nope"), "unknown");
    assert.equal(s.craft.check("bow_hunter_white"), "station");
    s.st.workshop = 1;
    assert.equal(s.craft.check("bow_hunter_white"), "noMats");
    s.bag.addMaterial("oak", 10); s.bag.addMaterial("wolfHide", 2);
    assert.equal(s.craft.check("bow_hunter_white"), "noGold");
    s.wallet.addGold(199);
    assert.equal(s.craft.craft("bow_hunter_white"), "noGold");
    assert.equal(s.bag.materialCount("oak"), 10);
    assert.equal(s.wallet.gold, 199);
    assert.equal(s.bag.count, 0);
    s.wallet.addGold(1);
    assert.equal(s.craft.check("bow_hunter_white"), "ok");
});

test("制作装备：扣素材和金币、进背包、品质对、等级 = min(主角等级, 上限)、onCrafted 调一次", () => {
    const s = setup();
    fill(s);
    const got: string[] = [];
    s.craft.onCrafted = (id, it) => got.push(`${id}:${it ? it.quality : "-"}`);
    const gold = s.wallet.gold;
    assert.equal(s.craft.craft("bow_hunter_white"), "ok");
    assert.equal(s.bag.materialCount("oak"), 490);
    assert.equal(s.bag.materialCount("wolfHide"), 498);
    assert.equal(s.wallet.gold, gold - 200);
    assert.equal(s.bag.count, 1);
    const it = s.bag.items[0];
    assert.equal(it.templateId, "bow_hunter");
    assert.equal(it.quality, "white");
    assert.equal(it.level, 3);
    assert.deepEqual(got, ["bow_hunter_white:white"]);
    assert.equal(s.craft.equipCrafts, 1);
    s.setLevel(20);
    s.craft.craft("trinket_ring_white");
    assert.equal(s.bag.items[1].level, 6, "长风原素材上限 6 级");
    s.craft.craft("bow_longwind_blue");
    assert.equal(s.bag.items[2].level, 12, "赤枫丘上限 12 级");
    assert.equal(s.bag.items[2].quality, "blue");
});

test("制作装备：同种子同序号结果相同；连续两次不同；读档后序号接着走", () => {
    const a = setup(), b = setup();
    fill(a); fill(b);
    a.craft.craft("bow_longwind_green");
    b.craft.craft("bow_longwind_green");
    const strip = (x: object) => { const { uid, ...rest } = x as any; return rest; };
    assert.deepEqual(strip(a.bag.items[0]), strip(b.bag.items[0]));
    a.craft.craft("bow_longwind_green");
    assert.notDeepEqual(strip(a.bag.items[0]), strip(a.bag.items[1]));
    const c = setup();
    fill(c);
    c.craft.deserialize(a.craft.serialize());
    assert.equal(c.craft.equipCrafts, 2);
    a.craft.craft("bow_longwind_green");
    c.craft.craft("bow_longwind_green");
    assert.deepEqual(strip(a.bag.items[2]), strip(c.bag.items[0]));
});

test("背包满了不能做装备，不扣东西", () => {
    const s = setup();
    fill(s);
    while (!s.bag.full) s.craft.craft("trinket_ring_white");
    const copper = s.bag.materialCount("copper"), gold = s.wallet.gold;
    assert.equal(s.craft.craft("trinket_ring_white"), "bagFull");
    assert.equal(s.bag.materialCount("copper"), copper);
    assert.equal(s.wallet.gold, gold);
});

test("烤鱼：任意鱼先扣鲫鱼、不够再扣溪鱼；消耗品进制作的袋子，不进素材袋", () => {
    const s = setup();
    s.bag.addMaterial("crucian", 1);
    s.bag.addMaterial("creekFish", 3);
    assert.equal(s.craft.have(ANY_FISH), 4);
    assert.equal(s.craft.craft("grilledFish"), "ok");
    assert.equal(s.bag.materialCount("crucian"), 0);
    assert.equal(s.bag.materialCount("creekFish"), 2);
    assert.equal(s.craft.consumableCount("food_grilledFish"), 1);
    assert.equal(s.bag.materialCount("food_grilledFish"), 0);
    assert.equal(s.craft.craft("grilledFish"), "ok");
    assert.equal(s.craft.check("grilledFish"), "noMats");
    assert.equal(s.craft.equipCrafts, 0, "消耗品不占装备随机序号");
});

test("稀有鱼不算任意鱼", () => {
    const s = setup();
    for (const id of Object.keys(MATERIALS)) if (MATERIALS[id].category === "fish" && MATERIALS[id].rare) s.bag.addMaterial(id, 10);
    assert.equal(s.craft.have(ANY_FISH), 0);
});

test("消耗品上限 999：满了返回 stackFull；useConsumable 不够或非正整数时不扣", () => {
    const s = setup();
    s.craft.deserialize({ v: 1, items: { food_grilledFish: 999 }, equipCrafts: 0 });
    s.bag.addMaterial("crucian", 10);
    assert.equal(s.craft.check("grilledFish"), "stackFull");
    assert.equal(s.craft.useConsumable("food_grilledFish", 0), false);
    assert.equal(s.craft.useConsumable("food_grilledFish", 1.5), false);
    assert.equal(s.craft.useConsumable("food_grilledFish", 1000), false);
    assert.equal(s.craft.useConsumable("food_grilledFish", 999), true);
    assert.equal(s.craft.consumableCount("food_grilledFish"), 0);
    assert.deepEqual(s.craft.serialize().items, {});
});

test("药炉阶段 4 没有：药水配方返回 station，提示写缺药炉", () => {
    const s = setup();
    fill(s);
    assert.equal(s.craft.check("antidote"), "station");
    assert.match(craftText("station", recipe("antidote")), /^需要药炉：/);
});

test("制作台等级回调返回坏值时按 0", () => {
    const s = setup({ workshop: NaN as unknown as number, campfire: -1 });
    assert.equal(s.craft.stationLevel("workshop"), 0);
    assert.equal(s.craft.stationLevel("campfire"), 0);
});

// ───────── 存档 ─────────

test("存档往返；坏档清空；数量截到 999；不认识的消耗品 id 保留", () => {
    const s = setup();
    // 5.20：存档版本 1 → 2（加已学配方 learned）。读 v1 走迁移，写出来是 v2、learned 为空
    s.craft.deserialize({ v: 1, items: { food_herbSoup: 5, future_x: 2, bad: -3, big: 5000 } as any, equipCrafts: 7 });
    assert.deepEqual(s.craft.serialize(), { v: 2, items: { big: 999, food_herbSoup: 5, future_x: 2 }, equipCrafts: 7, learned: [] });
    // 不认识的版本（v3）：整个丢掉
    s.craft.deserialize({ v: 3, items: { a: 1 }, equipCrafts: 1 } as any);
    assert.deepEqual(s.craft.serialize(), { v: 2, items: {}, equipCrafts: 0, learned: [] });
    s.craft.deserialize("junk" as any);
    assert.equal(s.craft.equipCrafts, 0);
    s.craft.deserialize({ v: 1, items: [] as any, equipCrafts: "3" as any });
    assert.deepEqual(s.craft.serialize(), { v: 2, items: {}, equipCrafts: 0, learned: [] });
});

// ───────── 面板纯函数 ─────────

test("配方行文字：素材 现有/需要、金币；制作台不够时消耗行写原因；装备标题带品质", () => {
    const s = setup({});
    s.bag.addMaterial("oak", 4);
    const def = recipe("bow_hunter_white")!;
    let t = craftRowText(def, s.craft.check(def.id), s.craft, 50);
    assert.equal(t.title, "猎弓（普通）");
    assert.equal(t.cost, "需要工坊：在家园建好工坊");
    assert.equal(t.enabled, false);
    s.st.workshop = 1;
    t = craftRowText(def, s.craft.check(def.id), s.craft, 50);
    assert.equal(t.cost, "橡木 4/10　狼皮 0/2　金币 50/200");
    assert.equal(t.warn, true);
    const fish = recipe("grilledFish")!;
    t = craftRowText(fish, "noMats", s.craft, 0);
    assert.equal(t.title, "烤鱼");
    assert.equal(t.desc, "回 30% 生命　已有 0");
    assert.equal(t.cost, "任意鱼 0/2");
});

test("配方行排法和页数", () => {
    const L = craftRowsLayout(900, 500, 9);
    assert.equal(L.perPage, 9, "500 高放得下 10 行，9 个配方一页");
    assert.equal(craftRowsLayout(900, 300, 9).perPage, 6, "300 高只放得下 6 行（行高至少 48）");
    assert.ok(L.rowH >= 48 && L.rowH <= 72);
    assert.ok(L.btnX + 96 <= 900);
    assert.equal(craftPages(9, 6), 2);
    assert.equal(craftPages(0, 6), 1);
    assert.equal(recipeSlotView(recipe("grilledFish")!).quality, null);
    assert.equal(recipeSlotView(recipe("bow_longwind_blue")!).quality, "blue");
});

// ───────── 面板（假的 Laya） ─────────

type Handler = { caller: unknown; fn: (e?: any) => void };
class FakeGraphics { clear() { } drawRect() { } draw9Grid() { } drawTexture() { } drawLine() { } drawCircle() { } }
class FakeSprite {
    graphics = new FakeGraphics(); children: FakeSprite[] = []; parent: FakeSprite = null as any;
    visible = true; alpha = 1; x = 0; y = 0; width = 0; height = 0; zOrder = 0; mouseEnabled = false; destroyed = false; name = "";
    private h = new Map<string, Handler[]>();
    addChild(c: FakeSprite) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.children.push(c); c.parent = this; return c; }
    pos(x: number, y: number) { this.x = x; this.y = y; }
    size(w: number, h: number) { this.width = w; this.height = h; }
    on(t: string, caller: unknown, fn: (e?: any) => void) { (this.h.get(t) || this.h.set(t, []).get(t)!).push({ caller, fn: fn.bind(caller) }); }
    offAllCaller(c: unknown) { this.h.forEach((l, k) => this.h.set(k, l.filter(x => x.caller !== c))); }
    event(t: string, e?: any) { for (const x of (this.h.get(t) || []).slice()) x.fn(e); }
    destroy() { this.destroyed = true; }
}
class FakeText extends FakeSprite {
    text = ""; fontSize = 0; color = ""; stroke = 0; strokeColor = ""; bold = false; align = ""; valign = ""; wordWrap = false;
    get textHeight() { return this.fontSize; }
}
function withLaya<T>(fn: () => T): T {
    const g = globalThis as any, old = g.Laya;
    const stage = Object.assign(new FakeSprite(), { width: 1334, height: 750, mouseX: 0, mouseY: 0 });
    g.Laya = { Sprite: FakeSprite, Text: FakeText, stage, Event: { RESIZE: "resize", CLICK: "click", MOUSE_DOWN: "mousedown", MOUSE_UP: "mouseup", MOUSE_OVER: "mouseover", MOUSE_OUT: "mouseout" } };
    try { return fn(); } finally { if (old === undefined) delete g.Laya; else g.Laya = old; }
}

test("制作面板：openFor 选页签；按钮状态跟着检查结果；点制作扣东西、写状态行、刷新", async () => {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    const { CraftPanel } = await import("../../src/ui/panels/CraftPanel.ts");
    const s = setup();
    s.bag.addMaterial("crucian", 2);
    withLaya(() => {
        const p = new CraftPanel({ assets: new UiAssets(async () => []), craft: s.craft, gold: s.wallet });
        p.openFor("campfire");
        assert.equal(p.isOpen, true);
        assert.equal(p.station, "campfire");
        assert.equal(p.rows[0].title.text, "烤鱼");
        assert.equal(p.rows[0].btn.enabled, true);
        assert.equal(p.rows[1].btn.enabled, false, "草药汤缺车前草");
        assert.equal(p.rows[2].view.visible, false);
        p.rows[0].btn.view.event("click");
        assert.equal(s.craft.consumableCount("food_grilledFish"), 1);
        assert.equal(p.statusLine, "做好了：烤鱼");
        assert.equal(p.rows[0].btn.enabled, false);
        assert.equal(p.rows[0].desc.text, "回 30% 生命　已有 1");
        p.openFor("workshop");
        assert.equal(p.station, "workshop");
        assert.equal(p.rows[0].title.text, "猎弓（普通）");
        p.close();
        assert.equal(p.isOpen, false);
        p.destroy();
    });
});

test("家园面板营火页：注入 cook 时显示做料理按钮，点了调 cook；不注入时隐藏", async () => {
    const { UiAssets } = await import("../../src/ui/kit/Assets.ts");
    const { HomePanel } = await import("../../src/ui/panels/HomePanel.ts");
    const s = setup();
    const home = { isOpen: true, level: () => 1, nextCost: () => null, have: () => 0, check: () => "ok", build: () => "ok", rest: () => "ok",
        storedItems: [], storageCapacity: 0, storedMaterial: () => 0, depositItem: () => "ok", withdrawItem: () => "ok",
        depositMaterial: () => "ok", withdrawMaterial: () => "ok" } as any;
    withLaya(() => {
        let cooked = 0;
        const p = new HomePanel({ assets: new UiAssets(async () => []), home, bag: s.bag, gold: s.wallet, cook: () => { cooked++; } });
        assert.equal(p.cookBtn.view.visible, true);
        p.openFor("campfire");
        p.cookBtn.view.event("click");
        assert.equal(cooked, 1);
        p.destroy();
        const q = new HomePanel({ assets: new UiAssets(async () => []), home, bag: s.bag, gold: s.wallet });
        assert.equal(q.cookBtn.view.visible, false);
        q.destroy();
    });
});

test("家园面板营火页：横屏、竖屏、小屏下做料理按钮在休息按钮下方，不超出内容区", async () => {
    const { panelRect, contentRect } = await import("../../src/ui/kit/Panel.ts");
    const REST_W = 120, REST_H = 40, GAP = 8;
    for (const [W, H] of [[1334, 750], [750, 1334], [421.7, 750], [960, 540]] as const) {
        const r = panelRect(W, H, 1000, 640), c = contentRect(r.w, r.h, true);
        const body = c.h - 22 - GAP;
        const cols = Math.max(1, Math.min(4, Math.floor((c.w + GAP) / (REST_W + GAP))));
        const y = 36 + Math.ceil(4 / cols) * (REST_H + GAP) + GAP;
        assert.ok(y + REST_H <= body, `${W}x${H}：按钮底 ${y + REST_H} > ${body}`);
        assert.ok(REST_W <= c.w, `${W}x${H}：按钮宽出界`);
    }
});
