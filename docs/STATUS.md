# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-03 (rev 2) · branch `system-mode` · tree clean after closing commit

## Phase: 0a complete · **delivery pivot recorded — Phase 0-S (module split) is NEXT**

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |
| ✅ | **0a** — seeded mulberry32 PRNG, `#seed=NNNN` pin, determinism assertions (this commit) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [ ] **0-S** — physical split: `game.js` → `src/*.js` ES modules + static server (NEW, inserted by the hosting pivot) ← **NEXT**
- [ ] **0b** — `MODE` selector + `05:camera` pan/zoom; Arena untouched, 56/56
- [ ] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas
- [ ] **2** — Δv/propellant, gun-as-rocket, instrument cluster
- [ ] **3** — `34:sysformat` validator → `32:gen` generator → rails → warp
- [ ] **4** — instruments + noise + logbook + goals 7.1–7.4
- [ ] **5** — massive ejecta β, cascade, Roche ring, spin fission
- [ ] **6** — dust, storms-as-instrument-failure, lattice, CW arena

## Deviations from plan

- **"All 43 random call sites route through rnd/pick" was wrong.** Measured:
  37 helper sites + 6 direct `Math.random()`. Three of the six were
  sim-affecting (rock radius jitter, silhouette skew, smoke probability) —
  routed through seeded `rnd()`. One is the audio white-noise buffer
  (~96k samples at unlock): left `Math.random` on purpose, audio dither is
  not simulation state. Physics determinism verified by replay hash.
- **Seed parse lives in `00:support`, not `91:boot` as prompted.** `91:boot`
  calls `resetWorld()` — which consumes PRNG — *before* the boot band runs;
  parsing at boot would seed the stream after the world dice were rolled.
  `SEED_PIN`/`SEED`/`mulberry32`/`reseed` are declared at depth 0 inside
  `00:support`; region contract stays green (backward budget still 12).
- **Determinism assertions run replays in child processes** (`execFileSync`).
  `game.js` declares `const`/`let` at global lexical scope, so a second
  `stub.install()` in the same process throws on redeclare. Section 13 adds
  4 assertions (same-seed hash-equal, different-seed differs, pin visibility,
  unpinned boot differs) — 56 total, above the "53+" exit bar.
- **Delivery pivot (2026-12-03, before 0b):** the `file://` double-click
  premise was a misunderstanding — the game will be static http(s) hosted.
  Re-verified on the real toolchain: ESM over http in Chromium WORKS (zero
  errors); Node globals-then-dynamic-import WORKS (stub.js pattern survives);
  ESM cycles with function-body reads WORK (the 12 backward edges survive as
  cyclic imports; only top-level cross-`const` reads are order-dependent).
  ARCHITECTURE option B chosen permanently; split inserted as Phase 0-S
  before 0b so camera/gravity/rails land as native modules. FORMAT tier 3
  (JSON system files via `fetch`) promoted to available-now. README promise
  amended: "no build step; any static host, or `node dev/serve.js` locally."

## Open threads

- Cross-browser: all ESM/http findings verified in Chromium only. Re-check
  Firefox/Safari at deploy time (static hosting removes the scheme risk, not
  the engine-implementation risk).
- Cut `render→viewport` (140 edges) by passing `ctx`/`W` into draw functions —
  fold into 0b camera work, it rewrites those call sites anyway (ARCH §8.2).
- FORMAT §10 questions — decide in Phase 3: manifest body cap; moon-of-moon
  depth limit; does `eps≠0` keep the integrated prediction arc.
- Backward-symbol budget (12) can be cut toward 0 cheaply (`sfx` hoist is the
  bulk); do opportunistically, not as its own task.
- Seed-only replay is not yet a save file: DESIGN §4.3's replay also needs the
  **input sequence**. Also, `sfx.burst` consumes the seeded stream (playback
  rate jitter) once audio is unlocked, so the stream differs between
  audio-on and audio-off sessions — still deterministic for a given
  (seed, input, audio-state-at-unlock) triple. If replay lands, give sfx its
  own stream or document replay as audio-off.
- `#seed=0` pins SEED=0 — valid, but mulberry32(0) has no history; fine since
  the generator is counter-based, not state-seeded. No action.

## Last verified green @ 0a closing commit (HEAD after push)

