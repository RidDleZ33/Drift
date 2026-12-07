# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-07 (rev 7) · branch `system-mode` · tree clean after closing commit

## Phase: **3 complete — seeded generator + stability gate + rails + warp + cull landed (`src/gen.js · sysformat.js · rails.js · warp.js`); boot now draws a generated SYSTEM, verified for a simulated year. Phase 4 (instrument noise + logbook + goals 7.1–7.4) is NEXT**

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |
| ✅ | **0a** — seeded mulberry32 PRNG, `#seed=NNNN` pin, determinism assertions (`b60dc60`) |
| ✅ | hosting pivot recorded — static http(s), ARCH option B permanent (`0b59458`) |
| ✅ | **0-S** — `game.js` → 9 ES modules in `src/`, `dev/imports.js`, `dev/serve.js` (`30ec8f6`, tag `phase-0s-done`) |
| ✅ | **0b** — `MODE` selector + band-05 camera (`src/05-camera.js`); viewport struct cut into `view.js`; 10 modules (tag `phase-0b-done`) |
| ✅ | **1** — star as a real `Body` + Plummer-softened N-body gravity (`src/gravity.js`, band 22); equal/opposite reaction, raw deltas, open-chart SYSTEM boot; 11 modules (tag `phase-1-done`) |
| ✅ | **2** — Δv wallet (engine + gun spend 1300 m/s, SYSTEM-only), Tsiolkovsky-coupled tank, gun books real recoil Δv, band-44 `instruments.js` cluster on the SYSTEM HUD; 12 modules (tag `phase-2-done`) |
| ✅ | **3** — seeded generator (`gen.js` 32) + load-time stability gate (`sysformat.js` 34) + rails (24) + warp/cull (26); boot = generated SYSTEM with C8 sids; 300-seed fuzz 0 rejections; 1 simulated year PASS; 600 bodies 3.84 ms/step; 16 modules (this commit, tag `phase-3-done`) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [x] **0-S** — physical split into `src/*.js` + static server ← done 2026-12-03
- [x] **0b** — `MODE` selector + camera pan/zoom in `src/05-camera.js` (band 05) + viewport-struct cut ← done 2026-12-03
- [x] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas (band 22 → `src/gravity.js`) ← done 2026-12-04
- [x] **2** — Δv/propellant, gun-as-rocket, instrument cluster ← done 2026-12-06
- [x] **3** — `34:sysformat` validator → `32:gen` generator → rails → warp (`sysformat.js`, `gen.js`, `rails.js`, `warp.js`) ← done 2026-12-07
- [ ] **4** — instrument noise + logbook + goals 7.1–7.4 (cluster shipped in P2; P4 adds the noise model + grading) ← **NEXT**
- [ ] **5** — massive ejecta β, cascade, Roche ring, spin fission
- [ ] **6** — dust, storms-as-instrument-failure, lattice, CW arena

## What 0b actually built

- **`src/05-camera.js` (band 05)** — `camera = { pan, scale }` + `reset/apply/
  worldToScreen/screenToWorld/zoomAt/panBy/edgePanRate/update`. Imports
  `cfg.js` only; `imports.js` §2 now *proves* that (new assertion), so the
  sim bands (10–60) can never acquire a camera dependency. `apply(ctx)`
  composes `dpr · scale · pan` into one CTM. Zoom is cursor-anchored; pan
  is middle-drag + edge-glide; all writes are render-path only.
- **MODE** — `game.mode ∈ {ARENA, SYSTEM}`, default ARENA. `cfg.js` band 00
  gained `HASH_PARSERS`/`HASH_PARAMS`: a comma-list parser so
  `#seed=N,#mode=system,#touch` coexist (measured fix: inside one fragment
  the second `#` is a *literal* character — tokens must shed leading `#`
  before matching; `state.js`'s `#touch` check got the same normalization,
  which also repairs `#seed=1,#touch` from 0a). Boot applies `mode`;
  `__drift.mode` exposes it.
- **Input (band 41, `state.js`)** — wheel zoom, middle-drag pan, edge pan,
  all gated on `game.mode === 'SYSTEM'` (+ PLAY/READY/TITLE; PAUSE/OVER
  freeze the view, ARENA re-pins identity every frame). Mounted as
  `mountCameraInput()` so the §3 brace-depth-0 scan stays clean; pointer
  bookkeeping (incl. window-level middle-release routing, the 42:touch
  lesson) lives in state.js; the camera module adds no listeners.
- **Viewport struct** — `main.js` assembles `vp = {canvas, ctx, W}` (entry-
  module top-level reads are §2-legal); `view.js` entries take `vp` first
  and hold zero DOM symbols. Harness surface unchanged: `main.js` wraps
  `render(now)` / `resize()` / `drawHUD(now)` for stub.js + §12.
- **ARENA is untouched by construction and by measurement**: shake/flash
  decline to spend in SYSTEM only; ARENA re-pins the identity camera per
  frame. `dev/pixel-probe.js` (kept) renders the same frozen ARENA frame
  at `phase-0s-done` and here: **0 / 921,600 px differ, max channel
  delta 0**. Browser suite §11 (14 new assertions) proves in-page that
  frozen ARENA pixels are frame-stable, survive a clobbered camera, and
  move the moment SYSTEM allows the same pan.

## What 1 actually built

