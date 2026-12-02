# DRIFT // Space Physics — feasibility study

This was written before the design pivot; the current spec is `DRIFT-SYSTEM-DESIGN.md`,
which supersedes it wherever they disagree (notably: the torus is now gone in System mode).
Kept for its feasibility numbers. Every number below is either a real-world constant or
output of a script that ran against the actual `game.js` (patched, restored, `git status`
clean, baseline `node dev/physics-test.js` = 52/52). Evidence scripts: `docs/evidence/`.

Arena facts this study relies on: `W.w = innerWidth`, so the arena **is the viewport**.
1 px = 1 m, `CFG.DT = 1/120`, wrap is a torus via `wrapDelta`.

---

## 0. The one finding that gates everything: the wrap seam

A central mass in a torus has an **antipode**. `wrapDelta` returns the shortest
signed distance, so at the far edge the field flips sign:

```
body at y=2     -> dy = +538      body at y=1078 -> dy = -538
```

Orbits only exist inside `r < min(W,H)/2` (the seam). Measured, 1280×720 (seam 360 m):

| r₀ | v | wraps/120 s | r range | E drift | **L drift** |
|---|---|---|---|---|---|
| 150 | 144 | 0 | 150..150 | 0.00 % | **0.0 %** |
| 250 | 138 | 0 | 250..250 | 0.00 % | **0.0 %** |
| 340 | 127 | 0 | 340..340 | 0.00 % | **0.0 %** |
| 400 | 119 | 14 | 13..723 | −3.15 % | **118 %** |
| 500 | 109 | 15 | 7..665 | 0.54 % | **116 %** |
| 600 | 101 | 18 | 3..729 | 0.35 % | **169 %** |

Inside the seam: perfect. Outside: angular momentum is destroyed. **Not a bug to
fix — a design boundary to respect.** Ellipse test inside the seam: 12 periods,
r stays 157..319 m, E −0.163 %, L 0.00 %.

Safe zone per viewport: 1920×1080 → 540 m (roomy) · 1440×900 → 450 m ·
1366×768 → 384 m · 1280×720 → 360 m · 2560×1440 → 720 m · **390×844 (phone) → 195 m**.

Fix for mobile: `mu *= (min(w,h)/1080)^3`. That is Kepler-consistent — it keeps
`v_circ` and `T` identical at the same *fraction* of the arena.

---

## 1. Star stage: implementation verdict (tested three ways)

Patched `step()` with a softened (`r² + R*²`, Plummer) 1/r² kick and ran the real suite.

| variant | result |
|---|---|
| one-way fixed star | **5 of the first 13 assertions FAIL** (both momentum tests, `x = x₀+vt`, recoil) |
| star is a `Body`, reaction applied, **correct sign** | momentum exact: relative error **2e-14 … 3e-14** |
| kick-drift-kick (velocity Verlet) vs semi-implicit Euler | no measurable win (E drift 0.30 % vs −0.48 % at r=400; 12 periods, E 0.27 % vs −0.16 %). **Keep Euler.** |

So: **star as a real `Body` + equal-and-opposite impulse.** Then every momentum
assertion in the suite survives *unchanged* — with one required edit:
`bodies()` in `dev/physics-test.js` must include `star`, or the test fails even
though the physics is right.

Test edits required (and only these):
- `bodies()` += star.
- `energy()` → `KE + Σ −G m_i m_j/r` and relax the threshold from `1e-12` to `~1e-2`
  **for gravity-on modes only**; gravity-off keeps `1e-12`.
- the `position = x₀ + v·t` test stays gravity-off.
- `BODY_CAP` trimming splices the tail of `world.rocks` = silently deletes mass.
  With gravity on, **merge instead of delete** or the momentum test breaks.

Star parameters that work: `mu = 6.5e6`, `R* = 120 m`.
`v_circ` = 127 m/s @400 m, 96 @700, 81 @1000. `T` = 20 s @400 m, 56 s @800 m.
Implied `M* = mu/G_eff = 9.74e10 kg`, `rho* = 1.35e4 kg/m³` (2.4× Earth) — a dense
remnant, which is a fine fiction for a 120 m glowing object.