`regions 7/7 · physics 56/56 · browser 73/73` — determinism evidence: seed
`20261203` replays 10 000 steps to FNV-1a `9847ffe8` twice across fresh
processes; seed `987654321` → `2ec95536`; unpinned boots differ.

## NEXT-PROMPT → Phase 0-S (paste into a fresh conversation)

> **DRIFT Phase 0-S — physical split into ES modules.** The hosting pivot is
> recorded (ARCHITECTURE §1.1–1.2, Deviations above): static http(s), option B
> permanent. Cut `game.js` into `src/*.js` along the existing 20 region tags —
> one file per band-group per ARCHITECTURE §5's file map (`cfg.js, bodies.js,
> solver.js, world.js, state.js, step.js, view.js, audio.js, main.js` — adapt
> as reality demands, keep the band DAG as the import DAG). Rules: (1) hoist
> the 12 backward symbols FIRST (measure with `node dev/regions.js`; bulk =
> hoist `sfx` declaration above solver, move lifecycle fn decls — function
> declarations across cycles are fine per §1.1 exp 3); (2) no top-level reads
> across module boundaries, ever (TDZ — exp 2); (3) each file exports what
> other bands consume; `main.js` owns boot + `window.__drift`; (4) harnesses:
> `dev/stub.js` — install globals on `globalThis`, then `await import()` the
> modules, read the test surface from `main.js` exports instead of the bare-
> name epilogue; `dev/browser-test.js` — add the ~20-line static server
> (verified pattern: `Content-Type: text/javascript` for .js, serve index.html
> at `/`), swap `file://` for `http://127.0.0.1:PORT/`; (5) add `dev/serve.js`
> (same 20-line server, human-useful, keep it dependency-free); (6) retire
> `dev/regions.js` → `dev/imports.js`: lints the src/ graph for the two
> surviving rules (no foreign top-level const reads; imports respect band
> order — use the same cheap regex approach, no parser deps). Determinism
> must survive untouched: same seed → same replay hash (the 0a assertions are
> the regression net). Exit: `node dev/imports.js` green, `node
> dev/physics-test.js` 56/56, `node dev/browser-test.js` 73/73, game plays at
> http://localhost via dev/serve.js, STATUS updated (0-S checked, NEXT-PROMPT
> for 0b rewritten to target `src/05-camera.js`), one commit (rename-detected:
> `git mv` history preserved), push. This is the most mechanical phase ever
> designed — if it fights you, the measurements lied; stop and report.

## (archived) NEXT-PROMPT → Phase 0b — superseded by 0-S, will be rewritten at 0-S close

> **DRIFT Phase 0b — MODE selector + camera pan/zoom.** In `game.js`, add
> band `05:camera` (between `01:config` and the body regions; region tags
> must stay strictly ascending — `dev/regions.js` enforces). Camera holds
> `{pan:{x,y}, scale}`; render/hud/camera READ it, never write (ARCH §121);
> the only writer is input handling (mode-gated: free pan/zoom only in
> SYSTEM mode; Arena keeps the fixed follow-cam and wrap — zero behavior
> change there). Add a `MODE` field ('ARENA'|'SYSTEM') in `40:state`, set
> from a `#mode=system` hash token — extend the existing comma-list parser
> in `00:support` (`SEED_PIN`'s sibling pattern: `#seed=N` / `#touch` /
> `#mode=x` must coexist; `#fast` stays exact-match at `91:boot`). Wire
> mouse-wheel zoom + edge/MiddleButton pan only when MODE==='SYSTEM'. Fold
> the open thread: pass `ctx`/`W` into draw functions to cut the
> `render→viewport` 140-edge coupling (ARCH §8.2) — it rewrites those call
> sites anyway. Constraints: `game.js` one file; region contract green
> (backward budget ≤ 12, no new backward edges — `05:camera` read by
> `60:render`/`80:hud` is a FORWARD edge and fine); physics untouched, all
> 56 assertions including the 13. determinism section stay green; browser
> suite 73/73 or more (add a pan/zoom smoke assertion in SYSTEM mode if the
> harness can read `__drift` camera state). Exit: regions 7/7, physics
> 56/56, browser 73+/73+, STATUS updated with 0b checked + NEXT-PROMPT for
> Phase 1, one commit, push.
