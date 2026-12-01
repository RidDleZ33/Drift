# DRIFT // Newtonian Asteroids

Asteroids, but nothing is scripted. Every rock on screen is a rigid body with
mass, moment of inertia and momentum, and the ship is one too. Physics runs at a
fixed 120 Hz and Newton does the acting.

Open `index.html` in a browser. No build step, no dependencies, no server.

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
index.html        shell, HUD panels, styles
game.js           everything: bodies, solver, render, audio, input
dev/              test harnesses (see below)
previews/         screenshots written by the browser test
```

## Tests

Both harnesses run headless and exit non-zero on failure.

```bash
node dev/physics-test.js    # 52 assertions, each one a physical law
node dev/browser-test.js    # 35 assertions in real Chrome
```

`physics-test.js` loads `game.js` against a stubbed canvas/DOM and asserts
conservation laws directly: momentum and energy bookkeeping, no runaway spin
(a surface may never move faster than the impact that spun it), contacts solved
once per pair, mass-conserving fragmentation, and a 90 s random-piloting soak.

`browser-test.js` drives the real game in Chromium via `playwright-core` and
checks what only a browser can: the rAF loop holds frame rate, input reaches the
physics, the state machine transitions, DOM panels track state, resize is safe,
and the console stays clean. Notably it measures the gun in isolation — parked
hull, zero rotation — and verifies that muzzle speed relative to the recoiling
gun is exact and that Σp_rounds = −p_hull.

Playwright browsers live outside the repo (`~/.cache/ms-playwright`). If
`browser-test.js` cannot find one, `npm i playwright-core` and let it download.

## Tuning

All physics constants sit in one `CFG` block at the top of `game.js`: thrust,
torque, restitution, friction, bullet mass and muzzle speed, rock density and
specific fracture energy. The readouts in the HUD are in real units (m/s, rad/s,
J, kg·m/s) because the numbers are supposed to be checkable.
