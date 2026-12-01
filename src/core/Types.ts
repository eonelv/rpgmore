/**
 * 基础类型：data/、game/、world/ 共用的最底层类型放在这里，避免 data/ 反向依赖 world/（实现计划 §2.1）。
 *
 * world/MeshBuilder.ts 的 RGB、world/PathFinder.ts 的 Vec2 从这里重新导出（0.6），原有的 import 路径不变。
 */

/** 颜色，三个分量都是 0~1 的浮点数（world/MeshBuilder.ts 重新导出） */
export type RGB = [number, number, number];

/** 水平面上的点或方向，单位米（world/PathFinder.ts 重新导出；3D 里的 y 是高度，所以第二个分量叫 z） */
export interface Vec2 { x: number; z: number; }

/**
 * 主角的移动状态（5.0 接口先行）：行走、游泳、攀爬、滑翔、骑乘（设计 05 §3–§4、06 §4）。
 * 放在 core/ 是因为 core/GameEvents 的 locomotionChanged 事件要用，core 不能 import game/（实现计划 §2.1）
 */
export type LocomotionState = "walk" | "swim" | "climb" | "glide" | "ride";
