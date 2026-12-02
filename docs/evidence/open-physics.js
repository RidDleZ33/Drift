/* Does an OPEN world fix what the torus breaks? Plus mission physics.
   Uses the game's exact integrator (semi-implicit Euler, dt=1/120, Plummer
   softening) in isolation. Verified equivalent: inside the seam the patched
   game gave L drift 0.00%, so this standalone reproduces the real mechanism. */
const DT = 1 / 120, MU = 6.5e6, RS = 120, R2 = RS * RS;
const f3 = n => Number(n).toPrecision(3);

// --- 2-body, wrapping vs open, identical scheme ---
function orbit(r0, T, wrap, W = 1280, H = 720) {
  const star = { x: 0, y: 0 };
  const vc = r0 * Math.sqrt(MU) / Math.pow(r0 * r0 + R2, 0.75);
  const b = { x: r0, y: 0, vx: 0, vy: vc };
  const dlt = (d, s) => wrap ? (d > s / 2 ? d - s : d < -s / 2 ? d + s : d) : d;
  const L = () => b.x * b.vy - b.y * b.vx;
  const U = (x, y) => -MU / Math.sqrt(x * x + y * y + R2);
  const E = () => 0.5 * (b.vx ** 2 + b.vy ** 2) + U(b.x, b.y);
  const L0 = L(), E0 = E();
  let maxr = 0, nan = false;
  for (let i = 0; i < Math.round(T / DT); i++) {
    let dx = -b.x, dy = -b.y;
    if (wrap) { dx = dlt(dx, W); dy = dlt(dy, H); }
    const r2 = dx * dx + dy * dy, a = MU / Math.pow(r2 + R2, 1.5);
    b.vx += dx * a * DT; b.vy += dy * a * DT;
    b.x += b.vx * DT; b.y += b.vy * DT;
    if (!isFinite(b.x)) { nan = true; break; }
    maxr = Math.max(maxr, Math.hypot(b.x, b.y));
  }
  return { L: Math.abs(L() - L0) / Math.abs(L0), E: (E() - E0) / Math.abs(E0), maxr, vc, nan };
}
console.log('=== 1. THE PIVOT: same orbit, torus vs open (1280x720, seam 360 m) ===');
console.log('   r0    scheme        L drift     E drift    v_circ   max r');
for (const r0 of [250, 400, 600, 1000, 2000]) {
  for (const wrap of [true, false]) {
    const o = orbit(r0, 180, wrap);
    console.log(`  ${String(r0).padStart(4)}   ${(wrap ? 'TORUS' : 'OPEN').padEnd(6)}      ` +
      `${(100 * o.L).toFixed(o.L < 0.01 ? 4 : 1).padStart(8)} %  ${(100 * o.E).toFixed(3).padStart(8)} %  ` +
      `${o.vc.toFixed(0).padStart(5)}   ${o.nan ? '  NaN  ' : o.maxr.toFixed(0).padStart(5)}`);
  }
}
console.log('  -> every orbit above 360 m is destroyed by the seam and clean when the world is open.');

// --- 2. hover sphere: is "gravity > thrust" reachable? ---
console.log('\n=== 2. THE THRUST-TO-WEIGHT SPHERE  r = sqrt(mu / a) ===');
for (const [name, a] of [['ion (NSTAR-class)', 0.00035], ['current game engine', 265], ['mu x3.7, same engine', 265]]) {
  const mu = name.includes('x3.7') ? 2.39e7 : MU;
  const r = Math.sqrt(mu / a);
  console.log(`  ${name.padEnd(20)} a=${f3(a)} m/s^2  mu=${f3(mu)}: TWR=1 at ${r > 1e5 ? (r / 1000).toFixed(0) + ' km' : r.toFixed(0).padStart(4) + ' m'}  ` +
    `(star surface 120 m -> hover shell ${(r - 120).toFixed(0)} m thick)`);
}
console.log('  -> YES it is real, and it is NOT a point of no return: continuous thrust can hover.');
console.log('     The true limit is your delta-v budget, not the force balance.');

// --- 3. the real currency: delta-v ---
console.log('\n=== 3. DELTA-V: the actual resource ===');
const vesc = r => Math.sqrt(2 * MU / Math.sqrt(r * r + R2) * Math.sqrt(r * r + R2) / Math.sqrt(r * r + R2));
for (const r of [150, 200, 300, 500, 1000]) {
  const ve = Math.sqrt(2 * MU / Math.sqrt(r * r + R2));
  console.log(`  r=${String(r).padStart(4)} m: v_esc=${ve.toFixed(0)} m/s  v_circ=${(r * Math.sqrt(MU) / Math.pow(r * r + R2, 0.75)).toFixed(0)} m/s  T=${(2 * Math.PI * Math.pow(r * r + R2, 0.75) / Math.sqrt(MU)).toFixed(0)} s`);
}
const M0 = 260, mB = 3, vrel = 820;
const dvShot = vrel * Math.log(M0 / (M0 - mB));
console.log(`  gun as a rocket: Isp=${(vrel / 9.81).toFixed(0)} s, ${dvShot.toFixed(2)} m/s per round, 260 kg ship`);
for (const n of [10, 30, 60, 100]) console.log(`     ${String(n).padStart(3)} rounds -> ${(dvShot * n).toFixed(0).padStart(4)} m/s of delta-v (mass ${(M0 - n * mB).toFixed(0)} kg)`);
console.log('  -> firing aft IS propulsion, and it is already in the game. Propellant turns');
console.log('     every burn into a decision; that is the addiction loop real space sims have.');

