/**
 * 新手引导（任务 3.10，设计 21；范围见计划修订 #110）。按 data/Tutorial 的提示表在第一次需要时出提示，每条只出一次。
 *
 * 触发来源：
 * - GameEvents：levelUp（升级、5 级技能）、playerDeath（死亡）、itemGained（第一次拿到装备）、bossKilled（首杀狼王 → 回访）、
 *   arrowFired / chargeFull（记下"已经会了"：普攻、蓄力）。
 *   5.16 起还监听 abilityGained（游泳、攀爬、滑翔、灵视、冰箭、雷箭，以及获得能力时的演示横幅）、
 *   reaction（第一次元素反应）、talentChanged（第一次获得天赋点）、runeEquipped（第一次装备符文）。
 *   大招能量满、获得符文没有事件，走注入的查询（ultimateFull、runeCount）。
 * - 组装根注入的查询（结构接口，不 import 别的 game 子目录的类，计划修订 #28）：主角位置、怪物列表、预警圈数量、生命比例、
 *   聚落、风铃石、首领战、锁点和能力。帧 dt 累计到 TUTORIAL_CHECK_INTERVAL（0.25 秒）检查一次，不每帧查。
 * - notify(trigger)：组装根把没有事件的回调转进来（SpotSight.onSeen → "spotSeen"，PlaceDiscovery.onLit → "placeLit"，
 *   BossController.onLair 开战 → "enterLair"；4.11：Home.onBuilt 马厩 → "stableBuilt"，Taming.onTamed → "tamed"）。
 *   收到的触发先记下，下一次检查时处理。宝箱、草药、家园（4.11）用注入的查询 resourceNear、atHome 判断。
 * - action(name)：玩家做了某个操作（组装根把 InputMap 的 bind 转进来；移动由这里按位置自己判断）。
 *   对应的操作提示消失（onAction 回调，组装根转给 ui/kit/Hint.done）；标了 skipIfKnown 的提示，触发前已经做过就不出（照样记为已触发）。
 *
 * 输出全部是回调（组装根接到 ui）：onIntro（开场镜头）、onShow（操作提示 / 重大 / 事件）、onAction、onClear（关掉提示时清屏）、
 * onRevisit（回访指向的锁点）。
 *
 * 存档（Persistent，saveKey "tutorial"）：{ v: 1, done: 已触发的 id（排序）, off: 关闭了操作提示 }。读档后已触发的不再出。
 * 读档规则（"开场"在读档后的第一次 update 里判断，这时全部系统都已读档）：
 * 1. 存档里有 "tutorial"：按记录恢复，不放开场镜头。
 * 2. 没有（新存档，或 3.10 之前的旧存档）：等级 > 1 或已有任务进度（questProgress，见 questsStarted）时算老玩家——
 *    标了 basic 的提示（开场镜头、移动、普攻）和"升级"类里 minLevel ≤ 当前等级的直接记为已触发，不出；其余照常。
 *    否则按全新存档处理：放开场镜头，之后按表触发。
 * 3. 开场镜头放着的时候（introPlaying）不检查，也不计"3 秒没移动"。
 *
 * 关闭操作提示（enabled = false，DEBUG 开关"关闭操作提示"；阶段 3 没有设置面板）：不再出任何提示，也不记为已触发
 * （打开后照常按表出）；关掉时调 onClear 清掉屏幕上的。另一个 DEBUG 按钮"重置引导"：清空已触发记录，重新放开场镜头。
 *
 * 时间：update(dt) 用玩法 dt（面板打开时暂停，"3 秒没移动"不在面板里计）。不依赖 Laya，tools/test/tutorial.test.ts 直接测。
 */
import { registerReadout, registerToggle } from "../../core/Debug";
import { events } from "../../core/GameEvents";
import type { Persistent } from "../../core/Save";
import { Vec2 } from "../../core/Types";
import { ABILITY_BITS, AbilityId } from "../../data/Abilities";
import { REACTIONS } from "../../data/Elements";
import { itemTemplate } from "../../data/Items";
import {
    ABILITY_DEMO_IDS, REVISIT_SPOT_FALLBACK, REVISIT_SPOT_NAMES, TUTORIALS, TUTORIALS_5, TUTORIAL_CHECK_INTERVAL, TUTORIAL_IDLE_SECONDS,
    TUTORIAL_INTRO_SECONDS, TUTORIAL_LOW_HP, TUTORIAL_MOVE_EPS, TUTORIAL_NEAR_RANGE, TUTORIAL_REVISIT_ABILITY, TUTORIAL_REVISIT_BOSS,
    TUTORIAL_WAYSTONE_RANGE, TutorialDef, TutorialLevel, TutorialTrigger, abilityDemoText, reactionText, revisitText,
} from "../../data/Tutorial";
import type { QuestsSave } from "./QuestManager";

