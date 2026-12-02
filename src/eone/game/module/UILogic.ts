import { LogicBase } from "../../framework/logic/LogicBase";
import { UIMgr } from "../../core/ui/UIMgr";
import { FunID } from "./FunID";
import { UIConst } from "./common/UIConst";
import { ItemRender } from "./common/ItemRender";
import { MaterialRender } from "./bag/MaterialRender";
import { BagUI } from "./bag/BagUI";
import { StatRender } from "./character/StatRender";
import { AbilityRender } from "./character/AbilityRender";
import { CharacterUI } from "./character/CharacterUI";
import { MainHudUI } from "./mainhud/MainHudUI";
import { QuestRender } from "./mainhud/QuestRender";
import { DialogUI } from "./dialog/DialogUI";
import { ChoiceRender } from "./dialog/ChoiceRender";
import { TalentUI } from "./talent/TalentUI";
import { TalentRender } from "./talent/TalentRender";

/**
 * UILogic - 注册 FGUI 界面和 Render（应用启动时一次）。
 */
export class UILogic extends LogicBase {
    private static _ins: UILogic;

    public static get ins(): UILogic {
        if (!UILogic._ins) {
            UILogic._ins = new UILogic();
        }
        return UILogic._ins;
    }

    public init(): void {
        UIMgr.ins.registerUI(FunID.MAIN_HUD, MainHudUI);
        UIMgr.ins.registerUI(FunID.BAG, BagUI);
        UIMgr.ins.registerUI(FunID.CHARACTER, CharacterUI);
        UIMgr.ins.registerUI(FunID.DIALOG, DialogUI);
        UIMgr.ins.registerUI(FunID.TALENT, TalentUI);
        fgui.UIObjectFactory.setExtension(UIConst.ITEM_RENDER, ItemRender);
        fgui.UIObjectFactory.setExtension(UIConst.MATERIAL_RENDER, MaterialRender);
        fgui.UIObjectFactory.setExtension(UIConst.STAT_RENDER, StatRender);
        fgui.UIObjectFactory.setExtension(UIConst.ABILITY_RENDER, AbilityRender);
        fgui.UIObjectFactory.setExtension(UIConst.CHOICE_RENDER, ChoiceRender);
        fgui.UIObjectFactory.setExtension(UIConst.QUEST_RENDER, QuestRender);
        fgui.UIObjectFactory.setExtension(UIConst.TALENT_RENDER, TalentRender);
        this.setReady();
    }
}
