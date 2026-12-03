/* ============================================================================
   DRIFT // Newtonian Asteroids
   A rigid-body sandbox: every rock is a body with mass, inertia and momentum.
   Physics runs on a fixed 120 Hz accumulator, semi-implicit Euler, with
   impulse-based contact resolution (sequential impulses + Baumgarte steering).
   No scripted movement, no "bounce off invisible box" — Newton does the acting.
   ========================================================================== */
'use strict';

/* @region 00:support — math/format helpers — zero dependencies */
/* ------------------------------------------------------------------ helpers */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
/* Seeded PRNG — mulberry32. All simulation randomness flows through here, so
   a pinned seed replays a run step-for-step: the seed IS the save file
   (DESIGN §4.3, §10.2 #9). Unpinned boots draw one fresh seed so arena play
   never repeats; `#seed=NNNN` pins it (comma-combinable with #touch). The
   parse lives here, not in 91:boot, because boot's resetWorld() consumes
   randomness before the boot band runs — a later parse would seed the world
   after the dice were already rolled.                                       */
const SEED_PIN = (() => {
  const h = (typeof location === 'object' && location && location.hash || '').replace(/^#/, '');
  for (const t of h.split(',')) {
    if (!t.startsWith('seed=')) continue;
    const n = parseInt(t.slice(5), 10);
    if (Number.isFinite(n)) return n >>> 0;
  }
  return null;
})();
let SEED = SEED_PIN !== null ? SEED_PIN : Math.floor(Math.random() * 0x100000000);
function reseed(s) { SEED = s >>> 0; }
function mulberry32() {
  SEED = (SEED + 0x6d2b79f5) >>> 0;
  let t = SEED;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rnd = (a = 1, b) => (b === undefined ? mulberry32() * a : a + mulberry32() * (b - a));
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
const mag = v => Math.sqrt(v.x * v.x + v.y * v.y);
const wrapPI = a => { a = (a + Math.PI) % TAU; return a < 0 ? a + Math.PI : a - Math.PI; };
const pick = a => a[Math.floor(mulberry32() * a.length)];
const UNITS = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, '']];
function fmt(n) {
  const s = n < 0 ? '-' : '', a = Math.abs(n);
  if (a === 0) return '0';
  for (const [k, u] of UNITS) if (a >= k) return s + (a / k).toFixed(a / k >= 100 ? 0 : a / k >= 10 ? 1 : 2) + u;
  return a < 10 ? s + a.toFixed(2) : s + a.toFixed(0);
}

/* @region 01:config — CFG — every physical constant, real SI units */
/* ------------------------------------------------------------------- config */
/* 1 pixel == 1 metre. Velocities are therefore read as m/s, forces as N.    */
const CFG = {
  DT: 1 / 120,            // fixed physics step (never variable: no tunneling surprises)
  PX_PER_M: 1,

  DENSITY: 2600,          // kg/m^3 — basalt-ish
  THRUST: 265,            // m/s^2 main engine
  TORQUE: 5.4,            // rad/s^2 attitude thrusters (bang-bang RCS)
  SPIN_MAX: 3.2,          // rad/s
  SPIN_DAMP: 0.9,         // RCS rate damping
  BULLET_SPEED: 820,      // m/s muzzle velocity, measured relative to the recoiling gun
  BULLET_M: 3,            // kg — a penetrator dart
  BULLET_LIFE: 1.5,       // s
  FIRE_CD: 0.22,
  MAX_BULLETS: 7,
  BULLET_CD: 0.09,        // cooldown before a spent bullet may die
  REST: 0.9,              // restitution: rock is springy, space is not sticky
  MU: 0.35,               // Coulomb friction coefficient
  POS_SLOP: 0.6,          // m — allowed overlap before correction kicks in
  POS_BAUMGARTE: 0.18,    // velocity bias per step, applied only while approaching
  POS_STIFFNESS: 0.4,     // positional projection per pass (adds no energy)
  POS_PASSES: 2,
  BIAS_MAX: 45,           // m/s — cap on the penetration-recovery bias velocity
  BOUNCE_MIN: 8,          // m/s — below this, contacts are perfectly inelastic
  SPEC_STRENGTH: 3.4e5,   // J/kg — specific fracture energy of basalt (impact spall)
  CHIP_MIN: 0.0015,       // fraction of the fracture budget needed to scar rock
  SHIP_HULL: 100,
  SHIP_CD: 1.5,           // hull contact damping
  BULLET_E: 0,              // a penetrator embeds / passes through; it never ricochets
  BULLET_CD_R: 0.05,
  ROCK_CD: 0.15,
  BODY_CAP: 130,
};

/* @region 02:viewport — W + canvas/ctx binding, torus wrap geometry */
/* --------------------------------------------------------------------- world */
const W = { w: 0, h: 0, dpr: 1 };
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function wrapDelta(d, s) {
  const hs = s * 0.5;
  if (d > hs) d -= s; else if (d < -hs) d += s;
  return d;
}
function wrapPoint(p) {
  if (p.x < 0) p.x += W.w; else if (p.x >= W.w) p.x -= W.w;
  if (p.y < 0) p.y += W.h; else if (p.y >= W.h) p.y -= W.h;
}
function wrapPointSoft(p) {
  p.x = ((p.x % W.w) + W.w) % W.w;
  p.y = ((p.y % W.h) + W.h) % W.h;
}

/* @region 10:rigid-body — Body base class — mass/inertia, semi-implicit Euler */
/* ==========================================================================
   RIGID BODY
   ========================================================================== */
let bodyId = 0;
class Body {
  constructor(x, y) {
    this.id = ++bodyId;
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.a = 0; this.av = 0;              // angle, angular velocity
    this.m = 1; this.invM = 1;
    this.I = 1; this.invI = 1;
    this.r = 10;                          // collision radius
    this.e = CFG.REST;
    this.cd = 0;
    this.kind = '';
    this.static = false;
    this.dead = false;
    this.trail = [];
  }
  setMass(m) { this.m = m; this.invM = 1 / m; }
  setInertia(I) { this.I = I; this.invI = 1 / I; }
  speed() { return Math.sqrt(this.vx * this.vx + this.vy * this.vy); }
  ke() { return 0.5 * this.m * (this.vx * this.vx + this.vy * this.vy) + 0.5 * this.I * this.av * this.av; }
  integrate(dt) {
    if (this.static || this.dead) return;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.a += this.av * dt;
    wrapPoint(this);
  }
}

/* @region 11:rock — Rock — tiered radius, mass-conserving fracture */
/* ==========================================================================
   ROCK — an irregular polygon, but collidable as a circle (every vertex sits
   on the collision circle, so the silhouette and the physics agree).
   ========================================================================== */
const TIER_R = [20, 38, 68];            // radius by tier (m)
/* Fracture budget in multiples of the specific impact energy 1/2 v², so it is
   a material property, not a hit-point count: small rocks are fragile, big
   ones need a real muzzle velocity to break apart.                        */
const TIER_HP = [0.3, 0.8, 1.5];

class Rock extends Body {
  constructor(x, y, tier) {
    super(x, y);
    this.kind = 'rock';
    this.tier = tier;
    this.r = TIER_R[tier] * (0.82 + rnd() * 0.36);   // seeded: a rock's shape is run state
    const rM = this.r * CFG.PX_PER_M;
    const m = (4 / 3) * Math.PI * CFG.DENSITY * rM * rM * rM;
    this.setMass(m);
    this.setInertia(0.4 * this.m * rM * rM);   // ~solid sphere
    this.hp = TIER_HP[tier];
    this.maxHp = this.hp;
    this.cd = CFG.ROCK_CD;
    this.av = rnd(-0.9, 0.9);
    this.a = rnd(TAU);
    // irregular silhouette
    const n = rndi(9, 13);
    this.vx0 = []; this.vy0 = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * TAU;
      const k = 1 - Math.pow(rnd(), 1.7) * 0.34;   // seeded silhouette (skew toward small bumps)
      this.vx0.push(Math.cos(ang) * k);
      this.vy0.push(Math.sin(ang) * k);
    }
    this.chords = [];
    for (let i = 0; i < 3; i++) this.chords.push([rndi(0, n - 1), rndi(0, n - 1)]);
    this.cracks = [];
    this.glow = 0;
  }
  /* Re-derive mass and inertia from a new radius. Fragmentation uses this so a
     child's mass comes from the parent it came from, not from a fresh tier
     radius rolled with dice — with dice in charge, three tier-1 children at
     the fat end of the jitter (44.8 m) outweigh a skinny tier-2 parent
     (55.8 m) by over 50%, and a breaking rock gets heavier for free.       */
  scaleRadius(k) {
    this.r *= k;
    const rM = this.r * CFG.PX_PER_M;
    this.setMass((4 / 3) * Math.PI * CFG.DENSITY * rM * rM * rM);
    this.setInertia(0.4 * this.m * rM * rM);
  }
  damage(impulseEnergy) {
    const d = impulseEnergy / CFG.SPEC_STRENGTH;
    if (d <= CFG.CHIP_MIN) return false;
    this.hp -= d;
    this.glow = Math.min(1, this.glow + d * 0.9);
    if (this.hp <= 0) return true;
    // chip crack
    const n = this.vx0.length;
    const i = rndi(0, n - 1);
    this.cracks.push([i, this.r * rnd(0.15, 0.4), rnd(TAU)]);
    return false;
  }
}

