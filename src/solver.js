/* DRIFT band 20 — contact detection + sequential impulses + Baumgarte,
   and fracture (the solver's damage report). Reads game/shake/flash and
   killShip from band 40 (state.js) inside function bodies only — legal ESM
   reads (ARCH §1.1 exp 3); sfx arrives from band 80 (audio.js). */
import { TAU, clamp, CFG, W, rnd, wrapDelta, wrapPoint, wrapX, wrapY } from './cfg.js';
import { Rock, PAL, puff, ring, chunk } from './bodies.js';
import { world } from './world.js';
import { game, killShip } from './state.js';
import { sfx } from './audio.js';
/* @region 20:solver — contact detect + sequential impulses + Baumgarte */
/* ==========================================================================
   CONTACT DETECTION + RESOLUTION
   ========================================================================== */
const contacts = [];
let contactN = 0;
/* Imported bindings are read-only across module lines, so step()
   resets and samples contactN through these accessors. */
function resetContacts() { contactN = 0; }
function contactCount() { return contactN; }

/* Circle/circle contact. The one point where the two surfaces meet sits ON the
   line of centres, so the contact normal passes through both centres:
     - a normal impulse then has no lever arm at all (rn = 0) and cannot spin
       either body, which is what a dead-centre hit of two spheres really does;
     - spin comes only from the tangential (friction) impulse, exactly as a real
       graze spins a hull.
   Closing speed and target separation are measured ONCE per step, here, before
   any impulse is applied. Deriving them again inside the iteration loop bills
   the pair twice for the same bounce, and every impact then injects energy
   instead of dissipating it — the bug this whole solver exists to avoid.     */
function testPair(A, B) {
  /* The wrap seam is an ARENA fiction (DESIGN §3.1): a pair on the open
     chart measures the raw delta — the same geometry the band-22 gravity
     pass uses, so contact and gravity never disagree about where the
     other body is. The flag rides the body (world.includeBody / Body.
     integrate), so no band-20→22 edge is needed: ARENA bodies never
     carry it and keep the torus distance exactly as before.            */
  const open = A.openIntegrate || B.openIntegrate;
  const dx = open ? B.x - A.x : wrapDelta(B.x - A.x, W.w);
  const dy = open ? B.y - A.y : wrapDelta(B.y - A.y, W.h);
  const rr = A.r + B.r;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return false;
  let d = Math.sqrt(d2), nx, ny;
  if (d > 1e-6) { nx = dx / d; ny = dy / d; }
  else { nx = (A.id & 1) ? 1 : -1; ny = 0; d = 0; }   // dead-centre: pick a way out
  const pen = rr - d;
  const px = A.x + nx * (A.r - pen * 0.5);
  const py = A.y + ny * (A.r - pen * 0.5);

  let c = contacts[contactN];
  if (!c) c = contacts[contactN] = {};
  contactN++;
  c.a = A; c.b = B;
  c.nx = nx; c.ny = ny; c.pen = pen;
  c.px = px; c.py = py;
  c.jn = 0; c.jt = 0;

  // closing speed along n, measured before the solve; > 0 means approaching
  const approach = Math.max(0, -((B.vx - A.vx) * nx + (B.vy - A.vy) * ny));
  c.approach = approach;

  /* The only place restitution and penetration recovery enter the solve.
       bounce — e * approach, but only above BOUNCE_MIN: below that, rock does
                not ricochet off rock, the contact is perfectly inelastic.
       bias   — Baumgarte recovery of leftover overlap, proportional to the
                depth of the sink and capped, so nothing is flung out of a pile.
     The larger wins, never the sum: a fast impact cannot be handed extra
     energy by the anti-sink term, and a resting sink is still walked out.    */
  const e = A.e < B.e ? A.e : B.e;        // composite: the less springy face governs
  const bounce = approach > CFG.BOUNCE_MIN ? approach * e : 0;
  const bias = Math.min(CFG.BIAS_MAX, (CFG.POS_BAUMGARTE / CFG.DT) * Math.max(0, pen - CFG.POS_SLOP));
  c.target = bounce > bias ? bounce : bias;
  return true;
}

/* Three-argument clamp. The friction update below saturates against a signed
   range (-mu*jn .. +mu*jn), NOT a magnitude: with a two-argument clamp the
   lower bound was read as the whole bound and every contact snapped straight
   to -mu*jn, so a dead-centre hit — where the tangential slide is exactly
   zero — still billed a full friction impulse. That manufactured spin and
   roughly doubled the energy of a head-on collision.                       */
