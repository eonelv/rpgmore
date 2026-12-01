import { EvtMgr } from "../EvtMgr";
import { EvtModule } from "../EvtModule";


import { UIMgr } from "./UIMgr";
import { CoreEvent } from "../CoreEvent";
import { GameConst } from "../../framework/GameConst";
import { CommonString } from "../../game/strings/CommonString";
import { StageLayout } from "./StageLayout";
import { AudioMgr } from "../AudioMgr";
import { AudioIds, ResourcesConfig } from "../../game/config/ResourcesConfig";
import { RuntimeLog } from "../../game/debug/RuntimeLog";

export enum UIStat {
    NONE = 0,
    LOADING = 1,
    ANIMING = 2,
    SHOW = 3,
    HIDDEN = 4,
    CLOSING = 5,
    CLOSED = 6
}

export enum UIType {
    UI_NONE = 0,//直接打开，不做队列等操作
    UI_MAIN = 1,//主界面UI,在主界面上的UI
    UI_DIALOG,//对话框UI,一级界面。打开一级界面时，会关闭其他一级界面
    UI_FULL,//全屏对话框UI
    UI_POPUP,//弹窗UI,打开时，会关闭其他UI。
    UI_PANEL,//面板UI,打开时，可能会让主UI显示在上层。且主按钮区域显示返回按钮。返回按钮点击，返回到上一层Panel。如果上一层为DIALOG，则显示关闭按钮
    UI_TIP,//提示UI。必须关闭才能操作其他UI。与其他Tips互斥
    UI_GUIDE,//引导UI,最上层。
}

export enum UILayer {
    UI_LAYER_NONE = 0,
    UI_LAYER_BATTLE_LINEUP = 1,//战斗阵型层（再所有元素下面）
    UI_LAYER_BATTLE_EFFECT= 2,//战斗效果层（子弹特效=在阵型层上方）
    UI_LAYER_MAIN_FULL = 3,//主界面全屏层,再主界面打开的全屏界面，显示再主界面按钮下方
    UI_LAYER_MAIN = 4,//主界面层
    UI_LAYER_HALF_DIALOG = 5,//半透明对话框层
    UI_LAYER_SPECIAL_DIALOG = 6,//特殊对话框层。放装备提示这种，介于半透明对话框和对话框之间
    UI_LAYER_DIALOG = 7,//对话框层
    UI_LAYER_POPUP = 8,//弹窗层
    UI_LAYER_MESSAGE = 9,//消息层
    UI_LAYER_GUIDE = 10,//引导层
    UI_LAYER_LOADING,//加载层
    UI_LAYER_ERROR,//错误提示层
}

export class CoreUI 
{
    private static _packages: Map<string, number> = new Map<string, number>();
    private static _waitingClearRes: Set<string> = new Set<string>();
    private static readonly PACKAGE_CLEAR_DELAY_MS : number = 1000 * 60;
    private static readonly RESIDENT_PACKAGES: Set<string> = new Set<string>([
        "Common",
        "Pinball",
    ]);
    private static _mask : Laya.Sprite = null;
    private static _maskOwner : CoreUI = null;
    private static _maskCloseTextDisplay : Laya.Text = null;
    private static readonly MASK_CLOSE_TEXT_OFFSET_Y : number = 56;
    private static readonly MASK_CLOSE_TEXT_BOTTOM_MARGIN : number = 140;
    private static readonly CLOSE_ANIM_FALLBACK_MS : number = 10000;

    /**
     * 是否显示主界面按钮为TOP
     */
    private _isMainTop : boolean = false;
    private _uiType : UIType = UIType.UI_NONE;
    private _uiLayer : UILayer = UILayer.UI_LAYER_NONE;
    protected bMaskClose : boolean = true;
    protected bNeedMask : boolean = false;
    protected bNeedAdaptLeftRight : boolean = false;
    protected bNeedAdaptByWidth : boolean = false;
    /**
     * 是否播放通用UI打开音效。
     * 默认false，只在需要的弹窗UI中手动开启（主动点开的弹窗，主界面/战斗内UI/引导等不开）。
     * 只对顶层UI（this._parent == null）生效，避免作为子Render时误触发。
     */
    protected bNeedCommonOpenSound : boolean = false;
    /**
     * 是否播放通用UI关闭音效。
     * 与 bNeedCommonOpenSound 独立控制 —— 有些UI只需要打开音效，不需要关闭音效。
     * 默认false，只对顶层UI生效。
     */
    protected bNeedCommonCloseSound : boolean = false;
    protected _maskCloseText : string | null = CommonString.maskCloseTip;
    protected _displayObject : fgui.GComponent;

    protected _parent : CoreUI;

    protected _stat : UIStat = UIStat.NONE;

    private _isOpenMask : boolean = false;
    private _isStartAnimPlaying : boolean = false;
    private _startAnimToken : number = 0;
    private _isCloseAnimPlaying : boolean = false;
    private _closeAnimToken : number = 0;
    /**
     * 与父容器的关系 - x 对应fgui.RelationType左右相关项
     */
    protected _relationTypeX : number = 0;