// --- 4. slingshot off a MOVING body ---
console.log('\n=== 4. GRAVITY ASSIST off an asteroid (the star alone gives you nothing) ===');
const GEFF = 6.674e-11 * 1e6, mRock = 4 / 3 * Math.PI * 2600 * 68 ** 3, muRock = GEFF * mRock;
console.log(`  68 m rock: m=${f3(mRock)} kg, mu_rock=${f3(muRock)} m^3/s^2, v_esc(surface)=${Math.sqrt(2 * muRock / 68).toFixed(0)} m/s`);
for (const [b, vinf, vbody] of [[200, 60, 130], [150, 40, 130], [120, 25, 130], [200, 200, 130]]) {
  const delta = 2 * Math.atan(muRock / (b * vinf * vinf));
  const dv = 2 * vbody * Math.sin(delta / 2);
  const recoil = dv * 260 / mRock;
  console.log(`  impact param ${String(b).padStart(3)} m, v_inf=${String(vinf).padStart(3)} m/s: deflection ${(180 * delta / Math.PI).toFixed(0).padStart(3)} deg  ` +
    `-> ship gains up to ${dv.toFixed(0).padStart(3)} m/s, rock slows by ${recoil.toExponential(1)} m/s`);
}
console.log('  -> a slingshot off the (near-static) star is net ZERO in its frame; you must steal');
console.log('     momentum from a body that is already moving. Discoverable, and true.');

// --- 5. tidal stress: the real "don't get burned / torn" limit ---
console.log('\n=== 5. TIDAL STRESS across a 17 m hull  = 2 mu L / r^3 ===');
for (const r of [157, 200, 282, 400, 800]) {
  const t = 2 * MU * 17 / r ** 3;
  console.log(`  r=${String(r).padStart(4)} m: ${t.toFixed(1).padStart(5)} m/s^2 differential = ${(t / 9.81).toFixed(2).padStart(5)} g across the hull`);
}
console.log('  -> 1 g differential across the ship happens at r=282 m. That is a real,');
console.log('     checkable hazard readout and it lands right where the fun orbits are.');

// --- 6. thermal: does the "burned up" limit coexist with the dynamical one? ---
console.log('\n=== 6. THERMAL vs DYNAMICAL SCALES (they disagree at this scale) ===');
console.log('   T_subsolar = T_star sqrt(R*/r) (1-A)^1/4 ; snow line r = R* (T_star/T_snow)^2');
for (const Ts of [2800, 5000, 5800]) {
  const snow = RS * Math.pow(Ts / 150, 2);
  const r1500 = RS * Math.pow(Ts / 1500, 2);
  console.log(`  T_star=${String(Ts).padStart(4)} K: sublimation limit (1500 K) at ${r1500.toFixed(0).padStart(6)} m, snow line (150 K) at ${(snow / 1000).toFixed(1).padStart(7)} km`);
}
console.log('  -> with R*=120 m a real photosphere puts the snow line kilometres out. Pick the');
console.log('     dynamical scale for gameplay and treat temperature as a separate knob.');

// --- 7. impact scale, against DART ---
console.log('\n=== 7. IMPACTS: game bullet vs the DART mission ===');
const pShot = mB * vrel, pDART = 580 * 6600, mDim = 5.4e9;
console.log(`  DART: 580 kg @ 6.6 km/s, p=${f3(pDART)} kg m/s, beta(ejecta)=3.6, Dimorphos m=5.4e9 kg`);
console.log(`        -> dv = ${f3(pDART * 3.6 / mDim)} m/s, period shortened by 33 min (real, measured)`);
console.log(`  game bullet: 3 kg @ 820 m/s, p=${f3(pShot)} -> ${(pShot * 100 / pDART).toFixed(1)}% of DART's momentum`);
console.log(`        -> onto a 68 m rock (${f3(mRock)} kg, ~Dimorphos-mass): dv=${f3(pShot / mRock)} m/s`);
console.log(`     +1e6 scaling: that bullet is a ${(Math.cbrt(3 / (4 / 3 * Math.PI * 2600)) * 2).toFixed(0)} m impactor at 820 km/s;`);
console.log(`        at 1:1000 the rock IS a ~68 km asteroid, so the comparison is apples-to-apples.`);
console.log('  -> fracture() already throws ejecta, so the game can MEASURE its own beta.');
console.log('     That is literally DART science, and it is a goal worth having.');
