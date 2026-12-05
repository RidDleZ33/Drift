# DRIFT // SYSTEM — design spec

**Decisions locked (this session):** hybrid (Arena stays intact, `SYSTEM` is a second mode on
the same physics core) · Δv is the core resource but the budget is generous · this document
only, nothing written to the repo.

Every number is a real-world constant or the output of a script that ran against the actual
`game.js` or the game's own integrator. The scripts are archived in **`docs/evidence/`** and
re-runnable from anywhere in the tree: `node docs/evidence/open-physics.js`,
`open-measure.js` (pure math/timing) and `drift-seam.js`, `drift-conservation3.js`,
`drift-binary.js` (these three **patch `game.js` in place and restore it** — they install an
exit handler so a crash still restores the file; after any of them,
`git status --short` should show nothing). `drift-roche.js` is pure math. When this spec was
written the repo was clean at `a9a34b5` with baseline `node dev/physics-test.js` = **52/52**.

---

## 1. The premise

Arena asks: *can you survive a room full of boulders?*
System asks: *can you work out where you are?*

The player is an exploratory vessel in a 1:1000 scale model of a small planetary system. The
universe is not told to them — they **measure** it. The reward for good measurement is that
maneuvers start working, and the cost of bad measurement is that they don't.

Three design laws fall out of the measurements below and should be treated as non-negotiable:

1. **The universe is discoverable, not declared.** HUD readouts are *instruments with error*,
   not ground truth. The player's logbook holds their own fitted numbers.
2. **Δv is the score.** Every goal is reachable with roughly one tank if you plan it and
   nowhere near enough if you don't.
3. **Every number in the logbook has a real-world twin.** `mu`, `beta`, `Q*D`, `J2`,
   the Roche limit, the spin barrier, the Dohnanyi slope. When the player's measurement
   matches a real published value, that match is the win condition.

### Why the 1:1000 label is load-bearing
`G × 1e6` is not a fudge: shrink all lengths by *k* at fixed density and speed and the
gravity/inertia ratio falls as *k²*. *k* = 1000 ⇒ ×10⁶. Consequences, all verified:

| object in game | physically, at 1:1000 |
|---|---|
| 68 m rock (mass 3.42e9 kg) | a ~68 km asteroid — **Dimorphos-class** |
| 120 m star | a ~120 km primary |
| arena 1280×720 m | ~1.3 × 0.7 Mm |
| a 3 kg bullet @ 820 m/s | a **179 m impactor at 820 km/s** |
| rock surface `v_esc` = 82 m/s | identical to a real 68 km body (×1000) ✓ |

The last row is the proof the scaling is honest, and it is the single best framing line for
the HUD: **"SCALE 1:1000"**. It converts every arbitrary-looking constant into something the
player can check against Wikipedia.

---

## 2. Why the torus had to go (measured)

Same orbit, same semi-implicit Euler at dt = 1/120, only the wrap toggled:

| r₀ | Arena (1280×720) L drift | Open world L drift |
|---|---|---|
| 250 m | 0.0000 % | 0.0000 % |
| 400 m | **91.6 %** | **0.0000 %** |
| 600 m | 51.6 % | 0.0000 % |
| 1000 m | **283.1 %** | **0.0000 %** |
| 2000 m | 15.9 % | 0.0000 % |

Cause: `wrapDelta` returns the shortest signed distance, so a central mass has an **antipode**
and the field flips sign past half the arena (`y=2 → dy=+538`, `y=1078 → dy=−538`). Orbits
only exist inside `r < min(W,H)/2`. In System mode there is no seam and angular momentum is
**exactly** conserved at every radius. This is the technical justification for the pivot.

(The in-game probe `drift-seam.js` reproduces the same result with the real integrator and
the star at arena centre — L drift 0.0% for r ≤ 340 m, 118–169% for r = 400–600 m. Its
percentages differ from the table above because initial conditions differ; the qualitative
finding is identical and independent across both harnesses.)

Corollary for Arena: gravity stays **off** there (or is only allowed with `r < min(W,H)/2`
enforced by a hard wall instead of a wrap). Do not try to have both.

---

## 3. World architecture

### 3.1 Coordinates
Open, origin at the system barycentre, SI metres, float64. Exact to ~1 mm out to ~4e6 m, so a
±20 km system needs **no** coordinate rebasing. Camera-relative maths is only mandatory past
~1e10 m. Keep the existing rule: *physics is metres, rendering is pixels*, and add one camera
transform (`scale`, `pan`) that touches nothing but draw calls.

Zoom is not cosmetic — it is the exploration mechanic. Default zoom shows the local
neighbourhood (≈1.2 km across); fully zoomed out shows the whole system at ~40 px/km, where a
68 m rock is still a 3 px dot. Bodies get **nameplates at the zoom where they become
identifiable**, and that threshold is itself a discovery.

