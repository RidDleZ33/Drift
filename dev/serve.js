/* DRIFT — zero-dependency static server for local play.
   The game is plain ES modules over http(s): no build, no bundler, no
   framework here either. Run `node dev/serve.js [port]` and open the printed
   URL. Hash tokens (#touch, #seed=NNNN, #fast, #mode=system) work as usual —
   the server never sees them. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split(/[?#]/)[0]);
  let file = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('outside root'); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) { file = path.join(file, 'index.html'); err = undefined; }
    if (err && !fs.existsSync(file)) {
      const p = path.extname(file) ? file : file + '.js';   // /src/cfg -> /src/cfg.js
      if (fs.existsSync(p)) file = p;
      else { res.writeHead(404); return res.end('404: ' + urlPath); }
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
});

const PORT = +process.argv[2] || 8000;
server.listen(PORT, '127.0.0.1', () => {
  const h = '#seed=' + (Date.now() % 100000000);
  console.log('DRIFT // static host up (no build, no deps)');
  console.log('  http://127.0.0.1:' + PORT + '/');
  console.log('  pinned-seed run:  http://127.0.0.1:' + PORT + '/' + h);
  console.log('  phone layout:     http://127.0.0.1:' + PORT + '/#touch');
});