`spawnField()` already hands rocks 30–75 m/s tangential — the *same order* as
`v_circ` (106–124 m/s at the seam). Retuning that to `0.9–1.1 v_circ` turns the
existing field into an orbiting disk almost for free. Verified: spawning on
orbits (e up to 0.45) gives **0 % eaten, 0 % escaped, 100 % still orbiting** after
3 minutes, vs 62 % eaten with the current non-orbital speeds.

---

## 2. The scaling argument (why `G × 1e6` is the honest knob)

gravity/inertia `= Gm/(d v²)`. Shrink all lengths by `k` at the same density and
speed and that ratio falls as `k²`. The arena is ~1000× smaller than real asteroid
space, so DRIFT needs `G × 1e6` to behave like a system 1000× larger at the same speeds.

| case | `a` | `v_circ` | `v_esc(surf)` |
|---|---|---|---|
| DRIFT 68 m rock, real G | 0.00 | 0 | 0 |
| DRIFT 68 m rock, **G×1e6** | 22.85 @100 m | 48 m/s | **82 m/s** |
| same rock ×1000 (68 km body @100 km) | 0.02 | 48 m/s | 82 m/s |

The `v_circ`/`v_esc` columns match exactly — the scaling is real, not a fudge.
One knob unlocks: mutual rock gravity, soft capture, contact binaries, rubble
piles, the spin barrier.

**Empirically confirmed in the patched game:** two 68 m rocks 260 m apart with
`G×1e6` found each other, spiralled in (260 → 164 → 135 m) and **settled in
contact**, with momentum drift **exactly 0.00e+0**. Accretion happens on its own;
no capture special-case needed.

---

## 3. Real laws the sim currently *breaks* (free gameplay rules)

**Spin barrier** `ω_crit² ≈ 4πGρ/3 + 3σ/(2ρR²)`:

| material | ω_crit (G×1e6, R=68) | period | rim speed | sim peak 6.3 rad/s is |
|---|---|---|---|---|
| rubble pile (Dimorphos) | 0.63 | 10.0 s | 43 m/s | **10×** → breaks |
| water ice | 0.87 | 7.2 s | 59 m/s | 7.3× → breaks |
| basalt monolith | 2.11 | 3.0 s | 144 m/s | 3.0× → breaks |
| iron-nickel | 3.23 | 1.9 s | 220 m/s | 1.9× → breaks |

Real anchors: most >200 m asteroids sit *under* the barrier; fastest known spinners
~2.4 h; DART spun up Dimorphos. Today `ROCK_SPIN_MIN/MAX = 0.9/6.3` rad/s puts
every rock past its material limit. So "spin a rock past its limit → it fissions"
is a real law, dramatic, and testable.

**Material strength.** `SPEC_STRENGTH = 3.4e5 J/kg` = 11× real basalt `Q*D`,
1.9e5× Dimorphos → DRIFT rock is monolithic by default.

| material | ρ | tensile | Q*D (J/kg) | mass @68 m | v to shatter |
|---|---|---|---|---|---|
| water ice | 917 | 1.4e6 | 1e3 | 1.21e9 | 55 m/s |
| carbonaceous C | 1400 | 1e6 | 5e3 | 1.84e9 | 122 m/s |
| basalt S | 2600 | 3e7 | 3e4 | 3.42e9 | 300 m/s |
| iron M | 7870 | 2e8 | 3e5 | 1.04e10 | 949 m/s |
| rubble pile | 1400 | 3e3 | **1.8** | 1.84e9 | **2 m/s** |

A rubble-pile preset is ~1e5× weaker — and then *needs* gravity to put the pieces
back together. That pairing is the point.

**Roche limit** `d = 2.44 R*(ρ*/ρ)^⅓` (fluid) / `1.26 R*(…)` (rigid), with
ρ* = 1.35e4:

| material | fluid Roche | rigid Roche |
|---|---|---|
| rubble pile | **623 m** | 321 m |
| regolith | 573 m | 296 m |
| basalt | 506 m | 262 m |
| iron | 350 m | 181 m |

