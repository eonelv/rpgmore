/**
 * UIString - FGUI 界面用到的动态文字（背包、角色、主界面）。
 * 固定文字（页签名、按钮名、小标题）写在 FGUI 组件 XML 里（tools/gen/fgui_pkg.py），这里只放代码拼出来的。
 */
export class UIString {
    /** 等级角标：Lv%1 */
    public static readonly LV = "Lv";
    /** 已装备角标 */
    public static readonly EQUIPPED_TAG = "装";
    /** 背包容量：容量 %1 / %2 */
    public static readonly BAG_COUNT = "容量 [color=#ece4d0]%1[/color] / %2";
    /** 详情框：没选中 */
    public static readonly PICK_ITEM = "点格子查看装备";
    /** 详情框：装备栏没选中 */
    public static readonly PICK_SLOT = "点装备栏查看装备";
    /** 详情框：装备栏空 */
    public static readonly SLOT_EMPTY = "%1：空";
    /** 装备成功 */
    public static readonly EQUIPPED = "已装备到%1：%2";
    /** 卸下成功 */
    public static readonly UNEQUIPPED = "已卸下：%1";
    /** 世界能力小标题后面的计数 */
    public static readonly ABILITY_HEAD = "世界能力  [size=12][color=#a59f8e]%1 / %2[/color][/size]";
    /** 世界能力：没获得 */
    public static readonly ABILITY_UNKNOWN = "？";
    /** 角色名一行：名字 + 等级 */
    public static readonly NAME_LINE = "[size=20][color=#f1e2b4]%1[/color][/size]  [color=#a59f8e]Lv %2[/color]";
    /** 角色名（还没有起名系统） */
    public static readonly HERO_NAME = "无名游侠";
    /** 素材已满 */
    public static readonly MAT_FULL = "已满";
    /** 素材的产地 */
    public static readonly MAT_AREA = "%1";
    /** 稀有素材 */
    public static readonly MAT_RARE = "%1 · 稀有";
    /** 元素增伤的名字（属性键 → 名字） */
    public static readonly ELEM_NAMES: Readonly<Record<string, string>> = {
        windDmg: "风伤", fireDmg: "火伤", iceDmg: "冰伤", thunderDmg: "雷伤",
    };
    /** 元素伤害没有加成时 */
    public static readonly NONE_VALUE = "—";

    /** 对话：继续提示（电脑、手机） */
    public static readonly DIALOG_CLICK = "点击继续";
    public static readonly DIALOG_TAP = "轻点继续";
    /** 对话：回顾时的提示 */
    public static readonly DIALOG_BACK = "点击返回";
    /** 对话回顾里主角的名字 */
    public static readonly DIALOG_PLAYER = "你";

    /** 主界面：生命条上的数字、倒下 */
    public static readonly HUD_HP = "%1/%2";
    public static readonly HUD_DEAD = "倒下";
    /** 主界面：经验百分比 */
    public static readonly HUD_EXP_PCT = "%1%";
    /** 主界面：技能未开放时写开放等级 */
    public static readonly HUD_LV_REQ = "Lv%1";
    /** 主界面：大地图打开时地名牌上的字（点它收起） */
    public static readonly HUD_CLOSE_MAP = "收起地图";
    /** 主界面：空技能槽 */
    public static readonly HUD_EMPTY_SLOT = "空";
    /** 主界面：滑翔、攀爬的操作提示（5.17）。%1 是空格键（手机写"翻滚键"） */
    public static readonly HUD_LOCO_GLIDE_OPEN = "%1  展开滑翔";
    public static readonly HUD_LOCO_GLIDE_CLOSE = "%1  收起滑翔";
    public static readonly HUD_LOCO_CLIMB = "%1  向上蹬墙";
    public static readonly HUD_LOCO_CLIMB_TIRED = "灵息不足，不能蹬墙";
    public static readonly HUD_LOCO_KEY_TOUCH = "翻滚键";

    /** 把 %1 %2 … 换成参数 */
    public static fmt(s: string, ...args: (string | number)[]): string {
        return s.replace(/%(\d)/g, (m, i) => {
            const v = args[Number(i) - 1];
            return v === undefined ? m : String(v);
        });
    }
}
