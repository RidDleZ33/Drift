# DRIFT // Newtonian Asteroids + System Mode

Asteroids, but nothing is scripted. Every rock on screen is a rigid body with
mass, moment of inertia and momentum, and the ship is one too. Physics runs at a
fixed 120 Hz and Newton does the acting.

**Two modes, one engine.**

- **ARENA** — the classic torus. Survive a room full of boulders. Gravity is off
  by design (the wrap seam would destroy angular momentum). Byte-identical to
  the original game.
- **SYSTEM** — an open chart around a real primary. You are a survey vessel in a
  1:1000-scale minor system. The universe is not told to you — you *measure* it.
  Δv is the scarce resource. Every number has a real-world twin you can check.

Play it on any static http(s) host — GitHub Pages, Netlify, or locally via
`node dev/serve.js`. No build step, no bundler, no dependencies to install:
plain ES modules served as-is. Add `#mode=system` (or `#seed=123,#mode=system`)
to boot straight into the system.

## SYSTEM mode: real physics, real formulas, real measurements

SYSTEM asks a different question than ARENA: *can you work out where you are?*

The primary is a real `Body` (not a fixed attractor). Gravity is pairwise
Plummer-softened:

```
a = μ · r / (r² + R*²)^(3/2)
```

`R* = r_A + r_B` per pair, so the field is finite at contact and never divides
by a raw distance. Every impulse is equal-and-opposite, so Σp of any isolated
set is a machine-precision invariant and angular momentum is exact about any
origin. Measured: L drift **0.0000%** over 300 s; total-energy band **0.145%**
where kinetic energy alone swings 70%.