function clip(v, lo, hi) { return v > hi ? hi : v < lo ? lo : v; }

/* One sequential-impulse pass over one contact. Impulses accumulate across the
   iterations, the normal one clamped to >= 0 — a contact can push, never pull,
   so nothing sticks to an asteroid.                                          */
function solveContact(c) {
  const A = c.a, B = c.b;
  const nx = c.nx, ny = c.ny, tx = -ny, ty = nx;
  const rax = c.px - A.x, ray = c.py - A.y;      // centre -> contact point
  const rbx = c.px - B.x, rby = c.py - B.y;

  // velocity of each body's material point at the contact: v + omega x r
  const dvx = (B.vx - B.av * rby) - (A.vx - A.av * ray);
  const dvy = (B.vy + B.av * rbx) - (A.vy + A.av * rax);
  let vn = dvx * nx + dvy * ny;
  const vt = dvx * tx + dvy * ty;

  const rnA = rax * ny - ray * nx;        // zero for circles: see testPair
  const rnB = rbx * ny - rby * nx;
  const kN = A.invM + B.invM + rnA * rnA * A.invI + rnB * rnB * B.invI;
  const rtA = rax * ty - ray * tx;
  const rtB = rbx * ty - rby * tx;
  const kT = A.invM + B.invM + rtA * rtA * A.invI + rtB * rtB * B.invI;
  if (kN <= 0 || kT <= 0) return;

  // --- normal impulse: drive vn to the one target captured in testPair
  let lambda = (c.target - vn) / kN;
  const oldN = c.jn;
  const nextN = oldN + lambda > 0 ? oldN + lambda : 0;
  lambda = nextN - oldN; c.jn = nextN;
  if (lambda !== 0) {
    const ix = nx * lambda, iy = ny * lambda;
    A.vx -= ix * A.invM; A.vy -= iy * A.invM; A.av -= rnA * lambda * A.invI;
    B.vx += ix * B.invM; B.vy += iy * B.invM; B.av += rnB * lambda * B.invI;
    vn += lambda;
  }

  /* --- friction: remove the tangential slide, capped to the Coulomb cone
     |j_t| <= mu * j_n. This is the only impulse with a lever arm, so it is the
     whole story on impact spin — and it is why rock grips rock rather than
     sliding through a collision.                                             */
  const maxF = CFG.MU * c.jn;
  const oldT = c.jt;
  const nextT = clip(oldT - vt / kT, -maxF, maxF);
  const lf = nextT - oldT; c.jt = nextT;
  if (lf !== 0) {
    const ix = tx * lf, iy = ty * lf;
    A.vx -= ix * A.invM; A.vy -= iy * A.invM; A.av -= rtA * lf * A.invI;
    B.vx += ix * B.invM; B.vy += iy * B.invM; B.av += rtB * lf * B.invI;
  }
}

/* Positional projection: sinks and residual overlap are walked out here,
   mass-weighted, without touching momentum.                                  */
function projectPositions(c) {
  const A = c.a, B = c.b;
  const slop = c.pen - CFG.POS_SLOP;
  if (slop <= 0) return;
  const k = A.invM + B.invM;
  if (k <= 0) return;
  const corr = (slop * CFG.POS_STIFFNESS) / k;
  /* Open-chart bodies (SYSTEM, DESIGN §3.1) skip the torus fold — the
     same integrate contract as Body.integrate / world.includeBody.    */
  if (!A.static) { A.x -= c.nx * corr * A.invM; A.y -= c.ny * corr * A.invM; if (!A.openIntegrate) wrapPoint(A); }
  if (!B.static) { B.x += c.nx * corr * B.invM; B.y += c.ny * corr * B.invM; if (!B.openIntegrate) wrapPoint(B); }
  c.pen -= slop * CFG.POS_STIFFNESS;
}

/* Impact bookkeeping: fracture, hull damage, sound, FX. Called with the
   normal-direction closing speed captured before the solve.               */
function noteImpact(c, closing) {
  onImpact(c.a, c.b, closing, c.px, c.py, c.nx, c.ny);
}

