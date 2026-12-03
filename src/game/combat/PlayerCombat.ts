/**
 * 主角射箭：按攻击键时停下、锁定射程内最近的怪物、转身拉弓；拉满松手时再瞄一次并放箭。
 * 由 0.3 从 Main.ts 拆出（attack、faceTarget、releaseArrow、atkTarget、muzzle、ATTACK_RANGE），逻辑和数值不变。
 *
 * 1.2 加入：
 * - 蓄力（beginCharge / releaseCharge）：松手时按蓄力时间算 ShotInfo（game/actors/Charge），通过 arrows.fire(..., shot) 传给 1.5
 * - 普攻也传 ShotInfo `{ charge: 0, perfect: false, pierce: 0, skillMul: 1 }`，另带 crit（极限闪避后的下一箭必暴击）
 * - 翻滚（dodge）：转给 Player.requestDodge；开始翻滚时取消寻路
 * - 极限闪避：请求子弹时间（time.slowMo，数值来自 data/Feedback），大招能量 +15
 * - 大招能量（energy）：只累计
 * - 音效 / 事件的调用点：onBowDraw、onArrowFired、onChargeFull、onPerfectDodge 回调字段，由组装根接到 GameEvents / 音频
 *
 * 3.4 加入元素箭（设计 04 §2.1）：
 * - element：当前元素；cycleElement()（Q 键）按 无 → 风 → 火 → 无 切换，跳过未解锁的，没有冷却
 * - unlocked：已解锁元素的注入点（只读集合）。默认风、火全部解锁（方便测试和验收），
 *   由组装根在接线时改成按存档（首领首杀，任务 3.6）给出；集合变了以后调用 cycleElement 会自动跳过，
 *   当前元素被收回时 refreshElement() 退回无元素
 * - 放箭时 shotElement() 把元素和叠层数写进 shot（满蓄 3 层、其余 1 层）
 *
 * 3.5 加入技能栏（设计 04 §3.1、§3.2）：skills（同目录的 SkillSystem）由这里创建，主角、箭、怪物、当前元素直接用这里的。
 * - castSkill(slot)：技能键（1 2 3 / 手机技1~技3）。能放时先取消蓄力和普攻（技能瞬发），再交给 skills.cast
 * - level、cdr：等级和冷却缩减的注入点（现读），组装根接到 Progression.level 和 Stats.cdr
 * - update(dt) 里推进技能冷却（gdt）
 *
 * 5.6a（技能 12 个）只改技能入口：
 * - 普攻、蓄力的自动瞄准距离乘 skills.rangeMul（鹰眼射程 +50%；没有增益时是 1，和原来一样）
 * - 放箭后调 skills.mimic(shot)：影分身在场时分身跟着射一支 50% 的箭（没有分身时什么都不做）
 */
// 自动瞄准距离 ATTACK_RANGE 是玩法数值，0.4 移到 data/Player.ts
import { MOUNT_ATTACK_MUL } from "../../data/Mounts";
import { registerReadout } from "../../core/Debug";
import { ATTACK_RANGE } from "../../data/Player";
import { SLOW_MO_SCALE, SLOW_MO_TIME } from "../../data/Feedback";
import { DEFAULT_UNLOCKED_ELEMENTS, NO_ELEMENT, elementDef, elementUsable, nextElement } from "../../data/Elements";
import type { PlayerShot } from "../actors/Charge";
import { shotElement } from "../actors/Charge";
import { Monster } from "../actors/Monster";
import { MonsterManager } from "../actors/MonsterManager";
import { Player } from "../actors/Player";
import { PlayerNavigator } from "../actors/PlayerNavigator";
import { ArrowManager } from "../../world/Projectiles";
import { groundY } from "../../world/WorldGen";
import { CastBlock, SkillSystem } from "./Skills";
import { UltimateEnergy } from "./UltimateEnergy";

/** 子弹时间的请求接口（core/TimeScale 满足它） */
export interface SlowMoSink {
    slowMo(scale: number, sec: number): void;
}

