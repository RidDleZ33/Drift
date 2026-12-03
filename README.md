# DRIFT // Newtonian Asteroids

Asteroids, but nothing is scripted. Every rock on screen is a rigid body with
mass, moment of inertia and momentum, and the ship is one too. Physics runs at a
fixed 120 Hz and Newton does the acting.

Play it on any static http(s) host — GitHub Pages, Netlify, or locally via
`node dev/serve.js`. No build step, no bundler, no dependencies to install:
plain ES modules served as-is.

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
key and all 56 physics assertions apply to either. Releases are routed by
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
  momentum into exhaust particles.
- **Rock fracture is energetic, not random.** An impact only craters a rock when
  the specific energy ½μv² clears the strength threshold, where μ is the
  reduced mass. Fragments inherit the parent's mass rather than re-rolling a
  radius, so breaking a rock never makes it heavier for free.
- **The attitude computer damps rate** whenever the jets are powered, so a hull
  scrape leaves you recoverable instead of in a permanent 1500°/s tumble.

## Layout

```
index.html        shell, HUD panels, touch overlay, styles
src/              the engine, as 9 ES modules along the band DAG:
                    cfg.js (00-02) · bodies.js (10-14) · solver.js (20) ·
                    world.js (30) · state.js (40-50) · step.js (60) ·
                    view.js (70-71) · audio.js (80) · main.js (90-91, boot)
docs/             design spec, physics plan, architecture, system format,
                  STATUS.md (what's next — read first), DEV-PROCESS.md (how
                  multi-session work is run)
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
node dev/physics-test.js    # 56 assertions, each one a physical law (+determinism)
node dev/browser-test.js    # 73 assertions in real Chrome over http
```

`physics-test.js` loads `src/main.js` (the whole graph) against a stubbed canvas/DOM and asserts
conservation laws directly: momentum and energy bookkeeping, no runaway spin
(a surface may never move faster than the impact that spun it), contacts solved
once per pair, mass-conserving fragmentation, and a 90 s random-piloting soak.

`browser-test.js` drives the real game in Chromium via `playwright-core` and
checks what only a browser can: the rAF loop holds frame rate, input reaches the
physics, the state machine transitions, DOM panels track state, resize is safe,
and the console stays clean. Notably it measures the gun in isolation — parked
hull, zero rotation — and verifies that muzzle speed relative to the recoiling
gun is exact and that Σp_rounds = −p_hull.

Its last two sections cover the phone. A second 844×390 page loads with
`#touch`, and pointer events go in through CDP with `pointerType:'touch'`, so
the game sees what a handset actually sends. It asserts that every pad is
hit-testable at its own centre, then holds each one and measures the physics
response: throttle reaching 1.00, the gun cycling to `FIRE_CD`, retro
slewing and then braking 260 → ~13 m/s, a thumb-drag across open space
latching the starboard jet and swapping to port as it crosses centre. It also
checks the two things multi-touch gets wrong in most implementations — lifting
one thumb must not cut the other off, and no key may survive a crash or a trip
back to the title. Then the desktop page asserts the overlay never mounted
there at all. Screenshots land in `previews/m1..m4-*.png`.

Playwright browsers live outside the repo (`~/.cache/ms-playwright`). If
`browser-test.js` cannot find one, `npm i playwright-core` and let it download.

## Tuning

All physics constants sit in one `CFG` block in `src/cfg.js`: thrust,
torque, restitution, friction, bullet mass and muzzle speed, rock density and
specific fracture energy. The readouts in the HUD are in real units (m/s, rad/s,
J, kg·m/s) because the numbers are supposed to be checkable.