// ───────────────────────── 结构接口 ─────────────────────────

/** 一只怪物（game/actors/Monster 满足） */
export interface TutorialMonster {
    readonly kind: string;
    readonly elite: boolean;
    readonly dead: boolean;
    readonly pos: Vec2;
}

/** 一个聚落（world/Towns 的 TownInfo 满足） */
export interface TutorialTown {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
}

/** 一块风铃石（game/explore/Waystones 的 markers 满足） */
export interface TutorialStone {
    readonly x: number;
    readonly z: number;
    readonly active: boolean;
}

/** 锁点（game/world/LockSpots 满足） */
export interface TutorialLockSource {
    readonly spots: readonly { readonly id: string; readonly x: number; readonly z: number }[];
    hasReached(id: string): boolean;
    newlyReachable(before: number, after: number): string[];
}

export interface TutorialOptions {
    /** 主角位置（每次检查读） */
    pos: Vec2;
    /** 手机：用 touch 文字、高亮按钮 */
    touch: boolean;
    /** 主角等级 */
    level: () => number;
    /** 有没有任务进度（读档判断老玩家用；组装根 () => questsStarted(quests.serialize())） */
    questProgress?: () => boolean;
    /** 活着的怪物列表（MonsterManager.monsters，数组引用不变） */
    monsters?: readonly TutorialMonster[];
    /** 场上预警圈的数量（MonsterManager.telegraphCount） */
    telegraphs?: () => number;
    /** 生命比例 0~1 */
    hpFrac?: () => number;
    /** 倒地、死亡中 */
    dead?: () => boolean;
    /** 剩余药瓶（没有药时不出"喝药"） */
    potions?: () => number;
    /** 聚落 */
    towns?: readonly TutorialTown[];
    /** 风铃石 */
    waystones?: readonly TutorialStone[];
    /** 正在打首领（BossController.active !== null） */
    bossFight?: () => boolean;
    /** 锁点和能力（回访用） */
    locks?: TutorialLockSource;
    mask?: () => number;
    /** 交互范围内能按键采的资源（4.11，game/world/Resources.nearestInteractable 的 kind；没有 = null）。nearChest / nearHerb 用 */
    resourceNear?: () => string | null;
    /** 在家园圈里（4.11，Home.atHome；家园没开放时 false）。enterHome 用 */
    atHome?: () => boolean;
    /**
     * 未分配的天赋点（5.16，data/Talents 的 talentPoints(level, realm) 减去已花的点）。
     * talentPoint 用：从 0 变成大于 0 时出一次。不给时不出
     */
    talentPoints?: () => number;
    /**
     * 大招能量满了没有（5.16，Ultimate.full）。ultimateFull 用。
     * 槽没开（10 级前）时组装根应返回 false，否则能量满了也放不出
     */
    ultimateFull?: () => boolean;
    /** 持有的符文数量（5.16，Runes.ownedCount）。runeGained 用：从 0 变大时出一次。不给时不出 */
    runeCount?: () => number;
    /** 开场镜头还在放（CameraRig.introActive）。不给时按 3 秒自己计 */
    introPlaying?: () => boolean;
    /** 不监听 GameEvents（测试直接调 onEvent 系列方法） */
    noEvents?: boolean;
    /** 不注册 DEBUG 开关 */
    noDebug?: boolean;
}

/** 要显示的一条提示（对象复用：回调里立刻读出来） */
export interface TutorialShow {
    id: string;
    level: TutorialLevel;
    text: string;
    /** 手机上高亮的按钮；电脑上总是 null */
    button: string | null;
    /** 做了这个操作后消失 */
    action: string | null;
}

/** 存档内容 */
export interface TutorialSave {
    v: number;
    done: string[];
    off?: boolean;
}

const FORMAT = 1;

/**
 * 实际使用的提示表：3.10 / 4.x 的 TUTORIALS 在前，5.16 的 TUTORIALS_5 在后。
 * 分开存是因为 fishing.test.ts 锁死了 TUTORIALS 的最后一项是 weather，不能把新项追加进去。
 * 顺序 = 同一次检查里多条同时满足时的先后
 */
