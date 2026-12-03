/**
 * 镜中客的机制（任务 5.9，设计 09 §5.2"分 3 个镜像，打镜像会反伤；用战斗中掉落的灵符（30 秒灵视）找本体"，
 * 08 §8 栖霞谷听泉潭"只有灵视才能看出哪个是本体"）。数值在 data/Bosses 的 MIRROR_GUEST。
 *
 * - 分身（mirror）：结算时以本体当前位置为圆心、ring 米为半径取 count + 1 个点（起始角度随机），本体随机站到其中一个，
 *   其余放镜像（BossController 用本体的外观建 Monster，注册成箭的目标，自动瞄准也会选它）。镜像 mirrorTime 秒后消失
 * - 打中镜像：主角受 reflectMul 的反伤，这个镜像碎掉；打中本体：镜像全碎（幻术破了）
 * - 镜像也追主角、普通扑咬（biteMul，比本体轻）
 * - 灵符：每次分身时，如果地上没有灵符，在分身的位置掉一张（蓝圈标记）；主角走到 BOSS_TALISMAN_PICKUP 米内捡起，
 *   经 BossEnv.grantSpiritSight 给 30 秒灵视。灵视开着时（BossEnv.spiritSightActive）镜像看不见（模型隐藏），只剩本体
 * - 随机（站位、起始角度）用注入的 rng
 */
import { BOSS_DECOY_MAX, BOSS_TALISMAN_MARKER, BOSS_TALISMAN_PICKUP, BOSS_TALISMAN_SECONDS, BossDef, BossSkillDef } from "../../../data/Bosses";
import type { Vec2 } from "../../../core/Types";
import { BossMechanic, MECH_EPS, MechHost, MechanicBase, ringPoints, vecs } from "./BossMechanic";

/** 灵符用的标记编号（MechHost.marker 的 i） */
const TALISMAN_MARKER = 0;

export class MirrorGuest extends MechanicBase implements BossMechanic {
    /** 第 i 个镜像在场上 */
    readonly alive: boolean[] = [];
    /** 镜像还剩多久消失（秒）；0 = 没有镜像 */
    mirrorLeft = 0;
    /** 地上有灵符 */
    talisman = false;
    readonly talismanAt: Vec2 = { x: 0, z: 0 };
    /** 捡起灵符的次数、镜像反伤次数（测试、DEBUG） */
    pickups = 0;
    reflects = 0;
    /** 最近一次分身时本体站的点的下标（测试） */
    bodySlot = -1;
    /** 最近一次分身的站位（预分配，count + 1 个点） */
    readonly slots: Vec2[];

    private skill: BossSkillDef | null = null;

    constructor(readonly def: BossDef, private readonly rng: () => number) {
        super();
        for (let i = 0; i < BOSS_DECOY_MAX; i++) this.alive.push(false);
        this.slots = vecs(BOSS_DECOY_MAX + 1);
    }

    /** 场上的镜像数 */
    get mirrors(): number { let n = 0; for (const a of this.alive) if (a) n++; return n; }

    update(dt: number, h: MechHost): void {
        if (this.mirrorLeft > 0) {
            this.mirrorLeft -= dt;
            if (this.mirrorLeft <= MECH_EPS) this.clearMirrors(h, true);
        }
        const sight = h.env.spiritSightActive ? h.env.spiritSightActive() : false;
        for (let i = 0; i < this.alive.length; i++) if (this.alive[i]) h.setDecoyVisible(i, !sight);
        if (this.talisman) {
            const p = h.player, t = this.talismanAt;
            const dx = p.x - t.x, dz = p.z - t.z;
            if (dx * dx + dz * dz <= BOSS_TALISMAN_PICKUP * BOSS_TALISMAN_PICKUP) {
                this.talisman = false;
                this.pickups++;
                h.hideMarker(TALISMAN_MARKER);
                if (h.env.grantSpiritSight) h.env.grantSpiritSight(BOSS_TALISMAN_SECONDS);
            } else {
                h.marker(TALISMAN_MARKER, t.x, t.z, BOSS_TALISMAN_MARKER);
            }
        }
        h.brain.mirrors = this.mirrors;
    }

    resolveSkill(s: BossSkillDef, h: MechHost): void {
        const b = h.body;
        if (s.kind !== "mirror" || !b) return;
        this.clearMirrors(h, false);
        const n = Math.min(s.count ?? 0, BOSS_DECOY_MAX);
        const cx = b.pos.x, cz = b.pos.z;
        // 灵符掉在分身的位置（地上已经有一张时不再掉）
        if (!this.talisman) {
            this.talisman = true;
            this.talismanAt.x = cx; this.talismanAt.z = cz;
        }
        const total = ringPoints(cx, cz, s.ring ?? 0, n + 1, this.rng() * Math.PI * 2, this.slots);
        this.bodySlot = Math.min(total - 1, Math.floor(this.rng() * total));
        let k = 0;
        for (let i = 0; i < total; i++) {
            const pt = this.slots[i];
            if (i === this.bodySlot) { b.place(pt.x, pt.z, true); continue; }
            if (k < n && h.spawnDecoy(k, pt.x, pt.z)) this.alive[k] = true;
            k++;
        }
        this.skill = s;
        this.mirrorLeft = this.mirrors > 0 ? s.mirrorTime ?? 0 : 0;
        h.brain.mirrors = this.mirrors;
    }

    onBodyHit(_dealt: number, h: MechHost): void {
        if (this.mirrors > 0) this.clearMirrors(h, true);
    }

    onDecoyHit(i: number, h: MechHost): void {
        if (!this.alive[i] || !this.skill) return;
        const at = h.decoyPos(i);
        this.reflects++;
        h.hitPlayer(this.skill.reflectMul ?? 0, at ?? h.lair);
        this.alive[i] = false;
        h.removeDecoy(i, true);
        if (this.mirrors === 0) this.mirrorLeft = 0;
        h.brain.mirrors = this.mirrors;
    }

    onDecoyBite(i: number, h: MechHost): void {
        if (!this.alive[i] || !this.skill) return;
        const at = h.decoyPos(i);
        h.hitPlayer(this.skill.biteMul ?? 0, at ?? h.lair);
    }

    reset(h: MechHost): void {
        this.clearMirrors(h, false);
        this.talisman = false;
        h.hideMarker(TALISMAN_MARKER);
        this.skill = null;
        this.bodySlot = -1;
    }

    describe(): string {
        return `镜像 ${this.mirrors}` + (this.talisman ? " 灵符在地上" : "");
    }

    private clearMirrors(h: MechHost, shatter: boolean) {
        for (let i = 0; i < this.alive.length; i++) {
            if (!this.alive[i]) continue;
            this.alive[i] = false;
            h.removeDecoy(i, shatter);
        }
        this.mirrorLeft = 0;
        h.brain.mirrors = 0;
    }
}
