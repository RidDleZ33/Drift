/* DRIFT band 30 — the world container + broadphase. No imports: it is a
   bare registry of bodies that bands 40+ fill and drain. */
/* @region 30:world — world container + broadphase grid */
/* ==========================================================================
   WORLD
   ========================================================================== */
/* star: the SYSTEM-mode primary (band 12b). ARENA leaves it null, so
   collect() and the gravity pass ignore it — the classic field is
   untouched by construction.                                            */
/* lost: the Lost Bodies log (DESIGN §3.4) — every cull records the
   body's last measured state there (sid, t, x, y, vx, vy, m). It is
   bookkeeping, not simulation: bands 10–60 never read it; warp.js (26)
   appends, the HUD (71) may count, the harness may dump. Bound at
   CFG.GEN_LOST_LOG, oldest-first shed. spawnSystem empties it.        */
const world = { rocks: [], bullets: [], ship: null, star: null, lost: [] };

/* The one predicate the broadphase and the gravity pass share for
   "everything that moves". A body is included iff it exists and is not
   dead. `openIntegrate` is NOT an exclusion flag — it is the integrate
   contract (open chart, no wrapPoint; see Body.integrate and testPair).
   This is also the DESIGN §10.2-#10 boundary hook: when Phase 3's
   charted-ring cull removes a body it marks it dead/escapes it here, and
   conservation claims stop covering it the moment it leaves the chart.  */
function includeBody(b) {
  return !!b && !b.dead;
}

/* Broadphase. With the body count capped at ~130 an exact O(n²) sweep is a
   few thousand distance tests per step — cheap, and, more importantly, it
   lists each pair exactly once. A spatial hash that double-lists a pair
   silently doubles the impulses applied, and the pair then explodes.      */
const broadphase = {
  list: [],
  collect() {
    const l = this.list;
    l.length = 0;
    if (includeBody(world.star)) l.push(world.star);
    if (includeBody(world.ship)) l.push(world.ship);
    for (let i = 0; i < world.rocks.length; i++) if (includeBody(world.rocks[i])) l.push(world.rocks[i]);
    for (let i = 0; i < world.bullets.length; i++) if (includeBody(world.bullets[i])) l.push(world.bullets[i]);
    return l;
  },
};

export { world, broadphase, includeBody };
