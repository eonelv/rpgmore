type ExternalStartupBoot = {
    start?: number;
    last?: number;
    startjs?: number;
};

function getExternalStartupBoot(): ExternalStartupBoot | null {
    try {
        const win = Laya?.Browser?.window as any;
        const startTime = Number(win?.__startupTraceStartTime || 0);
        if (startTime > 0) {
            return { start: startTime, last: startTime, startjs: Number(win?.__startupTraceStartJsTime || 0) };
        }

        const boot = win?.__startupTraceBoot;
        if (boot && Number(boot.start) > 0) {
            return boot;
        }
    } catch (_err) {
    }
    return null;
}

export class StartupTrace {
    public static ENABLED: boolean = true;

    private static _startTime: number = 0;
    private static _lastTime: number = 0;
    private static _progressStageStartTimes: Map<string, number> = new Map<string, number>();
    private static _progressStageFinished: Set<string> = new Set<string>();

    public static reset(label: string = "Startup"): void {
        if (!StartupTrace.ENABLED) {
            return;
        }

        const now = StartupTrace.now();
        const externalBoot = getExternalStartupBoot();
        StartupTrace._startTime = Number(externalBoot?.start || 0) || now;
        StartupTrace._lastTime = Number(externalBoot?.last || 0) || now;
        StartupTrace._progressStageStartTimes.clear();
        StartupTrace._progressStageFinished.clear();
        StartupTrace.log(
            label,
            now,
            now - StartupTrace._startTime,
            now - StartupTrace._lastTime,
            `reset=1 external=${externalBoot ? 1 : 0}`
        );
        const startJsTime = Number(externalBoot?.startjs || 0);
        if (StartupTrace._startTime > 0 && startJsTime >= StartupTrace._startTime) {
            const gameJsCost = startJsTime - StartupTrace._startTime;
            StartupTrace.log("Startup.gamejs.cost", now, gameJsCost, 0, `cost=${gameJsCost}ms`);
        }
        if (startJsTime > 0) {
            const startJsCost = now - startJsTime;
            StartupTrace.log("Startup.startjs.cost", now, startJsCost, 0, `cost=${startJsCost}ms`);
        }
        StartupTrace._lastTime = now;
    }

    public static mark(name: string, detail: string = ""): number {
        if (!StartupTrace.ENABLED) {
            return StartupTrace.now();
        }

        const now = StartupTrace.now();
        if (!StartupTrace._startTime) {
            StartupTrace._startTime = now;
            StartupTrace._lastTime = now;
        }

        const total = now - StartupTrace._startTime;
        const delta = now - StartupTrace._lastTime;
        StartupTrace._lastTime = now;
        StartupTrace.log(name, now, total, delta, detail);
        return now;
    }

    public static end(name: string, startTime: number, detail: string = ""): number {
        const now = StartupTrace.now();
        const cost = startTime > 0 ? now - startTime : 0;
        const suffix = detail ? `${detail} cost=${cost}ms` : `cost=${cost}ms`;
        StartupTrace.mark(name, suffix);
        return now;
    }

    public static endIfSlow(name: string, startTime: number, minCost: number, detail: string = ""): number {
        const now = StartupTrace.now();
        const cost = startTime > 0 ? now - startTime : 0;
        if (cost >= minCost) {
            const suffix = detail ? `${detail} cost=${cost}ms` : `cost=${cost}ms`;
            StartupTrace.mark(name, suffix);
        }
        return now;
    }

    public static finish(name: string = "Startup.total", detail: string = ""): number {
        const now = StartupTrace.now();
        if (!StartupTrace._startTime) {
            StartupTrace._startTime = now;
        }

        const total = now - StartupTrace._startTime;
        const suffix = detail ? `${detail} cost=${total}ms` : `cost=${total}ms`;
        StartupTrace.mark(name, suffix);
        return total;
    }

    public static progress(stage: string, localProgress: number, totalProgress: number, message: string = ""): void {
        if (!StartupTrace.ENABLED) {
            return;
        }

        const safeLocal = Math.max(0, Math.min(1, localProgress || 0));
        const safeTotal = Math.max(0, Math.min(1, totalProgress || 0));
        const key = String(stage || "");
        if (!StartupTrace._progressStageStartTimes.has(key)) {
            StartupTrace._progressStageStartTimes.set(key, StartupTrace.now());
        }

        if (safeLocal >= 1 && !StartupTrace._progressStageFinished.has(key)) {
            StartupTrace._progressStageFinished.add(key);
            const startTime = StartupTrace._progressStageStartTimes.get(key) || 0;
            const cost = startTime > 0 ? StartupTrace.now() - startTime : 0;
            StartupTrace.mark(
                `Progress.${key}.end`,
                `local=100% total=${Math.floor(safeTotal * 100)}% cost=${cost}ms message=${message || ""}`
            );
        }
    }

    public static now(): number {
        return Date.now();
    }

    public static frame(): number {
        try {
            return Number(Laya?.timer?.currFrame || 0);
        } catch (_err) {
            return 0;
        }
    }

    public static log(name: string, now: number, total: number, delta: number, detail: string = ""): void {
        const detailText = detail ? ` ${detail}` : "";
        console.log(`[startup-trace] ${name} total=${total}ms delta=${delta}ms frame=${StartupTrace.frame()} now=${now}${detailText}`);
    }
}
