import { BLACK, CREAM, GOLD, HAIR, HAIR_SHADE, JADE, LEATHER, RED, RED_DARK, SKIN, SKIN_SHADE, TEAL, WOOD } from "./ArcherTexture";
import { MeshBuilder, RGB } from "./MeshBuilder";

/** docs/design/v2/src/hero.png。低多边形刚性骨骼，脚底为原点，正面朝 +Z。 */
const SHAFT: RGB = [0.62, 0.42, 0.2];
const STRING: RGB = [0.96, 0.96, 0.9];
const STEEL: RGB = [0.8, 0.84, 0.9];

const HIP = 0.775;
const SHOULDER_X = 0.205, SHOULDER_Y = 0.4;
const ARM = 0.56, REACH = 0.46;
const KNEE = 0.415, NECK = 0.543;
const BOW_AIM = [0.16, 0.42, 0.55];
/** 弓梢相对弓把的位置：上下 ±TIP_Y，往后 TIP_Z */
const TIP_Y = 0.562, TIP_Z = -0.24;

/** 弓弦拉满时往后拉的距离 */
export const DRAW_MAX = BOW_AIM[2] + TIP_Z - 0.245;   // 手腕停在外袍前方
/** 箭的长度（箭模型沿 +Z，中心在原点） */
export const ARROW_LEN = 0.9;
/** 翻滚姿势（1.2）：躯干最大前倾角（弧度）、身体最多放低胯高的多少、大腿前抬角、膝盖弯曲角（弧度） */
const ROLL_LEAN = 1.1, ROLL_CROUCH = 0.4, ROLL_THIGH = 1.0, ROLL_KNEE = 1.7;
/** 满蓄时弓弦颤动的幅度（米）和频率（弧度/秒）（1.2） */
const CHARGE_TREMBLE = 0.008, CHARGE_TREMBLE_FREQ = 60;
/** 游泳姿势（5.1 占位）：身体沉进水里，胯高压到原来的这个比例 */
const SWIM_CROUCH = 0.55;
/** 攀爬姿势（5.1 占位）：躯干朝坡面前倾的角度（弧度） */
const CLIMB_LEAN = 0.5;

/** 以椭圆截面构造折面。 */
function oval(mb: MeshBuilder, x: number, y: number, z: number, rx: number, ry: number, rz: number,
    color: RGB, sides = 10, rows = 6) {
    const ring = (i: number, j: number) => {
        const a = Math.PI * i / rows, b = Math.PI * 2 * j / sides;
        return [x + rx * Math.sin(a) * Math.cos(b), y + ry * Math.cos(a), z + rz * Math.sin(a) * Math.sin(b)];
    };
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < sides; j++) {
            const a = ring(i, j), b = ring(i + 1, j), c = ring(i + 1, j + 1), d = ring(i, j + 1);
            if (i !== rows - 1) mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], color, x, y, z);
            if (i !== 0) mb.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], color, x, y, z);
        }
    }
}

function band(mb: MeshBuilder, top: number, bottom: number, r: number, end: number, color: RGB) {
    tube(mb, 0, top, 0, 0, bottom, 0, r, end, color, 10);
}

function buildThigh(mb: MeshBuilder) {
    facets(mb, [[0,.045,0,.042,.062],[0,-.12,0,.082,.098],[0,-.265,0,.149,.147],[0,-.347,0,.169,.154],[0,-.408,0,.122,.11],[0,-.417,0,.075,.084]], CREAM, 9);
}

function buildShin(mb: MeshBuilder) {
    band(mb, .06, -.083, .09, .071, CREAM);
    band(mb, -.072, -.082, .096, .103, [.21,.104,.075]);
    band(mb, -0.05, -0.29, 0.081, 0.074, WOOD);
    facets(mb, [[0,-.078,0,.096,.096],[0,-.09,0,.109,.114],[0,-.146,0,.132,.135],[0,-.15,0,.08,.08]], LEATHER, 8);
    oval(mb, 0, -0.276, 0.066, 0.105, 0.084, 0.151, LEATHER);
    facets(mb, [[0,-.201,0,.083,.09],[0,-.23,.009,.103,.11],[0,-.27,.024,.096,.12]], LEATHER, 8);
    oval(mb, 0, -0.333, 0.066, 0.11, 0.028, 0.153, WOOD, 10, 4);
}

/** 领口内侧、折回的上沿、受光面和下层阴影分开着色。 */
function collar(mb: MeshBuilder) {
    band(mb, .618, .434, .091, .096, [.767,.402,.258]);
    const rows = [
        [.089,.089,.47], [.173,.164,.567], [.201,.188,.555],
        [.241,.24,.493], [.211,.214,.445], [.31,.253,.459],
        [.287,.268,.427], [.201,.219,.368], [.149,.139,.39]
    ];
    const palette: RGB[] = [[.413,.086,.049], [.99,.363,.19], RED, [.733,.149,.075],
        RED_DARK, [.974,.262,.117], [.801,.174,.093], [.412,.077,.04]];
    function point(i: number, j: number) {
        const [w,d,y] = rows[i], a = j * Math.PI / 5;
        const fold = Math.max(0, Math.cos(a)) ** 4;
        return [w * Math.sin(a), y - (i < 5 ? .028 : .011) - fold * (i < 5 ? .045 : .032) - .026 * Math.sin(a), d * Math.cos(a)];
    }
    for (let i = 1; i < rows.length; i++) {
        for (let j = 0; j < 10; j++) {
            const a = point(i-1,j), b = point(i,j), c = point(i,j+1), d = point(i-1,j+1);
            const col = palette[i-1];
            const oy = i === 1 ? .42 : i === 5 || i === 2 ? .28 : .488;
            const center = i === 1 ? 2 : 0;
            const ox = center * a[0], oz = center * a[2];
            mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col, ox, oy, oz);
            mb.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], tint(col, j%2 ? .84 : 1.06), ox, oy, oz);
        }
    }
}

function tint(c: RGB, k: number): RGB {
    return [Math.min(c[0]*k,1), Math.min(c[1]*k,1), Math.min(c[2]*k,1)];
}

/** 以两侧边缘和中间折线组成布面。每行给出左边、折线、右边的三维坐标。 */
function folds(mb: MeshBuilder, rows: number[][][], colors: RGB[]) {
    for (let i = 1; i < rows.length; i++) {
        const [a, b, c] = rows[i-1], [d, e, f] = rows[i];
        sheet(mb, a, b, e, d, colors[(i-1)*2], 0, 1, 1);
        sheet(mb, b, c, f, e, colors[(i-1)*2+1], 0, 1, 1);
    }
}