export class PlayerCombat {
    /** 开始拉弓时调用（在取消路径之前）。原来 attack 会清空砍树目标，由组装根接到 ChopController.cancel */
    onAttack: () => void = () => { };
    /** 开始拉弓（普攻或蓄力）时调用：拉弓音效 bowDraw */
    onBowDraw: () => void = () => { };
    /**
     * 放箭时调用：放箭音效 arrowRelease；shot.perfect 时完美射击音效 perfectShot。
     * 建议组装根在这里 emit `arrowFired { charge: shot.charge, perfect: shot.perfect }`（实现计划 §2.3）。
     * shot 是复用的对象，回调里不要保存它
     */
    onArrowFired: (shot: Readonly<PlayerShot>) => void = () => { };
    /** 满蓄的一瞬间调用（每次蓄力一次）：满蓄音效 chargeFull；建议组装根 emit `chargeFull {}` */
    onChargeFull: () => void = () => { };
    /** 极限闪避成功时调用（子弹时间和能量已经在这里处理了，回调只做表现：音效、提示） */
    onPerfectDodge: () => void = () => { };
    /** 子弹时间：组装根设为 TimeScale（`combat.time = timeScale`）。为 null 时极限闪避不减速，其余照常 */
    time: SlowMoSink | null = null;
    /** 大招能量（设计 01 §9，阶段 1 只累计） */
    readonly energy = new UltimateEnergy();
    /**
     * 已解锁的元素（3.4 的注入点）。默认风、火全部解锁；规划者接线时改成按存档（首领首杀）给出。
     * 换了集合后调用 refreshElement()，当前元素不再可用时退回无元素
     */
    unlocked: ReadonlySet<string> = DEFAULT_UNLOCKED_ELEMENTS;
    /** 切换元素时调用（HUD 图标、音效、提示用）。id 是新元素 */
    onElementChanged: (id: string) => void = () => { };
    /** 主角等级（3.5 技能槽开放用，现读）。组装根设成 () => progression.level；默认 1 级 */
    level: () => number = () => 1;
    /** 冷却缩减（比例，3.5，现读）。组装根设成 () => 当前属性.cdr；默认 0 */
    cdr: () => number = () => 0;
    /**
     * 骑乘中（4.7，设计 06 §4，现读）：普攻伤害 × MOUNT_ATTACK_MUL（0.7），不能蓄力（蓄力键按普攻处理）、不能放技能、不能翻滚。
     * 组装根设成 () => mount.riding；默认不骑
     */
    riding: () => boolean = () => false;
    /** 技能栏（3.5）：HUD 读它（ui/HudData 的 SkillBarView）；回调 onCast、onArrowFired 由组装根接 */
    readonly skills: SkillSystem;
    /** 当前元素（"none" = 无元素），用 cycleElement 切换 */
    get element(): string { return this._element; }
    private _element: string = NO_ELEMENT;

    /** 这一箭锁定的怪物（按下攻击键时选好，松手时再瞄一次） */
    private atkTarget: Monster | null = null;
    private muzzle = new Laya.Vector3();
    /** 复用的射击参数（fire 只复制字段，不保存这个对象） */
    private shot: PlayerShot = {
        charge: 0, perfect: false, pierce: 0, skillMul: 1, crit: false, heavy: false, charged: false, element: NO_ELEMENT, elementStacks: 1,
    };
    private unregisterReadout: () => void;

    constructor(private player: Player, private monsters: MonsterManager, private arrows: ArrowManager,
        private navigator: PlayerNavigator) {
        player.onChargeFull = () => this.onChargeFull();
        player.onDodgeStart = () => {
            if (player.path.length || player.pending || player.finalTarget) this.navigator.cancel();
        };
        player.onPerfectDodge = () => {
            if (this.time) this.time.slowMo(SLOW_MO_SCALE, SLOW_MO_TIME);
            this.energy.perfectDodge();
            this.onPerfectDodge();
        };
        this.skills = new SkillSystem({
            actor: player, arrows, targets: monsters, element: this,
            level: () => this.level(), cdr: () => this.cdr(),
        });
        // DEBUG 读数：灵息、大招能量、蓄力、无敌、即将命中的攻击数、下一箭必暴击
        this.unregisterReadout = registerReadout("主角动作", () => {
            const st = player.stamina;
            return `灵息 ${Math.round(st.value)}/${st.max} 能量 ${Math.round(this.energy.value)}/${this.energy.max}`
                + ` 蓄力 ${player.chargeTime.toFixed(2)}s${player.invulnerable ? " 无敌" : ""}`
                + ` 来袭 ${player.incomingCount}${player.nextShotCrit ? " 下一箭必暴" : ""}`
                + ` 元素 ${elementDef(this._element)?.name ?? this._element}`;
        });
    }

    /** 正在蓄力 */
    get charging() { return this.player.charging; }

    /** 攻击键：停下脚步，转向射程内最近的怪物（没有就朝面前）开始拉弓。返回是否开始了（正在射箭、蓄力、翻滚时不能） */
    attack(): boolean {
        if (!this.prepare()) return false;
        this.player.startAttack();
        this.onBowDraw();
        return true;
    }

    /** 蓄力键按下（K / 手机攻击键）：和 attack 一样停下、选目标、转身，然后开始蓄力。返回是否开始了 */
    beginCharge(): boolean {
        if (this.riding()) return this.attack();   // 骑乘中不能蓄力：按普攻
        if (!this.prepare()) return false;
        this.player.startCharge();
        this.onBowDraw();
        return true;
    }

