# DRIFT // architecture & the module plan

Engineering-facing. This is where module layout, load-order rules and the test
harness contract live, so `DRIFT-SYSTEM-DESIGN.md` can stay about physics and
gameplay. Product decisions stay there; the code plan here only serves them.

Status: **BUILT (2026-12-03) — Phase 0-S landed. The engine is `src/*.js`
ES modules; `game.js` is retired; `dev/regions.js` is retired in favour of
`dev/imports.js`.** The `file://` premise that once forbade modules is
history (the pivot and its measurements are recorded below because they
explain why the regions exist). §1–§2 stand as history, §1.1–§1.2, §5 and
§6 carry current truth.

---

## 1. Why `game.js` was one file (history, superseded — kept for provenance)

Not taste at the time. Two verified constraints under the *then-assumption*
that the game must run from a double-clicked local file:

1. **`file://` forbids ES modules.** `dev/browser-test.js` loaded the game over
   `file://`. Chromium refuses a module script from that scheme
   (observed: `REQFAIL …/src/main.js :: net::ERR_FAILED`), and a classic script
   containing `import` throws `Cannot use import statement outside a module`.
2. **The headless harness evals the file.** `dev/stub.js` reads `game.js` and
   `eval`s it against a stubbed canvas/DOM, then its epilogue references bare
   names (`Body, Rock, world, game, CFG, step, fracture, contacts, broadphase,
   …`). `dev/audit.js` and ~9 probes ride the same contract.

### 1.1 What changed (2026-12-03, measured)

The hosting model is **static http(s)**, not double-clicked `file://`. The
module prohibition was scheme-specific, and the fix cost one afternoon of
experiments on the actual toolchain:

| experiment | result | consequence |
|---|---|---|
| ES modules + cross-module imports + canvas, over `http://127.0.0.1` in headless Chromium | **WORKS, zero console errors** | `index.html` ships `<script type="module">`; real module boundaries available |
| Node: install DOM stubs on `globalThis`, **then** `await import('./engine.js')` | **WORKS** | `dev/stub.js` swaps `eval` for dynamic import; globals pre-install survives. Bonus: module **exports** replace the bare-name epilogue |
| Import cycle + function-body reads across files (function declarations; `const` object read post-evaluation) | **WORKS** (live bindings resolve at call time) | the 12 backward edges survive the split as legal cyclic imports, provided nothing reads a foreign `const` at *top level* |
| Import cycle + top-level cross-read of a foreign `const` | **order-dependent** — works only if the producer happens to evaluate first | keep the rule: no top-level reads across module boundaries, ever |

### 1.2 What the pivot changes (current contract)
- Delivery is ARCHITECTURE §5 **option B, permanently**: `src/*.js` ES modules,
  no bundler, no transpile — a bundler stays *optional*, never required.
- The README promise becomes: **"no build step; any static host, or
  `node dev/serve.js` locally."** Static hosting also means `fetch()` works,
  promoting FORMAT tier 3 (JSON system files) from "needs a server someday"
  to *available now*.
- `dev/browser-test.js` gains a ~20-line static server (the pattern verified
  above); `file://` goes away. Cross-browser caveat shrinks: every static host
  is a normal origin.
- Region tags in `game.js` map 1:1 onto `src/*.js` files (the band DAG becomes
  the import DAG). `dev/regions.js` retires in favour of `dev/imports.js`,
  which lints the same two rules across files: no cycles that read foreign
  `const`s at top level, band-order respected by imports.

## 2. What the single file actually costs

Top-level `const`/`let`/`class` are not hoisted. Inside one file that works
because functions execute after load; across two files it becomes a circular
import. So the real coupling metric is **edge direction**, not edge count:

| edge type | meaning | effect on a split |
|---|---|---|
| **forward** | consumer sits below the producer's declaration | free at runtime; costs one `import` per edge |
| **backward** | consumer's code sits above the producer's declaration | legal today (function body), **circular import** tomorrow |

Measured baseline (`node dev/regions.js`, 2026-12-02, game.js @ 1619 lines):

