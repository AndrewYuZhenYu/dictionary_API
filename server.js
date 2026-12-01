// Local-only static server and streaming DeepSeek proxy. No dependency or API key storage.
const http = require('node:http');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');

const PORT = process.env.PORT === undefined ? 8787 : Number(process.env.PORT);
const HOST = '127.0.0.1';
const UPSTREAM = process.env.DEEPSEEK_API_ENDPOINT || 'https://api.deepseek.com/chat/completions';
const HTML_FILES = new Map([
    ['/', 'dictionary_workspace.html'],
    ['/dictionary_workspace.html', 'dictionary_workspace.html'],
    ['/dictionary_workspace_right.html', 'dictionary_workspace_right.html'],
    ['/dictionary_v11.html', 'dictionary_v11.html'],
    ['/dictionary_v10.5.html', 'dictionary_v10.5.html'],
    ['/dictionary_v10.3.html', 'dictionary_v10.3.html'],
    ['/dictionary_v10.2.html', 'dictionary_v10.2.html'],
    ['/dictionary_v10.1.html', 'dictionary_v10.1.html'],
    ['/dictionary_v10.html', 'dictionary_v10.html']
]);
const ASSET_FILES = new Map([
    ['/wordlist.js', 'wordlist.js'],
    ['/workspace_bridge.js', 'workspace_bridge.js'],
    ['/workspace_right_enhancements.js', 'workspace_right_enhancements.js'],
    ['/workspace_sync_core.js', 'workspace_sync_core.js'],
    ['/workspace_cloud.js', 'workspace_cloud.js'],
    ['/vendor/fflate.min.js', 'vendor/fflate.min.js']
]);
const IMAGE_FILES = new Map([
    ['/assets/huanyu-wentong-favicon.png', ['assets/huanyu-wentong-favicon.png', 'image/png']],
    ['/assets/huanyu-wentong-mark-160.webp', ['assets/huanyu-wentong-mark-160.webp', 'image/webp']],
    ['/assets/huanyu-wentong-wordmark-600.webp', ['assets/huanyu-wentong-wordmark-600.webp', 'image/webp']]
]);

const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, `http://${HOST}`).pathname;
    const htmlFile = HTML_FILES.get(pathname);
    const assetFile = ASSET_FILES.get(pathname);
    const imageFile = IMAGE_FILES.get(pathname);
    if (req.method === 'GET' && htmlFile) {
        try {
            const html = await fs.promises.readFile(path.join(__dirname, htmlFile), 'utf8');
            const marked = html.replace('</head>', '<meta name="dictionary-local-proxy" content="1">\n</head>');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(marked);
        } catch {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Cannot read ${htmlFile}`);
        }
        return;
    }
    if (req.method === 'GET' && assetFile) {
        try {
            const source = await fs.promises.readFile(path.join(__dirname, assetFile));
            res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(source);
        } catch {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Cannot read ${assetFile}`);
        }
        return;
    }
    if (req.method === 'GET' && imageFile) {
        try {
            const source = await fs.promises.readFile(path.join(__dirname, imageFile[0]));
            res.writeHead(200, { 'Content-Type': imageFile[1], 'Cache-Control': 'public, max-age=86400' });
            res.end(source);
        } catch {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Cannot read ${imageFile[0]}`);
        }
        return;
    }
    if (req.method !== 'POST' || req.url !== '/api/chat/completions') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
    }
    const authorization = req.headers.authorization || '';
    if (!authorization.startsWith('Bearer ')) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: { message: '缺少 API Key' } }));
        return;
    }
    const chunks = [];
    let size = 0;
    try {
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 256 * 1024) {
                res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: { message: '请求内容过大' } }));
                return;
            }
            chunks.push(chunk);
        }
    } catch {
        if (!res.destroyed) res.end();
        return;
    }
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    try {
        const upstream = await fetch(UPSTREAM, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': authorization,
                'Accept': 'text/event-stream'
            },
            body: Buffer.concat(chunks),
            signal: controller.signal
        });
        res.writeHead(upstream.status, {
            'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
        });
        if (upstream.body) {
            const source = Readable.fromWeb(upstream.body);
            source.on('error', () => { if (!res.destroyed) res.end(); });
            source.pipe(res);
        }
        else res.end();
    } catch (error) {
        if (res.destroyed) return;
        if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: { message: '本地代理无法连接 DeepSeek，请检查网络连接' } }));
    }
});

server.listen(PORT, HOST, () => {
    console.log(`Open http://${HOST}:${server.address().port}/dictionary_workspace.html`);
});
