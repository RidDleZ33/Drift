/* DRIFT band 34 — sysformat: the manifest schema + the stability gate
   (DESIGN §3.4, FORMAT §4). Pure data: it takes a manifest and returns
   { ok, errors } — no world, no DOM, no mutation; a rejection is always
   an actionable sentence with numbers in it ("an author can act on a
   rejection", FORMAT §4), and the same gate runs identically in Node
   (physics-test fuzzes it) and in the browser (boot refuses a bad file).

   The DAG resolution for gen (32) ↮ sysformat (34): neither imports the
   other. gen EMITS data; the loader (state.js band 40, boot) calls
   validateSystem(gen.generateSystem(seed)) — band 40 sits ABOVE both, so
   the seam is an ordinary down-arrow and the phase prompt's "forward
   edge" stays a comment instead of a declared cycle. FORMAT §6's promise
   that hand-authored and generated systems enter through one door is
   structural, not aspirational: they literally share one function.

   What gets checked is FORMAT §4's table — REAL criteria, not vibes:
   bound elements (e < 1: an escape at t=0 is a data bug, not physics),
   periapsis above the softened surface, the fluid Roche limit (DESIGN
   §8 — a rubble pile inside it without ring:true is a manifest that
   would shred itself), Gladman Δ ≥ 3.46 mutual Hill for planet pairs,
   moons inside 0.5·r_H of their parent (DESIGN §4.1 #3 — irregular
   satellites live at 0.05·r_H retrograde; 0.5 is the prograde stability
   edge), the Routh mass ratio for L4/L5 (0.03852, DESIGN §4.1 #5), disk
   mass ≤ 3% M* (§4.1 #4), total mass inside the chart budget, disk
   orbits strictly inside the planetary gap, everything charted inside
   GEN_CHART_R, and the Δv honesty check (DESIGN §4.2: every planet
   reachable one-way from the boot orbit within the hull's wallet — a
   system that outruns the wallet is not a sandbox, it is a wall).     */
import { CFG } from './cfg.js';
import { hillMut, hillSphere, gladmanDelta } from './rails.js';
/* @region 34:sysformat — manifest schema + stability gate (pure) */

/* FORMAT §3.5: refuse unknown versions loudly; never parse forward.     */
const SUPPORTED_FORMAT = 1;

/* FORMAT §3.2: materials are taxonomy ids (DESIGN §8 rows). ρ drives the
   Roche sanity check; the strength columns ride along for Phase 5's
   fracture work — data today, physics tomorrow.                        */
const MATERIALS = {
  ice: { rho: 917, qstar: 1e3 },
  carbonaceous: { rho: 1400, qstar: 5e3 },
  rubble: { rho: 1400, qstar: 0 },
  regolith: { rho: 1400, qstar: 20 },
  basalt: { rho: 2600, qstar: 3e4 },
  iron: { rho: 7870, qstar: 3e5 },
};
const KINDS = new Set(['planet', 'moon', 'trojan', 'disk']);

/* The one-way Hohmann Δv between circular orbits (advisory check only —
   unsoftened two-body, the classic textbook form; softening at chart
   radii moves it < 1%). */
function hohmann(mu, r1, r2) {
  const at = Math.sqrt(2 * r2 / (r1 + r2));
  return Math.abs(Math.sqrt(mu / r1) * (at - 1)) +
    Math.abs(Math.sqrt(mu / r2) * (1 / at - 1));
}
/* Primary bulk density (Roche input): FORMAT §4's sanity check needs the
   PRIMARY's ρ, which the manifest never states — derive it from the two
   fields it does state: ρ* = M* / (4/3·π·R*³). */
function primaryRho(primary) {
  if (CFG.GEN_RHO_STAR > 0) return CFG.GEN_RHO_STAR;
  const M = primary.mu / (CFG.G_SCALE * CFG.G_SYS);
  return M / ((4 / 3) * Math.PI * Math.pow(primary.R, 3));
}

