/* ============================================================================
   DRIFT // Newtonian Asteroids — main (band 90-91)
   A rigid-body sandbox: every rock is a body with mass, inertia and momentum.
   Physics runs on a fixed 120 Hz accumulator, semi-implicit Euler, with
   impulse-based contact resolution (sequential impulses + Baumgarte steering).
   No scripted movement, no "bounce off invisible box" — Newton does the acting.

   This module owns boot and the window.__drift test surface. It is the only
   entry point: index.html loads it as <script type="module">, dev/stub.js
   imports it for headless physics. Load order: importing main pulls cfg →
   bodies → solver → world → state → audio → step → view, each module fully
   evaluated before the next; the deliberate cycles (solver→state→audio)
   carry only function-body reads — ARCHITECTURE §1.1 exp 3.
   ========================================================================== */
'use strict';

import { CFG, W, canvas, ctx, SEED_PIN, HASH_PARAMS, reseed, getSeed } from './cfg.js';
import { Body, Rock, Ship, Star, Bullet, Particle, PAL, particles, sparks, rings } from './bodies.js';
import { world, broadphase, includeBody } from './world.js';
import { gravityConfig, applyGravity, potentialEnergy, angularMomentum, circSpeed, softLen, localField } from './gravity.js';
import { contacts, contactCount, testPair, solveContact, projectPositions, noteImpact, onImpact, fracture } from './solver.js';
import { game, keys, TOUCH, pressKey, paintPads, showPanel, pauseToggle, restartRun, toggleMute, resetWorld, startRun, toTitle, spawnField, loadSystem, syncTouchUI, updateCameraInput } from './state.js';
import { camera, reset as cameraReset } from './05-camera.js';
import { step } from './step.js';
import { properAccel, localG, orbitState, tidal, roundDv, readouts, elements } from './instruments.js';
import { warpAllowed, warpFactor, chartCull } from './warp.js';
import { predictArc, placeTurn, keplerSolve, period, hillMut, hillSphere, gladmanDelta } from './rails.js';
import { generateSystem } from './gen.js';
import { validateSystem, checkSids, MATERIALS, hohmann } from './sysformat.js';
import { resize as resizeVp, stars, render as viewRender, drawHUD as viewDrawHUD } from './view.js';
import { sfx } from './audio.js';

/* The viewport struct (ARCH §8.2): the render band takes {canvas, ctx, W}
   as an argument instead of importing the symbols, so view.js holds zero
   DOM bindings. Assembling it here is legal at brace depth 0 by the §2
   proof — nothing imports main.js, so this is the entry module and ESM
   guarantees every dependency evaluated before this line runs.         */
const vp = { canvas, ctx, W };
/* Harness-stable wrappers: the band-70 entries take vp first, but the
   ARCH §6 surface (stub.js, physics-test §12) calls render(now) /
   resize() / drawHUD(now) — main.js is the adapter that keeps that
   contract while the internals thread the struct through.              */
const render = now => viewRender(vp, now);
const resize = () => resizeVp(vp);
const drawHUD = now => viewDrawHUD(vp, now);

/* @region 90:loop — frame(now) — variable frame, fixed physics accumulator */
/* ==========================================================================
   MAIN LOOP — variable frame, fixed physics
   ========================================================================== */
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.25) dt = 0.25;

  if (game.state === 'READY') {
    game.ready -= dt;
    if (game.ready <= 0) { game.state = 'PLAY'; game.banner = 0; }
    // drift the field into existence while counting down
    for (const r of world.rocks) r.integrate(dt);
    particles.length && particles.forEach(p => p.step(dt));
  } else if (game.state === 'PLAY') {
    /* WARP (SYSTEM, DESIGN §3.3): the dial asks for K ∈ {1,4,16,64}
       substeps per frame — time itself runs K× faster; the integrator is
       fixed-step, so warp is free (the §3.3 argument), and warpAllowed
       suspends it to 1 whenever a collision could hide in a skipped
       interval. Multiplying the wall dt before it enters the accumulator
       is the honest place: the accumulator still consumes exact CFG.DT
       slices, so warp never changes step order or dt — only how much
       wall time buys. The measured cost is the real leash: the shipped
       chart runs ~7.6 ms/step at 600 bodies, so warp-64 there is half a
       second of work per frame and the browser throttles itself; the
       HUD prints the factor so the player reads the trade. ARENA:
       warpAllowed returns 1 — the classic loop is byte-identical.      */
    const allow = warpAllowed(game, world, contactCount());
    game.warpOn = allow.k; game.warpReason = allow.reason;
    game.timeAcc += dt * allow.k;
    let guard = 0;
    while (game.timeAcc >= CFG.DT && guard++ < 400 * allow.k) { step(CFG.DT); game.timeAcc -= CFG.DT; }
    /* Chart-edge seam (DESIGN §3.4): once per rendered frame — the rings
       are 20/40 km and the fastest thing here covers < 500 m per frame,
       so per-frame sampling cannot miss a cull by more than that. It
       marks escapees dead (includeBody stops counting them — the §10.2
       #10 seam) and refreshes the HUD's chart flags.                   */
    chartCull(world, game);
  } else if (game.state === 'TITLE') {
    // attract mode: a slow, real simulation behind the title
    game.timeAcc += dt;
    let guard = 0;
    while (game.timeAcc >= CFG.DT && guard++ < 200) { step(CFG.DT); game.timeAcc -= CFG.DT; }
    if (world.ship) { world.ship.invuln = 99; }
  }
  if (game.state === 'OVER') {
    game.timeAcc += dt;
    while (game.timeAcc >= CFG.DT) { step(CFG.DT); game.timeAcc -= CFG.DT; }
  }
  if (game.state === 'PAUSE') { game.shake *= Math.exp(-6 * dt); game.flash = Math.max(0, game.flash - dt * 2); }

  updateCameraInput(dt);
  syncTouchUI();
  render(now);
  requestAnimationFrame(frame);
}

