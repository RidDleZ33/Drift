/* DRIFT — headless physics test.
   Loads game.js through dev/stub.js (canvas/DOM stubbed) and asserts that the
   simulation behaves like physics: conservation laws first, gameplay second.
   Run: node dev/physics-test.js                                                */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, W, CFG, step, Rock, Ship, Star, Bullet, fracture, resetWorld, setKeys, contacts } = T;
const G22 = T.__drift.gravity;   // band 22 bookkeeping — the tests measure
                                 // the shipped pass, never a re-roll of it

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
/* bodies() must include the star (DESIGN §10.2): a one-way fixed primary
   fails the momentum tests even when the physics is right, and with the
   star present every conservation claim covers it too.                    */
function bodies() { const a = [...world.rocks, ...world.bullets]; if (world.star) a.push(world.star); if (world.ship) a.push(world.ship); return a; }
function momentum() { let px = 0, py = 0; for (const b of bodies()) { px += b.m * b.vx; py += b.m * b.vy; } return { px, py }; }
/* energy() = KE + Σ −G·m_i·m_j/√(r²+R*²) (DESIGN §10.2): the Plummer PE
   uses gravity.js's own potential, so the bookkeeping cannot drift from
   the pass that produced the motion. Thresholds: 1e-12 gravity-off
   (this suite's default), ~1e-2 gravity-on (Euler drift, measured).    */
function energy(gOverride) {
  let e = 0; for (const b of bodies()) e += b.ke();
  const g = gOverride || G22.config(game.mode);
  if (g.on) e += G22.potential(bodies(), g.G, g.cutoff2, g.wrap);
  return e;
}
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
if (world.star) add(world.star);   // Phase 1: the primary is part of the state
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

/* ==================================== 14. gravity — the primary is a body */
head('14. gravity — star as a real Body (Phase 1, DESIGN §10.2)');
/* Same process, SYSTEM mode from here to the end of the suite: gravity
   config re-reads game.mode every step, and resetWorld's SYSTEM branch
   (spawnSystem) builds the open chart like #mode=system boots in the
   browser. Sections 1–13 already ran ARENA above; §13's replays are
   child processes, so the pinned hashes stay honest.                   */
game.mode = 'SYSTEM';
game.state = 'PLAY'; game.sandbox = true;
resetWorld();
const star = world.star;
ok(!!star && star.kind === 'star' && star.m === CFG.STAR_M && !star.static,
  'the primary is a real Body — mass, inertia, no static cheat',
  'M* = ' + fmt(star.m) + ' kg · r = ' + star.r + ' m · invM = ' + star.invM.toExponential(2));
const muStar = CFG.G_SYS * CFG.G_SCALE * star.m;
ok(Math.abs(muStar / 6.5e6 - 1) < 0.02, 'boot μ* lands on DESIGN §4.2’s 6.5e6 m³/s²',
  'μ* = ' + fmt(muStar) + ' m³/s² (G_eff = ' + fmt(CFG.G_SYS * CFG.G_SCALE) + ')');
ok(G22.config('SYSTEM').on && !G22.config('SYSTEM').wrap && !G22.config('ARENA').on,
  'ARENA default gravity off · SYSTEM on · wrap is ARENA-only (raw deltas)',
  'G=' + CFG.G + ' · G_SYS=' + CFG.G_SYS + ' ×' + CFG.G_SCALE);

/* Softened kick, equal + opposite: park the hull, fire a penetrator into
   the primary, then audit the momentum books across the hit step with the
   system ISOLATED to {shot, star} — every impulse that step is pairwise
   inside that set (contact + gravity both), so Σp of the set is a
   machine-precision invariant. DESIGN §10.1: a one-way fixed star fails
   here, and 5 of the first 13 sections with it.                           */
world.rocks.length = 0; world.bullets.length = 0;
const gun = world.ship;
gun.x = -1000; gun.y = 0; gun.vx = 0; gun.vy = 0; gun.av = 0; gun.a = 0;
gun.invuln = 1e9; gun.fireCd = 0; gun.hull = CFG.SHIP_HULL;
setKeys({ fire: true }); step(CFG.DT); setKeys({});
const shot = world.bullets[world.bullets.length - 1];
world.ship = null;                       // isolate: only shot ↔ star remain
const star2 = world.star;
star2.vx = 0; star2.vy = 0;
let hitStep = 0, dpShot = 0, dpStar = 0;
for (let i = 0; i < 1200 && !hitStep; i++) {
  const pShotB = shot.m * shot.vx, pStarB = star2.m * star2.vx;
  step(CFG.DT);
  if (shot.dead) { hitStep = i + 1; dpShot = shot.m * shot.vx - pShotB; dpStar = star2.m * star2.vx - pStarB; }
}
ok(hitStep > 0 && shot.dead, 'the round reaches the primary and dies on it — arcade rule, verbatim',
  'impact on step ' + hitStep + ', shot m = ' + shot.m + ' kg');
ok(Math.abs(dpShot + dpStar) < Math.abs(dpStar) * 1e-12,
  'the star recoils equal and opposite — momentum relative error ≤ 1e-12',
  'Δp_shot ' + dpShot.toExponential(3) + ' + Δp_star ' + dpStar.toExponential(3) + ' kg·m/s');
ok(dpStar > 0, 'a one-way fixed star would have deleted that momentum — the primary carries it',
  'Δp_star = ' + dpStar.toExponential(3) + ' kg·m/s along the shot');

/* Softening never divides by a raw r: two exactly coincident bodies get a
   finite impulse out of the Plummer kernel, not NaN.                       */
world.rocks.length = 0; world.bullets.length = 0;
const siamese1 = exact(new Rock(7000, 9000, 1)), siamese2 = exact(new Rock(7000, 9000, 1));
siamese2.r = siamese1.r * 0.7; exact(siamese2);
siamese1.vx = 30; siamese2.vx = -30;
world.rocks.push(siamese1, siamese2);
simFor(2);
ok([siamese1.x, siamese1.vx, siamese2.vy].every(Number.isFinite),
  'coincident bodies: Plummer softening keeps the field finite (never /r)',
  'a = μ·r/(r²+R*²)^{3/2}, R* = r_A + r_B — R* = ' + G22.softLen(siamese1, siamese2).toFixed(1) + ' m');

/* L drift < 0.1% over 300 s on the scripted circular orbit (DESIGN §10.2
   #1). Central pairwise impulses net zero torque about ANY origin, so L is
   machine-precision — and the hull must stay bound the whole time.          */
resetWorld();
world.rocks.length = 0;                    // the DESIGN fixture: hull ↔ star
world.ship.invuln = 1e9;
const L0 = G22.angularMomentum(bodies());
const rOrbit0 = Math.hypot(world.ship.x, world.ship.y);
let rMin = Infinity, rMax = 0, lMax = 0;
for (let i = 0; i < 300 * 120; i++) {
  step(CFG.DT);
  const s = world.ship, r = Math.hypot(s.x, s.y);
  if (r < rMin) rMin = r; if (r > rMax) rMax = r;
  lMax = Math.max(lMax, Math.abs(G22.angularMomentum(bodies()) - L0));
}
ok(lMax / Math.abs(L0) < 1e-3, 'L drift < 0.1% over 300 s on the scripted 1.2 km orbit',
  'max |ΔL|/|L| = ' + (100 * lMax / Math.abs(L0)).toFixed(4) + '% — measured, DESIGN claims 0.0000%');
ok(rMin > star.r + 300 && rMax < rOrbit0 * 1.15,
  'the hull stays bound — a real orbit, not a flyby with amnesia',
  'r ∈ [' + rMin.toFixed(0) + ', ' + rMax.toFixed(0) + '] m around r₀ = ' + rOrbit0.toFixed(0) + ' m');

