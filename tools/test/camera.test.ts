/**
 * 镜头跟随和立即对准的测试（任务 1.10b，计划修订 #68）：被测对象是 src/world/CameraRig.ts。
 * 纯函数 followPoint / followK 直接测；CameraRig 类在构造时才用到 Laya（Vector3、Ray、Vector2），
 * 测试里临时装一个只有这几样的假 Laya 全局，构造完立刻恢复，再配一个假相机（只记录位置），测真实的 update / snap / 震动。
 * 期望值用字面量（计划 §3.4、计划修订 #51）。
 */
import { test, assert, near } from "./run.ts";
import { CameraRig, followK, followPoint, CamPoint } from "../../src/world/CameraRig.ts";
import { groundY } from "../../src/world/WorldGen.ts";

// ───────── 假的 Laya 和相机 ─────────

class V3 {
    constructor(public x = 0, public y = 0, public z = 0) { }
    setValue(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }
}
class V2 {
    constructor(public x = 0, public y = 0) { }
    setValue(x: number, y: number) { this.x = x; this.y = y; }
}
class FakeRay {
    constructor(public origin: V3, public direction: V3) { }
}
/** 假 transform：position 的 getter 返回内部那一份（和 Laya 一样），setter 复制分量 */
class FakeTransform {
    private pos = new V3();
    get position() { return this.pos; }
    set position(v: V3) { this.pos.setValue(v.x, v.y, v.z); }
    lookAt() { }
    /** 震动方向：右 = +X，上 = +Y（真实朝向不影响这里要验证的"偏移不累积"） */
    getRight(out: V3) { out.setValue(1, 0, 0); }
    getUp(out: V3) { out.setValue(0, 1, 0); }
}

function makeRig() {
    const g = globalThis as any;
    const old = g.Laya;
    g.Laya = { Vector3: V3, Vector2: V2, Ray: FakeRay };
    try {
        const camera = { transform: new FakeTransform() };
        const rig = new CameraRig(camera as unknown as Laya.Camera);
        return { rig, tr: camera.transform };
    } finally {
        if (old === undefined) delete g.Laya; else g.Laya = old;
    }
}

