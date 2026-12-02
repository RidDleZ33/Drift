/* Two claims to verify inside the seam (r < min(W,H)/2):
   1. an elliptical orbit is stable and closed (E, L conserved)
   2. two rocks at G x1e6 form a real bound binary, momentum exact
*/
const fs = require('fs'), cp = require('child_process'), path = require('path');
const G = path.join(__dirname, '..', '..', 'game.js');
const ROOT = path.join(__dirname, '..', '..');
const ORIG = fs.readFileSync(G, 'utf8');
// These probes rewrite game.js in place. If the probe throws, an unpatched
// file must still come back, or the branch silently inherits a patched game.
process.on('exit', () => { try { fs.writeFileSync(G, ORIG); } catch { } });
const NL = ORIG.includes('\r\n') ? '\r\n' : '\n';
const MODE = process.env.MODE || 'star';     // star | mutual
const Gmul = process.env.GMUL || '1e6';

let src = ORIG;
src = src.replace('  BODY_CAP: 130,', `  BODY_CAP: 130,${NL}  MU_STAR: 6.5e6, STAR_R: 120, STAR_M: 9.7e16, G_MUL: ${Gmul},${NL}`);
src = src.replace('const world = { rocks: [], bullets: [], ship: null };',
  'const world = { rocks: [], bullets: [], ship: null };' + NL +
  'const star = { id: 0, kind: "star", x: 0, y: 0, vx: 0, vy: 0, av: 0, a: 0, m: 9.7e16, invM: 1 / 9.7e16,' + NL +
  '  I: 1, invI: 0, r: 120, e: 0, cd: 0, dead: false, static: false,' + NL +
  '  ke() { return 0.5 * this.m * (this.vx * this.vx + this.vy * this.vy); },' + NL +
  '  speed() { return Math.hypot(this.vx, this.vy); }, setMass(m) { this.m = m; this.invM = 1 / m; },' + NL +
  '  integrate(dt) { this.x += this.vx * dt; this.y += this.vy * dt; } };' + NL +
  'let gacc = { x: 0, y: 0 };' + NL +
  'function gk(b, h) {' + NL +
  '  const dx = wrapDelta(star.x - b.x, W.w), dy = wrapDelta(star.y - b.y, W.h);' + NL +
  '  const r2 = dx * dx + dy * dy, soft = r2 + CFG.STAR_R * CFG.STAR_R;' + NL +
  '  const a = CFG.MU_STAR / (soft * Math.sqrt(soft));' + NL +
  '  return [dx * a * h, dy * a * h];' + NL + '}' + NL +
  'function kickPass(b, h) {' + NL +
  '  const k = gk(b, h); gacc.x += b.m * k[0]; gacc.y += b.m * k[1]; b.vx += k[0]; b.vy += k[1];' + NL + '}' + NL +
  /* pairwise Newtonian gravity between rocks: mutual, so momentum is exact */
  'function mutualGravity(dt) {' + NL +
  '  const G = 6.674e-11 * CFG.G_MUL, rs = world.rocks;' + NL +
  '  for (let i = 0; i < rs.length; i++) { const A = rs[i]; if (A.dead) continue;' + NL +
  '    for (let j = i + 1; j < rs.length; j++) { const B = rs[j]; if (B.dead) continue;' + NL +
  '      const dx = wrapDelta(B.x - A.x, W.w), dy = wrapDelta(B.y - A.y, W.h);' + NL +
  '      const r2 = dx * dx + dy * dy; if (r2 < 1) continue;' + NL +
  '      const r = Math.sqrt(r2), f = G * A.m * B.m / r2;' + NL +
  '      const fx = dx / r * f * dt, fy = dy / r * f * dt;' + NL +
  '      A.vx += fx * A.invM; A.vy += fy * A.invM;' + NL +
  '      B.vx -= fx * B.invM; B.vy -= fy * B.invM;' + NL +
  '    }' + NL + '  }' + NL + '}');

const kickOn = MODE === 'star';
src = src.replace('  /* ---- integrate every body',
`  if (${kickOn}) {
    gacc.x = 0; gacc.y = 0;
    for (const r of world.rocks) kickPass(r, dt);
    for (const b of world.bullets) kickPass(b, dt);
    if (ship && !ship.dead) kickPass(ship, dt);
    star.vx -= gacc.x * star.invM; star.vy -= gacc.y * star.invM;
    star.x += star.vx * dt; star.y += star.vy * dt;
  }
  if (CFG.G_MUL > 0) mutualGravity(dt);
` + '  /* ---- integrate every body');
src = src.replace('function resetWorld() {' + NL + '  world.rocks.length = 0;',
  'function resetWorld() {' + NL + '  star.x = W.w / 2; star.y = W.h / 2; star.vx = 0; star.vy = 0;' + NL + '  world.rocks.length = 0;');
src = src.replace("if (location.hash === '#fast')", "globalThis.__p = { star };" + NL + "if (location.hash === '#fast')");
fs.writeFileSync(G, src);