### 3.2 Three tiers of body (this is what makes a solar system affordable)

| tier | examples | integration | cost |
|---|---|---|---|
| **Rails** | star, planets, major moons | analytic Keplerian elements, advanced exactly | O(1) each, ~0 ms |
| **Free** | rocks, debris, the ship, bullets | full N-body + contacts + fracture, fixed 120 Hz | O(n²) |
| **Cosmetic** | dust, exhaust, debris trails, background | no mass, no gravity | render only |

Rails are not a cheat — **patched conics** is how preliminary mission design is actually done.
A free body feels the rails' point masses (plus a `J2` term on close approach, see §7.1);
rails feel nothing back, except for a scripted momentum ledger you can optionally enable for
the "prove you moved a moon" goal.

Measured brute-force cost at 120 Hz in this container:

| free bodies | ms/step | verdict |
|---|---|---|
| 300 | 0.23 | free |
| 600 | 0.92 | free |
| 1200 | 3.72 | OK; warp×4 no longer affordable |

So: **~600 free bodies is the budget**, which is generous (Arena's cap is 130).

### 3.3 Time warp
A fixed-step integrator supports warp for free: run *K* substeps per rendered frame.
K = 1, 4, 16, 64, with a hard rule: **warp suspends while the ship is within 3 rock radii of
anything or a contact is pending**, and the warp factor is printed in the HUD in big type.
Warping is how the player spends minutes of travel in seconds, and *choosing when you dare to
warp* is a real decision (real missions do exactly this).

Warp is mandatory, not optional polish. Without it the pacing problem is unsolvable: a disk
that survives needs kilometres, and at `mu = 6.5e6` a 4 km orbit takes **10.4 minutes**.

### 3.4 Boundary policy
No walls, no wrap. Two soft rings:
* **Charted ring** at r = 20 km: crossing it logs "left the charted region", shows a heading
  home, and stops new spawns.
* **Lost log**: any body whose distance exceeds 40 km or whose `r > 40 km` and outward, is
  removed and written to a **Lost Bodies** log with its last measured state. Escaped things
  are gone forever — that is what escape *means*, and it makes "did I fling that boulder out
  of the system?" a real question with a real answer in the log.

Momentum conservation tests therefore need the boundary policy settled first: assert
conservation only while all bodies are inside the charted ring (see §10).

---

## 4. Procedural generation

### 4.1 Layout rules (real stability criteria, not vibes)
1. One star at origin. Mass `M* = mu/G_eff` with `G_eff = G × 1e6`.
2. Planets on near-circular, near-coplanar orbits, semi-major axes drawn from a
   **log-uniform** spacing (real systems are roughly log-spaced; Titius-Bode is the cartoon of
   this) with a **minimum spacing of 3.46 mutual Hill radii** — that is **Gladman's criterion**
   and it is the actual two-planet Hill-stability condition.
3. Moon systems inside the planet's **Hill sphere** `r_H = a (m_p/3M*)^{1/3}`, satellites at
   0.05–0.4 `r_H` (real regular satellites live inside ~0.5 `r_H`).
4. A planetesimal disk between the inner and outer planets, with total mass ~1–3% of `M*`
   spread over the disk, on eccentricities 0–0.25 and inclinations (in-plane jitter) < 0.1 rad.
5. One **Trojan pair** at L4/L5 of the outermost planet — seeded deliberately, because it is a
   goal (§7.6) and because Routh's criterion (`m_p/(M*+m_p) < 0.03852`) is satisfied by the
   mass ratios we use (0.003), so it will actually be stable.

Worked example, verified: a **30 m** body at **3000 m** with `mu = 6.5e6` has a Hill radius of
**300 m = 10× its own radius** — which is exactly Jupiter's ratio (7.4e8 m Hill / 7e7 m radius).
So the geometry is not just stable, it's *proportionally* right.

### 4.2 Why the system is really a dwarf-planet system, and why that's good
At `mu = 6.5e6` the periods inside 1 km are 8–80 s, and `v_circ(1 km) = 80 m/s` — comparable
to the ship's own speeds, which is what makes orbital maneuvering *playable*. Push the star's
`mu` up to true-star values and `v_circ` runs away from you and orbits stop mattering.

So the honest framing: **this is not the Sun. It is a ~120 km primary with moons a few
thousand km out** — the real analogue is an asteroid binary or Pluto/Charon, not a
star-planet system. Lean in. Call it a **minor system** or a **fragment disk**, name bodies
after catalog designations (provisional-designation flavour: `2026 DR14`) and let a couple of
discovered bodies take the finder's name. That is both accurate and better fiction.

### 4.3 The seed is the save file
`seed` → one integer, printable/shareable, fully determines elements, masses, materials, and
disk placement. (The system this seed unfolds into is one instance of a declarative, authorable,
verifiable **system format** — see [`DRIFT-SYSTEM-FORMAT.md`](DRIFT-SYSTEM-FORMAT.md). The
procedural generator is a *producer* of that format, not its definition. Note: "fully
determines" is not implementable until `Math.random()` behind `rnd/rndi/pick` (`game.js:15-19`,
43 call sites) is swapped for a seeded PRNG — a Phase 0 prerequisite for this and for §10.2 #9.) Two reasons: (a) "here's a system where you can do a 3-body slingshot in 4
minutes" becomes a thing people send each other; (b) determinism is a test fixture — record
the seed of any failed goal and reproduce it exactly.

---

## 5. Propulsion and Δv

### 5.1 The gun is already a rocket
`BULLET_M = 3 kg`, `BULLET_SPEED = 820 m/s`, hull `260 kg`:
* effective **Isp = 84 s**, **9.52 m/s of Δv per round** (recoil already modelled),
* 10 rounds → 95 m/s, 30 → 285 m/s, 60 → 571 m/s (mass down to 80 kg),
* **hard ceiling at 86 rounds** — you cannot throw more mass than you own.

Nothing new to build: firing aft already accelerates you. What's missing is *ammunition as a
resource* and a HUD that tells you each shot is 9.5 m/s.

### 5.2 Main engine
`THRUST = 265 m/s²` on 260 kg is **27 g** and 68.9 kN (real 17 m crewed module ≈ 20 t; this
hull's areal density is ~1 kg/m², a foil balloon — keep it, it's *why* recoil is felt).
Give it a hydrazine-class tank:

| engine | Isp | exhaust v | tank 130 kg (half the ship) | Δv |
|---|---|---|---|---|
| hydrazine (game default) | 220 s | 2158 m/s | 260→130 kg | **1496 m/s** |
| hypergolic | 320 s | 3139 m/s | same | 2174 m/s |
| LH₂/LOX | 450 s | 4415 m/s | same | 3061 m/s |
| ion (92 mN, `a` = 3.5e-4 m/s²) | 3200 s | 31 390 m/s | 130 kg | **21.8 km/s** — but 713 days of continuous burn; 5 kg buys 609 m/s |

Recommended default budget: **~1300 m/s** (a little under the hydrazine figure, to leave room
for the gun to be *extra* margin the player discovers). Rationale: `v_esc(200 m) = 236 m/s`
and a 400→800 m Hohmann is **36.3 m/s**, so 1300 m/s buys a lot of exploration but a careless
10 burn approach to the star is genuinely expensive.

Note the shape of the table: chemical gives you Δv you can spend now; ion gives you an absurd
budget you cannot spend inside a play session. That asymmetry is real, and a cheap way to make
the engine choice a *strategic* rather than cosmetic decision.

`MAX_BULLETS: 7` is an on-screen cap, not ammo; ammo needs its own counter and both should be
on the HUD as `Δv` (m/s remaining), not "rounds".

### 5.3 Thrust-to-weight, the real version
`TWR = 1` happens at `r = sqrt(mu/a)`:

| thruster | a | TWR = 1 at |
|---|---|---|
| ion (NSTAR-class, 92 mN) | 3.5e-4 m/s² | **136 km** |
| game main engine | 265 m/s² | **157 m** (star surface 120 m → a 37 m hover shell) |
| game engine, `mu` ×3.7 | 265 m/s² | 300 m (180 m shell) |

Two truths the game should teach, because both are real:
* **TWR = 1 is not a point of no return.** Continuous thrust hovers anywhere above the surface.
* **The real point of no return is your Δv ledger.** `v_esc` at 150 m is 260 m/s; if you have
  less than that in the tank, you are on a one-way trip — regardless of how strong your engine is.

This is the exact reason ion probes can orbit but never land, and why Philae bounced off 67P
(`v_esc` ≈ 1 m/s, harpoons failed). Both are goal text waiting to be written.

---

## 6. HUD: instruments, not answers

The whole aesthetic thesis of DRIFT is *the math is the spectacle*. (The full
mission-computer concept — panel, slingshot overlay, system scan, assisted
flight — is elaborated in [`DRIFT-COMPUTER.md`](DRIFT-COMPUTER.md); every piece
of it reuses §6.1's propagate-a-clone kernel and consumes §6.2's noise, never
ground truth.) Instrument cluster, in priority order:

| instrument | reading | why it matters |
|---|---|---|
| **Accelerometer** | `0.00 g` while coasting at any depth; `27.0 g` on burn | **the equivalence principle, made visible.** This is the single best teaching element in the game and answers the question every player silently asks: why don't I feel gravity? |
| **Local g** | `\|Σ μᵢ r̂/r²\|` in m/s² and in g | 40.6 m/s² = 4.1 g at 400 m. Direct, intuitive danger gauge. |
| **Orbital energy** | `ε = v²/2 − Σμ/r` | **negative = bound.** The one number that answers "can I leave?" Display as BOUND/ESCAPING plus `v_esc` at your radius. |
| **Δv remaining** | m/s, and per-shot cost | the score (§5) |
| **Tidal stress** | `2 μ L / r³` across the 17 m hull | 1 g differential at **282 m**, 5.8 g at 157 m. This is your real "don't get too close" readout, and it lands exactly where the interesting orbits are. |
| **Range / range-rate** | distance to target + closing speed, **with injected noise** | range-rate is Doppler, and noise is what makes measurement a *skill* (§7.2) |
| **Warp factor** | big type | because warping through a contact is a lie |
| **Prediction arc** | integrated copy of the state | see §6.1 |
| **Ledger** (already exists) | Σp, ΣKE | already in the build; add Σ PE and total E |

### 6.1 Prediction by integration, not by closed-form algebra
Do **not** hand-roll a Kepler propagator under time pressure — my first attempt produced NaN
at e = 0 and my first precession test disagreed with theory because of a softening bug.
Instead: **clone the state and run the same 120 Hz integrator forward**. 3 s of look-ahead is
360 force evaluations — negligible — and the arc agrees with the sim *by construction*, which
means it stays correct under sandbox changes (different exponent, different `J2`, warp). This
is the same trick real mission navigation uses for short-horizon prediction.

Verified payoff: from a circular orbit at 400 m, a bullet flies 1228 m in 1.5 s and lands
**16 m off the straight line**; at r = 250 m, 31 m. So "lead your shot" becomes arithmetic the
player can check against their own arc.

### 6.2 Instrument noise is a feature
Real radio science: Doppler to mm/s, ranging to metres. Model it: readings carry
`±(0.1–2)%` noise that shrinks as you average, and the logbook keeps *your* fitted values.
Then "measure μ to 1%" is a real activity rather than a menu lookup.

---

## 7. The mission/goal system

Design rule: **every goal is a measurement with a tolerance and a real reference value.**
Grading is automatic because the sim can compute ground truth; the player is graded on how
close their *logged* number is to the *true* one. Tiers: `PASS` (within tolerance) and
`PRECISION` (within tolerance/5) for the completionists.

### 7.1 `MEASURE THE PRIMARY` — Kepler III
Time one circular orbit, log `a` and `T`, fit `mu = 4π²a³/T²`.

| instrument quality | error model | achievable precision |
|---|---|---|
| stopwatch by eye | ±2% a, ±3% T | 3.9% |
| HUD ruler + watch | ±0.5%, ±0.5% | 0.8% |
| averaged over 5 orbits | ±0.2%, ±0.2% | 0.3% |
| Doppler range-rate | ±0.1%, ±0.02% | 0.1% |

Teaching content (real): **`dμ/μ = 3·da/a + 2·dT/T`** — distance dominates 3×, which is exactly
why real missions measure range-*rate*. Tolerance: `PASS` within 5%, `PRECISION` within 1%.

### 7.2 `THE PRIMARY IS NOT A POINT` — the discovery goal
**This one is free and it is the best idea in this document.** Because the field is softened
(`μ/(r² + R*²)^{3/2}`), a naive point-mass Kepler III fit comes out **low**, and the error
grows as you get closer:

| orbit radius | fitted μ vs true | error |
|---|---|---|
| 4000 m | 6.49e6 | −0.1 % |
| 1000 m | 6.36e6 | −2.1 % |
| 400 m | 5.71e6 | **−12.1 %** |
| 300 m | 5.20e6 | **−20.0 %** |
| 200 m | 4.10e6 | **−36.9 %** |

That is precisely how real gravity science discovers a primary is **extended** and measures its
`J2`. So a 20% disagreement is not a calibration failure — it's a **finding**. Goal: *"measure
μ from two different orbits and prove the primary has a radius."* Ground truth is `R* = 120 m`;
the player's fit should imply something near it. Nothing new to implement: it falls out of the
force law you already need.

### 7.3 `CAVENDISH` — measure an asteroid's mass
Two rocks, no star, released at rest:

| separation | initial accel | contact in | recovered μ with ±0.3% timing |
|---|---|---|---|
| 260 m | 6.76 m/s² | **3.4 s** | 0.2% off |
| 400 m | 2.86 m/s² | 6.6 s | 0.2% off |
| 1000 m | 0.457 m/s² | 26.0 s | 0.2% off |
| 2000 m | 0.114 m/s² | 73.5 s | 0.2% off |

The real Cavendish measured 6.7e-11 N at ~1e-7 m/s² and waited minutes for a torsion swing.
At `G×1e6` you get 5.7 m/s² and a 3 s plunge — the same experiment, now a game.
Goal: *"measure this body's mass and radius; report its density, and classify it."* (Density
then feeds the material taxonomy in §8.)

### 7.4 `GRAVITY ASSIST` — steal momentum from something moving
The lesson: **a flyby of the (near-static) primary is net zero in its frame.** You must assist
off a body that is already moving. Rock `mu = 2.29e5 m³/s²`, surface `v_esc = 82 m/s`:

| impact param b | v∞ | deflection δ | max Δv gained (v_body 130 m/s) | rock slows by |
|---|---|---|---|---|
| 200 m | 200 m/s | 3° | 7 m/s | 5.6e-7 m/s |
| 200 m | 60 m/s | 35° | 79 m/s | 6.0e-6 m/s |
| 150 m | 40 m/s | 87° | **179 m/s** | 1.4e-5 m/s |
| 120 m | 25 m/s | 144° | **247 m/s** | 1.9e-5 m/s |

**Slow-and-close is worth 35× fast-and-far** — that is the whole puzzle, and it is
counterintuitive to players who think speed = energy. Goal: *"gain 150 m/s from a single
flyby with a Δv expenditure under 5 m/s."* Bonus goal: *"prove the rock lost the momentum"* —
the recoil is 1e-5 m/s, and the ledger already prints Σp, so it is checkable in principle.
Stretch goal: a **multi-body assist chain** (real: Voyager).

### 7.5 `KESSLER CASCADE` — cause a cascade with N bodies
The Kessler syndrome is a real named phenomenon and it's measurable here: count bodies over
time, fit the growth. Real collisional cascades follow a power-law size distribution
(**Dohnanyi equilibrium: differential dN/dD ∝ D^-3.5, cumulative D^-2.5**).

Your `fracture()` splits into 2–3 volume-conserving children — **self-similar fragmentation**,
whose cumulative slope is **exactly 3.0** (derivable: `D_f = ln k / ln k^{1/3} = 3`). So the
game is predictably, explainably *fragment-rich* relative to collisional equilibrium.

Goal: *"shatter one 68 m body and log the size distribution; report the cumulative slope."*
Reference: self-similar 3.00, Dohnanyi 2.50. Grading compares to whichever the mode declares.
Second goal: *"grow the population to N=60 bodies within T seconds from a single round."*

### 7.6 `BETA` — the DART experiment (highest-value new mechanic)
Right now `fracture()`'s 18–28 chunks are **massless cosmetics**, and the 2–3 physics children
are spawned to conserve momentum exactly (the suite asserts it). So the game's measured
**momentum enhancement factor β is exactly 1.00.**

**DART measured β = 3.6 ± 1.0** — precisely *because* ejecta carry momentum away. Give the
chunks real mass and β becomes a *measured number*:

| target material | Q*D (J/kg) | ejecta mass from a 1.01 MJ round | β |
|---|---|---|---|
| rubble pile | 1.8 | 5.6e5 kg | ~1.9e4 |
| regolith | 5e3 | 202 kg | **7.7** |
| basalt | 3e4 | 33.6 kg | **2.1** |
| iron | 3e5 | 3.4 kg | 1.11 |

(β is energy-limited, `m_ej = E/(Q*D)` — my first estimate was five orders of magnitude too
big until I imposed that.)

Real anchor for the goal text: DART was 580 kg at 6.6 km/s into a **5.4e9 kg** body, giving
Δv = 2.55 mm/s and shortening Dimorphos's orbit by **33 minutes** — and your 68 m rock's mass,
**3.42e9 kg, is the same class**. One round is 2.46e3 kg·m/s, about 0.1% of DART's momentum.
Goal: *"change a moon's orbital period measurably with one round; report β."* Material type
now matters for real: rubble piles amplify, monoliths barely spall.

### 7.7 `EXTREME ORBITS`
* `e = 1.000 ± 0.01` — the parabolic orbit, exactly `v = v_esc`. Clean, measurable, iconic.
* **Lowest periapsis without being destroyed** — Parker-Solar-Probe flavour, gated by tidal
  stress (§6) and, if the thermal knob is on, sublimation.
* **Capture from an unbound approach with a single burn** — real skill, real grading (final ε < 0).
* **Orbit that never repeats** — see §9.

### 7.8 `TROJAN`
Park at L4/L5 of a planet, release the controls, and stay there 60 s with |drift| < 50 m.
Routh's criterion (`mass ratio < 0.03852`) is satisfied at our ratios (0.003), so it genuinely
works. Then the follow-up goal is the real fact: *"why did the L5 one escape?"* (perturbations
from the disk).

### 7.9 `VELOCITY RECORDS` (the cheap addictive layer)
Per-seed records, all automatically measurable: max `|v|` (and *how you got it* — the
signature of a good assist), lowest periapsis, largest cascade, best measurement accuracy,
farthest distance from the primary and back, most momentum transferred to a body heavier than
yourself, longest time at warp without a collision. Records are per-seed so a shared seed is a
shared leaderboard.

---

## 8. Material taxonomy

Real specific fracture energies, and the game's current constant:

| material | ρ (kg/m³) | tensile (Pa) | **Q*D (J/kg)** | mass @68 m | impact velocity to shatter |
|---|---|---|---|---|---|
| rubble pile | 1400 | 3e3 | **1.8** | 1.84e9 | **2 m/s** |
| water ice | 917 | 1.4e6 | 1e3 | 1.21e9 | 55 m/s |
| carbonaceous C | 1400 | 1e6 | 5e3 | 1.84e9 | 122 m/s |
| basalt S | 2600 | 3e7 | 3e4 | 3.42e9 | 300 m/s |
| iron M | 7870 | 2e8 | 3e5 | 1.04e10 | 949 m/s |

`SPEC_STRENGTH = 3.4e5` today is **11× real basalt** and 1.9e5× a real rubble pile, i.e. every
rock is a monolith by default. Assigning materials procedurally (density → mass, which the
player can then *measure*, closing the loop with §7.3) makes taxonomy a discovery activity.

**Spin barrier** `ω_crit² ≈ 4πGρ/3 + 3σ/(2ρR²)`, at `G×1e6`, R = 68 m:

| material | ω_crit | period | rim speed | your `SPIN_MAX`/rock spin |
|---|---|---|---|---|
| rubble pile (Dimorphos-like) | 0.63 rad/s | 10.0 s | 43 m/s | current 6.3 rad/s = **10× over** |
| water ice | 0.87 | 7.2 s | 59 m/s | 7.3× over |
| basalt | 2.11 | 3.0 s | 144 m/s | 3.0× over |
| iron | 3.23 | 1.9 s | 220 m/s | 1.9× over |

Real anchors: most asteroids >200 m sit *under* this barrier; the fastest known spinners are
~2.4 h; DART spun Dimorphos up. Gameplay: spin past the limit and the body **fissions** —
a real law, already triggered by the current spin ranges, and a legal way to make rocks.

**Roche limit** `d = 2.44 R*(ρ*/ρ)^⅓` fluid / `1.26 R*(…)` rigid, with `ρ* = 1.35e4 kg/m³`:

| material | fluid Roche | rigid Roche |
|---|---|---|
| rubble pile | **623 m** | 321 m |
| regolith | 573 m | 296 m |
| basalt | 506 m | 262 m |
| iron | 350 m | 181 m |

All inside the playable zone ⇒ **a drawable Roche ring**, and a checkable law: inside it,
cohesion-0 bodies pull apart; outside, they survive. Shred a 68 m rock at 300 m → 8 fragments
of 34 m, ~7 m/s burst, ~348 m radial spread, then Keplerian shear smears it into a ring in
**~10 s**. That is real ring formation at real scale inside the arena.

**Thermal, kept as a separate knob.** `T_subsolar = T*√(R*/r)(1−A)^¼`; with `R* = 120 m`:

| T* | sublimation (1500 K) | snow line (150 K) |
|---|---|---|
| 2800 K | 418 m | **41.8 km** |
| 5000 K | 1333 m | 133 km |
| 5800 K | 1794 m | 179 km |

A real photosphere puts the snow line far outside the charted region. So: pick the dynamical
scale for gameplay, treat temperature as its own dial, and say so in the sandbox menu rather
than pretending the scales agree.

---

## 9. Sandbox variables that are physics, not decoration

| knob | range | real anchor |
|---|---|---|
| `G_eff` multiplier | 1 – 1e8 | the 1:1000 scaling argument; display as "scale 1:N" live |
| `mu`, `R*`, `J2` | — | §7.2 |
| **force-law exponent** `F ∝ r^{-(2+ε)}` | −3 … +0.2 | **Bertrand's theorem**: only `1/r²` (ε=0) and the harmonic case close every orbit. Everything else rosettes. |
| restitution, friction | 0–1 | accretion vs bouncing |
| `Q*D`, density, material preset | table §8 | real measured values |
| bullet mass / speed, `Isp`, tank size | §5 | rocket equation |
| PR drag, gas drag, radiation pressure | — | real magnitudes are tiny: PR 7.7e-15 m/s², rad pressure `4.5e-6·A/m` — which only matters **below ~1 m**, so add a real **dust population** with true area-to-mass ratios |
| **time warp** | 1–64 | real gravity-science practice |
| CW tidal arena (toggle) | — | §9.1 |
| seed | any int | the shareable universe |

**Caveat to print in the menu:** your softening already precesses orbits. At ε = 0 I measured
**−6.02°/orbit** (theory 0.00) because a softened potential isn't exactly `1/r²`; at ε = 0.05,
+5.69° (theory 9.35). Same mechanism as §7.2. Don't chase "0.00" — the precession is the result.

### 9.1 The Clohessy–Wiltshire arena (best sandbox toggle in the game)
Make the whole arena free-fall on a circular orbit about the primary. Inside it the residual
field is *linear*: stretch radially, squash transversally. The natural relative motion is then
an exact **2:1 ellipse** — I measured 2.01 against theory's exact 2.00. It is **exactly
periodic**, so it has **zero seam artefacts**, and it is literally how real rendezvous and
formation-flying is done. This is the honest replacement for a "gravity arena".

### 9.2 Two ideas I tested and recommend against
* **Summing the primary's periodic images** (to "fix" gravity on the torus): fails. In 2-D the
  force falls as `1/r` while a shell contains `∝r` bodies, so each shell contributes a constant
  — measured 0.005 (n=1), 0.048 (n=10), **0.191 (n=40)**, growing linearly forever. Non-convergent.
* **"The star bends the grid" as gravitational lensing**: deflection `4μ/(c²r)` = **7.2e-13 rad**
  at 400 m (1.5e-7 arcsec); stellar aberration at 300 m/s is 1e-6 rad. Invisible.
  The **honest** version, and a beautiful free visual: a **free-falling test-particle lattice**
  (120 m spacing ⇒ 19×12 = **228 points**, one force eval each). Tidal strain is ~24 m/s per
  second over 120 m at 400 m, so the grid visibly deforms within ~30 s. The grid deforms
  *because physics deforms it* — and that is the textbook falling-lattice picture.
* **Ion storms pushing rocks**: plasma dynamic pressure at 1 AU gives **6.98e-9 m/s²** on the
  hull = 0.00000% of the well; Lorentz on charged dust ~2e-6 m/s². Rocks are neutral. A storm
  should attack your **instruments** instead (surface charging → arcing, single-event upsets,
  comms scintillation): make the HUD *lie*, drop the prediction arc, and let charged dust move
  in ways boulders don't. All of that is real, and "trust your instruments" is a better
  mechanic than "trust your thrusters".

---

## 10. Code plan and test strategy

Module layout, region layering and the split plan are engineering-facing and live in
[`DRIFT-ARCHITECTURE.md`](DRIFT-ARCHITECTURE.md). The declarative, authorable system format
(elements, material ids, sandbox dials, load-time stability validation, the three load tiers)
lives in [`DRIFT-SYSTEM-FORMAT.md`](DRIFT-SYSTEM-FORMAT.md) — Phase 3's generator emits it, it
is not the generator's private representation. This section covers what the *physics* work
touches; `node dev/regions.js` enforces the layering the phases below depend on.

### 10.1 What stays, what changes
Unchanged: `Body`, `testPair`, `solveContact`, `projectPositions`, `broadphase`, `fracture`,
the whole Arena mode, and the 52 assertions. `game.state` is a plain string machine
(TITLE/READY/PLAY/PAUSE/OVER) in regions `40:state`–`50:lifecycle`, so a mode switch is one
extra field, and `spawnField(n)` in `50:lifecycle` is the single spawn entry point System mode
replaces. (References below are by region id, not line number — line numbers go stale every
time the file grows.)

Add, in order:
1. `MODE` selector; camera `{pan, scale}` in the render path only — it gets its own band
   (`05:camera`) so render can read it without creating a backward edge.
2. `star` as a real `Body` + softened kick + **equal-and-opposite** reaction (verified:
   momentum relative error **2e-14**). A one-way fixed star fails **5 of the first 13**
   existing assertions.
3. Gravity block: Plummer softening `μ/(r² + R*²)^{3/2}`; raw deltas (no `wrapDelta`) in
   System mode; **interaction cutoff** `< min(W,H)/2` if gravity is ever enabled in Arena.
4. Rails: Kepler elements + a `solveKepler` (Newton, 4 iterations is plenty at our e).
5. Δv/propellant; gun Δv bookkeeping.
6. Instruments + noise + logbook.
7. Warp (substep loop) — do it *last* in the physics chain, not first, or it interacts with
   the CCD-ish contact handling.

### 10.2 Test edits (the full list)
* `bodies()` in `dev/physics-test.js` must include `star`, or the momentum tests fail **even
  though the physics is right**.
* `energy()` → `KE + Σ −G m_i m_j / r`; threshold `1e-12` for gravity-off modes, `~1e-2`
  for gravity-on (semi-implicit Euler on a 1/r² field has bounded-but-nonzero energy drift;
  measured 0.16–0.5% over 12 periods).
* `position = x₀ + v·t` stays gravity-off.
* **`BODY_CAP` trimming splices the tail of `world.rocks` = silently deletes mass.** With
  gravity on, **merge instead of delete**, or every momentum test breaks.
* New assertions to add (all now cheap and all real):
  1. L drift < 0.1% over 300 s on a circular orbit at 1 km, open world (measured 0.0000%).
  2. Closed-form vs integrated: ε = 0 orbit returns to periapsis within tolerance.
  3. Flyby momentum: ship's gain equals rock's loss to 1e-12 relative.
  4. Kepler III recovery from a scripted orbit within 1% (measured 0.1–0.8%).
  5. β: total ejecta + fragment + recoil momentum equals the round's, and β > 1 when
     ejecta have mass.
  6. Cavendish: recovered μ within 1% at 4 separations (measured 0.2%).
  7. Roche: a cohesion-0 body inside `d_Roche` fragments; outside, it survives.
  8. Spin barrier: a rubble pile above ω_crit fissions; below, it does not.
  9. Determinism: same seed ⇒ same first 10 000 steps, hash-equal.
  10. Conservation only asserted while all bodies are inside the charted ring (boundary policy).

---

## 11. Phased build

| phase | deliverable | proves |
|---|---|---|
| **0** | mode switch + camera pan/zoom, no gravity, Arena untouched | the feel of flying in an open field, and that nothing broke (52/52) |
| **1** | star as a `Body`, softened kick, reaction, raw deltas | **L drift 0.0000%** at 400/1000/2000 m (already measured) |
| **2** | Δv/propellant, gun-as-rocket, HUD instrument cluster | the equivalence-principle readout, and that 1300 m/s is enough to have fun |
| **3** | rails + procedural gen + warp; seeded system | a 4-body system stable for 1 simulated year, and 600 free bodies at 120 Hz |
| **4** | instruments + noise + logbook + grading; goals 7.1, 7.2, 7.3, 7.4 | a player can *measure* the system and be graded on it |
| **5** | massive ejecta → β; cascade; Roche ring; spin fission | goals 7.5, 7.6, and the material system |
| **6** | dust, storms-as-instrument-failure, free-falling lattice, CW arena | the aesthetic layer, safely last |
| **7** | ship's computer Mk I: Lambert course plot, coast autopilot, encounters overlay (`computer.js`, band 45) | a plotted transfer that the §6.1 integrator confirms; Δv-feasibility honest (COMPUTER.md §5) |
| **8** | social I: claims + naming rights + daily seed via thin BaaS client (`social.js`, band 46) | a first-to-measure claim survives reload and shows on another machine's same seed — offline-first, never an input to the sim (GAMIFICATION C2/C3) |
| **9** | social II: presence, ghosts, seed chat | others visibly *out there*; ghosts are render-only and absent-network changes zero pixels (C2) |
| **10** | ship classes (CFG presets: mass/Isp/noise/thrust) | different optimal paths on one seed; challenges stay class-normalized (C6) |

Ship after phase 3 at the latest: that's the point where the game is a different game, and
phases 4–5 are pure content on top of a proven core. Phases 7–10 are the
soft-ship layer — each optional-on-top by construction (offline-first, no
physics writes); integration decisions and guardrails in
[`DRIFT-GAMIFICATION.md`](DRIFT-GAMIFICATION.md) §7.

---

## 12. Risks / open questions

1. **Pacing is the real risk.** A 10-minute orbit is dull; warp helps but a player who hates
   waiting will hate this. Mitigation: make the *interesting* region (10–80 s periods, r < 1 km)
   the default field of view, and treat the outer system as a destination, not a commute.
2. **Is `G×1e6` ever turned off?** If a player sets it to 1, rocks have no gravity and the
   sandbox becomes the old game. Fine — but the menu should explain that `G×1e6` *is* the
   1:1000 scale model, so it reads as a physical choice rather than a cheat.
3. **Rails vs free bodies is a physics lie with a gameplay cost**: a rail planet won't feel your
   slingshot. Optional "reactive rails" (planet gets the recoil but is re-projected onto its
   element set) keeps momentum honest without N-body cost — worth prototyping before phase 3.
4. **Warp + contacts**: warping through a collision is wrong, and the fix (suspend warp near
   contacts) will feel restrictive to some players. Needs a playtest.
5. **Grading a measurement the sim already knows** risks feeling like homework. Mitigation:
   the reward must be *capability* — accurate μ unlocks accurate prediction arcs, so better
   measurement literally makes the game easier. Never reward with a badge alone.
6. **Mobile**: at 390×844 the old seam was 195 m. System mode mostly escapes this (no seam),
   but zoom+pan on touch and an instrument-heavy HUD are a real design problem; the touch
   overlay from `a9a34b5` will need a second layout.
7. **Unbounded float coordinates** are fine to 4e6 m; if the system ever grows past ~1e7 m,
   revisit camera-relative maths before touching rendering.
