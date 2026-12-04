# DRIFT // the ship's computer

Design addendum (2026-12-04, architect chat). Covers four riffed features —
**computer panel, slingshot overlay, system scan, assisted flight** — and maps
them onto the existing phase ladder. No phase owns this yet; §7 is the
placement proposal. This doc adds **zero new physics**: everything here is a
client of what Phases 2–4 already build.

Citation style: `(§x)` = `DRIFT-SYSTEM-DESIGN.md`; `(ledger)` = `STATUS.md`
shipped state at `phase-1-done`; **"TBM"** = to be measured at implementation
— claimed budgets get a probe, house rule.

## 0. What the computer is — and the one rule

DESIGN §11's progression sentence: *"the reward must be capability — accurate
μ unlocks accurate prediction arcs."* That sentence **is** the ship's computer,
written before we had a name for it. `44:instruments` is its reserved band
(ledger: `instruments.js` lands Phase 2 as the instrument cluster).

> **The rule: the computer may compute, it may never read ground truth.**
> It consumes the same noisy instrument stream the player consumes (§1 premise
> *"discoverable, not declared"*, §6.2 noise). `body.mu` is invisible to it.

Every feature below passes this filter or dies. It's what keeps a "pretty Trek
panel" from quietly deleting the game's premise — and what makes the Trek
panel *better*: a computer that is confident, slightly wrong, and verifiable
against your logbook is diegesis, not a bug (§6 storms, §2.3).

## 1. Compute budget — the only cost question, answered up front

The mechanism everything reuses is §6.1, already verified: **prediction =
clone state, run the same 120 Hz integrator forward**; 3 s look-ahead = 360
force evaluations, "negligible," agrees with the sim *by construction* and
stays correct under sandbox changes, warp included. The computer is this trick
with forks:

| feature | evaluations/frame | when | anchor |
|---|---|---|---|
| player prediction arc (P2) | 360 | always in SYSTEM | measured (§6.1) |
| slingshot overlay, ~6 candidates × 3 Δv fan angles × 3 s | ~6 500 | **only while panel open** | TBM (probe: frame time panel-open vs closed) |
| scan fits | batch, on demand | on scan commit | TBM |
| course plot (Lambert) | iteration, ~sub-ms | on plot commit | TBM |

Pairwise gravity at 52 bodies is ~1 300 pair evals/frame pre-broadphase
(ledger phase-1: broadphase caps actual work), so the overlay ≈ one extra
gravity pass per frame, panel-open only. Comfortable — but the probe is part
of the feature, per house rule.

All computer math is a **pure function of sim state + measurement history**:
no `Math.random` inside filters (noise injection already rides the seeded
stream, 0a). Determinism net (0a/1 replay hashes) covers it for free.

## 2. The panel

### 2.1 Aesthetic target: LCARS, not a spreadsheet
One `COMPUTER` control (key + touch affordance) opens a read-dense panel:
big rounded numerals, chunky chromatic bars, diagonal-cut labels. Two reasons
it fits *this* game rather than being set dressing: (a) §6's cluster is
already eight derived readouts — the panel is their room, not new furniture;
(b) the aesthetic sells the fiction that you're a *survey vessel with
instruments*, which is exactly the fantasy §7's measurement goals are playing.

