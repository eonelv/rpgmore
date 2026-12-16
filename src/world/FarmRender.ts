import { MeshBuilder, RGB } from "./MeshBuilder";
import type { Yard } from "./WorldGen";
import { CELL } from "./WorldConfig";
import { groundY } from "./WorldGen";

const oak: RGB = [0.56, 0.30, 0.15], edge: RGB = [0.69, 0.41, 0.19];
const chalk: RGB = [1, 0.89, 0.68], stone: RGB = [0.53, 0.47, 0.41];
const tile: RGB = [0.96, 0.46, 0.16], ridge: RGB = [1, 0.63, 0.26];
const glass: RGB = [0.12, 0.2, 0.23], timber: RGB = [0.59, 0.32, 0.13];

/** 一片张帆。普通磨坊和可旋转的任务风车共用局部形状。 */
export function drawSail(m: MeshBuilder, x: number, y: number, z: number, angle: number, length: number, far: boolean) {
    const u = Math.cos(angle), v = Math.sin(angle);
    const p = (r: number, w: number) => [x + length * (u * r - v * w), y + length * (v * r + u * w), z];
    function spar(a: number[], b: number[], width: number) {
        m.beam(a[0], a[1], b[0], b[1], z, length * width, length * width, oak);
    }
    const width = (r: number) => 0.05 + r * 0.17;
    spar(p(0, 0), p(1, 0), 0.036);
    spar(p(0.21, width(0.21)), p(1, width(1)), 0.022);
    const rows = far ? 1 : 3;
    for (let i = 0; i <= rows; i++) {
        const t = 0.24 + i * 0.72 / rows;
        spar(p(t, -0.035), p(t, width(t) + 0.032), 0.018);
        if (!i) continue;
        const r = t - 0.72 / rows;
        for (const d of [-1, 1]) m.quad(p(r, 0), p(t, 0), p(t, width(t)), p(r, width(r)),
            i === 2 ? [1, 0.91, 0.73] : [1, 0.98, 0.87], [x, y, z + d]);
    }
}

/** 瓦片错缝，露出下沿，背面用暗木封住。 */
export function tiledRoof(m: MeshBuilder, x: number, top: number, z: number, half: number, drop: number, depth: number, far: boolean) {
    const rows = far ? 1 : Math.ceil(half * 1.8);
    const count = far ? 1 : Math.ceil(depth * 2.6);
    const colors: RGB[] = [tile, [1, 0.53, 0.19], [0.88, 0.39, 0.13], [1, 0.49, 0.16]];
    for (const d of [-1, 1]) {
        const pt = (t: number, w: number, dy: number) => [x + d * half * t, top - drop * t + dy, z + w];
        const inside = [x, top - drop, z];
        m.quad(pt(0, -depth, -0.07), pt(0, depth, -0.07), pt(1, depth, -0.07), pt(1, -depth, -0.07), oak, [x, top + 1, z]);
        for (let i = 0; i < rows; i++) {
            const a = i / rows, b = (i + 1) / rows;
            const offset = (i % 2) * 0.5;
            const seam = (j: number) => depth * (2 * Math.max(0, Math.min(1, (j - offset) / count)) - 1);
            for (let j = 0; j < count + offset; j++) {
                const l = seam(j), r = seam(j + 1);
                const col = colors[(i * 7 + j * 3 + i * j * 2) % 4];
                m.quad(pt(a, l, 0), pt(a, r, 0), pt(b, r, 0.08), pt(b, l, 0.08), col, inside);
            }
            const low = i === rows - 1 ? -0.07 : 0;
            m.quad(pt(b, -depth, low), pt(b, depth, low), pt(b, depth, 0.08), pt(b, -depth, 0.08), oak, inside);
            for (const w of [-depth, depth]) m.quad(pt(a, w, -0.07), pt(a, w, 0), pt(b, w, 0.08), pt(b, w, -0.07), tile, inside);
        }
        m.box(x + d * half, top - drop - 0.19, z, 0.16, 0.18, depth * 2, oak);
    }
    m.box(x, top - 0.08, z, 0.29, 0.22, depth * 2 + 0.15, tile, ridge);
}

