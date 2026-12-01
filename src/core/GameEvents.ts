/**
 * 强类型事件总线：所有跨系统通知都走这里（实现计划 §2.3、§3.1 第 3 条）。
 *
 * 为什么不用 Laya.EventDispatcher：事件名和参数在编译期没有检查，拼错事件名或传错字段只能运行时发现；
 * 而且 core/ 要能在 Node 里测试，不能依赖 Laya。
 *
 * 用法：
 *   events.on("playerHurt", this, e => this.flash(e.dmg));   // owner 传 this，销毁时 events.offAll(this)
 *   events.emit("playerHurt", { dmg: 5, hpAfter: 95 });
 *
 * 约定：
 * - 某个监听抛异常时捕获并 console.error，不影响同一次 emit 里的其他监听。
 * - emit 过程中注销监听是安全的：被注销的、还没轮到的监听不会再被调用；emit 过程中新加的监听从下一次 emit 开始生效。
 * - 事件表只能加字段、不能改字段（§2.3 定稿后）。新事件由规划者统一添加（§6.2 第 4 条）。
 */
import { LocomotionState, Vec2 } from "./Types";

/** 事件表：事件名 → 参数。阶段 0 只放已有行为需要的事件，其余按 §2.3 在后续阶段补上 */
export interface EventMap {
    /**
     * 主角受到伤害。dmg 是实际扣掉的血量，hpAfter 是扣完后的生命。
     * from（可选，批次 C 接线，计划修订 #65）：伤害来源的水平位置（米），扑咬是怪物位置、投石是扔出点；受击方向指示用，没有时只泛红
     */
    playerHurt: { dmg: number; hpAfter: number; from?: Vec2 };
    /** 主角死亡（1.7，批次 C 接线，计划修订 #66）。pos 是死亡位置（米），goldLost 是掉落的金币（留在遗落标记里） */
    playerDeath: { pos: Vec2; goldLost: number };
    /**
     * 怪物被击杀。kind 是怪物种类 id；spawnId 是刷怪点 id，野生怪为 null；pos 是死亡位置（米）。
     * 以下为可选字段（阶段 1 批次 A 接线加入，计划修订 #49；由 1.4/1.5 填值，缺少时按默认处理）：
     * level 怪物等级、elite 是否精英、dmg 最后一击的伤害、crit 暴击、heavy 满蓄、id 怪物唯一编号、dir 命中方向（水平，不必归一化）
     */
    monsterKilled: { kind: string; spawnId: string | null; pos: Vec2;
        level?: number; elite?: boolean; dmg?: number; crit?: boolean; heavy?: boolean; charged?: boolean; id?: number; dir?: Vec2;
        /** 这一击的元素（3.4，HitInfo 原样转过来）：风击退、伤害数字颜色、音效用。燃烧跳伤和反应伤害也带 */
        element?: string;
        /** 这一击叠几层元素：0 = 燃烧跳伤、反应伤害这类附带伤害，命中反馈据此不击退（3.4） */
        elementStacks?: number };
    /** 怪物被命中（未死）。pos 是命中时怪物的位置（米）。可选字段含义同 monsterKilled */
    monsterHit: { kind: string; pos: Vec2; dmg: number; crit?: boolean; heavy?: boolean; charged?: boolean; id?: number; dir?: Vec2;
        element?: string; elementStacks?: number;
        /** 精英（计划修订 #107，和 monsterKilled 的 elite 相同）：命中反馈、音效区分用 */
        elite?: boolean };
    /** 主角升级。level 是升级后的等级（一次获得大量经验可能连升，只发一次，带最终等级） */
    levelUp: { level: number };
    /** 放出一箭（1.2）。charge 是蓄力秒数（0 = 普攻），perfect 是完美射击 */
    arrowFired: { charge: number; perfect: boolean };
    /** 蓄力满的一瞬间（1.2） */
    chargeFull: {};
    /** 开始拉弓（普攻或蓄力，1.2；批次 C 接线加，拉弓音效用，计划修订 #67） */
    bowDraw: {};
    /** 获得物品（1.6）。id 是物品 id（金币为 "gold"），count 数量，source 来源（例如 "loot"） */
    itemGained: { id: string; count: number; source: string };
    /** 某个格子的内容变了（例如树被砍掉）。cx/cz 是块坐标，gx/gz 是全局格子坐标 */
    cellChanged: { cx: number; cz: number; gx: number; gz: number };
    /** 请求保存存档。reason 说明来源，例如 "timer"、"bossKilled"、"pagehide" */
    saveRequested: { reason: string };

