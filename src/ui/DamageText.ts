/**
 * 伤害数字（设计 01 §6、§12；设计 23 §3；任务 1.3）：普攻白色小字，暴击黄色大字带弹跳，满蓄/击杀橙色大字；
 * 向上飘并淡出；同一目标 0.2 秒内的多次伤害合并成一个数字。
 *
 * 实现方式：舞台上的 2D Laya.Text，每帧把命中点（世界坐标）用 Camera.worldToViewportPoint 投影到舞台坐标。
 * 选它而不是 3D 文字面片的理由：
 * - 3D 面片需要给每个数字值做贴图（或位图字体网格），还要处理朝向镜头、被地形和怪物遮挡、离远了变小；
 *   2D 叠加始终清晰、大小固定，正是伤害数字要的效果。
 * - 每个数字只在出现或合并时改一次文字（Laya.Text 重新排版一次），之后每帧只改位置、缩放和透明度，
 *   最多 40 个，手机上开销很小。字形缓存由引擎负责。
 * - 投影用的 Vector3/Vector4 是成员变量复用；Text 节点走 core/Pool，帧循环里不 new。
 *
 * 时间用**真实时间**（update 传真实 dt）：顿帧时画面停住，但数字照常弹出和上飘，不会卡在半空。
 *
 * 数据来源：订阅 game/combat/HitFeedback 的 onDamage 回调（档位和合并依据在 HitFeedback 里算好），
 * 自己不监听 GameEvents。ui/ 可以 import game/（实现计划 §2.1）。
 *
 * 同屏上限按画质档位取（data/Quality 的 damageText：高 40 / 中 30 / 低 20，1.10a）：满了以后新数字替换最老的那个
 * （设计 23 §3"伤害数字 → 合并"，合并之外再兜底）。
 */
import { registerReadout } from "../core/Debug";
import { Pool } from "../core/Pool";
import { quality } from "../core/Quality";
import {
    DAMAGE_MERGE_DIST, DAMAGE_MERGE_WINDOW, DAMAGE_TEXT_FADE, DAMAGE_TEXT_HEIGHT, DAMAGE_TEXT_JITTER,
    DAMAGE_TEXT_LIFE, DAMAGE_TEXT_POP_TIME, DAMAGE_TEXT_RISE, DAMAGE_TEXT_STYLE, HitTier,
} from "../data/Feedback";
import { capsFor } from "../data/Quality";
import { elementDef } from "../data/Elements";
import { HitFeedback } from "../game/combat/HitFeedback";
import { groundY } from "../world/WorldGen";
import { UI_Z } from "./Layers";

/** 档位的高低，合并时取较高的档位 */
const TIER_RANK: Readonly<Record<HitTier, number>> = { normal: 0, crit: 1, heavy: 2 };

/** 一个伤害数字 */
interface Entry {
    text: Laya.Text;
    /** 命中点（世界坐标，米） */
    x: number;
    y: number;
    z: number;
    /** 屏幕上的水平随机偏移（像素） */
    jitter: number;
    /** 已显示时间（真实秒）；合并时重新从 0 开始 */
    age: number;
    /** 合并窗口的剩余时间（真实秒） */
    mergeLeft: number;
    /** 累计伤害 */
    dmg: number;
    tier: HitTier;
    kind: string;
    /** 怪物编号；null = 按 kind + 位置合并 */
    key: number | null;
    /** 这次伤害的元素（3.4）：有颜色的元素（火橙、风青）盖掉档位默认色；"none" 或空用档位色 */
    element: string;
}

export class DamageText {
    private layer = new Laya.Sprite();
    private pool: Pool<Entry>;
    /** 显示中的数字，按出现顺序（第 0 个最老） */
    private live: Entry[] = [];
    private wp = new Laya.Vector3();
    private sp = new Laya.Vector4();
    private unregister: () => void;

    constructor(private camera: Laya.Camera, private feedback: HitFeedback) {
        this.layer.mouseEnabled = false;
        Laya.stage.addChild(this.layer);
        this.layer.zOrder = UI_Z.damage;   // 1.8：图层顺序见 ui/Layers
        this.pool = new Pool<Entry>({
            create: () => {
                const t = new Laya.Text();
                t.mouseEnabled = false;
                t.bold = true;
                t.strokeColor = "#1a1006";
                t.visible = false;
                this.layer.addChild(t);
                return { text: t, x: 0, y: 0, z: 0, jitter: 0, age: 0, mergeLeft: 0, dmg: 0, tier: "normal", kind: "", key: null, element: "" };
            },
            reset: e => { e.text.visible = false; },
            dispose: e => e.text.destroy(),
            max: capsFor("high").damageText,   // 空闲保留上限取最高档，切档时不用重建
        });
        feedback.onDamage = (x, z, dmg, tier, kind, key, element) => this.add(x, z, dmg, tier, kind, key, element);
        this.unregister = registerReadout("伤害数字", () => this.pool.stats());
    }

