/**
 * 舞台图层顺序（任务 1.8，1.A 复核建议 1）。
 *
 * 以前各个 ui 类按创建顺序 Laya.stage.addChild，谁后建谁在上面，结果伤害数字画在小地图、大地图和 HUD 之上。
 * 现在统一用 zOrder：舞台的子节点按 zOrder 从小到大绘制（相同 zOrder 按加入顺序），和创建顺序无关。
 *
 * 从下到上：
 *   0   3D 世界、2D 场景根节点、区域横幅（AreaBanner 没有设 zOrder，保持 0）
 *   10  damage     伤害数字（世界空间的文字，属于"世界"的一部分，被所有界面盖住）
 *   20  hurtFlash  受伤闪红（全屏）
 *   25  hitDir     受击方向指示（屏幕边缘的弧）
 *   30  bars       左上的生命/灵息/经验/金币/药瓶
 *   32  bossBar    首领血条（3.14，ui/BossBar：顶部居中或横幅下方），盖住条，不接收鼠标
 *   40  debugText  DEBUG 文字（Hud：小地图左上的 FPS、位置）
 *   45  questTracker 任务追踪栏（3.14，ui/QuestTracker：右侧，标题栏可点击折叠；根节点直接加到舞台才点得到）
 *   50  minimap    小地图（大地图是 FGUI 界面 WorldMapUI，跟着 FGUI 根节点在 panel 层，盖住主界面）
 *   54  fishing    钓鱼（4.4，ui/FishingHud：屏幕下方居中、操作提示上面的"上钩了！"和拉力条，不接收鼠标）
 *   55  toast      提示组件（2.7a，ui/kit/Toast：右上"事件"卡片、左侧"拾取"列表），盖住小地图，不盖触屏按钮
 *   56  hint       操作提示（3.10，ui/kit/Hint：屏幕下方居中，不接收鼠标）
 *   57  castBar    传送读条（3.10，ui/CastBar：和操作提示共用下方的位置，读条时操作提示让开）
 *   58  major      重大提示横幅（3.10，ui/kit/MajorBanner：区域横幅下面，点击关闭）
 *   60  touch      触屏摇杆和按钮
 *   65  panel      面板（2.7a，ui/kit/Panel：背包、角色等，含全屏遮罩），盖住 HUD 和触屏按钮
 *   70  debugPanel DEBUG 渲染开关面板（要能点到，放最上；面板打开时也能点）
 *
 * 用法有两种，效果一样：
 * - 新代码：uiLayer("bars").addChild(node)，按名字取一个固定 zOrder 的容器（懒创建，鼠标穿透）
 * - 已有代码：Laya.stage.addChild(node) 之后写 node.zOrder = UI_Z.minimap（只改一行，不动其他逻辑）
 *
 * zOrder 只影响绘制和节点级的点击命中顺序；TouchControls、InputMap 监听的是舞台事件，不受影响。
 */

/** 各图层的 zOrder（数值越大越靠上；中间留空隙，以后插新图层不用改已有的数） */
export const UI_Z = {
    damage: 10,
    hurtFlash: 20,
    hitDir: 25,
    bars: 30,
    bossBar: 32,
    debugText: 40,
    questTracker: 45,
    minimap: 50,
    fishing: 54,
    toast: 55,
    hint: 56,
    castBar: 57,
    major: 58,
    touch: 60,
    panel: 65,
    debugPanel: 70,
} as const;

export type UiLayerName = keyof typeof UI_Z;

const layers: { [K in UiLayerName]?: Laya.Sprite } = {};

/** 按名字取图层容器（第一次调用时创建并加到舞台）。容器不接收鼠标，也不挡住下面的节点 */
export function uiLayer(name: UiLayerName): Laya.Sprite {
    let s = layers[name];
    if (!s || s.destroyed) {
        s = new Laya.Sprite();
        s.name = "ui_" + name;
        s.mouseEnabled = false;
        s.mouseThrough = true;
        Laya.stage.addChild(s);
        s.zOrder = UI_Z[name];
        layers[name] = s;
    }
    return s;
}

/** 销毁全部图层容器（Game.destroy 时调用；之后再 uiLayer 会重新创建） */
export function destroyUiLayers() {
    for (const k in layers) {
        const s = layers[k as UiLayerName];
        if (s && !s.destroyed) s.destroy(true);
        delete layers[k as UiLayerName];
    }
}
