/**
 * 主角：卡通弓手。射箭动作的时间轴、血量和回血（由 0.2 从 world/Actors.ts 拆出）。
 */
import { events } from "../../core/GameEvents";
import { ArcherModel, DRAW_MAX } from "../../world/Archer";
import { Mover } from "../../world/Mover";
import { NavGrid } from "../../world/NavGrid";
import { Vec2 } from "../../world/PathFinder";
import { groundY } from "../../world/WorldGen";

/** 一次射箭动作的时间轴（秒）：举弓 → 拉满 → ATTACK_FIRE 时松手 → 收弓，ATTACK_TIME 后可以射下一箭 */
const ATTACK_RAISE = 0.12;
const ATTACK_FIRE = 0.28;
const ATTACK_HOLD = 0.42;
const ATTACK_TIME = 0.6;

/** 主角的血量；被石头砸中扣 1 点，最少剩 1 点（打不死） */
const PLAYER_HP = 10;
/** 多久没挨打开始回血（秒），之后每秒回多少 */
const REGEN_DELAY = 3;
const REGEN_RATE = 1;
/** 主角移动速度（米/秒）。原来是 7，验证区域地貌时临时加快一倍，验证完改回 7 */
const PLAYER_SPEED = 14;

/** 主角：卡通弓手 */
export class Player extends Mover {
    readonly maxHp = PLAYER_HP;
    hp = PLAYER_HP;
    private sinceHurt = 0;
    private model: ArcherModel;
    /** 射箭动作进行到第几秒；< 0 = 没在射箭 */
    private atkT = -1;
    private lastX: number;
    private lastZ: number;

    constructor(scene: Laya.Scene3D, pos: Vec2, nav: NavGrid) {
        const model = new ArcherModel();
        scene.addChild(model.root);
        super(model.root, pos, PLAYER_SPEED, nav);
        this.model = model;
        this.lastX = pos.x;
        this.lastZ = pos.z;
    }

    /** 现在能不能开始射下一箭 */
    get canAttack() { return this.atkT < 0; }

    /** 正在拉弓（箭还没射出去）：这段时间站在原地不能移动 */
    get drawing() { return this.atkT >= 0 && this.atkT < ATTACK_FIRE; }

    /** 被砸中：扣血但不会死。每次调用都 emit playerHurt（血已经是 1 时 dmg 为 0，闪红照常） */
    hurt(damage: number) {
        const before = this.hp;
        this.hp = Math.max(1, this.hp - damage);
        this.sinceHurt = 0;
        events.emit("playerHurt", { dmg: before - this.hp, hpAfter: this.hp });
    }

    /** 身体中心的高度（石头的命中判定用） */
    get centerY() { return groundY(this.pos.x, this.pos.z) + 0.8; }

    startAttack() {
        if (this.atkT < 0) this.atkT = 0;
    }

    /** 每帧更新动作；返回 true = 这一帧松手放箭 */
    animate(dt: number): boolean {
        const moving = Math.abs(this.pos.x - this.lastX) + Math.abs(this.pos.z - this.lastZ) > 1e-4;
        this.lastX = this.pos.x;
        this.lastZ = this.pos.z;

        this.sinceHurt += dt;
        if (this.sinceHurt >= REGEN_DELAY && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + REGEN_RATE * dt);

        let aim = 0, draw = 0, nocked = false, fired = false;
        if (this.atkT >= 0) {
            const before = this.atkT;
            const t = this.atkT = before + dt;
            fired = before < ATTACK_FIRE && t >= ATTACK_FIRE;
            if (t >= ATTACK_TIME) this.atkT = -1;
            else {
                aim = t < ATTACK_RAISE ? t / ATTACK_RAISE
                    : t < ATTACK_HOLD ? 1 : 1 - (t - ATTACK_HOLD) / (ATTACK_TIME - ATTACK_HOLD);
                if (t < ATTACK_FIRE) {
                    nocked = true;
                    const k = Math.max(0, (t - ATTACK_RAISE * 0.5) / (ATTACK_FIRE - ATTACK_RAISE * 0.5));
                    draw = DRAW_MAX * k * (2 - k);   // 先快后慢地拉满
                }
            }
        }
        this.model.pose(dt, moving, aim, draw, nocked);
        return fired;
    }

    /** 箭离弦的世界坐标 */
    muzzle(out: Laya.Vector3) {
        const m = ArcherModel.MUZZLE, c = Math.cos(this.heading), s = Math.sin(this.heading);
        out.setValue(this.pos.x + m[0] * c + m[2] * s, groundY(this.pos.x, this.pos.z) + m[1], this.pos.z - m[0] * s + m[2] * c);
    }
}