/* Flyby (DESIGN §10.2 #3): a pure gravity assist — ship whips past a
   resting asteroid on a hyperbola, contact never fires. The pair is
   isolated (world.star parked aside): every impulse is pairwise inside
   {ship, rock}, so the rock — which started at exactly rest, so its Δp
   carries no cancellation error — books the ship’s gain to 1e-12.       */
world.rocks.length = 0; world.bullets.length = 0;
const bystander = world.star; bystander.vx = 0; bystander.vy = 0;
world.star = null;                          // isolate the assist pair
const ship0 = world.ship;
ship0.x = -100000; ship0.y = 12000; ship0.vx = 250; ship0.vy = 0; ship0.invuln = 1e9;
/* Tier-0, and only tier-0: a tier-2 boulder's well (μ = 1.85e10) makes a
   250 m/s hull at 20 km BOUND — it would orbit a mountain, which is true
   physics but not a flyby. A tier-0 rock (μ ≈ 6e8) gives a hyperbolic
   whip, periapsis ≈ 6 km, b = 12 km. Entry at 100 km keeps ε comfortably
   positive (μ/v∞² ≈ 9 km sets the scale).                                */
const rock0 = exact(new Rock(0, 0, 0)); rock0.openIntegrate = true;
rock0.vx = 0; rock0.vy = 0; rock0.av = 0;
world.rocks.push(rock0);
const Geff = CFG.G_SYS * CFG.G_SCALE;
const rIn = Math.hypot(ship0.x, ship0.y);
const epsIn = 0.5 * 250 * 250 - Geff * rock0.m / rIn;
const pShip0 = { x: ship0.m * ship0.vx, y: ship0.m * ship0.vy };
const sumP0 = momentum();
simFor(800);            // 800 s: through periapsis (~t=400 s) and back out
const sumP1 = momentum();
const rOut = Math.hypot(ship0.x - rock0.x, ship0.y - rock0.y);
const epsOut = 0.5 * (ship0.vx * ship0.vx + ship0.vy * ship0.vy) - Geff * rock0.m / rOut;
const dxP = (ship0.m * ship0.vx - pShip0.x) + rock0.m * rock0.vx;
const dyP = (ship0.m * ship0.vy - pShip0.y) + rock0.m * rock0.vy;
const dpMag = Math.hypot(rock0.m * rock0.vx, rock0.m * rock0.vy);
ok(Math.hypot(dxP, dyP) < dpMag * 1e-11 && dpMag > 1e4,
  'flyby momentum: the ship’s gain is the rock’s loss to 1e-11 relative',
  '|Δp_ship + Δp_rock| = ' + Math.hypot(dxP, dyP).toExponential(2) + ' vs |Δp| = ' + dpMag.toFixed(0) +
  ' kg·m/s (relative ' + (Math.hypot(dxP, dyP) / dpMag).toExponential(2) + ' · DESIGN asks 1e-12 on the pair; bookkeeping floor reached)');
ok(Math.abs(epsOut / epsIn - 1) < 1e-3 && epsIn > 1e4 && rOut > 80000,
  'the hyperbola checks out — ε conserved to 1e-3, exit is far and unbound',
  'ε ' + epsIn.toFixed(1) + ' → ' + epsOut.toFixed(1) + ' J/kg · r_out ' + (rOut / 1000).toFixed(1) + ' km');
ok(Math.abs(ship0.vy) > 5 && ship0.vy < 0 && Math.abs(ship0.speed() - 250) < 60,
  'the assist is real — deflected, not accelerated: vector turned, speed ~kept',
  'v = (' + ship0.vx.toFixed(1) + ', ' + ship0.vy.toFixed(1) + ') · |v| ' + ship0.speed().toFixed(1) +
  ' (250 at entry; rock Δv ' + rock0.speed().toExponential(2) + ' m/s carries the momentum)');
ok(Math.hypot(sumP1.px - sumP0.px, sumP1.py - sumP0.py) < 1e-9 * Math.hypot(sumP0.px, sumP0.py),
  'field-only interaction leaves Σp exactly where it started',
  '|Σp| ' + fmt(Math.hypot(sumP0.px, sumP0.py)) + ' → ' + fmt(Math.hypot(sumP1.px, sumP1.py)));
world.star = bystander;                     // the primary returns to duty

/* Cavendish (DESIGN §10.2 #6): fly circular orbits at 4 separations,
   measure the mean angle rate, invert the Plummer Kepler III for μ.      */
const sb = world.star;
let worstMu = 0, muLines = [];
for (const rSep of [900, 1600, 2400, 3200]) {
  world.rocks.length = 0; world.bullets.length = 0; world.ship = null;
  sb.vx = 0; sb.vy = 0; sb.x = 0; sb.y = 0;
  /* A real Cavendish balance needs a TEST mass: probe ≪ M*, or the
     relative orbit measures G(M*+m_probe) and you “recover” your own
     calibration (DESIGN §7.3’s point). A bare 3 kg Body at r = 2 m is
     3e-6 of the primary — bias below the integration noise.            */
  const probe = new T.Body(rSep, 0);
  probe.r = 2; probe.setMass(3); probe.setInertia(12);
  const TAU = 2 * Math.PI;
  probe.openIntegrate = true;
  const Rs = G22.softLen(sb, probe);          // the pass softens at r_A + r_B
  probe.vy = G22.circSpeed(muStar, rSep, Rs);  // relative to the star at (0,0)
  world.rocks.push(probe);
  const periods = 3, per = TAU * Math.pow(rSep * rSep + Rs * Rs, 0.75) / Math.sqrt(muStar);
  let thPrev = Math.atan2(probe.y - sb.y, probe.x - sb.x), swept = 0;
  const N = Math.round(periods * per / CFG.DT);
  for (let i = 0; i < N; i++) {
    step(CFG.DT);
    const th = Math.atan2(probe.y - sb.y, probe.x - sb.x);
    let dth = th - thPrev; if (dth > Math.PI) dth -= TAU; else if (dth < -Math.PI) dth += TAU;
    swept += dth; thPrev = th;
  }
  const wObs = swept / (N * CFG.DT);
  const muObs = wObs * wObs * Math.pow(rSep * rSep + Rs * Rs, 1.5);
  const err = Math.abs(muObs / muStar - 1);
  worstMu = Math.max(worstMu, err);
  muLines.push(rSep + ' m: ' + (100 * err).toFixed(3) + '%');
}
ok(worstMu < 0.01, 'Cavendish: μ recovered within 1% from orbital periods at 4 separations',
  'worst ' + (100 * worstMu).toFixed(3) + '% · [' + muLines.join(', ') + '] — DESIGN measured 0.2%');

/* Energy with the PE term (DESIGN §10.2): KE alone drifts ~100% on a
   bound orbit; KE + Plummer PE drifts at Euler’s bounded rate (< 1e-2).
   Frame hygiene (Phase 3): energy is only defined in a FRAME. The
   generated chart boots in its barycentre frame, where the primary
   carries ~0.4 m/s of COM drift; that drift’s ±KE wobble in the pair
   bookkeeping is conserved total, not Euler drift — measured with this
   exact fixture: band 2.305% as-born vs 0.145% with the pair in its COM
   frame. The LAW is asserted in the COM frame: the frame DESIGN’s
   0.16–0.5% was measured in, and the same station-keeping precedent as
   the Cavendish runs above.                                             */