These land **inside the playable zone**. A drawable Roche ring: inside it,
cohesion-0 rocks must pull apart; outside, they survive. No tuning, fully checkable.
Shred a 68 m rock at 300 m → 8 fragments of 34 m, ~7 m/s burst, ~348 m radial
spread, then Keplerian shear (1.5 v/r) smears it into a ring in **~10 s** (one
differential orbit). Real ring formation, at real scale, inside the arena.

---

## 4. Ideas that are real but need the star first

- **Keplerian shear** (measured): 400 m vs 800 m → laps every **30 s**, Δv 37 m/s;
  400 vs 600 → 43 s, Δv 23 m/s. A "train" of rocks shears apart in ~1 s.
- **Hohmann transfers**: 400→800 m costs 19.7 + 16.5 = **36.3 m/s** = **0.14 s** of
  main engine, taking 18.1 s, target must lead by 117°. *Thrust is never the
  constraint; arrival timing and the shot solution are.* Design the stage around those.
- **Orbit prediction**: the analytic conic is standard (f&g / universal variables) but
  my first hand-rolled propagator had bugs (NaN at e=0) — don't trust the algebra
  under time pressure. Better and cheaper: **integrate a copy of the state** with the
  same 120 Hz loop. 3 s of look-ahead = 360 force evals, and it matches the sim
  *exactly* by construction. Verified curved-shot numbers: from `v_circ(400)` a bullet
  flies 1228 m in 1.5 s and lands **16 m off the straight line**; at r=250 m, 31 m.
  With a well, "lead your shot" becomes arithmetic you can check.
- **Clohessy–Wiltshire arena** (the arena free-falls on a circular orbit; inside it the
  residual field is linear: stretch radial, squash transverse). Verified the natural
  relative orbit is a **2:1 ellipse** (got 2.01, theory says exactly 2). It is exactly
  periodic → **zero seam artefacts**, and it is literally how real rendezvous is done.
  Best "sandbox toggle" there is.
- **Shadows / mutual events**: umbra length `= R_rock·r/(R*−R_rock)`. R*=120, r=400,
  rock 68 m → umbra **523 m**, star 16.7° across → short umbra, wide penumbra, fuzzy
  edges. Finding a moon by the periodic dip in its shadow is how binary asteroids
  actually get discovered. Real discovery loop.
- **Thermal / snow line**: `T_eq = 278 K·((1−A)/ε)^¼·√(R*/r)`. At A=0.1: 871 K @150 m,
  477 K @500 m, 238 K @2000 m. Ice sublimates above ~150 K → snow line at **~5 km**,
  outside the arena. To put it in play, tune the photosphere to ~116 m (snow line
  400 m) / 175 m (600 m) / 233 m (800 m).
- **Propellant becomes real**: 265 m/s² × 260 kg = **68.9 kN = 27 g**.

| engine | thrust cap | a | mdot | burn | Δv |
|---|---|---|---|---|---|
| hydrazine RCS (Isp 220) | 22 N | 0.08 | 1.0e-2 | 4.2 h | 1295 m/s |
| hypergolic (Isp 320) | 69 kN | **0.27** | 2.2e-2 | 2.0 h | 1883 m/s |
| LH₂/LOX (Isp 450) | 110 kN | 0.42 | 2.5e-2 | 1.7 h | 2648 m/s |
| NSTAR ion (Isp 3200) | **92 mN** | 0.00035 | 2.9e-6 | ~forever | 18.8 km/s |

  The game's 265 m/s² is a 69 kN hypergolic at 27 g — no crew could take it.
  The gun is already right: 3 kg @ 820 m/s = **1.01 MJ** vs real 30×173 mm AP
  **1.07 MJ** @1020 m/s. The only unreal part is that a 260 kg / 17 m hull
  (areal density ~1 kg/m², a foil balloon; a real 17 m module is ~20 t) shrugs at
  9 m/s of recoil. Keep the light hull — it is *why* recoil is felt.

