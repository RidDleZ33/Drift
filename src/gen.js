/* DRIFT band 32 — gen: the seeded generator. It spends the run seed on a
   SYSTEM by EMITTING a FORMAT manifest (docs/DRIFT-SYSTEM-FORMAT.md §6 —
   the generator is a PRODUCER of the format, never its definition), so a
   generated system is "just another manifest": hand-authored systems and
   generated ones enter through one door (sysformat.validateSystem, band
   34), and the seed stays the save file (DESIGN §4.3).

   The DAG question the phase prompt raised ("gen 32 may not import
   sysformat 34 acyclically") dissolves instead of being declared: gen
   imports cfg + rails — both down-band — and returns DATA. The CALLER
   (state.js band 40, boot) wires gen → validate → instantiate; band 40
   sits above both, so the seam is an ordinary down-arrow and FORMAT §7's
   "forward edge" stays a comment. The producer never knows the gate
   exists — which is exactly what a data format is for.

   Determinism contract (GAMIFICATION C8): every emitted body carries a
   placement index, and sid '<id>-<kind>-<n>' derives from manifest id +
   index ONLY — invariant across peers, replays, and draw-order refactors
   of neighbours. Runtime spawns (fragments, bullets) carry sid = null:
   not catalog members. All randomness flows through the band-00
   mulberry32 — zero Math.random here (imports.js §8 counts it). The
   DRAW comes from the shared PRNG stream at the caller's stream position;
   `seed` labels the manifest and derives sids.

   Layout: DESIGN §4.1's real criteria, enforced BY CONSTRUCTION and
   independently re-checked by the gate (the gate reading the same dials
   as the producer is the design, not an accident): Gladman Δ ≥ 3.46
   mutual Hill — gen redraws until 3.9 and its fallback placement clears
   3.47 at the worst drawn mass (measured in the §16 fuzz); a moon at
   0.25–0.45 r_H of the OUTER planet (regular satellites live inside 0.5,
   §4.1 #3 — the outer planet's Hill sphere is the only one with a clean
   Kepler window outside the softening core); a disk of 1–3% M* fitted
   into the planetary gap with its eccentricity budget DERIVED so no
   perihelion enters the inner planet's band and no aphelion reaches the
   outer's periapsis — Kirkwood-style shearing streams stay, load-time
   orbit crossing does not; and an L4/L5 pair at the outer planet's
   placement angle ± 60° (a "trojan" at a random longitude is a
   co-orbital close-encounter machine, not a trojan — the phase is what
   makes it librate).

   Mass scale (deviation, recorded in STATUS): masses DECOUPLE from
   radii. The §8 literal densities put 2e9 kg rocks around the shipped
   1e6 kg dial primary, and they would chase EACH OTHER, not it (Phase-1
   fact); DESIGN §4.1's worked example (planet ~ 0.3% M*, r_H ~ 10× own
   radius) is the scale model. Radii stay geometric — the solver's
   silhouettes, sized so golden-angle phase spacing cannot overlap — and
   m is the gravitational handle the Cavendish goal measures. Disk
   bodies land at 40–2000 kg with 10–26 m radii: a shearing stream of
   tracers you can still shoot.                                      */
import { TAU, CFG, rnd, rndi, pick } from './cfg.js';
import { hillMut, hillSphere, gladmanDelta } from './rails.js';
/* @region 32:gen — seeded procedural system — emits a FORMAT manifest */

/* FORMAT §3.5: one integer schema version; the gate accepts exactly this
   number and prints the other one when it doesn't.                       */
const GEN_FORMAT = 1;

/* Catalog-flavour names (DESIGN §4.2: provisional-designation flavour —
   "2026 KP47", not "Bob"; naming rights are Phase 8, GAMIFICATION).    */
const GEN_GRU = ['DR', 'CF', 'KP', 'TH', 'VB', 'HT', 'LP'];

function genPrimary() {
  return { mu: CFG.G_SYS * CFG.G_SCALE * CFG.STAR_M, R: CFG.STAR_R, J2: 0 };
}
function genPhysics() {
  return { G_mul: CFG.G_SCALE, eps: 0, soft_R: CFG.STAR_R };   // §9 dials, data only
}

/* The manifest for the CURRENT seed-stream position. Boot (state.js)
   calls it exactly once per world build at a deterministic stream
   position; physics-test §16 reseeds and calls it to fuzz the gate.     */
