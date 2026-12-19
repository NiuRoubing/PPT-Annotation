'use strict';

/**
 * 交互层预览服务器：把 src/renderer 直接跑在浏览器里，用于电脑 / 手机试笔感。
 * 桌面端（Electron）不需要这个脚本，它只是替代桌面壳来调试前端。
 *
 *   npm run preview            # 监听 8099
 *   PORT=9000 npm run preview  # 换端口
 */

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'src', 'renderer');
const PORT = Number(process.env.PORT || 8099);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

http
  .createServer((req, res) => {
    const requested = decodeURIComponent(req.url.split('?')[0]);
    const filePath = path.join(ROOT, requested === '/' ? 'index.html' : requested);

    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, buffer) => {
      if (err) {
        res.writeHead(404).end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(buffer);
    });
  })
  .listen(PORT, '0.0.0.0', () => {
    const addresses = [];
    Object.values(os.networkInterfaces()).forEach((list) => {
      (list || []).forEach((item) => {
        if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
      });
    });

    console.log(`本机浏览器：http://localhost:${PORT}/`);
    addresses.forEach((ip) => console.log(`同一局域网手机：http://${ip}:${PORT}/`));
    console.log('按 Ctrl+C 停止');
  });
