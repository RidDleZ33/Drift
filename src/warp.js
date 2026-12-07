/* DRIFT band 26 — warp: the time dial and the boundary seam. Two small,
   honest jobs, and per DESIGN §10.1 rule 7 warp lands LAST in the physics
   chain so it never fights the CCD-ish contact handling:

     · the warp dial (DESIGN §3.3): K ∈ {1,4,16,64} substeps per rendered
       frame, SUSPENDED to 1 whenever a collision could hide inside a
       skipped interval — pending contact from the last step, or the hull
       inside 3 rock radii of anything. Warping through a collision is
       wrong; the HUD prints the factor in big type so "time stuttered"
       has a visible cause. The loop in main.js (band 90) consumes the
       factor; this module only computes it.
     · the chart cull (DESIGN §3.4): two soft rings, no walls. Past the
       charted ring the hull gets a heading home; past the lost radius
       AND still outward, a free body is gone forever — logged to the
       Lost Bodies list with its last measured state. This is the
       §10.2-#10 seam: cull marks the body dead, includeBody stops
       counting it, and conservation claims cover the chart, not the
       interstellar medium. Momentum bookkeeping STOPS at this seam by
       contract — the cull moves the chart's membership, never a body's
       state (warp moves the chart, not the bodies).

   Imports cfg only. world and game arrive as ARGUMENTS (the gravity.js
   discipline): band 26 keeps its DAG edge to band 0 alone.                */
import { CFG } from './cfg.js';
/* @region 26:warp — substep policy + charted-ring cull */

/* The requested factor from the dial (0..4 → 1,4,16,64). Bracket keys
   [ and ] step it in SYSTEM (state.js input band 41).                     */
function warpFactor(game) {
  const ks = CFG.WARP_KS;
  return ks[Math.max(0, Math.min(ks.length - 1, game.warpIdx | 0))];
}

/* The ALLOWED factor: requested, unless the collision-safety rule suspends
   it. contactN is the previous step's contact count — a pending contact is
   exactly "a collision is in flight", and the proximity test is the
   predictive half (3·r is the distance a 400 m/s rock covers inside one
   64-substep jump at warp-64: 64·(1/120)·400 ≈ 213 m ≈ 3·68 m rocks).    */
function warpAllowed(game, world, contactN) {
  if (game.mode !== 'SYSTEM' || game.state !== 'PLAY') return { k: 1, reason: '' };
  const ship = world.ship;
  if (!ship || ship.dead) return { k: 1, reason: '' };
  const want = warpFactor(game);
  if (want <= 1) return { k: 1, reason: '' };
  if (contactN > 0) return { k: 1, reason: 'CONTACT PENDING' };
  for (const r of world.rocks) {
    if (r.dead) continue;
    const dx = r.x - ship.x, dy = r.y - ship.y;
    if (dx * dx + dy * dy < (3 * r.r) * (3 * r.r)) return { k: 1, reason: 'BODY PROXIMITY' };
  }
  return { k: want, reason: '' };
}

/* One pass over the free bodies at the chart edge. Beyond LOST_R AND
   receding (x·vx + y·vy > 0 — a falling body is never deleted mid-fall):
   dead + logged. Bullets cull too; their 1.5 s life usually beats the
   cull, but a flung shot deserves its entry in the log. The hull is
   EXEMPT: dying by geometry instead of Newton is not a loss condition
   this game sells — recovery/re-entry is a Phase 4 design (open thread),
   and §13's dry-wallet harness parks the hull at 40 km on purpose.      */
function chartCull(world, game) {
  if (game.mode !== 'SYSTEM') return 0;
  const L2 = CFG.GEN_LOST_R * CFG.GEN_LOST_R;
  let culled = 0;
  for (const list of [world.rocks, world.bullets]) {
    for (const b of list) {
      if (b.dead) continue;
      if (b.x * b.x + b.y * b.y > L2 && b.outward()) {
        b.dead = true;
        world.lost.push({ sid: b.sid, kind: b.kind, t: +game.t.toFixed(1),
          x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m });
        if (world.lost.length > CFG.GEN_LOST_LOG) world.lost.splice(0, world.lost.length - CFG.GEN_LOST_LOG);
        culled++;
      }
    }
  }
  const ship = world.ship;
  if (ship && !ship.dead) {
    game.offChart = Math.hypot(ship.x, ship.y) > CFG.GEN_CHART_R;
    game.chartHeading = Math.atan2(-ship.y, -ship.x);   // vector home — HUD decor
  }
  return culled;
}

export { warpFactor, warpAllowed, chartCull };
