/**
 * 技能栏 HUD（任务 3.5，设计 19 §3"技能栏在右下，冷却显示为扇形遮罩"）。
 *
 * 每个槽显示：技能名（空槽显示"空"）、冷却中的扇形遮罩（剩余比例，从 12 点钟方向顺时针消退）和剩余秒数、未开放时的锁和开放等级。
 * - 电脑：右下角一排三个方块，上面标 1 2 3 键。
 * - 手机：不另画一排，直接画在触屏的技1~技3 按钮上（位置用 ui/TouchControls 的 layoutTouchButtons，和按钮同一个函数），
 *   按钮本身由 TouchControls 画，这里只叠遮罩、文字和锁。
 *
 * ui 只认结构接口 SkillBarView（game/combat/Skills 的 SkillSystem 满足），不 import game 的类（实现计划 §2.1）。
 * 时间：update 用真实 dt（UI，实现计划 §3.1 第 11 条），只读冷却，不推进冷却。
 * 帧循环里只在显示内容变化时重画（遮罩按 1/60 圈量化、秒数按显示精度比较），平时不分配。
 * 纯逻辑（cooldownFraction、cooldownLabelKey、cooldownLabel、skillBarLayout）不依赖 Laya，tools/test/skills.test.ts 测试。
 */
import { UI_Z } from "./Layers";
import { layoutTouchButtons } from "./TouchControls";

/** 技能栏要读的状态（SkillSystem 满足） */
export interface SkillBarView {
    readonly slotCount: number;
    /** 槽 i 的技能名；空槽 null */
    slotName(i: number): string | null;
    /** 槽 i 是否已开放（按当前等级） */
    slotUnlocked(i: number): boolean;
    /** 槽 i 的开放等级 */
    slotUnlockLevel(i: number): number;
    /** 冷却还剩多少秒（0 = 可用） */
    cooldownLeft(i: number): number;
    /** 这一次冷却的总时长（秒） */
    cooldownTotal(i: number): number;
}

// ---------- 常量（界面表现参数，像素） ----------

/** 电脑：每个槽的边长、间距、离右边和下边的距离 */
const SLOT = 56, GAP = 8, MARGIN = 12;
/** 遮罩量化：一圈分成多少份（份数变了才重画） */
const MASK_STEPS = 60;
/** 遮罩、锁、文字的颜色 */
const COLOR_FRAME = "#1c2a38", COLOR_STROKE = "#ffffff", COLOR_MASK = "#000000", COLOR_LOCK = "#c8c8c8";
/** 遮罩透明度 */
const MASK_ALPHA = 0.6;

// ---------- 纯逻辑 ----------

/** 冷却遮罩的比例 0~1（1 = 刚开始冷却，0 = 可用）。total ≤ 0 时为 0 */
export function cooldownFraction(left: number, total: number): number {
    if (!(left > 0) || !(total > 0)) return 0;
    return Math.min(1, left / total);
}

/**
 * 剩余秒数的显示键（数字，用来判断要不要改文字，不分配字符串）：≥ 1 秒显示整数（向上取整），< 1 秒显示一位小数，0 = 不显示
 */
export function cooldownLabelKey(left: number): number {
    if (!(left > 0)) return 0;
    if (left >= 1) return Math.ceil(left);
    return Math.ceil(left * 10) / 10;
}

/** 剩余秒数的文字（由 cooldownLabelKey 得来）："" = 不显示 */
export function cooldownLabel(key: number): string {
    if (!(key > 0)) return "";
    return key >= 1 ? String(key) : key.toFixed(1);
}

/** 一个槽在舞台上的中心和大小（像素）；size 是方块边长（电脑）或按钮直径（手机） */
export interface SlotPlace {
    x: number;
    y: number;
    size: number;
    /** 手机上画成圆（叠在按钮上），电脑上画成方块 */
    round: boolean;
}

/**
 * 技能栏每个槽的位置（纯函数）。电脑：右下角一排，从左到右 1 2 3；手机：技1~技3 按钮的位置。
 * @param bottomInset 底部留给 DEBUG 面板的高度（和 TouchControls 一样整体上移）
 */
export function skillBarLayout(W: number, H: number, count: number, touch: boolean, bottomInset = 0): SlotPlace[] {
    const out: SlotPlace[] = [];
    if (touch) {
        const places = layoutTouchButtons(W, H, bottomInset);
        for (let i = 0; i < count; i++) {
            const p = places.find(b => b.id === `skill${i + 1}`);
            if (p) out.push({ x: p.x, y: p.y, size: p.r * 2, round: true });
        }
        return out;
    }
    const y = H - bottomInset - MARGIN - SLOT / 2;
    const x0 = W - MARGIN - SLOT / 2 - (count - 1) * (SLOT + GAP);
    for (let i = 0; i < count; i++) out.push({ x: x0 + i * (SLOT + GAP), y, size: SLOT, round: false });
    return out;
}

// ---------- 显示 ----------

interface SlotView {
    frame: Laya.Sprite;
    mask: Laya.Sprite;
    name: Laya.Text;
    time: Laya.Text;
    key: Laya.Text;
    place: SlotPlace;
    /** 上一次画的状态（变了才重画） */
    lastName: string | null | undefined;
    lastLocked: boolean | undefined;
    lastStep: number;
    lastLabel: number;
}

export class SkillBarHud {
    private root = new Laya.Sprite();
    private slots: SlotView[] = [];

