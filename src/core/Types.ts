/**
 * 基础类型：data/、game/、world/ 共用的最底层类型放在这里，避免 data/ 反向依赖 world/（实现计划 §2.1）。
 *
 * 目前 world/MeshBuilder.ts 和 world/PathFinder.ts 里各有一份相同的定义，
 * 0.4 会把它们改成从这里重新导出。两边的定义必须保持完全一致（TypeScript 是结构类型，一致就能互相赋值）。
 */

/** 颜色，三个分量都是 0~1 的浮点数（和 world/MeshBuilder.ts 的 RGB 一致） */
export type RGB = [number, number, number];

/** 水平面上的点或方向，单位米（和 world/PathFinder.ts 的 Vec2 一致；3D 里的 y 是高度，所以第二个分量叫 z） */
export interface Vec2 { x: number; z: number; }
