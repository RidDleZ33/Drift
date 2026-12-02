/* The decisive test: a central well inside a WRAPPING arena.
   Prediction: circular orbits are only sane for r < min(W,H)/2 (the seam is the
   star's antipode). Inside the seam, energy should be conserved to solver noise. */
const fs = require('fs'), cp = require('child_process');
const G = require('path').join(__dirname, '..', '..', 'game.js');
const ROOT = require('path').join(__dirname, '..', '..');
const ORIG = fs.readFileSync(G, 'utf8');
// These probes rewrite game.js in place. If the probe throws, an unpatched
// file must still come back, or the branch silently inherits a patched game.
process.on('exit', () => { try { fs.writeFileSync(G, ORIG); } catch { } });
const NL = ORIG.includes('\r\n') ? '\r\n' : '\n';
const SCHEME = process.env.SCHEME || 'euler';
const MU = '6.5e6', STAR_M = '9.7e16', SR = 120;

let src = ORIG;
src = src.replace('  BODY_CAP: 130,', `  BODY_CAP: 130,${NL}  MU_STAR: ${MU}, STAR_R: ${SR}, STAR_CUT: 1e9,${NL}  STAR_M: ${STAR_M},`);
src = src.replace('const world = { rocks: [], bullets: [], ship: null };',
  'const world = { rocks: [], bullets: [], ship: null };' + NL +
  `const star = { id: 0, kind: "star", x: 0, y: 0, vx: 0, vy: 0, av: 0, a: 0, m: ${STAR_M}, invM: 1 / ${STAR_M},` + NL +
  `  I: 1, invI: 0, r: ${SR}, e: 0, cd: 0, dead: false, static: false,` + NL +
  '  ke() { return 0.5 * this.m * (this.vx * this.vx + this.vy * this.vy); },' + NL +
  '  speed() { return Math.hypot(this.vx, this.vy); }, setMass(mm) { this.m = mm; this.invM = 1 / mm; },' + NL +
  '  integrate(dt) { this.x += this.vx * dt; this.y += this.vy * dt; } };' + NL +
  'let gacc = { x: 0, y: 0 };' + NL +
  'function gk(b, h) {' + NL +
  '  const dx = wrapDelta(star.x - b.x, W.w), dy = wrapDelta(star.y - b.y, W.h);' + NL +
  '  const r2 = dx * dx + dy * dy, soft = r2 + CFG.STAR_R * CFG.STAR_R;' + NL +
  '  const a = CFG.MU_STAR / (soft * Math.sqrt(soft));' + NL +
  '  return [dx * a * h, dy * a * h];' + NL + '}' + NL +
  'function kickPass(b, h) {' + NL +
  '  const k = gk(b, h); gacc.x += b.m * k[0]; gacc.y += b.m * k[1]; b.vx += k[0]; b.vy += k[1];' + NL + '}');

const h = SCHEME === 'kdk' ? 'dt * 0.5' : 'dt';
src = src.replace('  /* ---- integrate every body',
`  if (CFG.MU_STAR > 0) {
    gacc.x = 0; gacc.y = 0;
    for (const r of world.rocks) kickPass(r, ${h});
    for (const b of world.bullets) kickPass(b, ${h});
    if (ship && !ship.dead) kickPass(ship, ${h});
    star.vx -= gacc.x * star.invM; star.vy -= gacc.y * star.invM;
    star.x += star.vx * dt; star.y += star.vy * dt;
  }
` + '  /* ---- integrate every body');
if (SCHEME === 'kdk') {
  src = src.replace('  /* ---- broadphase: every unordered pair, exactly once ------------------ */',
`  if (CFG.MU_STAR > 0) {
    const b0 = { x: gacc.x, y: gacc.y };
    for (const r of world.rocks) if (!r.dead) kickPass(r, dt * 0.5);
    for (const b of world.bullets) if (!b.dead) kickPass(b, dt * 0.5);
    if (ship && !ship.dead) kickPass(ship, dt * 0.5);
    star.vx -= (gacc.x - b0.x) * star.invM; star.vy -= (gacc.y - b0.y) * star.invM;
  }
` + '  /* ---- broadphase: every unordered pair, exactly once ------------------ */');
}
src = src.replace('function resetWorld() {' + NL + '  world.rocks.length = 0;',
  'function resetWorld() {' + NL + '  star.x = W.w / 2; star.y = W.h / 2; star.vx = 0; star.vy = 0;' + NL + '  world.rocks.length = 0;');