/* @region 12:ship — Ship — thrust/torque as forces, hull integrity */
/* ==========================================================================
   SHIP
   ========================================================================== */
class Ship extends Body {
  constructor(x, y) {
    super(x, y);
    this.kind = 'ship';
    this.r = 17;
    const rM = this.r * CFG.PX_PER_M;
    this.setMass(260);                          // kg
    this.setInertia(0.5 * this.m * rM * rM);
    this.e = 0.55;
    this.cd = CFG.SHIP_CD;
    this.hull = CFG.SHIP_HULL;
    this.invuln = 3.0;
    this.fireCd = 0;
    this.throttle = 0;
    this.retro = false;
    this.dv = 0;                                // total delta-v expended (m/s)
    this.hits = 0;
    this.flash = 0;
    this.dead = false;
  }
}

/* @region 13:bullet — Bullet — Galilean muzzle velocity, recoil on the gun */
/* ==========================================================================
   BULLET — a 3 kg penetrator. Muzzle velocity is relative to the ship, so
   firing while moving adds your own momentum (Galilean addition, no faking).
   ========================================================================== */
class Bullet extends Body {
  constructor(x, y, vx, vy) {
    super(x, y);
    this.kind = 'bullet';
    this.r = 2.2;
    this.setMass(CFG.BULLET_M);
    this.setInertia(CFG.BULLET_M * 4);
    /* Spin-stabilised penetrator: the 2.2 m radius is a hit-detection disc, not
       a surface, so a tangential impulse at its rim would be pure modelling
       artefact. invI = 0 keeps contact torque off the dart (a real dart's yaw
       inertia is enormous next to a 2 m disc) and, with it, its angular
       velocity at exactly 0. I stays finite so ke() cannot go NaN.          */
    this.invI = 0;
    this.e = CFG.BULLET_E;
    this.cd = CFG.BULLET_CD;
    this.life = CFG.BULLET_LIFE;
    this.vx = vx; this.vy = vy;
    this.px = x; this.py = y;
  }
}

/* @region 14:effects — particles/sparks/rings — momentum-carrying exhaust */
/* ------------------------------------------------------------------- effects */
const particles = [];
const rings = [];
const sparks = [];      // short-lived line segments (chunks of rock)

class Particle {
  constructor(x, y, vx, vy, life, size, color, additive, kind) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.life = life; this.max = life; this.size = size;
    this.color = color; this.additive = additive; this.kind = kind || 'dot';
    this.a = rnd(TAU); this.av = rnd(-6, 6);
    this.drag = kind === 'smoke' ? 0.6 : 0.15;
  }
  step(dt) {
    this.life -= dt;
    const k = Math.exp(-this.drag * dt);
    this.vx *= k; this.vy *= k;
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.a += this.av * dt;
  }
}

const PAL = {
  cy: '#5ff2ff', am: '#ffb454', mag: '#ff5fa2', gr: '#9dffb0',
  rock: ['#8fa8bd', '#b9c9d6', '#7c93a8', '#a6bccb'],
};

const FX_CAP = 1100;
function puff(x, y, n, spd, life, size, color, additive, kind) {
  if (particles.length > FX_CAP) return;
  for (let i = 0; i < n; i++) {
    const a = rnd(TAU), s = rnd(0.25, 1) * spd;
    particles.push(new Particle(x, y, Math.cos(a) * s, Math.sin(a) * s,
      rnd(0.4, 1) * life, rnd(0.5, 1.2) * size, color, additive, kind));
  }
}
function ring(x, y, r0, r1, life, color, width) {
  rings.push({ x, y, r0, r1, life, max: life, color, width: width || 2 });
}
function chunk(x, y, vx, vy, len, life, color) {
  sparks.push({ x, y, vx, vy, len, life, max: life, a: rnd(TAU), av: rnd(-8, 8), color });
}

/* @region 20:solver — contact detect + sequential impulses + Baumgarte */
/* ==========================================================================
   CONTACT DETECTION + RESOLUTION
   ========================================================================== */
const contacts = [];
let contactN = 0;

/* Circle/circle contact. The one point where the two surfaces meet sits ON the
   line of centres, so the contact normal passes through both centres:
     - a normal impulse then has no lever arm at all (rn = 0) and cannot spin
       either body, which is what a dead-centre hit of two spheres really does;
     - spin comes only from the tangential (friction) impulse, exactly as a real
       graze spins a hull.
   Closing speed and target separation are measured ONCE per step, here, before
   any impulse is applied. Deriving them again inside the iteration loop bills
   the pair twice for the same bounce, and every impact then injects energy
   instead of dissipating it — the bug this whole solver exists to avoid.     */
function testPair(A, B) {
  const dx = wrapDelta(B.x - A.x, W.w);
  const dy = wrapDelta(B.y - A.y, W.h);
  const rr = A.r + B.r;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return false;
  let d = Math.sqrt(d2), nx, ny;
  if (d > 1e-6) { nx = dx / d; ny = dy / d; }
  else { nx = (A.id & 1) ? 1 : -1; ny = 0; d = 0; }   // dead-centre: pick a way out
  const pen = rr - d;
  const px = A.x + nx * (A.r - pen * 0.5);
  const py = A.y + ny * (A.r - pen * 0.5);

  let c = contacts[contactN];
  if (!c) c = contacts[contactN] = {};
  contactN++;
  c.a = A; c.b = B;
  c.nx = nx; c.ny = ny; c.pen = pen;
  c.px = px; c.py = py;
  c.jn = 0; c.jt = 0;

  // closing speed along n, measured before the solve; > 0 means approaching
  const approach = Math.max(0, -((B.vx - A.vx) * nx + (B.vy - A.vy) * ny));
  c.approach = approach;

  /* The only place restitution and penetration recovery enter the solve.
       bounce — e * approach, but only above BOUNCE_MIN: below that, rock does
                not ricochet off rock, the contact is perfectly inelastic.
       bias   — Baumgarte recovery of leftover overlap, proportional to the
                depth of the sink and capped, so nothing is flung out of a pile.
     The larger wins, never the sum: a fast impact cannot be handed extra
     energy by the anti-sink term, and a resting sink is still walked out.    */
  const e = A.e < B.e ? A.e : B.e;        // composite: the less springy face governs
  const bounce = approach > CFG.BOUNCE_MIN ? approach * e : 0;
  const bias = Math.min(CFG.BIAS_MAX, (CFG.POS_BAUMGARTE / CFG.DT) * Math.max(0, pen - CFG.POS_SLOP));
  c.target = bounce > bias ? bounce : bias;
  return true;
}

/* Three-argument clamp. The friction update below saturates against a signed
   range (-mu*jn .. +mu*jn), NOT a magnitude: with a two-argument clamp the
   lower bound was read as the whole bound and every contact snapped straight
   to -mu*jn, so a dead-centre hit — where the tangential slide is exactly
   zero — still billed a full friction impulse. That manufactured spin and
   roughly doubled the energy of a head-on collision.                       */
function clip(v, lo, hi) { return v > hi ? hi : v < lo ? lo : v; }

/* One sequential-impulse pass over one contact. Impulses accumulate across the
   iterations, the normal one clamped to >= 0 — a contact can push, never pull,
   so nothing sticks to an asteroid.                                          */
function solveContact(c) {
  const A = c.a, B = c.b;
  const nx = c.nx, ny = c.ny, tx = -ny, ty = nx;
  const rax = c.px - A.x, ray = c.py - A.y;      // centre -> contact point
  const rbx = c.px - B.x, rby = c.py - B.y;

  // velocity of each body's material point at the contact: v + omega x r
  const dvx = (B.vx - B.av * rby) - (A.vx - A.av * ray);
  const dvy = (B.vy + B.av * rbx) - (A.vy + A.av * rax);
  let vn = dvx * nx + dvy * ny;
  const vt = dvx * tx + dvy * ty;

  const rnA = rax * ny - ray * nx;        // zero for circles: see testPair
  const rnB = rbx * ny - rby * nx;
  const kN = A.invM + B.invM + rnA * rnA * A.invI + rnB * rnB * B.invI;
  const rtA = rax * ty - ray * tx;
  const rtB = rbx * ty - rby * tx;
  const kT = A.invM + B.invM + rtA * rtA * A.invI + rtB * rtB * B.invI;
  if (kN <= 0 || kT <= 0) return;

  // --- normal impulse: drive vn to the one target captured in testPair
  let lambda = (c.target - vn) / kN;
  const oldN = c.jn;
  const nextN = oldN + lambda > 0 ? oldN + lambda : 0;
  lambda = nextN - oldN; c.jn = nextN;
  if (lambda !== 0) {
    const ix = nx * lambda, iy = ny * lambda;
    A.vx -= ix * A.invM; A.vy -= iy * A.invM; A.av -= rnA * lambda * A.invI;
    B.vx += ix * B.invM; B.vy += iy * B.invM; B.av += rnB * lambda * B.invI;
    vn += lambda;
  }

  /* --- friction: remove the tangential slide, capped to the Coulomb cone
     |j_t| <= mu * j_n. This is the only impulse with a lever arm, so it is the
     whole story on impact spin — and it is why rock grips rock rather than
     sliding through a collision.                                             */
  const maxF = CFG.MU * c.jn;
  const oldT = c.jt;
  const nextT = clip(oldT - vt / kT, -maxF, maxF);
  const lf = nextT - oldT; c.jt = nextT;
  if (lf !== 0) {
    const ix = tx * lf, iy = ty * lf;
    A.vx -= ix * A.invM; A.vy -= iy * A.invM; A.av -= rtA * lf * A.invI;
    B.vx += ix * B.invM; B.vy += iy * B.invM; B.av += rtB * lf * B.invI;
  }
}