    // ── 阶段 3 批次 B（计划修订 #97）：规划者先加好，3.3、3.6、3.8 基于同一份接口并行实现 ──
    /** 首领被击杀（3.6 发）。bossId 是 data/Bosses 的 id；first = 本存档第一次击杀（发奖励、首杀保底） */
    bossKilled: { bossId: string; first: boolean; pos: Vec2 };
    /** 获得一项世界能力或元素（3.3 / 3.6 发）。ability 是 data/Abilities 的 AbilityId 或元素 id（"wind"、"fire"） */
    abilityGained: { ability: string };
    /** 主角到达一个锁点（3.3 发，第一次进入半径时发一次）。spotId 是 LockSpotPoint 的 id */
    reachSpot: { spotId: string };
    /** 和 NPC 交谈（组装根在对话打开时发）。npcId 是 data/Npcs 的 id */
    talk: { npcId: string };
    /** 格子被玩法改动（3.2 的 CellActions 发，带原因；cellChanged 仍是底层通知，两者并存）。cause 例如 "chop"、"burn"、"freeze"、"smash"、"melt" */
    terrainChanged: { gx: number; gz: number; from: number; to: number; cause: string };
    /** 任务进度变化（3.8 发）。step 是当前步骤下标；done = 整个任务完成 */
    questUpdated: { questId: string; step: number; done: boolean };
    /** 对话选项触发的动作（组装根把 DialogPanel.onAction 转成事件，3.8 监听）。id 是 data/Dialogs 里选项的 action */
    dialogAction: { id: string; npcId: string };

    // ── 阶段 4 ──
    /**
     * 时段变了（4.1 DayNight 发）：period 是现在的时段（清晨 dawn、白天 day、黄昏 dusk、夜晚 night，同 GameClock 的 DayPhase）；
     * prev 是上一个时段，开局或读档后第一帧为 null（监听方据此区分"切换"和"初始状态"，例如音乐不做淡入、不出提示）。
     * 跳过时间一下跨几个时段也只发一次
     */
    timeOfDay: { period: "dawn" | "day" | "dusk" | "night"; prev: "dawn" | "day" | "dusk" | "night" | null };
    /**
     * 主角所在区域的天气变了（4.2 WeatherState 发）：id 是 data/Weather 的 WeatherId；走进天气不同的区域也算。
     * prev 为 null 是开局或读档后的初始状态（不出提示、音乐不过渡）；areaKey 是区域 key
     */
    weatherChanged: { id: string; prev: string | null; areaKey: number };
    /** 家园建筑建成或升级（4.5 Home 发）：id 是 data/Home 的 HomeBuildingId，level 是升级后的等级 */
    homeBuilt: { id: string; level: number };
    /** 制作成功（4.6，组装根转 Crafting.onCrafted）：id 是 data/Recipes 的配方 id */
    crafted: { id: string };

    // ---------------- 阶段 5（5.0 接口先行，发送方在括号里） ----------------

    /** 主角移动状态变了（5.1 状态机）：行走、游泳、攀爬、滑翔、骑乘之间切换 */
    locomotionChanged: { state: LocomotionState; prev: LocomotionState };
    /** 游泳中灵息耗尽溺水（5.1）：扣了 hpLost 点生命，pos 是溺水处（回岸前） */
    drowned: { pos: Vec2; hpLost: number };
    /** 滑翔或下落着地（5.1）：fallHeight 是落差（米），damage 是摔伤（0 = 没摔伤） */
    glideLanded: { pos: Vec2; fallHeight: number; damage: number };
    /** 灵视开关（5.2）：寻路缓存失效、画面冷色调、隐身怪显形都听它 */
    spiritSightToggled: { active: boolean };
    /** 触发元素反应（5.3）：kind 是 data/Elements 的反应 id，elements 是参与反应的两种元素（先有的在前） */
    reaction: { kind: string; pos: Vec2; dmg: number; elements: [string, string] };
    /** 释放大招（5.7）：id 是 data/Ultimates 的大招 id */
    ultimateCast: { id: string; pos: Vec2 };
    /** 天赋点数变化（5.5）：tree 是系 id，tier 层（1~5），slot 层内序号（0~2），points 是变化后的点数；重置时每个天赋各发一次 points 为 0 */
    talentChanged: { tree: string; tier: number; slot: number; points: number };
    /** 符文装上或卸下（5.6b）：runeId 为 null 是卸下 */
    runeEquipped: { skillId: string; runeId: string | null };
    /** 激活神龛（5.12）：spotId 是锁点 id，newMax 是激活后的灵息上限 */
    shrineActivated: { spotId: string; newMax: number };
}