function coatTails(mb: MeshBuilder) {
    const deep: RGB = [.065,.21,.215], ocean: RGB = [.085,.305,.32];
    folds(mb, [
        [[-.134,.044,-.059],[-.083,.042,-.157],[.076,.039,-.152]],
        [[-.305,-.086,-.225],[-.262,-.111,-.259],[.053,-.215,-.154]],
        [[-.447,-.113,-.353],[-.405,-.202,-.38],[-.171,-.306,-.309]],
        [[-.513,-.16,-.398],[-.511,-.229,-.432],[-.36,-.337,-.438]],
        [[-.543,-.24,-.445],[-.549,-.284,-.467],[-.49,-.39,-.51]]
    ], [TEAL,deep, JADE,deep, JADE,ocean, CREAM,deep]);
}

function buildTorso(mb: MeshBuilder) {
    coatTails(mb);
    facets(mb, [[0,.417,0,.207,.155],[0,.29,0,.193,.153],[0,.07,0,.156,.143]], TEAL, 12);
    facets(mb, [[0,.08,0,.144,.144],[0,-.158,0,.21,.212],[0,-.195,0,0,0]], CREAM, 12);
    oval(mb, 0, -.117, 0, .162, .112, .143, [.46,.328,.239]);
    // 开襟两侧各自向外翻，后襟比内衫长。
    for (const s of [-1, 1]) {
        const edge = (t: number, u: number) => {
            const a = .27 + (Math.PI - .27) * t + u * (s > 0 ? .21 : .382) * (1 - t);
            const pleat = 1 + .035 * Math.cos(8 * a);
            return [s * (.204 + .189 * u) * Math.sin(a) * pleat,
                .057 - u * (.355 + .068 * Math.cos(a * 2 - .73) + .042 * t - (s > 0 ? .06 : 0) * (1-t)),
                (.19 + .134 * u) * Math.cos(a) * pleat];
        };
        for (let i = 0; i < 12; i++) {
            const a = i / 12, b = (i + 1) / 12;
            sheet(mb, edge(a,0), edge(b,0), edge(b,.92), edge(a,.92), i%3===1 ? tint(JADE,.85) : JADE, s,0,0);
            sheet(mb, edge(a,.92), edge(b,.92), edge(b,1), edge(a,1), CREAM, s,0,0);
            if (i < 5 && i%2===0) {
                const tip = edge((a+b)/2,.747);
                tip[2] += .008;
                sheet(mb, edge(a,.92), tip, edge(b,.92), edge(b,.94), CREAM, 0,0,1);
            }
        }
    }
    sheet(mb, [-0.061, 0.378, 0.178], [0.061, 0.378, 0.178], [0.052, 0.09, 0.16], [-0.052, 0.09, 0.16], CREAM, 0, 0, 1);
    band(mb, 0.108, 0.031, 0.181, 0.215, WOOD);
    mb.box(0, 0.02, 0.238, 0.121, 0.106, 0.042, GOLD);
    mb.box(0, 0.039, 0.257, 0.078, 0.067, 0.012, WOOD);
    tube(mb, 0.135, 0.386, 0.158, -0.157, 0.062, 0.211, 0.048, 0.048, LEATHER, 4);
    tube(mb, 0.112, 0.32, 0.197, 0.046, 0.26, 0.212, 0.061, 0.061, GOLD, 4);
    tube(mb, .095,.305,.224, .062,.27,.231, .041,.041, WOOD,4);
    // 高领红巾与背后的箭筒
    collar(mb);
    tube(mb, 0.026, 0.016, -0.235, -0.265, 0.451, -0.231, 0.074, 0.093, WOOD);
    tube(mb, -0.242, 0.417, -0.231, -0.269, 0.46, -0.231, 0.097, 0.097, LEATHER);
    tube(mb, -.263,.449,-.231, -.271,.463,-.231, .101,.101, [.695,.431,.19], 9);
    // 三支箭错开高度和深度，羽片两侧留出木杆。
    for (const s of [-1, 0, 1]) {
        const x = -.391 + s * .048, y = .646 + s * .036, z = -.214 + s * .019;
        const dx = .76 - s * .09;
        tube(mb, x + dx * .235, y - .235, z, x, y, z, .008, .009, WOOD);
        oval(mb, x, y, z, .009, .011, .009, LEATHER, 6, 4);
        for (const sign of [-1, 1]) {
            const p = (t: number, w: number) => [x + dx*t + sign*w, y - t + sign*w*dx, z - .013 + w*.51];
            sheet(mb, p(.021,0), p(.047,.046), p(.104,.046), p(.152,0), sign > 0 ? [1,.954,.846] : [.987,.857,.68], 0, 0, 1);
        }
    }
}

/** 截面为中心 x/y/z 与横向、纵深半径。错开相邻截面，形成原画的三角切面。 */
function facets(mb: MeshBuilder, rows: number[][], color: RGB, sides = 7) {
    const point = (i: number, j: number) => {
        const [x, y, z, w, d] = rows[i];
        const a = (j + (i % 2) * 0.34) * Math.PI * 2 / sides;
        return [x + w * Math.sin(a), y, z + d * Math.cos(a)];
    };
    for (let i = 1; i < rows.length; i++) {
        const prev = rows[i - 1], next = rows[i];
        const x = (prev[0] + next[0]) / 2, y = (prev[1] + next[1]) / 2, z = (prev[2] + next[2]) / 2;
        for (let j = 0; j < sides; j++) {
            const a = point(i - 1, j), b = point(i, j), c = point(i, j + 1), d = point(i - 1, j + 1);
            const k = color === HAIR ? (1.31 - .54 * (i-1) / (rows.length-1)) : 1;
            const lit = color === SKIN ? SKIN : tint(color, k * (j % 2 ? .93 : 1.06));
            const shade = color === SKIN ? tint(SKIN,.98) : tint(color, k * (j % 3 ? .84 : .71));
            if (next[3]) mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], shade, x, y, z);
            if (prev[3]) mb.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], lit, x, y, z);
        }
    }
}

/** 下颌到前额各层的高度、半宽、中心深度、前后半径。下巴前移，颧骨以下逐层收窄。 */
const cheeks = [
    [0, .038, .155, .048], [.016, .103, .142, .107], [.054, .171, .105, .17],
    [.107, .231, .063, .228], [.16, .258, .045, .253], [.218, .267, .04, .262],
    [.31, .273, .033, .261], [.394, .247, .023, .221], [.48, .085, 0, .081]
];

