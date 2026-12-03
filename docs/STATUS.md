# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-03 (rev 3) · branch `system-mode` · tree clean after closing commit

## Phase: **0-S complete — the engine is `src/*.js` ES modules. Phase 0b (MODE + camera) is NEXT**

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |
| ✅ | **0a** — seeded mulberry32 PRNG, `#seed=NNNN` pin, determinism assertions (`b60dc60`) |
| ✅ | hosting pivot recorded — static http(s), ARCH option B permanent (`0b59458`) |
| ✅ | **0-S** — `game.js` → 9 ES modules in `src/`, `dev/imports.js`, `dev/serve.js` (this commit) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [x] **0-S** — physical split into `src/*.js` + static server ← done 2026-12-03
- [ ] **0b** — `MODE` selector + camera pan/zoom → new `src/05-camera.js` (band 05) ← **NEXT**
- [ ] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas (band 22 → `src/gravity.js`)
- [ ] **2** — Δv/propellant, gun-as-rocket, instrument cluster
- [ ] **3** — `34:sysformat` validator → `32:gen` generator → rails → warp (`sysformat.js`, `gen.js`, `rails.js`, `warp.js`)
- [ ] **4** — instruments + noise + logbook + goals 7.1–7.4 (`instruments.js`, band 44)
- [ ] **5** — massive ejecta β, cascade, Roche ring, spin fission
- [ ] **6** — dust, storms-as-instrument-failure, lattice, CW arena

## Deviations from plan

- **The "hoist the 12 backward symbols FIRST" step was executed at the cut,
  not before it** — same total work, one fewer commit, and the hoists are
  module-level by nature now. The 12 symbols collapse onto **5 declared
  up-band import edges** (`imports.js DECLARED_UPBANDED`, the successor to
  `BACKWARD_BUDGET = 12`): `solver→world` (fracture spawns children),
  `solver→state` (game.score/shake/flash, killShip), `solver→audio`,
  `state→audio`, `step→audio` (the `sfx` bulk). Each is a function-body
  read; `imports.js` §3 proves that mechanically (zero brace-depth-0
  cross-module touches). The one *state* hoist the split truly required:
  `shake`/`flash`/`timeAcc` moved onto the `game` object — writes to a
  foreign imported `let` are illegal under ESM, property writes are not.
- **Two more legalizations, both measured, not styled:** `contactN` got
  `resetContacts()/contactCount()` accessors (step resets it); `wrapX/wrapY`
  moved from the solver region to `cfg.js` band 02 — the top-level scan
  caught them as a genuine cross-module `const` read (TDZ class).
- **`world.js` imports nothing** (not even cfg): it is a bare body registry.
  The ARCH §5 sketch showed `world.js` band 30 without imports; kept it pure.
- **`main.js` is exempt from the no-top-level-reads rule by proof, not
  taste:** `imports.js` §2 shows nothing imports it → it is the entry module
  → ESM fully evaluates every dependency before the entry body begins. Boot
  code is exactly where top-level access is allowed. The exemption is
  documented in the linter itself.
- **`mountTouch()` export dropped** — measured: zero harness references.
  `__drift.touch` exposes the `TOUCH` object, which is what tests assert on.
- **Node 22.23 supports sync `require()` of an ESM graph** (measured on this
  toolchain before designing the harness). `dev/stub.js` keeps its exact
  sync contract — 10 probes + physics-test + browser-test unchanged at the
  call-site level; internals now arrive as `main.js` exports.
- **0b's ctx/W refactor stays deferred** (folded into 0b's prompt, as the old
  prompt intended) — 0-S is move + wrap + the legalizations above, nothing
  else. Behaviour equivalence is the measured claim, not "byte-identical":
  the 0a replay hashes reproduce exactly (`9847ffe8`/`2ec95536`), which is
  the strongest available evidence that no line of sim logic changed.
- Pre-0-S one-shot slicer scripts (`dev/slice.js`, `dev/modify.js`) were
  deleted after use — history is in this commit's diff, not in the tree.

## Open threads

- Cross-browser: ESM/http verified in Chromium only (dev + both suites).
  Re-check Firefox/Safari at deploy time — static hosting removes the scheme
  risk, not the engine-implementation risk.
- Cut `render→viewport` (now: `ctx`/`W` symbol imports in `view.js`) by
  passing `ctx`/`W` into draw functions — Phase 0b rewrites those call sites
  for the camera anyway (ARCH §8.2).
- FORMAT §10 questions — decide in Phase 3: manifest body cap; moon-of-moon
  depth limit; does `eps≠0` keep the integrated prediction arc.