    /** 每帧调用，dt 是真实时间（秒） */
    update(dt: number) {
        // 原地压缩（保持出现顺序），不用 splice，避免每次产生新数组
        const live = this.live;
        let j = 0;
        for (let i = 0; i < live.length; i++) {
            const e = live[i];
            e.age += dt;
            e.mergeLeft -= dt;
            if (e.age >= DAMAGE_TEXT_LIFE) {
                this.pool.release(e);
                continue;
            }
            this.place(e);
            live[j++] = e;
        }
        live.length = j;
    }

    destroy() {
        if (this.feedback.onDamage) this.feedback.onDamage = null;
        this.unregister();
        this.live.length = 0;
        this.pool.releaseAll();
        this.layer.destroy(true);
    }

    /** 新的一次伤害：能合并就合并，否则新建一个数字（满了替换最老的） */
    private add(x: number, z: number, dmg: number, tier: HitTier, kind: string, key: number | null, element?: string) {
        const m = this.findMerge(x, z, kind, key);
        if (m) {
            m.dmg += dmg;
            if (TIER_RANK[tier] > TIER_RANK[m.tier]) m.tier = tier;
            m.element = element || "";
            // 数字跟到最新的命中位置，重新弹一次、重新计时
            m.x = x; m.z = z; m.y = groundY(x, z) + DAMAGE_TEXT_HEIGHT;
            m.age = 0;
            m.mergeLeft = DAMAGE_MERGE_WINDOW;
            this.restyle(m);
            this.place(m);
            return;
        }
        let e: Entry;
        if (this.live.length >= capsFor(quality.tier).damageText) {
            e = this.live.shift();   // 替换最老的（不还池，直接复用）
        } else {
            e = this.pool.get();
        }
        e.x = x; e.z = z; e.y = groundY(x, z) + DAMAGE_TEXT_HEIGHT;
        e.jitter = (Math.random() * 2 - 1) * DAMAGE_TEXT_JITTER;   // 纯表现，允许 Math.random（计划 §3.1 第 1 条）
        e.age = 0;
        e.mergeLeft = DAMAGE_MERGE_WINDOW;
        e.dmg = dmg;
        e.tier = tier;
        e.kind = kind;
        e.key = key;
        e.element = element || "";
        this.live.push(e);
        this.restyle(e);
        this.place(e);
    }

    /** 找合并窗口内的同一目标：有编号按编号，没有按种类 + 距离 */
    private findMerge(x: number, z: number, kind: string, key: number | null): Entry | null {
        const d2 = DAMAGE_MERGE_DIST * DAMAGE_MERGE_DIST;
        for (let i = this.live.length - 1; i >= 0; i--) {
            const e = this.live[i];
            if (e.mergeLeft <= 0) continue;
            if (key !== null) { if (e.key === key) return e; continue; }
            if (e.key !== null || e.kind !== kind) continue;
            const dx = e.x - x, dz = e.z - z;
            if (dx * dx + dz * dz <= d2) return e;
        }
        return null;
    }

    /** 按档位设置文字、颜色、字号；轴心放在文字中心，弹跳缩放才以中心为准 */
    private restyle(e: Entry) {
        const s = DAMAGE_TEXT_STYLE[e.tier], t = e.text;
        t.fontSize = s.fontSize;
        // 元素色（3.4）：燃烧等元素伤害用元素色（火橙），盖掉档位默认色；暴击、满蓄仍用档位色（弹跳和大小保留）
        const ed = e.element ? elementDef(e.element) : null;
        t.color = ed && ed.textColor && e.tier === "normal" ? ed.textColor : s.color;
        t.stroke = s.stroke;
        t.text = String(Math.max(1, Math.round(e.dmg)));
        t.pivot(t.textWidth / 2, t.textHeight / 2);
        t.visible = true;
    }

    /** 投影到舞台坐标，算上飘、弹跳和淡出 */
    private place(e: Entry) {
        const t = e.text;
        this.wp.setValue(e.x, e.y, e.z);
        this.camera.worldToViewportPoint(this.wp, this.sp);
        // w 是相对镜头的深度：<= 0 在镜头背后，不显示
        if (this.sp.w <= 0) { t.alpha = 0; return; }
        const k = e.age / DAMAGE_TEXT_LIFE;
        // 上飘先快后慢
        const rise = DAMAGE_TEXT_RISE * (1 - (1 - k) * (1 - k));
        t.pos(this.sp.x + e.jitter, this.sp.y - rise);
        const pop = DAMAGE_TEXT_STYLE[e.tier].pop;
        let sc = 1;
        if (pop > 1 && e.age < DAMAGE_TEXT_POP_TIME) {
            // 弹跳：前半段放大到 pop，后半段回到 1
            const u = e.age / DAMAGE_TEXT_POP_TIME;
            sc = 1 + (pop - 1) * (u < 0.5 ? u * 2 : (1 - u) * 2);
        }
        t.scale(sc, sc);
        const fadeStart = DAMAGE_TEXT_LIFE - DAMAGE_TEXT_FADE;
        t.alpha = e.age <= fadeStart ? 1 : Math.max(0, 1 - (e.age - fadeStart) / DAMAGE_TEXT_FADE);
    }
}
