import { CoreEvent } from "../CoreEvent";
import { EvtMgr } from "../EvtMgr";
import { EvtModule } from "../EvtModule";
import { CoreUI, UILayer, UIStat, UIType } from "./CoreUI";

export class UIMgr
{
    private static _instance : UIMgr;
    public static get ins() : UIMgr {
        if (!UIMgr._instance) {
            UIMgr._instance = new UIMgr();
        }
        return UIMgr._instance;
    }

    /**
     * 游戏场景层（Laya.Scene），位于所有 FairyGUI 层下方。
     * 2D 物理世界挂在 Scene 上（Physics2DWorldManager 是 Scene 的组件管理器），
     * 弹珠台的刚体节点必须放在这个 Scene 子树里。
     */
    public gameScene : Laya.Scene;
    private _laysers : Map<UILayer, fgui.GComponent> = new Map<UILayer, fgui.GComponent>();
    private _inited: boolean = false;
    private _loadingUIInited: boolean = false;

    private allUIs : Map<number, CoreUI> = new Map<number, CoreUI>();
    private uiClz : Map<number, any> = new Map<number, any>();
    private openedUI : number[] = [];
    private tips : CoreUI = null;

    public init() 
    {
        if (this._inited) {
            return;
        }
        this._inited = true;
        // if (this.loadingUI)
        // {
        //     this.loadingUI.removeSelf();
        // }
        // else
        // {
        //     this.loadingUI = new Laya.Sprite();
        // }
        // Laya.stage.addChild(this.loadingUI);
        Laya.stage.on(Laya.Event.RESIZE, this, this.onResize);
    }

    private onResize()
    {
        const stageWidth = Number(Laya.stage?.width || 0);
        const stageHeight = Number(Laya.stage?.height || 0);
        // if (this.loadingUI) {
        //     this.loadingUI.width = stageWidth;
        //     this.loadingUI.height = stageHeight;
        // }
        for (const layer of this._laysers.keys()) {
            const layerObj = this._laysers.get(layer);
            layerObj.width = stageWidth;
            layerObj.height = stageHeight;
        }
    }
    
    public initLoadingUI()
    {
        if (this._loadingUIInited) {
            return;
        }
        this._loadingUIInited = true;
        this.init();

        this.gameScene = new Laya.Scene();
        this.gameScene.name = "GameScene";
        this.gameScene.mouseThrough = true;
        Laya.stage.addChild(this.gameScene);
        Laya.stage.addChild(fgui.GRoot.inst.displayObject);

        const layers = Object.keys(UILayer as any).map((key:any) => 
        {
            const value = UILayer[key as keyof typeof UILayer];
            if (!value) {
                return;
            }
            if (typeof value !== 'number') {
                return;
            }
            return value;
        });
        // UILayer 已经出现两位数层级，默认 sort() 会按字符串排序，导致 Guide 层被压到中下层。
        layers.sort((a, b) => a - b);
        const stageWidth = Number(Laya.stage?.width || 0);
        const stageHeight = Number(Laya.stage?.height || 0);
        for (const layer of layers) {
            const layerObj = new fgui.GComponent();
            layerObj.width = stageWidth;
            layerObj.height = stageHeight;
            fgui.GRoot.inst.addChild(layerObj);
            this._laysers.set(layer, layerObj);
        }

        // this.loadingUI = new Laya.Sprite();
        // Laya.stage.addChild(this.loadingUI);
    }

    public getLayer(layer:UILayer=UILayer.UI_LAYER_POPUP):fgui.GComponent
    {
        return this._laysers.get(layer) || this._laysers.get(UILayer.UI_LAYER_POPUP);
    }

    /**
     * 获取层级的 Laya 原生容器
     * @param layer 层级
     * @returns Laya.Sprite 容器
     */
    public getLayerDisplayObject(layer: UILayer): Laya.Sprite | null {
        const layerObj = this._laysers.get(layer);
        return layerObj ? layerObj.displayObject : null;
    }

    public registerUI(funID:number, clz:any):void
    {
        this.uiClz.set(funID, clz);
    }

    private sanitizeOpenedUI(): void
    {
        for (let i = this.openedUI.length - 1; i >= 0; i--) {
            const funID = this.openedUI[i];
            const ui = this.getUI(funID);
            if (!ui || ui.stat == UIStat.CLOSED) {
                this.openedUI.splice(i, 1);
            }
        }
    }

