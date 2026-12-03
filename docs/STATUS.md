# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-03 (rev 4) · branch `system-mode` · tree clean after closing commit

## Phase: **0b complete — MODE + SYSTEM camera landed. Phase 1 (star as Body + gravity) is NEXT**

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |
| ✅ | **0a** — seeded mulberry32 PRNG, `#seed=NNNN` pin, determinism assertions (`b60dc60`) |
| ✅ | hosting pivot recorded — static http(s), ARCH option B permanent (`0b59458`) |
| ✅ | **0-S** — `game.js` → 9 ES modules in `src/`, `dev/imports.js`, `dev/serve.js` (`30ec8f6`, tag `phase-0s-done`) |
| ✅ | **0b** — `MODE` selector + band-05 camera (`src/05-camera.js`); viewport struct cut into `view.js`; 10 modules (this commit, tag `phase-0b-done`) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [x] **0-S** — physical split into `src/*.js` + static server ← done 2026-12-03
- [x] **0b** — `MODE` selector + camera pan/zoom in `src/05-camera.js` (band 05) + viewport-struct cut ← done 2026-12-03
- [ ] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas (band 22 → `src/gravity.js`) ← **NEXT**
- [ ] **2** — Δv/propellant, gun-as-rocket, instrument cluster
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

## Deviations from plan

- **0b's prompt expected `#touch`-style coexistence; it was broken pre-0b**
  for any comma-combination (`#seed=1,#touch` silently failed) for the same
  literal-`#` reason. Fixed in the parser rather than papered over — the
  prompt's own rule 3 demanded the three coexist.
- **The pixel-unchanged assertion is in-page, not golden-file.** Measured
  (probe): a frozen frame is byte-stable *within* a page across frames and
  across fresh launches **only as the first page**; a second page in one
  browser process can render a subtly different frame. A cross-process
  golden would flake; an in-page compare cannot, and the cross-commit
  claim lives in the probe's recorded numbers instead of a binary.
- **The HUD clock is now frozen by the probes too** — its tenths digit is
  wall-clock luck across separate loads (worth 61 px / delta 87 when it
  disagrees); inside one page it is constant, so the suite never sees it.
- **`updateCameraInput(dt)` lives in `state.js`, not `main.js`** — input
  owns the pointer; band 05 owns the math; the loop calls one function.
  `__drift` exposes `mode` + `camera` instead of a camera-reset verb: the
  harness asserts on state, and ARENA's re-pin is self-healing.
- **ZOOM_MIN 0.05 / ZOOM_MAX 8, EDGE_PX 28, EDGE_SPEED 1600, ZOOM_STEP 1.15**
  are placeholder dials in CFG (render-path constants, sim-invisible). The
  DESIGN §2 "40 px/km at full zoom-out" target gets its real calibration
  when Phase 1 defines the system's spatial scale.
- ARCH §5's shipped file map + §8.2 updated to match (10 modules; viewport
  edge cut). `dev/imports.js`: 19 assertions (module count, band-05 rule,
  harness surface +2 names).

## Open threads

- **Pre-existing test flake, not 0b-caused:** browser §9 "phone ship never
  died" failed 1 run in ~6 (seed-sensitive: the phone page boots unpinned,
  and the death-slam offset `s.x + r.r + s.r + 90` can straddle the wrap
  seam on the 390 px phone world, so `wrapDelta` flips the rock's
  approach). Cheap fix for a future chat: pin a `#seed=` on the phone page
  in `browser-test.js` (or place the rock via wrap-safe math).
- Touch free-look: SYSTEM mode on a phone currently steers but cannot
  pan/zoom (thumbs own the pads; two-finger gestures unassigned). DESIGN §12.6
  already flags the mobile layout problem; decide the gesture map with
  Phase 2's instrument HUD.
- Camera is not yet *used* by SYSTEM play meaningfully — no system to look
  at yet. Phase 1 should decide the follow-cam policy (ship-chase vs free
  look default, warp-to-ship key) as part of landing gravity.
- Cross-browser: ESM/http verified in Chromium only. Re-check
  Firefox/Safari at deploy time (wheel `deltaMode`, `letterSpacing`,
  pointer-capture all behave slightly differently).
- `DECLARED_UPBANDED` (5) can still shrink toward 0: the `sfx` trio is the
  bulk — a band-80 registry or getter would kill three edges.
- Seed-only replay ≠ save file yet: needs the input sequence + fixed audio
  state (unchanged from 0a/0-S notes).
- FORMAT §10 questions — decide in Phase 3 (manifest cap, moon depth,
  prediction arcs).
- Evidence scripts in `docs/evidence/` patch the old single `game.js`;
  they run only against pre-0-S checkouts (tag `phase-0a-done`).

