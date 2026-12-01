/**
 * 风车顶的宝箱（风车机关，设计 08 §4"风车岗风车顶的宝箱：风（转动风车放下吊篮）→ 蓝色饰品"，21 §3 37:00）。
 *
 * 风车立在锁点 changfeng_windmillTop 的中心，吊臂向东伸出 WINDMILL_ARM 米，吊篮挂在吊臂下 WINDMILL_BASKET_HIGH 米高，够不着。
 * - 状态：idle（风车停着，吊篮挂在高处）→ lowering（风车转起来，吊篮 WINDMILL_LOWER_SECONDS 秒降到地面）→ lowered → opened。
 * - 箭靶：idle 时在宿主（MonsterManager.addArrowTarget）注册一个只给箭的目标，自动瞄准不选它，要朝风车射。
 *   风箭射中 → lowering；别的箭射中 → onHint（"要用风箭"，WINDMILL_HINT_INTERVAL 秒节流）。燃烧跳伤、反应伤害（elementStacks = 0）不算。
 * - 打开：canOpen(x, z) 吊篮落地、主角在宝箱 WINDMILL_CHEST_RANGE 米内；open() 调注入的 grant（组装根生成蓝色饰品进背包），
 *   grant 返回 false（背包满）时不打开，下次再来。
 * - 存档（Persistent，saveKey "windmill"）：state，lowering 存成 lowered（放了一半读档直接落地）。读档不调回调。
 *
 * 跨 game 子目录只用结构接口：箭靶宿主是 game/world/Resources 的 ArrowTargetHost 同样的形状。不依赖 Laya，可在 Node 里测试。
 */
import type { Persistent } from "../../core/Save";
import type { Vec2 } from "../../core/Types";
import {
    WINDMILL_ARM, WINDMILL_CHEST_RANGE, WINDMILL_HINT_INTERVAL, WINDMILL_HIT_RADIUS, WINDMILL_HIT_Y, WINDMILL_LOWER_SECONDS,
    WINDMILL_TARGET_ID,
} from "../../data/Explore";
import type { HitInfo } from "../../world/Targets";
import { groundY } from "../../world/WorldGen";

export type WindmillState = "idle" | "lowering" | "lowered" | "opened";

/** 收箭靶的一方（game/actors/MonsterManager 满足） */
export interface WindmillArrowHost {
    addArrowTarget(t: WindmillTarget): void;
    removeArrowTarget(t: WindmillTarget): void;
}

/** 风车的箭靶（结构上满足 MonsterManager 的 ArrowOnlyTarget） */
export class WindmillTarget {
    readonly kind = "windmill";
    readonly id = WINDMILL_TARGET_ID;
    readonly pos: Vec2;
    readonly centerY: number;
    readonly hitRadius = WINDMILL_HIT_RADIUS;
    readonly def = { size: 1 };
    dead = false;
    constructor(x: number, z: number, y: number, private owner: Windmill) {
        this.pos = { x, z };
        this.centerY = y + WINDMILL_HIT_Y;
    }
    onArrowHit(_amount: number, hit?: HitInfo) {
        if (this.dead || (hit && hit.elementStacks === 0)) return;
        this.owner.arrowHit(hit ? hit.element : undefined);
    }
}

export interface WindmillOptions {
    /** 风车中心（锁点中心，世界坐标） */
    x: number;
    z: number;
    /** 箭靶宿主；不给时射不中（测试直接调 arrowHit） */
    arrows?: WindmillArrowHost | null;
    /** 把宝箱里的东西给主角；返回 false = 没给成（背包满），宝箱不打开 */
    grant: () => boolean;
    /** 地面高度（默认 WorldGen.groundY，测试可以换） */
    ground?: (x: number, z: number) => number;
}

export interface WindmillSave {
    v: number;
    state: WindmillState;
}

const FORMAT = 1;
const STATES: readonly WindmillState[] = ["idle", "lowering", "lowered", "opened"];

