/* DRIFT band 10-14 — rigid-body primitives: Body, Rock, Ship, Bullet,
   effects. Momentum-carrying exhaust lives here too (band 14). Imports cfg
   only; every consumer down-band imports this file. */
import { TAU, CFG, rnd, rndi, wrapPoint } from './cfg.js';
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
    /* Stable catalog id (GAMIFICATION C8): the Phase 3 generator stamps
       generated bodies with a deterministic '<manifestId>-<kind>-<index>'
       derived from seed + placement index — claims (Phase 8) key on it,
       so it must be invariant across peers and replays. Runtime-spawned
       bodies (fragments, bullets) carry null: they are not catalog
       members and never will be. The internal `id` counter is load-
       order-dependent and therefore useless as a claim key.            */
    this.sid = null;
    this.static = false;
    this.dead = false;
    this.trail = [];
  }
  setMass(m) { this.m = m; this.invM = 1 / m; }
  setInertia(I) { this.I = I; this.invI = 1 / I; }
  speed() { return Math.sqrt(this.vx * this.vx + this.vy * this.vy); }
  /* Outward on this ray: d(r²)/dt = 2(x·vx + y·vy) > 0. The lost-log
     rule (DESIGN §3.4) culls only beyond GEN_LOST_R AND receding, so a
     body on its way back in is never deleted mid-fall.                 */
  outward() { return this.x * this.vx + this.y * this.vy > 0; }
  ke() { return 0.5 * this.m * (this.vx * this.vx + this.vy * this.vy) + 0.5 * this.I * this.av * this.av; }
  integrate(dt) {
    if (this.static || this.dead) return;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.a += this.av * dt;
    /* Torus fiction or open chart, decided per body: SYSTEM-mode bodies
       carry openIntegrate (world.includeBody), and the unbounded chart
       (DESIGN §3.1) must never fold through wrapPoint. ARENA never sets
       the flag — the classic wrap is untouched.                          */
    if (!this.openIntegrate) wrapPoint(this);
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
    /* Δv ledger (SYSTEM-only enforcement — band 60 prices every impulse;
       ARENA never reads these, arcade thrust stays unlimited, DESIGN §5).
       dvLeft starts at the full budget and both the main engine and the
       gun draw it down: the wallet and the expended ledger book against
       each other, dv + dvLeft = DV_BUDGET is a hard invariant (§5: Δv is
       the score). tank is physical propellant mass — the engine drains it
       as it spends (Tsiolkovsky-coupled, DESIGN §5.2); dry + tank = the
       260 kg hull exactly. pvx/pvy: velocity snapshot at each step's top,
       the raw material for the band-44 accelerometer (proper acceleration
       = measured Δv minus the gravitational field — the equivalence
       principle made visible, §6).                                       */
    this.dvLeft = CFG.DV_BUDGET;
    this.tank = CFG.TANK_M;
    this.pvx = this.vx; this.pvy = this.vy;
    this.hits = 0;
    this.flash = 0;
    this.dead = false;
  }
}

/* @region 12b:star — Star — the primary as a real momentum-carrying Body */
/* ==========================================================================
   STAR — the SYSTEM-mode primary. A real Body with mass and inertia: a
   one-way fixed star fails 5 of the first 13 physics assertions (DESIGN
   §10.1) because every kick against it would delete momentum. Gravity
   (band 22) and the solver treat it like anything else; equal and opposite
   is a property of the pairwise math, not of this class.                  */
class Star extends Body {
  constructor(x, y) {
    super(x, y);
    this.kind = 'star';
    this.r = CFG.STAR_R;
    const rM = this.r * CFG.PX_PER_M;
    /* M* is the dial that SETS the system: μ* = G_eff·M* = 6.5e6 m³/s²,
       DESIGN §4.1 rule 1 (M* = mu/G_eff). A dwarf primary, not a sun —
       §4.2's whole playability argument hangs on that number.            */
    this.setMass(CFG.STAR_M);
    this.setInertia(0.4 * this.m * rM * rM);
    this.av = 0;                                        // non-spinning by boot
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

export { Body, Rock, Ship, Star, Bullet, Particle, PAL, particles, sparks, rings, puff, ring, chunk, TIER_R, TIER_HP };