function faceSurface(x: number, y: number, offset: number) {
    let i = 1;
    while (i < cheeks.length - 1 && cheeks[i][0] < y) i++;
    const a = cheeks[i - 1], b = cheeks[i];
    const t = (y - a[0]) / (b[0] - a[0]);
    const z = (r: number[]) => r[2] + r[3] * Math.sqrt(Math.max(0, 1 - (x / r[1]) ** 2));
    return z(a) * (1 - t) + z(b) * t + offset;
}

function buildFace(mb: MeshBuilder) {
    // 下颌用连续法线过渡到面颊，保留外轮廓折面，避免横向阴影条纹。
    const n = 32;
    for (let i = 0; i < cheeks.length; i++) {
        const [y, width, center, depth] = cheeks[i];
        const c: RGB = i === 0 ? SKIN_SHADE : i >= 7 ? [.94,.62,.43] : SKIN;
        for (let j = 0; j <= n; j++) {
            const a = j * Math.PI * 2 / n;
            const x = Math.sin(a), z = Math.cos(a);
            const ny = (y - .16) * 1.75 - (i < 2 ? .24 : 0);
            const inv = 1 / Math.hypot(x, ny, z);
            const id = mb.addVertex(width*x, y, center + depth*z, x*inv, ny*inv, z*inv, c[0], c[1], c[2], 1);
            if (j && i) {
                mb.addTri(id-n-2, id-1, id);
                mb.addTri(id-n-2, id, id-n-1);
            }
        }
    }
    oval(mb, 0, .013, .152, .068, .014, .083, SKIN_SHADE);
}

/** 耳轮从靠后的一面向前翻起，再凹进耳甲腔。两侧耳朵向外转。 */
function ear(mb: MeshBuilder, s: number) {
    const rings = [[.1,-.043],[.81,-.031],[1,.003],[.87,.033],[.59,.034],[.39,.019],[.005,.018]];
    const colors: RGB[] = [SKIN_SHADE, SKIN_SHADE, SKIN, [1,.705,.476], [.84,.408,.223], [.96,.534,.295]];
    function point(i: number, j: number) {
        const [r, h] = rings[i], a = j * Math.PI / 5;
        const v = Math.sin(a) * r, u = (.082 * Math.cos(a) + .014 * Math.sin(a)) * r - (1 - r) * .026;
        return [s * (.247 + .89 * u + .53 * h), .126 + .067 * v, .074 - .53 * u + .85 * h];
    }
    for (let i = 1; i < rings.length; i++) {
        for (let j = 0; j < 10; j++) {
            const ref = i <= 2 ? [s*.264,.136,.089] : [0,.14,-1];
            const c = i < 5 || j < 4 ? colors[i-1] : j < 7 ? SKIN : SKIN_SHADE;
            mb.quad(point(i-1,j), point(i,j), point(i,j+1), point(i-1,j+1), c, ref);
        }
    }
}

/** 五官和脸颊共享曲面。 */
function faceDetails(mb: MeshBuilder) {
    const surface = faceSurface;
    function patch(points: number[][], color: RGB, offset: number) {
        const x = points.reduce((sum, p) => sum + p[0], 0) / points.length;
        const y = points.reduce((sum, p) => sum + p[1], 0) / points.length;
        for (let i = 0; i < points.length; i++) {
            const [ax, ay] = points[i], [bx, by] = points[(i + 1) % points.length];
            mb.tri(x, y, surface(x, y, offset), ax, ay, surface(ax, ay, offset),
                bx, by, surface(bx, by, offset), color, x, y, -1);
        }
    }
    function disk(x: number, y: number, w: number, h: number, color: RGB, offset: number) {
        const points = [];
        for (let i = 0; i < 20; i++) {
            const a = Math.PI * i / 10;
            points.push([x + w * Math.cos(a), y + h * Math.sin(a)]);
        }
        patch(points, color, offset);
    }
    for (const s of [-1, 1]) {
        const mirrored = (points: number[][]) => points.map(([x, y]) => [x * s, y]);
        patch(mirrored([[.132,.133],[.19,.146],[.212,.115],[.181,.069],[.136,.082]]), [1,.666,.48], .008);
        disk(s * 0.122, 0.201, 0.064, 0.046, [1, 0.96, 0.88], 0.011);
        disk(s * 0.122, 0.204, 0.037, 0.044, [0.365, 0.19, 0.122], 0.017);
        disk(s * 0.122, 0.21, 0.021, 0.029, HAIR_SHADE, 0.02);
        disk(s * 0.122 - 0.015, 0.229, 0.009, 0.009, STRING, 0.024);
        const lid = [[.05,.196,.004],[.071,.222,.012],[.093,.238,.015],[.122,.245,.015],
            [.148,.237,.014],[.169,.218,.019],[.184,.222,.004]];
        for (let i = 1; i < lid.length; i++) {
            const [x,y,h] = lid[i-1], [u,v,k] = lid[i];
            patch(mirrored([[x,y],[x,y+h],[u,v+k],[u,v]]), HAIR_SHADE, .022);
        }
        patch(mirrored([[0.053,0.258],[0.057,0.285],[0.13,0.307],[0.171,0.292],[0.134,0.286]]), HAIR_SHADE, 0.017);
        for (let i = 0; i < 6; i++) {
            const x = i * 0.0107, x2 = x + 0.0107;
            const y = 0.095 + x * x * 3.9, y2 = 0.095 + x2 * x2 * 3.9;
            tube(mb, s*x, y, surface(x,y,0.004), s*x2, y2, surface(x2,y2,0.004), 0.0032, 0.0032, [0.57,0.224,0.12], 5);
        }
    }
    tube(mb, 0, 0.14, 0.29, 0, 0.126, 0.315, 0.015, 0, SKIN_SHADE, 4);
}

