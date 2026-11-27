/**
 * UI 图片的预加载和取用（任务 2.7a）。
 *
 * - preload()：用 Laya.loader.load(urls, Laya.Loader.IMAGE) 一次加载 Skins.preloadUrls() 的全部图片。
 *   加载失败（文件缺失、发布包没带上、解码失败）不抛异常，失败的那张记为"缺失"，用到它的地方画纯色块（paintSkin 的退路）。
 * - state："idle"（还没开始）、"loading"、"done"（全部结束，不管成功与否）。failed 是失败的 URL 数。
 * - get(url)：已加载的纹理；没加载、加载失败返回 null。
 * - ensure(url)：表外的图片（以后新增的图标）按需加载一次，加载完通知 onChange 的监听者。
 * - onChange(fn)：有图片加载完时调用（面板据此重画）。返回取消函数。
 *
 * 加载函数可以注入（测试用假的 loader），默认用 Laya.loader。模块本身不在加载时碰 Laya。
 *
 * 绘制工具 paintSkin / paintTexture 也放在这里：纹理在就按 9 宫格画，不在就画纯色块（不会因为缺图报错）。
 */
import { FALLBACK, SKINS, SkinId, preloadUrls } from "./Skins";

export type AssetState = "idle" | "loading" | "done";

/** 加载函数：给一组 URL，返回同样长度的结果数组，失败的位置为 null（Laya.loader.load 的数组用法就是这样） */
export type LoadFn = (urls: string[]) => Promise<(Laya.Texture | null)[]>;

/** 默认加载函数：Laya.loader.load 加载图片 */
function layaLoad(urls: string[]): Promise<(Laya.Texture | null)[]> {
    return Laya.loader.load(urls, Laya.Loader.IMAGE).then(
        (r: unknown): (Laya.Texture | null)[] => Array.isArray(r) ? r as (Laya.Texture | null)[] : urls.map((): Laya.Texture | null => null));
}

export class UiAssets {
    private _state: AssetState = "idle";
    /** URL → 纹理；null = 加载失败；没有这个键 = 还没加载 */
    private readonly tex = new Map<string, Laya.Texture | null>();
    /** 正在按需加载的 URL（ensure 去重） */
    private readonly pending = new Set<string>();
    private readonly listeners: (() => void)[] = [];
    private _failed = 0;
    private destroyed = false;

    constructor(private readonly load: LoadFn = layaLoad) { }

    get state(): AssetState { return this._state; }
    /** 预加载是否结束（不管成功与否） */
    get ready(): boolean { return this._state === "done"; }
    /** 加载失败的图片数（预加载和按需加载合计） */
    get failed(): number { return this._failed; }

    /**
     * 开始预加载（重复调用只加载一次）。返回的 Promise 永远 resolve，不会 reject。
     * @param urls 默认是 Skins.preloadUrls()
     */
    preload(urls: string[] = preloadUrls()): Promise<void> {
        if (this._state !== "idle") return Promise.resolve();
        this._state = "loading";
        return this.loadSome(urls).then(() => { this._state = "done"; this.notify(); });
    }

    /** 已加载的纹理；没加载或失败返回 null */
    get(url: string): Laya.Texture | null {
        const t = this.tex.get(url);
        return t ? t : null;
    }

    /** 这张图加载失败过 */
    isMissing(url: string): boolean {
        return this.tex.has(url) && this.tex.get(url) === null;
    }

    /** 皮肤表里的一张 */
    skin(id: SkinId): Laya.Texture | null {
        return this.get(SKINS[id].url);
    }

    /** 表外的图片按需加载一次；已加载、已失败、正在加载的直接返回 */
    ensure(url: string): void {
        if (this.tex.has(url) || this.pending.has(url) || this.destroyed) return;
        this.pending.add(url);
        this.loadSome([url]).then(() => { this.pending.delete(url); this.notify(); });
    }

    /** 有图片加载完时调用 fn。返回取消函数 */
    onChange(fn: () => void): () => void {
        this.listeners.push(fn);
        return () => {
            const i = this.listeners.indexOf(fn);
            if (i >= 0) this.listeners.splice(i, 1);
        };
    }

    destroy() {
        this.destroyed = true;
        this.listeners.length = 0;
    }

    private loadSome(urls: string[]): Promise<void> {
        let p: Promise<(Laya.Texture | null)[]>;
        try { p = this.load(urls); } catch (e) { p = Promise.reject(e); }
        return p.then(res => {
            for (let i = 0; i < urls.length; i++) this.record(urls[i], res && res[i] ? res[i] : null);
        }, e => {
            console.warn("[UiAssets] 加载失败，改用纯色块", e);
            for (const u of urls) this.record(u, null);
        });
    }

    private record(url: string, t: Laya.Texture | null) {
        if (!t) {
            if (!this.isMissing(url)) { this._failed++; console.warn(`[UiAssets] 图片缺失：${url}`); }
            this.tex.set(url, null);
            return;
        }
        this.tex.set(url, t);
    }

    private notify() {
        if (this.destroyed) return;
        for (const fn of this.listeners.slice()) {
            try { fn(); } catch (e) { console.error("[UiAssets] onChange 回调出错", e); }
        }
    }
}

/**
 * 在 g 上画一张皮肤：有纹理时按 9 宫格（或整图）画到 (x, y, w, h)；没有时画纯色块 + 描边。
 * @param fill 退路的底色 @param line 退路的描边色（null 不描边）
 */
export function paintSkin(g: Laya.Graphics, assets: UiAssets, id: SkinId, x: number, y: number, w: number, h: number,
    fill: string = FALLBACK.panel, line: string | null = FALLBACK.panelLine): void {
    const def = SKINS[id];
    const t = assets.get(def.url);
    if (t) {
        if (def.grid) g.draw9Grid(t, x, y, w, h, def.grid.slice());
        else g.drawTexture(t, x, y, w, h);
        return;
    }
    if (line) g.drawRect(x, y, w, h, fill, line, 1);
    else g.drawRect(x, y, w, h, fill);
}

/** 画一张整图（图标、品质框）；没有纹理时什么都不画，返回 false（调用方决定退路） */
export function paintTexture(g: Laya.Graphics, assets: UiAssets, url: string, x: number, y: number, w: number, h: number): boolean {
    const t = assets.get(url);
    if (!t) return false;
    g.drawTexture(t, x, y, w, h);
    return true;
}
