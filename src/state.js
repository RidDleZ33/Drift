/* DRIFT band 40-50 — the game state machine, all input (keyboard +
   thumb overlay), and the run lifecycle. shake/flash/timeAcc live ON the
   game object: solver/step/view write them, and writes to another module's
   imported `let` are illegal under ESM, properties are not. */
import { TAU, W, CFG, rnd, wrapDelta, canvas, HASH_PARAMS } from './cfg.js';
import { Rock, Ship, Star, PAL, particles, rings, sparks, puff, ring, chunk } from './bodies.js';
import { world } from './world.js';
import { camera, update as cameraUpdate, reset as cameraReset, zoomAt } from './05-camera.js';
import { sfx } from './audio.js';
/* @region 40:state — game object — the TITLE/READY/PLAY/PAUSE/OVER machine */
/* ==========================================================================
   GAME STATE
   ========================================================================== */
const game = {
  state: 'TITLE',        // TITLE | READY | PLAY | PAUSE | OVER
  mode: 'ARENA',         // ARENA | SYSTEM — boot applies #mode from HASH_PARAMS
  t: 0, field: 1, score: 0, kills: 0,
  topSpeed: 0, ready: 0, banner: 0, bannerText: '',
  muted: false, telemetry: true, sandbox: false,
  /* transient screen/loop state — written from solver, step, and the
     frame loop; see the file header for why it rides the game object. */
  shake: 0, flash: 0, timeAcc: 0,
};


/* @region 41:input — keys/KEYMAP — keyboard, panels, banner, run commands */
/* ------------------------------------------------------------------- inputs */
const keys = Object.create(null);
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'fire',
};
addEventListener('keydown', e => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; e.preventDefault(); sfx.unlock(); }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') { sfx.unlock(); startRun(); }
  if (e.code === 'KeyP') pauseToggle();
  if (e.code === 'KeyR') restartRun();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyT') game.telemetry = !game.telemetry;
  if (e.code === 'KeyB') {
    game.sandbox = !game.sandbox;
    if (world.ship) world.ship.invuln = game.sandbox ? 1e9 : 1.5;
    showBanner(game.sandbox ? 'LAB MODE \u2014 no respawn, no hull damage' : 'FIELD MODE');
    game.banner = 2.4;
  }
  if (e.code === 'Escape') toTitle();
}, { passive: false });
addEventListener('keyup', e => {
  const k = KEYMAP[e.code];
  /* A physical release is authoritative: it also clears any thumb still
     holding that same key, so the two input paths can never deadlock a key. */
  if (k) { TOUCH.held[k] = 0; keys[k] = false; paintPads(); }
});

/* --------------------------------------------- camera input (SYSTEM mode)
   Free look lives or dies by `game.mode`: every handler below is gated on
   SYSTEM, and ARENA re-asserts the identity transform every frame
   (updateCameraInput → camera.reset). The camera is band 05: writes here
   are render-path only — nothing in 10–60 reads it, so the replay hashes
   cannot move. Mouse-only by design; touch free-look is an open thread.  */
const ptr = { x: -1, y: -1, inside: false, havePos: false, middle: false, dragX: 0, dragY: 0 };
function cameraInputActive() {
  return game.mode === 'SYSTEM' &&
    (game.state === 'PLAY' || game.state === 'READY' || game.state === 'TITLE');
}
/* Mounted as a function, not at brace depth 0: the foreign-binding scan
   (imports.js §3) forbids touching `canvas` outside a body — the same
   reason the thumb overlay lives inside initTouch().                   */
function mountCameraInput() {
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;            // thumbs steer; they don't pan
    /* Middle-drag delta, computed from the last position rather than
       e.movementX — the latter is engine-inconsistent, and the drag must
       read identically in Chrome and Firefox.                          */
    if (ptr.havePos && ptr.middle && cameraInputActive()) {
      ptr.dragX += e.clientX - ptr.x;
      ptr.dragY += e.clientY - ptr.y;
    }
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.inside = true; ptr.havePos = true;
  });
  canvas.addEventListener('pointerleave', () => { ptr.inside = false; ptr.havePos = false; ptr.middle = false; });
  /* Non-passive: over the canvas the wheel belongs to the camera, and the
     page must not rubber-band-scroll behind it. */
  canvas.addEventListener('wheel', e => {
    if (!cameraInputActive()) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.pow(CFG.ZOOM_STEP, e.deltaY > 0 ? -1 : 1));
  }, { passive: false });
  /* Middle-button capture, released at window level like the thumb pads —
     the routing lesson that kept the throttle from sticking (42:touch). */
  addEventListener('pointerdown', e => {
    if (e.button === 1 && e.target === canvas && cameraInputActive()) {
      ptr.middle = true; ptr.dragX = 0; ptr.dragY = 0;
      e.preventDefault();                             // no autoscroll paste-buffer dance
    }
  });
  addEventListener('pointerup', e => { if (e.button === 1) ptr.middle = false; });
}
mountCameraInput();

