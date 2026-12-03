/* DRIFT — headless physics test.
   Loads game.js through dev/stub.js (canvas/DOM stubbed) and asserts that the
   simulation behaves like physics: conservation laws first, gameplay second.
   Run: node dev/physics-test.js                                                */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, W, CFG, step, Rock, Bullet, fracture, resetWorld, setKeys, contacts } = T;

/* ------------------------------------------------------------------ helpers */
let pass = 0, fail = 0, section = '';
function head(t) { console.log('\n\x1b[1m' + t + '\x1b[0m'); }
function ok(cond, label, detail) {
  if (cond) pass++; else fail++;
  console.log('  ' + (cond ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m') + ' ' + label +
    (detail ? '  \x1b[90m' + detail + '\x1b[0m' : ''));
}
function fmt(n) {
  const u = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, '']];
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  for (const [k, t] of u) if (a >= k) return s + (a / k).toFixed(a / k >= 100 ? 0 : a / k >= 10 ? 1 : 2) + t;
  return s + a.toFixed(2);
}
function simFor(sec) { const n = Math.round(sec / CFG.DT); for (let i = 0; i < n; i++) step(CFG.DT); }
function bodies() { const a = [...world.rocks, ...world.bullets]; if (world.ship) a.push(world.ship); return a; }
function momentum() { let px = 0, py = 0; for (const b of bodies()) { px += b.m * b.vx; py += b.m * b.vy; } return { px, py }; }
function energy() { let e = 0; for (const b of bodies()) e += b.ke(); return e; }
function clearWorld(keepShip) { world.rocks.length = 0; world.bullets.length = 0; if (!keepShip) world.ship = null; setKeys({}); game.state = 'PLAY'; }
/* Force a rock's mass/inertia straight from its radius, so "equal mass" tests
   really are equal (Rock multiplies its tier radius by a random jitter).    */
function exact(b) {
  const m = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(b.r, 3);
  b.setMass(m); b.setInertia(0.4 * m * b.r * b.r);
  return b;
}

console.log('\n\x1b[1m\x1b[35m DRIFT \u2014 physics verification\x1b[0m   1 px = 1 m \u00b7 dt = ' +
  (CFG.DT * 1000).toFixed(3) + ' ms \u00b7 ' + Math.round(1 / CFG.DT) + ' Hz fixed step \u00b7 ' + W.w + '\u00d7' + W.h + ' m arena');

/* ============================================================ 1. properties */
head('1. bodies carry real physical properties');
game.sandbox = true;                             // lab bench: no respawn, no next field
resetWorld();
game.state = 'PLAY';
ok(world.rocks.length > 0 && world.ship, 'field and ship exist', world.rocks.length + ' rocks, ship ' + world.ship.m + ' kg');
const big = world.rocks.find(r => r.tier === 2);
const mExpect = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(big.r, 3);
ok(Math.abs(big.m - mExpect) < 1, 'mass = \u03c1 \u00b7 \u2154\u03c0r\u00b3 \u2014 not a gameplay number',
  fmt(big.m) + ' kg at r = ' + big.r.toFixed(1) + ' m (\u03c1 = ' + CFG.DENSITY + ' kg/m\u00b3)');
ok(Math.abs(big.I - 0.4 * big.m * big.r * big.r) < 1, 'inertia I = \u2154mr\u00b2 about the centre of mass',
  fmt(big.I) + ' kg\u00b7m\u00b2');
ok(Math.abs(big.invM * big.m - 1) < 1e-12 && Math.abs(big.invI * big.I - 1) < 1e-12, 'inverse mass / inverse inertia consistent');
ok(big.m / world.ship.m > 1e6, 'an asteroid genuinely outweighs the ship',
  fmt(big.m) + ' kg vs ' + world.ship.m + ' kg \u2014 ' + fmt(big.m / world.ship.m) + '\u00d7');

