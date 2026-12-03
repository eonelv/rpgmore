/**
 * 雷翼苍鹏的机制（任务 5.9，设计 09 §5.2"空中盘旋，俯冲时可以反击；雷暴时伤害 +50%，站到避雷石旁能把落雷引到它身上"，
 * 08 §9 苍龙岭断云崖）。数值在 data/Bosses 的 THUNDER_ROC 和 ROC_*。
 *
 * 状态：
 * - perch：没开战，落在地上
 * - air：盘旋。离地 ROC_FLY_HEIGHT 米，绕巢穴中心转圈（半径 × ROC_CIRCLE_RING），BossBrain.immune = true（打不着）
 * - dive：俯冲（dive 技能的前摇）。从空中沿直线扑向锁定的位置，高度随前摇进度降到 0；可以打（"俯冲时可以反击"）
 * - ground：落地 groundTime 秒（俯冲结算后）或 stones.stun 秒（被引雷打中），可以打、不动；时间到了飞回空中
 * 落雷（lightning）：主角位置画圈，雷暴天 stormCount 个（其余按 scatter 散在周围，起始角度随机）。结算时主角站在任一避雷石
 * stones.radius 米内：打向主角的那一道改打它（扣最大生命 × dmgFrac，落地 stun 秒），主角不受这一道；否则主角在任一圈里受伤。
 * 雷暴天 BossBrain.atkMulExt = BOSS_STORM_ATK_MUL（所有攻击 ×1.5）。避雷石在战斗中显示蓝色标记
 */
import { BOSS_STORM_ATK_MUL, BossDef, BossSkillDef, ROC_CIRCLE_RING, ROC_CIRCLE_SPEED, ROC_CLIMB_SPEED, ROC_FLY_HEIGHT, lairStones } from "../../../data/Bosses";
import type { Vec2 } from "../../../core/Types";
import { BossMechanic, MECH_EPS, MechHost, MechanicBase, inAnyCircle, maxCount, vecs } from "./BossMechanic";

export type RocMode = "perch" | "air" | "dive" | "ground";

export class ThunderRoc extends MechanicBase implements BossMechanic {
    mode: RocMode = "perch";
    /** 现在离地多高（米） */
    height = 0;
    /** 落地还剩多久（秒） */
    groundLeft = 0;
    /** 盘旋的角度（弧度） */
    angle = 0;
    /** 引雷成功的次数（测试、DEBUG） */
    rodHits = 0;
    /** 避雷石位置（预分配） */
    readonly stones: Vec2[];
    stoneCount = 0;
    /** 落雷的圈心（预分配） */
    readonly bolts: Vec2[];
    boltCount = 0;
    /** 俯冲锁定的落点 */
    readonly diveAt: Vec2 = { x: 0, z: 0 };

    private readonly diveFrom: Vec2 = { x: 0, z: 0 };
    private diveH = 0;
    private diveSkill: BossSkillDef | null = null;

    constructor(readonly def: BossDef, private readonly rng: () => number) {
        super();
        this.stones = vecs(def.stones ? def.stones.count : 0);
        this.bolts = vecs(Math.max(maxCount(def.skills, "lightning"), maxCount(def.skills, "lightning", "stormCount")));
    }

    onSpawn(h: MechHost): void {
        this.stoneCount = lairStones(this.def, h.lair, this.stones);
        this.mode = "perch";
        this.height = 0;
        if (h.body) h.body.setAir(0);
    }

    /** 主角站在第几块避雷石旁；都不在返回 -1 */
    stoneNear(px: number, pz: number): number {
        const st = this.def.stones;
        if (!st) return -1;
        for (let i = 0; i < this.stoneCount; i++) {
            const dx = px - this.stones[i].x, dz = pz - this.stones[i].z;
            if (dx * dx + dz * dz <= st.radius * st.radius) return i;
        }
        return -1;
    }

