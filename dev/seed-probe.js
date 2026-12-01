/* Replicate physics-test section 6 exactly, with a seeded RNG so failures are
   reproducible, and report where momentum/energy diverge. */
const path = require('path');
const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds) {
  // deterministic RNG
  let x = seed;
  Math.random = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
  delete require.cache[require.resolve('./stub')];
  const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
  const { world, game, CFG, step, Rock } = T;
  game.sandbox = true;
  const resetWorld = T.resetWorld;
  resetWorld();
  const s3 = world.ship;
  s3.x = 300; s3.y = 300; s3.vx = 0; s3.vy = 0; s3.av = 0; s3.invuln = 1e9;
  world.rocks.length = 0; world.bullets.length = 0;
  const o = new Rock(0, 0, 1);
  o.x = s3.x + s3.r + o.r - 10; o.y = s3.y + 3;
  o.vx = 0; o.vy = 0; o.av = 0;
  world.rocks.push(o);
  const P = () => {
    let px = 0, py = 0;
    for (const b of [s3, o]) { px += b.m * b.vx; py += b.m * b.vy; }
    return Math.hypot(px, py);
  };
  let worst = 0, worstAt = -1, firstMove = -1;
  for (let i = 0; i < 600; i++) {
    step(CFG.DT);
    const p = P();
    if (p > worst) { worst = p; worstAt = i; }
    if (firstMove < 0 && (s3.speed() > 1e-9 || o.speed() > 1e-9)) firstMove = i;
  }
  console.log(
    'seed', String(seed).padStart(4),
    ' r', o.r.toFixed(1).padStart(5),
    ' gapEnd', Math.hypot(o.x - s3.x, o.y - s3.y).toFixed(1).padStart(8),
    ' firstMotion step', String(firstMove).padStart(4),
    ' worst |p|', worst.toExponential(3).padStart(11), '@', String(worstAt).padStart(3),
    ' vShip', s3.speed().toFixed(2).padStart(8), ' vRock', o.speed().toExponential(2),
    ' rocks=' + world.rocks.length
  );
}
