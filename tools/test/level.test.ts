/**
 * 任务 3.11 的关卡摆放测试：读 assets/Scene.ls，检查长风原、赤枫丘的摆放（检查项见 tools/levelCheck.ts）。
 * 另外用改过的场景文本确认检查能抓到问题（删掉任务要的锁点、NPC，NPC 挤在一起，巢穴挪到出生点旁边）。
 * 期望值都是字面量（计划修订 #51）。
 */
import { readFileSync } from "node:fs";
import { test, assert } from "./run.ts";
import { checkLevel, parseLevel, questRefs, SCENE_FILE } from "../levelCheck.ts";
import { auditSpots, buildTerrain, parseScene } from "../lockAudit.ts";
import { RESOURCE_POINT_LAYOUT, WAYSTONE_LAYOUT, WEATHER_STONE_LAYOUT, formatScene } from "../scene/layout311.ts";
import { applyLayout5 as applyLayout } from "../scene/layout5.ts";

const TEXT = readFileSync(SCENE_FILE, "utf8");

/** 改一份场景：fn 拿到 Scene3D 下的分组（按名字），返回新的场景文本 */
function mutate(fn: (groups: Record<string, { _$child: Record<string, any>[] }>) => void): string {
    const root = JSON.parse(TEXT);
    const s3d = root._$child.find((c: any) => c._$type === "Scene3D");
    const groups: Record<string, any> = {};
    for (const c of s3d._$child) groups[c.name] = c;
    fn(groups);
    return JSON.stringify(root);
}

test("场景摆放检查 0 错误：聚落 2 + 家园 1（4.5）+ 四区 4（5.18）、NPC 26、巢穴 6、锁点 40（5.18 四区 27 个，含望月台瀑布、摘星峰顶）、刷怪点 60（3.15 加 13 个，5.18 四区各 10 个）", () => {
    const r = checkLevel(TEXT);
    assert.deepEqual(r.errors, []);
    const c = r.content;
    assert.equal(c.towns.length, 7);
    assert.deepEqual(c.towns.map(t => t.id), ["shili", "fenglin", "home", "yuge", "shoulin", "xiayin", "longji"]);
    assert.equal(c.npcs.length, 26);
    assert.equal(c.lairs.length, 6);
    assert.equal(c.spots.length, 40);
    assert.equal(c.spawns.length, 60);
});

test("3.15 刷怪点：赤枫丘 9 个（林猴、野猪、枫叶精都有）；精英营地 2 个（风车岗、斜阳岭），长风原有野猪", () => {
    const c = parseLevel(TEXT);
    const chifeng = c.spawns.filter(s => /^(hongye|jinye|xieyang|wanfeng)_/.test(s.id));
    assert.equal(chifeng.length, 9);
    assert.deepEqual([...new Set(chifeng.map(s => s.kind))].sort(), ["boar", "mapleSprite", "monkey"]);
    // 精英营地：长风原、赤枫丘各 1（3.15），5.18 四区各 2
    assert.deepEqual(c.spawns.filter(s => s.elite).map(s => s.id).sort(), [
        "duanyun_camp_elite", "huifeng_camp_elite", "luhua_camp_elite", "qiannian_camp_elite", "tingquan_camp_elite",
        "wangyue_camp_elite", "windmill_camp_elite", "xieyang_camp_elite", "xuesong_camp_elite", "yinghuo_camp_elite"]);
    assert.deepEqual(c.spawns.filter(s => s.kind === "boar" && /^(muge|shili)_/.test(s.id)).map(s => s.id).sort(), ["muge_boar", "shili_boars"]);
    // 原有节点不受影响：缺省 elite = false
    assert.equal(c.spawns.find(s => s.id === "wolf_den")!.elite, false);
});

