import { equipIcon, matIcon } from "../../../../ui/kit/Skins";
import { ITEM_TEMPLATES } from "../../../../data/Items";

/**
 * UIConst - FGUI 包名、组件 URL（和 tools/gen/fgui_pkg.py 生成的名字一致）
 */
export class UIConst {
    public static readonly PKG_COMMON = "Common";
    public static readonly PKG_BAG = "Bag";
    public static readonly PKG_CHARACTER = "Character";
    public static readonly PKG_MAIN_HUD = "MainHud";
    public static readonly PKG_DIALOG = "Dialog";
    public static readonly PKG_TALENT = "Talent";
    /** 坐骑面板（5.13） */
    public static readonly PKG_MOUNT = "Mount";
    public static readonly MOUNT_ITEM = "ui://Mount/MountItem";

    public static readonly ITEM_RENDER = "ui://Common/ItemRender";
    public static readonly MATERIAL_RENDER = "ui://Bag/MaterialRender";
    public static readonly STAT_RENDER = "ui://Character/StatRender";
    public static readonly ABILITY_RENDER = "ui://Character/AbilityRender";
    public static readonly CHOICE_RENDER = "ui://Dialog/ChoiceRender";
    public static readonly QUEST_RENDER = "ui://MainHud/QuestRender";
    public static readonly TALENT_RENDER = "ui://Talent/TalentRender";

    /** 公共包的加载路径（各界面 getExtPkgPath 带上） */
    public static readonly PATH_COMMON = "resources/ui/Common";

    /** 品质 → ItemRender 的 quality 控制器页（0 = 无品质框，素材用） */
    public static readonly QUALITY_PAGE: Readonly<Record<string, number>> = {
        white: 1, green: 2, blue: 3, purple: 4, orange: 5,
    };

    /** 装备图标：与制作页共用完整模板图标库（data/Items ITEM_TEMPLATES） */
    public static equipIcon(templateId: string): string {
        const t = Object.prototype.hasOwnProperty.call(ITEM_TEMPLATES, templateId) ? ITEM_TEMPLATES[templateId] : null;
        return t ? equipIcon(t.icon) : `ui://Common/${templateId}`;
    }

    /** 素材图标：与仓库共用完整素材图标库 */
    public static matIcon(id: string): string {
        return matIcon(id);
    }

    /** 世界能力图标：ui://Character/ab_<id>，没获得的 ab_<id>_off */
    public static abilityIcon(id: string, lit: boolean): string {
        return lit ? `ui://Character/ab_${id}` : `ui://Character/ab_${id}_off`;
    }

    /** 主界面图标：ui://MainHud/hud_<key>（tools/gen/fgui_art.py 的 MainHud 图标表） */
    public static hudIcon(key: string): string {
        return `ui://MainHud/hud_${key}`;
    }

    /** 属性图标：ui://Character/st_<属性键> */
    public static statIcon(key: string): string {
        return `ui://Character/st_${key}`;
    }
}