```
567 cross-region reference edges · 88 module-level symbols
backward: 12 distinct symbols across 6 regions

region         foreign ← producers (edges)                     backward reads
solver           18   support:17 effects:17 viewport:8 …        sfx shake killShip game flash +1
input             8   state:13 audio:4 lifecycle:4 touch:2      sfx startRun toTitle TOUCH paintPads +1
touch             8   input:7 state:5 audio:5 viewport:2        sfx startRun
step             26   config:13 effects:13 world:11 solver:9    sfx
lifecycle        22   state:25 world:9 effects:9 support:6      sfx
render           16   viewport:140 support:15 state:4 world:4   drawHUD
boot hud loop rock effects audio rigid-body ship bullet          — none (cuttable clean)
```

Read of that table, and the reason a split is **not overdue**:

* **The file is already load-order-correct.** The TDZ scan finds zero top-level
  reads preceding their declaration, across all 419 declarations in the file
  (88 of them module-level state). The obvious fear — "state declared later is
  read earlier at top level" — does not exist here. **No reorder is warranted;**
  that question was settled by measurement, which is why this change is 20
  comment lines and not a churn commit.
* **Every backward edge is a function body reading module state**, and they are
  one symbol, `sfx`, plus three lifecycle functions and `drawHUD`. That is 12
  symbols and nothing else. All six are deletable in minutes (declare `sfx`
  before the solver; hoist the lifecycle functions; render calls HUD through a
  registry). This is the whole cost of the physical split, and it is tiny.
* **`render → viewport: 140 edges`** is the heaviest edge in the file and it is
  forward. `W`, `ctx`, `canvas` are read by ~everything that draws. A split that
  puts render in its own file must *pass* the viewport or accept importing it;
  do not pretend this edge disappears.

## 3. The region layering (the contract, not prose)

Regions are tagged in-source as `/* @region NN:id — desc */`. The number band is
the layer; **a region may depend only on a lower band, plus its own band.**
Pre-split, `dev/regions.js` enforced this inside `game.js` (ascending tags,
top-level TDZ, backward budget). Since Phase 0-S the tags live inside the
`src/*.js` files and `dev/imports.js` enforces the same contract across the
module graph.

```
band 00  support, config, viewport        pure inputs — no game knowledge
band 10  rigid-body, rock, ship, bullet   physics primitives
band 14  effects                          particles/sparks/rings (momentum sinks)
band 20  solver                           contacts, impulses, fracture
band 30  world                            world container + broadphase
band 40  state, input, touch              the state machine + all input
band 50  lifecycle                        spawn/reset/start/kill/stats
band 60  step                             step(dt): the fixed-step order
band 70  render, hud                      drawing only — never mutates physics
band 80  audio                            sfx
band 90  loop, boot                       frame(now), bootstrap, __drift
```

Numbering is deliberate: gaps are reserved so a new SYSTEM subsystem lands in
the right band without renumbering. Planned additions, with bands:

```
band 05   camera       {pan, scale} — render-path only          (Phase 0)
band 22   gravity      Plummer softening + mutual kicks         (Phase 1)
band 24   rails        Kepler elements + solveKepler            (Phase 3)
band 26   warp         substep loop, suspended near contacts    (Phase 3, last)
band 32   gen          seeded procedural system — emits a manifest        (Phase 3)
band 34   sysformat    manifest schema + load-time validator (pure)       (Phase 3)
band 07   prng         seeded PRNG replacing rnd/rndi/pick                (Phase 0 prereq)
band 44   instruments  readouts + noise + logbook               (Phase 4)
band 45   computer     OD fits + overlays + planner; writes only synthetic
                       ctrl demand — see DRIFT-COMPUTER.md        (Phase 4/7)
band 46   social       claims/presence/chat client; network + UI writes only,
                       never an input to the sim — GAMIFICATION C1–C3  (Phase 8–9)
```

`camera` is band 05 rather than 70 so render can read it without a backward
edge — that is the one placement decision that matters for the split.
Landed as of Phase 3: 05 camera · 22 gravity · 07-grade PRNG (in cfg) ·
24 rails · 26 warp · 32 gen · 34 sysformat. Band 44 landed early as the
readouts-only cluster (Phase 2); noise + logbook remain Phase 4.

## 4. Rules that keep the file splittable

1. **No new backward edges.** Pre-split, `dev/regions.js` ratcheted
   `BACKWARD_BUDGET = 12`. Post-split the same ratchet is
   `imports.js DECLARED_UPBANDED` (5 edges — the 12 symbols collapsed onto
   their five producer modules). Lower it by hoisting; raise it only with a
   sentence in the commit message saying why.