const ALL: readonly TutorialDef[] = TUTORIALS.concat(TUTORIALS_5);

/** 任务存档里有没有进度（读档判断老玩家用）：有完成的任务，或进行中的任务步骤 > 0 / 计数 > 0。新存档自动接的主线第 1 步不算 */
export function questsStarted(s: Pick<QuestsSave, "active" | "done"> | null | undefined): boolean {
    if (!s) return false;
    if (Array.isArray(s.done) && s.done.length > 0) return true;
    const a = s.active;
    if (!a || typeof a !== "object") return false;
    for (const k of Object.keys(a)) {
        const q = a[k];
        if (q && (q.s > 0 || q.n > 0)) return true;
    }
    return false;
}

// ───────────────────────── 逻辑 ─────────────────────────

export class TutorialManager implements Persistent<TutorialSave> {
    readonly saveKey = "tutorial";
    /** 放开场镜头（组装根：cameraRig.startIntro） */
    onIntro: (() => void) | null = null;
    /** 出一条提示（op → ui/kit/Hint.show，major → MajorBanner.show，event → Toast.event） */
    onShow: ((s: Readonly<TutorialShow>) => void) | null = null;
    /** 玩家做了某个操作（组装根：hint.done(name)） */
    onAction: ((name: string) => void) | null = null;
    /** 关掉提示：清掉屏幕上的操作提示和重大横幅 */
    onClear: (() => void) | null = null;
    /** 回访：首杀狼王后指向的锁点（组装根可以在小地图上闪烁、出任务指引） */
    onRevisit: ((spotId: string, x: number, z: number) => void) | null = null;

    private done = new Set<string>();
    private performed = new Set<string>();
    private pending = new Set<TutorialTrigger>();
    private _enabled = true;
    /** 读档后还没判断"开场"（第一次 update 时判断） */
    private starting = true;
    /** 存档里有没有 "tutorial" 键 */
    private hadSave = false;
    /** DEBUG 重置后：下一次 begin 按全新存档处理，跳过老玩家判断（3.10 复核必须修改项） */
    private forceFresh = false;
    private acc = 0;
    private idleT = 0;
    /** 开场镜头的计时（没注入 introPlaying 时用） */
    private introLeft = 0;
    private startX = 0;
    private startZ = 0;
    private lastX = 0;
    private lastZ = 0;
    private moved = false;
    /** 这次检查时附近的资源种类（resourceNear 的结果） */
    private near: string | null = null;
    /**
     * 5.16 的查询结果，每次检查只读一次（和 near 一样）：未分配的天赋点、大招能量满了没有、持有的符文数量。
     * 天赋点和符文数量记上次的值，只在"从 0 变大"时出提示（读档后本来就有的不出）
     */
    private points = 0;
    private ultFull = false;
    private runes = 0;
    private seenPoints = 0;
    private seenRunes = 0;
    /** 最近一次获得的能力 id、最近一次触发的反应 id（5.16，notify 带过来的，下一次检查时用） */
    private gainedAbility = "";
    private reactionKind = "";
    private show: TutorialShow = { id: "", level: "op", text: "", button: null, action: null };
    private unregister: (() => void)[] = [];

    constructor(private opts: TutorialOptions) {
        if (!opts.noEvents) {
            events.on("levelUp", this, () => this.pending.add("levelUp"));
            events.on("playerDeath", this, () => this.pending.add("death"));
            events.on("itemGained", this, e => this.onItemGained(e.id));
            events.on("bossKilled", this, e => this.onBossKilled(e.bossId, e.first));
            events.on("arrowFired", this, e => this.action(e.charge > 0 ? "charge" : "attack"));
            events.on("chargeFull", this, () => this.action("charge"));
            // 5.16：获得能力、第一次反应、天赋点、装备符文。大招能量满和获得符文没有事件，走注入的查询
            events.on("abilityGained", this, e => this.onAbilityGained(e.ability));
            events.on("reaction", this, e => this.onReaction(e.kind));
            events.on("talentChanged", this, () => this.pending.add("talentPoint"));
            events.on("runeEquipped", this, e => { if (e.runeId) this.notify("runeEquipped"); });
        }
        if (!opts.noDebug) {
            this.unregister.push(registerToggle("关闭操作提示", () => !this._enabled, v => { this.enabled = !v; }));
            this.unregister.push(registerToggle("重置引导", () => false, () => this.reset()));
            this.unregister.push(registerReadout("引导", () => this.describe()));
        }
    }

