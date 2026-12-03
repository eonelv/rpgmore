/**
 * 主界面的状态（纯逻辑，不碰 Laya；tools/test/hudlayout.test.ts 检查）：任务栏的列表、折叠、当前建议、位置，以及点击挡板 hitTest。
 *
 * FGUI 主界面（eone/game/module/mainhud/MainHudUI）是异步加载的，状态放在这里，界面打开后照着画：
 * - refresh(silent)：questUpdated、读档后由组装根调，返回步骤变化（diffTracked），组装根换成提示
 * - setAdvice(text)：当前建议（任务栏最下面一行）
 * - toggle()：点任务栏标题折叠 / 展开
 * - resize(W, H)：舞台变了重算位置；提示卡片区变了调 onEventArea（组装根转给 Toast.setEventArea）
 * - hitTest(x, y)：点在主界面的按钮或任务栏上（组装根并进 blocked：点按钮不寻路、不射箭，手机上不转镜头）
 * 每次内容或位置变化 version 加 1，界面比较 version 决定要不要重排。
 */
import { MAX_TRACKED } from "../data/Quests";
import { HUD_ELEMENTS } from "./HudData";
import { HudRect, pcMenuLayout, pcWheelLayout } from "./HudLayout";
import {
    ADVICE_ROW_H, QuestTrackerChange, QuestTrackerEntry, QuestTrackerSource, TRACKER_HEADER_H, TrackerPlace, diffTracked,
    questTrackerLayout, trackerEventArea, trackerQuestsH,
} from "./QuestTracker";
import type { EventArea } from "./kit/Toast";

/** 电脑技能盘上可以点的圆（手机的按钮由 ui/TouchControls 判定） */
const PC_CLICKABLE = ["attack", "skill1", "skill2", "skill3", "dodge", "potion", "mount", "chop", "element", "ultimate", "spirit"];

export class HudModel {
    /** 提示卡片区变了 */
    onEventArea: ((a: EventArea) => void) | null = null;
    /** 内容或位置每变一次加 1 */
    version = 0;

    private _list: readonly QuestTrackerEntry[] = [];
    private _collapsed = false;
    private _advice = "";
    private _place: TrackerPlace;
    private _primed = false;
    private _W = 0;
    private _H = 0;
    private _lastArea = "";
    /** 主界面另外能点的矩形（地名牌、头像），由界面在排版时设 */
    private _taps: readonly HudRect[] = [];
    /** 现在藏着的技能盘按钮（灵视键获得灵视前，5.17）：点它的位置不算点在按钮上 */
    private _hiddenWheels: string[] = [];

    constructor(private src: QuestTrackerSource, readonly touch: boolean, readonly inset: number, W: number, H: number) {
        this._W = W;
        this._H = H;
        this._place = this.calc();
    }

    get list(): readonly QuestTrackerEntry[] {
        return this._list;
    }

    get collapsed(): boolean {
        return this._collapsed;
    }

    get advice(): string {
        return this._advice;
    }

    /** 任务栏的位置（questTrackerLayout） */
    get place(): Readonly<TrackerPlace> {
        return this._place;
    }

    get W(): number {
        return this._W;
    }

    get H(): number {
        return this._H;
    }

    /** 建议行显示吗（有文字、屏幕放得下） */
    get adviceShown(): boolean {
        return !!this._advice && this._place.adviceH > 0;
    }

    /** 重新读追踪列表。返回和上一次相比的步骤变化；第一次和 silent（读档）返回空数组 */
    refresh(silent = false): QuestTrackerChange[] {
        const next = this.src.tracked();
        const st = this.src.status ? (id: string) => this.src.status!(id) : undefined;
        const changes = silent || !this._primed ? [] : diffTracked(this._list, next, st);
        this._primed = true;
        this._list = next;
        this.relayout();
        return changes;
    }

    setAdvice(text: string): void {
        if (this._advice === text) {
            return;
        }
        this._advice = text;
        this.relayout();
    }

    toggle(): void {
        this._collapsed = !this._collapsed;
        this.relayout();
    }

    resize(W: number, H: number): void {
        this._W = W;
        this._H = H;
        this.relayout();
    }

    /** 任务栏标题、任务条、建议行的矩形（舞台像素；没有的为 null） */
    trackerRects(): { head: HudRect | null; rows: HudRect | null; advice: HudRect | null } {
        const p = this._place;
        const n = Math.min(this._list.length, MAX_TRACKED);
        const head = n > 0 ? { x: p.x, y: p.y, w: p.w, h: TRACKER_HEADER_H } : null;
        const rows = n > 0 && p.rows > 0 ? { x: p.x, y: p.y + TRACKER_HEADER_H, w: p.w, h: trackerQuestsH(p.rows) - TRACKER_HEADER_H } : null;
        const top = n > 0 ? p.y + trackerQuestsH(p.rows) : p.y;
        const advice = this.adviceShown ? { x: p.x, y: top, w: p.w, h: ADVICE_ROW_H } : null;
        return { head, rows, advice };
    }

    /** 主界面另外能点的矩形（地名牌开大地图、头像开角色面板）：点在上面不寻路、不射箭、不出摇杆 */
    setTapRects(rects: readonly HudRect[]): void {
        this._taps = rects;
    }

    /** 技能盘按钮藏起来 / 显示（主界面在显隐变化时调，5.17） */
    setWheelHidden(id: string, hidden: boolean): void {
        const i = this._hiddenWheels.indexOf(id);
        if (hidden && i < 0) {
            this._hiddenWheels.push(id);
        } else if (!hidden && i >= 0) {
            this._hiddenWheels.splice(i, 1);
        }
    }

    /** 舞台坐标 (x, y) 在主界面能点的东西上 */
    hitTest(x: number, y: number): boolean {
        const r = this.trackerRects();
        for (const b of [r.head, r.rows, r.advice, ...this._taps]) {
            if (b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) {
                return true;
            }
        }
        if (this.touch) {
            return false;
        }
        for (const b of pcMenuLayout(this._W)) {
            if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) {
                return true;
            }
        }
        for (const c of pcWheelLayout(this._W, this._H, this.inset)) {
            const pip = c.id.indexOf("elem") === 0 && Number(c.id.slice(4)) < HUD_ELEMENTS.length;
            if ((PC_CLICKABLE.indexOf(c.id) < 0 && !pip) || this._hiddenWheels.indexOf(c.id) >= 0) {
                continue;
            }
            if ((x - c.x) ** 2 + (y - c.y) ** 2 <= c.r * c.r) {
                return true;
            }
        }
        return false;
    }

    private calc(): TrackerPlace {
        return questTrackerLayout(this._W, this._H, this.touch, this.inset, this._list.length, this._collapsed);
    }

    private relayout(): void {
        this._place = this.calc();
        this.version++;
        const p = this._place;
        const key = `${p.areaTop},${p.eventRight},${p.eventW},${p.eventMax}`;
        if (key === this._lastArea) {
            return;
        }
        this._lastArea = key;
        if (this.onEventArea) {
            this.onEventArea(trackerEventArea(p));
        }
    }
}