/* Per-frame camera maintenance, called from the loop (band 90). ARENA:
   re-pin identity every frame — free camera in the classic mode is a bug,
   not a feature, and a re-pin makes mid-session mode flips exact.
   SYSTEM: the view persists across PAUSE/OVER (a pause must not teleport
   the look-at point); only PLAY/READY/TITLE accept pan/zoom writes.    */
function updateCameraInput(dt) {
  if (game.mode !== 'SYSTEM') { cameraReset(); return; }
  if (!cameraInputActive()) return;
  cameraUpdate(dt, ptr);
  if (ptr.middle) { ptr.dragX = 0; ptr.dragY = 0; }      // consume this frame's drag
}

/* --------------------------------------------------------------- panels (DOM) */
const panels = { title: document.getElementById('title'), stats: document.getElementById('stats') };
function showPanel(name) {
  panels.title.classList.toggle('hidden', name !== 'title');
  panels.stats.classList.toggle('hidden', name !== 'stats');
}
function showBanner(text) { game.bannerText = text; game.banner = 2.2; }

/* Pausing, restarting and muting are reachable from the keyboard AND from the
   touch overlay, so each one is a named function both paths can call.       */
function pauseToggle() {
  if (game.state === 'PLAY') { game.state = 'PAUSE'; showBanner('PAUSED'); }
  else if (game.state === 'PAUSE') { game.state = 'PLAY'; game.banner = 0; }
}
function restartRun() {
  sfx.unlock(); startRun(true);
  game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.topSpeed = 0;
  game.lastDv = 0; game.lastHits = 0;
  resetWorld();
  game.state = 'READY'; game.ready = 2.4; showBanner('IGNITION');
  panels.stats.classList.add('hidden'); panels.title.classList.add('hidden');
}
function toggleMute() {
  game.muted = !game.muted;
  sfx.master && (sfx.master.gain.value = game.muted ? 0 : 0.85);
}

/* @region 42:touch — thumb overlay — writes into `keys`, refcounted by pointer */
/* ==========================================================================
   TOUCH — a thumb overlay for phones.

   The design rule: touch is not a second control system. Every pad writes to
   the very same `keys` object keydown/keyup write to, so not one line of the
   physics knows the difference — and every assertion in the physics suite
   about `up`/`left`/`fire` applies verbatim to a thumb. Nothing is remapped,
   nothing is simulated on top.

   Two surfaces:
     · Pads  — DOM buttons in #pads, one per key, multi-touch, pointer-captured
               so a thumb that slides off the pad still releases cleanly.
     · Drag  — anywhere on the canvas during a run: slide your thumb left or
               right of where you landed to apply that attitude thruster. Same
               bang-bang jets as the pads, just a more instinctive place to
               reach for it.

   `held` refcounts each key by pointer, because two fingers can land on the
   same pad and lifting one should not cut the other off.
   ========================================================================== */
const TOUCH = {
  on: false,           // overlay mounted (coarse pointer, or forced with #touch)
  padsShown: null,     // last state we pushed to #pads, so we only touch the DOM on change
  held: Object.create(null),
  pointers: new Map(), // pointerId -> pad element
  drag: { id: -1, x0: 0, key: null },
};

/* Refcounted key press. `true` presses, `false` releases; the key stays down
   for as long as at least one pointer is holding it.                        */
function pressKey(k, on) {
  if (on) TOUCH.held[k] = (TOUCH.held[k] || 0) + 1;
  else TOUCH.held[k] = Math.max(0, (TOUCH.held[k] || 0) - 1);
  keys[k] = TOUCH.held[k] > 0;
}
function releaseAllKeys() {
  for (const k in TOUCH.held) TOUCH.held[k] = 0;
  TOUCH.pointers.clear();
  TOUCH.drag.id = -1; TOUCH.drag.key = null;
  for (const k in keys) keys[k] = false;
  paintPads();
}

