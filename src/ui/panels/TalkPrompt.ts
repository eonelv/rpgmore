/**
 * "按 E 交谈"提示框的位置（纯函数，不依赖 Laya）：DialogPanel 摆提示框、ui/TutorialLayout 让开它都用这里
 * （3.10 复核建议：电脑加 DEBUG 底部 54 时操作提示和它重叠）。
 */

/** 提示框高（像素） */
export const TALK_PROMPT_H = 34;
/** 提示框宽（像素） */
export const TALK_PROMPT_W = 160;
/** 提示框底边离舞台下边的距离（像素） */
export const TALK_PROMPT_BOTTOM = 90;

/** 舞台 W × H 下提示框的矩形 */
export function talkPromptRect(W: number, H: number): { x: number; y: number; w: number; h: number } {
    return { x: Math.round((W - TALK_PROMPT_W) / 2), y: H - TALK_PROMPT_H - TALK_PROMPT_BOTTOM, w: TALK_PROMPT_W, h: TALK_PROMPT_H };
}

/** 交互键现在会做的事（组装根的 interactNow 结果，加上提示要用的细节） */
export interface InteractPromptInput {
    /** "talk" | "windmill" | "tame" | "home" | "waystone" | "weatherStone" | "resource" | "fish" | "chop" | "none" */
    action: string;
    /** waystone：这块风铃石已经激活 */
    waystoneActive?: boolean;
    /** resource：最近的是 "herb" | "chest" | "rare" */
    resourceKind?: string;
    /** resource 是草药、稀有素材时的素材名；home 时的建筑名 */
    name?: string;
    /** fish：钓鱼进行中（提示收线） */
    fishing?: boolean;
}

/**
 * 靠近提示框的文字（纯函数）：电脑"按 E …"，手机只写动作（交互按钮上也用这个）。
 * 砍树、什么都不做、钓鱼进行中（钓鱼有自己的 HUD）返回 ""（不显示提示框）。
 */
export function interactPromptText(n: InteractPromptInput, touch: boolean): string {
    let verb = "";
    switch (n.action) {
        case "talk": verb = "交谈"; break;
        case "windmill": verb = "打开宝箱"; break;
        case "tame": verb = "驯服野马"; break;
        case "home": verb = n.name ? `使用${n.name}` : "家园"; break;
        case "waystone": verb = n.waystoneActive ? "" : "激活风铃石"; break;
        case "weatherStone": verb = "查看天气预报"; break;
        case "resource":
            verb = n.resourceKind === "chest" ? "打开宝箱" : n.name ? `采集${n.name}` : "采集";
            break;
        case "fish": verb = n.fishing ? "" : "钓鱼"; break;
    }
    if (!verb) return "";
    return touch ? verb : `按 E ${verb}`;
}

/** 手机交互按钮上的字（按钮小，只写两三个字；什么都没有时是"砍树"） */
export function interactButtonLabel(action: string): string {
    switch (action) {
        case "talk": return "交谈";
        case "windmill": return "开宝箱";
        case "tame": return "驯马";
        case "home": return "家园";
        case "waystone": return "激活";
        case "weatherStone": return "看天气";
        case "resource": return "采集";
        case "fish": return "钓鱼";
        default: return "砍树";
    }
}