- `DECLARED_UPBANDED` (5) can shrink toward 0 cheaply: the `sfx` trio is the
  bulk — a band-80 registry injected at boot, or moving `game.muted` reads
  behind a getter, kills three. Do opportunistically, not as its own task.
- Seed-only replay is not yet a save file: DESIGN §4.3's replay also needs
  the **input sequence**. Also, `sfx.burst` consumes the seeded stream once
  audio is unlocked — replay equivalence needs a fixed audio state. If
  replay lands, give sfx its own stream or document replay as audio-off.
- `#seed=0` pins SEED=0 — valid; mulberry32 is counter-based. No action.
- Evidence scripts in `docs/evidence/` patch the old single `game.js`; they
  now only run against pre-0-S checkouts (tag `phase-0a-done`). DEV-PROCESS
  records this.

## Last verified green @ 0-S closing commit (HEAD after push)

`imports 18/18 · physics 56/56 · browser 73/73` — determinism survives the
split untouched: seed `20261203` replays 10 000 steps to FNV-1a `9847ffe8`,
seed `987654321` → `2ec95536` (identical to the 0a baselines, through the
module graph); unpinned boots differ. Game plays at http://localhost:8000
via `node dev/serve.js`; `#seed=NNNN` pins verified in-browser
(`seedPin=42`).

## NEXT-PROMPT → Phase 0b (paste into a fresh conversation)

> **DRIFT Phase 0b — MODE selector + camera pan/zoom, in `src/`.** The split
> has landed: engine = 9 ES modules (`cfg 00-02 · bodies 10-14 · solver 20 ·
> world 30 · state 40-50 · step 60 · view 70-71 · audio 80 · main 90-91`),
> contract enforced by `node dev/imports.js` (18 assertions). Add band 05 as
> **`src/05-camera.js`**: exports `camera = { pan: {x,y}, scale: 1 }` plus
> helpers (`camera.apply(ctx)` / `worldToScreen` etc. as the work demands).
> Rules: (1) only cfg.js may sit below it; `view.js`/`hud.js` import and READ
> it, input handling writes it, mode-gated — free pan/zoom only in SYSTEM
> mode; ARENA keeps the fixed follow-cam + wrap with zero behavior change;
> (2) `main.js` boot mounts it; it imports NOTHING except `./cfg.js`
> (`imports.js` will enforce all of this — run it after every step);
> (3) MODE: add `mode: 'ARENA'` to `game` in `state.js` (band 40), parsed
> from the comma-list hash in `cfg.js` band 00 alongside `SEED_PIN`
> (`#seed=N,#mode=system,#touch` coexist; `#fast` stays exact-match at boot);
> expose `mode` on `__drift` in `main.js`; (4) wire mouse-wheel zoom +
> edge/MiddleButton pan behind `game.mode === 'SYSTEM'` in the input section
> of `state.js`; (5) fold the open thread: pass `ctx`/`W` (or a viewport
> struct incl. camera) into the draw functions in `view.js`/`hud.js` — cut
> the per-symbol ctx/W imports (ARCH §8.2), since the camera rewrites those
> call sites anyway; render must compose `dpr · camera.scale · pan` and keep
> the shake/flash as arena-only decoration via `game.shake/flash`;
> (6) determinism: camera must not touch the sim — the 56 physics assertions
> and the replay hashes `9847ffe8`/`2ec95536` stay green; (7) browser suite:
> add ≥1 assertion that SYSTEM-mode camera state responds to input
> (`__drift`-visible) and that ARENA mode is pixel-unchanged at the same
> seed (a screenshot compare or transform read — your call; keep it robust).
> Exit: `imports` 18/18+ (new module + new edge declared if any — camera is
> band 05, all consumers are ≥60, so expect zero new up-band edges), physics
> 56/56, browser 74+/74+, game plays both modes via `node dev/serve.js`,
> STATUS updated (0b checked, NEXT-PROMPT for Phase 1 → `src/gravity.js`
> band 22, called from `step.js` per ARCH §4 rule 2), one commit, push.

## (archived) NEXT-PROMPT → Phase 0-S — done, this commit

> Physical split along the 20 region tags into ARCH §5's file map; hoist the
> 12 backward symbols; no top-level foreign reads; stub.js globals +
> dynamic-import (→ sync require, measured); browser-test over a 20-line
> static server; `dev/serve.js`; retire `regions.js` → `imports.js`;
> determinism hashes as regression net. All delivered; deltas above.