test("变异（3.15）：刷怪点挪到别的小地名、种类不在区域怪物表里、一个区域 3 个精英营地，检查报错", () => {
    const moved = mutate(g => { g.Spawns._$child.find(n => n.name === "jinye_monkeys")!.transform.localPosition.z = 1932; });
    assert.ok(checkLevel(moved).errors.some(e => e.startsWith("刷怪点 jinye_monkeys 在") && e.endsWith("应在 金叶岗")));
    const wrongKind = mutate(g => { g.Spawns._$child.find(n => n.name === "hongye_boars")!._$comp[0].kind = "wolf"; });
    assert.ok(checkLevel(wrongKind).errors.some(e => e.startsWith("刷怪点 hongye_boars：赤枫丘的怪物表里没有 wolf")));
    const camps = mutate(g => {
        for (const name of ["hongye_monkeys", "jinye_boars"]) g.Spawns._$child.find(n => n.name === name)!._$comp[0].elite = true;
    });
    assert.ok(checkLevel(camps).errors.includes("赤枫丘有 3 个精英营地，设计 08 §2 每个区域 2 个"));
});

test("任务引用的 NPC、首领、锁点都在场景里", () => {
    const refs = questRefs();
    assert.deepEqual([...refs.spots].sort(), [
        "canglong_cloudLadder", "changfeng_mugeWell", "chifeng_wanfengScroll", "mingyue_lakeWreck", "miwu_fireflyGate", "qixia_scriptureRoom"]);
    assert.deepEqual([...refs.bosses].sort(), ["coldPoolDragon", "galeWolfKing", "mapleBurner", "mirrorGuest", "thunderRoc", "vineMother"]);
    assert.deepEqual([...refs.npcs].sort(), [
        "boatman", "cookLongji", "fisherman", "hunter", "mapleElder", "peakElder", "postmaster", "rancher", "tailor", "taoist", "warden"]);
    assert.equal(refs.wolves, 6);
    assert.equal(refs.bushes, 5);
    const c = parseLevel(TEXT);
    for (const id of refs.spots) assert.ok(c.spots.some(s => s.id === id), id);
    for (const id of refs.bosses) assert.ok(c.lairs.some(l => l.bossId === id), id);
    for (const id of refs.npcs) assert.ok(c.npcs.some(n => n.npcId === id), id);
});

test("锁点连通检查（lockAudit，挂上 layout5 的台地、灵桥）：40 个锁点，通过 23、跳过 17、0 错误", () => {
    const s = parseScene(TEXT);
    const terrain = buildTerrain(s.towns, s.spots);
    assert.deepEqual(terrain.errors, []);
    const res = auditSpots(s.spots, s.towns, undefined, {}, terrain);
    assert.equal(res.length, 40);
    assert.equal(res.filter(r => r.status === "pass").length, 23);
    assert.equal(res.filter(r => r.status === "skip").length, 17);
    assert.deepEqual(res.flatMap(r => r.errors), []);
});

test("变异：删掉任务要的锁点 changfeng_mugeWell，检查报错", () => {
    const t = mutate(g => { g.LockSpots._$child = g.LockSpots._$child.filter(n => n.name !== "changfeng_mugeWell"); });
    assert.ok(checkLevel(t).errors.includes("任务要到锁点 changfeng_mugeWell，场景里没有"));
});

test("变异：删掉 NPC rancher，检查报错", () => {
    const t = mutate(g => { g.Npcs._$child = g.Npcs._$child.filter(n => n.name !== "npc_rancher"); });
    const e = checkLevel(t).errors;
    assert.ok(e.includes("NPC rancher：场景里有 0 个，应为 1 个"));
    assert.ok(e.includes("任务要找 NPC rancher，场景里没有"));
});