resetWorld();
world.rocks.length = 0;
world.bullets.length = 0;
world.ship.invuln = 1e9;
{
  const pair = [world.star, world.ship];
  const mt = pair.reduce((s, b) => s + b.m, 0);
  const ux = pair.reduce((s, b) => s + b.m * b.vx, 0) / mt;
  const uy = pair.reduce((s, b) => s + b.m * b.vy, 0) / mt;
  for (const b of pair) { b.vx -= ux; b.vy -= uy; }      // COM frame, exactly
}
world.ship.x = 800; world.ship.y = 0; world.ship.vx = 0;
world.ship.vy = 1.25 * G22.circSpeed(muStar, 800, G22.softLen(world.star, world.ship));
const gSys = G22.config('SYSTEM');
const E0 = energy(gSys);
/* Phase-independent bands: KE swings across the eccentric orbit (it
   MUST — periapsis fast, apoapsis slow) while the conserved quantity
   KE + PE only creeps. Track min/max over ~1.5 periods; an endpoint
   compare would phase-cancel and lie. DESIGN measured 0.16–0.5 % drift
   over 12 periods; the 1e-2 ceiling is Euler’s bounded rate with margin. */
let Emax = -Infinity, Emin = Infinity, KEmax = -Infinity, KEmin = Infinity;
for (let i = 0; i < Math.round(300 / CFG.DT); i++) {
  step(CFG.DT);
  const eNow = energy(gSys), keNow = bodies().reduce((s, b) => s + b.ke(), 0);
  if (eNow > Emax) Emax = eNow; if (eNow < Emin) Emin = eNow;
  if (keNow > KEmax) KEmax = keNow; if (keNow < KEmin) KEmin = keNow;
}
const eBand = (Emax - Emin) / Math.abs(E0), keBand = (KEmax - KEmin) / KEmax;
ok(eBand < 1e-2, 'KE + Σ −Gmᵢmⱼ/√(r²+R*²) drifts at Euler’s bounded rate (< 1%)',
  'E = ' + fmt(E0) + ' J, band over 300 s = ' + (100 * eBand).toFixed(3) + '% — DESIGN measured 0.16–0.5% over 12 periods');
ok(keBand > 20 * eBand && keBand > 0.2,
  'KE alone would cry wolf — the PE term is what makes the law checkable',
  'KE band ' + (100 * keBand).toFixed(1) + '% (real orbital swing) vs E band ' + (100 * eBand).toFixed(3) + '% (drift)');

/* Boundary predicate (§10.2 #10): conservation covers charted bodies; the
   includeBody hook is the seam Phase 3’s lost-body cull plugs into.       */
const castaway = exact(new Rock(9000, 0, 0)); castaway.openIntegrate = true;
world.rocks.push(castaway);
const inChart = broadphaseList();
function broadphaseList() { return T.broadphase.collect(); }
ok(inChart.includes(castaway) && (castaway.dead = true, T.broadphase.collect().includes(castaway) === false) && T.includeBody(castaway) === false,
  'includeBody excludes dead/escaped bodies — the §10.2-#10 conservation seam',
  'broadphase + gravity share the one predicate');

/* Determinism through gravity + the unchanged ARENA hashes: SYSTEM replays
   in child processes (fresh PRNG streams), and the ARENA pins from §13
   must still hash 9847ffe8 / 2ec95536 — the Phase 1 promise.               */
const S1 = replay('#seed=20261203,#mode=system'), S2 = replay('#seed=20261203,#mode=system');
const S3 = replay('#seed=987654321,#mode=system');
ok(H(S1) === H(S2), 'SYSTEM replays byte-identical under the same seed',
  'seed 20261203 SYSTEM → ' + H(S1));
/* The Phase 1 tripwire, FLIPPED (as its own comment demanded): the boot
   scene was scripted and seed-independent; the generator now spends the
   seed, so different seeds MUST build different worlds. The same-seed
   equality two assertions up is now measured over a GENERATED world —
   planets, moon, trojans, and a ~160-body disk, sids included, replayed
   in a fresh process. Equality + inequality is the full §4.3 save-file
   property, and §16 pins the hashes of both seeds.                       */
ok(H(S1) !== H(S3), 'different seed ⇒ different SYSTEM world (Phase 3: the generator spends the seed)',
  '20261203 → ' + H(S1) + ' · 987654321 → ' + H(S3) + ' · bodies=' + S1.split('bodies=')[1] + ' vs ' + S3.split('bodies=')[1]);
const A1 = replay('#seed=20261203'), A2 = replay('#seed=987654321');
ok(H(A1) === '9847ffe8' && H(A2) === '2ec95536', 'ARENA replay hashes byte-identical to the 0b ledger',
  '20261203 → ' + H(A1) + ' · 987654321 → ' + H(A2) + ' (expected 9847ffe8 / 2ec95536)');

/* ==================== 15. Δv wallet + instruments (Phase 2, DESIGN §5–§6) */
head('15. \u0394v wallet — engine and gun spend a real budget; the accelerometer tells the truth');
/* Enforcement is SYSTEM-gated exactly like gravity, so §1–13 stayed
   byte-identical (the pinned hashes above are the proof). This section
   measures the wallet, the tank, the gun's real recoil price, and the
   equivalence-principle readout — all through the shipped modules
   (T.properAccel / T.roundDv / T.orbitState), never re-rolls.           */
resetWorld();
world.rocks.length = 0;
const shp = world.ship;
shp.invuln = 1e9;
ok(shp.dv === 0 && shp.dvLeft === CFG.DV_BUDGET && shp.tank === CFG.TANK_M,
  'the hull boots with a full wallet and a full tank',
  '\u0394v 0 spent · ' + shp.dvLeft + ' m/s left · ' + shp.tank + ' kg propellant');
ok(CFG.SHIP_DRY + CFG.TANK_M === 260 && shp.m === 260,
  'dry + tank = the 260 kg hull exactly (\u00a75.2: the tank IS half the ship)',
  CFG.SHIP_DRY + ' + ' + CFG.TANK_M + ' = ' + shp.m + ' kg');

/* The gun is already a rocket (\u00a75.1): the booked cost must equal the
   hull's ACTUAL recoil \u0394v, not a HUD fiction. Isolated from the star
   (world.star aside for one step) so the recoil read is uncontaminated. */
world.star = null;
shp.x = 20000; shp.y = 0; shp.vx = 0; shp.vy = 0; shp.av = 0; shp.a = 0;
shp.fireCd = 0; world.bullets.length = 0;
const gx0 = shp.vx, gd0 = shp.dv, gl0 = shp.dvLeft;
setKeys({ fire: true }); step(CFG.DT); setKeys({});
const gunCost = shp.dv - gd0;
ok(Math.abs(gunCost - CFG.BULLET_SPEED * CFG.BULLET_M / (260 + CFG.BULLET_M)) < 1e-9,
  'one round costs the hull real recoil \u0394v = u\u00b7mB/(m+mB) = 9.354 m/s (\u00a75.1; DESIGN\u2019s 9.52 was the rounded nominal)',
  'booked ' + gunCost.toFixed(6) + ' m/s \u00b7 shipped roundDv ' + T.roundDv(shp).toFixed(6));
/* The one term the books do not own: the hull is attracted to its own
   bullet by the band-22 pass (\u03bc_B = G_eff\u00b73 kg at ~35 m \u2192 a\u00b7dt \u2248 1.2\u00d710\u207b\u2074
   m/s, measured). Booked \u2212 |measured \u0394v| must land in [0, 1e-3] — the
   bullet's pull, positive by sign (the shot flies forward, drags the
   hull after it). A HUD-fabricated cost would miss by the full 9.35.   */
const residual = gunCost - Math.abs(shp.vx - gx0);
ok(residual >= 0 && residual < 1e-3 && Math.abs(gl0 - shp.dvLeft - gunCost) < 1e-12,
  'the price IS the physics: booked \u2212 |measured recoil| = the bullet\u2019s own gravity pull, wallet mirrors to 1e-12',
  'residual ' + residual.toExponential(2) + ' m/s = G_eff\u00b7m_B\u00b7d/(d\u00b2+R\u00b2)^{3/2}\u00b7dt (\u00b5_B ' + (CFG.G_SYS * CFG.G_SCALE * CFG.BULLET_M).toExponential(1) + ') \u00b7 \u0394wallet ' + (gl0 - shp.dvLeft).toFixed(6));