---

## 5. Ideas that are real but do **not** survive contact with the game

- **Sum the star's periodic images** — fails. In 2-D the force falls as 1/r while a
  shell contains ∝r bodies, so each shell contributes a *constant*:
  n=1 → 0.005, n=10 → 0.048, n=40 → **0.191**, growing linearly forever. Non-convergent.
  Plus the antipode flip. Verdicts: (a) star as a `Body` with an interaction cutoff
  `< min(W,H)/2` — momentum exact, no artefact; (b) CW tidal field — artefact-free;
  (c) raw point mass ignoring wrap — avoid.
- **"The star bends the grid" as lensing** — deflection `4μ/(c²r)` = **7.2e-13 rad**
  at 400 m (1.5e-7 arcsec); aberration at 300 m/s is 1e-6 rad. Invisible.
  The *honest* version: a **free-falling test-particle lattice**. 120 m spacing =
  19×12 = **228 points**, one 1/r² eval each, tidal strain 24 m/s per second over
  120 m at 400 m → visible in ~30 s. The grid deforms because physics deforms it.
  That is the textbook falling-lattice picture, and it is cheap.
- **Ion storm pushing rocks** — plasma dynamic pressure at 1 AU is 2e-9 Pa →
  **6.98e-9 m/s²** on the hull = **0.00000 %** of the well at 400 m. Lorentz on charged
  dust (q/m ~1e-3, E 2e-3 V/m, B 5e-9 T) = 2e-6 m/s². Also negligible.
  Rocks are neutral. A storm must attack your **instruments** instead, and all of
  that is real: surface charging → electrostatic discharge/arcing, single-event
  upsets, radio scintillation/blackout. So: corrupt the telemetry (make the HUD
  *lie*), drop the prediction solution, charge the hull until it arcs through
  whatever is nearby, and make small **charged** dust move in ways boulders don't.
- **Sublimation / PR drag / gas drag at true magnitude**: sublimation recoil
  7e-6 m/s² @1 AU (matches real comet non-grav 1e-7…1e-5, ʻOumuamua ~5e-6 —
  correctly tiny); PR drag 7.7e-15 m/s² (spiral time 1e11 yr); coma drag on a 1 m
  boulder 1.5e-4 m/s² at 100 m from a 100 kg/s source. All are **sandbox variables
  with real anchors**, not free realism. Present them that way.
- Radiation pressure only matters **below ~1 m**: `a_rad = 4.5e-6·A/m`, and A/m for a
  16.4 m rock is 4.3e-5 m²/kg. So a **dust population with real area-to-mass ratios**
  is the *only* way radiation pressure and "lightness" become real here. `fracture()`
  already hands chunks the parent velocity, so long-lived debris is already
  momentum-correct — it is just discarded after 1.5 s.

---

## 6. Suggested build order

1. **Conservation spine** (no gameplay): star as a `Body`, Plummer-softened kick,
   equal-and-opposite reaction, cutoff `< min(W,H)/2`; `bodies()`/`energy()` edits;
   `mu` scaled by `(min(w,h)/1080)³`. Assert: L drift < 0.1 % inside the seam,
   E = KE+PE drift < 1 %, p exact to 1e-12.
2. **Disk, not field**: retune `spawnField` to `0.9–1.1 v_circ` → instant orbiting
   disk; add accretion (`star.eaten`, HUD rate, focusing: at v_inf=140 m/s the star
   eats anything passing within **307 m** = 2.6× its visible radius).
3. **Prediction line** by integrating a copy of the state.
4. **Real-law juice**: spin fission (barrier), Roche ring + tidal shredding,
   contact binaries/accretion (already observed working), free-falling lattice.
5. **Sandbox menu**: `G_eff`, `mu`, `R*`, snow line, restitution, friction, `Q*D`,
   density, material preset, bullet mass/speed, exhaust `Isp` + propellant,
   PR/gas drag, CW-tidal toggle, seed. HUD gains PE and E (ledger already prints p, ΣKE).
6. Dust + storms-as-instrument-failure, once 1–5 are green.