const touchLayer = document.getElementById('touch');
const padBox = document.getElementById('pads');
const padEls = [];

function paintPads() {
  for (const el of padEls) el.classList.toggle('on', !!keys[el.dataset.key]);
}

function initTouch() {
  if (!touchLayer) return;                                  // headless stub DOM

  /* --- pads ------------------------------------------------------------- */
  const padNodes = touchLayer.querySelectorAll ? touchLayer.querySelectorAll('[data-key]') : [];
  for (const el of padNodes) {
    const key = el.dataset.key;
    padEls.push(el);
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { el.setPointerCapture && el.setPointerCapture(e.pointerId); } catch (err) { /* older engines */ }
      TOUCH.pointers.set(e.pointerId, el);
      /* Pads are hidden outside a run, but the overlay is synced per frame —
         ignore a stray press rather than let it leak into the next run.   */
      if (game.state === 'PLAY' || game.state === 'READY') pressKey(key, true);
      paintPads();
      sfx.unlock();                                         // a thumb is a user gesture
    });
  }

  /* Releases are handled once, at window level, and routed by pointerId.
     Doing it per-pad looks tidy but breaks the moment a pad is hidden while
     still held — the run ends under a thumb, #pads goes display:none, the
     finger-up event never reaches the pad, and the throttle sticks open for
     the next run. Captured events bubble to window either way, so this sees
     every release no matter what the overlay is doing.                     */
  const lift = e => {
    const padEl = TOUCH.pointers.get(e.pointerId);
    if (padEl) {
      TOUCH.pointers.delete(e.pointerId);
      pressKey(padEl.dataset.key, false);
    }
    if (TOUCH.drag.id === e.pointerId) {
      if (TOUCH.drag.key) pressKey(TOUCH.drag.key, false);
      TOUCH.drag.id = -1; TOUCH.drag.key = null;
    }
    paintPads();
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  /* iOS Safari will otherwise double-tap-zoom and add a click delay; the pads
     already own the gesture, so swallow the compatibility touch events.    */
  touchLayer.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

  /* --- canvas drag-to-steer --------------------------------------------- */
  const DEAD = 14;                                          // px before a drag counts
  canvas.addEventListener('pointerdown', e => {
    if (!TOUCH.on || e.pointerType === 'mouse') return;
    if (game.state !== 'PLAY' && game.state !== 'READY') return;
    TOUCH.drag.id = e.pointerId; TOUCH.drag.x0 = e.clientX; TOUCH.drag.key = null;
    sfx.unlock();
  });
  canvas.addEventListener('pointermove', e => {
    if (TOUCH.drag.id !== e.pointerId) return;
    const dx = e.clientX - TOUCH.drag.x0;
    const want = Math.abs(dx) < DEAD ? null : (dx > 0 ? 'right' : 'left');
    if (want === TOUCH.drag.key) return;
    if (TOUCH.drag.key) pressKey(TOUCH.drag.key, false);
    TOUCH.drag.key = want;
    if (want) pressKey(want, true);
    paintPads();
  });
  /* A finger that leaves the page (app switch, notification) never sends
     pointerup, and without this the throttle sticks open forever.          */
  addEventListener('blur', releaseAllKeys);
  addEventListener('visibilitychange', () => { if (document.hidden) releaseAllKeys(); });

  /* --- panels: a tap launches, for thumbs and for mice ------------------ */
  const tap = e => { e.preventDefault(); sfx.unlock(); startRun(); };
  panels.title.addEventListener('pointerdown', tap);
  panels.stats.addEventListener('pointerdown', tap);

  /* --- buttons ---------------------------------------------------------- */
  const bPause = document.getElementById('btnPause');
  const bMute = document.getElementById('btnMute');
  if (bPause) bPause.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); pauseToggle(); });
  if (bMute) bMute.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); toggleMute(); });

  /* --- should the overlay be up at all? --------------------------------- */
  /* Coarse pointer is the honest signal; maxTouchPoints catches engines that
     report it differently; #touch forces it on so the browser test can drive
     the phone layout on a desktop viewport.                                */
  const coarse = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
    || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  /* Tokens shed literal '#' the same way the band-00 hash parser does —
     in `#seed=1,#touch` the second '#' is inside the fragment.        */
  const forced = (location.hash || '').replace(/^#/, '').split(',').map(t => t.replace(/^#+/, '')).includes('touch')
    || (location.search || '').includes('touch');
  if (coarse || forced) mountTouch();
}