/* Positional projection: sinks and residual overlap are walked out here,
   mass-weighted, without touching momentum.                                  */
function projectPositions(c) {
  const A = c.a, B = c.b;
  const slop = c.pen - CFG.POS_SLOP;
  if (slop <= 0) return;
  const k = A.invM + B.invM;
  if (k <= 0) return;
  const corr = (slop * CFG.POS_STIFFNESS) / k;
  if (!A.static) { A.x -= c.nx * corr * A.invM; A.y -= c.ny * corr * A.invM; wrapPoint(A); }
  if (!B.static) { B.x += c.nx * corr * B.invM; B.y += c.ny * corr * B.invM; wrapPoint(B); }
  c.pen -= slop * CFG.POS_STIFFNESS;
}

/* Impact bookkeeping: fracture, hull damage, sound, FX. Called with the
   normal-direction closing speed captured before the solve.               */
function noteImpact(c, closing) {
  onImpact(c.a, c.b, closing, c.px, c.py, c.nx, c.ny);
}

function onImpact(A, B, closing, px, py, nx, ny) {
  const mu = (A.invM * B.invM) / (A.invM + B.invM);
  if (mu <= 0) return;
  const E = 0.5 * mu * closing * closing;
  const spec = E / mu;                       // = 0.5 v_n^2 : mass-independent
  const power = clamp(closing / 900, 0, 1.6);

  // ---- bullet interactions
  const bullet = A.kind === 'bullet' ? A : B.kind === 'bullet' ? B : null;
  const other = bullet ? (bullet === A ? B : A) : null;

  if (bullet && other && !bullet.dead) {
    const shattered = other.kind === 'rock'
      ? other.damage(spec)
      : (other.kind === 'ship' ? hurtShip(other, closing) : true);
    sfx.impact(power, other.kind);
    ring(px, py, 2, 10 + power * 26, 0.28, bullet.kind === 'bullet' ? PAL.cy : PAL.am, 1.6);
    puff(px, py, 8 + (power * 14) | 0, 60 + power * 260, 0.35, 1.3, PAL.cy, true);
    for (let i = 0; i < 5 + power * 10; i++) {
      const a = rnd(TAU) * 0.9 + (other.kind === 'rock' ? Math.atan2(-ny, -nx) : rnd(TAU));
      const s = rnd(40, 90 + power * 300);
      chunk(px, py, Math.cos(a) * s + bullet.vx * 0.15, Math.sin(a) * s + bullet.vy * 0.15,
        rnd(3, 12), rnd(0.3, 0.8), rnd() > 0.5 ? '#cfe6f2' : '#8fa8bd');
    }
    if (shattered && other.kind === 'rock') {
      // penetrator keeps going through a shattering rock, losing speed
      bullet.vx *= 0.62; bullet.vy *= 0.62;
      bullet.life -= 0.35;
      fracture(other, nx, ny);
    } else {
      bullet.dead = true;
    }
    shake = Math.min(18, shake + 2 + power * 9);
    return;
  }

  if (A.kind === 'ship' || B.kind === 'ship') {
    const ship = A.kind === 'ship' ? A : B;
    const rock = A.kind === 'ship' ? B : A;
    if (ship.invuln <= 0 && closing > 40) {
      hurtShip(ship, closing);
      shake = Math.min(22, shake + 3 + power * 12);
      sfx.impact(power, 'hull');
      ring(px, py, 3, 26 + power * 40, 0.35, PAL.mag, 2);
      puff(px, py, 16, 120 + power * 260, 0.4, 1.4, PAL.mag, true);
      if (rock.kind === 'rock' && rock.damage(spec * 0.9)) fracture(rock, nx, ny);
    }
    return;
  }

  if (A.kind === 'rock' && B.kind === 'rock') {
    sfx.impact(power * 0.7, 'rock');
    ring(px, py, 2, 8 + power * 34, 0.3, '#cfe6f2', 1.2);
    puff(px, py, 5 + power * 12, 40 + power * 200, 0.3, 1.1, '#b9c9d6', true);
    shake = Math.min(14, shake + power * 5);
    const sa = A.damage(spec), sb = B.damage(spec);
    if (sa) fracture(A, nx, ny);
    if (sb) fracture(B, -nx, -ny);
    return;
  }
}

function hurtShip(ship, closing) {
  if (ship.invuln > 0) return false;
  const d = Math.max(0, closing - 110) * 0.19;
  if (d <= 0) return false;
  ship.hull -= d;
  ship.hits++;
  ship.flash = 1;
  if (ship.hull <= 0) { ship.hull = 0; killShip(ship); }
  return true;
}

/* ------------------------------------------------------------------ fracture */
function fracture(rock, nx, ny) {
  game.kills++;
  game.score += [40, 110, 260][rock.tier];
  const big = rock.tier >= 1;
  const cx = rock.x, cy = rock.y;

  sfx.boom(rock.tier);
  ring(cx, cy, rock.r * 0.2, rock.r * (rock.tier === 2 ? 3.4 : 2.4), 0.5 + rock.tier * 0.1, PAL.am, 2.4);
  ring(cx, cy, rock.r * 0.1, rock.r * 1.6, 0.3, '#ffffff', 1.2);
  flash = Math.min(1, flash + 0.1 + rock.tier * 0.08);
  shake = Math.min(24, shake + 3 + rock.tier * 3.4);
  puff(cx, cy, 22 + rock.tier * 22, 90 + rock.tier * 90, 0.55 + rock.tier * 0.2, 1.5 + rock.tier * 0.5, '#ffd9a0', true);
  puff(cx, cy, 10 + rock.tier * 10, 40 + rock.tier * 40, 1.4, 4 + rock.tier * 3, '#4a5f70', false, 'smoke');
  for (let i = 0; i < 8 + rock.tier * 10; i++) {
    const a = rnd(TAU), s = rnd(50, 160 + rock.tier * 140);
    chunk(cx + Math.cos(a) * rock.r * 0.5, cy + Math.sin(a) * rock.r * 0.5,
      Math.cos(a) * s + rock.vx * 0.6, Math.sin(a) * s + rock.vy * 0.6,
      rnd(4, 9 + rock.tier * 7), rnd(0.5, 1.5), rnd() > 0.4 ? '#9fb6c8' : '#6d8794');
  }

  rock.dead = true;
  if (!big || world.rocks.length + 3 > CFG.BODY_CAP) return;

  // children: momentum inherited, then split symmetrically along the impact
  // tangent so total linear momentum is (very nearly) conserved.
  const tier = rock.tier - 1;
  const count = rock.tier === 2 ? (rnd() > 0.45 ? 3 : 2) : 2;
  const tx = -ny, ty = nx;
  const spread = rock.r * 0.55;
  let pxs = 0, pys = 0;
  const kids = [];
  for (let i = 0; i < count; i++) {
    const off = (i - (count - 1) / 2) * spread;
    const jx = rock.x + tx * off + nx * rnd(-6, 6);
    const jy = rock.y + ty * off + ny * rnd(-6, 6);
    const kid = new Rock(wrapX(jx), wrapY(jy), tier);
    const kick = rnd(70, 150) * (i % 2 ? 1 : -1);
    kid.vx = rock.vx + tx * kick + nx * rnd(20, 70);
    kid.vy = rock.vy + ty * kick + ny * rnd(20, 70);
    kid.av = rock.av * rnd(0.6, 1.3) + rnd(-1.6, 1.6);
    kid.a = rnd(TAU);
    pxs += kid.m * kid.vx; pys += kid.m * kid.vy;
    kids.push(kid);
  }
  /* Mass comes out of the parent, not out of the tier table. Some of a real
     asteroid leaves as dust you never see, so the chunks keep ~85 % of it
     and the rest is the explosion. Radius scales as the cube root of the
     mass share, which keeps the silhouette honest with the physics (mass is
     still \u03c1 \u00b7 \u2154\u03c0r\u00b3 for every fragment, just at a smaller r).     */
  let pm = 0; kids.forEach(k => pm += k.m);
  if (pm > 0) {
    const scale = Math.cbrt(rock.m * 0.85 / pm);
    kids.forEach(k => k.scaleRadius(scale));
    pm = rock.m * 0.85;
  }
  // renormalise children to the parent's momentum
  if (pm > 0) {
    pxs = 0; pys = 0;
    kids.forEach(k => { pxs += k.m * k.vx; pys += k.m * k.vy; });
    const pvx = rock.vx * rock.m, pvy = rock.vy * rock.m;
    const kx = (pvx - pxs) / pm, ky = (pvy - pys) / pm;
    kids.forEach(k => { k.vx += kx; k.vy += ky; });
  }
  kids.forEach(k => world.rocks.push(k));
}

const wrapX = v => ((v % W.w) + W.w) % W.w;
const wrapY = v => ((v % W.h) + W.h) % W.h;

/* @region 30:world — world container + broadphase grid */
/* ==========================================================================
   WORLD
   ========================================================================== */
const world = { rocks: [], bullets: [], ship: null };

/* Broadphase. With the body count capped at ~130 an exact O(n²) sweep is a
   few thousand distance tests per step — cheap, and, more importantly, it
   lists each pair exactly once. A spatial hash that double-lists a pair
   silently doubles the impulses applied, and the pair then explodes.      */