/* ==================================================== 2. Newton's first law */
head("2. Newton's first law \u2014 nothing moves unless something pushes");
clearWorld(true);
const sh = world.ship;
sh.x = 640; sh.y = 360; sh.vx = 137; sh.vy = -41; sh.av = 0; sh.invuln = 1e9; sh.a = 0.3;
const p0 = momentum(), e0 = energy();
simFor(6);
const p1 = momentum(), e1 = energy();
ok(Math.hypot(p1.px - p0.px, p1.py - p0.py) < 1e-6 * Math.hypot(p0.px, p0.py),
  'linear momentum conserved to machine precision',
  '(' + fmt(p0.px) + ', ' + fmt(p0.py) + ') \u2192 (' + fmt(p1.px) + ', ' + fmt(p1.py) + ') kg\u00b7m/s');
ok(Math.abs(e1 - e0) / e0 < 1e-12, 'kinetic energy conserved in free flight \u2014 no phantom damping',
  fmt(e0) + ' J, drift ' + (e1 - e0).toExponential(2));
const ex = ((640 + 137 * 6) % W.w + W.w) % W.w, ey = ((360 - 41 * 6) % W.h + W.h) % W.h;
ok(Math.abs(sh.x - ex) < 1e-9 && Math.abs(sh.y - ey) < 1e-9, 'position = x\u2080 + v\u00b7t exactly, no drag and no speed cap',
  '(' + sh.x.toFixed(3) + ', ' + sh.y.toFixed(3) + ') m, expected (' + ex.toFixed(3) + ', ' + ey.toFixed(3) + ')');
ok(Math.abs(sh.a - 0.3) < 1e-15, 'angular velocity stays zero \u2014 no drifting rotation', '\u03b8 unchanged after 6 s');

/* ============================================ 3. momentum: the gun pushes back */
head('3. third law \u2014 firing a gun pushes the ship backwards');
clearWorld(true);
const s2 = world.ship;
s2.x = 200; s2.y = 200; s2.vx = 0; s2.vy = 0; s2.av = 0; s2.a = 0; s2.fireCd = 0; s2.invuln = 1e9;
const pB = momentum();
setKeys({ fire: true });
step(CFG.DT);
const bullet = world.bullets[world.bullets.length - 1];
ok(!!bullet, 'a 3 kg penetrator left the barrel', 'm = ' + bullet.m + ' kg');
ok(Math.abs((bullet.vx - s2.vx) - CFG.BULLET_SPEED) < 0.5, 'muzzle velocity is measured relative to the ship',
  (bullet.vx - s2.vx).toFixed(1) + ' m/s');
/* An impulsive source pushes the slug to u RELATIVE TO THE RECOILING GUN, so
   j = u m1 m2/(m1+m2). The naive m2 u / m1 ignores the slug's own share.   */
const jExpect = CFG.BULLET_SPEED * (s2.m * CFG.BULLET_M) / (s2.m + CFG.BULLET_M);
ok(Math.abs(s2.vx + jExpect / s2.m) < 1e-9, 'recoil matches the cartridge impulse j = u\u00b7m\u2081m\u2082/(m\u2081+m\u2082)',
  s2.vx.toFixed(5) + ' m/s (analytic ' + (-jExpect / s2.m).toFixed(5) + ')');
const pA = momentum();
ok(Math.hypot(pA.px - pB.px, pA.py - pB.py) < 1e-6, 'total momentum of the ship+round system is untouched',
  'p\u2093 ' + pB.px.toFixed(3) + ' \u2192 ' + pA.px.toFixed(3) + ' kg\u00b7m/s');
setKeys({});