/* @region 91:boot — bootstrap + window.__drift test surface */
/* ---------------------------------------------------------------- bootstrapping */
addEventListener('resize', resize);
resize();
/* Mode selection (0b): the comma-list hash (`#seed=N,#mode=system,#touch`)
   is parsed in band 00; boot is where it becomes game state. Anything
   unrecognised — or absent — stays ARENA, the zero-change default.     */
if (HASH_PARAMS.mode === 'SYSTEM') game.mode = 'SYSTEM';
cameraReset();                                              // identity; ARENA re-pins it per frame
game.field = 1;
resetWorld();
world.ship.invuln = 1e9;      // attract-mode ship is a camera, not a target
game.state = 'TITLE';
showPanel('title');
if (location.hash === '#fast') { game.state = 'PLAY'; showPanel('none'); }

/* small test surface so the harness can poke the sim */
const __drift = {
  game, world, CFG, startRun, step, fracture, spawnField,
  get rocks() { return world.rocks; },
  get bullets() { return world.bullets; },
  get ship() { return world.ship; },
  /* Replace the pressed-key set, never merge into it. A merge made `setKeys({})`
     a no-op, so a section that held FIRE leaked that held key into every later
     section — the ship kept shooting during a momentum assertion, and the
     escaping bullets (not the solver) were what broke it.                    */
  setKeys(k) {
    for (const key in keys) delete keys[key];
    for (const key in k) keys[key] = !!k[key];
    /* The test harness owns `keys` directly, so refcounts would go stale.
       Clearing them keeps a harness-driven release honest.                */
    for (const key in TOUCH.held) TOUCH.held[key] = 0;
    paintPads();
  },
  touch: TOUCH, keys, pressKey, pauseToggle, restartRun, toggleMute,
  get mode() { return game.mode; },
  camera,                                   // band 05: the harness asserts on its state
  /* Phase 1: the gravity pass + the primary are harness-visible. The
     physics/browser suites assert conservation through these, not
     through hand-rolled copies of the same math.                       */
  gravity: { config: gravityConfig, apply: applyGravity, potential: potentialEnergy,
    angularMomentum, circSpeed, softLen, localField },
  /* Phase 2: the instrument readouts are harness-visible so the suites
     measure the shipped derived quantities, not re-rolls of the math.   */
  instruments: { properAccel, localG, orbitState, tidal, roundDv, readouts },
  /* Phase 3: generator, gate, rails, and the warp/cull policy are
     harness-visible so §16 measures the shipped chart machinery.       */
  chart: { generate: generateSystem, validate: validateSystem, checkSids, loadSystem: mf => loadSystem(mf),
    materials: MATERIALS, hohmann, predictArc, placeTurn, keplerSolve,
    period, hillMut, hillSphere, gladmanDelta, warpAllowed, warpFactor, chartCull },
  get star() { return world.star; },
  includeBody,
  get contactCount() { return contactCount(); },
  reseed, seedPin: SEED_PIN, get seed() { return getSeed(); },
};
window.__drift = __drift;

requestAnimationFrame(frame);

/* The harness contract (ARCH §6): dev/stub.js and the probes read internals
   from these exports instead of the old bare-name epilogue. */
export {
  CFG, W, canvas, ctx, vp, SEED_PIN, HASH_PARAMS, reseed, getSeed,
  Body, Rock, Ship, Star, Bullet, Particle, PAL, particles, sparks, rings,
  world, broadphase, includeBody,
  gravityConfig, applyGravity, potentialEnergy, angularMomentum, circSpeed, softLen, localField,
  properAccel, localG, orbitState, tidal, roundDv, readouts, elements,
  generateSystem, validateSystem, checkSids, MATERIALS, hohmann,
  predictArc, placeTurn, keplerSolve, period, hillMut, hillSphere, gladmanDelta,
  warpAllowed, warpFactor, chartCull,
  contacts, contactCount, testPair, solveContact, projectPositions, noteImpact, onImpact, fracture,
  game, keys, TOUCH, pressKey, paintPads, showPanel, pauseToggle, restartRun, toggleMute,
  resetWorld, startRun, toTitle, spawnField, loadSystem, syncTouchUI, updateCameraInput, camera,
  cameraReset,
  step, resize, stars, render, drawHUD, sfx,
  frame, __drift,
};
