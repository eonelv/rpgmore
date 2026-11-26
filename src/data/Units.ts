/**
 * 怪物种类表和全怪物通用的玩法数值。
 * 来源：设计/09-怪物与首领.md §3（种类表）；字段和数值沿用原 world/UnitDefs.ts（任务 0.4 迁移，数值不变）。
 *
 * 加新种类只需要在 UNIT_DEFS 里加一项，刷怪点（editor/SpawnPoint）的下拉框会自动出现。
 * world/UnitDefs.ts 保留为转发文件（编辑器组件可能被场景和 IDE 缓存引用），新代码直接 import 本文件。
 * 设计 02 §3.1、§10 要求把 hp 改为"生命倍数"、新增 atkMul、xpMul，阶段 1 接入 Balance 时再改，这里先保持原样。
 *
 * 只依赖 core/Types（实现计划 §2.1），不依赖 Laya。
 */
import { RGB } from "../core/Types";

/** 怪物种类配置 */
export interface UnitDef {
    /** 显示名（编辑器下拉框里用） */
    name: string;
    /** 闲逛时的颜色（0~1 RGB） */
    color: RGB;
    /** 追击时的颜色 */
    chaseColor: RGB;
    /** 移动速度（米/秒） */
    speed: number;
    /** 玩家进入这个距离开始追击（米） */
    aggro: number;
    /** 玩家超出这个距离放弃追击（米） */
    leash: number;
    /** 体型缩放 */
    size: number;
    /** 生命值（主角一箭打 1 点） */
    hp: number;
    /** 追击时在这个距离内会朝玩家扔石头（米） */
    throwRange: number;
    /** 两次扔石头的间隔（秒，实际会上下浮动 20%） */
    throwCd: number;
}

/** 怪物种类表，键是种类 id（存在场景的刷怪点里，不要改名）。数值沿用原代码 */
export const UNIT_DEFS: Record<string, UnitDef> = {
    imp: { name: "小恶魔（野外随机）", color: [0.85, 0.25, 0.2], chaseColor: [1, 0.05, 0.6], speed: 4, aggro: 18, leash: 32, size: 1, hp: 3, throwRange: 14, throwCd: 2.4 },
    wolf: { name: "狼", color: [0.55, 0.55, 0.58], chaseColor: [0.85, 0.3, 0.3], speed: 6, aggro: 20, leash: 36, size: 0.8, hp: 3, throwRange: 10, throwCd: 2.8 },
    slime: { name: "史莱姆", color: [0.3, 0.85, 0.4], chaseColor: [0.6, 1, 0.2], speed: 3, aggro: 10, leash: 20, size: 0.9, hp: 2, throwRange: 9, throwCd: 3.2 },
    ghost: { name: "幽灵", color: [0.8, 0.8, 1.0], chaseColor: [0.6, 0.4, 1.0], speed: 5, aggro: 25, leash: 40, size: 1.2, hp: 5, throwRange: 16, throwCd: 2 },
};

/** 野外随机刷出的怪物种类 */
export const RANDOM_KIND = "imp";

/** 按种类取配置；未知种类退回 RANDOM_KIND */
export function unitDef(kind: string): UnitDef {
    return UNIT_DEFS[kind] ?? UNIT_DEFS[RANDOM_KIND];
}

/** 给编辑器属性面板用的下拉选项 */
export const UNIT_ENUM = Object.keys(UNIT_DEFS).map(k => ({ name: UNIT_DEFS[k].name, value: k }));

/** 0~1 的 RGB 转成 "#rrggbb"（小地图、编辑器预览用） */
export function rgbToCss(c: RGB): string {
    const h = (v: number) => { const s = Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16); return s.length < 2 ? "0" + s : s; };
    return "#" + h(c[0]) + h(c[1]) + h(c[2]);
}

// ───────────────────────── 全怪物通用的玩法数值（原 game/actors/Monster.ts） ─────────────────────────

/** 挨打后的硬直抖动时长（秒）。沿用原代码；设计 01 的受击僵直在阶段 1 接入 */
export const HIT_SHAKE = 0.18;
/** 扔石头前的蓄力（攻击前摇）时长（秒）：身体往下压再弹起，提示玩家该躲了。沿用原代码 */
export const THROW_WINDUP = 0.4;