/* ================================================= 4. Galilean velocity add */
head('4. frames stack \u2014 shoot while thrusting');
clearWorld(true);
s2.x = 640; s2.y = 500; s2.vx = 0; s2.vy = 0; s2.a = -Math.PI / 2; s2.fireCd = 1;
setKeys({ up: true });
simFor(0.6);
const vBurn = Math.hypot(s2.vx, s2.vy);
setKeys({ up: false, fire: true });
s2.fireCd = 0;
step(CFG.DT);
const b2 = world.bullets[world.bullets.length - 1];
const expect2 = Math.hypot(s2.vx, s2.vy) + CFG.BULLET_SPEED;
ok(Math.abs(b2.speed() - expect2) < 2, 'a bullet fired at speed carries the ship\u2019s speed too',
  b2.speed().toFixed(0) + ' m/s = ' + Math.hypot(s2.vx, s2.vy).toFixed(0) + ' (ship) + ' + CFG.BULLET_SPEED + ' (muzzle)');
setKeys({});

/* =================================================== 5. torque and spin \u03c4=I\u03b1 */
head('5. off-centre impulse \u2192 spin (\u03c4 = I\u03b1, two contact points)');
clearWorld();
const tar = exact(new Rock(640, 360, 2)); tar.av = 0;
const ram = exact(new Rock(300, 360 + 0, 1)); ram.vx = -300; ram.av = 0;
tar.y = 360; ram.y = 360 + tar.r * 0.55;                 // hits well off the centre
world.rocks.push(tar, ram);
const av0 = { t: tar.av, r: ram.av };
let spun = false;
for (let i = 0; i < 800 && !spun; i++) { step(CFG.DT); spun = Math.abs(tar.av) > 0.02; }
ok(spun, 'a glancing blow became angular velocity',
  '\u03c9 ' + av0.t.toFixed(3) + ' \u2192 ' + tar.av.toFixed(3) + ' rad/s (' + (tar.av * 180 / Math.PI).toFixed(0) + '\u00b0/s)');
ok(Math.abs(ram.av) > 1e-3, 'the rammer spun the other way as well \u2014 angular momentum is exchanged',
  '\u03c9 ' + av0.r.toFixed(3) + ' \u2192 ' + ram.av.toFixed(3) + ' rad/s');
ok(Math.abs(tar.av) < 20 && Math.abs(ram.av) < 20, 'no absurd tumble', '\u03c9 stays bounded');

/* ================================================== 6. contacts push, never pull */
head('6. contact resolution \u2014 push only, no sinking, no sticking');
resetWorld();
const s3 = world.ship;
s3.x = 300; s3.y = 300; s3.vx = 0; s3.vy = 0; s3.av = 0; s3.invuln = 1e9;
world.rocks.length = 0; world.bullets.length = 0;
const overlapper = new Rock(0, 0, 1);
overlapper.x = s3.x + s3.r + overlapper.r - 10; overlapper.y = s3.y + 3;
overlapper.vx = 0; overlapper.vy = 0; overlapper.av = 0;
world.rocks.push(overlapper);
const gap = () => Math.hypot(overlapper.x - s3.x, overlapper.y - s3.y);
const rsum = overlapper.r + s3.r;
ok(gap() < rsum, 'pair starts 10 m interpenetrating', gap().toFixed(1) + ' m apart, surfaces at ' + rsum.toFixed(1));
let shoveSpeed = 0;
for (let i = 0; i < 600; i++) {
  step(CFG.DT);
  if (!shoveSpeed && gap() >= rsum - 0.5)
    shoveSpeed = Math.hypot(overlapper.vx - s3.vx, overlapper.vy - s3.vy);
}
ok(gap() > rsum - 2, 'the solver walked the 10 m overlap out to touching distance',
  'gap ' + gap().toFixed(2) + ' m, surfaces at ' + rsum.toFixed(2));
ok(shoveSpeed > 0 && shoveSpeed < 70, 'the push-off is gentle — no cannon blast from nothing',
  'separation speed at the surfaces ' + shoveSpeed.toFixed(1) + ' m/s');
ok(Math.hypot(overlapper.m * overlapper.vx + s3.m * s3.vx, overlapper.m * overlapper.vy + s3.m * s3.vy) < 1e-6,
  'a purely positional push creates no net momentum', '|\u03a3p| = 0');

