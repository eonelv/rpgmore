import type { EquipResult } from "../../../../game/combat/Skills";
import type { RuneEquipResult } from "../../../../game/combat/Runes";

/** 符文页要用的视图（game/combat/Runes 满足它，任务 5.6b） */
export interface RunePanelView {
    has(id: string): boolean;
    equippedOf(skill: string): string | null;
    equip(id: string): RuneEquipResult;
    unequip(skill: string): RuneEquipResult;
}

/**
 * SkillPanelView - 换技能面板要用的只读视图加两个操作（game/combat/Skills 的 SkillSystem 满足它）。
 * 用接口而不是直接 import 玩法类，和 TalentHost 同理。
 */
export interface SkillPanelView {
    /** 槽数（3） */
    readonly slotCount: number;
    /** 槽 i 是否开放（按当前等级） */
    slotUnlocked(i: number): boolean;
    /** 槽 i 的开放等级 */
    slotUnlockLevel(i: number): number;
    /** 槽 i 的冷却还剩多少秒 */
    cooldownLeft(i: number): number;
    /** 当前等级是否已学会这个技能 */
    learned(id: string): boolean;
    /** 换技能（战斗中返回 "combat"） */
    equip(slot: number, id: string): EquipResult;
    /** 卸下（战斗中返回 "combat"） */
    unequip(slot: number): EquipResult;
    /** 槽 i 装的技能 id（null = 空槽） */
    readonly bar: { skill(i: number): string | null };
}

/**
 * SkillPanelDeps - 换技能面板要读的数据（组装根 Game.ts 注入）。
 */
export interface SkillPanelDeps {
    skills: SkillPanelView;
    /** 当前等级 */
    level: () => number;
    /** 战斗中（!PlayerLife.outOfCombat）：面板只用来显示提示，规则在 SkillSystem.equip 里 */
    inCombat: () => boolean;
    /** 符文（5.6b）。不给时符文页只显示列表、不能装备 */
    runes?: RunePanelView;
}

/**
 * SkillPanelHost - 换技能面板和组装根的连接。组装根启动时设 deps。
 */
export class SkillPanelHost {
    public static deps: SkillPanelDeps | null = null;
}