const broadphase = {
  list: [],
  collect() {
    const l = this.list;
    l.length = 0;
    if (world.ship) l.push(world.ship);
    for (let i = 0; i < world.rocks.length; i++) l.push(world.rocks[i]);
    for (let i = 0; i < world.bullets.length; i++) l.push(world.bullets[i]);
    return l;
  },
};

/* @region 40:state — game object — the TITLE/READY/PLAY/PAUSE/OVER machine */
/* ==========================================================================
   GAME STATE
   ========================================================================== */
const game = {
  state: 'TITLE',        // TITLE | READY | PLAY | PAUSE | OVER
  t: 0, field: 1, score: 0, kills: 0,
  topSpeed: 0, ready: 0, banner: 0, bannerText: '',
  muted: false, telemetry: true, sandbox: false,
};
let shake = 0, flash = 0, timeAcc = 0, paused = false;

/* @region 41:input — keys/KEYMAP — keyboard, panels, banner, run commands */
/* ------------------------------------------------------------------- inputs */
const keys = Object.create(null);
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'fire',
};
addEventListener('keydown', e => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; e.preventDefault(); sfx.unlock(); }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') { sfx.unlock(); startRun(); }
  if (e.code === 'KeyP') pauseToggle();
  if (e.code === 'KeyR') restartRun();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyT') game.telemetry = !game.telemetry;
  if (e.code === 'KeyB') {
    game.sandbox = !game.sandbox;
    if (world.ship) world.ship.invuln = game.sandbox ? 1e9 : 1.5;
    showBanner(game.sandbox ? 'LAB MODE \u2014 no respawn, no hull damage' : 'FIELD MODE');
    game.banner = 2.4;
  }
  if (e.code === 'Escape') toTitle();
}, { passive: false });
addEventListener('keyup', e => {
  const k = KEYMAP[e.code];
  /* A physical release is authoritative: it also clears any thumb still
     holding that same key, so the two input paths can never deadlock a key. */
  if (k) { TOUCH.held[k] = 0; keys[k] = false; paintPads(); }
});

/* --------------------------------------------------------------- panels (DOM) */
const panels = { title: document.getElementById('title'), stats: document.getElementById('stats') };
function showPanel(name) {
  panels.title.classList.toggle('hidden', name !== 'title');
  panels.stats.classList.toggle('hidden', name !== 'stats');
}
function showBanner(text) { game.bannerText = text; game.banner = 2.2; }

/* Pausing, restarting and muting are reachable from the keyboard AND from the
   touch overlay, so each one is a named function both paths can call.       */
function pauseToggle() {
  if (game.state === 'PLAY') { game.state = 'PAUSE'; showBanner('PAUSED'); }
  else if (game.state === 'PAUSE') { game.state = 'PLAY'; game.banner = 0; }
}
function restartRun() {
  sfx.unlock(); startRun(true);
  game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.topSpeed = 0;
  game.lastDv = 0; game.lastHits = 0;
  resetWorld();
  game.state = 'READY'; game.ready = 2.4; showBanner('IGNITION');
  panels.stats.classList.add('hidden'); panels.title.classList.add('hidden');
}
function toggleMute() {
  game.muted = !game.muted;
  sfx.master && (sfx.master.gain.value = game.muted ? 0 : 0.85);
}

/* @region 42:touch — thumb overlay — writes into `keys`, refcounted by pointer */
/* ==========================================================================
   TOUCH — a thumb overlay for phones.

   The design rule: touch is not a second control system. Every pad writes to
   the very same `keys` object keydown/keyup write to, so not one line of the
   physics knows the difference — and every assertion in the physics suite
   about `up`/`left`/`fire` applies verbatim to a thumb. Nothing is remapped,
   nothing is simulated on top.

   Two surfaces:
     · Pads  — DOM buttons in #pads, one per key, multi-touch, pointer-captured
               so a thumb that slides off the pad still releases cleanly.
     · Drag  — anywhere on the canvas during a run: slide your thumb left or
               right of where you landed to apply that attitude thruster. Same
               bang-bang jets as the pads, just a more instinctive place to
               reach for it.

   `held` refcounts each key by pointer, because two fingers can land on the
   same pad and lifting one should not cut the other off.
   ========================================================================== */
const TOUCH = {
  on: false,           // overlay mounted (coarse pointer, or forced with #touch)
  padsShown: null,     // last state we pushed to #pads, so we only touch the DOM on change
  held: Object.create(null),
  pointers: new Map(), // pointerId -> pad element
  drag: { id: -1, x0: 0, key: null },
};

/* Refcounted key press. `true` presses, `false` releases; the key stays down
   for as long as at least one pointer is holding it.                        */
function pressKey(k, on) {
  if (on) TOUCH.held[k] = (TOUCH.held[k] || 0) + 1;
  else TOUCH.held[k] = Math.max(0, (TOUCH.held[k] || 0) - 1);
  keys[k] = TOUCH.held[k] > 0;
}
function releaseAllKeys() {
  for (const k in TOUCH.held) TOUCH.held[k] = 0;
  TOUCH.pointers.clear();
  TOUCH.drag.id = -1; TOUCH.drag.key = null;
  for (const k in keys) keys[k] = false;
  paintPads();
}

const touchLayer = document.getElementById('touch');
const padBox = document.getElementById('pads');
const padEls = [];

function paintPads() {
  for (const el of padEls) el.classList.toggle('on', !!keys[el.dataset.key]);
}

function initTouch() {
  if (!touchLayer) return;                                  // headless stub DOM

  /* --- pads ------------------------------------------------------------- */
  const padNodes = touchLayer.querySelectorAll ? touchLayer.querySelectorAll('[data-key]') : [];
  for (const el of padNodes) {
    const key = el.dataset.key;
    padEls.push(el);
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { el.setPointerCapture && el.setPointerCapture(e.pointerId); } catch (err) { /* older engines */ }
      TOUCH.pointers.set(e.pointerId, el);
      /* Pads are hidden outside a run, but the overlay is synced per frame —
         ignore a stray press rather than let it leak into the next run.   */
      if (game.state === 'PLAY' || game.state === 'READY') pressKey(key, true);
      paintPads();
      sfx.unlock();                                         // a thumb is a user gesture
    });
  }

  /* Releases are handled once, at window level, and routed by pointerId.
     Doing it per-pad looks tidy but breaks the moment a pad is hidden while
     still held — the run ends under a thumb, #pads goes display:none, the
     finger-up event never reaches the pad, and the throttle sticks open for
     the next run. Captured events bubble to window either way, so this sees
     every release no matter what the overlay is doing.                     */
  const lift = e => {
    const padEl = TOUCH.pointers.get(e.pointerId);
    if (padEl) {
      TOUCH.pointers.delete(e.pointerId);
      pressKey(padEl.dataset.key, false);
    }
    if (TOUCH.drag.id === e.pointerId) {
      if (TOUCH.drag.key) pressKey(TOUCH.drag.key, false);
      TOUCH.drag.id = -1; TOUCH.drag.key = null;
    }
    paintPads();
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  /* iOS Safari will otherwise double-tap-zoom and add a click delay; the pads
     already own the gesture, so swallow the compatibility touch events.    */
  touchLayer.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

  /* --- canvas drag-to-steer --------------------------------------------- */
  const DEAD = 14;                                          // px before a drag counts
  canvas.addEventListener('pointerdown', e => {
    if (!TOUCH.on || e.pointerType === 'mouse') return;
    if (game.state !== 'PLAY' && game.state !== 'READY') return;
    TOUCH.drag.id = e.pointerId; TOUCH.drag.x0 = e.clientX; TOUCH.drag.key = null;
    sfx.unlock();
  });
  canvas.addEventListener('pointermove', e => {
    if (TOUCH.drag.id !== e.pointerId) return;
    const dx = e.clientX - TOUCH.drag.x0;
    const want = Math.abs(dx) < DEAD ? null : (dx > 0 ? 'right' : 'left');
    if (want === TOUCH.drag.key) return;
    if (TOUCH.drag.key) pressKey(TOUCH.drag.key, false);
    TOUCH.drag.key = want;
    if (want) pressKey(want, true);
    paintPads();
  });
  /* A finger that leaves the page (app switch, notification) never sends
     pointerup, and without this the throttle sticks open forever.          */
  addEventListener('blur', releaseAllKeys);
  addEventListener('visibilitychange', () => { if (document.hidden) releaseAllKeys(); });

  /* --- panels: a tap launches, for thumbs and for mice ------------------ */
  const tap = e => { e.preventDefault(); sfx.unlock(); startRun(); };
  panels.title.addEventListener('pointerdown', tap);
  panels.stats.addEventListener('pointerdown', tap);

  /* --- buttons ---------------------------------------------------------- */
  const bPause = document.getElementById('btnPause');
  const bMute = document.getElementById('btnMute');
  if (bPause) bPause.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); pauseToggle(); });
  if (bMute) bMute.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); toggleMute(); });

  /* --- should the overlay be up at all? --------------------------------- */
  /* Coarse pointer is the honest signal; maxTouchPoints catches engines that
     report it differently; #touch forces it on so the browser test can drive
     the phone layout on a desktop viewport.                                */
  const coarse = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
    || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  const forced = (location.hash || '').replace(/^#/, '').split(',').includes('touch')
    || (location.search || '').includes('touch');
  if (coarse || forced) mountTouch();
}