function buildHead(mb: MeshBuilder) {
    buildFace(mb);
    faceDetails(mb);
    facets(mb, [[0,.586,-.053,0,0],[0,.502,-.06,.241,.231],[0,.37,-.077,.329,.314],
        [0,.22,-.082,.31,.268],[0,.071,-.09,.238,.184],[0,.003,-.067,0,0]], HAIR, 11);
    for (const s of [-1, 1]) {
        ear(mb, s);
        facets(mb, [[s*.186,.494,.095,.04,.038],[s*.246,.382,.123,.098,.105],
            [s*.242,.251,.163,.079,.089],[s*.188,.102,.217,0,0]], HAIR, 5);
        for (let i = 0; i < 3; i++) {
            facets(mb, [[s*.164,.49-i*.086,-.04,.052,.077],[s*.271,.382-i*.092,-.067,.089,.156],
                [s*(.432-i*.055),.256-i*.095,-.133,0,0]], i===1 ? [0.269,0.159,0.13] : HAIR, 5);
        }
    }
    facets(mb, [[.11,.47,-.083,.072,.11],[.223,.434,-.12,.097,.102],[.394,.544,-.142,0,0]], HAIR, 5);
    facets(mb, [[.206,.417,.051,.084,.102],[.289,.278,.083,.083,.077],[.356,.119,.11,0,0]], HAIR, 5);
    // 刘海在额前分缝，发梢错落，避开眉眼。
    for (const [x, mid, tip, y, w] of [[-.12,-.204,-.243,.247,.09],[-.045,-.124,-.199,.236,.046],
        [-.042,-.032,-.004,.274,.056],[.038,.088,-.009,.205,.072],[.154,.229,.221,.242,.056]]) {
        facets(mb, [[x,.546,.054,.069,.071],[mid*.79,.467-Math.abs(mid)*.18,.205,w*1.17,.115],
            [mid,.386+(tip-mid)*.19,.273-Math.abs(mid)*.17,w,.086],[tip,y,.335-Math.abs(tip)*.33,0,0]], HAIR, 5);
    }
    tube(mb, 0, 0.512, -0.147, 0, 0.598, -0.215, 0.123, 0.106, RED_DARK);
    tube(mb, 0, .543, -.17, 0, .59, -.21, .123, .116, RED, 9);
}

function buildUpperArm(mb: MeshBuilder) {
    oval(mb, 0, -0.025, 0, 0.084, 0.093, 0.086, TEAL);
    facets(mb, [[0,0,0,.084,.085],[0,-.09,0,.094,.092],[0,-.186,0,.093,.096]], TEAL, 8);
    facets(mb, [[0,-.145,0,.096,.095],[0,-.173,0,.116,.114],[0,-.218,0,.109,.109],[0,-.22,0,.073,.073]], JADE, 9);
    band(mb, -0.22, -0.28, 0.087, 0.08, CREAM);
}

function buildForearm(mb: MeshBuilder, holding: boolean) {
    oval(mb, 0, 0, 0, 0.061, 0.062, 0.061, SKIN);
    band(mb, 0, -0.17, 0.061, 0.048, SKIN);
    band(mb, -0.113, -0.229, 0.076, 0.063, WOOD);
    band(mb, -0.112, -0.145, 0.077, 0.078, LEATHER);
    if (holding) {
        // 手腕在弓把内侧，握拳的部分随弓把一起转动。
        oval(mb, 0, -.226, 0, .045, .036, .041, SKIN, 8, 5);
    } else {
        // 扶腰时露出平整的手背，指节向掌心收拢。
        facets(mb, [[0,-.208,0,.054,.048],[0,-.233,.004,.064,.054],
            [0,-.328,.006,.064,.054],[0,-.344,.004,.051,.045],[0,-.35,0,0,0]], SKIN, 8);
        oval(mb, .047, -.27, -.016, .029, .049, .034, SKIN, 7, 5);
    }
}

/** 以掌宽、沿握把的高度、掌心深度为局部坐标。所有指节随握把转动。 */
function grip(mb: MeshBuilder) {
    const c = Math.cos(.74), s = Math.sin(.74);
    const pos = (u: number, y: number, v: number) => [u*c - v*s, y, u*s + v*c];

    // 沿关节中心线扫出连续截面，指腹到指尖逐渐收圆。
    function finger(knots: number[][]) {
        const sides = 12;
        const underside: RGB = [.926,.57,.374];
        const path = knots.map(([u,y,v]) => pos(u,y,v));
        let prev: number[][] = [];
        let ux = 0, uy = 1, uz = 0;
        for (let i = 0; i < path.length; i++) {
            const a = path[Math.max(0,i-1)], b = path[Math.min(path.length-1,i+1)];
            const [x,y,z] = path[i], r = knots[i][3];
            const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
            const len = Math.hypot(dx,dy,dz);
            const tx = dx/len, ty = dy/len, tz = dz/len;
            // 把上一截面的轴投影到新截面，避免弯曲处扭转。
            const dot = tx*ux + ty*uy + tz*uz;
            ux -= tx*dot; uy -= ty*dot; uz -= tz*dot;
            const scale = Math.hypot(ux,uy,uz);
            ux /= scale; uy /= scale; uz /= scale;
            const vx = ty*uz-tz*uy, vy = tz*ux-tx*uz, vz = tx*uy-ty*ux;
            const ring: number[][] = [];
            for (let j = 0; j < sides; j++) {
                const angle = j*2*Math.PI/sides;
                const h = r*Math.cos(angle), w = r*Math.sin(angle);
                ring.push([x+h*ux+w*vx, y+h*uy+w*vy, z+h*uz+w*vz]);
            }
            if (i) {
                const p = path[i-1], center = [(x+p[0])/2,(y+p[1])/2,(z+p[2])/2];
                for (let j = 0; j < sides; j++) {
                    const k = (j+1)%sides;
                    const color = (ring[j][1]+ring[k][1])/2 < y-r*.6 ? underside : SKIN;
                    mb.quad(prev[j],prev[k],ring[k],ring[j],color,center);
                }
            }
            prev = ring;
        }
    }

    // 虎口接腕部。掌根留在握把后方，让握把在拇指与弯曲的手指之间露出。
    const [px,py,pz] = pos(-.007,.002,-.044);
    oval(mb, px,py,pz, .073,.075,.042, SKIN, 10, 7);
    const [bx,by,bz] = pos(-.059,-.006,-.008);
    oval(mb, bx,by,bz, .023,.069,.032, SKIN, 10, 7);
    for (const [y, width, tip, r] of [
        [.053,.065,.012,.024], [.011,.063,.009,.024],
        [-.029,.06,.004,.022], [-.054,.047,.011,.013]
    ]) {
        const front = y < -.05 ? .026 : .055;
        finger([
            [.022,y,-.048,r*1.15], [width-.014,y,-.029,r*1.12],
            [width,y+.002,.003,r], [width-.004,y+.01,front*.63,r],
            [width-.02,y+.016,front*.93,r], [tip+.008,y+.019,front,r*.97],
            [tip-.004,y+.018,front-.001,r*.86], [tip-.011,y+.017,front-.003,r*.52],
            [tip-.014,y+.016,front-.005,.001]
        ]);
    }
    finger([
        [-.055,-.046,-.024,.022],[-.061,-.014,.006,.021],
        [-.058,.026,.016,.022],[-.055,.054,.028,.024],
        [-.047,.069,.044,.025],[-.035,.071,.057,.027],
        [-.018,.062,.067,.024],[-.013,.053,.069,.018],
        [-.01,.045,.07,.002]
    ]);
}

