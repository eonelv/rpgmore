/**
 * 受击方向指示（任务 1.8，设计 01 §6"玩家受击：屏幕边缘泛红、受击方向指示"）。
 *
 * 画法：屏幕中心为圆心、贴近屏幕边缘的一段红色扇环（弧），弧的中心指向伤害来源，0.6 秒线性淡出。
 * 宽屏上弧要贴着左右边缘：弧画在半径 = 短边一半的圆上，外面套一个按长宽比拉伸的容器，圆就变成贴边的椭圆；
 * 拉伸会改变角度，所以旋转角先按拉伸比例反算（atan2(sinθ/sy, cosθ/sx)），拉伸后弧的中心正好在方向 θ 上。
 * 用扇环而不是箭头：在屏幕边缘一眼能看出方向，又不挡住画面中间的角色和怪物。
 * 多个来源同时打过来时，最多同时显示 SLOTS 个（满了替换最老的）。
 *
 * 数据：监听 playerHurt。现在的事件没有来源位置；按"from 字段可能不存在"实现：
 * 没有 from 时什么都不画（只有 HurtFlash 的泛红）。from 由规划者加到 GameEvents（见 1.8 日志集成说明）。
 * 角度按镜头水平角换算到屏幕（ui/HudViews 的 hitScreenAngle），每帧用主角当前位置和镜头角重算，转镜头时指示跟着转。
 *
 * 性能：SLOTS 个节点在构造时建好、图形在 layout（RESIZE）时画好，每帧只改 rotation 和 alpha；帧循环里不 new。
 * 时间：真实 dt（实现计划 §3.1 第 11 条）。
 */
import { events } from "../core/GameEvents";
import { HIT_DIR_LIFE, HudPosView, HudYawView, HurtWithSource, hitDirAlpha, hitScreenAngle } from "./HudViews";
import { uiLayer } from "./Layers";

/** 同时显示的方向指示个数 */
const SLOTS = 4;
/** 弧的张角（度） */
const ARC_DEG = 50;
/** 弧离屏幕边缘的距离（像素）和弧的厚度（像素） */
const EDGE_INSET = 24;
const THICKNESS = 14;
/** 弧的颜色、最大透明度 */
const COLOR = "#ff2a1a";
const MAX_ALPHA = 0.8;
/** 每段弧用多少条折线逼近（越多越圆） */
const ARC_SEGMENTS = 12;

interface Slot {
    view: Laya.Sprite;
    /** 来源位置（米） */
    x: number;
    z: number;
    /** 已显示时间（真实秒）；≥ HIT_DIR_LIFE 表示空闲 */
    age: number;
}

export class HitDirection {
    /** 放在屏幕中心、按长宽比拉伸的容器 */
    private holder = new Laya.Sprite();
    private slots: Slot[] = [];
    /** holder 的拉伸比例 */
    private sx = 1;
    private sy = 1;
    /** 第一次收到没有 from 的 playerHurt 时打一条日志 */
    private warnedNoFrom = false;

    constructor(private player: HudPosView, private camera: HudYawView) {
        this.holder.mouseEnabled = false;
        uiLayer("hitDir").addChild(this.holder);
        for (let i = 0; i < SLOTS; i++) {
            const v = new Laya.Sprite();
            v.mouseEnabled = false;
            v.visible = false;
            this.holder.addChild(v);
            this.slots.push({ view: v, x: 0, z: 0, age: HIT_DIR_LIFE });
        }
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
        events.on("playerHurt", this, e => this.onHurt(e));
    }

    /** 每帧调用，dt 是真实时间（秒） */
    update(dt: number) {
        const p = this.player.pos, yaw = this.camera.yaw;
        for (const s of this.slots) {
            if (s.age >= HIT_DIR_LIFE) continue;
            s.age += dt;
            const a = hitDirAlpha(s.age);
            const ang = a > 0 ? hitScreenAngle(s.x, s.z, p.x, p.z, yaw) : null;
            if (ang === null) {
                s.age = HIT_DIR_LIFE;
                s.view.visible = false;
                continue;
            }
            // 反算拉伸前的角度：拉伸后弧的中心落在屏幕方向 ang 上
            const pre = Math.atan2(Math.sin(ang) / this.sy, Math.cos(ang) / this.sx);
            s.view.rotation = pre * 180 / Math.PI;
            s.view.alpha = a * MAX_ALPHA;
            s.view.visible = true;
        }
    }

    destroy() {
        events.offAll(this);
        Laya.stage.offAllCaller(this);
        this.holder.destroy(true);
        this.slots = [];
    }

    private onHurt(e: HurtWithSource) {
        const from = e.from;
        if (!from) {
            if (!this.warnedNoFrom) {
                this.warnedNoFrom = true;
                console.log("[HUD] playerHurt 没有 from 字段，受击方向指示不显示（见 1.8 集成说明）");
            }
            return;
        }
        // 取空闲的格子；都在用就替换最老的
        let pick = this.slots[0];
        for (const s of this.slots) {
            if (s.age >= HIT_DIR_LIFE) { pick = s; break; }
            if (s.age > pick.age) pick = s;
        }
        pick.x = from.x; pick.z = from.z; pick.age = 0;
        this.update(0);
    }

    /**
     * holder 放在屏幕中心；弧画在半径 = 屏幕短边一半减边距的圆上，朝 0 度（屏幕右），靠 rotation 转向；
     * holder 沿长边拉伸，让弧贴到长边那一侧的屏幕边缘
     */
    private layout() {
        const W = Laya.stage.width, H = Laya.stage.height;
        const outer = Math.max(THICKNESS * 2, Math.min(W, H) / 2 - EDGE_INSET), inner = outer - THICKNESS;
        this.sx = Math.max(1, (W / 2 - EDGE_INSET) / outer);
        this.sy = Math.max(1, (H / 2 - EDGE_INSET) / outer);
        this.holder.pos(W / 2, H / 2);
        this.holder.scale(this.sx, this.sy);
        const half = ARC_DEG / 2 * Math.PI / 180;
        // 扇环的轮廓：外弧从 -half 到 +half，内弧反向回来
        const pts: number[] = [];
        for (let i = 0; i <= ARC_SEGMENTS; i++) {
            const t = -half + 2 * half * i / ARC_SEGMENTS;
            pts.push(Math.cos(t) * outer, Math.sin(t) * outer);
        }
        for (let i = ARC_SEGMENTS; i >= 0; i--) {
            const t = -half + 2 * half * i / ARC_SEGMENTS;
            pts.push(Math.cos(t) * inner, Math.sin(t) * inner);
        }
        for (const s of this.slots) {
            s.view.graphics.clear();
            s.view.graphics.drawPoly(0, 0, pts, COLOR);
        }
    }
}