2. **`step(dt)` owns the integration order.** Gravity, rails and warp each get
   their own band and expose one function; `step` calls them in order. Do not
   let a new subsystem mutate bodies from inside its own band's top level.
3. **Render never mutates.** `render`/`hud`/`camera` read state, never write
   physics. Enforced by review, not by lint (yet).
4. **Module state is declared before its first consumer's band.** If you cannot
   satisfy that without reordering, you have found a real cycle — fix the
   design, not the order.
5. **No new top-level DOM reads outside band 02/91.** `const ctx` living in
   `viewport` is what makes the render band testable headlessly; a stray
   `document.getElementById` in band 20 would not be.
6. **Everything tunable stays in `CFG`.** Units stay SI. The HUD numbers are
   supposed to be checkable.

## 5. The split, as built (Phase 0-S, 2026-12-03)

The trigger (`MAX_LINES = 2400`) never tripped — the hosting pivot moved the
split earlier, to before Phase 0b, so camera/gravity/rails land as native
modules. The cut along the §5 map happened exactly as planned; measured
deltas from plan, all recorded in STATUS §Deviations:

- `shake`/`flash`/`timeAcc` ride the `game` object (solver/step/view write
  them; writes to a foreign imported `let` are illegal under ESM, property
  writes are not). `contactN` gets `resetContacts()`/`contactCount()`.
- `wrapX`/`wrapY` moved from the solver region into `cfg.js` band 02 — the
  imports.js top-level scan caught them as a real cross-module const read.
- The 12 backward symbols survive as FIVE declared up-band import edges
  (`solver→world/state/audio`, `state→audio`, `step→audio`), each a
  function-body read — the ratchet lives in `dev/imports.js
  DECLARED_UPBANDED` and replaces `BACKWARD_BUDGET = 12`.
- Harness: `dev/stub.js` installs globals, then Node 22's sync `require()`
  of `src/main.js` returns the ESM namespace — exports replace the bare-name
  epilogue, and probes keep their one-line `install()` contract.
- Delivery: `index.html` loads `<script type="module" src="src/main.js">`;
  `dev/serve.js` is the zero-dep local host; `browser-test.js` runs against
  an ephemeral static server instead of `file://`.

The file map, as shipped:

```
src/cfg.js          band 00-02          ← no imports (support + CFG + viewport)
src/05-camera.js    band 05             ← imports cfg ONLY; render-path transform (0b)
src/bodies.js       band 10-14          ← imports cfg
src/solver.js       band 20             ← imports cfg, bodies; declared up-band: world, state, audio
src/gravity.js      band 22             ← imports cfg ONLY; Plummer force pass, body list arrives
                                          as an argument; imported by step.js ALONE (imports.js
                                          enforces the sole-importer edge) — Phase 1
src/world.js        band 30             ← no imports (bare body registry; gained the .star slot)
src/state.js        band 40-50          ← imports cfg, bodies, world, camera; declared up-band: audio
src/step.js         band 60             ← imports gravity; the force pass runs here before
                                          broadphase (rails/warp still get their own files)
src/view.js         band 70-71          ← imports cfg (CFG/helpers only), bodies, world, state, camera;
                                          takes {canvas,ctx,W} as a vp struct — no DOM symbols (0b, §8.2)
src/audio.js        band 80             ← imports cfg, state (down-band: game.muted)
src/main.js         band 90-91          ← boot; owns window.__drift + the vp struct; nothing imports it
```

The cut was mechanical, as promised: three suites green on the first full
run, and the 0a determinism hashes (`9847ffe8`/`2ec95536`) reproduce
byte-identically through the module graph.

*(History: the option table below was written under the `file://` premise.
Decision 2026-12-03: **option B, permanently** — see §1.1/§1.2. Options A and C
are recorded so the choice has provenance, not because they remain open.)*

| option | keeps | costs |
|---|---|---|
| **A. concatenate at test/dev time** (a 15-line `dev/build.js`, `game.js` generated) | `file://`, no server, the harness contract verbatim | a generated file; source map of regions to lines |
| **B. ES modules + static server** | real import/export, no bundler | `index.html` stops working by double-click; `browser-test.js` needs a 20-line server; README promise rewritten honestly |
| **C. classic multi-script** | no build, no server, real file split | a shared global namespace and manual load order — the current contract, spread wider |

