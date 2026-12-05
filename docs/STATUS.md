# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-04 (rev 5) · branch `system-mode` · tree clean after closing commit

## Phase: **1 complete — star as a real Body + softened gravity landed (`src/gravity.js`, band 22). Phase 2 (Δv/propellant + gun-as-rocket + instruments) is NEXT**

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
| ✅ | **1** — star as a real `Body` + Plummer-softened N-body gravity (`src/gravity.js`, band 22); equal/opposite reaction, raw deltas, open-chart SYSTEM boot; 11 modules (this commit, tag `phase-1-done`) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [x] **0-S** — physical split into `src/*.js` + static server ← done 2026-12-03
- [x] **0b** — `MODE` selector + camera pan/zoom in `src/05-camera.js` (band 05) + viewport-struct cut ← done 2026-12-03
- [x] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas (band 22 → `src/gravity.js`) ← done 2026-12-04
- [ ] **2** — Δv/propellant, gun-as-rocket, instrument cluster ← **NEXT**
- [ ] **3** — `34:sysformat` validator → `32:gen` generator → rails → warp (`sysformat.js`, `gen.js`, `rails.js`, `warp.js`)
- [ ] **4** — instruments + noise + logbook + goals 7.1–7.4 (`instruments.js`, band 44)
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

## Deviations from plan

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

- **Follow-cam policy deferred (this chat).** Phase 1's prompt asked to
  *decide* ship-chase vs free-look; the honest answer is that the camera
  already works (0b) and gravity doesn't change that. Phase 2 should pick
  the default when the instrument HUD lands — a SYSTEM follow/lock toggle
  (key) is the obvious first cut. Boot is free-look centered on the bary.
- SYSTEM has no rocks yet (boot is primary + hull). That is intentional
  (disk-mass rule, see above); the seeded generator (Phase 3, `gen.js`)
  is what fills the chart, and Phase 1's seed-independence tripwire flips
  the day it lands.
- Cross-browser: ESM/http verified in Chromium only (unchanged). Re-check
  Firefox/Safari at deploy time.
- `DECLARED_UPBANDED` (5) can still shrink: the `sfx` trio is the bulk.
- Seed-only replay ≠ save file yet: needs the input sequence + fixed audio
  state (unchanged from 0a/0-S).
- FORMAT §10 questions — decide in Phase 3 (manifest cap, moon depth,
  prediction arcs).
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

`imports 21/21 · physics 76/76 · browser 96/96`. Gravity is a no-op for
ARENA: replay hashes reproduce exactly (`20261203 → 9847ffe8`,
`987654321 → 2ec95536`). Physics §14 (measured, not claimed): L drift
**0.0000%** over 300 s @ 1.2 km; flyby pair ΣΔp **1.2e-14** relative with
ε conserved to 1e-3; Cavendish μ recovered **0.004%** worst at 4
separations; total-energy band **0.145%** (< 1%) where KE alone swings
70.2%; equal/opposite star recoil to **1e-12**. Browser §12: the primary
boots as a Body, μ* = 6.500e6, camera boots scale 0.3 pan (0,0) harness-
visible, and 8 s of *real rAF* keeps the scripted hull bound at r ∈
[1200.0, 1200.1] m with L drift 0.00000%. Module total 2300/2400.

## NEXT-PROMPT → Phase 2 (paste into a fresh conversation)

> **DRIFT Phase 2 — Δv/propellant + gun-as-rocket + instrument cluster.**
> Engine = 11 ES modules (`cfg 00-02 · 05-camera 05 · bodies 10-14 · solver
> 20 · gravity 22 · world 30 · state 40-50 · step 60 · view 70-71 · audio
> 80 · main 90-91`), DAG + harness surface enforced by `node dev/imports.js`
> (21 assertions; run after every edit). `docs/STATUS.md` is the state
> ledger; `docs/DRIFT-SYSTEM-DESIGN.md` §5 (propulsion/Δv) and §8.2
> (instruments) are the spec. Deliverable per DESIGN §11: **Δv/propellant,
> gun-as-rocket, HUD instrument cluster** — proves the equivalence-principle
> readout (accelerometer reads 0.00 g coasting at any depth, 27 g on burn)
> and that ~1300 m/s of Δv is enough to have fun. Rules: (1) Δv is a
> *budget* spent by both the main engine and the gun (§5: Isp 84 s, 9.52
> m/s Δv per round — recoil is already modelled, so the gun is a rocket by
> momentum, book it as Δv not "rounds"); tank ~130 kg = half the hull mass;
> recommended budget ~1300 m/s (§5). (2) New state lives on `game`/`ship`
> (property writes, not foreign `let`) — band 40 owns the ledger; a new
> band-44 `instruments.js` (imported by view/state only) reads physics,
> never mutates it (ARCH §4 rule 3). (3) The accelerometer must be a real
> derived quantity — proper acceleration = |non-gravitational force|/m, so
> it reads 0 in free fall (gravity is not a force you feel) and full g on
> thrust; assert this in physics-test with a gravity-on coast (use the
> band-22 pass you now have). (4) ARENA must stay byte-unchanged: Δv/instruments
> are SYSTEM-gated the way gravity is; the ARENA replay hashes 9847ffe8/
> 2ec95536 and the 52→76 physics suite stay green. (5) New physics
> assertions from DESIGN §7 (goals 7.1–7.4 groundwork) + §8.2: Δv ledger
> conserved (tank + spent = budget), gun round costs 9.52 m/s, Tsiolkovsky
> within a few % for the engine, accelerometer 0 g coast / burn g correct.
> (6) HUD: cluster is instrument furniture (band 71); respect the touch
> thumb-band lift already in `drawHUD` (`TOUCH.on`) and keep the HUD
> pixel-stable probes honest. Exit: all three suites green (imports 21+,
> physics 76+, browser 96+ with a SYSTEM Δv/instrument assertion),
> STATUS.md updated (checkbox, deviations, NEXT-PROMPT Phase 3 = rails +
> seeded gen + warp: `sysformat.js`/`gen.js`/`rails.js`/`warp.js`, band
> 32/34, which flips the seed-independence tripwire), one commit, push,
> tag `phase-2-done`. Groundwork note: band 44 (`instruments.js`) is new
> real estate — add it to `imports.js` EXPECTED + band map + harness list.

## (archived) NEXT-PROMPT → Phase 1 — done, this commit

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
