/**
 * RuntimeLog - 运行时日志（框架 CoreUI 读取）。本项目直接打到控制台。
 */
export class RuntimeLog {
    public static ENABLED: boolean = true;

    public static get enabled(): boolean {
        return RuntimeLog.ENABLED;
    }

    public static log(...args: any[]): void {
        console.log(...args);
    }

    public static warn(...args: any[]): void {
        console.warn(...args);
    }

    public static error(...args: any[]): void {
        console.error(...args);
    }
}
