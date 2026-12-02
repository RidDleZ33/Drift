/* Can you MEASURE this universe, and what does an OPEN system cost?
   Kepler III, Cavendish, Bertrand precession, cascade statistics, collision
   spacing, N-body timing. All at the game's own dt = 1/120. */
const DT = 1 / 120, MU = 6.5e6, RS = 120, R2 = RS * RS;
const GEFF = 6.674e-11 * 1e6, f3 = n => Number(n).toPrecision(3);
const mul = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- 1. Kepler III: recover mu from a timed orbit ---------- */
console.log('=== 1. MEASURE THE STAR   mu = 4 pi^2 a^3 / T^2   (how real missions do it) ===');
function truePeriod(r0) {
  const vc = r0 * Math.sqrt(MU) / Math.pow(r0 * r0 + R2, 0.75);
  let x = r0, y = 0, vx = 0, vy = vc, t = 0, prev = -1;
  for (let i = 0; i < 2e6; i++) {
    const r2 = x * x + y * y, a = MU / Math.pow(r2 + R2, 1.5);
    vx -= x * a * DT; vy -= y * a * DT; x += vx * DT; y += vy * DT; t += DT;
    if (i > 10 && prev < 0 && y >= 0 && x > 0) return t;
    prev = y;
  }
  return NaN;
}
for (const r0 of [250, 400, 1000, 4000]) {
  const T = truePeriod(r0);
  console.log(`  r=${String(r0).padStart(4)} m -> true T = ${T > 300 ? (T / 60).toFixed(1).padStart(5) + ' min' : T.toFixed(2).padStart(7) + ' s'}` +
    `   v_circ = ${(2 * Math.PI * r0 / T).toFixed(0)} m/s`);
}
console.log('  measurement error:  dmu/mu = 3 dr/r + 2 dT/T   (distance dominates 3x)');
for (const [label, dErr, tErr] of [['stopping a watch by eye', 0.02, 0.03], ['HUD ruler + watch', 0.005, 0.005],
['averaged over 5 orbits', 0.002, 0.002], ['Doppler range-rate', 0.001, 0.0002]]) {
  const rnd = mul(9); let s = 0, s2 = 0, n = 600; const T = truePeriod(300);
  for (let k = 0; k < n; k++) {
    const a = 300 * (1 + (rnd() * 2 - 1) * dErr), Tm = T * (1 + (rnd() * 2 - 1) * tErr);
    const m = 4 * Math.PI ** 2 * a ** 3 / Tm ** 2; s += m; s2 += m * m;
  }
  const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean));
  console.log(`  ${label.padEnd(22)} +-${(100*dErr).toFixed(1).padStart(4)}% r, +-${(100*tErr).toFixed(2)}% T:  mu_hat = ${f3(mean)} +- ${f3(sd)}` +
    `   (${(100*sd/MU).toFixed(1)}% precision, ${Math.abs(100*(mean-MU)/MU).toFixed(1)}% bias)`);
}
console.log('  -> fully playable. The lesson is real: you cannot measure distance well, so real');
console.log('     missions measure range-RATE (Doppler) and let the fit do the work.');

/* ---------- 2. Cavendish, no star: measure G from two rocks ---------- */
console.log('\n=== 2. CAVENDISH IN GAME (no star): two rocks, released at rest ===');
const mRock = 4 / 3 * Math.PI * 2600 * 68 ** 3, muRock = GEFF * mRock, muRel = 2 * muRock;
console.log(`  68 m rock mass ${f3(mRock)} kg, mu_rock ${f3(muRock)} m^3/s^2`);
for (const d0 of [260, 400, 1000, 2000]) {
  const plunge = (Math.PI / 2) * Math.sqrt(Math.pow(d0 / 2, 3) / muRel);
  const a0 = muRel / (d0 * d0);
  const rnd = mul(5), noise = 0.003;
  const tm = plunge * (1 + (rnd() * 2 - 1) * noise);
  const muHat = Math.pow(Math.PI / 2, 2) * Math.pow(d0 / 2, 3) / (tm * tm);
  console.log(`  release ${String(d0).padStart(4)} m apart: a=${f3(a0).padStart(8)} m/s^2, contact in ${plunge.toFixed(1).padStart(5)} s` +
    ` -> with +-0.3% timing, mu_rel=${f3(muHat)} vs ${f3(muRel)} (${(100*Math.abs(muHat-muRel)/muRel).toFixed(1)}% off)`);
}
console.log('  the real Cavendish measured 6.7e-11 N at 1e-7 m/s^2 and waited minutes for a');
console.log('  torsion swing. At G x1e6 you get 5.7 m/s^2 and a 3 s plunge: it is a game now.');
console.log('  Goal shape: "measure this asteroid\'s mass with a stopwatch and a ruler."');