test("变异：NPC 挤在一起、走出聚落，巢穴挪到出生点旁边，检查都报错", () => {
    const t = mutate(g => {
        const smith = g.Npcs._$child.find(n => n.name === "npc_smith")!;
        const pm = g.Npcs._$child.find(n => n.name === "npc_postmaster")!;
        smith.transform.localPosition.x = pm.transform.localPosition.x + 1;
        smith.transform.localPosition.z = pm.transform.localPosition.z;
        const herb = g.Npcs._$child.find(n => n.name === "npc_herbalist")!;
        herb.transform.localPosition.x = 0;
        const lair = g.Bosses._$child.find(n => n.name === "lair_galeWolfKing")!;
        lair.transform.localPosition.x = 60; lair.transform.localPosition.z = 60;
    });
    const e = checkLevel(t).errors;
    assert.ok(e.includes("NPC postmaster 和 smith 相距 1.0 米，小于 4 米"), e.join("\n"));
    assert.ok(e.some(s => s.startsWith("NPC herbalist 离聚落 shili 中心")), e.join("\n"));
    assert.ok(e.some(s => s.startsWith("首领 galeWolfKing 的巢穴离出生点")), e.join("\n"));
    // (60, 60) 仍在风车岗，小地名不报错；但和出生点旁边的 wolf_den 重叠
    assert.ok(e.includes("刷怪点 wolf_den 和首领 galeWolfKing 的巢穴重叠（相距 36 米）"), e.join("\n"));
});

test("变异：把灌木圈锁点挪到道路上（lockAudit 查不出的压断道路），检查报错", () => {
    // (-136, -398) 在望乡坡，lockAudit 找到的起点道路格子 (-68, -199) 附近，主干道穿过这里
    const t = mutate(g => {
        const n = g.LockSpots._$child.find(x => x.name === "changfeng_bushHollow")!;
        n.transform.localPosition.x = -136; n.transform.localPosition.z = -398;
    });
    const e = checkLevel(t).errors;
    assert.ok(e.some(s => /^锁点 changfeng_bushHollow 的印章盖掉了 \d+ 格道路$/.test(s)), e.join("\n"));
});

test("变异：刷怪点挪进灌木圈锁点的内圈（没有火箭进不去），检查报从出生点走不到", () => {
    const t = mutate(g => {
        const n = g.Spawns._$child.find(x => x.name === "wangxiang_imps")!;
        n.transform.localPosition.x = -154; n.transform.localPosition.z = -274;
        n._$comp[0].radius = 2;
    });
    assert.ok(checkLevel(t).errors.includes("刷怪点 wangxiang_imps：从出生点不带能力走不到"));
});

// ───────────────────────── 风铃石（3.9b） ─────────────────────────

/** 临时 uuid：IDE 生成 WaystonePoint.ts.meta 之前，用它把 WAYSTONE_LAYOUT 写进一份内存里的场景（不写文件） */
const TEMP_WS = { uuid: "00000000-0000-4000-8000-000000003909", path: "../src/editor/WaystonePoint.ts" };
/** 当前场景 + 风铃石（场景里已经有 Waystones 组时也按表整组替换，结果一样） */
function withWaystones(): string {
    const root = JSON.parse(TEXT);
    applyLayout(root, TEMP_WS);
    return JSON.stringify(root);
}
const WS_TEXT = withWaystones();
function mutateWs(fn: (nodes: Record<string, any>[]) => void): string {
    const root = JSON.parse(WS_TEXT);
    const s3d = root._$child.find((c: any) => c._$type === "Scene3D");
    fn(s3d._$child.find((c: any) => c.name === "Waystones")._$child);
    return JSON.stringify(root);
}