function mountTouch() {
  TOUCH.on = true;
  document.documentElement.classList.add('touch');
  touchLayer.classList.remove('hidden');
  /* There is no ENTER key on a phone, so the panels have to ask for a tap. */
  const tp = document.getElementById('titlePrompt');
  const op = document.getElementById('overPrompt');
  if (tp) tp.textContent = 'TAP TO LAUNCH';
  if (op) op.textContent = 'TAP TO RELAUNCH';
  const m = document.getElementById('btnMute');
  if (m) m.classList.remove('hidden');
  syncTouchUI();
}

/* Called once per frame. Cheap: the DOM only gets touched when the answer
   actually changes, and on a desktop (overlay never mounted) it returns
   immediately.                                                             */
function syncTouchUI() {
  if (!TOUCH.on) return;
  /* Pads are up while you can fly. Paused, they retract so the frozen field
     and the banner are readable — and a thumb still resting where the thrust
     pad was cannot leak into the run, because releases are routed by
     pointerId at window level rather than through the pad that hid.       */
  const want = game.state === 'PLAY' || game.state === 'READY';
  if (want !== TOUCH.padsShown) {
    TOUCH.padsShown = want;
    padBox && padBox.classList.toggle('hidden', !want);
  }
  const b = document.getElementById('btnPause');
  if (b) {
    const label = game.state === 'PAUSE' ? 'RESUME' : 'PAUSE';
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle('hidden', game.state === 'TITLE' || game.state === 'OVER');
  }
}

initTouch();

/* @region 50:lifecycle — spawn/reset/start/kill/stats — run bookkeeping */
/* ==========================================================================
   RUN LIFECYCLE
   ========================================================================== */
function spawnField(n) {
  const s = world.ship;
  for (let i = 0; i < n; i++) {
    let r, tries = 0, clash;
    do {
      r = new Rock(rnd(W.w), rnd(W.h), 2);
      tries++;
      clash = !!s && Math.hypot(wrapDelta(r.x - s.x, W.w), wrapDelta(r.y - s.y, W.h)) < r.r + 240;
      if (!clash) {
        for (const o of world.rocks) {
          if (Math.hypot(wrapDelta(r.x - o.x, W.w), wrapDelta(r.y - o.y, W.h)) < r.r + o.r + 40) { clash = true; break; }
        }
      }
    } while (clash && tries < 80);
    const a = rnd(TAU), sp = rnd(30, 75);
    r.vx = Math.cos(a) * sp; r.vy = Math.sin(a) * sp;
    world.rocks.push(r);
  }
}

function resetWorld() {
  world.rocks.length = 0; world.bullets.length = 0;
  particles.length = 0; rings.length = 0; sparks.length = 0;
  world.ship = new Ship(W.w * 0.5, W.h * 0.5);
  spawnField(Math.min(3 + game.field, 9));
}

function startRun(force) {
  if (force) { game.state = 'PLAY'; }
  if (game.state === 'TITLE' || game.state === 'OVER') {
    game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.topSpeed = 0;
    game.lastDv = 0; game.lastHits = 0;
    resetWorld();
    panels.stats.classList.add('hidden'); panels.title.classList.add('hidden');
    game.state = 'READY'; game.ready = 2.4; showBanner('IGNITION');
    sfx.spin();
  } else if (game.state === 'PAUSE') {
    game.state = 'PLAY'; game.banner = 0;
  }
}
function toTitle() {
  game.state = 'TITLE'; game.banner = 0; timeAcc = 0;
  resetWorld(); world.ship.invuln = 1e9;
  showPanel('title');
}

function killShip(ship) {
  ship.dead = true;
  sfx.boom(2); sfx.alarm();
  flash = 1; shake = 26;
  const cx = ship.x, cy = ship.y;
  for (let i = 0; i < 3; i++) ring(cx, cy, 4, 60 + i * 70, 0.5 + i * 0.25, i ? PAL.mag : '#ffffff', 3 - i);
  puff(cx, cy, 90, 420, 1.1, 2, '#ffe6b0', true);
  puff(cx, cy, 40, 160, 2.2, 6, '#54687a', false, 'smoke');
  for (let i = 0; i < 26; i++) {
    const a = rnd(TAU), s = rnd(80, 340);
    chunk(cx, cy, Math.cos(a) * s, Math.sin(a) * s, rnd(5, 16), rnd(0.6, 1.8), rnd() > 0.5 ? PAL.cy : '#cfe6f2');
  }
  game.lastHits = ship.hits;
  game.lastDv = ship.dv;
  world.ship = null;
  game.state = 'OVER';
  document.getElementById('overTitle').textContent = 'HULL BREACH';
  fillStats();
  showPanel('stats');
}

function fillStats() {
  document.getElementById('sTime').textContent = game.t.toFixed(1) + ' s';
  document.getElementById('sKills').textContent = game.kills;
  document.getElementById('sHits').textContent = world.ship ? world.ship.hits : (game.lastHits || 0);
  document.getElementById('sDv').textContent = (game.lastDv ? game.lastDv.toFixed(0) : '0') + ' m/s';
  document.getElementById('sTop').textContent = game.topSpeed.toFixed(0) + ' m/s';
  document.getElementById('sScore').textContent = game.score;
}

function nextField() {
  game.field++;
  game.score += 500;
  world.ship.invuln = 2.2;
  spawnField(Math.min(3 + game.field, 9));
  showBanner('FIELD ' + game.field + '  //  +500');
  sfx.spin();
}

/* @region 60:step — step(dt) — the fixed 120 Hz integration order */
/* ==========================================================================
   PHYSICS STEP
   ========================================================================== */
function step(dt) {
  const ship = world.ship;
  game.t += dt;
  if (game.banner > 0) game.banner -= dt;

  /* ---- ship control: forces and torques, not teleporting ---------------- */
  if (ship && !ship.dead) {
    ship.invuln = Math.max(0, ship.invuln - dt);
    ship.fireCd = Math.max(0, ship.fireCd - dt);
    ship.flash = Math.max(0, ship.flash - dt * 3);

      let throttle = keys.up ? 1 : 0;
    ship.retro = false;

    /* retro-assist: hold S to burn against the velocity vector (a real
       braking burn: the throttle is modulated by how well you are pointed
       retrograde, and the RCS slews you there automatically).            */
    if (keys.down) {
      const sp = ship.speed();
      if (sp > 14) {
        const want = Math.atan2(-ship.vy, -ship.vx);
        const err = wrapPI(want - ship.a);
        ship.retro = true;
        ship.av = lerp(ship.av, clamp(err * 3.4, -CFG.SPIN_MAX, CFG.SPIN_MAX), 1 - Math.exp(-7 * dt));
        throttle = clamp(1 - Math.abs(err) * 2.6, 0, 1);
      }
    } else {
      const turn = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
      if (turn) ship.av += turn * CFG.TORQUE * dt;
      /* Rate damping runs whenever the attitude jets are powered, not only
         while you steer. Without it a glancing hull scrape leaves the ship in
         a permanent 1500\u00b0/s tumble with no way out \u2014 the contact torque is
         real and should be felt, but a real flight computer damps rate, and so
         does this one. Torque / damping = 6 rad/s of authority against a 3.2
         rad/s limit, so hard-over handling is unchanged.                    */
      ship.av -= ship.av * CFG.SPIN_DAMP * dt;
      ship.av = clamp(ship.av, -CFG.SPIN_MAX, CFG.SPIN_MAX);
    }
    ship.throttle = throttle;

    if (throttle > 0) {
      const ax = Math.cos(ship.a) * CFG.THRUST * throttle;
      const ay = Math.sin(ship.a) * CFG.THRUST * throttle;
      ship.vx += ax * dt; ship.vy += ay * dt;
      ship.dv += CFG.THRUST * throttle * dt;
      game.lastDv = ship.dv;
      // exhaust: momentum dumped into the other direction
      const bx = ship.x - Math.cos(ship.a) * 19, by = ship.y - Math.sin(ship.a) * 19;
      for (let i = 0; i < 2 + throttle * 3; i++) {
        const sp2 = rnd(140, 330), spread = rnd(-0.32, 0.32);
        const ang = ship.a + Math.PI + spread;
        particles.push(new Particle(bx, by,
          ship.vx + Math.cos(ang) * sp2, ship.vy + Math.sin(ang) * sp2,
          rnd(0.2, 0.5), rnd(1, 2.6), i % 3 ? '#5ff2ff' : '#ffffff', true));
      }
      if (rnd() < 0.4) particles.push(new Particle(bx, by,
        ship.vx * 0.4, ship.vy * 0.4, rnd(0.6, 1.4), rnd(3, 8), '#2c4a5e', false, 'smoke'));
      sfx.thrust(0.35 + throttle * 0.4);
    } else sfx.thrust(0);

    game.topSpeed = Math.max(game.topSpeed, ship.speed());

    /* fire: muzzle velocity is ADDITIVE with ship velocity, and the shot
       takes momentum from the hull (recoil).                             */
    if (keys.fire && ship.fireCd <= 0 && world.bullets.length < CFG.MAX_BULLETS) {
      ship.fireCd = CFG.FIRE_CD;
      const nx2 = Math.cos(ship.a), ny2 = Math.sin(ship.a);
      const bx = ship.x + nx2 * 21, by = ship.y + ny2 * 21;
      /* An impulsive source: the round leaves the barrel at the muzzle speed
         RELATIVE to the already-recoiling gun, so the impulse is
           j = u * m_ship m_shot / (m_ship + m_shot)
         which conserves momentum exactly and splits the charge energy
         between slug and hull the way a real cartridge does.             */
      const j = CFG.BULLET_SPEED * (ship.m * CFG.BULLET_M) / (ship.m + CFG.BULLET_M);
      const b = new Bullet(bx, by,
        ship.vx + nx2 * (j / CFG.BULLET_M), ship.vy + ny2 * (j / CFG.BULLET_M));
      world.bullets.push(b);
      ship.vx -= nx2 * (j / ship.m); ship.vy -= ny2 * (j / ship.m);
      ship.av -= 0.06;
      flash = Math.min(1, flash + 0.05);
      puff(bx, by, 4, 90, 0.18, 1.1, PAL.cy, true);
      sfx.shoot();
    }
  }

  /* ---- integrate every body ------------------------------------------- */
  if (ship) ship.integrate(dt);
  for (const r of world.rocks) r.integrate(dt);
  for (const b of world.bullets) {
    b.px = b.x; b.py = b.y;
    b.integrate(dt);
    b.life -= dt;
    if (b.life <= 0 && b.cd <= 0) b.dead = true;
    b.cd = Math.max(0, b.cd - dt);
    if (b.trail.length > 9) b.trail.shift();
    b.trail.push({ x: b.x, y: b.y });
  }

  /* ---- broadphase: every unordered pair, exactly once ------------------ */
  contactN = 0;
  const bodies = broadphase.collect();
  const nB = bodies.length;
  for (let i = 0; i < nB; i++) {
    const A = bodies[i];
    if (A.dead) continue;
    for (let j = i + 1; j < nB; j++) {
      const B = bodies[j];
      if (B.dead) continue;
      if (A.kind === 'bullet' && B.kind === 'bullet') continue;
      testPair(A, B);
    }
  }

  /* ---- sequential impulses, then positional projection ---------------- */
  const nC = contactN;
  for (let it = 0; it < 4; it++) for (let i = 0; i < nC; i++) solveContact(contacts[i]);
  for (let p = 0; p < CFG.POS_PASSES; p++) for (let i = 0; i < nC; i++) projectPositions(contacts[i]);

  /* ---- impacts --------------------------------------------------------- */
  for (let i = 0; i < nC; i++) {
    const c = contacts[i];
    if (c.approach > 12) noteImpact(c, c.approach);
  }

  /* ---- cleanup -------------------------------------------------------- */
  for (let i = world.bullets.length - 1; i >= 0; i--) if (world.bullets[i].dead) world.bullets.splice(i, 1);
  for (let i = world.rocks.length - 1; i >= 0; i--) if (world.rocks[i].dead) world.rocks.splice(i, 1);
  if (world.rocks.length > CFG.BODY_CAP) world.rocks.splice(CFG.BODY_CAP).forEach(r => {
    puff(r.x, r.y, 14, 160, 0.5, 1.6, PAL.am, true);
  });

  /* ---- effects -------------------------------------------------------- */
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.step(dt); if (p.life <= 0) particles.splice(i, 1); }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]; s.life -= dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.av * dt;
    if (s.life <= 0) sparks.splice(i, 1);
  }
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.life -= dt; if (r.life <= 0) rings.splice(i, 1); }
  for (const r of world.rocks) r.glow = Math.max(0, r.glow - dt * 2.2);

  shake *= Math.exp(-6 * dt);
  flash = Math.max(0, flash - dt * 2.6);

  /* ---- field cleared -------------------------------------------------- */
  if (game.state === 'PLAY' && !game.sandbox && world.rocks.length === 0 && ship && !ship.dead) nextField();
}