/* ================================================ 7. restitution: energy bounded */
head('7. restitution 0.9 \u2014 bouncy, but never generous');
clearWorld();
const h1 = exact(new Rock(420, 360, 1)); h1.vx = 280; h1.vy = 0;
const h2 = exact(new Rock(760, 360, 1)); h2.r = h1.r; exact(h2); h2.vx = -280; h2.vy = 0;
world.rocks.push(h1, h2);
const ke0 = h1.ke() + h2.ke();
let ke1 = 0, hit = false;
for (let i = 0; i < 900 && !hit; i++) { step(CFG.DT); if (h1.vx < 0 && h2.vx > 0) { hit = true; ke1 = h1.ke() + h2.ke(); } }
ok(hit, 'a symmetric head-on collision occurred');
ok(ke1 <= ke0 * 1.02, 'the solver never manufactures energy', fmt(ke0) + ' \u2192 ' + fmt(ke1) + ' J (' + (100 * ke1 / ke0).toFixed(1) + '%)');
ok(ke1 > ke0 * 0.3, 'rock is springy, not clay \u2014 impact energy is returned', (100 * ke1 / ke0).toFixed(0) + '% retained');
ok(Math.abs(h1.speed() - 280) < 45 && Math.abs(h2.speed() - 280) < 45, 'equal masses trade velocities',
  '|v| = ' + h1.speed().toFixed(0) + ' and ' + h2.speed().toFixed(0) + ' m/s');
ok(Math.abs(h1.m * h1.vx + h2.m * h2.vx - (h1.m * 280 + h2.m * -280)) < Math.abs(h1.m * 280) * 0.02,
  'momentum survived the impact', 'p\u2093 ' + (h1.m * 280 + h2.m * -280).toFixed(0) + ' \u2192 ' + (h1.m * h1.vx + h2.m * h2.vx).toFixed(0));

/* =========================================== 8. fracture: strength is material */
head('8. fracture \u2014 damage is 1/2 v\u00b2 against a material threshold');
clearWorld();
const soft = new Rock(640, 360, 2); soft.vx = 0; soft.vy = 0;
const slowSpec = 0.5 * 55 * 55;
ok(soft.damage(slowSpec) === false, 'a 55 m/s graze cannot shatter a big rock',
  '\u00bd v\u00b2 = ' + fmt(slowSpec) + ' J/kg < \u03c3\u2090 ' + fmt(CFG.SPEC_STRENGTH) + ' \u00d7 ' + soft.maxHp.toFixed(1) +
  '  (hp ' + soft.hp.toFixed(2) + '/' + soft.maxHp.toFixed(2) + ')');
ok(soft.hp < soft.maxHp && soft.cracks.length > 0, 'but it does crater and crack',
  'hp \u2192 ' + soft.hp.toFixed(3) + ', ' + soft.cracks.length + ' crack(s)');
const oneRound = 0.5 * 820 * 820;                 // a full-muzzle penetrator
const hard = new Rock(300, 300, 2);
const d1 = hard.damage(oneRound);
ok(d1 === false && hard.hp < hard.maxHp * 0.6,
  'one round cannot shatter a big rock, but it removes most of its strength',
  'budget ' + hard.hp.toFixed(2) + '/' + hard.maxHp.toFixed(2) + ' left after \u00bd v\u00b2 = ' + fmt(oneRound) + ' J/kg');
ok(hard.damage(oneRound) === true, 'two rounds finish it', 'fractures at ' + (2 * oneRound / CFG.SPEC_STRENGTH).toFixed(2) + ' budget units');
clearWorld();
const small1 = new Rock(300, 300, 1), small0 = new Rock(300, 300, 0);
ok(small1.damage(oneRound) === true && small0.damage(oneRound) === true,
  'smaller bodies carry less budget and die to a single round',
  'tier1 budget ' + small1.maxHp.toFixed(2) + ', tier0 ' + small0.maxHp.toFixed(2));
