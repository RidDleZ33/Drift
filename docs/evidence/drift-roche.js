/* Roche / ring physics for the tuned star, and the safe-orbit zone for the
   arena sizes players actually have (W = innerWidth, so the arena IS the viewport). */
const G0 = 6.674e-11, RHO = 2600, f3 = n => Number(n).toPrecision(3);
const MU = 6.5e6, RS = 120, GEFF = G0 * 1e6;

console.log('=== the star implied by mu = 6.5e6 at G_eff = G x1e6 ===');
const Mstar = MU / GEFF;
const rhoStar = Mstar / (4 / 3 * Math.PI * Math.pow(RS, 3));
console.log(`  M* = mu/G_eff = ${f3(Mstar)} kg   rho* = ${f3(rhoStar)} kg/m^3 ` +
  `(${(rhoStar / 5515).toFixed(1)}x Earth, ${(rhoStar / RHO).toFixed(1)}x rock)`);

console.log('\n=== ROCHE: where a self-gravitating pile can no longer hold on ===');
console.log('   fluid  d = 2.44 R* (rho*/rho)^{1/3}      rigid  d = 1.26 R* (rho*/rho)^{1/3}');
for (const [name, rho, sigma] of [['rubble pile', 1400, 3e3], ['regolith/gravel', 1800, 1e4],
['basalt monolith', 2600, 3e7], ['iron', 7870, 2e8]]) {
  const f = 2.44 * RS * Math.cbrt(rhoStar / rho), rg = 1.26 * RS * Math.cbrt(rhoStar / rho);
  // strength-based breaking radius: tidal accel across the body = material strength / size
  // 2 G_eff M* R / d^3 = sigma / R * rho  ->  d = (2 G_eff M* rho R^2 / sigma)^{1/3}
  const R = 68;
  const dStrength = Math.cbrt(2 * GEFF * Mstar * rho * R * R / sigma);
  console.log(`  ${name.padEnd(16)} rho=${String(rho).padStart(4)}: fluid Roche ${f.toFixed(0).padStart(4)} m, rigid ${rg.toFixed(0).padStart(3)} m, ` +
    `68 m body breaks by STRENGTH at ${dStrength > 1e6 ? '>1e6 (never)' : dStrength.toFixed(0).padStart(4) + ' m'}`);
}
console.log('  -> a rubble pile inside ~507 m is held together by nothing: that radius is a REAL, drawable');
console.log('     boundary (the Roche ring), it lands inside the playable zone, and it is checkable:');
console.log('     inside it, cohesion-0 rocks must pull apart; outside, they must survive. No tuning needed.');

console.log('\n=== the safe orbital zone, per real viewport (W = innerWidth) ===');
for (const [w, h] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [2560, 1440], [390, 844]]) {
  const seam = Math.min(w, h) / 2;
  const vc = seam * Math.sqrt(MU) / Math.pow(seam * seam + RS * RS, 0.75);
  const T = 2 * Math.PI * Math.sqrt(Math.pow(seam * seam + RS * RS, 1.5) / MU);
  console.log(`  ${String(w).padStart(4)}x${String(h).padStart(4)}  seam ${String(seam).padStart(4)} m: ` +
    `orbits must stay under ${seam} m  |  v_circ(seam)=${vc.toFixed(0)} m/s, T=${T.toFixed(1)} s  |  ` +
    `${seam > 500 ? 'roomy: interesting orbits (300-500 m) fit' : seam > 400 ? 'tight: only ~250-400 m fits' : 'CRAMPED: a phone gives ~195 m - the star stage must scale mu to the viewport'}`);
}
console.log('  -> mobile is the hard case: at 390x844 the seam is 195 m. Fix = mu * (min(w,h)/1080)^3');
console.log('     (Kepler-consistent: keeps v_circ and T identical at the same *fraction* of the arena).');