    private isMaskCandidate(ui: CoreUI | null): ui is CoreUI
    {
        return !!ui && ui.needMask && ui.stat == UIStat.SHOW;
    }

    private getUIDisplayOrder(ui: CoreUI): number
    {
        const display = ui.displayObject?.displayObject;
        const parent = display?.parent;
        if (!display || !parent) {
            return -1;
        }
        return parent.getChildIndex(display);
    }

    private pickTopMaskUI(currentTop: CoreUI | null, candidate: CoreUI | null): CoreUI | null
    {
        if (!this.isMaskCandidate(candidate)) {
            return currentTop;
        }
        if (!this.isMaskCandidate(currentTop)) {
            return candidate;
        }
        if (candidate.uiLayer !== currentTop.uiLayer) {
            return candidate.uiLayer > currentTop.uiLayer ? candidate : currentTop;
        }
        return this.getUIDisplayOrder(candidate) >= this.getUIDisplayOrder(currentTop) ? candidate : currentTop;
    }

    private resolveTopMaskUI(): CoreUI | null
    {
        let topMaskUI: CoreUI | null = null;
        for (let i = 0; i < this.openedUI.length; i++) {
            const funID = this.openedUI[i];
            topMaskUI = this.pickTopMaskUI(topMaskUI, this.getUI(funID));
        }
        topMaskUI = this.pickTopMaskUI(topMaskUI, this.tips);
        return topMaskUI;
    }

    public openUI(funID:number, openParam1:any = 0, openParam2:any = 0, parent?:CoreUI, paddingX:number=0, paddingY:number=0):void
    {
        if (funID == 0) {
            return;
        }
        this.sanitizeOpenedUI();
        let localFunID = funID;
        if (localFunID % 100 != 0 && !parent) {
            localFunID = Math.floor(localFunID / 100) * 100;
        }
        if (!parent && localFunID !== funID) {
            EvtMgr.ins.dispatch(EvtModule.CoreEvent, CoreEvent.EVT_MAIN_BOTTOM_SELECT_REQUEST, funID);
        }
        
        let ui = this.getUI(localFunID);
        if (!ui)
        {
            const clz = this.uiClz.get(localFunID)
            if (clz) {
                ui = new clz();
                this.allUIs.set(localFunID, ui);
            }
        }
        if (!ui) {
            return;
        }
        const wasShowing = ui.stat == UIStat.SHOW;
        let topFunID = 0;
        if (this.openedUI.length > 0) {
            topFunID = this.openedUI[this.openedUI.length - 1];
        }
        if (ui.uiType == UIType.UI_POPUP || ui.uiType == UIType.UI_DIALOG) {
            //如果是Dialog，关闭其他Dialog
            if (ui.uiType == UIType.UI_DIALOG) {
                const targetMainFunID = Math.floor(localFunID / 100);
                for (let i = this.openedUI.length - 1; i >= 0; i--) {
                    const tempMainFunID = Math.floor(this.openedUI[i] / 100);
                    if (tempMainFunID !== targetMainFunID) {
                        this.closeUI(this.openedUI[i]);
                        this.openedUI.splice(i, 1);
                    }
                }
            }
            const index = this.openedUI.indexOf(localFunID);
            if (index == -1) {
                this.openedUI.push(localFunID);
            } else {
                this.openedUI.splice(index, 1);
                this.openedUI.push(localFunID);
            }
        } else if (ui.uiType == UIType.UI_TIP) {
            //如果是tips则关闭原来，打开新的
            if (this.tips) {
                if (this.tips.funID == funID) {
                    return;
                }
                this.closeUI(this.tips.funID);
            }
            this.tips = ui;
        } else if (ui.uiType == UIType.UI_FULL) {
            const index = this.openedUI.indexOf(localFunID);
            if (index == -1) {
                this.openedUI.push(localFunID);
            } else {
                this.openedUI.splice(index, 1);
                this.openedUI.push(localFunID);
            }
        } else if (ui.uiType == UIType.UI_GUIDE) {

        }

        let isOpenMask = false;
        const topMaskUI = this.resolveTopMaskUI();
        if (!topMaskUI || !topMaskUI.needMask || ui.uiLayer >= topMaskUI.uiLayer) {
            isOpenMask  = true;
        }

        ui.funID = funID;
        ui.openParam1 = openParam1;
        ui.openParam2 = openParam2;
        if (wasShowing) {
            ui.onReopen();
            return;
        }
        ui.open(parent, fgui.RelationType.Left_Left, fgui.RelationType.Top_Top, paddingX, paddingY, isOpenMask);

        // let topMaskUI = null;
        // for (let i = this.openedUI.length - 1; i >= 0; i--) {
        //     const funID = this.openedUI[i];
        //     const topUI = this.getUI(funID);
        //     if (topUI && topUI.needMask) {
        //         topMaskUI = topUI;
        //         break;
        //     }
        // }
        // if (!topMaskUI || !topMaskUI.needMask || ui.uiLayer >= topMaskUI.uiLayer) {
        //     ui.addMask();
        // }
    }