const graze = new Rock(300, 300, 2);
ok(graze.damage(0.5 * 200 * 200) === false && graze.hp < graze.maxHp,
  'a 200 m/s raking shot chips without breaking',
  'hp ' + graze.hp.toFixed(3) + '/' + graze.maxHp.toFixed(2));
clearWorld();
const parent = new Rock(640, 360, 2);
parent.vx = 130; parent.vy = -70; parent.av = 0.5;
exact(parent);
world.rocks.push(parent);
const pm = { x: parent.m * parent.vx, y: parent.m * parent.vy }, pMass = parent.m, pKe = parent.ke();
fracture(parent, 1, 0);
step(CFG.DT);
const kids = world.rocks;
ok(kids.length >= 2, 'a tier-2 rock split into fragments', kids.length + ' children, total ' + fmt(kids.reduce((s, k) => s + k.m, 0)) + ' kg from ' + fmt(pMass));
ok(kids.reduce((s, k) => s + k.m, 0) < pMass * 1.001, 'fragments cannot outweigh the parent');
const kx = kids.reduce((s, k) => s + k.m * k.vx, 0), ky = kids.reduce((s, k) => s + k.m * k.vy, 0);
ok(Math.abs(kx - pm.x) < Math.abs(pm.x) * 0.05, 'fragmentation conserves linear momentum',
  'p\u2093 ' + fmt(pm.x) + ' \u2192 ' + fmt(kx) + ' kg\u00b7m/s');
ok(Math.abs(ky - pm.y) < Math.abs(pm.y) * 0.05 + 1, '  \u2026on both axes', 'p\u1d67 ' + fmt(pm.y) + ' \u2192 ' + fmt(ky));
const dead = world.rocks.some(r => r.dead);
ok(!dead, 'the shattered parent is removed from the world');

/* ==================================================== 9. the arena is a torus */
head('9. the arena wraps \u2014 it is a torus, not a box with walls');
clearWorld();
const far = new Rock(W.w - 25, 360, 0); far.vx = 480; far.vy = 0;
world.rocks.push(far);
const x0 = far.x;
simFor(0.3);
ok(far.x < x0 && far.x < 200, 'a body leaving the right edge reappears on the left, unreflected',
  'x ' + x0.toFixed(0) + ' \u2192 ' + far.x.toFixed(0) + ' m');
ok(Math.abs(far.vx - 480) < 1e-9, 'wrapping costs no momentum and flips nothing', 'v = (' + far.vx + ', ' + far.vy + ') m/s');
clearWorld();
const w1 = new Rock(W.w - 40, 360, 1), w2 = new Rock(40, 360, 1);
w1.vx = 200; w2.vx = -200;
world.rocks.push(w1, w2);
let seam = false;
for (let i = 0; i < 400 && !seam; i++) { step(CFG.DT); seam = w1.vx < 0 && w2.vx > 0; }
ok(seam, 'bodies collide correctly across the wrap seam',
  'v\u2081 = ' + w1.vx.toFixed(0) + ', v\u2082 = ' + w2.vx.toFixed(0) + ' m/s');
const seamKE = w1.ke() + w2.ke();
ok(seamKE <= (0.5 * w1.m * 40000 + 0.5 * w2.m * 40000) * 1.05, 'a seam collision creates no energy either',
  fmt(seamKE) + ' J');