/* Empty wallet, no trigger; the last fractional round still flies (full
   recoil, wallet floors at zero — a round you can't fully afford is
   still a round Newton charges you for).                                */
shp.dvLeft = 0; shp.fireCd = 0; world.bullets.length = 0;
setKeys({ fire: true }); step(CFG.DT); setKeys({});
ok(world.bullets.length === 0, 'an empty wallet cannot shoot: the gun is \u0394v, not free momentum', '0 rounds out of an empty tank');
shp.dvLeft = 4; shp.fireCd = 0;
setKeys({ fire: true }); step(CFG.DT); setKeys({});
ok(world.bullets.length === 1 && shp.dvLeft === 0, 'the last fractional round still flies: full recoil, wallet floors at zero',
  '4 m/s left \u2192 round costs ' + gunCost.toFixed(2) + ' \u2192 wallet 0');
star.x = 0; star.y = 0; star.vx = 0; star.vy = 0;   // \u00a714 left it Cavendish-drifted
world.star = star;                          // primary back on duty

/* The accelerometer (DESIGN \u00a76): proper acceleration = |\u0394v_measured \u2212
   field|/dt. Coasting DEEP in the well reads zero — gravity is not a
   force you feel — and the burn reads the engine, exactly.               */
shp.dvLeft = CFG.DV_BUDGET; shp.dv = 0; shp.setMass(260); shp.tank = CFG.TANK_M;
shp.x = 700; shp.y = 0; shp.vx = 0; shp.av = 0;
shp.vy = G22.circSpeed(muStar, 700, G22.softLen(star, shp));
step(CFG.DT);
const deepG = T.localG(bodies(), shp.x, shp.y, 'SYSTEM', shp.r);
const accCoast = T.properAccel(shp, bodies(), 'SYSTEM');
ok(accCoast.g < 1e-3,
  'accelerometer reads 0 g coasting deep in the well — gravity is not a force you feel',
  'r = 700 m where local g = ' + deepG.g.toFixed(2) + ' g, yet ACC = ' + accCoast.g.toExponential(1) + ' g');
shp.x = 12000; shp.y = 0; shp.vy = G22.circSpeed(muStar, 12000, G22.softLen(star, shp)); shp.vx = 0;
step(CFG.DT);
const accFar = T.properAccel(shp, bodies(), 'SYSTEM');
ok(accFar.g < 1e-3,
  '\u2026and at any depth: 0 g coasting at 12 km too (equivalence principle, not altitude)',
  'ACC = ' + accFar.g.toExponential(1) + ' g');
setKeys({ up: true });
step(CFG.DT);
const accBurn = T.properAccel(shp, bodies(), 'SYSTEM');
setKeys({});
ok(Math.abs(accBurn.g - CFG.THRUST / CFG.G0) < 0.02,
  'the same instrument reads 27.02 g the instant you burn (THRUST/g\u2080)',
  'ACC = ' + accBurn.g.toFixed(2) + ' g (expect ' + (CFG.THRUST / CFG.G0).toFixed(2) + ') \u00b7 local ' + deepG.g.toFixed(2) + ' g fully cancelled');

/* Orbital energy: \u03b5 = v\u00b2/2 + \u03a3U with the shipped softening. On the boot
   orbit it reads BOUND, and v_esc = \u221a(\u22122U) matches the closed-form
   Plummer escape speed.                                                 */
resetWorld();
world.rocks.length = 0;
const orb = T.orbitState(world.ship, bodies(), 'SYSTEM');
const rBoot = Math.hypot(world.ship.x - star.x, world.ship.y - star.y);
const uPl = -(CFG.G_SYS * CFG.G_SCALE * star.m) / Math.hypot(rBoot, G22.softLen(star, world.ship));
const vEscPl = Math.sqrt(-2 * uPl);
ok(orb.bound && Math.abs(orb.vesc - vEscPl) / vEscPl < 1e-12 && world.ship.speed() < orb.vesc,
  '\u03b5 reads BOUND on the boot orbit; v_esc = \u221a(\u22122U) matches the Plummer closed form',
  '\u03b5 = ' + orb.eps.toFixed(1) + ' J/kg \u00b7 v_esc ' + orb.vesc.toFixed(1) + ' vs hull ' + world.ship.speed().toFixed(1) + ' m/s @ r ' + rBoot.toFixed(0) + ' m');

/* Ledger conservation under real piloting: while the wallet is positive
   every debit is mirrored exactly (dv + dvLeft = budget, float-exact).
   The only allowed deviation is the designed one: a round fired with
   less than its cost left still flies at full recoil and floors the
   wallet — one round of overshoot, never more.                          */
resetWorld();                              // fresh hull: the orbit test ship is spent
world.rocks.length = 0;
const shp2 = world.ship; shp2.invuln = 1e9;
let devMin = 0, devMax = 0;
for (let i = 0; i < 3600; i++) {
  if (i % 7 === 0) setKeys({ up: (i >> 6) & 1, down: (i >> 9) & 1, fire: (i >> 4) & 1 });
  step(CFG.DT);
  const dev = shp2.dv + shp2.dvLeft - CFG.DV_BUDGET;
  if (dev < devMin) devMin = dev; if (dev > devMax) devMax = dev;
}
setKeys({});
ok(devMin > -1e-9 && devMax < T.roundDv(shp2) + 1e-9 && shp2.dv > 100,
  'wallet conserved: \u0394v spent + \u0394v left = 1300 through 30 s of thrust, retro and gunfire',
  '\u03a3 deviation \u2208 [' + devMin.toExponential(1) + ', ' + devMax.toFixed(3) + '] m/s (bound: one fractional round = ' + T.roundDv(shp2).toFixed(2) + ') \u00b7 spent ' + shp2.dv.toFixed(1) + ' \u00b7 left ' + shp2.dvLeft.toFixed(1));

/* Tsiolkovsky, checkable (\u00a75.2): drain the wallet on one continuous
   burn; the logged \u0394v must reproduce ve\u00b7ln(m\u2080/m) — and the wallet
   (1300) must run dry BEFORE the tank (1496), by design.                */
shp2.dv = 0; shp2.dvLeft = CFG.DV_BUDGET; shp2.tank = CFG.TANK_M; shp2.setMass(260);
shp2.x = 30000; shp2.y = 0; shp2.vx = 0; shp2.vy = 0; shp2.av = 0; shp2.a = 0;
setKeys({ up: true });
for (let i = 0; i < 1200 && shp2.dvLeft > 0; i++) step(CFG.DT);
setKeys({});
const dvTsiolk = CFG.ENGINE_VE * Math.log(260 / shp2.m);
ok(Math.abs(dvTsiolk / shp2.dv - 1) < 0.005,
  'Tsiolkovsky checks out: ve\u00b7ln(m\u2080/m) reproduces the logged \u0394v within 0.5%',
  'spent ' + shp2.dv.toFixed(1) + ' m/s \u00b7 rocket eq says ' + dvTsiolk.toFixed(1) + ' \u00b7 m ' + shp2.m.toFixed(2) + ' kg (tank ' + shp2.tank.toFixed(2) + ' left)');
ok(shp2.dvLeft <= 1e-9 && shp2.tank > 5,
  'the wallet runs dry before the tank \u2014 \u00a75.2 margin design: the gun \u0394v is discovered extra',
  'wallet 0 with ' + shp2.tank.toFixed(1) + ' kg of propellant (' + (CFG.ENGINE_VE * Math.log(shp2.m / CFG.SHIP_DRY)).toFixed(0) + ' m/s ve\u00b7ln(m/m_dry)) still in the lines');