test("风铃石：表里 6 个（长风原 3、赤枫丘 3，十里亭驿、枫林村圈里各 1 个），写进场景后检查 0 错误、其余摆放不变", () => {
    assert.equal(WAYSTONE_LAYOUT.length, 6);
    const r = checkLevel(WS_TEXT);
    assert.deepEqual(r.errors, []);
    const c = r.content;
    // 场景里：layout311 的 6 个 + 5.18 四区各 3 个（tools/scene/layout5）
    assert.equal(c.waystones.length, 18);
    assert.deepEqual(c.waystones.map(w => w.id).sort(), [
        "canglong_duanyun", "canglong_longji", "canglong_xuesong",
        "changfeng_shili", "changfeng_wangxiang", "changfeng_windmill", "chifeng_fenglin", "chifeng_jinye", "chifeng_wanfeng",
        "mingyue_luhua", "mingyue_wangyue", "mingyue_yuge", "miwu_canglu", "miwu_shoulin", "miwu_yinghuo",
        "qixia_tingquan", "qixia_xiaguang", "qixia_xiayin"]);
    for (const a of ["明月湖", "迷雾林", "栖霞谷", "苍龙岭"]) assert.ok(r.notes.includes(`${a}的风铃石：3 个`), a);
    assert.equal(c.waystones.find(w => w.id === "changfeng_shili")!.name, "十里亭驿");
    assert.ok(r.notes.includes("长风原的风铃石：3 个"));
    assert.ok(r.notes.includes("赤枫丘的风铃石：3 个"));
    assert.equal(c.npcs.length, 26);
    assert.equal(c.spawns.length, 60);
    // 节点的组件：临时 uuid + scriptPath，_$id 是 10 位十六进制
    const s3d = JSON.parse(WS_TEXT)._$child.find((x: any) => x._$type === "Scene3D");
    const g = s3d._$child.find((x: any) => x.name === "Waystones");
    for (const n of g._$child) {
        assert.equal(n._$comp[0]._$type, TEMP_WS.uuid);
        assert.match(n._$id, /^[0-9a-f]{10}$/);
    }
    // 同一份表写两次结果一样（id 稳定）
    const again = JSON.parse(WS_TEXT);
    applyLayout(again, TEMP_WS);
    assert.equal(JSON.stringify(again), WS_TEXT);
});

test("变异（3.9b）：风铃石挪到别的小地名、挪进水里、贴着 NPC、少一个、编号重复，检查都报错", () => {
    const moved = mutateWs(ns => { ns.find(n => n.name === "waystone_windmill")!.transform.localPosition.z = -400; });
    assert.ok(checkLevel(moved).errors.some(e => e.startsWith("风铃石 changfeng_windmill 在") && e.endsWith("应在 风车岗")));
    const nearNpc = mutateWs(ns => {
        const n = ns.find(x => x.name === "waystone_shili")!;
        n.transform.localPosition.x = 180; n.transform.localPosition.z = -436;   // 驿丞站在 (180, -440)
    });
    assert.ok(checkLevel(nearNpc).errors.includes("风铃石 changfeng_shili 离 NPC postmaster 4.0 米，小于 7 米"));
    const fewer = mutateWs(ns => { ns.splice(ns.findIndex(n => n.name === "waystone_jinye"), 1); });
    assert.ok(checkLevel(fewer).errors.includes("赤枫丘有 2 个风铃石，设计 08 §2 每个区域 3 个"));
    const noTown = mutateWs(ns => {
        const n = ns.find(x => x.name === "waystone_fenglin")!;
        n.transform.localPosition.x = -480; n.transform.localPosition.z = 1300;
    });
    assert.ok(checkLevel(noTown).errors.includes("聚落 fenglin 圈里没有风铃石"));
    const dup = mutateWs(ns => { ns.find(n => n.name === "waystone_jinye")!._$comp[0].waystoneId = "chifeng_wanfeng"; });
    assert.ok(checkLevel(dup).errors.includes(`风铃石编号 "chifeng_wanfeng" 重复或为空（2 个）`));
    // 挪进灌木圈锁点的内圈（不带火进不去）：从出生点走不到
    const locked = mutateWs(ns => {
        const n = ns.find(x => x.name === "waystone_wangxiang")!;
        n.transform.localPosition.x = -154; n.transform.localPosition.z = -274;
    });
    assert.ok(checkLevel(locked).errors.includes("风铃石 changfeng_wangxiang：从出生点不带能力走不到"));
});