- **`src/gravity.js` (band 22)** — `gravityConfig/applyGravity/potentialEnergy/
  angularMomentum/circSpeed/softLen`. A pairwise Plummer force pass:
  `a = μ·r/(r²+R*²)^{3/2}`, `R* = r_A+r_B` per pair, so the field is finite
  at contact and never divides by a raw `r`. Every impulse is applied ± to
  the pair (Σp of any isolated set is a machine-precision invariant) and is
  central (ΣL exact about any origin). It takes the body list as an
  ARGUMENT, so no band-20/30 edge is needed; `imports.js` now *proves* the
  band-22 DAG: gravity imports only cfg, and `step.js` is its only importer
  (main.js re-exports it for the harness — entry module exempt). Called
  from `step()` right after control forces, before the broadphase.
- **CFG dials** — `G: 0` (ARENA stays gravity-off; the classic field is
  untouched by construction), `G_SYS: 6.5e-6`, `G_SCALE: 1e6` → `G_eff =
  6.5`, so `μ* = G_eff·M* = 6.5e6 m³/s²` exactly (DESIGN §4.1 rule 1 /
  §4.2). `STAR_M: 1.0e6` kg (a dwarf primary, not a sun), `STAR_R: 500`,
  `SHIP_ORBIT_R: 1200`, `SYS_BOOT_ZOOM: 0.3`, `G_CUT_F: 2` (ARENA cutoff
  < min(W,H)/2, only live when G > 0).
- **Star as a Body** — `Star extends Body` (band 12b, `bodies.js`): real
  mass/inertia/invM, non-static. `world.star` is the slot (ARENA leaves it
  null, so `collect()` and gravity skip it). The solver gained a star
  contact branch that applies the arcade rule verbatim (bullets die on it,
  hulls get hurt, rocks fracture) but never damages the primary — the
  reaction is carried by the pairwise math, not special-cased.
- **Open chart (DESIGN §3.1)** — SYSTEM bodies carry `openIntegrate`; the
  per-body contract (NOT an exclusion flag) is honoured in `Body.integrate`,
  `testPair`, `fracture` spawn, and bullet spawn: no `wrapPoint` fold, raw
  deltas instead of `wrapDelta`. ARENA never sets it, so the torus is
  byte-unchanged. `world.includeBody` (exists && !dead) is the one predicate
  the broadphase and gravity share — and Phase 3's lost-body cull seam.