function mountTouch() {
  TOUCH.on = true;
  document.documentElement.classList.add('touch');
  touchLayer.classList.remove('hidden');
  /* There is no ENTER key on a phone, so the panels have to ask for a tap. */
  const tp = document.getElementById('titlePrompt');
  const op = document.getElementById('overPrompt');
  if (tp) tp.textContent = 'TAP TO LAUNCH';
  if (op) op.textContent = 'TAP TO RELAUNCH';
  const m = document.getElementById('btnMute');
  if (m) m.classList.remove('hidden');
  syncTouchUI();
}

/* Called once per frame. Cheap: the DOM only gets touched when the answer
   actually changes, and on a desktop (overlay never mounted) it returns
   immediately.                                                             */
function syncTouchUI() {
  if (!TOUCH.on) return;
  /* Pads are up while you can fly. Paused, they retract so the frozen field
     and the banner are readable — and a thumb still resting where the thrust
     pad was cannot leak into the run, because releases are routed by
     pointerId at window level rather than through the pad that hid.       */
  const want = game.state === 'PLAY' || game.state === 'READY';
  if (want !== TOUCH.padsShown) {
    TOUCH.padsShown = want;
    padBox && padBox.classList.toggle('hidden', !want);
  }
  const b = document.getElementById('btnPause');
  if (b) {
    const label = game.state === 'PAUSE' ? 'RESUME' : 'PAUSE';
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle('hidden', game.state === 'TITLE' || game.state === 'OVER');
  }
}

initTouch();

/* @region 50:lifecycle — spawn/reset/start/kill/stats — run bookkeeping */
/* ==========================================================================
   RUN LIFECYCLE
   ========================================================================== */
function spawnField(n) {
  const s = world.ship;
  for (let i = 0; i < n; i++) {
    let r, tries = 0, clash;
    do {
      r = new Rock(rnd(W.w), rnd(W.h), 2);
      tries++;
      clash = !!s && Math.hypot(wrapDelta(r.x - s.x, W.w), wrapDelta(r.y - s.y, W.h)) < r.r + 240;
      if (!clash) {
        for (const o of world.rocks) {
          if (Math.hypot(wrapDelta(r.x - o.x, W.w), wrapDelta(r.y - o.y, W.h)) < r.r + o.r + 40) { clash = true; break; }
        }
      }
    } while (clash && tries < 80);
    const a = rnd(TAU), sp = rnd(30, 75);
    r.vx = Math.cos(a) * sp; r.vy = Math.sin(a) * sp;
    world.rocks.push(r);
  }
}

/* SYSTEM world (Phase 1, DESIGN §3.1): an open chart centered on the
   primary — no torus, no fields. The star is a real Body (mass, inertia,
   momentum) and gravity (band 22) is on; every body here carries
   openIntegrate, the per-body contract that wrapPoint must never fold
   unbounded coordinates and that world.includeBody enforces in the
   broadphase and the force pass. The scene is primary + hull on a circular
   orbit (v_c from the same Plummer formula gravity.js ships — measured in
   the physics suite); rocks wait for Phase 3's generator (see the scene
   note below — ARENA-mass rocks would chase each other, not the primary).
   The camera lands zoomed out so primary + hull fit one frame; free look
   (0b) does the rest. Follow-cam policy is a Phase 2 call (STATUS open
   thread).                                                              */
function spawnSystem() {
  world.star = new Star(0, 0);
  const R = world.star.r;
  const mu = CFG.G_SYS * CFG.G_SCALE * world.star.m;   // G_eff · M*
  /* v_circ in the Plummer field: v² = μ·r²/(r² + R*²)^{3/2} — the same
     softened field gravity() integrates; gravity.js re-exports the
     formula for the harness so boot and test cannot both be wrong.    */
  /* Softening is per-PAIR (R* = r_A + r_B — gravity.js softLen), so the
     hull's circular speed must use the star+hull length, not the star
     alone: with R fixed at 500 m the boot orbit would land 1 % eccentric
     (measured r ∈ [1200, 1225] before the correction).                  */
  const circ = (r, Rs) => { const s = r * r + Rs * Rs; return Math.sqrt(mu * r * r / (s * Math.sqrt(s))); };
  const open = b => { b.openIntegrate = true; return b; };

  /* The scene: primary + hull on a circular orbit (v_c ≈ 65 m/s at 1.2 km,
     a 116 s period — the §4.2 regime). Rocks wait for Phase 3's generator:
     ARENA-mass rocks (2e9 kg) outweigh M* = 1e6 kg by 2000×, so scripted
     "orbiting" rocks would chase EACH OTHER, not the primary — the disk
     mass rule (DESIGN §4.1 #4: disk ≤ 3% of M*) is what makes them fit,
     and that ships with the generator.                                  */
  const s = new Ship(CFG.SHIP_ORBIT_R, 0);
  s.a = -Math.PI / 2;                                  // prograde (CCW)
  s.vy = circ(CFG.SHIP_ORBIT_R, R + s.r);
  world.ship = open(s);

  cameraReset();                                       // identity, pan = centre…
  camera.pan.x = 0; camera.pan.y = 0;                  // …barycentre at centre…
  zoomAt(W.w * 0.5, W.h * 0.5, CFG.SYS_BOOT_ZOOM);     // …primary + hull in frame
}