function barrel(m: MeshBuilder, x: number, y: number, z: number) {
    const hoop: RGB = [0.29, 0.26, 0.25];
    const levels = [0, 0.19, 0.29, 0.55, 0.81, 0.91, 1.1];
    const radius = [0.38, 0.42, 0.44, 0.46, 0.44, 0.42, 0.38];
    for (let i = 1; i < levels.length; i++) {
        m.prism(x, y + levels[i - 1], z, radius[i - 1], x, y + levels[i], z, radius[i],
            i === 2 || i === 5 ? hoop : timber, 10);
    }
    m.cone(x, y + 1.1, z, 0.38, 0.025, edge, 10);
}

/** 横梁跟随坡面，立柱插入土中。 */
export function drawFence(m: MeshBuilder, x: number, z: number, a: number, b: number) {
    for (const t of [0.05, 0.95]) {
        m.box(x + CELL * t, a + (b - a) * t - 0.16, z, 0.2, 1.32, 0.22, oak, edge);
        m.box(x + CELL * t, a + (b - a) * t + 1.12, z, 0.25, 0.1, 0.27, timber, edge);
    }
    for (const h of [0.4, 0.88]) m.beam(x, a + h, x + CELL, b + h, z, 0.16, 0.13, timber);
}

/** 谷仓和磨坊合并到区块的纯色网格，远处保留剪影。 */
export function drawFarm(m: MeshBuilder, site: Yard, far: boolean) {
    const { x, z, floor: y, mill } = site;
    if (mill) return drawMill(m, x, y, z, far);
    const wall = 4.8, h = 3.5;
    const roof = y + h, top = roof + 2.05;
    const front = z + wall / 2;
    m.box(x, y - 1.72, z, 5.98, 1.94, wall + 0.24, stone);
    m.box(x, y + 0.18, z, 5.78, h - 0.18, wall, chalk);
    tiledRoof(m, x, top, z, 3.42, top - roof + 0.34, wall / 2 + 0.55, far);
    for (const d of [-1, 1]) {
        const face = z + d * (wall / 2 + 0.04);
        m.tri(x - 2.89, roof, face, x + 2.89, roof, face, x, top, face, chalk, x, roof, z);
        m.box(x, roof - 0.18, face, 6, 0.22, 0.2, oak);
        m.box(x, roof, face, 0.22, top - roof, 0.2, oak);
        for (const side of [-1, 1]) {
            m.box(x + side * 2.8, y, face, 0.24, h, 0.24, oak);
            m.beam(x, top - 0.1, x + side * 3.38, roof - 0.45, face + d * 0.28, 0.22, 0.4, oak);
            m.beam(x + side * 2.8, roof - 0.95, x + side * 2, roof, face, 0.16, 0.2, timber);
            if (!far) {
                const wx = x + side * 1.83;
                m.box(wx, y + 1.12, face, 1.05, 1.24, 0.16, oak);
                m.box(wx, y + 1.24, face, 0.82, 1, 0.18, glass);
                m.box(wx, y + 1.24, face, 0.075, 1, 0.21, edge);
                m.box(wx, y + 1.78, face, 0.88, 0.09, 0.21, edge);
                m.box(wx, y + 1, face, 1.22, 0.14, 0.42, timber);
            }
        }
        if (!far) {
            m.box(x, roof + 0.18, face, 1, 0.98, 0.27, oak);
            m.box(x, roof + 0.29, face, 0.74, 0.74, 0.29, glass);
            m.box(x, roof + 0.29, face, 0.09, 0.74, 0.32, edge);
            m.box(x, roof + 0.62, face, 0.74, 0.08, 0.32, edge);
            const sx = x + 2.91 * d;
            m.box(sx, y + 1.15, z, 0.12, 1.1, 1.35, glass);
            m.box(sx, y + 1.1, z, 0.17, 1.2, 0.12, timber);
            m.box(sx, y + 1, z, 0.32, 0.14, 1.58, oak);
        }
    }
    m.box(x, y + 0.17, front, 1.64, 2.52, 0.26, oak);
    m.box(x, y + 0.19, front + 0.13, 1.32, 2.3, 0.13, timber);
    const porch = front + 1.19;
    for (const d of [-1, 1]) {
        const px = x + d * 1.16;
        m.box(px, y - 0.46, porch, 0.16, 3.18, 0.16, oak);
        const base = Math.min(y, groundY(px, porch)) - 0.14;
        m.box(px, base, porch, 0.32, y + 0.35 - base, 0.32, stone);
        m.beam(px, y + 2.12, px - d * 0.54, y + 2.68, porch, 0.12, 0.14, timber);
    }
    m.box(x, y + 2.56, porch, 2.87, 0.16, 0.18, oak);
    m.quad([x - 1.5, y + 3.17, front], [x + 1.5, y + 3.17, front],
        [x + 1.5, y + 2.63, front + 1.5], [x - 1.5, y + 2.63, front + 1.5], oak, [x, y + 4, front]);
    for (let i = 0; i < 3; i++) {
        const h = y + 3.27 - i * 0.19, p = front + i * 0.5;
        for (let j = 0; j < 5; j++) {
            const a = x - 1.5 + j * 0.6;
            m.quad([a, h, p], [a + 0.6, h, p], [a + 0.6, h - 0.15, p + 0.5], [a, h - 0.15, p + 0.5],
                (i + j) % 3 ? tile : ridge, [x, y, p]);
        }
        m.box(x, h - 0.24, p + 0.47, 3, 0.09, 0.08, timber);
    }
    if (!far) {
        m.box(x - 1.44, y + 2.25, porch, 0.07, 0.44, 0.07, oak);
        m.box(x - 1.44, y + 2, porch, 0.26, 0.36, 0.26, [1, 0.8, 0.35]);
        for (const dy of [1.94, 2.36]) m.box(x - 1.44, y + dy, porch, 0.33, 0.07, 0.33, oak);
    }
    stepsToGround(m, x, y, front);
    if (!far) {
        barrel(m, x + 2.31, groundY(x + 2.31, front + 0.93) - 0.06, front + 0.93);
        m.box(x, y + 1.62, front + 0.21, 0.64, 0.57, 0.06, glass);
        for (const d of [-1, 1]) m.box(x + d * 0.12, y + 1.62, front + 0.25, 0.06, 0.57, 0.06, edge);
        m.box(x + 0.44, y + 1.17, front + 0.23, 0.12, 0.14, 0.12, ridge);
        for (const side of [-1, 1]) {
            m.box(x + 1.8 * side, y + 0.8, front + 0.21, 1.2, 0.24, 0.42, timber, edge);
            for (let i = -2; i <= 2; i++) {
                const px = x + side * 1.8 + i * 0.2;
                m.stud(px, y + 1.05, front + 0.29, 0.15, [0.27, 0.52, 0.18], [0.6, 0.74, 0.2]);
                m.stud(px, y + 1.17, front + 0.32, 0.1, [0.98, 0.35, 0.36], [1, 0.83, 0.52]);
            }
        }
    }
    m.box(x - 1.55, roof + 0.6, z - 1, 0.64, 1.82, 0.66, stone);
    m.box(x - 1.55, roof + 2.32, z - 1, 0.82, 0.24, 0.82, oak);
}

