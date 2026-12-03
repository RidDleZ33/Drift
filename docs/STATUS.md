# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-03 · branch `system-mode` · tree clean after closing commit

## Phase: 0a complete — seeded PRNG + determinism proven

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |
| ✅ | **0a** — seeded mulberry32 PRNG, `#seed=NNNN` pin, determinism assertions (this commit) |

Remaining phases (authoritative table: DESIGN §11):

- [x] **0a** — seeded PRNG + determinism assertion ← done 2026-12-03
- [ ] **0b** — `MODE` selector + `05:camera` pan/zoom; Arena untouched, 56/56 ← **NEXT**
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

## Open threads

- `file://` load results (fetch fails; script+localStorage work) verified in
  Chromium only. Cross-browser check needed before the no-server promise ships.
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

## NEXT-PROMPT → Phase 0b (paste into a fresh conversation)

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