function buildTail(mb: MeshBuilder) {
    facets(mb, [[0,.035,0,.07,.07],[-.062,-.102,.042,.144,.107],
        [-.151,-.163,.097,.117,.094],[-.368,-.194,.127,0,0]], HAIR, 6);
    facets(mb, [[0,.012,0,.071,.067],[-.046,-.113,-.049,.145,.106],
        [-.113,-.204,-.032,.113,.087],[-.247,-.296,-.028,0,0]], HAIR, 5);
    facets(mb, [[0,.012,0,.064,.058],[.073,-.112,-.027,.085,.11],
        [.121,-.201,-.104,0,0]], HAIR, 5);
    facets(mb, [[0,0,0,.083,.066],[-.102,-.068,.124,.136,.101],[-.206,-.06,.206,0,0]], HAIR, 5);
    folds(mb, [
        [[-.042,0,0],[-.055,0,.04],[-.055,0,.083]],
        [[-.19,-.094,.157],[-.213,-.087,.198],[-.181,-.069,.209]],
        [[-.318,-.157,.211],[-.376,-.156,.286],[-.311,-.133,.391]],
        [[-.541,-.224,.387],[-.488,-.204,.411],[-.412,-.187,.448]],
        [[-.422,-.204,.462],[-.471,-.21,.514],[-.457,-.198,.602]]
    ], [RED_DARK,RED_DARK, RED,RED_DARK, [1,.29,.133],RED, RED,RED]);
}

function buildScarf(mb: MeshBuilder, end: boolean) {
    // 围巾沿局部 -Y 展开，末段向下回折。
    const light: RGB = [1,.347,.177], shade: RGB = [.576,.116,.06];
    if (!end) {
        folds(mb, [
            [[-.044,0,-.05],[0,0,.006],[.042,0,.075]],
            [[-.032,-.18,-.136],[0,-.18,-.042],[.074,-.18,.08]],
            [[-.038,-.36,-.185],[.012,-.36,-.071],[.06,-.36,.112]]
        ], [RED,RED_DARK, RED,shade]);
    } else {
        folds(mb, [
            [[-.038,.025,-.185],[.012,.025,-.071],[.06,.025,.112]],
            [[-.042,-.13,-.139],[-.021,-.143,-.041],[.013,-.153,.142]],
            [[-.042,-.249,-.039],[-.024,-.259,.003],[.023,-.234,.122]],
            [[-.044,-.367,.121],[-.028,-.331,.124],[.005,-.234,.218]],
            [[-.024,-.284,.226],[-.017,-.257,.264],[.005,-.189,.312]]
        ], [RED,shade, light,RED_DARK, RED,shade, RED,RED_DARK]);
    }
}

/**
 * 任意方向的棱台（细小的装饰件用，平面着色）：从 a（半径 r0）到 b（半径 r1），r1 = 0 时是圆锥。
 * capA / capB = 是否封上两头
 */
function tube(mb: MeshBuilder, ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    r0: number, r1: number, col: RGB, sides = 6, capA = true, capB = true) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    // 和轴垂直的两个方向 u、v
    let ux: number, uy: number, uz: number;
    if (Math.abs(dy) < 0.9) { ux = dz; uy = 0; uz = -dx; }   // 轴 × (0,1,0)
    else { ux = 0; uy = -dz; uz = dy; }                       // 轴 × (1,0,0)
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    const ring = (cx: number, cy: number, cz: number, r: number, i: number): number[] => {
        const a = (i / sides) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
        return [cx + ux * c + vx * s, cy + uy * c + vy * s, cz + uz * c + vz * s];
    };
    for (let i = 0; i < sides; i++) {
        const a0 = ring(ax, ay, az, r0, i), a1 = ring(ax, ay, az, r0, i + 1);
        if (r1 > 1e-4) {
            const b0 = ring(bx, by, bz, r1, i), b1 = ring(bx, by, bz, r1, i + 1);
            mb.quad(a0, a1, b1, b0, col, [mx, my, mz]);
            if (capB) mb.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], bx, by, bz, col, mx, my, mz);
        } else {
            mb.tri(a0[0], a0[1], a0[2], a1[0], a1[1], a1[2], bx, by, bz, col, mx, my, mz);
        }
        if (capA) mb.tri(a0[0], a0[1], a0[2], a1[0], a1[1], a1[2], ax, ay, az, col, mx, my, mz);
    }
}

/** 正反两面都画的薄片 a-b-c-d，nx/ny/nz 是薄片大致的法线方向 */
function sheet(mb: MeshBuilder, a: number[], b: number[], c: number[], d: number[], col: RGB,
    nx: number, ny: number, nz: number) {
    const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2, mz = (a[2] + c[2]) / 2;
    mb.quad(a, b, c, d, col, [mx + nx * 10, my + ny * 10, mz + nz * 10]);
    mb.quad(a, b, c, d, col, [mx - nx * 10, my - ny * 10, mz - nz * 10]);
}


let actorMat: Laya.BlinnPhongMaterial | null = null;
/** 弓手和箭共用的材质：折面顶点色 */
export function actorMaterial(): Laya.BlinnPhongMaterial {
    if (!actorMat) {
        actorMat = new Laya.BlinnPhongMaterial();
        actorMat.enableVertexColor = true;
        actorMat.albedoColor = new Laya.Color(1, 1, 1, 1);
        actorMat.specularColor = new Laya.Color(0, 0, 0, 1);

        actorMat.lock = true;
    }
    return actorMat;
}

function build(fn: (mb: MeshBuilder) => void): Laya.Mesh {
    const mb = new MeshBuilder();
    fn(mb);
    return mb.build()[0];
}

function addPart(pm: Laya.Mesh, parent: Laya.Sprite3D, x: number, y: number, z: number): Laya.MeshSprite3D {
    const node = new Laya.MeshSprite3D(pm);
    node.meshRenderer.sharedMaterial = actorMaterial();
    node.transform.localPosition = new Laya.Vector3(x, y, z);
    parent.addChild(node);
    return node;
}

let sharedArrow: Laya.Mesh | null = null;
/** 箭的模型：箭杆 + 箭头 + 三片尾羽。沿 +Z，箭头在 +Z 一端，中心在原点。所有箭共用一份 */
export function arrowMesh(): Laya.Mesh {
    if (sharedArrow) return sharedArrow;
    const mb = new MeshBuilder();
    const h = ARROW_LEN / 2;
    tube(mb, 0, 0, -h, 0, 0, h - 0.16, 0.018, 0.018, SHAFT, 5);
    tube(mb, 0, 0, h - 0.18, 0, 0, h, 0.05, 0, STEEL, 4);
    // 尾羽：三片薄片
    for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2, fx = Math.cos(a), fy = Math.sin(a);
        sheet(mb, [0, 0, -h + 0.02], [0, 0, -h + 0.24], [fx * 0.06, fy * 0.06, -h + 0.2], [fx * 0.085, fy * 0.085, -h],
            RED, -fy, fx, 0);
    }
    sharedArrow = mb.build()[0];
    sharedArrow.lock = true;
    return sharedArrow;
}

