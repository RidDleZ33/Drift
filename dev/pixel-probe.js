/* DRIFT — Phase 0b exit probe (0b pixel proof).
   What it measured (2026-12-03, kept as the script behind the claim):

   1. A frozen ARENA frame is byte-stable across FRESH browser launches when
      captured as the first page (dev/pixel-stab.js): shot-vs-shot 400 ms
      apart, same page → equal; launch A vs launch B → equal. A SECOND page
      in the same browser process is NOT stable → the suite compares inside
      one page, never against a cross-process golden.
   2. The 0-S tree (tag phase-0s-done, pre-0b) and the 0b tree render the
      same frozen ARENA frame IDENTICALLY: 0 / 921,600 differing pixels,
      max channel delta 0 (the HUD clock must be frozen too — its tenths
      digit is wall-clock luck, worth 61 px / delta 87 when it disagrees).
      That is the "ARENA pixel-unchanged" claim, measured across the
      commit boundary.
   3. SYSTEM mode: moving camera.pan changes the frame (the camera reaches
      the screen); ARENA: mutating camera.pan does not (the per-frame
      re-pin makes the camera unreachable in the classic mode).

   Run:  git worktree add .wt-0s 30ec8f6 && node dev/pixel-probe.js
   Requires: playwright-core, Pillow (python3). Delete the worktree after. */
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--disable-gpu-compositing',
  '--force-color-profile=srgb', '--mute-audio', '--autoplay-policy=no-user-gesture-required'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

function serve(root) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent((req.url || '/').split(/[?#]/)[0]);
      let file = path.normalize(path.join(root, p === '/' ? 'index.html' : p));
      if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

const FREEZE = `(async () => {
  const M = await import('/src/main.js');
  const d = window.__drift;
  d.game.state = 'PAUSE';
  d.game.banner = 0; d.game.shake = 0; d.game.flash = 0; d.game.telemetry = true;
  d.game.t = 0;                                // the HUD clock is wall-clock-luck
                                               // otherwise: freeze it too
  const s = d.ship;
  if (s) { s.vx = 0; s.vy = 0; s.av = 0; s.a = 0; s.invuln = 0; s.throttle = 0; s.hull = 100; s.dv = 0; s.flash = 0; s.retro = false; }
  d.world.bullets.length = 0;
  M.particles.length = 0; M.sparks.length = 0; M.rings.length = 0;
  M.stars.draw = () => {};
  d.world.rocks.forEach((r, i) => {
    r.x = 200 + i * 240; r.y = 160 + (i % 3) * 180;
    r.vx = 0; r.vy = 0; r.av = 0; r.a = 0.5; r.glow = 0;
  });
  for (const id of ['title', 'stats', 'touch', 'hint']) {
    const el = document.getElementById(id); if (el) el.classList.add('hidden');
  }
  for (const sel of ['.keys', '.keys-touch']) document.querySelectorAll(sel).forEach(el => el.classList.add('hidden'));
  return { rocks: d.world.rocks.length, seed: d.seedPin };
})()`;

async function capture(root, out) {
  const server = await serve(root);
  const url = 'http://127.0.0.1:' + server.address().port + '/#seed=20261203';
  const browser = await chromium.launch({ headless: true, args: ARGS });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();            // FIRST page — the measured-stable slot
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('!!window.__drift', null, { timeout: 5000 });
  const info = await page.evaluate(FREEZE);
  await page.waitForTimeout(450);
  const buf = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } });
  fs.writeFileSync(out, buf);
  await browser.close();
  server.close();
  return info;
}

(async () => {
  const root = path.resolve(__dirname, '..');
  const wt = path.join(root, '.wt-0s');
  const a = await capture(wt, path.join(root, 'preview-0s.png'));
  const b = await capture(root, path.join(root, 'preview-0b.png'));
  console.log('0-S frame:', a, '\n0b frame:', b);
  const { execFileSync } = require('child_process');
  const out = execFileSync('python3', ['-c', `
from PIL import Image
import sys
a = Image.open('${path.join(root, 'preview-0s.png')}').convert('RGB')
b = Image.open('${path.join(root, 'preview-0b.png')}').convert('RGB')
if a.size != b.size: print('SIZE DIFFER', a.size, b.size); sys.exit(0)
pa, pb = a.load(), b.load()
W, H = a.size
diff = 0; worst = 0
for y in range(H):
    for x in range(W):
        c1, c2 = pa[x, y], pb[x, y]
        d = max(abs(c1[0]-c2[0]), abs(c1[1]-c2[1]), abs(c1[2]-c2[2]))
        if d: diff += 1
        worst = max(worst, d)
print('diff px:', diff, '/', W*H, '=', round(100*diff/(W*H), 4), '%  max channel delta:', worst)
`], { encoding: 'utf8' });
  console.log(out.trim());
})().catch(e => { console.error('probe failed:', e.message); process.exit(1); });