test("Scene.ls 格式：2 空格缩进、CRLF、末尾没有换行（和 IDE 存的一样），_$id 唯一且是 10 位十六进制", () => {
    assert.equal(formatScene(JSON.parse(TEXT)), TEXT);
    const ids: string[] = [];
    const walk = (n: any) => { if (n._$id) ids.push(n._$id); for (const c of n._$child ?? []) walk(c); };
    walk(JSON.parse(TEXT));
    assert.equal(new Set(ids).size, ids.length);
    // 新节点（3.11 生成）都是 10 位十六进制；原有的根节点 id 是 IDE 生成的，不检查格式
    const s3d = JSON.parse(TEXT)._$child.find((c: any) => c._$type === "Scene3D");
    for (const g of s3d._$child.filter((c: any) => ["Towns", "Npcs", "Bosses", "LockSpots", "Spawns"].includes(c.name))) {
        for (const n of g._$child) assert.match(n._$id, /^[0-9a-f]{10}$/, n.name);
    }
});

// ───────────────────────── 观天石（4.2） ─────────────────────────

/** 当前场景去掉指定的组（4.11 把观天石、稀有素材点写进了 Scene.ls；"没有 .meta 时不写"要从没有这些组的场景查起） */
function withoutGroups(...names: string[]): any {
    const root = JSON.parse(TEXT);
    const s3d = root._$child.find((c: any) => c._$type === "Scene3D");
    s3d._$child = s3d._$child.filter((c: any) => names.indexOf(c.name) < 0);
    return root;
}

/** 临时 uuid：IDE 生成 WeatherStonePoint.ts.meta 之前，把 WEATHER_STONE_LAYOUT 写进内存里的场景（不写文件） */
const TEMP_WST = { uuid: "00000000-0000-4000-8000-000000004200", path: "../src/editor/WeatherStonePoint.ts" };
const WST_TEXT = (() => { const root = JSON.parse(TEXT); applyLayout(root, TEMP_WS, TEMP_WST); return JSON.stringify(root); })();
function mutateWst(fn: (nodes: Record<string, any>[]) => void): string {
    const root = JSON.parse(WST_TEXT);
    const s3d = root._$child.find((c: any) => c._$type === "Scene3D");
    fn(s3d._$child.find((c: any) => c.name === "WeatherStones")._$child);
    return JSON.stringify(root);
}

test("观天石（4.2）：表里 2 块（十里亭驿、枫林村圈里各 1），写进场景后检查 0 错误；没有 .meta（传 null）时不写 WeatherStones 组", () => {
    assert.equal(WEATHER_STONE_LAYOUT.length, 2);
    const r = checkLevel(WST_TEXT);
    assert.deepEqual(r.errors, []);
    // 场景里：layout311 的 2 块 + 5.18 四区聚落各 1 块
    assert.deepEqual(r.content.weatherStones.map(w => w.id).sort(), ["canglong_longji_stone", "changfeng_shili_stone", "chifeng_fenglin_stone",
        "mingyue_yuge_stone", "miwu_shoulin_stone", "qixia_xiayin_stone"]);
    assert.equal(r.content.weatherStones.find(w => w.id === "changfeng_shili_stone")!.name, "十里亭驿观天石");
    assert.ok(r.notes.includes("观天石：6 块"));
    assert.equal(r.content.waystones.length, 18);
    const none = withoutGroups("WeatherStones", "ResourcePoints");   // 4.11 起 Scene.ls 里已经有这两组，先去掉再看"不写"
    applyLayout(none, TEMP_WS, null);
    const s3d = none._$child.find((c: any) => c._$type === "Scene3D");
    assert.equal(s3d._$child.some((c: any) => c.name === "WeatherStones"), false);
    // 组的顺序：Waystones 后面紧跟 WeatherStones
    const names = JSON.parse(WST_TEXT)._$child.find((c: any) => c._$type === "Scene3D")._$child.map((c: any) => c.name);
    assert.equal(names.indexOf("WeatherStones"), names.indexOf("Waystones") + 1);
});