/** CameraRig 的默认参数：距离 26 米、yaw 0、pitch = atan2(0.85, 0.75) */
const PITCH0 = Math.atan2(0.85, 0.75);
function expectedFollow(x: number, z: number): CamPoint {
    return followPoint(x, z, 26, 0, PITCH0, groundY, { x: 0, y: 0, z: 0 });
}
function dist3(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// ───────── 纯函数 ─────────

test("followPoint：平地上，水平距离 0.75 倍、高度 0.85 倍镜头距离，yaw 0 时在角色的 +Z 方向", () => {
    const out = { x: 0, y: 0, z: 0 };
    const r = followPoint(10, 20, 26, 0, PITCH0, () => 3, out);
    assert.equal(r, out, "写进传入的 out，不新建对象");
    near(out.x, 10, 1e-9);
    near(out.z, 20 + 19.5, 1e-9);
    near(out.y, 3 + 22.1, 1e-9);
    // yaw = 90°：镜头转到 +X 方向
    followPoint(0, 0, 26, Math.PI / 2, PITCH0, () => 0, out);
    near(out.x, 19.5, 1e-9);
    near(out.z, 0, 1e-9);
});

test("followPoint：视线被山挡住时抬高，保证视线高出地面至少 1.5 米", () => {
    const out = { x: 0, y: 0, z: 0 };
    // 角色在 z = 0，镜头方向（+Z）上 z ≈ 9.75 处有一座 40 米高的墙
    const wall = (_x: number, z: number) => (z > 9 && z < 10.5 ? 40 : 0);
    followPoint(0, 0, 26, 0, PITCH0, wall, out);
    // 采样点 i = 6（t = 0.5，z = 9.75）：视线在这里要 ≥ 41.5，所以镜头高度 ≥ 1 + (41.5 − 1) / 0.5 = 82
    near(out.y, 82, 1e-9);
    near(out.z, 19.5, 1e-9, "只抬高，不改水平位置");
});

test("followK：k = 1 − e^(−8·dt)；dt = 0 时为 0，dt 很大时趋近 1", () => {
    near(followK(1 / 60), 1 - Math.exp(-8 / 60), 1e-12);
    near(followK(0.5), 1 - Math.exp(-4), 1e-12);
    assert.equal(followK(0), 0);
    near(followK(100), 1, 1e-12);
});

// ───────── CameraRig：snap ─────────

test("snap：镜头直接放到新位置的跟随点；之后 update 不会插值回旧位置", () => {
    const { rig, tr } = makeRig();
    rig.update(1 / 60, { x: 0, z: 0 });
    near(dist3(tr.position, expectedFollow(0, 0)), 0, 1e-9, "第一帧直接到位");
    // 不 snap：瞬移 800 米后下一帧只走了 k ≈ 12.5%，离跟随点还很远（这就是要修的扫过空地面）
    rig.update(1 / 60, { x: 800, z: 0 });
    assert.ok(dist3(tr.position, expectedFollow(800, 0)) > 600, "插值时一帧到不了");
    // snap 后正好在跟随点
    rig.snap({ x: 800, z: 0 });
    near(dist3(tr.position, expectedFollow(800, 0)), 0, 1e-9, "snap 直接到位");
    // 之后几帧角色不动：镜头保持在跟随点，不往回走
    for (let i = 0; i < 10; i++) rig.update(1 / 60, { x: 800, z: 0 });
    near(dist3(tr.position, expectedFollow(800, 0)), 0, 1e-9, "snap 后 update 不插值回去");
    // 再 snap 到远处另一点（模拟又一次复活）
    rig.snap({ x: -300, z: 450 });
    near(dist3(tr.position, expectedFollow(-300, 450)), 0, 1e-9);
    rig.update(1 / 60, { x: -300, z: 450 });
    near(dist3(tr.position, expectedFollow(-300, 450)), 0, 1e-9);
});

test("snap 不打断震动：剩余时长不变、偏移保留；之后接着震完，偏移不累积进跟随", () => {
    const { rig, tr } = makeRig();
    rig.update(1 / 60, { x: 0, z: 0 });
    rig.shake(0.3, 0.5);
    for (let i = 0; i < 5; i++) rig.update(1 / 60, { x: 0, z: 0 });
    assert.equal(rig.shaking, true);
    const before = dist3(tr.position, expectedFollow(0, 0));
    assert.ok(before > 1e-4 && before <= 0.3, `震动中有偏移 ${before}`);
    // 震动中 snap 到远处：位置 = 新跟随点 + 同一个偏移（偏移大小不变）
    rig.snap({ x: 600, z: -200 });
    assert.equal(rig.shaking, true, "snap 后仍在震");
    near(dist3(tr.position, expectedFollow(600, -200)), before, 1e-9, "snap 保留当前震动偏移");
    // 接着 update：一直在跟随点附近（偏移 ≤ 0.3 米），震完后正好回到跟随点
    let frames = 0;
    while (rig.shaking && frames < 600) {
        rig.update(1 / 60, { x: 600, z: -200 });
        assert.ok(dist3(tr.position, expectedFollow(600, -200)) <= 0.3 + 1e-9, "震动中偏离不超过强度");
        frames++;
    }
    // 已经震了 5 帧，剩余约 0.5 − 5/60 秒 ≈ 25 帧；snap 本身不消耗震动时间
    assert.ok(frames >= 24 && frames <= 26, `snap 后又震了 ${frames} 帧`);
    rig.update(1 / 60, { x: 600, z: -200 });
    near(dist3(tr.position, expectedFollow(600, -200)), 0, 1e-9, "震完回到跟随点，偏移没有累积");
});

test("snap 用在第一帧之前也正常（还没 update 过）", () => {
    const { rig, tr } = makeRig();
    rig.snap({ x: 50, z: 60 });
    near(dist3(tr.position, expectedFollow(50, 60)), 0, 1e-9);
    rig.update(1 / 60, { x: 50, z: 60 });
    near(dist3(tr.position, expectedFollow(50, 60)), 0, 1e-9);
});