    /**
     * @param view 技能状态（SkillSystem）
     * @param touch 手机（画在触屏技能按钮上）；电脑为 false（右下角一排）
     * @param bottomInset 底部留给 DEBUG 面板的高度（和 TouchControls 传同一个值）
     */
    constructor(private view: SkillBarView, private touch: boolean, private bottomInset = 0) {
        this.root.mouseEnabled = false;
        this.root.mouseThrough = true;
        Laya.stage.addChild(this.root);
        // 手机要盖在触屏按钮上（同一层，后加的在上）；电脑和状态条同层
        this.root.zOrder = touch ? UI_Z.touch : UI_Z.bars;
        for (let i = 0; i < view.slotCount; i++) {
            const frame = new Laya.Sprite(), mask = new Laya.Sprite();
            mask.alpha = MASK_ALPHA;
            const name = this.text(14), time = this.text(18), key = this.text(12);
            this.root.addChild(frame);
            this.root.addChild(mask);
            this.root.addChild(name);
            this.root.addChild(time);
            this.root.addChild(key);
            key.text = String(i + 1);
            key.visible = !touch;
            this.slots.push({
                frame, mask, name, time, key, place: { x: 0, y: 0, size: 0, round: touch },
                lastName: undefined, lastLocked: undefined, lastStep: -1, lastLabel: -1,
            });
        }
        this.layout();
        Laya.stage.on(Laya.Event.RESIZE, this, this.layout);
    }

    /** 每帧调用（真实 dt；只读状态，dt 不用于计时） */
    update(_dt: number) {
        const v = this.view;
        for (let i = 0; i < this.slots.length; i++) {
            const s = this.slots[i];
            const locked = !v.slotUnlocked(i);
            const name = v.slotName(i);
            if (locked !== s.lastLocked || name !== s.lastName) {
                s.lastLocked = locked;
                s.lastName = name;
                this.drawFrame(s, i);
                s.lastStep = -1;
                s.lastLabel = -1;
            }
            const left = locked ? 0 : v.cooldownLeft(i);
            const step = Math.ceil(cooldownFraction(left, v.cooldownTotal(i)) * MASK_STEPS);
            if (step !== s.lastStep) {
                s.lastStep = step;
                this.drawMask(s, step / MASK_STEPS);
            }
            const lk = cooldownLabelKey(left);
            if (!locked && lk !== s.lastLabel) {
                s.lastLabel = lk;
                s.time.text = cooldownLabel(lk);
                s.name.visible = !locked && lk === 0;
            }
        }
    }

    destroy() {
        Laya.stage.offAllCaller(this);
        this.root.destroy(true);
    }

    private text(size: number): Laya.Text {
        const t = new Laya.Text();
        t.fontSize = size;
        t.color = "#ffffff";
        t.stroke = 3;
        t.strokeColor = "#000000";
        t.align = "center";
        t.valign = "middle";
        t.mouseEnabled = false;
        return t;
    }

    private layout() {
        const places = skillBarLayout(Laya.stage.width, Laya.stage.height, this.slots.length, this.touch, this.bottomInset);
        for (let i = 0; i < this.slots.length; i++) {
            const s = this.slots[i], p = places[i];
            if (!p) continue;
            s.place = p;
            const half = p.size / 2;
            for (const t of [s.name, s.time]) { t.size(p.size, p.size); t.pos(p.x - half, p.y - half); }
            s.key.size(16, 16);
            s.key.pos(p.x - half + 2, p.y - half + 2);
            s.lastName = undefined;   // 强制重画
        }
        this.update(0);
    }

    /** 槽的底框、技能名、锁 */
    private drawFrame(s: SlotView, i: number) {
        const p = s.place, half = p.size / 2, g = s.frame.graphics;
        g.clear();
        const locked = !!s.lastLocked;
        if (!p.round) {
            g.drawRect(p.x - half, p.y - half, p.size, p.size, COLOR_FRAME, COLOR_STROKE, 2);
            s.frame.alpha = locked ? 0.45 : 0.8;
        }
        if (locked) {
            // 锁：锁身（方块）+ 锁梁（半圆弧），下面写开放等级
            const w = p.size * 0.32, h = p.size * 0.24, cx = p.x, cy = p.y - p.size * 0.06;
            g.drawCircle(cx, cy - h * 0.5, w * 0.36, null, COLOR_LOCK, 3);
            g.drawRect(cx - w / 2, cy - h * 0.5, w, h, COLOR_LOCK, COLOR_LOCK, 1);
            s.name.visible = false;
            s.time.fontSize = 12;
            s.time.text = `${this.view.slotUnlockLevel(i)}级`;
            s.time.pos(p.x - half, p.y - half + p.size * 0.28);
        } else {
            s.name.text = s.lastName ?? "空";
            s.name.fontSize = Math.max(10, Math.round(Math.min(p.size * 0.28, p.size * 0.9 / Math.max(1, s.name.text.length))));
            s.name.visible = true;
            s.time.fontSize = Math.round(p.size * 0.34);
            s.time.text = "";
            s.time.pos(p.x - half, p.y - half);
        }
    }

    /** 冷却遮罩：剩余比例 f（从 12 点钟方向顺时针，剩下的部分变暗） */
    private drawMask(s: SlotView, f: number) {
        const p = s.place, g = s.mask.graphics;
        g.clear();
        if (f <= 0) return;
        const half = p.size / 2;
        if (f >= 1) {
            if (p.round) g.drawCircle(p.x, p.y, half, COLOR_MASK);
            else g.drawRect(p.x - half, p.y - half, p.size, p.size, COLOR_MASK);
            return;
        }
        // Laya 的角度：0 度 = 3 点钟，顺时针为正。剩下的部分从 -90 + 360 × (1 − f) 到 270
        // 方块也用内切圆画扇形（不裁剪外接圆，视觉上够用）
        g.drawPie(p.x, p.y, half, -90 + 360 * (1 - f), 270, COLOR_MASK);
    }
}