    /**
     * 与父容器的关系 - y对应fgui.RelationType top相关项
     */
    protected _relationTypeY : number = 0;

    /**
     * 调整距离，如果是Right_Right，那么就是右边距离.应该为负值
     */
    protected _paddingX : number = 0;

    /**
     * 调整距离
     * 如果是Bottom_Bottom，那么就是下边距离.应该为负值
     * 如果是Top_Top，那么就是上边距离.正直为向下调整
     */
    protected _paddingY : number = 0;

    protected _parentDisplayObject : fgui.GComponent;

    private _btnClose : fgui.GObject | null = null;

    //UI的功能ID，一般用于策划配置跳转或打开UI
    //大系统 + 小系统 + 功能ID。
    //例如：
    //  技能大系统为5，技能展示为1，功能ID没有FucID=5*10000 + 1*100 + 0 = 50100
    //  技能大系统为5，技能列表，功能ID1，FucID=5*10000 + 1*100 + 1 = 50101
    private _funID : number = 0;
    //UI打开时的参数。比如装备哪个技能，选中list中哪个位置
    private _openParam1 : any;
    //UI打开时的参数。比如装备哪个技能，选中list中哪个位置
    private _openParam2 : any;

    protected _selectedIndex: number = 0;

    private _closeCallback : Laya.Handler;

    /** 自动左右贴边：左侧组 */
    private _leftGroup: fgui.GGroup | null = null;
    /** 自动左右贴边：右侧组 */
    private _rightGroup: fgui.GGroup | null = null;
    /** 自动左右贴边：左侧组设计稿边距 */
    private _leftGroupMargin: number = 0;
    /** 自动左右贴边：右侧组设计稿边距 */
    private _rightGroupMargin: number = 0;

    constructor() {
        this._uiLayer = UILayer.UI_LAYER_POPUP;
        this.onInit?.();
    }

    public static hasMaskOwner(): boolean {
        return !!CoreUI._maskOwner;
    }

    
    /**
     * 
     * @param parent  父容器，如果为空，添加到UI根节点
     * @param relationTypeX 与父容器的关系，对应fgui.RelationType左右相关项
     * @param relationTypeY 与父容器的关系，对应fgui.RelationType top相关项
     * @returns 
     */
    public open(parent : CoreUI=null, relationTypeX : number = fgui.RelationType.Left_Left, relationTypeY : number = fgui.RelationType.Top_Top, paddingX:number=0, paddingY:number=0, isMask:boolean=true) {
        if (this._stat == UIStat.LOADING) {
            return;
        }
        if (this._stat == UIStat.SHOW) {
            return;
        }
        if (this._stat == UIStat.CLOSING) {
            this.finishClose();
        }
        // 通用UI打开音效：在确认是一次有效打开时立即播放，不等 loadPackage 的异步回调
        if (this.bNeedCommonOpenSound && !parent) {
            const path = ResourcesConfig.getAssetPath(AudioIds.UIOpen);
            if (path) {
                AudioMgr.ins.playSound(path);
            }
        }
        this.onStartOpen?.();
        this.bindClass();
        this._stat = UIStat.LOADING;
        this._parent = parent;
        if (parent) {
            this._parentDisplayObject = parent._displayObject;
        } else {
            this._parentDisplayObject = UIMgr.ins.getLayer(this._uiLayer);
        }
        this._relationTypeX = relationTypeX;
        this._relationTypeY = relationTypeY;
        this._paddingX = paddingX;
        this._paddingY = paddingY;
        this._isOpenMask = isMask;
        let resPath = this.getPkgPath?.();
        if (!resPath) {
            resPath = "resources/ui/" + this.getPkgName();
        }
        let extPkgPath = this.getExtPkgPath?.();
        if (extPkgPath) {
            extPkgPath.push(resPath);
            fgui.UIPackage.loadPackage(extPkgPath, Laya.Handler.create(this, this.onUILoaded));
        } else {
            fgui.UIPackage.loadPackage(resPath, Laya.Handler.create(this, this.onUILoaded));
        }
        
    }

