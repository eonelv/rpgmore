/**
 * 任务 5.1 移动状态机的集成测试（复核退回第 3、4、5、6、8、9、10 条）：
 * 真实的 Player + Locomotion + PlayerMovement，Laya 用什么都接受的假对象，地形用可控的 NavGrid 子类和 player.groundAt。
 * 现有 mount、batchb 测试用的假主角没有 stepLocomotion，测不到状态机和 PlayerMovement 之间的接线，所以放在这里。
 * 期望值用字面量（实现计划 §3.4）。
 */
import { test, assert, near } from "./run.ts";
import { NavGrid } from "../../src/world/NavGrid.ts";
import { Cell } from "../../src/world/WorldConfig.ts";
import { events } from "../../src/core/GameEvents.ts";

/** 什么都接受的假 Laya（同 iface5.test.ts） */
const LAYA_STUB: any = new Proxy(function () { }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : LAYA_STUB),
    apply: () => LAYA_STUB, construct: () => LAYA_STUB, set: () => true,
});

/** 能力位（写字面量：swim 1<<2、climb 1<<4、glide 1<<6） */
const SWIM = 4, CLIMB = 16, GLIDE = 64;
const DT = 1 / 60;

/** 可控地形：kindAt(gx, gz) 给格子类型，可走按 WorldConfig 的规则（山要攀爬、水要游泳），blocked 额外挡住 */
class Grid extends NavGrid {
    constructor(private kindAt: (gx: number, gz: number) => number, private blocked: (gx: number, gz: number) => boolean = () => false) { super(); }
    kind(gx: number, gz: number) { return this.kindAt(gx, gz); }
    walkable(gx: number, gz: number, abilities = 0) {
        if (this.blocked(gx, gz)) return false;
        const k = this.kindAt(gx, gz);
        if (k === Cell.Water) return (abilities & SWIM) !== 0;
        if (k === Cell.Mountain) return (abilities & CLIMB) !== 0;
        return true;
    }
}

interface Rig {
    p: any;
    m: any;
    /** 这一帧的输入：方向（相机 yaw = 0，z 是前）和空格 */
    input: { x: number; z: number; space: boolean; sprint: boolean };
    frames(n: number): void;
    /** 收到的 GameEvents（只收和本任务有关的几种） */
    got: { kind: string; e: any }[];
    done(): void;
}

async function rig(opts: { nav: NavGrid; abilities: number; ground?: (x: number, z: number) => number; x?: number; z?: number }): Promise<Rig> {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = LAYA_STUB;
    const { Player } = await import("../../src/game/actors/Player.ts");
    const { PlayerMovement } = await import("../../src/game/actors/PlayerMovement.ts");
    const p: any = new Player(LAYA_STUB, { x: opts.x ?? 1, z: opts.z ?? 1 }, opts.nav);
    p.abilities = () => opts.abilities;
    if (opts.ground) p.groundAt = opts.ground;
    const input = { x: 0, z: 0, space: false, sprint: false };
    const im: any = {
        readMove(o: any) { o.x = input.x; o.z = input.z; o.k = 1; },
        held: (a: string) => (a === "dodge" ? input.space : a === "sprint" ? input.sprint : false),
    };
    const m: any = new PlayerMovement(p, im, { yaw: 0 } as any, { cancel() { }, continuePartial() { } } as any);
    const owner = {};
    const got: { kind: string; e: any }[] = [];
    for (const k of ["locomotionChanged", "drowned", "glideLanded", "playerHurt"] as const) {
        events.on(k, owner, (e: any) => got.push({ kind: k, e }));
    }
    return {
        p, m, input, got,
        frames(n: number) { for (let i = 0; i < n; i++) m.update(DT); },
        done() { events.offAll(owner); if (old === undefined) delete g.Laya; else g.Laya = old; },
    };
}

const grass = new Grid(() => Cell.Grass);

// ---------------- 第 3 条：骑乘能移动 ----------------