function onImpact(A, B, closing, px, py, nx, ny) {
  const mu = (A.invM * B.invM) / (A.invM + B.invM);
  if (mu <= 0) return;
  const E = 0.5 * mu * closing * closing;
  const spec = E / mu;                       // = 0.5 v_n^2 : mass-independent
  const power = clamp(closing / 900, 0, 1.6);

  /* ---- primary (kind 'star'): a real body, so the arcade rule "bullets
     and hulls die on contact, rocks survive" applies to it verbatim.
     A star takes no fracture and no hull damage; it simply does not get
     hurt, and the star itself never dies.                                */
  if (A.kind === 'star' || B.kind === 'star') {
    const star = A.kind === 'star' ? A : B;
    const other = star === A ? B : A;
    if (other.kind === 'bullet' && !other.dead) {
      other.dead = true;
      sfx.impact(power, other.kind);
      ring(px, py, 2, 10 + power * 26, 0.28, PAL.cy, 1.6);
      puff(px, py, 8 + (power * 14) | 0, 60 + power * 260, 0.35, 1.3, PAL.cy, true);
      game.shake = Math.min(18, game.shake + 2 + power * 9);
    } else if (other.kind === 'ship' && other.invuln <= 0 && closing > 40) {
      hurtShip(other, closing);
      game.shake = Math.min(22, game.shake + 3 + power * 12);
      sfx.impact(power, 'hull');
      ring(px, py, 3, 26 + power * 40, 0.35, PAL.mag, 2);
      puff(px, py, 16, 120 + power * 260, 0.4, 1.4, PAL.mag, true);
    } else if (other.kind === 'rock' && other.damage(spec * 0.9)) {
      fracture(other, star === A ? -nx : nx, star === A ? -ny : ny);
    }
    return;
  }

  // ---- bullet interactions
  const bullet = A.kind === 'bullet' ? A : B.kind === 'bullet' ? B : null;
  const other = bullet ? (bullet === A ? B : A) : null;

  if (bullet && other && !bullet.dead) {
    const shattered = other.kind === 'rock'
      ? other.damage(spec)
      : (other.kind === 'ship' ? hurtShip(other, closing) : true);
    sfx.impact(power, other.kind);
    ring(px, py, 2, 10 + power * 26, 0.28, bullet.kind === 'bullet' ? PAL.cy : PAL.am, 1.6);
    puff(px, py, 8 + (power * 14) | 0, 60 + power * 260, 0.35, 1.3, PAL.cy, true);
    for (let i = 0; i < 5 + power * 10; i++) {
      const a = rnd(TAU) * 0.9 + (other.kind === 'rock' ? Math.atan2(-ny, -nx) : rnd(TAU));
      const s = rnd(40, 90 + power * 300);
      chunk(px, py, Math.cos(a) * s + bullet.vx * 0.15, Math.sin(a) * s + bullet.vy * 0.15,
        rnd(3, 12), rnd(0.3, 0.8), rnd() > 0.5 ? '#cfe6f2' : '#8fa8bd');
    }
    if (shattered && other.kind === 'rock') {
      // penetrator keeps going through a shattering rock, losing speed
      bullet.vx *= 0.62; bullet.vy *= 0.62;
      bullet.life -= 0.35;
      fracture(other, nx, ny);
    } else {
      bullet.dead = true;
    }
    game.shake = Math.min(18, game.shake + 2 + power * 9);
    return;
  }

  if (A.kind === 'ship' || B.kind === 'ship') {
    const ship = A.kind === 'ship' ? A : B;
    const rock = A.kind === 'ship' ? B : A;
    if (ship.invuln <= 0 && closing > 40) {
      hurtShip(ship, closing);
      game.shake = Math.min(22, game.shake + 3 + power * 12);
      sfx.impact(power, 'hull');
      ring(px, py, 3, 26 + power * 40, 0.35, PAL.mag, 2);
      puff(px, py, 16, 120 + power * 260, 0.4, 1.4, PAL.mag, true);
      if (rock.kind === 'rock' && rock.damage(spec * 0.9)) fracture(rock, nx, ny);
    }
    return;
  }

  if (A.kind === 'rock' && B.kind === 'rock') {
    sfx.impact(power * 0.7, 'rock');
    ring(px, py, 2, 8 + power * 34, 0.3, '#cfe6f2', 1.2);
    puff(px, py, 5 + power * 12, 40 + power * 200, 0.3, 1.1, '#b9c9d6', true);
    game.shake = Math.min(14, game.shake + power * 5);
    const sa = A.damage(spec), sb = B.damage(spec);
    if (sa) fracture(A, nx, ny);
    if (sb) fracture(B, -nx, -ny);
    return;
  }
}

function hurtShip(ship, closing) {
  if (ship.invuln > 0) return false;
  const d = Math.max(0, closing - 110) * 0.19;
  if (d <= 0) return false;
  ship.hull -= d;
  ship.hits++;
  ship.flash = 1;
  if (ship.hull <= 0) { ship.hull = 0; killShip(ship); }
  return true;
}

