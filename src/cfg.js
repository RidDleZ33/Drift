/* DRIFT band 00-02 — support helpers, CFG, viewport.
   Pure inputs: no game knowledge, no imports. Everything downstream may
   import this file; this file imports nothing. */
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
/* Comma-list hash parameters (`#seed=N,#mode=system,#touch`) share one
   parser so flags coexist instead of clobbering each other. HASH_PARSERS
   maps key→textual-parser and stays semantics-free (band 00 has no game
   knowledge): `seed` becomes a uint, `mode` an uppercased string — what
   they MEAN is decided downstream (boot applies them; state.js defaults
   mode to ARENA). `fast` stays exact-match on the whole hash, verbatim
   from pre-0b. The parse lives here, not in 91:boot, because boot's
   resetWorld() consumes randomness before the boot band runs — a later
   parse would seed the world after the dice were already rolled.     */
const HASH_PARSERS = {
  seed: t => { const n = parseInt(t.slice(5), 10); return Number.isFinite(n) ? n >>> 0 : undefined; },
  mode: t => { const v = t.slice(5).toUpperCase(); return v || undefined; },
};
const HASH_PARAMS = (() => {
  const h = (typeof location === 'object' && location && location.hash || '').replace(/^#/, '');
  const out = Object.create(null);
  /* Tokens are normalized: in `#seed=1,#mode=system` the second '#' is a
     LITERAL character inside the fragment (only the first '#' separates
     it), so every token must shed leading '#' before matching. Measured
     in-browser when the 0b suite caught it.                             */
  for (let t of h.split(',')) {
    t = t.replace(/^#+/, '');
    for (const key in HASH_PARSERS) {
      if (!t.startsWith(key + '=')) continue;
      const v = HASH_PARSERS[key](t);
      if (v !== undefined) out[key] = v;
    }
  }
  return out;
})();
const SEED_PIN = HASH_PARAMS.seed !== undefined ? HASH_PARAMS.seed : null;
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

  /* ---- Gravity (band 22 force pass reads these; ARENA semantics unchanged).
     The classic constant is SI. ARENA default: G = 0 → gravity OFF, and it
     stays off unless this dial is explicitly raised. SYSTEM mode is the
     opposite: on by default through G_SYS. G_eff = G × G_SCALE (DESIGN
     §4.1: ×1e6 so a 1e12 kg primary yields the playable v_circ(1 km) =
     80 m/s of §4.2 — this is a dwarf primary, not a sun).               */
  G: 0,                    // m³/(kg·s²) — ARENA gravity dial: 0 = off
  G_SYS: 6.5e-6,           // SYSTEM default: G_eff = G_SYS × G_SCALE = 6.5,
                           // so μ* = G_eff × M* = 6.5e6 m³/s² exactly
                           // (DESIGN §4.1 rule 1 + §4.2's playability math)
  G_SCALE: 1e6,            // G_eff multiplier (DESIGN §4.1)
  STAR_R: 500,             // m — primary collision radius (boot SYSTEM)
  STAR_M: 1.0e6,           // kg — M* = μ*/G_eff exactly (DESIGN §4.1 rule 1):
                           // 6.5e6 / 6.5 = 1e6 kg. A dwarf-primary mass at a
                           // 500 m softening/collision radius; Phase 3's
                           // format assigns real material structure.
  SHIP_ORBIT_R: 1200,      // m — SYSTEM boot: hull on a circular orbit at R
  SYS_BOOT_ZOOM: 0.3,      // SYSTEM boot zoom: primary + hull in one frame
  G_CUT_F: 2,              // ARENA interaction cutoff = F × min(W,H)/2 (DESIGN §10.1), only when G > 0

  /* ---- Propulsion & Δv (DESIGN §5). SYSTEM-only enforcement — ARENA is
     the arcade field and never spends (the G = 0 pattern). Budget first:
     §5.2 recommends ~1300 m/s, a hair under the hydrazine figure, so the
     gun's Δv (§5.1: the recoil you already feel) is discovered margin.
     ENGINE_VE = Isp·g₀ = 220 s × 9.80665 (the §5.2 table's 2158 m/s, one
     sig-fig honest). SHIP_DRY + TANK_M = 130 + 130 = 260 kg = the hull
     mass exactly: the tank IS half the ship (§5.2). Proper-accel readout
     divides by g₀.                                                       */
  DV_BUDGET: 1300,         // m/s — total Δv wallet (engine + gun, SYSTEM)
  TANK_M: 130,             // kg — hydrazine propellant mass
  SHIP_DRY: 130,           // kg — dry hull; dry + tank = Ship mass (260)
  ENGINE_VE: 2157.46,      // m/s exhaust velocity (Isp 220 s, DESIGN §5.2)
  G0: 9.80665,             // m/s² — standard gravity, the g in every readout
  TIDAL_L: 17,             // m — hull length scale for the tidal readout (§6)

  /* SYSTEM-mode camera (band 05). Render-path only — the sim never reads
     these, so replay hashes are camera-independent by construction.       */
  ZOOM_MIN: 0.05,         // 1/20 — the whole system (Phase 1 scale)
  ZOOM_MAX: 8,            // 8 px per metre at the muzzle
  ZOOM_STEP: 1.15,        // per wheel notch
  EDGE_PX: 28,            // screen edge band that pans (CSS px)
  EDGE_SPEED: 1600,       // px/s at the very edge, screen-space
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
/* Value-returning siblings (moved out of the solver region at the split:
   as a top-level `const` read by fracture's spawn math, they would be a
   cross-module top-level read — the imports.js §3 scan flagged it, and it
   is exactly the TDZ class the band system exists to prevent).           */
const wrapX = v => ((v % W.w) + W.w) % W.w;
const wrapY = v => ((v % W.h) + W.h) % W.h;

/* SEED is a module-private `let`; reseed()/getSeed() are the legal accessors
   for other modules (imported bindings are read-only across files). */
function getSeed() { return SEED; }

export {
  TAU, clamp, lerp, fmt, mag, pick, wrapPI,
  HASH_PARAMS, SEED_PIN, mulberry32, reseed, rnd, rndi, getSeed,
  CFG, W, canvas, ctx, wrapDelta, wrapPoint, wrapPointSoft, wrapX, wrapY,
};