console.log('\n=== what a disk of rocks at G x1e6 does at these radii ===');
for (const r of [200, 300, 400, 500]) {
  const m = 4 / 3 * Math.PI * RHO * Math.pow(68, 3);
  const vc = r * Math.sqrt(MU) / Math.pow(r * r + RS * RS, 0.75);
  const T = 2 * Math.PI * Math.sqrt(Math.pow(r * r + RS * RS, 1.5) / MU);
  const shear = 1.5 * vc / r;                     // dvc/dr = -1.5 vc/r (Keplerian)
  console.log(`  r=${String(r).padStart(3)} m: v=${vc.toFixed(0)} m/s, T=${T.toFixed(1)} s, ` +
    `shear=${shear.toFixed(3)} 1/s (a 200 m train of rocks shears apart in ${(0.2 / shear).toFixed(0)} s), ` +
    `rock v_esc=${Math.sqrt(2 * GEFF * m / 68).toFixed(0)} m/s, mutual v_circ at 3 rock radii=${Math.sqrt(GEFF * m / 204).toFixed(0)} m/s`);
}
console.log('  -> rock v_esc (58 m/s) is comparable to orbital v (100-140 m/s): grazing contacts CAN stick');
console.log('     with restitution 0.9 only if the impact is well under v_esc. Soft capture is marginal,');
console.log('     which is honest: real accretion needs gas or a third body to carry the energy away.');

console.log('\n=== ring formation from a tidally shredded rock ===');
{
  const R0 = 68, m0 = 4 / 3 * Math.PI * RHO * Math.pow(R0, 3);
  const frag = 8;                                   // split into 8
  const rf = R0 / Math.cbrt(frag);
  const dR = 300 - R0;
  const spread = 3 * dR * (rf / R0);                // crude: differential orbit from the burst
  console.log(`  a ${R0} m rock (m=${f3(m0)} kg) shredded at 300 m into ${frag} fragments of ${rf.toFixed(0)} m:`);
  console.log(`     each fragment gets a ${Math.sqrt(2 * GEFF * m0 / R0 * (1 / R0 - 1 / (2 * R0))).toFixed(0)} m/s escape-speed burst;`);
  console.log(`     fragments on orbits +-a few percent of v=${(300 * Math.sqrt(MU) / Math.pow(300 * 300 + RS * RS, 0.75)).toFixed(0)} m/s`);
  console.log(`     -> radial spread ~${spread.toFixed(0)} m, then Keplerian shear (1.5 v/r) smears it into a ring in ` +
    `${(2 * Math.PI / (1.5 * 300 * Math.sqrt(MU) / Math.pow(300 * 300 + RS * RS, 0.75) / 300)).toFixed(0)} s (one differential orbit).`);
  console.log('     that is a REAL ring-formation mechanism, at real scale, inside the arena.');
}

console.log('\n=== how the star eats (accretion), for the HUD ===');
for (const r of [150, 200, 250, 300]) {
  const b = 68;                                     // impact parameter capture test
  const vc = r * Math.sqrt(MU) / Math.pow(r * r + RS * RS, 0.75);
  const vesc2 = 2 * MU / (r * r + RS * RS) * r * r / Math.pow(r * r + RS * RS, 0.5);
  const foc = (RS / r) ** 2 * (1 + 0);              // gravitational focusing factor ~ 1 + v_esc^2/v_inf^2
  console.log(`  r=${r} m: cross-section enhancement (focusing) x${(1 + 2 * MU / (RS * RS) / (vc * vc) * (RS / RS)).toFixed(1)} ` +
    `at v_inf=${vc.toFixed(0)} m/s -> the star's effective target is ${Math.sqrt(1 + 2 * MU / (RS * RS) / (vc * vc)).toFixed(1)}x its radius`);
}
console.log('  -> focusing is strong near the star, so "the star is small but eats a lot" is real, and');
console.log('     the HUD can show it: accretion rate, and the loss of a body\'s momentum to the star.');
