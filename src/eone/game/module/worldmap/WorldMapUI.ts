import { bindFrame } from "../common/Illustration";
import { CoreUI, UILayer, UIType } from "../../../core/ui/CoreUI";
import { UIConst } from "../common/UIConst";
import { bigMapRect } from "../../../../ui/HudData";
import { WorldMapHost } from "./WorldMapHost";

/**
 * WorldMapUI - 大地图（WorldMap/WorldMapUI）：和背包一样是对话框层的 FGUI 界面，盖在主界面上面。
 *
 * - 地图内容由 ui/Minimap 画（bigView），界面只给一个带边框的框（mapHolder），把 bigView 放进去，
 *   打开和改大小时告诉 Minimap 地图在舞台上的位置和边长（点击寻路、点风铃石传送要用）。
 * - 地图边长 = min(W, H) − 80（ui/HudData 的 bigMapRect），框四周各留 PAD 像素。
 * - 和其他界面一样有背景遮罩（点遮罩关闭），但不暂停游戏（风铃石传送要读条）：点地图寻路、点风铃石传送照常走 PlayerInput；
 *   地图以外的点击不寻路、手机按钮和摇杆不响应，由组装根判断（blocked、TouchControls.covered）。
 * - M 键、点地名牌、右上角关闭按钮、点遮罩、Esc 关闭。
 */
export class WorldMapUI extends CoreUI {
    /** 地图框到界面边的距离（和 WorldMapUI.xml 里 mapHolder 的位置一致） */
    private static readonly PAD = 12;

    private _holder: fgui.GObject;

    protected onInit(): void {
        this.uiType = UIType.UI_DIALOG;
        this.uiLayer = UILayer.UI_LAYER_DIALOG;
        this.bNeedMask = true;
        this.bMaskClose = true;
        this.maskCloseText = null;
    }

    protected getPkgName(): string {
        return WorldMapHost.PKG;
    }

    protected getUIName(): string {
        return "WorldMapUI";
    }

    protected getExtPkgPath(): string[] {
        return [UIConst.PATH_COMMON];
    }

    protected onDisplay(): void {
        this._holder = this._displayObject.getChild("mapHolder");
        const deps = WorldMapHost.deps;
        if (!deps) {
            return;
        }
        // 挂在地图框（graph）的显示对象下面：画在框的底色上，关闭按钮还在上面；不进 FGUI 的子对象列表
        const view = deps.map.bigView;
        this._holder.displayObject.addChild(view);
        view.pos(0, 0);
    }

    public onResize(): void {
        super.onResize();
        const ui = this._displayObject;
        const deps = WorldMapHost.deps;
        if (!ui || !this._holder || !deps) {
            return;
        }
        const W = Laya.stage.width;
        const H = Laya.stage.height;
        const r = bigMapRect(W, H);
        const pad = WorldMapUI.PAD;
        ui.setScale(1, 1);
        ui.setSize(r.w + pad * 2, r.h + pad * 2);
        ui.setXY(Math.round(r.x - pad), Math.round(r.y - pad));
        bindFrame(ui);
        const g = this._holder.localToGlobal(0, 0);
        deps.map.openBig(g.x, g.y, Math.round(this._holder.width));
    }

    protected onRemoved(): void {
        const deps = WorldMapHost.deps;
        if (deps) {
            deps.map.bigView.removeSelf();
            deps.map.closeBig();
        }
        this._holder = null;
    }
}