test("变异（4.2）：观天石贴着 NPC、贴着风铃石、挪出聚落、编号重复，检查都报错", () => {
    const nearNpc = mutateWst(ns => {
        const n = ns.find(x => x.name === "weatherstone_shili")!;
        n.transform.localPosition.x = 180; n.transform.localPosition.z = -436;   // 驿丞站在 (180, -440)
    });
    assert.ok(checkLevel(nearNpc).errors.includes("观天石 changfeng_shili_stone 离 NPC postmaster 4.0 米，小于 7 米"));
    const nearWs = mutateWst(ns => {
        const n = ns.find(x => x.name === "weatherstone_fenglin")!;
        n.transform.localPosition.x = -428; n.transform.localPosition.z = 1060;   // 枫林村风铃石 (-428, 1064)
    });
    assert.ok(checkLevel(nearWs).errors.includes("观天石 chifeng_fenglin_stone 离风铃石 chifeng_fenglin 4.0 米，小于 7 米"));
    const out = mutateWst(ns => {
        const n = ns.find(x => x.name === "weatherstone_fenglin")!;
        n.transform.localPosition.x = -480; n.transform.localPosition.z = 1300;
    });
    assert.ok(checkLevel(out).errors.includes("聚落 fenglin 圈里没有观天石"));
    const dup = mutateWst(ns => { ns[1]._$comp[0].stoneId = "changfeng_shili_stone"; });
    assert.ok(checkLevel(dup).errors.includes(`观天石编号 "changfeng_shili_stone" 重复或为空（2 个）`));
});

// ───────────────────────── 稀有素材点（4.3） ─────────────────────────

/** 临时 uuid：IDE 生成 ResourcePoint.ts.meta 之前，把 RESOURCE_POINT_LAYOUT 写进内存里的场景（不写文件） */
const TEMP_RP = { uuid: "00000000-0000-4000-8000-000000004300", path: "../src/editor/ResourcePoint.ts" };
const RP_TEXT = (() => { const root = JSON.parse(TEXT); applyLayout(root, TEMP_WS, TEMP_WST, TEMP_RP); return JSON.stringify(root); })();
function mutateRp(fn: (nodes: Record<string, any>[]) => void): string {
    const root = JSON.parse(RP_TEXT);
    const s3d = root._$child.find((c: any) => c._$type === "Scene3D");
    fn(s3d._$child.find((c: any) => c.name === "ResourcePoints")._$child);
    return JSON.stringify(root);
}

test("稀有素材点（4.3）：风铃草在风车岗（大风）、枫心木在斜阳岭（黄昏），写进场景后检查 0 错误；没有 .meta 时不写 ResourcePoints 组", () => {
    assert.equal(RESOURCE_POINT_LAYOUT.length, 2);
    const r = checkLevel(RP_TEXT);
    assert.deepEqual(r.errors, []);
    const wb = r.content.rarePoints.find(p => p.id === "changfeng_windbell")!;
    assert.equal(wb.materialId, "windbell"); assert.equal(wb.weather, "wind"); assert.equal(wb.period, "");
    const mh = r.content.rarePoints.find(p => p.id === "chifeng_mapleHeart")!;
    assert.equal(mh.materialId, "mapleHeart"); assert.equal(mh.period, "dusk"); assert.equal(mh.weather, "");
    // 场景里：layout311 的 2 个 + 5.18 的萤芝、霞露、雷晶
    assert.ok(r.notes.includes("稀有素材点：5 个"));
    const none = withoutGroups("ResourcePoints");
    applyLayout(none, TEMP_WS, TEMP_WST, null);
    const s3d = none._$child.find((c: any) => c._$type === "Scene3D");
    assert.equal(s3d._$child.some((c: any) => c.name === "ResourcePoints"), false);
    const names = JSON.parse(RP_TEXT)._$child.find((c: any) => c._$type === "Scene3D")._$child.map((c: any) => c.name);
    assert.equal(names.indexOf("ResourcePoints"), names.indexOf("WeatherStones") + 1);
});