The scale is honest. Real `G × 1e6` makes a 68 m rock behave like a ~68 km
asteroid (Dimorphos-class). Surface escape velocity matches the scaled body
exactly. `mu* = 6.5e6 m³/s²` exactly. The boot orbit at 1.2 km runs
**~65 m/s** — the honest Plummer-softened figure from shipped code
(unsuppressed point-mass would say 73.6; the softening is a real ~12%
reduction at that radius, which is §7.2's discoverability in action). Either
way it's comparable to the ship's own speeds, so orbital maneuvering is
*playable*. This is a dwarf-primary / fragment-disk system, not a star
system, and that is the correct fiction.

What you actually do (and what the instruments will soon show):

- **Equivalence principle, made visible.** Accelerometer reads `0.00 g` while
  coasting at any depth in the well, and `27 g` the moment you burn. Gravity
  is not a force you feel.
- **Δv is the score.** Main engine and gun both spend a real propellant budget
  (1300 m/s, enforced). The gun is already a rocket by momentum (3 kg @ 820 m/s
  = 9.35 m/s Δv per round off the full 260 kg hull, Isp 84 s — the same round
  buys more as the tank drains). Tsiolkovsky is checkable.
- **Measure the primary.** Time an orbit, fit `mu = 4π² a³ / T²`. Closer
  orbits reveal the softening — a naive point-mass fit comes out low, which is
  exactly how real gravity science discovers a body is extended.
- **Cavendish in minutes.** Two rocks released at rest plunge together; timing
  recovers their μ to a fraction of a percent. Same experiment Cavendish did,
  now a game.
- **Gravity assists that actually work.** A flyby of the near-static primary
  is net-zero in its frame (|v| conserved at infinity). Real assists need a
  *moving* donor. Slow-and-close is worth ~35× fast-and-far.
- **Roche limit, spin barrier, Keplerian shear** — all real, all inside the
  playable zone, all checkable against published values. A shredded rock
  shears into a ring in ~10 s of differential orbit.

Both halves of determinism are shipped and hashed: the same seed replays
byte-identically (verified since 0a), and since Phase 3 the same seed UNFOLDS
into the same generated system — a stable-named chart (planets, a moon,
Trojans, a disk in the gap) that passed a load-time stability gate (mutual-Hill
spacing, Roche, Routh, a Δv-reachable boot orbit). Sharing a seed means
exploring the exact same system; sharing was measured in Node and in Chrome.
Instruments will carry noise; the logbook will hold
*your* fitted numbers; grading is against ground truth the simulation knows but
never shows you. The math is the spectacle.

See [`docs/DRIFT-SYSTEM-DESIGN.md`](docs/DRIFT-SYSTEM-DESIGN.md),
[`docs/DRIFT-SPACE-PHYSICS-PLAN.md`](docs/DRIFT-SPACE-PHYSICS-PLAN.md), and
[`docs/STATUS.md`](docs/STATUS.md) for the full picture. Phase 1 (star + gravity)
and Phase 2 (Δv wallet + instrument cluster) are shipped, and so is Phase 3:
`#seed=NNNN,#mode=system` boots a GENERATED, gate-verified system — one
simulated year of it holds its orbits to 0.34% (dev/stability.js). Phase 4
(instrument noise + logbook + goals) is next. The SYSTEM HUD carries the
cluster now: accelerometer,
local g, orbital energy with BOUND/ESCAPING, v_esc, the Δv wallet with round
count, and tidal stress — all derived from the shipped physics, measured in
`dev/physics-test.js` §15 and `dev/browser-test.js` §13.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | main engine — 265 m/s², and the recoil is real |
| `A` `D` / `←` `→` | attitude thrusters — torque, not turning in place |
| `Space` | kinetic penetrator — 820 m/s muzzle, 3 kg |
| `S` / `↓` | retro: slew to retrograde and burn against your velocity vector |
| `P` `R` `M` | pause · restart · mute |
| `T` | toggle telemetry |
| `B` | lab mode (no hull damage, no respawn) |
| `Esc` | title |

In SYSTEM, mouse wheel zooms, middle-drag pans, edge-glide pans. The camera
is free-look centered on the barycentre at boot.

### On a phone

Open it on a touch device and a thumb overlay mounts itself — nothing to
toggle, and desktop never sees it.

| Control | Action |
| --- | --- |
| `▲ THRUST` | main engine, held |
| `◀ ▶ TORQUE` | attitude thrusters |
| `FIRE` | penetrator, held for a continuous stream |
| `RETRO` | the same braking burn `S` gives you |
| `PAUSE` / `MUTE` | centred along the top edge, clear of the HUD |
| **drag anywhere** | slide a thumb left or right of where you landed to fire that attitude thruster |

Multi-touch works the way you would want: hold THRUST and FIRE with two thumbs,
lift one and the other keeps burning. Tap anywhere on the title or the stats
screen to launch, since there is no ENTER key on glass.

Touch is not a second control system. Every pad writes into the same `keys`
object `keydown`/`keyup` writes into, so the physics cannot tell a thumb from a
key and all physics assertions apply to either. Releases are routed by
`pointerId` at window level, so a pad that gets hidden mid-hold — you crash
under your own thumb — still releases its key instead of leaving the throttle
stuck open for the next run.

Add `#touch` to the URL to force the overlay on a desktop browser.

## What the simulation actually does

- **Fixed 120 Hz semi-implicit Euler.** The timestep is never variable, so
  nothing tunnels and behaviour never depends on frame rate.
- **Impulse-based contacts** — sequential impulses plus Baumgarte positional
  steering, restitution 0.9, Coulomb friction 0.35. Friction is clamped per
  body, because a point-first penetrator dart has its contact on-axis and
  should get no lever arm from a graze.
- **Momentum is conserved, so the ship pays for everything.** Firing kicks the
  hull backwards. A grazing hit spins you up. Thrusting dumps equal and opposite
  momentum into exhaust particles. In SYSTEM the same law holds with the primary
  in the set.
- **Rock fracture is energetic, not random.** An impact only craters a rock when
  the specific energy ½μv² clears the strength threshold, where μ is the
  reduced mass. Fragments inherit the parent's mass rather than re-rolling a
  radius, so breaking a rock never makes it heavier for free.
- **The attitude computer damps rate** whenever the jets are powered, so a hull
  scrape leaves you recoverable instead of in a permanent 1500°/s tumble.

## Layout

```
index.html        shell, HUD panels, touch overlay, styles
src/              the engine, as ES modules along the band DAG:
                    cfg.js (00-02) · 05-camera.js (05) · bodies.js (10-14) ·
                    solver.js (20) · gravity.js (22) · world.js (30) ·
                    state.js (40-50) · step.js (60) · view.js (70-71) ·
                    audio.js (80) · main.js (90-91, boot)
docs/             design spec, physics plan, architecture, system format,
                  STATUS.md (what's next — read first), DRIFT-GAMIFICATION.md,
                  DEV-PROCESS.md (how multi-session work is run)
dev/              test harnesses (see below) + serve.js (static host)
previews/         screenshots written by the browser test
```

The module boundaries are the region bands (`@region NN:id` tags survived the
split and live inside the files): a module imports only its own band or a
lower one, and `node dev/imports.js` enforces the graph — band direction,
no foreign top-level access, no unresolved names, zero bare specifiers. The
few up-band imports that carry the old backward edges are a declared, named
set, each a call-time function-body read. Reasoning:
[`docs/DRIFT-ARCHITECTURE.md`](docs/DRIFT-ARCHITECTURE.md).

## Tests

All three run headless and exit non-zero on failure.

```bash
node dev/imports.js         # module graph: band DAG, TDZ rules, no free names
node dev/physics-test.js    # 126 assertions, each one a physical law (+determinism)
node dev/browser-test.js    # 110 assertions in real Chrome over http
```

`physics-test.js` loads `src/main.js` (the whole graph) against a stubbed canvas/DOM and asserts
conservation laws directly: momentum and energy bookkeeping, no runaway spin
(a surface may never move faster than the impact that spun it), contacts solved
once per pair, mass-conserving fragmentation, gravity invariants in SYSTEM, and a
90 s random-piloting soak. ARENA replay hashes are byte-identical to pre-gravity
(9847ffe8 / 2ec95536).

`browser-test.js` drives the real game in Chromium via `playwright-core` and
checks what only a browser can: the rAF loop holds frame rate, input reaches the
physics, the state machine transitions, DOM panels track state, resize is safe,
and the console stays clean. Notably it measures the gun in isolation — parked
hull, zero rotation — and verifies that muzzle speed relative to the recoiling
gun is exact and that Σp_rounds = −p_hull. SYSTEM sections confirm the primary
boots as a Body, the circular orbit holds, and the camera behaves.

Its phone sections load a second 844×390 page with `#touch` and drive pointer
events through CDP. Every pad is hit-testable; multi-touch does not cut the
other thumb off; no key survives a crash or a trip back to the title.
Screenshots land in `previews/`.

Playwright browsers live outside the repo (`~/.cache/ms-playwright`). If
`browser-test.js` cannot find one, `npm i playwright-core` and let it download.

## Tuning

All physics constants sit in one `CFG` block in `src/cfg.js`: thrust,
torque, restitution, friction, bullet mass and muzzle speed, rock density and
specific fracture energy, and the SYSTEM dials (`G_SYS`, `STAR_M`, `STAR_R`,
…). The readouts in the HUD are in real units (m/s, rad/s, J, kg·m/s)
because the numbers are supposed to be checkable.
