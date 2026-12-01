/**
 * ResourcesConfig - 资源配置（框架 CoreUI 用来取通用打开、关闭音效）。
 * 本项目的音效由 core/SynthSfx 合成，没有资源表，getAssetPath 一律返回 null（不播放）。
 */
export enum AudioIds {
    /** 通用 UI 打开音效 */
    UIOpen = 301,
    /** 通用 UI 关闭音效 */
    UIClose = 302,
}

export class ResourcesConfig {
    /** 资源 ID → 路径；没有配置返回 null */
    public static getAssetPath(_id: number): string | null {
        return null;
    }
}