    destroy() {
        events.offAll(this);
        for (const u of this.unregister) u();
        this.unregister.length = 0;
    }

    /** 提示开着（false = 关闭操作提示） */
    get enabled(): boolean { return this._enabled; }
    set enabled(v: boolean) {
        if (v === this._enabled) return;
        this._enabled = v;
        if (!v) {
            this.pending.clear();
            if (this.onClear) this.onClear();
        }
    }

    /** 这条提示触发过没有 */
    has(id: string): boolean { return this.done.has(id); }

    /** 已触发的条数（DEBUG） */
    get doneCount(): number { return this.done.size; }

    /** 开场镜头还在放 */
    get introPlaying(): boolean {
        return this.opts.introPlaying ? this.opts.introPlaying() : this.introLeft > 0;
    }

    describe(): string {
        return `已触发 ${this.done.size}/${TUTORIALS.length}${this._enabled ? "" : "（已关闭）"}`;
    }

    /** 没有事件的触发（spotSeen、placeLit、enterLair 等）：记下，下一次检查时处理 */
    notify(trigger: TutorialTrigger) {
        if (this._enabled) this.pending.add(trigger);
    }

    /** 玩家做了某个操作（名字同 data/Tutorial 的 action）。对应的操作提示消失 */
    action(name: string) {
        this.performed.add(name);
        if (this.onAction) this.onAction(name);
    }

    /** itemGained 的处理：id 是装备模板时算"拿到装备" */
    onItemGained(id: string) {
        if (itemTemplate(id)) this.notify("gearGained");
    }

    /** bossKilled 的处理：首杀狼王时回访（能力在同一个事件里授予，下一次检查时再算锁点） */
    onBossKilled(bossId: string, first: boolean) {
        if (first && bossId === TUTORIAL_REVISIT_BOSS) this.notify("revisit");
    }

    /**
     * abilityGained 的处理（5.16）：记下能力 id，下一次检查时出对应的操作提示。
     * 阶段 5 的 6 项能力（ABILITY_DEMO_IDS）同时出演示横幅（设计 05 §5.4），横幅不走触发器表，这里直接出
     */
    onAbilityGained(ability: string) {
        this.gainedAbility = ability;
        this.notify("abilityGained");
        if (ABILITY_DEMO_IDS.indexOf(ability) >= 0) this.demo(ability);
    }

    /** reaction 的处理（5.16）：记下反应 id，下一次检查时出"反应名称 + 一句话" */
    onReaction(kind: string) {
        this.reactionKind = kind;
        this.notify("reaction");
    }

    /** DEBUG"重置引导"：清空记录，下一次 update 按全新存档处理（放开场镜头） */
    reset() {
        this.done.clear();
        this.performed.clear();
        this.pending.clear();
        this.starting = true;
        this.hadSave = false;
        this.forceFresh = true;
        this.acc = 0;
        if (this.onClear) this.onClear();
    }

    /** 每帧调用，dt = 玩法 dt（秒） */
    update(dt: number) {
        if (this.starting) this.begin();
        if (!(dt > 0)) return;
        if (this.introLeft > 0) this.introLeft -= dt;
        this.acc += dt;
        if (this.acc < TUTORIAL_CHECK_INTERVAL) return;
        const step = this.acc;
        this.acc = 0;
        this.check(step);
    }

    /** 读档后第一次 update：判断全新 / 老玩家，放开场镜头（规则见文件头） */
    private begin() {
        this.starting = false;
        const p = this.opts.pos;
        this.startX = this.lastX = p.x;
        this.startZ = this.lastZ = p.z;
        this.moved = false;
        this.idleT = 0;
        this.introLeft = 0;
        if (this.hadSave) return;
        const lv = this.opts.level();
        const fresh = this.forceFresh;
        this.forceFresh = false;
        const veteran = !fresh && (lv > 1 || (!!this.opts.questProgress && this.opts.questProgress()));
        if (veteran) {
            for (const d of TUTORIALS) {
                if (d.basic || (d.trigger === "levelUp" && (d.minLevel || 0) <= lv)) this.done.add(d.id);
            }
            return;
        }
        if (!this._enabled) return;
        for (const d of TUTORIALS) if (d.trigger === "newGame" && !this.done.has(d.id)) this.fire(d);
    }