test("变异（4.3）：稀有素材点换成普通素材、没有条件、挪出小地名、编号重复，检查都报错", () => {
    const plain = mutateRp(ns => { ns[0]._$comp[0].materialId = "oak"; });
    assert.ok(checkLevel(plain).errors.includes("稀有素材点 changfeng_windbell 的素材 oak 不是稀有素材"));
    const noCond = mutateRp(ns => { delete ns[0]._$comp[0].weather; });
    assert.ok(checkLevel(noCond).errors.includes("稀有素材点 changfeng_windbell 没有条件（天气、时段都不限），会一直在"));
    const out = mutateRp(ns => { ns[1].transform.localPosition.x = -428; ns[1].transform.localPosition.z = 1100; });
    assert.ok(checkLevel(out).errors.some(e => e.startsWith("稀有素材点 chifeng_mapleHeart 在 赤枫丘·") && e.endsWith("应在 斜阳岭")));
    const dup = mutateRp(ns => { ns[1]._$comp[0].pointId = "changfeng_windbell"; });
    assert.ok(checkLevel(dup).errors.includes(`稀有素材点编号 "changfeng_windbell" 重复或为空（2 个）`));
});

// ───────────────────────── 家园（4.5） ─────────────────────────

/** 改家园节点（Towns 组里的 town_home） */
function mutateHome(fn: (node: Record<string, any>, groups: Record<string, { _$child: Record<string, any>[] }>) => void): string {
    return mutate(g => fn(g.Towns._$child.find(n => n.name === "town_home")!, g));
}

test("家园（4.5）：望乡坡 (-150, -140) 半径 60 的 TownArea，圈内全部可走、离出生点 267 米", () => {
    const r = checkLevel(TEXT);
    const home = r.content.towns.find(t => t.id === "home")!;
    assert.equal(home.x, -150); assert.equal(home.z, -140); assert.equal(home.radius, 60);
    assert.equal(home.ground, 0, "草地");
    assert.ok(r.notes.includes("家园：长风原·望乡坡 (-150, -140) 半径 60，圈内可走 100.0%，离出生点 267 米"));
    // 摆放表写两次结果相同（家园节点的 id 保持）
    assert.equal(formatScene(applyLayout(JSON.parse(TEXT), TEMP_WS, TEMP_WST, TEMP_RP)), formatScene(applyLayout(JSON.parse(RP_TEXT), TEMP_WS, TEMP_WST, TEMP_RP)));
});

test("变异（4.5）：删掉家园、挪到道路上、和刷怪点重叠、半径和 data/Home 不一致，检查都报错", () => {
    const gone = mutate(g => { g.Towns._$child = g.Towns._$child.filter(n => n.name !== "town_home"); });
    assert.ok(checkLevel(gone).errors.includes("家园（聚落 home）：场景里有 0 个，应为 1 个"));
    // 挪到望乡坡风铃石旁的主干道（-376, -518）：圈内有道路，和风铃石重叠
    const road = mutateHome(n => { n.transform.localPosition.x = -376; n.transform.localPosition.z = -504; });
    const re = checkLevel(road).errors;
    assert.ok(re.some(e => e.startsWith("家园在 (-376, -504) 半径 60，data/Home 写的是 (-150, -140)")));
    assert.ok(re.some(e => e.startsWith("家园圈内有 ") && e.endsWith("印章盖不掉或会压断道路")), re.join("\n"));
    assert.ok(re.some(e => e.startsWith("风铃石 changfeng_wangxiang 和家园重叠")));
    const spawn = mutate(g => { const s = g.Spawns._$child.find(n => n.name === "imp_trail")!; s.transform.localPosition.x = -150; s.transform.localPosition.z = -120; });
    assert.ok(checkLevel(spawn).errors.some(e => e.startsWith("刷怪点 imp_trail 和家园重叠")));
    const radius = mutateHome(n => { n._$comp[0].radius = 40; });
    assert.ok(checkLevel(radius).errors.includes("家园在 (-150, -140) 半径 40，data/Home 写的是 (-150, -140) 半径 60"));
});