export class Windmill implements Persistent<WindmillSave> {
    readonly saveKey = "windmill";
    /** 风箭射中、风车开始转（组装根出提示、请求保存） */
    onStart: (() => void) | null = null;
    /** 吊篮落地 */
    onLowered: (() => void) | null = null;
    /** 用别的箭射中了风车（组装根出"要用风箭"） */
    onHint: (() => void) | null = null;
    /** 宝箱打开了（grant 已经成功） */
    onOpened: (() => void) | null = null;

    readonly x: number;
    readonly z: number;
    /** 宝箱（吊篮）落地的位置 */
    readonly chestX: number;
    readonly chestZ: number;
    readonly target: WindmillTarget;

    private _state: WindmillState = "idle";
    private t = 0;
    private sinceHint = Infinity;
    private registered = false;

    constructor(private opts: WindmillOptions) {
        this.x = opts.x;
        this.z = opts.z;
        this.chestX = opts.x + WINDMILL_ARM;
        this.chestZ = opts.z;
        const g = opts.ground ?? groundY;
        this.target = new WindmillTarget(opts.x, opts.z, g(opts.x, opts.z), this);
        this.syncTarget();
    }

    get state(): WindmillState { return this._state; }
    /** 风车在转（风箭射中以后一直转） */
    get spinning(): boolean { return this._state !== "idle"; }
    /** 吊篮放下的进度：0 = 挂在高处，1 = 落地 */
    get lowered01(): number {
        if (this._state === "idle") return 0;
        if (this._state === "lowering") return Math.min(1, this.t / WINDMILL_LOWER_SECONDS);
        return 1;
    }

    /** 箭打中风车：element 是箭的元素 */
    arrowHit(element: string | undefined) {
        if (this._state !== "idle") return;
        if (element !== "wind") {
            if (this.sinceHint >= WINDMILL_HINT_INTERVAL) {
                this.sinceHint = 0;
                if (this.onHint) this.onHint();
            }
            return;
        }
        this._state = "lowering";
        this.t = 0;
        this.syncTarget();
        if (this.onStart) this.onStart();
    }

    /** 每帧调用，dt = 玩法 dt（gdt） */
    update(dt: number) {
        this.sinceHint += dt;
        if (this._state !== "lowering") return;
        this.t += dt;
        if (this.t >= WINDMILL_LOWER_SECONDS) {
            this._state = "lowered";
            if (this.onLowered) this.onLowered();
        }
    }

    /** 主角在 (x, z) 时能不能按交互键打开宝箱 */
    canOpen(x: number, z: number): boolean {
        if (this._state !== "lowered") return false;
        const dx = x - this.chestX, dz = z - this.chestZ;
        return dx * dx + dz * dz <= WINDMILL_CHEST_RANGE * WINDMILL_CHEST_RANGE;
    }

    /** 打开宝箱：grant 成功返回 true；没落地或 grant 失败返回 false（状态不变） */
    open(): boolean {
        if (this._state !== "lowered") return false;
        if (!this.opts.grant()) return false;
        this._state = "opened";
        if (this.onOpened) this.onOpened();
        return true;
    }

    destroy() {
        this.target.dead = true;
        this.syncTarget();
    }

    serialize(): WindmillSave {
        return { v: FORMAT, state: this._state === "lowering" ? "lowered" : this._state };
    }

    /** 读档：坏数据按新存档（idle）；lowering 当 lowered。不调回调 */
    deserialize(data: WindmillSave | undefined): void {
        let s: WindmillState = "idle";
        if (data && typeof data === "object" && data.v === FORMAT && STATES.indexOf(data.state) >= 0) s = data.state;
        this._state = s === "lowering" ? "lowered" : s;
        this.t = 0;
        this.syncTarget();
    }

    /** 只有 idle 时挂箭靶 */
    private syncTarget() {
        const want = this._state === "idle" && !this.target.dead;
        const host = this.opts.arrows;
        if (!host || want === this.registered) return;
        this.registered = want;
        if (want) host.addArrowTarget(this.target);
        else host.removeArrowTarget(this.target);
    }
}