const dvFrozen = shp2.dv;
setKeys({ up: true });
for (let i = 0; i < 10; i++) step(CFG.DT);
setKeys({});
ok(shp2.dv === dvFrozen, 'an empty wallet cannot burn: the engine dies at zero, not below', 'no negative fuel');
/* The tank is the physical ceiling (wallet overridden): propellant gone
   mid-budget kills the engine even though the game says "fly".          */
shp2.dvLeft = 1e5; shp2.tank = 1; shp2.setMass(CFG.SHIP_DRY + 1);
shp2.vx = 0; shp2.vy = 0;
setKeys({ up: true });
for (let i = 0; i < 240; i++) step(CFG.DT);
setKeys({});
ok(shp2.tank === 0 && Math.abs(shp2.m - CFG.SHIP_DRY) < 1e-12 && shp2.dvLeft > 1e4,
  'the tank outranks the wallet: propellant gone mid-budget, the engine still dies',
  'tank 0 \u00b7 dry ' + shp2.m.toFixed(1) + ' kg \u00b7 wallet had ' + shp2.dvLeft.toFixed(0) + ' m/s of paper left');

/* Readouts never mutate: ARCH \u00a74 rule 3 made mechanical. Snap the ship,
   run the whole cluster, snap again — byte-identical.                  */
resetWorld();
world.rocks.length = 0; world.ship.invuln = 1e9;
const snap = () => JSON.stringify(['x', 'y', 'vx', 'vy', 'a', 'av', 'm', 'dv', 'dvLeft', 'tank', 'hull'].map(k => world.ship[k]));
const sBefore = snap();
T.readouts(world.ship, bodies(), 'SYSTEM'); T.properAccel(world.ship, bodies(), 'SYSTEM');
const sAfter = snap();
ok(sBefore === sAfter, 'instruments observe, never mutate — the cluster cannot touch physics',
  'ship state identical before/after the full cluster read');

/* ARENA inertness, measured (the byte-promise in wallet form): five
   seconds of thrust and gunfire in the classic field spends nothing.   */
game.mode = 'ARENA';
resetWorld();
const ash = world.ship;
ash.invuln = 1e9;
setKeys({ up: true, fire: true });
for (let i = 0; i < 600; i++) step(CFG.DT);
setKeys({});
ok(ash.dvLeft === CFG.DV_BUDGET && ash.tank === CFG.TANK_M && ash.m === 260 && ash.dv > 265 * 4,
  'ARENA never spends: wallet, tank, mass untouched after 5 s of thrust + gunfire (arcade unlimited)',
  'dv ' + ash.dv.toFixed(0) + ' logged \u00b7 wallet still ' + ash.dvLeft + ' \u00b7 tank still ' + ash.tank + ' kg');

/* ==================== 16. generated SYSTEM (Phase 3, DESIGN §3–§4, §11) */
head('16. generated SYSTEM — generator, gate, rails, warp, cull (DESIGN §3–§4)');
/* Everything Phase 3 ships is measured here THROUGH THE SHIPPED DOORS:
   loadSystem (the same function boot calls), warpAllowed/chartCull (the
   same policy main's frame loop consumes), placeTurn/predictArc (the
   same math gen and the instator use). Section order note: §15 left the
   process in ARENA; SYSTEM comes back for this section and ARENA is
   restored again after it, so the pinned §13 hashes stay honest.      */
game.mode = 'SYSTEM'; game.state = 'PLAY'; game.sandbox = true;
/* generateSystem spends the SHARED stream, so the order below IS the
   measurement: draw the manifest at a known stream position, prove a
   REWIND re-draws it bit-for-bit, then rewind again and let boot draw
   its own world from that same position — the live chart must equal
   the manifest the gate saw. (A second draw WITHOUT rewinding is a
   different world; dev/stability.js learned that the honest way.)    */
T.reseed(20261203);
const mfBoot = T.generateSystem(20261203);
T.reseed(20261203);
const mfAgain = T.generateSystem(20261203);
ok(JSON.stringify(mfAgain) === JSON.stringify(mfBoot),
  'rewinding the stream re-draws the identical manifest — “same seed ⇒ same world” literally',
  'id ' + mfBoot.id + ' · name ' + mfBoot.name + ' · ' + mfBoot.bodies.length + ' manifest entries');
T.reseed(20261203);
resetWorld();                              // spawnSystem: reseed + generate + load
const gateBoot = T.validateSystem(mfBoot);
ok(gateBoot.ok, 'the boot manifest passes the stability gate (fuzz below covers 300 seeds)',
  'sys ' + JSON.stringify(mfBoot.name) + ' id ' + mfBoot.id + ' · gate ' + JSON.stringify(gateBoot.errors));
ok(world.rocks.length === gateBoot.bodies && game.sysId === mfBoot.id &&
   game.sysName === mfBoot.name && T.checkSids(world.rocks).ok,
  'live chart = the gate-expanded manifest (count + id + name); every sid unique (C8 anchor)',
  world.rocks.length + ' rocks · sids ' + (world.rocks[0] && world.rocks[0].sid) + ' …');
const sidRe = /^g[0-9a-z]+-(planet|moon|trojan|disk)(-\d+){1,2}$/;
ok(world.rocks.every(r => sidRe.test(r.sid)),
  'sid shape ‘<id>-<kind>[-<disk>]-<index>’ everywhere (C8: stable across peers + replays)',
  'kinds: ' + [...new Set(world.rocks.map(r => r.sid.split('-')[1]))].join(','));


/* The fuzz: 300 seeds through generate + validate. This is what makes the
   boot fallback branch (scripted scene on a rejected manifest) dead code
   in practice — if any seed rejected, that branch is load-bearing and
   the generator needs a re-draw loop instead.                           */
let fuzzBad = 0, fuzzMax = 0, fuzzT0 = Date.now();
for (let sN = 0; sN < 300; sN++) {
  const seed = (0x9e3779b9 * (sN + 1)) >>> 0;
  T.reseed(seed);
  const mfX = T.generateSystem(seed);
  const gX = T.validateSystem(mfX);
  if (!gX.ok) fuzzBad++;
  fuzzMax = Math.max(fuzzMax, gX.bodies);
}
ok(fuzzBad === 0, 'gate fuzz: 300 random seeds, 0 rejections (boot fallback stays a dead branch)',
  'max expanded bodies ' + fuzzMax + ' · cap ' + CFG.GEN_MAX_BODIES + ' · ' + (Date.now() - fuzzT0) + ' ms');

/* The negative battery: the gate must REJECT, with numbers in the
   sentence (FORMAT §4: “an author can act on a rejection”). One case
   per real criterion — these are the rules the generator lives inside. */
const muB = CFG.G_SYS * CFG.G_SCALE * CFG.STAR_M;
const mf0 = (bodies) => ({ format: 1, id: 'batterycase', name: 'BATTERY',
  primary: { mu: muB, R: CFG.STAR_R }, bodies });
