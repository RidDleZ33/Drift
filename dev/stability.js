/* DRIFT — DESIGN §11's money claim: the generated system (primary + two
   planets + the hull — the "4-body system") stays on its boot orbits for
   ONE SIMULATED YEAR under the shipped kernel (band 22 Plummer + band 60
   fixed 120 Hz).

   The observable is the turning-radius ENVELOPE, not Kepler (a, e): the
   shipped two-body problem is Plummer-softened, and (rp, ra) are its
   exact invariants — central field, ε and h conserve; the turning points
   are roots of the same radial equation band 22 integrates. Symplectic
   Euler's energy error is bounded-oscillating, so turning-point drift
   stays bounded forever; that bounded band around the boot envelope is
   what this run measures (truth = extrema of the first 3 planetary
   orbits, ~1500 s of simulation).

   Fixture honesty: planets are the LIVE generated bodies (sids ending
   -planet-N — NOT a re-drawn manifest: generateSystem consumes the
   shared PRNG stream, so a second draw is a different world; boot's own
   draw is the only truth). Disk rocks are excluded per §11 (their
   year-long dynamical evolution is a STATUS open thread — 160 mutually
   perturbed bodies at disk mass do secular work on the osculating
   elements, measured ±25 % over one hour in dev/probe-soak.js).

   Cost: 4-body pass ≈ 0.8 µs/step measured → 3.79e9 steps (1 yr) ≈ 50–60
   min wall. Progress every simulated week; final machine-readable RESULT
   line. Run: node dev/stability.js    Exit 0 = §11 stability claim holds.
*/
const T = require('./stub').install({ hash: '#seed=20261203,#mode=system' });
const { world, game, CFG } = T;
game.state = 'PLAY'; game.sandbox = true;

/* §11's fixture: chart minus the disk — primary + planets + hull. Moon
   and trojans (if this seed drew them) ride planet orbits and would
   multi-body the "4-body" claim; strip to exactly §11's words.          */
const keep = new Set(world.rocks.filter(r => /-planet-\d+$/.test(r.sid || '')).map(r => r.sid));
world.rocks = world.rocks.filter(r => keep.has(r.sid));
const star = world.star;
const planets = world.rocks.slice();
console.log('seed 20261203 · sys ' + JSON.stringify(game.sysName) + ' id ' + game.sysId +
  ' · chart: primary + ' + planets.length + ' planets + hull' +
  (planets.length === 2 ? '  (= §11 fixture)' : '  [fixture needs 2 planets — seed changed?]'));

const G = CFG.G_SYS * CFG.G_SCALE;
const muS = G * star.m;
/* One orbital period at each planet's boot radius (Kepler III estimate —
   a bound only; the soak runs full periods regardless).                  */
const r0 = planets.map(p => Math.hypot(p.x - star.x, p.y - star.y));
const per = r0.map(r => 2 * Math.PI * Math.pow(r * r * r / muS, 0.5) / CFG.DT);

/* truth: extrema over the first 3 periods (planet 0 is the faster).     */
const TRUTH_STEPS = Math.ceil(3 * per[0]);
let truthMin = planets.map(() => Infinity), truthMax = planets.map(() => -Infinity);
let hull0 = Infinity, hull1 = -Infinity;
for (let s = 0; s < TRUTH_STEPS; s++) {
  T.step(CFG.DT);
  for (let i = 0; i < planets.length; i++) {
    const r = Math.hypot(planets[i].x - star.x, planets[i].y - star.y);
    if (r < truthMin[i]) truthMin[i] = r; if (r > truthMax[i]) truthMax[i] = r;
  }
  const sh = Math.hypot(world.ship.x - star.x, world.ship.y - star.y);
  if (sh < hull0) hull0 = sh; if (sh > hull1) hull1 = sh;
}
console.log('boot envelope (3 orbits): ' + planets.map((p, i) =>
  p.sid + ' rp=' + truthMin[i].toFixed(1) + ' ra=' + truthMax[i].toFixed(1)).join(' | ') +
  ' | hull [' + hull0.toFixed(1) + ', ' + hull1.toFixed(1) + ']');