    /** 检查一次（step = 距上次检查的秒数） */
    private check(step: number) {
        if (!this._enabled) { this.pending.clear(); return; }
        if (this.introPlaying) return;
        const o = this.opts, p = o.pos;
        // 移动：离开局位置超过 TUTORIAL_MOVE_EPS 算动过；之后每次检查之间动了就报 "move"
        const mdx = p.x - this.lastX, mdz = p.z - this.lastZ;
        this.lastX = p.x;
        this.lastZ = p.z;
        if (mdx * mdx + mdz * mdz > TUTORIAL_MOVE_EPS * TUTORIAL_MOVE_EPS) this.action("move");
        if (!this.moved) {
            const dx = p.x - this.startX, dz = p.z - this.startZ;
            if (dx * dx + dz * dz > TUTORIAL_MOVE_EPS * TUTORIAL_MOVE_EPS) this.moved = true;
            else this.idleT += step;
        }
        // 附近的资源：每次检查只查一次（宝箱、草药两条共用）
        this.near = o.resourceNear ? o.resourceNear() : null;
        // 5.16 的查询：天赋点、大招能量、符文数量，每次检查各读一次
        this.points = o.talentPoints ? o.talentPoints() : 0;
        this.ultFull = !!o.ultimateFull && o.ultimateFull();
        this.runes = o.runeCount ? o.runeCount() : 0;
        // 怪物：一次遍历算出三种"遇到"
        let wolf = false, boar = false, elite = false;
        if (o.monsters) {
            const r2 = TUTORIAL_NEAR_RANGE * TUTORIAL_NEAR_RANGE;
            for (const m of o.monsters) {
                if (m.dead) continue;
                const dx = m.pos.x - p.x, dz = m.pos.z - p.z;
                if (dx * dx + dz * dz > r2) continue;
                if (m.kind === "wolf") wolf = true;
                else if (m.kind === "boar") boar = true;
                if (m.elite) elite = true;
            }
        }
        for (const d of ALL) {
            if (this.done.has(d.id)) continue;
            if (this.met(d, wolf, boar, elite)) this.fire(d);
        }
        this.pending.clear();
        // 记这次的查询值：天赋点和符文只在"从 0 变大"时出，之后再变不再出
        this.seenPoints = this.points;
        this.seenRunes = this.runes;
    }

    /** d 的触发条件现在满足没有 */
    private met(d: TutorialDef, wolf: boolean, boar: boolean, elite: boolean): boolean {
        const o = this.opts, p = o.pos, pend = this.pending;
        switch (d.trigger) {
            case "newGame": return false;
            case "idle":
                // 开局就动过的算已经会了，不出
                if (this.moved) { this.done.add(d.id); return false; }
                return this.idleT >= TUTORIAL_IDLE_SECONDS;
            case "wolfNear": return wolf;
            case "boarNear": return boar;
            case "eliteNear": return elite;
            case "telegraph": return !!o.telegraphs && o.telegraphs() > 0;
            case "enterTown":
                if (o.towns) for (const t of o.towns) if (Math.hypot(t.x - p.x, t.z - p.z) <= t.radius) return true;
                return false;
            case "nearWaystone":
                if (o.waystones) for (const s of o.waystones) {
                    if (!s.active && Math.hypot(s.x - p.x, s.z - p.z) <= TUTORIAL_WAYSTONE_RANGE) return true;
                }
                return false;
            case "lowHp": {
                if (!o.hpFrac || (o.dead && o.dead())) return false;
                if (o.potions && o.potions() <= 0) return false;
                const f = o.hpFrac();
                return f > 0 && f < TUTORIAL_LOW_HP;
            }
            case "enterLair": return pend.has("enterLair") || (!!o.bossFight && o.bossFight());
            case "levelUp": return pend.has("levelUp") && o.level() >= (d.minLevel || 0);
            case "nearChest": return this.near === "chest";
            case "nearHerb": return this.near === "herb";
            case "enterHome": return !!o.atHome && o.atHome();
            // 5.16：获得能力只出对应那一条（ability 不填的不出，避免以后加能力时误触发）
            case "abilityGained": return pend.has("abilityGained") && !!d.ability && d.ability === this.gainedAbility;
            // 5.16：天赋点、符文数量只在"从 0 变大"时出一次（读档后本来就有的不出）
            case "talentPoint": return this.points > 0 && this.seenPoints <= 0;
            case "ultimateFull": return this.ultFull;
            case "runeGained": return this.runes > 0 && this.seenRunes <= 0;
            default: return pend.has(d.trigger);
        }
    }