/* ---------- 3. Bertrand: force-law exponent as a sandbox slider ---------- */
console.log('\n=== 3. THE FORCE-LAW SLIDER (Bertrand\u2019s theorem) ===');
function advance(eps, r0, ecc, turns) {
  const vc = r0 * Math.sqrt(MU) / Math.pow(r0 * r0 + R2, 0.75);
  let x = r0, y = 0, vx = 0, vy = ecc * vc;
  let last = null, adv = 0, n = 0, prevR = 1e9, falling = true;
  for (let i = 0; i < 4e6; i++) {
    const r2 = x * x + y * y, r = Math.sqrt(r2);
    const a = MU / Math.pow(r2 + R2 * 0.02, 1 + eps / 2);      // F ~ r^-(2+eps)
    vx -= x / r * a * DT; vy -= y / r * a * DT;
    x += vx * DT; y += vy * DT;
    if (r < prevR) falling = true;
    else if (falling) {                                        // periapsis passage
      falling = false;
      const th = Math.atan2(y, x);
      if (last !== null) { let d2 = th - last; while (d2 < -Math.PI) d2 += 2 * Math.PI; while (d2 > Math.PI) d2 -= 2 * Math.PI; adv += d2; n++; }
      last = th;
      if (n >= turns) break;
    }
    prevR = r;
  }
  return { deg: n ? 180 * adv / n / Math.PI : NaN, n };
}
console.log('  apsidal advance per orbit; theory for F ~ r^-(2+eps) is 360*(1/sqrt(1-eps) - 1)');
for (const eps of [0, 0.01, 0.05, -0.05, -1, -3]) {
  const m = advance(eps, 300, 0.72, 8);
  const th = isFinite(eps) && eps < 1 ? 360 * (1 / Math.sqrt(1 - eps) - 1) : NaN;
  const note = eps === 0 ? 'CLOSED ellipses (Kepler)' : eps === -3 ? 'harmonic: ellipse centred on the body, closes every 2 orbits'
    : eps === -1 ? 'F ~ 1/r (log potential): heavy precession' : '';
  console.log(`  F ~ r^-${(2 + eps).toFixed(2)}:  measured ${m.deg.toFixed(2).padStart(8)} deg/orbit   theory ${isFinite(th)?th.toFixed(2).padStart(7):'   n/a'}` +
    `   [${m.n} orbits] ${note}`);
}
console.log('  -> Bertrand: ONLY exponents -1 (1/r^2) and +1 (harmonic) close every orbit. Everything');
console.log('     else rosettes. So "orbit that never repeats" is a real, achievable goal, and the');
console.log('     slider is physics, not decoration (Mercury\u2019s 43 arcsec/century is this same idea).');

/* ---------- 4. how crowded can a disk be? (the real sizing constraint) ---------- */
console.log('\n=== 4. SPACING: why km-scale orbits are mandatory for a DISK ===');
console.log('   collision timescale t_c = 1 / (n sigma v),  sigma = 2R(1 + v_esc^2/v_inf^2)');
for (const [N, R_orb] of [[40, 400], [40, 1500], [40, 4000], [120, 4000], [120, 10000]]) {
  const R = 68, v = 100, foc = 1 + Math.pow(Math.sqrt(2 * muRock / R) / v, 2);
  const sig = 2 * R * foc, n = N / (Math.PI * R_orb * R_orb);
  const tc = 1 / (n * sig * v);
  const T = 2 * Math.PI * Math.pow(R_orb * R_orb + R2, 0.75) / Math.sqrt(MU);
  console.log(`  ${String(N).padStart(3)} rocks at r=${String(R_orb).padStart(5)} m: t_c = ${tc > 300 ? (tc/60).toFixed(1).padStart(6)+' min' : tc.toFixed(0).padStart(6)+' s'}` +
    `   T = ${T > 300 ? (T/60).toFixed(1).padStart(5)+' min' : T.toFixed(0).padStart(6)+' s'}   covering fraction ${(N*Math.PI*R*R/(Math.PI*R_orb*R_orb)).toFixed(2)}`);
}
console.log('  -> 40 rocks on 400 m orbits is OPTICALLY THICK (covering fraction > 1): they are');
console.log('     already touching. A disk that lasts needs kilometres. At mu=6.5e6 those orbits');
console.log('     take 11+ minutes, which is why the answer is TIME WARP, not a bigger mu.');
console.log('     Warp is exactly what real gravity science does, and a fixed-step 120 Hz');
console.log('     integrator supports it for free: run K substeps per frame.');