// ---------------- 各个部件 ----------------
/** 长弓（原点在弓把，竖着，弓背朝 +Z，两个弓梢往后弯）：深色弓身 + 金色缠线和纹饰 + 弓把 */
function buildBow(mb: MeshBuilder) {
    grip(mb);
    const curve = [[0, 0, 0.038], [0.15, -0.008, 0.034], [0.3, -0.03, 0.048], [0.45, -0.091, 0.031],
    [0.513, -0.171, 0.03], [TIP_Y, TIP_Z, 0.012]];
    for (const s of [1, -1]) {
        for (let i = 0; i < curve.length - 1; i++) {
            const a = curve[i], b = curve[i + 1];
            tube(mb, 0, s * a[0], a[1], 0, s * b[0], b[1], a[2], b[2], WOOD, 6, i === 0, true);
        }
        // 弓梢往前翘的小尖、缠线、金属箍
        tube(mb, 0, s * TIP_Y, TIP_Z, 0, s * (TIP_Y + 0.07), TIP_Z + 0.05, 0.038, 0.03, LEATHER, 5);
        tube(mb, 0, s * 0.11, -0.005, 0, s * 0.154, -0.008, 0.048, 0.047, CREAM, 6, false, false);
        tube(mb, 0, s * 0.42, -0.079, 0, s * 0.47, -0.105, 0.038, 0.035, WOOD, 6, false, false);
    }
    tube(mb, 0, -0.09, 0, 0, 0.09, 0, 0.035, 0.035, WOOD, 8);
}

// ---------------- 骨骼和动作 ----------------

/** 一根“骨头”：网格从原点沿 -Y 伸出，用 aim 让它指向目标点 */
class Bone {
    readonly node: Laya.MeshSprite3D;
    private q = new Laya.Quaternion();
    private s = new Laya.Vector3(1, 1, 1);
    private p = new Laya.Vector3();

    constructor(pm: Laya.Mesh, parent: Laya.Sprite3D, private ox: number, private oy: number, private oz: number,
        /** 网格原本的长度；指向目标时按距离拉伸 */
        private restLen: number, private minScale: number, private maxScale: number) {
        this.node = addPart(pm, parent, ox, oy, oz);
    }

    /** 把骨头的根部挪到新位置（父节点坐标系） */
    moveTo(x: number, y: number, z: number) {
        this.ox = x; this.oy = y; this.oz = z;
        this.p.setValue(x, y, z);
        this.node.transform.localPosition = this.p;
    }

    /** 指向目标点（父节点坐标系），并按距离拉伸 */
    aim(tx: number, ty: number, tz: number) {
        let dx = tx - this.ox, dy = ty - this.oy, dz = tz - this.oz;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len; dy /= len; dz /= len;
        // 把 (0,-1,0) 转到 (dx,dy,dz) 的最短旋转：轴 = (0,-1,0) × d，w = 1 + (0,-1,0)·d
        const w = 1 - dy;
        if (w < 1e-5) this.q.setValue(1, 0, 0, 0);   // 正上方：绕 X 轴转 180°
        else {
            const n = Math.hypot(dz, dx, w);
            this.q.setValue(-dz / n, 0, dx / n, w / n);
        }
        this.node.transform.localRotation = this.q;
        this.s.y = Math.min(this.maxScale, Math.max(this.minScale, len / this.restLen));
        this.node.transform.localScale = this.s;
    }
}

/**
 * 一条手臂：上臂 + 小臂两根骨头，手肘可以弯。
 * reach 给出手要到的位置，自动算出手肘的位置（两段骨头的反向运动学）：
 * 手离肩膀越近手肘弯得越厉害，手肘朝身体的后外侧顶出去
 */
class Arm {
    private upper: Bone;
    private fore: Bone;

    /** (sx, sy) = 肩膀的位置；side = 1 / -1，身体的哪一侧（手肘往这一侧顶） */
    constructor(upper: Laya.Mesh, fore: Laya.Mesh, parent: Laya.Sprite3D, private sx: number, private sy: number,
        private side: number) {
        this.upper = new Bone(upper, parent, sx, sy, 0, ARM / 2, 1, 1);
        this.fore = new Bone(fore, parent, sx, sy - ARM / 2, 0, ARM / 2, 1, 1);
    }

    /** 让手伸到 (tx, ty, tz)（身体坐标系）；够不着时手臂伸直指向它 */
    reach(tx: number, ty: number, tz: number) {
        const L = ARM / 2;
        let dx = tx - this.sx, dy = ty - this.sy, dz = tz;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        dx /= d; dy /= d; dz /= d;
        const r = Math.min(d, 2 * L - 0.004);
        // 手肘顶出去的方向：后、外、略朝下，去掉沿手臂方向的分量
        const relaxed = this.side > 0 ? smooth((tx - .17) / .21) : 0;
        let px = this.side * .92 - relaxed * 1.32, py = -.3 - relaxed * 1.32, pz = this.side < 0 ? -0.38 + 1.23 * smooth((tx + 0.15) / 0.28) : -.75 + relaxed * .68;
        const dot = px * dx + py * dy + pz * dz;
        px -= dx * dot; py -= dy * dot; pz -= dz * dot;
        const pl = Math.hypot(px, py, pz) || 1;
        const h = Math.sqrt(Math.max(0, L * L - r * r / 4));
        const ex = this.sx + dx * r / 2 + px / pl * h, ey = this.sy + dy * r / 2 + py / pl * h, ez = dz * r / 2 + pz / pl * h;
        this.upper.aim(ex, ey, ez);
        this.fore.moveTo(ex, ey, ez);
        this.fore.aim(this.sx + dx * r, this.sy + dy * r, dz * r);
    }
}

function smooth(t: number): number {
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
}

/**
 * 先绕 Z 轴转 side、再绕 X 轴转 back 的旋转。
 * 对一个沿 -Y 垂下的东西：back > 0 是往身后（-Z）飘，side 是左右晃
 */
function setSwing(q: Laya.Quaternion, back: number, side: number) {
    const sx = Math.sin(back / 2), cx = Math.cos(back / 2), sz = Math.sin(side / 2), cz = Math.cos(side / 2);
    q.setValue(sx * cz, -sx * sz, cx * sz, cx * cz);
}