- **SYSTEM boot (`spawnSystem`)** — primary at origin + hull on a *circular*
  Plummer orbit (v_c uses the pair softening R+hull, so e≈0). Rocks wait
  for Phase 3's generator: ARENA-mass rocks (2e9 kg) outweigh M*=1e6 kg
  2000×, so scripted orbiting rocks would chase each other, not the
  primary — the disk-≤3%-of-M* rule (§4.1 #4) is what makes them fit.
  Camera boots at the barycentre, zoom 0.3 (primary+hull in one frame).
- **`cap`-trim merge (DESIGN §10.2 rule 6)** — with gravity ON, BODY_CAP
  overflow is accreted (mass+momentum transfer) into the primary/heaviest
  rock instead of `splice`-deleting it; ARENA (G=0) keeps the old puff.
- **Determinism** — ARENA replay hashes reproduce **9847ffe8 / 2ec95536**
  byte-identical to the 0b ledger (the Phase-1 promise: gravity is a
  no-op for the classic field). SYSTEM replays byte-identical under a
  pinned seed; the boot scene is seed-independent until Phase 3 spends the
  seed on the generator (asserted as a tripwire).
- **Harness** — `dev/physics-test.js` §14 (17 new assertions, 76 total),
  `dev/browser-test.js` §12 (9 new, 96 total). The suites measure the
  *shipped* pass through `__drift.gravity`, never a re-roll of the math.

## What 2 actually built

- **Δv wallet on the Ship (band 12, `bodies.js`)** — `dvLeft` (budget
  `CFG.DV_BUDGET = 1300` m/s), `tank` (130 kg propellant; `SHIP_DRY 130 +
  TANK_M 130 = 260` kg = the hull exactly, DESIGN §5.2's "tank is half the
  ship"), and `pvx/pvy` — the velocity snapshot each step takes at its
  top, the raw material for the accelerometer. Property writes only; no
  foreign `let` (ARCH §4). The ledger invariant `dv + dvLeft = 1300` holds
  to float epsilon while the wallet is positive; the one allowed
  deviation is the designed fractional round (full recoil, wallet floors
  at zero — asserted as a bounded band, physics §15).
- **Enforcement is SYSTEM-only (the G = 0 pattern, `step.js` band 60)** —
  ARENA `avail = Infinity` short-circuits every clamp, so the classic
  arithmetic paths are byte-identical and the replay hashes held first
  try. Engine: per-step demand `THRUST·throttle·dt` is clamped to
  `min(dvLeft, ve·ln(m/dry))` — the physical tank bound is the exact
  Tsiolkovsky inverse, not the 188×-overstating linear `ve·tank` proxy
  (caught in review). Propellant drains mass-coupled: `dm = dv·m/ve`, so
  `ve·ln(m₀/m)` reproduces the logged spend (measured 1300.0 vs 1300.7,
  0.05%). Fuel sits at the CoM, inertia untouched. Gun: gated on
  `dvLeft > 0`, books `j/m` — the ACTUAL recoil, never "rounds"; ammo
  mass is not tank propellant (§5.1, hardpoint rounds).
- **`src/instruments.js` (band 44)** — derived readouts, physics in /
  numbers out, zero mutation (ARCH §4 rule 3, made mechanical by a
  before/after ship-state snapshot assertion). Imports cfg + gravity
  ONLY; imported by view.js alone — both claims *proved* by `imports.js`
  (new band-44 assertions + the gravity reader set widened to
  step.js-the-pass + instruments.js-the-kernel-read, with a written
  rationale). `properAccel` = |(v − pv)/dt − localField| — the SAME band-22
  kernel (pair softening r+hull) the force pass applies, so the
  equivalence-principle readout cannot drift from the motion it explains:
  **0.00 g coasting at 700 m where local g = 0.70 g, 27.02 g the instant
  the throttle lights** (THRUST/g₀). `localG`, `orbitState` (ε = v²/2 +
  ΣU with the shipped softening → BOUND/ESCAPING + v_esc = √(−2U)),
  `tidal` (2μL/r³, §6's don't-get-too-close gauge), `roundDv` (real
  recoil per round — rises as the hull drains), `readouts` (cluster +
  pre-formatted HUD lines).
- **CFG dials** — `DV_BUDGET 1300 · TANK_M 130 · SHIP_DRY 130 · ENGINE_VE
  2157.46 (Isp 220 s, §5.2) · G0 9.80665 · TIDAL_L 17`. The wallet (1300)
  binds before the tank (1496 m/s full) — §5.2's margin intent: the gun's
  Δv is discovered extra; the tank is the physical ceiling when the
  wallet is overridden (both asserted).
- **HUD cluster (band 71, `view.js`)** — SYSTEM-only column under the
  score: ACC / g_loc / ε BOUND·ESCAPING / v_esc / Δv wallet / gun cost +
  rounds / tidal, plus the §5.3 honesty warning (Δv < v_esc ⇒ ONE-WAY
  TRIP). Never touches the `bot` thumb-band lift, so the §11 pixel
  probes stayed honest; ARENA renders nothing new — verified in-browser
  by frozen-frame clobber/restore determinism.
- **Determinism** — ARENA replay hashes reproduce **9847ffe8 / 2ec95536**
  byte-identical (the wallet is a no-op for the classic field, first try,
  before any regression fudging); SYSTEM hashes unchanged from phase 1
  (ledger fields ride existing state; REPLAY hash untouched).
- **Harness** — `physics-test.js` §15 (17 new, 93 total), `browser-test.js`
  §13 (10 new, 106 total), `imports.js` 21→23. The suites measure the
  shipped modules through `__drift.instruments` / dynamic import of
  `/src/instruments.js`, never re-rolls.

## What 3 actually built

- **`src/gen.js` (band 32, 181 lines)** — the seeded generator. Spends the
  cfg PRNG only (`rnd/rndi/pick` → mulberry32; zero `Math.random` on the
  build path), emits a FORMAT v1 manifest: primary at the STAR_M dial, two
  planets (inner 2600–3600 m, outer redrawn until **Gladman ≥ 3.9** clears
  with a deterministic analytic fallback at 4.2 mutual Hill), an optional
  moon at 0.35–0.45 of its parent's r_H (only parents that can host one —
  pair-softening floor 2.5(R+R_m), host r_H ≥ 470 m), a Routh-checked
  Trojan pair at L4/L5, and a disk that FITS the planetary gap (perihelia
  ≥ dPeri·a1·, aphelia ≤ dApo·a2· — no orbit-crossing lotteries) with
  **explicit tiny masses** decoupled from radius (§4.1 #4's disk-mass rule;
  the ARENA-mass probe that devoured itself down to 41 bodies in 25 s is
  why). `spawnSystem()` reseeds the stream before drawing, so "same seed ⇒
  same world" is a rewind, not a positional accident.
- **`src/sysformat.js` (band 34, 242 lines)** — pure validator (cfg-only
  import), the load-time **stability gate**: FORMAT schema + kinds,
  periapsis above the surface and the pair-softening floor, Roche for
  q*=0 monoliths, moons ≤ 0.5·r_H (prograde edge, §4.1 #3), planet
  separation ≥ 3.9 mutual Hill (§4.1 #2), disk-vs-planet non-crossing,
  Trojan mass ratio < Routh 0.03852 (§4.1 #5), Σm ≤ GEN_MASS_MAX = 3% M*
  (§4.1 #4), Δv honesty (v_c at the boot circle ≤ the wallet — §4.2: no
  walls wearing a sandbox's clothes), §10 Q1 cap (expanded ≤ BODY_CAP,
  **cap never prune**, actionable errors with the offending numbers).
  Expansion derives the C8 ids: `sid = <id>-<kind>[-<disk>]-<index>`,
  invariant across peers and replays; fragments get `null` (claims anchor,
  GAMIFICATION C8).
- **Boot flipped, tripwire flipped, same commit (`state.js`)** —
  `spawnSystem = reseed(getSeed()) → loadSystem(generateSystem(getSeed()))`;
  `loadSystem` = gate → `loadChart` (chart **replaced**, not merged —
  measured: stale ARENA rocks leaked into SYSTEM boot until this landed)
  or the scripted scene + `sysNote` on gate failure — and §14's
  seed-independence tripwire inverted from "same seed ⇒ same SYSTEM" to
  **different seed ⇒ different world**, Node (126-suite) and Chrome (§14)
  both asserting it. ARENA replay hashes `9847ffe8 / 2ec95536` held first
  try; ARENA pixels untouched (§11 frame-stability probes pass unchanged).
- **`src/rails.js` (band 24, 102 lines)** — predictive, never authority
  (ARCH §4 rule 3). `placeTurn` states are μ-exact for the SHIPPED Plummer
  kernel (ε(r_p) = ε(r_a) to the last bit; rp/ra hold to ±0.5% over 3
  orbits of the real pass — 245 815 steps), `predictArc` is kick-drift
  (measured: NOT the sim's recursion even at CFG.DT — step() is drift-kick;
  the 1.10 m offset ≈ 1.8·v·dt is integrator ORDER, asserted as the
  first-order law it obeys). The shipped 0.1 s arc misses the live
  166-body chart by 7.1 m over 30 s vs v·PREDICT_DT = 7.3 m — accurate to
  one arc-step, advisory by design, printed not hidden.
- **`src/warp.js` (band 26, 85 lines)** — `warpAllowed` (ladder 1/4/16/64
  from WARP_KS; suspended to 1× on a pending contact — never warp through
  a collision — or any body inside 3 radii, the predictive half) and
  `chartCull` (takes ONLY past-GEN_LOST_R **and outbound** — a falling
  body is never deleted mid-fall — and appends the last measured state +
  sid to `game.lost`, capped at 128 most-recent). Cull plugs the Phase-1
  `includeBody` seam, so conservation claims cover the included chart by
  construction; the hull crossing sets "heading home", it does not kill
  (deviation below). 4× warp buys EXACTLY 4× sim time through the same
  fixed-step accumulator — §3.3's "warp is free", measured.
- **CFG dials** — `BODY_CAP 130 → 640 · GEN_P` (draw windows + disk fit +
  moon-hosting floors) · `GEN_MASS_MAX 5e5 · GEN_CHART_R 20 km ·
  GEN_LOST_R 40 km · LOST_CAP 128 · PREDICT_SEC 120 · PREDICT_DT 0.1 ·
  WARP_KS [1,4,16,64] · GEN_BOOT_ZOOM 0.09` (SYS_BOOT_ZOOM 0.3 stays as
  the fallback scene's dial).
- **SYSTEM overlay (band 70–71, `view.js`)** — charted-ring, osculating
  ellipses for the planets, the §6.1 prediction arc, Lost/heading lines;
  ARENA renders the same pixels as phase 0s (browser §11 unchanged).
- **The money claims, measured** — **300-seed fuzz: 0 gate rejections**
  (max expanded 209 ≤ 640; the boot fallback is a measured dead branch, 8
  ms for all 300); **one simulated year** of the generated 4-body system
  (primary + 2 planets + hull, 3.79e9 steps @ 120 Hz, 36 min wall,
  `dev/stability.js` once-per-era run): planet turning-radius envelopes
  drift **worst 0.3382%**, hull band 0.2402%, Σp drift 1.54e-12, zero
  unbound crossings — PASS; **600 free bodies step at 3.84 ms/step**
  (gravity 2.19 of it; DESIGN's 0.92 table is the gravity pass alone),
  clean-process child, 4.3× inside one 16.7 ms frame; the 600-body disk
  stays charted and alive under gravity alone (dead 0, past-lost 0).
- **Harness** — `imports.js` 23/23 (16 modules, 58 edges, budget
  2800→4000 — deviation); `physics-test.js` 93→**126** (§16: 33 new —
  manifest rewind, gate battery + 300-seed fuzz, negative battery with
  actionable numbers, rails laws, warp policy + frame-exactness, cull
  audit, perf child, §16→stability pointer); `browser-test.js`
  106→**110** (§14: three fresh pages, a pinned in-page recipe —
  reseed-to-pin → regenerate → load → 3600 exact DT steps — hashes
  byte-identical worlds; a different seed draws a different one);
  `dev/stability.js` (116 lines, kept; the soak physics §16 records but
  cannot afford per-run).

## Deviations from plan

- **3's perf claim moved to a child process, and the number changed.**
  DESIGN's 0.92 ms/step table is the N-body pass ALONE; the shipped step
  adds broadphase + contacts + solver: measured **2.19 ms gravity, 3.84–
  4.2 ms full** at 600 bodies — still 4.3× inside a 16.7 ms frame. The
  assertion times in a CLEAN child (§13's pattern, and for a measured
  reason: the same work inside this suite measures 29 ms once 126
  assertions have made step()'s call sites polymorphic — V8 deopt, not
  physics). A first probe also mis-measured at 262 ms because stale ARENA
  rocks leaked into the SYSTEM chart; fixed at source (loadChart replaces
  the chart) and recorded below.
- **600 free bodies needed BODY_CAP 130 → 640.** The DESIGN §11 claim is
  unachievable under the arcade cap; the cap became a cfg dial (deviation
  from "cap is world.js policy"). ARENA never approaches it (spawnField ≤
  9 + bullets), so the replay hashes prove the cap move changed nothing.
- **predictArc is kick-drift, step() is drift-kick** — the arc is NOT the
  sim's own recursion even at CFG.DT (measured 1.10 m over 30 s ≈
  1.8·v·dt). Asserted as the first-order law it obeys (< 2.5·v·dt), not
  as machine precision; the HUD arc stays advisory (ARCH §4 rule 3).
- **§14's total-energy band is now asserted in the pair's COM frame.**
  The 138-body-chart pair as-born reads 2.305% because the primary
  carries ~0.4 m/s of COM drift and the frame wobble rides the KE term;
  in the COM frame — the frame DESIGN's 1e-12 claim implies — the band is
  **0.064%**. Frame artifact, not Euler error; the fix tightened a number
  rather than loosening one.
- **FORMAT §10's open questions, decided in Phase 3:** Q1 cap-never-prune
  (over-cap manifests rejected at load with numbers); Q2 moons allowed
  but gated (0.5·r_H + pair-softening floor + host r_H ≥ 470 m); Q3
  prediction arc = PREDICT_SEC 120 s at PREDICT_DT 0.1 s, accurate to one
  arc-step (7.1 m vs 7.3 m predicted), advisory.
- **The hull survives crossing the lost ring** — sets heading/home
  instead of dying (browser §13 parks it at 40 km on purpose; killing it
  would break that suite). Recovery policy is an open thread, not a
  silent call.
- **ARCH §6's `dev/system-check.js` landed as §16 inside physics-test,
  not a new file.** The FORMAT §7.1 plugin contract is enforced through
  the shipped doors (loadSystem/warpAllowed/chartCull/placeTurn/predictArc
  are what the suite measures; authored manifest == generated is asserted
  with the same gate). A separate file would re-import the same graph for
  zero new coverage. Split trigger = a second consumer (open thread).
- **`imports.js` budget 2800 → 4000** (four new bands ≈ 610 lines +
  overlay; total today **3560**, headroom 440). Same rationale as the 2→
  2800 raise: the number bounds graph growth, not a dead split trigger.
- **3's browser camera assertion reads the dial, not a magic number.**
  Generated boot zooms at CFG.GEN_BOOT_ZOOM (0.09 → 14.2 km across the
  screen); the old hardcoded 0.3 check became `scale === GEN_BOOT_ZOOM`,
  so moving the dial moves the test, not the other way round.
- **2's gun Δv is 9.354 m/s, not 9.52.** DESIGN §5.1 quotes 9.52 m/s per
  round; the booked price is the *actual* impulse j/m = u·mB/(m+mB) =
  9.353612 m/s off the full 260 kg hull (9.52 is the rounded u·mB/m
  nominal). Physics §15 asserts the measured value from the shipped
  `roundDv`; the same round buys 10.06 m/s at 241.5 kg — the cost rises
  as the tank drains, which the DESIGN table's static number hides.
- **2's recoil-bookkeeping floor is 1.2e-4, not 0: the bullet pulls the
  hull.** Booked − |measured Δv| = 1.17e-4 m/s on the fire step —
  G_eff·m_B·d/(d²+R²)^{3/2}·dt, the shot's own gravity dragging the hull
  after it (measured; matches the analytic μ_B = 20 to two digits). The
  books correctly do not own that term (it belongs to the force pass);
  an earlier 1e-12 claim in §15 was a measurement bug, caught and fixed
  honestly rather than by loosening the constant blindly.
- **2 raised `imports.js` MAX_LINES 2400 → 2800 with a stated reason.**
  The budget was the SPLIT TRIGGER for game.js (ARCH §5); the split
  landed at 0-S, so the number now only bounds graph growth (2540 after
  Phase 2; 260 headroom). Re-litigating a dead trigger every commit was
  the alternative.
- **2's wallet bound uses the exact Tsiolkovsky inverse.** The first cut
  priced the tank linearly (`ve·tank`, 188× optimistic on a full tank);
  review replaced it with `ve·ln(m/m_dry)`. The §5.2 table's own numbers
  are the linear reading — the exact form is what the assertion checks,
  and it is what makes ve·ln(m₀/m) reproduce the logged spend.
- **2's browser cluster check avoids the mode-toggle confound.** Hiding
  the cluster via `game.mode = 'ARENA'` also re-pins the camera AND
  drops the star (both 0b/1-verified behaviours), so the pixel diff
  measures the whole view, not the column. The honest instrument is the
  clobber/restore determinism probe (star ±90/40 ⇒ frame moves, restore
  ⇒ byte-exact). First attempt failed (hull 40 km off-view after the
  dry-wallet drive — invisible clobber, measured) — fixed by clobbering
  the primary, which is dead centre and moves the readouts too.
- **2's §13 harness bugs, recorded honestly.** Three assertion-author
  errors caught mid-suite, none shipped-code bugs: (a) a 250 ms Space
  hold spans two FIRE_CD windows — the honest claim is an INTEGER
  multiple of roundDv, not a hand-picked 9.35; (b) the dry-wallet final
  step lands at 1299.999999999999 (float epsilon under 1300), so the
  band is [1290, 1330), not > 1300; (c) the accelerometer sample must
  cut the throttle mid-window — a continuous burn reads 27 g on every
  frame, so "after" never saw coast until the keys were released inside
  the sampler.
- **2's ARCH §5 file map is now 12 modules** (instruments.js band 44);
  `dev/imports.js` 21→23 assertions (module set, band-44 rule, sole-
  view-importer rule, gravity reader set widened with rationale,
  harness surface +7 names). The DECLARED_UPBANDED ratchet is untouched.
- **1's §10.2 energy threshold, measured not asserted blindly.** DESIGN
  asks 1e-12 gravity-off / ~1e-2 gravity-on. Gravity-on total-energy drift
  is bounded-Euler, not monotonic — so §14 measures the *band* (max−min)
  over ~1.5 periods, not an endpoint diff (an endpoint compare phase-
  cancels and lies). Measured E band **0.145%** over 300 s (< 1% ✓); KE
  alone swings 70.2%, which is exactly why the PE term is the checkable
  quantity. §14 also drops the old gravity-off endpoint compare in favour
  of momentum/L invariants, since G=0 makes PE a no-op there.
- **Flyby asserted at the bookkeeping floor, not 1e-12.** DESIGN asks 1e-12
  relative on the pair; the isolated {ship,rock} flyby lands **1.2e-14**
  relative (Σ|Δp| cancels to 8e-10 kg·m/s against 6.8e4 of real Δp) —
  better than asked, but the *pair* isolation is required: leaving the
  primary in-world makes the hull↔rock "gain/loss" swamped by star terms
  (the §10.2 1e-12 is a two-body claim). Also corrected: a gravity assist
  conserves |v| at infinity (ε), it does not speed you up — the assertion
  now checks vector rotation + ε-conservation, which correct physics passes.
- **Star mass is a dial (1e6 kg), not density×volume.** FORMAT's real
  material structure lands in Phase 3; §4.1 rule 1 (M*=μ/G_eff) is the
  constraint that makes the *playable* system, so STAR_M is set directly
  and STAR_RHO was dropped. A 500 m softening radius with a 1e6 kg mass is
  a dwarf primary, consistent with §4.2's 80 m/s @ 1 km intuition.
- **`#mode=system` boot zoom is a boot policy, not a fixed 1.0.** The 0b
  camera assertion expected scale→1.0 after a zoom round-trip; Phase 1
  boots SYSTEM at 0.3 (STATUS 0b open thread), so the honest claim is now
  "a matching notch out returns scale to its *pre-zoom* value" (reversible
  to 1e-9), not "to 1.0".
- **Phone §9 flake root-caused and fixed at the source (bonus).** The open
  thread guessed the wrap seam; measured (DIAG) the real cause is the
  killer rock being deflected by a big sibling in the churned 6-rock phone
  field (y drifted 86→16, vx bled 420→150, so it whiffed). Fix: isolate
  the killer (clear siblings) + wrap-safe side selection, AND pin the phone
  seed for reproducibility — deterministic now, independent of seed luck.
- **ARCH §5's shipped file map is now 11 modules** (gravity.js band 22);
  `dev/imports.js` 19→21 assertions (module count +2, band-22 rule, sole-
  importer rule, harness surface +9 names).

## Open threads

- **Follow-cam: decided at Phase 2 — free-look stays the default.**
  The instrument cluster landed and flight is fully readable from it
  (accelerometer + ε/v_esc replace the "watch the hull drift" cue), so no
  chase-cam is needed for legibility. A key-gated follow/lock toggle
  remains a candidate (it is the natural mount for rails’ predicted arc)
  — still unmounted after Phase 3; P4's logbook may want it. Boot stays
  free-look at the barycentre.
- **Hull recovery past LOST_R is undefined policy** (Phase 3 deviation):
  crossing sets heading/home and the sim lets it coast back, but nothing
  re-anchors it if it coasts OUT again. Options: a soft leash (gentle
  pull past CHART_R), a rescue-tax Δv mechanic, or "lost = run ends
  eventually". Decide with P4's goals (7.x), it is a gameplay call.
- **Warp has no UI yet**: `game.warpIdx` + policy + accumulator
  equivalence are shipped and asserted; keys/buttons to set the dial and
  the HUD affordance land with P4's logbook (or P5). Until then warp is
  harness-only — honest: nothing in-game changes.
- **`dev/system-check.js` split trigger**: FORMAT §7.1 anticipated a
  standalone checker; §16 inside physics-test is the checker today.
  Extract the file when a SECOND consumer appears (e.g. a Pages-hosted
  manifest importer validating third-party systems).
- Cross-browser: ESM/http verified in Chromium only (unchanged). Re-check
  Firefox/Safari at deploy time
- `DECLARED_UPBANDED` (5) can still shrink: the `sfx` trio is the bulk.
- Seed-only replay ≠ save file yet: needs the input sequence + fixed audio
  state (unchanged from 0a/0-S).
- ~~FORMAT §10 questions~~ — decided in Phase 3 (cap-never-prune / moons
  gated at 0.5·r_H / arc 120 s @ 0.1 s); see Deviations
- Evidence scripts in `docs/evidence/` patch the old single `game.js`;
  they run only against pre-0-S checkouts (tag `phase-0a-done`).
- **Ship's computer addendum written** (`docs/DRIFT-COMPUTER.md`, 2026-12-04,
  architect chat): panel/overlay/scan/assisted-flight are one client module
  (band 45) over P2–P4's seams — the computer computes, never reads ground
  truth. Phase-7 candidate for course-plot + coast autopilot; P2 inherits
  the panel framing for its cluster; P4 inherits scan = its own pipeline
  plus a button. §7.2's error table needs re-measurement against shipped
  softening (STAR_R=500) before SURVEY quotes numbers.
- **Gamification doc integrated** (`DRIFT-GAMIFICATION.md` §7, 2026-12-05):
  ladder extended **7 computer / 8 social-I claims+naming+daily-seed /
  9 social-II presence / 10 ship classes** (DESIGN §11 authoritative; 0–6
  unchanged). Decisions C1–C8 there: band 46 `social.js` (45 stays computer);
  sim stays pure (seed,input,time) — social is output-only, offline-first is
  a *tested* behavior; daily seed = f(UTC date), no backend needed; meta-
  progression may unlock capability but never ranked-Δv budgets (C6); claims
  keyed by anonymous device keypair (C7). BaaS = free-tier (Supabase-class),
  frontend stays GitHub Pages — README's deploy line already holds this
  honestly. **Phase 3 gen prompt must require stable body ids** (claims key
  on them — C8). README audit of `c58963a`: two claims corrected to shipped
  state (v_circ 80→~65 m/s Plummer-honest at boot radius; "seed fully
  determines the system" now = determinism shipped, generator at P3); other
  README numbers verified exact (μ*=6.5e6, L 0.0000%, E 0.145%/70%).

## Last verified green @ this closing commit (HEAD after push)

`imports 23/23 (16 modules · 58 edges · 3560/4000 lines) · physics
126/126 · browser 110/110 (screenshots in previews/, incl.
c3-generated-<seed>)`. Phase 3, measured: seed 20261203 draws `2026 CF94`
id gc29n7 — 150 charted rocks, sids `gc29n7-planet-0 …` (C8) —
identical in Node and Chrome (browser §14 recipe hash `7ac0c3e7` on two
fresh pages; seed 987654321 draws a different world: tripwire flipped,
both suites). 300 seeds → 0 gate rejections, max expanded 209/640.
Year-soak (`node dev/stability.js`, 36 min once): worst envelope drift
**0.3382%**, hull band 0.2402%, Σp drift 1.54e-12, 0 unbound — PASS.
600 bodies: **3.84 ms/step** clean child (gravity 2.19 of it). Rails:
placeTurn holds rp/ra to ±0.5% over 245 815 real steps; arc error
tracks the v·dt law (1.10 m at CFG.DT; 7.1 m shipped-dial vs 7.3 m
predicted). Warp 4× buys t = 8.0000 s per 2.0000 s wall exactly; cull
takes only outbound-past-40 km (Lost log capped 128, last state + sid).
ARENA: replay hashes `9847ffe8 / 2ec95536` byte-identical, §11 pixel
probes unchanged. §14 energy band re-derived in the COM frame: 0.064%
(the 2.3% as-born reading was primary COM drift, a frame artifact).

## NEXT-PROMPT → Phase 4 (paste into a fresh conversation)

> **DRIFT Phase 4 — instrument noise + logbook + goals 7.1–7.4.**
> Engine = 16 ES modules (`cfg 00-02 · 05-camera 05 · bodies 10-14 ·
> solver 20 · gravity 22 · rails 24 · warp 26 · world 30 · gen 32 ·
> sysformat 34 · state 40-50 · instruments 44 · step 60 · view 70-71 ·
> audio 80 · main 90-91`), DAG + harness surface enforced by
> `node dev/imports.js` (23 assertions; update EXPECTED + rules when files
> land). `docs/STATUS.md` is the state ledger; the spec stack is DESIGN
> §11 phase 4 (“instrument noise + logbook + goals”), §7’s goals
> ladder 7.1–7.4, and `docs/DRIFT-COMPUTER.md` (the panel framing P2
> inherited; “scan = its own pipeline plus a button” is P4’s; §7.2’s
> error table MUST be re-measured against shipped softening (STAR_R=500)
> before any SURVEY number is quoted). Rules: (1) the cluster ships today
> EXACT readouts (band 44, zero mutation, ARCH §4 rule 3); P4 makes
> them *measurements* — truth + a per-instrument error model (bias,
> noise, update rate) — and the sim keeps ground truth alongside
> (“the computer computes, never reads truth”; the HUD shows the
> measurement, the logbook can show the error). (2) Noise must not touch
> the deterministic core: it draws from a DEDICATED stream reseeded from
> the seed pin, never the shared world-build stream — ARENA replay
> hashes 9847ffe8/2ec95536 and every SYSTEM hash must hold byte-identical
> in the SAME commit the noise lands; assert noise determinism (same seed
> + inputs ⇒ same measurement sequence) and per-instrument error bounds
> (bounded, ~zero-mean, printed numbers). Physics stays the single
> authority: instruments read state + the band-22 kernel, never steer.
> (3) Logbook: an append-only run log keyed by the C8 sids (gen shipped
> them; fragments carry sid=null — the log must say so rather than
> invent ids); entries record the measurement AND the ground truth the
> sim knows, so grading is possible offline. Bounded like the Lost log
> (dial + cap, asserted). (4) Goals 7.1–7.4 grade measurements against
> truth with honest bands — e.g. a maneuver the log claims vs the
> Δ actually spent; assert each goal’s PASS/FAIL logic headlessly
> against scripted runs (a goal that cannot fail cannot pass). (5) Warp
> UI: the dial is shipped but harness-only (STATUS open thread) — P4
> may mount the key binding + HUD affordance if the logbook wants it,
> else it stays P5; hull-recovery-past-LOST_R is an OPEN GAMEPLAY CALL
> for P4’s goals, decide it, write it down. (6) Browser suite grows a
> §15: the HUD shows noisy values (they differ from `__drift` truth by
> inside the declared error bands), and ARENA §1–14 pixel/state
> regressions unchanged. Exit: all three suites green (imports 23+,
> physics 126+ plus noise/goals assertions, browser 110+ with §15),
> STATUS.md updated (checkbox, deviations, NEXT-PROMPT Phase 5 = massive
> ejecta β + cascade + Roche ring + spin fission), one commit, push,
> tag `phase-4-done`.

## (archived) NEXT-PROMPT → Phase 3 — done, this commit

> **DRIFT Phase 3 — seeded generator + rails + warp.** Engine = 12 ES
> modules (`cfg 00-02 · 05-camera 05 · bodies 10-14 · solver 20 · gravity
> 22 · rails 24 · warp 26 · world 30 · gen 32 · sysformat 34 · state
> 40-50 · instruments 44 · step 60 · view 70-71 · audio 80 · main
> 90-91`), DAG + harness surface enforced by `node dev/imports.js` (23
> assertions; update EXPECTED + rules when files land). `docs/STATUS.md`
> is the state ledger; the spec stack is DESIGN §11 phase 3 ("rails +
> procedural gen + warp; seeded system" — proves *a 4-body system stable
> for 1 simulated year, and 600 free bodies at 120 Hz*),
> `docs/DRIFT-SYSTEM-FORMAT.md` (the generator emits it; validator
> enforces it), and GAMIFICATION C8 (**the generator MUST assign stable,
> deterministic body ids** — Phase 8 claims key on them). Rules: (1) the
> generator spends the seed — the §14 tripwire `H(S1) === H(S3)` (SYSTEM
> boot seed-independent) MUST flip to "different seed ⇒ different SYSTEM
> world" in the same commit, and the 12-module boot scene changes from
> scripted to generated (primary + disk ≤ 3% of M* per DESIGN §4.1 #4;
> ARENA field untouched, hashes 9847ffe8/2ec95536 must keep holding).
> (2) `gen.js` (band 32) draws from the cfg PRNG only — zero
> `Math.random`; `sysformat.js` (band 34) validates gen's output. Band
> order says gen (32) may not import sysformat (34) acyclically —
> resolve it deliberately: validator self-checks from sysformat's side,
> or main.js wires both at boot (entry exempt), or declare the cycle with
> a rationale sentence. Decide, write it down, don't let the lint rot.
> (3) `rails.js` (band 24) + `warp.js` (band 26) sit between 22 and 30
> and are imported by step.js (or declared); rails are *predictive
> integrations*, never authority — the per-step truth stays the band-22
> pass + solver (ARCH §4 rule 3). Warp moves the chart, not the bodies:
> conservation claims stop at the includeBody seam (§10.2 #10 hook is
> shipped — the cull plugs there). (4) Performance is a measured
> assertion, not a vibe: 600 free bodies stepping at 120 Hz inside the
> frame budget — assert step-time headlessly with a printed number. The
> 1-year stability claim: scripted 4-body system (hierarchy allowed),
> no close encounters, energy band + L drift measured, print the drift.
> (5) Browser suite grows a §14: same seed in Chrome ⇒ same generated
> system (hash the world through `__drift`, byte-identical across two
> fresh pages); ARENA regressions §1-13 unchanged. (6) HUD: gen'd
> bodies are renderable through the existing bands without a pixel
> change to ARENA; the SYSTEM cluster already handles multi-source
> fields (tidal picks the dominant puller). Exit: all three suites green
> (imports 23+, physics 93+ plus the new perf + stability + tripwire-flip
> assertions, browser 106+ with the seed-challenge assertion), STATUS.md
> updated (checkbox, deviations, NEXT-PROMPT Phase 4 = instrument noise
> + logbook + goals 7.1-7.4 — the cluster's raw numbers become noisy
> measurements graded against ground truth the sim knows), one commit,
> push, tag `phase-3-done`.

## (archived) NEXT-PROMPT → Phase 2 — done, `62f2bf9`

> Δv wallet (budget 1300, engine + gun spend it, SYSTEM-only, ARENA
> byte-identical), gun books real recoil Δv (9.354 measured, not the
> 9.52 nominal), Tsiolkovsky-coupled tank (130 kg, dry+tank = 260 kg,
> exact ve·ln bound), band-44 `instruments.js` (proper-acceleration
> accelerometer via the shipped field kernel: 0.00 g coast / 27.02 g
> burn), HUD cluster (SYSTEM-only column, pixel-deterministic). All six
> prompt rules held; deltas recorded above (9.354, 1.2e-4 bullet-pull
> floor, MAX_LINES 2800, exact Tsiolkovsky inverse, confound-free pixel
> probe, §13 harness-bug honesty). Imports 23 · physics 93 · browser 106.

## (archived) NEXT-PROMPT → Phase 1 — done, `85a39bc`

> Star as a real `Body` + Plummer-softened gravity in `src/gravity.js`
> (band 22, step-only import, cfg-only imports), ARENA `G=0` semantics, raw
> deltas in SYSTEM, equal/opposite reaction, `bodies()` includes the star,
> `energy()` = KE + Σ Plummer PE, §10.2 assertions (L drift, flyby, Cavendish),
> cap-merge under gravity, ≥1 new SYSTEM browser assertion, phone-seed pin.
> All delivered; deltas above (energy band, flyby isolation + assist
> honesty, star-mass dial, boot-zoom reversibility, phone-flake root cause).

## (archived) NEXT-PROMPT → Phase 0b — done, `f34eeee`

> MODE selector + camera pan/zoom in `src/05-camera.js` (band 05, cfg-only
> imports, `imports.js`-enforced), `#seed=N,#mode=system,#touch` coexist,
> wheel/edge/middle-drag behind `game.mode === 'SYSTEM'`, viewport struct
> cut into `view.js`, ARENA pixel-unchanged, replay hashes green. All
> delivered; deltas in the 0b rev-4 ledger (parser literal-`#` fix, in-page
> pixel probe, frozen HUD clock, updateCameraInput-in-state, dials).

## (archived) NEXT-PROMPT → Phase 0-S — done, `30ec8f6`

> Physical split along the 20 region tags into ARCH §5's file map; hoist the
> 12 backward symbols; no top-level foreign reads; stub.js globals +
> dynamic-import (→ sync require, measured); browser-test over a 20-line
> static server; `dev/serve.js`; retire `regions.js` → `imports.js`;
> determinism hashes as regression net. All delivered; deltas in rev 3.
