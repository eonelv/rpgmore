/**
 * 符文系统（任务 5.6b，设计 04 §3.4）：已获得的符文、每个技能装 1 个符文、获得入口、存档 "runes"。
 *
 * - 纯逻辑，不依赖 Laya（tools/test/runes.test.ts 直接测）。
 * - 获得：grant(id)（锁点奖励、首领首杀、精英掉落、域商人都走这里）。grantBoss(bossId) 发这个首领首杀的符文（设计 04：每个首领固定），
 *   rollElite(area, roll) 按 5% 概率掉这个区域精英的符文（roll 由调用方用确定性的 rng 给，这里不随机）。
 * - 装备：equip(runeId)（装到它所属的技能上，替换原来的）、unequip(skill)。要先获得；战斗中不能换（和换技能同一规则，
 *   设计 04 §3.1"脱战 5 秒后"；注入的 inCombat）。没学会的技能也可以先装符文（学会后生效）。
 * - 技能怎么读：SkillSystem.runes = 这个对象（结构接口 SkillRuneView：active(runeId)），在 game/combat/Skills.ts 的符文读取点查。
 *   没装符文时技能和 5.6a 完全一样。
 * - 存档：saveKey "runes"，存 { owned: id[], equipped: { 技能 id: 符文 id } }。不改 Save.ts 结构、不加版本：
 *   旧存档里没有这个键时 deserialize(undefined) = 什么都没有。坏数据：不认识的 id 丢掉；装备的符文没获得或不属于那个技能时不装。
 */
import type { Persistent } from "../../core/Save";
import { RUNES, RUNE_ELITE_DROP_CHANCE, RUNE_SAVE_KEY, runeDef, runesFromBoss, runesFromElite } from "../../data/Runes";

/** 换符文的结果："ok" = 换好了（或者本来就装着） */
export type RuneEquipResult = "ok" | "combat" | "notOwned" | "badRune";

/** 符文的存档（saveKey "runes"） */
export interface RunesSave {
    owned: string[];
    equipped: Record<string, string>;
}

export class Runes implements Persistent<RunesSave> {
    readonly saveKey = RUNE_SAVE_KEY;
    /** 获得了新符文时调用（提示、保存请求由组装根接） */
    onGranted: (id: string) => void = () => { };
    /** 装备变了（equip / unequip 成功）时调用（面板刷新、保存请求由组装根接） */
    onChanged: () => void = () => { };
    /** 战斗中（换符文要脱战，和换技能一样）。组装根设成 () => !life.outOfCombat；默认不在战斗 */
    inCombat: () => boolean = () => false;

    private owned = new Set<string>();
    /** 技能 id → 装的符文 id */
    private equippedBySkill = new Map<string, string>();

    /** 已获得这个符文 */
    has(id: string): boolean { return this.owned.has(id); }
    /** 已获得的个数 */
    get ownedCount(): number { return this.owned.size; }
    /** 这个技能装的符文 id（没装为 null） */
    equippedOf(skill: string): string | null { return this.equippedBySkill.get(skill) ?? null; }
    /** 这个符文正装着（SkillSystem 的读取点用：SkillRuneView） */
    active(id: string): boolean {
        const d = runeDef(id);
        return !!d && this.equippedBySkill.get(d.skill) === id;
    }

    /** 获得一个符文。返回 true = 新获得；已经有了或不认识的 id 返回 false（不调 onGranted） */
    grant(id: string): boolean {
        const d = runeDef(id);
        if (!d || this.owned.has(d.id)) return false;
        this.owned.add(d.id);
        this.onGranted(d.id);
        return true;
    }

    /** 首领首杀：发这个首领的符文（设计 04 §3.4，每个首领固定）。返回新获得的 id */
    grantBoss(bossId: string): string[] {
        const out: string[] = [];
        for (const r of runesFromBoss(bossId)) if (this.grant(r.id)) out.push(r.id);
        return out;
    }

    /**
     * 精英掉落（设计 04 §3.4：中间区域精英，5% 概率）。roll 是 [0,1) 的确定性随机数（调用方给）：
     * roll < 5% 时，从这个区域精英能掉、还没获得的符文里按 roll 选一个发出，返回 id；否则（或都已获得）返回 null
     */
    rollElite(area: string, roll: number): string | null {
        if (!(roll >= 0 && roll < RUNE_ELITE_DROP_CHANCE)) return null;
        const pool = runesFromElite(area).filter(r => !this.owned.has(r.id));
        if (pool.length === 0) return null;
        const r = pool[Math.min(pool.length - 1, Math.floor(roll / RUNE_ELITE_DROP_CHANCE * pool.length))];
        return this.grant(r.id) ? r.id : null;
    }

    /** 装上符文（到它所属的技能，替换原来的）。要先获得；战斗中不能换 */
    equip(id: string): RuneEquipResult {
        const d = runeDef(id);
        if (!d) return "badRune";
        if (this.inCombat()) return "combat";
        if (!this.owned.has(d.id)) return "notOwned";
        if (this.equippedBySkill.get(d.skill) === d.id) return "ok";
        this.equippedBySkill.set(d.skill, d.id);
        this.onChanged();
        return "ok";
    }

    /** 卸下这个技能的符文。本来没装返回 "badRune"；战斗中不能卸 */
    unequip(skill: string): RuneEquipResult {
        if (this.inCombat()) return "combat";
        if (!this.equippedBySkill.has(skill)) return "badRune";
        this.equippedBySkill.delete(skill);
        this.onChanged();
        return "ok";
    }

    serialize(): RunesSave {
        const owned: string[] = [];
        // 按表的顺序存，存档稳定
        for (const r of RUNES) if (this.owned.has(r.id)) owned.push(r.id);
        const equipped: Record<string, string> = {};
        this.equippedBySkill.forEach((rid, skill) => { equipped[skill] = rid; });
        return { owned, equipped };
    }

    /** 读档：undefined（新存档、5.6b 之前的旧存档）= 没有符文；不认识的、没获得的、技能对不上的丢掉 */
    deserialize(data: RunesSave | undefined): void {
        this.owned.clear();
        this.equippedBySkill.clear();
        if (!data) return;
        if (Array.isArray(data.owned)) {
            for (const id of data.owned) {
                const d = typeof id === "string" ? runeDef(id) : undefined;
                if (d) this.owned.add(d.id);
            }
        }
        const eq = data.equipped;
        if (eq && typeof eq === "object") {
            for (const skill of Object.keys(eq)) {
                const d = runeDef(eq[skill]);
                if (d && d.skill === skill && this.owned.has(d.id)) this.equippedBySkill.set(skill, d.id);
            }
        }
    }
}