    protected onUILoaded(pkgs?: fgui.UIPackage[] | fgui.UIPackage) : void {
        if (pkgs) {
            CoreUI.markPackagesLoaded(pkgs);
        } else {
            const pkg = fgui.UIPackage.getByName(this.getPkgName());
            if (pkg) {
                CoreUI.markPackagesLoaded(pkg);
            }
        }

        if (this._stat == UIStat.CLOSED) {
            return;
        }
        if (this._uiType == UIType.UI_NONE) {
            // throw new Error("必须在onInit中设置UI类型");
            // console.log("必须在onInit中设置UI类型");
        }
        Laya.stage.on(Laya.Event.RESIZE, this, this.onResize);
        const pkgName = this.getPkgName();
        const uiName = this.getUIName();
        const uiObject = fgui.UIPackage.createObject(pkgName, uiName);
        if (!uiObject && RuntimeLog.enabled) {
            RuntimeLog.error("[CoreUI] createObject failed", `pkg=${pkgName}`, `ui=${uiName}`);
        }
        this._displayObject = uiObject.asCom;

        if (this._displayObject) {
            const dObj = this._displayObject.displayObject;
            if (dObj) {
                if (dObj.scrollRect) {
                    dObj.scrollRect = null;
                }
            }
        }

        // this._paddingX = this._displayObject.x;
        // this._paddingY = this._displayObject.y;
        this.onUIReady?.();
        this.initLeftRightEdgeAdapt();

        this._isStartAnimPlaying = this.hasStartAnim();
        this.addMask(this._isOpenMask);
        
        if (!this._parentDisplayObject) {
            return;
        }
        this._parentDisplayObject.addChild(this._displayObject);
        this._parentDisplayObject.displayObject.addChild(this._displayObject.displayObject);
        this._displayObject.addRelation(this._parentDisplayObject, this._relationTypeX);
        this._displayObject.addRelation(this._parentDisplayObject, this._relationTypeY);
        this._btnClose = this._displayObject.getChild("btnClose");
        if (this._btnClose) {
            this._btnClose.touchable = true;
            this._btnClose.onClick(this, this.onClickClose);
        }

        // 强制同步所有子控件的 displayObject.visible 为 FairyGUI 的 visible（修复对象池复用导致的状态不一致）
        /*for (let i = 0; i < this._displayObject.numChildren; i++) {
            const child = this._displayObject.getChildAt(i);
            if (child && child.displayObject) {
                child.displayObject.visible = child.visible;
            }
        }

        // 强制同步根 displayObject 的 visible
        if (this._displayObject && this._displayObject.displayObject) {
            this._displayObject.displayObject.visible = this._displayObject.visible;
        }*/

        this.dispatchShowMainTop();

        this._stat = UIStat.SHOW;
        this.refreshMaskCloseEvent();
        this.refreshMaskCloseText();

        this._selectedIndex = this.funID % 100 - 1;
        if (this._selectedIndex == -1) {
            // this._selectedIndex = 0;
            this.resetFunID();
        }

        this.onDisplay?.();
        this.onResize();
        this.onStageReady?.();
        this.playStartAnim();
    }

    /**
     * 播放通用UI关闭音效（仅对顶层、启用 bNeedCommonCloseSound 的UI生效）
     */
    private playCommonCloseSound() : void {
        if (!this.bNeedCommonCloseSound || this._parent) {
            return;
        }
        const path = ResourcesConfig.getAssetPath(AudioIds.UIClose);
        if (path) {
            AudioMgr.ins.playSound(path);
        }
    }

    private dispatchShowMainTop() {
        if (this._isMainTop && !this._parent && (this._uiType == UIType.UI_DIALOG || this._uiType == UIType.UI_POPUP || this._uiType == UIType.UI_FULL)) {
            EvtMgr.ins.dispatch(EvtModule.CoreEvent, CoreEvent.EVT_MAIN_BOTTOM_SHOW_TOP);
        }
    }

    private playStartAnim() : void {       
        if (!this._displayObject) 
            return;
        const anim = this._displayObject.getTransition("start");
        if (anim) {
            this.prepareStartAnimLeftRightEdgeAdapt(anim);
            const startAnimToken = ++this._startAnimToken;
            this._isStartAnimPlaying = true;
            anim.play(()=>{
                this.onStartAnimComplete(startAnimToken);
            });
        }
    }

    private prepareStartAnimLeftRightEdgeAdapt(anim: fgui.Transition): void {
        if (!this.bNeedAdaptLeftRight || !this._displayObject) {
            return;
        }

        this.prepareStartAnimAdaptGroup(anim, "leftAnimGroup");
        this.prepareStartAnimAdaptGroup(anim, "rightAnimGroup");
    }

    private prepareStartAnimAdaptGroup(anim: fgui.Transition, groupName: string): void {
        const group = this._displayObject.getChild(groupName) as fgui.GGroup | null;
        if (!group || !group.data) {
            return;
        }

        const offset = this.parseStartAnimOffset(group.data);
        if (!offset) {
            return;
        }

        const startLabel = `${groupName}Start`;
        const endLabel = `${groupName}End`;
        try {
            anim.setValue(startLabel, group.x + offset.x, group.y + offset.y);
            anim.setValue(endLabel, group.x, group.y);
        } catch (err) {
            console.warn(`CoreUI: ${this.constructor.name} start动效缺少适配标签 ${startLabel}/${endLabel}`, err);
        }
    }