    /** 出一条提示并记为已触发 */
    private fire(d: TutorialDef) {
        this.done.add(d.id);
        if (d.level === "intro") {
            this.introLeft = TUTORIAL_INTRO_SECONDS;   // 没注入 introPlaying 时按 3 秒算
            if (this.onIntro) this.onIntro();
            return;
        }
        let text = this.opts.touch ? d.touch : d.pc;
        if (text === null) return;                                         // 手机上没有这个操作
        if (d.skipIfKnown && d.action && this.performed.has(d.action)) return;   // 已经会了
        if (d.trigger === "revisit" && d.level === "major") {
            const t = this.revisit();
            if (!t) return;
            text = t;
        }
        // 5.16：第一次反应的文字按反应 id 取（名字来自 data/Elements 的反应表，一句话来自 REACTION_HINTS）。
        // 事件只带 kind，按 id 查表；表里没有的反应用提示自己的兜底文字
        if (d.trigger === "reaction") {
            let name = "";
            for (const r of REACTIONS) if (r.id === this.reactionKind) { name = r.name; break; }
            const t = name ? reactionText(this.reactionKind, name) : null;
            if (t) text = t;
        }
        const s = this.show;
        s.id = d.id;
        s.level = d.level;
        s.text = text;
        s.button = this.opts.touch ? d.button : null;
        s.action = d.action;
        if (this.onShow) this.onShow(s);
    }

    /**
     * 获得能力时的演示横幅（5.16，设计 05 §5.4"全屏横幅：获得 · 攀爬，演示 3 秒"）。
     * 不走提示表：横幅和对应的操作提示是同一次获得里的两条，表里一条触发只能出一条。
     * 文字在 data/Tutorial 的 ABILITY_DEMOS；记进 done（id 为 "demo:<能力>"），读档后不再出
     */
    private demo(ability: string) {
        const text = abilityDemoText(ability);
        if (!text || !this._enabled) return;
        const id = `demo:${ability}`;
        if (this.done.has(id)) return;
        this.done.add(id);
        const s = this.show;
        s.id = id;
        s.level = "major";
        s.text = text;
        s.button = null;
        s.action = null;
        if (this.onShow) this.onShow(s);
    }

    /**
     * 回访目标（设计 21 §3 35:00）：风箭让哪些还没到过的锁点变成能去（LockSpots.newlyReachable），离主角最近的那个。
     * 返回横幅文字；没有可去的锁点时 null。能力可能还没授予（事件顺序），按"现在的能力 + 风箭"算
     */
    private revisit(): string | null {
        const o = this.opts;
        if (!o.locks || !o.mask) return null;
        const bit = ABILITY_BITS[TUTORIAL_REVISIT_ABILITY as AbilityId] || 0;
        const after = o.mask() | bit, before = after & ~bit;
        const ids = o.locks.newlyReachable(before, after);
        let best: { id: string; x: number; z: number } | null = null, bestD = Infinity, count = 0;
        const p = o.pos;
        for (const s of o.locks.spots) {
            if (ids.indexOf(s.id) < 0 || o.locks.hasReached(s.id)) continue;
            count++;
            const d = Math.hypot(s.x - p.x, s.z - p.z);
            if (d < bestD) { bestD = d; best = s; }
        }
        if (!best) return null;
        if (this.onRevisit) this.onRevisit(best.id, best.x, best.z);
        return revisitText(count, REVISIT_SPOT_NAMES[best.id] || REVISIT_SPOT_FALLBACK);
    }

    serialize(): TutorialSave {
        const s: TutorialSave = { v: FORMAT, done: Array.from(this.done).sort() };
        if (!this._enabled) s.off = true;
        return s;
    }

    /** 读档：坏数据按没有存档处理；不在表里的 id 也保留（以后删掉的提示不会因为读档又出）。不出提示，"开场"在下一次 update 判断 */
    deserialize(data: TutorialSave | undefined): void {
        this.done.clear();
        this.performed.clear();
        this.pending.clear();
        this.starting = true;
        this.acc = 0;
        this._enabled = true;
        this.hadSave = !!data && typeof data === "object" && data.v === FORMAT && Array.isArray(data.done);
        if (!this.hadSave) return;
        for (const id of data.done) if (typeof id === "string" && id) this.done.add(id);
        if (data.off === true) this._enabled = false;
    }
}
