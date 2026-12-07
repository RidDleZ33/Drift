/* DRIFT band 22 — gravity: a pairwise Newtonian force pass with Plummer
   softening (DESIGN §10.1). It takes the body list as an ARGUMENT — world
   is band 30 and an up-band import would break the DAG — and the only
   modules that import this file are step.js (the pass itself) and main.js
   (the leaf entry, re-exporting the bookkeeping helpers for the harness).
   Every impulse is applied ± to the pair, so linear momentum conservation
   is exact to ~1e-14 relative, and every impulse is central, so total
   angular momentum is exact too — both independent of the integrator
   (measured in dev/physics-test.js §14). */
import { CFG, W, wrapDelta } from './cfg.js';
/* @region 22:gravity — softened N-body force pass + energy/AM bookkeeping */
/* ==========================================================================
   GRAVITY — a force pass, called from step() before the broadphase
   ========================================================================== */
/* The single reader of the dial: ARENA default G = 0 (gravity off; the
   classic field untouched), SYSTEM default G_SYS. G_eff = G × G_SCALE
   (DESIGN §4.1 — ×1e6 makes the dwarf primary playable). ARENA gravity,
   if ever enabled, must use torus distances and carry an interaction
   cutoff < min(W,H)/2 (DESIGN §10.1 rule 3); SYSTEM is an open chart
   (§3.1): raw deltas, no cutoff — the wrap seam is an ARENA fiction.   */
function gravityConfig(mode) {
  if (mode === 'SYSTEM') {
    return { on: CFG.G_SYS > 0, G: CFG.G_SYS * CFG.G_SCALE, wrap: false, cutoff2: Infinity };
  }
  const c = CFG.G_CUT_F * Math.min(W.w, W.h) * 0.5;
  return { on: CFG.G > 0, G: CFG.G * CFG.G_SCALE, wrap: true, cutoff2: c * c };
}

/* Plummer softening length, per pair: the sum of collision radii. The
   field at contact is therefore finite — the solver owns r < r_A + r_B,
   and gravity never divides by a raw r, inside the contact zone or
   anywhere else: a = μ·r / (r² + R*²)^{3/2} (DESIGN §10.1 rule 2).     */
const softLen = (A, B) => A.r + B.r;

/* One pairwise pass. Impulse j = G·m_i·m_j·dt / (r² + R*²)^{3/2} along
   the connecting line, applied +j to A and −j to B. Equal and opposite
   by construction: Σp of the pair cannot move, whatever dt is.          */
function applyGravity(list, dt, G, cutoff2, wrap) {
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const A = list[i];
    for (let j = i + 1; j < n; j++) {
      const B = list[j];
      let dx = B.x - A.x, dy = B.y - A.y;
      if (wrap) { dx = wrapDelta(dx, W.w); dy = wrapDelta(dy, W.h); }
      const d2 = dx * dx + dy * dy;
      if (d2 > cutoff2) continue;
      const R = softLen(A, B);
      /* x^1.5 as x·√x: same kernel to within an ulp, but the hardware
         sqrt replaces a software pow at 180k pairs/step — measured
         15.7 → ~10 ms/step at the 600-body chart (§16 perf). The SYSTEM
         replay hash moves with the ulp (same build compares to itself);
         ARENA never calls this pass (G = 0), so its pinned hashes are
         untouched by construction.                                      */
      const q = d2 + R * R;
      const s = G * A.m * B.m * dt / (q * Math.sqrt(q));
      const jx = dx * s, jy = dy * s;
      A.vx += jx * A.invM; A.vy += jy * A.invM;
      B.vx -= jx * B.invM; B.vy -= jy * B.invM;
    }
  }
}

/* Plummer potential energy of the pair set: U = −G·m_i·m_j / √(r² + R*²).
   The force pass above is exactly −∇U, so KE + U is the quantity with
   bounded drift; the physics suite's energy() imports this instead of
   hand-rolling a 1/r sum (DESIGN §10.2: thresholds 1e-12 gravity-off,
   ~1e-2 gravity-on — semi-implicit Euler drifts, measurably).          */
function potentialEnergy(list, G, cutoff2, wrap) {
  let u = 0;
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const A = list[i];
    for (let j = i + 1; j < n; j++) {
      const B = list[j];
      let dx = B.x - A.x, dy = B.y - A.y;
      if (wrap) { dx = wrapDelta(dx, W.w); dy = wrapDelta(dy, W.h); }
      const d2 = dx * dx + dy * dy;
      if (d2 > cutoff2) continue;
      const R = softLen(A, B);
      u -= G * A.m * B.m / Math.sqrt(d2 + R * R);
    }
  }
  return u;
}

/* Angular momentum about the chart origin: Σ m·(x·vᵧ − y·vₓ). Central
   pairwise impulses net zero torque about ANY origin, so this is a
   machine-precision invariant while every body stays in the chart
   (DESIGN §10.2 #10 — Phase 3's lost-body cull is what breaks it).     */
function angularMomentum(list) {
  let l = 0;
  for (const b of list) l += b.m * (b.x * b.vy - b.y * b.vx);
  return l;
}

/* The acceleration field at a point, from the SAME softened kernel the
   force pass applies: a = Σ μᵢ·Δr / (Δr² + R*²)^{3/2}, the list arriving
   as an argument (same no-band-30-edge discipline as applyGravity). The
   band-44 accelerometer subtracts exactly this from the velocity delta,
   and the equivalence-principle readout is only honest because the field
   it removes is the field the sim actually applies (DESIGN §6: 0.00 g
   coasting at any depth).                                               */
function localField(list, x, y, G, wrap, rTest) {
  let fx = 0, fy = 0;
  for (const b of list) {
    let dx = b.x - x, dy = b.y - y;
    if (wrap) { dx = wrapDelta(dx, W.w); dy = wrapDelta(dy, W.h); }
    const d2 = dx * dx + dy * dy;
    const R = b.r + (rTest || 0);   // the PAIR softening length — identical
                                    // to applyGravity's, or the residual
                                    // accelerometer reads the difference
    const s = G * b.m / Math.pow(d2 + R * R, 1.5);
    fx += dx * s; fy += dy * s;
  }
  return { x: fx, y: fy };
}

/* Circular speed at radius r around a primary of μ = G_eff·m in the
   Plummer field: v² = μ·r² / (r² + R*²)^{3/2}. Production boot
   (state.js spawnSystem) inlines the same formula on purpose; the
   harness asserts against THIS one, so a wrong boot orbit fails the
   suite instead of agreeing with its own bug.                           */
function circSpeed(mu, r, Rsoft) {
  const s = r * r + Rsoft * Rsoft;
  return Math.sqrt(mu * r * r / (s * Math.sqrt(s)));
}

export { gravityConfig, applyGravity, potentialEnergy, angularMomentum, circSpeed, softLen, localField };