/** 一个监听记录 */
interface Listener<A> {
    owner: unknown;
    fn: (arg: A) => void;
    once: boolean;
    /** 已注销；emit 正在遍历时用它跳过，而不是改动正在遍历的数组 */
    dead: boolean;
}

/** 强类型事件分发器。M 是事件表（事件名 → 参数类型） */
export class TypedEmitter<M> {
    private map = new Map<keyof M, Listener<any>[]>();

    /**
     * 注册监听。
     * @param owner 监听的所有者，用于 offAll(owner) 批量注销（类似 Laya 的 offAllCaller）；不需要时传 null
     * @param fn 回调；如果需要 this，请传箭头函数
     */
    on<K extends keyof M>(name: K, owner: unknown, fn: (arg: M[K]) => void): void {
        this.add(name, owner, fn, false);
    }

    /** 只触发一次的监听，触发后自动注销 */
    once<K extends keyof M>(name: K, owner: unknown, fn: (arg: M[K]) => void): void {
        this.add(name, owner, fn, true);
    }

    /**
     * 注销监听。
     * - 给了 fn：只注销 owner 相同且 fn 相同的那一条
     * - 没给 fn：注销该事件下 owner 的全部监听
     */
    off<K extends keyof M>(name: K, owner: unknown, fn?: (arg: M[K]) => void): void {
        const list = this.map.get(name);
        if (!list) return;
        for (const l of list) {
            if (l.owner === owner && (!fn || l.fn === fn)) l.dead = true;
        }
        this.compact(name, list);
    }

    /** 注销 owner 在所有事件上的全部监听（组件销毁时调用）。owner 为 null/undefined 时什么都不做，防止误删匿名监听 */
    offAll(owner: unknown): void {
        if (owner === null || owner === undefined) return;
        this.map.forEach((list, name) => {
            for (const l of list) if (l.owner === owner) l.dead = true;
            this.compact(name, list);
        });
    }

    /** 派发事件。监听按注册顺序调用 */
    emit<K extends keyof M>(name: K, arg: M[K]): void {
        const list = this.map.get(name);
        if (!list || !list.length) return;
        // 遍历快照：emit 中新增的监听不会在本次被调用；注销的通过 dead 标记跳过
        const snapshot = list.slice();
        for (const l of snapshot) {
            if (l.dead) continue;
            if (l.once) {
                l.dead = true;
                this.compact(name, list);
            }
            try {
                l.fn(arg);
            } catch (e) {
                console.error(`[GameEvents] 事件 "${String(name)}" 的监听抛出异常：`, e);
            }
        }
    }

    /** 某个事件当前的监听数量（DEBUG 用，检查有没有忘记注销） */
    count<K extends keyof M>(name: K): number {
        const list = this.map.get(name);
        return list ? list.length : 0;
    }

    /** 清空全部监听（测试和重新开始游戏时用） */
    clear(): void {
        this.map.forEach(list => { for (const l of list) l.dead = true; });
        this.map.clear();
    }

    private add<K extends keyof M>(name: K, owner: unknown, fn: (arg: M[K]) => void, once: boolean): void {
        let list = this.map.get(name);
        if (!list) { list = []; this.map.set(name, list); }
        list.push({ owner, fn, once, dead: false });
    }

    /** 从列表里移除已注销的记录（原地修改；emit 遍历的是快照，所以随时可以调用） */
    private compact(name: keyof M, list: Listener<any>[]): void {
        let j = 0;
        for (let i = 0; i < list.length; i++) if (!list[i].dead) list[j++] = list[i];
        list.length = j;
        // 只删除仍然登记在表里的那个列表：emit 中途列表可能已被删掉又重建，旧引用不能误删新列表
        if (!j && this.map.get(name) === list) this.map.delete(name);
    }
}

/** 全局事件总线 */
export const events = new TypedEmitter<EventMap>();