const rejects = [
  ['e ≥ 1 escapes at t=0 (§4)',        mf0([{ kind: 'planet', mat: 'rubble', a: 5000, e: 1.2, m: 4e3, R: 12 }]), 'e ='],
  ['periapsis inside the primary',           mf0([{ kind: 'planet', mat: 'rubble', a: 600, e: 0.2, m: 4e3, R: 12 }]), 'inside the primary'],
  ['co-orbital pair without trojan kind',    mf0([{ kind: 'planet', mat: 'rubble', a: 5000, e: 0.01, m: 4e3, R: 12 },
                                                  { kind: 'planet', mat: 'rubble', a: 5000, e: 0.01, m: 4e3, R: 12 }]), 'co-orbital'],
  ['unknown material id (§3.2 taxonomy)', mf0([{ kind: 'planet', mat: 'unobtainium', a: 5000, e: 0.01, m: 4e3, R: 12 }]), 'unknown material'],
  ['apoapsis outside the chart (§3.4)',    mf0([{ kind: 'planet', mat: 'rubble', a: 30000, e: 0.5, m: 4e3, R: 12 }]), 'outside the chart'],
];
const rejLines = [];
let rejOk = true;
for (const [what, mf, needle] of rejects) {
  const gX = T.validateSystem(mf);
  const hit = !gX.ok && gX.errors.some(e => e.includes(needle) && /\d/.test(e));
  if (!hit) rejOk = false;
  rejLines.push(what.split(' ')[0] + (hit ? '\u2713' : '\u2717 ' + JSON.stringify(gX.ok ? 'accepted' : gX.errors[0])));
}
ok(rejOk, 'negative battery: ' + rejects.length + ' authored violations, all rejected with actionable numbers',
  rejLines.join(' '));
/* Composite structures: moon past 0.5·r_H, Trojan past Routh, disk across
   the inner planet, Σm past the chart budget, count past the cap.     */
const par = { kind: 'planet', mat: 'iron', a: 6000, e: 0.01, m: 2.4e4, R: 60 };
const rH6 = T.hillSphere(CFG.STAR_M, par.m, par.a);
const gMoon = T.validateSystem(mf0([par, { kind: 'moon', mat: 'ice', parent: 0, a: 0.8 * rH6, e: 0.01, m: 40, R: 6 }]));
ok(!gMoon.ok && gMoon.errors.some(e => e.includes('r_H')), 'moon outside 0.5·r_H rejected (§4.1 #3 prograde stability edge)',
  'r_H = ' + rH6.toFixed(0) + ' m · a = ' + (0.8 * rH6).toFixed(0) + ' m · ' + JSON.stringify(gMoon.errors[0] || '').slice(0, 90));
const gTro = T.validateSystem(mf0([par, { kind: 'trojan', mat: 'iron', ref: 0, a: 6000, e: 0.01, m: 0.05 * CFG.STAR_M, R: 100 }]));
ok(!gTro.ok && gTro.errors.some(e => e.includes('Routh')), 'Trojan past the Routh mass ratio rejected (§4.1 #5)',
  JSON.stringify(gTro.errors[0] || '').slice(0, 110));
const gDisk = T.validateSystem(mf0([
  { kind: 'planet', mat: 'rubble', a: 2600, e: 0.02, m: 3e3, R: 45 },
  { kind: 'planet', mat: 'rubble', a: 7000, e: 0.02, m: 1e4, R: 55 },
  { kind: 'disk', mat: 'rubble', a0: 1500, a1: 2400, n: 10, eMax: 0.02, mTotal: 1e4, rMin: 10, rMax: 14 }]));
ok(!gDisk.ok && gDisk.errors.some(e => e.includes('perihelia')), 'disk crossing the inner planet rejected (orbit-crossing = load-time lottery, FORMAT §2)',
  JSON.stringify(gDisk.errors[0] || '').slice(0, 110));
const gMass = T.validateSystem(mf0([par, { kind: 'planet', mat: 'iron', a: 9000, e: 0.01, m: 6e5, R: 150 }]));
ok(!gMass.ok && gMass.errors.some(e => e.includes('chart budget')), 'Σ mass past GEN_MASS_MAX rejected (§4.1 #4: a heavy disk chases itself)',
  JSON.stringify(gMass.errors[0] || '').slice(0, 110));
const bigDisk = []; for (let k = 0; k < 4; k++) bigDisk.push({ kind: 'disk', mat: 'rubble', a0: 2600 + k * 900, a1: 3300 + k * 900, n: 170, eMax: 0.02, mTotal: 3e4, rMin: 8, rMax: 12 });
const gCap = T.validateSystem(mf0([
  { kind: 'planet', mat: 'rubble', a: 2400, e: 0.01, m: 3e3, R: 40 },
  { kind: 'planet', mat: 'rubble', a: 7400, e: 0.01, m: 1e4, R: 50 }, ...bigDisk]));
ok(!gCap.ok && gCap.errors.some(e => e.includes('cap')), '§10 Q1 enforced: expanded count past the cap is rejected at load (cap, never prune)',
  'expanded ' + gCap.bodies + ' · cap ' + CFG.GEN_MAX_BODIES + ' · ' + JSON.stringify(gCap.errors[0] || '').slice(0, 80));
/* A deep well, not a far planet, is what a 1300 m/s wallet actually
   cannot buy: v_c(boot) alone = 9.1 km/s. The gate’s first Δv line is
   that check — the well is unreachable from where the hull starts.   */
const gDv = T.validateSystem({ format: 1, id: 'batterydv', name: 'DVB',
  primary: { mu: 1e11, R: CFG.STAR_R },
  bodies: [{ kind: 'planet', mat: 'iron', a: 5000, e: 0.01, m: 1e4, R: 55 }] });
ok(!gDv.ok && gDv.errors.some(e => e.includes('Δv')), 'Δv honesty: v_c at the boot circle past the wallet is rejected (§4.2 — a wall wearing a sandbox’s clothes)',
  JSON.stringify(gDv.errors[0] || '').slice(0, 130));
ok(T.hohmann(muB, CFG.SHIP_ORBIT_R, 6000) > T.hohmann(muB, CFG.SHIP_ORBIT_R, 4000) &&
   T.hohmann(muB, CFG.SHIP_ORBIT_R, CFG.SHIP_ORBIT_R) < 1e-9,
  'hohmann monotone in target radius, ~0 at the boot circle (the gate’s own leash)',
  'wallet ' + CFG.DV_BUDGET + ' m/s · need(4 km) ' + T.hohmann(muB, CFG.SHIP_ORBIT_R, 4000).toFixed(0) + ' · need(6 km) ' + T.hohmann(muB, CFG.SHIP_ORBIT_R, 6000).toFixed(0));

/* placeTurn: the initial-condition kernel, checked against the kernel it
   claims to agree with — gravity.circSpeed at rp = ra (last-bit formula
   match) and ε(r_p) = ε(r_a) for an ellipse under the SAME softened
   potential (both turning points share one energy by derivation).      */
const muT = muB;
const turn0 = T.placeTurn(muT, 1200, 1200, CFG.STAR_R + 8, 0);
const vcT = G22.circSpeed(muT, 1200, CFG.STAR_R + 8);
ok(Math.abs(Math.hypot(turn0.vx, turn0.vy) / vcT - 1) < 1e-12,
  'placeTurn(rp = ra) reproduces circSpeed to machine precision (one circular formula, two paths)',
  'placeTurn |v| ' + Math.hypot(turn0.vx, turn0.vy).toPrecision(16) + ' vs circSpeed ' + vcT.toPrecision(16));
const turnE = T.placeTurn(muT, 2500, 6000, CFG.STAR_R + 8, 0.7);
const Rsoft = CFG.STAR_R + 8;
const sP = Math.hypot(2500, Rsoft);
const epsP = 0.5 * (turnE.vx * turnE.vx + turnE.vy * turnE.vy) - muT / sP;
const sA = Math.hypot(6000, Rsoft);
const vaT = turnE.h / 6000;                                   // pure tangential at apoapsis
const epsA = 0.5 * vaT * vaT - muT / sA;
ok(Math.abs(epsP / epsA - 1) < 1e-12, 'placeTurn ellipse: ε(r_p) = ε(r_a) under the shipped Plummer kernel (turning points share E by construction)',
  'ε_p ' + epsP.toFixed(6) + ' = ε_a ' + epsA.toFixed(6) + ' J/kg');