    public getMaskTopUI():CoreUI
    {
        this.sanitizeOpenedUI();
        return this.resolveTopMaskUI();
    }

    public hasOpenedTopUI(): boolean
    {
        this.sanitizeOpenedUI();
        for (let i = this.openedUI.length - 1; i >= 0; i--) {
            const ui = this.getUI(this.openedUI[i]);
            if (ui
                && ui.stat != UIStat.NONE
                && ui.stat != UIStat.HIDDEN
                && ui.stat != UIStat.CLOSED) {
                return true;
            }
        }

        return !!this.tips
            && this.tips.stat != UIStat.NONE
            && this.tips.stat != UIStat.HIDDEN
            && this.tips.stat != UIStat.CLOSED;
    }

    public hasOpenedOtherUI(excludeFunID: number): boolean
    {
        this.sanitizeOpenedUI();
        for (let i = this.openedUI.length - 1; i >= 0; i--) {
            const funID = this.openedUI[i];
            if (funID === excludeFunID) {
                continue;
            }

            const ui = this.getUI(funID);
            if (ui
                && ui.uiType !== UIType.UI_MAIN
                && ui.stat !== UIStat.NONE
                && ui.stat !== UIStat.HIDDEN
                && ui.stat !== UIStat.CLOSED) {
                return true;
            }
        }

        return !!this.tips
            && this.tips.funID !== excludeFunID
            && this.tips.stat !== UIStat.NONE
            && this.tips.stat !== UIStat.HIDDEN
            && this.tips.stat !== UIStat.CLOSED;
    }

    public restoreTopMaskUI(): void
    {
        if (CoreUI.hasMaskOwner()) {
            return;
        }
        const topMaskUI = this.getMaskTopUI();
        if (topMaskUI) {
            topMaskUI.addMask(true);
        }
    }

    public getUI(funID:number):CoreUI
    {
        return this.allUIs.get(funID);
    }

    public closeUI(funID:number):void
    {
        this.sanitizeOpenedUI();
        const index = this.openedUI.indexOf(funID);
        if (index != -1) {
            this.openedUI.splice(index, 1);
        }
        let ui = this.getUI(funID);
        if (!ui) {
            return;
        }
        if (this.tips && this.tips.funID == funID) {
            this.tips = null;
        }
        ui.close();
        if (funID % 100 != 0) {
            return;
        }

        this.restoreTopMaskUI();
    }

    /**
     * 判断是不是最后一个UI
     * 0:不显示返回和关闭按钮
     * 1:是最后一个UI，显示关闭按钮
     * 2:不是最后一个UI，显示返回按钮
     * @returns 
     */
    public isLastUI():number {
        this.sanitizeOpenedUI();
        const uis : number[] = [];
        for (let i = this.openedUI.length - 1; i >= 0; i--) {
            const funID = this.openedUI[i];
            const ui = this.getUI(funID);
            if (!ui || ui.stat != UIStat.SHOW) {
                continue;
            }
            if (ui.uiType == UIType.UI_DIALOG || ui.uiType == UIType.UI_FULL) {
                uis.push(funID);
            }
        }
        if (uis.length > 1) {
            return 2;
        }
        if (uis.length == 0) {
            return 0;
        }
        const funcID = uis[0];
        const ui = this.getUI(funcID);
        if (!ui) {
            return 0;
        }
        if (ui.uiType == UIType.UI_DIALOG || ui.uiType == UIType.UI_FULL) {
            if (this.openedUI.length == 1 || this.openedUI.indexOf(funcID) == 0) {
                return 1;
            }
            return 2;
        }
        return 0;
    }

    public closeOne():void
    {
        if (this.openedUI.length > 0) {
            const funID = this.openedUI.pop();
            this.closeUI(funID);
        }
    }

    public closeAll():void
    {
        for (let i = this.openedUI.length - 1; i >= 0; i--) {
            this.closeUI(this.openedUI[i]);
        }
        CoreUI.removeAllPackages();
    }
}
