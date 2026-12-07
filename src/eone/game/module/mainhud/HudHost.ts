import type { InputAction } from "../../../../core/InputMap";
import type { HudSpiritView, HudUltimateView, SkillBarView } from "../../../../ui/HudData";
import type { HudLocoView } from "../../../../ui/HudLoco";
import type { HudModel } from "../../../../ui/HudModel";
import type { HudEnergyView, HudLifeView, HudPlayerView, HudProgressView, HudWalletView } from "../../../../ui/HudViews";
import type { QuestDistanceSource } from "../../../../ui/QuestTracker";

/**
 * HudDeps - 主界面要读的数据（组装根 Game.ts 注入，结构接口见 ui/HudViews、ui/HudData）。
 * 每帧现读，所以读档后不用另外刷新；任务栏的状态在 model（ui/HudModel）。
 */
export interface HudDeps {
    model: HudModel;
    player: HudPlayerView;
    progress: HudProgressView;
    wallet: HudWalletView;
    energy: HudEnergyView;
    life: HudLifeView;
    skills: SkillBarView;
    /** 技能槽 i 的技能 id（选图标）；空槽 null */
    skillId: (i: number) => string | null;
    /** 当前元素（"none" = 无元素）和已解锁的元素 */
    element: () => string;
    unlocked: () => ReadonlySet<string>;
    /** 任务目标距离（米） */
    distances: QuestDistanceSource | null;
    /** 小地图下面的地名、天气和时段一行 */
    place: () => string;
    weather: () => string;
    /** 大地图开着（地名牌写"收起地图"）。大地图是盖在主界面上面的 WorldMapUI，主界面不藏东西 */
    bigMap: () => boolean;
    /** 点按钮 = 按快捷键（InputMap.trigger） */
    trigger: (action: InputAction) => void;
    /** 说明按钮、点当前建议行 */
    onHelp: () => void;
    onAdviceClick: () => void;
    // ── 5.17（可选：组装根注入之前，对应的东西不显示，见 docs/进度/5.17.md 集成说明） ──
    /** 大招（能量、当前大招、槽开没开）：大招键的能量遮罩、满了发光、槽没开时上锁 */
    ultimate?: HudUltimateView | null;
    /** 灵视（开关、获得没有）：灵视键获得后才出现，开着时金圈 */
    spiritSight?: HudSpiritView | null;
    /** 主角的移动状态：游泳、攀爬、滑翔时头顶的灵息圈，滑翔、攀爬的操作提示 */
    loco?: HudLocoView | null;
    /** 有没有滑翔能力（空中够高时提示"展开滑翔"） */
    canGlide?: () => boolean;
    /** 主角头顶的舞台坐标（写进 out）；在屏幕外或算不出时返回 false。没注入时灵息圈放在屏幕中间偏上 */
    headScreen?: (out: { x: number; y: number }) => boolean;
}

/** 界面打开后注册给 HudHost 的每帧刷新 */
export interface HudView {
    update(dt: number): void;
}

/**
 * HudHost - 主界面和组装根之间的连接（同 common/PanelHost）：数据来源、每帧刷新、按钮文字和引导高亮。
 * 主界面是异步加载的，组装根只和 HudHost 打交道，界面没出来时调用也不出错。
 */
export class HudHost {
    public static deps: HudDeps | null = null;
    /** 主界面打开后设，关闭时清掉 */
    public static view: HudView | null = null;

    private static _labels: Map<string, string> = new Map();
    private static _highlights: Set<string> = new Set();

    /** 每帧调用（真实 dt） */
    public static update(dt: number): void {
        if (HudHost.view) {
            HudHost.view.update(dt);
        }
    }

    /** 手机按钮上的文字（砍树键：靠近 NPC 时"交谈"） */
    public static setLabel(id: string, label: string): void {
        HudHost._labels.set(id, label);
    }

    public static label(id: string): string {
        return HudHost._labels.get(id) || "";
    }

    /** 新手引导高亮一个按钮 */
    public static highlight(id: string, on: boolean): void {
        if (on) {
            HudHost._highlights.add(id);
        } else {
            HudHost._highlights.delete(id);
        }
    }

    public static highlighted(id: string): boolean {
        return HudHost._highlights.has(id);
    }

    /** 组装根销毁时 */
    public static reset(): void {
        HudHost.deps = null;
        HudHost.view = null;
        HudHost._labels.clear();
        HudHost._highlights.clear();
    }
}