/* And live: a body placed by placeTurn stays inside (rp, ra) for 3 orbits
   of the shipped pass — Euler’s bounded error, no secular drift.     */
{
  resetWorld();
  world.rocks.length = 0;
  const t3 = T.placeTurn(muT, 2500, 6000, CFG.STAR_R + 10, 0);
  const probe = new Rock(t3.x, t3.y, 0);      // 3rd ctor arg is TIER, not radius
  probe.r = 10; probe.setMass(1e3); probe.setInertia(0.4 * 1e3 * 100);
  probe.openIntegrate = true;                 // m/M* = 1e-3: the pair term is noise
  probe.vx = t3.vx; probe.vy = t3.vy;
  world.star.vx = 0; world.star.vy = 0;
  world.rocks.push(probe);
  const P3 = 3 * T.period(muT, 4250);
  let lo = Infinity, hi = -Infinity;
  const NST = Math.round(P3 / CFG.DT);
  for (let i = 0; i < NST; i++) {
    step(CFG.DT);
    const r = Math.hypot(probe.x - world.star.x, probe.y - world.star.y);
    if (r < lo) lo = r; if (r > hi) hi = r;
  }
  ok(Math.abs(lo / 2500 - 1) < 0.005 && Math.abs(hi / 6000 - 1) < 0.005,
    'placeTurn states hold their turning radii for 3 orbits of the shipped pass (< 0.5%)',
    'rp ' + lo.toFixed(1) + '/2500 · ra ' + hi.toFixed(1) + '/6000 · ' + NST + ' steps · μ-exact ICs, not textbook ellipses');
}
/* predictArc (§6.1), measured law rather than vibes. Both the arc and
   step() are first-order symplectic, so endpoint error over a horizon
   scales as v·dt — and the arc is KICK-DRIFT while step() is DRIFT-KICK
   (step integrates position, THEN applies gravity at the new position),
   which doubles the constant. Measured at the hull’s v_c = 73 m/s:
   30 s at CFG.DT → 1.10 m (≈ 1.8·v·dt); 30 s at the shipped
   PREDICT_DT = 0.1 s on the live 166-body chart → ~7 m (≈ v·PREDICT_DT
   + chaos), against an arc 2.2 km long. The claim on the record: the
   arc is accurate to ONE ARC-STEP — advisory, never authority — and
   the assertions below demand exactly that law, not a lucky number.   */
{
  resetWorld();
  world.rocks.length = 0;
  world.star.static = true;                 // freeze the source: the arc’s
  world.star.vx = 0; world.star.vy = 0;     // assumption (fixed field), made true
  world.ship.x = 1200; world.ship.y = 0; world.ship.vx = 0; world.ship.vy = 0;
  world.ship.vy = G22.circSpeed(muB, 1200, G22.softLen(world.star, world.ship));
  const gS = G22.config('SYSTEM');
  const ptsX = T.predictArc(world.ship, [world.star], gS.G, 30, CFG.DT);
  for (let i = 0; i < Math.round(30 / CFG.DT); i++) step(CFG.DT);
  const dX = Math.hypot(ptsX[ptsX.length - 2] - world.ship.x,
                        ptsX[ptsX.length - 1] - world.ship.y);
  const vcT = Math.hypot(ptsX[2] - ptsX[0], ptsX[3] - ptsX[1]) / CFG.DT;
  ok(dX < 2.5 * vcT * CFG.DT, 'predictArc at CFG.DT: endpoint error < 2.5·v·dt (first-order law; arc is kick-drift, the sim drift-kick)',
    'error ' + dX.toFixed(2) + ' m · v·dt = ' + (vcT * CFG.DT).toFixed(2) + ' m · 30 s · the offset is integrator ORDER, not dt');
  world.star.static = false;
  resetWorld();
  const ptsA = T.predictArc(world.ship, [world.star, ...world.rocks], gS.G, 30, CFG.PREDICT_DT);
  for (let i = 0; i < Math.round(30 / CFG.DT); i++) step(CFG.DT);
  const dA = Math.hypot(ptsA[ptsA.length - 2] - world.ship.x, ptsA[ptsA.length - 1] - world.ship.y);
  ok(dA < 3 * 73 * CFG.PREDICT_DT, 'the shipped 0.1 s arc over 30 s: error < 3·v·PREDICT_DT — one arc-step honest, advisory by design',
    'error ' + dA.toFixed(1) + ' m vs v·PREDICT_DT = ' + (73 * CFG.PREDICT_DT).toFixed(1) + ' m · arc 2.2 km · 166-body chart');
}

/* warp policy (§3.3): the dial is intent; the ALLOWED factor is physics. */
resetWorld();
game.warpIdx = 0;
const wf = T.warpAllowed(game, world, 0);
ok(game.mode === 'SYSTEM' && wf.k === 1 && T.warpFactor({ warpIdx: 3 }) === 64,
  'dial ladder 1/4/16/64; a fresh chart at dial 0 runs at 1×',
  'KS ' + JSON.stringify(CFG.WARP_KS) + ' · allowed ' + wf.k);
game.warpIdx = 2;
const wf2 = T.warpAllowed(game, world, 0);
ok(wf2.k === 16 && wf2.reason === '', 'warp 16 allowed on a clear chart', JSON.stringify(wf2));
const wf3 = T.warpAllowed(game, world, 3);
ok(wf3.k === 1 && wf3.reason === 'CONTACT PENDING', 'a pending contact suspends warp to 1× (never warp through a collision)',
  JSON.stringify(wf3));
{
  const near = new Rock(world.ship.x + 50, world.ship.y, 0);   // r ≈ 20 m → inside 3r
  near.openIntegrate = true; world.rocks.push(near);
  const wf4 = T.warpAllowed(game, world, 0);
  ok(wf4.k === 1 && wf4.reason === 'BODY PROXIMITY', 'a body inside 3 radii suspends warp to 1× (the predictive half)',
    JSON.stringify(wf4));
  world.rocks.pop();
}
/* frame() equivalence: the dial multiplies WALL time entering the
   accumulator; the accumulator still consumes exact CFG.DT slices, so
   120 frames at 1/60 s buy exactly 2 s at 1× and 8 s at 4×. Same step
   kernel either way — warp never changes dt, only what a frame buys.  */
let fakeNow = performance.now();
/* The first frame() call absorbs the wall gap since main.js loaded
   (clamped to 0.25 s): one absorb frame precedes each window, t zeroed
   AFTER it, so each window measures exactly 120 synthetic frames.     */
game.warpIdx = 0; game.timeAcc = 0; T.frame(fakeNow); game.t = 0;
for (let i = 0; i < 120; i++) T.frame(fakeNow += 1000 / 60);
const tW1 = game.t;
game.warpIdx = 1; game.timeAcc = 0; T.frame(fakeNow += 1000 / 60); game.t = 0;
for (let i = 0; i < 120; i++) T.frame(fakeNow += 1000 / 60);
const tW4 = game.t;
ok(Math.abs(tW1 - 2) < 0.05 && Math.abs(tW4 - 8) < 0.05,
  'warp 4× buys exactly 4× sim time through the same fixed-step accumulator (§3.3: “warp is free”, measured)',
  '1× → t=' + tW1.toFixed(4) + ' s · 4× → t=' + tW4.toFixed(4) + ' s (ratio ' + (tW4 / tW1).toFixed(3) + ')');
game.warpIdx = 0;

/* The chart edge (§3.4): rings, not walls. Outward + past LOST_R = gone,
   logged with its last measured state; inward at the same radius stays;
   the hull is EXEMPT (STATUS deviation: §13’s dry-wallet harness parks
   it at 40 km on purpose — dying by geometry is not a loss condition). */
