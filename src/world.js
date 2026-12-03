/* DRIFT band 30 — the world container + broadphase. No imports: it is a
   bare registry of bodies that bands 40+ fill and drain. */
/* @region 30:world — world container + broadphase grid */
/* ==========================================================================
   WORLD
   ========================================================================== */
const world = { rocks: [], bullets: [], ship: null };

/* Broadphase. With the body count capped at ~130 an exact O(n²) sweep is a
   few thousand distance tests per step — cheap, and, more importantly, it
   lists each pair exactly once. A spatial hash that double-lists a pair
   silently doubles the impulses applied, and the pair then explodes.      */
const broadphase = {
  list: [],
  collect() {
    const l = this.list;
    l.length = 0;
    if (world.ship) l.push(world.ship);
    for (let i = 0; i < world.rocks.length; i++) l.push(world.rocks[i]);
    for (let i = 0; i < world.bullets.length; i++) l.push(world.bullets[i]);
    return l;
  },
};

export { world, broadphase };