~~Default at trigger time: A.~~ **Superseded: B is chosen** (static http
hosting; all three enabling behaviors verified on the real toolchain, §1.1).
The split no longer waits for MAX_LINES — it happens as Phase 0-S, before
Phase 0b, because every subsequent phase writes into `src/` files anyway, and
camera work (0b) lands natively in `05:camera.js`.

## 6. Test harness contract

Any layout change must keep these three green. They are the reason "just split
the file" is not a free move:

1. `node dev/physics-test.js` — 126 assertions (laws + determinism + the
   §16 generated-SYSTEM battery). Depends on `dev/stub.js` installing
   globals and then `require()`-ing `src/main.js`; internals arrive as
   module exports, not bare names. The determinism replays run in child
   processes and pin replay hashes — they are the split's regression net
   and they caught nothing, which is the result. The plugin contract
   ([`DRIFT-SYSTEM-FORMAT.md`](DRIFT-SYSTEM-FORMAT.md) §7.1) ships as
   §16 INSIDE this suite, not as `dev/system-check.js` — measured
   deviation (STATUS, Phase 3): the section already exercises every
   shipped door (loadSystem/warpAllowed/chartCull/placeTurn/predictArc +
   the authored==generated gate), so a standalone file would re-import
   the same graph for zero new coverage. Split trigger: a second
   consumer (e.g. a Pages-hosted manifest importer). The once-per-era
   year-soak is `dev/stability.js`.
2. `node dev/browser-test.js` — 110 assertions in Chromium over an
   ephemeral static server (`http://127.0.0.1:PORT`, real origin → real
   modules).
3. `node dev/imports.js` — the module-graph contract (successor to
   `regions.js`): band DAG + declared up-band ratchet, no foreign top-level
   access, every import resolves, no free names at module scope, harness
   surface present, zero bare specifiers, 23 assertions.

The `window.__drift` surface (band 91) is the only supported way for tests to
reach internals. It is a public API of the project; extend it deliberately,
never by accident, and never let production code read it.

## 7. Verification record

| check | result |
|---|---|
| region tags ascending, no duplicates | PASS (20 regions) |
| top-level TDZ scan | PASS — no reorder needed |
| backward-symbol budget | PASS — 12 ≤ 12, six regions listed by name |
| foreign-symbol ceiling | PASS — worst `solver` 18 ≤ 42 |
| line budget | PASS — 1619 ≤ 2400 |
| `physics-test.js` | 52 passed, unchanged |
| `game.js` diff | 20 insertions, all `@region` comment lines; zero behaviour change |

**Phase 0-S close (2026-12-03, module graph):**

| check | result |
|---|---|
| `imports.js` module contract | PASS 18/18 — DAG down-band except 5 declared edges |
| foreign top-level access (TDZ/read-only) | PASS — zero brace-depth-0 cross-module touches |
| import resolution / free names | PASS — 130 imported names resolve; zero unresolved |
| `physics-test.js` | 56/56 — replay hashes `9847ffe8` / `2ec95536` identical to 0a |
| `browser-test.js` over http | 73/73, clean console, both viewports |
| `dev/serve.js` playtest | boots TITLE, seed pin `#seed=42` → `seedPin=42`, 0 errors |
| behaviour delta | none measured — the determinism section is the proof |

## 8. Open items

1. `regions.js` treats regex literals as a known blind spot; no top-level
   declaration lives inside one today, so it is documented rather than handled.
2. ~~The `render → viewport` edge survives the split as symbol imports~~
   — **cut in 0b**: `view.js` takes a `vp = {canvas, ctx, W}` struct through
   every entry point (`resize/render/drawHUD`), assembled by `main.js`;
   the band-05 camera supplies `dpr · scale · pan` in one composed CTM.
   The render band now holds zero DOM bindings (enforced: `imports.js` §3
   foreign-binding scan sees no `canvas`/`ctx`/`W` symbol reads in view.js).
3. Done with 0-S: the `file://` URL became an ephemeral static server inside
   `browser-test.js`, and `stub.js`'s eval became globals + sync `require()`
   of the ESM entry. It cost less than the half-day budget because the
   §1.1 experiments had already paid for the surprises.