/* @region 70:render — resize + drawRock/drawShip/drawBullet/render */
/* ==========================================================================
   RENDER
   ========================================================================== */
function resize() {
  W.w = innerWidth; W.h = innerHeight;
  W.dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(W.w * W.dpr);
  canvas.height = Math.round(W.h * W.dpr);
  canvas.style.width = W.w + 'px';
  canvas.style.height = W.h + 'px';
  stars.build();
}
/* ------------------------------------------------------------ star field --- */
const stars = {
  layers: [],
  build() {
    this.layers = [[], [], []];
    const n = Math.round((W.w * W.h) / 5200);
    for (let L = 0; L < 3; L++) {
      const c = n * (L === 0 ? 0.55 : L === 1 ? 0.3 : 0.15);
      for (let i = 0; i < c; i++) {
        this.layers[L].push({
          x: rnd(W.w * 1.6), y: rnd(W.h * 1.6),
          s: L === 2 ? rnd(1.2, 2.4) : L === 1 ? rnd(0.8, 1.4) : rnd(0.4, 0.9),
          t: rnd(TAU), hue: rnd() > 0.86 ? (rnd() > 0.5 ? 190 : 30) : 210,
        });
      }
    }
    this.neb = [];
    for (let i = 0; i < 5; i++) this.neb.push({ x: rnd(W.w * 1.4), y: rnd(W.h * 1.4), r: rnd(180, 520), h: pick([192, 205, 320, 172, 42]) });
  },
  draw(camx, camy) {
    ctx.save();
    const par = [0.06, 0.16, 0.34];
    ctx.globalCompositeOperation = 'lighter';
    for (const nb of this.neb) {
      const x = ((nb.x - camx * 0.03) % (W.w * 1.6) + W.w * 1.6) % (W.w * 1.6) - W.w * 0.3;
      const y = ((nb.y - camy * 0.03) % (W.h * 1.6) + W.h * 1.6) % (W.h * 1.6) - W.h * 0.3;
      const g = ctx.createRadialGradient(x, y, 0, x, y, nb.r);
      g.addColorStop(0, 'hsla(' + nb.h + ',90%,60%,0.055)');
      g.addColorStop(1, 'hsla(' + nb.h + ',90%,60%,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - nb.r, y - nb.r, nb.r * 2, nb.r * 2);
    }
    for (let L = 0; L < 3; L++) {
      const k = par[L], span = 1.6;
      for (const s of this.layers[L]) {
        const x = ((s.x - camx * k) % (W.w * span) + W.w * span) % (W.w * span) - W.w * 0.3;
        const y = ((s.y - camy * k) % (W.h * span) + W.h * span) % (W.h * span) - W.h * 0.3;
        if (x < -4 || x > W.w + 4 || y < -4 || y > W.h + 4) continue;
        s.t += 0.016;
        const tw = 0.72 + 0.28 * Math.sin(s.t * 1.7 + s.x);
        ctx.fillStyle = 'hsla(' + s.hue + ',70%,' + (72 + L * 8) + '%,' + (0.22 + L * 0.24) * tw + ')';
        ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }
};

function drawRock(r) {
  const n = r.vx0.length;
  ctx.save();
  ctx.translate(r.x, r.y); ctx.rotate(r.a);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const X = r.vx0[i] * r.r, Y = r.vy0[i] * r.r;
    i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-r.r * 0.4, -r.r * 0.4, r.r * 0.05, 0, 0, r.r * 1.15);
  g.addColorStop(0, 'rgba(38,58,74,0.95)');
  g.addColorStop(1, 'rgba(9,16,23,0.96)');
  ctx.fillStyle = g; ctx.fill();
  if (r.glow > 0.01) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,200,140,' + r.glow * 0.8 + ')'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(150,186,208,0.75)'; ctx.lineWidth = 1.2; ctx.stroke();
  // interior texture
  ctx.strokeStyle = 'rgba(120,150,172,0.16)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const c of r.chords) {
    ctx.moveTo(r.vx0[c[0]] * r.r, r.vy0[c[0]] * r.r);
    ctx.lineTo(r.vx0[c[1]] * r.r, r.vy0[c[1]] * r.r);
  }
  ctx.stroke();
  // damage cracks
  if (r.cracks.length) {
    ctx.strokeStyle = 'rgba(255,150,110,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const c of r.cracks) {
      const bx = r.vx0[c[0]] * r.r, by = r.vy0[c[0]] * r.r;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(c[2]) * c[1], by - Math.sin(c[2]) * c[1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawShip(s) {
  const blink = s.invuln > 0 && (Math.floor(s.invuln * 12) % 2 === 0);
  ctx.save();
  ctx.translate(s.x, s.y);
  // velocity vector: the truth about where you are going
  const sp = s.speed();
  if (sp > 8 && game.state !== 'TITLE') {
    const ux = s.vx / sp, uy = s.vy / sp;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = s.retro ? 'rgba(157,255,176,0.5)' : 'rgba(255,95,162,0.42)';
    ctx.setLineDash([6, 7]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ux * (34 + sp * 0.09), uy * (34 + sp * 0.09)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = s.retro ? 'rgba(157,255,176,0.85)' : 'rgba(255,95,162,0.7)';
    ctx.beginPath();
    ctx.arc(ux * (34 + sp * 0.09), uy * (34 + sp * 0.09), 2, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.rotate(s.a);
  if (blink) ctx.globalAlpha = 0.45;

  // hull
  ctx.beginPath();
  ctx.moveTo(20, 0); ctx.lineTo(2, -13); ctx.lineTo(-13, -16); ctx.lineTo(-9, -6);
  ctx.lineTo(-15, 0); ctx.lineTo(-9, 6); ctx.lineTo(-13, 16); ctx.lineTo(2, 13);
  ctx.closePath();
  const hg = ctx.createLinearGradient(0, -16, 0, 16);
  hg.addColorStop(0, 'rgba(20,40,52,0.98)'); hg.addColorStop(0.5, 'rgba(9,17,25,0.98)');
  hg.addColorStop(1, 'rgba(20,40,52,0.98)');
  ctx.fillStyle = hg; ctx.fill();
  const hot = s.flash > 0 ? s.flash : 0;
  ctx.strokeStyle = 'rgba(' + (95 + hot * 160) + ',' + (242 - hot * 130) + ',255,' + (0.9) + ')';
  ctx.lineWidth = 1.6;
  ctx.shadowColor = 'rgba(95,242,255,0.85)'; ctx.shadowBlur = 12;
  ctx.stroke(); ctx.shadowBlur = 0;

  // cockpit
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(3, -5); ctx.lineTo(3, 5); ctx.closePath();
  ctx.fillStyle = 'rgba(120,240,255,0.7)'; ctx.fill();
  // engine bell
  ctx.strokeStyle = 'rgba(255,180,84,0.7)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(-15, 4); ctx.stroke();

  // exhaust plume
  if (s.throttle > 0.02) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const L = 22 + s.throttle * 34 + Math.sin(performance.now() * 0.04) * 5;
    const g2 = ctx.createLinearGradient(-15, 0, -15 - L, 0);
    g2.addColorStop(0, 'rgba(255,255,255,0.85)');
    g2.addColorStop(0.35, 'rgba(110,230,255,0.5)');
    g2.addColorStop(1, 'rgba(60,140,255,0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.moveTo(-15, -5.5); ctx.lineTo(-15 - L, 0); ctx.lineTo(-15, 5.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // shield ring
  if (s.invuln > 0) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(95,242,255,' + (0.12 + 0.1 * Math.abs(Math.sin(s.invuln * 5))) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, 30, 0, TAU); ctx.stroke();
    ctx.restore();
  }
}

function drawBullet(b) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // streak from momentum, wrapped-safe
  let dx = wrapDelta(b.x - b.px, W.w), dy = wrapDelta(b.y - b.py, W.h);
  const g = ctx.createLinearGradient(b.x - dx * 3, b.y - dy * 3, b.x, b.y);
  g.addColorStop(0, 'rgba(95,242,255,0)'); g.addColorStop(1, 'rgba(220,255,255,0.95)');
  ctx.strokeStyle = g; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(b.x - dx * 3, b.y - dy * 3); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.fillStyle = '#eafcff';
  ctx.beginPath(); ctx.arc(b.x, b.y, 1.8, 0, TAU); ctx.fill();
  ctx.restore();
}

function render(now) {
  ctx.setTransform(W.dpr, 0, 0, W.dpr, 0, 0);
  const sh = shake;
  const ox = sh > 0.1 ? rnd(-sh, sh) * 0.5 : 0, oy = sh > 0.1 ? rnd(-sh, sh) * 0.5 : 0;

  // background
  const bg = ctx.createLinearGradient(0, 0, 0, W.h);
  bg.addColorStop(0, '#050a12'); bg.addColorStop(0.55, '#04070c'); bg.addColorStop(1, '#070510');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W.w, W.h);

  const camx = world.ship ? world.ship.x : W.w / 2, camy = world.ship ? world.ship.y : W.h / 2;
  stars.draw(camx, camy);

  ctx.save();
  ctx.translate(ox, oy);

  // grid of faint ticks: a lab bench feel, wraps with the world
  ctx.strokeStyle = 'rgba(95,242,255,0.045)'; ctx.lineWidth = 1;
  const step = 120;
  ctx.beginPath();
  for (let x = 0; x < W.w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, W.h); }
  for (let y = 0; y < W.h; y += step) { ctx.moveTo(0, y); ctx.lineTo(W.w, y); }
  ctx.stroke();

  // world border: the periodic seam
  ctx.strokeStyle = 'rgba(95,242,255,0.14)'; ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W.w - 1, W.h - 1);

  // smoke (behind)
  ctx.save();
  for (const p of particles) if (!p.additive) {
    const t = p.life / p.max;
    ctx.globalAlpha = t * 0.5;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (2.4 - t * 1.2), 0, TAU); ctx.fill();
  }
  ctx.restore();

  // rocks
  for (const r of world.rocks) drawRock(r);

  // ship
  if (world.ship) drawShip(world.ship);

  // bullets
  for (const b of world.bullets) drawBullet(b);

  // sparks & debris chunks
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const s of sparks) {
    const t = s.life / s.max;
    ctx.strokeStyle = s.color; ctx.globalAlpha = t; ctx.lineWidth = 1.4 * t + 0.4;
    const half = s.len * t * 0.5;
    ctx.beginPath();
    ctx.moveTo(s.x - Math.cos(s.a) * half, s.y - Math.sin(s.a) * half);
    ctx.lineTo(s.x + Math.cos(s.a) * half, s.y + Math.sin(s.a) * half);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // additive particles
  for (const p of particles) if (p.additive) {
    const t = p.life / p.max;
    ctx.globalAlpha = t * t;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + t * 0.8), 0, TAU); ctx.fill();
  }
  // rings
  for (const r of rings) {
    const t = 1 - r.life / r.max;
    ctx.globalAlpha = (1 - t) * 0.9;
    ctx.strokeStyle = r.color; ctx.lineWidth = r.width * (1 - t) + 0.4;
    ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r0, r.r1, Math.pow(t, 0.6)), 0, TAU); ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // flash
  if (flash > 0.01) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(180,230,255,' + flash * 0.16 + ')';
    ctx.fillRect(0, 0, W.w, W.h); ctx.restore();
  }

  drawHUD(now);
}

