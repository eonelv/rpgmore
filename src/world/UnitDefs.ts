/**
 * 转发文件：怪物种类表已迁移到 data/Units.ts（任务 0.4）。
 *
 * 为什么保留：编辑器组件（editor/SpawnPoint 等）运行在 LayaAir IDE 里，场景文件和 IDE 的脚本缓存
 * 可能还引用这个路径，删掉会导致编辑器里加载失败（实现计划 §2.1、计划修订 #6）。
 * src 下的代码不要再 import 本文件，直接 import "../data/Units"。
 */
export * from "../data/Units";
