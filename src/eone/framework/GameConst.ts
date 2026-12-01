export class GameConst {
    /** 设计宽度（项目是 fixedheight 1334×750） */
    public static readonly DESIGN_WIDTH: number = 1334;

    /** 设计高度 */
    public static readonly DESIGN_HEIGHT: number = 750;

    /** UI适配最大宽度（横屏游戏不限制，取一个足够大的值） */
    public static readonly MAX_WIDTH:number = 4096;

    /** 默认序列帧动画帧率 */
    public static readonly DEFAULT_FPS: number = 24;
}

export const enum ConstNumber {
    MAX_NAME_SIZE = 64,
}

export const enum Color{
    Green = 1,
    Blue = 2,
    Purple = 3,
    Orange = 4,
    Red = 5,

    Max = 5,
}
