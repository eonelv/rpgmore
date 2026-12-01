// 低多边形草原示意背景（长风原·牧歌坪），只为设计稿衬底，用固定种子生成
(function () {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const W = 1280, H = 720;
    const lerp = (a, b, t) => a + (b - a) * t;
    const mix = (c1, c2, t) => {
        const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
        const a = p(c1), b = p(c2);
        return "#" + a.map((v, i) => Math.round(lerp(v, b[i], t)).toString(16).padStart(2, "0")).join("");
    };
    let out = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb4d6"/><stop offset="0.6" stop-color="#cfe3e6"/><stop offset="1" stop-color="#f2e6c8"/></linearGradient>
<radialGradient id="sun" cx="0.78" cy="0.18" r="0.35"><stop offset="0" stop-color="#fff6d8" stop-opacity="0.9"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/><rect width="${W}" height="${H}" fill="url(#sun)"/>`;
    // 云
    for (let i = 0; i < 6; i++) {
        const cx = rnd() * W, cy = 40 + rnd() * 140, w = 80 + rnd() * 120;
        out += `<polygon points="${cx - w},${cy} ${cx - w * 0.4},${cy - 18} ${cx + w * 0.2},${cy - 24} ${cx + w},${cy}" fill="#ffffff" opacity="0.55"/>`;
    }
    // 远山（三层）
    const ridge = (base, amp, c1, c2, n) => {
        const pts = [];
        for (let i = 0; i <= n; i++) pts.push([(i / n) * W, base - rnd() * amp]);
        for (let i = 0; i < n; i++) {
            const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
            const mx = (x1 + x2) / 2 + (rnd() - 0.5) * 30, my = Math.min(y1, y2) - rnd() * amp * 0.4;
            out += `<polygon points="${x1},${y1} ${mx},${my} ${x2},${y2} ${x2},${H} ${x1},${H}" fill="${mix(c1, c2, rnd())}"/>`;
            out += `<polygon points="${x1},${y1} ${mx},${my} ${(x1 + x2) / 2},${base + 20}" fill="${mix(c1, "#ffffff", 0.18)}" opacity="0.6"/>`;
        }
    };
    ridge(300, 110, "#8aa7b8", "#9fb7c2", 9);
    ridge(360, 80, "#6f9a86", "#86ab8e", 12);
    ridge(420, 60, "#6c9a58", "#85ad62", 16);
    // 近处草地三角网
    const rows = 7, cols = 18;
    const grid = [];
    for (let r = 0; r <= rows; r++) {
        grid.push([]);
        for (let c = 0; c <= cols; c++) {
            const y = 430 + Math.pow(r / rows, 1.4) * 300 + (r ? (rnd() - 0.5) * 18 : 0);
            const x = (c / cols) * W + (c && c < cols ? (rnd() - 0.5) * 50 : 0);
            grid[r].push([x, y]);
        }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const a = grid[r][c], b = grid[r][c + 1], d = grid[r + 1][c], e = grid[r + 1][c + 1];
        const t = r / rows;
        out += `<polygon points="${a} ${b} ${e}" fill="${mix("#86b860", "#5d9444", t * 0.6 + rnd() * 0.4)}"/>`;
        out += `<polygon points="${a} ${e} ${d}" fill="${mix("#7aae56", "#4f853a", t * 0.6 + rnd() * 0.4)}"/>`;
    }
    // 树
    const tree = (x, y, k) => {
        out += `<rect x="${x - 3 * k}" y="${y - 14 * k}" width="${6 * k}" height="${16 * k}" fill="#6e4a2e"/>`;
        out += `<polygon points="${x - 22 * k},${y - 12 * k} ${x},${y - 70 * k} ${x + 22 * k},${y - 12 * k}" fill="#3f7a44"/>`;
        out += `<polygon points="${x},${y - 70 * k} ${x + 22 * k},${y - 12 * k} ${x + 4 * k},${y - 16 * k}" fill="#2f5f36"/>`;
        out += `<polygon points="${x - 16 * k},${y - 38 * k} ${x},${y - 88 * k} ${x + 16 * k},${y - 38 * k}" fill="#4f9150"/>`;
    };
    [[140, 470, 0.9], [210, 488, 1.1], [1020, 460, 0.8], [1090, 480, 1.2], [1180, 500, 1], [80, 520, 1.3], [380, 445, 0.6], [880, 448, 0.55]].forEach(([x, y, k]) => tree(x, y, k));
    // 驿站小屋
    out += `<polygon points="760,430 800,404 840,430" fill="#a8473a"/><rect x="768" y="430" width="64" height="26" fill="#e4d6b0"/><rect x="794" y="438" width="12" height="18" fill="#6e4726"/>`;
    // 石头
    [[300, 600], [980, 640], [560, 520]].forEach(([x, y]) => {
        out += `<polygon points="${x - 26},${y} ${x - 14},${y - 22} ${x + 10},${y - 26} ${x + 28},${y}" fill="#9a9488"/><polygon points="${x - 14},${y - 22} ${x + 10},${y - 26} ${x + 4},${y - 6}" fill="#b9b3a6"/>`;
    });
    // 狼（敌人）
    const wolf = (x, y) => {
        out += `<polygon points="${x - 26},${y} ${x - 20},${y - 18} ${x + 14},${y - 20} ${x + 24},${y - 30} ${x + 30},${y - 22} ${x + 26},${y - 12} ${x + 20},${y}" fill="#5e5f66"/><polygon points="${x - 20},${y - 18} ${x + 14},${y - 20} ${x},${y - 10}" fill="#7d7f88"/>`;
    };
    wolf(820, 540); wolf(900, 575); wolf(760, 590);
    // 主角（弓手）
    const px = 600, py = 560;
    out += `<ellipse cx="${px}" cy="${py + 4}" rx="22" ry="7" fill="#000" opacity="0.25"/>`;
    out += `<polygon points="${px - 10},${py} ${px - 12},${py - 40} ${px + 12},${py - 40} ${px + 10},${py}" fill="#3f6e6a"/>`;
    out += `<polygon points="${px - 14},${py - 40} ${px},${py - 60} ${px + 14},${py - 40}" fill="#e4d6b0"/>`;
    out += `<circle cx="${px}" cy="${py - 68}" r="10" fill="#f0d2b0"/><polygon points="${px - 11},${py - 70} ${px},${py - 84} ${px + 11},${py - 70}" fill="#2a2a32"/>`;
    out += `<path d="M${px + 18} ${py - 74} q14 24 0 48" stroke="#8a5a32" stroke-width="3" fill="none"/>`;
    // 箭矢轨迹与命中
    out += `<line x1="${px + 22}" y1="${py - 50}" x2="805" y2="${545 - 15}" stroke="#bff3ff" stroke-width="2" opacity="0.9"/><circle cx="808" cy="528" r="10" fill="#bff3ff" opacity="0.5"/>`;
    // 预警圈
    out += `<ellipse cx="880" cy="580" rx="70" ry="22" fill="#e2604f" opacity="0.22" stroke="#ff8a6a" stroke-width="2"/>`;
    document.querySelectorAll(".scene").forEach((el) => (el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${out}</svg>`));
})();