const YEAR = 365 * 24 * 3600, DAY = 86400, DT = CFG.DT;
const nDays = Math.round(YEAR / DAY);
const stepsPerDay = Math.round(DAY / DT);
let worst = 0, worstHull = 0, pDrift = 0, unbound = 0, collisions = 0;
const mom = () => { let px = 0, py = 0;
  for (const b of [star, world.ship, ...planets]) { px += b.m * b.vx; py += b.m * b.vy; }
  return [px, py]; };
const [px0, py0] = mom();
/* momentumClean leaves Σp ≈ 0, so the ratio needs a movement SCALE, not
   the (near-zero) initial total: Σ m·|v| — a fixed reference, not a
   state-dependent one.                                                   */
const pRef = [star, world.ship, ...planets].reduce((s, b) =>
  s + b.m * Math.hypot(b.vx, b.vy), 0);
const t0 = Date.now();
for (let d = 0; d < nDays; d++) {
  let rmin = planets.map(() => Infinity), rmax = planets.map(() => -Infinity);
  let hmin = Infinity, hmax = -Infinity;
  for (let s = 0; s < stepsPerDay; s++) {
    T.step(DT);
    for (let i = 0; i < planets.length; i++) {
      const r = Math.hypot(planets[i].x - star.x, planets[i].y - star.y);
      if (r < rmin[i]) rmin[i] = r; if (r > rmax[i]) rmax[i] = r;
    }
    const sh = Math.hypot(world.ship.x - star.x, world.ship.y - star.y);
    if (sh < hmin) hmin = sh; if (sh > hmax) hmax = sh;
  }
  for (let i = 0; i < planets.length; i++) {
    worst = Math.max(worst, Math.abs(rmin[i] / truthMin[i] - 1), Math.abs(rmax[i] / truthMax[i] - 1));
    /* bound check (§4: e ≥ 1 escapes at t=0 — must stay true for a year) */
    const dx = planets[i].x - star.x, dy = planets[i].y - star.y;
    const vx = planets[i].vx - star.vx, vy = planets[i].vy - star.vy;
    const R = star.r + planets[i].r;
    const uu = -G * star.m / Math.sqrt(dx * dx + dy * dy + R * R);
    if (0.5 * (vx * vx + vy * vy) + uu >= 0) unbound++;
    if (rmax[i] > CFG.GEN_LOST_R) unbound++;   // crossed the lost ring
  }
  collisions += T.contactCount();
  const [px, py] = mom();
  pDrift = Math.max(pDrift, Math.hypot(px - px0, py - py0) / pRef);
  worstHull = Math.max(worstHull, Math.abs(hmin / hull0 - 1), Math.abs(hmax / hull1 - 1));
  if (d % 7 === 0 || d === nDays - 1)
    console.log('day ' + (d + 1) + '/' + nDays + ' | planet envelope worst ' + (100 * worst).toFixed(4) + '%' +
      ' | hull band ' + (100 * worstHull).toFixed(4) + '% | Σp drift ' + pDrift.toExponential(2) +
      ' | ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s wall');
}
const ok = worst < 0.03 && worstHull < 0.03 && unbound === 0 && pDrift < 1e-9;
console.log('RESULT year-soak seed=20261203 planets=' + planets.length +
  ' worstEnvelopeDrift=' + (100 * worst).toFixed(4) + '%' +
  ' hullBand=' + (100 * worstHull).toFixed(4) + '%' +
  ' unboundCrossings=' + unbound + ' momentumDrift=' + pDrift.toExponential(2) + ' ' + (ok ? 'PASS' : 'FAIL'));
process.exit(ok ? 0 : 1);
