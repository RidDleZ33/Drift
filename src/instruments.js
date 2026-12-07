/* DRIFT band 44 — instruments: derived readouts computed FROM physics and
   written back to nothing (ARCH §4 rule 3). Phase 2 lands the DESIGN §6
   cluster that the Δv ledger makes checkable — accelerometer (the
   equivalence principle made visible), local g, orbital energy/escape,
   Δv remaining, tidal stress. Phase 4 wraps these in noise + a logbook;
   until then they are ground truth, which is exactly what makes them
   checkable against the ledger.
   This module imports cfg + gravity ONLY, and is imported by view.js
   alone (main.js re-exports it for the harness — the entry module is
   exempt); dev/imports.js proves both claims every run. */
import { TAU, CFG, fmt } from './cfg.js';
import { gravityConfig, localField } from './gravity.js';
/* @region 44:instruments — derived readouts — physics in, numbers out */
/* ==========================================================================
   INSTRUMENTS — every number here is derived; none is stored game state
   ========================================================================== */
/* Proper acceleration, in g — THE accelerometer (DESIGN §6: the single
   best teaching element). It reads the ship's velocity delta over the
   last step MINUS the gravitational field at the hull: gravity cancels —
   you do not feel free fall — and what remains is the specific
   non-gravitational force. 0.00 g coasting at any depth in the well,
   THRUST/g₀ = 27.0 g the instant you burn. The field subtracted is band
   22's own kernel (localField with the pair softening r_ship + r_i), not
   a re-derivation, so the readout cannot drift from the pass that
   produced the motion. The velocity substrate (pvx/pvy, snapshotted at
   each step's top by band 60) rides on the ship — property writes, no
   foreign let.                                                          */
function properAccel(ship, bodies, mode) {
  const g = gravityConfig(mode);
  const dt = CFG.DT;
  const ax = (ship.vx - ship.pvx) / dt;
  const ay = (ship.vy - ship.pvy) / dt;
  const f = localField(bodies, ship.x, ship.y, g.G, g.wrap, ship.r);
  const rx = ax - f.x, ry = ay - f.y;
  const a = Math.hypot(rx, ry);
  return { a, g: a / CFG.G0 };
}

/* Local gravitational field magnitude — "how hard is space pulling here",
   in m/s² and g (DESIGN §6: 40.6 m/s² at 400 m is a direct danger gauge,
   and the number the accelerometer deliberately does NOT read).         */
function localG(bodies, x, y, mode, rTest) {
  const g = gravityConfig(mode);
  const f = localField(bodies, x, y, g.G, g.wrap, rTest || 0);
  const a = Math.hypot(f.x, f.y);
  return { a, g: a / CFG.G0 };
}

/* Specific orbital energy ε = v²/2 + Σ U with the SAME per-pair Plummer
   softening as the force pass: ε < 0 means BOUND, and v_esc = √(−2U) is
   the speed that zeroes ε from right here — the one number answering
   "can I leave?" (DESIGN §6). SYSTEM is the open chart, so no wrap term;
   in ARENA (G = 0) this trivially reads pure KE / ESCAPING.             */
function orbitState(ship, bodies, mode) {
  const g = gravityConfig(mode);
  let u = 0;
  for (const b of bodies) {
    if (b === ship) continue;
    const dx = b.x - ship.x, dy = b.y - ship.y;
    const R = b.r + ship.r;
    u -= g.G * b.m / Math.sqrt(dx * dx + dy * dy + R * R);
  }
  const eps = 0.5 * (ship.vx * ship.vx + ship.vy * ship.vy) + u;
  return { eps, bound: eps < 0, u, vesc: Math.sqrt(Math.max(0, -2 * u)) };
}

/* Tidal stress across the hull: 2·μ·L/r³ from the dominant source (the
   one with the strongest local pull). DESIGN §6: 1 g differential at
   282 m around the boot primary — this, not hull HP, is the real "don't
   get too close" readout, and it lands exactly where the interesting
   orbits are.                                                           */
function tidal(ship, bodies, mode) {
  const g = gravityConfig(mode);
  let best = 0, bestPull = -1;
  for (const b of bodies) {
    if (b === ship) continue;
    const d = Math.hypot(b.x - ship.x, b.y - ship.y);
    if (d <= 0) continue;
    const pull = g.G * b.m / (d * d);
    if (pull > bestPull) { bestPull = pull; best = 2 * g.G * b.m * CFG.TIDAL_L / (d * d * d); }
  }
  return { a: best, g: best / CFG.G0 };
}