## Last verified green @ this closing commit (HEAD after push)

`imports 19/19 · physics 56/56 · browser 87/87` — camera never touched the
sim: replay hashes reproduce exactly (`20261203 → 9847ffe8`,
`987654321 → 2ec95536`), and the ARENA frame itself is pixel-identical to
`phase-0s-done` (probe: 0/921,600 px). Both modes verified playing via the
static host (`node dev/serve.js`): ARENA scale stays 1.0 under wheel/drag;
SYSTEM `#seed=42,#mode=system` boots SYSTEM, wheel → 1.15 anchored at the
cursor, middle-drag/edge pan move the view, PAUSE gates input, 0 console
errors. §11 also pins the band-05 contract: ARENA swallows every camera
input and re-pins a clobbered transform.

## NEXT-PROMPT → Phase 1 (paste into a fresh conversation)

> **DRIFT Phase 1 — star as a real Body + gravity, `src/gravity.js` (band 22).**
> Engine = 10 ES modules (`cfg 00-02 · 05-camera · bodies 10-14 · solver 20 ·
> world 30 · state 40-50 · step 60 · view 70-71 · audio 80 · main 90-91`),
> contract enforced by `node dev/imports.js` (19 assertions; run it after
> every step). Deliverable per DESIGN §11: **star as a `Body`, softened
> kick + equal-and-opposite reaction, raw deltas** — proves **L drift
> 0.0000%** at 400/1000/2000 m (measured in docs/evidence pre-split).
> Rules: (1) new file `src/gravity.js`, band 22, imported ONLY by
> `src/step.js` (band 60) — gravity is a force pass, called from `step()`
> *before* broadphase; ARENA default keeps `CFG.G = 0` semantics (grep the
> CFG block; there is no G constant yet — add `G: 0` + a `G_SCALE`-style
> dial to CFG with a comment that ARENA stays gravity-off unless enabled);
> (2) softening: Plummer `μ/(r² + R*²)^{3/2}` — never divide by raw `r`;
> System-mode gravity uses RAW deltas (no `wrapDelta`), the wrap seam stays
> an ARENA-only fiction; (3) the star is a `Body` subclass in `bodies.js`
> (band 10) with real mass — kicks must be equal/opposite (DESIGN §10.1:
> a one-way fixed star fails 5 of the first 13 physics assertions;
> momentum relative error must land ~2e-14); (4) `dev/physics-test.js`
> `bodies()` helper MUST include `star` or the momentum tests fail even
> when the physics is right; `energy()` becomes `KE + Σ −G m_i m_j / r`
> with threshold `1e-12` gravity-off / `~1e-2` gravity-on (semi-implicit
> Euler drift, measured 0.16–0.5% over 12 periods); (5) new physics
> assertions from DESIGN §10.2: L drift < 0.1% over 300 s on a 1 km
> circular orbit (open world), flyby momentum 1e-12 relative, Cavendish μ
> recovery within 1% at 4 separations; (6) `BODY_CAP` trimming DELETES
> mass — if gravity ever runs in Arena, merge instead of splice (DESIGN
> §10.2); (7) determinism: ARENA replay hashes `9847ffe8`/`2ec95536` and
> 56/56 physics stay green; browser 87+/87+ with ≥1 new SYSTEM assertion
> (a ship on a scripted 1 km orbit stays bound; camera state harness-
> visible). Exit: all three suites green, STATUS.md updated (checkbox,
> deviations, NEXT-PROMPT Phase 2 = Δv/propellant + gun-as-rocket +
> instrument cluster, band 44 groundwork), one commit, push, tag
> `phase-1-done`. Bonus cleanup while in `dev/browser-test.js`: pin the
> phone page's seed (see the §9 flake open thread).

## (archived) NEXT-PROMPT → Phase 0b — done, this commit

> MODE selector + camera pan/zoom in `src/05-camera.js` (band 05, cfg-only
> imports, `imports.js`-enforced), `#seed=N,#mode=system,#touch` coexist,
> wheel/edge/middle-drag behind `game.mode === 'SYSTEM'`, viewport struct
> cut into `view.js`, ARENA pixel-unchanged, replay hashes green. All
> delivered; deltas above.

## (archived) NEXT-PROMPT → Phase 0-S — done, `30ec8f6`

> Physical split along the 20 region tags into ARCH §5's file map; hoist the
> 12 backward symbols; no top-level foreign reads; stub.js globals +
> dynamic-import (→ sync require, measured); browser-test over a 20-line
> static server; `dev/serve.js`; retire `regions.js` → `imports.js`;
> determinism hashes as regression net. All delivered; deltas in rev 3.