/* ---------- 5. what 120 Hz actually costs ---------- */
console.log('\n=== 5. COST: brute-force O(n^2) N-body, timed in this container ===');
for (const n of [50, 150, 300, 600, 1200]) {
  const N = n, px = new Float64Array(N), py = new Float64Array(N), vx = new Float64Array(N), vy = new Float64Array(N), m = new Float64Array(N).fill(3.4e9);
  for (let i = 0; i < N; i++) { px[i] = Math.cos(i) * (500 + i * 8); py[i] = Math.sin(i * 1.7) * (500 + i * 8); }
  const ax = new Float64Array(N), ay = new Float64Array(N);
  const steps = Math.max(15, Math.round(150000 / N));
  const t0 = process.hrtime.bigint();
  for (let s = 0; s < steps; s++) {
    ax.fill(0); ay.fill(0);
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const dx = px[j] - px[i], dy = py[j] - py[i], r2 = dx * dx + dy * dy + 1e4;
      const inv = 1 / Math.sqrt(r2), f = GEFF * inv * inv * inv;
      ax[i] += f * dx; ay[i] += f * dy; ax[j] -= f * dx; ay[j] -= f * dy;
    }
    for (let i = 0; i < N; i++) { vx[i] += ax[i] * DT; vy[i] += ay[i] * DT; px[i] += vx[i] * DT; py[i] += vy[i] * DT; }
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / steps;
  console.log(`  n=${String(n).padStart(4)}: ${ms.toFixed(2).padStart(6)} ms/step  |  8.3 ms/frame budget: ` +
    `${ms < 2 ? 'free' : ms < 5 ? 'OK' : ms < 8.3 ? 'tight' : 'needs rails or Barnes-Hut'}` +
    `  |  warp x4 affordable: ${ms * 4 < 8.3 ? 'yes' : 'no'}`);
}
console.log('  float64 coordinates are exact to ~1 mm out to 4e6 m, so a +-20 km open world needs');
console.log('  no coordinate re-basing. You would only need camera-relative maths past ~1e10 m.');

/* ---------- 6. momentum accounting and the ejecta question ---------- */
console.log('\n=== 6. MOMENTUM AUDIT: your fracture() is momentum-neutral by design ===');
const pShot = 3 * 820;
console.log(`  round momentum ${f3(pShot)} kg m/s onto ${f3(mRock)} kg rock -> dv = ${f3(pShot / mRock)} m/s`);
console.log('  game: 18-28 visual chunks at 50-300 m/s carry NO mass, and the 2-3 physics');
console.log('  children are spawned to conserve momentum exactly (the suite asserts it).');
console.log('  so measured beta = 1.00. Real impacts have beta = 3.6 (DART measured 3.6 +- 1.0)');
console.log('  precisely BECAUSE ejecta carry momentum away. Give the ejecta real mass and');
console.log('  beta rises on its own \u2014 that is a discoverable, measurable, real number.');
const mEj = 4 / 3 * Math.PI * 2600 * Math.pow(4, 3) * 24, pEj = mEj * 150;
console.log(`  24 chunks of 4 m at 150 m/s = ${f3(pEj)} kg m/s = ${(pEj/pShot).toFixed(0)}x the round,`);
console.log(`  from ${f3(mEj)} kg (${(100*mEj/mRock).toFixed(0)}% of the rock). Plausible, and it is`);
console.log('  the difference between "the rock moved" and "the rock moved more than the');
console.log('  bullet should allow" \u2014 the discovery that made DART work.');