test("骑乘：真实 Locomotion + PlayerMovement，按方向键 1 秒走 14 米；冲刺时按坐骑参数 ×1.4", async () => {
    const r = await rig({ nav: grass, abilities: 0 });
    try {
        r.p.riding = () => true;
        r.m.sprintParams = () => ({ mul: 1.4, rate: 8 });
        r.input.z = 1;
        const z0 = r.p.pos.z;
        r.frames(60);
        assert.equal(r.p.locomotion, "ride");
        near(r.p.pos.z - z0, 14, 1e-6, "步行速度 14 米/秒 × 1 秒");
        r.input.sprint = true;
        const z1 = r.p.pos.z;
        r.frames(60);
        near(r.p.pos.z - z1, 19.6, 1e-6, "14 × 1.4 = 19.6");
        near(r.p.stamina.value, 92, 1e-6, "每秒 8 灵息");
    } finally { r.done(); }
});

// ---------------- 第 4 条：缓坡山体按步行 ----------------

test("有攀爬能力、坡度 0.1 的山体格上推 2 秒：按步行速度走 28 米，不切状态", async () => {
    const r = await rig({ nav: new Grid(() => Cell.Mountain), abilities: CLIMB, ground: (_x, z) => 0.1 * z });
    try {
        r.input.z = 1;
        const z0 = r.p.pos.z;
        r.frames(120);
        near(r.p.pos.z - z0, 28, 1e-6, "14 米/秒 × 2 秒");
        assert.equal(r.p.locomotion, "walk");
        assert.equal(r.got.filter(g => g.kind === "locomotionChanged").length, 0, "没有来回切状态");
    } finally { r.done(); }
});

// ---------------- 第 5 条：蹬墙真的移动 ----------------

test("蹬墙：坡度 1 的陡坡上攀爬中按空格，这一帧沿坡上移 3 米（水平 2.1213 米）+ 攀爬 5/60 米", async () => {
    const r = await rig({ nav: new Grid(() => Cell.Mountain), abilities: CLIMB, ground: (_x, z) => z, z: 1 });
    try {
        r.input.z = 1;
        r.frames(20);                       // 0.33 秒：开始攀爬
        assert.equal(r.p.locomotion, "climb");
        const z0 = r.p.pos.z, st0 = r.p.stamina.value;
        r.input.space = true;
        r.frames(1);
        near(r.p.pos.z - z0, 5 / 60 + 3 / Math.SQRT2, 1e-6, "攀爬 0.0833 + 蹬墙 2.1213");
        near(st0 - r.p.stamina.value, 25 + 12 / 60, 1e-6, "蹬墙 25 + 攀爬 0.2");
        // 按住不放不会连蹬
        const z1 = r.p.pos.z;
        r.frames(1);
        near(r.p.pos.z - z1, 5 / 60, 1e-6, "按住空格的下一帧只有攀爬位移");
    } finally { r.done(); }
});

test("蹬墙被挡住：前面 1 米是岩石，分小段应用，停在岩石前、不跨过去", async () => {
    // gz ≥ 2（世界 z ≥ 4 米）是岩石；主角半径 0.45，最多到 z = 3.55
    const r = await rig({ nav: new Grid(() => Cell.Mountain, (_gx, gz) => gz >= 2), abilities: CLIMB, ground: (_x, z) => z, z: 1 });
    try {
        r.input.z = 1;
        r.frames(20);
        assert.equal(r.p.locomotion, "climb");
        r.input.space = true;
        r.frames(1);
        assert.ok(r.p.pos.z < 3.55 + 1e-9, `停在岩石前：z = ${r.p.pos.z}`);
        assert.ok(r.p.pos.z > 3, "往上走了");
    } finally { r.done(); }
});

// ---------------- 第 6、9 条：走下坎滑翔、撞墙 ----------------

/** z < 10 是 30 米高的平台，往外是 0 米平地 */
const LEDGE = (_x: number, z: number) => (z < 10 ? 30 : 0);

