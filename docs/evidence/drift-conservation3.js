/* Proper kick-drift-kick vs semi-implicit Euler, star as a real Body.
   Kick helpers live at module scope so both halves see them. */
const fs = require('fs'), cp = require('child_process');
const path = require('path');
const G = path.join(__dirname, '..', '..', 'game.js');
const ROOT = path.join(__dirname, '..', '..');
const ORIG = fs.readFileSync(G, 'utf8');
// These probes rewrite game.js in place. If the probe throws, an unpatched
// file must still come back, or the branch silently inherits a patched game.
process.on('exit', () => { try { fs.writeFileSync(G, ORIG); } catch { } });
const NL = ORIG.includes('\r\n') ? '\r\n' : '\n';
const SCHEME = process.env.SCHEME || 'euler';
const MU = '6.5e6', STAR_M = '9.7e16', SR = Number(process.env.SR || 120);

let src = ORIG;
src = src.replace('  BODY_CAP: 130,', `  BODY_CAP: 130,${NL}  MU_STAR: ${MU}, STAR_R: ${SR}, STAR_CUT: 1e9,${NL}  STAR_M: ${STAR_M},`);

/* module-scope star + gravity helpers, injected next to `world` */
src = src.replace('const world = { rocks: [], bullets: [], ship: null };',
  'const world = { rocks: [], bullets: [], ship: null };' + NL +
  `const star = { id: 0, kind: "star", x: 0, y: 0, vx: 0, vy: 0, av: 0, a: 0, m: ${STAR_M}, invM: 1 / ${STAR_M},` + NL +
  `  I: 1, invI: 0, r: ${SR}, e: 0, cd: 0, dead: false, static: false,` + NL +
  '  ke() { return 0.5 * this.m * (this.vx * this.vx + this.vy * this.vy); },' + NL +
  '  speed() { return Math.hypot(this.vx, this.vy); }, setMass(mm) { this.m = mm; this.invM = 1 / mm; },' + NL +
  '  integrate(dt) { this.x += this.vx * dt; this.y += this.vy * dt; } };' + NL +
  `let gacc = { x: 0, y: 0 };${NL}` +
  'function gk(b, h) {' + NL +
  '  const dx = wrapDelta(star.x - b.x, W.w), dy = wrapDelta(star.y - b.y, W.h);' + NL +
  '  const r2 = dx * dx + dy * dy, soft = r2 + CFG.STAR_R * CFG.STAR_R;' + NL +
  '  const a = CFG.MU_STAR / (soft * Math.sqrt(soft));' + NL +
  '  return [dx * a * h, dy * a * h];' + NL + '}' + NL +
  'function kickPass(b, h) {' + NL +
  '  const k = gk(b, h); gacc.x += b.m * k[0]; gacc.y += b.m * k[1]; b.vx += k[0]; b.vy += k[1];' + NL + '}');

const alive = SCHEME === 'kdk' ? 'if (!r.dead) ' : '';
const h = SCHEME === 'kdk' ? 'dt * 0.5' : 'dt';

src = src.replace('  /* ---- integrate every body',
`  if (CFG.MU_STAR > 0) {                                /* PROBE gravity: kick 1 */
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
`  if (CFG.MU_STAR > 0) {                                /* PROBE gravity: kick 2 */
    const before = { x: gacc.x, y: gacc.y };
    for (const r of world.rocks) if (!r.dead) kickPass(r, dt * 0.5);
    for (const b of world.bullets) if (!b.dead) kickPass(b, dt * 0.5);
    if (ship && !ship.dead) kickPass(ship, dt * 0.5);
    star.vx -= (gacc.x - before.x) * star.invM; star.vy -= (gacc.y - before.y) * star.invM;
  }
` + '  /* ---- broadphase: every unordered pair, exactly once ------------------ */');
}

src = src.replace('function resetWorld() {' + NL + '  world.rocks.length = 0;',
  'function resetWorld() {' + NL + '  star.x = W.w / 2; star.y = W.h / 2; star.vx = 0; star.vy = 0;' + NL + '  world.rocks.length = 0;');
src = src.replace("if (location.hash === '#fast')", "globalThis.__p = { star };" + NL + "if (location.hash === '#fast')");
fs.writeFileSync(G, src);

fs.writeFileSync('/tmp/gc4.js', `
const T = require(${JSON.stringify(path.join(ROOT, 'dev/stub.js'))}).install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, W, step, setKeys, resetWorld } = T;
const star = globalThis.__p.star;
game.sandbox = true; game.state = 'PLAY';
const R = CFG.STAR_R;
const vcirc = r => r * Math.sqrt(CFG.MU_STAR) / Math.pow(r*r + R*R, 0.75);
const pot = b => { const dx = star.x - b.x, dy = star.y - b.y;
  return -CFG.MU_STAR * b.m / Math.sqrt(dx*dx + dy*dy + R*R); };