    private parseStartAnimOffset(data: any): { x: number, y: number } | null {
        const parts = String(data).split(",");
        if (parts.length < 2) {
            return null;
        }

        const x = Number(parts[0]);
        const y = Number(parts[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return null;
        }

        return { x, y };
    }

    private hasStartAnim(): boolean {
        return !!this._displayObject?.getTransition("start");
    }

    private playCloseAnim() : boolean {
        if (!this._displayObject) {
            return false;
        }
        const anim = this._displayObject.getTransition("close");
        if (!anim) {
            return false;
        }
        const closeAnimToken = ++this._closeAnimToken;
        this._isCloseAnimPlaying = true;
        Laya.timer.clear(this, this.onCloseAnimTimeout);
        Laya.timer.once(CoreUI.CLOSE_ANIM_FALLBACK_MS, this, this.onCloseAnimTimeout, [closeAnimToken]);
        anim.play(()=>{
            this.onCloseAnimComplete(closeAnimToken);
        });
        return true;
    }

    private onStartAnimComplete(token: number): void {
        if (token !== this._startAnimToken) {
            return;
        }
        this._isStartAnimPlaying = false;
        this.refreshMaskCloseEvent();
        this.refreshMaskCloseText();
        this.onStartPlayComplete?.();
    }

    private onCloseAnimComplete(token: number): void {
        if (token !== this._closeAnimToken) {
            return;
        }
        Laya.timer.clear(this, this.onCloseAnimTimeout);
        this._isCloseAnimPlaying = false;
        this.finishClose();
    }

    private onCloseAnimTimeout(token: number): void {
        if (token !== this._closeAnimToken || !this._isCloseAnimPlaying) {
            return;
        }
        this.finishClose();
    }

    /**
     * 打开特效播放完毕回调
     */
    protected onStartPlayComplete?() : void;

    public static ensureMaskDisplay(): void {
        if (!CoreUI._mask) {
            CoreUI._mask = new Laya.Sprite();
        }

        CoreUI._mask.hitArea = new Laya.Rectangle(0, 0, Laya.stage.width, Laya.stage.height);
        CoreUI._mask.graphics.clear();
        CoreUI._mask.graphics.drawRect(0, 0, Laya.stage.width, Laya.stage.height, "#1b1d20");

        if (!CoreUI._maskCloseTextDisplay) {
            CoreUI._maskCloseTextDisplay = new Laya.Text();
            CoreUI._maskCloseTextDisplay.mouseEnabled = false;
            CoreUI._maskCloseTextDisplay.width = Laya.stage.width;
            CoreUI._maskCloseTextDisplay.height = 40;
            CoreUI._maskCloseTextDisplay.fontSize = 26;
            CoreUI._maskCloseTextDisplay.bold = true;
            CoreUI._maskCloseTextDisplay.color = "#FFFFFF";
            CoreUI._maskCloseTextDisplay.stroke = 2;
            CoreUI._maskCloseTextDisplay.strokeColor = "#30261D";
            CoreUI._maskCloseTextDisplay.align = "center";
            CoreUI._maskCloseTextDisplay.valign = "middle";
            CoreUI._maskCloseTextDisplay.alpha = 0.92;
        } else {
            CoreUI._maskCloseTextDisplay.width = Laya.stage.width;
        }
    }

    private hideMaskCloseText(): void {
        if (!CoreUI._maskCloseTextDisplay) {
            return;
        }
        if (CoreUI._maskOwner && CoreUI._maskOwner !== this) {
            return;
        }
        CoreUI._maskCloseTextDisplay.text = "";
        CoreUI._maskCloseTextDisplay.visible = false;
        CoreUI._maskCloseTextDisplay.removeSelf();
    }

    private refreshMaskCloseText(): void {
        if (!CoreUI._maskCloseTextDisplay) {
            return;
        }
        if (CoreUI._maskOwner !== this) {
            return;
        }
        if (!this._parentDisplayObject || !this._displayObject || !this.bNeedMask || !this.canMaskCloseNow() || !this._isOpenMask || this._parent) {
            this.hideMaskCloseText();
            return;
        }

        const text = this._maskCloseText ? this._maskCloseText.trim() : "";
        if (!text) {
            this.hideMaskCloseText();
            return;
        }

        const textDisplay = CoreUI._maskCloseTextDisplay;
        textDisplay.text = text;
        textDisplay.width = Laya.stage.width;
        textDisplay.x = 0;

        const preferY = this._displayObject.y + this._displayObject.height + CoreUI.MASK_CLOSE_TEXT_OFFSET_Y;
        const maxY = Math.max(0, Laya.stage.height - CoreUI.MASK_CLOSE_TEXT_BOTTOM_MARGIN);
        textDisplay.y = Math.min(preferY, maxY);
        textDisplay.visible = true;

        const container = this._parentDisplayObject.displayObject;
        container.addChild(textDisplay);

        const display = this._displayObject.displayObject;
        if (display && display.parent === container) {
            const displayIndex = container.getChildIndex(display);
            container.setChildIndex(textDisplay, displayIndex);
        }
    }

    public addMask(isOpenMask:boolean) {
        this._isOpenMask = isOpenMask;
        if (!this.bNeedMask || !isOpenMask) {
            if (CoreUI._maskOwner === this) {
                this.hideMaskCloseText();
                CoreUI._mask?.removeSelf();
                CoreUI._maskOwner = null;
            }
            return;
        }
        if (this._parent) {
            if (CoreUI._maskOwner === this) {
                this.hideMaskCloseText();
                CoreUI._mask?.removeSelf();
                CoreUI._maskOwner = null;
            }
            return;
        }
        CoreUI.ensureMaskDisplay();
        CoreUI._mask.alpha = 0.88;  
        this._parentDisplayObject.displayObject.addChild(CoreUI._mask);
        CoreUI._maskOwner = this;
        this.refreshMaskCloseEvent();
        if (this._stat == UIStat.SHOW) {
            this._parentDisplayObject.displayObject.addChild(this._displayObject.displayObject);
            this.dispatchShowMainTop();
        }
        this.refreshMaskCloseText();
    }

    public resetFunID()
    {
        this.funID = Math.floor(this.funID / 100) * 100 + this._selectedIndex + 1;
    }

    public onResize() {
        if (this._displayObject) {
            if (this._displayObject.displayObject && this._displayObject.displayObject.scrollRect) {
                this._displayObject.displayObject.scrollRect = null;
            }
            const parentWidth = this._parentDisplayObject ? this._parentDisplayObject.width : 0;
            const parentHeight = this._parentDisplayObject ? this._parentDisplayObject.height : 0;
            const layoutWidth = this._parent ? parentWidth : Number(Laya.stage?.width || parentWidth || 0);
            const layoutHeight = this._parent ? parentHeight : Number(Laya.stage?.height || parentHeight || 0);
            const contentRect = this._parent
                ? { x: 0, y: 0, width: layoutWidth, height: layoutHeight }
                : StageLayout.getContentRect(layoutWidth, layoutHeight);
            const displayScale = this.resolveDisplayScale(layoutWidth);
            this._displayObject.setScale(displayScale, displayScale);
            const displayWidth = this._displayObject.width * displayScale;
            const displayHeight = this._displayObject.height * displayScale;

            if (this._relationTypeX == fgui.RelationType.Left_Left) {
                this._displayObject.x = contentRect.x;
            }
            if (this._relationTypeX == fgui.RelationType.Left_Center) {
                this._displayObject.x = contentRect.x + contentRect.width / 2;
            }
            if (this._relationTypeX == fgui.RelationType.Left_Right) {
                this._displayObject.x = contentRect.x + contentRect.width;
            }
            if (this._relationTypeX == fgui.RelationType.Center_Center) {
                this._displayObject.x = contentRect.x + contentRect.width * 0.5 - displayWidth * (0.5 - this._displayObject.pivotX);
            }

            if (this._relationTypeX == fgui.RelationType.Right_Left) {
                this._displayObject.x = contentRect.x - displayWidth;
            }
            if (this._relationTypeX  == fgui.RelationType.Right_Center) {
                this._displayObject.x = contentRect.x + contentRect.width / 2 - displayWidth;
            }
            if (this._relationTypeX == fgui.RelationType.Right_Right) {
                this._displayObject.x = contentRect.x + contentRect.width - displayWidth;
            }

            if (this._relationTypeY == fgui.RelationType.Top_Top) {
                this._displayObject.y = 0;
            }
            if (this._relationTypeY == fgui.RelationType.Top_Middle) {
                this._displayObject.y = layoutHeight / 2;
            }
            if (this._relationTypeY == fgui.RelationType.Top_Bottom) {
                this._displayObject.y = layoutHeight;
            }
            if (this._relationTypeY == fgui.RelationType.Middle_Middle) {
                this._displayObject.y = layoutHeight / 2 - displayHeight * (0.5 - this._displayObject.pivotY);
            }
            if (this._relationTypeY == fgui.RelationType.Bottom_Top) {
                this._displayObject.y = -displayHeight;
            }
            if (this._relationTypeY == fgui.RelationType.Bottom_Middle) {
                this._displayObject.y = layoutHeight / 2 - displayHeight;
            }
            if (this._relationTypeY == fgui.RelationType.Bottom_Bottom) {
                this._displayObject.y = layoutHeight - (1 - this._displayObject.pivotY) * displayHeight;
            }
            this._displayObject.x += this._paddingX;
            this._displayObject.y += this._paddingY;
            this.applyLeftRightEdgeAdapt();
            if (this.bNeedMask && this._isOpenMask && !this._parent) {
                CoreUI.ensureMaskDisplay();
            }
            this.refreshMaskCloseText();
        }
    }

    /**
     * 计算当前界面的整体缩放倍率
     * 开启按宽度适配时，界面按有效内容宽度相对设计宽做等比缩放
     */
    private resolveDisplayScale(layoutWidth: number): number {
        if (this._parent || !this.bNeedAdaptByWidth) {
            return 1;
        }

        const effectiveWidth = StageLayout.getContentWidth(layoutWidth);
        if (effectiveWidth <= 0 || GameConst.DESIGN_WIDTH <= 0) {
            return 1;
        }

        return effectiveWidth / GameConst.DESIGN_WIDTH;
    }

    /**
     * 初始化自动左右贴边数据
     */
    private initLeftRightEdgeAdapt(): void {
        this._leftGroup = null;
        this._rightGroup = null;
        this._leftGroupMargin = 0;
        this._rightGroupMargin = 0;

        if (!this.bNeedAdaptLeftRight || !this._displayObject) {
            return;
        }

        this._leftGroup = this._displayObject.getChild("leftGroup") as fgui.GGroup;
        this._rightGroup = this._displayObject.getChild("rightGroup") as fgui.GGroup;

        // 强制立即计算 group bounds，避免 callLater 延迟导致 width 不正确
        if (this._leftGroup) {
            this._leftGroup.ensureBoundsCorrect();
            this._leftGroupMargin = this._leftGroup.x;
        }
        if (this._rightGroup) {
            this._rightGroup.ensureBoundsCorrect();
            this._rightGroupMargin = GameConst.DESIGN_WIDTH - this._rightGroup.x - this._rightGroup.width;
        }

        if (!this._leftGroup && !this._rightGroup) {
            console.warn(`CoreUI: ${this.constructor.name} 开启 needAdaptLeftRight，但未找到 leftGroup 或 rightGroup`);
        }
    }

    /**
     * 应用自动左右贴边
     */
    private applyLeftRightEdgeAdapt(): void {
        if (!this.bNeedAdaptLeftRight || this.bNeedAdaptByWidth) {
            return;
        }

        const screenWidth = Laya.stage.width;
        const designWidth = GameConst.DESIGN_WIDTH;
        const effectiveWidth = StageLayout.getContentWidth(screenWidth);
        const adaptOffset = (effectiveWidth - designWidth) / 2;

        if (this._leftGroup) {
            this._leftGroup.ensureBoundsCorrect();
            this._leftGroup.x = this._leftGroupMargin - adaptOffset;
        }
        if (this._rightGroup) {
            this._rightGroup.ensureBoundsCorrect();
            this._rightGroup.x = designWidth + adaptOffset - this._rightGroupMargin - this._rightGroup.width;
        }
    }

    protected bindClass():void
    {

    }

    protected onStartOpen?() : void;

    public onReopen() : void {
    }

    public addChild(child : CoreUI) {
        this._displayObject.addChild(child._displayObject);
    }

    public removeChild(child : CoreUI) {
        child._displayObject.removeFromParent();
    }

    public hide() {
        if (this._displayObject) {
            this._displayObject.visible = false;
        }
        
        this._stat = UIStat.HIDDEN;
    }

    public show() {
        if (this._displayObject) {
            this._displayObject.visible = true;
        }
        this._stat = UIStat.SHOW;
    }

    public get stat() : UIStat {
        return this._stat;
    }

    public isOpenning() : boolean {
        return this._stat == UIStat.SHOW;
    }

    public isHidden() : boolean {
        return this._stat == UIStat.HIDDEN;
    }

    public onClickClose() {
        if (this.funID > 0)
        {
            UIMgr.ins.closeUI(Math.floor(this.funID / 100) * 100);
        }
        else
        {
            this.close();
        }
    }

    private onMaskClickClose(): void {
        const canClose = this.canMaskCloseNow();
        if (!canClose) {
            return;
        }
        this.onClickClose();
    }

    public close() {
        if (this._stat == UIStat.CLOSED || this._stat == UIStat.CLOSING) {
            return;
        }
        this.playCommonCloseSound();
        this.beginClose();
        if (this.playCloseAnim()) {
            return;
        }
        this.finishClose();
    }

    private beginClose(): void {
        this._stat = UIStat.CLOSING;
        this._isStartAnimPlaying = false;
        this._startAnimToken++;
        this._displayObject?.getTransition("start")?.stop(false, false);
        this.hideMaskCloseText();
        this.refreshMaskCloseEvent();
        this.onRemoved?.();
        if (this._btnClose) {
            this._btnClose.offClick(this, this.onClickClose);
            this._btnClose = null;
        }
    }

    private finishClose(): void {
        if (this._stat == UIStat.CLOSED) {
            return;
        }
        Laya.timer.clear(this, this.onCloseAnimTimeout);
        if (this._isCloseAnimPlaying) {
            this._displayObject?.getTransition("close")?.stop(false, false);
        }
        this._isCloseAnimPlaying = false;
        this._closeAnimToken++;
        if (this._displayObject) {
            // ⚠️ 关键：在 removeFromParent 之前清理所有事件监听，避免 DISPLAY/UNDISPLAY 事件触发 undefined callback 错误
            // 有些fgui的BUG比如input框再回收的时候没有取消某些事件的监听的可以通过这个方法定位，检查开启时候是否还有报错，然后到自己的UI中去取消监听
            //this.cleanupEventsRecursive(this._displayObject);

            this._displayObject.removeFromParent();

            // ⚠️ 关键：在 release 之前清理所有 filters，避免 ColorEffect2D 错误
            //this.cleanupFiltersRecursive(this._displayObject);

            this._displayObject.release();
            this._displayObject = null;
        }
        this._leftGroup = null;
        this._rightGroup = null;
       
        this._parent = null;
        this._stat = UIStat.CLOSED;
        const ownsMask = CoreUI._maskOwner === this;
        this._isOpenMask = false;
        
        if (ownsMask) {
            this.hideMaskCloseText();
            if (CoreUI._mask && CoreUI._mask.parent) {
                CoreUI._mask.off(Laya.Event.CLICK, this, this.onMaskClickClose);
                CoreUI._mask.removeSelf();
            }
            CoreUI._maskOwner = null;
            UIMgr.ins.restoreTopMaskUI();
        }
        this._isStartAnimPlaying = false;
        this._startAnimToken++;
        Laya.stage.off(Laya.Event.RESIZE, this, this.onResize);
        this._closeCallback?.run();
        this._closeCallback = null;
        if (this.needClearRes?.()) {
            CoreUI._waitingClearRes.add(this.getPkgName());
        }
        CoreUI.removeAllPackages();
    }

    /**
     * UI的功能ID，一般用于策划配置跳转或打开UI
     */
    public set funID(value : number) {
        this._funID = value;
    }

    public get funID() : number {
        return this._funID;
    }
    
    public get openParam1() : any {
        return this._openParam1;
    }

    /**
     * UI打开时的参数。比如装备哪个技能，选中list中哪个位置
     */
    public set openParam1(value : any) {
        this._openParam1 = value;
    }

    public get openParam2() : any {
        return this._openParam2;
    }

    /**
     * UI打开时的参数。比如装备哪个技能，选中list中哪个位置
     */
    public set openParam2(value : any) {
        this._openParam2 = value;
    }

    public set closeCallback(value : Laya.Handler) {
        this._closeCallback = value;
    }

    public get closeCallback() : Laya.Handler {
        return this._closeCallback;
    }

    public set relationTypeX(value : fgui.RelationType) {
        this._relationTypeX = value;
    }

    public get relationTypeX() : fgui.RelationType {
        return this._relationTypeX;
    }

    public set relationTypeY(value : fgui.RelationType) {
        this._relationTypeY = value;
    }

    public get relationTypeY() : fgui.RelationType {
        return this._relationTypeY; 
    }

    public get displayObject() : fgui.GComponent {
        return this._displayObject;
    }

    public set paddingX(value : number) {
        this._paddingX = value;
    }

    public get paddingX() : number {
        return this._paddingX;
    }

    public set paddingY(value : number) {
        this._paddingY = value;
    }

    public get paddingY() : number {
        return this._paddingY;
    }

    public get uiType() : UIType {
        return this._uiType;
    }

    public set uiType(value : UIType) {
        this._uiType = value;
    }

    public get uiLayer() : UILayer {
        return this._uiLayer;
    }

    public set uiLayer(value : UILayer) {
        this._uiLayer = value;
    }

    public get isMainTop() : boolean {
        return this._isMainTop;
    }

    public set isMainTop(value : boolean) {
        this._isMainTop = value;
    }

    public get needMask() : boolean {
        return this.bNeedMask;
    }

    public set needMask(value : boolean) {
        this.bNeedMask = value;
        if (!value) {
            this.hideMaskCloseText();
        } else {
            this.refreshMaskCloseText();
        }
    }

    public get maskCloseText() : string | null {
        return this._maskCloseText;
    }

    public set maskCloseText(value : string | null) {
        this._maskCloseText = value;
        this.refreshMaskCloseText();
    }

    public get needAdaptLeftRight() : boolean {
        return this.bNeedAdaptLeftRight;
    }

    public set needAdaptLeftRight(value : boolean) {
        this.bNeedAdaptLeftRight = value;
    }

    public get needAdaptByWidth() : boolean {
        return this.bNeedAdaptByWidth;
    }

    public set needAdaptByWidth(value : boolean) {
        this.bNeedAdaptByWidth = value;
    }

    // 设置mask透明度，需要再onDisplay调用 否则会被addMask覆盖
    public set maskAlpha(value : number) {
        if (CoreUI._maskOwner === this && CoreUI._mask) {
            CoreUI._mask.alpha = value;
        }
    }

    /**
     * 重新绑定遮罩事件
     * @param canClose 是否允许点击遮罩关闭界面
     */
    protected rebindMaskEvent(canClose: boolean): void {
        this.bMaskClose = canClose;
        this.refreshMaskCloseEvent();
        this.refreshMaskCloseText();
    }

    private canMaskCloseNow(): boolean {
        return this.bMaskClose && this._stat == UIStat.SHOW && !this._isCloseAnimPlaying;
    }

    private refreshMaskCloseEvent(): void {
        if (CoreUI._maskOwner === this && CoreUI._mask) {
            CoreUI._mask.offAll(Laya.Event.CLICK);
            if (this.canMaskCloseNow()) {
                CoreUI._mask.on(Laya.Event.CLICK, this, this.onMaskClickClose);
            }
        }
    }

    protected onInit?() : void;

    /**
     * UI加载完成，已经创建完DisplayObject
     */
    protected onUIReady?() : void;
    /**
     * 返回资源路径
     */
    protected getPkgPath?() : string;

    /**
     * 返回包名
     */
    protected getPkgName?() : string;

    /**
     * 返回UI名
     */
    protected getUIName?() : string;

    /**
     * 被添加到其他容器时调用
     */
    protected onDisplay?() : void;

    /**
     * 被添加到其他容器时调用
     */
    protected onStageReady?() : void;

    /**
     * 被移除时调用
     */
    protected onRemoved?() : void;

    /**
     * 获取扩展包路径
     */
    protected getExtPkgPath?() : string[];

    public updateInfo?(info?:any) : void;

    protected needClearRes() : boolean
    {
        return false;
    }

    public static markPackagesLoaded(pkgs: fgui.UIPackage[] | fgui.UIPackage): void {
        if (Array.isArray(pkgs)) {
            for (const pkg of pkgs) {
                CoreUI.markPackageLoaded(pkg);
            }
            return;
        }

        CoreUI.markPackageLoaded(pkgs);
    }

    public static markPackageLoaded(pkg: fgui.UIPackage): void {
        if (!pkg || !pkg.name) {
            return;
        }

        CoreUI._packages.set(pkg.name, Date.now());
        CoreUI._waitingClearRes.delete(pkg.name);
    }

    public static isResidentPackage(pkgName: string): boolean {
        return CoreUI.RESIDENT_PACKAGES.has(pkgName);
    }

    public static clearPackageRes(pkgName: string): boolean {
        if (!pkgName || CoreUI.isResidentPackage(pkgName)) {
            return false;
        }

        const pkg = fgui.UIPackage.getByName(pkgName);
        if (!pkg) {
            return true;
        }

        let hasLoadedAtlas = false;
        for (const item of pkg.getItems()) {
            if (item.type !== fgui.PackageItemType.Atlas || !item.texture) {
                continue;
            }

            hasLoadedAtlas = true;
            const bitmap = item.texture.bitmap;
            if (bitmap && bitmap.referenceCount > 0) {
                return false;
            }
        }

        if (!hasLoadedAtlas) {
            return false;
        }

        fgui.UIPackage.removePackage(pkgName);
        Laya.loader.clearRes("resources/ui/" + pkgName + ".fui");
        return true;
    }

    public static removeAllPackages(): void {
        for (const pkgName of CoreUI._waitingClearRes) {
            if (CoreUI.clearPackageRes(pkgName)) {
                CoreUI._packages.delete(pkgName);
            }
        }
        CoreUI._waitingClearRes.clear();

        const clearPkgNames: string[] = [];
        const now = Date.now();
        for (const [pkgName, time] of CoreUI._packages) {
            if (CoreUI.isResidentPackage(pkgName)) {
                continue;
            }
            if (!time || now - time < CoreUI.PACKAGE_CLEAR_DELAY_MS) {
                continue;
            }
            if (CoreUI.clearPackageRes(pkgName)) {
                clearPkgNames.push(pkgName);
            }
        }

        for (const pkgName of clearPkgNames) {
            CoreUI._packages.delete(pkgName);
        }
    }

    /**
     * 递归清理 FairyGUI 组件及其子组件的 filters
     * ⚠️ 关键：避免 ColorEffect2D 被销毁后访问导致的错误
     * @param component FairyGUI 组件
     */
    private cleanupFiltersRecursive(component: fgui.GComponent): void {
        if (!component) {
            return;
        }

        // 清理当前组件的 displayObject filters
        if (component.displayObject && component.displayObject.filters) {
            component.displayObject.filters = null;
        }

        // 递归清理所有子组件
        if (component.numChildren > 0) {
            for (let i = 0; i < component.numChildren; i++) {
                const child = component.getChildAt(i);
                if (child) {
                    // 清理子组件的 displayObject filters
                    if (child.displayObject && child.displayObject.filters) {
                        child.displayObject.filters = null;
                    }

                    // 如果子组件也是 GComponent，递归清理
                    if (child instanceof fgui.GComponent) {
                        this.cleanupFiltersRecursive(child as fgui.GComponent);
                    }
                }
            }
        }
    }

    /**
     * 递归清理 FairyGUI 组件及其子组件的所有事件监听
     * ⚠️ 关键：避免在 removeFromParent 时触发 DISPLAY/UNDISPLAY 事件导致的 undefined callback 错误
     * @param component FairyGUI 组件
     */
    private cleanupEventsRecursive(component: fgui.GComponent): void {
        if (!component) {
            return;
        }

        // 清理当前组件的 displayObject 所有事件
        if (component.displayObject) {
            component.displayObject.offAll();
        }

        // 递归清理所有子组件
        if (component.numChildren > 0) {
            for (let i = 0; i < component.numChildren; i++) {
                const child = component.getChildAt(i);
                if (child) {
                    // 清理子组件的 displayObject 所有事件
                    if (child.displayObject) {
                        child.displayObject.offAll();
                    }

                    // 如果子组件也是 GComponent，递归清理
                    if (child instanceof fgui.GComponent) {
                        this.cleanupEventsRecursive(child as fgui.GComponent);
                    }
                }
            }
        }
    }
}