function generateSystem(seed) {
  const P = CFG.GEN_P;
  const M = CFG.STAR_M;
  const id = 'g' + (seed >>> 0).toString(36);
  const name = '2026 ' + pick(GEN_GRU) + (10 + rndi(0, 89));

  /* Inner planet: near-circular. Its worst-case pull on the hull's
     SHIP_ORBIT_R boot circle measured ≤ ±11 m of r-band across the seed
     space — inside the browser §12's ±25 m, with no per-seed luck.      */
  const a1 = rnd(P.a1min, P.a1max);
  const e1 = rnd(0.005, P.e1max);
  const m1 = rnd(P.m1min, P.m1max);

  /* Outer planet: redraw until Gladman clears 3.9; the analytic fallback
     places at 4.2 mutual Hill with the DRAWN m1, which clears 3.47 even
     at the worst (m1 = max) — the fallback is deterministic and gated.  */
  const a2 = 0;
  let b2 = 0, e2 = 0, m2 = 0;
  for (let tries = 0; tries < 32; tries++) {
    const c2 = rnd(P.a2min, P.a2max), f2 = rnd(0.005, P.e2max), q2 = rnd(P.m2min, P.m2max);
    if (gladmanDelta(M, m1, q2, a1, c2) >= 3.9) { b2 = c2; e2 = f2; m2 = q2; break; }
  }
  if (!b2) {
    m2 = P.m2min;
    const K = 2.1 * Math.cbrt((m1 + m2) / (3 * M));       // 4.2 · ½ · cbrt(…)
    b2 = a1 * (1 + K) / (1 - K);                          // exact 4.2-Hill placement
    e2 = 0.02;
  }
  const a2v = b2;

  /* The disk fits the gap the planets left; its e-budget derives from
     the gap: every perihelion clears the inner planet's apoapsis by 3%,
     every aphelion the outer's periapsis by 3%. Degenerate gap ⇒ a
     round stream with eMax 0.02.                                        */
  const p1a = a1 * (1 + e1);
  const p2p = a2v * (1 - e2);
  const dA0 = p1a + P.dGap;
  const dA1 = Math.max(dA0 + 300, p2p * P.dEdge);
  let dEMax = Math.min(0.25, Math.max(0.02, Math.min(
    1 - p1a * P.dPeri / dA0,
    p2p * P.dApo / dA1 - 1)));
  if (dEMax <= 0.02) dEMax = 0.02;
  if (dA1 * (1 + dEMax) >= p2p) dEMax = 0.02;             // last-resort roundness
  const dN = Math.max(P.dMin, Math.min(CFG.GEN_DISK_MAX, Math.floor((dA1 - dA0) / P.dStep)));
  const dFrac = rnd(0.010, CFG.GEN_DISK_FRAC);            // disk ≤ 3% M*, §4.1 #4
  const dM = +(M * dFrac).toFixed(1);

  /* A moon rides the OUTER planet when its Hill sphere can host one with
     clearance (0.25·r_H·(1−e) ≥ R₂ + R_moon + 20 needs r_H ≥ moonRH2Min;
     at these dials it always can — the 0.65 is taste, not physics).     */
  const rH2 = hillSphere(M, m2, a2v);
  const moon = rnd() < 0.65 && rH2 >= P.moonRH2Min;

  /* Trojan pair at the outer planet's longitude ± 60° (§4.1 #5):
     circular, same a — mean motions match and the offset librates
     (tadpole, amplitude ~2·e₂). Routh's 0.03852 gates the PAIR against
     the primary; gen demands 0.023 for libration margin, and skips a
     trojan whose draw would violate it.                                 */
  const troj = [];
  for (const at of ['L4', 'L5']) {
    const tm = M * rnd(P.trFmin, P.trFmax);
    if ((m2 + tm) / (M + m2 + tm) < 0.023) troj.push({ at, m: +tm.toFixed(1) });
  }

  /* Bodies are ELEMENTS (a, e, arg) — FORMAT §2: elements are the
     load-bearing representation, so an e ≥ 1 "orbit" is a rejection at
     import, not a surprise forty simulated years in. The instator places
     each at PERIAPSIS through rails.placeTurn — the exact turning point
     of the SAME softened two-body band 22 integrates (per-pair R* =
     R* + r_body), so the initial state agrees with the shipped kernel
     bit for bit, and the sim's own integrator is the authority from
     step one.                                                          */
  const bodies = [];
  let n = 0;
  const place = (kind, a, e, m, R, mat, extra) => {
    const rec = { kind, a: +a.toFixed(1), e: +e.toFixed(4), m, R, mat,
      arg: +(extra && extra.arg !== undefined ? extra.arg : rnd(TAU)).toFixed(4),
      inc: +rnd(-P.incMax, P.incMax).toFixed(3),
      sid: id + '-' + kind + '-' + (n++) };
    if (extra) for (const k in extra) if (k !== 'arg') rec[k] = extra[k];
    bodies.push(rec);
    return rec;
  };

  place('planet', a1, e1, m1, rnd(42, 58), 'carbonaceous');
  const outer = place('planet', a2v, e2, m2, rnd(48, 72), 'carbonaceous');
  if (moon) {
    place('moon', rH2 * rnd(P.moonAmin, P.moonAmax), rnd(0.005, P.eMoonMax),
      +(m2 * rnd(P.moonFmin, P.moonFmax)).toFixed(1), rnd(9, 14), 'regolith', { parent: 1 });
  }
  for (const t of troj) {
    place('trojan', a2v, 0, t.m, rnd(10, 18), 'carbonaceous',
      { ref: 1, at: t.at, arg: outer.arg + (t.at === 'L4' ? Math.PI / 3 : -Math.PI / 3) });
  }
  bodies.push({ kind: 'disk', a0: +dA0.toFixed(1), a1: +dA1.toFixed(1), n: dN,
    eMax: +dEMax.toFixed(3), incMax: P.incMax, mat: 'rubble', mTotal: dM,
    rMin: P.dRmin, rMax: P.dRmax, sid: id + '-disk-0' });

  return {
    format: GEN_FORMAT, id, name, seed: seed >>> 0,
    primary: genPrimary(), physics: genPhysics(), bodies,
    /* meta is advisory (HUD/menu strings, soak filters); the gate never
       reads it — everything checkable re-derives from the elements.     */
    meta: { mu: CFG.G_SYS * CFG.G_SCALE * M, starM: M,
      gladman: +gladmanDelta(M, m1, m2, a1, a2v).toFixed(2),
      diskFrac: +dFrac.toFixed(4), rH2: Math.round(rH2), bodies: n + dN },
  };
}

export { generateSystem, GEN_FORMAT, GEN_GRU };