function resetWorld() {
  world.rocks.length = 0; world.bullets.length = 0;
  particles.length = 0; rings.length = 0; sparks.length = 0;
  if (game.mode === 'SYSTEM') { spawnSystem(); return; }
  world.star = null;                                   // ARENA never has a primary
  world.ship = new Ship(W.w * 0.5, W.h * 0.5);
  spawnField(Math.min(3 + game.field, 9));
}

function startRun(force) {
  if (force) { game.state = 'PLAY'; }
  if (game.state === 'TITLE' || game.state === 'OVER') {
    game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.topSpeed = 0;
    game.lastDv = 0; game.lastHits = 0;
    resetWorld();
    panels.stats.classList.add('hidden'); panels.title.classList.add('hidden');
    game.state = 'READY'; game.ready = 2.4; showBanner('IGNITION');
    sfx.spin();
  } else if (game.state === 'PAUSE') {
    game.state = 'PLAY'; game.banner = 0;
  }
}
function toTitle() {
  game.state = 'TITLE'; game.banner = 0; game.timeAcc = 0;
  resetWorld(); world.ship.invuln = 1e9;
  showPanel('title');
}

function killShip(ship) {
  ship.dead = true;
  sfx.boom(2); sfx.alarm();
  game.flash = 1; game.shake = 26;
  const cx = ship.x, cy = ship.y;
  for (let i = 0; i < 3; i++) ring(cx, cy, 4, 60 + i * 70, 0.5 + i * 0.25, i ? PAL.mag : '#ffffff', 3 - i);
  puff(cx, cy, 90, 420, 1.1, 2, '#ffe6b0', true);
  puff(cx, cy, 40, 160, 2.2, 6, '#54687a', false, 'smoke');
  for (let i = 0; i < 26; i++) {
    const a = rnd(TAU), s = rnd(80, 340);
    chunk(cx, cy, Math.cos(a) * s, Math.sin(a) * s, rnd(5, 16), rnd(0.6, 1.8), rnd() > 0.5 ? PAL.cy : '#cfe6f2');
  }
  game.lastHits = ship.hits;
  game.lastDv = ship.dv;
  world.ship = null;
  game.state = 'OVER';
  document.getElementById('overTitle').textContent = 'HULL BREACH';
  fillStats();
  showPanel('stats');
}

function fillStats() {
  document.getElementById('sTime').textContent = game.t.toFixed(1) + ' s';
  document.getElementById('sKills').textContent = game.kills;
  document.getElementById('sHits').textContent = world.ship ? world.ship.hits : (game.lastHits || 0);
  document.getElementById('sDv').textContent = (game.lastDv ? game.lastDv.toFixed(0) : '0') + ' m/s';
  document.getElementById('sTop').textContent = game.topSpeed.toFixed(0) + ' m/s';
  document.getElementById('sScore').textContent = game.score;
}

function nextField() {
  game.field++;
  game.score += 500;
  world.ship.invuln = 2.2;
  spawnField(Math.min(3 + game.field, 9));
  showBanner('FIELD ' + game.field + '  //  +500');
  sfx.spin();
}

export { game, keys, KEYMAP, TOUCH, pressKey, releaseAllKeys, paintPads, showPanel, showBanner,
  pauseToggle, restartRun, toggleMute, initTouch, mountTouch, syncTouchUI, updateCameraInput,
  spawnField, resetWorld, startRun, toTitle, killShip, fillStats, nextField };
