import { bindFrame } from "../common/Illustration";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { PANEL_COLOR } from "../../../../ui/panels/PanelData";
import { SKILLS, SKILL_SWAP_OUT_OF_COMBAT, SkillId, skillDef } from "../../../../data/Skills";
import type { EquipResult } from "../../../../game/combat/Skills";
import { SkillPanelHost } from "./SkillPanelHost";
import { SkillRender, SkillRenderData } from "./SkillRender";
import { SkillSlotRender, SkillSlotRenderData } from "./SkillSlotRender";
import { RuneRender, RuneRenderData } from "./RuneRender";
import { runeDef, runesOf } from "../../../../data/Runes";
import type { RuneEquipResult } from "../../../../game/combat/Runes";

/**
 * SkillUI - 换技能（Skill/SkillUI，任务 5.6a，设计 04 §3.1"技能在角色面板里随时更换（脱战 5 秒后）"）。
 *
 * - 上面一排是 3 个技能槽（SkillSlotRender）：装的技能、冷却，未开放的槽变暗并显示开放等级。点一下选中。
 * - 下面是全部 12 个技能（SkillRender）：学会的可以点，点一下装进选中的槽；没学会的变暗、显示解锁等级；已装的带绿框。
 * - "卸下"按钮清空选中的槽。战斗中（脱战不到 5 秒）换不了，提示等脱战（规则在 SkillSystem.equip，面板只显示结果）。
 *
 * 数据走 SkillPanelHost.deps（组装根注入）。打开关闭和天赋一样走 PanelHost.onOpen/onClose（暂停、挡输入）。
 */
export class SkillUI extends CoreUI {
    private static readonly STATUS_OK = "#5CCB5F";
    /** 包名和组件 URL（UILogic 注册扩展时用） */
    public static readonly PKG = "Skill";
    public static readonly SKILL_RENDER = "ui://Skill/SkillRender";
    public static readonly SLOT_RENDER = "ui://Skill/SkillSlotRender";
    public static readonly RUNE_RENDER = "ui://Skill/RuneRender";
    /** 换符文失败原因 → 中文提示（5.6b） */
    private static readonly RUNE_ERR: Readonly<Record<Exclude<RuneEquipResult, "ok">, string>> = {
        combat: `战斗中不能更换符文（脱战 ${SKILL_SWAP_OUT_OF_COMBAT} 秒后再试）`,
        notOwned: "还没有获得这个符文",
        badRune: "这个技能没有装符文",
    };
    /** 技能 id → 包里的图标名（后跃射击使用独立图片） */
    private static readonly ICON: Readonly<Partial<Record<SkillId, string>>> = {
        scatter: "icon_skill_scatter", pierce: "icon_skill_pierce", trap: "icon_skill_tripwire", homing: "icon_skill_homing",
        rain: "icon_skill_arrowRain", quake: "icon_skill_quake", decoy: "icon_skill_shadow", burst: "icon_skill_elemBurst",
        barrage: "icon_skill_barrage", windwalk: "icon_skill_windWalk", eagleEye: "icon_skill_eagleEye",
    };
    /** 换技能失败原因 → 中文提示 */
    private static readonly ERR_TEXT: Readonly<Record<Exclude<EquipResult, "ok">, string>> = {
        combat: `战斗中不能更换技能（脱战 ${SKILL_SWAP_OUT_OF_COMBAT} 秒后再试）`,
        slotLocked: "这个技能槽还没开放",
        skillLocked: "还没学会这个技能",
        badSkill: "无效的技能",
        badSlot: "这个槽是空的",
    };

    private _slotList: fgui.GList;
    private _skillList: fgui.GList;
    private _hint: fgui.GTextField;
    private _status: fgui.GTextField;
    private _btnUnequip: fgui.GButton;
    /** 符文页（5.6b） */
    private _tab: fgui.Controller;
    private _runeSkillList: fgui.GList;
    private _runeList: fgui.GList;
    private _runeTitle: fgui.GTextField;
    private _runeHint: fgui.GTextField;
    private _btnRuneUnequip: fgui.GButton;
    /** 符文页选中的技能 */
    private _runeSkill: SkillId = SKILLS[0].id;

