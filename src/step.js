/* DRIFT band 60 — step(dt): the fixed 120 Hz integration order. This is
   the only place the per-step sequence is written; new subsystems get their
   own band and are called from here (ARCH §4 rule 2). */
import { TAU, CFG, rnd, lerp, clamp, wrapPI } from './cfg.js';
import { Particle, Bullet, PAL, particles, sparks, rings, puff } from './bodies.js';
import { world, broadphase } from './world.js';
import { gravityConfig, applyGravity } from './gravity.js';
import { contacts, resetContacts, contactCount, testPair, solveContact, projectPositions, noteImpact } from './solver.js';
import { game, keys, nextField } from './state.js';
import { sfx } from './audio.js';
/* @region 60:step — step(dt) — the fixed 120 Hz integration order */
/* ==========================================================================
   PHYSICS STEP
   ========================================================================== */
function step(dt) {
  const ship = world.ship;
  game.t += dt;
  if (game.banner > 0) game.banner -= dt;

  /* ---- ship control: forces and torques, not teleporting ---------------- */
  if (ship && !ship.dead) {
    /* Accelerometer substrate: the velocity snapshot at the top of the
       step. The band-44 readout differences (v − pv)/dt against the
       band-22 field to get proper acceleration — so the snapshot must
       precede every velocity change this step makes (control, gravity,
       contacts). Property write on the ship; no foreign let (ARCH §4). */
    ship.pvx = ship.vx; ship.pvy = ship.vy;
    ship.invuln = Math.max(0, ship.invuln - dt);
    ship.fireCd = Math.max(0, ship.fireCd - dt);
    ship.flash = Math.max(0, ship.flash - dt * 3);

      let throttle = keys.up ? 1 : 0;
    ship.retro = false;

    /* retro-assist: hold S to burn against the velocity vector (a real
       braking burn: the throttle is modulated by how well you are pointed
       retrograde, and the RCS slews you there automatically).            */
    if (keys.down) {
      const sp = ship.speed();
      if (sp > 14) {
        const want = Math.atan2(-ship.vy, -ship.vx);
        const err = wrapPI(want - ship.a);
        ship.retro = true;
        ship.av = lerp(ship.av, clamp(err * 3.4, -CFG.SPIN_MAX, CFG.SPIN_MAX), 1 - Math.exp(-7 * dt));
        throttle = clamp(1 - Math.abs(err) * 2.6, 0, 1);
      }
    } else {
      const turn = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
      if (turn) ship.av += turn * CFG.TORQUE * dt;
      /* Rate damping runs whenever the attitude jets are powered, not only
         while you steer. Without it a glancing hull scrape leaves the ship in
         a permanent 1500\u00b0/s tumble with no way out \u2014 the contact torque is
         real and should be felt, but a real flight computer damps rate, and so
         does this one. Torque / damping = 6 rad/s of authority against a 3.2
         rad/s limit, so hard-over handling is unchanged.                    */
      ship.av -= ship.av * CFG.SPIN_DAMP * dt;
      ship.av = clamp(ship.av, -CFG.SPIN_MAX, CFG.SPIN_MAX);
    }
    /* Δv/propellant enforcement (DESIGN §5, SYSTEM only — ARENA avail =
       Infinity short-circuits the clamp, so the classic arithmetic is
       byte-identical and the replay hashes hold). The wallet is
       min(dvLeft, ve·tank): the budget (§5.2's recommended ~1300 m/s)
       binds before the 130 kg tank's 1496 m/s, by design — the tank is
       the physical body, the wallet is the game's score. A demand
       bigger than the wallet buys exactly what is left (a fractional
       final burn, no negative fuel). Propellant mass drains Tsiolkovsky-
       coupled: dv = ve·ln(m₀/m) in rate form → dm = dv·m/ve, so a logged
       burn and the ship's own mass both check out (asserted in physics
       §15). Fuel sits at the centre of mass, so inertia stays.         */
    let avail = Infinity;
    if (game.mode === 'SYSTEM') {
      /* Physical tank bound, exact: remaining propellant \u0394v is ve\u00b7ln(m/m_dry)
         (Tsiolkovsky inverted), not ve\u00b7tank — the linear proxy overstates
         a full tank 188\u00d7. m > dry whenever tank > 0, so the log is > 0.  */
      avail = Math.min(ship.dvLeft, CFG.ENGINE_VE * Math.log(ship.m / CFG.SHIP_DRY));
      const need = CFG.THRUST * throttle * dt;
      throttle = need > avail ? (avail > 0 ? throttle * avail / need : 0) : throttle;
    }
    ship.throttle = throttle;

    if (throttle > 0) {
      const ax = Math.cos(ship.a) * CFG.THRUST * throttle;
      const ay = Math.sin(ship.a) * CFG.THRUST * throttle;
      ship.vx += ax * dt; ship.vy += ay * dt;
      const dvStep = CFG.THRUST * throttle * dt;
      ship.dv += dvStep;
      if (game.mode === 'SYSTEM') {
        ship.dvLeft = Math.max(0, ship.dvLeft - dvStep);
        const dm = Math.min(ship.tank, dvStep * ship.m / CFG.ENGINE_VE);
        ship.tank = Math.max(0, ship.tank - dm);
        ship.setMass(ship.m - dm);
      }
      game.lastDv = ship.dv;
      // exhaust: momentum dumped into the other direction
      const bx = ship.x - Math.cos(ship.a) * 19, by = ship.y - Math.sin(ship.a) * 19;
      for (let i = 0; i < 2 + throttle * 3; i++) {
        const sp2 = rnd(140, 330), spread = rnd(-0.32, 0.32);
        const ang = ship.a + Math.PI + spread;
        particles.push(new Particle(bx, by,
          ship.vx + Math.cos(ang) * sp2, ship.vy + Math.sin(ang) * sp2,
          rnd(0.2, 0.5), rnd(1, 2.6), i % 3 ? '#5ff2ff' : '#ffffff', true));
      }
      if (rnd() < 0.4) particles.push(new Particle(bx, by,
        ship.vx * 0.4, ship.vy * 0.4, rnd(0.6, 1.4), rnd(3, 8), '#2c4a5e', false, 'smoke'));
      sfx.thrust(0.35 + throttle * 0.4);
    } else sfx.thrust(0);

    game.topSpeed = Math.max(game.topSpeed, ship.speed());

    /* fire: muzzle velocity is ADDITIVE with ship velocity, and the shot
       takes momentum from the hull (recoil).                             */
    /* The gun is already a rocket (DESIGN §5.1): the recoil below is real
       momentum, so the ONLY new thing is booking it against the Δv wallet
       — j/m of actual recoil, not "rounds". Empty wallet, no trigger in
       SYSTEM; ARENA keeps unlimited arcade ammo. Ammo mass is NOT tank
       propellant (hardpoint rounds; §5.1: nothing new to build).        */
    if (keys.fire && ship.fireCd <= 0 && world.bullets.length < CFG.MAX_BULLETS &&
        (game.mode !== 'SYSTEM' || ship.dvLeft > 0)) {
      ship.fireCd = CFG.FIRE_CD;
      const nx2 = Math.cos(ship.a), ny2 = Math.sin(ship.a);
      const bx = ship.x + nx2 * 21, by = ship.y + ny2 * 21;
      /* An impulsive source: the round leaves the barrel at the muzzle speed
         RELATIVE to the already-recoiling gun, so the impulse is
           j = u * m_ship m_shot / (m_ship + m_shot)
         which conserves momentum exactly and splits the charge energy
         between slug and hull the way a real cartridge does.             */
      const j = CFG.BULLET_SPEED * (ship.m * CFG.BULLET_M) / (ship.m + CFG.BULLET_M);
      const b = new Bullet(bx, by,
        ship.vx + nx2 * (j / CFG.BULLET_M), ship.vy + ny2 * (j / CFG.BULLET_M));
      if (game.mode === 'SYSTEM') b.openIntegrate = true;   // open chart (DESIGN §3.1)
      world.bullets.push(b);
      const dvShot = j / ship.m;                 // the round's real Δv cost
      ship.vx -= nx2 * dvShot; ship.vy -= ny2 * dvShot;
      ship.dv += dvShot;
      if (game.mode === 'SYSTEM') ship.dvLeft = Math.max(0, ship.dvLeft - dvShot);
      ship.av -= 0.06;
      game.flash = Math.min(1, game.flash + 0.05);
      puff(bx, by, 4, 90, 0.18, 1.1, PAL.cy, true);
      sfx.shoot();
    }
  }

  /* ---- integrate every body ------------------------------------------- */
  if (ship) ship.integrate(dt);
  for (const r of world.rocks) r.integrate(dt);
  for (const b of world.bullets) {
    b.px = b.x; b.py = b.y;
    b.integrate(dt);
    b.life -= dt;
    if (b.life <= 0 && b.cd <= 0) b.dead = true;
    b.cd = Math.max(0, b.cd - dt);
    if (b.trail.length > 9) b.trail.shift();
    b.trail.push({ x: b.x, y: b.y });
  }

  /* ---- gravity (band 22): the pairwise force pass ------------------------
     Runs before the broadphase, after the control forces: every pair gets
     its equal-and-opposite impulse once per step, and the contacts then
     resolve against the gravitationally updated velocities. ARENA default
     G = 0 returns early — the classic replay hashes are gravity-proof by
     construction, and SYSTEM bodies never see wrapDelta here.           */
  const gcfg = gravityConfig(game.mode);

  /* ---- broadphase: every unordered pair, exactly once ------------------ */
  resetContacts();
  const bodies = broadphase.collect();
  if (gcfg.on) applyGravity(bodies, dt, gcfg.G, gcfg.cutoff2, gcfg.wrap);
  const nB = bodies.length;
  for (let i = 0; i < nB; i++) {
    const A = bodies[i];
    if (A.dead) continue;
    for (let j = i + 1; j < nB; j++) {
      const B = bodies[j];
      if (B.dead) continue;
      if (A.kind === 'bullet' && B.kind === 'bullet') continue;
      testPair(A, B);
    }
  }

  /* ---- sequential impulses, then positional projection ---------------- */
  const nC = contactCount();
  for (let it = 0; it < 4; it++) for (let i = 0; i < nC; i++) solveContact(contacts[i]);
  for (let p = 0; p < CFG.POS_PASSES; p++) for (let i = 0; i < nC; i++) projectPositions(contacts[i]);

  /* ---- impacts --------------------------------------------------------- */
  for (let i = 0; i < nC; i++) {
    const c = contacts[i];
    if (c.approach > 12) noteImpact(c, c.approach);
  }

  /* ---- cleanup -------------------------------------------------------- */
  for (let i = world.bullets.length - 1; i >= 0; i--) if (world.bullets[i].dead) world.bullets.splice(i, 1);
  for (let i = world.rocks.length - 1; i >= 0; i--) if (world.rocks[i].dead) world.rocks.splice(i, 1);
  /* Cap trimming. ARENA (gravity off) puffs the tail away — the arcade
     rule, pixels unchanged. With gravity ON that splice silently deletes
     MASS and breaks every conservation claim (DESIGN §10.2), so the
     overflow is instead accreted into the primary (or the heaviest rock
     if none): mass and momentum transfer, nothing vanishes.            */
  if (world.rocks.length > CFG.BODY_CAP) {
    const over = world.rocks.splice(CFG.BODY_CAP);
    if (gcfg.on) {
      let sink = world.star;
      if (!sink) for (const r of world.rocks) if (!sink || r.m > sink.m) sink = r;
      if (sink) for (const r of over) {
        const m = sink.m + r.m;
        sink.vx = (sink.m * sink.vx + r.m * r.vx) / m;
        sink.vy = (sink.m * sink.vy + r.m * r.vy) / m;
        sink.setMass(m);
      }
    } else over.forEach(r => puff(r.x, r.y, 14, 160, 0.5, 1.6, PAL.am, true));
  }

  /* ---- effects -------------------------------------------------------- */
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.step(dt); if (p.life <= 0) particles.splice(i, 1); }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]; s.life -= dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.av * dt;
    if (s.life <= 0) sparks.splice(i, 1);
  }
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.life -= dt; if (r.life <= 0) rings.splice(i, 1); }
  for (const r of world.rocks) r.glow = Math.max(0, r.glow - dt * 2.2);

  game.shake *= Math.exp(-6 * dt);
  game.flash = Math.max(0, game.flash - dt * 2.6);

  /* ---- field cleared: the ARENA arcade rule. SYSTEM is the open chart
     (DESIGN §3.1) — no fields, so the primary is never cleared away.   */
  if (game.mode !== 'SYSTEM' && game.state === 'PLAY' && !game.sandbox && world.rocks.length === 0 && ship && !ship.dead) nextField();
}

export { step };
