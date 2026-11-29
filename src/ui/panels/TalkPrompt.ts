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