src = src.replace("if (location.hash === '#fast')", "globalThis.__p = { star };" + NL + "if (location.hash === '#fast')");
fs.writeFileSync(G, src);

fs.writeFileSync('/tmp/gc5.js', `
const T = require(${JSON.stringify(require('path').join(ROOT, 'dev/stub.js'))}).install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, W, step, setKeys, resetWorld } = T;
const star = globalThis.__p.star;
game.sandbox = true; game.state = 'PLAY';
const R = CFG.STAR_R;
const vcirc = r => r * Math.sqrt(CFG.MU_STAR) / Math.pow(r*r + R*R, 0.75);
const pot = b => { const dx = star.x - b.x, dy = star.y - b.y;
  return -CFG.MU_STAR * b.m / Math.sqrt(dx*dx + dy*dy + R*R); };
function orbit(r0, seconds) {
  resetWorld(); world.rocks.length = 0; world.bullets.length = 0; setKeys({});
  const sh = world.ship;
  Object.assign(sh, { av: 0, a: 0, invuln: 1e9 });
  star.x = W.w / 2; star.y = W.h / 2; star.vx = 0; star.vy = 0;
  sh.x = W.w / 2 + r0; sh.y = W.h / 2; sh.vx = 0; sh.vy = vcirc(r0);
  const E = () => sh.ke() + star.ke() + pot(sh);
  const L = () => { const dx = star.x - sh.x, dy = star.y - sh.y;
    return (sh.x - star.x) * sh.vy - (sh.y - star.y) * sh.vx; };
  const E0 = E(), L0 = L();
  let rmin = 1e9, rmax = 0, wraps = 0, px = sh.x, py = sh.y;
  const n = Math.round(seconds / CFG.DT);
  for (let i = 0; i < n; i++) {
    step(CFG.DT);
    if (Math.abs(sh.x - px) > 40 || Math.abs(sh.y - py) > 40) wraps++;
    px = sh.x; py = sh.y;
    const dx = star.x - sh.x, dy = star.y - sh.y;
    const r = Math.hypot(dx, dy);
    if (r < rmin) rmin = r; if (r > rmax) rmax = r;
  }
  const E1 = E(), L1 = L();
  console.log('  r0=' + String(r0).padStart(3) + ' m (seam at 360)  v=' + vcirc(r0).toFixed(0).padStart(3) + ' m/s  ' +
    'wraps ' + String(wraps).padStart(3) + '   r range ' + rmin.toFixed(0).padStart(4) + '..' + rmax.toFixed(0).padStart(4) +
    '   E drift ' + (100*(E1-E0)/Math.abs(E0)).toFixed(2).padStart(7) + ' %   L drift ' +
    (100*Math.abs(L1-L0)/Math.abs(L0)).toFixed(1).padStart(7) + ' %');
}
console.log('SCHEME=${SCHEME}  arena ' + W.w + 'x' + W.h + '  ->  the wrap seam sits ' +
  (Math.min(W.h, W.w) / 2) + ' m from the star');
console.log('  a circular orbit only fits inside the arena if r < ' + (Math.min(W.h, W.w) / 2) + ' m');
console.log();
for (const r of [150, 200, 250, 300, 340]) orbit(r, 120);
console.log();
for (const r of [400, 500, 600]) orbit(r, 120);
`);
const r = cp.spawnSync('node', ['/tmp/gc5.js'], { encoding: 'utf8', maxBuffer: 64e6 });
console.log(r.stdout || ''); if (r.stderr) console.log('stderr:', r.stderr.slice(0, 500));
fs.writeFileSync(G, ORIG);
console.log('restored:', cp.execSync('git status --short', { cwd: ROOT, encoding: 'utf8' }).trim() || 'clean');