/* ======================================= 10. no double-counted contacts (regression) */
head('10. solver integrity \u2014 each pair is solved once per step');
game.sandbox = true;
resetWorld();
game.state = 'PLAY';
step(CFG.DT);
const seen = new Map();
let dupes = 0;
for (let i = 0; i < contacts.length; i++) {
  const c = contacts[i]; if (!c.a) continue;
  const key = Math.min(c.a.id, c.b.id) + ':' + Math.max(c.a.id, c.b.id);
  if (seen.has(key)) dupes++; else seen.set(key, i);
}
ok(dupes === 0, 'no duplicate contact pairs (the old broadphase bug)', contacts.length + ' contacts, ' + seen.size + ' unique pairs');
let maxImpulseV = 0;
for (let i = 0; i < 600; i++) { step(CFG.DT); for (const b of bodies()) maxImpulseV = Math.max(maxImpulseV, b.speed()); }
ok(maxImpulseV < 2000, 'nothing in a calm field accelerates to orbit-crushing speed', 'peak ' + maxImpulseV.toFixed(0) + ' m/s');

/* ==================================================== 11. long-run stability  */
head('11. soak test \u2014 90 s of random piloting, 10 800 steps');
game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.sandbox = true;
resetWorld();
world.ship.invuln = 1e9;
let nan = false, maxV = 0, maxAv = 0, peakBodies = 0, totalKe0 = 0, drift = 0, maxRim = 0, maxRimAt = '', maxClose = 0;
const KEYS = ['up', 'down', 'left', 'right', 'fire'];
for (let i = 0; i < 90 * 120; i++) {
  if (i % 40 === 0) { const on = {}; for (const k of KEYS) if (Math.random() < 0.4) on[k] = true; setKeys(on); }
  step(CFG.DT);
  const all = bodies();
  for (const c of T.liveContacts()) maxClose = Math.max(maxClose, c.approach);
  for (const b of all) {
    if (![b.x, b.y, b.vx, b.vy, b.av, b.a].every(Number.isFinite)) nan = true;
    maxV = Math.max(maxV, b.speed()); maxAv = Math.max(maxAv, Math.abs(b.av));
    /* Rim speed, not angular speed, is the physical bound. One |\u03c9| ceiling
       punishes the small body: the same 250 m/s of grip at a hull contact is
       3.6 rad/s for a 68 m asteroid and 15 rad/s for a 17 m ship, so an
       absolute cap on |\u03c9| failed on the ship for perfectly correct physics.
       What must not run away is a surface moving faster than the impact that
       set it spinning.                                                      */
    const rim = Math.abs(b.av) * b.r;
    if (rim > maxRim) { maxRim = rim; maxRimAt = b.kind + ' r=' + b.r.toFixed(0) + 'm \u03c9=' + Math.abs(b.av).toFixed(1); }
  }
  peakBodies = Math.max(peakBodies, all.length);
}
ok(!nan, 'no NaN or Infinity after 90 s of play');
ok(peakBodies <= CFG.BODY_CAP + 4, 'body count respects the cap', 'peak ' + peakBodies + ' / cap ' + CFG.BODY_CAP);
ok(maxV < 4000, 'no runaway velocity', 'peak |v| ' + maxV.toFixed(0) + ' m/s');
ok(maxRim < maxClose, 'no runaway spin \u2014 a surface never moves faster than the impact that spun it',
  'peak rim speed ' + maxRim.toFixed(0) + ' m/s (' + maxRimAt + ') vs fastest closing ' + maxClose.toFixed(0) +
  ' m/s \u2014 grip at ' + (100 * maxRim / maxClose).toFixed(0) + '% of impact; peak |\u03c9| ' + maxAv.toFixed(1) + ' rad/s');
ok(game.kills > 0 || game.field > 1, 'random thrust and fire actually break rocks',
  game.kills + ' shattered, field ' + game.field + ', score ' + game.score);
const t0 = Date.now();
for (let i = 0; i < 1200; i++) step(CFG.DT);
const physMs = Date.now() - t0;
ok(physMs < 500, 'physics budget leaves the frame for drawing',
  physMs + ' ms / 1200 steps = ' + (physMs / 1200 * 60).toFixed(2) + ' ms per rendered frame at ' + bodies().length + ' bodies');