    /** 选中的槽 */
    private _slot: number = 0;
    private _statusText: string = "";
    private _statusOk: boolean = false;

    /** 技能的图标 url（没有图标返回空串） */
    public static iconOf(id: string | null): string {
        if (id === "backleap") return "resources/ui/journey/backleap.png";
        const name = id ? SkillUI.ICON[id as SkillId] : undefined;
        return name ? `ui://${SkillUI.PKG}/${name}` : "";
    }

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = true;
        this.bMaskClose = true;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return SkillUI.PKG;
    }

    protected getUIName(): string {
        return "SkillUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Center_Center;
        this._relationTypeY = fgui.RelationType.Middle_Middle;
        const ui = this._displayObject;
        bindFrame(ui);
        this._slotList = ui.getChild("slotList").asList;
        this._skillList = ui.getChild("skillList").asList;
        this._hint = ui.getChild("hint").asTextField;
        this._status = ui.getChild("status").asTextField;
        this._btnUnequip = ui.getChild("btnUnequip").asButton;

        this._slotList.itemRenderer = Laya.Handler.create(this, this.renderSlot, null, false);
        this._skillList.itemRenderer = Laya.Handler.create(this, this.renderSkill, null, false);
        this._slotList.on(fgui.Events.CLICK_ITEM, this, this.onSlotClick);
        this._skillList.on(fgui.Events.CLICK_ITEM, this, this.onSkillClick);
        this._btnUnequip.onClick(this, this.onUnequip);
        // 符文页（5.6b）
        this._tab = ui.getController("tab");
        this._runeSkillList = ui.getChild("runeSkillList").asList;
        this._runeList = ui.getChild("runeList").asList;
        this._runeTitle = ui.getChild("runeTitle").asTextField;
        this._runeHint = ui.getChild("runeHint").asTextField;
        this._btnRuneUnequip = ui.getChild("btnRuneUnequip").asButton;
        this._runeSkillList.itemRenderer = Laya.Handler.create(this, this.renderRuneSkill, null, false);
        this._runeList.itemRenderer = Laya.Handler.create(this, this.renderRune, null, false);
        this._runeSkillList.on(fgui.Events.CLICK_ITEM, this, this.onRuneSkillClick);
        this._runeList.on(fgui.Events.CLICK_ITEM, this, this.onRuneClick);
        this._btnRuneUnequip.onClick(this, this.onRuneUnequip);
        this._tab.on(fgui.Events.STATE_CHANGED, this, this.onTabChanged);
        this._tab.selectedIndex = 0;

        this._slot = this.firstOpenEmptySlot();
        this.setStatus("", false);
        this.refresh();
        PanelHost.onOpen("skill");
    }

    public onResize(): void {
        super.onResize();
        PanelHost.fit(this._displayObject);
    }

    protected onRemoved(): void {
        this._slotList.off(fgui.Events.CLICK_ITEM, this, this.onSlotClick);
        this._skillList.off(fgui.Events.CLICK_ITEM, this, this.onSkillClick);
        this._slotList.itemRenderer = null;
        this._skillList.itemRenderer = null;
        this._btnUnequip.offClick(this, this.onUnequip);
        this._runeSkillList.off(fgui.Events.CLICK_ITEM, this, this.onRuneSkillClick);
        this._runeList.off(fgui.Events.CLICK_ITEM, this, this.onRuneClick);
        this._runeSkillList.itemRenderer = null;
        this._runeList.itemRenderer = null;
        this._btnRuneUnequip.offClick(this, this.onRuneUnequip);
        this._tab.off(fgui.Events.STATE_CHANGED, this, this.onTabChanged);
        PanelHost.onClose("skill");
    }

    /** 换技能、升级后重画（没打开时直接返回） */
    public refresh(): void {
        if (!this.isOpenning()) {
            return;
        }
        const deps = SkillPanelHost.deps;
        if (!deps) {
            return;
        }
        this._hint.text = deps.inCombat()
            ? `战斗中：脱战 ${SKILL_SWAP_OUT_OF_COMBAT} 秒后才能更换技能`
            : `选中上面的技能槽，再点下面的技能装上（脱战 ${SKILL_SWAP_OUT_OF_COMBAT} 秒后才能更换）`;
        if (this._tab.selectedIndex === 1) {
            this.refreshRunes();
        } else {
            this._slotList.numItems = deps.skills.slotCount;
            this._skillList.numItems = SKILLS.length;
        }
        this.applyStatus();
    }

    private renderSlot(index: number, render: SkillSlotRender): void {
        const s = SkillPanelHost.deps.skills;
        const open = s.slotUnlocked(index);
        const id = s.bar.skill(index);
        const def = skillDef(id);
        const left = s.cooldownLeft(index);
        const data: SkillSlotRenderData = {
            slot: index,
            title: `技能槽 ${index + 1}`,
            skillName: !open ? "未开放" : def ? def.name : "空",
            icon: open ? SkillUI.iconOf(id) : "",
            info: !open ? `${s.slotUnlockLevel(index)} 级开放` : left > 0 ? `冷却中 ${left.toFixed(1)} 秒` : def ? `冷却 ${def.cooldown} 秒` : "",
            open,
            selected: index === this._slot,
        };
        const rd = RenderData.create();
        rd.data = data;
        render.renderData = rd;
    }

    private renderSkill(index: number, render: SkillRender): void {
        const s = SkillPanelHost.deps.skills;
        const def = SKILLS[index];
        const learned = s.learned(def.id);
        let slot = -1;
        for (let i = 0; i < s.slotCount; i++) {
            if (s.bar.skill(i) === def.id) {
                slot = i;
            }
        }
        const info = !learned ? `${def.unlockLevel} 级解锁`
            : slot >= 0 ? `冷却 ${def.cooldown} 秒 · 已装在槽 ${slot + 1}` : `冷却 ${def.cooldown} 秒`;
        const data: SkillRenderData = {
            id: def.id, name: def.name, icon: SkillUI.iconOf(def.id), info, desc: def.desc, learned, equipped: slot >= 0,
        };
        const rd = RenderData.create();
        rd.data = data;
        render.renderData = rd;
    }

    private onSlotClick(item: SkillSlotRender): void {
        const d = item && item.renderData ? item.renderData.data as SkillSlotRenderData : null;
        if (!d) {
            return;
        }
        this._slot = d.slot;
        this.setStatus(d.open ? "" : SkillUI.ERR_TEXT.slotLocked, false);
        this.refresh();
    }

    private onSkillClick(item: SkillRender): void {
        const d = item && item.renderData ? item.renderData.data as SkillRenderData : null;
        if (!d) {
            return;
        }
        const r = SkillPanelHost.deps.skills.equip(this._slot, d.id);
        if (r === "ok") {
            this.setStatus(`「${d.name}」已装在技能槽 ${this._slot + 1}`, true);
        } else {
            this.setStatus(SkillUI.ERR_TEXT[r] || "无法更换", false);
        }
        this.refresh();
    }

    private onUnequip(): void {
        const r = SkillPanelHost.deps.skills.unequip(this._slot);
        if (r === "ok") {
            this.setStatus(`已卸下技能槽 ${this._slot + 1}`, true);
        } else {
            this.setStatus(SkillUI.ERR_TEXT[r] || "无法卸下", false);
        }
        this.refresh();
    }

    // ---------------- 符文页（5.6b） ----------------

    private onTabChanged(): void {
        this.setStatus("", false);
        this.refresh();
    }

    private refreshRunes(): void {
        const deps = SkillPanelHost.deps;
        const def = skillDef(this._runeSkill);
        this._runeTitle.text = def ? `${def.name} 的符文（每个技能装 1 个）` : "选择技能";
        this._runeHint.text = deps.inCombat()
            ? `战斗中：脱战 ${SKILL_SWAP_OUT_OF_COMBAT} 秒后才能更换符文`
            : "点上面的技能，再点下面已获得的符文装上";
        this._runeSkillList.numItems = SKILLS.length;
        this._runeList.numItems = runesOf(this._runeSkill).length;
    }

    private renderRuneSkill(index: number, render: SkillRender): void {
        const runes = SkillPanelHost.deps.runes;
        const def = SKILLS[index];
        const eq = runes ? runes.equippedOf(def.id) : null;
        const eqDef = runeDef(eq);
        let owned = 0;
        for (const r of runesOf(def.id)) {
            if (runes && runes.has(r.id)) {
                owned++;
            }
        }
        const data: SkillRenderData = {
            id: def.id, name: def.name, icon: SkillUI.iconOf(def.id),
            info: eqDef ? `已装：${eqDef.name}` : "未装符文",
            desc: `已获得 ${owned} / 3`,
            learned: true, equipped: def.id === this._runeSkill,
        };
        const rd = RenderData.create();
        rd.data = data;
        render.renderData = rd;
    }

    private renderRune(index: number, render: RuneRender): void {
        const runes = SkillPanelHost.deps.runes;
        const r = runesOf(this._runeSkill)[index];
        const owned = !!runes && runes.has(r.id);
        const equipped = !!runes && runes.equippedOf(r.skill) === r.id;
        const data: RuneRenderData = {
            id: r.id, name: `${r.col} · ${r.name}`, icon: `ui://${SkillUI.PKG}/${r.icon}`,
            state: equipped ? "已装备" : owned ? "已获得" : "未获得",
            desc: r.desc, source: `来源：${r.source.label}`, owned, equipped,
        };
        const rd = RenderData.create();
        rd.data = data;
        render.renderData = rd;
    }

    private onRuneSkillClick(item: SkillRender): void {
        const d = item && item.renderData ? item.renderData.data as SkillRenderData : null;
        if (!d) {
            return;
        }
        this._runeSkill = d.id as SkillId;
        this.setStatus("", false);
        this.refresh();
    }

    private onRuneClick(item: RuneRender): void {
        const d = item && item.renderData ? item.renderData.data as RuneRenderData : null;
        const runes = SkillPanelHost.deps.runes;
        if (!d || !runes) {
            return;
        }
        const r = runes.equip(d.id);
        if (r === "ok") {
            this.setStatus(`已装上符文「${d.name}」`, true);
        } else {
            this.setStatus(SkillUI.RUNE_ERR[r] || "无法更换", false);
        }
        this.refresh();
    }

    private onRuneUnequip(): void {
        const runes = SkillPanelHost.deps.runes;
        if (!runes) {
            return;
        }
        const r = runes.unequip(this._runeSkill);
        if (r === "ok") {
            this.setStatus("已卸下符文", true);
        } else {
            this.setStatus(SkillUI.RUNE_ERR[r] || "无法卸下", false);
        }
        this.refresh();
    }

    /** 打开时默认选中的槽：第一个开放的空槽，没有就槽 1 */
    private firstOpenEmptySlot(): number {
        const deps = SkillPanelHost.deps;
        if (!deps) {
            return 0;
        }
        const s = deps.skills;
        for (let i = 0; i < s.slotCount; i++) {
            if (s.slotUnlocked(i) && !s.bar.skill(i)) {
                return i;
            }
        }
        return 0;
    }

    private setStatus(text: string, ok: boolean): void {
        this._statusText = text;
        this._statusOk = ok;
    }

    private applyStatus(): void {
        this._status.text = this._statusText;
        this._status.color = this._statusOk ? SkillUI.STATUS_OK : PANEL_COLOR.warn;
    }
}