### 2.2 Layout, three views
- **NAV** — §6 cluster: accelerometer (0.00 g / 27.0 g — the equivalence
  principle, §6's "single best teaching element"), local g, ε = v²/2 − Σμ/r
  with BOUND/ESCAPING + v_esc, Δv remaining (§5: Isp 84 s, 9.52 m/s per gun
  round, ~1 300 m/s budget), tidal stress across the 17 m hull (1 g at 282 m,
  5.8 g at 157 m), range/range-rate with noise, warp factor in big type.
- **ENCOUNTERS** — the slingshot overlay (§3), as a sorted table + on-canvas
  ghost arcs from the camera band.
- **SURVEY** — the scan view (§4): fitted elements per body, confidence
  intervals, and *your* logbook values beside *the computer's*.

### 2.3 The honesty tension, resolved
LCARS always *looks* certain; our premise says fitted values carry error
(§6.2). Don't flatten it — **make confidence a rendering**. The computer shows
its estimate ± its own interval; the logbook keeps yours; grading is on yours
(§7: PASS within tolerance, PRECISION within tolerance/5, against ground
truth the sim knows but neither you nor the computer can see). Then the Phase-
6 ion storm ("make the HUD *lie*", §9.2) hits the panel hardest and best:
during an electromagnetic storm the computer gets confidently wrong — dropped
prediction arc, corrupted fits — and "trust your instruments" (§9.2's own
conclusion) becomes a panel mechanic, not a slogan.

## 3. Slingshot overlay (ENCOUNTERS)

Mechanism: §6.1 arc, forked. For each candidate body with real pull at the
ship — threshold: its acceleration ≥ ~1 % of primary pull at your position,
so the primary plus any massive rocks qualify and pebbles don't — propagate
the ship state under a small Δv fan (prograde / ±30°) and report what mission
planners actually report:

```
body | CPA distance | time to CPA | deflection | Δv to intercept
```

This is patched-conic scouting — what real navigators do — and the overlay
teaches the game's deepest §7.4 lesson *for free*: a flyby of the near-static
primary is net-zero in its frame (|v| conserved at infinity; the 1e-12 flyby
assertion and ε-conservation are already in the physics suite, ledger), so
real assists need a *moving* donor. The Δv-to-intercept column is the honest
"what is my ship mathematically capable of, right now" (§5's budget as an
inequality), before upgrades exist to change it.

**Placement note (this corrects the chat riff):** the overlay needs *other*
massive bodies, and SYSTEM is primary + hull until Phase 3's generator fills
the chart (ledger open thread). Single-body SYSTEM already shows this as the
plain prediction arc (P2). So: **overlay = post-P3**, folded into P4's
instrument panel window. Cheap after P3; pointless before it.

## 4. Scan — real methods, real data, real payoff

"Actually scans the system like an exploratory vessel" is satisfiable
literally. Real astronomy's toolkit, in the order a vessel would use it:

| step | method | real pedigree |
|---|---|---|
| track a body: bearings over time | three-angle **Laplace** (uniform) / **Gauss** (method of the chord) | how Pallas/Ceres/Pluto were found; standard OD starters |
| refine | least-squares conic/Kepler fit to the track | standard OD; converges from Laplace/Gauss seeds |
| primary μ | **Kepler III**: μ = 4π²a³/T² | §7.1, already a goal |
| an asteroid's mass | Cavendish free-fall pair | §7.3, already a goal — the *ship* can run it automatically if you hold station |

Inputs are **instrument readings only** (§0 rule): noisy bearings/range-rate
from band 44, same floor the player fights (§6.2, ±0.1–2 % shrinking with
averaging). So scan quality is a function of *your behaviour* — closer,
longer, quieter passes fit better — which converts exploration into the
reward loop without inventing a single new mechanic. `dμ/μ = 3·da/a + 2·dT/T`
(§7.1) means the computer *prefers range-rate-heavy passes*, like real radio
science does; that preference is teachable content for free.

**The payoff scan is §7.2's**: fit μ from two altitudes, watch the low-altitude
fit come out *low*, conclude the primary is extended. Design table says
−12.1 % at 400 m, −36.9 % at 200 m — those were computed with design-time
`R* = 120 m`; **the shipped profile uses per-pair softening `R* = r_A + r_B`
with `STAR_R = 500` (ledger: star dial)** so the error-vs-r curve must be
re-measured against shipped CFG (evidence-script style) before the SURVEY view
quotes numbers. The *phenomenon* is untouched — it falls out of the force law
Phase 1 shipped — only the table's digits are stale.

Scan is therefore **Phase 4's data pipeline with a button on it**, not a new
system: P4 builds instruments + noise + logbook + grading; the scan automates
the fitting half of the same loop, and both the player and the computer are
graded against the same hidden truth.

## 5. Assisted flight — burns manual, coasts computer

The realism instinct is correct: nobody "flies" a transfer. Probes run
autonomous guidance on ground-plotted trajectories; Apollo was assisted
end-to-end with humans reserved for phases where judgment beat arithmetic.
Games need agency, so split it exactly along the real mission profile:

```
burns  → manual      your Δv, your timing, your funeral     ← the gameplay
coasts → computer    station-keeping, attitude, timelapse   ← the tedium it removes
```

Three real kernels, each small:

- **Course plot** — **Lambert solver** (Izzo 2005 universal-variable, ~50
  lines, dependency-free, deterministic): destination + departure state →
  the two-burn trajectory and its Δv cost. Feasibility is the inequality the
  player asked for: Δv_required ≤ Δv_remaining **and** the integrated arc
  (§6.1 — never trust the two-body proposal alone; it ignores third bodies
  and the softening) misses nothing. This is mission-control practice:
  patched-conic guess, numerical check, then fly.
- **Coast assist** — PID station-keeping and attitude: tiny impulses, each
  drawn from the real Δv ledger. Autopilot is never free; over-eager gains
  visibly eat margin, which is both realistic and readable.
- **Actuation rule** — the computer **writes synthetic input, never physics
  state**. Autopilot demand flows through the same control-force channel
  step() (§60) reads from the player's keyboard — architecturally the
  autopilot *is* a second pilot, and the determinism + band-DAG arguments
  become trivial.

**Naming hazard, resolved:** "warp" is already spent on *time acceleration*
(§9 sandbox: 1–64×, real gravity-science practice; Phase 3's `warp.js`).
Don't rename it — combine into the intended loop: **plot → burn → time-warp
the coast → wake near arrival.** That is literally how both real missions and
KSP veterans run transfers, and "warp" keeping its time-dilation meaning is
the honest choice in a game whose thesis is *the math is the spectacle*.

## 6. Upgrades = the sanctioned capability ladder

DESIGN §11 line 593 again: reward is *capability*, not numbers. The computer
is where that sentence lands mechanically:

| tier | unlocks |
|---|---|
| 0 (as-built, P2/P4) | arc, cluster, manual everything, OD by hand |
| 1 | encounter overlay (more candidates, longer horizon), scan automation |
| 2 | course plot + feasibility, better noise floor / faster fits |
| 3 | coast autopilot authority; burn-timing callout (it still won't pull the trigger) |

Every tier is *better instruments and less drudgery* — none of them plays the
game. Tiers are Phase-7+ gamification; the seam (a `computer.tier` int read
by the panel) is cheap to leave open from day one.

## 7. Phase mapping

| idea | lands | why |
|---|---|---|
| panel/cluster frame (NAV) | **Phase 2** — already specced as "instrument cluster"; panel is its container, no creep | Δv readouts need a home in P2 regardless |
| slingshot overlay (ENCOUNTERS) | **Phase 4 window, post-P3** | candidates don't exist until the generator (ledger) |
| scan (SURVEY) | **Phase 4** — it *is* P4's pipeline + a button | noise/logbook/grading all live there |
| course plot + coast autopilot | **new Phase 7 candidate**, after 4 | needs P2 (Δv), P3 (long-horizon rails/warp), P4 (fit culture) |
| storms make the computer lie | **Phase 6** | §9.2's instrument-failure mechanic, best target |

## 8. Module placement (DAG-safe by construction)

```
band 44  instruments.js   sensors: reads physics, never mutates (P2, specced)
band 45  computer.js      OD + overlays + planner: reads 44 + read-only state,
                          writes ONLY synthetic ctrl demand via the input path
```

- 45 < 60 (`step.js`): step reading ctrl demand from the computer is a
  **forward** edge; 45 reading instruments/physics is forward; nothing reads
  45 upward. `imports.js` enforces the same assertions instruments got
  (sim-read-only; importers = view/state/step-ctrl only).
- Panel rendering stays in `view.js` (band 70/71 reads 45), camera ghost arcs
  via `05-camera` — all forward, all precedented by 0b/1.
- Module budget: 2300/2400 at phase-1-done (ledger) — `computer.js` is
  ~250–350 lines (planner + OD + panel state), which trips the 2400 trigger.
  Fine: ARCH §5's trigger says act, and post-P3 there is no file:// reason
  not to raise the cap deliberately with a recorded sentence. Flag it in the
  landing phase's prompt, don't let it ambush one.

## 9. Open questions (decide in the landing phase, one sentence each)
1. **Lambert honesty**: two-body proposal inside an N-body softened field is
   a guess — accept with integrated check (§5), or re-solve on the rails
   (P3) when they exist?
2. **OD observability**: bearings-only Laplace needs the *target* lit or
   active; do passive scans need range-rate (a "ping" that costs
   attention/station-keeping Δv)? Affects what "good scan behavior" means.
3. **Autopilot override**: any player input instantly disengages (KSP
   convention), or authority tiers (computer tier ≥ 2 allows hands-off
   transfers)?
4. **Touch**: panel is read-dense; thumb-band treatment like `drawHUD`'s
   (ledger 0b) or a collapsed mobile layout?

## 10. Explicit non-goals
- No FTL, no "warp drive" — the word stays honest (§5).
- No ground-truth reads by anything diegetic (§0).
- No combat AI / traffic / NPCs; the computer flies *your* boat.
- No new physics: if the panel wants a number physics doesn't have, the
  number is wrong, not physics.