test("走下 30 米的坎、展开滑翔、滑到地面：坎外水平约 240 米（高度 × 8），着地不扣血", async () => {
    const r = await rig({ nav: grass, abilities: GLIDE, ground: LEDGE, z: 9 });
    try {
        r.input.z = 1;
        r.frames(6);                        // 走过坎边
        assert.equal(r.p.falling, true, "走下坎进入下落");
        r.input.space = true;
        r.frames(1);
        assert.equal(r.p.locomotion, "glide");
        r.input.space = false;
        let n = 0;
        while (r.p.locomotion === "glide" && n++ < 2000) r.frames(1);
        assert.equal(r.p.locomotion, "walk");
        // 下落 1 帧 20/60 米，展开后 (30 − 1/3) / 2 秒 × 16 米/秒 ≈ 237.3 米
        near(r.p.pos.z - 10, 237.3, 2.5, "坎外的滑翔距离");
        const land = r.got.find(g => g.kind === "glideLanded");
        assert.ok(land);
        assert.equal(land.e.damage, 0);
        assert.equal(r.p.hp, r.p.maxHp);
    } finally { r.done(); }
});

test("滑翔撞到树（不可走格）：停住、转下落，不穿过去", async () => {
    // gz ≥ 30（世界 z ≥ 60 米）是一排树
    const r = await rig({ nav: new Grid(() => Cell.Grass, (_gx, gz) => gz >= 30), abilities: GLIDE, ground: LEDGE, z: 9 });
    try {
        r.input.z = 1;
        r.frames(6);
        r.input.space = true;
        r.frames(1);
        r.input.space = false;
        r.frames(600);
        assert.ok(r.p.pos.z < 60 - 0.45 + 1e-9, `停在树前：z = ${r.p.pos.z}`);
        assert.equal(r.p.locomotion, "walk");
        assert.equal(r.p.falling, false, "已经落地");
        assert.ok(r.got.some(g => g.kind === "locomotionChanged" && g.e.prev === "glide" && g.e.state === "walk"));
    } finally { r.done(); }
});

// ---------------- 第 8 条：溺水、摔伤致死 ----------------

test("溺水扣到 0 血：经 hurt 发 playerHurt、进入死亡，倒在溺水处", async () => {
    // gx ≥ 10（世界 x ≥ 20 米）是水；主角在 x = 61，八邻域全是水（深水）
    const r = await rig({ nav: new Grid(gx => (gx >= 10 ? Cell.Water : Cell.Grass)), abilities: SWIM, x: 61, z: 1 });
    try {
        r.p.maxHp = 40;
        r.p.hp = 5;
        r.p.stamina.value = 0;
        r.frames(1);
        const d = r.got.find(g => g.kind === "drowned");
        assert.ok(d);
        assert.equal(d.e.hpLost, 10, "40 × 25% = 10");
        const h = r.got.find(g => g.kind === "playerHurt");
        assert.ok(h, "发 playerHurt");
        assert.equal(h.e.hpAfter, 0);
        assert.equal(r.p.hp, 0);
        assert.equal(r.p.dead, true, "进入死亡");
        assert.equal(r.p.pos.x, 61, "死亡中不回岸");
        assert.deepEqual(r.got.map(g => g.kind).filter(k => k !== "locomotionChanged"), ["drowned", "playerHurt"], "先发 drowned 再扣血");
    } finally { r.done(); }
});

test("溺水没死：扣 25% 生命并回到最后站立的岸边", async () => {
    const r = await rig({ nav: new Grid(gx => (gx >= 10 ? Cell.Water : Cell.Grass)), abilities: SWIM, x: 15, z: 1 });
    try {
        r.frames(1);                        // 在岸上站一帧，记录岸边 x = 15
        r.p.pos.x = 61;
        r.p.stamina.value = 0;
        r.frames(1);
        assert.equal(r.p.hp, 150, "200 − 50");
        assert.equal(r.p.dead, false);
        assert.equal(r.p.pos.x, 15, "回到岸边");
    } finally { r.done(); }
});

