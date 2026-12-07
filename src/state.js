/* DRIFT band 40-50 — the game state machine, all input (keyboard +
   thumb overlay), and the run lifecycle. shake/flash/timeAcc live ON the
   game object: solver/step/view write them, and writes to another module's
   imported `let` are illegal under ESM, properties are not. */
import { TAU, W, CFG, rnd, wrapDelta, canvas, HASH_PARAMS, getSeed, reseed } from './cfg.js';
import { Rock, Ship, Star, PAL, particles, rings, sparks, puff, ring, chunk } from './bodies.js';
import { world } from './world.js';
import { generateSystem } from './gen.js';
import { validateSystem, checkSids } from './sysformat.js';
import { placeTurn } from './rails.js';
import { warpFactor } from './warp.js';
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
  /* SYSTEM chart state (Phase 3): the warp dial + its suspension reason
     (main's frame loop writes the allowed factor every frame), the
     chart-edge readout for the HUD, and the identity of the loaded
     system (name/id from the manifest; claims key on the id — C8). */
  warpIdx: 0, warpOn: 1, warpReason: '',
  offChart: false, chartHeading: 0,
  sysName: '', sysId: '', sysNote: '',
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
  /* WARP (SYSTEM only, DESIGN §3.3): [ and ] walk the substep ladder
     1→4→16→64. The dial is intent; the frame loop's warpAllowed decides
     what is actually safe this frame (contact pending or a body inside
     3 radii suspends it), and the HUD prints both. In ARENA the keys
     do nothing — the arcade field has one clock.                        */
  if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && game.mode === 'SYSTEM') {
    game.warpIdx = Math.max(0, Math.min(4, game.warpIdx + (e.code === 'BracketRight' ? 1 : -1)));
    sfx.unlock();
    showBanner(warpFactor(game) + '\u00d7 WARP');
    game.banner = 1.2;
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

/* SYSTEM world (Phase 3, DESIGN §3.1/§3.3/§4): an open chart centered on
   the primary — no torus, no fields; every body carries openIntegrate
   (the per-body contract world.includeBody enforces in the broadphase and
   the force pass). The world is GENERATED: the run seed spends itself on
   a FORMAT manifest (gen.js, band 32), the manifest passes the stability
   gate (sysformat.js, band 34) — the seam the phase prompt worried about
   dissolves because band 40 sits above both — and each body is
   instantiated at an EXACT turning point of the same softened two-body
   band 22 integrates (rails.placeTurn, per-PAIR R* = R* + r_body, the
   gravity.js softLen contract). A gate rejection never kills the game:
   boot falls back to the scripted Phase-1 scene and says so (the fuzz in
   §16 is what makes that branch dead code in practice).

   Two honest chart-prep steps, both standard celestial-mechanics and
   both recorded in STATUS: (1) momentum clean — the generated bodies are
   placed independently, so the chart starts with a small COM drift
   (~1 m/s); subtracting it puts the sim in the barycentre frame, the
   Galilean-natural chart frame, and stops bound planets from drifting
   through the origin-centered lost ring (the chart is translation-
   invariant; the cull is an origin choice); (2) the moon composes —
   its elements are PLANET-CENTERED (regular satellite), so its absolute
   state is the parent's state plus the relative turn state.           */
function spawnSystem() {
  /* Reseed the stream to the run seed BEFORE drawing the system: the
     world build becomes independent of how much PRNG the view or the
     particles consumed first (restarts included) — "same seed ⇒ same
     world" literally, the §4.3 save-file property, and §13's replay
     hash now covers a generated world. At first boot the stream is
     already here, so the pinned ARENA hashes cannot move.            */
  reseed(getSeed());
  loadSystem(generateSystem(getSeed()));
}

/* Instantiate a manifest into a fresh chart (harness-exported so §16
   builds AUTHORED manifests: DESIGN §3.3's 600-free-body perf claim is
   then measured through the shipped door, not a test-only copy of the
   build). It validates its own input — a rejected manifest keeps the
   Phase-1 scripted scene and says why (boot never dies on data). The
   disk expansion draws from the shared stream, so a given seed
   reproduces the same chart bit-for-bit (C8).                          */
function loadSystem(mf) {
  const gate = validateSystem(mf);
  world.lost.length = 0;
  game.offChart = false; game.warpIdx = 0; game.warpOn = 1; game.warpReason = '';
  game.sysName = gate.ok ? mf.name : '';
  game.sysId = gate.ok ? mf.id : '';
  game.sysNote = '';
  loadChart(mf, gate);
  cameraReset();                                       // identity, pan = centre…
  camera.pan.x = 0; camera.pan.y = 0;                  // …barycentre at centre…
  zoomAt(W.w * 0.5, W.h * 0.5, gate.ok ? CFG.GEN_BOOT_ZOOM : CFG.SYS_BOOT_ZOOM);
}

/* The build itself: primary + hull + (if the gate passed) the manifest's
   bodies, each at an exact turning point of the shipped softened
   two-body. Split from loadSystem only so the camera lines above stay
   readable; nothing here touches the view.                              */
function loadChart(mf, gate) {
  world.rocks.length = 0;   /* loading a SYSTEM replaces the chart, always */
  world.star = new Star(0, 0);
  const R = world.star.r;
  /* An authored primary may disagree with the dial: M* = μ* / G_eff, so
     the manifest's mu SETS the primary (a generated one reproduces the
     dial exactly — μ* = G_eff·CFG.STAR_M, §4.1 rule 1).               */
  const mu = mf.primary.mu;
  world.star.setMass(mu / (CFG.G_SYS * CFG.G_SCALE));
  world.star.openIntegrate = true;
  const circ = (r, Rs) => { const s = r * r + Rs * Rs; return Math.sqrt(mu * r * r / (s * Math.sqrt(s))); };
  const open = b => { b.openIntegrate = true; return b; };

  const s = new Ship(CFG.SHIP_ORBIT_R, 0);
  s.a = -Math.PI / 2;                                  // prograde (CCW)
  s.vy = circ(CFG.SHIP_ORBIT_R, R + s.r);              // per-pair softening
  world.ship = open(s);

  if (gate.ok) {
    /* Instantiate elements → states. Planets/trojans orbit the primary
       (placeTurn at periapsis, pair R*); moons compose onto their
       parent; the disk expands mass-conservingly (FORMAT §10 Q2: equal
       shares of mTotal, radii from the drawn band, decoupled masses —
       the §4.1 scale model, see gen.js header). sid rides every body:
       claims (Phase 8) key on it and the harness asserts its shape.   */
    const made = [];
    const byIndex = [];
    mf.bodies.forEach((b, i) => {
      if (b.kind === 'disk') {
        const each = b.mTotal / b.n;
        const GA = Math.PI * (3 - Math.sqrt(5));       // golden angle: no clumps
        for (let k = 0; k < b.n; k++) {
          const a = b.a0 + (b.a1 - b.a0) * ((k + 0.5) / b.n);
          const e = rnd(0, b.eMax);
          const arg = k * GA + rnd(-0.05, 0.05);
          made.push(instantiate(b.mat, a, e, each, rnd(b.rMin, b.rMax), arg,
            b.sid + '-' + k, null, R, mu));
        }
        byIndex[i] = made[made.length - 1];            // nothing refs a disk
        return;
      }
      const body = b.kind === 'moon'
        ? instantiateMoon(b, byIndex[b.parent], R)
        : instantiate(b.mat || 'rubble', b.a, b.e || 0, b.m, b.R, b.arg || 0, b.sid, null, R, mu);
      byIndex[i] = body;
      made.push(body);
    });
    world.rocks.push(...made);
    /* Claims key on sid (C8): two live bodies answering to one id is
       data corruption — the gate refuses rather than race, and §16
       fuzzes the same audit. A generated duplicate should be
       impossible; the sysNote makes it visible if it ever happens.   */
    if (!checkSids(world.rocks).ok) game.sysNote = 'DUP SID — claims disabled';
    momentumClean();
  } else {
    /* Dead branch in practice (§16 fuzzes 300 seeds through this exact
       path and demands zero failures); kept because boot must never die
       on data. The fallback is the Phase-1 scripted scene.            */
    game.sysName = '';
    game.sysNote = 'GEN REJECTED: ' + gate.errors[0];
  }
}

/* One manifest body → one live Rock on the chart. The state comes from
   rails.placeTurn — the exact (r_p, v_p) turning point of the Plummer
   two-body with the SAME pair softening the pass will apply, so the
   initial condition agrees with the shipped kernel instead of a
   textbook ellipse the sim never integrates. Mass decouples from radius
   (the scale model, gen.js header): setMass/setInertia override the
   Rock constructor's density-derived numbers.                          */
function instantiate(mat, a, e, m, r, arg, sid, parent, starR, mu) {
  const rp = a * (1 - e);
  const st = placeTurn(mu, rp, a * (1 + e), starR + r, arg);
  return armRock(new Rock(st.x, st.y, 2), m, r, st.vx, st.vy, sid, mat);
}
function instantiateMoon(b, par, starR) {
  /* Planet-centered regular satellite: the relative turn state uses the
     PAIR μ (G_eff·m_parent — the same product the pass applies between
     the two) and the pair softening length; the absolute state is the
     parent's velocity plus the relative one.                          */
  const muP = CFG.G_SYS * CFG.G_SCALE * par.m;
  const rp = b.a * (1 - (b.e || 0));
  const st = placeTurn(muP, rp, b.a * (1 + (b.e || 0)), par.r + b.R, b.arg || 0);
  return armRock(new Rock(par.x + st.x, par.y + st.y, 2), b.m, b.R,
    par.vx + st.vx, par.vy + st.vy, b.sid, b.mat);
}
function armRock(rk, m, radius, vx, vy, sid, mat) {
  rk.r = radius;
  rk.setMass(m);                                       // gravitational handle
  rk.setInertia(0.4 * m * radius * radius);            // ~solid sphere
  rk.vx = vx; rk.vy = vy;
  rk.av = 0;                                           // spin starts at rest
  rk.sid = sid;                                        // claims key (C8)
  rk.mat = mat || 'rubble';                            // taxonomy id — fracture is Phase 5
  return rk.openIntegrate ? rk : (rk.openIntegrate = true, rk);
}

/* Subtract the center-of-mass velocity from the chart (see spawnSystem
   header). Momentum is a Galilean gauge choice; zeroing it puts the sim
   in the barycentre frame so the origin-centered chart rings mean what
   they say. The star recoils like everything else — it is a real Body. */
function momentumClean() {
  const list = [world.star, world.ship, ...world.rocks];
  let m = 0, px = 0, py = 0;
  for (const b of list) { m += b.m; px += b.m * b.vx; py += b.m * b.vy; }
  const ux = px / m, uy = py / m;
  for (const b of list) { b.vx -= ux; b.vy -= uy; }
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
  spawnField, resetWorld, startRun, toTitle, killShip, fillStats, nextField, loadSystem };