/* @region 71:hud — drawHUD — instrument readouts in real units */
/* ------------------------------------------------------------------------- HUD */
function mono(size, weight, letter) {
  ctx.font = (weight || 600) + ' ' + size + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  if ('letterSpacing' in ctx) ctx.letterSpacing = (letter || 0) + 'px';
}
function text(str, x, y, color, size, weight, align, letter, glow) {
  mono(size, weight, letter);
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  ctx.fillStyle = color; ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

function drawHUD(now) {
  const s = world.ship;
  const pad = 22;
  /* The pads own the bottom of the screen on a phone, so the readouts that
     live down there lift clear of the thumb zone.                          */
  const bot = TOUCH.on ? 112 : 0;
  const narrow = TOUCH.on || W.w < 760;

  // score
  text(String(game.score).padStart(6, '0'), pad, 44, '#eafcff', 30, 700, 'left', 3, 12);
  text('SCORE', pad, 62, 'rgba(109,135,148,0.9)', 10, 600, 'left', 4);

  // field + clock
  const t = game.t;
  const mm = Math.floor(t / 60), ss = (t % 60).toFixed(1).padStart(4, '0');
  text('FIELD ' + String(game.field).padStart(2, '0'), W.w - pad, 34, PAL.am, 14, 700, 'right', 3, 8);
  text(mm + ':' + ss, W.w - pad, 54, 'rgba(207,233,242,0.85)', 13, 600, 'right', 2);
  text('BODIES ' + (world.rocks.length + world.bullets.length + (s ? 1 : 0)) + '  ROCKS ' + world.rocks.length,
    W.w - pad, 72, 'rgba(109,135,148,0.85)', 10, 600, 'right', 2);

  if (s) {
    // hull bar
    const bw = Math.min(narrow ? 150 : 210, W.w - pad * 2), bh = 9, bx = pad, by = innerHeight - 40 - bot;
    ctx.fillStyle = 'rgba(95,242,255,0.12)';
    ctx.fillRect(bx, by, bw, bh);
    const hp = s.hull / CFG.SHIP_HULL;
    const col = hp > 0.55 ? PAL.cy : hp > 0.25 ? PAL.am : PAL.mag;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 12;
    ctx.fillRect(bx, by, bw * hp, bh); ctx.restore();
    ctx.strokeStyle = 'rgba(95,242,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);
    text('HULL INTEGRITY', bx, by - 8, 'rgba(109,135,148,0.95)', 10, 600, 'left', 3);
    text((hp * 100).toFixed(0) + '%', bx + bw + 10, by + 9, col, 12, 700, 'left', 1);

    // telemetry readout, centred at the bottom
    const cx = W.w / 2, cy = innerHeight - (narrow ? 30 : 26) - bot;
    const sp = s.speed();
    const heading = wrapPI(s.a) * 180 / Math.PI;
    const velAng = wrapPI(Math.atan2(s.vy, s.vx)) * 180 / Math.PI;
    const sep = Math.abs(wrapPI(s.a - Math.atan2(s.vy, s.vx)) * 180 / Math.PI);
    const lines = [
      '|v| ' + sp.toFixed(1).padStart(7) + ' m/s',
      'heading ' + heading.toFixed(0).padStart(4) + '\u00b0',
      'track ' + velAng.toFixed(0).padStart(4) + '\u00b0',
      'slip ' + sep.toFixed(0).padStart(4) + '\u00b0',
      '\u03c9 ' + s.av.toFixed(2).padStart(5) + ' rad/s',
      '\u0394v ' + s.dv.toFixed(0).padStart(5) + ' m/s',
      'KE ' + fmt(s.ke()) + ' J',
    ];
    /* Narrow screen: the full readout is a line too wide for the space either
       side of the hull bar, so it wraps into two rows instead of colliding. */
    if (narrow) {
      text(lines.slice(0, 4).join('  '), cx, cy, 'rgba(157,216,230,0.75)', 10.5, 600, 'center', 0.5);
      text(lines.slice(4).join('  '), cx, cy - 15, 'rgba(157,216,230,0.55)', 10.5, 600, 'center', 0.5);
      const warn = cy - 34;
      if (s.retro) text('RETRO BURN', cx, warn, PAL.gr, 11, 700, 'center', 4, 10);
      else if (sep > 90 && sp > 60) text('COASTING \u2014 HOLD RETRO TO STOP', cx, warn, 'rgba(255,95,162,0.8)', 10, 600, 'center', 2);
    } else {
      let str = lines.join('   ');
      text(str, cx, cy, 'rgba(157,216,230,0.75)', 11, 600, 'center', 1);
      if (s.retro) text('RETRO BURN', cx, cy - 18, PAL.gr, 12, 700, 'center', 4, 10);
      else if (sep > 90 && sp > 60) text('COASTING \u2014 BURN RETRO (S) TO STOP', cx, cy - 18, 'rgba(255,95,162,0.8)', 11, 600, 'center', 3);
    }

    // hull damage vignette
    if (hp < 0.35) {
      const v = ctx.createRadialGradient(W.w / 2, W.h / 2, Math.min(W.w, W.h) * 0.35, W.w / 2, W.h / 2, Math.max(W.w, W.h) * 0.62);
      const pulse = 0.1 + 0.09 * Math.abs(Math.sin(now * 0.004));
      v.addColorStop(0, 'rgba(255,60,60,0)'); v.addColorStop(1, 'rgba(255,50,80,' + pulse * (1 - hp) * 2 + ')');
      ctx.fillStyle = v; ctx.fillRect(0, 0, W.w, W.h);
    }
  }

  // telemetry: the physics nerds' joy
  if (game.telemetry && game.state !== 'TITLE') {
    const rows = [];
    const bodies = [];
    if (world.ship) bodies.push(world.ship);
    for (const r of world.rocks) bodies.push(r);
    for (const b of world.bullets) bodies.push(b);
    bodies.sort((a, b) => b.m - a.m);
    let totalKE = 0;
    for (const b of bodies) totalKE += b.ke();
    rows.push('p = ' + fmt(Math.abs(bodies.reduce((acc, b) => acc + b.m * b.vx, 0))) + ' kg\u00b7m/s   \u03a3KE = ' + fmt(totalKE) + ' J');
    for (let i = 0; i < Math.min(5, bodies.length); i++) {
      const b = bodies[i];
      const tag = b.kind === 'rock' ? 'ROCK' + b.tier : b.kind.toUpperCase();
      rows.push('#' + String(b.id % 1000).padStart(3, '0') + ' ' + tag.padEnd(6) +
        ' m ' + fmt(b.m).padStart(8) + '  v ' + b.speed().toFixed(0).padStart(4) +
        '  \u03c9 ' + b.av.toFixed(2).padStart(6));
    }
    const x = W.w - pad, y = 100;
    rows.forEach((r, i) => text(r, x, y + i * 15, i === 0 ? 'rgba(95,242,255,0.8)' : 'rgba(109,135,148,0.8)', 10.5, 600, 'right', 0.5));
  }

  // banner
  if (game.banner > 0) {
    const a = clamp(game.banner * 1.6, 0, 1);
    ctx.save(); ctx.globalAlpha = a;
    text(game.bannerText, W.w / 2, W.h * 0.36, '#eafcff', Math.min(46, W.w * 0.05), 700, 'center', 8, 22);
    ctx.restore();
    ctx.strokeStyle = 'rgba(95,242,255,' + a * 0.5 + ')'; ctx.lineWidth = 1;
    const bw2 = Math.min(520, W.w * 0.6);
    ctx.beginPath();
    ctx.moveTo(W.w / 2 - bw2 / 2, W.h * 0.36 + 16); ctx.lineTo(W.w / 2 + bw2 / 2, W.h * 0.36 + 16);
    ctx.stroke();
  }

  if (game.state === 'PAUSE') {
    ctx.fillStyle = 'rgba(2,6,10,0.55)'; ctx.fillRect(0, 0, W.w, W.h);
  }
}

/* @region 80:audio — sfx — synthesised, no assets */
/* ==========================================================================
   AUDIO — synthesised, no assets. Noise bed for the engine, blips for shots.
   ========================================================================== */
const sfx = {
  ctx: null, master: null, noise: null, thrustGain: null, ready: false,
  unlock() {
    if (this.ready || !window.AudioContext && !window.webkitAudioContext) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = game.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      // white noise source
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      // Math.random by design: audio dither, not simulation state. Routing
      // ~96k samples through the seeded stream would waste it for zero replay value.
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      // looping engine bed
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 210; bp.Q.value = 1.4;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.master);
      src.start();
      this.thrustGain = g;
      this.ready = true;
    } catch (e) { /* audio is optional */ }
  },
  thrust(v) {
    if (!this.ready) return;
    this.thrustGain.gain.setTargetAtTime(v * 0.22, this.ctx.currentTime, 0.05);
  },
  burst(dur, f0, f1, gain, type) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = rnd(0.85, 1.15);
    const f = c.createBiquadFilter(); f.type = type || 'bandpass';
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    f.Q.value = 1.1;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t); s.stop(t + dur + 0.02);
  },
  tone(f0, f1, dur, gain, type) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  },
  shoot() { this.tone(1150, 240, 0.09, 0.10, 'square'); this.burst(0.07, 4200, 900, 0.07, 'highpass'); },
  impact(p, kind) {
    if (p < 0.06) return;
    const f = kind === 'rock' ? 1400 : kind === 'hull' ? 700 : 2600;
    this.burst(0.06 + p * 0.12, f, f * 0.18, 0.03 + p * 0.09);
    this.tone(90 + p * 60, 40, 0.12, p * 0.05, 'sine');
  },
  boom(tier) {
    this.burst(0.4 + tier * 0.22, 1800 - tier * 400, 90, 0.12 + tier * 0.05);
    this.tone(160 + tier * 30, 35, 0.5 + tier * 0.15, 0.12 + tier * 0.04, 'sawtooth');
    this.tone(1200, 300, 0.14, 0.05, 'triangle');
  },
  spin() {
    if (!this.ready) return;
    [523, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.22, 0.06, 'triangle'), i * 90));
  },
  alarm() {
    if (!this.ready) return;
    [0, 260, 520].forEach((d, i) => setTimeout(() => this.tone(440 - i * 60, 180, 0.3, 0.09, 'square'), d));
  },
};