test("走下 50 米的坎直接落地：摔伤 (50 − 8) × 3% × 200 = 252 > 200，经 hurt 死亡", async () => {
    const r = await rig({ nav: grass, abilities: 0, ground: (_x, z) => (z < 10 ? 50 : 0), z: 9 });
    try {
        r.input.z = 1;
        r.frames(6);
        assert.equal(r.p.falling, true);
        r.input.z = 0;
        r.frames(200);
        const land = r.got.find(g => g.kind === "glideLanded");
        assert.ok(land);
        near(land.e.fallHeight, 50, 1e-9);
        assert.equal(land.e.damage, 252);
        assert.equal(r.p.dead, true);
        assert.ok(r.got.some(g => g.kind === "playerHurt" && g.e.hpAfter === 0));
    } finally { r.done(); }
});

// ---------------- 第 10 条：攀爬耗尽滑下来、不立刻重爬 ----------------

test("攀爬灵息耗尽：沿坡面往下滑、不再原地循环攀爬；灵息恢复到 30 前推坡不重新攀爬", async () => {
    // z < 0 是草地（地面 0），z ≥ 0 是坡度 1 的山体
    const r = await rig({
        nav: new Grid((_gx, gz) => (gz >= 0 ? Cell.Mountain : Cell.Grass)), abilities: CLIMB,
        ground: (_x, z) => Math.max(0, z), z: 6,
    });
    try {
        r.input.z = 1;
        r.frames(20);
        assert.equal(r.p.locomotion, "climb");
        r.p.stamina.value = 0.1;
        const z0 = r.p.pos.z;
        r.frames(1);                        // 耗尽，开始滑落
        r.frames(30);                       // 0.5 秒
        assert.ok(r.p.pos.z < z0 - 3, `往下滑了：${z0.toFixed(2)} → ${r.p.pos.z.toFixed(2)}`);
        // 一直往坡上推 1.5 秒：滑到坡底站起来（灵息在地上开始恢复，但 1 秒延迟 + 恢复不到 30），不重新攀爬
        r.frames(90);
        const climbs = r.got.filter(g => g.kind === "locomotionChanged" && g.e.state === "climb").length;
        assert.equal(climbs, 1, "只有最初那次进入攀爬");
        assert.equal(r.p.locomotion, "walk");
        assert.ok(r.p.stamina.value < 30);
    } finally { r.done(); }
});

// ---------------- 5.A 第二次复核新问题 1：复活、传送重置移动状态机 ----------------

test("滑翔中死亡后复活：状态回到 walk、离地 0，不浮在空中", async () => {
    const r = await rig({ nav: grass, abilities: GLIDE, ground: LEDGE, z: 9 });
    try {
        r.input.z = 1;
        r.frames(6);                        // 走下 30 米的坎
        r.input.space = true;
        r.frames(1);
        r.input.space = false;
        assert.equal(r.p.locomotion, "glide");
        r.frames(30);
        assert.ok(r.p.airHeight > 20, `还在高空：${r.p.airHeight}`);
        r.p.hurt(r.p.maxHp);                // 被打死
        assert.equal(r.p.dead, true);
        r.p.revive(1, 100);                 // 复活点在坎外的地面上（LEDGE：z > 10 处地面 0）
        assert.equal(r.p.locomotion, "walk");
        assert.equal(r.p.falling, false);
        assert.equal(r.p.airHeight, 0);
        r.frames(60);                       // 复活后 1 秒：还在地上，不继续滑翔
        assert.equal(r.p.locomotion, "walk");
        assert.equal(r.p.airHeight, 0);
    } finally { r.done(); }
});

test("下落中传送到地面：不按原来的落差摔伤", async () => {
    const r = await rig({ nav: grass, abilities: 0, ground: LEDGE, z: 9 });
    try {
        r.input.z = 1;
        r.frames(6);                        // 走下 30 米的坎，没有滑翔能力，自由下落
        assert.equal(r.p.falling, true);
        r.input.z = 0;
        r.p.teleport(1, 100);
        assert.equal(r.p.falling, false);
        assert.equal(r.p.airHeight, 0);
        r.frames(120);
        assert.equal(r.p.hp, r.p.maxHp, "没有摔伤");
        assert.equal(r.got.some(g => g.kind === "glideLanded"), false, "没有着地事件");
    } finally { r.done(); }
});