fs.writeFileSync('/tmp/gc6.js', `
const T = require(${JSON.stringify(path.join(ROOT, 'dev/stub.js'))}).install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, W, step, setKeys, resetWorld, Rock } = T;
const star = globalThis.__p.star;
game.sandbox = true; game.state = 'PLAY';
const R = CFG.STAR_R;
const vcirc = r => r * Math.sqrt(CFG.MU_STAR) / Math.pow(r*r + R*R, 0.75);
const potStar = b => { const dx = star.x - b.x, dy = star.y - b.y;
  return -CFG.MU_STAR * b.m / Math.sqrt(dx*dx + dy*dy + R*R); };
const G = 6.674e-11 * CFG.G_MUL;
function sim(sec) { const n = Math.round(sec / CFG.DT); for (let i = 0; i < n; i++) step(CFG.DT); }

console.log('MODE=${MODE}  G_MUL=' + CFG.G_MUL + '  arena ' + W.w + 'x' + W.h + '  seam at ' + Math.min(W.h, W.w) / 2 + ' m');

/* ---- 1. ellipse inside the seam ---- */
resetWorld(); world.rocks.length = 0; world.bullets.length = 0; setKeys({});
const sh = world.ship; Object.assign(sh, { av: 0, a: 0, invuln: 1e9 });
star.x = 640; star.y = 360; star.vx = 0; star.vy = 0;
const r0 = 320;
sh.x = 640 + r0; sh.y = 360; sh.vx = 0; sh.vy = 0.72 * vcirc(r0);
const E = () => sh.ke() + star.ke() + potStar(sh);
const L = () => (sh.x - star.x) * sh.vy - (sh.y - star.y) * sh.vx;
const E0 = E(), L0 = L();
let rmin = 1e9, rmax = 0;
for (let k = 0; k < 12; k++) {
  sim(20);
  const dx = star.x - sh.x, dy = star.y - sh.y, r = Math.hypot(dx, dy);
  rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
}
console.log('  1. ELLIPSE (r0=' + r0 + ', v=0.72 v_circ, period ~' +
  (2*Math.PI*Math.sqrt(Math.pow((r0 + 0.72*0.72*r0/(2-0.72*0.72))/2, 3) / CFG.MU_STAR)).toFixed(0) + ' s), 240 s:');
console.log('     r stays ' + rmin.toFixed(0) + '..' + rmax.toFixed(0) + ' m   E drift ' +
  (100*(E()-E0)/Math.abs(E0)).toFixed(3) + ' %   L drift ' + (100*Math.abs(L()-L0)/Math.abs(L0)).toFixed(2) + ' %');
console.log('     -> a closed, precessing ellipse that survives 12 periods is the whole point of the stage');

/* ---- 2. mutual binary: two 68 m rocks at G x1e6 ---- */
resetWorld(); world.bullets.length = 0; world.ship.invuln = 1e9;
world.ship.x = 60; world.ship.y = 60; world.ship.vx = 0; world.ship.vy = 0;
world.rocks.length = 0;
const mk = (x, y) => { const r = new Rock(x, y, 1); r.r = 68;
  const m = (4/3) * Math.PI * CFG.DENSITY * 68*68*68; r.setMass(m); r.setInertia(0.4*m*68*68);
  r.hp = 1e9; r.maxHp = 1e9; r.a = 0; r.av = 0; return r; };
const d = 260;
const A = mk(640 - d/2, 360), B = mk(640 + d/2, 360);
const mRock = A.m;
const vBin = Math.sqrt(G * mRock / d) * 0.5;   // each orbits the barycentre at d/2
A.vy = -vBin; B.vy = vBin;
world.rocks.push(A, B);
const p = () => { let px = 0, py = 0; for (const b of [...world.rocks, world.ship, star]) { px += b.m*b.vx; py += b.m*b.vy; } return { px, py }; };
const pSep = () => Math.hypot(B.x - A.x, B.y - A.y);
const pE = () => { let ke = 0; for (const b of world.rocks) ke += b.ke();
  return ke + star.ke() + world.ship.ke() - G * A.m * B.m / Math.hypot(B.x - A.x, B.y - A.y); };
const P0 = p(), sep0 = pSep(), E2 = pE();
console.log('  2. MUTUAL BINARY: two 68 m rocks, ' + d + ' m apart, v=' + vBin.toFixed(1) +
  ' m/s each (v_circ(d)=' + Math.sqrt(G*mRock/d).toFixed(1) + ')');
console.log('     rock mass ' + mRock.toExponential(2) + ' kg each = ' + (mRock / world.ship.m).toFixed(0) +
  'x the ship; v_esc at contact = ' + Math.sqrt(2*G*mRock/136).toFixed(1) + ' m/s');
for (let k = 0; k < 6; k++) {
  sim(10);
  const P = p();
  console.log('     t=' + String((k+1)*10).padStart(3) + ' s   separation ' + pSep().toFixed(0).padStart(4) +
    ' m   p_x ' + P.px.toFixed(2).padStart(12) + '   p_y ' + P.py.toFixed(2).padStart(10) +
    '   E ' + pE().toExponential(3) + '   A.v ' + Math.hypot(A.vx, A.vy).toFixed(1) + '  A.dead ' + A.dead + ' hp ' + A.hp.toFixed(0));
}
const P1 = p();
console.log('     momentum drift over 60 s: (' + (P1.px-P0.px).toExponential(2) + ', ' + (P1.py-P0.py).toExponential(2) + ') kg m/s' +
  '  of |p| ' + Math.hypot(P0.px, P0.py).toFixed(1));
console.log('     -> bound? separation stayed in ' + 'range above' + '; contact = accretion, not bounce');
`);
const r = cp.spawnSync('node', ['/tmp/gc6.js'], { encoding: 'utf8', maxBuffer: 64e6 });
console.log(r.stdout || ''); if (r.stderr) console.log('stderr:', r.stderr.slice(0, 700));
fs.writeFileSync(G, ORIG);
console.log('restored:', cp.execSync('git status --short', { cwd: ROOT, encoding: 'utf8' }).trim() || 'clean');
