
import { AppHelper } from "./ext/AppHelper";

/**
 * 音频设置数据
 */
export interface AudioSettingData {
    musicEnabled: boolean;      // 音乐开关
    soundEnabled: boolean;      // 音效开关
    musicVolume: number;        // 音乐音量 0-100
    soundVolume: number;        // 音效音量 0-100
}

/**
 * 音频管理器
 * 统一管理背景音乐和音效的播放
 */
export class AudioMgr {
    private static _ins: AudioMgr = null;
    private static readonly SETTING_KEY = "audioSetting";

    private _settingData: AudioSettingData = {
        musicEnabled: true,
        soundEnabled: true,
        musicVolume: 50,
        soundVolume: 50
    };
    private _currentMusicUrl: string = "";      // 当前播放的背景音乐URL
    private _musicChannel: Laya.SoundChannel;   // 当前音乐通道
    private _userId: number = 0;
    
    public static get ins(): AudioMgr {
        if (AudioMgr._ins == null) {
            AudioMgr._ins = new AudioMgr();
        }
        return AudioMgr._ins;
    }
    
    /**
     * 初始化音频管理器
     */
    public init(): void {
        this.loadSettings();
        this.applySettings();
    }
    
    /**
     * 加载音频设置
     */
    private loadSettings(): void {
        const str = AppHelper.getUserLocalCache(AudioMgr.SETTING_KEY, this._userId);
        if (str) {
            this._settingData = JSON.parse(str);
        }
        // 未命中缓存时保留字段声明上的默认值
    }
    
    /**
     * 保存音频设置
     */
    public saveSettings(): void {
        AppHelper.saveUserLocalCache(AudioMgr.SETTING_KEY, this._userId, JSON.stringify(this._settingData));
    }
    
    /**
     * 应用当前设置到引擎
     */
    private applySettings(): void {
        // 设置音量 (转换 0-100 到 0-1)
        Laya.SoundManager.setMusicVolume(this._settingData.musicVolume / 100);
        Laya.SoundManager.setSoundVolume(this._settingData.soundVolume / 100);
        
        // 设置静音状态
        Laya.SoundManager.musicMuted = !this._settingData.musicEnabled;
        Laya.SoundManager.soundMuted = !this._settingData.soundEnabled;
    }
    
    //======================== 背景音乐控制 ========================
    
    /**
     * 播放背景音乐
     * @param url 音乐文件路径
     * @param loops 循环次数，0表示无限循环
     * @param complete 播放完成回调
     */
    public playMusic(url: string, loops: number = 0, complete?: Laya.Handler): void {
        // 音乐关闭时仍正常切换曲目，由 SoundManager.musicMuted 静音，重新打开时可直接恢复当前曲目。
        // 如果是同一首音乐，不重复播放
        if (this._currentMusicUrl === url && this._musicChannel && !this._musicChannel.isStopped) {
            return;
        }
        
        this._currentMusicUrl = url;
        this._musicChannel = Laya.SoundManager.playMusic(url, loops, complete);
    }
    
    /**
     * 停止背景音乐
     */
    public stopMusic(): void {
        Laya.SoundManager.stopMusic();
        this._currentMusicUrl = "";
        this._musicChannel = null;
    }
    
    /**
     * 暂停背景音乐
     */
    public pauseMusic(): void {
        if (this._musicChannel) {
            this._musicChannel.pause();
        }
    }
    
    /**
     * 恢复背景音乐
     */
    public resumeMusic(): void {
        if (this._musicChannel) {
            this._musicChannel.resume();
        }
    }
    
    /**
     * 恢复被外部打断的背景音乐（如激励视频广告）。
     * 广告播放期间系统会直接暂停底层音频，但 Laya 通道状态仍为播放中，
     * 不会自动续播；这里先 pause 再 resume，强制底层重新 play。
     */
    public restoreMusic(): void {
        if (!this._settingData.musicEnabled) {
            return;
        }
        const channel = this._musicChannel;
        if (!channel || channel.isStopped) {
            if (this._currentMusicUrl) {
                const url = this._currentMusicUrl;
                this._currentMusicUrl = "";
                this.playMusic(url);
            }
            return;
        }
        channel.pause();
        channel.resume();
    }

    //======================== 音效控制 ========================
    
    /**
     * 播放音效
     * @param url 音效文件路径
     * @param loops 循环次数，默认1次
     * @param complete 播放完成回调
     * @returns SoundChannel 音效通道，可用于单独控制该音效
     */
    public playSound(url: string, loops: number = 1, complete?: Laya.Handler): Laya.SoundChannel {
        if (!this._settingData.soundEnabled) {
            return null;
        }
        return Laya.SoundManager.playSound(url, loops, complete);
    }
    
    /**
     * 停止指定音效
     * @param url 音效文件路径
     */
    public stopSound(url: string): void {
        Laya.SoundManager.stopSound(url);
    }
    
    /**
     * 停止所有音效（不包括背景音乐）
     */
    public stopAllSound(): void {
        Laya.SoundManager.stopAllSound();
    }
    
    /**
     * 停止所有声音（包括背景音乐和音效）
     */
    public stopAll(): void {
        Laya.SoundManager.stopAll();
        this._currentMusicUrl = "";
        this._musicChannel = null;
    }
    
    //======================== 设置控制 ========================
    
    /**
     * 设置音乐开关
     */
    public set musicEnabled(value: boolean) {
        this._settingData.musicEnabled = value;
        Laya.SoundManager.musicMuted = !value;
        this.saveSettings();
    }
    
    public get musicEnabled(): boolean {
        return this._settingData.musicEnabled;
    }
    
    /**
     * 设置音效开关
     */
    public set soundEnabled(value: boolean) {
        this._settingData.soundEnabled = value;
        Laya.SoundManager.soundMuted = !value;
        this.saveSettings();
    }
    
    public get soundEnabled(): boolean {
        return this._settingData.soundEnabled;
    }
    
    /**
     * 设置音乐音量 (0-100)
     */
    public set musicVolume(value: number) {
        this._settingData.musicVolume = Math.max(0, Math.min(100, value));
        Laya.SoundManager.setMusicVolume(this._settingData.musicVolume / 100);
        this.saveSettings();
    }
    
    public get musicVolume(): number {
        return this._settingData.musicVolume;
    }
    
    /**
     * 设置音效音量 (0-100)
     */
    public set soundVolume(value: number) {
        this._settingData.soundVolume = Math.max(0, Math.min(100, value));
        Laya.SoundManager.setSoundVolume(this._settingData.soundVolume / 100);
        this.saveSettings();
    }
    
    public get soundVolume(): number {
        return this._settingData.soundVolume;
    }

    /**
     * 获取当前设置数据（用于UI显示）
     */
    public getSettingData(): AudioSettingData {
        return { ...this._settingData };
    }
    
    /**
     * 批量更新设置（用于设置界面一次性保存）
     */
    public updateSettings(data: Partial<AudioSettingData>): void {
        Object.assign(this._settingData, data);
        this.applySettings();
        this.saveSettings();
    }
    public set userId(value: number) {
        this._userId = value;
    }
    public get userId(): number {
        return this._userId;
    }
}

