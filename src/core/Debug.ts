/**
 * DEBUG 面板注册中心（实现计划 §3.1 第 7 条）：各系统把自己的读数（数量、耗时）和开关注册到这里，
 * 由 ui/RenderDebugPanel（0.3）统一画出来。这里是纯逻辑，不画 UI、不依赖 Laya，
 * 所以 core/ 以外的系统注册读数时不需要知道面板长什么样。
 *
 * 同名重复注册会替换旧的那一条（系统重建时不会出现两份）。注册函数返回一个注销函数。
 */

/** 一条读数：面板每次刷新时调用 read() 取文本 */
export interface DebugReadout {
    readonly name: string;
    readonly read: () => string;
}

/** 一个开关：面板显示 get() 的状态，点击时调用 set(!get()) */
export interface DebugToggle {
    readonly name: string;
    readonly get: () => boolean;
    readonly set: (on: boolean) => void;
}

const readoutList: DebugReadout[] = [];
const toggleList: DebugToggle[] = [];
let rev = 0;

function upsert<T extends { name: string }>(list: T[], item: T): () => void {
    const i = list.findIndex(x => x.name === item.name);
    if (i >= 0) list[i] = item; else list.push(item);
    rev++;
    return () => {
        const j = list.indexOf(item);
        if (j >= 0) { list.splice(j, 1); rev++; }
    };
}

/** 注册一条读数，返回注销函数 */
export function registerReadout(name: string, read: () => string): () => void {
    return upsert(readoutList, { name, read });
}

/** 注册一个开关，返回注销函数 */
export function registerToggle(name: string, get: () => boolean, set: (on: boolean) => void): () => void {
    return upsert(toggleList, { name, get, set });
}

/** 全部读数（按注册顺序） */
export function readouts(): readonly DebugReadout[] {
    return readoutList;
}

/** 全部开关（按注册顺序） */
export function toggles(): readonly DebugToggle[] {
    return toggleList;
}

/** 注册表的版本号：每次注册 / 注销都 +1，面板据此判断是否需要重建按钮 */
export function debugRevision(): number {
    return rev;
}

/** 清空全部注册（测试用） */
export function clearDebug(): void {
    readoutList.length = 0;
    toggleList.length = 0;
    rev++;
}
