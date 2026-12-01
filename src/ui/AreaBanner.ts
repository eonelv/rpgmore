import { PlaceInfo, newPlaceInfo, placeAt, placeKeyAt } from "../world/Areas";

/** 进入新区域 / 小地名后要再往里走这么多米才提示，免得在边界上来回走时反复弹字 */
const ENTER_MARGIN = 8;
/** 淡入、停留、淡出的时长（秒） */
const FADE_IN = 0.5, HOLD = 2.2, FADE_OUT = 1.0;
/** 只换了小地名时的提示短一些 */
const PLACE_HOLD = 1.6;
/** 点亮新地点（lit）的停留时间：比普通进入地名长 */
export const LIT_HOLD = 4;

/**
 * 进入区域时屏幕上方的提示：
 * - 换了区域：大字区域名，下面一行小字小地名（"明月湖" / "湖心岛"）；
 * - 同一个区域里换了小地名：只显示一行小字。
 * 开局也会提示。
 *
 * 2.7a：一次性提示（原来的 hint 和它的队列）移到 ui/kit/Toast（计划修订 #73），这里只显示地名。
 *
 * 点亮新地点（lit，组装根在 game/explore/Discovery 的 onLit 里调）：大字小地名，下面一行小字"新地点 · 探索经验 +N"，
 * 停留 LIT_HOLD（4 秒）。顶替式：新的来了直接替换正在显示的（不管是普通地名还是上一个新地点），不排队；
 * 新地点显示期间，普通的"进入地名"不打断它（位置照常记下，只是不弹），免得刚弹出的新地点被同一个地方的普通横幅盖掉。
 * onShow：换区域、点亮新地点时调用（同一区域里只换小地名的不调），组装根记进消息记录。
 */
export class AreaBanner {
    private title = new Laya.Text();
    private sub = new Laya.Text();
    private info = newPlaceInfo();
    private currentArea = -1;
    private currentPlace = -1;
    private areaText = "";
    private placeText = "";
    /** 当前提示已经显示了多久（秒）；负数表示没有在显示 */
    private t = -1;
    private hold = HOLD;
    /** 正在显示的是点亮新地点（lit） */
    private litShowing = false;
    /** 弹出一条时调用：text 是写进消息记录的一行（"长风原 · 十里亭"、"新地点：风车岗（探索经验 +50）"） */
    onShow: ((text: string) => void) | null = null;

    constructor() {
        const t = this.title;
        t.fontSize = 64;
        t.bold = true;
        t.color = "#fff6d8";
        t.stroke = 6;
        t.strokeColor = "#2a1c08";
        t.align = "center";
        t.alpha = 0;
        t.mouseEnabled = false;
        Laya.stage.addChild(t);
        const s = this.sub;
        s.fontSize = 30;
        s.color = "#f2ead0";
        s.stroke = 4;
        s.strokeColor = "#2a1c08";
        s.align = "center";
        s.alpha = 0;
        s.mouseEnabled = false;
        Laya.stage.addChild(s);
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
    }

    /**
     * 点亮新地点：大字小地名、小字"新地点 · 探索经验 +N"，停留 LIT_HOLD 秒；直接替换正在显示的
     */
    lit(placeName: string, areaName: string, xp: number) {
        this.title.text = placeName || areaName;
        this.sub.text = litSubText(xp);
        this.hold = LIT_HOLD;
        // 正在显示（不管淡入、停留还是淡出）时直接换成满不透明，不重新淡入（顶替）；没在显示时照常淡入
        this.t = this.t >= 0 ? FADE_IN : 0;
        this.litShowing = true;
        if (this.onShow) this.onShow(litLogText(placeName || areaName, xp));
    }

    /** 当前所在区域和小地名（HUD 用） */
    /** 当前地名（没有小地名时是区域名）：主界面小地图下的地名牌 */
    get placeName(): string { return this.placeText || this.areaText; }

    get area() { return this.placeText ? `${this.areaText} · ${this.placeText}` : this.areaText; }

    private layout() {
        const top = Math.round(Laya.stage.height * 0.16);
        this.title.width = Laya.stage.width;
        this.title.pos(0, top);
        this.sub.width = Laya.stage.width;
        this.sub.pos(0, top + 80);
    }

    /** 整个身位都在同一个小地名格子里才算进入（开局直接算） */
    private inside(wx: number, wz: number, key: number): boolean {
        if (this.currentPlace < 0) return true;
        const m = ENTER_MARGIN;
        return placeKeyAt(wx - m, wz) === key && placeKeyAt(wx + m, wz) === key &&
            placeKeyAt(wx, wz - m) === key && placeKeyAt(wx, wz + m) === key;
    }

    /** 每帧调用 */
    update(dt: number, wx: number, wz: number) {
        const p: PlaceInfo = placeAt(wx, wz, this.info);
        if (p.placeKey !== this.currentPlace) {
            // placeAt 的结果会被 placeKeyAt 覆盖，先记下来
            const areaKey = p.area.key, placeKey = p.placeKey, areaName = p.areaName, placeName = p.placeName;
            if (this.inside(wx, wz, placeKey)) {
                const newArea = areaKey !== this.currentArea;
                this.currentArea = areaKey;
                this.currentPlace = placeKey;
                this.areaText = areaName;
                this.placeText = placeName;
                // 新地点横幅显示期间不打断它（换了区域照样记进消息记录）
                if (!this.litShowing) {
                    this.title.text = newArea ? areaName : "";
                    this.sub.text = placeName;
                    this.hold = newArea ? HOLD : PLACE_HOLD;
                    this.t = 0;
                }
                if (newArea && this.onShow) this.onShow(placeName ? `${areaName} · ${placeName}` : areaName);
            }
        }
        if (this.t < 0) return;
        this.t += dt;
        const t = this.t, hold = this.hold;
        let a: number;
        if (t < FADE_IN) a = t / FADE_IN;
        else if (t < FADE_IN + hold) a = 1;
        else if (t < FADE_IN + hold + FADE_OUT) a = 1 - (t - FADE_IN - hold) / FADE_OUT;
        else { a = 0; this.t = -1; this.litShowing = false; }
        this.title.alpha = a;
        this.sub.alpha = a;
    }

    destroy() {
        this.onShow = null;
        Laya.stage.offAllCaller(this);
        this.title.destroy();
        this.sub.destroy();
    }
}

/** 新地点横幅的小字 */
export function litSubText(xp: number): string {
    return xp > 0 ? `新地点 · 探索经验 +${xp}` : "新地点";
}

/** 新地点写进消息记录的一行 */
export function litLogText(name: string, xp: number): string {
    return xp > 0 ? `新地点：${name}（探索经验 +${xp}）` : `新地点：${name}`;
}