/** 在当前局部姿势上叠加绕 Y 轴的转动，脚尖和手持物共用。 */
function turnLocal(q: Laya.Quaternion, angle: number) {
    const sn = Math.sin(angle / 2), cs = Math.cos(angle / 2);
    const { x, y, z, w } = q;
    q.setValue(x * cs - z * sn, y * cs + w * sn, z * cs + x * sn, w * cs - y * sn);
}

export class ArcherModel {
    readonly root = new Laya.Sprite3D("Player");
    private body = new Laya.Sprite3D("Body");
    private legL: Laya.MeshSprite3D;
    private legR: Laya.MeshSprite3D;
    private shinL: Laya.MeshSprite3D;
    private shinR: Laya.MeshSprite3D;
    private armBow: Arm;
    private armDraw: Arm;
    private ponytail: Laya.MeshSprite3D;
    private scarfTip: Laya.MeshSprite3D;
    private scarf: Laya.MeshSprite3D;
    private bow: Laya.MeshSprite3D;
    private strTop: Bone;
    private strBot: Bone;
    private nocked: Laya.MeshSprite3D;

    private walkPhase = 0;
    private walkAmp = 0;
    private time = 0;
    /** 头发/围巾往后飘的程度，比走路的起停慢半拍 */
    private flow = 0;
    private qA = new Laya.Quaternion();
    private qB = new Laya.Quaternion();
    private qKneeL = new Laya.Quaternion();
    private qKneeR = new Laya.Quaternion();
    private qBow = new Laya.Quaternion();
    private qPonytail = new Laya.Quaternion();
    private qScarfTip = new Laya.Quaternion();
    private qScarf = new Laya.Quaternion();
    private vBody = new Laya.Vector3(0, HIP, 0);
    private vBow = new Laya.Vector3();
    private vNock = new Laya.Vector3();
    /** 翻滚姿势用（1.2） */
    private qRoll = new Laya.Quaternion();
    /** 身体被 poseRoll 前倾过：下一次 pose 先把躯干转回来 */
    private leaning = false;

    constructor() {
        // 腿：大腿接在胯上，小腿接在大腿的膝盖处
        this.legL = addPart(build(buildThigh), this.root, 0.155, HIP, 0);
        this.legR = addPart(build(buildThigh), this.root, -0.155, HIP, 0);
        const shin = build(buildShin);
        this.shinL = addPart(shin, this.legL, 0, -KNEE, 0);
        this.shinR = addPart(shin, this.legR, 0, -KNEE, 0);

        this.body.transform.localPosition = this.vBody;
        this.root.addChild(this.body);

        addPart(build(buildTorso), this.body, 0, 0, 0);
        const head = addPart(build(buildHead), this.body, -.053, NECK, 0.01);
        const headPose = new Laya.Quaternion(0, 0, -.098, .9951864);
        turnLocal(headPose, .021);
        head.transform.localRotation = headPose;
        this.ponytail = addPart(build(buildTail), head, 0, 0.599, -0.208);
        this.scarf = addPart(build(mb => buildScarf(mb, false)), this.body, -0.039, 0.397, -0.236);
        this.scarfTip = addPart(build(mb => buildScarf(mb, true)), this.scarf, 0, -0.36, 0);

        this.armBow = new Arm(build(buildUpperArm), build(mb => buildForearm(mb, true)),
            this.body, SHOULDER_X, SHOULDER_Y, 1);
        this.armDraw = new Arm(build(buildUpperArm), build(mb => buildForearm(mb, false)),
            this.body, -SHOULDER_X, SHOULDER_Y, -1);

        this.bow = addPart(build(buildBow), this.body, 0, 0, 0);

        // 弓弦：上下两段，各自从弓梢指向搭箭点，拉弓时一起往后折
        const str = build(mb => tube(mb, 0, 0, 0, 0, -1, 0, 0.008, 0.008, STRING, 3));
        this.strTop = new Bone(str, this.bow, 0, TIP_Y, TIP_Z, 1, 0.1, 10);
        this.strBot = new Bone(str, this.bow, 0, -TIP_Y, TIP_Z, 1, 0.1, 10);

        // 搭在弦上的箭，只在拉弓时显示
        this.nocked = addPart(arrowMesh(), this.bow, 0, 0, 0);
        this.nocked.active = false;

        this.pose(0, false, 0, 0, false);
    }

