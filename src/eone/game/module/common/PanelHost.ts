import { PANEL_COLOR, AbilitiesView, InventoryView, ItemRules, PanelStats, TextLine } from "../../../../ui/panels/PanelData";

/**
 * PanelDeps - 背包、角色界面要读的数据（组装根 Game.ts 注入，结构接口见 ui/panels/PanelData）。
 * 这样 eone/game 的界面不 import 玩法代码，和旧面板（ui/panels）用同一套接口和纯逻辑。
 */
export interface PanelDeps {
    inv: InventoryView;
    rules: ItemRules;
    gold: { readonly gold: number };
    stats: () => PanelStats;
    level: () => number;
    abilities: AbilitiesView | null;
    /** 是否触屏（触屏用长按代替悬停看对比） */
    touch: boolean;
}

/**
 * PanelHost - 界面和组装根之间的连接：数据来源、打开关闭回调。
 * 组装根在启动时设 deps 和 onOpen / onClose（暂停、挡输入），界面打开关闭时调用。
 */
export class PanelHost {
    public static deps: PanelDeps | null = null;
    /** 界面打开时调用（key 区分是哪个界面，组装根用来暂停、挡输入） */
    public static onOpen: (key: string) => void = () => { };
    /** 界面关闭时调用 */
    public static onClose: (key: string) => void = () => { };

    /** 面板离舞台边缘至少留多少像素 */
    private static readonly MARGIN = 24;

    /**
     * 面板放不下舞台时等比缩小并居中（竖屏手机：舞台 422×750，面板 1000×640）。
     * 在 CoreUI.onResize 之后调用，覆盖它算出的位置
     */
    public static fit(view: fgui.GComponent): void {
        if (!view) {
            return;
        }
        const W = Laya.stage.width;
        const H = Laya.stage.height;
        const m = PanelHost.MARGIN;
        const s = Math.min(1.12, (W - m * 2) / view.width, (H - m * 2 - 18) / view.height);
        view.setScale(s, s);
        view.setXY(Math.round((W - view.width * s) / 2), Math.round((H - view.height * s) / 2 + 9));
    }

    /** 纸页上的说明使用深墨，悬浮比较框仍采用深底浅字。 */
    public static paper(lines: readonly TextLine[]): string {
        return PanelHost.ubb(lines.map(({ text, color }) => ({
            text, color: color === PANEL_COLOR.up ? "#35701a" :
                color === PANEL_COLOR.down || color === PANEL_COLOR.warn ? "#b82319" :
                color === PANEL_COLOR.dim ? "#794728" : "#482617",
        })));
    }

    public static ink(field: fgui.GTextField): void {
        field.stroke = 0;
        field.color = "#482617";
    }

    /** TextLine 列表 → UBB 文字（一行一条，带颜色） */
    public static ubb(lines: readonly TextLine[]): string {
        const out: string[] = [];
        for (const l of lines) {
            out.push(`[color=${l.color}]${PanelHost.escape(l.text)}[/color]`);
        }
        return out.join("\n");
    }

    /** UBB 里的方括号转义（装备名、词条里不会出现，防御一下） */
    private static escape(s: string): string {
        return s.replace(/\[/g, "［").replace(/\]/g, "］");
    }
}