/* The gun is already a rocket (§5.1). Recoil Δv per round, derived from
   the shipped impulse j = u·m·mB/(m+mB): Δv = j/m = u·mB/(m+mB). At the
   full 260 kg hull that is 9.354 m/s — DESIGN's 9.52 was the rounded
   nominal (deviation recorded in STATUS); as the tank drains the same
   round buys more Δv, because the hull is lighter. Booked, not "rounds". */
function roundDv(ship) {
  return CFG.BULLET_SPEED * CFG.BULLET_M / (ship.m + CFG.BULLET_M);
}

/* Osculating elements of every planet-mass body against the primary
   (Phase 3, DESIGN §3.2's rails tier made visible): from the live state,
   ε → a, h → e. This is DERIVED, never stored — the sim integrates free
   bodies and the elements are what the two-body formulas say the state
   currently IS, which is exactly how patched conics works in mission
   design. The pair-softening honesty (R* = R* + r_body, gravity.js
   softLen) keeps the readout true where the Plummer core rules; deep in
   the core e reads a touch noisy, and that is the honest answer. The
   draw band strokes these as ellipses; the HUD prints the nearest few.  */
function elements(bodies, mode, minMass) {
  const g = gravityConfig(mode);
  const star = bodies.find(b => b.kind === 'star');
  if (!star) return [];
  const mu = g.G * star.m;
  const out = [];
  for (const b of bodies) {
    if (b === star || b.m < minMass || b.dead) continue;
    const dx = b.x - star.x, dy = b.y - star.y;
    const vx = b.vx - star.vx, vy = b.vy - star.vy;
    const R = star.r + b.r;
    const r2 = dx * dx + dy * dy + R * R;
    const r = Math.sqrt(r2);
    const eps = 0.5 * (vx * vx + vy * vy) - mu / r;
    if (eps >= 0) continue;                        // unbound: no ellipse to draw
    const a = -mu / (2 * eps);
    const h = dx * vy - dy * vx;
    const e2 = 1 + 2 * eps * h * h / (mu * mu);
    if (!(e2 >= 0)) continue;                      // deep-core noise guard
    const e = Math.sqrt(Math.min(0.999, e2));
    const bSem = a * Math.sqrt(1 - e * e);
    /* Ellipse orientation: e-vector direction = periapsis. Derived from
       the state: ê = ((v×h)/μ − r̂), softened form.                     */
    const v2 = vx * vx + vy * vy;
    const ex = ((vy * h) / mu - dx / r) * 1, ey = (-(vx * h) / mu - dy / r);
    const emag = Math.hypot(ex, ey) || 1e-9;
    const argp = Math.atan2(ey / emag, ex / emag);
    const rp = a * (1 - e);
    out.push({ body: b, a, e, rp, period: TAU * Math.sqrt(a * a * a / mu), argp,
      focus: { x: star.x, y: star.y }, bSem,
      center: { x: star.x - Math.cos(argp) * a * e, y: star.y - Math.sin(argp) * a * e } });
  }
  return out;
}

/* The cluster in one call. Returns raw numbers AND the formatted HUD
   lines, so the draw band paints strings and measures nothing — ARCH §4
   rule 3 kept at module granularity. Phase 4's noise lands INSIDE these
   functions; the HUD cannot tell the difference, which is the point.   */
function readouts(ship, bodies, mode) {
  const acc = properAccel(ship, bodies, mode);
  const lg = localG(bodies, ship.x, ship.y, mode, ship.r);
  const orb = orbitState(ship, bodies, mode);
  const tid = tidal(ship, bodies, mode);
  const rd = roundDv(ship);
  const lines = [
    'ACC   ' + acc.g.toFixed(2).padStart(6) + ' g',
    'g_loc ' + lg.g.toFixed(2).padStart(6) + ' g',
    '\u03b5 ' + fmt(orb.eps).padStart(8) + ' J/kg  ' + (orb.bound ? 'BOUND' : 'ESCAPING'),
    'v_esc ' + (orb.bound ? orb.vesc.toFixed(1).padStart(7) : '    ---') + ' m/s',
    '\u0394v  ' + ship.dvLeft.toFixed(1).padStart(7) + ' / ' + CFG.DV_BUDGET + ' m/s',
    'gun   ' + rd.toFixed(2).padStart(6) + ' m/s  ' + Math.floor(ship.dvLeft / rd) + ' rounds',
    'tidal ' + tid.g.toFixed(2).padStart(6) + ' g',
  ];
  return { acc, lg, orb, tid, round: rd, dvLeft: ship.dvLeft, lines };
}

export { properAccel, localG, orbitState, tidal, roundDv, readouts, elements };