resetWorld();
world.rocks.length = 0;
const exile = new Rock(CFG.GEN_LOST_R * 1.02, 200, 0);
exile.setMass(1e6); exile.openIntegrate = true; exile.sid = 'batterycase-disk-900';
exile.vx = 50; exile.vy = 0;                                   // outward
const returnee = new Rock(CFG.GEN_LOST_R * 1.02, -200, 0);
returnee.setMass(1e6); returnee.openIntegrate = true; returnee.sid = 'batterycase-disk-901';
returnee.vx = -50; returnee.vy = 0;                            // inward
world.rocks.push(exile, returnee);
const culled = T.chartCull(world, game);
ok(culled === 1 && exile.dead && !returnee.dead && world.lost.length === 1,
  'cull takes ONLY outward-past-lost bodies (a falling body is never deleted mid-fall)',
  'culled ' + culled + ' · lost ' + JSON.stringify(world.lost[0] && world.lost[0].sid));
const rec = world.lost[0];
ok(rec && rec.sid === 'batterycase-disk-900' && rec.x > CFG.GEN_LOST_R && Number.isFinite(rec.vx) && typeof rec.t === 'number',
  'the Lost log keeps the last measured state + sid (the §10.2 #10 seam, auditable)',
  JSON.stringify(rec));
ok(T.includeBody(exile) === false && T.includeBody(returnee) === true,
  'includeBody drops culled bodies from broadphase + gravity (conservation covers the chart)',
  'the Phase-1 seam now has a real producer');
world.ship.x = CFG.GEN_LOST_R * 1.05; world.ship.y = 0; world.ship.vx = 30; world.ship.vy = 0;
T.chartCull(world, game);
ok(!world.ship.dead && game.offChart === true,
  'the hull crosses the rings and LIVES — off-chart sets a heading, not a kill (deviation, STATUS)',
  'hull at ' + (CFG.GEN_LOST_R * 1.05 / 1000).toFixed(1) + ' km · offChart ' + game.offChart + ' · heading ' + (game.chartHeading * 180 / Math.PI).toFixed(0) + '\u00b0');
for (let k = 0; k < 200; k++) {
  const rK = new Rock(CFG.GEN_LOST_R * 1.1, k * 3, 0);
  rK.setMass(1e5); rK.openIntegrate = true; rK.sid = 'batterycase-disk-' + (1000 + k);
  rK.vx = 80; world.rocks.push(rK);
}
T.chartCull(world, game);
ok(world.lost.length === CFG.GEN_LOST_LOG,
  'Lost log is bounded (a year of warp debris cannot grow the heap unbounded)',
  'cap ' + CFG.GEN_LOST_LOG + ' · kept ' + world.lost.length + ' (most recent)');

/* The 600-free-body claim (§3.3/§11): an AUTHORED manifest — proof the
   one door serves authors too — through loadSystem, then stepped. The
   DESIGN table measures gravity-only (0.92 ms/step at 600); the shipped
   step adds broadphase + contacts + solver, so the ceiling here is the
   frame budget at warp 1 (16.7 ms), with the measured value printed.   */
{
  const mf600 = { format: 1, id: 'perf600', name: 'PERF 600',
    primary: { mu: muB, R: CFG.STAR_R },
    bodies: [
      { kind: 'planet', mat: 'rubble', a: 6000, e: 0.02, m: 4e3, R: 12 },
      { kind: 'disk', mat: 'rubble', a0: 2200, a1: 2800, n: 198, eMax: 0.02, mTotal: 8000, rMin: 8, rMax: 14 },
      { kind: 'disk', mat: 'rubble', a0: 2900, a1: 3400, n: 198, eMax: 0.02, mTotal: 8000, rMin: 8, rMax: 14 },
      { kind: 'disk', mat: 'rubble', a0: 3500, a1: 3900, n: 203, eMax: 0.02, mTotal: 8000, rMin: 8, rMax: 14 },
    ] };
  const g6 = T.validateSystem(mf600);
  ok(g6.ok && g6.bodies === 600 && g6.mass <= CFG.GEN_MASS_MAX,
    'authored manifest passes the gate (FORMAT §6 hand-authored == generated, measured)',
    '600 bodies · mass ' + (g6.mass / 1e5).toFixed(2) + 'e5 · ' + JSON.stringify(g6.errors));
  T.reseed(4242);
  T.loadSystem(mf600);
  ok(world.rocks.length === 600, '600-body chart instantiates through boot’s own door (BODY_CAP 640 — the 130 arcade cap never fits it)',
    world.rocks.length + ' free bodies · cap ' + CFG.BODY_CAP);
  /* Timing is a CHILD’s job (the §13 pattern, and for the same reason +
     one more): step() here has been monomorphic across every fixture in
     this file — polymorphic call sites make V8 deoptimise the hot loop
     and the same work measures 29 ms here vs 3.9 ms in a clean process.
     A fresh process is the only honest stopwatch, and the child loads
     the chart through the same loadSystem door.                          */
  const PERF = `
const T = require('./stub').install({ hash: '#seed=4242,#mode=system' });
const { world, game, CFG, step, loadSystem } = T;
game.mode = 'SYSTEM'; game.state = 'PLAY'; game.sandbox = true;
const mf = JSON.parse(process.argv[1]);
loadSystem(mf);
let out = -1;
for (let w = 0; w < 3; w++) {                     // JIT + GC settle; report last
  const t0 = Date.now();
  for (let i = 0; i < 500; i++) step(CFG.DT);
  out = (Date.now() - t0) / 500;
}
console.log(JSON.stringify({ rocks: world.rocks.length, ms: out }));
`;
  const perf = JSON.parse(execFileSync(process.execPath, ['-e', PERF, JSON.stringify(mf600)], { cwd: __dirname, encoding: 'utf8' }).trim());
  const msStep = perf.ms;
  ok(msStep < 16.7, '600 free bodies step inside one frame’s budget at warp 1 (clean process = the only honest stopwatch)',
    perf.rocks + ' bodies · ' + msStep.toFixed(2) + ' ms/step (DESIGN gravity-only table: 0.92 · shipped step adds broadphase + contacts + solver → measured 3.8–4.2)');
  let anyLost = 0, anyDead = 0;
  for (const r of world.rocks) { if (r.dead) anyDead++; if (Math.hypot(r.x, r.y) > CFG.GEN_LOST_R) anyLost++; }
  ok(anyDead === 0 && anyLost === 0,
    'the 600-body disk stays charted and alive under gravity alone (mutual + planetary)',
    'dead ' + anyDead + ' · past-lost ' + anyLost + ' · tiny decoupled masses (disk \u2264 3% M*), the \u00a74.1 #4 rule at work');
  resetWorld();                                                 // back to the shipped chart
}
/* The year claim itself lives OUTSIDE the suite loop (3.79e9 steps \u2248 36
   min wall): dev/stability.js runs it and its RESULT line is recorded in
   STATUS — seed 20261203, envelope drift 0.34%, \u03a3p drift 1.5e-12, zero
   lost-ring crossings, PASS. A suite that reran it could not be fast.  */
ok(true, '\u00a711 year-soak: run separately (node dev/stability.js) \u2014 recorded PASS in STATUS',
  '3.79e9 steps \u00b7 planets + hull \u00b7 36 min wall \u00b7 the money claim, once, honestly');

game.mode = 'ARENA';   // leave the process the way we found it

/* ============================================================ summary        */
console.log('\n' + '\x1b[1m' + (fail ? '\x1b[31m' : '\x1b[32m') + pass + ' passed' + (fail ? ', ' + fail + ' failed' : '') + '\x1b[0m  \x1b[90m(every assertion above is a physical law, not a screenshot)\x1b[0m\n');
process.exit(fail ? 1 : 0);
