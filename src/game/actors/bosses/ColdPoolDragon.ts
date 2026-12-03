/**
 * 寒潭蛟的机制（任务 5.9，设计 09 §5.2"在水里游动时无敌，只有探头喷冰息时能打；会把湖面冻住再打碎（站在冰上会落水）"，
 * 08 §6 明月湖湖心岛）。数值在 data/Bosses 的 COLD_POOL_DRAGON。
 *
 * - 开战后潜进水里：BossBrain.immune = true（伤害一律忽略）、模型隐藏，Monster 照常追着主角游（本体带游泳能力）
 * - 冰息（breath）：前摇开始时探头（可以打），从本体朝主角画一串圈；结算时主角在任一圈里受伤，之后在水面上停 exposeTime 秒再潜下去
 * - 冻湖（freezeLake）：结算时经 BossEnv.freezeLake 把巢穴里的水冻成冰；冻着的 holdTime 秒里本体被冰封在水面上（可以打、不动）；
 *   时间到了画整圈预警 1 秒（BOSS_TELEGRAPH_TIME）后打碎：站在冰上的（BossEnv.playerOnIce）受 shatterMul，冰面经 shatterLake 变回水
 * - 冰面还在、正在打碎时不再冻湖
 */
import { ABILITY_BITS } from "../../../data/Abilities";
import { BOSS_TELEGRAPH_TIME, BossDef, BossSkillDef } from "../../../data/Bosses";
import type { Vec2 } from "../../../core/Types";
import { BossMechanic, MECH_EPS, MechHost, MechanicBase, TeleHandle, dirTo, inAnyCircle, lineCircles, maxCount, vecs } from "./BossMechanic";

export class ColdPoolDragon extends MechanicBase implements BossMechanic {
    /** 潜在水里（无敌、看不见） */
    submerged = false;
    /** 喷完冰息后还要在水面上停多久（秒） */
    exposeLeft = 0;
    /** 冰面还要保持多久（秒）；0 = 没冻 */
    frozenLeft = 0;
    /** 打碎冰面的前摇进行了多久（秒）；< 0 = 没在打碎 */
    shatterT = -1;
    /** 打碎冰面时站在冰上被打中的次数（测试、DEBUG） */
    shatterHits = 0;
    /** 冰息的圈心（预分配） */
    readonly breath: Vec2[];
    breathCount = 0;

    private shatterTele: TeleHandle | null = null;
    /** 最近一次冻湖的技能（打碎时读 shatterMul） */
    private freezeSkill: BossSkillDef | null = null;
    private dir: Vec2 = { x: 1, z: 0 };

    constructor(readonly def: BossDef) {
        super();
        this.breath = vecs(maxCount(def.skills, "breath"));
    }

    /** 现在浮在水面上（可以打） */
    get surfaced(): boolean { return !this.submerged; }

    onSpawn(h: MechHost): void {
        const b = h.body;
        if (b) b.addAbilities(ABILITY_BITS.swim);
    }

    update(dt: number, h: MechHost): void {
        if (this.exposeLeft > 0) this.exposeLeft = Math.max(0, this.exposeLeft - dt);
        if (this.frozenLeft > 0) {
            this.frozenLeft -= dt;
            if (this.frozenLeft <= MECH_EPS) { this.frozenLeft = 0; this.startShatter(h); }
        }
        if (this.shatterT >= 0) {
            this.shatterT += dt;
            if (this.shatterTele) this.shatterTele.setProgress(Math.min(1, this.shatterT / BOSS_TELEGRAPH_TIME), dt);
            if (this.shatterT >= BOSS_TELEGRAPH_TIME - MECH_EPS) this.resolveShatter(h);
        }
        const s = h.brain.skill;
        const breathing = s !== null && s.kind === "breath";
        const up = breathing || this.exposeLeft > 0 || this.frozenLeft > 0 || this.shatterT >= 0;
        this.setSubmerged(!up, h);
        if (up && h.body) h.body.hold();
    }

    usable(s: BossSkillDef): boolean {
        if (s.kind === "freezeLake") return this.frozenLeft <= 0 && this.shatterT < 0;
        return true;
    }

    startSkill(s: BossSkillDef, h: MechHost): void {
        const b = h.body;
        if (s.kind === "breath" && b) {
            this.setSubmerged(false, h);
            const p = h.player;
            dirTo(b.pos.x, b.pos.z, p.x, p.z, this.dir);
            const step = s.spacing ?? 0;
            this.breathCount = lineCircles(b.pos.x, b.pos.z, this.dir.x, this.dir.z, step, step, s.count ?? 0, this.breath);
            for (let i = 0; i < this.breathCount; i++) h.skillTele(this.breath[i].x, this.breath[i].z, s.radius);
        } else if (s.kind === "freezeLake") {
            h.skillTele(h.lair.x, h.lair.z, h.lair.radius);
        }
    }

    resolveSkill(s: BossSkillDef, h: MechHost): void {
        const b = h.body;
        if (s.kind === "breath") {
            const p = h.player;
            if (b && inAnyCircle(p.x, p.z, this.breath, this.breathCount, s.radius)) h.hitPlayer(s.skillMul, b.pos);
            this.breathCount = 0;
            this.exposeLeft = s.exposeTime ?? 0;
        } else if (s.kind === "freezeLake") {
            const L = h.lair;
            if (h.env.freezeLake) h.env.freezeLake(L.x, L.z, L.radius);
            this.freezeSkill = s;
            this.frozenLeft = s.holdTime ?? 0;
            if (!(this.frozenLeft > 0)) { this.frozenLeft = 0; this.startShatter(h); }
        }
    }

    reset(h: MechHost): void {
        if (this.frozenLeft > 0 || this.shatterT >= 0) {
            const L = h.lair;
            if (h.env.shatterLake) h.env.shatterLake(L.x, L.z, L.radius);
        }
        if (this.shatterTele) { this.shatterTele.release(); this.shatterTele = null; }
        this.frozenLeft = 0;
        this.shatterT = -1;
        this.exposeLeft = 0;
        this.breathCount = 0;
        this.freezeSkill = null;
        this.setSubmerged(false, h);
    }

    describe(): string {
        return (this.submerged ? "潜水" : "露头") + (this.frozenLeft > 0 ? ` 冰面 ${this.frozenLeft.toFixed(1)}s` : "") +
            (this.shatterT >= 0 ? " 打碎中" : "");
    }

    private setSubmerged(v: boolean, h: MechHost) {
        this.submerged = v;
        h.brain.immune = v;
        if (h.body) h.body.setVisible(!v);
    }

    private startShatter(h: MechHost) {
        const L = h.lair;
        this.shatterT = 0;
        if (this.shatterTele) this.shatterTele.release();
        this.shatterTele = h.tele(L.x, L.z, L.radius);
    }

    private resolveShatter(h: MechHost) {
        const L = h.lair, s = this.freezeSkill;
        const onIce = h.env.playerOnIce ? h.env.playerOnIce() : false;
        if (onIce && s) {
            this.shatterHits++;
            h.hitPlayer(s.shatterMul ?? 0, h.body ? h.body.pos : L);
        }
        if (h.env.shatterLake) h.env.shatterLake(L.x, L.z, L.radius);
        if (this.shatterTele) { this.shatterTele.release(); this.shatterTele = null; }
        this.shatterT = -1;
    }
}