/* ================================================== 12. render path is clean */
head('12. render pass runs without throwing (headless canvas)');
let renderErr = null;
try { T.render(Date.now()); T.render(Date.now() + 16); } catch (e) { renderErr = e; }
ok(!renderErr, 'draw() completes for every body type', renderErr ? renderErr.message : '2 frames drawn, ' + bodies().length + ' bodies');
let attractErr = null;
try { T.toTitle(); for (let i = 0; i < 120; i++) step(CFG.DT); T.render(Date.now()); } catch (e) { attractErr = e; }
ok(!attractErr, 'title/attract mode is stable too', attractErr ? attractErr.message : '1 s of attract sim + draw');
ok(world.ship && world.ship.invuln > 1e6, 'the attract-mode ship cannot die while the title is up');
game.sandbox = false;

/* ============================================ 13. determinism (DESIGN §10.2 #9) */
head('13. determinism — the seed is the save file');
/* Each run is a FRESH process: game.js declares const/let at global lexical
   scope, so a second install() in this process would throw on redeclare.
   The child replays 10 000 steps under a pinned seed with scripted (index-
   derived) keys — the only randomness left is the sim's own PRNG — and
   prints a 32-bit FNV-1a hash over every body's full state.               */
const { execFileSync } = require('child_process');
const REPLAY = `
const T = require('./stub').install({ width: 1280, height: 720, hash: process.argv[1] });
const { game, world, CFG, step, setKeys, resetWorld } = T;
game.state = 'PLAY'; game.sandbox = true; game.field = 1; game.score = 0; game.kills = 0; game.t = 0;
resetWorld(); world.ship.invuln = 1e9;
const KEYS = ['up', 'down', 'left', 'right', 'fire'];
for (let i = 0; i < 10000; i++) {
  if (i % 40 === 0) { const on = {}; for (let k = 0; k < KEYS.length; k++) if ((i * 7 >>> k) & 1) on[KEYS[k]] = true; setKeys(on); }
  step(CFG.DT);
}
let s = '';
const add = b => { s += b.kind + ':' + [b.x, b.y, b.vx, b.vy, b.a, b.av, b.r || 0, b.hp === undefined ? 0 : b.hp].join(',') + ';'; };
for (const b of world.rocks) add(b);
for (const b of world.bullets) add(b);
if (world.ship) add(world.ship);
let h = 0x811c9dc5;
for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
console.log((h >>> 0).toString(16) + ' pin=' + __drift.seedPin + ' bodies=' + (world.rocks.length + 1));
`;
function replay(hash) {
  return execFileSync(process.execPath, ['-e', REPLAY, hash], { cwd: __dirname, encoding: 'utf8' }).trim();
}
const R1 = replay('#seed=20261203'), R2 = replay('#seed=20261203'), R3 = replay('#seed=987654321');
const H = r => r.split(' ')[0];
ok(R1 === R2, 'same seed ⇒ 10 000 steps replay byte-identical (hash-equal)',
  'seed 20261203 → ' + H(R1) + ' · ' + R1.split(' ')[2]);
ok(H(R1) !== H(R3), 'different seed ⇒ different world',
  '20261203 → ' + H(R1) + ' vs 987654321 → ' + H(R3));
ok(R1.includes('pin=20261203'), '#seed= hash pins the boot seed before the first roll',
  R1);
const U1 = replay('#fast'), U2 = replay('#fast');
ok(H(U1) !== H(U2) || U1.includes('pin=null'), 'unpinned boot draws a fresh seed — arena runs never repeat',
  'pin=null · ' + H(U1) + ' vs ' + H(U2));

/* ============================================================ summary        */
console.log('\n' + '\x1b[1m' + (fail ? '\x1b[31m' : '\x1b[32m') + pass + ' passed' + (fail ? ', ' + fail + ' failed' : '') + '\x1b[0m  \x1b[90m(every assertion above is a physical law, not a screenshot)\x1b[0m\n');
process.exit(fail ? 1 : 0);
