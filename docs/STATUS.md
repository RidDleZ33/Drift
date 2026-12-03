# DRIFT — project state

> Read me first. I am the only file that says "what now." Updated by each
> closing chat in its closing commit. Contract: `docs/DEV-PROCESS.md`.

Updated: 2026-12-02 · HEAD `406b620` · branch `system-mode` = `origin/system-mode` · tree clean

## Phase: pre-0 — planning complete, externally reviewed

| done | milestone |
|---|---|
| ✅ | SYSTEM design spec + feasibility + `docs/evidence/` (`e3e8a77`) |
| ✅ | region contract, `dev/regions.js`, staged split plan (`ced4050`) |
| ✅ | system format spec, data-only modularity (`406b620`) |
| ✅ | external review (Grok): no issues; "ready to build on" |

Remaining phases (authoritative table: DESIGN §11):

- [ ] **0a** — seeded PRNG + determinism assertion ← **NEXT**
- [ ] **0b** — `MODE` selector + `05:camera` pan/zoom; Arena untouched, 52/52
- [ ] **1** — star as `Body`, softened kick + equal/opposite reaction, raw deltas
- [ ] **2** — Δv/propellant, gun-as-rocket, instrument cluster
- [ ] **3** — `34:sysformat` validator → `32:gen` generator → rails → warp
- [ ] **4** — instruments + noise + logbook + goals 7.1–7.4
- [ ] **5** — massive ejecta β, cascade, Roche ring, spin fission
- [ ] **6** — dust, storms-as-instrument-failure, lattice, CW arena

## Deviations from plan

None.

## Open threads

- `file://` load results (fetch fails; script+localStorage work) verified in
  Chromium only. Cross-browser check needed before the no-server promise ships.
- Cut `render→viewport` (140 edges) by passing `ctx`/`W` into draw functions —
  fold into 0b camera work, it rewrites those call sites anyway (ARCH §8.2).
- FORMAT §10 questions — decide in Phase 3: manifest body cap; moon-of-moon
  depth limit; does `eps≠0` keep the integrated prediction arc.
- Backward-symbol budget (12) can be cut toward 0 cheaply (`sfx` hoist is the
  bulk); do opportunistically, not as its own task.

## Last verified green @ `406b620`

`regions 7/7 · physics 52/52 · browser 73/73`

## NEXT-PROMPT → Phase 0a (paste into a fresh conversation)

> **DRIFT Phase 0a — seeded PRNG + determinism.** In `game.js` region
> `00:support`, the helpers `rnd/rndi/pick` (lines ~15–19) call
> `Math.random()`; all 43 random call sites already route through them. Replace
> with one seeded generator (mulberry32) fed by a module-level seed. Seed
> defaults to a random value at boot (arena play stays non-repetitive) and can
> be pinned via a `#seed=NNNN` URL hash, following the existing `#fast`/`#touch`
> hash pattern in `game.js` band `91:boot` — the seed is the save file (DESIGN
> §4.3). Add the §10.2 #9 assertion to `dev/physics-test.js`: same seed ⇒ first
> 10 000 `step()`s produce a byte-identical world hash (positions/velocities/
> spins/rocks), different seeds ⇒ different hash. Constraints: `game.js` stays
> one file; region contract must stay green (no new backward edges); no other
> behavior change. Exit: `node dev/regions.js` 7/7, `node dev/physics-test.js`
> 53+/53+, `node dev/browser-test.js` 73/73. Close per DEV-PROCESS: update this
> file (check 0a, write NEXT-PROMPT for 0b), one commit, push.
