/**
 * RealtimeTimer
 * 使用不受 Laya.timer.scale 影响的系统时钟执行少量白名单定时逻辑。
 */
export class RealtimeTimer {
    private static get timer(): Laya.Timer {
        return Laya.systemTimer || Laya.timer;
    }

    public static now(): number {
        return Date.now();
    }

    public static once(
        delay: number,
        caller: any,
        method: Function,
        args?: any[],
        coverBefore: boolean = true
    ): void {
        this.timer.once(delay, caller, method, args, coverBefore);
    }

    public static loop(
        delay: number,
        caller: any,
        method: Function,
        args?: any[],
        coverBefore: boolean = true,
        jumpFrame: boolean = false
    ): void {
        this.timer.loop(delay, caller, method, args, coverBefore, jumpFrame);
    }

    public static clear(caller: any, method: Function): void {
        this.timer.clear(caller, method);
    }
}
