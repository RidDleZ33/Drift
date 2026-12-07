/* DRIFT band 24 — rails: predictive orbital math. DESIGN §3.2's top tier
   ("analytic elements, advanced exactly, O(1)") ships here as PREDICTION,
   never authority: the per-step truth stays the band-22 pass + solver
   (ARCH §4 rule 3). Two kinds of tool live here:

     · Element math — Hill radii, Gladman spacing, Kepler III, Kepler's
       equation — shared by gen (32) and sysformat (34) so the generator
       and the gate read ONE implementation of each criterion (FORMAT §2's
       derivation table as code).
     · placeTurn — the exact turning-point state (position+velocity) of
       the SAME Plummer two-body band 22 integrates. The instator seeds
       every generated orbit through it, so initial conditions agree with
       the shipped kernel instead of an unsoftened textbook ellipse:
       at r_p and r_a both turning points of −μ/√(r²+R*²) share E, and
         h² = 2μ·r_p²·r_a² / (s_p·s_a·(s_p+s_a)),  s = √(r²+R*²),
       which collapses to gravity.circSpeed exactly when r_p = r_a.
     · predictArc — DESIGN §6.1's stated method: clone the state and run
       the SAME softened field forward; the arc agrees with the sim by
       construction and stays honest under sandbox dials, J2, and warp.

   Imports cfg + gravity only — the pass it predicts is band 22, down the
   graph; world (30) never gets a backward edge because body lists arrive
   as arguments (same discipline as gravity.js itself).                       */
import { TAU, CFG } from './cfg.js';
import { localField } from './gravity.js';
/* @region 24:rails — element math + Plummer-exact turn states + prediction */

/* -------------------------------------------------- FORMAT §2 derivation set
   One formula each; gen, the validator, and the soak tests all import
   these, so a criterion can never mean two things in two places.          */
function period(mu, a) {                                            // Kepler III
  return TAU * Math.sqrt(a * a * a / mu);
}
function hillMut(M, m1, m2, a1, a2) {
  return 0.5 * (a1 + a2) * Math.cbrt((m1 + m2) / (3 * M));
}
function gladmanDelta(M, m1, m2, a1, a2) {
  return (a2 - a1) / hillMut(M, m1, m2, a1, a2);
}
function hillSphere(M, m, a) {
  return a * Math.cbrt(m / (3 * M));
}

/* The exact turning-point state of the Plummer two-body, prograde (CCW),
   placed at periapsis r_p with argument `arg`. See the header for the
   derivation; r_p = r_a reproduces circSpeed(r, R) to the last bit.        */
function placeTurn(mu, rp, ra, Rsoft, arg) {
  const sp = Math.sqrt(rp * rp + Rsoft * Rsoft);
  const sa = Math.sqrt(ra * ra + Rsoft * Rsoft);
  const h2 = 2 * mu * rp * rp * ra * ra / (sp * sa * (sp + sa));
  const h = Math.sqrt(h2);
  const v = h / rp;                                   // pure tangential at periapsis
  const c = Math.cos(arg), s = Math.sin(arg);
  return { x: rp * c, y: rp * s, vx: -s * v, vy: c * v, h };
}

/* Kepler's equation, Newton's 4 iterations (plenty at every e the format
   admits — FORMAT §4 rejects e ≥ 1 at import). Advisory layer: HUD period
   readouts and the authoring tools; PREDICTION never needs it (§6.1).     */
function keplerSolve(M, e) {
  let E = e < 0.8 ? M : Math.PI;                      // starting guess
  for (let i = 0; i < 4; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  return E;
}
/* Unsoftened two-body state from (a, e, mean anomaly, arg): the textbook
   conic, used for the advisory overlay and the §10.2-#2 closed-form check. */
function keplerState(mu, a, e, M, arg) {
  const E = keplerSolve(M, e);
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const n = Math.sqrt(mu / (a * a * a));
  const denom = 1 - e * Math.cos(E);
  const vxp = -a * n * Math.sin(E) / denom, vyp = a * n * Math.sqrt(1 - e * e) * Math.cos(E) / denom;
  const c = Math.cos(arg), s = Math.sin(arg);
  return { x: xp * c - yp * s, y: xp * s + yp * c, vx: vxp * c - vyp * s, vy: vxp * s + vyp * c };
}

/* DESIGN §6.1: a short-horizon prediction arc by forward integration with
   the shipped kernel. The clone gets its own semi-implicit Euler loop —
   the same order step() uses (field into velocity, then position from the
   NEW velocity) — against the sources' softened localField, so the arc
   drifts from the sim only by what N-body chaos adds over the horizon.
   Returns a flat [x0,y0,x1,y1,…] polyline; the draw band strokes it.     */
function predictArc(b, sources, G, seconds, dt) {
  const n = Math.max(2, Math.round(seconds / dt)) + 1;
  const pts = new Float64Array(n * 2);
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  pts[0] = x; pts[1] = y;
  const step = dt || 0.05;
  for (let i = 1; i < n; i++) {
    const f = localField(sources, x, y, G, false, b.r);
    vx += f.x * step; vy += f.y * step;               // velocity first…
    x += vx * step; y += vy * step;                   // …then position from it
    pts[i * 2] = x; pts[i * 2 + 1] = y;
  }
  return pts;
}

/* Warp policy and the chart cull are NOT here — they are band 26
   (warp.js): the substep dial and the boundary seam know about world and
   game, the element math here knows about nobody.                         */
export { period, hillMut, gladmanDelta, hillSphere, placeTurn, keplerSolve,
  keplerState, predictArc };