    update(dt: number, h: MechHost): void {
        const b = h.body, L = h.lair, br = h.brain;
        br.atkMulExt = h.env.isStorm && h.env.isStorm() ? BOSS_STORM_ATK_MUL : 1;
        const st = this.def.stones;
        if (st) for (let i = 0; i < this.stoneCount; i++) h.marker(i, this.stones[i].x, this.stones[i].z, st.radius);
        if (this.mode === "perch") {
            this.mode = "air";
            if (b) this.angle = Math.atan2(b.pos.z - L.z, b.pos.x - L.x);
        }
        if (this.mode === "dive" && (br.skill === null || br.skill !== this.diveSkill)) this.mode = "air";   // 阶段切换取消了俯冲
        switch (this.mode) {
            case "air": {
                this.height = Math.min(ROC_FLY_HEIGHT, this.height + ROC_CLIMB_SPEED * dt);
                this.angle += ROC_CIRCLE_SPEED * dt;
                const r = L.radius * ROC_CIRCLE_RING;
                if (b) b.place(L.x + Math.cos(this.angle) * r, L.z + Math.sin(this.angle) * r, false);
                break;
            }
            case "dive": {
                const k = br.skillProgress;
                if (b) b.place(this.diveFrom.x + (this.diveAt.x - this.diveFrom.x) * k, this.diveFrom.z + (this.diveAt.z - this.diveFrom.z) * k, false);
                this.height = this.diveH * (1 - k);
                break;
            }
            case "ground":
                this.height = 0;
                this.groundLeft -= dt;
                if (this.groundLeft <= MECH_EPS) {
                    this.groundLeft = 0;
                    this.mode = "air";
                    if (b) this.angle = Math.atan2(b.pos.z - L.z, b.pos.x - L.x);
                }
                break;
        }
        br.immune = this.mode === "air";
        br.airborne = this.mode === "air";
        br.diving = this.mode === "dive";
        if (b) { b.hold(); b.setAir(this.height); }
    }

    startSkill(s: BossSkillDef, h: MechHost): void {
        const p = h.player, b = h.body;
        if (s.kind === "dive") {
            this.mode = "dive";
            this.diveSkill = s;
            this.diveAt.x = p.x; this.diveAt.z = p.z;
            this.diveFrom.x = b ? b.pos.x : h.lair.x; this.diveFrom.z = b ? b.pos.z : h.lair.z;
            this.diveH = this.height;
            h.brain.immune = false;
            h.brain.airborne = false;
            h.brain.diving = true;
            h.skillTele(p.x, p.z, s.radius);
        } else if (s.kind === "lightning") {
            const storm = h.env.isStorm ? h.env.isStorm() : false;
            const n = Math.min(this.bolts.length, (storm ? s.stormCount : s.count) ?? 0);
            if (n <= 0) { this.boltCount = 0; return; }
            this.bolts[0].x = p.x; this.bolts[0].z = p.z;
            // 其余落雷散在主角周围（起始角度随机）
            const extra = n - 1, r = s.scatter ?? 0;
            const a0 = this.rng() * Math.PI * 2;
            for (let k = 0; k < extra; k++) {
                const a = a0 + Math.PI * 2 * k / extra;
                this.bolts[k + 1].x = p.x + Math.cos(a) * r;
                this.bolts[k + 1].z = p.z + Math.sin(a) * r;
            }
            this.boltCount = n;
            for (let i = 0; i < n; i++) h.skillTele(this.bolts[i].x, this.bolts[i].z, s.radius);
        }
    }

    resolveSkill(s: BossSkillDef, h: MechHost): void {
        const p = h.player, b = h.body;
        if (s.kind === "dive") {
            const dx = p.x - this.diveAt.x, dz = p.z - this.diveAt.z;
            if (dx * dx + dz * dz <= s.radius * s.radius) h.hitPlayer(s.skillMul, this.diveAt);
            if (b) b.place(this.diveAt.x, this.diveAt.z, true);
            this.land(s.groundTime ?? 0, h);
            this.diveSkill = null;
        } else if (s.kind === "lightning") {
            const n = this.boltCount;
            this.boltCount = 0;
            if (n <= 0) return;
            const st = this.def.stones;
            if (st && this.stoneNear(p.x, p.z) >= 0) {
                // 引雷：打向主角的那一道（第 0 道）改打首领；散在周围的照常判定
                this.rodHits++;
                this.land(Math.max(this.groundLeft, st.stun), h);
                if (b) b.place(b.pos.x, b.pos.z, true);
                h.hurtBody(h.brain.maxHp * st.dmgFrac);
                if (inAnyCircle(p.x, p.z, this.bolts, n, s.radius, 1)) h.hitPlayer(s.skillMul, p);
                return;
            }
            if (inAnyCircle(p.x, p.z, this.bolts, n, s.radius)) h.hitPlayer(s.skillMul, p);
        }
    }

    reset(h: MechHost): void {
        for (let i = 0; i < this.stoneCount; i++) h.hideMarker(i);
        this.mode = "perch";
        this.height = 0;
        this.groundLeft = 0;
        this.boltCount = 0;
        this.diveSkill = null;
        h.brain.immune = false;
        h.brain.atkMulExt = 1;
        h.brain.airborne = false;
        h.brain.diving = false;
        if (h.body) h.body.setAir(0);
    }

    describe(): string {
        return `${this.mode} 高 ${this.height.toFixed(1)}m 引雷 ${this.rodHits}`;
    }

    /** 落地 sec 秒（可以打） */
    private land(sec: number, h: MechHost) {
        this.mode = "ground";
        this.groundLeft = sec;
        this.height = 0;
        h.brain.immune = false;
        h.brain.airborne = false;
        h.brain.diving = false;
        if (h.body) h.body.setAir(0);
    }
}