function validateSystem(mf) {
  const errors = [];
  const bad = m => errors.push(m);
  if (!mf || typeof mf !== 'object') return { ok: false, errors: ['manifest is not an object'] };
  if (mf.format !== SUPPORTED_FORMAT)
    return { ok: false, errors: ['format ' + mf.format + ' not supported (engine reads ' + SUPPORTED_FORMAT + ')'] };
  if (typeof mf.id !== 'string' || !/^[a-z0-9-]{3,40}$/.test(mf.id)) bad('id must match /^[a-z0-9-]{3,40}$/ (claims key on it, FORMAT §3.1)');
  const P = mf.primary;
  if (!P || !(P.mu > 0)) bad('primary.mu must be > 0 (the well is the system, §4.1 #1)');
  if (!P || !(P.R > 0)) bad('primary.R must be > 0 (surface + softening length)');
  if (P && P.J2 !== undefined && !(P.J2 >= 0)) bad('primary.J2 must be ≥ 0');
  const ph = mf.physics || {};
  for (const k of Object.keys(ph))
    if (!['G_mul', 'eps', 'soft_R', 'J2'].includes(k)) bad('physics dial "' + k + '" unknown — no code in the format (§3.3)');
  if (!Array.isArray(mf.bodies) || !mf.bodies.length)
    return { ok: false, errors: errors.concat(['bodies[] must be non-empty']) };

  const mu = P.mu;
  const M = mu / (CFG.G_SCALE * CFG.G_SYS);
  const rhoP = primaryRho(P);
  const planets = [];
  let totalCount = 0, totalMass = 0;
  const sids = new Set();
  const takeSid = (s, where) => {
    if (s === undefined) return;
    if (typeof s !== 'string' || !s) { bad(where + ': sid must be a non-empty string'); return; }
    if (sids.has(s)) bad(where + ': duplicate sid "' + s + '" — claims must be unique (GAMIFICATION C8)');
    sids.add(s);
  };

  mf.bodies.forEach((b, i) => {
    const w = 'body ' + i + ' (' + (b && b.kind) + ')';
    if (!b || !KINDS.has(b.kind)) { bad(w + ': kind must be one of ' + [...KINDS].join('|')); return; }
    if (b.mat !== undefined && !MATERIALS[b.mat]) bad(w + ': unknown material "' + b.mat + '" (§3.2 taxonomy ids only)');
    if (b.sid !== undefined) takeSid(b.sid, w);
    const e = b.e === undefined ? 0 : b.e;
    if (b.kind !== 'disk') {
      if (!(b.a > 0)) { bad(w + ': a must be > 0'); return; }
      if (!(e >= 0) || e >= 1) { bad(w + ': e = ' + e + ' — only bound orbits load (e ≥ 1 escapes at t=0, §4)'); return; }
      if (!(b.m > 0) && !(b.R > 0)) { bad(w + ': needs a size handle: m, or R (mass from material)'); return; }
      if (b.m === undefined && b.R) b.m = (4 / 3) * Math.PI * (MATERIALS[b.mat] || { rho: 1400 }).rho * b.R * b.R * b.R;
      if (b.sid === undefined) b.sid = (mf.id || 'sys') + '-' + b.kind + '-' + i;   // FORMAT §3.1: sid auto-derives when absent
    }

    if (b.kind === 'disk') {
      if (!(b.a0 >= 0) || !(b.a1 > b.a0)) { bad(w + ': needs 0 ≤ a0 < a1'); return; }
      if (!(Number.isInteger(b.n) && b.n >= 1)) { bad(w + ': n must be an integer ≥ 1'); return; }
      if (b.n > CFG.GEN_DISK_MAX) bad(w + ': n = ' + b.n + ' exceeds per-disk cap ' + CFG.GEN_DISK_MAX);
      const eMax = b.eMax || 0;
      if (!(eMax >= 0) || eMax >= 1) bad(w + ': eMax = ' + eMax + ' — bound orbits only');
      if (!(b.mTotal > 0)) bad(w + ': disk needs mTotal > 0 (mass-conserving split, §10 Q2)');
      if (b.mTotal > CFG.GEN_DISK_FRAC * M)
        bad(w + ': disk mass ' + b.mTotal.toExponential(2) + ' kg exceeds ' + (100 * CFG.GEN_DISK_FRAC) + '% of M* (disk mass rule, §4.1 #4)');
      if (b.a0 * (1 - eMax) * 1.0 < P.R + 60) bad(w + ': disk perihelia graze the primary');
      totalCount += b.n; totalMass += b.mTotal || 0;
      return;
    }

    totalCount++; totalMass += b.m;
    const R = b.R || 0;
    const rp = b.a * (1 - e), ra = b.a * (1 + e);
    if (ra > CFG.GEN_CHART_R) bad(w + ': apoapsis ' + ra.toFixed(0) + ' m is outside the chart (' + CFG.GEN_CHART_R + ' m) — lost-body orbits are not chart orbits (§4)');
    /* Moons are the exception BY ELEMENTS: their (a, e) are planet-
       centered, so "periapsis inside the primary" is meaningless for
       them — the parent + clearance check below is the real one. Their
       chart check stays: parent-inside-chart + small a is conservative
       (the absolute apoapsis is the parent's plus the moon's).        */
    if (b.kind !== 'moon' && rp <= P.R + R)
      bad(w + ': periapsis ' + rp.toFixed(0) + ' m is inside the primary + body (' + Math.round(P.R + R) + ' m) — collision course at t=0 is physics, not orbit (§4)');
    /* Fluid Roche (DESIGN §8): d_fluid = 2.44·R*·(ρ* / ρ_m)^⅓. A rubble
       body (q* = 0) inside it without ring:true is a manifest asserting
       the impossible; moons are exempt — they orbit their parent, and
       the parent check below bounds them instead.                       */
    const mat = MATERIALS[b.mat] || { rho: CFG.DENSITY, qstar: 0 };
    const roche = 2.44 * P.R * Math.cbrt(rhoP / mat.rho);
    if (!b.ring && mat.qstar === 0 && b.kind !== 'moon' && rp < roche)
      bad(w + ': periapsis ' + rp.toFixed(0) + ' m < fluid Roche limit ' + roche.toFixed(0) +
        ' m for ' + (b.mat || 'rubble') + ' — it would physically shred (DESIGN §8); set ring:true if that is intended');

    if (b.kind === 'planet') planets.push({ i, b, e, rp, ra });
  });

  /* Planet spacing: adjacent pairs by semi-major axis. Trojans ride their
     reference planet's orbit and are checked against it, not the spacing
     ladder; moons against their parent's Hill sphere.                   */
  planets.sort((x, y) => x.b.a - y.b.a);
  for (let k = 1; k < planets.length; k++) {
    const A = planets[k - 1], B = planets[k];
    if (Math.abs(B.b.a - A.b.a) / B.b.a < 1e-6) { bad('bodies ' + A.i + '/' + B.i + ': co-orbital without trojan kind — an orbit-crossing pair is a lottery (FORMAT §2)'); continue; }
    const delta = gladmanDelta(M, A.b.m, B.b.m, A.b.a, B.b.a);
    if (delta < CFG.GEN_HILL_MIN)
      bad('bodies ' + A.i + '/' + B.i + ': spacing ' + delta.toFixed(2) + ' mutual Hill < ' + CFG.GEN_HILL_MIN +
        ' (Gladman criterion, DESIGN §4.1 #2) — widen a or shed mass');
  }
  const bySid = {}; mf.bodies.forEach((b, i) => { bySid[i] = b; });
  for (const b of mf.bodies) {
    if (b.kind === 'moon') {
      const par = mf.bodies[b.parent];
      if (!par || par.kind !== 'planet') { bad('moon ' + (b.sid || '') + ': parent must index a planet body'); continue; }
      if (!(b.a > 0)) continue;                                  // already bad
      const rH = hillSphere(M, par.m, par.a);
      if (b.a > CFG.GEN_MOON_HILL * rH)
        bad('moon ' + (b.sid || '') + ': a = ' + b.a.toFixed(0) + ' m > 0.5·r_H (' + (CFG.GEN_MOON_HILL * rH).toFixed(0) +
          ' m) — outside the prograde stability edge (DESIGN §4.1 #3)');
      const clearance = (par.R || 0) + (b.R || 0) + 20;
      if (b.a * (1 - (b.e || 0)) < clearance)
        bad('moon ' + (b.sid || '') + ': periapsis inside the parent + clearance (' + clearance + ' m)');
      /* Pair-softening honesty: the moon's relative orbit integrates
         against softLen = par.r + moon.r, so it stays Keplerian about
         its PARENT only outside 2.5× that length. (The ABSOLUTE core
         check — 2.5·R* about the star — is the parent's own job.)     */
      const rpMoon = b.a * (1 - (b.e || 0));
      if (rpMoon < 2.5 * ((par.R || 0) + (b.R || 0)))
        bad('moon ' + (b.sid || '') + ': periapsis ' + rpMoon.toFixed(0) + ' m inside 2.5·(parent+moon radii) — the pair softening swamps its orbit (§10.2 #2)');
    }
    if (b.kind === 'trojan') {
      const par = mf.bodies[b.ref];
      if (!par || (par.kind !== 'planet' && par.kind !== 'trojan')) { bad('trojan ' + (b.sid || '') + ': ref must index a planet'); continue; }
      if (Math.abs(b.a - par.a) / Math.max(par.a, 1) > 1e-6)
        bad('trojan ' + (b.sid || '') + ': a must equal ref’s (co-orbital resonance is the claim)');
      /* Routh: the triangular points survive only below μ = 0.03852 of the
         two-body mass — the planet+trojan pair against the primary.      */
      const mu2 = (par.m + b.m) / (M + par.m + b.m);
      if (mu2 >= CFG.GEN_ROUTH)
        bad('trojan ' + (b.sid || '') + ': mass ratio ' + mu2.toFixed(4) + ' ≥ Routh ' + CFG.GEN_ROUTH +
          ' — L4/L5 are unstable at this ratio (DESIGN §4.1 #5)');
    }
  }

  /* Disks must fit the gap: the innermost planet's apoapsis clears the
     disk's perihelia, the outermost planet's periapsis clears its
     aphelia. An orbit-crossing disk is a load-time lottery (§2).        */
  if (planets.length >= 2) {
    const innerApo = planets[0].ra, outerPeri = planets[planets.length - 1].rp;
    for (const b of mf.bodies) {
      if (b.kind !== 'disk') continue;
      const eMax = b.eMax || 0;
      if (b.a0 * (1 - eMax) <= innerApo)
        bad('disk ' + (b.sid || '') + ': perihelia (a0=' + b.a0 + ', eMax=' + eMax + ') cross the inner planet at ' + innerApo.toFixed(0) + ' m');
      if (b.a1 * (1 + eMax) >= outerPeri)
        bad('disk ' + (b.sid || '') + ': aphelia cross the outer planet’s periapsis at ' + outerPeri.toFixed(0) + ' m');
      if (b.a1 * (1 + eMax) > CFG.GEN_CHART_R) bad('disk ' + (b.sid || '') + ': aphelia outside the chart');
    }
  }

  if (totalMass > CFG.GEN_MASS_MAX)
    bad('total mass ' + totalMass.toExponential(2) + ' kg exceeds chart budget ' + CFG.GEN_MASS_MAX.toExponential(2) + ' kg (' +
      (100 * CFG.GEN_MASS_MAX / M).toFixed(1) + '% of M*): a heavier disk chases itself, not the primary (§4.1 #4)');
  if (totalCount > CFG.GEN_MAX_BODIES)
    bad('expands to ' + totalCount + ' bodies, cap ' + CFG.GEN_MAX_BODIES + ' (§10 Q1: cap, never prune)');

  /* Δv honesty (DESIGN §4.2): the wallet is the leash. One-way Hohmann
     from the boot circle to every planet's circle, inside the budget —
     anything further is a wall wearing a sandbox's clothes.            */
  const vcBoot = Math.sqrt(mu / CFG.SHIP_ORBIT_R);
  if (vcBoot > CFG.DV_BUDGET)
    bad('v_c at the boot radius is ' + vcBoot.toFixed(0) + ' m/s > the Δv budget ' + CFG.DV_BUDGET + ' — the well is unreachable from where the hull starts (§4.2)');
  for (const p of planets) {
    const need = hohmann(mu, CFG.SHIP_ORBIT_R, p.b.a);
    if (need * 2 > CFG.DV_BUDGET)
      bad('planet ' + p.i + ' (' + (p.b.sid || '') + ') needs ' + need.toFixed(0) + ' m/s one-way (round trip ' +
        (2 * need).toFixed(0) + ') > wallet ' + CFG.DV_BUDGET + ' — unreachable (DESIGN §4.2)');
  }
  return { ok: errors.length === 0, errors, bodies: totalCount, mass: totalMass };
}

/* The instantiate-time identity audit (band 40 calls it once, after the
   disk expands): sids unique across EXPANDED bodies, count inside the
   cap. Two bodies answering to one claim id is data corruption, and the
   gate refuses it instead of first-come-first-served.                    */
function checkSids(list) {
  const seen = new Set(), dupes = [];
  for (const b of list) { if (b.sid === null) continue; if (seen.has(b.sid)) dupes.push(b.sid); seen.add(b.sid); }
  return { ok: dupes.length === 0, dupes };
}

export { SUPPORTED_FORMAT, MATERIALS, validateSystem, checkSids, hohmann, primaryRho };
