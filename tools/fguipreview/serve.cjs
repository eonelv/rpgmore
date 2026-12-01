// 预览用静态服务：/ → www，/resources、/gen → 项目 assets（和 IDE 构建后的资源根一致）
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const WWW = path.join(__dirname, 'www'), ASSETS = path.resolve(__dirname, '../../assets');
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.fui': 'application/octet-stream' };
http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    const root = /^\/(resources|gen)\//.test(u) ? ASSETS : WWW;
    const f = path.join(root, u === '/' ? 'index.html' : u);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
}).listen(+process.argv[2] || 18555, '127.0.0.1');