    /** 蓄力键松开：不足 0.3 秒按普攻射出，否则按蓄力时间射出（Player.releaseCharge） */
    releaseCharge() {
        const p = this.player;
        if (!p.charging) return;
        // 蓄力期间目标可能死了或走远了：重新选一次（普攻不重选，和原来一样）
        if (!this.atkTarget || this.atkTarget.dead) this.atkTarget = this.monsters.nearest(p.pos, this.aimRange());
        p.releaseCharge();
    }

    /** 取消蓄力和普攻，不放箭（打开面板时，2.7b） */
    cancelCharge() {
        this.player.cancelCharge();
    }

    /** 元素键（Q）：切到下一个已解锁的元素（无 → 风 → 火 → 无），没有冷却。返回新元素 */
    cycleElement(): string {
        const next = nextElement(this._element, this.unlocked);
        if (next !== this._element) {
            this._element = next;
            this.onElementChanged(next);
        }
        return next;
    }

    /** 解锁集合换了以后调用：当前元素不再可用时退回无元素 */
    refreshElement() {
        if (elementUsable(this._element, this.unlocked)) return;
        this._element = NO_ELEMENT;
        this.onElementChanged(NO_ELEMENT);
    }

    /**
     * 技能键（3.5）：slot 从 0 开始（1 键 = 0）。不能放时什么都不做，返回原因（没开放、空槽、没解锁、冷却中、翻滚中、倒地）。
     * 能放时先取消蓄力和普攻（不放箭）、调 onAttack（取消砍树），再释放
     */
    castSkill(slot: number): CastBlock {
        if (this.riding()) return "busy";   // 骑乘中不能放技能（4.7）
        const r = this.skills.check(slot);
        if (r !== "ok") return r;
        this.onAttack();
        this.player.cancelCharge();
        this.atkTarget = null;
        return this.skills.cast(slot);
    }

    /** 翻滚键：有移动输入时按移动方向，否则朝面向（规则见 Player.requestDodge） */
    dodge() {
        if (this.riding()) return;   // 骑乘中不能翻滚（4.7）
        // 5.1：空格在滑翔、坠落、攀爬中是展开/收伞/蹬墙，已由状态机处理，这里不再翻滚
        const s = this.player.locomotion;
        if (s === "glide" || s === "climb" || this.player.falling) return;
        this.player.requestDodge();
    }

    /** 每帧推进主角的动作；这一帧松手时放箭。蓄力时一直面向目标（可以边慢走边瞄） */
    update(dt: number) {
        this.skills.update(dt);
        if (this.player.charging) this.faceTarget();
        if (this.player.animate(dt)) this.releaseArrow();
    }

    destroy() {
        this.skills.destroy();
        this.energy.destroy();
        this.unregisterReadout();
    }

    /** 普攻和蓄力共用的开头：能射才继续；停下脚步、选目标、转身 */
    private prepare(): boolean {
        const p = this.player;
        if (!p.canAttack) return false;
        this.onAttack();
        if (p.path.length || p.pending || p.finalTarget) this.navigator.cancel();
        this.atkTarget = this.monsters.nearest(p.pos, this.aimRange());
        this.faceTarget();
        return true;
    }

    private faceTarget() {
        const p = this.player, t = this.atkTarget;
        if (!t || t.dead) return;
        p.heading = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
        p.syncNode();
    }

    /** 拉满松手：从弓的位置射出一支箭（带上这一箭的射击参数） */
    private releaseArrow() {
        const p = this.player;
        this.faceTarget();
        p.muzzle(this.muzzle);
        const shot = shotElement(this._element, p.fillShot(this.shot));
        if (this.riding()) shot.skillMul *= MOUNT_ATTACK_MUL;
        const t = this.atkTarget && !this.atkTarget.dead ? this.atkTarget : null;
        if (t) this.arrows.fire(this.muzzle, t.pos.x, t.centerY, t.pos.z, t, shot);
        else {
            // 没有目标：朝面前 20 米处齐胸高的位置射（上下坡时箭跟着地势走）
            const tx = p.pos.x + Math.sin(p.heading) * 20, tz = p.pos.z + Math.cos(p.heading) * 20;
            this.arrows.fire(this.muzzle, tx, groundY(tx, tz) + 1, tz, null, shot);
        }
        this.atkTarget = null;
        this.onArrowFired(shot);
        // 5.6a 影分身。tools/test/mount.test.ts 用只有 check/cast 的假 skills 测这里，所以按"可能没有"调用
        const sk = this.skills as Partial<SkillSystem>;
        if (sk.mimic) sk.mimic.call(this.skills, shot);
    }

    /** 自动瞄准距离：ATTACK_RANGE × 鹰眼的射程倍数（5.6a；没有增益或假 skills 时 = ATTACK_RANGE） */
    private aimRange(): number {
        const mul = (this.skills as Partial<SkillSystem>).rangeMul;
        return ATTACK_RANGE * (mul && mul > 0 ? mul : 1);
    }
}