/* ------------------------------------------------------------------ fracture */
function fracture(rock, nx, ny) {
  game.kills++;
  game.score += [40, 110, 260][rock.tier];
  const big = rock.tier >= 1;
  const cx = rock.x, cy = rock.y;

  sfx.boom(rock.tier);
  ring(cx, cy, rock.r * 0.2, rock.r * (rock.tier === 2 ? 3.4 : 2.4), 0.5 + rock.tier * 0.1, PAL.am, 2.4);
  ring(cx, cy, rock.r * 0.1, rock.r * 1.6, 0.3, '#ffffff', 1.2);
  game.flash = Math.min(1, game.flash + 0.1 + rock.tier * 0.08);
  game.shake = Math.min(24, game.shake + 3 + rock.tier * 3.4);
  puff(cx, cy, 22 + rock.tier * 22, 90 + rock.tier * 90, 0.55 + rock.tier * 0.2, 1.5 + rock.tier * 0.5, '#ffd9a0', true);
  puff(cx, cy, 10 + rock.tier * 10, 40 + rock.tier * 40, 1.4, 4 + rock.tier * 3, '#4a5f70', false, 'smoke');
  for (let i = 0; i < 8 + rock.tier * 10; i++) {
    const a = rnd(TAU), s = rnd(50, 160 + rock.tier * 140);
    chunk(cx + Math.cos(a) * rock.r * 0.5, cy + Math.sin(a) * rock.r * 0.5,
      Math.cos(a) * s + rock.vx * 0.6, Math.sin(a) * s + rock.vy * 0.6,
      rnd(4, 9 + rock.tier * 7), rnd(0.5, 1.5), rnd() > 0.4 ? '#9fb6c8' : '#6d8794');
  }

  rock.dead = true;
  if (!big || world.rocks.length + 3 > CFG.BODY_CAP) return;

  // children: momentum inherited, then split symmetrically along the impact
  // tangent so total linear momentum is (very nearly) conserved.
  const tier = rock.tier - 1;
  const count = rock.tier === 2 ? (rnd() > 0.45 ? 3 : 2) : 2;
  const tx = -ny, ty = nx;
  const spread = rock.r * 0.55;
  let pxs = 0, pys = 0;
  const kids = [];
  const open = game.mode === 'SYSTEM';   // open chart: children keep raw coords (DESIGN §3.1)
  for (let i = 0; i < count; i++) {
    const off = (i - (count - 1) / 2) * spread;
    const jx = rock.x + tx * off + nx * rnd(-6, 6);
    const jy = rock.y + ty * off + ny * rnd(-6, 6);
    const kid = new Rock(open ? jx : wrapX(jx), open ? jy : wrapY(jy), tier);
    if (open) kid.openIntegrate = true;
    const kick = rnd(70, 150) * (i % 2 ? 1 : -1);
    kid.vx = rock.vx + tx * kick + nx * rnd(20, 70);
    kid.vy = rock.vy + ty * kick + ny * rnd(20, 70);
    kid.av = rock.av * rnd(0.6, 1.3) + rnd(-1.6, 1.6);
    kid.a = rnd(TAU);
    pxs += kid.m * kid.vx; pys += kid.m * kid.vy;
    kids.push(kid);
  }
  /* Mass comes out of the parent, not out of the tier table. Some of a real
     asteroid leaves as dust you never see, so the chunks keep ~85 % of it
     and the rest is the explosion. Radius scales as the cube root of the
     mass share, which keeps the silhouette honest with the physics (mass is
     still \u03c1 \u00b7 \u2154\u03c0r\u00b3 for every fragment, just at a smaller r).     */
  let pm = 0; kids.forEach(k => pm += k.m);
  if (pm > 0) {
    const scale = Math.cbrt(rock.m * 0.85 / pm);
    kids.forEach(k => k.scaleRadius(scale));
    pm = rock.m * 0.85;
  }
  // renormalise children to the parent's momentum
  if (pm > 0) {
    pxs = 0; pys = 0;
    kids.forEach(k => { pxs += k.m * k.vx; pys += k.m * k.vy; });
    const pvx = rock.vx * rock.m, pvy = rock.vy * rock.m;
    const kx = (pvx - pxs) / pm, ky = (pvy - pys) / pm;
    kids.forEach(k => { k.vx += kx; k.vy += ky; });
  }
  kids.forEach(k => world.rocks.push(k));
}

export { contacts, resetContacts, contactCount, testPair, solveContact, projectPositions, noteImpact, onImpact, fracture };
