/**
 * 砍树得木材（game/world/ChopWood）：只有砍树（chop + 砍前是树）给，按区域给橡木 / 枫木，表外区域和砍灌木不给。
 */
import { test, assert } from "./run.ts";
import { ChopWood, chopWoodFor } from "../../src/game/world/ChopWood.ts";
import { CHOP_WOOD, CHOP_WOOD_YIELD } from "../../src/data/World.ts";
import { MATERIALS } from "../../src/data/Materials.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { events } from "../../src/core/GameEvents.ts";

test("chopWoodFor：砍树按区域给木材；砍灌木、烧树、表外区域不给", () => {
    assert.equal(chopWoodFor(Cell.Tree, "chop", "长风原"), "oak");
    assert.equal(chopWoodFor(Cell.Tree, "chop", "赤枫丘"), "maple");
    assert.equal(chopWoodFor(Cell.Bush, "chop", "长风原"), null);
    assert.equal(chopWoodFor(Cell.Tree, "burn", "长风原"), null);
    assert.equal(chopWoodFor(Cell.Tree, "chop", "明月湖"), null);
    for (const id of Object.values(CHOP_WOOD)) assert.equal(MATERIALS[id]?.category, "wood", id);
});

test("ChopWood：收到 terrainChanged（砍树）给 CHOP_WOOD_YIELD 个；destroy 后不再给", () => {
    const got: [string, number][] = [];
    const c = new ChopWood({ give: (id, n) => got.push([id, n]), areaOf: () => "长风原" });
    events.emit("terrainChanged", { gx: 3, gz: 4, from: Cell.Tree, to: Cell.Stump, cause: "chop" });
    events.emit("terrainChanged", { gx: 3, gz: 5, from: Cell.Bush, to: Cell.Grass, cause: "chop" });
    assert.deepEqual(got, [["oak", CHOP_WOOD_YIELD]]);
    c.destroy();
    events.emit("terrainChanged", { gx: 3, gz: 4, from: Cell.Tree, to: Cell.Stump, cause: "chop" });
    assert.equal(got.length, 1);
});