/** 停帆磨坊，塔身和配房共用原先六米宽的地基，门仍然对准院子中心。 */
function drawMill(m: MeshBuilder, x: number, y: number, z: number, far: boolean) {
    const tx = x - 0.87, tz = z - 0.53, roof = y + 8.1;
    m.box(x, y - 1.72, z, 5.98, 1.94, 5.9, stone);
    m.prism(tx, y + 0.18, tz, 3, tx, roof, tz, 1.94, chalk, 4, Math.PI / 4);
    tiledRoof(m, tx, roof + 1.48, tz, 2.06, 1.65, 1.88, far);
    for (const d of [-1, 1]) {
        const face = tz + d * 1.38;
        m.tri(tx - 1.82, roof, face, tx + 1.82, roof, face, tx, roof + 1.48, face, chalk, tx, y, tz);
        m.box(tx, roof - 0.26, face, 3.52, 0.28, 0.3, oak);
        m.box(tx, roof, face, 0.2, 1.4, 0.2, timber);
        for (const side of [-1, 1]) {
            m.beam(tx, roof + 1.36, tx + side * 2.04, roof - 0.26, face + d * 0.25, 0.2, 0.42, timber);
            m.box(tx + side * 0.73, y + 5.33, tz + d * 1.59, 0.55, 1.05, 0.24, timber);
            m.box(tx + side * 0.73, y + 5.44, tz + d * 1.67, 0.34, 0.82, 0.15, glass);
        }
        m.box(tx + d * 1.58, y + 5.33, tz, 0.26, 1.05, 0.58, oak);
        m.box(tx + d * 1.67, y + 5.44, tz, 0.17, 0.82, 0.34, glass);
    }
    // 配房嵌入塔脚，屋脊低于轴心。帆面在檐口以外。
    const ax = x + 1.09, front = z + 2.81;
    m.box(ax, y + 0.2, z + 0.61, 3.76, 2.84, 4.4, chalk);
    tiledRoof(m, ax, y + 4.35, z + 0.61, 2.2, 1.45, 2.54, far);
    for (const d of [-1, 1]) {
        const face = z + 0.61 + d * 2.2;
        m.tri(ax - 1.88, y + 3.04, face, ax + 1.88, y + 3.04, face, ax, y + 4.35, face, chalk, ax, y, z);
        m.box(ax, y + 2.82, face, 3.9, 0.22, 0.2, timber);
        m.box(ax, y + 3, face, 0.2, 1.28, 0.2, oak);
        for (const side of [-1, 1]) m.box(ax + side * 1.8, y + 0.2, face, 0.18, 2.72, 0.18, oak);
    }
    m.box(x + 0.17, y + 0.2, front, 1.44, 2.36, 0.2, oak);
    m.box(x + 0.17, y + 0.2, front + 0.11, 1.14, 2.2, 0.1, timber);
    if (!far) {
        m.box(x + 0.17, y + 1.47, front + 0.18, 0.62, 0.65, 0.08, glass);
        m.box(x + 0.17, y + 1.47, front + 0.23, 0.07, 0.65, 0.06, edge);
        m.box(x + 0.58, y + 1.05, front + 0.22, 0.11, 0.13, 0.1, ridge);
        m.box(x + 1.86, y + 0.88, front + 0.14, 1.19, 0.15, 0.44, timber);
        for (let i = 0; i < 5; i++) m.stud(x + 1.42 + i * 0.21, y + 1, front + 0.28, 0.21,
            [0.34, 0.58, 0.14], [1, 0.79, 0.11]);
    }
    m.box(x + 1.86, y + 1, front, 1.02, 1.3, 0.22, oak);
    m.box(x + 1.86, y + 1.13, front, 0.76, 1.04, 0.25, glass);
    m.box(x + 1.86, y + 1.13, front, 0.1, 1.04, 0.29, edge);
    stepsToGround(m, x, y, front);
    if (!far) barrel(m, x + 2.37, groundY(x + 2.37, front + 0.6) - 0.05, front + 0.6);
    const cy = y + 7.54, cz = z + 3.66;
    m.box(tx, cy - 0.35, z + 2.23, 0.7, 0.7, 3.13, oak);
    for (let i = 0; i < 4; i++) drawSail(m, tx, cy, cz, 0.57 + i * Math.PI / 2, 6.26, far);
    m.box(tx, cy - 0.24, cz + 0.21, 0.48, 0.48, 0.29, timber, edge);
}

function stepsToGround(m: MeshBuilder, x: number, y: number, front: number) {
    // 从门槛向低处逐级落到真实坡面。楼梯只占入口的窄带。
    const drop = y + 0.19 - groundY(x, front + 1.5);
    const steps = Math.min(8, Math.max(1, Math.ceil(drop / 0.27)));
    for (let i = 0; i < steps; i++) {
        const sy = y + 0.17 - i * drop / steps;
        m.box(x, sy - 0.46, front + 0.29 + i * 0.31, 1.95, 0.46, 0.34, stone, [0.76, 0.69, 0.58]);
    }
}