function run(label, setup, seconds) {
  resetWorld(); world.rocks.length = 0; world.bullets.length = 0; setKeys({});
  const sh = world.ship;
  Object.assign(sh, { av: 0, a: 0, invuln: 1e9, vx: 0, vy: 0 });
  setup(sh, star);
  const p = () => { let px = 0, py = 0; for (const b of [star, sh]) { px += b.m*b.vx; py += b.m*b.vy; } return { px, py }; };
  const E = () => sh.ke() + star.ke() + pot(sh);
  const p0 = p(), E0 = E();
  const n = Math.round(seconds / CFG.DT);
  let rmin = 1e9, rmax = 0, nan = false;
  for (let i = 0; i < n; i++) { step(CFG.DT);
    if (!isFinite(sh.x + sh.vx)) { nan = true; break; }
    const r = Math.hypot(star.x - sh.x, star.y - sh.y);
    if (r < rmin) rmin = r; if (r > rmax) rmax = r; }
  const p1 = p(), E1 = E();
  console.log('  ' + label.padEnd(28) + ' |p| rel err ' +
    (Math.hypot(p1.px-p0.px, p1.py-p0.py)/Math.hypot(p0.px,p0.py)).toExponential(2).padStart(8) +
    '   E drift ' + (100*(E1-E0)/Math.abs(E0)).toFixed(3).padStart(8) + ' %' +
    '   r ' + rmin.toFixed(0).padStart(4) + '..' + rmax.toFixed(0) + (nan ? '  NaN!' : ''));
}
console.log('SCHEME=${SCHEME}  star R=' + R + ' m  mu=' + CFG.MU_STAR.toExponential(2) +
  '   v_circ(400)=' + vcirc(400).toFixed(1) + ' m/s (Plummer-correct)');
run('circular r=400,  30 s', (sh, s) => { s.x = 640; s.y = 360; sh.x = 1040; sh.y = 360; sh.vy = vcirc(400); }, 30);
run('circular r=400, 300 s', (sh, s) => { s.x = 640; s.y = 360; sh.x = 1040; sh.y = 360; sh.vy = vcirc(400); }, 300);
run('circular r=400, 900 s', (sh, s) => { s.x = 640; s.y = 360; sh.x = 1040; sh.y = 360; sh.vy = vcirc(400); }, 900);
run('ellipse, periapsis 200 m', (sh, s) => { s.x = 640; s.y = 360; sh.x = 1040; sh.y = 360; sh.vy = 0.7 * vcirc(400); }, 300);
run('close dive past r=130, 60 s', (sh, s) => { s.x = 900; s.y = 620; sh.x = 200; sh.y = 200; sh.vx = 190; sh.vy = 120; }, 60);
`);
const r = cp.spawnSync('node', ['/tmp/gc4.js'], { encoding: 'utf8', maxBuffer: 64e6 });
console.log(r.stdout || ''); if (r.stderr) console.log('stderr:', r.stderr.slice(0, 500));
fs.writeFileSync(G, ORIG);
console.log('restored:', cp.execSync('git status --short', { cwd: ROOT, encoding: 'utf8' }).trim() || 'clean');