    /**
     * 每帧更新动作。
     * moving = 这一帧有没有在走；aim = 举弓程度 0~1；draw = 弓弦往后拉的距离（0 ~ DRAW_MAX）；
     * showArrow = 弦上有没有箭
     */
    pose(dt: number, moving: boolean, aim: number, draw: number, showArrow: boolean) {
        if (this.leaning) {
            // 翻滚结束：躯干转回直立（原来的动作从不旋转躯干，所以这里只在翻滚后执行一次）
            this.qRoll.identity();
            this.body.transform.localRotation = this.qRoll;
            this.leaning = false;
        }
        this.time += dt;
        this.walkAmp += ((moving ? 1 : 0) - this.walkAmp) * Math.min(1, dt * 12);
        this.flow += ((moving ? 1 : 0) - this.flow) * Math.min(1, dt * 5);
        if (moving) this.walkPhase += dt * 11;
        const swing = Math.sin(this.walkPhase) * this.walkAmp;

        // 腿：大腿绕胯前后摆，两条腿相反；往前迈的那条腿膝盖弯起来（小腿往后收），落地时伸直
        const stride = Math.cos(this.walkPhase) * this.walkAmp;
        const stance = 0.229 * (1 - this.walkAmp);
        setSwing(this.qA, swing * 0.55 - Math.max(0, -stride) * 0.25, stance);
        setSwing(this.qB, -swing * 0.55 - Math.max(0, stride) * 0.25, -stance);
        this.legL.transform.localRotation = this.qA;
        this.legR.transform.localRotation = this.qB;
        setSwing(this.qKneeL, 0.04 + Math.max(0, -stride) * 1.1, -stance * .62);
        setSwing(this.qKneeR, 0.04 + Math.max(0, stride) * 1.1, stance * .62);
        turnLocal(this.qKneeL, stance * 2.38);
        turnLocal(this.qKneeR, -stance * 2.38);
        this.shinL.transform.localRotation = this.qKneeL;
        this.shinR.transform.localRotation = this.qKneeR;

        // 身体：走路时一步一颠，站着时轻微呼吸起伏
        this.vBody.y = HIP + Math.abs(Math.cos(this.walkPhase)) * 0.04 * this.walkAmp
            + Math.sin(this.time * 2.2) * 0.01 * (1 - this.walkAmp);
        this.body.transform.localPosition = this.vBody;

        // 发束斜向后上方，围巾第二节滞后于领口。
        const f = this.flow, bounce = Math.sin(this.walkPhase * 2) * this.walkAmp;
        const sway = Math.sin(this.time * 1.7);
        setSwing(this.qPonytail, 2.04 - 0.39 * f + bounce * 0.09, sway * 0.12);
        this.ponytail.transform.localRotation = this.qPonytail;
        setSwing(this.qScarf, 1.18 + 0.368 * f + bounce * 0.09, -0.87 + 0.57 * f + sway * 0.15);
        this.scarf.transform.localRotation = this.qScarf;
        setSwing(this.qScarfTip, 0.072 + 0.07 * f + Math.sin(this.walkPhase * 2 - 1.2) * this.walkAmp * 0.19,
            Math.sin(this.time * 1.7 - 0.9) * 0.24);
        this.scarfTip.transform.localRotation = this.qScarfTip;

        const k = smooth(aim);
        // 持弓手：平时垂在身侧略微靠前（手肘微弯），瞄准时把弓举到身前、手臂伸直
        const ba = 0.748 + swing * 0.2;
        const bx = SHOULDER_X + 0.216 + (BOW_AIM[0] - SHOULDER_X - 0.216) * k;
        const by = SHOULDER_Y - REACH * Math.cos(ba) + (BOW_AIM[1] - SHOULDER_Y + REACH * Math.cos(ba)) * k;
        const bz = REACH * Math.sin(ba) + (BOW_AIM[2] - REACH * Math.sin(ba)) * k;
        this.armBow.reach(bx, by, bz);

        // 弓跟着持弓手：平时斜着拎在手里（下弓梢朝后，不会戳到地），瞄准时竖直
        this.vBow.setValue(bx, by, bz);
        this.bow.transform.localPosition = this.vBow;
        setSwing(this.qBow, (1 - k) * 0.38, (1 - k) * -0.215);
        turnLocal(this.qBow, .306 * (1 - k));
        this.bow.transform.localRotation = this.qBow;

        // 弓弦和弦上的箭（弓自己的坐标系）
        const nockZ = TIP_Z - draw;
        this.strTop.aim(0, 0, nockZ);
        this.strBot.aim(0, 0, nockZ);
        this.nocked.active = showArrow;
        if (showArrow) {
            this.vNock.setValue(0, 0, nockZ + ARROW_LEN / 2);
            this.nocked.transform.localPosition = this.vNock;
        }

        // 拉弦手：平时前后摆臂（往前摆时手肘弯得多一些），瞄准时去够搭箭点并跟着弦往后拉，手肘往后外侧顶出去
        const da = -swing * 0.6, dr = REACH - 0.07 * Math.max(0, da);
        const rest = 1 - this.walkAmp;
        const rx = -SHOULDER_X - 0.04 + rest * 0.023;
        const ry = SHOULDER_Y - dr * Math.cos(da) + rest * 0.128, rz = dr * Math.sin(da) + rest * 0.163;
        // 手腕和搭箭点共用同一轨迹。
        const wristZ = BOW_AIM[2] + nockZ;
        this.armDraw.reach(rx + (BOW_AIM[0] - rx) * k, ry + (BOW_AIM[1] - ry) * k, rz + (wristZ - rz) * k);
    }

    /**
     * 蓄力姿势（1.2）：和射箭一样举弓、拉弦，拉满后保持；full = 已经满蓄，弓弦轻微颤动表示蓄满。
     * aim、draw 的含义同 pose。蓄力时可以慢走，所以照常传 moving
     */
    poseCharge(dt: number, moving: boolean, aim: number, draw: number, full: boolean) {
        const tremble = full ? Math.sin(this.time * CHARGE_TREMBLE_FREQ) * CHARGE_TREMBLE : 0;
        this.pose(dt, moving, aim, Math.max(0, draw + tremble), true);
    }

    /**
     * 翻滚姿势（1.2）：先按站立姿势摆好，再把躯干往前压、身体放低、两腿收起来，形成一个低开销的"前扑"动作。
     * progress = 翻滚进度 0~1，压低程度按 sin(π·progress) 先压下再起身
     */
    poseRoll(dt: number, progress: number) {
        this.pose(dt, false, 0, 0, false);
        const lean = Math.sin(Math.PI * Math.min(1, Math.max(0, progress)));
        setSwing(this.qRoll, lean * ROLL_LEAN, 0);   // 绕 X 轴正向转 = 上半身朝 +Z（前方）倾
        this.body.transform.localRotation = this.qRoll;
        this.leaning = true;
        this.vBody.y = HIP * (1 - ROLL_CROUCH * lean);
        this.body.transform.localPosition = this.vBody;
        // 大腿往前抬、小腿往后折（蹲下）
        setSwing(this.qA, -lean * ROLL_THIGH, 0);
        this.legL.transform.localRotation = this.qA;
        this.legR.transform.localRotation = this.qA;
        setSwing(this.qKneeL, lean * ROLL_KNEE, 0);
        this.shinL.transform.localRotation = this.qKneeL;
        this.shinR.transform.localRotation = this.qKneeL;
    }

    /**
     * 游泳姿势（5.1）：占位。身体放低、随水波起伏，手臂像划水一样摆动，不举弓。
     * moving = 这一帧在游动（有划水动作）。现在复用 pose 的走路动作把身体压低，等专门的游泳动画再细化。
     */
    poseSwim(dt: number, moving: boolean) {
        this.pose(dt, moving, 0, 0, false);
        this.vBody.y = HIP * SWIM_CROUCH;   // 身体沉进水里
        this.body.transform.localPosition = this.vBody;
    }

    /**
     * 攀爬姿势（5.1）：占位。身体贴向坡面（略前倾），四肢交替攀附，不举弓。
     * climbing = 这一帧在往上爬（有攀附动作）。
     */
    poseClimb(dt: number, climbing: boolean) {
        this.pose(dt, climbing, 0, 0, false);
        setSwing(this.qRoll, CLIMB_LEAN, 0);   // 躯干朝坡面前倾
        this.body.transform.localRotation = this.qRoll;
        this.leaning = true;
    }

    /**
     * 滑翔姿势（5.1）：占位。身体舒展，双臂张开（抓滑翔伞/御风），不举弓。
     * 没有专门的滑翔伞模型，暂时借翻滚结束后的直立姿势，等美术资源再补。
     */
    poseGlide(dt: number) {
        this.pose(dt, false, 0, 0, false);
    }

    /** 箭离弦的位置（模型自己的坐标系：x 向左右、y 向上、z 向前） */
    static readonly MUZZLE = [BOW_AIM[0], HIP + BOW_AIM[1], BOW_AIM[2] + 0.3];
}
