/**
 * 任务 3.11 的关卡摆放测试：读 assets/Scene.ls，检查长风原、赤枫丘的摆放（检查项见 tools/levelCheck.ts）。
 * 另外用改过的场景文本确认检查能抓到问题（删掉任务要的锁点、NPC，NPC 挤在一起，巢穴挪到出生点旁边）。
 * 期望值都是字面量（计划修订 #51）。
 */
import { readFileSync } from "node:fs";
import { test, assert } from "./run.ts";
import { checkLevel, parseLevel, questRefs, SCENE_FILE } from "../levelCheck.ts";
import { auditSpots, parseScene } from "../lockAudit.ts";
import { formatScene } from "../scene/layout311.ts";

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

test("场景摆放检查 0 错误：聚落 2、NPC 10、巢穴 2、锁点 13、刷怪点 7", () => {
    const r = checkLevel(TEXT);
    assert.deepEqual(r.errors, []);
    const c = r.content;
    assert.equal(c.towns.length, 2);
    assert.equal(c.npcs.length, 10);
    assert.equal(c.lairs.length, 2);
    assert.equal(c.spots.length, 13);
    assert.equal(c.spawns.length, 7);
});

test("任务引用的 NPC、首领、锁点都在场景里", () => {
    const refs = questRefs();
    assert.deepEqual([...refs.spots].sort(), ["changfeng_mugeWell", "chifeng_wanfengScroll"]);
    assert.deepEqual([...refs.bosses].sort(), ["galeWolfKing", "mapleBurner"]);
    assert.deepEqual([...refs.npcs].sort(), ["hunter", "mapleElder", "postmaster", "rancher"]);
    assert.equal(refs.wolves, 6);
    assert.equal(refs.bushes, 5);
    const c = parseLevel(TEXT);
    for (const id of refs.spots) assert.ok(c.spots.some(s => s.id === id), id);
    for (const id of refs.bosses) assert.ok(c.lairs.some(l => l.bossId === id), id);
    for (const id of refs.npcs) assert.ok(c.npcs.some(n => n.npcId === id), id);
});

test("锁点连通检查（lockAudit）：13 个锁点，通过 8、跳过 5、0 错误", () => {
    const s = parseScene(TEXT);
    const res = auditSpots(s.spots, s.towns);
    assert.equal(res.length, 13);
    assert.equal(res.filter(r => r.status === "pass").length, 8);
    assert.equal(res.filter(r => r.status === "skip").length, 5);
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
