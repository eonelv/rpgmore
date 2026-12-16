import { bindFrame } from "../common/Illustration";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { RenderData } from "../../RenderData";
import { PanelHost } from "../common/PanelHost";
import { UIConst } from "../common/UIConst";
import { PANEL_COLOR, UNAPPLIED_TAG } from "../../../../ui/panels/PanelData";
import { TALENT_TREES, SLOT_COUNT, TIER_COUNT, maxPerTalent } from "../../../../data/Talents";
import { SpendError } from "../../../../game/combat/Talents";
import { TalentHost } from "./TalentHost";
import { TalentRender, TalentRenderData } from "./TalentRender";

/**
 * TalentUI - 天赋（Talent/TalentUI）：箭术、元素、游侠三个系页签。
 *
 * - 顶部显示可用点数、本系已投入点数；每系按层平铺 15 个天赋格（TalentRender），点一下加 1 点。
 * - 未开放的系整页标"未开放"提示；点不了的格子变暗；未接线的天赋说明带"（未生效）"。
 * - 重置按钮：营火旁免费（TalentHost.deps.atCampfire），不在营火旁给失败提示。
 *
 * 数据走 TalentHost.deps（组装根注入）。打开关闭和背包、角色一样走 PanelHost.onOpen/onClose（暂停、挡输入）。
 */
export class TalentUI extends CoreUI {
    private static readonly STATUS_OK = "#5CCB5F";
    /** 加点失败原因 → 中文提示 */
    private static readonly ERR_TEXT: Readonly<Record<SpendError, string>> = {
        noPoint: "没有可用的天赋点",
        locked: "这个系还没开放",
        gate: "还没达到这一层的投入要求",
        capped: "这个天赋已经点满",
        badTarget: "无效的天赋",
    };

    private _tree: fgui.Controller;
    private _pointInfo: fgui.GTextField;
    private _treeInfo: fgui.GTextField;
    private _locked: fgui.GTextField;
    private _talentList: fgui.GList;
    private _status: fgui.GTextField;
    private _btnReset: fgui.GButton;

    private _statusText: string = "";
    private _statusOk: boolean = false;

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = true;
        this.bMaskClose = true;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return "Talent";
    }

    protected getUIName(): string {
        return "TalentUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._relationTypeX = fgui.RelationType.Center_Center;
        this._relationTypeY = fgui.RelationType.Middle_Middle;
        const ui = this._displayObject;
        bindFrame(ui);
        this._tree = ui.getController("tree");
        this._pointInfo = ui.getChild("pointInfo").asTextField;
        this._treeInfo = ui.getChild("treeInfo").asTextField;
        this._locked = ui.getChild("locked").asTextField;
        this._talentList = ui.getChild("talentList").asList;
        this._status = ui.getChild("status").asTextField;
        this._btnReset = ui.getChild("btnReset").asButton;

        this._tree.on(fgui.Events.STATE_CHANGED, this, this.refresh);
        this._talentList.itemRenderer = Laya.Handler.create(this, this.renderTalent, null, false);
        this._talentList.on(fgui.Events.CLICK_ITEM, this, this.onTalentClick);
        this._btnReset.onClick(this, this.onReset);

        this.setStatus("", false);
        this._tree.selectedIndex = 0;
        this.refresh();
        PanelHost.onOpen("talent");
    }

    public onResize(): void {
        super.onResize();
        PanelHost.fit(this._displayObject);
    }

    protected onRemoved(): void {
        this._tree.off(fgui.Events.STATE_CHANGED, this, this.refresh);
        this._talentList.off(fgui.Events.CLICK_ITEM, this, this.onTalentClick);
        this._talentList.itemRenderer = null;
        this._btnReset.offClick(this, this.onReset);
        PanelHost.onClose("talent");
    }

    /** 加点、等级变化后重画（没打开时直接返回） */
    public refresh(): void {
        if (!this.isOpenning()) {
            return;
        }
        const deps = TalentHost.deps;
        if (!deps) {
            return;
        }
        const t = deps.talents;
        const tree = TALENT_TREES[this._tree.selectedIndex];
        const open = t.unlocked(tree.id);
        this._pointInfo.text = `可用天赋点：${t.available()} / ${t.totalPoints()}`;
        this._treeInfo.text = `${tree.name}系已投入 ${t.treeSpent(tree.id)} 点`;
        this._locked.visible = !open;
        this._talentList.visible = open;
        if (!open) {
            this._locked.text = "这个系还没开放（击败对应首领后开放）";
            this._talentList.numItems = 0;
            this.applyStatus();
            return;
        }
        this._talentList.numItems = TIER_COUNT * SLOT_COUNT;
        this.applyStatus();
    }

    private renderTalent(index: number, render: TalentRender): void {
        const deps = TalentHost.deps;
        const tree = TALENT_TREES[this._tree.selectedIndex];
        const tier = Math.floor(index / SLOT_COUNT) + 1;
        const slot = index % SLOT_COUNT;
        const def = tree.tiers[tier - 1][slot];
        const points = deps.talents.pointsAt(tree.id, tier, slot);
        const data: TalentRenderData = {
            tree: tree.id, tier, slot,
            name: `${tier}·${def.name}`,
            desc: def.wired ? def.desc : def.desc + UNAPPLIED_TAG,
            points,
            max: maxPerTalent(tier),
            canSpend: deps.talents.canSpend(tree.id, tier, slot) === null,
        };
        const rd = RenderData.create();
        rd.data = data;
        render.renderData = rd;
    }

    private onTalentClick(item: TalentRender): void {
        const d = item && item.renderData ? item.renderData.data as TalentRenderData : null;
        if (!d) {
            return;
        }
        const r = TalentHost.deps.talents.spend(d.tree, d.tier, d.slot);
        if (r.ok) {
            this.setStatus(`已点「${d.name}」`, true);
        } else {
            this.setStatus(TalentUI.ERR_TEXT[r.error] || "无法加点", false);
        }
        this.refresh();
    }

    private onReset(): void {
        const deps = TalentHost.deps;
        if (!deps.atCampfire()) {
            this.setStatus("只能在营火旁重置天赋", false);
            this.applyStatus();
            return;
        }
        deps.talents.reset(true);
        this.setStatus("天赋已重置", true);
        this.refresh();
    }

    private setStatus(text: string, ok: boolean): void {
        this._statusText = text;
        this._statusOk = ok;
    }

    private applyStatus(): void {
        this._status.text = this._statusText;
        this._status.color = this._statusOk ? TalentUI.STATUS_OK : PANEL_COLOR.warn;
    }
}