/* @region 90:loop — frame(now) — variable frame, fixed physics accumulator */
/* ==========================================================================
   MAIN LOOP — variable frame, fixed physics
   ========================================================================== */
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.25) dt = 0.25;

  if (game.state === 'READY') {
    game.ready -= dt;
    if (game.ready <= 0) { game.state = 'PLAY'; game.banner = 0; }
    // drift the field into existence while counting down
    for (const r of world.rocks) r.integrate(dt);
    particles.length && particles.forEach(p => p.step(dt));
  } else if (game.state === 'PLAY') {
    timeAcc += dt;
    let guard = 0;
    while (timeAcc >= CFG.DT && guard++ < 400) { step(CFG.DT); timeAcc -= CFG.DT; }
  } else if (game.state === 'TITLE') {
    // attract mode: a slow, real simulation behind the title
    timeAcc += dt;
    let guard = 0;
    while (timeAcc >= CFG.DT && guard++ < 200) { step(CFG.DT); timeAcc -= CFG.DT; }
    if (world.ship) { world.ship.invuln = 99; }
  }
  if (game.state === 'OVER') {
    timeAcc += dt;
    while (timeAcc >= CFG.DT) { step(CFG.DT); timeAcc -= CFG.DT; }
  }
  if (game.state === 'PAUSE') { shake *= Math.exp(-6 * dt); flash = Math.max(0, flash - dt * 2); }

  syncTouchUI();
  render(now);
  requestAnimationFrame(frame);
}

/* @region 91:boot — bootstrap + window.__drift test surface */
/* ---------------------------------------------------------------- bootstrapping */
addEventListener('resize', resize);
resize();
game.field = 1;
resetWorld();
world.ship.invuln = 1e9;      // attract-mode ship is a camera, not a target
game.state = 'TITLE';
showPanel('title');
if (location.hash === '#fast') { game.state = 'PLAY'; showPanel('none'); }

/* small test surface so the harness can poke the sim */
window.__drift = {
  game, world, CFG, startRun, step, fracture, spawnField,
  get rocks() { return world.rocks; },
  get bullets() { return world.bullets; },
  get ship() { return world.ship; },
  /* Replace the pressed-key set, never merge into it. A merge made `setKeys({})`
     a no-op, so a section that held FIRE leaked that held key into every later
     section — the ship kept shooting during a momentum assertion, and the
     escaping bullets (not the solver) were what broke it.                    */
  setKeys(k) {
    for (const key in keys) delete keys[key];
    for (const key in k) keys[key] = !!k[key];
    /* The test harness owns `keys` directly, so refcounts would go stale.
       Clearing them keeps a harness-driven release honest.                */
    for (const key in TOUCH.held) TOUCH.held[key] = 0;
    paintPads();
  },
  touch: TOUCH, keys, pressKey, pauseToggle, restartRun, toggleMute, mountTouch,
  get contactCount() { return contactN; },
  reseed, seedPin: SEED_PIN, get seed() { return SEED; },
};

requestAnimationFrame(frame);
